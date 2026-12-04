import { mulberry32 } from '../noise.js';
import {
  ACCENT,
  AIR,
  BRICK,
  CONCRETE,
  GROUND,
  METAL,
  MOLTEN,
  PALE,
  RUST,
  SLIDE_BLUE,
  STONE,
  SX,
  SZ,
  SY,
} from './blocks.js';
import { fillBox, generateFlatBase, paintFloor } from './flatmaps.js';
import { MAP_SPAWN_ANCHORS } from './metadata.js';
import { addCalderaSetpieces } from './setpiece-caldera.js';

// Fixed contract anchors (shared/world contract): fun + tdm.alpha/snd.attackers
// + tdm.bravo/snd.defenders. Scatter keeps every anchor cell + r2 ring clear.
const FALLBACK_ANCHORS = [
  [12, 8], [36, 8], [64, 9], [92, 8], [115, 18], [115, 77],
  [92, 87], [64, 86], [36, 87], [12, 77], [45, 47], [82, 48],
  [18, 87], [36, 87], [54, 87], [72, 87], [90, 87], [108, 87],
  [18, 8], [36, 8], [54, 8], [72, 8], [90, 8], [108, 8],
];

const _calderaAnchors = MAP_SPAWN_ANCHORS.caldera;
const ANCHOR_CELLS = _calderaAnchors
  ? [
    ..._calderaAnchors.fun,
    ..._calderaAnchors.tdm.alpha,
    ..._calderaAnchors.tdm.bravo,
  ]
  : FALLBACK_ANCHORS;

export function generateCalderaInto(world, blocks, heights) {
  generateFlatBase(world, blocks, heights);
  dressCalderaBoundary(world);
  buildLavaCrustFloor(world);
  buildWestGate(world);
  buildRefineryMassif(world);
  buildAqueduct(world);
  buildLaneMarkers(world);
  addCalderaSetpieces(world);
  polishCalderaGround(world);
  pourLavaChannels(world);
  raiseBasaltCover(world);
}

// Lava-cut retaining faces reuse the inner boundary cells: basalt cliff with
// ash buttresses, lava falls, and swallow-tailed banners in each team side's
// colour on steel rails (south/alpha blue, north/bravo orange). The solid outer metal shell is
// unchanged, including its height and collision footprint.
const sideColour = (z) => (z < SZ / 2 ? ACCENT : SLIDE_BLUE);

function dressCalderaBoundary(world) {
  const face = (x, z, along) => {
    for (let y = GROUND + 1; y <= SY - 8; y++) {
      const rise = y - GROUND;
      const bay = along % 24;
      let material = STONE;
      if (bay <= 1) material = CONCRETE;
      else if (rise === 7 && bay >= 4 && bay <= 9) material = METAL;
      else if (bay >= 5 && bay <= 8 && rise >= 3 && rise <= 6 && !(rise === 3 && (bay === 6 || bay === 7))) material = sideColour(z);
      else if (bay === 16 && rise <= 7) material = MOLTEN;
      else if (Math.abs(bay - 16) === 1 && rise <= 2) material = MOLTEN; // splash
      if (rise === 8) material = RUST;
      world.setBlock(x, y, z, material);
    }
  };
  for (let x = 2; x < SX - 2; x++) {
    face(x, 2, x);
    face(x, SZ - 3, x);
  }
  for (let z = 3; z < SZ - 3; z++) {
    face(2, z, z);
    face(SX - 3, z, z);
  }
}

// ---------------------------------------------------------------------------
// Floor inlay: FLAT paint at T only, zero height delta. A basalt field
// (STONE) with ash-paved lanes (CONCRETE) reading as routes on top.
// ---------------------------------------------------------------------------

function buildLavaCrustFloor(world) {
  const T = GROUND;
  // Dark basalt field first; the ash lanes lie on top.
  paintFloor(world, 3, 3, SX - 4, SZ - 4, T, STONE);
  paintFloor(world, 22, 8, 32, 88, T, CONCRETE);
  paintFloor(world, 59, 8, 69, 88, T, CONCRETE);
  paintFloor(world, 96, 8, 106, 33, T, CONCRETE);
  paintFloor(world, 96, 64, 106, 88, T, CONCRETE);
  // East/west bands (mid band runs beneath the aqueduct).
  paintFloor(world, 8, 20, 119, 26, T, CONCRETE);
  paintFloor(world, 8, 70, 119, 76, T, CONCRETE);
  paintFloor(world, 8, 44, 87, 52, T, CONCRETE);
}

