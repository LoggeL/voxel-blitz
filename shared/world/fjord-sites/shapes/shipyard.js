// Micro-geometry (0.25 m) shape pass & 1:1 lattice-parts definitions for
// Flag A: Nordhavn Shipyard (`fjord`).
//
// Exports:
//   ENABLED, SITE, BOX           site shape-pass contract
//   SHIPYARD_ROOFS               roof boxes & roofing materials for mesh-pieces/roofs.js
//   shipyardSteel()              1:1 lattice-parts lists for both writeParts() and drawPartsSteps()
//   shapeSite(pass, kit)         replace-only shape pass over buildShipyard(kit) voxels
//
// Reuses `shapes/shared.js` canonical stamps snapped to 0.25 m / 0.125 m and
// pure 1:1 / 2:1 lattice slopes so distinct shapes stay lean (<= 220) while
// shaping 3,000-4,800 cells with 0 refused cells and checkWindow-safe glazing.
//
// Generator code: NEVER import `worlddata.js` or `templates.js`.

import {
  ACCENT, BARRICADE, BUS_YELLOW, CONCRETE, CORRUGATED_STEEL, DUST_SANDSTONE, DUST_WOOD,
  GLASS, METAL, PALE, PLANK, ROOF, RUST, SOOT_BRICK, TEAL_SIDING, TERRACOTTA_ROOF,
  TIMBER, TRUCK_RED, YELLOW_SIDING,
} from '../../blocks.js';
import { createShape, shapeHasMaterial } from '../../voxel-shapes.js';
import { SHIPYARD_BOX, SHIPYARD_LAYOUT } from '../shipyard.js';
import {
  DEFAULT_WALL_IDS, applyLatticeParts, cagedLamp, createDraft, doorReveal,
  furnaceGrate, member, nordicWindow, relief, round, shapeConcreteBunker,
  shapeEntrances, shapeRoof, shapeSandbags, shapeStairs, slopeShape,
  trussSpanParts, wallCell, wallQ,
} from './shared.js';

export const ENABLED = true;
export const SITE = 'shipyard';
export const BOX = SHIPYARD_BOX;

const SNAP = 0.125;
const snap = (v) => Math.round(v / SNAP) * SNAP + 0;

/**
 * Authoritative pitched roof boxes for `public/js/engine/mesh-pieces/sites/fjord-shipyard.js`.
 * Each entry matches the exact 1:1 stepped roof authored by `buildShipyard(kit)` and shaped by
 * `shapeRoof()` below so `roofSkins()` turns every pitched roof into watertight tiled planes.
 */
export const SHIPYARD_ROOFS = Object.freeze([
  Object.freeze({
    id: 'boathouse',
    box: Object.freeze({ x0: 285, y0: 36, z0: 273, x1: 312, y1: 45, z1: 291 }),
    materials: Object.freeze([CORRUGATED_STEEL]),
    courses: true,
  }),
  Object.freeze({
    id: 'customs',
    box: Object.freeze({ x0: 281, y0: 35, z0: 205, x1: 299, y1: 43, z1: 219 }),
    materials: Object.freeze([ROOF]),
    courses: true,
  }),
  Object.freeze({
    id: 'warehouse',
    box: Object.freeze({ x0: 257, y0: 36, z0: 206, x1: 277, y1: 43, z1: 219 }),
    materials: Object.freeze([ROOF]),
    courses: true,
  }),
  Object.freeze({
    id: 'pilots-lodge',
    box: Object.freeze({ x0: 302, y0: 36, z0: 207, x1: 316, y1: 43, z1: 218 }),
    materials: Object.freeze([TERRACOTTA_ROOF]),
    courses: true,
  }),
  Object.freeze({
    id: 'watchtower',
    box: Object.freeze({ x0: 326, y0: 44, z0: 236, x1: 334, y1: 49, z1: 244 }),
    materials: Object.freeze([TERRACOTTA_ROOF]),
    courses: true,
  }),
  Object.freeze({
    id: 'pump-house',
    box: Object.freeze({ x0: 240, y0: 31, z0: 241, x1: 251, y1: 37, z1: 251 }),
    materials: Object.freeze([CORRUGATED_STEEL]),
    courses: false,
  }),
  Object.freeze({
    id: 'assembly-monitor',
    box: Object.freeze({ x0: 256, y0: 40, z0: 271, x1: 270, y1: 44, z1: 277 }),
    materials: Object.freeze([CORRUGATED_STEEL]),
    courses: true,
  }),
]);

