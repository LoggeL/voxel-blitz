// Shaped cells & 1:1 lattice/revolve twins of the Iron Bridge (flag C):
// docs/voxel-shapes.md, "Authoring". Replace-only 0.25 m micro-geometry over
// ../bridge.js (deck and bottom chord stay full blocks; coarse V2 hash & boat
// clearance under the bridge remain untouched).
//
// Exports:
//   - ENABLED, BOX, shapeSite(pass, kit) — standard Conquest shape-pass contract
//   - bridgeSteelParts()                 — exact 1:1 Iron Bridge bowstring truss
//                                          (`arch`) & water tower frame (`water-tower-frame`)
//   - bridgeRevolveParts()               — exact 1:1 revolved water tower tank & conical roof
//
// Generator / shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  BARRICADE, BRICK, COBBLE_WALL, CONCRETE, CORRUGATED_STEEL, DUST_SANDSTONE,
  GLASS, METAL, PLANK, RUST, TIMBER,
} from '../../blocks.js';
import { IRON_ARCH, IRON_BRIDGE } from '../../../conquest-bridge.js';
import {
  Q, chamferEdge, coping, corniceBand, courses,
  createDraft, createShape, doorReveal, flight, framedWindow, member, quoinStrip,
  revolveShellParts, wallCell, wallQ, writeParts,
} from '../../conquest-shape-shared.js';

export const ENABLED = true;
/** Where this site writes: an inclusive voxel box. */
export const BOX = Object.freeze({ x0: 336, y0: 1, z0: 336, x1: 432, y1: 79, z1: 432 });

const TRIM = DUST_SANDSTONE;
const BRICK_WALLS = Object.freeze(new Set([BRICK]));
const CONCRETE_SET = Object.freeze(new Set([CONCRETE]));

/** Water tower layout matching ../bridge.js WATER_TOWER (x=346.5, z=362.5, g=25). */
const WATER_TOWER = Object.freeze({ cx: 346.5, cz: 362.5, fx: 346, fz: 362, g: 25 });

/** Buildings matching ../bridge.js TOLL, WAREHOUSE, RUIN_W, RUIN_E. */
const TOLL = Object.freeze({ minX: 354, minZ: 364, maxX: 364, maxZ: 373, floorY: 25, eave: 33, ruined: false });
const WAREHOUSE = Object.freeze({ minX: 403, minZ: 394, maxX: 413, maxZ: 403, floorY: 25, eave: 33, ruined: true });
const RUINS = Object.freeze([
  Object.freeze({ minX: 352, minZ: 396, maxX: 362, maxZ: 406, floorY: 25 }),
  Object.freeze({ minX: 405, minZ: 361, maxX: 415, maxZ: 371, floorY: 25 }),
]);

// ------------------------------------------------ 1:1 lattice & revolve twins

/**
 * Smooth parabolic bowstring truss over the Iron Bridge deck:
 * 2 m riveted steel box-girder top chord segments following the exact continuous
 * arch parabola (zero vertical stair-step pegs on the steep flanks, 0 uncovered
 * chord cells), vertical steel hangers every 3 m, alternating rust diagonals,
 * overhead lateral crossbeams & X-bracing. Bottom chord (y0) stays protected.
 */
