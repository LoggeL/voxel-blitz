// A salvage claim is atomic and team-wide. The barrel and its remaining
// magazine stay together. The motor pool's ordinary ammo system cannot refill it.
import { DROP, dist, flat, xyz, coord } from '../../../../../../shared/invasion/extras/sortie.js';
import { hurtUnit } from '../../support/blast.js';
import { direction, trace, visible } from './targeting.js';

const ok={ok:true}, no=reason=>({ok:false,reason});
const weapon = kind => kind==='rail' ? {ammo:DROP.rail, gap:1450, power:860, reach:290} :
  {ammo:DROP.gun, gap:256, power:176, reach:164};

export function createSalvage(policy) {
  const {engine,units,structures}=policy;
  const drops=[], guns=[];
  let serial=0, claimed=-1, sweep=0;
  const vehicle=()=>engine.vehicles?.vehicles?.get('elster');
  const wave=()=>policy.waves.wave + (policy.waves.phase==='build'?1:0);
  const fx=(name,...args)=>policy.fx.push(['x_sortie_'+name,...args]);
  const banner=(id,title,sub,at)=>policy.fx.push(['banner',id,title,sub,'own',4200,at.x,at.z,0,3]);
  const owner=id=>engine.entities.get(String(id));
  function dropGun(p,kind='stilt',free=false) {
    if (!free && claimed===wave()) return;
    if (drops.length>=6) drops.shift();
    const y=units.api.groundY(p.x,p.z);
    const item={id:++serial,x:p.x,y:Number.isFinite(y)?y+.6:p.y+.5,z:p.z,kind,free,expires:policy.now+DROP.life};
    drops.push(item);
    banner('loot',kind==='rail'?'RAILGUN RECOVERED':'BARREL INTACT','WINCH TO ELSTER OR MOUNT ON A WALL',item);
    return item;
  }
  function mount(item,by,hull,s) {
    const field = s && {x:(s.bounds.x0+s.bounds.x1)/2,y:Math.max(...s.cells.map(c=>c[1]))+1.6,z:(s.bounds.z0+s.bounds.z1)/2};
    const gun={id:item.id,kind:item.kind,ammo:weapon(item.kind).ammo,by,next:policy.now+350,
      aim:-Math.PI/2,pitch:0,mount:hull?'elster':s.id,wall:field};
    if (hull) hull.sortieCargo=gun;
    guns.push(gun);
    drops.splice(drops.indexOf(item),1);
    if (!item.free) {
      claimed=wave();
      for (let i=drops.length-1;i>=0;i--) if (!drops[i].free) drops.splice(i,1);
    }
    banner('loot',hull?'ELSTER • GUN MOUNTED':'AUTO TURRET ONLINE',
      gun.ammo+(hull?' ROUNDS • DRIVER OR GUNNER FIRES':' ROUNDS • WATCH THE FLANKS'),hull??field);
  }
  function act(p,key) {
    if (!['winch','wall'].includes(key)) return null;
    const v=vehicle(), inJeep=p.vehicleId==='elster';
    if (p.vehicleId&&!inJeep) return no('hands');
    const from=inJeep?v:p;
    if (!from) return no('reach');
    const item=drops.filter(d=>dist(from,d)<(inJeep?DROP.range:6.5)).sort((a,b)=>dist(from,a)-dist(from,b))[0];
    if (!item || item.expires<policy.now || (!item.free&&claimed===wave())) return no('loot');
    if (key==='winch') {
      if (!v || v.hp<=0 || v.sortieCargo || dist(v,item)>DROP.range) return no('jeep');
      if (!visible(policy,{x:v.x,y:v.y+2.55,z:v.z},{...item,y:item.y+.4})) return no('blocked');
      fx('winch',...xyz(v),...xyz(item));
      mount(item,p.id,v,null);
    } else {
      const wall=structures.list().filter(s=>!s.building&&s.stage<3 &&
        ['wall','steelwall','gate','sandbags'].includes(s.kind) && flat(item,s)<55 && !guns.some(g=>g.mount===s.id))
        .sort((a,b)=>flat(a,item)-flat(b,item))[0];
      if (!wall) return no('wall');
      mount(item,p.id,null,wall);
    }
    return ok;
  }
  function shoot(g,from,u,zone,at,by) {
    const w=weapon(g.kind);
    g.ammo--; g.next=policy.now+w.gap;
    fx('gun',g.kind,...xyz(from),...xyz(at),g.id);
    if (by) { by.spawnProtectedUntil=0; by.spawnProtected=false; }
    if (u) hurtUnit({engine},u,w.power,by,g.kind==='rail'?'railgun':'stiltgun',
      {cls:g.kind==='rail'?'at':'autocannon',zone,point:[at.x,at.y,at.z],from:[from.x,from.y,from.z]});
  }
  function auto(g) {
    const s=structures.get(g.mount);
    if (!s || s.stage>=3) {g.ammo=0; return;}
    if (policy.now<g.next || s.data.gargoyle) return;
    const from=g.wall;
    let target,at,best=weapon(g.kind).reach;
    for (const u of units.units.values()) {
      if (!u.alive||u.hidden||u.motion?.invulnerable||u.def.static) continue;
      const pos={x:u.x,y:u.y+u.def.height*.57,z:u.z};
      const d=dist(from,pos);
      if (d>=best || !visible(policy,from,pos)) continue;
      at=pos; target=u; best=d;
    }
    if (!target) {g.next=policy.now+220; return;}
    g.aim=Math.atan2(from.x-at.x,from.z-at.z);
    g.pitch=Math.atan2(at.y-from.y,flat(at,from));
    shoot(g,from,target,null,at,owner(g.by)??null);
  }
  function mounted(g,v) {
    if (!v || v.hp<=0 || v.sortieCargo!==g) { g.ammo=0; return; }
    const gunner=owner(v.seatOccupants.gunner),p=gunner??owner(v.occupantId);
    if (!p || p.state!=='alive'||v.disabled||!engine.vehicles.canOperate(p)) {v.sortieLimit=0; return;}
    const dir=direction(p);
    g.aim=Math.atan2(-dir[0],-dir[2]);
    g.pitch=Math.asin(dir[1]);
    v.sortieLimit=!gunner && (p.input?.wantFire||p.input?.ads||policy.now<g.next) ? .08 : 0;
    if (!p.input?.wantFire || policy.now<g.next) return;
    const from={x:v.x,y:v.y+2.62,z:v.z};
    const h=trace(policy,p,weapon(g.kind).reach,[from.x,from.y,from.z],dir);
    const at=h??{x:from.x+dir[0]*130,y:from.y+dir[1]*130,z:from.z+dir[2]*130};
    shoot(g,from,h?.unit,h?.zone,at,p);
  }
  function clear(v) {
    if (v) {v.sortieCargo=null; v.sortieLimit=0;}
  }
  return {
    reset() { drops.length=guns.length=0; serial=sweep=0; claimed=-1; clear(vehicle()); },
    act,dropGun,
    onUnitDead(u,info) {
      if (info.silent || u.type!=='stilt' || u.lastHit?.zone!=='core') return;
      if (units.api.partsLost(u,['kneeL','kneeR'])===2 && !units.api.partLost(u,'gun')) dropGun(u);
    },
    tick() {
      if (policy.now>=sweep) {
        sweep=policy.now+500;
        for (let i=drops.length-1;i>=0;i--) if (policy.now>drops[i].expires) drops.splice(i,1);
      }
      for (let i=guns.length-1;i>=0;i--) {
        const g=guns[i],v=vehicle();
        if (g.wall) auto(g); else mounted(g,v);
        if (g.ammo<=0) {
          if (!g.wall) clear(v);
          guns.splice(i,1);
        }
      }
    },
    snapshot() {
      if (!drops.length&&!guns.length) return null;
      return {d:drops.map(d=>[d.id,d.kind,...xyz(d)]),g:guns.map(g=>[g.id,g.kind,g.ammo,
        g.wall?1:0,...xyz(g.wall??vehicle()),coord(g.aim),coord(g.pitch)])};
    },
  };
}
