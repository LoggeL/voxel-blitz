/**
 * WATERWORLD dressing on top of the compiled BSP voxels (JS post-processing,
 * shared by the server, prediction and rendering):
 *
 * - glass skylight bays in the two-course hall roof, so daylight and the sky
 *   reach the pools;
 * - the original furniture props (lockers, vending machines, crates, tables,
 *   benches, barrels, tanks) as real voxels, so what looks like cover is cover;
 * - authored cover at the spawn-side sight lines: palm planters on the deck
 *   and the pool islands, snack kiosks, lifeguard stations and foam mat stacks.
 *
 * Every piece is a few axis-aligned boxes of blocks the compiled map does not
 * use elsewhere in this shape; public/js/engine/waterworld-details.js draws a
 * detailed model over exactly those cells and falls back to the raw voxels
 * as soon as one of them is damaged. A piece is only placed when all its cells
 * are air on solid ground and it keeps spawns, doors, trap buttons, the portal
 * and the flume bores clear.
 */
import {
  ACCENT, AIR, BRICK, CONCRETE, GLASS, METAL, PLANK, POOL_PANEL, WOOD, isSolidBlock,
} from './blocks.js';
import { WATERWORLD_ANCHORS, WATERWORLD_DIMENSIONS, WATERWORLD_RLE } from './waterworld-data.js';

/** Roof courses the skylights open, and the glass bays as [z0, z1) bands. */
export const WATERWORLD_SKYLIGHTS = Object.freeze({
  layers: Object.freeze([34, 35]),
  x: Object.freeze([6, 194]),
  bands: Object.freeze([[27, 33], [52, 58], [72, 78], [90, 96], [105, 111], [121, 127]].map((b) => Object.freeze(b))),
  /** Every `mullion`th column stays solid cladding. */
  mullion: 8,
});

/** Authored cover: [kind, x, z] footprint origin; y is the floor found under it. */
const COVER = Object.freeze([
  // Poolside promenade between the foyer glazing and the wave pool.
  ['palm', 36, 110], ['palm', 50, 111], ['mats', 60, 111], ['palm', 76, 111], ['palm', 92, 111],
  ['tower', 103, 110], ['palm', 118, 111], ['palm', 134, 111], ['palm', 146, 111],
  // Cafe side of the foyer concourse.
  ['kiosk', 56, 124], ['kiosk', 131, 121], ['tower', 70, 125], ['mats', 88, 123],
  // West deck, changing-room side and the north-west corner.
  ['palm', 44, 106], ['palm', 30, 95], ['palm', 34, 104], ['palm', 31, 59], ['tower', 35, 51], ['mats', 29, 45],
  // South-east hall.
  ['palm', 184, 93], ['mats', 180, 118],
  // Palms on the pool islands.
  ['islandPalm', 69, 51], ['islandPalm', 70, 66], ['islandPalm', 138, 71], ['islandPalm', 148, 73],
  ['islandPalm', 100, 77], ['islandPalm', 120, 78], ['islandPalm', 114, 90],
  ['islandPalm', 73, 72], ['islandPalm', 110, 90],
  // Cover in front of the most exposed spawns.
  ['palm', 68, 47], ['palm', 37, 86], ['kiosk', 109, 121],
  ['mats', 172, 98], ['mats', 186, 56], ['stack', 149, 61], ['stack', 107, 11],
]);

/** Footprint and boxes of each authored kind, relative to its origin on the floor. */
const COVER_SHAPES = Object.freeze({
  // A 2 x 2 planter (crouch cover) with a palm trunk on its far corner.
  palm: { w: 2, d: 2, h: 5, ring: 1, boxes: [[0, 0, 0, 2, 1, 2, BRICK], [1, 1, 1, 1, 4, 1, WOOD]] },
  islandPalm: { w: 1, d: 1, h: 5, ring: 1, boxes: [[0, 0, 0, 1, 5, 1, WOOD]] },
  kiosk: { w: 4, d: 2, h: 2, ring: 1, boxes: [[0, 0, 0, 4, 2, 2, PLANK]] },
  tower: { w: 2, d: 2, h: 2, ring: 1, boxes: [[0, 0, 0, 2, 2, 2, CONCRETE]] },
  mats: { w: 3, d: 2, h: 2, ring: 1, boxes: [[0, 0, 0, 3, 2, 2, ACCENT]] },
  // The narrow raised decks take a square mat stack against the edge.
  stack: { w: 2, d: 2, h: 2, ring: 0, boxes: [[0, 0, 0, 2, 2, 2, ACCENT]] },
});

