// The bridge and the emplaced plate own just the empty voxels they filled.
// Retraction never restores a pre-existing, mined or replaced block. Nav
// fields see the same surface as soldiers, hulls and the attacking column.
import { AIR, METAL } from '../../../../../../shared/world/blocks.js';
import { flat, xyz } from '../../../../../../shared/invasion/extras/sortie.js';
import { hurtUnit } from '../../support/blast.js';

const ok = { ok:true };
const no = reason => ({ok:false,reason});
const DOT = (a,b) => a.x*b.x+a.z*b.z;
const span = 34, width = 4;
const axis = yaw => {
  const a = Math.round(yaw/(Math.PI/2))*Math.PI/2;
  return {x:Math.round(-Math.sin(a)),z:Math.round(-Math.cos(a))};
};
function local(base, f, forward, right=0, h=0) {
  return {x:base.x+forward*f.x-right*f.z, y:base.y+h, z:base.z+forward*f.z+right*f.x};
}
function anchor(v) {
  return {x:Math.floor(v.x)+.5, y:Math.round(v.y), z:Math.floor(v.z)+.5};
}
export function createEngineering(policy) {
  const {engine,structures,units}=policy, world=engine.world;
  let bridge=null, plate=null, shield=false, scan=0, next=0, unfold=0;
  const hull = id => engine.vehicles?.vehicles?.get(id);
  const mark = () => units.nav.markDirty();
  const banner = (tag,title,detail,p) => policy.fx.push(['banner',tag,title,detail,'own',2600,p.x,p.z,0,2]);

  function fill(cells,point) {
    const x=Math.floor(point.x),y=Math.floor(point.y),z=Math.floor(point.z);
    const {sx,sy,sz}=world.dimensions;
    if (x<1||z<1||x>=sx-1||z>=sz-1||y<1||y>=sy-1) return;
    if (world.getBlock(x,y,z)!==AIR || structures.atCell(x,y,z) || structures.bodyIn(x,y,z)) return;
    if (structures.setBlock(x,y,z,METAL)) cells.push([x,y,z]);
  }
  function release(assembly) {
    if (!assembly) return;
    for (const [x,y,z] of assembly.cells) {
      if (world.getBlock(x,y,z)===METAL && !structures.atCell(x,y,z)) structures.setBlock(x,y,z,AIR);
    }
    mark();
  }
  function retract(player,forced=false) {
    if (!bridge) return no('target');
    if (!forced && bridge.welded) return no('welded');
    const {base,f,lever}=bridge;
    release(bridge); bridge=null;
    // A unit must actually be over the missing floor. A dry training
    // deployment on the road must never work as a remote mine.
    for (const o of units.units.values()) {
      if (!o.alive || o.def.static || o.def.nav==='air' || Math.abs(o.y-base.y)>3) continue;
      const diff={x:o.x-base.x,z:o.z-base.z}, d=DOT(diff,f);
      if (d<4 || d>span+4 || Math.abs(diff.x*f.z-diff.z*f.x)>width+.5) continue;
      if (units.api.solid(o.x,base.y-1,o.z)) continue;
      const heavy=o.type==='plowshare';
      units.api.jolt(o,heavy?3200:1650);
      hurtUnit({engine},o,o.def.boss ? 110 : heavy ? 1990 : 490,player,'biber',{cls:'he'});
    }
    banner('biber','BRIDGE RELEASED','CENTRE SPAN CLEAR',lever);
    return ok;
  }
  function lay(v,player) {
    if (bridge) return retract(player);
    if (Math.abs(v.speed)>2) return no('stop');
    const base=anchor(v), f=axis(v.yaw), cells=[], lever=local(base,f,4.5,3.8,1);
    // Two vehicle lanes with a flush centre join, extending from the blade.
    for (let d=4; d<=span+4; d++) for (let j=-width;j<=width;j++) fill(cells,local(base,f,d,j,-1));
    if (cells.length<8) { release({cells}); return no('gap'); }
    bridge={base,f,cells,lever,welded:false};
    mark();
    banner('biber','BIBER • BRIDGE OUT','RED LEVER RELEASES BOTH LANES',lever);
    return ok;
  }
  function wall(v) {
    if (plate) { release(plate); plate=null; return ok; }
    if (Math.abs(v.speed)>.7) return no('stop');
    const f=axis(v.yaw), base=local(anchor(v),f,5), cells=[];
    for (let side=-5;side<=5;side++) for (let h=0;h<(Math.abs(side)>3?3:4);h++) fill(cells,local(base,f,0,side,h));
    if (cells.length<4) { release({cells}); return no('gap'); }
    plate={base,f,cells};
    shield=false;
    v.sortieLimit=0;
    mark();
    banner('keiler','KEILER • PLATE SET','RECOVER IT WITH THE KEILER',base);
    return ok;
  }
  // Returns the first intersection as a fraction along a hostile segment.
  function covers(ax,ay,az,bx,by,bz) {
    const v=hull('keiler');
    if (!shield || !(v?.hp>0)) return null;
    const fx=-Math.sin(v.yaw), fz=-Math.cos(v.yaw);
    const before=(ax-v.x)*fx+(az-v.z)*fz-3.85;
    const delta=(bx-ax)*fx+(bz-az)*fz;
    if (Math.abs(delta)<.00001 || before<0) return null;
    const t=-before/delta;
    if (t<0||t>1) return null;
    const x=ax+(bx-ax)*t-v.x, y=ay+(by-ay)*t-v.y, z=az+(bz-az)*t-v.z;
    return y>=-.4 && y<3.96 && Math.abs(z*fx-x*fz)<5.74 ? t : null;
  }

  return {
    covers, bridge:()=>bridge,
    reset() { bridge=null; plate=null; shield=false; next=scan=unfold=0; },
    act(p,verb) {
      if (!['bridge','lever','shield','plate'].includes(verb)) return null;
      if (policy.now<next) return no('cooldown');
      let result;
      if (verb==='lever') {
        if (!bridge || p.vehicleId || flat(p,bridge.lever)>5 || Math.abs(p.y-bridge.lever.y)>4) return no('reach');
        result=retract(p);
      } else {
        const v=hull(verb==='bridge'?'biber':'keiler');
        if (!v || v.hp<=0 || v.disabled || p.vehicleId!==v.id || String(v.occupantId)!==String(p.id)) return no('seat');
        if (verb==='bridge') result=lay(v,p);
        else if (verb==='plate') result=wall(v);
        else {
          if (plate) return no('deployed');
          shield=!shield; unfold=policy.now;
          v.sortieLimit=shield ? 3.2 : 0;
          result=ok;
        }
      }
      if (result?.ok) next=policy.now+780;
      return result;
    },
    tick() {
      const v=hull('keiler');
      if (shield && !(v?.hp>0)) { shield=false; if (v) v.sortieLimit=0; }
      if (policy.now<scan) return;
      scan=policy.now+250;
      if (plate && !plate.cells.some(cell=>world.getBlock(...cell)===METAL)) plate=null;
      if (!bridge) return;
      const b=bridge;
      const welder=units.grid.query(b.lever.x,b.lever.z,7).find(o=>o.alive&&o.type==='mason'&&flat(o,b.lever)<6);
      if (welder && !b.welded) {
        b.welded=true;
        banner('biber','LATCH WELDED','TAKE OUT THE MASON',b.lever);
      } else if (!welder) b.welded=false;
    },
    snapshot() {
      if (!bridge && !shield && !plate) return null;
      return { b:bridge ? [...xyz(bridge.base),bridge.f.x,bridge.f.z,...xyz(bridge.lever),+bridge.welded] : null,
        k:shield?Math.round(unfold):0, p:plate?[...xyz(plate.base),plate.f.x,plate.f.z]:null };
    },
  };
}
