// DRESS: render-only trim glued to the faces of built blocks (bldg-study plan, package D1).
//
// Rules read only block ids and neighbours, so every site that is built from the usual wall, roof and glass blocks
// is dressed without authoring: window frames with mullions and shutters, sills, lintels, door and arch surrounds,
// wall caps, plinth ledges, roof eaves with a gutter and corner quoins. It is for the walls that stay plain 1 m
// cubes; cells that are shaped, damaged or carry a mesh piece are left alone (they have their own picture).
//
// Contract (what `node tools/dress-mesh-time.mjs` checks over both maps, exit 1 on a violation):
//  - Nothing is collidable and nothing reaches further than MAX_OUT metres off the block face it is glued to (the
//    picture-vs-collision budget is 0.125 m). A strip only extends past its own cell where the neighbour carries
//    it too (a wall cell with an open front that is not shaped, damaged or covered by a piece): no floating trim.
//  - The geometry joins the chunk's opaque bucket (same material, same light volume, no draw call), in the vertex
//    format of chunks.js. Pure data otherwise: no three.js.
//  - A rule reads cells within one block of the cell it dresses (a window run reads up to RUN cells along its own row
//    and column), so an edit that remeshes the neighbouring chunk (chunks.js applyBlockDelta) also refreshes the trim;
//    only a window that spans a chunk border can keep a stale shutter decision until its own chunk is rebuilt.
//  - Strips that run along a wall (eaves, gutters, caps, plinths) leave out the side faces between two cells that both
//    carry them: a run is one bar, not a row of boxes.
//  - Windows are decided per window, not per cell: a window with shutters has them on both sides over its whole
//    height, as one board (no seam where two cells meet).
//
// Cost and cut rule (2026-12-06, tools/dress-mesh-time.mjs, Mac, node, 9 reps): chunk remesh with pieces and trim
// 1.14-1.17x the base on Frontier HIGH, i.e. at the plan's limit of 1.15x (A/A within 1.5 %; the trim alone 1.11-1.13x
// over the pieces), 1.08-1.13x on Frontier LOW and Redrock. Every trim set changes pixels in
// at least one of the farm-wall and 40 m cameras (`dress-mesh-time.mjs sets`), so none was cut by that rule; quoins,
// caps, eaves and gutters were narrowed to where they read as such (see the rules below).
import {
  AIR, GLASS, BRICK, SOOT_BRICK, DUST_SANDSTONE, COBBLE_WALL, DUST_TRIM, WHITE_PLASTER, DUST_PLASTER, PALE, CONCRETE,
  ROOF, TERRACOTTA_ROOF, DUST_TILE, PLANK, TIMBER, DUST_WOOD, METAL, RUST, CORRUGATED_STEEL, TEAL_SIDING, YELLOW_SIDING,
} from '../../../shared/world/blocks.js';

/** Farthest a piece stands off the block face it is glued to (metres). */
export const MAX_OUT = 0.125;

/** Only the Conquest battlefields are dressed (every other map meshes exactly as before). */
export const DRESS_MAPS = Object.freeze(new Set(['frontier', 'redrock', 'fjord', 'longwatch']));

/**
 * Trim ring around the view, in chunks, per mode (chunks come into it once and keep their trim). Beyond about 50 m a
 * 0.1 m strip is a pixel or two at 1440 px; tools/dress-mesh-time.mjs measured the rings (radius 4 doubled the
 * village's added triangles for no visible gain). A caller may pass a wider ring (ULTRA).
 */
export const DRESS_RADIUS = Object.freeze({ lite: 2, full: 3 });

/** The trim sets, as bit flags; a mode is a set of them (`TRIM_MODES`). */
export const TRIM_SETS = Object.freeze({
  sills: 1, lintels: 2, jambs: 4, mullions: 8, shutters: 16, eaves: 32, gutters: 64,
  doorheads: 128, surrounds: 256, caps: 512, plinths: 1024, quoins: 2048,
});
const ALL = Object.values(TRIM_SETS).reduce((a, b) => a | b, 0);
/** 'lite' (LOW, MEDIUM, touch) leaves out what only reads at arm's length: mullions, gutters, quoins. */
export const TRIM_MODES = Object.freeze({
  full: ALL,
  lite: ALL & ~(TRIM_SETS.mullions | TRIM_SETS.gutters | TRIM_SETS.quoins),
});

