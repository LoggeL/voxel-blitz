// Flag E: Glacier Hydro (512, 788) — monumental Nordic alpine hydroelectric
// dam-bridge, twin turbine powerhouses, cliffside steel penstocks, glacial ice
// formations, and high-voltage transformer switchyards straddling Ironfjord's
// southern icy gorge (`SITE_BOXES.hydro`: x 432..592, z 716..860).
//
// Critical contracts honored:
//   - Strict containment inside SITE_BOXES.hydro (zero writes outside).
//   - >= 11-12 m vertical boat clearance (y = 23..33/34 open air) across a 20 m
//     central navigable ice-lock channel (x = 502..521) over the fjord boat-lane.
//   - Zero obstruction of roads (b-e, e-g), Flag E (512, 788), supply cache
//     (516.5, 783.5), all 12 spawns, and both flag-E-jeep_at pads (472.5/551.5, 803.5).
//   - Aligned 1:1 with layout.js landmarks `glacier-hydro-intake` (512.5, 778.5, y56)
//     and `glacier-hydro-gantry` (546.5, 774.5, rise 20).
//   - Zero structural pins / creaks under SupportField.build.
//   - Imports block IDs ONLY from `../blocks.js` (zero circular imports).

import {
  AIR, STONE, SAND, BB_SAND, CONCRETE, METAL, ACCENT, PLANK, GLASS, PALE,
  RUST, ASPHALT, BUS_YELLOW, TRUCK_RED, DUST_SANDSTONE, DUST_CRATE,
  BARRICADE, MOLTEN, ROOFLIGHT, TERRACOTTA_ROOF, COBBLE_WALL, TIMBER,
  TEAL_SIDING, YELLOW_SIDING, MC_CLAY, MC_GLOWSTONE, MC_WATER,
} from '../blocks.js';
import { SITE_BOXES, FJORD_CROSSINGS } from '../fjord-terrain.js';
import {
  FJORD_PALETTE, concreteBunker, snowDrift, seededRandom,
} from './kit.js';
import {
  concreteBarrier, sandbagLine, sandbagNest,
  transformerRack, cablePylon, cranePortal, shippingContainer,
  supplyCrates, fuelTankHoriz, arcticTruck, wreckTruck,
  nordicPine, graniteBoulder, furnishConsole, furnishWorkbench,
  furnishTable, furnishCrateShelf,
} from './props.js';

const BOX = SITE_BOXES.hydro;
const CROSSING = FJORD_CROSSINGS.find((c) => c.id === 'glacier-hydro');
const DECK_Y = CROSSING.deckY;          // 36
const WATER_Y = CROSSING.surfaceY;      // 22 (water face = 23)
const SHOULDER_Y = 34;

/**
 * Shared pure coordinate layout exported for `shapes/hydro.js` and
 * `public/js/engine/mesh-pieces/sites/fjord-hydro.js` so voxels, 0.25 m
 * collision twins, and smooth client mesh pieces match 1:1 with zero drift.
 */
export const HYDRO_LAYOUT = Object.freeze({
  box: BOX,
  deckY: DECK_Y,
  waterY: WATER_Y,
  shoulderY: SHOULDER_Y,
  bridge: Object.freeze({
    x0: 484, x1: 539, z0: 782, z1: 793,
    westPierX0: 500, westPierX1: 501,
    eastPierX0: 522, eastPierX1: 523,
    pierZ0: 776, pierZ1: 795,
    gantryY0: 44, gantryY1: 47,
  }),
  intake: Object.freeze({
    x0: 502, x1: 521, z0: 777, z1: 781,
    lowerY: 36, upperY: 42,
    crownX0: 508, crownX1: 515, crownEave: 48, crownRidge: 51,
    beaconX: 512, beaconZ: 779, beaconTop: 56,
  }),
  westHall: Object.freeze({
    minX: 444, maxX: 464, minZ: 797, maxZ: 821,
    floorY: SHOULDER_Y, eave: 45, ridge: 54, catwalkY: 39,
    roofBox: Object.freeze({ x0: 442, y0: 46, z0: 795, x1: 466, y1: 54, z1: 823 }),
  }),
  eastHall: Object.freeze({
    minX: 562, maxX: 582, minZ: 797, maxZ: 817,
    floorY: SHOULDER_Y, eave: 45, ridge: 54, upperY: 39,
    roofBox: Object.freeze({ x0: 560, y0: 46, z0: 795, x1: 584, y1: 54, z1: 819 }),
  }),
  turbines: Object.freeze([
    Object.freeze({ id: 'west-turbine-north', cx: 454.5, cz: 804.5, floorY: SHOULDER_Y, r: 2.75 }),
    Object.freeze({ id: 'west-turbine-south', cx: 454.5, cz: 813.5, floorY: SHOULDER_Y, r: 2.75 }),
    Object.freeze({ id: 'east-turbine-main',  cx: 572.5, cz: 809.5, floorY: SHOULDER_Y, r: 2.75 }),
  ]),
  penstocks: Object.freeze([
    // Horizontal surge-manifold header + steep 1:1 45° cliffside plunge chute (ultra-clean hydro geometry & lean shapes!)
    Object.freeze({ id: 'west-penstock-n', ax: 466, ay: 37, az: 813, hx: 478, bx: 490, by: 25, bz: 813, r: 0.75 }),
    Object.freeze({ id: 'west-penstock-s', ax: 466, ay: 37, az: 817, hx: 478, bx: 490, by: 25, bz: 817, r: 0.75 }),
    Object.freeze({ id: 'east-penstock-n', ax: 560, ay: 37, az: 811, hx: 548, bx: 536, by: 25, bz: 811, r: 0.75 }),
    Object.freeze({ id: 'east-penstock-s', ax: 560, ay: 37, az: 815, hx: 548, bx: 536, by: 25, bz: 815, r: 0.75 }),
  ]),
  gantryCrane: Object.freeze({
    id: 'glacier-hydro-gantry',
    x: 547.5, z: 774.5, baseY: SHOULDER_Y, deckY: 42, cabTop: 46, apexY: 51,
    span: 6, boomDir: '-x', boomLen: 8,
    mast: Object.freeze([545.5, 51.5, 774.5]),
    tip: Object.freeze([539.5, 52.5, 774.5]),
    hookY: 51,
  }),
  pylons: Object.freeze([
    Object.freeze({ id: 'west-hv-main',   cx: 448, cz: 778, floorY: 33, height: 17, axis: 'z' }),
    Object.freeze({ id: 'west-hv-feeder', cx: 448, cz: 750, floorY: 28, height: 17, axis: 'z' }),
    Object.freeze({ id: 'east-hv-main',   cx: 576, cz: 778, floorY: 33, height: 17, axis: 'z' }),
    Object.freeze({ id: 'east-hv-feeder', cx: 576, cz: 750, floorY: 29, height: 17, axis: 'z' }),
  ]),
  cables: Object.freeze([
    // Anchored straight off the pylon top legs (x = cx +/- 1 -> full support = 254!) across 18 m to
    // the powerhouse north roof gantry (z = 796, y = 48) -> 0 structural pins & 14 m road clearance!
    Object.freeze({ a: [447.5, 48.5, 778.5], b: [447.5, 48.5, 796.5], sag: 0.5 }),
    Object.freeze({ a: [449.5, 48.5, 778.5], b: [449.5, 48.5, 796.5], sag: 0.5 }),
    Object.freeze({ a: [575.5, 48.5, 778.5], b: [575.5, 48.5, 796.5], sag: 0.5 }),
    Object.freeze({ a: [577.5, 48.5, 778.5], b: [577.5, 48.5, 796.5], sag: 0.5 }),
  ]),
  bunkers: Object.freeze({
    west: Object.freeze({ minX: 481, minZ: 800, maxX: 491, maxZ: 808, floorY: SHOULDER_Y }),
    east: Object.freeze({ minX: 533, minZ: 800, maxX: 543, maxZ: 808, floorY: SHOULDER_Y }),
  }),
});

/** Guarded check keeping every optional decoration strictly inside SITE_BOXES.hydro. */
function inBox(x, z, pad = 0) {
  return x >= BOX.minX + pad && x <= BOX.maxX - pad && z >= BOX.minZ + pad && z <= BOX.maxZ - pad;
}

// ------------------------------------------------ 1. Arched Ice-Lock Dam-Bridge

