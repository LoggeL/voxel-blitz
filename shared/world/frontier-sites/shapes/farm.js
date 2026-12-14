// Shaped cells of Kestrel Farm (flag A):
// docs/voxel-shapes.md, "Authoring". Replace-only 0.25 m subblocks + 1:1
// snapped lattice-parts & revolve collision twins shared with
// `public/js/engine/mesh-pieces/sites/frontier-farm.js`.
//
// Features:
//   - Big Barn (`kestrel-barn`): smooth corrugated gable roof (`roofPitch` +
//     `roofSkins` mesh), 0.25 m `flight` entrance stairs, plank door/loft
//     reveals, cantilevered timber hay hoist beam, plank corner boards.
//   - Stone Barn (`kestrel-stone-barn`): smooth terracotta tiled gable roof,
//     `flight` entrance stairs, dressed stone quoins, cart-door reveals and
//     chamfered east firing-slot embrasures.
//   - Farmhouse: St. Aldric-grade plaster house with tiled gable roof + chimney
//     stub, `checkWindow`-safe recessed casement windows with stone sills/lintels
//     and olive shutters on yard faces, dressed quoins, door surrounds, bare
//     masonry patches, gable loft hatch, and 0.25 m interior plank stairs.
//   - Grain Silo: revolved cylindrical corrugated shaft with 3 raised rust hoops
//     and smooth domed cap (`revolve`), steel `ladderProfile` climb column,
//     lightning finial, and smooth angled `tube` auger into the stone barn.
//   - Windmill: 0.25 m tapered round cobble/plaster tower (`round`, keeping the
//     south doorway and recessed east glass window open), pitched terracotta cap
//     (`roofPitch` + `roofSkins`), and 45° lattice timber/plank X-sails.
//   - Yard: capped stone paddock walls (`coping` + sandstone capstones), slim
//     two-rail timber fences (`railFence`), and chamfered hay cart bed.
//
// Shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  BARRICADE, COBBLE_WALL, CORRUGATED_STEEL, DUST_SANDSTONE, GLASS, METAL, PALE, PLANK, RUST,
  SOOT_BRICK, TERRACOTTA_ROOF, TIMBER, WHITE_PLASTER,
} from '../../blocks.js';
import {
  Q, snap, createDraft, createShape, shapeHasMaterial,
  framedWindow, doorReveal, quoinStrip, weatheredPlaster,
  roofPitch, slopeShape, flight, embrasure, round, recessWindow, railFence,
  ladderProfile, revolveShellParts, applyLatticeParts, shapeEntrances,
} from '../../conquest-shape-shared.js';
import { lineCells } from '../props.js';

export const ENABLED = true;
/** Where this site writes: an inclusive voxel box. */
export const BOX = Object.freeze({ x0: 146, y0: 1, z0: 164, x1: 322, y1: 79, z1: 312 });

const TRIM = DUST_SANDSTONE;
const SHUTTER = BARRICADE;
const FRAME = TIMBER;

// Exact footprints from `shared/world/frontier-sites/farm.js`.
const BARN = Object.freeze({ minX: 196, minZ: 210, maxX: 218, maxZ: 228 });
const STONE_BARN = Object.freeze({ minX: 242, minZ: 208, maxX: 258, maxZ: 224 });
const HOUSE = Object.freeze({ minX: 198, minZ: 240, maxX: 212, maxZ: 254 });
const SILO = Object.freeze({ x: 229.5, z: 199.5, r: 4 });
const MILL = Object.freeze({ x: 270.5, z: 228.5, r: 3 });

const FARM_FENCES = Object.freeze([
  [[150, 168], [214, 168], [214, 226]],
  [[252, 174], [318, 174], [318, 226]],
  [[168, 266], [206, 266]],
]);

/** Pitched roof boxes shared 1:1 with `public/js/engine/mesh-pieces/sites/frontier-farm.js`. */
export const FARM_ROOF_BOXES = Object.freeze([
  Object.freeze({ id: 'kestrel-barn',       x0: BARN.minX - 1,       y0: 42, z0: BARN.minZ - 1,       x1: BARN.maxX + 1,       y1: 55, z1: BARN.maxZ + 1,       materials: Object.freeze([CORRUGATED_STEEL]), courses: false }),
  Object.freeze({ id: 'kestrel-stone-barn', x0: STONE_BARN.minX - 1, y0: 36, z0: STONE_BARN.minZ - 1, x1: STONE_BARN.maxX + 1, y1: 48, z1: STONE_BARN.maxZ + 1, materials: Object.freeze([TERRACOTTA_ROOF]),  courses: true }),
  Object.freeze({ id: 'kestrel-farmhouse',  x0: HOUSE.minX - 1,      y0: 35, z0: HOUSE.minZ - 1,      x1: HOUSE.maxX + 1,      y1: 46, z1: HOUSE.maxZ + 1,      materials: Object.freeze([TERRACOTTA_ROOF]),  courses: true }),
  Object.freeze({ id: 'kestrel-windmill',   x0: 267,                 y0: 45, z0: 225,                 x1: 274,                 y1: 49, z1: 232,                 materials: Object.freeze([TERRACOTTA_ROOF]),  courses: true }),
]);