// ---------------------------------------------------------------------------
// Lava channels: FLAT floor recolour at T (solid, walkable, harmless) from the
// vent's moat out through the crust to the cliffs. Where a flow crosses a
// paved lane it runs under a steel bridge plate.
// ---------------------------------------------------------------------------

const LAVA_FLOWS = [
  [[62, 42], [60, 36], [53, 33], [51, 26], [44, 17], [34, 15], [22, 14], [14, 17], [3, 14]],
  [[67, 42], [71, 35], [78, 29], [80, 21], [87, 15], [99, 14], [112, 12], [124, 16]],
  [[62, 54], [58, 61], [50, 66], [48, 74], [38, 80], [26, 81], [14, 78], [3, 82]],
  [[67, 54], [74, 59], [77, 66], [87, 73], [93, 81], [108, 82], [124, 78]],
  [[14, 17], [13, 28], [8, 37], [11, 47], [8, 58], [13, 67], [14, 78]],
  [[112, 12], [119, 24], [117, 36], [121, 48], [117, 60], [118, 70], [112, 82]],
  [[45, 48], [49, 44], [55, 46]],
  [[34, 37], [42, 36], [45, 42], [45, 53], [40, 59], [34, 58]],
];

function pourLavaChannels(world) {
  const T = GROUND;
  const rng = mulberry32(20261204);
  const pour = (x, z) => {
    if (x < 3 || z < 3 || x > SX - 4 || z > SZ - 4) return;
    if (x >= 19 && x <= 32 && z >= 41 && z <= 54) return; // site A floor
    if (ANCHOR_CELLS.some(([ax, az]) => Math.max(Math.abs(x - ax), Math.abs(z - az)) <= 2)) return;
    if (world.getBlock(x, T + 1, z) !== AIR) return;
    const floor = world.getBlock(x, T, z);
    if (floor !== PALE) world.setBlock(x, T, z, floor === CONCRETE ? METAL : MOLTEN);
  };
  for (const flow of LAVA_FLOWS) {
    for (let i = 1; i < flow.length; i++) {
      const [x0, z0] = flow[i - 1], [x1, z1] = flow[i];
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0));
      for (let k = 0; k <= steps; k++) {
        const x = Math.round(x0 + (x1 - x0) * k / steps), z = Math.round(z0 + (z1 - z0) * k / steps);
        pour(x, z);
        pour(x + (Math.abs(z1 - z0) > Math.abs(x1 - x0) ? 1 : 0), z + (Math.abs(z1 - z0) > Math.abs(x1 - x0) ? 0 : 1));
        if (rng() < 0.18) pour(x - 1, z - 1);
      }
    }
  }
  // The vent stands in a broken moat of molten rock.
  for (let z = 39; z <= 57; z++) {
    for (let x = 55; x <= 73; x++) {
      const d = Math.hypot(x - 64, z - 48);
      if (d >= 5.5 && d <= 8.5 && rng() < 0.7) pour(x, z);
    }
  }
  // Pools at the foot of each lava fall.
  for (let along = 16; along < SX - 4; along += 24) {
    for (let k = -1; k <= 2; k++) { pour(along + k, 3); pour(along + k, SZ - 4); }
    pour(along, 4); pour(along + 1, SZ - 5);
    if (along < SZ - 4) for (let k = -1; k <= 2; k++) { pour(3, along + k); pour(SX - 4, along + k); }
  }
}

// ---------------------------------------------------------------------------
// Broken basalt columns give the bare outer ring something to move between.
// Placed only where nothing else offers cover within 4 m, mirrored north/south
// so neither team side is favoured, and spaced so no route can close.
// ---------------------------------------------------------------------------

const COLUMN_SHAPES = [
  [[0, 0, 2], [1, 0, 3], [1, 1, 1]],
  [[0, 0, 1], [1, 0, 2], [2, 0, 2]],
  [[0, 0, 3], [0, 1, 2], [1, 1, 1]],
  [[0, 0, 2], [0, 1, 2], [0, 2, 1]],
];