function buildHydroBridge(kit) {
  const B = HYDRO_LAYOUT.bridge;
  const { x0, x1, z0, z1, westPierX0, westPierX1, eastPierX0, eastPierX1, pierZ0, pierZ1 } = B;

  // 1a. Drivable roadway deck (y = 36) over solid METAL/CONCRETE structural girder (y = 35).
  //     Clear y = 37..43 above roadway so tanks, jeeps, Flag E & supply cache are unobstructed.
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      const outer = z === z0 || z === z1;
      const walk = z === z0 || z === z0 + 1 || z === z1 - 1 || z === z1;
      kit.set(x, DECK_Y - 1, z, outer ? CONCRETE : METAL);
      if (walk) {
        kit.set(x, DECK_Y, z, outer ? DUST_SANDSTONE : CONCRETE);
      } else {
        const dash = z === 787 && ((x - x0) % 6 < 3);
        kit.set(x, DECK_Y, z, dash ? PALE : ASPHALT);
      }
      kit.box(x, DECK_Y + 1, z, x, DECK_Y + 7, z, AIR);
    }
  }

  // Ground bank-abutment fills under bridge ends (strictly on dry gorge shoulders x <= 493 & x >= 530)
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= 493; x++) {
      const g = Math.min(kit.bed(x, z), kit.top(x, z));
      if (g < DECK_Y - 1) kit.box(x, Math.max(1, g), z, x, DECK_Y - 2, z, x >= 492 ? DUST_SANDSTONE : CONCRETE);
    }
    for (let x = 530; x <= x1; x++) {
      const g = Math.min(kit.bed(x, z), kit.top(x, z));
      if (g < DECK_Y - 1) kit.box(x, Math.max(1, g), z, x, DECK_Y - 2, z, x <= 531 ? DUST_SANDSTONE : CONCRETE);
    }
  }

  // 1b. Twin Monumental Ice-Breaker Piers (x = 500..501 & x = 522..523, z = 776..795)
  //     Grounded straight down to fjord bed (y = 15), preserving a 20 m wide central
  //     channel (x = 502..521) with >= 11-12 m clear vertical boat headroom!
  for (const [px0, px1] of [[westPierX0, westPierX1], [eastPierX0, eastPierX1]]) {
    for (let z = pierZ0; z <= pierZ1; z++) {
      for (let x = px0; x <= px1; x++) {
        const bed = Math.max(1, Math.min(kit.bed(x, z), 15));
        kit.box(x, bed, z, x, WATER_Y + 2, z, COBBLE_WALL);             // wet granite splash armor
        kit.box(x, WATER_Y + 3, z, x, DECK_Y - 2, z, CONCRETE);         // heavy concrete pier shaft
        if (z === pierZ0 || z === pierZ1 || z === z0 || z === z1) {
          kit.box(x, WATER_Y + 3, z, x, DECK_Y - 2, z, DUST_SANDSTONE); // dressed Nordic granite quoins
        }
      }
    }
    // Pointed ice-breaker prow cutwaters at north (z=775) & south (z=796) waterlines
    for (const cz of [pierZ0 - 1, pierZ1 + 1]) {
      const bed = Math.max(1, Math.min(kit.bed(px0, cz), 15));
      kit.box(px0, bed, cz, px1, WATER_Y + 4, cz, COBBLE_WALL);
      kit.box(px0, WATER_Y + 5, cz, px1, WATER_Y + 5, cz, DUST_SANDSTONE);
    }
    // Bridge portal pylons rising above the deck at north & south walkways (z = 782 & z = 793)
    for (const pz of [z0, z1]) {
      kit.box(px0, DECK_Y + 1, pz, px1, B.gantryY1, pz, CONCRETE);
      kit.box(px0, DECK_Y + 1, pz, px0, B.gantryY1 - 1, pz, DUST_SANDSTONE);
      kit.box(px0, B.gantryY1 + 1, pz, px1, B.gantryY1 + 1, pz, TERRACOTTA_ROOF);
      kit.set(px0, B.gantryY1 + 2, pz, MC_GLOWSTONE);
      kit.recordLight({ x: px0, y: B.gantryY1 + 2, z: pz, kind: 'beacon', color: 'warm' });
    }
    // Cantilevered South Observation Balconies projecting 2 m over the piers (z = 794..795)
    kit.box(px0 - 1, DECK_Y - 1, z1 + 1, px1 + 1, DECK_Y, z1 + 2, CONCRETE);
    kit.box(px0 - 1, DECK_Y + 1, z1 + 2, px1 + 1, DECK_Y + 1, z1 + 2, DUST_SANDSTONE);
    kit.box(px0 - 1, DECK_Y + 2, z1 + 2, px1 + 1, DECK_Y + 2, z1 + 2, RUST);
    kit.set(px0 - 1, DECK_Y + 1, z1 + 1, DUST_SANDSTONE);
    kit.set(px1 + 1, DECK_Y + 1, z1 + 1, DUST_SANDSTONE);
    kit.set(px0 - 1, DECK_Y + 2, z1 + 1, RUST);
    kit.set(px1 + 1, DECK_Y + 2, z1 + 1, RUST);
  }

  // 1c. Dramatic Under-Deck Concrete Arch Ribs:
  //     - Central channel haunches hug the piers (x=502..503 & x=520..521 on outer edges z=782, 793 ONLY)
  //       leaving x=503..520, y=23..33 (18m x 11m) and x=504..519, y=23..34 (16m x 12m) 100% OPEN AIR!
  for (const az of [z0, z1]) {
    kit.box(502, 31, az, 502, 34, az, CONCRETE);
    kit.set(503, 34, az, CONCRETE);
    kit.box(521, 31, az, 521, 34, az, CONCRETE);
    kit.set(520, 34, az, CONCRETE);
  }
  //     - Flanking West & East Gorge Sluice Arches (x=494..499 & x=524..529): full parabolic concrete
  //       arch ribs on north/south faces framing the side gorge channels
  const sideArchY = [27, 30, 32, 32, 30, 27];
  for (const az of [z0, z0 + 1, z1 - 1, z1]) {
    for (let i = 0; i < 6; i++) {
      const yLo = sideArchY[i];
      kit.box(494 + i, yLo, az, 494 + i, DECK_Y - 2, az, CONCRETE);
      kit.box(524 + i, yLo, az, 524 + i, DECK_Y - 2, az, CONCRETE);
    }
  }

  // 1d. Armored Bridge Parapets, Steel Safety Rails & Illuminated Lamp Standards
  const bridgeLamps = [];
  for (let x = x0; x <= x1; x++) {
    const onPier = (x >= westPierX0 && x <= westPierX1) || (x >= eastPierX0 && x <= eastPierX1);
    if (onPier) continue;
    // South parapet (open at cantilevered pier observation alcoves x = 500..501, 522..523)
    kit.set(x, DECK_Y + 1, z1, CONCRETE);
    kit.set(x, DECK_Y + 2, z1, RUST);
    // North parapet (open at wide entries into Intake Gatehouse & Supply Cache alcove x=504..506 & 515..519!)
    const intakeDoor = (x >= 504 && x <= 506) || (x >= 515 && x <= 519);
    if (!intakeDoor) {
      kit.set(x, DECK_Y + 1, z0, CONCRETE);
      kit.set(x, DECK_Y + 2, z0, RUST);
    }
  }
  // Lamp posts spaced evenly along bridge walkways (strictly clear of Supply Cache E at 516.5, 783.5!)
  for (const lx of [488, 495, 507, 514, 528, 535]) {
    for (const lz of [z0, z1]) {
      kit.box(lx, DECK_Y + 1, lz, lx, DECK_Y + 4, lz, METAL);
      kit.set(lx, DECK_Y + 5, lz, MC_GLOWSTONE);
      bridgeLamps.push({ x: lx, y: DECK_Y + 5, z: lz, mount: 'post' });
      kit.recordLight({ x: lx, y: DECK_Y + 5, z: lz, kind: 'street', color: 'warm' });
    }
  }

  // 1e. Overhead Spillway Travelling Gantry Steel Truss (y = 44..47, 8 m headroom over roadway!)
  //     Uniform METAL voxel skeleton keeps distinct shape count ultra-lean while client mesh-pieces
  //     renders diagonal Warren web bars in weathered RUST steel!
  const gy0 = B.gantryY0, gy1 = B.gantryY1;
  for (const px of [westPierX0, eastPierX0]) {
    kit.box(px, gy0, z0, px, gy0, z1, METAL);
    kit.box(px, gy1, z0, px, gy1, z1, METAL);
    for (let z = z0; z <= z1; z += 3) kit.box(px, gy0, z, px, gy1, z, METAL);
    for (let z = z0; z + 3 <= z1; z += 3) {
      const up = ((z - z0) / 3) % 2 === 0;
      kit.orthoLine(px, up ? gy0 : gy1, z, px, up ? gy1 : gy0, z + 3, METAL);
    }
  }
  // Longitudinal crane runway trusses along z0 (782) & z1 (793) spanning x = 500..523 (3 m bays, 1:1 45° web -> lean shapes & 0 pins!)
  for (const gz of [z0, z1]) {
    kit.box(westPierX0, gy0, gz, eastPierX1, gy0, gz, METAL);
    kit.box(westPierX0, gy1, gz, eastPierX1, gy1, gz, METAL);
    for (let x = westPierX1; x <= eastPierX0; x += 3) {
      kit.box(x, gy0, gz, x, gy1, gz, METAL);
      const nx = Math.min(eastPierX0, x + 3);
      if (nx > x) {
        const up = ((x - westPierX1) / 3) % 2 === 0;
        kit.orthoLine(x, up ? gy0 : gy1, gz, nx, up ? gy1 : gy0, gz, METAL);
      }
    }
  }
  // Overhead bridge spillway hoist cab perched near the west pier (well supported!)
  kit.box(502, gy1 + 1, z0, 505, gy1 + 3, z0 + 2, BUS_YELLOW);
  kit.set(505, gy1 + 2, z0 + 1, GLASS);
  kit.box(502, gy1 + 3, z0, 505, gy1 + 3, z0 + 2, METAL);

  // Clean approach wing walls flanking the road exits (strictly clear of road & east spawn at 543.5, 782.5!)
  for (const [wx0, wx1, wz] of [[480, 483, z0], [480, 483, z1], [540, 541, z0], [540, 543, z1]]) {
    for (let x = wx0; x <= wx1; x++) {
      const g = kit.top(x, wz);
      kit.box(x, g + 1, wz, x, DECK_Y + 1, wz, CONCRETE);
      kit.set(x, DECK_Y + 2, wz, DUST_SANDSTONE);
    }
  }

  kit.feature('bridge', {
    id: 'glacier-hydro-bridge', x: 512, z: 788, deckY: DECK_Y,
    x0, x1, z0, z1, lamps: bridgeLamps,
  });
}

// -------------------------------------- 2. Overhead Central Intake Gatehouse

