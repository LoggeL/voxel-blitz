// Shaped cells & 1:1 lattice/revolve twins of Flag D: Bastion Citadel (`fjord`).
// Replace-only micro-geometry strictly inside SITE_BOXES.citadel (404..620, 432..592).
//
// Exports:
//   - ENABLED, SITE, BOX, shapeSite(pass, kit)  — standard Conquest shape-pass contract
//   - citadelBridgeParts()                      — exact 1:1 twin bridge Warren trusses
//   - citadelRadarParts()                       — exact 1:1 naval radar mast lattice
//   - citadelLighthouseRevolveParts()           — exact 1:1 striped lighthouse + copper dome
//   - CITADEL_ROOF_BOXES                        — exact 6 pitched slate roof boxes
//
// Generator/shape code: NEVER import `worlddata.js` or `templates.js`.

import {
  AIR, BARRICADE, COBBLE_WALL, CONCRETE, DUST_ROCK, DUST_SANDSTONE, GLASS, MC_GLOWSTONE,
  MC_WATER, METAL, PALE, PLANK, ROOF, RUST, SOOT_BRICK, TERRACOTTA_ROOF, TIMBER, TRUCK_RED, WHITE_PLASTER,
} from '../../blocks.js';
import { SITE_BOXES } from '../../fjord-terrain.js';
import { CITADEL_LAYOUT } from '../citadel.js';
import {
  DEFAULT_WALL_IDS, applyLatticeParts, archedWindow, cagedLamp, corniceBand,
  courses, createDraft, createShape, doorReveal, embrasure, flight, nordicWindow, quoinStrip,
  revolveShellParts, shapeConcreteBunker, shapeEntrances, shapeGuardRail, shapeHasMaterial,
  shapeNordicBuilding, shapeRoof, shapeWallCoping, wallCell, wallQ,
} from './shared.js';

export const ENABLED = true;
export const SITE = 'citadel';
export const BOX = SITE_BOXES.citadel;

const SNAP = 0.125;
const snap = (v) => Math.round(v / SNAP) * SNAP + 0;

/** Pitched dark-slate roof boxes processed by both `shapeRoof` and `mesh-pieces/sites/fjord-citadel.js`. */
export const CITADEL_ROOF_BOXES = Object.freeze([
  ...CITADEL_LAYOUT.barbicans.map((b) => Object.freeze({
    id: b.id, x0: b.x0 - 2, y0: b.eave + 1, z0: b.z0 - 2, x1: b.x1 + 2, y1: b.ridge + 1, z1: b.z1 + 2,
  })),
  Object.freeze({
    id: CITADEL_LAYOUT.barracks.id,
    x0: CITADEL_LAYOUT.barracks.x0 - 2, y0: CITADEL_LAYOUT.barracks.floorY + 9,
    z0: CITADEL_LAYOUT.barracks.z0 - 2, x1: CITADEL_LAYOUT.barracks.x1 + 2,
    y1: CITADEL_LAYOUT.barracks.floorY + 18, z1: CITADEL_LAYOUT.barracks.z1 + 2,
  }),
  Object.freeze({
    id: CITADEL_LAYOUT.watchtower.id,
    x0: CITADEL_LAYOUT.watchtower.x0 - 2, y0: CITADEL_LAYOUT.watchtower.floorY + 9,
    z0: CITADEL_LAYOUT.watchtower.z0 - 2, x1: CITADEL_LAYOUT.watchtower.x1 + 2,
    y1: CITADEL_LAYOUT.watchtower.floorY + 15, z1: CITADEL_LAYOUT.watchtower.z1 + 2,
  }),
]);

// ------------------------------------------------ 1:1 lattice & revolve parts

/**
 * Exact Warren steel truss parts lists for both armored causeway bridges
 * (`citadel-west` and `citadel-east`), matching `buildCausewayBridges()` 1:1.
 * Returned as `{ west, east }` (disjoint cell sets for clean sliced building).
 */
export function citadelBridgeParts() {
  const buildOne = (br) => {
    const parts = [];
    const { trussX0, trussX1, trussZ0, trussZ1, trussY0, trussY1, bayEvery, portalXs } = br;
    const group = 'truss';
    const chord = { id: [METAL, RUST], mat: METAL, group };
    const web = { id: [RUST, METAL], mat: RUST, group, tone: 0.95 };
    const by0 = snap(trussY0 + 0.5), by1 = snap(trussY1 + 0.5);
    const xA = snap(trussX0 + 0.5), xB = snap(trussX1 + 0.5);
    const zA = snap(trussZ0 + 0.5), zB = snap(trussZ1 + 0.5);

    for (const z of [zA, zB]) {
      parts.push({ kind: 'member', a: [xA, by0, z], b: [xB, by0, z], w: 0.5, h: 0.5, up: [0, 0, 1], ...chord });
      parts.push({ kind: 'member', a: [xA, by1, z], b: [xB, by1, z], w: 0.5, h: 0.5, up: [0, 0, 1], ...chord });
      let bay = 0;
      for (let x = trussX0; x <= trussX1; x += bayEvery, bay++) {
        const px = snap(x + 0.5);
        parts.push({ kind: 'member', a: [px, by0, z], b: [px, by1, z], w: 0.5, h: 0.5, up: [0, 0, 1], ...chord, tone: 0.95 });
        const nx = Math.min(trussX1, x + bayEvery);
        if (nx > x) {
          const qx = snap(nx + 0.5);
          const a = bay % 2 === 0 ? [px, by0, z] : [px, by1, z];
          const b = bay % 2 === 0 ? [qx, by1, z] : [qx, by0, z];
          parts.push({ kind: 'brace', a, b, w: 0.25, h: 0.5, up: [0, 0, 1], ...web });
        }
      }
    }
    // Portal cross-ties at y = 38 (skipping non-portal mid-span & never touching MC_GLOWSTONE cells)
    for (const x of portalXs) {
      const px = snap(x + 0.5);
      parts.push({ kind: 'member', a: [px, by1, zA], b: [px, by1, zB], w: 0.5, h: 0.5, up: [1, 0, 0], ...chord, tone: 0.95 });
    }
    return parts;
  };

  return {
    west: buildOne(CITADEL_LAYOUT.bridges[0]),
    east: buildOne(CITADEL_LAYOUT.bridges[1]),
  };
}