/** Deterministic position hash in 0..1 (no RNG). */
function noise(x, y, z, salt = 0) {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1) ^ Math.imul(salt + 1, 0x2545f491);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Find the lowest layer holding `id` inside column `(x, z)` between `y0..y1`. */
function findBaseY(idAt, x, z, id, y0 = 15, y1 = 60) {
  for (let y = y0; y <= y1; y++) if (idAt(x, y, z) === id) return y;
  return null;
}

// -------------------------------------------------- 1:1 revolve & lattice parts
// Shared verbatim with `public/js/engine/mesh-pieces/sites/frontier-farm.js` so
// smooth mesh pieces and 0.25 m collision twins stay Gate G1 exact.

/**
 * Revolved cylindrical grain silo:
 *   - Four corrugated shaft tiers BETWEEN the three rust hoops (so shaft & hoop
 *     never overlap at the same y layer, and thickness 0.75 hugs the hollow
 *     1-voxel shell at r = 3.25..4.00 with zero air-floating inner face).
 *   - Three raised welded rust tension hoops (r = 4.375, covering the ring's
 *     RUST + inner CORRUGATED_STEEL cells cleanly at g + 6, g + 12, g + 18).
 *   - Smooth domed pale cap (`y = g + 23..g + 26`, solid profile matching the
 *     stacked PALE disks r = 3.3, 2.4, 1.5, 0.6).
 */
export function farmRevolveParts(idAt) {
  const parts = [];
  const siloY0 = findBaseY(idAt, Math.floor(SILO.x), Math.floor(SILO.z) + 4, CORRUGATED_STEEL, 25, 45);
  if (siloY0 !== null) {
    const g = siloY0 - 1;
    // Four non-overlapping corrugated shaft segments between the rust bands (y = g+1..g+22).
    // Inscribed radius 3.625 / thickness 0.25 hugs the hollow 1-voxel ring cleanly (Gate G1 0.00% holes);
    // the 3 outer cardinal columns get flush 0.25 m vertical rib seams in shapeSite, and +x holds the ladder.
    const tiers = [[1, 6], [7, 12], [13, 18], [19, 23]];
    for (const [a, b] of tiers) {
      parts.push(...revolveShellParts({
        cx: SILO.x, cz: SILO.z, y0: g + a,
        profile: [[3.625, 0], [3.625, b - a]],
        thickness: 0.25, section: 'round', grain: 1,
        id: [CORRUGATED_STEEL], mat: CORRUGATED_STEEL, group: 'silo',
      }));
    }
    // Three raised rust tension hoops at g + 6, g + 12, g + 18 (protruding 0.25 m past shaft).
    for (const band of [6, 12, 18]) {
      parts.push(...revolveShellParts({
        cx: SILO.x, cz: SILO.z, y0: g + band,
        profile: [[3.875, 0], [3.875, 1]],
        thickness: 0.25, section: 'round', grain: 1,
        id: [RUST], mat: RUST, group: 'silo',
      }));
    }
    // Smooth domed cap (y = g + 23..g + 26, inscribed inside the stacked PALE disks).
    parts.push(...revolveShellParts({
      cx: SILO.x, cz: SILO.z, y0: g + 23,
      profile: [[2.875, 0], [2.125, 1], [1.375, 2], [0.5, 3], [0, 4]],
      thickness: 0, section: 'round', grain: 1,
      id: [PALE], mat: PALE, group: 'silo-dome',
    }));
  }
  return parts;
}

/**
 * Cell-disjoint steel & timber lattice groups:
 *   - `silo-steel`: lightning finial rod on top of dome + smooth angled auger
 *     tube feeding into the stone barn loft.
 *   - `windmill-sails`: hub shaft, 4 exact 45° timber main spars, 4 parallel
 *     plank outer sail rails, 24 horizontal lattice plank cross-slats with real
 *     open gaps, plus top timber finial.
 */