function buildIntakeGatehouse(kit) {
  const I = HYDRO_LAYOUT.intake;
  const B = HYDRO_LAYOUT.bridge;
  const { x0, x1, z0, z1, lowerY, upperY, crownX0, crownX1, crownEave, beaconX, beaconZ, beaconTop } = I;

  // Grounded pier extensions at x = 500..501 & 522..523 already rise up through z = 776..781!
  // Raise the twin pier staircase towers to upperY + 5 (y = 47) so both ends anchor the intake gallery.
  for (const [px0, px1] of [[B.westPierX0, B.westPierX1], [B.eastPierX0, B.eastPierX1]]) {
    kit.box(px0, DECK_Y - 1, z0, px1, upperY + 5, z1, CONCRETE);
    kit.box(px0, DECK_Y + 1, z0, px0, upperY + 4, z0, DUST_SANDSTONE);
    kit.box(px1, DECK_Y + 1, z0, px1, upperY + 4, z0, DUST_SANDSTONE);
    kit.box(px0, upperY + 6, z0, px1, upperY + 6, z1, TERRACOTTA_ROOF);
  }

  // Lower Intake Maintenance Gallery (y = 35..41, spanning x = 502..521, z = 777..781)
  // Underside y = 35 is heavy METAL girder -> y = 23..34 below is 100% OPEN AIR for boats!
  kit.box(x0, lowerY - 1, z0, x1, lowerY - 1, z1, METAL);
  kit.box(x0, lowerY, z0, x1, lowerY, z1, CONCRETE);
  kit.clear(x0, lowerY + 1, z0 + 1, x1, upperY - 1, z1 - 1);

  // North & South gallery walls (CONCRETE mullions + panoramic GLASS bays on solid CONCRETE sills!)
  const intakeWindows = [];
  const intakeLamps = [];
  for (let x = x0; x <= x1; x++) {
    // North face (z = 777) overlooking the northern glacial fjord
    kit.set(x, lowerY + 1, z0, CONCRETE); // solid sill (y = 37)
    const isMullion = (x - x0) % 4 === 0 || x === x1;
    if (isMullion) {
      kit.box(x, lowerY + 2, z0, x, upperY - 1, z0, CONCRETE);
    } else {
      kit.box(x, lowerY + 2, z0, x, upperY - 2, z0, GLASS);
      kit.set(x, upperY - 1, z0, CONCRETE);
    }
    // South face (z = 781) abutting the bridge north edge: open wide entryways at x=504..506 & 517..519
    const isDoor = (x >= 504 && x <= 506) || (x >= 517 && x <= 519);
    if (isDoor) {
      kit.clear(x, lowerY + 1, z1, x, lowerY + 3, z1);
      kit.box(x, lowerY + 4, z1, x, upperY - 1, z1, CONCRETE);
    } else if (isMullion) {
      kit.box(x, lowerY + 1, z1, x, upperY - 1, z1, CONCRETE);
    } else {
      kit.set(x, lowerY + 1, z1, CONCRETE);
      kit.box(x, lowerY + 2, z1, x, upperY - 2, z1, GLASS);
      kit.set(x, upperY - 1, z1, CONCRETE);
    }
  }
  // Record north & south lower-gallery window runs (groups of 3 cells between mullions)
  for (let x = x0 + 1; x < x1; x += 4) {
    const u1 = Math.min(x1 - 1, x + 2);
    intakeWindows.push({ face: '-z', line: z0, u0: x, u1, y0: lowerY + 2, y1: upperY - 2 });
    if (!(x >= 504 && u1 <= 506) && !(x >= 517 && u1 <= 519)) {
      intakeWindows.push({ face: '+z', line: z1, u0: x, u1, y0: lowerY + 2, y1: upperY - 2 });
    }
  }

  // Upper Control Deck slab (y = 42, heavy METAL) + 2 interior gallery steel columns aligned
  // directly beneath the symmetric penthouse west/east walls (x = 508 & 515, z = 780; z = 779
  // is supported straight up by the solid 6th stair step at x = 508 & 515) -> 0 pins!
  kit.box(x0, upperY, z0, x1, upperY, z1, METAL);
  for (const cx of [508, 515]) {
    kit.box(cx, lowerY + 1, 780, cx, upperY - 1, 780, METAL);
  }

  // Twin symmetric 6-step steel stairs inside lower gallery rising y = 36 -> y = 42 (6 m rise!) along z = 779:
  //   - West approach flat floor at x = 502 -> 6 steps x = 503..508 (y = 37..42) -> penthouse door (508, 43..45, 779)!
  //   - East approach flat floor at x = 521 -> 6 steps x = 520..515 (y = 37..42) -> penthouse door (515, 43..45, 779)!
  // Both z = 778 promenade & z = 780 bridge foyer stay wide open; players walk straight up with zero jump!
  const intakeStairs = [];
  kit.clear(503, upperY, 779, 507, upperY, 779);
  kit.clear(516, upperY, 779, 520, upperY, 779);
  for (let s = 0; s < 6; s++) {
    kit.box(503 + s, lowerY + 1, 779, 503 + s, lowerY + 1 + s, 779, METAL);
    kit.box(520 - s, lowerY + 1, 779, 520 - s, lowerY + 1 + s, 779, METAL);
  }
  intakeStairs.push(
    { x0: 503, y0: lowerY + 1, z0: 779, x1: 508, y1: upperY, z1: 779, rise: '+x', material: METAL },
    { x0: 515, y0: lowerY + 1, z0: 779, x1: 520, y1: upperY, z1: 779, rise: '-x', material: METAL },
  );

  // Recessed lower gallery ceiling lamps (offset on z = 778 so METAL spine at z = 779 stays unbroken!)
  for (const lx of [510, 513]) {
    kit.set(lx, upperY, 778, MC_GLOWSTONE);
    intakeLamps.push({ x: lx, y: upperY, z: 778, mount: 'ceiling' });
  }

  // Open side walkways on upper deck (x = 502..507 & x = 516..521) with north/south parapet rails
  for (const [rx0, rx1] of [[502, 507], [516, 521]]) {
    kit.box(rx0, upperY + 1, z0, rx1, upperY + 1, z0, CONCRETE);
    kit.box(rx0, upperY + 2, z0, rx1, upperY + 2, z0, RUST);
    kit.box(rx0, upperY + 1, z1, rx1, upperY + 1, z1, CONCRETE);
    kit.box(rx0, upperY + 2, z1, rx1, upperY + 2, z1, RUST);
  }

  // Central Intake Control Penthouse (x = 508..515, z = 777..781, y = 43..48)
  // Every wall, glass pane & roof cell sits DIRECTLY above supported METAL (0 cost straight UP -> 0 pins!)
  kit.walls(crownX0, z0, crownX1, z1, upperY + 1, crownEave, CONCRETE);
  kit.clear(crownX0 + 1, upperY + 1, z0 + 1, crownX1 - 1, crownEave - 1, z1 - 1);
  // Centered doors on west (x=508) & east (x=515) at z=779 aligned 1:1 with the twin 6-step stair tops!
  kit.clear(crownX0, upperY + 1, 779, crownX0, upperY + 3, 779);
  kit.clear(crownX1, upperY + 1, 779, crownX1, upperY + 3, 779);
  // Panoramic observation windows on north (z=777) & south (z=781) faces (y=44..46 on y=43 sill)
  for (const wz of [z0, z1]) {
    const face = wz === z0 ? '-z' : '+z';
    for (const [wx0, wx1] of [[509, 510], [513, 514]]) {
      kit.box(wx0, upperY + 2, wz, wx1, upperY + 4, wz, GLASS);
      intakeWindows.push({ face, line: wz, u0: wx0, u1: wx1, y0: upperY + 2, y1: upperY + 4 });
    }
  }
  // Control consoles, central spire-core steel support columns (x=511..512, z=779 -> straight up to beacon!)
  // & ceiling lamps inside the penthouse (z=780 stays open walkthrough from west door to east door!) -> 0 pins!
  furnishConsole(kit, 510, upperY, 778, { alongX: true, length: 4, lit: true });
  kit.box(511, upperY + 1, 779, 512, crownEave - 1, 779, METAL);
  kit.box(crownX0, crownEave, z0, crownX1, crownEave, z1, METAL); // solid METAL penthouse roof deck
  kit.set(509, crownEave, 778, MC_GLOWSTONE);
  kit.set(514, crownEave, 778, MC_GLOWSTONE);
  intakeLamps.push(
    { x: 509, y: crownEave, z: 778, mount: 'ceiling' },
    { x: 514, y: crownEave, z: 778, mount: 'ceiling' },
  );

  // Patinated Arctic Copper (TERRACOTTA_ROOF) 1:1 Pitched Crown Roof (y = 49..51)
  // Every roof voxel sits directly over solid METAL/CONCRETE support below (0 horizontal span at midspan -> 0 pins!)
  kit.box(crownX0, crownEave + 1, z0, crownX1, crownEave + 1, z0, TERRACOTTA_ROOF);
  kit.box(crownX0, crownEave + 1, z1, crownX1, crownEave + 1, z1, TERRACOTTA_ROOF);
  kit.box(crownX0, crownEave + 1, z0 + 1, crownX1, crownEave + 1, z1 - 1, CONCRETE); // solid attic backing
  kit.box(crownX0, crownEave + 2, z0 + 1, crownX1, crownEave + 2, z0 + 1, TERRACOTTA_ROOF);
  kit.box(crownX0, crownEave + 2, z1 - 1, crownX1, crownEave + 2, z1 - 1, TERRACOTTA_ROOF);
  kit.box(crownX0, crownEave + 2, z0 + 2, crownX1, crownEave + 2, z0 + 2, CONCRETE);
  kit.box(crownX0, crownEave + 3, z0 + 2, crownX1, crownEave + 3, z0 + 2, TERRACOTTA_ROOF);

  // Landmark Finial & Glacier Hydro Beacon Spire peaking at (512, 56, 779) == layout.js `glacier-hydro-intake`!
  kit.box(beaconX, crownEave + 4, beaconZ, beaconX, beaconTop - 1, beaconZ, METAL);
  kit.set(beaconX, beaconTop, beaconZ, MC_GLOWSTONE);
  intakeLamps.push({ x: beaconX, y: beaconTop, z: beaconZ, mount: 'post' });
  kit.recordLight({ x: beaconX, y: beaconTop, z: beaconZ, kind: 'beacon', color: 'warm' });

  kit.feature('building', {
    id: 'glacier-hydro-intake-house', flag: 'E', hard: true,
    minX: x0, minZ: z0, maxX: x1, maxZ: z1,
    floorY: lowerY, eave: crownEave, ridge: beaconTop,
    enterable: true, windows: intakeWindows, stairs: intakeStairs, lamps: intakeLamps,
    roofBox: { x0: crownX0, y0: crownEave + 1, z0, x1: crownX1, y1: crownEave + 3, z1 },
  });
  kit.feature('landmark', {
    id: 'glacier-hydro-intake', kind: 'intake tower',
    x: beaconX + 0.5, y: beaconTop, z: beaconZ - 0.5,
  });
}

