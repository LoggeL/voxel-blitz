// Shaped cells & 1:1 lattice/revolve twins of the Ridge Bunkers (flag D):
// docs/voxel-shapes.md, "Authoring". Replace-only 0.25 m micro-geometry over
// ../bunkers.js (registered observation-tower ladder column stays protected;
// coarse V2 hash & bot nav remain untouched).
//
// Exports:
//   - ENABLED, BOX, shapeSite(pass, kit) — standard Conquest shape-pass contract
//   - bunkerSteelParts()                 — exact 1:1 observation tower steel lattice
//                                          & roof mast (`obs-tower`)
//   - bunkerRevolveParts()               — exact 1:1 revolved geodesic radar dome (`radome`)
//
// Generator / shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  ACCENT, BARRICADE, CONCRETE, CORRUGATED_STEEL, DIRT, METAL, PALE, PLANK, RUST, TIMBER,
} from '../../blocks.js';
import {
  Q, chamferEdge, coping, courses, createDraft, createShape, doorReveal,
  embrasure, member, railFence, relief, revolveShellParts, round,
  shapeEntrances, shapeHasMaterial, writeParts,
} from '../../conquest-shape-shared.js';

export const ENABLED = true;
/** Where this site writes: an inclusive voxel box. */
export const BOX = Object.freeze({ x0: 460, y0: 1, z0: 196, x1: 536, y1: 79, z1: 288 });

/** Landmark geometry matching ../bunkers.js (TOWER g=33, RADAR g=34, PILLBOX_1/2 y=33). */
const TOWER = Object.freeze({ fx: 512, fz: 232, g: 33 });
const RADAR = Object.freeze({ cx: 528.5, cz: 226.5, fx: 528, fz: 226, g: 34 });
const PILLBOX_1 = Object.freeze({ minX: 480, minZ: 236, maxX: 486, maxZ: 244, floorY: 33, eave: 37, door: 'e', slits: ['w', 'n', 's'] });
const PILLBOX_2 = Object.freeze({ minX: 494, minZ: 266, maxX: 500, maxZ: 272, floorY: 33, eave: 37, door: 'n', slits: ['w', 's', 'e'] });

const CONCRETE_SET = Object.freeze(new Set([CONCRETE]));
const DIRT_SET = Object.freeze(new Set([DIRT]));
const PLANK_SET = Object.freeze(new Set([PLANK]));
const CORR_SET = Object.freeze(new Set([CORRUGATED_STEEL]));

// ------------------------------------------------ 1:1 lattice & revolve twins

/**
 * Steel lattice parts list of the Ridge Observation Tower (shared 1:1 with
 * `public/js/engine/mesh-pieces/sites/frontier-bunkers.js`):
 *   - 4 corner steel legs (0.5 m square, y = 34..53)
 *   - 3 rust horizontal ring girders (y = 37, 42, 47)
 *   - 6 exact 45-degree diagonal cross-braces on north & south faces
 *   - Roof antenna mast (0.25 m, y = 58)
 * Leaves the registered ladder column (513, 34..52, 232) untouched (0 refusals).
 */
