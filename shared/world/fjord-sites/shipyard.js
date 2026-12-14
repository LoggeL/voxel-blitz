// Flag A: Nordhavn Shipyard (286, 248, targetY = 26) — deepwater Nordic naval
// drydock, customs waterfront, towering red-steel portal gantry crane, covered
// drydock slipway & boathouse, harbor master watchtower, coastal pillbox, fuel
// farm, painted shipping container terminal, arctic snowplow, wooden finger
// piers, and smoking wrecked patrol barge.
//
// Strictly stays inside SITE_BOXES.shipyard (x: 218..366, z: 168..316), leaving
// all roads (hq-west-a, warden-a, a-c, north-loop), all 12 flag spawns, supply
// cache (289.5, 252.5), flag-A-jeep pad (268.5, 232.5), and alpha-boat-north
// mooring (318.5, 272) + SE harbor exit lane completely unobstructed.
//
// Generator code: import block IDs ONLY from `../blocks.js` (never worlddata.js
// or templates.js).

import {
  AIR, ACCENT, ASPHALT, BB_SAND, BRICK, BUS_YELLOW, COBBLE_WALL, CONCRETE,
  CORRUGATED_STEEL, DUST_CRATE, DUST_PLASTER, DUST_SANDSTONE, DUST_WOOD, GLASS, GRAVEL,
  MC_GLOWSTONE, MC_WATER, METAL, MOLTEN, PALE, PLANK, ROOF, ROOFLIGHT, RUST,
  SCORCHED_EARTH, SOOT_BRICK, STONE, TEAL_SIDING, TERRACOTTA_ROOF, TIMBER, TRUCK_RED,
  WHITE_PLASTER, YELLOW_SIDING,
} from '../blocks.js';
import { SITE_BOXES } from './layout.js';
import {
  FJORD_PALETTE, concreteBunker, nordicBuilding, pier, quayWall, seededRandom,
  snowDrift, steepGableRoof, trussScaffold,
} from './kit.js';
import {
  alpineBirch, arcticTruck, concreteBarrier, fuelTankHoriz,
  furnishBunk, furnishConsole, furnishCrateShelf, furnishFurnaceHearth, furnishTable,
  furnishWorkbench, graniteBoulder, mooringBollard, nordicPine, paintedRing,
  sandbagLine, sandbagNest, shippingContainer, stoneWall, supplyCrates, timberFence,
  timberStack, transformerRack, wreckBoat,
} from './props.js';

export const SHIPYARD_BOX = SITE_BOXES.shipyard;

/**
 * Authoritative frozen layout coordinates for Nordhavn Shipyard.
 * Read by `shapes/shipyard.js` and `public/js/engine/mesh-pieces/sites/fjord-shipyard.js`
 * so voxels, 0.25 m shapes, lattice parts, and smooth mesh pieces stay 1:1 aligned.
 */
export const SHIPYARD_LAYOUT = Object.freeze({
  box: SHIPYARD_BOX,
  targetY: 26,
  waterY: 22,

  // Deepwater harbor quays & finger piers
  westQuay:   Object.freeze({ minX: 311, minZ: 247, maxX: 313, maxZ: 295, deckY: 26 }),
  northQuay:  Object.freeze({ minX: 314, minZ: 245, maxX: 360, maxZ: 247, deckY: 26 }),
  pierWest:   Object.freeze({ minX: 334, minZ: 248, maxX: 338, maxZ: 261, deckY: 25 }),
  pierEast:   Object.freeze({ minX: 350, minZ: 248, maxX: 354, maxZ: 261, deckY: 25 }),
  southJetty: Object.freeze({ minX: 314, minZ: 291, maxX: 322, maxZ: 294, deckY: 25 }),

  // Hero Landmark #1: Towering Red-Steel Portal Dockyard Gantry Crane (309.5, 264.5)
  crane: Object.freeze({
    id: 'nordhavn-gantry-crane',
    cx: 309, cz: 264,
    legX0: 306, legX1: 312,
    legZ0: 261, legZ1: 267,
    railZ0: 256, railZ1: 273,
    baseY: 26, deckY: 36, cabTop: 41, apexY: 53,
    tipX: 318, tipY: 53, hookY: 51,
  }),

  // Hero Landmark #2: Main Assembly & Marine Engineering Hall (covers 262.5, 268.5)
  assemblyHall: Object.freeze({
    id: 'nordhavn-drydock-hall',
    minX: 256, minZ: 268, maxX: 270, maxZ: 281,
    floorY: 26, floors: 2, storeyH: 5, eave: 36, ridge: 43,
  }),

  // Covered Deepwater Drydock Slipway & Boathouse (water-side entry at x=311..314)
  boathouse: Object.freeze({
    id: 'nordhavn-boathouse',
    minX: 286, minZ: 274, maxX: 311, maxZ: 290,
    floorY: 26, eave: 35, ridge: 44,
    truss: Object.freeze({ minX: 295, maxX: 298, minZ: 275, maxZ: 289, y0: 33, y1: 34 }),
    slipway: Object.freeze({ minX: 290, maxX: 313, minZ: 279, maxZ: 285 }),
  }),

  // Northern Waterfront Civic & Marine Row
  warehouse: Object.freeze({
    id: 'nordhavn-marine-warehouse',
    minX: 258, minZ: 207, maxX: 276, maxZ: 218,
    floorY: 27, floors: 2, storeyH: 4, eave: 35, ridge: 42,
  }),
  customs: Object.freeze({
    id: 'nordhavn-customs-house',
    minX: 282, minZ: 206, maxX: 298, maxZ: 218,
    floorY: 26, floors: 2, storeyH: 4, eave: 34, ridge: 42,
  }),
  pilotsLodge: Object.freeze({
    id: 'nordhavn-pilots-lodge',
    minX: 303, minZ: 208, maxX: 315, maxZ: 217,
    floorY: 27, floors: 2, storeyH: 4, eave: 35, ridge: 42,
  }),

  // Harbor Master Watchtower overlooking the harbor inlet & fjord mouth
  watchtower: Object.freeze({
    id: 'nordhavn-watchtower',
    minX: 326, minZ: 236, maxX: 334, maxZ: 244,
    floorY: 27, lookoutY: 39, eave: 43, peakY: 48, mastTopY: 53,
  }),

  // Coastal Defense Bunker overlooking harbor mouth & eastern approach
  bunker: Object.freeze({
    id: 'nordhavn-coastal-bunker',
    minX: 342, minZ: 234, maxX: 352, maxZ: 242,
    floorY: 33, height: 4,
  }),

  // West Yard Fuel Farm & Pump House
  pumpHouse: Object.freeze({
    id: 'nordhavn-pump-house',
    minX: 241, minZ: 242, maxX: 250, maxZ: 250,
    floorY: 26, floors: 1, storeyH: 4, eave: 30, ridge: 36,
  }),
  fuelBerm: Object.freeze({ minX: 241, minZ: 229, maxX: 251, maxZ: 238, floorY: 27 }),

  // Smoking Wrecked Patrol Barge on the southern harbor shoreline shelf
  wreckBarge: Object.freeze({
    id: 'nordhavn-wreck-barge',
    x: 326, z: 298, floorY: 23,
  }),

  // Harbor steel lamp posts (post lanterns shaped via cagedLamp + recorded for ambient lights)
  lampPosts: Object.freeze([
    Object.freeze({ x: 280, z: 220, deckY: 26, height: 5, kind: 'harbor-lamp', color: 0xffd28a }),
    Object.freeze({ x: 300, z: 220, deckY: 26, height: 5, kind: 'harbor-lamp', color: 0xffd28a }),
    Object.freeze({ x: 278, z: 245, deckY: 26, height: 5, kind: 'harbor-lamp', color: 0xffd28a }),
    Object.freeze({ x: 305, z: 256, deckY: 26, height: 5, kind: 'quay-flood',  color: 0xffe2a8 }),
    Object.freeze({ x: 305, z: 272, deckY: 26, height: 5, kind: 'quay-flood',  color: 0xffe2a8 }),
    Object.freeze({ x: 322, z: 245, deckY: 26, height: 5, kind: 'quay-flood',  color: 0xffe2a8 }),
    Object.freeze({ x: 344, z: 245, deckY: 26, height: 5, kind: 'quay-flood',  color: 0xffe2a8 }),
    Object.freeze({ x: 336, z: 261, deckY: 25, height: 4, kind: 'pier-beacon', color: 0xffb35c }),
    Object.freeze({ x: 352, z: 261, deckY: 25, height: 4, kind: 'pier-beacon', color: 0xffb35c }),
    Object.freeze({ x: 322, z: 292, deckY: 25, height: 4, kind: 'pier-beacon', color: 0xffb35c }),
  ]),
});

// ------------------------------------------------------------ internal helpers

/**
 * Build a zero-jump walkable interior staircase with a 1 m open approach pad in front
 * of step 0 and a flush solid landing immediately after the top step (shaped by flight()).
 */
function addWalkableStairs(kit, b, { corner = 'nw', material = PLANK } = {}) {
  const east = corner.endsWith('e');
  const south = corner.startsWith('s');
  const run = b.storeyH - 1;
  const sz0 = south ? b.maxZ - 2 : b.minZ + 1;
  const sz1 = sz0 + 1;
  const fy = b.floorY + b.storeyH;
  const xStart = east ? b.maxX - 1 - run : b.minX + 2;
  const rise = east ? '-x' : '+x';
  // Clear headroom ONLY over the steps (keep both approach pad & upper landing solid!)
  kit.clear(xStart, fy, sz0, xStart + run - 1, fy, sz1);
  for (let s = 0; s < run; s++) {
    const sx = east ? xStart + run - 1 - s : xStart + s;
    kit.box(sx, b.floorY + 1, sz0, sx, b.floorY + 1 + s, sz1, material);
  }
  b.stairs.push({ x0: xStart, y0: b.floorY + 1, z0: sz0, x1: xStart + run - 1, y1: b.floorY + run, z1: sz1, rise, material });
}