// ------------------------------------------------- 1:1 lattice steelwork parts
// Pure snapped data lists shared between `applyLatticeParts(pass, ...)` (the
// collision twin) and `drawPartsSteps(b, ...)` in `mesh-pieces/sites/fjord-shipyard.js`.

/**
 * Shipyard steelwork split into non-overlapping lists (`crane`, `truss`, `catwalk`).
 * All diagonals use clean 1:1 (45-deg) or 2:1 integer slopes so the collision twin
 * repeats cleanly and keeps distinct shapes very lean.
 */
export function shipyardSteel(layout = SHIPYARD_LAYOUT) {
  const c = layout.crane;
  const { legX0, legX1, legZ0, legZ1, baseY, deckY, cabTop, apexY, tipX, tipY, hookY } = c;
  const craneIds = [TRUCK_RED, METAL, RUST];
  const red   = { id: craneIds, mat: TRUCK_RED, group: 'crane' };
  const cable = { id: craneIds, mat: RUST,      group: 'crane', tone: 0.92 };
  const crane = [];

  // 1. Portal straddle legs above the solid 2 m wheel bogies (y=29..36.5)
  const x0 = snap(legX0 + 0.5), x1 = snap(legX1 + 0.5);
  const z0 = snap(legZ0 + 0.5), z1 = snap(legZ1 + 0.5);
  const yDeck = snap(deckY + 0.5);
  const yBeam = snap(deckY - 0.5);
  for (const [lx, lz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
    crane.push({ kind: 'member', a: [lx, snap(baseY + 3), lz], b: [lx, yDeck, lz], w: 0.5, h: 0.5, ...red });
  }
  // Portal ring girders (y=36) & lower tie beams (y=35)
  crane.push({ kind: 'member', a: [x0, yDeck, z0], b: [x1, yDeck, z0], w: 0.5, h: 0.5, ...red });
  crane.push({ kind: 'member', a: [x0, yDeck, z1], b: [x1, yDeck, z1], w: 0.5, h: 0.5, ...red });
  crane.push({ kind: 'member', a: [x0, yDeck, z0], b: [x0, yDeck, z1], w: 0.5, h: 0.5, ...red });
  crane.push({ kind: 'member', a: [x1, yDeck, z0], b: [x1, yDeck, z1], w: 0.5, h: 0.5, ...red });
  crane.push({ kind: 'member', a: [x0, yBeam, z0], b: [x1, yBeam, z0], w: 0.5, h: 0.5, ...red });
  crane.push({ kind: 'member', a: [x0, yBeam, z1], b: [x1, yBeam, z1], w: 0.5, h: 0.5, ...red });
  // 4 diagonal 45-deg knee braces in the harbor-facing x-plane under the portal ring beams (0.5 m -> 1:1 with brace45!)
  const yKnee = snap(deckY - 2.5);
  crane.push({ kind: 'brace', a: [x0, yKnee, z0], b: [snap(x0 + 2), yBeam, z0], w: 0.5, h: 0.5, up: [0, 0, 1], ...red });
  crane.push({ kind: 'brace', a: [x1, yKnee, z0], b: [snap(x1 - 2), yBeam, z0], w: 0.5, h: 0.5, up: [0, 0, 1], ...red });
  crane.push({ kind: 'brace', a: [x0, yKnee, z1], b: [snap(x0 + 2), yBeam, z1], w: 0.5, h: 0.5, up: [0, 0, 1], ...red });
  crane.push({ kind: 'brace', a: [x1, yKnee, z1], b: [snap(x1 - 2), yBeam, z1], w: 0.5, h: 0.5, up: [0, 0, 1], ...red });

  // Machinery deck perimeter guardrails (y=37, RUST cells only; uniform +0.375 quarter-middle alignment!)
  const yRail = snap(deckY + 1);
  const rx0 = snap(legX0 + 0.375), rx1 = snap(legX1 + 0.375);
  const rz0 = snap(legZ0 + 0.375), rz1 = snap(legZ1 + 0.375);
  crane.push({
    kind: 'rail',
    path: [[rx1, yRail, rz0], [rx0, yRail, rz0], [rx0, yRail, rz1], [rx1, yRail, rz1]],
    closed: false, rails: [0.5, 0.875], w: 0.25, postEvery: 2, postH: 0.875,
    id: [RUST], mat: RUST, group: 'crane',
  });

  // 2. Soaring Red-Steel A-Frame Mast Tower on east portal line (x=312.5, z=262.5 & 266.5 -> 4x4 square bays!)
  const mz0 = snap(262.5), mz1 = snap(266.5);
  const yCab = snap(cabTop + 0.5);
  const yApex = snap(apexY + 0.5);
  crane.push({ kind: 'member', a: [x1, snap(deckY + 1), mz0], b: [x1, yApex, mz0], w: 0.5, h: 0.5, ...red });
  crane.push({ kind: 'member', a: [x1, snap(deckY + 1), mz1], b: [x1, yApex, mz1], w: 0.5, h: 0.5, ...red });
  for (const my of [45.5, 49.5, yApex]) {
    crane.push({ kind: 'member', a: [x1, snap(my), mz0], b: [x1, snap(my), mz1], w: 0.5, h: 0.5, ...red });
  }
  // Parallel 45-deg (4x4) mast diagonals (0.5 m -> 1:1 with brace45, repeats exact same canonical shapes across all 3 bays!)
  crane.push({ kind: 'brace', a: [x1, yCab, mz0], b: [x1, snap(45.5), mz1], w: 0.5, h: 0.5, up: [1, 0, 0], ...red });
  crane.push({ kind: 'brace', a: [x1, snap(45.5), mz0], b: [x1, snap(49.5), mz1], w: 0.5, h: 0.5, up: [1, 0, 0], ...red });
  crane.push({ kind: 'brace', a: [x1, snap(49.5), mz0], b: [x1, yApex, mz1], w: 0.5, h: 0.5, up: [1, 0, 0], ...red });
  // Pure 2:1 rear raking backstay struts from mast apex (312.5, 53.5) down to west portal (306.5, 41.5)
  // plus vertical anchor posts (y=40..41.5) seated into the concrete counterweight (0 stray crane cubes!)
  crane.push({ kind: 'member', a: [x0, snap(deckY + 4), mz0], b: [x0, yCab, mz0], w: 0.5, h: 0.5, ...red });
  crane.push({ kind: 'member', a: [x0, snap(deckY + 4), mz1], b: [x0, yCab, mz1], w: 0.5, h: 0.5, ...red });
  crane.push({ kind: 'member', a: [x1, yApex, mz0], b: [x0, yCab, mz0], w: 0.5, h: 0.5, ...red });
  crane.push({ kind: 'member', a: [x1, yApex, mz1], b: [x0, yCab, mz1], w: 0.5, h: 0.5, ...red });

  // 3. Cantilevered Twin-Chord Red-Steel Jib Boom over Harbor Water (exact 2:1 slope: dx=6, dy=12!)
  const bxTip = snap(tipX + 0.5), byTip = snap(tipY + 0.5);
  crane.push({ kind: 'member', a: [x1, yCab, mz0], b: [bxTip, byTip, mz0], w: 0.5, h: 0.5, ...red });
  crane.push({ kind: 'member', a: [x1, yCab, mz1], b: [bxTip, byTip, mz1], w: 0.5, h: 0.5, ...red });
  crane.push({ kind: 'member', a: [snap(315.5), snap(47.5), mz0], b: [snap(315.5), snap(47.5), mz1], w: 0.5, h: 0.5, ...red });
  crane.push({ kind: 'member', a: [bxTip, byTip, mz0], b: [bxTip, byTip, mz1], w: 0.5, h: 0.5, ...red });
  // Axis-aligned horizontal upper tension cables & twin vertical hoist ropes
  // Centred on quarter-voxel middles (n+0.375 / n+0.625) so r=0.125 tubes match 1 sub-voxel cleanly (0% G1 holes!)
  const ryApex = snap(apexY + 0.375);
  const rxTip  = snap(tipX + 0.375);
  crane.push({ kind: 'rope', a: [x1, ryApex, snap(262.375)], b: [bxTip, ryApex, snap(262.375)], r: 0.125, sag: 0, ...cable });
  crane.push({ kind: 'rope', a: [x1, ryApex, snap(266.375)], b: [bxTip, ryApex, snap(266.375)], r: 0.125, sag: 0, ...cable });
  crane.push({ kind: 'rope', a: [rxTip, byTip, snap(263.375)], b: [rxTip, snap(hookY + 1), snap(263.375)], r: 0.125, sag: 0, ...cable });
  crane.push({ kind: 'rope', a: [rxTip, byTip, snap(265.375)], b: [rxTip, snap(hookY + 1), snap(265.375)], r: 0.125, sag: 0, ...cable });

  // 4. Drydock Boathouse Overhead Steel Warren Bridge-Crane Gantry Truss (exact 1:1 match to trussScaffold!)
  const tr = layout.boathouse.truss;
  const truss = trussSpanParts({
    minX: tr.minX, maxX: tr.maxX, minZ: tr.minZ, maxZ: tr.maxZ,
    y0: tr.y0, y1: tr.y1, axis: 'z', bayEvery: 4,
    chordW: 0.5, webW: 0.25, chordMat: METAL, webMat: RUST,
    ids: [METAL, RUST], group: 'truss',
  });

  // 5. Watchtower Lookout Catwalk Guardrails & Marine Radio Mast
  // Rail paths & r=0.125 mast tube centred on quarter-voxel middles (n+0.375/0.625) for 0% Gate G1 holes!
  const wt = layout.watchtower;
  const catY = snap(wt.lookoutY + 1);
  const wmx = snap(((wt.minX + wt.maxX) >> 1) + 0.375);
  const wmz = snap(((wt.minZ + wt.maxZ) >> 1) + 0.375);
  const catwalk = [
    {
      kind: 'rail',
      path: [
        [snap(wt.minX + 0.375), catY, snap(wt.minZ + 0.375)],
        [snap(wt.maxX + 0.375), catY, snap(wt.minZ + 0.375)],
        [snap(wt.maxX + 0.375), catY, snap(wt.maxZ + 0.375)],
        [snap(wt.minX + 0.375), catY, snap(wt.maxZ + 0.375)],
      ],
      closed: true, rails: [0.5, 0.875], w: 0.25, postEvery: 2, postH: 0.875,
      id: [RUST], mat: RUST, group: 'catwalk',
    },
    {
      kind: 'tube',
      a: [wmx, snap(wt.peakY + 2), wmz],
      b: [wmx, snap(wt.mastTopY + 0.875), wmz],
      r: 0.125, id: [METAL, TRUCK_RED], mat: METAL, group: 'catwalk',
    },
    {
      kind: 'member',
      a: [snap(wmx - 1.25), snap(wt.mastTopY - 1.625), wmz],
      b: [snap(wmx + 1.25), snap(wt.mastTopY - 1.625), wmz],
      w: 0.25, h: 0.25, id: [RUST, METAL], mat: RUST, group: 'catwalk',
    },
  ];

  return { crane, truss, catwalk };
}

export const shipyardParts = (layout = SHIPYARD_LAYOUT) => Object.values(shipyardSteel(layout)).flat();

// ------------------------------------------------------------ shaping helpers

const Q = 4;

/** Put a custom 4x4x4 quarter-voxel cell painted by `fn(ix, iy, iz, id)` if non-empty and keeping `id`. */
function putCell(pass, x, y, z, fn) {
  const id = pass.get(x, y, z);
  if (!id) return false;
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) {
    for (let iy = 0; iy < Q; iy++) {
      for (let ix = 0; ix < Q; ix++) {
        cells[ix + Q * (iy + Q * iz)] = fn(ix, iy, iz, id) ?? 0;
      }
    }
  }
  const shape = createShape(Q, cells);
  return !!shape && shapeHasMaterial(shape, id) && pass.put(x, y, z, shape);
}

