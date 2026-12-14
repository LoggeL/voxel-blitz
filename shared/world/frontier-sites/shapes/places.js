// Shaped cells of the Frontier places between the flags, the ford sluice weirs,
// roadside telegraph poles & fences, stone boundary walls, ruined cottages,
// sandbag nests and anti-tank Czech hedgehogs:
// docs/voxel-shapes.md, "Authoring". Replace-only 0.25 m subblocks + 1:1
// snapped lattice-parts & revolve collision twins shared with
// `public/js/engine/mesh-pieces/sites/frontier-places.js`.
//
// Strictly skips the 5 flag site boxes (farm, village, bridge, bunkers, works)
// and HQ airfields for map-wide loops, while dressing every intermediate place:
//   - Kestrel Halt: St. Aldric-grade plaster station house (tiled roof, framed
//     casements + shutters, door surrounds, quoins, interior stairs), grain
//     elevator (corrugated roof + smooth angled rust spout), 3 smooth 12-sided
//     horizontal cylindrical tank wagons, slim canopy H-columns & sandbags.
//   - Hollin Fuel Depot: 3 smooth revolved cylindrical fuel storage tanks with
//     stepped dome caps, overhead tubular pipe rack + stanchions, slim canopy
//     and sign-pylon steelwork, brick garage office (recessed windows, door
//     reveals, concrete roof coping), and sandbag nest.
//   - Signal Rock: 32 m steel lattice radio mast (4 corner legs, ring girders,
//     thin platform plates, dipole arms & antenna spire), concrete relay bunker
//     (chamfered east firing-slot embrasure, door reveals, curved parabolic
//     rooftop dish), slim floodlight poles, generator shed posts & MG pits.
//   - Aldric Quarry: crusher tower (slim portal legs, recessed control glazing,
//     pitched rust gable roof), smooth angled feed & stacker conveyor girders
//     on slim trestles, site hut posts & cliff rim timber rail posts.
//   - Ford Sluice Weirs (north & south): spoked circular sluice wheels, slim
//     gantry portal frames & hoist beams above protected gate leaves, steel
//     walkway guardrails (`railFence` guard), and smooth 0.25 m bank steps.
//   - Open battlefield & roads: 14 slim telegraph poles with crossarms &
//     insulator pins, 28 crossed 45° steel Czech hedgehogs (`lattice-parts`),
//     8 ruined cottages (`brokenTop` walls, `debrisPile` rubble, fallen timber
//     beams), roadside two-rail timber fences, capped dry-stone walls & sandbags.
//
// Shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  ACCENT, BARRICADE, BRICK, COBBLE_WALL, CONCRETE, CORRUGATED_STEEL, DUST_SANDSTONE, GLASS,
  METAL, PALE, PLANK, RUST, SOOT_BRICK, TERRACOTTA_ROOF, TIMBER, WHITE_PLASTER,
} from '../../blocks.js';
import {
  Q, snap, createDraft, createShape, shapeHasMaterial,
  framedWindow, doorReveal, quoinStrip, weatheredPlaster, chamferEdge,
  roofPitch, slopeShape, flight, embrasure, coping, brokenTop, courses,
  recessWindow, railFence, member, debrisPile,
  revolveShellParts, applyLatticeParts,
} from '../../conquest-shape-shared.js';
import { SLUICES } from '../../../map-events/weir.js';
import { DRESSING_RUINS, DRESSING_WALLS } from '../dressing.js';
import { lineCells } from '../props.js';

export const ENABLED = true;
/** Where this site writes: an inclusive voxel box. */
export const BOX = Object.freeze({ x0: 0, y0: 1, z0: 0, x1: 767, y1: 79, z1: 767 });

const SX = 768;
const SZ = 768;
const TRIM = DUST_SANDSTONE;
const SHUTTER = BARRICADE;
const FRAME = TIMBER;

// Flag site boxes + HQ plateaus that `places` never touches in generic map-wide scans.
const EXCLUDED_BOXES = Object.freeze([
  { x0: 146, z0: 164, x1: 322, z1: 312 }, // farm
  { x0: 191, z0: 464, x1: 334, z1: 603 }, // village
  { x0: 336, z0: 336, x1: 432, z1: 432 }, // bridge
  { x0: 460, z0: 196, x1: 536, z1: 288 }, // bunkers
  { x0: 466, z0: 491, x1: 611, z1: 582 }, // works
  { x0: 0,   z0: 0,   x1: 140, z1: 767 }, // west HQ
  { x0: 628, z0: 0,   x1: 767, z1: 767 }, // east HQ
]);
const inOtherSite = (x, z) => EXCLUDED_BOXES.some((b) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1);

// Key location footprints from `shared/world/frontier-sites/locations.js`.
const HALT_STATION = Object.freeze({ minX: 256, minZ: 332, maxX: 268, maxZ: 340 });
const HALT_ELEVATOR = Object.freeze({ minX: 276, minZ: 331, maxX: 282, maxZ: 337 });
const HALT_TANK_WAGONS = Object.freeze([
  { minX: 241, maxX: 248, minZ: 321, maxZ: 326 },
  { minX: 250, maxX: 257, minZ: 321, maxZ: 326 },
  { minX: 259, maxX: 266, minZ: 321, maxZ: 326 },
]);
const HALT_CANOPY = Object.freeze({ minX: 284, minZ: 334, maxX: 296, maxZ: 340 });

const DEPOT_TANKS = Object.freeze([
  { x: 506.5, z: 421.5 },
  { x: 517.5, z: 421.5 },
  { x: 512.5, z: 431.5 },
]);
const DEPOT_CANOPY = Object.freeze({ minX: 482, minZ: 438, maxX: 494, maxZ: 444 });
const DEPOT_OFFICE = Object.freeze({ minX: 486, minZ: 426, maxX: 496, maxZ: 433 });
const DEPOT_PYLON = Object.freeze({ x: 476, z: 430 });

const QUARRY_CRUSHER = Object.freeze({ minX: 279, minZ: 593, maxX: 284, maxZ: 598, floorY: 24 });
const QUARRY_HUT = Object.freeze({ minX: 246, minZ: 600, maxX: 250, maxZ: 604 });
const QUARRY_PIT = Object.freeze({ minX: 246, minZ: 582, maxX: 292, maxZ: 614 });

