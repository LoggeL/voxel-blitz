// Shaped cells & 1:1 lattice/revolve twins of Flag D: Downtown Island High-Rise Plaza (`fjord`).
// Replace-only micro-geometry strictly inside SITE_BOXES.citadel (404..620, 432..592).
//
// Exports:
//   - ENABLED, SITE, BOX, shapeSite(pass, kit)  — standard Conquest shape-pass contract
//   - citadelBridgeParts()                      — exact 1:1 twin bridge Warren trusses
//   - citadelRadarParts()                       — exact 1:1 naval radar mast lattice
//   - citadelLighthouseRevolveParts()           — exact 1:1 striped lighthouse + copper dome
//   - CITADEL_ROOF_BOXES                        — pitched roof boxes (empty for modernist flat-roof plaza)
//
// Generator/shape code: NEVER import `worlddata.js` or `templates.js`.

import {
  BARRICADE, BRICK, COBBLE_WALL, CONCRETE, CORRUGATED_STEEL, DUST_ROCK, DUST_SANDSTONE,
  GLASS, MC_GLOWSTONE, MC_WATER, METAL, PALE, PLANK, RUST, SOOT_BRICK, TERRACOTTA_ROOF,
  TIMBER, TRUCK_RED, WHITE_PLASTER,
} from '../../blocks.js';
import { SITE_BOXES } from '../../fjord-terrain.js';
import { CITADEL_LAYOUT } from '../citadel.js';
import {
  DEFAULT_WALL_IDS, applyLatticeParts, cagedLamp, courses, createDraft, createShape,
  doorReveal, flight, nordicWindow, revolveShellParts, shapeEntrances, shapeHasMaterial,
  shapeWallCoping, wallCell, wallQ,
} from './shared.js';

export const ENABLED = true;
export const SITE = 'citadel';
export const BOX = SITE_BOXES.citadel;

const SNAP = 0.125;
const snap = (v) => Math.round(v / SNAP) * SNAP + 0;

/** Retained export for API compatibility (Downtown Island towers use modernist flat crowns). */
export const CITADEL_ROOF_BOXES = Object.freeze([]);

// ------------------------------------------------ 1:1 lattice & revolve parts

/**
 * Exact Warren steel truss parts lists for both armored causeway bridges
 * (`citadel-west` and `citadel-east`), matching `buildCausewayBridges()` 1:1.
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
 * Exact 1:1 steel lattice parts list for the Command Spire's Naval Radar Mast
 * (`CITADEL_RADAR_SPEC`, y = 57..67).
 */
export function citadelRadarParts() {
  const { x: cx, z: cz } = CITADEL_LAYOUT.radar; // 512.5, 534.5
  const group = 'radar';
  const steel = { id: [METAL, RUST], mat: METAL, group };
  const rust = { id: [RUST, METAL], mat: RUST, group, tone: 0.95 };
  const parts = [];

  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    parts.push({
      kind: 'member',
      a: [snap(cx + sx * 2), 57, snap(cz + sz * 2)],
      b: [snap(cx + sx * 2), 61.5, snap(cz + sz * 2)],
      w: 0.5, h: 0.5, up: [0, 0, 1], ...steel,
    });
    parts.push({
      kind: 'member',
      a: [snap(cx + sx * 1), 61.5, snap(cz + sz * 1)],
      b: [snap(cx + sx * 1), 67.75, snap(cz + sz * 1)],
      w: 0.5, h: 0.5, up: [0, 0, 1], ...steel,
    });
  }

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

  addRing(67, 1, steel, 0.5);
  return parts;
}