/**
 * Sculpt an ISO intermodal shipping container stack into 0.25 m corrugated steel:
 * - Vertical 0.25 m corrugation flutes on y0..y0+1 (reusing canonical `relief` shapes on
 *   shared siding materials!) framed under a solid horizontal top ISO header rail on y1
 * - Slimmed/chamfered mid-height `METAL` ISO corner posts (`y0+1`) framing full square
 *   bottom (`y0`) and top (`y1`) ISO twist-lock corner castings (just 4 METAL shapes total!)
 * Never touches interior AIR doorways or natural `BB_SAND` snow caps.
 */
function shapeShippingContainer(pass, { x0, x1, z0, z1, floorY, stack }) {
  const wallMats = new Set([TEAL_SIDING, TRUCK_RED, YELLOW_SIDING, DUST_WOOD, CORRUGATED_STEEL]);
  for (let s = 0; s < stack; s++) {
    const y0 = floorY + 1 + s * 3;
    const y1 = y0 + 2;

    // 1. Chamfered mid-shaft METAL ISO corner posts between protruding bottom/top twist-lock castings
    for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
      if (pass.get(cx, y0 + 1, cz) !== METAL) continue;
      const outX = cx === x0 ? 0 : Q - 1;
      const outZ = cz === z0 ? 0 : Q - 1;
      putCell(pass, cx, y0 + 1, cz, (ix, iy, iz, id) => ((ix === outX && iz === outZ) ? 0 : id));
    }

    // 2. Vertical 0.25 m corrugations on y0..y0+1 + solid top ISO header rail (iy=3) on y1
    const paintFace = (x, y, z, face) => {
      if (!wallMats.has(pass.get(x, y, z))) return;
      putCell(pass, x, y, z, (ix, iy, iz, id) => {
        const [q, d] = wallQ(face, ix, iz);
        if (d === 0) {
          if (y === y1 && iy === Q - 1) return id; // flush top ISO header rail
          if (q === 1 || q === 3) return 0;        // 0.25 m vertical corrugation flutes
        }
        return id;
      });
    };

    for (let y = y0; y <= y1; y++) {
      for (let x = x0 + 1; x <= x1 - 1; x++) {
        paintFace(x, y, z0, '-z');
        paintFace(x, y, z1, '+z');
      }
      for (let z = z0 + 1; z <= z1 - 1; z++) {
        paintFace(x0, y, z, '-x');
        paintFace(x1, y, z, '+x');
      }
    }
  }
}

