// Shaped cells & 1:1 lattice steelwork parts list for Flag C: Valkyrie Viaduct
// (`fjord`, SITE_BOXES.viaduct: x 432..592, z 164..308).
//
// Replace-only 0.25 m micro-geometry over `../viaduct.js`:
//   - `viaductSteelParts()` defines the uniform 3 m Warren approach & stiffening
//     girder (exact 2:1 diagonals), twin pier portal catenary towers, soaring
//     central tied-arch (y 38..54), and both rooftop gatehouse signal/semaphore
//     masts — written here via `writeParts()` and drawn 1:1 by
//     `public/js/engine/mesh-pieces/sites/fjord-viaduct.js` (`drawPartsSteps`).
//   - All 6 skyline `ACCENT` aviation beacons (4 arch pier portals + 2 gatehouse
//     aerials) are sculpted into sleek 0.25 m tapered lantern finials, and pier
//     demolition markers into flush beveled warning plaques.
//   - All 4 pitched-roof Nordic buildings get framed `checkWindow`-safe GLASS
//     windows, lintels, sills, door surrounds, alternating stone quoins, smooth
//     0.25 m interior stairs, caged lamps, 1:1 `roofPitch` (ready for
//     `mesh-pieces/roofs.js` `roofSkins`), and chamfered under-eave soffit trim.
//   - East & west gorge embankment walls get sloped 0.25 m granite buttress caps,
//     beveled parapet coping, and recessed concrete lift grooves.
//   - All 3 concrete bunkers get beveled `embrasure` slits, ALL `BARRICADE`
//     sandbags get rounded `courses`, roadside Jersey barriers get authentic
//     sloped Jersey profiles, and shipping container flanks get corrugated ribs.
//
// Generator / shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  ACCENT, BARRICADE, CONCRETE, DUST_SANDSTONE, DUST_WOOD, GLASS, MC_GLOWSTONE,
  METAL, PALE, ROOF, RUST, TEAL_SIDING, TERRACOTTA_ROOF, TIMBER, WHITE_PLASTER,
} from '../../blocks.js';
import { SITE_BOXES } from '../../fjord-terrain.js';
import { VIADUCT_ARCH_NODES, VIADUCT_LAYOUT, viaductArchY } from '../viaduct.js';
import {
  applyLatticeParts, cagedLamp, corniceBand, createDraft, createShape, flight,
  nordicWindow, shapeConcreteBunker, shapeEntrances, shapeGuardRail,
  shapeHasMaterial, shapeNordicBuilding, shapeSandbags, shapeWallCoping, wallQ,
} from './shared.js';

export const ENABLED = true;
export const SITE = 'viaduct';
/** Exact inclusive voxel bounds for Flag C Valkyrie Viaduct (`SITE_BOXES.viaduct`). */
export const BOX = Object.freeze({
  x0: SITE_BOXES.viaduct.minX,
  y0: 1,
  z0: SITE_BOXES.viaduct.minZ,
  x1: SITE_BOXES.viaduct.maxX,
  y1: SITE_BOXES.viaduct.y1,
  z1: SITE_BOXES.viaduct.maxZ,
});

const Q = 4;
const SNAP = 0.125;
const snap = (v) => Math.round(v / SNAP) * SNAP + 0;

/** Wall materials that receive flush lintels/casings/quoins (keeps TIMBER belt beams crisp). */
const FACADE_WALLS = Object.freeze(new Set([WHITE_PLASTER, DUST_WOOD, DUST_SANDSTONE, CONCRETE]));

// -------------------------------------------- 1:1 steelwork lattice-parts list

/**
 * Exact steelwork parts list for Valkyrie Viaduct (`shared/world/lattice-parts.js`):
 *   - Uniform 3 m Warren approach trusses (`group: 'truss'`)
 *   - Twin pier portal catenary towers + rooftop gatehouse signal masts (`group: 'portal'`)
 *   - Central stiffening Warren girder + soaring tied-arch (`group: 'arch'`)
 *
 * Shared 1:1 between `shapes/viaduct.js` (`applyLatticeParts`) and
 * `public/js/engine/mesh-pieces/sites/fjord-viaduct.js` (`drawPartsSteps`).
 */
