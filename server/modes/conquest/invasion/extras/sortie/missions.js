// Last load and mirror. Both persist across waves and refer to actual
// wrecks, live targets and the Brückenau demolition, never client positions.
import { flat, dist, xyz } from '../../../../../../shared/invasion/extras/sortie.js';
import { setPadServing, retireHull } from '../../../../../sim/vehicles-invasion.js';
import { hurtUnit } from '../../support/blast.js';
import { SPAN, BRUECKENAU_RULES } from '../../setpieces/brueckenau.js';
import { direction } from './targeting.js';

const ok={ok:true}, no=reason=>({ok:false,reason});
const ID='last-haul';
const route=145, home=488;
const TOW=6;
export function createMissions(policy, salvage) {
  const {engine,units}=policy,api=units.api;
  let convoy, abandoned, charge, mirror, optics, ready, issued;
  const jeep=()=>engine.vehicles?.vehicles?.get(ID);
  const event=(tag,title,detail,at)=>api.fx('banner',tag,title,detail,'own',4200,at.x,at.z,0,3);
  function leave(v) {
    if (!v) return;
    v.sortieLimit=0;
    setPadServing(engine.vehicles,ID,false);
  }
  function trailer(v) {
    return { x:v.x+Math.sin(v.yaw)*TOW, y:v.y, z:v.z+Math.cos(v.yaw)*TOW };
  }
  function lose(v) {
    const at=trailer(v);
    // A cart left in the river washes up on the eastern abutment.
    if (at.x>=SPAN.x0-2 && at.x<=SPAN.x1+2 && at.z>=SPAN.z0-4 && at.z<=SPAN.z1+4) at.x=SPAN.x1+7.5;
    at.y=api.topY(at.x,at.z)+.75;
    abandoned=at; convoy='lost';
    leave(v);
    event('last-load','RAILGUN LEFT BEHIND','THE CHOIR WILL SEND A SALVAGE WALKER',at);
  }
  function recover(v) {
    convoy='safe';
    event('last-load','TRAILER SAFE','MOUNT THE RAILGUN AT THE NEW LINE',v);
    leave(v);
    salvage.dropGun(trailer(v),'rail',true);
  }
  function convoyStep(v) {
    if (!v) return;
    if (!convoy && policy.lines.front===3) {
      convoy='arming';
      setPadServing(engine.vehicles,ID,true);
    }
    if (convoy==='arming' && v.hp>0) {
      convoy='towing';
      event('last-load','LAST LOAD • EAST BANK','TAKE THE RAILGUN OVER THE NORTH BRIDGE',v);
    }
    if (convoy==='towing') {
      v.sortieLimit=11.5;
      if (v.hp<=0 || (charge && policy.now>charge+20000 && !v.occupantId)) return lose(v);
      if (v.x<home && v.z<route) return recover(v);
      if (v.x<home-15) return recover(v);
      if (charge && policy.now>=charge && v.x>SPAN.x0 && v.z>SPAN.z0 && v.z<SPAN.z1) {
        if (!v.occupantId || v.x<SPAN.x1+TOW) return lose(v);
      }
    } else if (['lost','safe'].includes(convoy) && v.hp>0 && !engine.vehicles.crew(v).length && policy.lines.front>3) {
      retireHull(engine.vehicles,ID);
    }
  }
  function reflect(p) {
    if (p.vehicleId) return no('hands');
    if (!ready && optics && dist(optics,p)<7) {ready=true; optics=null;return ok;}
    if (!ready && !mirror) return no('glass');
    if (mirror && dist(mirror,p)>6) return no('reach');
    if (!policy._inBuildZone(p.x,p.z)) return no('zone');
    const [dx,,dz]=direction(p), len=Math.hypot(dx,dz);
    if (!(len>.05)) return no('aim');
    const x=mirror?.x??p.x+dx*2.7/len, z=mirror?.z??p.z+dz*2.7/len;
    if (!policy._inBuildZone(x,z)) return no('zone');
    const y=api.topY(x,z)+1;
    if (Math.abs(y-p.y)>7) return no('aim');
    // Snap to a feeder in the chosen narrow azimuth, even beyond rifle range.
    let target=null, err=.19;
    for (const o of units.units.values()) {
      if (!o.alive || o.type!=='aegis') continue;
      const ex=o.x-x, ez=o.z-z, d=Math.hypot(ex,ez);
      if (d<2 || ex*dx+ez*dz<=0) continue;
      const miss=Math.abs(ex*dz-ez*dx)/(len*d);
      if (miss<err) {err=miss;target=o;}
    }
    const dim=engine.world.dimensions;
    const tx=target?.x??Math.max(1,Math.min(dim.sx-2,x+dx*168/len));
    const tz=target?.z??Math.max(1,Math.min(dim.sz-2,z+dz*168/len));
    mirror={x,y,z,by:p.id,to:{x:tx,y:target?target.y+1.6:api.topY(tx,tz)+1,z:tz},target:target?.id};
    ready=false;
    event('mirror','MIRROR SET',target?'AEGIS PYLON IN LINE':'ALIGN THE CYAN STRIPE WITH A PYLON',mirror);
    return ok;
  }
  function redirect(x,z) {
    if (!mirror || Math.hypot(x-mirror.x,z-mirror.z)>4.8) return false;
    const m=mirror; mirror=null;
    const p=engine.entities.get(String(m.by))??null;
    const dx=m.to.x-m.x,dz=m.to.z-m.z,len2=dx*dx+dz*dz||1;
    for (const o of [...units.units.values()]) {
      if (!o.alive) continue;
      const t=((o.x-m.x)*dx+(o.z-m.z)*dz)/len2;
      if (t<0||t>1.015) continue;
      const d=Math.hypot(o.x-m.x-t*dx,o.z-m.z-t*dz);
      if (d>2.65+o.def.radius || o.y>m.y+(m.to.y-m.y)*t+6) continue;
      hurtUnit({engine},o,o.id===m.target?3800:870,p,'mirror',{cls:'he'});
    }
    api.fx('x_sortie_reflect',...xyz(m),...xyz(m.to));
    return true;
  }
  return {
    reset() { convoy=null; abandoned=null; charge=0; mirror=null; optics=null; ready=false; issued=false; },
    tick() { convoyStep(jeep()); },
    onLineLost(line) {
      if (line.n!==3 || charge || !jeep()) return;
      charge=policy.now+BRUECKENAU_RULES.warnSeconds*1000;
    },
    onPlan(plan) {
      if (!abandoned || plan.pushes.some(s=>s.units.includes('pallbearer'))) return;
      const push=plan.pushes.find(s=>s.units.length>1);
      if (push) push.units.push('pallbearer');
    },
    lostGun:()=>abandoned,
    claimLost() {
      if (!abandoned) return false;
      abandoned=null; return true;
    },
    act(p,key) {
      if (key==='detach') {
        const v=jeep();
        if (convoy!=='towing'||p.vehicleId!==ID||String(p.id)!==String(v?.occupantId)) return no('seat');
        lose(v);
        return ok;
      }
      if (key==='mirror') return reflect(p);
      return null;
    },
    onUnitDead(u,info) {
      if (info.silent || u.type!=='vesper' || ready || mirror || optics || issued) return;
      const dim=engine.world.dimensions;
      if (u.x<1||u.z<1||u.x>dim.sx-2||u.z>dim.sz-2) return;
      optics={x:u.x,y:api.topY(u.x,u.z)+.65,z:u.z};
      issued=true;
      event('mirror','VESPER OPTICS','RECOVER THE GLASS FOR REQUIEM',optics);
    },
    redirect,
    aimLine() { return mirror && flat(mirror,policy.lines.objective())<95 ? mirror : null; },
    snapshot() {
      if (!convoy&&!optics&&!ready&&!mirror&&!charge) return null;
      return { t:convoy==='towing'?1:0, lost:abandoned?xyz(abandoned):null, end:policy.now<charge+3000?Math.round(charge):0,
        o:optics?xyz(optics):null, m:mirror?[...xyz(mirror),...xyz(mirror.to),+!!mirror.target]:null, r:+ready };
    },
  };
}