/**
 * Bevel the Gantry Crane's precast concrete counterweight and hanging yellow/steel
 * cargo hook spreader so every crane detail matches the 1:1 smooth steel lattice.
 */
function shapeCraneDetails(pass, c = SHIPYARD_LAYOUT.crane) {
  const { deckY, tipX, hookY } = c;

  // 1. Chamfered west face & corners of concrete counterweight (x=304, y=37..39, z=262..266)
  for (let y = deckY + 1; y <= deckY + 3; y++) {
    for (let z = 262; z <= 266; z++) {
      const id = pass.get(304, y, z);
      if (id !== CONCRETE && id !== ACCENT) continue;
      const atNorth = z === 262, atSouth = z === 266;
      const atBot = y === deckY + 1, atTop = y === deckY + 3;
      if (!atBot && !atTop && !atNorth && !atSouth) continue;
      putCell(pass, 304, y, z, (ix, iy, iz, m) => {
        if (ix === 0 && ((atBot && iy === 0) || (atTop && iy === Q - 1))) return 0;
        if (ix === 0 && ((atNorth && iz === 0) || (atSouth && iz === Q - 1))) return 0;
        return m;
      });
    }
  }

  // 2. Sculpted twin-hook yellow/steel cargo spreader beam (x=318, y=51..52, z=263..265)
  // Slimmed to ix=1..2 (0.5 m thick, aligned right under hoist ropes at x=318.375)
  for (let z = 263; z <= 265; z++) {
    if (pass.get(tipX, hookY + 1, z) === BUS_YELLOW) {
      putCell(pass, tipX, hookY + 1, z, (ix, iy, iz, m) => {
        if (ix < 1 || ix > 2) return 0;
        if (z === 263 && iz === 0 && iy === Q - 1) return 0;
        if (z === 265 && iz === Q - 1 && iy === Q - 1) return 0;
        return m;
      });
    }
    if (pass.get(tipX, hookY, z) === METAL) {
      putCell(pass, tipX, hookY, z, (ix, iy, iz, m) => {
        if (ix < 1 || ix > 2) return 0;
        if (z === 264) return iy >= 2 ? m : 0; // central steel crossbar
        // Outer twin lifting hook shanks & curved hook tips
        const inHook = z === 263 ? (iz === 1 || (iy === 0 && iz === 2)) : (iz === 2 || (iy === 0 && iz === 1));
        if (iy >= 2) return (z === 263 ? iz >= 1 : iz <= 2) ? m : 0;
        return inHook ? m : 0;
      });
    }
  }
}