/**
 * Exact 1:1 steel lattice parts list for the Command Keep's Naval Radar Mast
 * (`CITADEL_RADAR_SPEC`, y = 57..67). Leaves concrete footings (y = 55..56) and
 * the central radar antenna mount cell (512, 67, 534) as full blocks so
 * `shape-pass.js` radar mount protection stays at 0 refusals.
 */
export function citadelRadarParts() {
  const { x: cx, z: cz } = CITADEL_LAYOUT.radar; // 512.5, 534.5
  const group = 'radar';
  const steel = { id: [METAL, RUST], mat: METAL, group };
  const rust = { id: [RUST, METAL], mat: RUST, group, tone: 0.95 };
  const parts = [];

  // Lower vertical lattice legs (half = 2, y = 57..61.5)
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    parts.push({
      kind: 'member',
      a: [snap(cx + sx * 2), 57, snap(cz + sz * 2)],
      b: [snap(cx + sx * 2), 61.5, snap(cz + sz * 2)],
      w: 0.5, h: 0.5, up: [0, 0, 1], ...steel,
    });
    // Upper vertical lattice legs (half = 1, y = 61.5..67.75)
    parts.push({
      kind: 'member',
      a: [snap(cx + sx * 1), 61.5, snap(cz + sz * 1)],
      b: [snap(cx + sx * 1), 67.75, snap(cz + sz * 1)],
      w: 0.5, h: 0.5, up: [0, 0, 1], ...steel,
    });
  }

  // Ring girders at y = 58 (half=2), y = 61 (half=2 & half=1), y = 64 (half=1)
  const addRing = (y, h, meta, w = 0.25) => {
    const yy = snap(y + 0.5);
    const pts = [[cx - h, yy, cz - h], [cx + h, yy, cz - h], [cx + h, yy, cz + h], [cx - h, yy, cz + h]];
    for (let i = 0; i < 4; i++) {
      parts.push({ kind: 'member', a: pts[i].map(snap), b: pts[(i + 1) % 4].map(snap), w, h: w, ...meta });
    }
  };
  addRing(58, 2, rust, 0.25);
  addRing(61, 2, steel, 0.5);
  addRing(61, 1, steel, 0.5);
  addRing(64, 1, rust, 0.25);

  // Intermediate vertical web stiffeners on lower & upper tiers (reuses crisp orthogonal RUST shapes!)
  for (const [dx, dz] of [[0, -2], [0, 2], [-2, 0], [2, 0]]) {
    parts.push({
      kind: 'member',
      a: [snap(cx + dx), 58.5, snap(cz + dz)], b: [snap(cx + dx), 61.5, snap(cz + dz)],
      w: 0.25, h: 0.25, up: [0, 0, 1], ...rust,
    });
  }
  for (const [dx, dz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
    parts.push({
      kind: 'member',
      a: [snap(cx + dx), 61.5, snap(cz + dz)], b: [snap(cx + dx), 67.5, snap(cz + dz)],
      w: 0.25, h: 0.25, up: [0, 0, 1], ...rust,
    });
  }

  // Top perimeter collar ring at y = 67 (around half=1, leaving center mount block (512,67,534) untouched!)
  addRing(67, 1, steel, 0.5);
  return parts;
}

/**
 * Exact 1:1 `revolve` parts list for the Striped Fjord Lighthouse (5 stepped
 * cylindrical red-and-white bands, each constant radius over 4 m so distinct
 * shape count stays lean!) plus its smooth patinated copper dome.
 */
export function citadelLighthouseRevolveParts() {
  const { cx, cz, bands, dome } = CITADEL_LAYOUT.lighthouse;
  const parts = [];
  for (const band of bands) {
    parts.push(...revolveShellParts({
      cx, cz, y0: band.y0,
      profile: [[band.r, 0], [band.r, band.y1 - band.y0]],
      thickness: band.thickness,
      section: 'round',
      id: [band.mat],
      mat: band.mat,
      group: 'lighthouse',
    }));
  }
  parts.push(...revolveShellParts({
    cx, cz, y0: dome.y0,
    profile: dome.profile,
    thickness: 0,
    section: 'round',
    id: [dome.mat],
    mat: dome.mat,
    group: 'lighthouse-dome',
  }));
  return parts;
}

// ------------------------------------------------ architectural shaping helpers

const Q = 4;
const FACE_DIRS = Object.freeze([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]);

/**
 * Guard matching `shape-pass.js` protection rules so every custom Wave 3B trim
 * cell writes cleanly with `refused === 0`: strictly above terrain surface,
 * never adjacent to water, never DUST_SANDSTONE adjacent to DUST_ROCK, and
 * never touching the radar mount cell `(512, 67, 534)`.
 */
function safeToShape(pass, kit, x, y, z) {
  if (!pass.solid(x, y, z)) return false;
  if (x === 512 && y === 67 && z === 534) return false;
  if (y <= kit.top(x, z)) return false;
  const id = pass.get(x, y, z);
  for (const [dx, dy, dz] of FACE_DIRS) {
    const nb = pass.get(x + dx, y + dy, z + dz);
    if (nb === MC_WATER) return false;
    if (id === DUST_SANDSTONE && nb === DUST_ROCK) return false;
  }
  return true;
}