export function farmSteelGroups(idAt) {
  const siloSteel = [];
  const siloY0 = findBaseY(idAt, Math.floor(SILO.x), Math.floor(SILO.z) + 4, CORRUGATED_STEEL, 25, 45);
  if (siloY0 !== null) {
    const g = siloY0 - 1;
    // Lightning rod finial (229, g+27..g+28, 199): 0.25 m square mast aligns cleanly on sub-voxel grid.
    siloSteel.push({
      kind: 'member',
      a: [snap(SILO.x), snap(g + 27), snap(SILO.z)],
      b: [snap(SILO.x), snap(g + 29), snap(SILO.z)],
      w: 0.25, h: 0.25, up: [0, 0, 1], id: [METAL], mat: METAL, group: 'silo-steel',
    });
    // Angled grain auger from silo upper band down into the stone barn loft.
    // Ends start outside the silo rust hoop so it shares zero cells with the silo revolve.
    siloSteel.push({
      kind: 'tube',
      a: [snap(233.5), snap(g + 18), snap(202.5)],
      b: [snap(242.5), snap(g + 8.5), snap(210.5)],
      r: 0.375, sides: 8, id: [RUST], mat: RUST, group: 'silo-steel', tone: 0.94,
    });
  }

  const windmillSails = [];
  const capY0 = findBaseY(idAt, Math.floor(MILL.x), Math.floor(MILL.z), TERRACOTTA_ROOF, 40, 55);
  if (capY0 !== null) {
    const g = capY0 - 17;
    const hx = Math.floor(MILL.x), hy = g + 17, hz = Math.floor(MILL.z) + 3;
    const cx = hx + 0.5, cy = hy + 0.5, cz = hz + 0.5;
    const spar = { id: [TIMBER, PLANK], mat: TIMBER, group: 'windmill-sails' };
    const slat = { id: [PLANK, TIMBER], mat: PLANK, group: 'windmill-sails', tone: 0.96 };
    // Horizontal hub shaft emerging from the south face of the cap.
    windmillSails.push({
      kind: 'member',
      a: [cx, cy, hz - 1], b: [cx, cy, cz + 0.25],
      w: 0.5, h: 0.5, up: [0, 1, 0], ...spar,
    });
    // Four 45° diagonal lattice sails: dark timber main spar, lighter plank outer rail, horizontal slats.
    for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      windmillSails.push({
        kind: 'brace',
        a: [cx, cy, cz],
        b: [cx + dx * 8.25, cy + dy * 8.25, cz],
        w: 0.25, h: 0.25, up: [0, 0, 1], ...spar,
      });
      windmillSails.push({
        kind: 'brace',
        a: [cx + dx * 4, cy + dy * 3, cz],
        b: [cx + dx * 9.125, cy + dy * 8.125, cz],
        w: 0.25, h: 0.25, up: [0, 0, 1], ...slat,
      });
      for (let k = 3; k <= 8; k++) {
        windmillSails.push({
          kind: 'member',
          a: [cx + dx * k, cy + dy * k, cz],
          b: [cx + dx * (k + 1), cy + dy * k, cz],
          w: 0.25, h: 0.25, up: [0, 1, 0], ...slat,
        });
      }
    }
    // Top timber spire finial above the windmill cap (270, g+25, 228).
    windmillSails.push({
      kind: 'member',
      a: [cx, g + 25, Math.floor(MILL.z) + 0.5],
      b: [cx, g + 26, Math.floor(MILL.z) + 0.5],
      w: 0.25, h: 0.25, up: [0, 0, 1], ...spar,
    });
  }

  return { siloSteel, windmillSails };
}

// -------------------------------------------------- roofs (with clean gables)

/** Whether a roof's courses climb along x (its eaves are the two x faces). */
function climbsAlongX(pass, b, mat) {
  const middle = Math.floor((b.minZ + b.maxZ) / 2);
  return pass.get(b.minX - 1, b.eave + 1, middle) === mat && pass.get(b.minX, b.eave + 2, middle) === mat;
}

/**
 * `roofPitch` over a gable roof box (matching St. Aldric's `village.js`):
 * plain 1-quarter verge overhangs on the two gable ends, full trim + rafter
 * tails in the middle, plus gable wall material painted onto the outer quarter
 * of roof cells sitting directly on the gable wall so the gable triangle reads
 * cleanly without stepped roof leaks.
 */