/** Bevel the Main Assembly Hall's overhanging y=37 corrugated steel eave rim into a sleek 0.5 m fascia. */
function shapeAssemblyHallEave(pass, h = SHIPYARD_LAYOUT.assemblyHall) {
  const y = h.eave + 1; // 37
  const x0 = h.minX - 1, x1 = h.maxX + 1, z0 = h.minZ - 1, z1 = h.maxZ + 1;
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      const atW = x === x0, atE = x === x1, atN = z === z0, atS = z === z1;
      if (!atW && !atE && !atN && !atS) continue;
      if (pass.get(x, y, z) !== CORRUGATED_STEEL) continue;
      putCell(pass, x, y, z, (ix, iy, iz, m) => {
        // Taper bottom half (iy=0..1) away from outer overhang edge & bevel top outer lip
        if (iy < 2) {
          if ((atW && ix < 2) || (atE && ix > 1) || (atN && iz < 2) || (atS && iz > 1)) return 0;
        }
        if (iy === Q - 1) {
          if ((atW && ix === 0) || (atE && ix === Q - 1) || (atN && iz === 0) || (atS && iz === Q - 1)) return 0;
        }
        return m;
      });
    }
  }
}

/** Sculpt flat canvas supply-crate tarps (`BARRICADE`) into low 0.5 m beveled waterproof covers (1 canonical shape!). */
function shapeCrateTarps(pass, boxes) {
  for (const [x0, y, z0, x1, z1] of boxes) {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if (pass.get(x, y, z) !== BARRICADE) continue;
        putCell(pass, x, y, z, (ix, iy, iz, m) => {
          if (iy >= 2) return 0;
          if (iy === 1 && (ix === 0 || ix === Q - 1 || iz === 0 || iz === Q - 1)) return 0;
          return m;
        });
      }
    }
  }
}

