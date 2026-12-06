// Mesh pieces of St. Aldric (frontier, package S-FB of _meta/bldg-study/plan.md): the tiled roofs of church and houses
// (the six houses on the square and the sixteen on the hill), the spire and the well.
//
// Everything is read from the site's shape file (shared/world/frontier-sites/shapes/village.js) and the cells:
//   - spire: `spireParts` gives the same parts list the twin was written from (a square pyramid inside the tile
//     rings); the ring-stack rule (revolve.js) draws its flanks, inner shell and tip from the twin's cells, in a box
//     taken from the part. A ring cell the twin could not shape (a protected cell: the belfry ladder's support column
//     reaches the spire's foot) keeps its whole cube in view: it is covered first with a skip that hides nothing, so the
//     rule leaves it as it is. No list (the rings changed): no spire piece, the cells show.
//   - roofs: the roof rule (roofs.js); every shaped roof becomes tiled planes. The sixteen hill houses (VILLAGE_LOTS)
//     go first and draw plain planes in every tier (HILL_COURSES): side by side at 25 m the tile texture already reads
//     as courses, and courses cost three times the triangles (Frontier 'full': 134 k piece triangles and 12 MB store
//     with them, about 80 k and 7 MB without). The square's houses and the church keep their courses in 'full'.
//   - well: the ring-stack rule at `WELL_AT` (the kerb layer is found in the column).
// Order matters: the spire covers its ring cells first, so the roof rule leaves them alone.

import { roofSkins } from '../roofs.js';
import { spire, well } from '../revolve.js';
import { twinCells } from '../../../../../shared/world/lattice-parts.js';
import { BOX, SPIRE_SEARCH, WELL_AT, spireParts } from '../../../../../shared/world/frontier-sites/shapes/village.js';
import { VILLAGE_LOTS } from '../../../../../shared/world/frontier-sites/village.js';

export const ENABLED = true;

/** The skip of a cell that keeps every face of its own (no material is replaced). */
const KEEP = Object.freeze(new Set());
/** Tile courses on the hill houses' roofs in the 'full' tier (off: planes, see the header). */
const HILL_COURSES = false;

/** The search box of the ring-stack rule around a spire part: its square footprint and height, one cell of margin. */
function spireBox(part) {
  const [ax, az] = part.axis, r = Math.max(...part.profile.map((p) => p[0]));
  const top = part.y0 + part.profile[part.profile.length - 1][1];
  return {
    x0: Math.floor(ax - r) - 1, x1: Math.ceil(ax + r), z0: Math.floor(az - r) - 1, z1: Math.ceil(az + r),
    y0: Math.floor(part.y0), y1: Math.ceil(top),
  };
}

export function* addPieces(b, tier) {
  const courses = tier !== 'planes';
  if (b.want('spire')) {
    const [part] = spireParts((x, y, z) => b.world.getBlock(x, y, z), SPIRE_SEARCH);
    if (part) {
      b.group = 'spire';
      for (const cell of twinCells(b.world, [part]).cells.values()) {
        if (!cell.accepted) b.cover(cell.x, cell.y, cell.z, { faces: 0, inner: 0, mats: KEEP });
      }
      yield;
      spire(b, spireBox(part), { courses });
    }
  }
  yield;
  if (b.want('roof')) {
    for (const lot of VILLAGE_LOTS) {
      const box = { x0: lot.minX - 1, x1: lot.maxX + 1, z0: lot.minZ - 1, z1: lot.maxZ + 1, y0: BOX.y0, y1: BOX.y1 };
      yield* roofSkins(b, box, { courses: courses && HILL_COURSES });
    }
    yield* roofSkins(b, BOX, { courses });
  }
  yield;
  if (b.want('well')) well(b, WELL_AT, { courses });
}