/** Compiled prop kinds: voxel height and material. */
const PROP_SHAPES = Object.freeze({
  vending: [2, METAL], locker: [2, METAL], tank: [3, METAL], generator: [2, METAL], shelf: [2, METAL],
  barrel: [1, METAL], bin: [1, METAL], crate: [1, PLANK], table: [1, PLANK], bench: [1, PLANK], desk: [1, PLANK],
});

function decodeCompiled() {
  const { sx, sy, sz } = WATERWORLD_DIMENSIONS;
  const blocks = new Uint8Array(sx * sy * sz);
  const rle = atob(WATERWORLD_RLE);
  let cursor = 0;
  for (let i = 0; i < rle.length; i += 3) {
    const count = rle.charCodeAt(i) | (rle.charCodeAt(i + 1) << 8);
    blocks.fill(rle.charCodeAt(i + 2), cursor, cursor + count);
    cursor += count;
  }
  return blocks;
}

/** Cells a placement must never take: spawns, doorways, buttons, the portal, flume bores. */
function keepClear() {
  const spawns = [WATERWORLD_ANCHORS.spawns.fun, WATERWORLD_ANCHORS.spawns.alpha,
    WATERWORLD_ANCHORS.spawns.bravo, WATERWORLD_ANCHORS.spawns.ttt].flat()
    // Anchors are [x, z, floorY]; the body stands one voxel above the floor.
    .map(([x, z, floorY]) => [x, floorY + 1, z]);
  const doors = WATERWORLD_ANCHORS.props.doors;
  // Trap buttons of shared/world/traps.js (waterworld), used from the cell beside them.
  const buttons = [[193, 11, 10], [185, 11, 24], [183, 11, 22]];
  const portals = WATERWORLD_ANCHORS.portals;
  const bores = (WATERWORLD_ANCHORS.slides || []).flatMap((slide) => {
    const points = [];
    for (let i = 0; i + 1 < slide.path.length; i++) {
      const a = slide.path[i], b = slide.path[i + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * 2));
      for (let s = 0; s <= steps; s++) points.push(a.map((v, k) => v + (b[k] - v) * s / steps));
    }
    return points;
  });
  return (x, y, z) => spawns.some(([sx, sy, sz]) => Math.abs(sx - x) <= 1 && Math.abs(sz - z) <= 1 && y >= sy - 1 && y <= sy + 2)
    || doors.some(([dx, dy, dz]) => Math.hypot(x + 0.5 - dx, z + 0.5 - dz) < 1.6 && y + 1 > dy - 0.5 && y < dy + 3)
    || buttons.some(([bx, by, bz]) => Math.abs(bx - x) <= 1 && Math.abs(bz - z) <= 1 && Math.abs(by - y) <= 1)
    || portals.some((p) => x + 1 > p.minX && x < p.maxX && z + 1 > p.minZ && z < p.maxZ && y + 1 > p.minY && y < p.maxY)
    || bores.some(([px, py, pz]) => Math.hypot(x + 0.5 - px, z + 0.5 - pz) < 2 && Math.abs(y + 0.5 - py) < 2);
}

