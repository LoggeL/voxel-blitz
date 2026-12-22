// What big hulls do to the world as they walk: hedges, fences and low walls go flat, trees go over, and a heavy or
// siege unit whose way leads through a house, a barn or a stone wall drives through it. Only thin masonry gives
// way (RAM_RULES.thick): nobody tunnels through a dam or a rampart. What the hole held up is the structure
// sim's business, credited to nobody and shared by everyone below.
import { AIR } from '../../../../../shared/world/blocks.js';
import { UNIT_STATE } from '../../../../../shared/invasion/wire.js';
import { pack } from '../../../../sim/structure-field.js';
import { FENCE, FOLIAGE, LOW_WALL, TRUNK, isBuilding, isGround, isRammable, round1, solid } from './materials.js';

export const TRAMPLE_RULES = Object.freeze({ minRadius: 0.75, everyMs: 240, unitsPerTick: 8, treesPerTick: 2, editsPerUnit: 70, fxPerTick: 5 });
export const RAM_RULES = Object.freeze({
  /** Pause between two bites (ms) by how the unit hits: a charge, a siege hull, any other heavy. */
  chargeMs: 70, siegeMs: 340, heavyMs: 720,
  /** Blocks per bite, bites per tick, how far ahead of the hull and how high it bites. */
  cells: 46, perTick: 3, ahead: 1.6, height: 4,
  /** Thickest wall that gives way, metres. */
  thick: 4,
  slow: 0.55, slowMs: 700,
  /** A siege hull takes the wall above its hole down with it: metres up, cells, chunks, pause per unit. */
  slot: Object.freeze({ up: 12, cells: 130, chunks: 3, gapMs: 450 }),
});

