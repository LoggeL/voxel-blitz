// Shared by the machines of a fabricator's defence: things that stand where they were put.

/** It stands on voxels like anything else: shoot the ground away and it drops. */
export function settle(u, api, dt) {
  u.vx = u.vz = 0;
  if (api.solid(u.x, u.y - 0.05, u.z)) { u.vy = 0; return; }
  u.vy = Math.max(-30, (u.vy ?? 0) - 24 * dt);
  const next = u.y + u.vy * dt;
  for (let y = Math.floor(u.y - 0.05); y >= Math.floor(next - 0.05); y--) {
    if (api.solid(u.x, y + 0.5, u.z)) { u.y = y + 1; u.vy = 0; return; }
  }
  u.y = next;
}