/**
 * Convert the hidden top wall-plate ring placed by `steepGableRoof` at `eaveY`
 * from raw roofing material to the building's wall/gable material (leaving
 * outer overhanging eaves & structural timber rafters untouched so `roofPitch`
 * and `roofSkins` stay 100% unbroken while removing exposed unshaped roof edges).
 */
function cleanEaveTieCourse(kit, ax, az, bx, bz, eaveY, roofMat, wallMat, { gableOnly = false, axis = 'x' } = {}) {
  const replaceIfRoof = (x, z) => {
    if (kit.get(x, eaveY, z) === roofMat) kit.set(x, eaveY, z, wallMat);
  };
  if (axis === 'x') {
    for (let z = az + 1; z <= bz - 1; z++) { replaceIfRoof(ax, z); replaceIfRoof(bx, z); }
    if (!gableOnly) {
      for (let x = ax; x <= bx; x++) { replaceIfRoof(x, az); replaceIfRoof(x, bz); }
    }
  } else {
    for (let x = ax + 1; x <= bx - 1; x++) { replaceIfRoof(x, az); replaceIfRoof(x, bz); }
    if (!gableOnly) {
      for (let z = az; z <= bz; z++) { replaceIfRoof(ax, z); replaceIfRoof(bx, z); }
    }
  }
}

/**
 * Exact 6-connected 2:1 diagonal voxel envelope matching a 0.5x0.5 m steel beam
 * centerline from (x0, y0, z) to (x0 + dx*steps, y0 + 2*steps, z): every voxel is
 * face-connected (0 pins) and carved 100% by writeParts() (0 hanging cubes!).
 */
function boom2to1(kit, x0, y0, z, dx, steps, mat) {
  for (let k = 0; k < steps; k++) {
    const cx = x0 + dx * k;
    const nx = x0 + dx * (k + 1);
    const cy = y0 + k * 2;
    kit.set(cx, cy, z, mat);
    kit.set(cx, cy + 1, z, mat);
    kit.set(nx, cy + 1, z, mat);
  }
  kit.set(x0 + dx * steps, y0 + steps * 2, z, mat);
}

/**
 * Exact symmetric 6-connected 45-deg diagonal voxel envelope matching a 0.5x0.5 m
 * steel brace in the XY plane (dz=0) or YZ plane (dx=0): every voxel is carved 100%
 * by writeParts() and contains the full bar cross-section (0 hanging cubes, 0 G1 drift!).
 */
function brace45(kit, x0, y0, z0, dx, dy, dz, steps, mat) {
  for (let k = 0; k < steps; k++) {
    const cx = x0 + dx * k, cy = y0 + dy * k, cz = z0 + dz * k;
    kit.set(cx, cy, cz, mat);
    kit.set(cx + dx, cy, cz + dz, mat);
    kit.set(cx, cy + dy, cz, mat);
    kit.set(cx + dx, cy + dy, cz + dz, mat);
  }
}

/** Paint concrete yard slabs strictly on dry, flat, non-road apron cells. */
function paveApron(kit) {
  const { targetY } = SHIPYARD_LAYOUT;
  // Main harbor quay apron (east of warden-a, south of flag spawns)
  for (let z = 244; z <= 294; z++) {
    for (let x = 286; x <= 310; x++) {
      if (kit.isWater(x, z) || kit.isRoad(x, z, 1)) continue;
      const top = kit.top(x, z);
      if (top < targetY - 1 || top > targetY + 1) continue;
      const isStripe = x === 309 && (z % 4 < 2);
      kit.set(x, top, z, isStripe ? PALE : CONCRETE);
    }
  }
  // North waterfront promenade in front of Warehouse, Customs House & Pilots' Lodge
  for (let z = 218; z <= 222; z++) {
    for (let x = 256; x <= 316; x++) {
      if (kit.isWater(x, z) || kit.isRoad(x, z, 1)) continue;
      if (kit.top(x, z) !== targetY) continue;
      kit.set(x, targetY, z, z === 222 && (x % 3 !== 0) ? PALE : CONCRETE);
    }
  }
  // North quay service apron between a-c road, Watchtower & North Quay
  for (let z = 238; z <= 245; z++) {
    for (let x = 314; x <= 340; x++) {
      if (kit.isWater(x, z) || kit.isRoad(x, z, 1)) continue;
      const top = kit.top(x, z);
      if (top >= targetY - 1 && top <= targetY + 1) kit.set(x, top, z, CONCRETE);
    }
  }
  // Concrete motor-pool pad around flag-A-jeep (268.5, 232.5) at ground y=26 only
  for (let z = 229; z <= 236; z++) {
    for (let x = 265; x <= 272; x++) {
      if (kit.top(x, z) === targetY) kit.set(x, targetY, z, ASPHALT);
    }
  }
  paintedRing(kit, 268.5, 232.5, 3.6, 4.3, targetY, PALE);
}

/** Heavy granite & naval-concrete quays, boarding steps, bollards, finger piers & ice shelves. */
function buildQuaysAndPiers(kit) {
  const { westQuay, northQuay, pierWest, pierEast, southJetty } = SHIPYARD_LAYOUT;

  // 1. West Deepwater Quay Wall (x=311..313, z=247..295) — stays clear of spawns at x<=310
  quayWall(kit, westQuay.minX, westQuay.minZ, westQuay.maxX, westQuay.maxZ, westQuay.deckY, {
    waterEdge: '+x',
    wallMat: CONCRETE,
    wetMat: STONE,
    copingMat: PALE,
    deckMat: CONCRETE,
    fenderEvery: 5,
    bollardEvery: 0,
  });

  // Recessed concrete boat-boarding landing steps beside alpha-boat-north (318.5, 272)
  // Stays strictly on dry quay x=312..313, z=270..274 (never touches boat pad x>=314)
  kit.clear(312, 26, 270, 313, 28, 274);
  kit.box(312, 25, 270, 312, 25, 274, CONCRETE);
  kit.box(313, 24, 270, 313, 24, 274, PALE);
  kit.clear(313, 25, 270, 313, 26, 274);

  // Mooring bollards along West Quay edge (clear of crane legs, boarding stairs & drydock mouth)
  for (const bz of [249, 255, 263, 276, 289, 294]) {
    mooringBollard(kit, 313, bz, westQuay.deckY);
  }

  // 2. North Deepwater Quay Wall (x=314..360, z=245..247)
  quayWall(kit, northQuay.minX, northQuay.minZ, northQuay.maxX, northQuay.maxZ, northQuay.deckY, {
    waterEdge: '+z',
    wallMat: CONCRETE,
    wetMat: STONE,
    copingMat: PALE,
    deckMat: CONCRETE,
    fenderEvery: 5,
    bollardEvery: 0,
  });
  for (const bx of [318, 325, 331, 341, 347, 357]) {
    mooringBollard(kit, bx, 247, northQuay.deckY);
  }

  // 3. Two Wooden Finger Piers extending south from North Quay (clear of SE boat lane!)
  pier(kit, pierWest.minX, pierWest.minZ, pierWest.maxX, pierWest.maxZ, pierWest.deckY, {
    axis: 'z', deckMat: PLANK, pileMat: TIMBER, stringerMat: METAL, pileEvery: 4, bollards: true,
  });
  // Clean 1-step spruce ramp joining pierWest (y=25) flush to North Quay (y=26)
  kit.box(pierWest.minX + 1, 25, pierWest.minZ, pierWest.maxX - 1, 25, pierWest.minZ, PLANK);
  kit.box(pierWest.minX + 1, 26, northQuay.maxZ, pierWest.maxX - 1, 26, northQuay.maxZ, PLANK);

  pier(kit, pierEast.minX, pierEast.minZ, pierEast.maxX, pierEast.maxZ, pierEast.deckY, {
    axis: 'z', deckMat: PLANK, pileMat: TIMBER, stringerMat: METAL, pileEvery: 4, bollards: true,
  });
  kit.box(pierEast.minX + 1, 26, northQuay.maxZ, pierEast.maxX - 1, 26, northQuay.maxZ, PLANK);
  // Cargo crates & timber coil on East Finger Pier
  supplyCrates(kit, 351, 252, { w: 2, d: 2, h: 1, floorY: 25, mat: DUST_CRATE, tarp: false });
  supplyCrates(kit, 335, 254, { w: 2, d: 2, h: 1, floorY: 25, mat: DUST_CRATE, tarp: true });

  // 4. South Slipway Breakwater Finger Jetty (x=314..322, z=291..294) — clear of boat pad & SE exit
  pier(kit, southJetty.minX, southJetty.minZ, southJetty.maxX, southJetty.maxZ, southJetty.deckY, {
    axis: 'x', deckMat: PLANK, pileMat: TIMBER, stringerMat: METAL, pileEvery: 4, bollards: true,
  });
  kit.box(westQuay.maxX, 26, southJetty.minZ + 1, westQuay.maxX, 26, southJetty.maxZ - 1, PLANK);

  // 5. Grounded shoreline glacial-ice shelves tucked in far NE corner & southern shore (never in boat lane!)
  for (let z = 248; z <= 253; z++) {
    for (let x = 357; x <= 360; x++) {
      if ((x - 360) ** 2 + (z - 248) ** 2 > 18) continue;
      kit.box(x, 22, z, x, 22, z, FJORD_PALETTE.ice);
      if (x >= 359 && z <= 250) kit.set(x, 23, z, BB_SAND);
    }
  }
  for (let x = 333; x <= 337; x++) {
    const g = Math.min(kit.bed(x, 296), kit.top(x, 296));
    kit.box(x, Math.max(1, g), 296, x, 22, 296, FJORD_PALETTE.ice);
    if (x >= 334 && x <= 336) kit.set(x, 23, 296, BB_SAND);
  }
}