/**
 * Exact 1:1 `revolve` parts list for the Striped Fjord Lighthouse + Patinated Copper Dome.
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

/** Undercut 0.25 m modernist spandrel cornice ledge along an exposed floor-slab edge. */
function spandrelCornice(draft, pass, kit, { face, line, u0, u1, y, trim, allowedIds = DEFAULT_WALL_IDS, skipRange = null }) {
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

/** 0.25 m beveled parapet crown along an exposed roof/terrace coping edge. */
function beveledParapet(draft, pass, kit, { face, line, u0, u1, y, capMat, allowedIds, skipRange = null }) {
  for (let u = u0; u <= u1; u++) {
    if (skipRange && u >= skipRange[0] && u <= skipRange[1]) continue;
    const [x, z] = wallCell(face, u, line);
    if (!safeToShape(pass, kit, x, y, z)) continue;
    if (pass.solid(x, y + 1, z)) continue;
    if (allowedIds && !allowedIds.has(pass.get(x, y, z))) continue;
    draft.paint(x, y, z, (ix, iy, iz) => {
      if (iy !== Q - 1) return undefined;
      const [, d] = wallQ(face, ix, iz);
      if (d === 0) return 0;
      if (capMat && d >= 1 && d <= 2) return capMat;
      return undefined;
    });
  }
}

/** Frame a window run as crisp 1 m mullioned curtain-wall bays (100% checkWindow-safe & lean distinct count!). */
function mullionedWindow(pass, w) {
  const frame = w.frame ?? CONCRETE;
  const sill = w.sill ?? CONCRETE;
  for (let u = w.u0; u <= w.u1; u++) {
    nordicWindow(pass, null, {
      face: w.face, line: w.line, u0: u, u1: u, y0: w.y0, y1: w.y1,
      frame, sill, lintel: null, mullions: false, wallIds: DEFAULT_WALL_IDS,
    });
  }
}

/**
 * Shape all 5 Downtown High-Rise Towers:
 * - Framed mullioned GLASS curtain walls (100% checkWindow-safe)
 * - Walkable 0.25 m switchback interior staircases
 * - 45-degree chamfered corner pilasters, modernist floor spandrel cornices, beveled roof parapets
 * - Recessed ground-floor lobby door reveals & caged overhead lights
 */
function shapeHighRiseTowers(pass, draft, kit) {
  const CORNER_MATS = new Set([CONCRETE, PALE, SOOT_BRICK]);
  const CONC_MAT = new Set([CONCRETE]);

  for (const spec of CITADEL_LAYOUT.towers) {
    const feat = kit.features.find((f) => f.kind === 'building' && f.id === spec.id);
    if (!feat) continue;

    // 1. Interior switchback staircases
    for (const s of feat.stairs ?? []) {
      flight(pass, [s.x0, s.y0, s.z0, s.x1, s.y1, s.z1], { rise: s.rise, materials: s.material });
    }

    // 2. Framed curtain-wall GLASS windows (uniform canonical mullions -> ultra-lean distinct budget!)
    for (const w of feat.windows ?? []) mullionedWindow(pass, w);

    // 3. Ground-floor lobby door surrounds
    for (const d of feat.doors ?? []) {
      doorReveal(draft, pass, { ...d, casing: CONCRETE, wallIds: DEFAULT_WALL_IDS });
    }

    // 4. Crisp 45-degree corner chamfers on lobby & rooftop crown tiers (keeps total shaped <= 6,600 & distinct lean!)
    const boxFor = (fi) => (spec.upperBox && fi >= spec.upperBox.fromFloor ? spec.upperBox : spec);
    const roofY = spec.floors[spec.floors.length - 1];
    const lobbyTopY = spec.floors[1];
    const sign = spec.signSkip;

    for (const [cx, cz, sx, sz] of [
      [spec.x0, spec.z0, -1, -1], [spec.x1, spec.z0, 1, -1],
      [spec.x0, spec.z1, -1, 1], [spec.x1, spec.z1, 1, 1],
    ]) {
      for (let y = spec.floorY + 1; y <= lobbyTopY; y++) {
        chamferCorner(draft, pass, kit, cx, y, cz, sx, sz, CORNER_MATS);
      }
    }
    const rb = boxFor(spec.floors.length - 2);
    for (const [cx, cz, sx, sz] of [
      [rb.x0, rb.z0, -1, -1], [rb.x1, rb.z0, 1, -1],
      [rb.x0, rb.z1, -1, 1], [rb.x1, rb.z1, 1, 1],
    ]) {
      for (let y = roofY - 4; y <= roofY + 1; y++) {
        chamferCorner(draft, pass, kit, cx, y, cz, sx, sz, CORNER_MATS);
      }
    }

    // 5. Architectural cornice ledge at rooftop crown (skipping BASTION CITADEL sign backing)
    const nSkip = (sign && roofY >= sign.y0 && roofY <= sign.y1) ? [sign.u0, sign.u1] : null;
    spandrelCornice(draft, pass, kit, { face: '-z', line: rb.z0, u0: rb.x0 + 1, u1: rb.x1 - 1, y: roofY, trim: PALE, allowedIds: CONC_MAT, skipRange: nSkip });
    spandrelCornice(draft, pass, kit, { face: '+z', line: rb.z1, u0: rb.x0 + 1, u1: rb.x1 - 1, y: roofY, trim: PALE, allowedIds: CONC_MAT });
    spandrelCornice(draft, pass, kit, { face: '-x', line: rb.x0, u0: rb.z0 + 1, u1: rb.z1 - 1, y: roofY, trim: PALE, allowedIds: CONC_MAT });
    spandrelCornice(draft, pass, kit, { face: '+x', line: rb.x1, u0: rb.z0 + 1, u1: rb.z1 - 1, y: roofY, trim: PALE, allowedIds: CONC_MAT });

    // 6. Beveled rooftop parapet crowns
    beveledParapet(draft, pass, kit, { face: '-z', line: rb.z0, u0: rb.x0 + 1, u1: rb.x1 - 1, y: roofY + 1, capMat: PALE, allowedIds: CONC_MAT });
    beveledParapet(draft, pass, kit, { face: '+z', line: rb.z1, u0: rb.x0 + 1, u1: rb.x1 - 1, y: roofY + 1, capMat: PALE, allowedIds: CONC_MAT });
    beveledParapet(draft, pass, kit, { face: '-x', line: rb.x0, u0: rb.z0 + 1, u1: rb.z1 - 1, y: roofY + 1, capMat: PALE, allowedIds: CONC_MAT });
    beveledParapet(draft, pass, kit, { face: '+x', line: rb.x1, u0: rb.z0 + 1, u1: rb.z1 - 1, y: roofY + 1, capMat: PALE, allowedIds: CONC_MAT });

    // 7. Caged ceiling lamps & Command Spire South Radar Deck sandbag courses
    for (const l of feat.lamps ?? []) cagedLamp(pass, l.x, l.y, l.z, { mount: 'ceiling', cage: METAL });
    if (spec.hasRadarDeck) {
      courses(pass, [504, 55, 538, 520, 55, 538], { materials: BARRICADE });
    }
  }
}

/**
 * Shape all 3 elevated glass-and-concrete skybridges:
 * - Framed curtain-wall GLASS panes (`checkWindow`-safe)
 * - Walkable 0.5 m half-slab threshold step at each skybridge's mid-span expansion joint
 *   so players glide smoothly across `low.y -> high.y` without jumping!
 */
function shapeSkybridges(pass, kit) {
  for (const w of kit.features) {
    if (w.kind !== 'citadel-sky-window') continue;
    mullionedWindow(pass, w);
  }
  // Half-height 0.5 m walkable ramp step at `high.stepAt` (iy = 0..1 solid CONCRETE, iy = 2..3 open air)
  const stepCells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) {
    for (let iy = 0; iy < 2; iy++) {
      for (let ix = 0; ix < Q; ix++) {
        stepCells[ix + Q * (iy + Q * iz)] = CONCRETE;
      }
    }
  }
  const halfStep = createShape(Q, stepCells);
  for (const sb of CITADEL_LAYOUT.skybridges) {
    const alongZ = sb.axis === 'z';
    const t = sb.high.stepAt;
    const y = sb.high.y;
    for (let u = sb.u0 + 1; u <= sb.u1 - 1; u++) {
      const [x, z] = alongZ ? [u, t] : [t, u];
      if (pass.get(x, y, z) === CONCRETE && safeToShape(pass, kit, x, y, z)) {
        pass.put(x, y, z, halfStep);
      }
    }
  }
}