export function bunkerSteelParts() {
  const { fx, fz, g } = TOWER;
  const leg = { id: [METAL, RUST], mat: METAL, group: 'obs-tower' };
  const ring = { id: [RUST, METAL], mat: RUST, group: 'obs-tower', tone: 0.95 };
  const parts = [];

  for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
    parts.push({
      kind: 'member',
      a: [fx + dx + 0.5, g + 1, fz + dz + 0.5],
      b: [fx + dx + 0.5, g + 20, fz + dz + 0.5],
      w: 0.5, h: 0.5, ...leg,
    });
  }
  for (let y = g + 4; y < g + 19; y += 5) {
    const yy = y + 0.5;
    parts.push(
      { kind: 'member', a: [fx - 1.5, yy, fz - 1.5], b: [fx + 2.5, yy, fz - 1.5], w: 0.25, h: 0.25, ...ring },
      { kind: 'member', a: [fx - 1.5, yy, fz + 2.5], b: [fx + 2.5, yy, fz + 2.5], w: 0.25, h: 0.25, ...ring },
      { kind: 'member', a: [fx - 1.5, yy, fz - 1.5], b: [fx - 1.5, yy, fz + 2.5], w: 0.25, h: 0.25, ...ring },
      { kind: 'member', a: [fx + 2.5, yy, fz - 1.5], b: [fx + 2.5, yy, fz + 2.5], w: 0.25, h: 0.25, ...ring },
      { kind: 'brace', a: [fx - 1.5, yy, fz - 1.5], b: [fx + 2.5, yy + 4, fz - 1.5], w: 0.25, h: 0.25, up: [0, 0, 1], ...ring },
      { kind: 'brace', a: [fx + 2.5, yy, fz + 2.5], b: [fx - 1.5, yy + 4, fz + 2.5], w: 0.25, h: 0.25, up: [0, 0, 1], ...ring },
    );
  }
  // Roof antenna mast at (fx, g + 25, fz)
  parts.push({
    kind: 'member', a: [fx + 0.5, g + 25, fz + 0.5], b: [fx + 0.5, g + 26, fz + 0.5],
    w: 0.25, h: 0.25, ...leg,
  });
  return parts;
}

/**
 * Smooth revolved geodesic radome hemisphere on the ridge (`PALE`, y = 38..42,
 * strictly inside solid dome voxels for 0.00% Gate G1 holes).
 * The concrete drum below (y = 35..37) keeps its open doorway and is sculpted
 * with `round` + `doorReveal`.
 */
export function bunkerRevolveParts() {
  const { cx, cz, g } = RADAR;
  return revolveShellParts({
    cx, cz, y0: g + 4,
    profile: [[4.25, 0], [4.0, 1], [3.5, 2], [2.625, 3], [1.875, 3.875], [0.5, 4], [0, 5]],
    thickness: 0, id: PALE, mat: PALE, group: 'radome',
  });
}

// ------------------------------------------------ architectural sculpting

/** Concrete pillbox: chamfered embrasure firing slits, overhanging beveled blast brow, steel blast door & corner chamfers. */
function shapePillbox(pass, draft, pb) {
  const { minX: x0, minZ: z0, maxX: x1, maxZ: z1, floorY: y, eave: roofY, door, slits } = pb;
  const mx = (x0 + x1) >> 1, mz = (z0 + z1) >> 1;

  // 1. Recessed steel-armored blast door surround
  if (door === 'e') {
    doorReveal(draft, pass, { face: '+x', line: x1, u0: mz - 1, u1: mz, y0: y + 1, y1: y + 3, casing: METAL, wallIds: CONCRETE_SET });
  } else if (door === 'n') {
    doorReveal(draft, pass, { face: '-z', line: z0, u0: mx - 1, u1: mx, y0: y + 1, y1: y + 3, casing: METAL, wallIds: CONCRETE_SET });
  }

  // 2. Unified overhanging concrete blast brow (y = roofY, x0-1..x1+1 x z0-1..z1+1):
  //    beveled top rain-shedding slope + undercut underside blast drip lip on all 4 sides
  for (let x = x0 - 1; x <= x1 + 1; x++) {
    chamferEdge(draft, pass, { x, y: roofY, z: z0 - 1, face: '-z', top: true, bottom: true, materials: CONCRETE_SET });
    chamferEdge(draft, pass, { x, y: roofY, z: z1 + 1, face: '+z', top: true, bottom: true, materials: CONCRETE_SET });
  }
  for (let z = z0 - 1; z <= z1 + 1; z++) {
    chamferEdge(draft, pass, { x: x0 - 1, y: roofY, z, face: '-x', top: true, bottom: true, materials: CONCRETE_SET });
    chamferEdge(draft, pass, { x: x1 + 1, y: roofY, z, face: '+x', top: true, bottom: true, materials: CONCRETE_SET });
  }

  // 2b. Gently sloped perimeter bevel on the pillbox earth camouflage berm (y = roofY + 1)
  for (let x = x0; x <= x1; x++) {
    chamferEdge(draft, pass, { x, y: roofY + 1, z: z0, face: '-z', top: true, bottom: false, materials: DIRT_SET });
    chamferEdge(draft, pass, { x, y: roofY + 1, z: z1, face: '+z', top: true, bottom: false, materials: DIRT_SET });
  }
  for (let z = z0; z <= z1; z++) {
    chamferEdge(draft, pass, { x: x0, y: roofY + 1, z, face: '-x', top: true, bottom: false, materials: DIRT_SET });
    chamferEdge(draft, pass, { x: x1, y: roofY + 1, z, face: '+x', top: true, bottom: false, materials: DIRT_SET });
  }

  // 3. 45-degree 0.25 m exterior corner chamfers along bunker walls (y+1..y+3)
  for (const [cx, cz, ox, oz] of [[x0, z0, 0, 0], [x1, z0, Q - 1, 0], [x0, z1, 0, Q - 1], [x1, z1, Q - 1, Q - 1]]) {
    for (let yy = y + 1; yy <= y + 3; yy++) {
      if (pass.get(cx, yy, cz) !== CONCRETE) continue;
      draft.paint(cx, yy, cz, (ix, iy, iz) => (ix === ox && iz === oz ? 0 : undefined));
    }
  }
  draft.commit();

  // 4. Beveled concrete embrasure firing slits (sloped sill, chamfered jambs & lintel)
  for (const side of slits) {
    if (side === 'w') embrasure(pass, [x0, y + 2, z0 + 2, x0, y + 2, z1 - 2], { face: '-x', materials: CONCRETE });
    if (side === 'e') embrasure(pass, [x1, y + 2, z0 + 2, x1, y + 2, z1 - 2], { face: '+x', materials: CONCRETE });
    if (side === 'n') embrasure(pass, [x0 + 2, y + 2, z0, x1 - 2, y + 2, z0], { face: '-z', materials: CONCRETE });
    if (side === 's') embrasure(pass, [x0 + 2, y + 2, z1, x1 - 2, y + 2, z1], { face: '+z', materials: CONCRETE });
  }

  // 5. Interior steel gun mount thinned to a crisp pedestal
  member(pass, [x1 - 1, y + 1, z1 - 2, x1 - 1, y + 2, z1 - 1], { materials: METAL, thickness: 2 });
}