// ----------------------------------------- 3. Cylindrical Hydro Turbine Drums

function buildTurbineGenerator(kit, t) {
  const { cx, cz, floorY } = t;
  const fx = Math.floor(cx), fz = Math.floor(cz);
  // Lower fluted steel stator drum (y = floorY+1..2, outer r_rev = 2.75 inside r_vox = 3.2,
  // grounded CONCRETE interior core r <= 2.0 -> 0 emptyCells, 0 interior air faces, Gate G1 0.00% holes!)
  kit.cylinder(cx, cz, 3.2, floorY + 1, floorY + 2, METAL, false);
  kit.cylinder(cx, cz, 2.0, floorY + 1, floorY + 2, CONCRETE, false);
  // Glowing equatorial copper-coil inspection ring (y = floorY+3): MOLTEN coils framed by 4 corner RUST ribs
  kit.cylinder(cx, cz, 2.35, floorY + 3, floorY + 3, MOLTEN, false);
  kit.set(fx, floorY + 3, fz, MC_GLOWSTONE);
  for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
    kit.set(fx + dx, floorY + 3, fz + dz, RUST);
  }
  // Upper steel stator drum (y = floorY+4, r_rev = 2.75) + patinated copper exciter dome (y = floorY+5..6)
  // Buried CONCRETE core at r <= 1.5 (y+4) & r <= 1.0 (y+5) keeps 0 emptyCells & 0 unshaped exposed copper!
  kit.cylinder(cx, cz, 3.2, floorY + 4, floorY + 4, METAL, false);
  kit.cylinder(cx, cz, 1.5, floorY + 4, floorY + 4, CONCRETE, false);
  kit.cylinder(cx, cz, 2.3, floorY + 5, floorY + 5, TERRACOTTA_ROOF, false);
  kit.cylinder(cx, cz, 1.0, floorY + 5, floorY + 5, CONCRETE, false);
  kit.cylinder(cx, cz, 1.5, floorY + 6, floorY + 6, TERRACOTTA_ROOF, false);
  kit.set(fx, floorY + 7, fz, ACCENT);
  kit.recordLight({ x: fx, y: floorY + 3, z: fz, kind: 'interior', color: 'amber' });
  kit.feature('turbine', { ...t });
}

// ------------------------------------ 4. West Grand Hydro Turbine Powerhouse

function buildWestPowerhouse(kit) {
  const H = HYDRO_LAYOUT.westHall;
  const { minX: ax, maxX: bx, minZ: az, maxZ: bz, floorY: y, eave, catwalkY } = H;

  // 4a. Solid grounded concrete foundation & cleared cathedral envelope
  kit.foundation(ax, az, bx, bz, y, CONCRETE, COBBLE_WALL, 22);
  // Industrial floor striping around the turbine pit bay
  kit.walls(ax + 3, az + 3, bx - 3, bz - 3, y, y, PALE);

  // 4b. Monumental vertical ribbed CONCRETE & dressed granite exterior walls (y = 35..45)
  kit.walls(ax, az, bx, bz, y + 1, eave, CONCRETE);
  kit.walls(ax, az, bx, bz, y + 1, y + 2, DUST_SANDSTONE); // dressed Nordic granite plinth
  kit.walls(ax, az, bx, bz, eave, eave, DUST_SANDSTONE);   // top cornice belt

  // Vertical exterior concrete/granite pilaster ribs every 4 m + corner quoins
  for (let z = az; z <= bz; z += 4) {
    for (const px of [ax, bx]) kit.box(px, y + 2, z, px, eave, z, DUST_SANDSTONE);
  }
  for (let x = ax; x <= bx; x += 4) {
    for (const pz of [az, bz]) kit.box(x, y + 2, pz, x, eave, pz, DUST_SANDSTONE);
  }

  // 4c. Tall 2-tier Industrial Clerestory Framed GLASS Windows between vertical ribs!
  const windows = [];
  // West (x=ax) & East (x=bx) facades
  for (const [wx, face] of [[ax, '-x'], [bx, '+x']]) {
    for (let z = az + 1; z < bz; z += 4) {
      const u1 = Math.min(bz - 1, z + 2);
      // Skip lower window where East doorway sits (z = 808..809)
      if (!(wx === bx && z <= 809 && u1 >= 808)) {
        kit.box(wx, y + 3, z, wx, y + 4, u1, GLASS);
        windows.push({ face, line: wx, u0: z, u1, y0: y + 3, y1: y + 4 });
      }
      // Upper tall clerestory window band (y = 41..43, resting on y = 40 concrete belt)
      kit.box(wx, y + 7, z, wx, y + 9, u1, GLASS);
      windows.push({ face, line: wx, u0: z, u1, y0: y + 7, y1: y + 9 });
    }
  }
  // North (z=az) & South (z=bz) gable facades (leave center doorway bays clear on ground floor)
  for (const [wz, face] of [[az, '-z'], [bz, '+z']]) {
    for (const [u0, u1] of [[ax + 1, ax + 3], [ax + 5, ax + 7], [bx - 7, bx - 5], [bx - 3, bx - 1]]) {
      kit.box(u0, y + 3, wz, u1, y + 4, wz, GLASS);
      windows.push({ face, line: wz, u0, u1, y0: y + 3, y1: y + 4 });
    }
    // Tall upper clerestory row spanning entire gable facade
    for (const [u0, u1] of [[ax + 1, ax + 3], [ax + 5, ax + 7], [ax + 9, ax + 11], [bx - 7, bx - 5], [bx - 3, bx - 1]]) {
      kit.box(u0, y + 7, wz, u1, y + 9, wz, GLASS);
      windows.push({ face, line: wz, u0, u1, y0: y + 7, y1: y + 9 });
    }
  }

  // 4d. Three Wide Enterable Doorways (North 3x4, East 2x4, South 3x3)
  const doors = [];
  kit.clear(453, y + 1, az, 455, y + 4, az);
  doors.push({ face: '-z', line: az, u0: 453, u1: 455, y0: y + 1, y1: y + 4 });
  kit.clear(bx, y + 1, 808, bx, y + 4, 809);
  doors.push({ face: '+x', line: bx, u0: 808, u1: 809, y0: y + 1, y1: y + 4 });
  kit.clear(453, y + 1, bz, 455, y + 3, bz);
  doors.push({ face: '+z', line: bz, u0: 453, u1: 455, y0: y + 1, y1: y + 3 });

  // 4e. Eight Interior Grounded Steel Gantry Columns framing the crossover bridge (z = 801, 807, 811, 817)
  //     Terminate at eave + 6 (y = 51) directly beneath the y = 52 copper slope so nothing pokes through the roof!
  for (const cx of [449, 459]) {
    for (const cz of [801, 807, 811, 817]) {
      kit.box(cx, y + 1, cz, cx, eave + 6, cz, METAL);
    }
    // Longitudinal overhead turbine crane rails running the length of the hall (y = 44)
    kit.box(cx, eave - 1, az + 1, cx, eave - 1, bz - 1, METAL);
  }
  // Overhead indoor turbine-hall bridge crane spanning x = 449..459 at z = 805..806
  kit.box(449, eave, 805, 459, eave, 806, BUS_YELLOW);
  kit.box(453, eave - 1, 805, 455, eave - 1, 806, RUST);

  // 4f. Pitched Standing-Seam Copper Roof (TERRACOTTA_ROOF, 1:1) + Full-Length ROOFLIGHT Skylight Spine!
  //     Slopes rise 1:1 from x = ax-1 (443) & x = bx+1 (465) at y = 46 up to y = 53 at x = 450 & x = 458.
  //     Central spine x = 451..457 at y = 53 is a towering ROOFLIGHT skylight gallery!
  const roofY0 = eave + 1; // 46
  // Solid CONCRETE wall-plate tie course connects the overhanging c=0 copper eave face-to-face (0 pins, 0 flat roof blocks!)
  kit.walls(ax, az, bx, bz, roofY0, roofY0, CONCRETE);
  // Transverse grounded steel roof trusses every 4 m supporting every pitched slope course & skylight spine
  for (let tz = az + 1; tz <= bz - 1; tz += 4) {
    kit.box(ax + 1, roofY0, tz, bx - 1, roofY0, tz, METAL);
    for (let c = 1; c <= 7; c++) {
      kit.box(ax - 1 + c, roofY0, tz, ax - 1 + c, roofY0 + c - 1, tz, METAL);
      kit.box(bx + 1 - c, roofY0, tz, bx + 1 - c, roofY0 + c - 1, tz, METAL);
    }
    kit.box(450, roofY0 + 7, tz, 458, roofY0 + 7, tz, METAL);
  }
  // Pitched copper roof courses (c = 0..7 -> y = 46..53) + solid gable end walls
  for (let c = 0; c <= 7; c++) {
    const yy = roofY0 + c;
    const xl = ax - 1 + c;
    const xr = bx + 1 - c;
    kit.box(xl, yy, az - 1, xl, yy, bz + 1, TERRACOTTA_ROOF);
    kit.box(xr, yy, az - 1, xr, yy, bz + 1, TERRACOTTA_ROOF);
    if (c > 0 && xl + 1 <= xr - 1) {
      kit.box(xl + 1, yy, az, xr - 1, yy, az, CONCRETE);
      kit.box(xl + 1, yy, bz, xr - 1, yy, bz, CONCRETE);
    }
  }
  // Central ROOFLIGHT skylight ceiling (x = 451..457, z = 798..820, y = 53) with steel purlin ribs!
  for (let z = az + 1; z <= bz - 1; z++) {
    const onTruss = (z - (az + 1)) % 4 === 0;
    for (let x = 451; x <= 457; x++) {
      kit.set(x, roofY0 + 7, z, (onTruss || x === 454) ? METAL : ROOFLIGHT);
    }
  }
  // Dressed Nordic granite gable skylight curbs capping the concrete gable walls between the copper slopes
  kit.box(451, roofY0 + 7, az, 457, roofY0 + 7, az, DUST_SANDSTONE);
  kit.box(451, roofY0 + 7, bz, 457, roofY0 + 7, bz, DUST_SANDSTONE);
  // Gable attic circular/arched louver glass windows at y = 48..50
  kit.box(453, roofY0 + 2, az, 455, roofY0 + 4, az, GLASS);
  kit.box(453, roofY0 + 2, bz, 455, roofY0 + 4, bz, GLASS);
  windows.push(
    { face: '-z', line: az, u0: 453, u1: 455, y0: roofY0 + 2, y1: roofY0 + 4 },
    { face: '+z', line: bz, u0: 453, u1: 455, y0: roofY0 + 2, y1: roofY0 + 4 },
  );

  // 4g. Two Massive Cylindrical Hydro Turbine Generator Housings!
  buildTurbineGenerator(kit, HYDRO_LAYOUT.turbines[0]);
  buildTurbineGenerator(kit, HYDRO_LAYOUT.turbines[1]);

  // 4h. Elevated Interior Steel Catwalks (y = 39), Handrails & Walkable Stairs
  const cw = catwalkY; // 39
  // West gallery (x=445..448), East gallery (x=460..463), North control balcony (z=798..800),
  // South walkway (z=818..820), and Central Crossover Bridge between the two turbines (z=808..809)
  kit.box(ax + 1, cw, az + 1, 448, cw, bz - 1, METAL);
  kit.box(460, cw, az + 1, bx - 1, cw, bz - 1, METAL);
  kit.box(449, cw, az + 1, 459, cw, az + 3, METAL);
  kit.box(449, cw, bz - 3, 459, cw, bz - 1, METAL);
  kit.box(449, cw, 808, 459, cw, 809, METAL);
  // Perimeter catwalk safety handrails (RUST at y = 40; keep 2 m crossover z=808..809 wide open to walk!)
  kit.box(448, cw + 1, az + 4, 448, cw + 1, 807, RUST);
  kit.box(448, cw + 1, 810, 448, cw + 1, bz - 4, RUST);
  kit.box(460, cw + 1, az + 4, 460, cw + 1, 807, RUST);
  kit.box(460, cw + 1, 810, 460, cw + 1, bz - 4, RUST);
  kit.box(449, cw + 1, az + 3, 459, cw + 1, az + 3, RUST);
  kit.box(449, cw + 1, bz - 3, 459, cw + 1, bz - 3, RUST);

  // Twin walkable steel stairs rising y = 34 -> 39 along west & east interior walls
  const stairs = [];
  // West stair (x = 446..447, z = 813..816, rising -z onto solid landing z = 812)
  kit.clear(446, cw, 813, 447, cw, 816);
  for (let s = 0; s < 4; s++) kit.box(446, y + 1, 816 - s, 447, y + 1 + s, 816 - s, METAL);
  stairs.push({ x0: 446, y0: y + 1, z0: 813, x1: 447, y1: y + 4, z1: 816, rise: '-z', material: METAL });
  // East stair (x = 461..462, z = 801..804, rising +z onto solid landing z = 805)
  kit.clear(461, cw, 801, 462, cw, 804);
  for (let s = 0; s < 4; s++) kit.box(461, y + 1, 801 + s, 462, y + 1 + s, 801 + s, METAL);
  stairs.push({ x0: 461, y0: y + 1, z0: 801, x1: 462, y1: y + 4, z1: 804, rise: '+z', material: METAL });

  // 4i. Interior Furnishing & Recessed Warm Bulkhead Lamps
  furnishConsole(kit, 450, cw, 798, { alongX: true, length: 9, lit: true }); // Upper north control deck
  furnishWorkbench(kit, 445, y, 802, { alongX: false, length: 4 });
  furnishCrateShelf(kit, 462, y, 813, { alongX: false, length: 5 });
  furnishTable(kit, 450, cw, 819, { w: 4, d: 1 });

  const lamps = [];
  for (const lz of [801, 805, 813, 817]) {
    for (const [lx, face] of [[445, '+x'], [463, '-x']]) {
      kit.set(lx, y + 3, lz, MC_GLOWSTONE);
      lamps.push({ x: lx, y: y + 3, z: lz, mount: 'wall', face });
      kit.set(lx, cw + 3, lz, MC_GLOWSTONE);
      lamps.push({ x: lx, y: cw + 3, z: lz, mount: 'wall', face });
      kit.recordLight({ x: lx, y: cw + 3, z: lz, kind: 'interior', color: 'warm' });
    }
  }

  // 4j. North Roof HV Cable Dead-End Insulator Gantry (grounded straight to terrain -> support 254 -> 0 pins!)
  for (const gx of [447, 449]) {
    const g = Math.max(1, Math.min(kit.bed(gx, az - 1), kit.top(gx, az - 1)));
    kit.box(gx, g, az - 1, gx, 48, az - 1, METAL);
    kit.set(gx, 47, az - 2, PALE);
  }
  kit.box(446, 48, az - 1, 450, 48, az - 1, METAL);

  // Exterior windward snowdrifts along west & south bases (skipping doors)
  snowDrift(kit, ax - 2, az + 1, ax - 1, bz - 1, { height: 2, wallEdge: '+x' });
  snowDrift(kit, ax + 1, bz + 1, 451, bz + 2, { height: 2, wallEdge: '-z' });

  kit.feature('building', {
    id: 'glacier-hydro-west-powerhouse', flag: 'E', hard: true,
    minX: ax, minZ: az, maxX: bx, maxZ: bz,
    floorY: y, eave, ridge: H.ridge,
    enterable: true, doors, windows, stairs, lamps,
    roofBox: H.roofBox,
  });
  kit.feature('hard-building', { flag: 'E', id: 'glacier-hydro-west-powerhouse', minX: ax, minZ: az, maxX: bx, maxZ: bz });
}

