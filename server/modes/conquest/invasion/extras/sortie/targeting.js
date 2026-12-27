// The client only selects a verb. Hits, range and occlusion come from the
// server's current player eye and the very same oriented boxes as a rifle.
import { raycastVoxels } from '../../../../../../shared/raycast.js';
import { rayPlayerHitboxes } from '../../../../../../shared/player-hitboxes.js';

export function direction(p) {
  const pitch=p.input?.pitch ?? p.pitch, yaw=p.input?.yaw ?? p.yaw, c=Math.cos(pitch);
  return [-Math.sin(yaw)*c, Math.sin(pitch), -Math.cos(yaw)*c];
}
export function trace(policy, player, range, origin = null, ray = null) {
  const eye=origin ?? [player.eyeX,player.eyeY,player.eyeZ], dir=ray ?? direction(player);
  if (![...eye,...dir].every(Number.isFinite)) return null;
  const [x,y,z]=eye,[dx,dy,dz]=dir, engine=policy.engine;
  const wall=raycastVoxels(engine.solidAt,x,y,z,dx,dy,dz,range);
  let t=wall?.t??range, unit=null, zone=null;
  const hull=engine.vehicles?.rayHit?.(eye,dir,t,player?.vehicleId)??null;
  if (hull) t=hull.distance;
  for (const u of policy.units.units.values()) {
    if (!u.alive || u.hidden || u.motion?.invulnerable) continue;
    const r=u.def.radius+u.def.height+2;
    if (Math.abs(u.x-x)>t+r || Math.abs(u.z-z)>t+r) continue;
    const hit=rayPlayerHitboxes(eye,{x:dx,y:dy,z:dz},u.body,t);
    if (hit && hit.t<t) { t=hit.t; unit=u; zone=hit.zone; }
  }
  if (!(t>.05) || (!unit && !hull && !wall)) return null;
  return {x:x+dx*t,y:y+dy*t,z:z+dz*t,unit,zone,hull:unit?null:hull?.vehicle,
    wall:unit||hull?null:wall,eye,dir};
}
export function visible(policy,from,to) {
  const delta=[to.x-from.x,to.y-from.y,to.z-from.z], length=Math.hypot(...delta);
  return length<1 || !raycastVoxels(policy.engine.solidAt,from.x,from.y,from.z,...delta,length-.4);
}
export function stick(hit) {
  const a=hit.unit??hit.hull;
  if (!a) return {x:hit.x,y:hit.y,z:hit.z,wall:hit.wall};
  const x=hit.x-a.x,z=hit.z-a.z,c=Math.cos(a.yaw),s=Math.sin(a.yaw);
  return { ...hit, local:[x*c-z*s,hit.y-a.y,x*s+z*c] };
}
export function follow(t) {
  const a=t.unit??t.hull;
  if (!a) return true;
  if (!(a.hp>0) || a.padInactive || t.unit?.motion?.invulnerable) return false;
  const [x,y,z]=t.local,c=Math.cos(a.yaw),s=Math.sin(a.yaw);
  t.x=a.x+x*c+z*s; t.y=a.y+y; t.z=a.z+z*c-x*s;
  return true;
}