/** Filter recorded window runs to only those that still contain GLASS (skips doorway overlaps). */
function activeWindows(pass, windows) {
  if (!Array.isArray(windows)) return [];
  return windows.filter((w) => {
    for (let u = w.u0; u <= w.u1; u++) {
      const [x, z] = wallCell(w.face, u, w.line);
      for (let y = w.y0; y <= w.y1; y++) {
        if (pass.get(x, y, z) === GLASS) return true;
      }
    }
    return false;
  });
}

/**
 * Lean, budget-disciplined architectural finisher for Shipyard buildings:
 * shapes interior 0.25 m stairs (`flight`), recessed framed `GLASS` windows (`nordicWindow`,
 * checkWindow-safe with unified frame/sill palette), crisp doorway casings (`doorReveal`),
 * and sculpted steel-caged `MC_GLOWSTONE` lamps (`cagedLamp`).
 */
function finishBuilding(pass, draft, b, { frame, sill, casing, arch = false, doors = false, wallIds = DEFAULT_WALL_IDS } = {}) {
  if (!b) return;
  for (const s of b.stairs ?? []) {
    // Include the top landing cell (+dx/+dz, +1 y) so flight() ramps smoothly onto the upper slab (no jump needed!)
    const dx = s.rise === '+x' ? 1 : s.rise === '-x' ? -1 : 0;
    const dz = s.rise === '+z' ? 1 : s.rise === '-z' ? -1 : 0;
    shapeStairs(pass, [
      Math.min(s.x0, s.x0 + dx), s.y0, Math.min(s.z0, s.z0 + dz),
      Math.max(s.x1, s.x1 + dx), s.y1 + 1, Math.max(s.z1, s.z1 + dz),
    ], { rise: s.rise, materials: [s.material, METAL] });
  }
  for (const w of activeWindows(pass, b.windows)) {
    nordicWindow(pass, null, { ...w, frame, sill, lintel: null, shutters: null, mullions: false });
  }
  if (doors) {
    for (const d of b.doors ?? []) {
      doorReveal(draft, pass, { ...d, casing, arch, wallIds });
    }
  }
  for (const l of b.lamps ?? []) {
    cagedLamp(pass, l.x, l.y, l.z, { mount: l.mount ?? 'ceiling', face: l.face ?? '+z', cage: METAL });
  }
}

// --------------------------------------------------------------- shapeSite()