/**
 * Hero Landmark #1: Towering Red-Steel Portal Dockyard Gantry Crane (309.5, 264.5).
 * Straddles embedded twin quay rails (vehicles drive straight beneath!), with glazed
 * red-steel operator cab, concrete counterweight, soaring A-frame mast (y=53/54),
 * cantilevered lattice jib boom & tension cables overhanging the deepwater harbor.
 * Every steel element uses heavy METAL / TRUCK_RED / RUST (span=10) -> 0 structural pins.
 */
function buildGantryCrane(kit) {
  const c = SHIPYARD_LAYOUT.crane;
  const { legX0, legX1, legZ0, legZ1, baseY, deckY, cabTop, apexY, tipX, tipY, hookY } = c;

  // Embedded twin steel crane rails flush in concrete quay apron (z=256..273)
  kit.box(legX0, baseY, c.railZ0, legX0, baseY, c.railZ1, METAL);
  kit.box(legX1, baseY, c.railZ0, legX1, baseY, c.railZ1, METAL);
  for (let z = c.railZ0; z <= c.railZ1; z += 3) {
    kit.set(legX0 - 1, baseY, z, PALE);
    kit.set(legX1 + 1, baseY, z, PALE);
  }

  // 4 Portal Straddle Legs: solid METAL wheel bogies (y=27..28), TRUCK_RED portal columns (y=29..36)
  for (const [lx, lz] of [[legX0, legZ0], [legX1, legZ0], [legX0, legZ1], [legX1, legZ1]]) {
    const g = Math.min(kit.bed(lx, lz), kit.top(lx, lz));
    kit.box(lx, Math.max(1, g), lz, lx, baseY, lz, CONCRETE);
    kit.box(lx, baseY + 1, lz, lx, baseY + 2, lz, METAL); // wheel bogie trucks (stay full blocks!)
    kit.box(lx, baseY + 3, lz, lx, deckY, lz, TRUCK_RED);
  }

  // Portal ring girders (y=35..36) & 6-connected diagonal knee braces (y=33..35)
  kit.walls(legX0, legZ0, legX1, legZ1, deckY, deckY, TRUCK_RED);
  kit.box(legX0, deckY - 1, legZ0, legX1, deckY - 1, legZ0, TRUCK_RED);
  kit.box(legX0, deckY - 1, legZ1, legX1, deckY - 1, legZ1, TRUCK_RED);
  // Knee braces in the harbor-facing x-plane from each leg up to the ring beams (exact 0.5 m 45-deg envelope -> 0 hanging cubes!)
  brace45(kit, legX0, deckY - 3, legZ0, +1, +1, 0, 2, TRUCK_RED);
  brace45(kit, legX1, deckY - 3, legZ0, -1, +1, 0, 2, TRUCK_RED);
  brace45(kit, legX0, deckY - 3, legZ1, +1, +1, 0, 2, TRUCK_RED);
  brace45(kit, legX1, deckY - 3, legZ1, -1, +1, 0, 2, TRUCK_RED);

  // Machinery deck platform & side safety guardrails (y=36..37)
  kit.box(legX0 + 1, deckY, legZ0 + 1, legX1 - 1, deckY, legZ1 - 1, METAL);
  kit.box(legX0, deckY + 1, legZ0, legX0, deckY + 1, legZ1, RUST);
  kit.box(legX0, deckY + 1, legZ0, legX1, deckY + 1, legZ0, RUST);
  kit.box(legX0, deckY + 1, legZ1, legX1, deckY + 1, legZ1, RUST);

  // Glazed Red-Steel Operator Cab (x=307..311, z=262..266, y=37..41)
  const cabX0 = 307, cabX1 = 311, cabZ0 = 262, cabZ1 = 266;
  kit.walls(cabX0, cabZ0, cabX1, cabZ1, deckY + 1, cabTop - 1, TRUCK_RED);
  kit.box(cabX0, cabTop, cabZ0, cabX1, cabTop, cabZ1, METAL);
  kit.clear(cabX0 + 1, deckY + 1, cabZ0 + 1, cabX1 - 1, cabTop - 1, cabZ1 - 1);
  // Panoramic harbor-facing & side cab glazing (all resting on solid TRUCK_RED sill at y=37!)
  kit.box(cabX1, deckY + 2, cabZ0 + 1, cabX1, deckY + 3, cabZ1 - 1, GLASS);
  kit.box(cabX0 + 1, deckY + 2, cabZ0, cabX1 - 1, deckY + 3, cabZ0, GLASS);
  kit.box(cabX0 + 1, deckY + 2, cabZ1, cabX1 - 1, deckY + 3, cabZ1, GLASS);
  // Operator console & recessed cab lamp
  furnishConsole(kit, 309, deckY, 263, { alongX: false, length: 3, lit: true });
  kit.set(309, cabTop, 264, MC_GLOWSTONE);

  // Rear concrete counterweight block cantilevered west of cab (span 2 from legX0=306)
  kit.box(304, deckY + 1, 262, 306, deckY + 3, 266, CONCRETE);
  kit.box(304, deckY + 2, 262, 304, deckY + 2, 266, ACCENT); // safety stripe

  // Soaring Red-Steel A-Frame Mast Tower on east portal line (x=312, z=262 & 266 -> pure 4x4 square bays!)
  // Distance 1 from grounded legs at (312, 261) & (312, 267) -> full structural margin for boom!
  for (const mz of [262, 266]) {
    kit.box(legX1, deckY + 1, mz, legX1, apexY, mz, TRUCK_RED);
    // Rear raking backstay struts from west portal (306, 41) up to mast apex (312, 53) — exact 2:1 envelope!
    boom2to1(kit, legX0, cabTop, mz, +1, 6, TRUCK_RED);
    // Steel backstay anchor posts rising cleanly out of top of concrete counterweight (y=40..41)
    kit.box(legX0, deckY + 4, mz, legX0, cabTop, mz, TRUCK_RED);
  }
  // Horizontal mast cross-ties every 4 m (y=41, 45, 49, 53 -> exact 4x4 45-deg brace bays!)
  for (const my of [45, 49, apexY]) {
    kit.box(legX1, my, 262, legX1, my, 266, TRUCK_RED);
  }
  brace45(kit, legX1, 41, 262, 0, +1, +1, 4, TRUCK_RED);
  brace45(kit, legX1, 45, 262, 0, +1, +1, 4, TRUCK_RED);
  brace45(kit, legX1, 49, 262, 0, +1, +1, 4, TRUCK_RED);

  // Aviation warning beacon atop A-frame apex (y=54 -> exact rise 28 over y=26!)
  kit.set(legX1, apexY + 1, 264, MC_GLOWSTONE);

  // Cantilevered Twin-Chord Lattice Jib Boom reaching east over harbor water (x=312 -> 318, y=41 -> 53, exact 2:1 envelope!)
  for (const bz of [262, 266]) {
    boom2to1(kit, legX1, cabTop, bz, +1, 6, TRUCK_RED);
    // Horizontal upper tension backstay cable from mast apex (312, 53, bz) straight to boom tip (318, 53, bz)
    kit.box(legX1 + 1, apexY, bz, tipX, apexY, bz, RUST);
  }
  // Cross-ties along the jib boom
  kit.box(315, 47, 262, 315, 47, 266, TRUCK_RED);
  kit.box(tipX, tipY, 262, tipX, tipY, 266, TRUCK_RED);

  // Hanging hoist cables & steel/yellow cargo hook spreader hovering over deep harbor water
  kit.box(tipX, hookY + 1, 263, tipX, tipY - 1, 263, RUST);
  kit.box(tipX, hookY + 1, 265, tipX, tipY - 1, 265, RUST);
  kit.box(tipX, hookY, 263, tipX, hookY, 265, METAL);
  kit.box(tipX, hookY + 1, 263, tipX, hookY + 1, 265, BUS_YELLOW);

  kit.feature('landmark', {
    id: c.id, landmarkKind: 'crane',
    x: c.cx + 0.5, y: apexY + 1, z: c.cz + 0.5,
    baseY, deckY, cabTop, apexY,
    cabWindows: [
      { face: '+x', line: cabX1, u0: cabZ0 + 1, u1: cabZ1 - 1, y0: deckY + 2, y1: deckY + 3 },
      { face: '-z', line: cabZ0, u0: cabX0 + 1, u1: cabX1 - 1, y0: deckY + 2, y1: deckY + 3 },
      { face: '+z', line: cabZ1, u0: cabX0 + 1, u1: cabX1 - 1, y0: deckY + 2, y1: deckY + 3 },
    ],
    lamps: [
      { x: 309, y: cabTop, z: 264, mount: 'ceiling' },
      { x: legX1, y: apexY + 1, z: 264, mount: 'post' },
    ],
  });
}

/**
 * Covered Deepwater Drydock Slipway & Boathouse (x=286..311, z=274..290, floorY=26).
 * Features a flooded concrete drydock basin opening directly onto the harbor inlet
 * at x=311..314, a naval patrol boat resting on timber keel blocks inside, an overhead
 * steel Warren bridge-crane gantry truss, high clerestory glazing, open harbor portal,
 * walkways with repair workbenches & crates, and caged bulkhead lamps.
 */