const SIGNAL_MAST = Object.freeze({ x: 467, z: 167 });
const SIGNAL_BUNKER = Object.freeze({ minX: 474, minZ: 155, maxX: 483, maxZ: 162 });
const SIGNAL_SHED = Object.freeze({ minX: 456, minZ: 155, maxX: 461, maxZ: 159 });
const SIGNAL_POLES = Object.freeze([[488, 160], [452, 176]]);

/** Pitched roof boxes shared 1:1 with `public/js/engine/mesh-pieces/sites/frontier-places.js`. */
export const PLACES_ROOF_BOXES = Object.freeze([
  Object.freeze({ id: 'kestrel-halt-station',  x0: HALT_STATION.minX - 1,  y0: 38, z0: HALT_STATION.minZ - 1,  x1: HALT_STATION.maxX + 1,  y1: 46, z1: HALT_STATION.maxZ + 1,  materials: Object.freeze([TERRACOTTA_ROOF]),  courses: true }),
  Object.freeze({ id: 'kestrel-halt-elevator', x0: HALT_ELEVATOR.minX - 1, y0: 50, z0: HALT_ELEVATOR.minZ - 1, x1: HALT_ELEVATOR.maxX + 1, y1: 56, z1: HALT_ELEVATOR.maxZ + 1, materials: Object.freeze([CORRUGATED_STEEL]), courses: false }),
]);

/** Scan column `(x, z)` from `y0..y1` for the lowest cell holding `id`. */
function findBaseY(idAt, x, z, id, y0 = 15, y1 = 60) {
  for (let y = y0; y <= y1; y++) if (idAt(x, y, z) === id) return y;
  return null;
}

/** Scan column `(x, z)` from `y1` down to `y0` for the highest cell holding `id`. */
function findTopY(idAt, x, z, id, y0 = 15, y1 = 75) {
  for (let y = y1; y >= y0; y--) if (idAt(x, y, z) === id) return y;
  return null;
}

// -------------------------------------------------- 1:1 revolve & lattice parts
// Shared verbatim with `public/js/engine/mesh-pieces/sites/frontier-places.js`
// so smooth mesh pieces and 0.25 m collision twins stay Gate G1 exact.

/**
 * Three smooth revolved upright cylindrical fuel storage tanks at Hollin Fuel
 * Depot (r = 3.75 body, r = 2.875 stepped top cap; inscribed inside solid PALE
 * cylinders for 0.00% Gate G1 holes and zero sticking-out cubes).
 */
export function placesRevolveParts(idAt) {
  const parts = [];
  for (const t of DEPOT_TANKS) {
    const y0 = findBaseY(idAt, Math.floor(t.x), Math.floor(t.z), PALE, 24, 42);
    if (y0 === null) continue;
    parts.push(...revolveShellParts({
      cx: t.x, cz: t.z, y0,
      profile: [[3.75, 0], [3.75, 6], [2.875, 6], [2.875, 7], [0, 7]],
      thickness: 0, section: 'round', grain: 1,
      id: [PALE], mat: PALE, group: 'depot-tanks',
    }));
  }
  return parts;
}

/**
 * Detect every anti-tank Czech hedgehog on the map from the voxel world so both
 * `shapeSite` and `addPieces` derive the exact same parts list without needing `kit`.
 * Each hedgehog sits beside the river crossings (`RUST` hub at `(x, g+2, z)`
 * flanked by 4 splayed feet at `g+1` and 2 top tips at `g+3`).
 */
function findHedgehogs(idAt) {
  const found = [];
  // River crossings lie inside x = 335..435, z = 80..690.
  for (let z = 80; z <= 690; z++) {
    for (let x = 335; x <= 435; x++) {
      if (inOtherSite(x, z)) continue;
      for (let y = 21; y <= 30; y++) {
        if (idAt(x, y, z) !== RUST) continue;
        // Require the 4 splayed feet at y - 1 and open air above hub.
        if (idAt(x, y + 1, z) !== 0) continue;
        if (idAt(x - 1, y - 1, z) !== RUST || idAt(x + 1, y - 1, z) !== RUST) continue;
        if (idAt(x, y - 1, z - 1) !== RUST || idAt(x, y - 1, z + 1) !== RUST) continue;
        const alongX = idAt(x - 1, y + 1, z) === RUST && idAt(x + 1, y + 1, z) === RUST && idAt(x, y + 1, z - 1) === 0;
        const alongZ = idAt(x, y + 1, z - 1) === RUST && idAt(x, y + 1, z + 1) === RUST && idAt(x - 1, y + 1, z) === 0;
        if (!alongX && !alongZ) continue;
        found.push({ x, y, z, acrossX: alongX });
      }
    }
  }
  return found;
}

/**
 * Cell-disjoint steel & industrial lattice groups across all Frontier places:
 *   - `tank-wagons`: 3 smooth 12-sided horizontal cylindrical tank wagons at Kestrel Halt
 *   - `halt-steel`: grain elevator angled rust spout + pump canopy steel columns
 *   - `depot-steel`: Hollin overhead tubular pipe rack + stanchions, canopy columns & sign pylon
 *   - `signal-mast`: 32 m Signal Rock radio lattice mast (4 legs, rings, platforms, dipoles) + floodlight poles
 *   - `quarry-steel`: Aldric Quarry crusher portal legs, angled feed & stacker conveyor girders & trestles
 *   - `weir-steel`: north & south ford sluice spoked wheels + steel gantry portal frames
 *   - `hedgehogs`: 28 crossed 45° steel anti-tank Czech hedgehogs at the river crossings
 */
