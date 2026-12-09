// DEPOT 07, a walled rail goods yard: the layout data and the set pieces.
// Only the west half (x 3..63) is authored; every voxel goes through
// mirroredBox, so the east half is its exact 180-degree counterpart.
// Heights are metres above the yard floor (h = 1 stands on the floor).
// public/js/engine/depot-details.js reads DEPOT_LAYOUT for the thin,
// non-colliding detail (rails, sleepers, road paint, ribs, wheels, cables).
import {
  AIR, ASPHALT, BRICK, BUS_YELLOW, CONCRETE, CORRUGATED_STEEL, DUST_CRATE, GLASS, GROUND,
  PALE, PLANK, ROOF, RUST, SOOT_BRICK, TEAL_SIDING, TIMBER, TRUCK_RED, WHITE_PLASTER, WOOD,
} from './blocks.js';
import { mirroredBox } from './flatmaps.js';

const freeze = (list) => Object.freeze(list.map((entry) => Object.freeze(entry)));

export const DEPOT_LAYOUT = Object.freeze({
  /** Lower z cell of each three-wide track bed (the pair is already symmetric). */
  tracks: Object.freeze([38, 55]),
  /** x range of the level crossing on the connector road. */
  crossing: Object.freeze([59, 68]),
  /** Haul road (east-west) and connector road (north-south), inclusive cells. */
  haul: Object.freeze([44, 51]),
  connector: Object.freeze([59, 68]),
  /** Rolling stock of the west half; `z` is the track bed's lower cell. */
  wagons: freeze([
    { kind: 'flatcar', x0: 9, x1: 18, z: 38 },
    { kind: 'loco', x0: 28, x1: 42, z: 38 },
    { kind: 'boxcar', x0: 10, x1: 17, z: 55 },
    { kind: 'tank', x0: 31, x1: 42, z: 55 },
  ]),
  /** Shipping containers of the west half (inclusive cells, h range). */
  containers: freeze([
    // North yard, between the station office and the connector road.
    { x0: 33, z0: 27, x1: 41, z1: 29, h0: 1, h1: 3, type: TRUCK_RED },
    { x0: 35, z0: 27, x1: 41, z1: 29, h0: 4, h1: 6, type: TEAL_SIDING },
    { x0: 52, z0: 33, x1: 57, z1: 35, h0: 1, h1: 3, type: CORRUGATED_STEEL },
    // The road chicane that breaks the long north-south sightline.
    { x0: 57, z0: 29, x1: 65, z1: 31, h0: 1, h1: 3, type: TRUCK_RED },
    // South yard under the gantry crane.
    { x0: 20, z0: 60, x1: 22, z1: 68, h0: 1, h1: 3, type: BUS_YELLOW },
    { x0: 28, z0: 66, x1: 36, z1: 68, h0: 1, h1: 3, type: TRUCK_RED },
    { x0: 28, z0: 66, x1: 36, z1: 68, h0: 4, h1: 6, type: TEAL_SIDING },
    { x0: 40, z0: 67, x1: 42, z1: 75, h0: 1, h1: 3, type: CORRUGATED_STEEL },
    { x0: 29, z0: 74, x1: 37, z1: 76, h0: 1, h1: 3, type: BUS_YELLOW },
    { x0: 52, z0: 61, x1: 54, z1: 69, h0: 1, h1: 3, type: TRUCK_RED },
    { x0: 52, z0: 61, x1: 54, z1: 69, h0: 4, h1: 6, type: BUS_YELLOW },
    { x0: 34, z0: 86, x1: 42, z1: 88, h0: 1, h1: 3, type: TRUCK_RED },
    { x0: 34, z0: 86, x1: 42, z1: 88, h0: 4, h1: 6, type: CORRUGATED_STEEL },
    { x0: 52, z0: 85, x1: 57, z1: 87, h0: 1, h1: 3, type: BUS_YELLOW },
  ]),
  /** Yard floodlight masts of the west half: foot cell and mast height. */
  masts: freeze([
    { x: 56, z: 15, h: 10 },
    { x: 25, z: 90, h: 10 },
  ]),
  /** Portal gantry crane of the west half: leg origins (2 x 2) and beam height. */
  crane: Object.freeze({ x0: 24, x1: 46, z0: 62, z1: 81, h: 12 }),
  /** The central signal box (point-symmetric about the map centre). */
  signalBox: Object.freeze({ x0: 61, x1: 66, z0: 45, z1: 50, cabin: 11, roof: 15 }),
  /** Water tower (west half, north-west corner) and grain silo (south-west). */
  waterTower: Object.freeze({ x0: 4, z0: 4, size: 7 }),
  silo: Object.freeze({ x0: 4, z0: 84, size: 8, h: 15 }),
});