function pitchGableRoof(pass, b, { roofMat, ridgeMat, gableWallMat, gableSet }) {
  const alongX = climbsAlongX(pass, b, roofMat);
  const [x0, y0, z0, x1, y1, z1] = [b.minX - 1, b.eave + 1, b.minZ - 1, b.maxX + 1, b.ridge + 1, b.maxZ + 1];
  const written = new Map();
  const record = {
    get: pass.get, solid: pass.solid,
    put(x, y, z, shape) {
      const ok = pass.put(x, y, z, shape);
      if (ok) written.set(`${x},${y},${z}`, shape);
      return ok;
    },
  };
  const vergeOpts = { materials: roofMat, eave: 1, ridge: ridgeMat };
  const mainOpts = { materials: roofMat, eave: 2, ridge: ridgeMat, rafters: TIMBER, verge: TIMBER };
  const verges = alongX ? [[x0, y0, z0, x1, y1, z0], [x0, y0, z1, x1, y1, z1]] : [[x0, y0, z0, x0, y1, z1], [x1, y0, z0, x1, y1, z1]];
  for (const row of verges) roofPitch(pass, row, vergeOpts);
  roofPitch(record, alongX ? [x0, y0, z0 + 1, x1, y1, z1 - 1] : [x0 + 1, y0, z0, x1 - 1, y1, z1], mainOpts);

  const gables = alongX ? [[b.minZ, -1], [b.maxZ, 1]] : [[b.minX, -1], [b.maxX, 1]];
  for (const [line, out] of gables) {
    for (const [key, shape] of written) {
      const [x, y, z] = key.split(',').map(Number);
      if (shape.res !== Q || (alongX ? z : x) !== line || !gableSet.has(pass.get(x, y - 1, z))) continue;
      const face = out < 0 ? 0 : Q - 1, cells = shape.cells.slice();
      const at = (u, iy) => (alongX ? u + Q * (iy + Q * face) : face + Q * (iy + Q * u));
      for (let u = 0; u < Q; u++) {
        let top = Q - 1;
        while (top >= 0 && !cells[at(u, top)]) top--;
        for (let iy = 0; iy < top; iy++) if (cells[at(u, iy)] === roofMat) cells[at(u, iy)] = gableWallMat;
      }
      const filled = createShape(Q, cells);
      if (filled && filled.code !== shape.code && shapeHasMaterial(filled, roofMat)) pass.put(x, y, z, filled);
    }
  }
  return alongX;
}

/** A gable stub at the ridge ends: wall material under roof top, optional stone chimney. */
function ridgeStub(across, rise, roofMat, wallMat, ridgeMat, chimney) {
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) {
    for (let ix = 0; ix < Q; ix++) {
      const i = across === 0 ? ix : iz, other = across === 0 ? iz : ix;
      const h = rise > 0 ? i + 1 : rise < 0 ? Q - i : 1 + Math.min(i, Q - 1 - i) * 2;
      const shaft = chimney && i < 2 && other >= 1 && other <= 2;
      for (let iy = 0; iy < Q; iy++) {
        let material = iy >= h ? 0 : iy >= h - 2 ? roofMat : wallMat;
        if (shaft) material = iy === Q - 1 ? ridgeMat : TRIM;
        cells[ix + Q * (iy + Q * iz)] = material;
      }
      if (shaft && other === 1) cells[ix + Q * (0 + Q * iz)] = wallMat;
    }
  }
  return createShape(Q, cells);
}

function shapeRidgeEnds(pass, b, alongX, roofMat, wallMat, ridgeMat, chimney) {
  const across = alongX ? 0 : 2;
  const ends = alongX ? [b.minZ, b.maxZ] : [b.minX, b.maxX];
  for (let level = b.eave + 3; level <= b.ridge + 1; level++) {
    for (const line of ends) {
      for (let a = (alongX ? b.minX : b.minZ); a <= (alongX ? b.maxX : b.maxZ); a++) {
        const p = alongX ? [a, level, line] : [line, level, a];
        if (pass.get(...p) !== wallMat || pass.solid(p[0], level + 1, p[2])) continue;
        const step = (s) => { const n = [...p]; n[across] += s; return pass.solid(...n); };
        const rise = step(1) && step(-1) ? 0 : step(1) ? 1 : step(-1) ? -1 : 0;
        const stack = chimney && line === ends[1] && rise > 0;
        pass.put(...p, ridgeStub(across, rise, roofMat, wallMat, ridgeMat, stack));
      }
    }
  }
}

/** A lean-to overhang strip along a plasterHouse's gable ends. */
function leanTo(rise, mat) {
  const full = slopeShape(mat, rise);
  const cells = full.cells.slice();
  const climbIndex = (ix, iz) => {
    const i = rise[1] === 'x' ? ix : iz;
    return rise[0] === '+' ? i : Q - 1 - i;
  };
  for (let iz = 0; iz < Q; iz++) {
    for (let ix = 0; ix < Q; ix++) {
      const h = climbIndex(ix, iz) + 1;
      for (let iy = 0; iy < h - 2; iy++) cells[ix + Q * (iy + Q * iz)] = 0;
    }
  }
  return createShape(Q, cells);
}