function plan() {
  const { sx, sy, sz } = WATERWORLD_DIMENSIONS;
  const blocks = decodeCompiled();
  const index = (x, y, z) => x + sx * (z + sz * y);
  const at = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz ? POOL_PANEL : blocks[index(x, y, z)]);
  const solid = (x, y, z) => isSolidBlock(at(x, y, z));
  const blocked = keepClear();
  const pieces = [];
  const fits = (boxes) => boxes.every(([x, y, z, w, h, d]) => {
    for (let ix = x; ix < x + w; ix++) for (let iz = z; iz < z + d; iz++) for (let iy = y; iy < y + h; iy++) {
      if (at(ix, iy, iz) !== AIR || blocked(ix, iy, iz)) return false;
    }
    return true;
  });
  const place = (piece) => {
    for (const [x, y, z, w, h, d, type] of piece.boxes) {
      for (let iy = y; iy < y + h; iy++) for (let iz = z; iz < z + d; iz++) for (let ix = x; ix < x + w; ix++) {
        blocks[index(ix, iy, iz)] = type;
      }
    }
    pieces.push(piece);
  };

  // Original props, lowest first so stacked tanks land on each other. The
  // compiler stores their model centre; the piece stands on the floor below.
  const props = [...WATERWORLD_ANCHORS.props.boxes].sort((a, b) => a[2] - b[2] || a[1] - b[1] || a[3] - b[3]);
  for (const [kind, cx, cy, cz, hx, , hz, yaw] of props) {
    const shape = PROP_SHAPES[kind];
    if (!shape) continue;
    const [h, type] = shape;
    const cos = Math.abs(Math.cos(yaw)), sin = Math.abs(Math.sin(yaw));
    const ex = cos * hx + sin * hz, ez = sin * hx + cos * hz;
    const span = (centre, half) => {
      let from = Math.ceil(centre - half - 0.5), to = Math.floor(centre + half - 0.5);
      if (to < from) from = to = Math.floor(centre);
      return [from, to - from + 1];
    };
    const [x, w] = span(cx, ex), [z, d] = span(cz, ez);
    let y = Math.min(sy - 4, Math.floor(cy));
    while (y > 1 && !solid(Math.floor(cx), y - 1, Math.floor(cz))) y--;
    let grounded = true;
    for (let ix = x; ix < x + w; ix++) for (let iz = z; iz < z + d; iz++) if (!solid(ix, y - 1, iz)) grounded = false;
    const boxes = [[x, y, z, w, h, d, type]];
    if (!grounded || !fits(boxes)) continue;
    // The model's front: the prop's local +x turned by its yaw.
    const face = [Math.round(Math.cos(yaw)), Math.round(-Math.sin(yaw))];
    place({ kind, x, y, z, w, h, d, face, boxes });
  }

  // Authored cover with a clear one-cell walkway all round each footprint.
  for (const [kind, x, z] of COVER) {
    const shape = COVER_SHAPES[kind];
    const { w, d, h, ring } = shape;
    let y = 9;
    while (y > 1 && !solid(x, y - 1, z)) y--;
    while (y < sy - 8 && solid(x, y, z)) y++;
    const boxes = shape.boxes.map(([ox, oy, oz, bw, bh, bd, type]) => [x + ox, y + oy, z + oz, bw, bh, bd, type]);
    let open = true;
    for (let ix = x - ring; ix < x + w + ring; ix++) for (let iz = z - ring; iz < z + d + ring; iz++) {
      if (!solid(ix, y - 1, iz) || at(ix, y, iz) !== AIR || at(ix, y + 1, iz) !== AIR) open = false;
    }
    if (!open || !fits(boxes)) continue;
    // Fronts face the pool hall: north from the south concourse, else south.
    place({ kind, x, y, z, w, h, d, face: z > 100 ? [0, -1] : [0, 1], boxes });
  }
  return Object.freeze(pieces.map((piece, id) => Object.freeze({
    id, kind: piece.kind, x: piece.x, y: piece.y, z: piece.z, w: piece.w, h: piece.h, d: piece.d,
    face: Object.freeze(piece.face), boxes: Object.freeze(piece.boxes.map((box) => Object.freeze(box))),
  })));
}

let planned = null;
/** The placed pieces, computed once from the compiled bytes. */
export function waterworldDressing() {
  return planned ??= plan();
}

/** How many authored cover pieces exist; the test checks that every one fits. */
export const WATERWORLD_COVER_COUNT = COVER.length;

/** Open the skylight bays and stamp every piece into a decoded Waterworld grid. */
export function dressWaterworld(blocks) {
  const { sx, sz } = WATERWORLD_DIMENSIONS;
  const index = (x, y, z) => x + sx * (z + sz * y);
  const { layers, x: [x0, x1], bands, mullion } = WATERWORLD_SKYLIGHTS;
  for (const [z0, z1] of bands) {
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
      if (x % mullion === 0 || !layers.every((y) => blocks[index(x, y, z)] === POOL_PANEL)) continue;
      for (const y of layers) blocks[index(x, y, z)] = GLASS;
    }
  }
  for (const piece of waterworldDressing()) {
    for (const [x, y, z, w, h, d, type] of piece.boxes) {
      for (let iy = y; iy < y + h; iy++) for (let iz = z; iz < z + d; iz++) {
        blocks.fill(type, index(x, iy, iz), index(x + w, iy, iz));
      }
    }
  }
}