function buildDrydockBoathouse(kit) {
  const bh = SHIPYARD_LAYOUT.boathouse;
  const { minX: x0, minZ: z0, maxX: x1, maxZ: z1, floorY: y, eave } = bh;

  // 1. Solid grounded foundation slab & clear interior volume
  kit.foundation(x0, z0, x1, z1, y, CONCRETE, CONCRETE, eave - y + 10);

  // 2. Carve the sunken concrete drydock slipway channel (x=290..313, z=279..285)
  // Stepped concrete caisson ledges descend to the flooded east entrance mouth (x=305..313)
  kit.clear(290, y, 279, 313, y + 6, 285);
  // Caisson side steps at z=279 and z=285 (y=25), inner channel z=280..284
  kit.box(290, y - 2, 278, 313, y, 278, CONCRETE);
  kit.box(290, y - 2, 286, 313, y, 286, CONCRETE);
  kit.box(290, y - 3, 279, 313, y - 1, 279, CONCRETE);
  kit.box(290, y - 3, 285, 313, y - 1, 285, CONCRETE);
  // Drydock slipway floor: dry concrete cradle west (x=290..303, y=24), flooded basin east (x=304..313, y=20 + water up to 22)
  kit.box(290, y - 5, 280, 303, y - 2, 284, CONCRETE);
  kit.box(304, y - 7, 280, 313, 20, 284, STONE);
  kit.clear(304, 21, 280, 313, y + 6, 284);
  kit.box(304, 21, 280, 313, 22, 284, MC_WATER);
  // Drydock entry stairs on west inner end (x=290..291, z=281..283) so infantry can step in/out smoothly
  kit.box(290, y - 1, 281, 290, y - 1, 283, CONCRETE);
  kit.box(289, y, 281, 289, y, 283, CONCRETE);

  // 3. Patrol boat hull up on heavy timber keel blocks undergoing hull repair (x=293..303, z=281..283)
  for (const kx of [294, 297, 300, 302]) {
    kit.box(kx, 25, 281, kx, 25, 283, TIMBER);
  }
  kit.box(293, 26, 281, 303, 26, 283, METAL);       // armored keel & lower hull
  kit.set(304, 26, 282, METAL);                     // tapered bow prow
  kit.walls(293, 281, 303, 283, 27, 27, TEAL_SIDING); // naval-blue hull gunwales
  kit.box(294, 27, 282, 302, 27, 282, PLANK);       // spruce boat deck
  kit.box(296, 28, 281, 299, 29, 283, WHITE_PLASTER); // compact armored wheelhouse
  kit.box(299, 29, 281, 299, 29, 283, GLASS);       // forward bridge window
  kit.box(296, 30, 281, 299, 30, 283, METAL);       // wheelhouse roof
  kit.set(293, 26, 282, RUST);                      // stern propeller & rudder

  // 4. Boathouse exterior walls (concrete plinth y=27..29, corrugated steel upper y=30..35, pilasters every 5m)
  kit.walls(x0, z0, x1, z1, y + 1, eave, CORRUGATED_STEEL);
  kit.walls(x0, z0, x1, z1, y + 1, y + 3, CONCRETE);
  for (let px = x0; px <= x1; px += 5) {
    kit.box(px, y + 1, z0, px, eave, z0, CONCRETE);
    kit.box(px, y + 1, z1, px, eave, z1, CONCRETE);
  }
  kit.box(x0, y + 1, z0, x0, eave, z0, DUST_SANDSTONE);
  kit.box(x1, y + 1, z0, x1, eave, z0, DUST_SANDSTONE);
  kit.box(x0, y + 1, z1, x0, eave, z1, DUST_SANDSTONE);
  kit.box(x1, y + 1, z1, x1, eave, z1, DUST_SANDSTONE);

  // High industrial clerestory GLASS windows along north & south bays (2 m tall -> shares canonical window shapes!)
  const windowRuns = [];
  for (const bx of [288, 293, 298, 303, 308]) {
    kit.box(bx, y + 5, z0, bx + 1, y + 6, z0, GLASS);
    kit.box(bx, y + 5, z1, bx + 1, y + 6, z1, GLASS);
    windowRuns.push({ face: '-z', line: z0, u0: bx, u1: bx + 1, y0: y + 5, y1: y + 6 });
    windowRuns.push({ face: '+z', line: z1, u0: bx, u1: bx + 1, y0: y + 5, y1: y + 6 });
  }
  // West gable clerestory glazing
  kit.box(x0, y + 5, 277, x0, y + 6, 278, GLASS);
  kit.box(x0, y + 5, 286, x0, y + 6, 287, GLASS);
  windowRuns.push({ face: '-x', line: x0, u0: 277, u1: 278, y0: y + 5, y1: y + 6 });
  windowRuns.push({ face: '-x', line: x0, u0: 286, u1: 287, y0: y + 5, y1: y + 6 });

  // 5. Massive Open Water-Side Boat Portal (+x wall at x1=311, z=278..286, y=27..33)
  kit.clear(x1, y + 1, 278, x1, y + 7, 286);
  // Heavy steel portal header & safety orange jamb markers
  kit.box(x1, y + 8, 277, x1, eave, 287, METAL);
  kit.box(x1, y + 1, 277, x1, y + 7, 277, ACCENT);
  kit.box(x1, y + 1, 287, x1, y + 7, 287, ACCENT);

  // Land-side doors: West cargo door (z=281..283, y=27..30) & North quay personnel door (x=292..293, y=27..29)
  const doorRecords = [];
  kit.clear(x0, y + 1, 281, x0, y + 4, 283);
  doorRecords.push({ face: '-x', line: x0, u0: 281, u1: 283, y0: y + 1, y1: y + 4 });
  kit.clear(292, y + 1, z0, 293, y + 3, z0);
  doorRecords.push({ face: '-z', line: z0, u0: 292, u1: 293, y0: y + 1, y1: y + 3 });
  kit.clear(292, y + 1, z1, 293, y + 3, z1);
  doorRecords.push({ face: '+z', line: z1, u0: 292, u1: 293, y0: y + 1, y1: y + 3 });

  // 6. Overhead Steel Warren Bridge-Crane Gantry Truss spanning the slipway (x=295..298, z=275..289, y=33..34)
  // Anchored into solid CONCRETE pilasters at z0=274 & z1=290 (span half=7 <= 10 -> 0 pins!)
  const tr = bh.truss;
  trussScaffold(kit, tr.minX, tr.minZ, tr.maxX, tr.maxZ, tr.y0, tr.y1, {
    axis: 'z', bayEvery: 4, chordMat: METAL, webMat: RUST, legs: false,
  });
  // Tie truss ends solidly into north & south walls
  kit.box(tr.minX, tr.y0, z0, tr.maxX, tr.y1, z0, METAL);
  kit.box(tr.minX, tr.y0, z1, tr.maxX, tr.y1, z1, METAL);
  // Overhead hoist trolley hanging above the boat hull
  kit.box(296, tr.y0 - 2, 281, 297, tr.y0 - 1, 283, BUS_YELLOW);
  kit.set(296, tr.y0 - 3, 282, RUST);

  // 7. 1:1 Pitched Corrugated Steel Roof (overhang=1, rafterEnds=false for crisp roofSkins!)
  const roofBuilt = steepGableRoof(kit, x0, z0, x1, z1, eave + 1, {
    axis: 'x',
    roofMat: CORRUGATED_STEEL,
    gableMat: DUST_WOOD,
    rafterMat: METAL,
    ridgeMat: RUST,
    pitch: '1:1',
    overhang: 1,
    rafterEnds: false,
    snow: false,
    trussEvery: 5,
  });
  // Clean gable-end tie wall-plate cells (leaves north/south walls intact for NORDHAVN DOCK sign!)
  cleanEaveTieCourse(kit, x0, z0, x1, z1, eave + 1, CORRUGATED_STEEL, DUST_WOOD, { gableOnly: true, axis: 'x' });

  // 8. Recessed caged bulkhead lamps along north & south walkways + interior furnishings
  const lampRecords = [];
  for (const lx of [290, 298, 306]) {
    kit.set(lx, y + 4, z0 + 1, MC_GLOWSTONE);
    lampRecords.push({ x: lx, y: y + 4, z: z0 + 1, mount: 'wall', face: '+z' });
    kit.set(lx, y + 4, z1 - 1, MC_GLOWSTONE);
    lampRecords.push({ x: lx, y: y + 4, z: z1 - 1, mount: 'wall', face: '-z' });
  }
  // Repair workbenches, crate shelves & plank stacks along both dry walkways (z=275..277 & z=287..289)
  furnishWorkbench(kit, 295, y, 275, { alongX: true, length: 5 });
  furnishCrateShelf(kit, 303, y, 275, { alongX: true, length: 4 });
  furnishWorkbench(kit, 295, y, 289, { alongX: true, length: 5 });
  furnishCrateShelf(kit, 303, y, 289, { alongX: true, length: 4 });
  supplyCrates(kit, 287, 275, { w: 2, d: 2, h: 2, floorY: y, mat: DUST_CRATE });
  supplyCrates(kit, 287, 288, { w: 2, d: 2, h: 2, floorY: y, mat: DUST_CRATE });

  // Snowdrift on south leeward flank (clear of door at x=292..293)
  snowDrift(kit, 296, z1 + 1, 309, z1 + 2, { height: 2, wallEdge: '-z' });

  kit.feature('building', {
    id: bh.id, flag: 'A', hard: true,
    minX: x0, minZ: z0, maxX: x1, maxZ: z1,
    floorY: y, eave, ridge: roofBuilt.ridgeY,
    floors: 1, storeyH: eave - y, axis: 'x',
    wall: CORRUGATED_STEEL, roofMat: CORRUGATED_STEEL, quoin: DUST_SANDSTONE, trimMat: METAL,
    roofStyle: 'gable', enterable: true, closed: false, open: false,
    doors: doorRecords,
    stairs: [],
    windows: windowRuns,
    lamps: lampRecords,
  });
  kit.feature('hard-building', { flag: 'A', id: bh.id, minX: x0, minZ: z0, maxX: x1, maxZ: z1 });
}