/** Observation tower cab (overhang soffit, beveled parapet, slim timber corner posts, roof brow & tapered beacon finial). */
function shapeTowerCab(pass, draft) {
  const { fx, fz, g } = TOWER;
  const x0 = fx - 3, x1 = fx + 3, z0 = fz - 3, z1 = fz + 3;

  // Floor overhang underside bevel (y = g + 20, top stays 100% solid & flat for walking!)
  for (let x = x0 + 1; x < x1; x++) {
    chamferEdge(draft, pass, { x, y: g + 20, z: z0, face: '-z', top: false, bottom: true, materials: PLANK_SET });
    chamferEdge(draft, pass, { x, y: g + 20, z: z1, face: '+z', top: false, bottom: true, materials: PLANK_SET });
  }
  for (let z = z0 + 1; z < z1; z++) {
    chamferEdge(draft, pass, { x: x0, y: g + 20, z, face: '-x', top: false, bottom: true, materials: PLANK_SET });
    chamferEdge(draft, pass, { x: x1, y: g + 20, z, face: '+x', top: false, bottom: true, materials: PLANK_SET });
  }
  // Cab roof overhang top bevel (y = g + 24)
  for (let x = x0 + 1; x < x1; x++) {
    chamferEdge(draft, pass, { x, y: g + 24, z: z0, face: '-z', top: true, bottom: false, materials: CORR_SET });
    chamferEdge(draft, pass, { x, y: g + 24, z: z1, face: '+z', top: true, bottom: false, materials: CORR_SET });
  }
  for (let z = z0 + 1; z < z1; z++) {
    chamferEdge(draft, pass, { x: x0, y: g + 24, z, face: '-x', top: true, bottom: false, materials: CORR_SET });
    chamferEdge(draft, pass, { x: x1, y: g + 24, z, face: '+x', top: true, bottom: false, materials: CORR_SET });
  }
  draft.commit();

  // Parapet coping (y = g + 21) & slim 0.5 m timber cab corner posts (y = g + 22..23)
  coping(pass, [x0, g + 21, z0, x1, g + 21, z1], { materials: CORRUGATED_STEEL, style: 'shoulder' });
  member(pass, [x0, g + 22, z0, x1, g + 23, z1], { materials: TIMBER, thickness: 2 });

  // Tapered aviation lantern finial atop the mast (y = g + 26, ACCENT)
  if (pass.get(fx, g + 26, fz) === ACCENT) {
    const cells = new Uint8Array(Q ** 3);
    for (let iz = 1; iz <= 2; iz++) {
      for (let ix = 1; ix <= 2; ix++) {
        cells[ix + Q * (0 + Q * iz)] = METAL;
        cells[ix + Q * (1 + Q * iz)] = ACCENT;
      }
    }
    cells[1 + Q * (2 + Q * 1)] = ACCENT;
    cells[2 + Q * (2 + Q * 2)] = ACCENT;
    const shape = createShape(Q, cells);
    if (shape && shapeHasMaterial(shape, ACCENT)) pass.put(fx, g + 26, fz, shape);
  }
}

