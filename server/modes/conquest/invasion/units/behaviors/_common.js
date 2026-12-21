// What nearly every behavior needs: is a target still there, where to look at it, standing still, states.
// A target is a findEnemy result { kind: 'soldier' | 'vehicle' | 'structure', id, x, y, z, ref }.
/** Is the target of a findEnemy result still standing? */
export const present = t => (t.kind === 'soldier' ? t.ref.state === 'alive'
  : t.kind === 'vehicle' ? t.ref.hp > 0 : t.ref.stage < 3 && t.ref.hp > 0);
/** Height above a target's feet to aim at. */
export const aimY = t => (t.kind === 'vehicle' ? 1.4 : 1.1);
export const structureTarget = s => ({ kind: 'structure', id: String(s.id), x: s.x + 0.5, y: s.y, z: s.z + 0.5, ref: s });
/** Centre of the column of structure `s` closest to (x, z), with its horizontal distance. */
export function nearestCell(s, x, z) {
  let bx = s.x + 0.5, bz = s.z + 0.5, best = Infinity;
  for (const [cx, , cz] of s.cells) {
    const sq = (cx + 0.5 - x) ** 2 + (cz + 0.5 - z) ** 2;
    if (sq < best) { best = sq; bx = cx + 0.5; bz = cz + 0.5; }
  }
  return { x: bx, z: bz, dist: Math.sqrt(best) };
}
/** Stay on the spot: gravity and crowding still act. */
export const hold = (u, api, dt) => api.moveToward(u, dt, u.x, u.z);
/** Enter `state` unless the unit is in it already (setState restarts the state's clock). */
export function show(u, api, state, ms = 0) {
  if (u.state !== state) api.setState(u, state, ms);
}