/** Bit flags of a mode (`'full'`, `'lite'`) or of a list of set names (`['sills', ...]`); 0 for anything else. */
export function trimFlags(modeOrSets) {
  if (typeof modeOrSets === 'string') return TRIM_MODES[modeOrSets] ?? 0;
  if (!modeOrSets || typeof modeOrSets[Symbol.iterator] !== 'function') return 0;
  let flags = 0;
  for (const name of modeOrSets) flags |= TRIM_SETS[name] ?? 0;
  return flags;
}

// Block classes (bit flags). Only built materials: ground, rock, trees, sand never match.
const WALL = 1, ROOFING = 2, GLAZING = 4, STEEL = 8, PLASTERED = 16, MASONRY = 32, TIMBERED = 64, QUOINED = 128;
const CLASS = new Uint8Array(256);
for (const id of [WHITE_PLASTER, DUST_PLASTER, PALE, CONCRETE]) CLASS[id] |= WALL | PLASTERED;
// DUST_SANDSTONE is left out on Redrock (where it is also cap rock), but enabled on Ironfjord (dressed granite ashlar).
for (const id of [BRICK, SOOT_BRICK, COBBLE_WALL, DUST_TRIM]) CLASS[id] |= WALL | MASONRY;
for (const id of [PLANK, TIMBER, DUST_WOOD]) CLASS[id] |= WALL | TIMBERED;
for (const id of [CORRUGATED_STEEL, TEAL_SIDING, YELLOW_SIDING]) CLASS[id] |= WALL | STEEL;
// Plain steel is no wall (frames, gantries stay as they are) but it is solid for the rules that look beside an opening.
for (const id of [METAL, RUST]) CLASS[id] |= STEEL;
for (const id of [ROOF, TERRACOTTA_ROOF, DUST_TILE]) CLASS[id] |= ROOFING;
// Quoins dress the corners of rendered house walls only. On concrete (the stepped cooling tower), field stone and
// adobe trim every step corner became a speckle of sandstone blocks, and brick chimneys and pilasters a zipper.
for (const id of [WHITE_PLASTER, DUST_PLASTER, PALE]) CLASS[id] |= QUOINED;
CLASS[GLASS] |= GLAZING;

const FJORD_CLASS = CLASS.slice();
FJORD_CLASS[DUST_SANDSTONE] |= WALL | MASONRY;

/** Block ids the rules dress (non-zero entries; read only): the mesher lists such cells for `dressChunk({ cells })`. */
export const DRESSABLE = CLASS;
/** Per-map dress class table (Ironfjord adds dressed Nordic granite ashlar DUST_SANDSTONE as masonry). */
export const dressTable = (mapId = null) => (mapId === 'fjord' ? FJORD_CLASS : CLASS);