/** Shape Bridgehead Security Portals, overhead skywalks, and North Waterfront Arcade. */
function shapeGatewaysAndArcade(pass, draft, kit) {
  const CONC_MAT = new Set([CONCRETE]);
  const ids = new Set([
    ...CITADEL_LAYOUT.gateways.map((g) => g.id),
    CITADEL_LAYOUT.arcade.id,
  ]);
  for (const b of kit.features) {
    if (b.kind !== 'building' || !ids.has(b.id)) continue;
    for (const s of b.stairs ?? []) {
      flight(pass, [s.x0, s.y0, s.z0, s.x1, s.y1, s.z1], { rise: s.rise, materials: s.material });
    }
    for (const w of b.windows ?? []) mullionedWindow(pass, w);
    for (const d of b.doors ?? []) doorReveal(draft, pass, { ...d, casing: CONCRETE, wallIds: DEFAULT_WALL_IDS });
    for (const l of b.lamps ?? []) cagedLamp(pass, l.x, l.y, l.z, { mount: 'ceiling', cage: METAL });
    // Corner chamfers & roof parapet bevel
    for (const [cx, cz, sx, sz] of [
      [b.minX, b.minZ, -1, -1], [b.maxX, b.minZ, 1, -1],
      [b.minX, b.maxZ, -1, 1], [b.maxX, b.maxZ, 1, 1],
    ]) {
      for (let y = b.floorY + 1; y <= b.eave; y++) chamferCorner(draft, pass, kit, cx, y, cz, sx, sz, CONC_MAT);
    }
    beveledParapet(draft, pass, kit, { face: '-z', line: b.minZ, u0: b.minX + 1, u1: b.maxX - 1, y: b.eave + 1, capMat: PALE, allowedIds: CONC_MAT });
    beveledParapet(draft, pass, kit, { face: '+z', line: b.maxZ, u0: b.minX + 1, u1: b.maxX - 1, y: b.eave + 1, capMat: PALE, allowedIds: CONC_MAT });
    beveledParapet(draft, pass, kit, { face: '-x', line: b.minX, u0: b.minZ + 1, u1: b.maxZ - 1, y: b.eave + 1, capMat: PALE, allowedIds: CONC_MAT });
    beveledParapet(draft, pass, kit, { face: '+x', line: b.maxX, u0: b.minZ + 1, u1: b.maxZ - 1, y: b.eave + 1, capMat: PALE, allowedIds: CONC_MAT });
  }
  // Frame glass guard panes on the two bridgehead pedestrian skywalks
  for (const w of CITADEL_LAYOUT.gatewayWalks) {
    for (let z = w.z0; z <= w.z1; z++) {
      if (pass.get(w.x0, w.parapetTop, z) === GLASS) {
        mullionedWindow(pass, { face: '-x', line: w.x0, u0: z, u1: z, y0: w.parapetTop, y1: w.parapetTop, frame: CONCRETE, sill: CONCRETE });
      }
      if (pass.get(w.x1, w.parapetTop, z) === GLASS) {
        mullionedWindow(pass, { face: '+x', line: w.x1, u0: z, u1: z, y0: w.parapetTop, y1: w.parapetTop, frame: CONCRETE, sill: CONCRETE });
      }
    }
  }
}