function shapeLeanToStrips(pass, b, alongX, mat) {
  const y = b.eave + 1;
  const strips = alongX
    ? [[b.minZ - 1, '+z'], [b.maxZ + 1, '-z']].map(([line, rise]) => ({ rise, xs: [b.minX + 1, b.maxX - 1], line, alongX: true }))
    : [[b.minX - 1, '+x'], [b.maxX + 1, '-x']].map(([line, rise]) => ({ rise, xs: [b.minZ + 1, b.maxZ - 1], line, alongX: false }));
  for (const s of strips) {
    for (let u = s.xs[0]; u <= s.xs[1]; u++) {
      const [x, z] = s.alongX ? [u, s.line] : [s.line, u];
      if (pass.get(x, y, z) !== mat || pass.solid(x, y + 1, z)) continue;
      pass.put(x, y, z, leanTo(s.rise, mat));
    }
  }
}

// -------------------------------------------------- buildings

function shapeBigBarn(pass, draft, b) {
  const { minX: x0, minZ: z0, maxX: x1, maxZ: z1, floorY: y, eave } = b;
  const timberWalls = new Set([TIMBER]);
  // Wagon doors south & east, man doors north & west + loft windows (slim plank casings reuse canonical stamps).
  doorReveal(draft, pass, { face: '+z', line: z1, u0: x0 + 8, u1: x0 + 13, y0: y + 1, y1: y + 5, casing: PLANK, slim: true, wallIds: timberWalls });
  doorReveal(draft, pass, { face: '+x', line: x1, u0: z0 + 6, u1: z0 + 11, y0: y + 1, y1: y + 5, casing: PLANK, slim: true, wallIds: timberWalls });
  doorReveal(draft, pass, { face: '-z', line: z0, u0: x0 + 4, u1: x0 + 5, y0: y + 1, y1: y + 3, casing: PLANK, slim: true, wallIds: timberWalls });
  doorReveal(draft, pass, { face: '-x', line: x0, u0: z0 + 12, u1: z0 + 13, y0: y + 1, y1: y + 3, casing: PLANK, slim: true, wallIds: timberWalls });
  doorReveal(draft, pass, { face: '-x', line: x0, u0: z0 + 4, u1: z0 + 5, y0: y + 5, y1: y + 6, casing: PLANK, slim: true, wallIds: timberWalls });
  doorReveal(draft, pass, { face: '+z', line: z1, u0: x0 + 2, u1: x0 + 4, y0: y + 5, y1: y + 6, casing: PLANK, slim: true, wallIds: timberWalls });
  // Plank corner boards on timber walls.
  for (const [face, line, uL, uR] of [
    ['-z', z0, x0, x1], ['+z', z1, x0, x1], ['-x', x0, z0, z1], ['+x', x1, z0, z1],
  ]) {
    quoinStrip(draft, pass, { face, line, u: uL, edge: 'left', y0: y + 2, y1: eave, trim: PLANK, alternating: false, wallIds: timberWalls });
    quoinStrip(draft, pass, { face, line, u: uR, edge: 'right', y0: y + 2, y1: eave, trim: PLANK, alternating: false, wallIds: timberWalls });
  }
  // Cantilevered hay hoist beam jutting out at (x0+10..x0+11, eave+1, z1+2..z1+3): slim 0.5 m beam + pulley tip.
  for (const hx of [x0 + 10, x0 + 11]) {
    for (const hz of [z1 + 2, z1 + 3]) {
      if (pass.get(hx, eave + 1, hz) !== TIMBER) continue;
      draft.paint(hx, eave + 1, hz, (ix, iy, iz) => {
        const innerX = hx === x0 + 10 ? ix >= 2 : ix <= 1;
        if (!innerX) return 0;
        if (hz === z1 + 3 && iz >= 2 && iy <= 1) return METAL;
        return iy >= 2 ? TIMBER : 0;
      });
    }
  }
  // Gable corrugated steel roof + ridge ends.
  const alongX = pitchGableRoof(pass, b, {
    roofMat: CORRUGATED_STEEL, ridgeMat: RUST, gableWallMat: TIMBER, gableSet: timberWalls,
  });
  shapeRidgeEnds(pass, b, alongX, CORRUGATED_STEEL, TIMBER, RUST, false);
}