/** 45-degree 0.25 m vertical corner chamfer on an exterior corner cell (`sx`/`sz` in {-1, +1}). */
function chamferCorner(draft, pass, kit, x, y, z, sx, sz, allowedIds) {
  if (!safeToShape(pass, kit, x, y, z)) return;
  if (allowedIds && !allowedIds.has(pass.get(x, y, z))) return;
  const ox = sx < 0 ? 0 : Q - 1;
  const oz = sz < 0 ? 0 : Q - 1;
  draft.paint(x, y, z, (ix, iy, iz) => (ix === ox && iz === oz ? 0 : undefined));
}

/** Crisp 0.25 m outer top-edge water-table bevel along an exposed horizontal wall course. */
function bevelWallTop(draft, pass, kit, { face, line, u0, u1, y, allowedIds, skipRange = null }) {
  const [nx, nz] = face === '-z' ? [0, -1] : face === '+z' ? [0, 1] : face === '-x' ? [-1, 0] : [1, 0];
  for (let u = u0; u <= u1; u++) {
    if (skipRange && u >= skipRange[0] && u <= skipRange[1]) continue;
    const [x, z] = wallCell(face, u, line);
    if (!safeToShape(pass, kit, x, y, z)) continue;
    if (allowedIds && !allowedIds.has(pass.get(x, y, z))) continue;
    if (pass.solid(x + nx, y, z + nz)) continue;
    draft.paint(x, y, z, (ix, iy, iz) => (iy === Q - 1 && wallQ(face, ix, iz)[1] === 0 ? 0 : undefined));
  }
}

/** Undercut 0.25 m fortress corbel cornice band (respecting `safeToShape` & optional sign skip range). */
function fortressCornice(draft, pass, kit, { face, line, u0, u1, y, trim, allowedIds = DEFAULT_WALL_IDS, skipRange = null }) {
  const [nx, nz] = face === '-z' ? [0, -1] : face === '+z' ? [0, 1] : face === '-x' ? [-1, 0] : [1, 0];
  for (let u = u0; u <= u1; u++) {
    if (skipRange && u >= skipRange[0] && u <= skipRange[1]) continue;
    const [x, z] = wallCell(face, u, line);
    if (!safeToShape(pass, kit, x, y, z)) continue;
    if (!allowedIds.has(pass.get(x, y, z))) continue;
    if (pass.solid(x + nx, y, z + nz)) continue;
    draft.paint(x, y, z, (ix, iy, iz) => {
      const [, d] = wallQ(face, ix, iz);
      if (d !== 0) return undefined;
      if (iy === 0) return 0;
      if (iy === Q - 1) return trim;
      return undefined;
    });
  }
}

/**
 * 0.25 m beveled parapet crown: shaves outer top brow (`d=0, iy=3 -> 0`) and dresses the top
 * armor/stone coping strip (`d=1..2, iy=3 -> capMat`). Optionally shaves both outer & inner edges
 * (`saddle: true`) for freestanding crenellated merlons & open battlements!
 */
function beveledParapet(draft, pass, kit, {
  face, line, u0, u1, y, capMat, allowedIds, saddle = false, skipRange = null,
}) {
  for (let u = u0; u <= u1; u++) {
    if (skipRange && u >= skipRange[0] && u <= skipRange[1]) continue;
    const [x, z] = wallCell(face, u, line);
    if (!safeToShape(pass, kit, x, y, z)) continue;
    if (pass.solid(x, y + 1, z)) continue;
    if (allowedIds && !allowedIds.has(pass.get(x, y, z))) continue;
    draft.paint(x, y, z, (ix, iy, iz) => {
      if (iy !== Q - 1) return undefined;
      const [, d] = wallQ(face, ix, iz);
      if (d === 0 || (saddle && d === Q - 1)) return 0;
      if (capMat && d >= 1 && d <= 2) return capMat;
      return undefined;
    });
  }
}

/** Frame a window run as crisp 1 m mullioned Nordic casement bays (100% checkWindow-safe & ultra-lean distinct budget!). */
function mullionedWindow(pass, w) {
  for (let u = w.u0; u <= w.u1; u++) {
    nordicWindow(pass, null, {
      face: w.face, line: w.line, u0: u, u1: u, y0: w.y0, y1: w.y1,
      frame: TIMBER, sill: CONCRETE, lintel: null, mullions: false, wallIds: DEFAULT_WALL_IDS,
    });
  }
}

/**
 * Shape the 3-Storey Command Keep: framed windows, 45-degree corner chamfers,
 * undercut corbel cornices across all 3 tiers, beveled granite/armor parapet crowns,
 * saddle-capped crenellations, door surrounds, caged lamps & walkable stairs.
 * Keeps `x = 505..519, y = 42..43, z = 521` flush on `-z` for the `BASTION CITADEL` sign!
 */