export function shapeSite(pass, kit) {
  const byId = (id) => kit.features.find((f) => f.kind === 'building' && f.id === id);
  const customs = byId(SHIPYARD_LAYOUT.customs.id);
  const warehouse = byId(SHIPYARD_LAYOUT.warehouse.id);
  const pilotsLodge = byId(SHIPYARD_LAYOUT.pilotsLodge.id);
  const assemblyHall = byId(SHIPYARD_LAYOUT.assemblyHall.id);
  const boathouse = byId(SHIPYARD_LAYOUT.boathouse.id);
  const watchtower = byId(SHIPYARD_LAYOUT.watchtower.id);
  const bunker = byId(SHIPYARD_LAYOUT.bunker.id);
  const pumpHouse = byId(SHIPYARD_LAYOUT.pumpHouse.id);
  const craneLandmark = kit.features.find((f) => f.kind === 'landmark' && f.id === SHIPYARD_LAYOUT.crane.id);

  // 1. Pitched 1:1 roofs (aligned 1:1 with SHIPYARD_ROOFS for mesh-pieces/roofs.js!)
  // ROOFING[ROOF].ridge in roofs.js is [], so ROOF uses ridge: undefined;
  // CORRUGATED_STEEL uses ridge: RUST; TERRACOTTA_ROOF uses ridge: SOOT_BRICK.
  for (const r of SHIPYARD_ROOFS) {
    const mat = r.materials[0];
    const ridge = mat === CORRUGATED_STEEL ? RUST : mat === TERRACOTTA_ROOF ? SOOT_BRICK : undefined;
    const rafters = mat === CORRUGATED_STEEL ? METAL : TIMBER;
    shapeRoof(pass, r.box, { materials: mat, eave: 2, ridge, rafters, verge: rafters });
  }
  // Chimney-flashing slope cells beside the ridge chimneys on Customs House & Pilots' Lodge (reuses canonical slopeShape!)
  pass.put(297, 41, 211, slopeShape(ROOF, '+z'));
  pass.put(297, 41, 213, slopeShape(ROOF, '-z'));
  pass.put(308, 42, 216, slopeShape(TERRACOTTA_ROOF, '+x'));
  pass.put(310, 42, 216, slopeShape(TERRACOTTA_ROOF, '-x'));

  // 2. Authentic Nordic surface relief FIRST (high visual detail at ultra-low distinct-shape cost!):
  //    - Wooden plank duckboard grooves on all 3 over-water finger piers (y=25, 3 m above water)
  relief(pass, [334, 25, 248, 338, 25, 261], { materials: PLANK, face: 'top', along: 'x', every: 2, at: 1, fill: 0 });
  relief(pass, [350, 25, 248, 354, 25, 261], { materials: PLANK, face: 'top', along: 'x', every: 2, at: 1, fill: 0 });
  relief(pass, [314, 25, 291, 322, 25, 294], { materials: PLANK, face: 'top', along: 'z', every: 2, at: 1, fill: 0 });
  //    - Vertical Nordic board-and-batten timber siding on Marine Warehouse (DUST_WOOD)
  relief(pass, [258, 30, 207, 276, 35, 218], { materials: DUST_WOOD, face: 'sides', along: 'y', every: 2, at: 1, fill: 0 });
  //    - Corrugated vertical steel siding on Drydock Boathouse & Assembly Hall (above stone plinth)
  relief(pass, [286, 30, 274, 311, 35, 290], { materials: CORRUGATED_STEEL, face: 'sides', along: 'y', every: 2, at: 1, fill: 0 });
  relief(pass, [256, 29, 268, 270, 36, 281], { materials: CORRUGATED_STEEL, face: 'sides', along: 'y', every: 2, at: 1, fill: 0 });
  //    - Standing-seam roof beading on Assembly Hall's exposed lower flanking aisles (y=37) + beveled fascia rim
  relief(pass, [256, 37, 268, 270, 37, 270], { materials: CORRUGATED_STEEL, face: 'top', along: 'x', every: 2, at: 1, fill: 0 });
  relief(pass, [256, 37, 278, 270, 37, 281], { materials: CORRUGATED_STEEL, face: 'top', along: 'x', every: 2, at: 1, fill: 0 });
  shapeAssemblyHallEave(pass);

  //    - Detailed 0.25 m corrugated walls, ISO twist-lock corner posts & roof rails on ALL 5 shipping containers
  for (const box of [
    { x0: 291, x1: 293, z0: 259, z1: 266, floorY: 26, stack: 2 }, // central quay blue/red stack
    { x0: 297, x1: 299, z0: 259, z1: 265, floorY: 26, stack: 1 }, // central quay yellow
    { x0: 293, x1: 299, z0: 269, z1: 271, floorY: 26, stack: 1 }, // central quay Falu-red
    { x0: 251, x1: 258, z0: 222, z1: 224, floorY: 26, stack: 2 }, // west yard yellow/steel stack
    { x0: 255, x1: 257, z0: 230, z1: 236, floorY: 26, stack: 1 }, // west yard naval-blue
  ]) {
    shapeShippingContainer(pass, box);
  }

  // 3. Framed recessed windows (checkWindow-safe!), interior stairs, hero front door casings & caged lamps
  // Unified dark-Nordic window trim (TIMBER frame + DUST_SANDSTONE sill) across all buildings keeps distinct shapes lean!
  const draft = createDraft(pass);
  const unifiedTrim = { frame: TIMBER, sill: DUST_SANDSTONE, casing: DUST_SANDSTONE };

  finishBuilding(pass, draft, customs,      unifiedTrim);
  finishBuilding(pass, draft, warehouse,    unifiedTrim);
  finishBuilding(pass, draft, pilotsLodge,  unifiedTrim);
  finishBuilding(pass, draft, watchtower,   unifiedTrim);
  finishBuilding(pass, draft, assemblyHall, unifiedTrim);
  finishBuilding(pass, draft, boathouse,    unifiedTrim);
  finishBuilding(pass, draft, pumpHouse,    unifiedTrim);

  // Waterfront front-portal door reveals on Customs House & Harbor Master Watchtower (shared +z COBBLE_WALL casing!)
  for (const b of [customs, watchtower]) {
    const front = b?.doors?.find((d) => d.face === '+z');
    if (front) doorReveal(draft, pass, { ...front, casing: DUST_SANDSTONE, arch: false, wallIds: DEFAULT_WALL_IDS });
  }

  // Gantry Crane panoramic cab windows, cab & apex beacon lamps, counterweight & cargo hook spreader
  if (craneLandmark) {
    for (const w of activeWindows(pass, craneLandmark.cabWindows)) {
      nordicWindow(pass, null, { ...w, frame: TIMBER, sill: DUST_SANDSTONE, lintel: null, shutters: null, mullions: false });
    }
    for (const l of craneLandmark.lamps ?? []) {
      cagedLamp(pass, l.x, l.y, l.z, { mount: l.mount ?? 'ceiling', cage: METAL });
    }
  }
  shapeCraneDetails(pass);

  // Framed metal windshields on snowplow truck, utility truck, drydock patrol boat & wrecked barge (100% GLASS coverage!)
  for (const w of [
    { face: '+x', line: 273, u0: 222, u1: 224, y0: 29, y1: 29 }, // arctic snowplow truck
    { face: '+x', line: 323, u0: 242, u1: 244, y0: 29, y1: 29 }, // harbor utility truck
    { face: '+x', line: 299, u0: 281, u1: 283, y0: 29, y1: 29 }, // drydock patrol boat bridge
    { face: '+x', line: 327, u0: 298, u1: 298, y0: 26, y1: 26 }, // smoking wrecked patrol barge
  ]) {
    nordicWindow(pass, null, { ...w, frame: METAL, sill: METAL, lintel: null, shutters: null, mullions: false });
  }

  // Taper Watchtower copper pyramid apex [330, 48, 240] seamlessly into the harbor beacon lantern base
  const wt = SHIPYARD_LAYOUT.watchtower;
  const wmx = (wt.minX + wt.maxX) >> 1, wmz = (wt.minZ + wt.maxZ) >> 1;
  if (pass.get(wmx, wt.peakY, wmz) === TERRACOTTA_ROOF) {
    putCell(pass, wmx, wt.peakY, wmz, (ix, iy, iz, m) => {
      if (iy === Q - 1 && (ix === 0 || ix === Q - 1 || iz === 0 || iz === Q - 1)) return 0;
      if (iy === Q - 2 && ((ix === 0 || ix === Q - 1) && (iz === 0 || iz === Q - 1))) return 0;
      return m;
    });
  }
  draft.commit();

  // 4. Coastal Defense Bunker (embrasure slits + sculpted sandbag parapet + overhead lamps)
  if (bunker) shapeConcreteBunker(pass, bunker);

  // 5. Exterior entrance stairs generated by buildEntrances(kit)
  shapeEntrances(pass, kit, BOX);

  // 6. Glowing MOLTEN cast-iron hearth grates (Customs House & Pilots' Lodge)
  for (const h of kit.features.filter((f) => f.kind === 'hearth')) {
    if (h.x < BOX.x0 || h.x > BOX.x1 || h.z < BOX.z0 || h.z > BOX.z1) continue;
    furnaceGrate(pass, h.x, h.y, h.z, { face: h.face, grate: METAL });
  }

  // 7. Sculpted sandbag nests & lines across the harbor yard + low draped canvas crate tarps
  shapeSandbags(pass, [254, 27, 234, 326, 30, 260], { materials: BARRICADE });
  shapeCrateTarps(pass, [
    [335, 27, 254, 336, 255], // west finger pier cargo crates
    [279, 29, 219, 280, 220], // waterfront warehouse crates
  ]);

  // 8. Rounded horizontal arctic fuel tanks (mode: 'barrel', grain: 2 keeps distinct shapes crisp & lean!)
  round(pass, [243, 29, 229, 245, 32, 236], { materials: PALE, mode: 'barrel', cx: 244.5, cy: 30.5, rx: 1.5, ry: 1.5, axis: 'z', grain: 2 });
  round(pass, [248, 29, 229, 250, 32, 236], { materials: PALE, mode: 'barrel', cx: 249.5, cy: 30.5, rx: 1.5, ry: 1.5, axis: 'z', grain: 2 });

  // 9. Steel harbor lamp posts (slim 0.25 m steel poles + sculpted MC_GLOWSTONE post lanterns!)
  for (const lp of SHIPYARD_LAYOUT.lampPosts) {
    const topY = lp.deckY + lp.height;
    member(pass, [lp.x, lp.deckY + 1, lp.z, lp.x, topY - 1, lp.z], { materials: METAL, thickness: 1 });
    cagedLamp(pass, lp.x, topY, lp.z, { mount: 'post', cage: METAL });
  }

  // 10. 1:1 Lattice Steelwork Twins (Gantry Crane, Drydock Overhead Bridge Truss, Watchtower Catwalk & Mast)
  applyLatticeParts(pass, shipyardParts());
}