export function viaductSteelParts() {
  const parts = [];
  const [zN, zS] = VIADUCT_LAYOUT.trussZs; // 229, 242
  const zA = snap(zN + 0.5), zB = snap(zS + 0.5);
  const yBot = 38.0;
  const yTop = 44.5;
  const ids = [METAL, RUST];

  // 1. Approach Warren Trusses (west 484..499, east 524..539 — 5 identical 3 m bays each!)
  const trussChord = { id: ids, mat: METAL, group: 'truss' };
  const trussWeb = { id: ids, mat: RUST, group: 'truss', tone: 0.95 };
  for (const side of [VIADUCT_LAYOUT.approachWest, VIADUCT_LAYOUT.approachEast]) {
    const { x0, x1, bays } = side;
    const xA = snap(x0 + 0.5), xB = snap(x1 + 0.5);
    for (const z of [zA, zB]) {
      parts.push({ kind: 'member', a: [xA, yTop, z], b: [xB, yTop, z], w: 0.5, h: 0.5, up: [0, 0, 1], ...trussChord });
      for (let i = 0; i < bays.length; i++) {
        const bx = snap(bays[i] + 0.5);
        parts.push({ kind: 'member', a: [bx, yBot, z], b: [bx, yTop, z], w: 0.5, h: 0.5, up: [0, 0, 1], ...trussChord, tone: 0.95 });
        if (i + 1 < bays.length) {
          const nx = snap(bays[i + 1] + 0.5);
          const a = i % 2 === 0 ? [bx, 38.5, z] : [bx, yTop, z];
          const b = i % 2 === 0 ? [nx, yTop, z] : [nx, 38.5, z];
          parts.push({ kind: 'brace', a, b, w: 0.25, h: 0.5, up: [0, 0, 1], ...trussWeb });
        }
      }
    }
    for (const bayX of bays) {
      const px = snap(bayX + 0.5);
      parts.push({ kind: 'member', a: [px, yTop, zA], b: [px, yTop, zB], w: 0.5, h: 0.5, up: [1, 0, 0], ...trussChord, tone: 0.95 });
    }
  }

  // 2. Twin Pier Portal Catenary Towers (x 499..501 & x 522..524, y 38..49)
  const portalSteel = { id: ids, mat: METAL, group: 'portal' };
  const portalWeb = { id: ids, mat: RUST, group: 'portal', tone: 0.95 };
  for (const p of VIADUCT_LAYOUT.pierPortals) {
    const px0 = snap(p.x0 + 0.5), px1 = snap(p.x1 + 0.5);
    const pyTop = snap(p.y1 + 0.5);
    const midX = snap(((p.x0 + p.x1) >> 1) + 0.5);
    for (const z of [zA, zB]) {
      parts.push({ kind: 'member', a: [px0, yBot, z], b: [px0, pyTop, z], w: 0.5, h: 0.5, up: [0, 0, 1], ...portalSteel });
      parts.push({ kind: 'member', a: [px1, yBot, z], b: [px1, pyTop, z], w: 0.5, h: 0.5, up: [0, 0, 1], ...portalSteel });
      parts.push({ kind: 'member', a: [px0, 45.5, z], b: [px1, 45.5, z], w: 0.5, h: 0.5, up: [0, 0, 1], ...portalSteel });
      parts.push({ kind: 'member', a: [px0, pyTop, z], b: [px1, pyTop, z], w: 0.5, h: 0.5, up: [0, 0, 1], ...portalSteel });
      parts.push({ kind: 'brace', a: [px0, 45.5, z], b: [px1, pyTop, z], w: 0.25, h: 0.5, up: [0, 0, 1], ...portalWeb });
      parts.push({ kind: 'brace', a: [px1, 45.5, z], b: [px0, pyTop, z], w: 0.25, h: 0.5, up: [0, 0, 1], ...portalWeb });
      parts.push({ kind: 'member', a: [midX, pyTop, z], b: [midX, snap(p.y1 + 3.0), z], w: 0.25, h: 0.25, up: [0, 0, 1], ...portalSteel });
    }
    for (const cy of p.crossYs) {
      const py = snap(cy + 0.5);
      parts.push({ kind: 'member', a: [px0, py, zA], b: [px0, py, zB], w: 0.5, h: 0.5, up: [1, 0, 0], ...portalSteel, tone: 0.95 });
      parts.push({ kind: 'member', a: [px1, py, zA], b: [px1, py, zB], w: 0.5, h: 0.5, up: [1, 0, 0], ...portalSteel, tone: 0.95 });
    }
    for (let z = zN + 2; z <= zS - 2; z += 3) {
      const pz = snap(z + 0.5);
      parts.push({ kind: 'member', a: [px0, snap(p.crossYs[0] + 0.5), pz], b: [px0, snap(p.crossYs[1] + 0.5), pz], w: 0.25, h: 0.25, up: [1, 0, 0], ...portalWeb });
      parts.push({ kind: 'member', a: [px1, snap(p.crossYs[0] + 0.5), pz], b: [px1, snap(p.crossYs[1] + 0.5), pz], w: 0.25, h: 0.25, up: [1, 0, 0], ...portalWeb });
    }
  }

  // Rooftop Gatehouse Signal Semaphore & Aerial Masts (razor-smooth 0.25 m steel!)
  parts.push({ kind: 'member', a: [476.5, 54.0, 248.5], b: [476.5, 56.0, 248.5], w: 0.25, h: 0.25, up: [0, 0, 1], ...portalSteel });
  parts.push({ kind: 'member', a: [474.125, 55.5, 248.5], b: [478.875, 55.5, 248.5], w: 0.25, h: 0.25, up: [0, 1, 0], ...portalWeb });
  parts.push({ kind: 'member', a: [541.5, 50.0, 251.5], b: [541.5, 53.0, 251.5], w: 0.25, h: 0.25, up: [0, 0, 1], ...portalSteel });

  // 3. Central Stiffening Warren Girder (y 38..44) + Soaring Steel Tied-Arch (x 501..522, crown y 54)
  const archChord = { id: ids, mat: METAL, group: 'arch' };
  const archWeb = { id: ids, mat: RUST, group: 'arch', tone: 0.95 };
  const { x0, x1, hangers, crossXs, kneeXs } = VIADUCT_LAYOUT.archSpan;
  for (const z of [zA, zB]) {
    parts.push({ kind: 'member', a: [snap(x0 + 0.5), yTop, z], b: [snap(x1 + 0.5), yTop, z], w: 0.5, h: 0.5, up: [0, 0, 1], ...archChord });
    for (const [xa, xb, riseRight] of [[501, 504, true], [504, 507, true], [507, 510, true], [513, 516, false], [516, 519, false], [519, 522, false]]) {
      const a = riseRight ? [snap(xa + 0.5), 38.5, z] : [snap(xb + 0.5), 38.5, z];
      const b = riseRight ? [snap(xb + 0.5), yTop, z] : [snap(xa + 0.5), yTop, z];
      parts.push({ kind: 'brace', a, b, w: 0.25, h: 0.5, up: [0, 0, 1], ...archWeb });
    }
    for (let i = 1; i < VIADUCT_ARCH_NODES.length; i++) {
      const [ax, ay] = VIADUCT_ARCH_NODES[i - 1];
      const [bx, by] = VIADUCT_ARCH_NODES[i];
      parts.push({
        kind: 'member',
        a: [snap(ax + 0.5), snap(ay + 0.5), z],
        b: [snap(bx + 0.5), snap(by + 0.5), z],
        w: 0.5, h: 0.5, up: [0, 0, 1],
        ...archChord,
      });
    }
    for (const hx of hangers) {
      const px = snap(hx + 0.5);
      const topY = snap(viaductArchY(hx) + 0.5);
      parts.push({ kind: 'member', a: [px, yBot, z], b: [px, topY, z], w: 0.5, h: 0.5, up: [0, 0, 1], ...archChord, tone: 0.95 });
    }
  }
  for (const cx of crossXs) {
    const px = snap(cx + 0.5), py = snap(viaductArchY(cx) + 0.5);
    parts.push({ kind: 'member', a: [px, py, zA], b: [px, py, zB], w: 0.5, h: 0.5, up: [1, 0, 0], ...archChord, tone: 0.95 });
  }
  for (const kx of kneeXs) {
    const px = snap(kx + 0.5), py = snap(viaductArchY(kx) + 0.5);
    parts.push({ kind: 'member', a: [px, py, zA], b: [px, py, snap(zA + 2.25)], w: 0.5, h: 0.5, up: [1, 0, 0], ...archChord, tone: 0.95 });
    parts.push({ kind: 'member', a: [px, py, zB], b: [px, py, snap(zB - 2.25)], w: 0.5, h: 0.5, up: [1, 0, 0], ...archChord, tone: 0.95 });
  }

  return parts;
}