function shapeCommandKeep(pass, draft, kit, keepFeature) {
  const { s1, s2, s3 } = CITADEL_LAYOUT.keep;
  const SIGN_SKIP = [505, 519]; // protect `BASTION CITADEL` flush wall sign at (512, 43, 521, w=12, '-z')
  const CORNER_MATS = new Set([CONCRETE, COBBLE_WALL, DUST_SANDSTONE]);
  const PLINTH_MAT = new Set([COBBLE_WALL]);
  const STONE_MAT = new Set([DUST_SANDSTONE]);
  const CONC_MAT = new Set([CONCRETE]);

  // 1. Interior 0.25 m walkable staircases
  for (const s of keepFeature.stairs ?? []) {
    flight(pass, [s.x0, s.y0, s.z0, s.x1, s.y1, s.z1], { rise: s.rise, materials: s.material });
  }

  // 2. Unified framed recessed GLASS windows (mullioned 1 m casements -> checkWindow-safe & <= 12 distinct shapes!)
  for (const w of keepFeature.windows ?? []) mullionedWindow(pass, w);

  // 3. Door surrounds & grand arched north fortress portal
  for (const d of keepFeature.doors ?? []) {
    doorReveal(draft, pass, { ...d, casing: CONCRETE, wallIds: DEFAULT_WALL_IDS });
  }

  // 4. 45-degree vertical corner chamfers on all 4 corners across all 3 Keep tiers
  for (const tier of [
    { box: s1, y0: s1.floorY + 1, y1: s1.topY + 1 },
    { box: s2, y0: s2.floorY + 1, y1: s2.topY + 1 },
    { box: s3, y0: s3.floorY + 1, y1: s3.topY + 1 },
  ]) {
    const { x0, z0, x1, z1 } = tier.box;
    for (const [cx, cz, sx, sz] of [[x0, z0, -1, -1], [x1, z0, 1, -1], [x0, z1, -1, 1], [x1, z1, 1, 1]]) {
      for (let y = tier.y0; y <= tier.y1; y++) {
        chamferCorner(draft, pass, kit, cx, y, cz, sx, sz, CORNER_MATS);
      }
    }
  }

  // 5. Base plinth water-table bevels (Storey 1 COBBLE_WALL y=38 & Storey 3 granite belt y=49)
  const bevelPerimeter = (b, y, allowedIds) => {
    bevelWallTop(draft, pass, kit, { face: '-z', line: b.z0, u0: b.x0 + 1, u1: b.x1 - 1, y, allowedIds });
    bevelWallTop(draft, pass, kit, { face: '+z', line: b.z1, u0: b.x0 + 1, u1: b.x1 - 1, y, allowedIds });
    bevelWallTop(draft, pass, kit, { face: '-x', line: b.x0, u0: b.z0 + 1, u1: b.z1 - 1, y, allowedIds });
    bevelWallTop(draft, pass, kit, { face: '+x', line: b.x1, u0: b.z0 + 1, u1: b.z1 - 1, y, allowedIds });
  };
  bevelPerimeter(s1, s1.floorY + 2, PLINTH_MAT);
  bevelPerimeter(s3, s3.floorY + 1, STONE_MAT);

  // 6. Undercut 0.25 m corbel cornice moldings around ALL 3 Keep storeys (skipping sign backing on s1 -z!)
  const cornicePerimeter = (b, y, trim, northSkip = null) => {
    fortressCornice(draft, pass, kit, { face: '-z', line: b.z0, u0: b.x0 + 1, u1: b.x1 - 1, y, trim, skipRange: northSkip });
    fortressCornice(draft, pass, kit, { face: '+z', line: b.z1, u0: b.x0 + 1, u1: b.x1 - 1, y, trim });
    fortressCornice(draft, pass, kit, { face: '-x', line: b.x0, u0: b.z0 + 1, u1: b.z1 - 1, y, trim });
    fortressCornice(draft, pass, kit, { face: '+x', line: b.x1, u0: b.z0 + 1, u1: b.z1 - 1, y, trim });
  };
  cornicePerimeter(s1, s1.topY, CONCRETE, SIGN_SKIP);
  cornicePerimeter(s2, s2.topY, CONCRETE);
  cornicePerimeter(s3, s3.topY, DUST_SANDSTONE);

  // 7. Beveled parapet crowns & saddle-back chamfered crenellations on all 3 Keep tiers
  const parapetPerimeter = (b, y, opts, northSkip = null) => {
    beveledParapet(draft, pass, kit, { face: '-z', line: b.z0, u0: b.x0 + 1, u1: b.x1 - 1, y, ...opts, skipRange: northSkip });
    beveledParapet(draft, pass, kit, { face: '+z', line: b.z1, u0: b.x0 + 1, u1: b.x1 - 1, y, ...opts });
    beveledParapet(draft, pass, kit, { face: '-x', line: b.x0, u0: b.z0 + 1, u1: b.z1 - 1, y, ...opts });
    beveledParapet(draft, pass, kit, { face: '+x', line: b.x1, u0: b.z0 + 1, u1: b.z1 - 1, y, ...opts });
  };
  // Storey 1 open crenels (y=43, skipping BASTION CITADEL sign backing) + corner bastion caps (CONCRETE) + merlons (y=44)
  parapetPerimeter(s1, s1.topY + 1, { capMat: CONCRETE, allowedIds: STONE_MAT, saddle: true }, SIGN_SKIP);
  parapetPerimeter(s1, s1.topY + 1, { capMat: DUST_SANDSTONE, allowedIds: CONC_MAT, saddle: false }, SIGN_SKIP);
  parapetPerimeter(s1, s1.topY + 2, { capMat: CONCRETE, allowedIds: STONE_MAT, saddle: true });
  // Bevel inner edges of the four 3x3 Storey 1 corner bastion crowns (y=43, CONCRETE)
  for (const [bx, bz] of [[s1.x0, s1.z0], [s1.x1 - 2, s1.z0], [s1.x0, s1.z1 - 2], [s1.x1 - 2, s1.z1 - 2]]) {
    const innerZ = bz === s1.z0 ? bz + 2 : bz;
    const innerZFace = bz === s1.z0 ? '+z' : '-z';
    const innerX = bx === s1.x0 ? bx + 2 : bx;
    const innerXFace = bx === s1.x0 ? '+x' : '-x';
    beveledParapet(draft, pass, kit, { face: innerZFace, line: innerZ, u0: bx + 1, u1: bx + 1, y: s1.topY + 1, capMat: DUST_SANDSTONE, allowedIds: CONC_MAT });
    beveledParapet(draft, pass, kit, { face: innerXFace, line: innerX, u0: bz + 1, u1: bz + 1, y: s1.topY + 1, capMat: DUST_SANDSTONE, allowedIds: CONC_MAT });
  }
  // Storey 2 concrete parapet crown (y=49 -> stone coping cap) & Storey 3 rooftop armor parapet (y=55 -> steel armor cap)
  parapetPerimeter(s2, s2.topY + 1, { capMat: DUST_SANDSTONE, allowedIds: CONC_MAT, saddle: false });
  parapetPerimeter(s3, s3.topY + 1, { capMat: METAL, allowedIds: CONC_MAT, saddle: false });

  // 8. Caged overhead bulkhead lamps inside the Keep & rooftop sandbag courses
  for (const l of keepFeature.lamps ?? []) {
    cagedLamp(pass, l.x, l.y, l.z, { mount: 'ceiling', cage: METAL });
  }
  courses(pass, [s2.x0, s2.topY + 1, s2.z0, s2.x1, s2.topY + 1, s2.z1], { materials: BARRICADE });
  courses(pass, [s3.x0, s3.topY + 1, s3.z0, s3.x1, s3.topY + 1, s3.z1], { materials: BARRICADE });
}

