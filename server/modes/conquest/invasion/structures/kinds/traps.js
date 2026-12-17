// TANK TRAPS: three steel hedgehogs. Soldiers and light units walk between them; hulls
// are stopped by the steel, heavy units and rams are held here until the traps break.
import { AIR, RUST } from '../../../../../../shared/world/blocks.js';
import { noise, rubbleHeap, voxelKind } from './_voxel.js';

const RAM_SPEED = 7;
const GROUND_MS = 500;

/** Does anything still carry the traps? False once a crater has taken the ground under every hedgehog. */
function grounded(s, engine) {
  const feet = new Map();
  for (const c of s.cells) {
    const key = c[0] * 2048 + c[2], at = feet.get(key);
    if (!at || c[1] < at[1]) feet.set(key, c);
  }
  for (const [x, y, z] of feet.values()) if (engine.solidAt(x, y - 1, z) || engine.solidAt(x, y - 2, z)) return true;
  return false;
}

export default voxelKind('traps', {
  /** Cracked: one hedgehog is cut down and another has rusted. Ruined: every one is a rusted stump. */
  look(s, i, stage) {
    const p = s.parts[i];
    if (stage <= 0 || p.level < 0) return p.block;
    if (stage >= 3) return AIR;
    const first = Math.floor(noise(s.x, s.y + 7, s.z) * 3) * 2, down = stage === 2 || p.a === first;
    // A hedgehog whose foot is buried in a slope keeps its only voxel.
    if (down && p.level > 0 && s.parts.some(q => q.a === p.a && q.level === 0)) return AIR;
    return down || p.a === (first + 2) % 6 ? RUST : p.block;
  },
  collapse(s, ctx) {
    rubbleHeap(s, ctx, { keep: 0.5, spill: 0 });
    // Over a crater there is nothing for rubble or foundation to lie on (cells are bottom up).
    s.cells.forEach(([x, y, z], i) => {
      if (s.parts[i].level <= 0 && !ctx.engine.solidAt(x, y - 1, z)) ctx.setBlock(x, y, z, AIR);
    });
  },
  tick(s, dt, ctx) {
    if (s.building) return;
    const now = ctx.engine.now;
    if (now >= (s.data.groundAt ?? 0)) {
      s.data.groundAt = now + GROUND_MS;
      if (!grounded(s, ctx.engine)) { ctx.system.damage(s.id, s.hp + s.maxHp * 100, null); return; }
    }
    const prev = s.data.prev ??= new Map();
    const b = s.bounds, serial = s.data.serial = (s.data.serial ?? 0) + 1;
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    let damage = 0, by = null;
    for (const u of ctx.units.units.values()) {
      if (!u.alive || (u.def.nav !== 'heavy' && u.def.nav !== 'giant')) continue;
      const r = Math.min(u.def.radius, 1.4);
      if (u.x < b.x0 - r - 4 || u.x > b.x1 + r + 4 || u.z < b.z0 - r - 4 || u.z > b.z1 + r + 4 || u.y < s.y - 3 || u.y > s.y + 3) continue;
      let p = prev.get(u.id);
      if (!p) prev.set(u.id, p = { x: u.x, z: u.z, serial, rammed: 0 });
      p.serial = serial;
      const within = q => q.x > b.x0 - r && q.x < b.x1 + r && q.z > b.z0 - r && q.z < b.z1 + r;
      if (!within(u)) { p.x = u.x; p.z = u.z; continue; }
      // One that was caught inside (the traps finished around it) may back out.
      if (u.def.nav !== 'giant' && within(p) && Math.hypot(u.x - cx, u.z - cz) > Math.hypot(p.x - cx, p.z - cz) + 1e-3) { p.x = u.x; p.z = u.z; continue; }
      by = u;
      if (u.def.nav === 'giant') { damage += s.maxHp; continue; }
      const speed = Math.hypot(u.vx ?? 0, u.vz ?? 0);
      if (speed > RAM_SPEED && now >= p.rammed) {
        p.rammed = now + 1500;
        damage += s.maxHp * 0.55;
      } else damage += (u.def.wallDps ?? 200) * dt;
      u.x = p.x; u.z = p.z; u.vx = 0; u.vz = 0;
    }
    for (const [id, p] of prev) if (p.serial !== serial) prev.delete(id);
    if (damage > 0) ctx.system.damage(s.id, damage, by);
  },
});