// ------------------------------------ 5. East Hydro Generator & Control Hall

function buildEastGeneratorHall(kit) {
  const H = HYDRO_LAYOUT.eastHall;
  const { minX: ax, maxX: bx, minZ: az, maxZ: bz, floorY: y, eave, upperY } = H;

  // 5a. Grounded concrete foundation
  kit.foundation(ax, az, bx, bz, y, CONCRETE, COBBLE_WALL, 22);
  kit.walls(ax + 3, az + 8, bx - 3, bz - 2, y, y, PALE);

  // 5b. Ribbed CONCRETE & dressed Nordic granite walls
  kit.walls(ax, az, bx, bz, y + 1, eave, CONCRETE);
  kit.walls(ax, az, bx, bz, y + 1, y + 2, DUST_SANDSTONE);
  kit.walls(ax, az, bx, bz, eave, eave, DUST_SANDSTONE);
  for (let z = az; z <= bz; z += 4) {
    for (const px of [ax, bx]) kit.box(px, y + 2, z, px, eave, z, DUST_SANDSTONE);
  }
  for (let x = ax; x <= bx; x += 4) {
    for (const pz of [az, bz]) kit.box(x, y + 2, pz, x, eave, pz, DUST_SANDSTONE);
  }

  // 5c. Tall 2-tier Framed GLASS Industrial Clerestory & Control Room Windows
  const windows = [];
  for (const [wx, face] of [[ax, '-x'], [bx, '+x']]) {
    for (let z = az + 1; z < bz; z += 4) {
      const u1 = Math.min(bz - 1, z + 2);
      if (!(z <= 807 && u1 >= 806)) { // leave west/east doorways clear on ground floor
        kit.box(wx, y + 3, z, wx, y + 4, u1, GLASS);
        windows.push({ face, line: wx, u0: z, u1, y0: y + 3, y1: y + 4 });
      }
      kit.box(wx, y + 7, z, wx, y + 9, u1, GLASS);
      windows.push({ face, line: wx, u0: z, u1, y0: y + 7, y1: y + 9 });
    }
  }
  for (const [wz, face] of [[az, '-z'], [bz, '+z']]) {
    for (const [u0, u1] of [[ax + 1, ax + 3], [ax + 5, ax + 7], [bx - 7, bx - 5], [bx - 3, bx - 1]]) {
      kit.box(u0, y + 3, wz, u1, y + 4, wz, GLASS);
      windows.push({ face, line: wz, u0, u1, y0: y + 3, y1: y + 4 });
    }
    for (const [u0, u1] of [[ax + 1, ax + 3], [ax + 5, ax + 7], [ax + 9, ax + 11], [bx - 7, bx - 5], [bx - 3, bx - 1]]) {
      kit.box(u0, y + 7, wz, u1, y + 9, wz, GLASS);
      windows.push({ face, line: wz, u0, u1, y0: y + 7, y1: y + 9 });
    }
  }

  // 5d. Three Wide Enterable Doorways (West 2x4, North 3x4, East 2x4)
  const doors = [];
  kit.clear(ax, y + 1, 806, ax, y + 4, 807);
  doors.push({ face: '-x', line: ax, u0: 806, u1: 807, y0: y + 1, y1: y + 4 });
  kit.clear(571, y + 1, az, 573, y + 4, az);
  doors.push({ face: '-z', line: az, u0: 571, u1: 573, y0: y + 1, y1: y + 4 });
  kit.clear(bx, y + 1, 806, bx, y + 4, 807);
  doors.push({ face: '+x', line: bx, u0: 806, u1: 807, y0: y + 1, y1: y + 4 });

  // 5e. Interior Steel Gantry Columns aligned with roof truss stations (z = 802, 806, 810, 814) -> 0 pins!
  //     Terminate at eave + 6 (y = 51) directly under the y = 52 copper roof slope (no protruding bumps!).
  for (const cx of [567, 577]) {
    for (const cz of [802, 806, 810, 814]) {
      kit.box(cx, y + 1, cz, cx, eave + 6, cz, METAL);
    }
  }
  // 2nd-floor Control Room & Turbine Overlook Balcony (z = 798..804, y = 39) + west/east side catwalks
  kit.box(ax + 1, upperY, az + 1, bx - 1, upperY, 804, METAL);
  kit.box(ax + 1, upperY, 805, 566, upperY, bz - 1, METAL);
  kit.box(578, upperY, 805, bx - 1, upperY, bz - 1, METAL);
  // Safety handrails overlooking Turbine #3
  kit.box(567, upperY + 1, 804, 577, upperY + 1, 804, RUST);
  kit.box(566, upperY + 1, 805, 566, upperY + 1, bz - 2, RUST);
  kit.box(578, upperY + 1, 805, 578, upperY + 1, bz - 2, RUST);
  // Walkable 5-step steel staircase on the east side rising y = 34 -> y = 39 (5 m rise!) onto solid Control Deck (z = 800)
  const stairs = [];
  kit.clear(579, upperY, 802, 580, upperY, 805);
  for (let s = 0; s < 5; s++) kit.box(579, y + 1, 805 - s, 580, y + 1 + s, 805 - s, METAL);
  stairs.push({ x0: 579, y0: y + 1, z0: 801, x1: 580, y1: upperY, z1: 805, rise: '-z', material: METAL });

  // 5f. Standing-Seam Copper Pitched Roof (TERRACOTTA_ROOF, 1:1) + ROOFLIGHT Skylight Spine!
  const roofY0 = eave + 1;
  kit.walls(ax, az, bx, bz, roofY0, roofY0, CONCRETE);
  for (let tz = az + 1; tz <= bz - 1; tz += 4) {
    kit.box(ax + 1, roofY0, tz, bx - 1, roofY0, tz, METAL);
    for (let c = 1; c <= 7; c++) {
      kit.box(ax - 1 + c, roofY0, tz, ax - 1 + c, roofY0 + c - 1, tz, METAL);
      kit.box(bx + 1 - c, roofY0, tz, bx + 1 - c, roofY0 + c - 1, tz, METAL);
    }
    kit.box(568, roofY0 + 7, tz, 576, roofY0 + 7, tz, METAL);
  }
  for (let c = 0; c <= 7; c++) {
    const yy = roofY0 + c;
    const xl = ax - 1 + c;
    const xr = bx + 1 - c;
    kit.box(xl, yy, az - 1, xl, yy, bz + 1, TERRACOTTA_ROOF);
    kit.box(xr, yy, az - 1, xr, yy, bz + 1, TERRACOTTA_ROOF);
    if (c > 0 && xl + 1 <= xr - 1) {
      kit.box(xl + 1, yy, az, xr - 1, yy, az, CONCRETE);
      kit.box(xl + 1, yy, bz, xr - 1, yy, bz, CONCRETE);
    }
  }
  for (let z = az + 1; z <= bz - 1; z++) {
    const onTruss = (z - (az + 1)) % 4 === 0;
    for (let x = 569; x <= 575; x++) {
      kit.set(x, roofY0 + 7, z, (onTruss || x === 572) ? METAL : ROOFLIGHT);
    }
  }
  kit.box(569, roofY0 + 7, az, 575, roofY0 + 7, az, DUST_SANDSTONE);
  kit.box(569, roofY0 + 7, bz, 575, roofY0 + 7, bz, DUST_SANDSTONE);
  kit.box(571, roofY0 + 2, az, 573, roofY0 + 4, az, GLASS);
  kit.box(571, roofY0 + 2, bz, 573, roofY0 + 4, bz, GLASS);
  windows.push(
    { face: '-z', line: az, u0: 571, u1: 573, y0: roofY0 + 2, y1: roofY0 + 4 },
    { face: '+z', line: bz, u0: 571, u1: 573, y0: roofY0 + 2, y1: roofY0 + 4 },
  );

  // 5g. Turbine #3 (Smooth Revolved Housing + Glowing Copper-Coil Core!)
  buildTurbineGenerator(kit, HYDRO_LAYOUT.turbines[2]);

  // 5h. Control Room & Workshop Interiors + Recessed Caged Lamps
  furnishConsole(kit, 565, upperY, 798, { alongX: true, length: 6, lit: true });
  furnishConsole(kit, 573, upperY, 798, { alongX: true, length: 5, lit: true });
  furnishTable(kit, 568, upperY, 801, { w: 4, d: 2 });
  furnishWorkbench(kit, 564, y, 799, { alongX: true, length: 5 });
  furnishCrateShelf(kit, 564, y, 811, { alongX: false, length: 4 });

  const lamps = [];
  for (const lz of [801, 809, 814]) {
    for (const [lx, face] of [[563, '+x'], [581, '-x']]) {
      kit.set(lx, y + 3, lz, MC_GLOWSTONE);
      lamps.push({ x: lx, y: y + 3, z: lz, mount: 'wall', face });
      kit.set(lx, upperY + 3, lz, MC_GLOWSTONE);
      lamps.push({ x: lx, y: upperY + 3, z: lz, mount: 'wall', face });
      kit.recordLight({ x: lx, y: upperY + 3, z: lz, kind: 'interior', color: 'warm' });
    }
  }
  // Ceiling lamp under Control Room deck
  kit.set(572, upperY, 801, MC_GLOWSTONE);
  lamps.push({ x: 572, y: upperY, z: 801, mount: 'ceiling' });

  // 5i. North Roof HV Cable Dead-End Insulator Gantry (grounded straight to terrain -> support 254 -> 0 pins!)
  for (const gx of [575, 577]) {
    const g = Math.max(1, Math.min(kit.bed(gx, az - 1), kit.top(gx, az - 1)));
    kit.box(gx, g, az - 1, gx, 48, az - 1, METAL);
    kit.set(gx, 47, az - 2, PALE);
  }
  kit.box(574, 48, az - 1, 578, 48, az - 1, METAL);

  snowDrift(kit, bx + 1, az + 1, bx + 2, bz - 1, { height: 2, wallEdge: '-x' });
  snowDrift(kit, ax + 1, bz + 1, bx - 1, bz + 2, { height: 2, wallEdge: '-z' });

  kit.feature('building', {
    id: 'glacier-hydro-east-hall', flag: 'E', hard: false,
    minX: ax, minZ: az, maxX: bx, maxZ: bz,
    floorY: y, eave, ridge: H.ridge,
    enterable: true, doors, windows, stairs, lamps,
    roofBox: H.roofBox,
  });
}