/**
 * Sculpt exposed coastal island seawall terraces, casemate cliff-side granite/concrete
 * foundation prows, bridge ice-breaking cutwaters, plaza/quay lantern stanchions,
 * concrete Jersey barriers, and South Quay coping & marine bollards.
 */
function shapeSeawallAndProps(pass, draft, kit) {
  const CONC_MAT = new Set([CONCRETE]);
  const STONE_MAT = new Set([DUST_SANDSTONE]);
  const PLINTH_MAT = new Set([COBBLE_WALL]);

  // 1. All 4 Coastal Casemate seawall foundations (y=24..31): chamfered corners,
  //    trapezoidal vertical CONCRETE batter ribs, undercut y=31 granite seawall belt & y=36 roof brow bevel!
  for (const c of CITADEL_LAYOUT.casemates) {
    const fx0 = c.x0 - 1, fx1 = c.x1 + 1, fz0 = c.z0 - 1, fz1 = c.z1 + 1;
    // Chamfer the 4 outer seawall corners (reuses Command Keep's 4 canonical CONCRETE corner shapes!)
    for (const [cx, cz, sx, sz] of [[fx0, fz0, -1, -1], [fx1, fz0, 1, -1], [fx0, fz1, -1, 1], [fx1, fz1, 1, 1]]) {
      for (let y = 24; y <= c.floorY - 1; y++) {
        chamferCorner(draft, pass, kit, cx, y, cz, sx, sz, CONC_MAT);
      }
    }
    // Chamfered vertical CONCRETE batter ribs + undercut y=31 granite seawall belt across all 4 faces
    const faces = [
      { face: '-z', line: fz0, u0: fx0 + 1, u1: fx1 - 1, nx: 0, nz: -1 },
      { face: '+z', line: fz1, u0: fx0 + 1, u1: fx1 - 1, nx: 0, nz: 1 },
      { face: '-x', line: fx0, u0: fz0 + 1, u1: fz1 - 1, nx: -1, nz: 0 },
      { face: '+x', line: fx1, u0: fz0 + 1, u1: fz1 - 1, nx: 1, nz: 0 },
    ];
    for (const f of faces) {
      // Undercut cornice shadow line on y = 31 DUST_SANDSTONE belt right under casemate slab
      fortressCornice(draft, pass, kit, {
        face: f.face, line: f.line, u0: f.u0, u1: f.u1, y: c.floorY - 1, trim: CONCRETE, allowedIds: STONE_MAT,
      });
      // Trapezoidal 0.25 m chamfered vertical CONCRETE batter ribs (y = 24..31)
      for (let u = f.u0; u <= f.u1; u++) {
        const [x, z] = wallCell(f.face, u, f.line);
        for (let y = 24; y <= c.floorY - 1; y++) {
          if (pass.get(x, y, z) !== CONCRETE || !safeToShape(pass, kit, x, y, z)) continue;
          if (pass.solid(x + f.nx, y, z + f.nz)) continue;
          draft.paint(x, y, z, (ix, iy, iz) => {
            const [q, d] = wallQ(f.face, ix, iz);
            return d === 0 && (q === 0 || q === Q - 1) ? 0 : undefined;
          });
        }
      }
    }
    // Overhanging concrete bunker roof brow bevel at y = floorY + 4 (y = 36, skipping corners & slit openings)
    const roofY = c.floorY + 4;
    for (const f of [
      { face: '-z', line: c.z0, u0: c.x0 + 1, u1: c.x1 - 1 },
      { face: '+z', line: c.z1, u0: c.x0 + 1, u1: c.x1 - 1 },
      { face: '-x', line: c.x0, u0: c.z0 + 1, u1: c.z1 - 1 },
      { face: '+x', line: c.x1, u0: c.z0 + 1, u1: c.z1 - 1 },
    ]) {
      for (let u = f.u0; u <= f.u1; u++) {
        const [x, z] = wallCell(f.face, u, f.line);
        if (!pass.solid(x, roofY - 1, z)) continue; // firing slit directly below -> leave for embrasure()!
        if (pass.get(x, roofY, z) !== CONCRETE || !safeToShape(pass, kit, x, roofY, z)) continue;
        draft.paint(x, roofY, z, (ix, iy, iz) => (iy === Q - 1 && wallQ(f.face, ix, iz)[1] === 0 ? 0 : undefined));
      }
    }
  }

  // 2. Curved Coastal Island Ramparts: beveled COBBLE_WALL seawall plinth (y=33) + coped DUST_SANDSTONE parapet (y=34..35)
  for (let z = 461; z <= 562; z++) {
    for (let x = 466; x <= 557; x++) {
      if (pass.get(x, 33, z) !== COBBLE_WALL || pass.get(x, 34, z) !== DUST_SANDSTONE) continue;
      if (!safeToShape(pass, kit, x, 33, z)) continue;
      // Pick outward coastal face away from island center (512, 512) that opens to air
      const dx = x - 512, dz = z - 512;
      const cand = Math.abs(dx) >= Math.abs(dz)
        ? [dx < 0 ? '-x' : '+x', dz < 0 ? '-z' : '+z']
        : [dz < 0 ? '-z' : '+z', dx < 0 ? '-x' : '+x'];
      let face = null;
      for (const f of cand) {
        const [nx, nz] = f === '-z' ? [0, -1] : f === '+z' ? [0, 1] : f === '-x' ? [-1, 0] : [1, 0];
        if (!pass.solid(x + nx, 33, z + nz)) { face = f; break; }
      }
      if (!face) continue;
      // Reuses the exact 4 canonical COBBLE_WALL top-edge bevel shapes from Command Keep!
      draft.paint(x, 33, z, (ix, iy, iz) => (iy === Q - 1 && wallQ(face, ix, iz)[1] === 0 ? 0 : undefined));
    }
  }
  shapeWallCoping(pass, [466, 34, 461, 557, 35, 562], { materials: [DUST_SANDSTONE] });

  // 3. Bridge Granite Pier Cutwaters (y=24..27): 45-degree wedge ice-breaker prows with sloped cap!
  for (const br of CITADEL_LAYOUT.bridges) {
    for (const [px0, px1] of br.piers) {
      const midX = (px0 + px1) >> 1;
      for (const [cz, face] of [[br.trussZ0 - 1, '-z'], [br.trussZ1 + 1, '+z']]) {
        for (let y = 24; y <= 27; y++) {
          if (pass.get(midX, y, cz) !== DUST_SANDSTONE || !safeToShape(pass, kit, midX, y, cz)) continue;
          const isCap = y === 27;
          draft.paint(midX, y, cz, (ix, iy, iz) => {
            const [q, d] = wallQ(face, ix, iz);
            if (d === 0 && (q === 0 || q === Q - 1)) return 0;
            if (isCap && iy === Q - 1 && d <= 1) return 0;
            return undefined;
          });
        }
      }
    }
  }

  // 4. All 7 Citadel Harbor & Plaza Lantern Stanchions (slim 0.5 m steel shaft + 0.75 m flanged base!)
  const stanchions = [
    ...CITADEL_LAYOUT.plazaLamps.map((p) => {
      const g = kit.top(p.x, p.z);
      return { x: p.x, z: p.z, y0: g + 1, y1: g + 3 };
    }),
    ...CITADEL_LAYOUT.quayLamps,
  ];
  for (const st of stanchions) {
    for (let y = st.y0; y <= st.y1; y++) {
      if (pass.get(st.x, y, st.z) !== METAL || !safeToShape(pass, kit, st.x, y, st.z)) continue;
      const isBase = y === st.y0;
      draft.add(st.x, y, st.z, (ix, iy, iz) => {
        const core = ix >= 1 && ix <= 2 && iz >= 1 && iz <= 2;
        if (core) return METAL;
        if (isBase && iy === 0 && !((ix === 0 || ix === 3) && (iz === 0 || iz === 3))) return METAL;
        return 0;
      });
    }
  }

  // 5. Four Concrete Jersey Barriers: sloped 0.25 m Jersey highway barrier profile
  for (const b of CITADEL_LAYOUT.barriers) {
    const g = kit.top(b.x, b.z);
    for (let i = 0; i < 4; i++) {
      const x = b.alongX ? b.x + i : b.x;
      const z = b.alongX ? b.z : b.z + i;
      if (pass.get(x, g + 1, z) === CONCRETE && safeToShape(pass, kit, x, g + 1, z)) {
        draft.paint(x, g + 1, z, (ix, iy, iz) => {
          const d = b.alongX ? iz : ix;
          return iy >= 2 && (d === 0 || d === Q - 1) ? 0 : undefined;
        });
      }
      if (pass.get(x, g + 2, z) === CONCRETE && safeToShape(pass, kit, x, g + 2, z)) {
        draft.paint(x, g + 2, z, (ix, iy, iz) => {
          const d = b.alongX ? iz : ix;
          return d === 0 || d === Q - 1 ? 0 : undefined;
        });
      }
    }
  }

  // 6. South Boat Landing Quay beveled PALE seawall lip & tapered 0.5 m marine METAL mooring bollards
  const q = CITADEL_LAYOUT.quay;
  for (let x = q.x0; x <= q.x1; x++) {
    if (pass.get(x, q.deckY, q.z1) === PALE && safeToShape(pass, kit, x, q.deckY, q.z1)) {
      draft.paint(x, q.deckY, q.z1, (ix, iy, iz) => (iy === Q - 1 && iz === Q - 1 ? 0 : undefined));
    }
  }
  // Taper all quay & pier mooring bollards (single canonical 0.5 m flanged marine bollard shape!)
  const bollardBoxes = [
    [q.x0, q.deckY + 1, q.z1, q.x1, q.deckY + 1, q.z1],
    [502, 25, 573, 522, 25, 578],
    [503, 25, 451, 507, 25, 457],
  ];
  for (const [x0, y, z0, x1, , z1] of bollardBoxes) {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if (pass.get(x, y, z) !== METAL || pass.solid(x, y + 1, z) || !safeToShape(pass, kit, x, y, z)) continue;
        draft.add(x, y, z, (ix, iy, iz) => {
          const core = ix >= 1 && ix <= 2 && iz >= 1 && iz <= 2;
          if (core) return METAL;
          if (iy === Q - 1 && !((ix === 0 || ix === 3) && (iz === 0 || iz === 3))) return METAL;
          return 0;
        });
      }
    }
  }

  // Also chamfer outer corners & plinth top of the 4 Barbicans, North Barracks & North Watchtower (reuses Keep shapes!)
  for (const b of [
    ...CITADEL_LAYOUT.barbicans.map((t) => ({ x0: t.x0, z0: t.z0, x1: t.x1, z1: t.z1, floorY: t.floorY, eave: t.eave })),
    { x0: CITADEL_LAYOUT.barracks.x0, z0: CITADEL_LAYOUT.barracks.z0, x1: CITADEL_LAYOUT.barracks.x1, z1: CITADEL_LAYOUT.barracks.z1, floorY: CITADEL_LAYOUT.barracks.floorY, eave: CITADEL_LAYOUT.barracks.floorY + 8 },
    { x0: CITADEL_LAYOUT.watchtower.x0, z0: CITADEL_LAYOUT.watchtower.z0, x1: CITADEL_LAYOUT.watchtower.x1, z1: CITADEL_LAYOUT.watchtower.z1, floorY: CITADEL_LAYOUT.watchtower.floorY, eave: CITADEL_LAYOUT.watchtower.floorY + 8 },
  ]) {
    for (const [cx, cz, sx, sz] of [[b.x0, b.z0, -1, -1], [b.x1, b.z0, 1, -1], [b.x0, b.z1, -1, 1], [b.x1, b.z1, 1, 1]]) {
      for (let y = b.floorY + 1; y <= b.eave; y++) chamferCorner(draft, pass, kit, cx, y, cz, sx, sz, CONC_MAT);
    }
    bevelWallTop(draft, pass, kit, { face: '-z', line: b.z0, u0: b.x0 + 1, u1: b.x1 - 1, y: b.floorY + 2, allowedIds: PLINTH_MAT });
    bevelWallTop(draft, pass, kit, { face: '+z', line: b.z1, u0: b.x0 + 1, u1: b.x1 - 1, y: b.floorY + 2, allowedIds: PLINTH_MAT });
    bevelWallTop(draft, pass, kit, { face: '-x', line: b.x0, u0: b.z0 + 1, u1: b.z1 - 1, y: b.floorY + 2, allowedIds: PLINTH_MAT });
    bevelWallTop(draft, pass, kit, { face: '+x', line: b.x1, u0: b.z0 + 1, u1: b.z1 - 1, y: b.floorY + 2, allowedIds: PLINTH_MAT });
  }
}