// ----------------------------------------- sleek 0.25 m aviation beacon finials

/**
 * Sculpt all skyline `ACCENT` beacon cubes (4 viaduct pier portal finials + 2
 * rooftop gatehouse aerial tips) and pad bollards into sleek 0.25 m tapered
 * aviation lantern finials, and pier demolition markers into flush beveled
 * warning plaques (eliminating bulky 1 m orange cubes on the skyline!).
 */
function shapeAviationBeaconsAndMarkers(pass) {
  // 1. Sleek tapered aviation lantern finial (1 canonical shape: steel collar + slim orange lens)
  const finialCells = new Uint8Array(Q ** 3);
  for (let iz = 1; iz <= 2; iz++) {
    for (let ix = 1; ix <= 2; ix++) {
      finialCells[ix + Q * (0 + Q * iz)] = METAL;  // 0.5 m mounting collar
      finialCells[ix + Q * (1 + Q * iz)] = ACCENT; // 0.5 m beacon lens body
    }
  }
  // Tapered slim crown tip (0.25 m) at iy = 2
  finialCells[1 + Q * (2 + Q * 1)] = ACCENT;
  finialCells[2 + Q * (2 + Q * 2)] = ACCENT;
  const finialShape = createShape(Q, finialCells);

  const skylineBeacons = [
    // 4 viaduct pier portal finials atop the steel arch portals
    [500, 52, 229], [523, 52, 229], [500, 52, 242], [523, 52, 242],
    // West Gatehouse semaphore finial & East Overwatch aerial finial
    [476, 56, 248], [541, 53, 251],
    // Jeep pad corner marker bollards & fuel tank relief valve
    [468, 35, 216], [477, 35, 216], [547, 35, 216], [556, 35, 216],
    [565, 38, 216],
  ];
  for (const [x, y, z] of skylineBeacons) {
    if (pass.get(x, y, z) === ACCENT && shapeHasMaterial(finialShape, ACCENT)) {
      pass.put(x, y, z, finialShape);
    }
  }

  // 2. Flush beveled pier demolition warning plaques (recessed orange stencil on granite cutwater)
  for (const [face, z] of [['-z', 227], ['+z', 244]]) {
    const plaqueCells = new Uint8Array(Q ** 3);
    for (let iz = 0; iz < Q; iz++) {
      for (let iy = 0; iy < Q; iy++) {
        for (let ix = 0; ix < Q; ix++) {
          const [q, d] = wallQ(face, ix, iz);
          if (d === 0) {
            // Centered 0.5 x 0.5 m hazard warning plate inset in granite border
            plaqueCells[ix + Q * (iy + Q * iz)] = (q >= 1 && q <= 2 && iy >= 1 && iy <= 2) ? ACCENT : DUST_SANDSTONE;
          } else {
            plaqueCells[ix + Q * (iy + Q * iz)] = DUST_SANDSTONE;
          }
        }
      }
    }
    const plaqueShape = createShape(Q, plaqueCells);
    for (const [x, y] of [[499, 24], [523, 24], [500, 35], [524, 35]]) {
      if (pass.get(x, y, z) === ACCENT && shapeHasMaterial(plaqueShape, ACCENT)) {
        pass.put(x, y, z, plaqueShape);
      }
    }
  }
}