export function createTrample(site) {
  const { policy, engine, block, templateBlock, owned, edit, fx } = site;
  let walkers = [], walkersAt = 0, cursor = 0;

  /** A free-standing column of at most `max` blocks on the ground: a fence, a rail, a low wall. */
  function lowColumn(x, y, z, max) {
    let height = 1, k = y - 1;
    for (; k > 0 && solid(block(x, k, z)) && !isGround(block(x, k, z)); k--) if (++height > max) return false;
    if (!isGround(block(x, k, z))) return false;
    for (k = y + 1; solid(block(x, k, z)) && !FOLIAGE.has(block(x, k, z)); k++) if (++height > max) return false;
    return true;
  }

  function isTree(x, y, z) {
    let top = y;
    while (top - y < 16 && TRUNK.has(block(x, top + 1, z))) top++;
    for (let dy = -1; dy <= 2; dy++) {
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (FOLIAGE.has(block(x + dx, top + dy, z + dz))) return true;
    }
    return false;
  }

  /** The whole tree goes over, away from the unit that walked into it. */
  function fellTree(x, y, z, u) {
    while (y > 1 && TRUNK.has(block(x, y - 1, z))) y--;
    const keys = [], stack = [[x, y, z]], seen = new Set([pack(x, y, z)]);
    while (stack.length && keys.length < 420) {
      const [px, py, pz] = stack.pop();
      if (!owned(px, py, pz)) keys.push(pack(px, py, pz));
      for (let k = 0; k < 6; k++) {
        const nx = px + (k === 0) - (k === 1), ny = py + (k === 2) - (k === 3), nz = pz + (k === 4) - (k === 5);
        if (Math.abs(nx - x) > 4 || Math.abs(nz - z) > 4 || ny < y || ny > y + 16 || nx < 0 || nz < 0) continue;
        const key = pack(nx, ny, nz), id = block(nx, ny, nz);
        if (seen.has(key) || !(FOLIAGE.has(id) || TRUNK.has(id))) continue;
        seen.add(key);
        stack.push([nx, ny, nz]);
      }
    }
    const sim = engine.structure;
    if (sim?.active && typeof sim.bringDown === 'function' && (sim.dooms?.length ?? 0) + (sim.creakQueue?.length ?? 0) < 24) {
      const dx = x + 0.5 - u.x, dz = z + 0.5 - u.z;
      const dir = Math.abs(dx) >= Math.abs(dz) ? [dx < 0 ? -1 : 1, 0] : [0, dz < 0 ? -1 : 1];
      sim.bringDown(keys, { origin: [x, y, z], chunkCap: 3, fall: { hinge: [x + 0.5 + dir[0] * 0.5, y, z + 0.5 + dir[1] * 0.5], dir, minRise: 1 } });
      // The foot snaps at once, so the walker is not held up while the crown creaks.
      for (let k = 0; k < 2; k++) if (TRUNK.has(block(x, y + k, z))) edit(x, y + k, z, AIR);
    } else {
      for (const key of keys) edit(key & 1023, key >> 20, (key >> 10) & 1023, AIR);
    }
    site.stats.trees++;
  }

  function trample(u, shared) {
    const rules = TRAMPLE_RULES, size = u.def.radius;
    const reach = size + 0.8;
    const y0 = Math.floor(u.y + (u.lean?.drop ?? 0) + 0.01), y1 = y0 + Math.min(Math.ceil(u.def.height), size >= 4 ? 9 : 5) - 1;
    let left = rules.editsPerUnit * (size >= 4 ? 3 : 1), kind = -1, at = null, masonry = false;
    for (let z = Math.floor(u.z - reach); z <= Math.floor(u.z + reach) && left > 0; z++) {
      for (let x = Math.floor(u.x - reach); x <= Math.floor(u.x + reach) && left > 0; x++) {
        if ((x + 0.5 - u.x) ** 2 + (z + 0.5 - u.z) ** 2 > reach * reach) continue;
        for (let y = y0; y <= y1 && left > 0; y++) {
          const id = block(x, y, z);
          if (!solid(id) || owned(x, y, z) || site.heaps.has(x, y, z)) continue;
          let hit = -1;
          if (FOLIAGE.has(id)) hit = 0;
          else if (TRUNK.has(id) && isTree(x, y, z)) {
            if (shared.trees <= 0) continue;
            shared.trees--;
            fellTree(x, y, z, u);
            left -= 12; kind = 1; at = [x + 0.5, y + 1, z + 0.5];
            continue;
          } else if (FENCE.has(id) && lowColumn(x, y, z, 2)) hit = 1;
          else if (LOW_WALL.has(id) && size >= 1.8 && (size >= 4 || lowColumn(x, y, z, 2))) { hit = 2; masonry = true; }
          if (hit < 0) continue;
          edit(x, y, z, AIR);
          left--; site.stats.crushed++;
          if (hit >= kind) { kind = hit; at = [x + 0.5, y + 0.5, z + 0.5]; }
        }
      }
    }
    if (kind >= 0 && shared.fx > 0) {
      shared.fx--;
      fx(['crush', round1(at[0]), round1(at[1]), round1(at[2]), kind]);
    }
    if (masonry) site.buildings.queue(u.x, u.y, u.z, size, u.id);
  }

  // --- driving through masonry -------------------------------------------------

  const breakable = (x, y, z, giant) => {
    const id = block(x, y, z);
    if (!isBuilding(id) || TRUNK.has(id) || owned(x, y, z) || site.heaps.has(x, y, z)) return false;
    if (site.debris.loose(x, y, z)) return true;
    return (giant || isRammable(id)) && isBuilding(templateBlock(x, y, z));
  };

  /** Where `u` is trying to go as a unit vector, or null while it stands. */
  function heading(u) {
    // A charge that is still winding up has not run yet.
    if (u.motion) return u.motion.kind === 'charge' && u.motion.run > 0 ? [-Math.sin(u.yaw), -Math.cos(u.yaw)] : null;
    if (u.state === UNIT_STATE.STAGGER) return null;
    const moved = Math.hypot(u.vx ?? 0, u.vz ?? 0) > 0.25;
    // `_stuck` runs while a marching body gets nowhere (units/api.js advance).
    if (!moved && !(u.data._stuck > 0)) return null;
    const next = policy.units.nav.field(u.def.nav)?.next(u.x, u.y, u.z);
    const dx = next && !next.arrived ? next.x - u.x : u.vx, dz = next && !next.arrived ? next.z - u.z : u.vz;
    const d = Math.hypot(dx, dz);
    return d > 0.05 ? [dx / d, dz / d] : null;
  }

  /** Is there a way out within `thick` metres behind the first wall ahead? */
  function thin(u, dx, dz, giant) {
    if (giant) return true;
    const y = Math.floor(u.y + 0.01) + 1, reach = u.def.radius + RAM_RULES.ahead;
    let from = -1;
    for (let k = 0.2; k <= reach + RAM_RULES.thick + 1; k += 0.5) {
      const wall = solid(block(Math.floor(u.x + dx * k), y, Math.floor(u.z + dz * k)));
      if (from < 0) { if (wall) from = k; else if (k > reach) return true; continue; }
      if (!wall) return true;
      if (k - from > RAM_RULES.thick) return false;
    }
    return true;
  }

  /** One bite out of the masonry in front of `u`. Returns the blocks taken. */
  function ram(u, [dx, dz], giant) {
    const rules = RAM_RULES, r = u.def.radius, y0 = Math.floor(u.y + 0.01), y1 = y0 + Math.min(rules.height, Math.ceil(u.def.height)) - 1;
    const reach = r + rules.ahead, half = Math.max(1, r * 0.85), box = Math.ceil(reach + half);
    if (!thin(u, dx, dz, giant)) return 0;
    let taken = 0, loose = 0, sx = 0, sy = 0, sz = 0;
    const siege = u.def.armor === 'siege' && engine.now >= (u.data._slotAt ?? 0), above = [];
    site.as(u.id, () => {
      for (let z = Math.floor(u.z - box); z <= Math.floor(u.z + box) && taken < rules.cells; z++) {
        for (let x = Math.floor(u.x - box); x <= Math.floor(u.x + box) && taken < rules.cells; x++) {
          const ax = x + 0.5 - u.x, az = z + 0.5 - u.z, along = ax * dx + az * dz;
          if (along < -r * 0.5 || along > reach || Math.abs(ax * dz - az * dx) > half) continue;
          for (let y = y0; y <= y1 && taken < rules.cells; y++) {
            if (!breakable(x, y, z, giant)) continue;
            // Rubble one block high is climbed, not ground away.
            const rubble = site.debris.loose(x, y, z);
            if (rubble && y === y0) continue;
            if (!edit(x, y, z, AIR)) continue;
            taken++;
            if (rubble) loose++;
            sx += x + 0.5; sy += y + 0.5; sz += z + 0.5;
          }
          if (siege && solid(block(x, y1 + 1, z))) above.push(x, z);
        }
      }
    });
    if (!taken) return 0;
    site.stats.rammed += taken;
    if (!u.motion) policy.units.api.speedMul(u, 'masonry', rules.slow, rules.slowMs);
    u.data._stuck = 0;
    fx(['ram', round1(sx / taken), round1(sy / taken), round1(sz / taken), Math.round(dx * 100), Math.round(dz * 100), taken]);
    if (above.length && taken - loose >= 3) slot(u, above, y1 + 1);
    if (taken > loose) site.buildings.queue(u.x + dx * r, u.y, u.z + dz * r, r + 1, u.id);
    return taken;
  }

  /** The strip of wall and roof over a siege hull's hole comes down behind it. */
  function slot(u, columns, y0) {
    const rules = RAM_RULES.slot, sim = engine.structure, keys = [];
    if (!sim?.active || typeof sim.bringDown !== 'function') return;
    for (let i = 0; i < columns.length; i += 2) {
      for (let y = y0; y < y0 + rules.up && keys.length < rules.cells; y++) {
        const x = columns[i], z = columns[i + 1];
        // Windows and the attic interrupt a wall; the open sky ends it.
        if (isBuilding(block(x, y, z)) && isBuilding(templateBlock(x, y, z)) && !owned(x, y, z)) keys.push(pack(x, y, z));
      }
    }
    if (keys.length < 6) return;
    u.data._slotAt = engine.now + rules.gapMs;
    sim.bringDown(keys, { cause: u.id, origin: [Math.floor(u.x), y0, Math.floor(u.z)], chunkCap: rules.chunks });
    site.stats.slots = (site.stats.slots ?? 0) + 1;
  }

  function drive(now) {
    let bites = 0;
    for (const { u } of walkers) {
      if (bites >= RAM_RULES.perTick || site.budget <= 0) return;
      if (!u.alive || (u.def.nav !== 'heavy' && u.def.nav !== 'giant') || now < (u.data._ramAt ?? 0)) continue;
      const charge = !!u.motion, dir = heading(u);
      u.data._ramAt = now + (charge ? RAM_RULES.chargeMs : 180);
      if (!dir) continue;
      bites++;
      if (ram(u, dir, u.def.nav === 'giant')) u.data._ramAt = now + (charge ? RAM_RULES.chargeMs : u.def.armor === 'siege' ? RAM_RULES.siegeMs : RAM_RULES.heavyMs);
    }
  }

  function walk(now) {
    const rules = TRAMPLE_RULES;
    if (now >= walkersAt) {
      walkersAt = now + 400;
      walkers = [];
      for (const u of policy.units?.units.values() ?? []) {
        if (u.def.nav === 'air' || u.def.radius < rules.minRadius || !u.data) continue;
        walkers.push({ u, at: u.data._trampleAt ?? 0, x: u.data._trampleX ?? NaN, z: u.data._trampleZ ?? NaN });
      }
    }
    const shared = { trees: rules.treesPerTick, fx: rules.fxPerTick };
    let n = 0;
    for (let i = 0; i < walkers.length && n < rules.unitsPerTick && site.budget > 0; i++) {
      cursor = (cursor + 1) % walkers.length;
      const w = walkers[cursor], u = w.u;
      if (!u.alive || now < w.at || (u.x - w.x) ** 2 + (u.z - w.z) ** 2 < 0.12) continue;
      w.at = u.data._trampleAt = now + rules.everyMs;
      w.x = u.data._trampleX = u.x; w.z = u.data._trampleZ = u.z;
      n++;
      site.as(u.id, () => trample(u, shared));
    }
  }

  return {
    reset() { walkers = []; walkersAt = 0; cursor = 0; },
    tick(now) { walk(now); drive(now); },
  };
}