// Face frames of chunks.js FACES (origin corner o, edge directions u and v, normal n).
const FACES = [
  { n: [1, 0, 0], o: [1, 0, 1], u: [0, 0, -1], v: [0, 1, 0] },
  { n: [-1, 0, 0], o: [0, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [0, 1, 0], o: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0] },
  { n: [0, -1, 0], o: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { n: [0, 0, 1], o: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { n: [0, 0, -1], o: [1, 0, 0], u: [-1, 0, 0], v: [0, 1, 0] },
];
const SHADE = [0.76, 0.76, 1.0, 0.58, 0.84, 0.84];
const CORNER = [[0, 0], [1, 0], [1, 1], [0, 1]];
// Per face and corner, precomputed for box(): the corner as a fraction of the box (x, y, z), its shade (the lower edge
// of a side face sits in the shadow of its own overhang) and its uv; the axes the face's u and v run along.
const FACE_CORNERS = FACES.map((fd) => new Float64Array(CORNER.flatMap(([cu, cv]) => [0, 1, 2].map((k) => fd.o[k] + cu * fd.u[k] + cv * fd.v[k]))));
const FACE_SHADE = FACES.map((fd, f) => new Float64Array(CORNER.map(([, cv]) => SHADE[f] * (f !== 2 && f !== 3 && !cv ? 0.86 : 1))));
const FACE_U = FACES.map((fd) => fd.u.findIndex((v) => v !== 0));
const FACE_V = FACES.map((fd) => fd.v.findIndex((v) => v !== 0));
// The four wall faces: face index, outward normal (nx, nz), tangent (tx, tz) with t = (-nz, nx).
const SIDES = Object.freeze([[0, 1, 0], [1, -1, 0], [4, 0, 1], [5, 0, -1]]
  .map(([f, nx, nz]) => Object.freeze({ f, nx, nz, tx: -nz, tz: nx })));
const TOP = 1 << 2, BOTTOM = 1 << 3;
/** Window runs are read at most this far from a cell (cells). */
const RUN = 6;

function hash(x, y, z, salt) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(salt + 11, 144665);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const SHUTTER_TINTS = [[0.62, 0.8, 0.56], [0.55, 0.66, 0.78], [0.82, 0.64, 0.5], [0.7, 0.78, 0.6]];
const STONE_TINT = [1.1, 1.07, 1.0];
const DARK_TINT = [0.78, 0.74, 0.7];
const GUTTER_TINT = [0.62, 0.64, 0.68];

/**
 * Dress one chunk: the boxes go straight into `bucket` (the chunk's opaque bucket). Returns the number of boxes.
 *   gb(x, y, z)            block id as drawn (air for hidden cells)
 *   skip(x, y, z)          true for a cell that is shaped, damaged or carries a mesh piece; any coordinate
 *   piece(x, y, z)         true where a mesh piece draws (optional): no eave next to one, its plane would cross it
 *   cells                  optional flat [x, y, z, ...] of the chunk's cells with a DRESSABLE id, in the mesher's scan
 *                          order (y, z, x): the mesher lists them in its own pass, so the chunk is not scanned twice
 *   tileOf(id, f, x, y, z) the mesher's tile resolver, so per-map remaps apply to the trim as well
 *   lite / flags           the mode (`lite`), or explicit TRIM_SETS bits (`flags`, wins over `lite`)
 *   collect(box)           test hook: { set, id, min: [x, y, z], max: [x, y, z], face, cell: [x, y, z] } per box
 */
export function dressChunk({
  bucket, gb, x0, z0, first, last, skip, tileOf, lite = false, flags = null, collect = null, piece = null, cells = null,
  mapId = null,
}) {
  const on = flags ?? (lite ? TRIM_MODES.lite : TRIM_MODES.full);
  if (!on) return 0;
  const clsTable = dressTable(mapId);
  let boxes = 0;

  // The face being dressed: its wall plane, the tangent origin and the cell it belongs to.
  const fr = { f: 0, nx: 0, nz: 0, tx: 0, tz: 0, planeA: 0, sOrigin: 0, tSign: 0, nSign: 0, x: 0, y: 0, z: 0 };

  // The tiles of the cell being dressed, per block id and face (every box on a cell asks for the same few).
  const tileStamp = new Int32Array(256 * 8), tileMemo = new Int32Array(256 * 8);
  let stamp = 0;
  const size = [0, 0, 0];

  // One box [min, max] (absolute metres) in a block's material; `faces` is a 6-bit mask of the faces to draw.
  function box(set, id, minX, minY, minZ, maxX, maxY, maxZ, faces, tint) {
    boxes++;
    if (collect) collect({ set, id, min: [minX, minY, minZ], max: [maxX, maxY, maxZ], face: fr.f, cell: [fr.x, fr.y, fr.z] });
    const sizeX = maxX - minX, sizeY = maxY - minY, sizeZ = maxZ - minZ;
    size[0] = sizeX; size[1] = sizeY; size[2] = sizeZ;
    const { pos, nrm, col, uv, layer, aux, index } = bucket;
    for (let f = 0; f < 6; f++) {
      if (!(faces & (1 << f))) continue;
      const n = FACES[f].n, corners = FACE_CORNERS[f], shade = FACE_SHADE[f];
      const memo = id * 8 + f;
      let tile;
      if (tileStamp[memo] === stamp) tile = tileMemo[memo];
      else { tile = tileOf(id, f, fr.x, fr.y, fr.z); tileStamp[memo] = stamp; tileMemo[memo] = tile; }
      const base = bucket.verts;
      const spanU = Math.min(1, size[FACE_U[f]]), spanV = Math.min(1, size[FACE_V[f]]);
      // One call per attribute and face (the four corners at once).
      pos.push(
        minX + corners[0] * sizeX, minY + corners[1] * sizeY, minZ + corners[2] * sizeZ,
        minX + corners[3] * sizeX, minY + corners[4] * sizeY, minZ + corners[5] * sizeZ,
        minX + corners[6] * sizeX, minY + corners[7] * sizeY, minZ + corners[8] * sizeZ,
        minX + corners[9] * sizeX, minY + corners[10] * sizeY, minZ + corners[11] * sizeZ);
      nrm.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
      const k0 = shade[0], k1 = shade[1], k2 = shade[2], k3 = shade[3], r = tint[0], g = tint[1], bl = tint[2];
      col.push(k0 * r, k0 * g, k0 * bl, k1 * r, k1 * g, k1 * bl, k2 * r, k2 * g, k2 * bl, k3 * r, k3 * g, k3 * bl);
      uv.push(0, 1, spanU, 1, spanU, 1 - spanV, 0, 1 - spanV);
      layer.push(tile, tile, tile, tile);
      aux.push(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      bucket.verts += 4;
    }
  }

  /**
   * A strip on the face being dressed, in the wall's own frame: s along the tangent (0..1 across the cell, beyond it
   * over the neighbours), h up (0..1 over the cell, beyond it over the cells above and below), o out from the wall.
   * The face lying on the wall is never drawn.
   */
  function strip(set, s0, s1, h0, h1, o0, o1, bid, tint, faces = 63) {
    if (!(on & set)) return;
    const a0 = fr.planeA + fr.nSign * o0, a1 = fr.planeA + fr.nSign * o1;
    const t0 = fr.sOrigin + fr.tSign * s0, t1 = fr.sOrigin + fr.tSign * s1;
    const aLo = Math.min(a0, a1), aHi = Math.max(a0, a1), tLo = Math.min(t0, t1), tHi = Math.max(t0, t1);
    const mask = faces & ~(1 << (fr.f ^ 1));
    const y = fr.y;
    if (fr.nx !== 0) box(set, bid, aLo, y + h0, tLo, aHi, y + h1, tHi, mask, tint);
    else box(set, bid, tLo, y + h0, aLo, tHi, y + h1, aHi, mask, tint);
  }

  const solidAt = (x, y, z) => clsTable[gb(x, y, z)] !== 0;
  // A wall (or window) cell whose front is open and that has its own plain picture: trim can stand on it.
  const wallFront = (x, yy, z) => (clsTable[gb(x, yy, z)] & (WALL | GLAZING)) !== 0
    && gb(x + fr.nx, yy, z + fr.nz) === AIR && !skip(x, yy, z);
  // A pane of glass that is part of the window being dressed (same plane, plain, open front).
  const pane = (x, yy, z) => (clsTable[gb(x, yy, z)] & GLAZING) !== 0 && gb(x + fr.nx, yy, z + fr.nz) === AIR && !skip(x, yy, z);
  // The full-width strips that run along a wall (eave with its gutter, cap, plinth ledge): whether the cell at (x, y, z)
  // carries the same strip on the face being dressed. Where both neighbours carry it, the side faces between them are
  // hidden and left out (same profile, so the outer faces meet edge to edge).
  const dressable = (x, yy, z) => gb(x + fr.nx, yy, z + fr.nz) === AIR && !skip(x, yy, z);
  // A mesh piece within one cell: its roof plane or eave would cross a board here.
  const nearPiece = piece ? (x, yy, z) => {
    for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (piece(x + dx, yy + dy, z + dz)) return true;
    return false;
  } : () => false;
  // The eave of a roof: its lowest course, both straight down (a roof laid on a wall) and down the slope (a stair roof's
  // steps are not eaves: the next step lies in front of and below each of them). The rake steps of a gable count.
  const eaveAt = (x, yy, z) => (clsTable[gb(x, yy, z)] & ROOFING) !== 0 && !(clsTable[gb(x, yy - 1, z)] & ROOFING)
    && !(clsTable[gb(x + fr.nx, yy - 1, z + fr.nz)] & ROOFING) && dressable(x, yy, z) && !nearPiece(x, yy, z);
  // The top of a wall (a coping): two courses or more, not sheet steel (it has no coping), and nothing behind it one
  // course up, so the steps of a stepped mass (the cooling tower, terraces) are not capped one by one.
  const capAt = (x, yy, z) => {
    const cls = clsTable[gb(x, yy, z)];
    return (cls & WALL) !== 0 && !(cls & STEEL) && gb(x, yy + 1, z) === AIR && (clsTable[gb(x, yy - 1, z)] & WALL) !== 0
      && gb(x - fr.nx, yy + 1, z - fr.nz) === AIR && dressable(x, yy, z);
  };
  const plinthAt = (x, yy, z) => {
    const cls = clsTable[gb(x, yy, z)], up = clsTable[gb(x, yy + 1, z)];
    return (cls & WALL) !== 0 && (cls & MASONRY) !== 0 && (up & WALL) !== 0 && (up & (PLASTERED | TIMBERED)) !== 0
      && gb(x + fr.nx, yy + 1, z + fr.nz) === AIR && dressable(x, yy, z);
  };
  // A door or arch beside (x, yy, z) in direction `dir` along the face: an open cell with an open front and a lintel
  // (wall or glass) at most three courses up; a gap to the sky is a wall end, not an opening.
  const openingBeside = (x, yy, z, dir) => {
    const px = x + fr.tx * dir, pz = z + fr.tz * dir;
    if (gb(px, yy, pz) !== AIR || gb(px + fr.nx, yy, pz + fr.nz) !== AIR) return false;
    for (let k = 1; k <= 3; k++) {
      const up = gb(px, yy + k, pz);
      if (up !== AIR) return (clsTable[up] & (WALL | GLAZING)) !== 0;
    }
    return false;
  };
  const surroundAt = (x, yy, z, dir) => (clsTable[gb(x, yy, z)] & WALL) !== 0 && dressable(x, yy, z) && openingBeside(x, yy, z, dir);
  // Faces of a run strip: all but the side faces towards neighbours that carry the same strip.
  const runFaces = (carries) => {
    const { tx, tz, x, y, z } = fr;
    const right = tx > 0 ? 1 : tx < 0 ? 2 : tz > 0 ? 16 : 32;   // the face looking along +t
    const left = right === 1 ? 2 : right === 2 ? 1 : right === 16 ? 32 : 16;
    return 63 & ~(carries(x + tx, y, z + tz) ? right : 0) & ~(carries(x - tx, y, z - tz) ? left : 0);
  };
  // A wall corner that runs straight up: the cells above and below show the same two open faces.
  const straightCorner = (x, yy, z, nx, nz, tx, tz) => {
    for (const dy of [-1, 1]) {
      if (!(clsTable[gb(x, yy + dy, z)] & WALL)) return false;
      if (gb(x + nx, yy + dy, z + nz) !== AIR || gb(x + tx, yy + dy, z + tz) !== AIR) return false;
    }
    return true;
  };

  // One cell: every open wall face of it.
  const dressCell = (wx, y, wz, id) => {
    const cls = clsTable[id];
    if (!cls || skip(wx, y, wz)) return;
    const above = gb(wx, y + 1, wz), below = gb(wx, y - 1, wz);
    fr.x = wx; fr.y = y; fr.z = wz;
    stamp++;
    for (const side of SIDES) {
      const { f, nx, nz, tx, tz } = side;
      if (gb(wx + nx, y, wz + nz) !== AIR) continue;     // the face is covered
      fr.f = f; fr.nx = nx; fr.nz = nz; fr.tx = tx; fr.tz = tz;
      fr.planeA = nx !== 0 ? wx + (nx > 0 ? 1 : 0) : wz + (nz > 0 ? 1 : 0);
      fr.sOrigin = nx !== 0 ? (tz > 0 ? wz : wz + 1) : (tx > 0 ? wx : wx + 1);
      fr.tSign = nx !== 0 ? tz : tx;
      fr.nSign = nx !== 0 ? nx : nz;
      const outward = 1 << f;
      // Neighbours along the face.
      const Lx = wx - tx, Lz = wz - tz, Rx = wx + tx, Rz = wz + tz;
      const L = gb(Lx, y, Lz), R = gb(Rx, y, Rz);

      if (cls & GLAZING) {
        // ---- window: sill, lintel, frame, mullion cross, shutters. Decided over the whole window run.
        const noGlassAbove = !(clsTable[above] & GLAZING), noGlassBelow = !(clsTable[below] & GLAZING);
        const leftEnd = !(clsTable[L] & GLAZING), rightEnd = !(clsTable[R] & GLAZING);
        // A strip that runs on over a neighbour carries on only where that neighbour has a front of its own.
        const reachL = leftEnd && wallFront(Lx, y, Lz), reachR = rightEnd && wallFront(Rx, y, Rz);
        if (noGlassBelow && (clsTable[below] & WALL) && wallFront(wx, y - 1, wz)) {
          const rl = reachL && wallFront(Lx, y - 1, Lz), rr = reachR && wallFront(Rx, y - 1, Rz);
          strip(TRIM_SETS.sills, rl ? -0.1 : 0, rr ? 1.1 : 1, -0.07, 0.08, 0, MAX_OUT, DUST_SANDSTONE, STONE_TINT);
        }
        if (noGlassAbove && (clsTable[above] & WALL) && wallFront(wx, y + 1, wz)) {
          const rl = reachL && wallFront(Lx, y + 1, Lz), rr = reachR && wallFront(Rx, y + 1, Rz);
          strip(TRIM_SETS.lintels, rl ? -0.08 : 0, rr ? 1.08 : 1, 0.9, 1.1, 0, 0.1, DUST_SANDSTONE, STONE_TINT);
        }
        // Frames and boards run on from one cell of the window to the next: no cap faces between them.
        const run = (noGlassAbove ? 0 : TOP) | (noGlassBelow ? 0 : BOTTOM);
        const joined = 63 & ~run;
        if (leftEnd) strip(TRIM_SETS.jambs, 0.0, 0.09, 0.0, 1.0, 0, 0.06, TIMBER, DARK_TINT, joined);
        if (rightEnd) strip(TRIM_SETS.jambs, 0.91, 1.0, 0.0, 1.0, 0, 0.06, TIMBER, DARK_TINT, joined);
        // The mullion cross is two thin bars in front of the glass, their fronts only (a few centimetres deep, the
        // sides are a pixel at arm's length); the transom sits 5 mm behind the mullion so the crossing never flickers.
        strip(TRIM_SETS.mullions, 0.47, 0.53, 0.0, 1.0, 0, 0.035, TIMBER, DARK_TINT, outward);
        strip(TRIM_SETS.mullions, 0.0, 1.0, 0.47, 0.53, 0, 0.03, TIMBER, DARK_TINT, outward);
        if ((on & TRIM_SETS.shutters) && (leftEnd || rightEnd)) {
          // The window run: how far its panes go left, right, up and down.
          let lw = 0, rw = 0, yb = y, yt = y;
          while (lw < RUN && pane(wx - tx * (lw + 1), y, wz - tz * (lw + 1))) lw++;
          while (rw < RUN && pane(wx + tx * (rw + 1), y, wz + tz * (rw + 1))) rw++;
          while (yb > y - RUN && pane(wx, yb - 1, wz)) yb--;
          while (yt < y + RUN && pane(wx, yt + 1, wz)) yt++;
          const ax = wx - tx * lw, az = wz - tz * lw;           // the pane the run starts at (leftmost, lowest)
          if (hash(ax, yb, az, 3) < 0.55) {
            // Both sides of the window, over every row of it, need a plain wall with an open front.
            const bx = wx + tx * rw, bz = wz + tz * rw;
            let fits = true;
            for (let yy = yb; yy <= yt && fits; yy++) {
              fits = (clsTable[gb(ax - tx, yy, az - tz)] & WALL) !== 0 && wallFront(ax - tx, yy, az - tz)
                && (clsTable[gb(bx + tx, yy, bz + tz)] & WALL) !== 0 && wallFront(bx + tx, yy, bz + tz);
            }
            if (fits) {
              const tint = SHUTTER_TINTS[(hash(ax >> 2, 0, az >> 2, 9) * SHUTTER_TINTS.length) | 0];
              // One board over the window's height; the bottom and top rows leave a hand's width of wall.
              const h0 = y === yb ? 0.02 : 0, h1 = y === yt ? 0.98 : 1;
              const faces = 63 & ~((y === yb ? 0 : BOTTOM) | (y === yt ? 0 : TOP));
              if (leftEnd) strip(TRIM_SETS.shutters, -0.5, -0.04, h0, h1, 0, 0.065, TIMBER, tint, faces);
              if (rightEnd) strip(TRIM_SETS.shutters, 1.04, 1.5, h0, h1, 0, 0.065, TIMBER, tint, faces);
            }
          }
        }
        continue;
      }

      if (cls & ROOFING) {
        // ---- eave: fascia board on the lowest course; a gutter only where the eave runs level (a gable's rake
        // steps get the board alone)
        if ((on & (TRIM_SETS.eaves | TRIM_SETS.gutters)) && eaveAt(wx, y, wz)) {
          const faces = runFaces(eaveAt);
          strip(TRIM_SETS.eaves, 0.0, 1.0, 0.0, 0.17, 0, 0.085, TIMBER, DARK_TINT, faces);
          // A gutter is a channel: open at the top.
          if (faces !== 63) strip(TRIM_SETS.gutters, 0.0, 1.0, 0.02, 0.1, 0.085, MAX_OUT, METAL, GUTTER_TINT, faces & ~TOP);
        }
        continue;
      }

      if (!(cls & WALL)) continue;

      // ---- opening below (door, arch): lintel stone; opening beside: jamb
      const dFree = below === AIR && gb(wx + nx, y - 1, wz + nz) === AIR
        && solidAt(Lx, y - 1, Lz) && solidAt(Rx, y - 1, Rz);
      if (dFree && wallFront(wx, y, wz)) {
        const rl = (clsTable[L] & WALL) && wallFront(Lx, y, Lz), rr = (clsTable[R] & WALL) && wallFront(Rx, y, Rz);
        strip(TRIM_SETS.doorheads, rl ? -0.12 : 0, rr ? 1.12 : 1, 0.0, 0.16, 0, 0.1, DUST_SANDSTONE, STONE_TINT);
      }
      if (on & TRIM_SETS.surrounds) {
        // Over the opening's whole height, one stone band (no faces between the courses).
        for (const dir of [-1, 1]) {
          if (!openingBeside(wx, y, wz, dir)) continue;
          const faces = 63 & ~(surroundAt(wx, y + 1, wz, dir) ? TOP : 0) & ~(surroundAt(wx, y - 1, wz, dir) ? BOTTOM : 0);
          if (dir > 0) strip(TRIM_SETS.surrounds, 0.87, 1.0, 0.0, 1.0, 0, 0.08, DUST_SANDSTONE, STONE_TINT, faces);
          else strip(TRIM_SETS.surrounds, 0.0, 0.13, 0.0, 1.0, 0, 0.08, DUST_SANDSTONE, STONE_TINT, faces);
        }
      }

      // ---- cap on a wall that ends in the air; a ledge where another course stands on this one
      if (above === AIR) {
        if ((on & TRIM_SETS.caps) && capAt(wx, y, wz)) strip(TRIM_SETS.caps, 0.0, 1.0, 0.84, 1.0, 0, 0.1, id, STONE_TINT, runFaces(capAt));
      } else if ((clsTable[above] & WALL) && (clsTable[above] & (PLASTERED | TIMBERED)) && (cls & MASONRY)
        && gb(wx + nx, y + 1, wz + nz) === AIR) {
        if (on & TRIM_SETS.plinths) strip(TRIM_SETS.plinths, 0.0, 1.0, 0.86, 1.0, 0, 0.1, id, STONE_TINT, runFaces(plinthAt));
      }

      // ---- quoins on a corner of a house wall (three courses, and the wall runs on beside the corner: a one cell
      // pillar or chimney has edges, not corners)
      if ((on & TRIM_SETS.quoins) && (cls & QUOINED)) {
        if (gb(Rx, y, Rz) === AIR && (clsTable[L] & WALL) && straightCorner(wx, y, wz, nx, nz, tx, tz)) {
          const long = ((wx + y * 3 + wz) & 1) === 0;
          strip(TRIM_SETS.quoins, long ? 0.62 : 0.78, 1.0, 0.03, 0.97, 0, 0.045, DUST_SANDSTONE, STONE_TINT);
        }
        if (gb(Lx, y, Lz) === AIR && (clsTable[R] & WALL) && straightCorner(wx, y, wz, nx, nz, -tx, -tz)) {
          const long = ((wx + y * 3 + wz) & 1) === 1;
          strip(TRIM_SETS.quoins, 0.0, long ? 0.38 : 0.22, 0.03, 0.97, 0, 0.045, DUST_SANDSTONE, STONE_TINT);
        }
      }
    }
  };

  if (cells) {
    // The mesher listed the cells worth a look (DRESSABLE ids), in its own scan order.
    for (let i = 0; i < cells.length; i += 3) dressCell(cells[i], cells[i + 1], cells[i + 2], gb(cells[i], cells[i + 1], cells[i + 2]));
  } else {
    for (let y = first; y <= last; y++) {
      for (let lz = 0; lz < 16; lz++) {
        for (let lx = 0; lx < 16; lx++) {
          const id = gb(x0 + lx, y, z0 + lz);
          if (clsTable[id]) dressCell(x0 + lx, y, z0 + lz, id);
        }
      }
    }
  }
  return boxes;
}