// ---------------------------------------------------------------- helpers

export function depotPainter(world) {
  const box = (x0, h0, z0, x1, h1, z1, type) => mirroredBox(world, x0, GROUND + h0, z0, x1, GROUND + h1, z1, type);
  return {
    box,
    cell: (x, h, z, type) => box(x, h, z, x, h, z, type),
    floor: (x0, z0, x1, z1, type) => box(x0, 0, z0, x1, 0, z1, type),
  };
}

/** Hollow rectangle: the four walls of a footprint between h0 and h1. */
function walls(p, x0, z0, x1, z1, h0, h1, type) {
  p.box(x0, h0, z0, x1, h1, z0, type);
  p.box(x0, h0, z1, x1, h1, z1, type);
  p.box(x0, h0, z0, x0, h1, z1, type);
  p.box(x1, h0, z0, x1, h1, z1, type);
}

/**
 * Whitewashed dado of the brick buildings: the two courses a player stands in
 * front of stay light, so dark kit and both team colours read against it.
 */
export const DEPOT_DADO = 2;

/** Square footprint with its corner cells cut: reads round at voxel scale. */
function round(p, x0, z0, size, h0, h1, type) {
  const x1 = x0 + size - 1, z1 = z0 + size - 1;
  p.box(x0 + 1, h0, z0, x1 - 1, h1, z1, type);
  p.box(x0, h0, z0 + 1, x1, h1, z1 - 1, type);
}

/** Waist-high hazard barrier: yellow and black courses, one block high. */
function barrier(p, x0, z0, x1, z1) {
  for (let x = x0; x <= x1; x++) {
    for (let z = z0; z <= z1; z++) p.cell(x, 1, z, (x + z) % 2 === 0 ? BUS_YELLOW : ASPHALT);
  }
}

/** A palletised crate stack: timber base course, lighter crates above. */
function crates(p, x0, z0, x1, z1, h) {
  p.box(x0, 1, z0, x1, 1, z1, WOOD);
  if (h > 1) p.box(x0, 2, z0, x1, h, z1, DUST_CRATE);
}

// ---------------------------------------------------------------- perimeter

/**
 * The yard wall as a row of brick goods sheds: whitewashed dado, pilasters every
 * eight metres, paired windows with a dark room behind them, a stone cornice
 * and roller doors. The outer shell cells stay solid containment.
 */