/**
 * Hero Landmark #2: Main Shipyard Assembly & Marine Engineering Hall (256..270, 268..281).
 * 2-storey industrial hall with raised ROOFLIGHT skylight clerestory monitor (flooding the
 * interior with arctic daylight), framed GLASS monitor & facade windows, walkable interior
 * staircase, repair benches, dispatch console, and rooftop ventilator cupola (top y=42 -> rise 16).
 */
function buildAssemblyHall(kit) {
  const h = SHIPYARD_LAYOUT.assemblyHall;
  const b = nordicBuilding(kit, h.minX, h.minZ, h.maxX, h.maxZ, {
    id: h.id,
    flag: 'A',
    hard: true,
    floors: h.floors,
    storeyH: h.storeyH,
    axis: 'x',
    doors: ['n', 'e', 'w'],
    wall: CORRUGATED_STEEL,
    plinth: CONCRETE,
    quoin: DUST_SANDSTONE,
    floorMat: CONCRETE,
    roofMat: CORRUGATED_STEEL,
    gableMat: DUST_WOOD,
    trimMat: METAL,
    roofStyle: 'monitor',
    pitchOverhang: 1,
    skylights: true,
    lights: true,
    partitions: false,
    stairs: false,
    windows: true,
    windowH: 2,
    interior: 'workshop',
    snowDrifts: false,
    floorY: h.floorY,
  });

  // Zero-jump interior staircase with 1 m west approach pad & flush solid upper landing
  addWalkableStairs(kit, b, { corner: 'sw', material: CONCRETE });
  // Add interior workshop furnishings & upper floor engineering dispatch room
  furnishWorkbench(kit, h.minX + 2, h.floorY, h.minZ + 2, { alongX: true, length: 4 });
  furnishCrateShelf(kit, h.maxX - 5, h.floorY, h.maxZ - 2, { alongX: true, length: 4 });
  const upperY = h.floorY + h.storeyH;
  furnishConsole(kit, h.minX + 5, upperY, h.minZ + 2, { alongX: true, length: 4, lit: true });
  furnishTable(kit, h.maxX - 5, upperY, h.minZ + 3, { w: 3, d: 2 });

  // Upgrade the flat monitor roof slab + boxy cupola into a sleek 1:1 pitched corrugated
  // monitor roof (y=40..43, compatible with roofPitch + mesh-pieces/roofs.js roofSkins!),
  // while keeping ROOFLIGHT skylight bays cleanly inset in the flanking lower roof aisles (y=37).
  const cz = (h.minZ + h.maxZ) >> 1; // 274
  const monW = Math.max(2, Math.floor((h.maxZ - h.minZ - 1) * 0.35)); // 4
  const mz0 = cz - Math.floor(monW / 2), mz1 = cz + Math.floor(monW / 2); // 272..276
  kit.clear(h.minX, h.eave + 4, mz0 - 1, h.maxX, h.eave + 7, mz1 + 1);
  const monRoof = steepGableRoof(kit, h.minX + 1, mz0, h.maxX - 1, mz1, h.eave + 4, {
    axis: 'x',
    roofMat: CORRUGATED_STEEL,
    gableMat: DUST_WOOD,
    rafterMat: METAL,
    ridgeMat: RUST,
    pitch: '1:1',
    overhang: 1,
    rafterEnds: false,
    snow: false,
    trussEvery: 4,
  });
  cleanEaveTieCourse(kit, h.minX + 1, mz0, h.maxX - 1, mz1, h.eave + 4, CORRUGATED_STEEL, DUST_WOOD, { axis: 'x' });
  b.ridge = monRoof.ridgeY; // 43

  // Flanking lower-aisle ROOFLIGHT skylights (y=37, purlin ribs every 4 m -> 0 pins, floods upper floor with daylight!)
  for (let x = h.minX + 2; x <= h.maxX - 2; x++) {
    if ((x - h.minX) % 4 === 0) continue;
    for (const sz of [h.minZ + 1, h.minZ + 2, h.maxZ - 2, h.maxZ - 1]) {
      if (sz < mz0 - 1 || sz > mz1 + 1) kit.set(x, h.eave + 1, sz, ROOFLIGHT);
    }
  }

  // Record monitor clerestory GLASS windows for nordicWindow shaping
  const monWinY = h.eave + 2;
  for (let x = h.minX + 2; x <= h.maxX - 2; x++) {
    if ((x - h.minX) % 3 === 0) continue;
    b.windows.push({ face: '-z', line: mz0, u0: x, u1: x, y0: monWinY, y1: monWinY });
    b.windows.push({ face: '+z', line: mz1, u0: x, u1: x, y0: monWinY, y1: monWinY });
  }
  return b;
}

/**
 * Northern Waterfront District: Customs House (mustard-ochre), Marine Chandlery Warehouse
 * (Falu-red timber), and Harbor Pilots' Lodge (chalk-white plaster + patinated copper roof).
 */