function bridgeArchParts() {
  const { x0, x1, zs, rise } = IRON_ARCH;
  const y0 = IRON_BRIDGE.deckY + 1;
  const centreX = IRON_BRIDGE.x;
  const half = (x1 - x0) / 2 + 0.5;
  const archRaw = (x) => rise * Math.max(0, 1 - ((x + 0.5 - centreX) / half) ** 2);
  const cellTop = (x) => y0 + Math.round(archRaw(x));
  const ySmooth = (x) => y0 + 0.5 + Math.round(archRaw(x) * 4) / 4;
  const chord = { id: [METAL, RUST], mat: METAL, group: 'arch' };
  const web = { id: [RUST, METAL], mat: RUST, group: 'arch', tone: 0.95 };
  const Z = zs.map((z) => z + 0.5);
  const parts = [];

  for (const z of Z) {
    // Continuous smooth parabolic box-girder top chord (18 clean 2 m segments)
    for (let x = x0; x < x1; x += 2) {
      const xB = Math.min(x1, x + 2);
      parts.push({
        kind: 'member',
        a: [x, ySmooth(x), z],
        b: [xB, ySmooth(xB), z],
        w: 0.5, h: 0.5, up: [0, 0, 1], ...chord,
      });
    }
    // Vertical steel hangers every 3 m
    for (let x = x0; x <= x1; x += 3) {
      const topY = ySmooth(x + 0.5);
      if (topY - y0 > 0.9) {
        parts.push({
          kind: 'member',
          a: [x + 0.5, y0 + 1, z],
          b: [x + 0.5, topY, z],
          w: 0.5, h: 0.5, up: [0, 0, 1], ...chord, tone: 0.95,
        });
      }
    }
    // Alternating rusted diagonal web braces
    for (let x = x0; x + 3 <= x1; x += 3) {
      const rising = ((x - x0) / 3) % 2 === 0;
      const a = [x + 0.5, (rising ? y0 : cellTop(x)) + 0.5, z];
      const b = [x + 3.5, (rising ? cellTop(x + 3) : y0) + 0.5, z];
      parts.push({ kind: 'brace', a, b, w: 0.25, h: 0.5, up: [0, 0, 1], ...web });
    }
  }
  // Overhead lateral bracing & portal X-brace where arch clears deck by 7 m
  for (let x = x0; x <= x1; x += 3) {
    if (cellTop(x) < y0 + 7) continue;
    parts.push({
      kind: 'member',
      a: [x + 0.5, cellTop(x) + 0.5, Z[0]],
      b: [x + 0.5, cellTop(x) + 0.5, Z[1]],
      w: 0.5, h: 0.5, up: [1, 0, 0], ...chord, tone: 0.95,
    });
  }
  const xa = x0 + 9, xb = x1 - 9;
  for (const [za, zb] of [[Z[0], Z[1]], [Z[1], Z[0]]]) {
    parts.push({
      kind: 'brace',
      a: [xa + 0.5, cellTop(xa) + 0.5, za],
      b: [xb + 0.5, cellTop(xb) + 0.5, zb],
      w: 0.5, h: 0.5, up: [0, 1, 0], ...web,
    });
  }
  return parts;
}

/**
 * Steelwork parts lists of the Iron Bridge site (shared 1:1 with
 * `public/js/engine/mesh-pieces/sites/frontier-bridge.js`):
 *   - `arch`: smooth parabolic bowstring truss over the C deck;
 *   - `waterTowerFrame`: the 4 steel legs, 2 ring girders, clean 1:2 diagonal
 *     braces, twin-stile exterior ladder, and roof finial of the water tower.
 * Returned as cell-disjoint groups so `drawPartsSteps` slices cleanly.
 */
export function bridgeSteelParts() {
  const arch = bridgeArchParts();

  const { fx, fz, g } = WATER_TOWER;
  const leg = { id: [METAL, RUST], mat: METAL, group: 'water-tower-frame' };
  const ring = { id: [RUST, METAL], mat: RUST, group: 'water-tower-frame', tone: 0.95 };
  const waterTowerFrame = [];

  // Four 0.5 m steel corner legs from ground (y=26) up to tank base (y=42)
  for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) {
    waterTowerFrame.push({
      kind: 'member',
      a: [fx + dx + 0.5, g + 1, fz + dz + 0.5],
      b: [fx + dx + 0.5, g + 17, fz + dz + 0.5],
      w: 0.5, h: 0.5, ...leg,
    });
  }
  // Two horizontal ring girders (y = g + 6, g + 12)
  for (const ry of [g + 6, g + 12]) {
    const yy = ry + 0.5;
    waterTowerFrame.push(
      { kind: 'member', a: [fx - 2.5, yy, fz - 2.5], b: [fx + 3.5, yy, fz - 2.5], w: 0.25, h: 0.25, ...ring },
      { kind: 'member', a: [fx - 2.5, yy, fz + 3.5], b: [fx + 3.5, yy, fz + 3.5], w: 0.25, h: 0.25, ...ring },
      { kind: 'member', a: [fx - 2.5, yy, fz - 2.5], b: [fx - 2.5, yy, fz + 3.5], w: 0.25, h: 0.25, ...ring },
      { kind: 'member', a: [fx + 3.5, yy, fz - 2.5], b: [fx + 3.5, yy, fz + 3.5], w: 0.25, h: 0.25, ...ring },
    );
  }
  // Diagonal cross-braces along the north & south voxel lines (exact 1:2 slope -> lean shape reuse!)
  waterTowerFrame.push(
    { kind: 'brace', a: [fx - 2.5, g + 0.5, fz - 2.5], b: [fx + 3.5, g + 12.5, fz - 2.5], w: 0.25, h: 0.25, up: [0, 0, 1], ...ring },
    { kind: 'brace', a: [fx + 3.5, g + 0.5, fz + 3.5], b: [fx - 2.5, g + 12.5, fz + 3.5], w: 0.25, h: 0.25, up: [0, 0, 1], ...ring },
  );
  // Exterior twin-stile steel access ladder at (fx + 4, g+1..g+16, fz) — stops cleanly under y=g+17 tank floor
  waterTowerFrame.push(
    { kind: 'member', a: [fx + 4.25, g + 1, fz + 0.25], b: [fx + 4.25, g + 17, fz + 0.25], w: 0.25, h: 0.25, ...leg },
    { kind: 'member', a: [fx + 4.25, g + 1, fz + 0.75], b: [fx + 4.25, g + 17, fz + 0.75], w: 0.25, h: 0.25, ...leg },
  );
  // Roof spire finial at (fx, g + 25, fz)
  waterTowerFrame.push({
    kind: 'member', a: [fx + 0.5, g + 25, fz + 0.5], b: [fx + 0.5, g + 26, fz + 0.5], w: 0.25, h: 0.25, ...leg,
  });

  return { arch, waterTowerFrame };
}

