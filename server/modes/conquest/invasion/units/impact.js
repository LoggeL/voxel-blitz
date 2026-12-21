// How a unit was killed, for the client's death (public/js/invasion/units/): the tail of the `death` effect.
//   ['death', n, code, x, y, z, yaw256, dir256, cause, over, zone]
//   dir256  world yaw (1/256 turns) the blow pushes the body towards, -1 when there is none
//   cause   'bullet' | 'blast' | 'fire' | 'crush'
//   over    damage past death as a share of the unit's full health, 0..4 (>= ~0.5: it bursts)
//   zone    id of the hit zone that took the blow, '' for a blast or an unknown one (the client tears that limb off)
const TAU = Math.PI * 2;

export function causeOf(hit) {
  if (!hit) return 'bullet';
  if (hit.cls === 'collision') return 'crush';
  if (hit.cls === 'fire') return 'fire';
  return hit.explosive ? 'blast' : 'bullet';
}

export function deathImpact(u, hit = u.lastHit) {
  const cause = causeOf(hit);
  // A blast pushes away from where it went off, everything else away from whoever dealt it.
  const from = cause === 'blast' && hit.point ? hit.point : hit?.attacker ?? null;
  const dx = from ? u.x - from.x : 0, dz = from ? u.z - from.z : 0;
  const dir = Math.hypot(dx, dz) > 0.05 ? Math.round((((Math.atan2(-dx, -dz) % TAU) + TAU) % TAU) / TAU * 256) & 255 : -1;
  return [dir, cause, Math.round(Math.min(4, hit?.over ?? 0) * 100) / 100, cause === 'bullet' ? hit?.zone ?? '' : ''];
}