export function addDepotPerimeter(world) {
  const p = depotPainter(world);
  const { sx, sz } = world.dimensions;
  const material = (along, h) => {
    const bay = along % 8;
    if (h <= DEPOT_DADO) return WHITE_PLASTER;
    if (h === 6) return PALE;
    if (h >= 7 || bay === 4) return SOOT_BRICK;
    if ((bay === 0 || bay === 1) && (h === 3 || h === 4)) return GLASS;
    return BRICK;
  };
  const face = (along, h, x, z, behindX, behindZ) => {
    const type = material(along, h);
    p.cell(x, h, z, type);
    if (type === GLASS) p.cell(behindX, h, behindZ, ROOF);
  };
  for (let h = 1; h <= 16; h++) {
    for (let x = 3; x < sx - 3; x++) face(x, h, x, 2, x, 1);
    for (let z = 3; z < sz - 3; z++) face(z, h, 2, z, 1, z);
    p.cell(2, h, 2, SOOT_BRICK);
    p.cell(2, h, sz - 3, SOOT_BRICK);
  }
  const door = (x0, x1, z0, z1) => {
    p.box(x0, 1, z0, x1, 4, z1, CORRUGATED_STEEL);
    p.box(x0, 5, z0, x1, 5, z1, BUS_YELLOW);
  };
  for (const z of [22, 66]) door(2, 2, z, z + 4);
  for (const x of [50, 74, 108]) door(x, x + 5, 2, 2);
}

// ---------------------------------------------------------------- landmarks

/** Timber-legged water tower with a banded rust tank: the north-west skyline. */
function addWaterTower(world) {
  const p = depotPainter(world);
  const { x0, z0, size } = DEPOT_LAYOUT.waterTower;
  const x1 = x0 + size - 1, z1 = z0 + size - 1;
  for (const x of [x0, x1]) for (const z of [z0, z1]) p.box(x, 1, z, x, 8, z, TIMBER);
  walls(p, x0, z0, x1, z1, 5, 5, TIMBER);
  p.box(x0, 9, z0, x1, 9, z1, TIMBER);
  round(p, x0, z0, size, 10, 15, RUST);
  for (const h of [11, 14]) round(p, x0, z0, size, h, h, CORRUGATED_STEEL);
  round(p, x0 + 1, z0 + 1, size - 2, 16, 16, ROOF);
  p.box(x0 + 2, 17, z0 + 2, x1 - 2, 17, z1 - 2, ROOF);
}

/** Concrete grain silo with brick hoops and a rusted cap: the south-west skyline. */
function addSilo(world) {
  const p = depotPainter(world);
  const { x0, z0, size, h } = DEPOT_LAYOUT.silo;
  round(p, x0, z0, size, 1, h, PALE);
  for (const band of [1, 5, 10, h]) round(p, x0, z0, size, band, band, SOOT_BRICK);
  round(p, x0 + 1, z0 + 1, size - 2, h + 1, h + 1, RUST);
  p.box(x0 + 3, h + 2, z0 + 3, x0 + size - 4, h + 3, z0 + size - 4, CORRUGATED_STEEL);
}

/**
 * The north goods shed (its mirror stands on the south wall): brick, two
 * three-wide yard doors with their red sliding leaves, drive-in ends, a
 * pitched corrugated roof and crate cover inside.
 */
function addGoodsShed(world) {
  const p = depotPainter(world);
  const x0 = 24, x1 = 45, z0 = 3, z1 = 12;
  p.floor(x0, z0, x1, z1, CONCRETE);
  walls(p, x0, z0, x1, z1, 1, 6, BRICK);
  walls(p, x0, z0, x1, z1, 1, DEPOT_DADO, WHITE_PLASTER);
  for (const x of [x0, 28, 34, x1]) p.box(x, DEPOT_DADO + 1, z1, x, 6, z1, SOOT_BRICK);
  // Open yard doors, their slid-back leaves and timber lintels.
  for (const x of [29, 38]) {
    p.box(x, 1, z1, x + 2, 3, z1, AIR);
    p.box(x, 4, z1, x + 2, 4, z1, TIMBER);
  }
  p.box(32, 1, z1, 33, 3, z1, TRUCK_RED);
  p.box(36, 1, z1, 37, 3, z1, TRUCK_RED);
  for (const x of [26, 35, 42]) p.box(x, 4, z1, x + 1, 5, z1, GLASS);
  for (const x of [x0, x1]) {
    p.box(x, 1, 6, x, 3, 8, AIR);
    p.box(x, 4, 6, x, 4, 8, TIMBER);
  }
  // Pitched roof: eaves, two courses and the ridge, brick gables below it.
  p.box(x0, 7, z0, x1, 7, z1 + 1, CORRUGATED_STEEL);
  p.box(x0, 8, z0 + 2, x1, 8, z1 - 2, CORRUGATED_STEEL);
  p.box(x0, 9, z0 + 4, x1, 9, z1 - 4, CORRUGATED_STEEL);
  for (const x of [x0, x1]) {
    p.box(x, 8, z0 + 2, x, 8, z1 - 2, BRICK);
    p.box(x, 9, z0 + 4, x, 9, z1 - 4, BRICK);
  }
  p.box(33, 10, 7, 36, 10, 8, RUST);
  // Stacked freight inside; the door-to-door aisle stays three wide.
  crates(p, 33, 4, 35, 5, 3);
  crates(p, 41, 10, 43, 11, 1);
  crates(p, 25, 10, 27, 11, 2);
  crates(p, 43, 4, 44, 4, 2);
}