/** Radar concrete base drum (y = 35..37), recessed steel entry reveal & top antenna spire. */
function shapeRadarBase(pass, draft) {
  const { cx, cz, fx, fz, g } = RADAR;
  // Smooth octagonal/round drum base (grain: 2 -> only ~8 distinct shapes, preserves doorway opening!)
  round(pass, [fx - 5, g + 1, fz - 5, fx + 5, g + 3, fz + 5], {
    materials: CONCRETE, mode: 'cylinder', cx, cz, r: 4.5, grain: 2,
  });
  // Recessed steel doorway surround on south entry (fx-1..fx, y=g+1..g+2, z=fz+4)
  doorReveal(draft, pass, { face: '+z', line: fz + 4, u0: fx - 1, u1: fx, y0: g + 1, y1: g + 2, casing: METAL, slim: true, wallIds: CONCRETE_SET });
  draft.commit();
  // Slim 0.25 m top radar spire (fx, g + 9, fz)
  member(pass, [fx, g + 9, fz, fx, g + 9, fz], { materials: METAL, thickness: 1 });
}

export function shapeSite(pass, kit) {
  // 1. 1:1 observation tower steel lattice & revolved geodesic radome
  writeParts(pass, bunkerSteelParts());
  writeParts(pass, bunkerRevolveParts());

  const draft = createDraft(pass);

  // 2. Both concrete pillboxes (embrasures, beveled blast brows, steel blast doors, corner chamfers)
  shapePillbox(pass, draft, PILLBOX_1);
  shapePillbox(pass, draft, PILLBOX_2);

  // 3. Observation tower cab & radar concrete drum base
  shapeTowerCab(pass, draft);
  shapeRadarBase(pass, draft);

  // 4. Entrance stairs (if any) into smooth 4-step flights
  shapeEntrances(pass, kit, BOX);

  // 5. All sandbag trench parapets & MG nests (`BARRICADE` -> rounded staggered courses)
  courses(pass, [BOX.x0, 24, BOX.z0, BOX.x1, 42, BOX.z1], { materials: BARRICADE });

  // 6. Trench timber rear-wall shoring revetments (horizontal plank grooves, y <= 36 excludes tower cab!)
  relief(pass, [462, 26, 206, 528, 36, 286], { materials: TIMBER, face: 'sides', along: 'level', every: 2, at: 1 });

  // 7. Trench wooden duckboards (slatted floor grooves, strictly inside trench bands away from pillboxes!)
  relief(pass, [464, 26, 208, 488, 35, 285], { materials: PLANK, face: 'top', along: 'x', every: 2, at: 1 });
  relief(pass, [486, 26, 210, 527, 35, 224], { materials: PLANK, face: 'top', along: 'x', every: 2, at: 1 });

  // 8. Roadside timber fences inside BOX
  railFence(pass, [475, 28, 258, 484, 38, 268], { materials: [TIMBER, PLANK], style: 'fence', post: 2 });
  railFence(pass, [524, 28, 280, 534, 38, 288], { materials: [TIMBER, PLANK], style: 'fence', post: 2 });
}