/**
 * Smooth revolved body of the Iron Bridge water tower tank & conical roof:
 *   - round `METAL` tank underside disk (y = 42)
 *   - round `CORRUGATED_STEEL` tank drum shell (y = 43..47, r = 3.75, thickness = 0.25 -> 0% G1 holes)
 *   - round `RUST` stepped conical roof cap (y = 48..49)
 */
export function bridgeRevolveParts() {
  const { cx, cz, g } = WATER_TOWER;
  return [
    ...revolveShellParts({
      cx, cz, y0: g + 17,
      profile: [[3.75, 0], [3.75, 1]],
      thickness: 0, id: METAL, mat: METAL, group: 'water-tower',
    }),
    ...revolveShellParts({
      cx, cz, y0: g + 18,
      profile: [[3.75, 0], [3.75, 5]],
      thickness: 0.25, id: CORRUGATED_STEEL, mat: CORRUGATED_STEEL, group: 'water-tower',
    }),
    ...revolveShellParts({
      cx, cz, y0: g + 23,
      profile: [[3.125, 0], [2.0, 1], [0.25, 2]],
      thickness: 0, id: RUST, mat: RUST, group: 'water-tower',
    }),
  ];
}

// ------------------------------------------------ architectural sculpting

/** Bevel concrete bridgehead truss abutments and the river-side steel edge girders. */
function shapeBridgeheadAndGirders(pass, draft) {
  const y0 = IRON_BRIDGE.deckY + 1; // 26 (abutment cap level)
  // Four concrete abutment piers (outer faces at x0-1/x1+1, z±1; bottom chord cells are protected)
  for (const z of IRON_ARCH.zs) {
    const outZ = z < IRON_BRIDGE.z ? '-z' : '+z';
    const outerZ = z < IRON_BRIDGE.z ? z - 1 : z + 1;
    for (const [fx, endFace] of [[IRON_ARCH.x0, '-x'], [IRON_ARCH.x1, '+x']]) {
      const endX = endFace === '-x' ? fx - 1 : fx + 1;
      for (let x = fx - 1; x <= fx + 1; x++) {
        chamferEdge(draft, pass, { x, y: y0, z: outerZ, face: outZ, top: true, bottom: false, materials: CONCRETE_SET });
      }
      chamferEdge(draft, pass, { x: endX, y: y0, z, face: endFace, top: true, bottom: false, materials: CONCRETE_SET });
    }
  }

  // Steel edge girders flanking the Iron Bridge deck over open water (y = deckY-1 .. deckY, z = 378, 389)
  // Carves an authentic I-beam web recess on the outside face (only 2 distinct shapes!)
  const deckY = IRON_BRIDGE.deckY;
  const girderMat = new Set([METAL]);
  for (const [z, face] of [[IRON_ARCH.zs[0], '-z'], [IRON_ARCH.zs[1], '+z']]) {
    for (let x = IRON_ARCH.x0 + 6; x <= IRON_ARCH.x1 - 6; x++) {
      if (pass.get(x, deckY, z) === METAL && pass.get(x, deckY - 1, z) === METAL) {
        // Upper girder flange (deckY): undercut web recess on iy=0..1, full top flange iy=2..3
        draft.paint(x, deckY, z, (ix, iy, iz) => {
          const [, d] = wallQ(face, ix, iz);
          return d === 0 && iy <= 1 ? 0 : undefined;
        });
        // Lower girder flange (deckY - 1): recessed web iy=1..3, projecting bottom flange iy=0
        draft.paint(x, deckY - 1, z, (ix, iy, iz) => {
          const [, d] = wallQ(face, ix, iz);
          if (!girderMat.has(pass.get(x, deckY - 1, z))) return undefined;
          return d === 0 && iy >= 1 ? 0 : undefined;
        });
      }
    }
  }
}