// ----------------------------------------- architectural micro-shaping helpers

function shapeSnowShed(pass, draft, shed) {
  const { x0, x1, z0, z1, floorY, roofY } = shed;
  const wallIds = new Set([CONCRETE, DUST_SANDSTONE]);
  corniceBand(draft, pass, { face: '-z', line: z0, u0: x0, u1: x1, y: roofY, trim: PALE, undercut: true, wallIds });
  corniceBand(draft, pass, { face: '+z', line: z1, u0: x0, u1: x1, y: roofY, trim: PALE, undercut: true, wallIds });
  for (let x = x0; x <= x1; x++) {
    const isPier = (x - x0) % 4 === 0 || x === x1;
    if (isPier) {
      for (let y = floorY + 2; y <= roofY - 2; y++) {
        if (pass.get(x, y, z1) !== DUST_SANDSTONE) continue;
        draft.paint(x, y, z1, (ix, iy, iz) => (iz === 3 && (ix === 0 || ix === 3) ? 0 : undefined));
      }
      if (pass.get(x, roofY - 1, z1) === CONCRETE) {
        draft.paint(x, roofY - 1, z1, (ix, iy, iz) => (iz === 3 && iy === 0 ? DUST_SANDSTONE : undefined));
      }
    } else {
      if (pass.get(x, floorY + 1, z1) === CONCRETE) {
        draft.paint(x, floorY + 1, z1, (ix, iy, iz) => (iy === 3 && iz === 3 ? 0 : undefined));
      }
      if (pass.get(x, roofY - 1, z1) === CONCRETE) {
        draft.paint(x, roofY - 1, z1, (ix, iy, iz) => (iy === 0 && iz === 3 ? 0 : undefined));
      }
    }
    for (const ly of [floorY + 2, floorY + 5]) {
      if (pass.get(x, ly, z0) !== CONCRETE) continue;
      draft.paint(x, ly, z0, (ix, iy, iz) => (iz === 0 && iy === 0 ? 0 : undefined));
    }
  }
  if (Array.isArray(shed.lamps)) {
    for (const l of shed.lamps) cagedLamp(pass, l.x, l.y, l.z, { mount: 'ceiling', cage: METAL });
  }
}