/** Brick station office beside the north-west track, with doors on three sides. */
function addStationOffice(world) {
  const p = depotPainter(world);
  const x0 = 18, x1 = 26, z0 = 27, z1 = 35;
  p.floor(x0, z0, x1, z1, PLANK);
  walls(p, x0, z0, x1, z1, 1, 4, BRICK);
  walls(p, x0, z0, x1, z1, 1, DEPOT_DADO, WHITE_PLASTER);
  for (const x of [x0, x1]) for (const z of [z0, z1]) p.box(x, 1, z, x, 4, z, PALE);
  p.box(x0, 1, 30, x0, 3, 32, AIR);
  p.box(x1, 1, 30, x1, 3, 32, AIR);
  p.box(21, 1, z1, 23, 3, z1, AIR);
  for (const x of [20, 23]) p.box(x, 2, z0, x + 1, 3, z0, GLASS);
  p.box(19, 2, z1, 19, 3, z1, GLASS);
  p.box(25, 2, z1, 25, 3, z1, GLASS);
  p.box(x0, 5, z0, x1, 5, z1, ROOF);
  walls(p, x0, z0, x1, z1, 6, 6, SOOT_BRICK);
  p.box(20, 6, 33, 21, 7, 34, SOOT_BRICK);
  // Dispatch desk and cabinets against the north wall.
  p.box(20, 1, 28, 23, 1, 28, PLANK);
  p.box(24, 1, 28, 25, 2, 28, RUST);
  // Timber platform canopy over the east door.
  p.box(27, 4, 29, 28, 4, 33, TIMBER);
}

/** Brick gatehouse in the middle of the haul road: the spawn exit's hard cover. */
function addGatehouse(world) {
  const p = depotPainter(world);
  const x0 = 28, x1 = 32, z0 = 46, z1 = 49;
  p.box(x0, 1, z0, x1, 4, z1, BRICK);
  p.box(x0, 1, z0, x1, DEPOT_DADO, z1, WHITE_PLASTER);
  for (const x of [x0, x1]) for (const z of [z0, z1]) p.box(x, 2, z, x, 4, z, PALE);
  for (const z of [z0, z1]) p.box(29, 2, z, 31, 3, z, GLASS);
  p.box(x0, 1, 47, x0, 3, 48, TIMBER);
  p.box(x0 - 1, 5, z0 - 1, x1 + 1, 5, z1 + 1, PALE);
  p.box(x0 + 1, 6, z0 + 1, x1 - 1, 6, z1 - 1, ROOF);
}

/**
 * The signal box: the map's centre landmark. A solid brick base for cover,
 * a stone gallery, a shaft and a glazed cabin with an overhanging roof.
 */
