// Mesh pieces of Flag B: Solberg City West (`fjord`):
//  1. Smooth tapered square-pyramid Norwegian slate spire on the NW Civic Clock
//     Spire (`solberg-civic-spire`, via `spireParts` + `revolve.ringStacks` -> 0 orphans!)
//  2. Smooth pitched standing-seam patinated copper & dark slate penthouse crowns
//     (`solberg-east-north`, `solberg-vest-apartments`) and plaza fountain canopy
//     (`roofSkins` — flat high-rise roofs use CONCRETE/PALE/SOOT_BRICK so zero
//     flat-roof skips or orphans occur!)
//  3. Round dressed-granite Transit Plaza fountain pavilion (`revolve.well` at `WELL_AT`).

import { ROOF, TERRACOTTA_ROOF } from '../../../../../shared/world/blocks.js';
import { twinCells } from '../../../../../shared/world/lattice-parts.js';
import { VILLAGE_BUILDINGS } from '../../../../../shared/world/fjord-sites/village.js';
import { BOX, SPIRE_SEARCH, WELL_AT, spireParts } from '../../../../../shared/world/fjord-sites/shapes/village.js';
import { roofSkins } from '../roofs.js';
import { ringStacks, well } from '../revolve.js';

export const ENABLED = true;

/** Skip of a cell that keeps every face of its own (no material is replaced). */
const KEEP = Object.freeze(new Set());
/** Tile courses on outer mid-rise crowns in `'full'` tier (off: smooth planes, keeps tri budget lean). */
const OUTER_COURSES = false;
/** Pitched roof materials authored in Solberg City West (`ROOF` slate + `TERRACOTTA_ROOF` copper). */
const VILLAGE_ROOF_IDS = Object.freeze([ROOF, TERRACOTTA_ROOF]);

/** Search box of the ring-stack rule around the spire part (footprint + height, 1 cell margin). */
function spireBox(part) {
  const [ax, az] = part.axis;
  const r = Math.max(...part.profile.map((p) => p[0]));
  const top = part.y0 + part.profile[part.profile.length - 1][1];
  return {
    x0: Math.floor(ax - r) - 1,
    x1: Math.ceil(ax + r),
    z0: Math.floor(az - r) - 1,
    z1: Math.ceil(az + r),
    y0: Math.floor(part.y0),
    y1: Math.ceil(top),
  };
}

export function* addPieces(b, tier) {
  const courses = tier !== 'planes';

  // 1. Civic Clock Spire soaring tapered Norwegian slate spire (outer flanks + inner shell)
  if (b.want('spire')) {
    const [part] = spireParts((x, y, z) => b.world.getBlock(x, y, z), SPIRE_SEARCH);
    if (part) {
      b.group = 'spire';
      for (const cell of twinCells(b.world, [part]).cells.values()) {
        if (!cell.accepted) b.cover(cell.x, cell.y, cell.z, { faces: 0, inner: 0, mats: KEEP });
      }
      yield;
      ringStacks(b, spireBox(part), {
        ids: [ROOF],
        variant: 'square',
        courses: false,
        minHeight: 6,
        group: 'spire',
        pick: 'top',
      });
    }
  }
  yield;

  // 2. Smooth pitched roofs on crowned mid-rise/commercial blocks (`TERRACOTTA_ROOF` copper + `ROOF` slate)
  if (b.want('roof')) {
    for (const spec of VILLAGE_BUILDINGS) {
      if (spec.tier !== 'outer' || !spec.roofMat) continue;
      const box = {
        x0: spec.r.minX - 2, x1: spec.r.maxX + 2,
        z0: spec.r.minZ - 2, z1: spec.r.maxZ + 2,
        y0: BOX.y0, y1: BOX.y1,
      };
      yield* roofSkins(b, box, { courses: courses && OUTER_COURSES, materials: VILLAGE_ROOF_IDS, group: 'roof' });
    }
    yield* roofSkins(b, BOX, { courses, materials: VILLAGE_ROOF_IDS, group: 'roof' });
  }
  yield;

  // 3. Dressed granite Transit Plaza fountain pavilion (round stone kerb + capstones + canopy posts)
  if (b.want('well')) well(b, WELL_AT, { courses });
}
