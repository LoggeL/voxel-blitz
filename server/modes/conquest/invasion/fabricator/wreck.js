// What a blown-up fabricator leaves for the rest of the match: a landmark. The kiln stands as a burnt-out ruin,
// one corner still high, the others torn down to the plinth, melt glowing in the hearth, in a ring of scorched,
// scrap-strewn ground. The client sets the broken machinery and the fire on top (fx/fabricator/wreck.js).
//
// fx: ['outpost_wreck', id, line, side, x, y, z, corner]   every `resendMs`, for the newest `keep` of them;
//       corner 0..3 = the one still standing: (+x,+z) (-x,+z) (-x,-z) (+x,-z)
//     ['war', 'outpost:<id>', stage, fire, x, y, z]        with it: the big fire and the smoke column (fx/wardamage.js)
import {
  AIR, BEDROCK, CORRUGATED_STEEL, FLUID_BLOCKS, MC_GLOWSTONE, MC_GOLD, MOLTEN, PALE, RUST, SCORCHED_EARTH, SOOT_BRICK, STRUCTURE_GROUND,
} from '../../../../../shared/world/blocks.js';
import { FOLIAGE, solid } from './site.js';

export const WRECK = Object.freeze({ resendMs: 5000, keep: 10, radius: 6.2, tall: 7, reach: 3 });
/** The blocks a fabricator is made of. */
export const OWN = new Set([SOOT_BRICK, PALE, MC_GOLD, MOLTEN, MC_GLOWSTONE, RUST, CORRUGATED_STEEL]);
const SCRAP = [SOOT_BRICK, SOOT_BRICK, RUST, PALE, CORRUGATED_STEEL, MC_GOLD];
const CORNERS = [[1, 1], [-1, 1], [-1, -1], [1, -1]];

/** Height of the ruined wall over (dx, dz) of the kiln's 7 x 7 ring, 0 for none. `roll` 0..1 makes it ragged. */
export function wallHeight(dx, dz, corner, roll) {
  if (Math.max(Math.abs(dx), Math.abs(dz)) !== 3) return 0;
  const [cx, cz] = CORNERS[corner], tall = Math.hypot(dx - cx * 3, dz - cz * 3), far = Math.hypot(dx + cx * 3, dz + cz * 3);
  const h = Math.max(WRECK.tall - tall * 1.25, 3.4 - far * 1.3, 0.4);
  return Math.max(0, Math.round(h + roll * 1.7 - 0.5));
}

/**
 * The voxel edits [x, y, z, block] that turn the fabricator `rec` into its wreck.
 * `at` = { block(x, y, z), owned(x, y, z), topOf(x, z, from) }; RULES is OUTPOST_RULES.
 */
export function wreckEdits(rec, RULES, at, rand) {
  const { cx, cz, y0, corner } = rec, R = WRECK.radius, reach = Math.ceil(R + WRECK.reach), edits = [];
  const floors = new Map();
  const free = (x, y, z) => { const id = at.block(x, y, z); return id !== BEDROCK && !FLUID_BLOCKS.has(id) && !at.owned(x, y, z); };
  for (let z = cz - reach; z <= cz + reach; z++) {
    for (let x = cx - reach; x <= cx + reach; x++) {
      const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
      if (d > R + WRECK.reach) continue;
      if (Math.abs(dx) <= RULES.half && Math.abs(dz) <= RULES.half) {
        // The kiln: ragged walls on the plinth, everything above them gone.
        const wall = wallHeight(dx, dz, corner, rand());
        for (let y = y0 + RULES.height + 2; y >= y0; y--) {
          if (!free(x, y, z)) continue;
          const dy = y - y0, id = at.block(x, y, z);
          const want = dy === 0 ? (Math.abs(dx) === 4 || Math.abs(dz) === 4) && rand() < 0.35 ? AIR : null
            : dy <= wall ? null : AIR;
          if (want === AIR) { if (id !== AIR && (OWN.has(id) || FOLIAGE.has(id))) edits.push([x, y, z, AIR]); continue; }
          const roll = rand();
          edits.push([x, y, z, dy > 0 && roll < 0.07 ? MOLTEN : roll < 0.2 ? RUST : roll < 0.27 && dy > 2 ? PALE : SOOT_BRICK]);
        }
        // The hearth: a pool of melt with crusts on it.
        if (Math.abs(dx) <= 2 && Math.abs(dz) <= 2) {
          edits.push([x, y0, z, rand() < 0.55 ? MOLTEN : SOOT_BRICK]);
          if (rand() < 0.3) edits.push([x, y0 + 1, z, rand() < 0.4 ? RUST : SOOT_BRICK]);
        }
        continue;
      }
      let top = at.topOf(x, z, y0 + 3);
      if (top < 1 || !STRUCTURE_GROUND.has(at.block(x, top, z)) || at.owned(x, top, z)) continue;
      // A shallow trench around it, burnt ground beyond.
      if (d <= R - 0.8 && top > 1 && solid(at.block(x, top - 1, z))) { edits.push([x, top, z, AIR]); top--; }
      floors.set(x + z * 4096, top);
      if (d <= R + 0.5 || rand() < 0.75 - (d - R) * 0.22) edits.push([x, top, z, d < R && rand() < 0.06 ? MOLTEN : SCORCHED_EARTH]);
    }
  }
  const drop = (x, z, height, pick) => {
    const top = floors.get(x + z * 4096);
    if (top !== undefined) for (let k = 1; k <= height; k++) edits.push([x, top + k, z, pick()]);
  };
  const scrap = () => SCRAP[Math.floor(rand() * SCRAP.length)];
  for (let i = 0; i < 14; i++) {
    const a = rand() * Math.PI * 2, d = 5 + rand() * (R - 2.5);
    const x = Math.round(cx + Math.cos(a) * d), z = Math.round(cz + Math.sin(a) * d);
    drop(x, z, rand() < 0.3 ? 2 : 1, scrap);
    if (rand() < 0.6) drop(x + (rand() < 0.5 ? 1 : -1), z, 1, scrap);
  }
  return edits;
}