// ------------------------------------ 6. South Riverbank, Penstocks & Glacial Ice

/**
 * Dress the steep south gorge riverbank edges (z = 796..856) so Flag E transitions
 * organically from monumental Nordic dam masonry into snow-draped alpine banks and
 * glacial shoreline tongues — eliminating raw brown DIRT / summer-green MEADOW cliff
 * faces while preserving >= 40 m of open fjord channel & sightlines (x = 496..533)!
 */
function buildSouthRiverbankEmbankment(kit) {
  const isWestBunker = (x, z) => x >= 480 && x <= 492 && z >= 799 && z <= 809;
  const isEastBunker = (x, z) => x >= 532 && x <= 544 && z >= 799 && z <= 809;
  const isWestPenstock = (z) => z >= 811 && z <= 819;
  const isEastPenstock = (z) => z >= 809 && z <= 817;

  // 6.0a Engineered Gorge Dam Revetment & Dressed Granite Coping (z = 796..823)
  //      Replaces exposed brown DIRT cliff layers under the dam shoulders & penstocks
  //      with wet cobble splash armor (y <= 24) + dressed granite ashlar (DUST_SANDSTONE),
  //      topped with crisp 1 m dressed granite parapet coping along open gorge overlook rims.
  for (let z = 796; z <= 823; z++) {
    // Scan west rim (inward from x = 495 -> 482) and east rim (inward from x = 531 -> 552)
    for (const side of ['w', 'e']) {
      const startX = side === 'w' ? 495 : 531;
      const step = side === 'w' ? -1 : 1;
      const limitX = side === 'w' ? 482 : 552;
      let rimX = null;
      for (let x = startX; side === 'w' ? x >= limitX : x <= limitX; x += step) {
        if (!kit.isWater(x, z) && kit.top(x, z) >= 29) {
          rimX = x;
          break;
        }
      }
      if (rimX === null) continue;

      // Dress the outer 2 m vertical cliff wall (rimX & 1 m inland) in wet cobble + granite ashlar
      for (let k = 0; k <= 1; k++) {
        const x = rimX + step * k;
        if (kit.isWater(x, z)) continue;
        const h = kit.top(x, z);
        if (h < 27) continue;
        const bed = Math.max(1, Math.min(kit.bed(x, z), WATER_Y - 2));
        kit.box(x, bed, z, x, WATER_Y + 2, z, COBBLE_WALL);
        kit.box(x, WATER_Y + 3, z, x, h - 1, z, DUST_SANDSTONE);
        kit.set(x, h, z, k === 0 ? CONCRETE : DUST_SANDSTONE);
      }

      // Also armor any steep lower cliff ledge 1 m waterward of rimX (strictly outside x = 496..530!)
      const toeX = rimX - step;
      if (toeX <= 495 || toeX >= 531) {
        const th = kit.top(toeX, z);
        if (!kit.isWater(toeX, z) && th >= WATER_Y + 1) {
          const bed = Math.max(1, Math.min(kit.bed(toeX, z), WATER_Y - 2));
          kit.box(toeX, bed, z, toeX, Math.min(th, WATER_Y + 2), z, COBBLE_WALL);
          if (th > WATER_Y + 2) kit.box(toeX, WATER_Y + 3, z, toeX, th, z, DUST_SANDSTONE);
        }
      }

      // Dressed Nordic granite coping parapet along the dry rim (skip bunkers & penstock chutes!)
      const blocked = side === 'w'
        ? (isWestBunker(rimX, z) || isWestPenstock(z))
        : (isEastBunker(rimX, z) || isEastPenstock(z));
      const h = kit.top(rimX, z);
      if (!blocked && h >= 31) {
        kit.set(rimX, h + 1, z, DUST_SANDSTONE);
      }
    }
  }

  // 6.0b Snow-Blanketed South Riverbank & Smoothly Stepped Frost-Snow Embankment Shoulders (z = 818..856)
  //      Eliminates harsh brown DIRT / green MEADOW cliffs facing the icy south fjord water,
  //      and adds gently terraced BB_SAND / SAND snow shoulders tapering cleanly into the waterline!
  for (let z = 818; z <= 856; z++) {
    for (const [x0, x1, dir] of [[466, 495, 1], [536, 565, -1]]) {
      // 1. Blanket dry riverbank slopes in frost-packed snow (BB_SAND) & drifted snow (SAND) over cold granite
      for (let x = x0; x <= x1; x++) {
        if (!inBox(x, z, 1)) continue;
        // Skip inside West Powerhouse (x <= 464, z <= 821) and East Generator Hall (x >= 562, z <= 817)
        if (x <= 465 && z <= 822) continue;
        if (x >= 561 && z <= 818) continue;
        if (kit.isWater(x, z)) continue;
        const h = kit.top(x, z);
        if (h <= WATER_Y) continue;
        // Skip the engineered granite coping rim itself (z <= 823) so masonry stays crisp
        if (z <= 823 && (kit.get(x, h, z) === CONCRETE || kit.get(x, h, z) === DUST_SANDSTONE)) continue;

        const hash = Math.imul(x, 37) ^ Math.imul(z, 91);
        const topSnow = (hash & 3) === 0 ? SAND : BB_SAND;
        const subLo = Math.max(WATER_Y + 1, h - 4);
        if (subLo <= h - 2) kit.box(x, subLo, z, x, h - 2, z, STONE);
        if (h - 1 >= WATER_Y + 1) kit.set(x, h - 1, z, BB_SAND);
        kit.set(x, h, z, topSnow);
      }

      // 2. Find the dry cliff rim on z = 821..850 and drape a smooth 3-step frost-snow shoulder down to water!
      if (z < 821 || z > 850) continue;
      let bankX = null;
      for (let x = dir === 1 ? x1 : x0; dir === 1 ? x >= x0 : x <= x1; x -= dir) {
        if (!kit.isWater(x, z) && kit.top(x, z) >= WATER_Y + 3) {
          bankX = x;
          break;
        }
      }
      if (bankX === null) continue;
      const bankH = kit.top(bankX, z);
      if (bankH < WATER_Y + 4) continue;

      // Step smoothly waterward in 3 terraced snow-over-granite shoulders (strictly keeping x = 496..533 open!)
      const drop = bankH - WATER_Y;
      const shoulders = [
        Math.min(bankH - 2, WATER_Y + Math.round(drop * 0.62)),
        Math.min(bankH - 4, WATER_Y + Math.round(drop * 0.34)),
        WATER_Y + 1,
      ];
      for (let s = 0; s < shoulders.length; s++) {
        const sx = bankX + dir * (s + 1);
        if (!inBox(sx, z, 1)) continue;
        if (sx >= 496 && sx <= 533) continue; // preserve wide central fjord & south camera sightline!
        if (!kit.isWater(sx, z) && kit.top(sx, z) >= shoulders[s]) continue;
        const targetY = Math.max(WATER_Y + 1, shoulders[s]);
        const bed = Math.max(1, Math.min(kit.bed(sx, z), WATER_Y - 2));
        kit.box(sx, bed, z, sx, Math.max(bed, targetY - 2), z, s === 2 ? MC_CLAY : STONE);
        if (targetY - 1 > bed) kit.set(sx, targetY - 1, z, BB_SAND);
        kit.set(sx, targetY, z, s === 2 ? SAND : BB_SAND);
      }
    }
  }
}

