// Partition only the cells released this tick, after the last chance to
// restore support. Cells that touched at creak time may be disconnected now.
import { STRUCTURE_RULES, structureSpan } from '../../shared/structure.js';
import { STRUCTURE_GROUND, STRUCTURE_MATERIALS } from '../../shared/world/blocks.js';
import { pack } from './structure-field.js';

// Each map is strictly narrower than the 10-bit x/z fields. A step off the
// map cannot wrap onto a real cell in another row.
const UP = pack(0, 1, 0), SOUTH = pack(0, 0, 1);
const SIDES = [-1, 1, -SOUTH, SOUTH];
const keyOf = c => pack(c.x, c.y, c.z);

// A flood fill reaches a tower in diagonal slices. If such a slice is
// released by itself, the next one will fall straight through its base.
// For large free falls, list complete columns in the traversal order of
// their bases. The creak id excludes rebuilt cells and neighbouring falls.
export function releaseOrder({ keys, id, crush }, doomed, limit) {
  if (crush || keys.length <= limit) return keys.filter(key => doomed.get(key) === id);
  const ordered = [];
  for (const key of keys) {
    if (doomed.get(key) !== id || doomed.get(key - UP) === id) continue;
    for (let k = key; doomed.get(k) === id; k += UP) ordered.push(k);
  }
  return ordered;
}

// Keep small falls in one tick. For a larger one, carry the final partial
// column over to the next tick. A custom budget lower than the height of
// a column still needs to make progress.
export function releaseEnd({ keys, next, crush }, budget, limit) {
  const end = Math.min(next + budget, keys.length);
  if (crush || end === keys.length) return end;
  if (keys.length <= limit) return next;
  let cut = end;
  while (cut > next && keys[cut] === keys[cut - 1] + UP) cut--;
  return cut === next && budget === limit ? end : cut;
}

// Prefer two half roofs to a full panel plus a single strip at the edge.
// Thick pieces also need enough panels to distribute their volume: a
// breadth-first fill right up to the cap can leave disconnected slivers.
function panelSize(x, z, width, count) {
  let nx = Math.ceil(x / width), nz = Math.ceil(z / width);
  while (nx * nz < count && (nx < x || nz < z)) {
    if (x / nx >= z / nz) nx++;
    else nz++;
  }
  return [Math.ceil(x / nx), Math.ceil(z / nz)];
}

// A run moves as one part: a horizontal cut through a solid column would
// make its top plummet through the rubble of its own base. Only split an
// individual column if the configured chunk limit is lower than its height.
function verticalRuns(cells, byCell, limit, gapBelow) {
  const runs = [];
  for (const cell of cells) {
    const key = keyOf(cell);
    if (byCell.has(key - UP)) continue;
    let run;
    for (let k = key; byCell.has(k); k += UP) {
      const c = byCell.get(k);
      if (!run || run.cells.length === limit) {
        c.gap = gapBelow(c.x, c.y, c.z);
        run = { base: c, cells: [], taken: false };
        runs.push(run);
      }
      run.cells.push(c);
      byCell.set(k, run);
    }
  }
  return runs.sort((a, b) => a.base.gap - b.base.gap || keyOf(a.base) - keyOf(b.base));
}

/**
 * Give each contiguous vertical run its own clearance. Grow face-connected
 * panels from those due to touch first, so a staircase cannot chain a
 * sequence of small steps into one piece suspended far above the ground.
 * The spans are local to the panel, independent of world storage seams.
 *
 * cells are transient release records. Cache the clearance on them for the
 * subsequent sweep. Only one downward probe per exposed bottom face.
 */
export function fracturePanels(cells, rules, gapBelow) {
  if (cells.length < 2) return cells.length ? [cells] : [];
  const { step, minWidth, maxWidth } = rules.fracture ?? STRUCTURE_RULES.fracture;
  const byCell = new Map();
  let span = 0, minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const cell of cells) {
    byCell.set(keyOf(cell), cell);
    minX = Math.min(minX, cell.x); maxX = Math.max(maxX, cell.x);
    minZ = Math.min(minZ, cell.z); maxZ = Math.max(maxZ, cell.z);
    // Ground ids only enter a fall when the map classified them as masonry.
    span += STRUCTURE_GROUND.has(cell.t) ? STRUCTURE_MATERIALS.masonry.span : structureSpan(cell.t);
  }
  const width = Math.min(maxWidth, Math.max(minWidth, 1 + 2 * Math.round(span / cells.length)));
  const [widthX, widthZ] = panelSize(maxX - minX + 1, maxZ - minZ + 1, width, Math.ceil(cells.length / rules.maxChunkCells));
  const runs = verticalRuns(cells, byCell, rules.maxChunkCells, gapBelow);
  const groups = [];
  for (const seed of runs) {
    if (seed.taken) continue;
    seed.taken = true;
    const first = seed.base;
    let x0 = first.x, x1 = x0, z0 = first.z, z1 = z0;
    const maxDrop = first.gap ? first.gap + step : 0;
    const group = seed.cells;
    for (let i = 0; i < group.length && group.length < rules.maxChunkCells; i++) {
      const key = keyOf(group[i]);
      for (const side of SIDES) {
        const run = byCell.get(key + side);
        if (!run || run.taken || run.base.gap > maxDrop || run.cells.length + group.length > rules.maxChunkCells) continue;
        const c = run.base;
        if (c.x - x0 >= widthX || x1 - c.x >= widthX || c.z - z0 >= widthZ || z1 - c.z >= widthZ) continue;
        run.taken = true;
        x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x);
        z0 = Math.min(z0, c.z); z1 = Math.max(z1, c.z);
        group.push(...run.cells);
        if (group.length === rules.maxChunkCells) break;
      }
    }
    groups.push(group);
  }
  // When the room runs out of active chunks, animate the main panels and
  // let the small splinters use the cheaper crumble presentation.
  return groups.sort((a, b) => b.length - a.length);
}

/**
 * Mode-scripted falls and overloaded towers preserve their authored hinges,
 * whole-body lean and partition boundaries. An 8³ bin can exceed the chunk
 * limit, so subdivide even an entirely solid bin if necessary.
 */
export function rigidGroups(cells, limit) {
  if (cells.length <= limit) return cells.length ? [cells] : [];
  const bins = new Map(), groups = [];
  for (const c of cells) {
    const key = pack(c.x >> 3, c.y >> 3, c.z >> 3);
    let group = bins.get(key);
    if (!group || group.length === limit) {
      group = [];
      bins.set(key, group);
      groups.push(group);
    }
    group.push(c);
  }
  return groups.sort((a, b) => b.length - a.length);
}