/** Compact 2-variant jagged masonry top (only 4 distinct shapes vs 24 for brokenTop). */
const JAGGED = Object.freeze([[4, 3, 2, 2], [2, 3, 4, 4]]);
function shapeJaggedTop(pass, [x0, y0, z0, x1, y1, z1], material) {
  for (let y = y0; y <= y1; y++) {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if (pass.get(x, y, z) !== material || pass.solid(x, y + 1, z)) continue;
        const alongX = pass.solid(x - 1, y, z) || pass.solid(x + 1, y, z);
        const alongZ = pass.solid(x, y, z - 1) || pass.solid(x, y, z + 1);
        const axis = alongX && !alongZ ? 'x' : alongZ && !alongX ? 'z' : 'x';
        const prof = JAGGED[Math.abs(x * 7 + z * 13 + y * 5) % JAGGED.length];
        const cells = new Uint8Array(Q ** 3);
        for (let iz = 0; iz < Q; iz++) for (let iy = 0; iy < Q; iy++) for (let ix = 0; ix < Q; ix++) {
          const h = axis === 'x' ? prof[ix] : prof[iz];
          cells[ix + Q * (iy + Q * iz)] = iy < h ? material : 0;
        }
        const shape = createShape(Q, cells);
        if (shape) pass.put(x, y, z, shape);
      }
    }
  }
}

/** Dress the brick toll house (intact) and brick warehouse (shell-damaged). */
function shapeTollOrWarehouse(pass, draft, b) {
  const { minX: x0, minZ: z0, maxX: x1, maxZ: z1, floorY: y, eave: top, ruined } = b;
  const mz = (z0 + z1) >> 1, mx = (x0 + x1) >> 1;

  // 1. Interior 0.25 m smooth plank staircase (3 steps climbing +x along south wall)
  flight(pass, [x0 + 1, y + 1, z1 - 2, x0 + 4, y + 4, z1 - 1], { rise: '+x', materials: PLANK });

  // 2. Windows: framed GLASS casements on glazed sides, stone lintels on open apertures
  const paintOpenLintels = (face, line, u, wy) => {
    const [bx, bz] = wallCell(face, u, line);
    if (pass.get(bx, wy + 2, bz) === BRICK) {
      draft.paint(bx, wy + 2, bz, (ix, iy, iz) => (wallQ(face, ix, iz)[1] === 0 && iy === 0 ? TRIM : undefined));
    }
  };
  for (const wy of [y + 2, y + 6]) {
    for (let x = x0 + 2; x < x1 - 1; x += 3) {
      if (pass.get(x, wy, z0) === GLASS) {
        framedWindow(pass, draft, { face: '-z', line: z0, u0: x, y0: wy, y1: wy + 1, frame: TIMBER, sill: TRIM, lintel: TRIM, wallIds: BRICK_WALLS });
      } else if (!pass.solid(x, wy, z0)) {
        paintOpenLintels('-z', z0, x, wy);
      }
      if (!pass.solid(x, wy, z1)) paintOpenLintels('+z', z1, x, wy);
    }
    for (let z = z0 + 2; z < z1 - 1; z += 3) {
      if (pass.get(x1, wy, z) === GLASS) {
        framedWindow(pass, draft, { face: '+x', line: x1, u0: z, y0: wy, y1: wy + 1, frame: TIMBER, sill: TRIM, lintel: TRIM, wallIds: BRICK_WALLS });
      } else if (!pass.solid(x1, wy, z)) {
        paintOpenLintels('+x', x1, z, wy);
      }
      if (!pass.solid(x0, wy, z)) paintOpenLintels('-x', x0, z, wy);
    }
  }

  // 3. Door surrounds (+x, -x, -z) using lean slim stone casings
  doorReveal(draft, pass, { face: '+x', line: x1, u0: mz - 1, u1: mz, y0: y + 1, y1: y + 3, casing: TRIM, slim: true, wallIds: BRICK_WALLS });
  doorReveal(draft, pass, { face: '-x', line: x0, u0: mz - 1, u1: mz, y0: y + 1, y1: y + 3, casing: TRIM, slim: true, wallIds: BRICK_WALLS });
  doorReveal(draft, pass, { face: '-z', line: z0, u0: mx, u1: mx + 1, y0: y + 1, y1: y + 3, casing: TRIM, slim: true, wallIds: BRICK_WALLS });

  // 4. Dressed sandstone corner quoins on the primary north & south facades (skipping overlaps with side doors)
  const qTop = ruined ? y + 5 : top;
  quoinStrip(draft, pass, { face: '-z', line: z0, u: x0, edge: 'left', y0: y + 1, y1: qTop, trim: TRIM, alternating: false, wallIds: BRICK_WALLS });
  quoinStrip(draft, pass, { face: '-z', line: z0, u: x1, edge: 'right', y0: y + 1, y1: qTop, trim: TRIM, alternating: false, wallIds: BRICK_WALLS });
  quoinStrip(draft, pass, { face: '+z', line: z1, u: x0, edge: 'left', y0: y + 1, y1: qTop, trim: TRIM, alternating: false, wallIds: BRICK_WALLS });
  quoinStrip(draft, pass, { face: '+z', line: z1, u: x1, edge: 'right', y0: y + 1, y1: qTop, trim: TRIM, alternating: false, wallIds: BRICK_WALLS });

  if (!ruined) {
    // Intact Toll House: undercut concrete cornice slab (top + 1) + shoulder-coped brick parapet (top + 2)
    corniceBand(draft, pass, { face: '-z', line: z0, u0: x0, u1: x1, y: top + 1, trim: TRIM, undercut: true, wallIds: CONCRETE_SET });
    corniceBand(draft, pass, { face: '+z', line: z1, u0: x0, u1: x1, y: top + 1, trim: TRIM, undercut: true, wallIds: CONCRETE_SET });
    corniceBand(draft, pass, { face: '-x', line: x0, u0: z0, u1: z1, y: top + 1, trim: TRIM, undercut: true, wallIds: CONCRETE_SET });
    corniceBand(draft, pass, { face: '+x', line: x1, u0: z0, u1: z1, y: top + 1, trim: TRIM, undercut: true, wallIds: CONCRETE_SET });
    draft.commit();
    coping(pass, [x0, top + 2, z0, x1, top + 2, z1], { materials: BRICK, style: 'shoulder' });
  } else {
    // Ruined Warehouse: broken masonry skyline & slim charred timber joists
    draft.commit();
    shapeJaggedTop(pass, [x0, y + 4, z0, x1, top, z1], BRICK);
    member(pass, [x0 + 1, top, z0 + 1, x1 - 3, top, z1 - 1], { materials: TIMBER, thickness: 2 });
  }
}