function buildPenstocksAndIce(kit) {
  buildSouthRiverbankEmbankment(kit);

  // 6a. Four massive angled steel cliffside penstock conduits:
  //     Horizontal surge-header uses exact 5-cell '+' cross matching the r = 0.75 smooth cylindrical tube
  //     (zero protruding square corner cubes!), transitioning into the 45° plunge chute & tailrace outfall!
  for (const p of HYDRO_LAYOUT.penstocks) {
    const dir = Math.sign(p.bx - p.ax); // +1 west->east, -1 east->west
    const len = Math.abs(p.bx - p.ax);
    // Concrete anchor block at upper powerhouse manifold
    const ux = p.ax - dir;
    const ug = Math.min(kit.bed(ux, p.az), kit.top(ux, p.az));
    kit.box(ux, Math.max(1, ug), p.az - 1, ux, p.ay + 1, p.az + 1, CONCRETE);

    // Horizontal surge-header manifold (ax -> hx at ay) + steep 45° plunge chute (hx -> bx, ay -> by)
    const hLen = Math.abs(p.hx - p.ax);
    for (let k = 0; k <= len; k++) {
      const x = p.ax + dir * k;
      const y = k <= hLen ? p.ay : p.ay - (k - hLen);
      const yLo = y - 1, yHi = y + 1;
      const isFlange = k % 6 === 0 || k === hLen;
      if (k < hLen) {
        // Exact 5-cell cross ('+') so every outer cell is carved smoothly by the r = 0.75 steel tube!
        kit.box(x, yLo, p.az, x, yHi, p.az, METAL);
        kit.box(x, y, p.az - 1, x, y, p.az + 1, METAL);
      } else {
        kit.box(x, yLo, p.az - 1, x, yHi, p.az + 1, METAL);
        if (k === hLen) {
          // Trim upper outer elbow corners outside the bending r = 0.75 steel pipe
          kit.set(x, yHi, p.az - 1, AIR);
          kit.set(x, yHi, p.az + 1, AIR);
        }
      }
      if (isFlange && k > 0 && k < len) {
        for (let dz = -1; dz <= 1; dz++) {
          const g = Math.max(1, Math.min(kit.bed(x, p.az + dz), kit.top(x, p.az + dz)));
          const topPier = (k < hLen && dz !== 0) ? yLo - 1 : yLo - 2;
          if (topPier >= g) kit.box(x, g, p.az + dz, x, topPier, p.az + dz, CONCRETE);
          if (dz === 0 || k >= hLen) kit.set(x, yLo - 1, p.az + dz, RUST);
        }
      }
    }

    // Concrete tailrace outfall headwall anchored cleanly to bed at the water's edge
    const ox0 = Math.min(p.bx, p.bx + dir * 2);
    const ox1 = Math.max(p.bx, p.bx + dir * 2);
    for (let z = p.az - 1; z <= p.az + 1; z++) {
      for (let x = ox0; x <= ox1; x++) {
        const bed = Math.max(1, Math.min(kit.bed(x, z), 15));
        kit.box(x, bed, z, x, p.by + 1, z, CONCRETE);
      }
    }
    kit.set(p.bx + dir * 2, p.by - 1, p.az, MC_WATER); // foaming discharge mouth
    kit.feature('penstock', { ...p });
  }

  // 6b. Tapered Natural Glacial Ice Tongues, Frozen Spillway Cascades & Pack-Ice Aprons (MC_CLAY + BB_SAND + SAND)
  //     Paired with `organic-shapes.js` MC_CLAY rounding + softened `FJORD_ICE_CLIFF`:
  //     zero tall boxy standalone seracs; strictly clear of central boat lane (x = 498..525)!
  // Four gracefully tapered glacial spillway cascades tucked beneath the outer bridge arch flanks
  for (const [rootX, dirX] of [[493, 1], [530, -1]]) {
    for (const [rootZ, dirZ] of [[781, -1], [794, 1]]) {
      for (let dz = 0; dz <= 10; dz++) {
        const z = rootZ + dirZ * dz;
        const zNorm = dz / 10; // 0 at bridge arch root -> 1 at fjord apron tip
        for (let dx = 0; dx <= 3; dx++) {
          const x = rootX + dirX * dx;
          if (x >= 498 && x <= 525) continue; // central boat channel strictly open!
          // Elliptical teardrop footprint: hugs rock high at root, fans out low at waterline
          const reach = 1.6 + zNorm * 2.2;
          if (dx > reach) continue;
          const xFall = dx / Math.max(1, reach);
          const heightAboveWater = Math.round(8 * (1 - zNorm * 0.72) * (1 - xFall * 0.85));
          if (heightAboveWater <= 0 && dz > 8) continue;
          const top = Math.max(WATER_Y, WATER_Y + heightAboveWater);
          const bed = Math.max(1, Math.min(kit.bed(x, z), WATER_Y - 2));
          kit.box(x, bed, z, x, top, z, MC_CLAY);
          // Soft wind-blown frost snow drape on gentler mid/lower glacier shelves
          if (top >= WATER_Y + 2 && top <= WATER_Y + 6 && ((x + z) & 1) === 0) {
            kit.set(x, top + 1, z, BB_SAND);
          }
        }
      }
    }
  }

  // Natural low-profile shoreline pack-ice shelves hugging shallow fjord coves (north & south)
  // Strictly skips dry high ground (top > WATER_Y + 1) and central boat channel (x = 498..525)!
  const shelves = [
    [486, 756, 5, 9],
    [477, 738, 6, 10],
    [533, 754, 4, 9],
    [538, 734, 6, 10],
    [491, 830, 4.5, 10],
    [489, 848, 5, 9],
    [550, 836, 5.5, 10],
    [553, 850, 5.5, 8],
  ];
  for (const [cx, cz, rx, rz] of shelves) {
    for (let z = Math.floor(cz - rz); z <= Math.ceil(cz + rz); z++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        if (!inBox(x, z, 1)) continue;
        if (x >= 498 && x <= 525) continue; // preserve wide central boat channel & camera sightline!
        if (kit.top(x, z) > WATER_Y + 1) continue; // never overwrite dry banks or snow shoulders!
        const q = ((x + 0.5 - cx) / rx) ** 2 + ((z + 0.5 - cz) / rz) ** 2;
        if (q > 1) continue;
        const b = kit.bed(x, z);
        kit.box(x, Math.max(b + 1, WATER_Y - 1), z, x, WATER_Y, z, MC_CLAY);
        if (q < 0.45) kit.set(x, WATER_Y + 1, z, (x + z) % 3 === 0 ? SAND : BB_SAND);
      }
    }
  }

  // Two sleek low-profile natural glacier tongues sweeping gently down the outer south coves
  // into the fjord waterline (replaces old tall boxy serac pillars — zero camera obstruction!)
  const tongues = [
    { x0: 484, x1: 493, z0: 836, z1: 846, dirX: 1 },   // West south cove glacier tongue
    { x0: 547, x1: 558, z0: 832, z1: 844, dirX: -1 },  // East south cove glacier tongue
  ];
  for (const t of tongues) {
    const midZ = (t.z0 + t.z1) * 0.5;
    const halfZ = (t.z1 - t.z0) * 0.5;
    for (let z = t.z0; z <= t.z1; z++) {
      const zFrac = Math.abs(z - midZ) / halfZ; // 0 center -> 1 edge
      if (zFrac > 1) continue;
      for (let x = t.x0; x <= t.x1; x++) {
        if (x >= 497 && x <= 526) continue;
        const xFrac = t.dirX === 1
          ? (x - t.x0) / (t.x1 - t.x0)   // 0 bank -> 1 water tip
          : (t.x1 - x) / (t.x1 - t.x0);
        const mask = xFrac * 0.8 + zFrac * zFrac * 0.9;
        if (mask > 1.05) continue;
        const base = kit.isWater(x, z) ? WATER_Y : kit.top(x, z);
        // Gentle 1-2 m glacier ridge tapering seamlessly into water (never a tall boxy pillar!)
        const iceTop = Math.max(WATER_Y, Math.min(WATER_Y + 5, Math.round(WATER_Y + 4.5 * (1 - xFrac) * (1 - zFrac * 0.75))));
        if (iceTop < base - 1) continue;
        const bed = Math.max(1, Math.min(kit.bed(x, z), WATER_Y - 2));
        kit.box(x, bed, z, x, iceTop, z, MC_CLAY);
        if (xFrac < 0.45 && iceTop >= WATER_Y + 2) {
          kit.set(x, iceTop + 1, z, BB_SAND);
        }
      }
    }
  }
}