function shapeStoneBarn(pass, draft, b) {
  const { minX: x0, minZ: z0, maxX: x1, maxZ: z1, floorY: y } = b;
  const stoneWalls = new Set([COBBLE_WALL]);
  // Cart doors west & south -> dressed sandstone surrounds on stone courses, plank header on upper timber.
  doorReveal(draft, pass, { face: '-x', line: x0, u0: z0 + 6, u1: z0 + 9, y0: y + 1, y1: y + 4, casing: TRIM, slim: true, wallIds: stoneWalls });
  doorReveal(draft, pass, { face: '+z', line: z1, u0: x0 + 6, u1: x0 + 9, y0: y + 1, y1: y + 4, casing: TRIM, slim: true, wallIds: stoneWalls });
  // Dressed stone corner quoins on the 3-high fieldstone walls.
  for (const [face, line, uL, uR] of [
    ['-z', z0, x0, x1], ['+z', z1, x0, x1], ['-x', x0, z0, z1], ['+x', x1, z0, z1],
  ]) {
    quoinStrip(draft, pass, { face, line, u: uL, edge: 'left', y0: y + 1, y1: y + 3, trim: TRIM, alternating: false, wallIds: stoneWalls });
    quoinStrip(draft, pass, { face, line, u: uR, edge: 'right', y0: y + 1, y1: y + 3, trim: TRIM, alternating: false, wallIds: stoneWalls });
  }
  draft.commit();
  // East firing slots chamfered with embrasure.
  embrasure(pass, [x1, y + 2, z0 + 3, x1, y + 3, z0 + 4], { face: '+x', materials: COBBLE_WALL });
  embrasure(pass, [x1, y + 2, z1 - 4, x1, y + 3, z1 - 3], { face: '+x', materials: COBBLE_WALL });
  // Terracotta tiled gable roof.
  const alongX = pitchGableRoof(pass, b, {
    roofMat: TERRACOTTA_ROOF, ridgeMat: SOOT_BRICK, gableWallMat: TIMBER, gableSet: new Set([TIMBER]),
  });
  shapeRidgeEnds(pass, b, alongX, TERRACOTTA_ROOF, TIMBER, SOOT_BRICK, false);
}

function shapeFarmhouse(pass, draft, b) {
  const { minX: x0, minZ: z0, maxX: x1, maxZ: z1, floorY: y, eave } = b;
  const walls = new Set([WHITE_PLASTER, COBBLE_WALL]);
  // Interior 0.25 m plank stair flight against the south wall.
  flight(pass, [x0 + 2, y + 1, z1 - 2, x0 + 4, y + 4, z1 - 1], { rise: '+x', materials: PLANK });
  if (pass.get(x0 + 1, y + 1, z1 - 2) === PLANK) pass.put(x0 + 1, y + 1, z1 - 2, slopeShape(PLANK, '+z'));

  const faces = [
    { face: '-z', line: z0, u0: x0, u1: x1, shutters: SHUTTER }, // faces barn yard
    { face: '+z', line: z1, u0: x0, u1: x1, shutters: null },
    { face: '-x', line: x0, u0: z0, u1: z1, shutters: null },
    { face: '+x', line: x1, u0: z0, u1: z1, shutters: SHUTTER }, // faces flag yard
  ];
  for (const f of faces) {
    for (let u = f.u0 + 1; u < f.u1; u++) {
      const [wx, wz] = f.face[1] === 'z' ? [u, f.line] : [f.line, u];
      for (let yy = y + 1; yy <= eave; yy++) {
        if (pass.get(wx, yy, wz) !== GLASS) continue;
        let top = yy;
        while (top + 1 <= eave && pass.get(wx, top + 1, wz) === GLASS) top++;
        framedWindow(pass, draft, {
          face: f.face, line: f.line, u0: u, u1: u, y0: yy, y1: top,
          frame: FRAME, sill: TRIM, lintel: TRIM, shutters: f.shutters, wallIds: walls,
        });
        yy = top;
      }
    }
    const isOpen = (u) => {
      const [dx, dz] = f.face[1] === 'z' ? [u, f.line] : [f.line, u];
      return !pass.solid(dx, y + 1, dz) && !pass.solid(dx, y + 2, dz) && !pass.solid(dx, y + 3, dz);
    };
    for (let u = f.u0 + 1; u < f.u1; u++) {
      if (!isOpen(u)) continue;
      let last = u;
      while (last + 1 < f.u1 && isOpen(last + 1)) last++;
      doorReveal(draft, pass, { face: f.face, line: f.line, u0: u, u1: last, y0: y + 1, y1: y + 3, casing: TRIM, slim: true, wallIds: walls });
      u = last;
    }
    // Dressed sandstone corner quoins matching St. Aldric (full 4-quarter outer face of the corner column).
    const face = draft.wallFace({ side: f.face, line: f.line, start: f.u0, length: f.u1 - f.u0 + 1, base: y + 1, wallIds: walls });
    face.box(0, Q, Q, (eave - y + 1) * Q, TRIM);
    face.box((f.u1 - f.u0) * Q, (f.u1 - f.u0 + 1) * Q, Q, (eave - y + 1) * Q, TRIM);
    const uPatch = f.u0 + 2 + Math.floor(noise(f.u0, y, f.line, f.face.charCodeAt(1)) * (f.u1 - f.u0 - 4));
    weatheredPlaster(draft, pass, { face: f.face, line: f.line, u: uPatch, y: y + 2, underMat: COBBLE_WALL, variant: 0, wallIds: new Set([WHITE_PLASTER]) });
  }
  draft.commit();
  // Tiled gable roof with lean-to gable overhang strips and chimney stub.
  const alongX = climbsAlongX(pass, b, TERRACOTTA_ROOF);
  shapeLeanToStrips(pass, b, alongX, TERRACOTTA_ROOF);
  pitchGableRoof(pass, b, {
    roofMat: TERRACOTTA_ROOF, ridgeMat: SOOT_BRICK, gableWallMat: WHITE_PLASTER, gableSet: walls,
  });
  shapeRidgeEnds(pass, b, alongX, TERRACOTTA_ROOF, WHITE_PLASTER, SOOT_BRICK, true);
}