/**
 * Shape all remaining exposed unshaped `ROOF` wall-plate/frieze cells at `y = b.eave + 1`
 * across all 6 pitched-roof buildings (4 Barbicans, North Barracks, North Watchtower).
 * Every cell here is 100% covered from above by gable masonry or upper roof courses
 * (`aboveIy0Empty === 0`), so `roofSkins` skips them cleanly while every gable end gains
 * an authentic 0.25 m undercut slate cornice & Nordic TIMBER frieze beam!
 */
function shapeRemainingRoofEaves(pass, kit) {
  for (const box of CITADEL_ROOF_BOXES) {
    const y = box.y0;
    for (let z = box.z0; z <= box.z1; z++) {
      for (let x = box.x0; x <= box.x1; x++) {
        // `roofPitch` shapes only open-top roof cells; wall-plate ROOF cells under gable walls / upper courses have solid(y+1)!
        if (pass.get(x, y, z) !== ROOF || !pass.solid(x, y + 1, z)) continue;
        if (!safeToShape(pass, kit, x, y, z)) continue;
        // Identify horizontally exposed gable-end face (or underside-only soffit)
        let face = null;
        if (!pass.solid(x - 1, y, z)) face = '-x';
        else if (!pass.solid(x + 1, y, z)) face = '+x';
        else if (!pass.solid(x, y, z - 1)) face = '-z';
        else if (!pass.solid(x, y, z + 1)) face = '+z';
        const openBelow = !pass.solid(x, y - 1, z);
        if (!face && !openBelow) continue;

        const cells = new Uint8Array(Q ** 3);
        for (let iz = 0; iz < Q; iz++) {
          for (let iy = 0; iy < Q; iy++) {
            for (let ix = 0; ix < Q; ix++) {
              let m = ROOF;
              if (face) {
                const [, d] = wallQ(face, ix, iz);
                if (d === 0) {
                  if (iy === 0) m = 0;            // 0.25 m undercut eave shadow line
                  else if (iy <= 2) m = TIMBER;   // Nordic timber bargeboard/frieze beam
                  else m = ROOF;                  // top dark slate drip-edge lip
                }
              } else if (iy === 0 && (ix & 1) === 0) {
                m = TIMBER;                       // exposed interior eave ceiling rafter strips
              }
              cells[ix + Q * (iy + Q * iz)] = m;
            }
          }
        }
        const shape = createShape(Q, cells);
        if (shape && shapeHasMaterial(shape, ROOF)) pass.put(x, y, z, shape);
      }
    }
  }
}