/** Shape the Striped Lighthouse's glazed lantern room windows & granite plinth coping. */
function shapeLighthouseDetails(pass) {
  const { cx, cz, baseY, lanternY0, lanternY1 } = CITADEL_LAYOUT.lighthouse;
  const fx = Math.floor(cx), fz = Math.floor(cz);
  mullionedWindow(pass, { face: '-z', line: fz - 2, u0: fx - 1, u1: fx + 1, y0: lanternY0, y1: lanternY1, frame: TIMBER, sill: CONCRETE });
  mullionedWindow(pass, { face: '-x', line: fx - 2, u0: fz - 1, u1: fz + 1, y0: lanternY0, y1: lanternY1, frame: TIMBER, sill: CONCRETE });
  mullionedWindow(pass, { face: '+x', line: fx + 2, u0: fz - 1, u1: fz + 1, y0: lanternY0, y1: lanternY1, frame: TIMBER, sill: CONCRETE });
  mullionedWindow(pass, { face: '+z', line: fz + 2, u0: fx - 1, u1: fx - 1, y0: lanternY0, y1: lanternY1, frame: TIMBER, sill: CONCRETE });
  mullionedWindow(pass, { face: '+z', line: fz + 2, u0: fx + 1, u1: fx + 1, y0: lanternY0, y1: lanternY1, frame: TIMBER, sill: CONCRETE });
  shapeWallCoping(pass, [fx - 5, baseY + 3, fz - 5, fx + 5, baseY + 3, fz + 5], { materials: [DUST_SANDSTONE, CONCRETE] });
}