/** Dress the two roofless riverside brick ruins with broken wall crests & door reveals. */
function shapeRuin(pass, draft, r) {
  const { minX: x0, minZ: z0, maxX: x1, maxZ: z1, floorY: y } = r;
  doorReveal(draft, pass, { face: '-z', line: z0, u0: x0 + 3, u1: x0 + 5, y0: y + 1, y1: y + 3, casing: TRIM, slim: true, wallIds: BRICK_WALLS });
  doorReveal(draft, pass, { face: '+x', line: x1, u0: z0 + 3, u1: z0 + 5, y0: y + 1, y1: y + 3, casing: TRIM, slim: true, wallIds: BRICK_WALLS });
  draft.commit();
  shapeJaggedTop(pass, [x0, y + 2, z0, x1, y + 8, z1], BRICK);
}

export function shapeSite(pass, kit) {
  // 1. 1:1 lattice steelwork twins (bowstring arch + water tower frame) & revolved water tower tank
  const { arch, waterTowerFrame } = bridgeSteelParts();
  writeParts(pass, arch);
  writeParts(pass, waterTowerFrame);
  writeParts(pass, bridgeRevolveParts());

  const draft = createDraft(pass);

  // 2. Bridgehead concrete abutments & river-side steel deck edge girders
  shapeBridgeheadAndGirders(pass, draft);
  draft.commit();

  // 3. Toll house (hard point), ruined warehouse & two riverside brick ruins
  shapeTollOrWarehouse(pass, draft, TOLL);
  shapeTollOrWarehouse(pass, draft, WAREHOUSE);
  for (const r of RUINS) shapeRuin(pass, draft, r);

  // 4. Bridgehead sandbag emplacements (`BARRICADE` -> rounded staggered courses)
  courses(pass, [358, 25, 373, 409, 29, 394], { materials: BARRICADE });

  // 5. Quay lane stone walls (`COBBLE_WALL` along x = 366 & x = 401 -> clean shoulder coping)
  coping(pass, [366, 26, 338, 366, 29, 430], { materials: COBBLE_WALL, style: 'shoulder' });
  coping(pass, [401, 26, 338, 401, 29, 430], { materials: COBBLE_WALL, style: 'shoulder' });
  void kit;
}