export function placesSteelGroups(idAt) {
  // 1. Kestrel Halt: 3 smooth 12-sided horizontal cylindrical tank wagons + flush circular manway dome hatches.
  const tankWagons = [];
  for (const w of HALT_TANK_WAGONS) {
    const midX = (w.minX + w.maxX) >> 1;
    const barrelY0 = findBaseY(idAt, midX, 323, PALE, 25, 42);
    if (barrelY0 === null) continue;
    const baseY = barrelY0 - 2;
    const cy = snap(baseY + 4.5), cz = snap((w.minZ + w.maxZ + 1) / 2);
    const mx = (w.minX + w.maxX) >> 1, mz = (w.minZ + w.maxZ) >> 1;
    tankWagons.push(
      {
        kind: 'tube', a: [w.minX, cy, cz], b: [w.maxX + 1, cy, cz],
        r: 2.25, sides: 12, id: [PALE, METAL], mat: PALE, group: 'tank-wagons',
      },
      // Vertical circular filler dome rising straight out of the barrel crown (y = baseY+6..baseY+7.75 -> zero floating gap!).
      {
        kind: 'tube', a: [mx + 1, baseY + 6, mz + 1], b: [mx + 1, baseY + 7.75, mz + 1],
        r: 0.75, sides: 8, id: [METAL, PALE], mat: METAL, group: 'tank-wagons', tone: 0.92,
      },
    );
  }

  // 2. Kestrel Halt steel: elevator spout tube + canopy H-columns.
  const haltSteel = [];
  if (idAt(275, 43, 333) === RUST || idAt(271, 36, 325) === RUST) {
    haltSteel.push({
      kind: 'tube', a: [275.5, 43.5, 333.5], b: [271.5, 36.5, 325.5],
      r: 0.25, sides: 8, id: [RUST], mat: RUST, group: 'halt-steel', tone: 0.94,
    });
  }
  for (const [px, pz] of [
    [HALT_CANOPY.minX, HALT_CANOPY.minZ], [HALT_CANOPY.maxX, HALT_CANOPY.minZ],
    [HALT_CANOPY.minX, HALT_CANOPY.maxZ], [HALT_CANOPY.maxX, HALT_CANOPY.maxZ],
  ]) {
    const y0 = findBaseY(idAt, px, pz, METAL, 24, 42);
    const y1 = findTopY(idAt, px, pz, METAL, 24, 42);
    if (y0 !== null && y1 !== null && y1 >= y0) {
      haltSteel.push({
        kind: 'member', a: [px + 0.5, y0, pz + 0.5], b: [px + 0.5, y1 + 1, pz + 0.5],
        w: 0.5, h: 0.5, up: [0, 0, 1], id: [METAL], mat: METAL, group: 'halt-steel',
      });
    }
  }

  // 3. Hollin Fuel Depot steel: overhead pipe rack, canopy columns, sign pylon twin columns.
  const depotSteel = [];
  const pipeY = findBaseY(idAt, 500, 434, RUST, 28, 42);
  if (pipeY !== null) {
    depotSteel.push({
      kind: 'tube', a: [494, pipeY + 0.5, 434.5], b: [509, pipeY + 0.5, 434.5],
      r: 0.375, sides: 8, id: [RUST], mat: RUST, group: 'depot-steel', tone: 0.94,
    });
    for (const sx of [497, 503]) {
      const sy0 = findBaseY(idAt, sx, 434, METAL, 24, pipeY);
      if (sy0 !== null) {
        depotSteel.push({
          kind: 'member', a: [sx + 0.5, sy0, 434.5], b: [sx + 0.5, pipeY, 434.5],
          w: 0.5, h: 0.5, up: [0, 0, 1], id: [METAL], mat: METAL, group: 'depot-steel',
        });
      }
    }
  }
  for (const [px, pz] of [
    [DEPOT_CANOPY.minX, DEPOT_CANOPY.minZ], [DEPOT_CANOPY.maxX, DEPOT_CANOPY.minZ],
    [DEPOT_CANOPY.minX, DEPOT_CANOPY.maxZ], [DEPOT_CANOPY.maxX, DEPOT_CANOPY.maxZ],
  ]) {
    const y0 = findBaseY(idAt, px, pz, METAL, 24, 42);
    const y1 = findTopY(idAt, px, pz, METAL, 24, 42);
    if (y0 !== null && y1 !== null && y1 >= y0) {
      depotSteel.push({
        kind: 'member', a: [px + 0.5, y0, pz + 0.5], b: [px + 0.5, y1 + 1, pz + 0.5],
        w: 0.5, h: 0.5, up: [0, 0, 1], id: [METAL], mat: METAL, group: 'depot-steel',
      });
    }
  }
  // Sign pylon mast (2x2 METAL below the ACCENT board): slim twin H-columns at z = 430.5 & 431.5.
  const py0 = findBaseY(idAt, DEPOT_PYLON.x, DEPOT_PYLON.z, METAL, 24, 40);
  const py1 = findTopY(idAt, DEPOT_PYLON.x, DEPOT_PYLON.z, METAL, 35, 55);
  if (py0 !== null && py1 !== null) {
    // Only slim below the orange sign board (board starts 5 cells below top of METAL).
    const boardY = findBaseY(idAt, DEPOT_PYLON.x, DEPOT_PYLON.z - 2, ACCENT, 35, 55) ?? (py1 - 4);
    for (const [ox, oz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      depotSteel.push({
        kind: 'member',
        a: [DEPOT_PYLON.x + ox + 0.5, py0, DEPOT_PYLON.z + oz + 0.5],
        b: [DEPOT_PYLON.x + ox + 0.5, boardY, DEPOT_PYLON.z + oz + 0.5],
        w: 0.5, h: 0.5, up: [0, 0, 1], id: [METAL], mat: METAL, group: 'depot-steel',
      });
    }
  }

  // 4. Signal Rock: 32 m radio lattice mast + 2 floodlight poles.
  const signalMast = [];
  const mx = SIGNAL_MAST.x, mz = SIGNAL_MAST.z;
  const mastY0 = findBaseY(idAt, mx, mz, METAL, 24, 42);
  const mastTop = findTopY(idAt, mx + 1, mz + 1, ACCENT, 50, 75);
  if (mastY0 !== null && mastTop !== null) {
    const g = mastY0 - 1;
    const legTop = mastTop - 4; // legs end at topY - 5 inclusive -> top face topY - 4
    const leg = { id: [METAL], mat: METAL, group: 'signal-mast' };
    const ring = { id: [METAL], mat: METAL, group: 'signal-mast', tone: 0.94 };
    // Four corner 0.5 m steel legs.
    for (const [lx, lz] of [[mx, mz], [mx + 2, mz], [mx, mz + 2], [mx + 2, mz + 2]]) {
      signalMast.push({ kind: 'member', a: [lx + 0.5, g + 1, lz + 0.5], b: [lx + 0.5, legTop, lz + 0.5], w: 0.5, h: 0.5, up: [0, 0, 1], ...leg });
    }
    // Horizontal ring girders every 4 m (skip platform levels g+14 & g+24).
    const plats = new Set([g + 14, g + 24]);
    for (let y = g + 4; y < mastTop - 5; y += 4) {
      if (plats.has(y)) continue;
      const ry = y + 0.5;
      const pts = [[mx + 0.5, ry, mz + 0.5], [mx + 2.5, ry, mz + 0.5], [mx + 2.5, ry, mz + 2.5], [mx + 0.5, ry, mz + 2.5]];
      for (let i = 0; i < 4; i++) {
        signalMast.push({ kind: 'member', a: pts[i], b: pts[(i + 1) % 4], w: 0.25, h: 0.25, up: [0, 1, 0], ...ring });
      }
    }
    // Two thin 0.5 m steel observation/antenna platforms at g + 14 and g + 24 (bottom half of voxel
    // gives 1.875 m walk-under clearance below the y = g + 16 ring girder — zero player traps!).
    for (const py of [g + 14, g + 24]) {
      signalMast.push({
        kind: 'platform', min: [mx - 1, py, mz - 1], max: [mx + 4, py + 0.5, mz + 4],
        id: [METAL], mat: METAL, group: 'signal-mast', tone: 0.96,
      });
    }
    // Upper central antenna spire + horizontal PALE dipole arms + beacon cap.
    signalMast.push({
      kind: 'member', a: [mx + 1.5, mastTop - 5, mz + 1.5], b: [mx + 1.5, mastTop, mz + 1.5],
      w: 0.25, h: 0.25, up: [0, 0, 1], ...leg,
    });
    signalMast.push({
      kind: 'member', a: [mx - 1, mastTop - 6 + 0.5, mz + 1.5], b: [mx + 4, mastTop - 6 + 0.5, mz + 1.5],
      w: 0.25, h: 0.25, up: [0, 1, 0], id: [PALE], mat: PALE, group: 'signal-mast',
    });
    signalMast.push({
      kind: 'member', a: [mx + 1.5, mastTop, mz + 1.5], b: [mx + 1.5, mastTop + 1, mz + 1.5],
      w: 0.5, h: 0.5, up: [0, 0, 1], id: [ACCENT], mat: ACCENT, group: 'signal-mast',
    });
  }
  // Two floodlight masts around Signal Rock knoll (slim 0.25 m poles + 0.5 m lamp head).
  for (const [fx, fz] of SIGNAL_POLES) {
    const y0 = findBaseY(idAt, fx, fz, METAL, 20, 40);
    const y1 = findTopY(idAt, fx, fz, METAL, 20, 45);
    if (y0 !== null && y1 !== null) {
      signalMast.push({
        kind: 'member', a: [fx + 0.5, y0, fz + 0.5], b: [fx + 0.5, y1 + 1, fz + 0.5],
        w: 0.25, h: 0.25, up: [0, 0, 1], id: [METAL], mat: METAL, group: 'signal-mast',
      });
      if (idAt(fx, y1 + 1, fz) === PALE) {
        signalMast.push({
          kind: 'member', a: [fx + 0.5, y1 + 1, fz + 0.5], b: [fx + 0.5, y1 + 1.75, fz + 0.5],
          w: 0.5, h: 0.5, up: [0, 0, 1], id: [PALE], mat: PALE, group: 'signal-mast',
        });
      }
    }
  }

  // 5. Aldric Quarry steel: crusher portal legs, feed conveyor + trestles, stacker conveyor + trestle.
  const quarrySteel = [];
  const qc = QUARRY_CRUSHER;
  for (const [lx, lz] of [[qc.minX, qc.minZ], [qc.maxX, qc.minZ], [qc.minX, qc.maxZ], [qc.maxX, qc.maxZ]]) {
    quarrySteel.push({
      kind: 'member', a: [lx + 0.5, qc.floorY + 1, lz + 0.5], b: [lx + 0.5, qc.floorY + 9, lz + 0.5],
      w: 0.5, h: 0.5, up: [0, 0, 1], id: [METAL], mat: METAL, group: 'quarry-steel',
    });
  }
  // Feed conveyor girder (RUST) at exact 1:3 rational slope (dy=9 / dx=27 -> shapes repeat every 3 m!) + 4 METAL trestles
  // extending flush into the conveyor girder underside (zero air gap at the trestle heads!).
  quarrySteel.push({
    kind: 'member', a: [252, 30.5, 595.5], b: [279, 39.5, 595.5],
    w: 0.5, h: 0.5, up: [0, 1, 0], id: [RUST], mat: RUST, group: 'quarry-steel', tone: 0.94,
  });
  for (const tx of [257, 263, 269, 275]) {
    const ty0 = findBaseY(idAt, tx, 595, METAL, 22, 36);
    const beamY = snap(30.5 + (tx + 0.5 - 252) / 3);
    if (ty0 !== null && beamY > ty0) {
      quarrySteel.push({
        kind: 'member', a: [tx + 0.5, ty0, 595.5], b: [tx + 0.5, beamY, 595.5],
        w: 0.5, h: 0.5, up: [0, 0, 1], id: [METAL, RUST], mat: METAL, group: 'quarry-steel',
      });
    }
  }
  // Stacker conveyor diagonal steel boom at exact 45° (two 1:1 segments around the x=292 z-step -> minimal distinct shapes!)
  quarrySteel.push(
    { kind: 'member', a: [285, 34.5, 597], b: [292.5, 34.5, 604.5], w: 0.5, h: 0.5, up: [0, 1, 0], id: [METAL], mat: METAL, group: 'quarry-steel' },
    { kind: 'member', a: [292.5, 34.5, 604.5], b: [292.5, 34.5, 605.5], w: 0.5, h: 0.5, up: [0, 1, 0], id: [METAL], mat: METAL, group: 'quarry-steel' },
    { kind: 'member', a: [292.5, 34.5, 605.5], b: [299, 34.5, 612], w: 0.5, h: 0.5, up: [0, 1, 0], id: [METAL], mat: METAL, group: 'quarry-steel' },
  );
  const sty0 = findBaseY(idAt, 292, 606, METAL, 24, 34);
  const sty1 = findTopY(idAt, 292, 606, METAL, 24, 34);
  if (sty0 !== null && sty1 !== null && sty1 >= sty0) {
    quarrySteel.push({
      kind: 'member', a: [292.5, sty0, 606.5], b: [292.5, sty1 + 1, 606.5],
      w: 0.5, h: 0.5, up: [0, 0, 1], id: [METAL], mat: METAL, group: 'quarry-steel',
    });
  }

  // 6. North & South Ford Sluice Weirs: spoked circular sluice wheels + slim steel gantry portals.
  const weirSteel = [];
  for (const weir of SLUICES) {
    const w = weir.wheel;
    // Spoked circular sluice handwheel + slim vertical pedestal post.
    weirSteel.push(
      {
        kind: 'wheel', c: [w.x + 0.5, w.y + 0.5, w.z + 0.5], axis: 'z',
        R: 1.0, r: 0.125, spokes: 4, spokeW: 0.25, hubR: 0.25, hubL: 0.5,
        id: [RUST, METAL], mat: RUST, group: 'weir-steel',
      },
      {
        kind: 'member', a: [w.x + 0.5, weir.deckY + 1, w.z + 0.5], b: [w.x + 0.5, w.y + 0.5, w.z + 0.5],
        w: 0.25, h: 0.25, up: [0, 0, 1], id: [METAL, RUST], mat: METAL, group: 'weir-steel',
      },
    );
    // Gate bay steel gantry portals (strictly above deckY, never touching protected gate leaves y <= 23!).
    // Top crossbeam sits at gantryTopY + 0.75 (upper half of y = 32 -> flush against y = 33 hoist box underside!).
    for (const bay of weir.bays) {
      const gz = weir.gateZ + 0.5, top = weir.gantryTopY + 0.75;
      for (const px of bay.posts) {
        weirSteel.push({
          kind: 'member', a: [px + 0.5, weir.deckY + 1, gz], b: [px + 0.5, weir.gantryTopY + 1, gz],
          w: 0.5, h: 0.5, up: [0, 0, 1], id: [METAL], mat: METAL, group: 'weir-steel',
        });
      }
      weirSteel.push({
        kind: 'member', a: [bay.posts[0] + 0.5, top, gz], b: [bay.posts[1] + 0.5, top, gz],
        w: 0.5, h: 0.5, up: [0, 1, 0], id: [RUST, METAL], mat: RUST, group: 'weir-steel', tone: 0.94,
      });
    }
  }

  // 7. Czech hedgehogs: 28 anti-tank steel jacks with exact 45° crossed I-beams (Gate G1 0.00% holes!).
  const hedgehogs = [];
  for (const h of findHedgehogs(idAt)) {
    const cx = h.x + 0.5, cy = h.y + 0.5, cz = h.z + 0.5;
    const bar = { w: 0.25, h: 0.25, id: [RUST], mat: RUST, group: 'hedgehogs', tone: 0.94 };
    if (h.acrossX) {
      hedgehogs.push(
        { kind: 'brace', a: [cx - 1, cy - 1, cz], b: [cx + 1, cy + 1, cz], up: [0, 0, 1], ...bar },
        { kind: 'brace', a: [cx + 1, cy - 1, cz], b: [cx - 1, cy + 1, cz], up: [0, 0, 1], ...bar },
        { kind: 'brace', a: [cx, cy - 1, cz - 1], b: [cx, cy, cz], up: [1, 0, 0], ...bar },
        { kind: 'brace', a: [cx, cy - 1, cz + 1], b: [cx, cy, cz], up: [1, 0, 0], ...bar },
      );
    } else {
      hedgehogs.push(
        { kind: 'brace', a: [cx, cy - 1, cz - 1], b: [cx, cy + 1, cz + 1], up: [1, 0, 0], ...bar },
        { kind: 'brace', a: [cx, cy - 1, cz + 1], b: [cx, cy + 1, cz - 1], up: [1, 0, 0], ...bar },
        { kind: 'brace', a: [cx - 1, cy - 1, cz], b: [cx, cy, cz], up: [0, 0, 1], ...bar },
        { kind: 'brace', a: [cx + 1, cy - 1, cz], b: [cx, cy, cz], up: [0, 0, 1], ...bar },
      );
    }
  }

  return { tankWagons, haltSteel, depotSteel, signalMast, quarrySteel, weirSteel, hedgehogs };
}

// -------------------------------------------------- roofs & buildings

function climbsAlongX(pass, b, mat) {
  const middle = Math.floor((b.minZ + b.maxZ) / 2);
  return pass.get(b.minX - 1, b.eave + 1, middle) === mat && pass.get(b.minX, b.eave + 2, middle) === mat;
}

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

function shapeHaltStation(pass, draft, b) {
  const { minX: x0, minZ: z0, maxX: x1, maxZ: z1, floorY: y, eave } = b;
  const walls = new Set([WHITE_PLASTER, COBBLE_WALL]);
  // Interior 0.25 m plank stairs.
  flight(pass, [x0 + 2, y + 1, z1 - 2, x0 + 4, y + 4, z1 - 1], { rise: '+x', materials: PLANK });
  if (pass.get(x0 + 1, y + 1, z1 - 2) === PLANK) pass.put(x0 + 1, y + 1, z1 - 2, slopeShape(PLANK, '+z'));
  const faces = [
    { face: '-z', line: z0, u0: x0, u1: x1, shutters: SHUTTER },
    { face: '+z', line: z1, u0: x0, u1: x1, shutters: SHUTTER },
    { face: '-x', line: x0, u0: z0, u1: z1, shutters: null },
    { face: '+x', line: x1, u0: z0, u1: z1, shutters: null },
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
    const face = draft.wallFace({ side: f.face, line: f.line, start: f.u0, length: f.u1 - f.u0 + 1, base: y + 1, wallIds: walls });
    face.box(0, Q, Q, (eave - y + 1) * Q, TRIM);
    face.box((f.u1 - f.u0) * Q, (f.u1 - f.u0 + 1) * Q, Q, (eave - y + 1) * Q, TRIM);
  }
  weatheredPlaster(draft, pass, { face: '-z', line: z0, u: x0 + 3, y: y + 2, underMat: COBBLE_WALL, variant: 0, wallIds: new Set([WHITE_PLASTER]) });
  draft.commit();
  const alongX = pitchGableRoof(pass, b, {
    roofMat: TERRACOTTA_ROOF, ridgeMat: SOOT_BRICK, gableWallMat: WHITE_PLASTER, gableSet: walls,
  });
  shapeRidgeEnds(pass, b, alongX, TERRACOTTA_ROOF, WHITE_PLASTER, SOOT_BRICK, true);
}

function shapeDepotOffice(pass, draft, b) {
  const { minX: x0, minZ: z0, maxX: x1, maxZ: z1, floorY: y, eave } = b;
  const brickWalls = new Set([BRICK]);
  // North glazed office windows (2 cells wide each).
  for (let x = x0 + 2; x < x1 - 1; x += 3) {
    framedWindow(pass, draft, {
      face: '-z', line: z0, u0: x, u1: x + 1, y0: y + 2, y1: y + 3,
      frame: METAL, sill: CONCRETE, lintel: CONCRETE, wallIds: brickWalls,
    });
  }
  // Roller door south, yard door east, road door west.
  doorReveal(draft, pass, { face: '+z', line: z1, u0: x0 + 2, u1: x0 + 5, y0: y + 1, y1: y + 3, casing: CONCRETE, slim: true, wallIds: brickWalls });
  doorReveal(draft, pass, { face: '+x', line: x1, u0: z0 + 3, u1: z0 + 4, y0: y + 1, y1: y + 3, casing: CONCRETE, slim: true, wallIds: brickWalls });
  doorReveal(draft, pass, { face: '-x', line: x0, u0: z0 + 2, u1: z0 + 3, y0: y + 1, y1: y + 3, casing: CONCRETE, slim: true, wallIds: brickWalls });
  // Flat concrete roof slab edge bevel.
  for (let x = x0; x <= x1; x++) {
    chamferEdge(draft, pass, { x, y: eave, z: z0, face: '-z', top: true, materials: new Set([CONCRETE]) });
    chamferEdge(draft, pass, { x, y: eave, z: z1, face: '+z', top: true, materials: new Set([CONCRETE]) });
  }
  for (let z = z0 + 1; z < z1; z++) {
    chamferEdge(draft, pass, { x: x0, y: eave, z, face: '-x', top: true, materials: new Set([CONCRETE]) });
    chamferEdge(draft, pass, { x: x1, y: eave, z, face: '+x', top: true, materials: new Set([CONCRETE]) });
  }
  draft.commit();
}

function shapeSignalBunker(pass, draft, b) {
  const { minX: x0, minZ: z0, maxX: x1, maxZ: z1, floorY: y, eave } = b;
  // East firing slit embrasure + overhanging concrete roof bevel.
  embrasure(pass, [x1, y + 3, z0 + 2, x1, y + 3, z1 - 2], { face: '+x', roof: eave, materials: CONCRETE });
  // North, west & south concrete doorways.
  const conc = new Set([CONCRETE]);
  doorReveal(draft, pass, { face: '-z', line: z0, u0: x0 + 3, u1: x0 + 4, y0: y + 1, y1: y + 3, casing: METAL, slim: true, wallIds: conc });
  doorReveal(draft, pass, { face: '-x', line: x0, u0: z0 + 3, u1: z0 + 4, y0: y + 1, y1: y + 3, casing: METAL, slim: true, wallIds: conc });
  doorReveal(draft, pass, { face: '+z', line: z1, u0: x1 - 3, u1: x1 - 2, y0: y + 1, y1: y + 3, casing: METAL, slim: true, wallIds: conc });
  // Sculpt rooftop communications dish (facing -x) & slim support mast using quantized dish plates (tiny distinct budget!).
  member(pass, [x0 + 4, eave + 1, z0 + 3, x0 + 4, eave + 2, z0 + 3], { materials: METAL, thickness: 2 });
  const dishX = x0 + 3, cy = eave + 4, cz = z0 + 3;
  for (let yy = cy - 1; yy <= cy + 1; yy++) {
    for (let zz = cz - 2; zz <= cz + 2; zz++) {
      if (pass.get(dishX, yy, zz) !== PALE) continue;
      const edge = Math.abs(yy - cy) === 1 || Math.abs(zz - cz) === 2;
      draft.paint(dishX, yy, zz, (ix) => (ix === (edge ? 1 : 2) ? undefined : 0));
    }
  }
  // Feed horn bar in front of dish (x0 + 2, cy, cz - 1..cz + 1).
  member(pass, [x0 + 2, cy, cz - 1, x0 + 2, cy, cz + 1], { materials: PALE, thickness: 1 });
  draft.commit();
}

// -------------------------------------------------- weirs, poles, ruins, fences & walls

function shapeWeirs(pass, draft) {
  for (const weir of SLUICES) {
    const { walk, platform: pl, deckY, wheel } = weir;
    // Bank approach concrete steps (flight climbing up toward the deck).
    flight(pass, [walk.x0 - 4, deckY - 4, walk.z0, walk.x0 - 1, deckY - 1, walk.z1], { rise: '+x', materials: CONCRETE });
    flight(pass, [walk.x1 + 1, deckY - 4, walk.z0, walk.x1 + 4, deckY - 1, walk.z1], { rise: '-x', materials: CONCRETE });

    // Slim walkway & platform guardrails at y = deckY + 1 (skip gantry posts & wheel post owned by weirSteel!).
    // Quantized axis-aligned handrail + mid-rail + stanchion + kickplate -> only 4 canonical shapes total!
    const reservedPosts = new Set();
    for (const bay of weir.bays) for (const px of bay.posts) reservedPosts.add(`${px},${weir.gateZ}`);
    reservedPosts.add(`${wheel.x},${wheel.z}`);
    const water0 = weir.abutments[0].x1 + 1, water1 = weir.abutments[1].x0 - 1;
    const ry = deckY + 1;
    const guardRail = (x, z, alongX) => {
      if (reservedPosts.has(`${x},${z}`)) return;
      const id = pass.get(x, ry, z);
      if (id !== METAL && id !== RUST) return;
      draft.paint(x, ry, z, (ix, iy, iz) => {
        const along = alongX ? ix : iz, across = alongX ? iz : ix;
        if (across !== 1) return 0;
        return iy === 0 || iy === 3 || along === 1 ? undefined : 0;
      });
    };
    for (let x = water0; x <= water1; x++) {
      guardRail(x, walk.railZ[0], true);
      if (x < pl.x0 - 1 || x > pl.x1 + 1) guardRail(x, walk.railZ[1], true);
    }
    for (let z = walk.railZ[1]; z <= pl.z1; z++) {
      guardRail(pl.x0 - 1, z, false);
      guardRail(pl.x1 + 1, z, false);
    }
    for (let x = pl.x0 - 1; x <= pl.x1 + 1; x++) guardRail(x, pl.z1 + 1, true);

    // Chamfer hoist boxes on top of gantry beams (y = gantryTopY + 1).
    for (const bay of weir.bays) {
      coping(pass, [bay.x0 + 1, weir.gantryTopY + 1, weir.gateZ, bay.x1 - 1, weir.gantryTopY + 1, weir.gateZ], {
        materials: METAL, axis: 'x', style: 'shoulder',
      });
    }
  }
}

/** Slim 0.25 m telegraph poles with T-crossarms and insulator pins along the paved axis. */
function shapeTelegraphPoles(pass, draft, kit) {
  for (const z of [375, 392]) {
    for (let x = 142; x < 626; x++) {
      if (inOtherSite(x, z)) continue;
      const g = kit.top(x, z);
      if (pass.get(x, g + 8, z) !== TIMBER || pass.get(x, g + 7, z - 1) !== PLANK || pass.get(x, g + 7, z + 1) !== PLANK) continue;
      // Vertical timber pole: 0.25 m square mast (ix=1..2? 0.5 m base y=g+1..g+2 tapering to 0.25 m y=g+3..g+8!).
      for (let y = g + 1; y <= g + 8; y++) {
        if (pass.get(x, y, z) !== TIMBER) continue;
        const thick = y <= g + 2 ? 2 : 1;
        draft.paint(x, y, z, (ix, iy, iz) => {
          const inPole = ix >= 1 && ix < 1 + thick && iz >= 1 && iz < 1 + thick;
          if (inPole) return undefined;
          // At y = g + 7, bridge out to the crossarm along z.
          if (y === g + 7 && iy === 2 && ix === 1) return undefined;
          return 0;
        });
      }
      // Crossarm wings (z - 1 and z + 1 at y = g + 7): crisp 0.25 m horizontal bar + upright insulator pins!
      for (const dz of [-1, 1]) {
        const cz = z + dz;
        if (pass.get(x, g + 7, cz) !== PLANK) continue;
        draft.paint(x, g + 7, cz, (ix, iy, iz) => {
          if (ix !== 1) return 0;
          if (iy === 2) return undefined; // continuous crossarm bar
          // Two pale ceramic insulator pins standing on top of each crossarm wing!
          if (iy === 3 && (iz === 0 || iz === 2)) return PALE;
          return 0;
        });
      }
    }
  }
}

/** Battle-damaged ruined cottages (west + mirrored east): jagged brokenTop brick walls, low rubble & fallen beams. */
function shapeRuins(pass, draft, kit) {
  const allRuins = [
    ...DRESSING_RUINS,
    ...DRESSING_RUINS.map((r) => ({
      minX: SX - 1 - r.maxX, minZ: SZ - 1 - r.maxZ,
      maxX: SX - 1 - r.minX, maxZ: SZ - 1 - r.minZ,
    })),
  ];
  for (const r of allRuins) {
    const y = kit.maxTop(r.minX, r.minZ, r.maxX, r.maxZ);
    // Jagged broken tops on all cottage BRICK wall crests (COBBLE_WALL plinth gets shoulder coping).
    brokenTop(pass, [r.minX, y + 2, r.minZ, r.maxX, y + 7, r.maxZ], { materials: [BRICK] });
    coping(pass, [r.minX, y + 1, r.minZ, r.maxX, y + 1, r.maxZ], { materials: [COBBLE_WALL], style: 'shoulder' });
    // Fallen interior roof beam -> slim 0.5 m timber joist.
    const cx = (r.minX + r.maxX) >> 1, cz = (r.minZ + r.maxZ) >> 1;
    member(pass, [cx - 2, y + 1, cz - 1, cx + 3, y + 2, cz + 1], { materials: TIMBER, thickness: 2 });
    // Scattered single-voxel rubble blocks -> quantized low stepped pile (only 2 canonical shapes!).
    for (let z = r.minZ - 2; z <= r.maxZ + 2; z++) {
      for (let x = r.minX - 2; x <= r.maxX + 2; x++) {
        if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) continue;
        const g = kit.top(x, z);
        const id = pass.get(x, g + 1, z);
        if ((id === COBBLE_WALL || id === BRICK) && !pass.solid(x, g + 2, z)) {
          draft.paint(x, g + 1, z, (ix, iy, iz) => (iy === 0 || (iy === 1 && ix >= 1 && ix <= 2 && iz >= 1 && iz <= 2) ? undefined : 0));
        }
      }
    }
  }
}