function addSignalBox(world) {
  const p = depotPainter(world);
  const { x0, x1, z0, z1, cabin, roof } = DEPOT_LAYOUT.signalBox;
  p.box(x0, 1, z0, x1, 5, z1, BRICK);
  p.box(x0, 1, z0, x1, DEPOT_DADO, z1, WHITE_PLASTER);
  for (const x of [x0, x1]) for (const z of [z0, z1]) p.box(x, 1, z, x, 5, z, PALE);
  p.box(x0, 1, 47, x0, 3, 48, TIMBER);
  p.box(x0 - 1, 6, z0 - 1, x1 + 1, 6, z1 + 1, PALE);
  p.box(x0 + 1, 7, z0 + 1, x1 - 1, cabin - 2, z1 - 1, BRICK);
  p.box(x0 + 2, 8, z0 + 1, x1 - 2, 9, z0 + 1, GLASS);
  p.box(x0 - 1, cabin - 1, z0 - 1, x1 + 1, cabin - 1, z1 + 1, PALE);
  // Glazed cabin with corner and mid mullions, lintel, overhanging roof.
  walls(p, x0 - 1, z0 - 1, x1 + 1, z1 + 1, cabin, cabin + 1, GLASS);
  for (const x of [x0 - 1, 63, x1 + 1]) {
    for (const z of [z0 - 1, z1 + 1]) p.box(x, cabin, z, x, cabin + 1, z, SOOT_BRICK);
  }
  p.box(x0 - 1, cabin, 47, x0 - 1, cabin + 1, 48, SOOT_BRICK);
  walls(p, x0 - 1, z0 - 1, x1 + 1, z1 + 1, cabin + 2, cabin + 2, PALE);
  p.box(x0 - 2, roof - 1, z0 - 2, x1 + 2, roof - 1, z1 + 2, ROOF);
  p.box(x0, roof, z0, x1, roof, z1, ROOF);
  p.box(x0 + 1, roof + 1, z0 + 1, x1 - 1, roof + 1, z1 - 1, BRICK);
}

// ---------------------------------------------------------------- yard

function addContainers(world) {
  const p = depotPainter(world);
  for (const { x0, z0, x1, z1, h0, h1, type } of DEPOT_LAYOUT.containers) p.box(x0, h0, z0, x1, h1, z1, type);
}

/** Two bogies and a dark underframe; every wagon stands on these. */
function chassis(p, { x0, x1, z }) {
  for (const bx of [x0 + 1, x1 - 2]) p.box(bx, 1, z, bx + 1, 1, z + 2, ASPHALT);
  p.box(x0, 2, z, x1, 2, z + 2, ASPHALT);
}

function boxcar(p, wagon) {
  const { x0, x1, z } = wagon;
  chassis(p, wagon);
  p.box(x0, 3, z, x1, 5, z + 2, TRUCK_RED);
  const mid = (x0 + x1) >> 1;
  for (const side of [z, z + 2]) {
    p.box(mid - 1, 3, side, mid + 1, 5, side, TIMBER);
    p.box(x0, 3, side, x0, 5, side, RUST);
    p.box(x1, 3, side, x1, 5, side, RUST);
  }
  p.box(x0, 6, z, x1, 6, z + 2, CORRUGATED_STEEL);
}

function flatcar(p, wagon) {
  const { x0, x1, z } = wagon;
  chassis(p, wagon);
  p.box(x0, 3, z, x1, 3, z + 2, PLANK);
  p.box(x0 + 1, 4, z, x0 + 3, 5, z + 2, DUST_CRATE);
  p.box(x0 + 5, 4, z, x1 - 1, 4, z + 2, WOOD);
}

function tankCar(p, wagon) {
  const { x0, x1, z } = wagon;
  chassis(p, wagon);
  p.box(x0 + 1, 3, z, x1 - 1, 4, z + 2, PALE);
  p.box(x0 + 1, 5, z + 1, x1 - 1, 5, z + 1, PALE);
  for (const x of [x0 + 2, x1 - 2]) p.box(x, 3, z, x, 4, z + 2, RUST);
  const dome = (x0 + x1) >> 1;
  p.box(dome, 6, z + 1, dome + 1, 6, z + 1, RUST);
}