function buildNorthernWaterfront(kit) {
  const { customs, warehouse, pilotsLodge } = SHIPYARD_LAYOUT;

  // 1. Nordhavn Customs House (282..298, 206..218) — mustard-ochre plaster, dark slate gable roof
  const ch = nordicBuilding(kit, customs.minX, customs.minZ, customs.maxX, customs.maxZ, {
    id: customs.id, flag: 'A', hard: true,
    floors: customs.floors, storeyH: customs.storeyH, axis: 'x',
    doors: ['s', 'w', 'e'],
    wall: DUST_PLASTER, plinth: COBBLE_WALL, quoin: DUST_SANDSTONE,
    floorMat: PLANK, roofMat: ROOF, gableMat: DUST_PLASTER, trimMat: TIMBER,
    roofStyle: 'gable', pitchOverhang: 1, skylights: false, lights: true,
    partitions: false, stairs: false,
    windows: true, windowH: 2, interior: 'office', snowDrifts: true,
    floorY: customs.floorY,
  });
  // Zero-jump interior staircase with 1 m west approach pad & flush solid upper landing
  addWalkableStairs(kit, ch, { corner: 'nw', material: PLANK });
  // Ground-floor customs dispatch console & cargo inspection shelving
  furnishConsole(kit, customs.maxX - 5, customs.floorY, customs.minZ + 2, { alongX: true, length: 4, lit: true });
  furnishCrateShelf(kit, customs.minX + 2, customs.floorY, customs.maxZ - 2, { alongX: true, length: 3 });
  // 2nd-floor living quarters + glowing MOLTEN cast-iron hearth & brick chimney rising above roof
  const ch2 = customs.floorY + customs.storeyH;
  // Grounded central king-post A-frame truss ties every slate roof course solidly to ground (0 pins!)
  kit.box(290, customs.floorY + 1, 212, 290, ch.ridge - 1, 212, TIMBER);
  kit.box(290, customs.eave + 1, customs.minZ + 1, 290, customs.eave + 1, customs.maxZ - 1, TIMBER);
  kit.box(290, customs.eave + 4, 209, 290, customs.eave + 4, 215, TIMBER);
  kit.box(290, customs.eave + 5, 210, 290, customs.eave + 5, 214, TIMBER);
  kit.box(290, customs.eave + 6, 211, 290, customs.eave + 6, 213, TIMBER);
  // Clean hidden/gable eave tie-course ROOF cells under the overhanging 1:1 roof
  cleanEaveTieCourse(kit, customs.minX, customs.minZ, customs.maxX, customs.maxZ, customs.eave + 1, ROOF, DUST_PLASTER, { axis: 'x' });
  furnishBunk(kit, customs.maxX - 4, ch2, customs.maxZ - 2, { alongX: true });
  furnishTable(kit, customs.minX + 6, ch2, customs.minZ + 5, { w: 3, d: 2 });
  // Place hearth & chimney centered cleanly on the east gable ridge line (z=212) so every roof slope stays 100% unbroken!
  const chMidZ = (customs.minZ + customs.maxZ) >> 1;
  furnishFurnaceHearth(kit, customs.maxX - 1, ch2, chMidZ, { face: '-x', height: 3, molten: true });
  kit.box(customs.maxX - 1, ch2 + 4, chMidZ, customs.maxX - 1, ch.ridge + 2, chMidZ, BRICK);
  kit.set(customs.maxX - 1, ch.ridge + 3, chMidZ, SOOT_BRICK);

  // 2. Marine Chandlery & Timber Warehouse (258..276, 207..218) — Nordic Falu-red timber
  nordicBuilding(kit, warehouse.minX, warehouse.minZ, warehouse.maxX, warehouse.maxZ, {
    id: warehouse.id, flag: 'A', hard: false,
    floors: warehouse.floors, storeyH: warehouse.storeyH, axis: 'x',
    doors: ['s', 'e', 'w'],
    wall: DUST_WOOD, plinth: COBBLE_WALL, quoin: DUST_SANDSTONE,
    floorMat: PLANK, roofMat: ROOF, gableMat: DUST_WOOD, trimMat: TIMBER,
    roofStyle: 'gable', pitchOverhang: 1, skylights: false, lights: true,
    partitions: false, stairs: true, stairCorner: 'ne',
    windows: true, windowH: 2, interior: 'workshop', snowDrifts: true,
    floorY: warehouse.floorY,
  });
  cleanEaveTieCourse(kit, warehouse.minX, warehouse.minZ, warehouse.maxX, warehouse.maxZ, warehouse.eave + 1, ROOF, DUST_WOOD, { axis: 'x' });
  // Close the 1-cell upper-floor landing gap on Marine Warehouse stairs (x=271, y=31, z=208..209)
  kit.box(warehouse.maxX - 5, warehouse.floorY + warehouse.storeyH, warehouse.minZ + 1, warehouse.maxX - 5, warehouse.floorY + warehouse.storeyH, warehouse.minZ + 2, PLANK);
  furnishCrateShelf(kit, warehouse.minX + 2, warehouse.floorY, warehouse.minZ + 2, { alongX: true, length: 5 });
  furnishCrateShelf(kit, warehouse.minX + 2, warehouse.floorY, warehouse.maxZ - 2, { alongX: true, length: 4 });
  furnishWorkbench(kit, warehouse.maxX - 6, warehouse.floorY, warehouse.minZ + 2, { alongX: true, length: 4 });
  const wh2 = warehouse.floorY + warehouse.storeyH;
  furnishCrateShelf(kit, warehouse.minX + 2, wh2, warehouse.minZ + 2, { alongX: true, length: 4 });
  furnishTable(kit, warehouse.minX + 8, wh2, warehouse.minZ + 5, { w: 4, d: 2 });

  // 3. Harbor Pilots' Lodge / Rorbu (303..315, 206..216) — Chalk-white plaster + patinated arctic copper roof
  const pl = nordicBuilding(kit, pilotsLodge.minX, pilotsLodge.minZ, pilotsLodge.maxX, pilotsLodge.maxZ, {
    id: pilotsLodge.id, flag: 'A', hard: false,
    floors: pilotsLodge.floors, storeyH: pilotsLodge.storeyH, axis: 'z',
    doors: ['s', 'w'],
    wall: WHITE_PLASTER, plinth: COBBLE_WALL, quoin: DUST_SANDSTONE,
    floorMat: PLANK, roofMat: TERRACOTTA_ROOF, gableMat: WHITE_PLASTER, trimMat: TIMBER,
    roofStyle: 'gable', pitchOverhang: 1, skylights: false, lights: true,
    partitions: false, stairs: true, stairCorner: 'ne',
    windows: true, windowH: 2, interior: 'quarters', snowDrifts: true,
    floorY: pilotsLodge.floorY,
  });
  cleanEaveTieCourse(kit, pilotsLodge.minX, pilotsLodge.minZ, pilotsLodge.maxX, pilotsLodge.maxZ, pilotsLodge.eave + 1, TERRACOTTA_ROOF, WHITE_PLASTER, { axis: 'z' });
  // Close the 1-cell upper-floor landing gap on Pilots' Lodge stairs (x=310, y=31, z=209..210)
  kit.box(pilotsLodge.maxX - 5, pilotsLodge.floorY + pilotsLodge.storeyH, pilotsLodge.minZ + 1, pilotsLodge.maxX - 5, pilotsLodge.floorY + pilotsLodge.storeyH, pilotsLodge.minZ + 2, PLANK);
  furnishTable(kit, pilotsLodge.minX + 4, pilotsLodge.floorY, pilotsLodge.minZ + 4, { w: 3, d: 2 });
  const pl2 = pilotsLodge.floorY + pilotsLodge.storeyH;
  furnishBunk(kit, pilotsLodge.minX + 2, pl2, pilotsLodge.minZ + 2, { alongX: true });
  // Place hearth & chimney centered cleanly on the south gable ridge line (x=309) so both copper slopes stay unbroken!
  const plMidX = (pilotsLodge.minX + pilotsLodge.maxX) >> 1;
  furnishFurnaceHearth(kit, plMidX, pl2, pilotsLodge.maxZ - 1, { face: '-z', height: 3, molten: true });
  kit.box(plMidX, pl2 + 4, pilotsLodge.maxZ - 1, plMidX, pl.ridge + 1, pilotsLodge.maxZ - 1, BRICK);
  kit.set(plMidX, pl.ridge + 2, pilotsLodge.maxZ - 1, SOOT_BRICK);
}

/**
 * Harbor Master Watchtower (326..334, 236..244, floorY=27):
 * 3-storey stone & chalk-white Nordic coastal lookout tower with walkable spiral
 * interior stairs up to a 360-degree glazed watchroom (y=39..43), exterior steel
 * observation catwalk gallery, standing-seam patinated copper pyramid roof (y=44..48),
 * glowing harbor beacon (y=49), and steel marine radio mast (y=53).
 */