/**
 * Chamfer the remaining wall-plate `ROOF` / `TERRACOTTA_ROOF` cells at
 * `y = eave + 1` along each pitched building's perimeter (which sit directly
 * under the gable wall/slope so `roofPitch` skips them) into crisp undercut
 * timber-trimmed eave/verge soffits. Never touches any cell shaped by `roofPitch`.
 */
function shapeRoofWallPlates(pass, draft, b) {
  const y = b.eave + 1;
  const mat = b.roofMat;
  if (mat !== ROOF && mat !== TERRACOTTA_ROOF) return;
  const trim = (x, z, face) => {
    if (pass.get(x, y, z) !== mat || pass.solid(x, y + 1, z) === false) return;
    draft.paint(x, y, z, (ix, iy, iz) => {
      const [, d] = wallQ(face, ix, iz);
      if (d !== 0) return undefined;
      if (iy === 0) return 0;      // 0.25 m undercut shadow drip
      if (iy === 1) return TIMBER; // dark timber frieze strip under eave
      return undefined;
    });
  };
  for (let x = b.minX; x <= b.maxX; x++) {
    trim(x, b.minZ, '-z');
    trim(x, b.maxZ, '+z');
  }
  for (let z = b.minZ + 1; z <= b.maxZ - 1; z++) {
    trim(b.minX, z, '-x');
    trim(b.maxX, z, '+x');
  }
}