/** Yellow diesel shunter: hazard buffer beams, long hood and a glazed cab. */
function locomotive(p, wagon) {
  const { x0, x1, z } = wagon;
  chassis(p, wagon);
  p.box(x0 + 6, 1, z, x1 - 7, 1, z + 2, ASPHALT);
  for (const x of [x0, x1]) {
    for (let dz = 0; dz <= 2; dz++) p.cell(x, 2, z + dz, dz === 1 ? ASPHALT : BUS_YELLOW);
  }
  // Engine hood with side vents and the exhaust stack.
  p.box(x0 + 1, 3, z, x1 - 6, 4, z + 2, BUS_YELLOW);
  for (let x = x0 + 3; x <= x1 - 8; x += 2) {
    p.cell(x, 3, z, ASPHALT);
    p.cell(x, 3, z + 2, ASPHALT);
  }
  p.box(x0 + 3, 5, z + 1, x0 + 3, 6, z + 1, ASPHALT);
  // Cab: red waist, glass all round, dark roof.
  const c0 = x1 - 5, c1 = x1 - 1;
  p.box(c0, 3, z, c1, 3, z + 2, TRUCK_RED);
  p.box(c0, 4, z, c1, 5, z + 2, BUS_YELLOW);
  p.box(c0 + 1, 5, z, c1 - 1, 5, z + 2, GLASS);
  p.box(c0, 6, z, c1, 6, z + 2, ASPHALT);
  p.box(x1, 3, z, x1, 3, z + 2, TRUCK_RED);
}

const WAGONS = { boxcar, flatcar, tank: tankCar, loco: locomotive };

function addRollingStock(world) {
  const p = depotPainter(world);
  for (const wagon of DEPOT_LAYOUT.wagons) WAGONS[wagon.kind](p, wagon);
}

/** Yellow portal gantry over the south yard (its mirror covers the north-east). */
function addGantryCrane(world) {
  const p = depotPainter(world);
  const { x0, x1, z0, z1, h } = DEPOT_LAYOUT.crane;
  for (const x of [x0, x1]) {
    for (const z of [z0, z1]) {
      p.box(x, 1, z, x + 1, h - 1, z, BUS_YELLOW);
      for (const stripe of [1, 3]) p.box(x, stripe, z, x + 1, stripe, z, ASPHALT);
    }
  }
  for (const z of [z0, z1]) p.box(x0, h, z, x1 + 1, h, z, BUS_YELLOW);
  // End ties between the two beams carry the trolley rails.
  for (const x of [x0, x1 + 1]) p.box(x, h, z0, x, h, z1, BUS_YELLOW);
  // Operator cab hung under the near beam.
  p.box(34, h - 2, z0, 37, h - 1, z0, RUST);
  p.box(35, h - 2, z0, 36, h - 2, z0, GLASS);
  p.box(34, h + 1, z0, 37, h + 1, z0, ASPHALT);
}