/** Dry-stone boundary walls across the open valley (west + mirrored east, outside flag sites). */
function shapeBoundaryWalls(pass, kit) {
  const allWalls = [
    ...DRESSING_WALLS,
    ...DRESSING_WALLS.map((pts) => pts.map(([x, z]) => [SX - 1 - x, SZ - 1 - z])),
  ];
  for (const points of allWalls) {
    for (let i = 1; i < points.length; i++) {
      for (const [x, z] of lineCells(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1])) {
        if (inOtherSite(x, z)) continue;
        const g = kit.top(x, z);
        for (let y = g + 1; y <= g + 3; y++) {
          if (pass.get(x, y, z) === COBBLE_WALL && !pass.solid(x, y + 1, z)) {
            coping(pass, [x, y, z, x, y, z], { materials: COBBLE_WALL, style: 'shoulder' });
          }
        }
      }
    }
  }
}

/** Roadside timber rail fences & battlefield sandbag lines outside the 5 flag sites. */
function shapeRoadsideFencesAndSandbags(pass, kit) {
  for (const f of kit.features) {
    if (f.kind !== 'cover') continue;
    if (f.cover === 'fence') {
      if (inOtherSite(f.x, f.z)) continue;
      const x0 = Math.max(141, Math.floor(f.x) - 18), x1 = Math.min(627, Math.floor(f.x) + 18);
      const z0 = Math.max(10, Math.floor(f.z) - 18), z1 = Math.min(758, Math.floor(f.z) + 18);
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          if (inOtherSite(x, z)) continue;
          const g = kit.top(x, z);
          if (pass.get(x, g + 2, z) === PLANK || (pass.get(x, g + 1, z) === TIMBER && pass.get(x, g + 2, z) === TIMBER)) {
            railFence(pass, [x, g + 1, z, x, g + 2, z], { materials: [TIMBER, PLANK], style: 'fence', post: 2 });
          }
        }
      }
    } else if (f.cover === 'sandbags') {
      if (f.points) {
        if (f.points.some(([px, pz]) => inOtherSite(px, pz))) continue;
        for (let i = 1; i < f.points.length; i++) {
          for (const [x, z] of lineCells(f.points[i - 1][0], f.points[i - 1][1], f.points[i][0], f.points[i][1])) {
            if (inOtherSite(x, z)) continue;
            const g = kit.top(x, z);
            courses(pass, [x, g + 1, z, x, g + (f.height ?? 2), z], { materials: BARRICADE });
          }
        }
      } else if (Number.isFinite(f.x) && !inOtherSite(f.x, f.z)) {
        const cx = Math.floor(f.x), cz = Math.floor(f.z), g = kit.top(cx, cz);
        courses(pass, [cx - 3, g, cz - 3, cx + 3, g + 3, cz + 3], { materials: BARRICADE });
      }
    }
  }
}