/** Shape East & West gorge embankments: sloped buttress caps, beveled parapet coping & lift grooves. */
function shapeEmbankments(pass, draft, kit) {
  const emb = kit.features.find((f) => f.kind === 'embankment');
  if (!emb) return;
  // 1. Sloped 0.25 m chamfered caps on projecting granite buttress piers (facing outward toward fjord)
  for (const { x, y, z, face } of emb.buttresses) {
    if (pass.get(x, y, z) !== CONCRETE) continue;
    draft.paint(x, y, z, (ix, iy, iz) => {
      const [, d] = wallQ(face, ix, iz);
      // 45° outward weathering slope across top half of buttress cap
      if (iy === 3 && d < 3) return 0;
      if (iy === 2 && d < 2) return 0;
      if (iy === 1 && d === 0) return 0;
      return undefined;
    });
  }
  // 2. Beveled granite-trimmed coping along south embankment parapet (y = topY + 1)
  for (const { x, y, z, face } of emb.parapets) {
    if (pass.get(x, y, z) !== CONCRETE) continue;
    draft.paint(x, y, z, (ix, iy, iz) => {
      const [, d] = wallQ(face, ix, iz);
      if (iy === 3 && (d === 0 || d === 3)) return 0; // crisp double-bevel parapet crown
      if (iy === 2 && d === 0) return DUST_SANDSTONE; // dressed granite coping course
      return undefined;
    });
  }
  // 3. Recessed horizontal concrete lift grooves on the gorge embankment walls (reuses pier lift shapes!)
  for (const { x, y, z, face } of emb.liftCourses) {
    if (pass.get(x, y, z) !== CONCRETE) continue;
    draft.paint(x, y, z, (ix, iy, iz) => {
      const [, d] = wallQ(face, ix, iz);
      return d === 0 && iy === 0 ? 0 : undefined;
    });
  }
}

/** Shape concrete Jersey road barriers (and ACCENT end markers) into sloped 0.25 m Jersey profiles. */
function shapeJerseyBarriers(pass, draft) {
  for (const [bx, bz] of [[444, 226], [452, 242], [574, 225], [572, 239]]) {
    for (let x = bx - 2; x <= bx + 1; x++) {
      for (let y = 34; y <= 37; y++) {
        const id = pass.get(x, y, bz);
        if (id !== CONCRETE && id !== ACCENT) continue;
        // Only shape the barrier body (above ground: top block & base block)
        if (!pass.solid(x, y - 1, bz)) continue;
        const isTop = !pass.solid(x, y + 1, bz);
        draft.paint(x, y, bz, (ix, iy, iz) => {
          if (isTop) {
            // Sloped upper Jersey waist tapering to 0.5 m crown
            if (iz === 0 || iz === 3) return 0;
            return undefined;
          }
          // Lower flared Jersey toe tapering inward at top quarters
          if (iy >= 2 && (iz === 0 || iz === 3)) return 0;
          return undefined;
        });
      }
    }
  }
}

/** Add crisp 0.25 m vertical corrugated wall ribs on the East North shipping container. */
function shapeShippingContainer(pass, draft) {
  // Container at (565, 209), alongX, length 8 -> x 561..568, z 208..210, y 35..37
  for (let x = 562; x <= 567; x++) {
    for (const [face, z] of [['-z', 208], ['+z', 210]]) {
      for (let y = 35; y <= 36; y++) {
        if (pass.get(x, y, z) !== TEAL_SIDING) continue;
        draft.paint(x, y, z, (ix, iy, iz) => {
          const [q, d] = wallQ(face, ix, iz);
          return d === 0 && (q === 1 || q === 3) ? 0 : undefined;
        });
      }
    }
  }
}

