// RAZOR WIRE: no voxels and no nav blocking. Ground units inside it keep only a
// share of every step they take, and wear the wire down while they push through.
/** Share of a unit's movement that remains inside the wire, per nav class. */
export const WIRE_SPEED = Object.freeze({ small: 0.35, climber: 0.35, infantry: 0.4, leaper: 0.4, jetpack: 0.4, heavy: 0.75, giant: 0.97 });
/** Wire health lost per second and unit, per nav class. */
const WEAR = { small: 3, climber: 3, infantry: 6, leaper: 6, jetpack: 6, heavy: 70, giant: 600 };
/** Scripted motions that set the position themselves: no steps to shorten. */
const AIRBORNE = new Set(['climb', 'leap', 'hop', 'fling', 'crash']);
// Where a unit stood on its last tick in any wire: overlapping segments slow it once, not once each.
const steps = new WeakMap();

export default {
  id: 'wire',
  build() {},
  stage() {},
  remove() {},
  tick(s, dt, ctx) {
    if (s.building) return;
    const b = s.bounds, now = ctx.engine.now;
    let wear = 0;
    for (const u of ctx.units.units.values()) {
      const k = WIRE_SPEED[u.def.nav];
      if (!k || !u.alive || u.def.static) continue;
      const r = Math.min(u.def.radius, 1.5);
      if (u.x < b.x0 - r || u.x > b.x1 + r || u.z < b.z0 - r || u.z > b.z1 + r || u.y < s.y - 2 || u.y > s.y + 2) continue;
      wear += WEAR[u.def.nav] * dt;
      let p = steps.get(u);
      if (!p) { steps.set(u, { x: u.x, z: u.z, t: now }); continue; }
      if (p.t === now) continue;
      const dx = u.x - p.x, dz = u.z - p.z;
      // The first tick back in the wire, jumps and teleports are not steps.
      if (now - p.t < dt * 1500 && Math.abs(dx) < 1.5 && Math.abs(dz) < 1.5 && !AIRBORNE.has(u.motion?.kind)) { u.x = p.x + dx * k; u.z = p.z + dz * k; }
      p.x = u.x; p.z = u.z; p.t = now;
    }
    if (wear > 0) ctx.system.damage(s.id, wear, null);
  },
};