function buildWatchtower(kit) {
  const wt = SHIPYARD_LAYOUT.watchtower;
  const { minX: x0, minZ: z0, maxX: x1, maxZ: z1, floorY: y, lookoutY, eave, peakY, mastTopY } = wt;
  const mx = (x0 + x1) >> 1; // 330
  const mz = (z0 + z1) >> 1; // 240

  // 1. Solid granite foundation & 3-storey shaft (y=27..39)
  kit.foundation(x0, z0, x1, z1, y, CONCRETE, COBBLE_WALL, mastTopY - y + 2);
  kit.walls(x0, z0, x1, z1, y + 1, y + 4, COBBLE_WALL);
  kit.walls(x0, z0, x1, z1, y + 5, lookoutY, WHITE_PLASTER);
  // Corner granite quoins & dark timber storey belt courses
  for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
    kit.box(cx, y + 1, cz, cx, lookoutY, cz, DUST_SANDSTONE);
  }
  kit.walls(x0, z0, x1, z1, y + 4, y + 4, TIMBER);
  kit.walls(x0, z0, x1, z1, y + 8, y + 8, TIMBER);
  kit.walls(x0, z0, x1, z1, lookoutY, lookoutY, METAL);

  // 2. Intermediate floors & walkable interior staircases (3 flights climbing y=27 -> 31 -> 35 -> 39)
  // Every stairwell opens ONLY directly above its steps (leaving the landing solid & flush with top step!).
  const stairRecords = [];
  // Floor 1 -> 2 (y=27 -> 31): along north wall z=z0+1..z0+2 (237..238), climbing +x (x=328..330 -> landing 331)
  kit.box(x0 + 1, y + 4, z0 + 1, x1 - 1, y + 4, z1 - 1, PLANK);
  kit.clear(x0 + 2, y + 4, z0 + 1, x0 + 4, y + 4, z0 + 2);
  for (let s = 0; s < 3; s++) kit.box(x0 + 2 + s, y + 1, z0 + 1, x0 + 2 + s, y + 1 + s, z0 + 2, PLANK);
  stairRecords.push({ x0: x0 + 2, y0: y + 1, z0: z0 + 1, x1: x0 + 4, y1: y + 3, z1: z0 + 2, rise: '+x', material: PLANK });

  // Floor 2 -> 3 (y=31 -> 35): along east wall x=x1-2..x1-1 (332..333), climbing +z (z=239..241 -> landing 242)
  kit.box(x0 + 1, y + 8, z0 + 1, x1 - 1, y + 8, z1 - 1, PLANK);
  kit.clear(x1 - 2, y + 8, z0 + 3, x1 - 1, y + 8, z0 + 5);
  for (let s = 0; s < 3; s++) kit.box(x1 - 2, y + 5, z0 + 3 + s, x1 - 1, y + 5 + s, z0 + 3 + s, PLANK);
  stairRecords.push({ x0: x1 - 2, y0: y + 5, z0: z0 + 3, x1: x1 - 1, y1: y + 7, z1: z0 + 5, rise: '+z', material: PLANK });

  // Floor 3 -> Lookout Deck (y=35 -> 39): strictly inside the inset watchroom (z=241..242), climbing -x (331..329 -> landing 328)
  kit.box(x0 + 1, lookoutY, z0 + 1, x1 - 1, lookoutY, z1 - 1, METAL);
  kit.clear(x1 - 5, lookoutY, z1 - 3, x1 - 3, lookoutY, z1 - 2);
  for (let s = 0; s < 3; s++) kit.box(x1 - 3 - s, y + 9, z1 - 3, x1 - 3 - s, y + 9 + s, z1 - 2, PLANK);
  stairRecords.push({ x0: x1 - 5, y0: y + 9, z0: z1 - 3, x1: x1 - 3, y1: y + 11, z1: z1 - 2, rise: '-x', material: PLANK });

  // 3. Ground doorways (south facing North Quay & west facing yard) + shaft windows
  const doorRecords = [];
  kit.clear(mx - 1, y + 1, z1, mx, y + 3, z1);
  doorRecords.push({ face: '+z', line: z1, u0: mx - 1, u1: mx, y0: y + 1, y1: y + 3 });
  kit.clear(x0, y + 1, mz - 1, x0, y + 3, mz);
  doorRecords.push({ face: '-x', line: x0, u0: mz - 1, u1: mz, y0: y + 1, y1: y + 3 });

  const windowRuns = [];
  for (const wy of [y + 6, y + 10]) {
    for (const [face, line, u0, u1] of [
      ['-z', z0, mx - 1, mx + 1], ['+z', z1, mx - 1, mx + 1],
      ['-x', x0, mz - 1, mz + 1], ['+x', x1, mz - 1, mz + 1],
    ]) {
      const [ax, az] = face[1] === 'z' ? [u0, line] : [line, u0];
      const [bx, bz] = face[1] === 'z' ? [u1, line] : [line, u1];
      kit.box(ax, wy, az, bx, wy + 1, bz, GLASS);
      windowRuns.push({ face, line, u0, u1, y0: wy, y1: wy + 1 });
    }
  }

  // 4. Exterior wraparound steel observation catwalk at lookoutY (y=39) + guardrails (y=40)
  kit.walls(x0, z0, x1, z1, lookoutY + 1, lookoutY + 1, RUST);
  // Inset glazed watchroom (x=327..333, z=237..243, y=40..43) so players can walk all around outside or inside!
  const wx0 = x0 + 1, wx1 = x1 - 1, wz0 = z0 + 1, wz1 = z1 - 1;
  kit.walls(wx0, wz0, wx1, wz1, lookoutY + 1, eave, WHITE_PLASTER);
  for (const [cx, cz] of [[wx0, wz0], [wx1, wz0], [wx0, wz1], [wx1, wz1]]) {
    kit.box(cx, lookoutY + 1, cz, cx, eave, cz, DUST_SANDSTONE);
  }
  // Access door onto wraparound observation catwalk (west side)
  kit.clear(wx0, lookoutY + 1, mz, wx0, lookoutY + 3, mz);
  // 360-degree panoramic lookout glazing (y=41..42, resting on solid WHITE_PLASTER sill at y=40!)
  kit.box(wx0 + 1, lookoutY + 2, wz0, wx1 - 1, lookoutY + 3, wz0, GLASS);
  kit.box(wx0 + 1, lookoutY + 2, wz1, wx1 - 1, lookoutY + 3, wz1, GLASS);
  kit.box(wx0, lookoutY + 2, wz0 + 1, wx0, lookoutY + 3, wz0 + 2, GLASS);
  kit.box(wx0, lookoutY + 2, wz1 - 2, wx0, lookoutY + 3, wz1 - 1, GLASS);
  kit.box(wx1, lookoutY + 2, wz0 + 1, wx1, lookoutY + 3, wz1 - 1, GLASS);
  windowRuns.push(
    { face: '-z', line: wz0, u0: wx0 + 1, u1: wx1 - 1, y0: lookoutY + 2, y1: lookoutY + 3 },
    { face: '+z', line: wz1, u0: wx0 + 1, u1: wx1 - 1, y0: lookoutY + 2, y1: lookoutY + 3 },
    { face: '-x', line: wx0, u0: wz0 + 1, u1: wz0 + 2, y0: lookoutY + 2, y1: lookoutY + 3 },
    { face: '-x', line: wx0, u0: wz1 - 2, u1: wz1 - 1, y0: lookoutY + 2, y1: lookoutY + 3 },
    { face: '+x', line: wx1, u0: wz0 + 1, u1: wz1 - 1, y0: lookoutY + 2, y1: lookoutY + 3 },
  );
  // Watchroom harbor dispatch console & ceiling deck
  furnishConsole(kit, mx - 1, lookoutY, mz - 1, { alongX: true, length: 3, lit: true });
  kit.box(wx0, eave, wz0, wx1, eave, wz1, TIMBER);

  // 5. Standing-Seam Patinated Copper Pyramid Roof (y=44..48, 1:1 stepped -> compatible with roofPitch + roofSkins!)
  // Internal grounded timber rafter pyramid under each copper step keeps every course 6-connected (0 pins!)
  kit.box(wx0, eave + 1, wz0, wx1, eave + 1, wz1, TIMBER);
  for (let c = 0; c <= 4; c++) {
    const ry = eave + 1 + c;
    if (c > 0 && c < 4) {
      kit.box(x0 + c + 1, ry - 1, z0 + c + 1, x1 - c - 1, ry - 1, z1 - c - 1, TIMBER);
      kit.box(x0 + c + 1, ry, z0 + c + 1, x1 - c - 1, ry, z1 - c - 1, TIMBER);
    }
    kit.walls(x0 + c, z0 + c, x1 - c, z1 - c, ry, ry, TERRACOTTA_ROOF);
  }
  kit.set(mx, peakY - 1, mz, TIMBER);
  kit.set(mx, peakY, mz, TERRACOTTA_ROOF);
  // Glowing harbor beacon lantern & marine radio mast crowning the peak (y=49..53)
  kit.set(mx, peakY + 1, mz, MC_GLOWSTONE);
  kit.box(mx, peakY + 2, mz, mx, mastTopY - 1, mz, METAL);
  kit.set(mx, mastTopY, mz, TRUCK_RED);
  // Cross-yardarm aerial bar (span 1 each side -> 0 pins)
  kit.box(mx - 1, mastTopY - 2, mz, mx + 1, mastTopY - 2, mz, RUST);

  // 6. Recessed interior lamps on every storey + beacon lamp
  const lampRecords = [
    { x: mx, y: y + 4, z: mz, mount: 'ceiling' },
    { x: mx, y: y + 8, z: mz, mount: 'ceiling' },
    { x: mx, y: lookoutY, z: mz, mount: 'ceiling' },
    { x: mx, y: eave, z: mz, mount: 'ceiling' },
    { x: mx, y: peakY + 1, z: mz, mount: 'post' },
  ];
  for (const l of lampRecords) kit.set(l.x, l.y, l.z, MC_GLOWSTONE);

  kit.feature('building', {
    id: wt.id, flag: 'A', hard: true,
    minX: x0, minZ: z0, maxX: x1, maxZ: z1,
    floorY: y, eave, ridge: peakY,
    floors: 4, storeyH: 4, axis: 'x',
    wall: WHITE_PLASTER, roofMat: TERRACOTTA_ROOF, quoin: DUST_SANDSTONE, trimMat: TIMBER,
    roofStyle: 'pyramid', enterable: true, closed: false,
    doors: doorRecords,
    stairs: stairRecords,
    windows: windowRuns,
    lamps: lampRecords,
  });
  kit.feature('hard-building', { flag: 'A', id: wt.id, minX: x0, minZ: z0, maxX: x1, maxZ: z1 });
  kit.feature('landmark', { id: wt.id, landmarkKind: 'watchtower', x: mx + 0.5, y: mastTopY, z: mz + 0.5 });
}

/** West Yard Fuel Farm, Pump House, Transformer Substation & NE Coastal Defense Bunker. */
function buildInfrastructureAndDefenses(kit) {
  const { bunker, pumpHouse, fuelBerm } = SHIPYARD_LAYOUT;

  // 1. Coastal Defense Bunker on the NE rocky rise (342..352, 234..242, floorY=30)
  concreteBunker(kit, bunker.minX, bunker.minZ, bunker.maxX, bunker.maxZ, {
    id: bunker.id, flag: 'A', hard: true,
    slits: ['e', 's'], door: 'w', height: bunker.height,
    parapet: true, snowCap: true, lights: true, floorY: bunker.floorY,
  });

  // 2. Harbor Pump House (241..250, 242..250, floorY=26) — corrugated industrial shed
  nordicBuilding(kit, pumpHouse.minX, pumpHouse.minZ, pumpHouse.maxX, pumpHouse.maxZ, {
    id: pumpHouse.id, flag: 'A', hard: false,
    floors: pumpHouse.floors, storeyH: pumpHouse.storeyH, axis: 'x',
    doors: ['e'], wall: CONCRETE, plinth: COBBLE_WALL, quoin: DUST_SANDSTONE,
    floorMat: CONCRETE, roofMat: CORRUGATED_STEEL, gableMat: CONCRETE, trimMat: METAL,
    roofStyle: 'gable', pitchOverhang: 1, skylights: false, lights: true,
    partitions: false, stairs: false, windows: true, windowH: 1,
    interior: 'workshop', snowDrifts: true, floorY: pumpHouse.floorY,
  });
  cleanEaveTieCourse(kit, pumpHouse.minX, pumpHouse.minZ, pumpHouse.maxX, pumpHouse.maxZ, pumpHouse.eave + 1, CORRUGATED_STEEL, CONCRETE, { axis: 'x' });

  // 3. Arctic Marine Fuel Farm inside concrete containment bund (241..251, 229..238, floorY=27)
  kit.foundation(fuelBerm.minX, fuelBerm.minZ, fuelBerm.maxX, fuelBerm.maxZ, fuelBerm.floorY, CONCRETE, CONCRETE, 7);
  kit.walls(fuelBerm.minX, fuelBerm.minZ, fuelBerm.maxX, fuelBerm.maxZ, fuelBerm.floorY + 1, fuelBerm.floorY + 1, CONCRETE);
  // Access gaps in bund wall (east & south)
  kit.clear(fuelBerm.maxX, fuelBerm.floorY + 1, 232, fuelBerm.maxX, fuelBerm.floorY + 1, 234);
  kit.clear(245, fuelBerm.floorY + 1, fuelBerm.maxZ, 247, fuelBerm.floorY + 1, fuelBerm.maxZ);
  fuelTankHoriz(kit, 244, 233, { alongX: false, length: 8, r: 1.6, floorY: fuelBerm.floorY, mat: PALE });
  fuelTankHoriz(kit, 249, 233, { alongX: false, length: 8, r: 1.6, floorY: fuelBerm.floorY, mat: PALE });
  // Overhead steel fuel transfer pipe from tank bund south to Pump House (span 3 -> 0 pins)
  kit.box(246, 30, 238, 246, 30, 242, RUST);
  kit.box(246, 27, 240, 246, 29, 240, METAL);

  // Electrical transformer rack north of Fuel Farm (244, 219)
  transformerRack(kit, 244, 219, { alongX: true, bays: 2, floorY: 26 });
}