// ------------------------------------ 7. Switchyards, Gantry, Bunkers & Props

function buildSwitchyardsAndDefenses(kit) {
  // 7a. Official Landmark `glacier-hydro-gantry`: towering yellow spillway portal crane at (547, 774)!
  const G = HYDRO_LAYOUT.gantryCrane;
  const craneInfo = cranePortal(kit, Math.floor(G.x), Math.floor(G.z), {
    id: G.id, span: G.span, portalH: 8, cabH: 4, boomLen: G.boomLen,
    boomDir: G.boomDir, floorY: G.baseY, bodyMat: BUS_YELLOW,
  });
  // Extend crane apex mast by 3 m with warning beacon so top hits y = 54 (layout.js rise: 20!)
  const mastX = Math.floor(craneInfo.mast[0]), mastZ = Math.floor(craneInfo.mast[2]);
  kit.box(mastX, craneInfo.apexY + 1, mastZ, mastX, craneInfo.apexY + 2, mastZ, METAL);
  kit.set(mastX, craneInfo.apexY + 3, mastZ, MC_GLOWSTONE);
  kit.recordLight({ x: mastX, y: craneInfo.apexY + 3, z: mastZ, kind: 'beacon', color: 'warm' });

  // 7b. West & East High-Voltage Transformer Switchyards (north of road, clear of all 12 spawns!)
  // West Switchyard pad (x = 440..460, z = 756..776, floorY = 33)
  kit.foundation(440, 756, 460, 776, 33, CONCRETE, COBBLE_WALL, 12);
  transformerRack(kit, 450, 761, { alongX: true, bays: 3, floorY: 33 });
  transformerRack(kit, 450, 770, { alongX: true, bays: 3, floorY: 33 });
  // Low protective concrete jersey barriers along switchyard road edge
  concreteBarrier(kit, 444, 780, { alongX: true, length: 4, height: 2 });
  concreteBarrier(kit, 456, 780, { alongX: true, length: 4, height: 2 });

  // East Switchyard pad (x = 564..584, z = 756..776, floorY = 33)
  kit.foundation(564, 756, 584, 776, 33, CONCRETE, COBBLE_WALL, 12);
  transformerRack(kit, 574, 761, { alongX: true, bays: 3, floorY: 33 });
  transformerRack(kit, 574, 770, { alongX: true, bays: 3, floorY: 33 });
  concreteBarrier(kit, 568, 780, { alongX: true, length: 4, height: 2 });
  concreteBarrier(kit, 580, 780, { alongX: true, length: 4, height: 2 });

  // 7c. Four Tapered Steel Lattice High-Voltage Busbar Pylons + Overhead Catenary Cables!
  for (const py of HYDRO_LAYOUT.pylons) {
    cablePylon(kit, py.cx, py.cz, py.height, { axis: py.axis, floorY: py.floorY });
  }
  // Voxel skeleton (straight horizontal METAL bridge across y = 48 -> full support >= 38, 0 pins!)
  for (const c of HYDRO_LAYOUT.cables) {
    kit.box(Math.floor(c.a[0]), Math.floor(c.a[1]), Math.floor(c.a[2]), Math.floor(c.b[0]), Math.floor(c.b[1]), Math.floor(c.b[2]), METAL);
  }

  // 7d. Twin Gorge Rim Armored Guard Bunkers (flanking jeep pads with 3 m clearance!)
  const BW = HYDRO_LAYOUT.bunkers.west;
  const BE = HYDRO_LAYOUT.bunkers.east;
  concreteBunker(kit, BW.minX, BW.minZ, BW.maxX, BW.maxZ, {
    id: 'glacier-hydro-bunker-west', flag: 'E',
    slits: ['n', 'e', 's'], door: 'w', height: 4, floorY: BW.floorY,
  });
  concreteBunker(kit, BE.minX, BE.minZ, BE.maxX, BE.maxZ, {
    id: 'glacier-hydro-bunker-east', flag: 'E',
    slits: ['n', 'w', 's'], door: 'e', height: 4, floorY: BE.floorY,
  });

  // 7e. Industrial Yard Props, Tactical Road Approaches & Smoking Wreck
  // Heating oil tank west of West Powerhouse (on grounded concrete pad -> 0 pins!)
  kit.foundation(437, 804, 441, 812, 31, CONCRETE, CONCRETE);
  fuelTankHoriz(kit, 439, 808, { alongX: false, length: 8, r: 1.5, floorY: 31, mat: PALE });
  // Shipping containers in north service yards (well clear of spawns & water)
  shippingContainer(kit, 456, 744, { alongX: true, length: 7, colour: YELLOW_SIDING, stack: 1 });
  shippingContainer(kit, 560, 745, { alongX: true, length: 8, colour: TEAL_SIDING, openEnds: true, stack: 1 });
  // Parked arctic snowplow utility truck on grounded concrete service pad (clear of spawns -> 0 pins!)
  kit.foundation(553, 750, 564, 756, 30, CONCRETE, CONCRETE);
  arcticTruck(kit, 558, 753, { alongX: true, snowplow: true, colour: BUS_YELLOW, floorY: 30 });
  // Smoking wrecked patrol truck on the west south bluff (ConquestAmbience smoke anchor!)
  wreckTruck(kit, 472, 825, { alongX: true, smoking: true, id: 'hydro-wreck-truck' });

  // Tactical sandbag nests, supply crates, concrete barriers & hedgehogs guarding both approaches
  sandbagNest(kit, 463, 795, { facing: '+x', floorY: SHOULDER_Y });
  sandbagNest(kit, 560, 795, { facing: '-x', floorY: SHOULDER_Y });
  sandbagLine(kit, [[437, 780], [437, 773]], { height: 2, snowCap: true });
  sandbagLine(kit, [[587, 780], [587, 773]], { height: 2, snowCap: true });
  concreteBarrier(kit, 440, 794, { alongX: true, length: 4, height: 2 });
  concreteBarrier(kit, 584, 794, { alongX: true, length: 4, height: 2 });
  concreteBarrier(kit, 438, 797, { alongX: false, length: 3, height: 2 });
  concreteBarrier(kit, 586, 797, { alongX: false, length: 3, height: 2 });
  supplyCrates(kit, 466, 798, { w: 2, d: 2, h: 2, floorY: SHOULDER_Y, tarp: true });
  supplyCrates(kit, 558, 798, { w: 2, d: 2, h: 2, floorY: SHOULDER_Y, tarp: true });

  // 7f. Framing Nordic Spruce & Granite Boulders in the 4 outer site corners (strictly inside BOX!)
  //     Keep pine height <= 13 so foliage crown half <= 2 (Manhattan dist <= 4 === foliage.span -> 0 pins!).
  const rng = seededRandom(0x48594452);
  const pineSpots = [
    [437, 724, 12], [444, 728, 13], [452, 722, 11], [439, 736, 13], [462, 725, 11],
    [572, 723, 12], [581, 727, 13], [587, 722, 11], [585, 736, 13], [564, 726, 12],
    [438, 832, 13], [446, 840, 13], [437, 848, 12], [454, 850, 12], [442, 855, 11],
    [578, 830, 13], [586, 838, 13], [576, 846, 12], [585, 852, 12], [568, 854, 11],
  ];
  for (const [px, pz, h] of pineSpots) {
    if (!inBox(px, pz, 4)) continue;
    nordicPine(kit, px, pz, h, rng, { snowCap: true });
  }
  const boulderSpots = [
    [449, 736, 1.8], [463, 736, 1.5], [568, 737, 1.8], [583, 742, 1.6],
    [452, 834, 1.9], [462, 830, 1.6], [567, 828, 1.8], [580, 825, 1.7],
  ];
  for (const [bx, bz, r] of boulderSpots) {
    if (!inBox(bx, bz, 3)) continue;
    graniteBoulder(kit, bx, bz, rng, { radius: r, snow: false });
  }
}

// ------------------------------------------------------------ site entry point

/** Build Flag E: Glacier Hydro strictly inside `SITE_BOXES.hydro`. */
export function buildHydro(kit) {
  buildHydroBridge(kit);
  buildIntakeGatehouse(kit);
  buildWestPowerhouse(kit);
  buildEastGeneratorHall(kit);
  buildPenstocksAndIce(kit);
  buildSwitchyardsAndDefenses(kit);
}