/** Shape viaduct bridge deck parapets, pier refuge balconies, lanterns & waterfront stairs. */
function shapeViaductBridgeAndWaterfront(pass, draft) {
  const deckY = VIADUCT_LAYOUT.deckY;
  // 1. Armored concrete approach bridge parapets (y = 37, z = 229 & 242, off central steel span)
  for (const z of VIADUCT_LAYOUT.trussZs) {
    shapeWallCoping(pass, [484, deckY + 1, z, 498, deckY + 1, z], { materials: CONCRETE });
    shapeWallCoping(pass, [525, deckY + 1, z, 539, deckY + 1, z], { materials: CONCRETE });
  }
  // 2. Pier refuge balcony dressed-granite parapets (y = 37) & sculpted post lanterns (y = 38)
  for (const pier of [VIADUCT_LAYOUT.westPier, VIADUCT_LAYOUT.eastPier]) {
    shapeWallCoping(pass, [pier.x0, deckY + 1, 227, pier.x1, deckY + 1, 228], { materials: DUST_SANDSTONE });
    shapeWallCoping(pass, [pier.x0, deckY + 1, 243, pier.x1, deckY + 1, 244], { materials: DUST_SANDSTONE });
    cagedLamp(pass, pier.x0, deckY + 2, 228, { mount: 'post', cage: METAL });
    cagedLamp(pass, pier.x1, deckY + 2, 243, { mount: 'post', cage: METAL });
  }
  for (const p of VIADUCT_LAYOUT.pierPortals) {
    cagedLamp(pass, p.x0, 44, 235, { mount: 'ceiling', cage: METAL });
    cagedLamp(pass, p.x1, 44, 236, { mount: 'ceiling', cage: METAL });
  }
  // 3. Bridge truss roadway wall sconces (y = 42 at z = 230 & 241)
  for (const lx of [490, 504, 519, 530]) {
    cagedLamp(pass, lx, 42, 230, { mount: 'wall', face: '+z', cage: METAL });
    cagedLamp(pass, lx, 42, 241, { mount: 'wall', face: '-z', cage: METAL });
  }
  // 4. North abutment shoulder stone parapets (y = 35, above shoulder ground y = 34)
  shapeWallCoping(pass, [493, 35, 226, 493, 35, 228], { materials: DUST_SANDSTONE });
  shapeWallCoping(pass, [530, 35, 226, 530, 35, 228], { materials: DUST_SANDSTONE });

  // 5. Smooth 0.25 m flights on BOTH waterfront inspection stairwells & East Overwatch exterior stairs
  const ws = VIADUCT_LAYOUT.westWaterfrontStairs;
  flight(pass, [ws.x0, ws.y0, ws.z0, ws.x1, ws.y1 - 1, ws.z1], { rise: ws.rise, materials: CONCRETE });
  const es = VIADUCT_LAYOUT.eastWaterfrontStairs;
  flight(pass, [es.x0, es.y0, es.z0, es.x1, es.y1 - 1, es.z1], { rise: es.rise, materials: CONCRETE });
  const eos = VIADUCT_LAYOUT.eastOverwatchStairs;
  flight(pass, [eos.x0, eos.y0, eos.z0, eos.x1 + 1, eos.y1, eos.z1], { rise: eos.rise, materials: CONCRETE });

  // 6. Waterfront inspection ledge guardrails & bulkhead wall sconces
  shapeGuardRail(pass, [496, 25, 244, 496, 25, 248], { materials: RUST });
  shapeGuardRail(pass, [527, 25, 244, 527, 25, 248], { materials: RUST });
  cagedLamp(pass, 493, 27, 247, { mount: 'wall', face: '+x', cage: METAL });
  cagedLamp(pass, 530, 27, 247, { mount: 'wall', face: '-x', cage: METAL });

  // 7. Undercut horizontal rustication lift belts on twin piers & gorge abutments
  for (const pier of [VIADUCT_LAYOUT.westPier, VIADUCT_LAYOUT.eastPier]) {
    for (const [face, x] of [['-x', pier.x0], ['+x', pier.x1]]) {
      for (const y of [25, 29, 33]) {
        for (let z = 229; z <= 242; z++) {
          if (pass.get(x, y, z) !== CONCRETE) continue;
          draft.paint(x, y, z, (ix, iy, iz) => {
            const [, d] = wallQ(face, ix, iz);
            return d === 0 && iy === 0 ? 0 : undefined;
          });
        }
      }
    }
  }
  for (const [face, x] of [['+x', 493], ['-x', 530]]) {
    for (const y of [27, 31]) {
      for (let z = 229; z <= 242; z++) {
        if (pass.get(x, y, z) !== CONCRETE) continue;
        draft.paint(x, y, z, (ix, iy, iz) => {
          const [, d] = wallQ(face, ix, iz);
          return d === 0 && iy === 0 ? 0 : undefined;
        });
      }
    }
  }
  for (const [face, z] of [['-z', 229], ['+z', 242]]) {
    for (const y of [27, 31]) {
      for (const [ax0, ax1] of [[484, 493], [530, 539]]) {
        for (let x = ax0; x <= ax1; x++) {
          if (pass.get(x, y, z) !== CONCRETE) continue;
          draft.paint(x, y, z, (ix, iy, iz) => {
            const [, d] = wallQ(face, ix, iz);
            return d === 0 && iy === 0 ? 0 : undefined;
          });
        }
      }
    }
  }
  // 8. Riveted steel I-beam web recess along the entire 56 m viaduct outer deck fascia (z = 229 & 242, y = 35..36)
  for (const [face, z] of [['-z', 229], ['+z', 242]]) {
    for (let x = 484; x <= 539; x++) {
      for (const y of [deckY - 1, deckY]) {
        if (pass.get(x, y, z) !== METAL) continue;
        draft.paint(x, y, z, (ix, iy, iz) => {
          const [, d] = wallQ(face, ix, iz);
          return d === 0 && (iy === 1 || iy === 2) ? 0 : undefined;
        });
      }
    }
  }
}