/** Road truck in the north-west yard, with a walk-up cargo trailer. */
function addFreightTruck(world) {
  const p = depotPainter(world);
  p.box(28, 2, 18, 40, 2, 22, ASPHALT);
  p.box(29, 3, 17, 40, 3, 23, WOOD);
  for (const x of [30, 31, 37, 38, 42, 43]) {
    for (const z of [17, 23]) p.box(x, 1, z, x, 2, z, ASPHALT);
  }
  // A hollow, accessible trailer: pale body, steel ribs and a red stripe.
  p.box(29, 4, 17, 40, 8, 23, PALE);
  p.box(30, 4, 18, 39, 7, 22, AIR);
  for (const x of [29, 33, 37, 40]) {
    for (const z of [17, 23]) p.box(x, 4, z, x, 7, z, CORRUGATED_STEEL);
  }
  p.box(29, 4, 19, 29, 6, 21, AIR);
  p.box(29, 7, 18, 29, 7, 22, BUS_YELLOW);
  // Rear loading ramp, three wide, up to the trailer floor.
  for (let step = 0; step < 3; step++) p.box(26 + step, 1, 19, 26 + step, 1 + step, 21, PLANK);
  p.box(34, 4, 22, 36, 5, 22, DUST_CRATE);
  p.box(38, 4, 18, 39, 6, 18, WOOD);
  for (const z of [17, 23]) {
    p.box(29, 6, z, 40, 6, z, TRUCK_RED);
    p.box(29, 8, z, 40, 8, z, CORRUGATED_STEEL);
  }
  // Red tractor: low chassis, glazed cab, grille and pale headlamps.
  p.box(40, 2, 18, 45, 2, 22, ASPHALT);
  p.box(41, 3, 18, 45, 6, 22, TRUCK_RED);
  p.box(42, 4, 19, 44, 5, 21, AIR);
  p.box(45, 4, 19, 45, 5, 21, GLASS);
  for (const z of [18, 22]) p.box(42, 5, z, 44, 5, z, GLASS);
  p.box(41, 7, 18, 45, 7, 22, ASPHALT);
  p.box(45, 3, 19, 45, 3, 21, ASPHALT);
  for (const z of [18, 22]) p.cell(45, 3, z, PALE);
  p.box(40, 4, 22, 40, 8, 22, ASPHALT);
}

/** Diesel storage tank on cradles beside the north shed. */
function addDieselTank(world) {
  const p = depotPainter(world);
  for (const x of [49, 55]) p.box(x, 1, 4, x, 1, 8, SOOT_BRICK);
  p.box(48, 2, 4, 56, 3, 8, PALE);
  p.box(48, 4, 5, 56, 4, 7, PALE);
  for (const x of [50, 54]) {
    p.box(x, 2, 4, x, 3, 8, RUST);
    p.box(x, 4, 5, x, 4, 7, RUST);
  }
}

/** Parked forklift: low cover with its mast and open guard. */
function addForklift(world) {
  const p = depotPainter(world);
  for (const x of [44, 46]) for (const z of [81, 83]) p.cell(x, 1, z, ASPHALT);
  p.box(45, 1, 81, 45, 2, 83, BUS_YELLOW);
  p.box(44, 1, 82, 46, 1, 82, BUS_YELLOW);
  p.box(44, 2, 82, 46, 2, 83, BUS_YELLOW);
  for (const x of [44, 46]) {
    p.box(x, 1, 80, x, 4, 80, CORRUGATED_STEEL);
    p.box(x, 3, 83, x, 3, 83, ASPHALT);
  }
  p.box(44, 4, 80, 46, 4, 80, CORRUGATED_STEEL);
  p.box(44, 4, 82, 46, 4, 83, ASPHALT);
}

/** Flatbed of rail stock parked across half the haul road. */
function addRailStockTrailer(world) {
  const p = depotPainter(world);
  for (const x of [45, 49]) p.box(x, 1, 43, x, 1, 45, ASPHALT);
  p.box(44, 2, 43, 50, 2, 45, RUST);
  p.box(44, 1, 44, 50, 1, 44, ASPHALT);
  p.box(45, 3, 43, 49, 3, 45, RUST);
}

/** Relay huts and sand bins break the long lanes beside the tracks. */
function addTrackside(world) {
  const p = depotPainter(world);
  // A relay hut between the north track and the haul road.
  p.box(23, 1, 41, 25, 3, 42, CONCRETE);
  p.box(23, 4, 41, 25, 4, 42, ROOF);
  p.box(24, 1, 42, 24, 2, 42, TEAL_SIDING);
  // And one between the haul road and the south track.
  p.box(37, 1, 52, 39, 3, 53, BRICK);
  p.box(37, 4, 52, 39, 4, 53, ROOF);
  p.box(38, 1, 52, 38, 2, 52, TEAL_SIDING);
  // Sand bins and stacked sleepers.
  p.box(47, 1, 52, 48, 2, 53, SOOT_BRICK);
  p.box(54, 1, 41, 55, 2, 42, TIMBER);
  p.box(12, 1, 53, 14, 1, 54, TIMBER);
}