export function shapeSite(pass, kit) {
  const idAt = (x, y, z) => (pass.solid(x, y, z) ? pass.get(x, y, z) : 0);
  const draft = createDraft(pass);

  // 1. Kestrel Halt: station house, grain elevator roof, canopy & tank wagons.
  const station = kit.features.find((f) => f.kind === 'building' && f.id === 'kestrel-halt-station');
  if (station) shapeHaltStation(pass, draft, station);
  const elevator = kit.features.find((f) => f.kind === 'building' && f.id === 'kestrel-halt-elevator');
  if (elevator) {
    roofPitch(pass, [HALT_ELEVATOR.minX - 1, elevator.eave + 6, HALT_ELEVATOR.minZ - 1, HALT_ELEVATOR.maxX + 1, elevator.eave + 11, HALT_ELEVATOR.maxZ + 1], {
      materials: CORRUGATED_STEEL, eave: 2, ridge: RUST, rafters: TIMBER, verge: TIMBER,
    });
  }

  // 2. Hollin Fuel Depot: brick garage office + 3 revolved fuel tanks.
  const office = kit.features.find((f) => f.kind === 'building' && f.id === 'hollin-depot-office');
  if (office) shapeDepotOffice(pass, draft, office);
  applyLatticeParts(pass, placesRevolveParts(idAt));

  // 3. Signal Rock: concrete relay bunker + rooftop parabolic dish + generator shed posts.
  const bunker = kit.features.find((f) => f.kind === 'building' && f.id === 'signal-rock-bunker');
  if (bunker) shapeSignalBunker(pass, draft, bunker);
  const shedY = kit.maxTop(SIGNAL_SHED.minX, SIGNAL_SHED.minZ, SIGNAL_SHED.maxX, SIGNAL_SHED.maxZ);
  member(pass, [SIGNAL_SHED.minX, shedY, SIGNAL_SHED.minZ, SIGNAL_SHED.maxX, shedY + 3, SIGNAL_SHED.maxZ], { materials: TIMBER, thickness: 2 });

  // 4. Aldric Quarry: crusher glazed band, rust gable roof, site hut & cliff rim safety rail posts.
  const qc = QUARRY_CRUSHER;
  recessWindow(pass, [qc.minX, qc.floorY + 13, qc.minZ, qc.maxX, qc.floorY + 14, qc.minZ], { face: '-z', frame: METAL });
  roofPitch(pass, [qc.minX - 1, qc.floorY + 18, qc.minZ - 1, qc.maxX + 1, qc.floorY + 22, qc.maxZ + 1], {
    materials: RUST, eave: 2, ridge: METAL,
  });
  member(pass, [QUARRY_HUT.minX, 27, QUARRY_HUT.minZ, QUARRY_HUT.maxX, 32, QUARRY_HUT.maxZ], { materials: TIMBER, thickness: 2 });
  for (let z = QUARRY_PIT.minZ; z <= QUARRY_PIT.maxZ; z += 3) {
    const x = QUARRY_PIT.minX - 1, g = kit.top(x, z);
    if (pass.get(x, g + 1, z) === TIMBER) member(pass, [x, g + 1, z, x, g + 1, z], { materials: TIMBER, thickness: 2 });
  }

  // 5. All cell-disjoint steel & industrial lattice groups (tank wagons, halt, depot, signal mast, quarry, weirs, hedgehogs).
  const steel = placesSteelGroups(idAt);
  for (const list of Object.values(steel)) if (list.length) applyLatticeParts(pass, list);

  // 6. North & South Ford Sluice Weirs: walkway guardrails, hoist caps & bank steps.
  shapeWeirs(pass, draft);

  // 7. Open terrain details: telegraph poles, ruined cottages, stone walls, roadside fences & sandbags.
  shapeTelegraphPoles(pass, draft, kit);
  shapeRuins(pass, draft, kit);
  draft.commit();
  shapeBoundaryWalls(pass, kit);
  shapeRoadsideFencesAndSandbags(pass, kit);
}