// -------------------------------------------------- yard walls, fences, windmill & silo

function shapePaddockWalls(pass, draft, kit) {
  const inside = ([x, z]) => x >= BOX.x0 && x <= BOX.x1 && z >= BOX.z0 && z <= BOX.z1;
  for (const f of kit.features) {
    if (f.kind !== 'cover' || f.cover !== 'stone wall' || !f.points.every(inside)) continue;
    for (let i = 1; i < f.points.length; i++) {
      for (const [x, z] of lineCells(f.points[i - 1][0], f.points[i - 1][1], f.points[i][0], f.points[i][1])) {
        const y = kit.top(x, z) + f.height;
        if (pass.get(x, y, z) !== COBBLE_WALL || pass.solid(x, y + 1, z)) continue;
        const alongX = pass.solid(x - 1, y, z) || pass.solid(x + 1, y, z) || pass.solid(x - 1, y - 1, z) || pass.solid(x + 1, y - 1, z);
        const n = Math.floor(noise(x, y, z, 3) * 6);
        if (n > 2) continue;
        draft.paint(x, y, z, (ix, iy, iz) => {
          if (iy < Q - 1) return undefined;
          const u = alongX ? ix : iz, across = alongX ? iz : ix;
          if ((across === 0 || across === Q - 1) && (u === n || (n === 2 && u === 3))) return 0;
          return u === n ? undefined : TRIM;
        });
      }
    }
  }
}

function shapeFarmFences(pass, kit) {
  for (const points of FARM_FENCES) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 1; i < points.length; i++) {
      for (const [x, z] of lineCells(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1])) {
        if (x < BOX.x0 || x > BOX.x1 || z < BOX.z0 || z > BOX.z1) continue;
        const g = kit.top(x, z);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
        z0 = Math.min(z0, z); z1 = Math.max(z1, z);
        y0 = Math.min(y0, g + 1); y1 = Math.max(y1, g + 2);
      }
    }
    if (x0 <= x1) railFence(pass, [x0, y0, z0, x1, y1, z1], { materials: [TIMBER, PLANK], style: 'fence', post: 2 });
  }
  const hitsBuilding = (x, z) => [BARN, STONE_BARN, HOUSE].some((b) => x >= b.minX - 2 && x <= b.maxX + 2 && z >= b.minZ - 2 && z <= b.maxZ + 2);
  for (const f of kit.features) {
    if (f.kind !== 'cover' || f.cover !== 'fence') continue;
    if (f.x < BOX.x0 + 2 || f.x > BOX.x1 - 2 || f.z < BOX.z0 + 2 || f.z > BOX.z1 - 2) continue;
    const x0 = Math.max(BOX.x0, Math.floor(f.x) - 14), x1 = Math.min(BOX.x1, Math.floor(f.x) + 14);
    const z0 = Math.max(BOX.z0, Math.floor(f.z) - 14), z1 = Math.min(BOX.z1, Math.floor(f.z) + 14);
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if (hitsBuilding(x, z)) continue;
        const g = kit.top(x, z);
        if (pass.get(x, g + 2, z) === PLANK || (pass.get(x, g + 1, z) === TIMBER && pass.get(x, g + 2, z) === TIMBER)) {
          railFence(pass, [x, g + 1, z, x, g + 2, z], { materials: [TIMBER, PLANK], style: 'fence', post: 2 });
        }
      }
    }
  }
}