/** Freight stacks across the open lanes and in front of the road spawns. */
function addLaneBreakers(world) {
  const p = depotPainter(world);
  crates(p, 33, 77, 34, 80, 3);
  crates(p, 38, 82, 39, 83, 3);
  // Half across the connector road, in front of the road spawns.
  crates(p, 60, 74, 63, 75, 2);
}

/** Chest-high cover placed around every spawn anchor. */
function addSpawnCover(world) {
  const p = depotPainter(world);
  // North-west: (13,18), (18,18).
  crates(p, 21, 13, 22, 15, 3);
  barrier(p, 14, 22, 16, 22);
  crates(p, 21, 22, 23, 24, 2);
  barrier(p, 10, 15, 10, 16);
  // West gate: (13,33), (13,48), (16,48), (22,48).
  barrier(p, 15, 36, 17, 36);
  crates(p, 8, 29, 9, 30, 2);
  barrier(p, 19, 45, 19, 46);
  barrier(p, 19, 50, 19, 51);
  crates(p, 24, 43, 25, 44, 2);
  barrier(p, 9, 44, 11, 44);
  crates(p, 9, 51, 10, 52, 2);
  // South-west: (13,63), (13,78), (18,77).
  crates(p, 16, 59, 17, 60, 2);
  barrier(p, 9, 66, 11, 66);
  barrier(p, 15, 72, 17, 72);
  crates(p, 22, 74, 24, 76, 3);
  crates(p, 15, 82, 17, 83, 2);
  barrier(p, 9, 74, 9, 75);
  // Yard and connector-road spawns: (49,20), (49,75), (63,83), (64,12).
  barrier(p, 52, 18, 52, 20);
  crates(p, 53, 23, 55, 24, 2);
  crates(p, 45, 14, 46, 15, 3);
  barrier(p, 46, 72, 46, 74);
  crates(p, 47, 79, 49, 80, 2);
  crates(p, 53, 74, 55, 75, 3);
  crates(p, 59, 81, 60, 81, 2);
  crates(p, 66, 85, 67, 86, 2);
  crates(p, 59, 15, 60, 15, 2);
}

/** Pallets along the shed walls behind the spawn rows. */
function addWallFreight(world) {
  const p = depotPainter(world);
  for (const z of [24, 58, 70]) crates(p, 3, z, 4, z + 1, 2);
  for (const z of [34, 82]) crates(p, 3, z, 3, z + 1, 1);
  for (const [x, z] of [[18, 3], [18, 91], [46, 91], [27, 90]]) crates(p, x, z, x + 1, z + 1, 1);
}

/** Tall yard floodlights (their lamp heads are drawn by depot-details). */
function addMasts(world) {
  const p = depotPainter(world);
  for (const { x, z, h } of DEPOT_LAYOUT.masts) {
    p.box(x, 1, z, x, h, z, CONCRETE);
    p.box(x - 1, h + 1, z, x + 1, h + 1, z, ASPHALT);
  }
}

export function addDepotSetpieces(world) {
  addWaterTower(world);
  addSilo(world);
  addGoodsShed(world);
  addStationOffice(world);
  addGatehouse(world);
  addSignalBox(world);
  addFreightTruck(world);
  addDieselTank(world);
  addGantryCrane(world);
  addContainers(world);
  addRollingStock(world);
}

export function addDepotOperations(world) {
  addForklift(world);
  addRailStockTrailer(world);
  addTrackside(world);
  addLaneBreakers(world);
  addSpawnCover(world);
  addWallFreight(world);
  addMasts(world);
}