/** Shape the Striped Lighthouse's glazed lantern room windows & plinth coping. */
function shapeLighthouseDetails(pass) {
  const { cx, cz, baseY, galleryY, lanternY0, lanternY1 } = CITADEL_LAYOUT.lighthouse;
  const fx = Math.floor(cx), fz = Math.floor(cz);

  // Framed 360-degree lantern room GLASS panes (mullioned 1 m casements reusing unified GLASS shapes!)
  mullionedWindow(pass, { face: '-z', line: fz - 2, u0: fx - 1, u1: fx + 1, y0: lanternY0, y1: lanternY1 });
  mullionedWindow(pass, { face: '-x', line: fx - 2, u0: fz - 1, u1: fz + 1, y0: lanternY0, y1: lanternY1 });
  mullionedWindow(pass, { face: '+x', line: fx + 2, u0: fz - 1, u1: fz + 1, y0: lanternY0, y1: lanternY1 });
  mullionedWindow(pass, { face: '+z', line: fz + 2, u0: fx - 1, u1: fx - 1, y0: lanternY0, y1: lanternY1 });
  mullionedWindow(pass, { face: '+z', line: fz + 2, u0: fx + 1, u1: fx + 1, y0: lanternY0, y1: lanternY1 });

  // Granite plinth cornice at y = 35
  shapeWallCoping(pass, [fx - 5, baseY + 3, fz - 5, fx + 5, baseY + 3, fz + 5], { materials: [DUST_SANDSTONE, CONCRETE] });
}

