import { TOOLS, FIELD_TOOLS, dist, flat, xyz } from '../../../../../../shared/invasion/extras/sortie.js';
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { AIR, STONE, CONCRETE, BRICK, WOOD, PLANK, PALE } from '../../../../../../shared/world/blocks.js';
import { hurtUnit } from '../../support/blast.js';
import { trace, stick, follow } from './targeting.js';

const no = reason => ({ok:false,reason});
const ok = {ok:true};
const walls = new Set([STONE,CONCRETE,BRICK,WOOD,PLANK]);
const guns = Object.freeze({organist:'pipes',stilt:'gun',templar:'gun',carillon:'pipes'});
const opened = (u,zone) => u.type==='organist' ? u.state===S.SPECIAL && (zone==='pipes'||zone==='rack') :
  (u.state===S.WINDUP||u.state===S.ATTACK) && (zone===guns[u.type]||zone==='head'||zone==='turret'||zone==='hull');
const great = u => u.def.boss || u.def.armor==='siege';

export function createTools(policy) {
  const {engine,units,structures}=policy, world=engine.world;
  const players=new Map(), foam=[], plugs=new Map(), bare=new Map();
  const api=units.api;
  const fx=(name,...args)=>policy.fx.push(['x_sortie_'+name,...args]);
  const operator = id => engine.entities.get(id) ?? null;
  const hit = (u,damage,id,key,zone=null) => hurtUnit({engine},u,damage,operator(id),key,{cls:'he',zone});
  const now=()=>policy.now;
  const removeFoam = f => {
    for (const cell of f.cells) if (world.getBlock(...cell)===PALE && !structures.atCell(...cell)) structures.setBlock(...cell,AIR);
    units.nav.markDirty();
  };
  function seal(where) {
    const {x,y,z,nx,ny,nz}=where, cells=[];
    const {sx,sy,sz}=world.dimensions;
    const px=x+Math.round(nx), py=y+Math.round(ny), pz=z+Math.round(nz);
    for (let i=-1;i<=1;i++) for (let j=-1;j<=1;j++) {
      const a=px+(Math.abs(nx)>.5?0:i), b=py+(Math.abs(ny)>.5?0:j), c=pz+(Math.abs(nx)>.5?i:Math.abs(ny)>.5?j:0);
      if (a<=0||b<=0||c<=0||a>=sx-1||b>=sy-1||c>=sz-1||world.getBlock(a,b,c)!==AIR) continue;
      if (structures.atCell(a,b,c)||structures.bodyIn(a,b,c)) continue;
      if (structures.setBlock(a,b,c,PALE)) cells.push([a,b,c]);
    }
    if (!cells.length) return no('gap');
    if (foam.length>=20) removeFoam(foam.shift());
    foam.push({cells,end:now()+34000});
    units.nav.markDirty();
    return ok;
  }
  function breach(a,b) {
    if (!a.wall || !b.wall || dist(a,b)>5.5 || dist(a,b)<.6) return false;
    const cells=new Map();
    for (let i=0;i<=12;i++) {
      const cell=['x','y','z'].map(k=>Math.round(a.wall[k]+(b.wall[k]-a.wall[k])*i/12));
      const [x,y,z]=cell, o=a.wall;
      if (y<2||!walls.has(world.getBlock(...cell))||structures.atCell(...cell)) continue;
      // Only a thin layer with open space behind it, never tunnel through a hill.
      if (api.solid(x-Math.round(o.nx),y-Math.round(o.ny),z-Math.round(o.nz))) continue;
      cells.set(cell.join(','),cell);
    }
    if (cells.size<2) return false;
    for (const c of cells.values()) structures.setBlock(...c,AIR);
    units.nav.markDirty();
    return true;
  }
  function bolt(slot, h, id) {
    const a=slot.bolt,b=stick(h),u=h.unit;
    if (!u && !h.wall) return no('plate');
    if (a && now()<a.end && follow(a)) {
      if (u && a.unit===u && a.zone===h.zone && dist(a,b)>.36 && dist(a,b)<6.5) {
        const end=now()+5500;
        bare.set(u,{a,b,end,zone:a.zone});
        u.data._baredUntil=Math.max(u.data._baredUntil??0,end);
        if (!great(u) && u.hpZones.some(z=>z.id===h.zone)) api.hurtPart(u,h.zone,240);
        hit(u,110,id,'fuge');
        slot.bolt=null;
        fx('rip',...xyz(a),...xyz(b));
        return ok;
      }
      if (!u && breach(a,b)) {
        slot.bolt=null;
        fx('rip',...xyz(a),...xyz(b));
        return ok;
      }
    }
    slot.bolt={...b,end:now()+8800};
    return {ok:true,first:true};
  }
  function harpoon(slot, h) {
    const a=slot.first;
    if (!a || now()>=a.end || !follow(a)) {
      if (!h.unit || h.unit.def.static) return no('machine');
      slot.first={...stick(h),end:now()+10000};
      return {ok:true,first:true};
    }
    if (h.unit===a.unit || dist(a,h)>92) return no('anchor');
    const b=stick(h);
    slot.first=null;
    slot.rope={a,b,length:dist(a,b),end:now()+6700,pull:now()+780};
    return ok;
  }
  function ropeStep(r,id) {
    const {a,b}=r;
    if (now()>r.end || !follow(a) || !follow(b)) return false;
    const u=a.unit,v=b.unit;
    if (dist(a,b)<r.length+1.35 && now()<r.pull) return true;
    const load=b.hull?Math.abs(b.hull.speed):0;
    if (b.wall && !api.solid(b.wall.x,b.wall.y,b.wall.z)) return false;
    const sand=b.wall && structures.atCell(b.wall.x,b.wall.y,b.wall.z);
    const ram=u.type==='plowshare';
    if (ram && (sand?.kind==='sandbags' || b.hull?.type==='jeep' || (v&&!great(v)))) {
      if (sand) structures.damage(sand.id,sand.maxHp,u);
      if (v) api.jolt(v,1550);
      fx('rip',...xyz(a),...xyz(b));
      return false;
    }
    // A stationary jeep is not enough leverage to wrench the shield free.
    if (u.type==='templar' && b.hull && load<2.6) return true;
    for (const o of [u,v]) {
      if (!o?.alive) continue;
      if (great(o)) {
        const zone=o.hpZones.find(q=>!api.partLost(o,q.id) && /track|gun|arm|leg|claw|cannon/i.test(q.id));
        if (zone) api.hurtPart(o,zone.id,Math.min(460,zone.hp));
      } else {
        if (o.type==='templar' && b.hull) api.hurtPart(o,'shield',o.partHp.shield||0);
        const hound=o.type==='hound';
        if (hound && ['hop','leap','charge'].includes(o.motion?.kind)) o.motion=null;
        api.jolt(o,hound?2400:1250);
        api.speedMul(o,'harpoon',.4,2400);
        hit(o,hound?240:95,id,'anker');
      }
    }
    fx('rip',...xyz(a),...xyz(b));
    return false;
  }
  function plug(h,id) {
    const u=h.unit;
    if (!u) return h.wall ? seal(h.wall) : no('barrel');
    if (!Object.hasOwn(guns,u.type)||api.partLost(u,guns[u.type])||!opened(u,h.zone)) return no('closed');
    plugs.set(u,{by:id,end:now()+8800,at:stick(h)});
    return ok;
  }
  function backfire(u) {
    const blocked=plugs.get(u);
    if (!blocked || blocked.end<now()) return false;
    plugs.delete(u);
    const organ=u.type==='organist', zone=guns[u.type];
    const by=operator(blocked.by);
    api.explode(u.x,u.y+u.def.height*.65,u.z,{radius:organ?5.4:3.3,damage:0,units:organ?470:215,
      owner:u,credit:by,style:'shell'});
    if (u.alive) {
      hit(u,organ?415:275,blocked.by,'korken',zone);
      if (u.alive) api.jolt(u,organ?2300:1500);
    }
    fx('plug',u.n,...xyz(u));
    return true;
  }
  return {
    reset() { players.clear(); foam.length=0; plugs.clear(); bare.clear(); },
    act(p,key) {
      if (!Object.hasOwn(TOOLS,key)) return null;
      if (p.vehicleId || policy.extras.get('relics')?.carrying?.(p)) return no('hands');
      const id=String(p.id), slot=players.get(id)??{cool:{}}, t=now();
      if (t<(slot.cool[key]??0)) return no('cooldown');
      const h=trace(policy,p,TOOLS[key].range);
      if (!h) return no('aim');
      let result;
      if (key==='echo') {
        if (h.unit?.def.nav==='air'||h.hull?.type==='plane') return no('ground');
        slot.echo={...stick(h),end:t+30000};
        result=ok;
      } else if (key==='anker') result=harpoon(slot,h);
      else if (key==='fuge') result=bolt(slot,h,id);
      else result=plug(h,id);
      if (result.ok) {
        players.set(id,slot);
        slot.cool[key]=t+(result.first?330:TOOLS[key].delay);
        fx('dart',key,...h.eye.map(n=>Math.round(n*10)/10),...xyz(h));
        p.spawnProtectedUntil=0; p.spawnProtected=false;
      }
      return result;
    },
    hasEcho() { return [...players.values()].some(s=>s.echo && s.echo.end>now()); },
    consumeEcho(jet,post) {
      for (const s of players.values()) {
        const m=s.echo;
        if (!m || m.end<=now() || flat(m,post)>176 || flat(jet,m)<20 || flat(jet,m)>248) continue;
        follow(m);
        s.echo=null;
        fx('echo',jet.n,...xyz(m));
        return {x:m.x,y:m.y,z:m.z};
      }
      return null;
    },
    backfire,
    damage(u,info,value) {
      const plate=bare.get(u);
      if (plate && plate.end>now() && info.zone===plate.zone) {
        return value*(u.def.armor==='siege'?7: u.def.armor==='heavy'?3.5:1.75);
      }
      return value;
    },
    tick() {
      const t=now();
      for (const [id,s] of players) {
        if (!operator(id)) { players.delete(id); continue; }
        if (s.echo && (s.echo.end<t || !follow(s.echo))) {
          if (s.echo.end<t) s.echo=null;
          else { s.echo.unit=s.echo.hull=null; s.echo.y=api.topY(s.echo.x,s.echo.z); }
        }
        for (const key of ['first','bolt']) if (s[key] && (s[key].end<t || !follow(s[key]))) s[key]=null;
        if (s.rope && !ropeStep(s.rope,id)) s.rope=null;
        if (!s.echo && !s.first && !s.rope && !s.bolt && Object.values(s.cool).every(until=>until<=t)) players.delete(id);
      }
      for (const [u,m] of plugs) if (m.end<t||!follow(m.at)) plugs.delete(u);
      for (const [u,m] of bare) if (m.end<t||!follow(m.a)||!follow(m.b)) bare.delete(u);
      for (let i=foam.length-1;i>=0;i--) {
        const f=foam[i];
        if (f.end<=t || f.cells.some(c=>world.getBlock(...c)!==PALE)) { removeFoam(f); foam.splice(i,1); }
      }
    },
    snapshot() {
      if (!players.size && !bare.size && !plugs.size && !foam.length) return null;
      const tags=[], users=[];
      for (const [id,s] of players) {
        users.push([id,...FIELD_TOOLS.map(k=>Math.round(s.cool[k]??0)),+!!s.first,+!!s.bolt]);
        if (s.echo) tags.push(['echo',...xyz(s.echo)]);
        if (s.first) tags.push(['anker',...xyz(s.first)]);
        if (s.bolt) tags.push(['fuge',...xyz(s.bolt)]);
        if (s.rope) tags.push(['rope',...xyz(s.rope.a),...xyz(s.rope.b)]);
      }
      for (const m of plugs.values()) tags.push(['korken',...xyz(m.at)]);
      for (const m of bare.values()) tags.push(['bare',...xyz(m.a),...xyz(m.b)]);
      return {users,tags};
    },
  };
}