/** Frame the windshields of parked/wrecked trucks so 100% of GLASS cells in the site are framed. */
function shapeVehicleWindshields(pass) {
  for (const [wx, z0, z1] of [[451, 241, 243], [578, 243, 245]]) {
    for (let z = z0; z <= z1; z++) {
      for (let y = 34; y <= 40; y++) {
        if (pass.get(wx, y, z) === GLASS) {
          nordicWindow(pass, null, { face: '+x', line: wx, u0: z, u1: z, y0: y, y1: y, frame: METAL, sill: RUST, lintel: null, mullions: false });
        }
      }
    }
  }
}

// ------------------------------------------------------------ site entry

export function shapeSite(pass, kit) {
  const draft = createDraft(pass);

  // 1. All 4 pitched-roof Nordic buildings (stairs, checkWindow-safe windows, doors, quoins, roofPitch, caged lamps)
  for (const f of kit.features) {
    if (f.kind !== 'building') continue;
    if (f.minX < BOX.x0 || f.maxX > BOX.x1 || f.minZ < BOX.z0 || f.maxZ > BOX.z1) continue;
    if (f.bunker) {
      shapeConcreteBunker(pass, f);
    } else {
      const stoneWall = f.wall === DUST_SANDSTONE;
      shapeNordicBuilding(pass, draft, f, {
        shutters: null,
        quoins: stoneWall,
        casing: stoneWall ? CONCRETE : DUST_SANDSTONE,
        sill: stoneWall ? CONCRETE : DUST_SANDSTONE,
        lintel: stoneWall ? CONCRETE : DUST_SANDSTONE,
        wallIds: FACADE_WALLS,
      });
      // Chamfer exposed wall-plate roof/copper fascia cells beneath roof slopes
      shapeRoofWallPlates(pass, draft, f);
    }
  }

  // 2. Armored concrete snow-shed galleries
  for (const s of kit.features) {
    if (s.kind !== 'snowshed') continue;
    if (s.x0 < BOX.x0 || s.x1 > BOX.x1 || s.z0 < BOX.z0 || s.z1 > BOX.z1) continue;
    shapeSnowShed(pass, draft, s);
  }

  // 3. Viaduct bridge parapets, pier balconies, lanterns & waterfront stairwells
  shapeViaductBridgeAndWaterfront(pass, draft);

  // 4. East & West gorge embankments (sloped granite buttress caps, parapet coping & lift grooves)
  shapeEmbankments(pass, draft, kit);

  // 5. Grounded entrance stairs recorded by `buildEntrances(kit)`
  shapeEntrances(pass, kit, BOX);

  // 6. ALL BARRICADE sandbag fortifications (AA pit, all 5 MG nests, bridgehead walls & crate tarps!)
  shapeSandbags(pass, [454, 30, 198, 568, 39, 265], { materials: BARRICADE });

  // 7. Sloped 0.25 m concrete Jersey road barriers & corrugated shipping container ribs
  shapeJerseyBarriers(pass, draft);
  shapeShippingContainer(pass, draft);

  // 8. Frame truck windshields so every GLASS cell in the site satisfies checkWindow
  shapeVehicleWindshields(pass);

  // 9. Sleek 0.25 m skyline aviation beacon finials & flush pier warning plaques
  shapeAviationBeaconsAndMarkers(pass);

  draft.commit();

  // 10. 1:1 Steel tied-arch, pier portal towers, rooftop signal masts & Warren trusses (matches fjord-viaduct.js!)
  applyLatticeParts(pass, viaductSteelParts());
}