// --------------------------------------------------------------- public entry

/**
 * Carve Bastion Citadel's micro-shapes, framed windows, pitched slate roofs,
 * staircases, bunker embrasures, caged lamps, and 1:1 lattice/revolve twins.
 */
export function shapeSite(pass, kit) {
  const draft = createDraft(pass);

  // 1. Command Keep (3 storeys + beveled parapets + corner chamfers + corbel cornices + stairs)
  const keep = kit.features.find((f) => f.kind === 'building' && f.id === 'citadel-command-keep');
  if (keep) shapeCommandKeep(pass, draft, kit, keep);

  // 2. All 4 Barbican Gatehouse Towers + North Barracks + North Watchtower
  const barbicanIds = new Set(CITADEL_LAYOUT.barbicans.map((b) => b.id));
  const nordicIds = new Set([CITADEL_LAYOUT.barracks.id, CITADEL_LAYOUT.watchtower.id]);
  for (const b of kit.features) {
    if (b.kind !== 'building') continue;
    if (barbicanIds.has(b.id) || nordicIds.has(b.id)) {
      // Shape stairs, roofs, door reveals, lamps + unified 1 m mullioned windows!
      for (const s of b.stairs ?? []) flight(pass, [s.x0, s.y0, s.z0, s.x1, s.y1, s.z1], { rise: s.rise, materials: s.material });
      for (const w of b.windows ?? []) mullionedWindow(pass, w);
      for (const d of b.doors ?? []) doorReveal(draft, pass, { ...d, casing: CONCRETE, wallIds: DEFAULT_WALL_IDS });
      if (b.roofMat) {
        shapeRoof(pass, [b.minX - 2, b.eave + 1, b.minZ - 2, b.maxX + 2, b.ridge + 1, b.maxZ + 2], {
          materials: b.roofMat, eave: 2, ridge: SOOT_BRICK, rafters: TIMBER, verge: TIMBER,
        });
      }
      for (const l of b.lamps ?? []) cagedLamp(pass, l.x, l.y, l.z, { mount: 'ceiling', cage: METAL });
    }
  }
  // 2b. Shape all remaining exposed wall-plate ROOF cells into undercut slate cornices & Nordic timber friezes
  shapeRemainingRoofEaves(pass, kit);

  // 3. Barbican overhead arch bridge parapets (saddle-back merlons + beveled crenels)
  const ARCH_STONE = new Set([DUST_SANDSTONE]);
  for (const arch of CITADEL_LAYOUT.barbicanArches) {
    for (const [face, line] of [['-x', arch.x0], ['+x', arch.x1]]) {
      beveledParapet(draft, pass, kit, { face, line, u0: arch.z0, u1: arch.z1, y: arch.floorY + 1, capMat: CONCRETE, allowedIds: ARCH_STONE, saddle: true });
      beveledParapet(draft, pass, kit, { face, line, u0: arch.z0, u1: arch.z1, y: arch.parapetTop, capMat: CONCRETE, allowedIds: ARCH_STONE, saddle: true });
    }
  }

  // 5. Underground Bunker Gallery stairs + South Boat Quay twin exterior stone stairs + building entrance flights
  for (const st of kit.features) {
    if (st.kind !== 'citadel-stair') continue;
    flight(pass, [st.x0, st.y0, st.z0, st.x1, st.y1, st.z1], { rise: st.rise, materials: st.material });
  }
  shapeEntrances(pass, kit, BOX);

  // 6. Striped Fjord Lighthouse glazed lantern room + gallery rail + plinth coping
  shapeLighthouseDetails(pass);

  // 7. Coastal Island Ramparts, Casemate Seawall Prows, Bridge Cutwaters, Lantern Stanchions, Barriers & Quay
  shapeSeawallAndProps(pass, draft, kit);
  for (const br of CITADEL_LAYOUT.bridges) {
    for (const tz of [br.trussZ0, br.trussZ1]) {
      shapeWallCoping(pass, [br.deckX0, br.deckY + 1, tz, br.trussX0 - 1, br.deckY + 1, tz], { materials: [CONCRETE] });
      shapeWallCoping(pass, [br.trussX1 + 1, br.deckY + 1, tz, br.deckX1, br.deckY + 1, tz], { materials: [CONCRETE] });
    }
  }

  // 8. Perimeter Sandbag MG Nests (sculpted rounded BARRICADE courses across the island outer bastion)
  courses(pass, [468, 33, 464, 554, 34, 560], { materials: BARRICADE });

  // 9. Caged emissive MC_GLOWSTONE lamps across underground tunnels, bridge portals, barbican arches, piers & plaza
  for (const l of kit.features) {
    if (l.kind !== 'citadel-lamp') continue;
    cagedLamp(pass, l.x, l.y, l.z, { mount: l.mount ?? 'ceiling', face: l.face ?? '-z', cage: METAL });
  }

  // Commit all multi-feature drafted masonry/facade cells, then apply bunker embrasures so slit brows stay canonical
  draft.commit();
  const casemateIds = new Set(CITADEL_LAYOUT.casemates.map((c) => c.id));
  for (const b of kit.features) {
    if (b.kind === 'building' && casemateIds.has(b.id)) shapeConcreteBunker(pass, b);
  }

  // 10. 1:1 Lattice & Revolve Collision Twins (matched 1:1 by `mesh-pieces/sites/fjord-citadel.js`!)
  const { west, east } = citadelBridgeParts();
  applyLatticeParts(pass, west);
  applyLatticeParts(pass, east);
  applyLatticeParts(pass, citadelRadarParts());
  applyLatticeParts(pass, citadelLighthouseRevolveParts());
}