/**
 * Rich Harbor Yard: stacked painted shipping containers, arctic snowplow truck,
 * timber stacks, sandbagged harbor checkpoint & tactical nests, smoking wrecked
 * patrol barge on the southern shoreline shelf, harbor lamp posts & wall signs.
 */
function buildHarborYard(kit) {
  // 1. Central Quay Container Terminal (between warden-a road and Gantry Crane rails)
  shippingContainer(kit, 292, 263, { alongX: false, length: 8, colour: TEAL_SIDING,   openEnds: true,  stack: 2, floorY: 26, snowTop: true });
  shippingContainer(kit, 298, 262, { alongX: false, length: 7, colour: YELLOW_SIDING, openEnds: false, stack: 1, floorY: 26, snowTop: true });
  shippingContainer(kit, 296, 270, { alongX: true,  length: 7, colour: DUST_WOOD,     openEnds: true,  stack: 1, floorY: 26, snowTop: true });

  // West Yard Container Stack (framing west side of jeep pad, clear of fuel farm & pad)
  shippingContainer(kit, 255, 223, { alongX: true,  length: 8, colour: YELLOW_SIDING, openEnds: true,  stack: 2, floorY: 26, snowTop: true });
  shippingContainer(kit, 256, 233, { alongX: false, length: 7, colour: TEAL_SIDING,   openEnds: false, stack: 1, floorY: 26, snowTop: true });

  // 2. Arctic Snowplow Truck & Harbor Utility Truck
  arcticTruck(kit, 269, 223, { alongX: true, snowplow: true,  colour: BUS_YELLOW, floorY: 26 });
  arcticTruck(kit, 319, 243, { alongX: true, snowplow: false, colour: TRUCK_RED,  floorY: 26 });

  // 3. Timber Stacks & Cargo Crate Clusters
  timberStack(kit, 253, 213, { alongX: false, length: 6, rows: 2, floorY: 26 });
  timberStack(kit, 287, 292, { alongX: true,  length: 6, rows: 2, floorY: 26 });
  supplyCrates(kit, 279, 219, { w: 2, d: 2, h: 2, floorY: 26, tarp: true });
  supplyCrates(kit, 300, 217, { w: 2, d: 2, h: 2, floorY: 26, tarp: false });
  supplyCrates(kit, 317, 245, { w: 2, d: 2, h: 1, floorY: 26, tarp: true });
  supplyCrates(kit, 272, 270, { w: 2, d: 2, h: 2, floorY: 26, tarp: false });

  // 4. Sandbagged Harbor Checkpoint & Perimeter Cover (strictly clear of roads/water!)
  sandbagNest(kit, 322, 238, { facing: '+x', snowCap: false, floorY: 26 });
  concreteBarrier(kit, 317, 239, { alongX: true, length: 4, height: 2, floorY: 26 });
  // 6-connected grounded steel anti-tank hedgehogs (0 structural pins!)
  const groundedHedgehog = (hx, hz, acrossX) => {
    const g = kit.top(hx, hz);
    const [ux, uz] = acrossX ? [1, 0] : [0, 1];
    kit.box(hx, g + 1, hz, hx, g + 2, hz, METAL);
    for (const k of [-1, 1]) {
      kit.set(hx + ux * k, g + 1, hz + uz * k, RUST);
      kit.set(hx + ux * k, g + 2, hz + uz * k, RUST);
      kit.set(hx - ux * k, g + 3, hz - uz * k, RUST);
      kit.set(hx + uz * k, g + 1, hz + ux * k, RUST);
    }
    kit.set(hx, g + 3, hz, METAL);
    kit.feature('cover', { cover: 'hedgehog', x: hx, z: hz, height: 3 });
  };
  groundedHedgehog(323, 235, true);

  sandbagNest(kit, 297, 252, { facing: '+x', snowCap: false, floorY: 26 });
  sandbagNest(kit, 258, 254, { facing: '-x', snowCap: false, floorY: 26 });
  sandbagLine(kit, [[276, 246], [282, 242]], { height: 2, snowCap: false, roadMargin: 2.5 });
  groundedHedgehog(246, 254, true);
  groundedHedgehog(252, 252, false);

  // Northern granite retaining boundary wall & timber fencing framing the hillside terrace
  stoneWall(kit, [[250, 203], [280, 203], [318, 203]], { height: 2, gapEvery: 16, gapWidth: 4, snowCap: true });
  timberFence(kit, [[236, 218], [236, 252]]);
  snowDrift(kit, 252, 204, 278, 205, { height: 2, wallEdge: '-z' });
  snowDrift(kit, 282, 204, 316, 205, { height: 2, wallEdge: '-z' });

  // 5. Smoking Wrecked Patrol Barge beached on the southern harbor shoreline shelf (326, 298)
  const wb = SHIPYARD_LAYOUT.wreckBarge;
  // Grounded stone & gravel shoal bed underneath hull so every block is 100% supported (0 pins!)
  for (let z = wb.z - 2; z <= wb.z + 2; z++) {
    for (let x = wb.x - 5; x <= wb.x + 5; x++) {
      const g = Math.min(kit.bed(x, z), kit.top(x, z));
      if (g < wb.floorY) kit.box(x, Math.max(1, g), z, x, wb.floorY, z, GRAVEL);
      else kit.set(x, wb.floorY, z, SCORCHED_EARTH);
    }
  }
  wreckBoat(kit, wb.x, wb.z, { alongX: true, smoking: true, id: wb.id, floorY: wb.floorY });
  // Extra wreck storytelling: glowing MOLTEN engine fire core + broken steel mast + scorched prow
  kit.set(wb.x, wb.floorY + 2, wb.z, MOLTEN);
  kit.box(wb.x - 2, wb.floorY + 2, wb.z, wb.x - 2, wb.floorY + 6, wb.z, RUST);
  kit.set(wb.x + 6, wb.floorY + 1, wb.z, METAL);

  // 6. Steel Harbor Lamp Posts (caged MC_GLOWSTONE post lanterns + LARGE_MAP_LIGHTS records)
  for (const lp of SHIPYARD_LAYOUT.lampPosts) {
    const topY = lp.deckY + lp.height;
    kit.box(lp.x, lp.deckY + 1, lp.z, lp.x, topY - 1, lp.z, METAL);
    kit.set(lp.x, topY, lp.z, MC_GLOWSTONE);
    kit.recordLight({
      x: lp.x + 0.5, y: topY + 0.5, z: lp.z + 0.5,
      color: lp.color, radius: lp.kind === 'quay-flood' ? 22 : 16, intensity: 1.25, kind: lp.kind,
    });
    kit.feature('post-lamp', { x: lp.x, y: topY, z: lp.z });
  }

  // 7. Authentic Nordic Shipyard Wall Signs (recorded for client sign renderer / integration)
  kit.recordSign({ text: 'NORDHAVN VERFT', x: 263, y: 31, z: 267, face: '-z', style: 'industrial' });
  kit.recordSign({ text: 'TOLLBOD / CUSTOMS', x: 290, y: 30, z: 219, face: '+z', style: 'civic' });
  kit.recordSign({ text: 'TØRRDOKK 1', x: 312, y: 34, z: 282, face: '+x', style: 'industrial' });
  kit.recordSign({ text: 'HAVNEVAKT', x: 330, y: 31, z: 245, face: '+z', style: 'civic' });
}

/** Boreal spruce, white birch & snow-capped granite outcrops framing the shipyard perimeter. */
function buildPerimeterFlora(kit) {
  const rng = seededRandom(0x4e4f5244); // 'NORD'
  const { minX, maxX, minZ, maxZ } = SHIPYARD_BOX;
  const bands = [
    // Northern hillside backdrop above the waterfront row
    { x0: 234, z0: 176, x1: 356, z1: 199, count: 44 },
    // Far eastern coastal headland behind bunker & north quay
    { x0: 354, z0: 204, x1: 363, z1: 242, count: 14 },
    // Southwest granite hillside framing hq-west-a road
    { x0: 222, z0: 278, x1: 254, z1: 312, count: 24 },
    // Southern bluff behind the wrecked barge
    { x0: 280, z0: 301, x1: 336, z1: 312, count: 18 },
  ];
  for (const band of bands) {
    for (let i = 0; i < band.count; i++) {
      const x = Math.floor(band.x0 + rng() * (band.x1 - band.x0));
      const z = Math.floor(band.z0 + rng() * (band.z1 - band.z0));
      if (x < minX + 4 || x > maxX - 4 || z < minZ + 4 || z > maxZ - 4) continue;
      if (kit.isWater(x, z) || kit.isRoad(x, z, 3.5)) continue;
      const roll = rng();
      if (roll < 0.62) {
        // Height 8..13 keeps spruce crown half<=2 (within foliage span=4 -> 0 pins; PINE_LEAVES is auto-snow-dusted!)
        nordicPine(kit, x, z, 8 + Math.floor(rng() * 6), rng, { snowCap: false });
      } else if (roll < 0.82) {
        alpineBirch(kit, x, z, 6 + Math.floor(rng() * 4), rng);
      } else {
        graniteBoulder(kit, x, z, rng, { snow: false });
      }
    }
  }
}

/** Build Flag A: Nordhavn Shipyard into `kit`. */
export function buildShipyard(kit) {
  paveApron(kit);
  buildQuaysAndPiers(kit);
  buildGantryCrane(kit);
  buildDrydockBoathouse(kit);
  buildAssemblyHall(kit);
  buildNorthernWaterfront(kit);
  buildWatchtower(kit);
  buildInfrastructureAndDefenses(kit);
  buildHarborYard(kit);
  buildPerimeterFlora(kit);
}