/** Sculpt bridge pier cutwaters, promenade seawall coping, lantern stanchions, Jersey barriers & marine bollards. */
function shapePromenadeAndProps(pass, draft, kit) {
  // 1. Promenade seawall coping
  shapeWallCoping(pass, [466, 34, 461, 557, 34, 562], { materials: [PALE] });

  // 2. Bridge Granite Pier Cutwaters (y = 24..27): 45-degree wedge ice-breaker prows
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
    for (const tz of [br.trussZ0, br.trussZ1]) {
      shapeWallCoping(pass, [br.deckX0, br.deckY + 1, tz, br.trussX0 - 1, br.deckY + 1, tz], { materials: [CONCRETE] });
      shapeWallCoping(pass, [br.trussX1 + 1, br.deckY + 1, tz, br.deckX1, br.deckY + 1, tz], { materials: [CONCRETE] });
    }
  }

  // 3. Harbor & Plaza Lantern Stanchions (slim 0.5 m steel shaft + 0.75 m flanged base)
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

  // 4. Concrete Jersey Barriers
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

  // 5. South Boat Landing Quay coping & marine mooring bollards
  const q = CITADEL_LAYOUT.quay;
  for (let x = q.x0; x <= q.x1; x++) {
    if (pass.get(x, q.deckY, q.z1) === PALE && safeToShape(pass, kit, x, q.deckY, q.z1)) {
      draft.paint(x, q.deckY, q.z1, (ix, iy, iz) => (iy === Q - 1 && iz === Q - 1 ? 0 : undefined));
    }
  }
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

  // 6. Perimeter sandbag nests
  courses(pass, [468, 33, 468, 554, 34, 558], { materials: BARRICADE });
}

// --------------------------------------------------------------- public entry

/**
 * Carve Flag D Downtown Island High-Rise Plaza's micro-shapes, framed curtain-wall
 * windows, walkable staircases, skybridge steps, caged lamps, and 1:1 lattice/revolve twins.
 */
export function shapeSite(pass, kit) {
  const draft = createDraft(pass);

  // 1. All 5 Downtown High-Rise Towers
  shapeHighRiseTowers(pass, draft, kit);

  // 2. Elevated Glass-and-Concrete Skybridges (framed GLASS + 0.5 m walkable expansion steps)
  shapeSkybridges(pass, kit);

  // 3. Bridgehead Security Portals, Skywalks & North Waterfront Arcade
  shapeGatewaysAndArcade(pass, draft, kit);

  // 4. Waterfront Tunnel stairs, South Quay twin exterior stairs & auto-entrance flights
  for (const st of kit.features) {
    if (st.kind !== 'citadel-stair') continue;
    flight(pass, [st.x0, st.y0, st.z0, st.x1, st.y1, st.z1], { rise: st.rise, materials: st.material });
  }
  shapeEntrances(pass, kit, BOX);

  // 5. Striped Fjord Lighthouse glazed lantern room & plinth coping
  shapeLighthouseDetails(pass);

  // 6. Bridge cutwaters, promenade coping, stanchions, Jersey barriers, bollards & sandbags
  shapePromenadeAndProps(pass, draft, kit);

  // 7. Caged emissive lamps across tunnels, bridge portals, skybridges, piers & plaza
  for (const l of kit.features) {
    if (l.kind !== 'citadel-lamp') continue;
    cagedLamp(pass, l.x, l.y, l.z, { mount: l.mount ?? 'ceiling', face: l.face ?? '-z', cage: METAL });
  }

  // Commit multi-feature drafted masonry/facade cells
  draft.commit();

  // 8. 1:1 Lattice & Revolve Collision Twins (matched 1:1 by `mesh-pieces/sites/fjord-citadel.js`!)
  const { west, east } = citadelBridgeParts();
  applyLatticeParts(pass, west);
  applyLatticeParts(pass, east);
  applyLatticeParts(pass, citadelRadarParts());
  applyLatticeParts(pass, citadelLighthouseRevolveParts());
}