function raiseBasaltCover(world) {
  const T = GROUND;
  const inRect = (x, z, x0, z0, x1, z1) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
  const open = (x, z) => x >= 5 && z >= 5 && x <= SX - 6 && z <= SZ - 6
    && !inRect(x, z, 16, 38, 35, 57) // site A and its walls
    && !inRect(x, z, 76, 31, 116, 66) // refinery massif, stairs and landings
    && !inRect(x, z, 26, 27, 39, 34) && !inRect(x, z, 89, 62, 102, 70) // tank stairs
    && !ANCHOR_CELLS.some(([ax, az]) => Math.max(Math.abs(x - ax), Math.abs(z - az)) <= 3)
    && world.getBlock(x, T + 1, z) === AIR && world.getBlock(x, T + 2, z) === AIR;
  const bare = (cx, cz, reach) => {
    for (let z = cz - reach; z <= cz + reach; z++) {
      for (let x = cx - reach; x <= cx + reach; x++) {
        if (x >= 0 && z >= 0 && x < SX && z < SZ && world.getBlock(x, T + 1, z) !== AIR) return false;
      }
    }
    return true;
  };
  let index = 0;
  for (let z = 7; z <= 44; z += 2) {
    for (let x = 6; x <= SX - 8; x += 2) {
      const shape = COLUMN_SHAPES[index % COLUMN_SHAPES.length];
      const mz = SZ - 1 - z;
      const cells = shape.flatMap(([dx, dz, h]) => [[x + dx, z + dz, h], [x + dx, mz - dz, h]]);
      // A clear ring around every cell keeps each cluster walkable on all sides.
      if (!cells.every(([cx, cz]) => open(cx, cz) && bare(cx, cz, 2))) continue;
      if (!bare(x, z, 4) || !bare(x, mz, 4)) continue;
      for (const [cx, cz, h] of cells) {
        fillBox(world, cx, T + 1, cz, cx, T + h, cz, STONE);
      }
      index++;
    }
  }
}

// ---------------------------------------------------------------------------
// Site A (x19-32 z41-54): low BRICK/STONE perimeter walls strictly outside
// the site rect, gate pillars at the corners, no roof — every site cell
// stays walkable (T+1/T+2 AIR).
// ---------------------------------------------------------------------------

function buildWestGate(world) {
  const T = GROUND;
  // North/south flanking walls (1-thick, 2-high).
  fillBox(world, 18, T + 1, 40, 33, T + 2, 40, BRICK);
  fillBox(world, 18, T + 1, 55, 33, T + 2, 55, BRICK);
  // West wall in STONE with a 2-wide entry gap at z47-48.
  fillBox(world, 18, T + 1, 41, 18, T + 2, 46, STONE);
  fillBox(world, 18, T + 1, 49, 18, T + 2, 54, STONE);
  // East side stays open toward mid; short BRICK returns mark the line.
  fillBox(world, 33, T + 1, 41, 33, T + 2, 43, BRICK);
  fillBox(world, 33, T + 1, 52, 33, T + 2, 54, BRICK);

  // Gate pillars: BRICK stacks with STONE caps at the four corners.
  for (const [px, pz] of [[18, 40], [33, 40], [18, 55], [33, 55]]) {
    fillBox(world, px, T + 1, pz, px, T + 3, pz, BRICK);
    world.setBlock(px, T + 4, pz, STONE);
  }

  // Site floor: explicit basalt + ACCENT corner ticks (flat, walkable).
  paintFloor(world, 19, 41, 32, 54, T, CONCRETE);
  world.setBlock(19, T, 41, ACCENT);
  world.setBlock(32, T, 41, ACCENT);
  world.setBlock(19, T, 54, ACCENT);
  world.setBlock(32, T, 54, ACCENT);
}

// ---------------------------------------------------------------------------
// Site B: solid CONCRETE massif x88-113 z34-63 T+1..T+3 with BRICK cliff
// skirt, PALE deck plaza at T+3, and two PALE block-step stairs on the west
// face (x82-87, z42-48 and z52-58, 1-block steps, 7-wide rungs).
// ---------------------------------------------------------------------------

function buildRefineryMassif(world) {
  const T = GROUND;
  // Solid massif; deck top surface is T+3 (site B y = GROUND + 4.02).
  fillBox(world, 88, T + 1, 34, 113, T + 3, 63, CONCRETE);
  // BRICK skirt recolours the cliff faces.
  fillBox(world, 88, T + 1, 34, 88, T + 3, 63, BRICK);
  fillBox(world, 113, T + 1, 34, 113, T + 3, 63, BRICK);
  fillBox(world, 89, T + 1, 34, 112, T + 3, 34, BRICK);
  fillBox(world, 89, T + 1, 63, 112, T + 3, 63, BRICK);

  // West-face stairs climbing to T+3 (solid PALE fills, 1-block steps).
  buildRampX(world, 82, 87, 42, 48);
  buildRampX(world, 82, 87, 52, 58);

  // Deck plaza + site B paint (flat recolors at T+3; height unchanged).
  paintFloor(world, 96, 41, 109, 54, T + 3, PALE);
  for (let x = 96; x <= 109; x++) {
    if ((x - 96) % 3 === 0) {
      world.setBlock(x, T + 3, 41, ACCENT);
      world.setBlock(x, T + 3, 54, ACCENT);
    }
  }
  for (let z = 42; z <= 53; z++) {
    if ((z - 42) % 3 === 0) {
      world.setBlock(96, T + 3, z, ACCENT);
      world.setBlock(109, T + 3, z, ACCENT);
    }
  }
}