export function shapeSite(pass, kit) {
  const idAt = (x, y, z) => (pass.solid(x, y, z) ? pass.get(x, y, z) : 0);
  const draft = createDraft(pass);

  // 1. Entrance stairs for both barns & farmhouse.
  shapeEntrances(pass, kit, BOX);

  // 2. Buildings: big barn, stone barn, plaster farmhouse.
  const within = (b) => b.minX >= BOX.x0 && b.maxX <= BOX.x1 && b.minZ >= BOX.z0 && b.maxZ <= BOX.z1;
  const buildings = kit.features.filter((f) => f.kind === 'building' && within(f));
  const bigBarn = buildings.find((b) => b.id === 'kestrel-barn');
  const stoneBarnB = buildings.find((b) => b.id === 'kestrel-stone-barn');
  const houseB = buildings.find((b) => b.minX === HOUSE.minX && b.minZ === HOUSE.minZ);

  if (bigBarn) { shapeBigBarn(pass, draft, bigBarn); draft.commit(); }
  if (stoneBarnB) shapeStoneBarn(pass, draft, stoneBarnB);
  if (houseB) shapeFarmhouse(pass, draft, houseB);

  // 3. Grain silo (revolve twin + ladderProfile + finial & auger lattice twin)
  //    & Windmill lattice X-sails (lattice twin).
  applyLatticeParts(pass, farmRevolveParts(idAt));
  const { siloSteel, windmillSails } = farmSteelGroups(idAt);
  applyLatticeParts(pass, siloSteel);
  applyLatticeParts(pass, windmillSails);

  const siloG = kit.top(SILO.x, SILO.z);
  const sx0 = Math.floor(SILO.x), sz0 = Math.floor(SILO.z);
  // External climb ladder flush against the r = 3.625 silo wall (ix = 0..1 -> x = 233.0..233.5, zero air gap!).
  for (let y = siloG + 1; y <= siloG + 22; y++) {
    if (pass.get(sx0 + 4, y, sz0) !== METAL) continue;
    draft.paint(sx0 + 4, y, sz0, (ix, iy, iz) => {
      if (ix > 1) return 0;
      if (iz === 0 || iz === Q - 1) return undefined; // vertical stiles flush to silo wall
      return ix === 1 && (iy === 1 || iy === 3) ? undefined : 0; // rungs on outer face of stiles
    });
  }
  // Flush 0.25 m corrugated seam pilasters on the 3 outer cardinal columns outside r = 3.625.
  for (let y = siloG + 1; y <= siloG + 22; y++) {
    if (pass.get(sx0 - 4, y, sz0) === CORRUGATED_STEEL) {
      draft.paint(sx0 - 4, y, sz0, (ix, iy, iz) => (ix === Q - 1 && iz >= 1 && iz <= 2 ? undefined : 0));
    }
    if (pass.get(sx0, y, sz0 - 4) === CORRUGATED_STEEL) {
      draft.paint(sx0, y, sz0 - 4, (ix, iy, iz) => (iz === Q - 1 && ix >= 1 && ix <= 2 ? undefined : 0));
    }
    if (pass.get(sx0, y, sz0 + 4) === CORRUGATED_STEEL) {
      draft.paint(sx0, y, sz0 + 4, (ix, iy, iz) => (iz === 0 && ix >= 1 && ix <= 2 ? undefined : 0));
    }
  }

  // 4. Windmill tapered cobble + plaster tower (2 clean stepped tiers for low distinct budget,
  //    keeping south doorway & east window open) + pitched terracotta cap (`roofPitch` -> `roofSkins`).
  const millG = kit.top(MILL.x, MILL.z);
  const mx = Math.floor(MILL.x), mz = Math.floor(MILL.z);
  round(pass, [mx - 3, millG + 1, mz - 3, mx + 3, millG + 16, mz + 3], {
    materials: [COBBLE_WALL, WHITE_PLASTER], mode: 'cylinder',
    cx: MILL.x, cz: MILL.z,
    r: (y) => (y < millG + 8 ? 2.5 : 2.25),
    grain: 1,
  });
  recessWindow(pass, [mx + 2, millG + 8, mz, mx + 3, millG + 9, mz], { face: '+x', frame: FRAME });
  roofPitch(pass, [mx - 3, millG + 17, mz - 3, mx + 3, millG + 18, mz + 3], {
    materials: TERRACOTTA_ROOF, eave: 2, ridge: SOOT_BRICK,
  });

  // 5. Paddock stone walls (capstones) & hay cart bed chamfer.
  shapePaddockWalls(pass, draft, kit);
  const cartG = kit.top(250, 228);
  for (let x = 248; x <= 252; x++) {
    for (let z = 228; z <= 230; z++) {
      if (pass.get(x, cartG + 1, z) !== PLANK) continue;
      const wheel = (x === 249 || x === 251) && (z === 228 || z === 230);
      draft.paint(x, cartG + 1, z, (ix, iy, iz) => {
        if (iy >= 2) return undefined;
        if (wheel) return (z === 228 ? iz === 0 : iz === Q - 1) ? TIMBER : 0;
        return 0;
      });
    }
  }
  draft.commit();

  // 6. Timber rail fences across the farm paddocks.
  shapeFarmFences(pass, kit);
}