function buildRampX(world, x0, x1, z0, z1) {
  for (let x = x0; x <= x1; x++) {
    const top = GROUND + Math.min(3, Math.floor((x - x0 + 2) / 2));
    fillBox(world, x, GROUND + 1, z0, x, top, z1, PALE);
  }
}

// ---------------------------------------------------------------------------
// Aqueduct: east-west deck at z46-50, slab at T+5 (3-high clearance
// beneath), METAL pillars at x40/64/88, STONE side rails at T+6.
// ---------------------------------------------------------------------------

function buildAqueduct(world) {
  const T = GROUND;
  // Free-standing pillars (2x2, T+1..T+4); the x88 pillar lands inside the
  // massif face and reads as its engaged support.
  for (const px of [40, 64, 88]) {
    fillBox(world, px, T + 1, 47, px + 1, T + 4, 48, METAL);
  }
  // Deck slab + PALE walk strip.
  fillBox(world, 14, T + 5, 46, 88, T + 5, 50, CONCRETE);
  paintFloor(world, 14, 47, 88, 48, T + 5, PALE);
  // Low side rails.
  fillBox(world, 14, T + 6, 46, 88, T + 6, 46, STONE);
  fillBox(world, 14, T + 6, 50, 88, T + 6, 50, STONE);
}

// ---------------------------------------------------------------------------
// Lane marker inlays: flat ACCENT diamonds where lanes meet the cross
// bands. No collision, no headroom touched.
// ---------------------------------------------------------------------------

function buildLaneMarkers(world) {
  const T = GROUND;
  const diamond = (cx, cz) => {
    world.setBlock(cx, T, cz, ACCENT);
    world.setBlock(cx - 1, T, cz, ACCENT);
    world.setBlock(cx + 1, T, cz, ACCENT);
    world.setBlock(cx, T, cz - 1, ACCENT);
    world.setBlock(cx, T, cz + 1, ACCENT);
  };
  diamond(27, 23);
  diamond(27, 73);
  diamond(101, 23);
  diamond(101, 73);
  diamond(45, 48);
  diamond(82, 23);
  diamond(82, 73);
}

// ---------------------------------------------------------------------------
// Polish LAST: flat crust weathering and service-road joints. Raised rubble
// is confined to the authored off-lane bands in the setpiece builder.
// ---------------------------------------------------------------------------

function polishCalderaGround(world) {
  const T = GROUND;
  const rng = mulberry32(20260829);
  const nearSpawn = (x, z) => ANCHOR_CELLS.some(
    ([ax, az]) => Math.max(Math.abs(x - ax), Math.abs(z - az)) <= 3,
  );
  // Saw-cut paving seams and small hazard ticks on the existing pale ramps.
  for (let z = 8; z <= 88; z++) {
    for (let x = 8; x <= 119; x++) {
      if (world.getBlock(x, T, z) !== CONCRETE || nearSpawn(x, z)) continue;
      if (z % 8 === 0 && x % 4 === 0) world.setBlock(x, T, z, STONE);
    }
  }
  for (const z of [42, 48, 52, 58]) {
    for (let x = 82; x <= 87; x++) {
      const top = GROUND + Math.min(3, Math.floor((x - 80) / 2));
      world.setBlock(x, top, z, x % 2 === 0 ? RUST : PALE);
    }
  }
  for (let i = 0; i < 240; i++) {
    const x = 6 + ((rng() * (SX - 12)) | 0);
    const z = 6 + ((rng() * (SZ - 12)) | 0);
    if (nearSpawn(x, z)) continue;
    if (world.getBlock(x, T, z) !== CONCRETE && world.getBlock(x, T, z) !== STONE) continue;
    if (world.getBlock(x, T + 1, z) !== AIR) continue;
    world.setBlock(x, T, z, STONE);
  }
}
