// Citadel's outer ward: the ring between the three strongholds and the curtain
// wall, where the team spawns stand. A garrison bailey of worn earth, gravel
// tracks and verges (BAILEY_*: concrete to the damage rules), with lean-tos along the curtain and waist-to-head cover in
// the open ground. Spawn anchors and power-up pads keep two clear cells around
// them (tools/citadel-ward-test.mjs).
import { fbm2 } from '../noise.js';
import {
  AIR, ACCENT, BAILEY_EARTH, BAILEY_GRAVEL, BAILEY_STRAW, BAILEY_TURF, BRICK, COBBLE_WALL,
  CONCRETE, DUST_CRATE, DUST_PLASTER, GROUND, PALE, ROOF, STONE, SX, SZ, TEAL_SIDING, TERRACOTTA_ROOF,
  TIMBER, WHITE_PLASTER, WOOD,
} from './blocks.js';
import { fillBox } from './flatmaps.js';
import { tree } from './setpiece-citadel.js';

const T = GROUND;
// Courtyard, keep and compound paving stays as authored.
const STRONGHOLDS = [[13, 11, 43, 41], [48, 25, 78, 65], [88, 34, 113, 63]];
// First open cell inside the curtain on each side.
const INNER = { west: 3, east: SX - 4, north: 3, south: SZ - 4 };

// -------------------------------------------------------------------- ground

/** Recolour the bare ward paving. Floor cells only: no height or route change. */
export function paintCitadelWard(world) {
  for (let z = INNER.north; z <= INNER.south; z++) {
    for (let x = INNER.west; x <= INNER.east; x++) {
      if (STRONGHOLDS.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1)) continue;
      if (world.getBlock(x, T, z) !== CONCRETE) continue;
      world.setBlock(x, T, z, wardGround(x, z));
    }
  }
}

function wardGround(x, z) {
  const edge = Math.min(x - INNER.west, INNER.east - x, z - INNER.north, INNER.south - z);
  const patch = fbm2(x * 0.065, z * 0.065, 5231, 3);
  const ragged = fbm2(x * 0.19, z * 0.19, 877, 2);
  // The patrol track loops behind both spawn lines, ragged at the edges.
  if (Math.abs(edge - 5.5 + ragged * 2) <= 1.7) return BAILEY_GRAVEL;
  if (edge < 3) return BAILEY_TURF;
  // A strip of the old paving stays against the strongholds.
  const apron = STRONGHOLDS.some(([x0, z0, x1, z1]) =>
    x >= x0 - 2 && x <= x1 + 2 && z >= z0 - 2 && z <= z1 + 2);
  if (apron) return CONCRETE;
  if (patch + ragged * 0.25 > 0.07) return BAILEY_TURF;
  return patch + ragged * 0.25 < -0.16 ? BAILEY_EARTH : BAILEY_STRAW;
}

// -------------------------------------------------------------------- props

const box = (world, x0, y0, z0, x1, y1, z1, type) => fillBox(world, x0, T + y0, z0, x1, T + y1, z1, type);
const put = (world, x, y, z, type) => world.setBlock(x, T + y, z, type);

/** Loaded supply wagon, 6 x 3, tall enough to hide a standing soldier. */
function wagon(world, x, z) {
  for (const wx of [x, x + 4]) for (const wz of [z, z + 2]) put(world, wx, 1, wz, ROOF);
  box(world, x + 2, 1, z + 1, x + 2, 1, z + 1, DUST_CRATE);
  box(world, x, 2, z, x + 4, 2, z + 2, TIMBER);
  box(world, x + 1, 3, z, x + 3, 3, z + 1, DUST_PLASTER); // sacks
  put(world, x + 4, 3, z + 2, DUST_CRATE);
  box(world, x + 5, 1, z + 1, x + 6, 1, z + 1, WOOD); // drawbar
}

/**
 * Sutler's stall along X, 6 x 3: stacked sacks and crates as a back wall, a
 * plank counter in front, and a canvas awning on posts that shades the gap.
 * `back` is the z side of the wall (-1 north, 1 south).
 */
function stall(world, x, z, len, stripe, back = -1) {
  const end = x + len - 1;
  const wall = z + back, front = z - back;
  for (let px = x; px <= end; px++) {
    const crate = px === x + 1 || px === end - 1;
    box(world, px, 1, wall, px, 2, wall, crate ? DUST_CRATE : DUST_PLASTER);
    if (px > x && px < end) put(world, px, 1, front, TIMBER);
    const cloth = (px - x) % 3 === 2 ? stripe : WHITE_PLASTER;
    box(world, px, 4, Math.min(wall, z), px, 4, Math.max(wall, z), cloth);
    put(world, px, 3, front, cloth); // front valance, one step down
  }
  for (const px of [x, end]) {
    for (const pz of [wall, front]) box(world, px, 1, pz, px, 3, pz, WOOD);
  }
  put(world, x + 2, 2, front, DUST_CRATE); // goods on the counter
}

/** Sacks stacked beside two barrels. */
function stores(world, x, z) {
  box(world, x, 1, z, x + 2, 1, z + 1, DUST_PLASTER);
  box(world, x, 2, z, x + 1, 2, z, DUST_PLASTER);
  box(world, x + 3, 1, z, x + 3, 2, z, TIMBER);
  put(world, x + 3, 1, z + 1, TIMBER);
}

function crates(world, x, z) {
  box(world, x, 1, z, x + 1, 2, z + 1, DUST_CRATE);
  put(world, x, 3, z, DUST_CRATE);
  put(world, x + 2, 1, z + 1, DUST_CRATE);
  put(world, x - 1, 1, z, WOOD);
  put(world, x - 1, 2, z, ROOF);
}

/** Stacked firewood between two uprights. */
function woodpile(world, x, z, along) {
  const ax = along === 'x' ? 1 : 0, az = 1 - ax;
  for (let i = 0; i < 5; i++) {
    const px = x + ax * i, pz = z + az * i;
    const post = i === 0 || i === 4;
    box(world, px, 1, pz, px, post ? 3 : 2, pz, post ? TIMBER : WOOD);
  }
}

/** Broken garden wall: ragged courses with one sill-high firing gap. */
function ruin(world, x, z, along) {
  const ax = along === 'x' ? 1 : 0, az = 1 - ax;
  [2, 3, 2, 1, 2, 2, 1].forEach((high, i) => {
    const px = x + ax * i, pz = z + az * i;
    for (let y = 1; y <= high; y++) put(world, px, y, pz, (i + y) % 3 === 0 ? BRICK : COBBLE_WALL);
  });
  put(world, x + az, 1, z + ax, STONE);
}

function well(world, x, z) {
  box(world, x, 1, z, x + 2, 1, z + 2, COBBLE_WALL);
  put(world, x + 1, 1, z + 1, AIR);
  put(world, x + 1, 0, z + 1, TEAL_SIDING);
  for (const px of [x, x + 2]) box(world, px, 2, z + 1, px, 3, z + 1, TIMBER);
  box(world, x, 4, z, x + 2, 4, z + 2, TERRACOTTA_ROOF);
  box(world, x, 5, z + 1, x + 2, 5, z + 1, TERRACOTTA_ROOF);
}

/**
 * Timber lean-to against the curtain: three cells deep, tiled stepped roof,
 * stores underneath. It breaks the long wall and the lane running along it.
 */
function leanTo(world, side, start, len, roof = TERRACOTTA_ROOF) {
  const alongX = side === 'north' || side === 'south';
  const inward = side === 'north' || side === 'west' ? 1 : -1;
  const cell = (a, d, y, type) => {
    const depth = INNER[side] + inward * d;
    put(world, alongX ? start + a : depth, y, alongX ? depth : start + a, type);
  };
  for (let a = 0; a < len; a++) {
    for (let d = 0; d < 3; d++) cell(a, d, 3, d === 2 ? TIMBER : roof);
    cell(a, 0, 4, roof);
  }
  for (const a of [0, len - 1]) for (const y of [1, 2]) cell(a, 2, y, TIMBER);
  // Stores: sacks, stacked crates and a barrel against the back wall.
  cell(1, 0, 1, DUST_PLASTER);
  cell(1, 1, 1, DUST_PLASTER);
  cell(1, 0, 2, DUST_PLASTER);
  cell(len - 2, 0, 1, DUST_CRATE);
  cell(len - 2, 0, 2, DUST_CRATE);
  cell(len - 2, 1, 1, DUST_CRATE);
  if (len > 5) {
    cell(3, 0, 1, WOOD);
    cell(3, 0, 2, ROOF);
  }
}

/** Heraldic hangings set into the curtain face (the shell stays whole). */
function curtainHeraldry(world) {
  const hang = (along, place) => {
    for (let y = 3; y <= 6; y++) {
      for (let i = -1; i <= 1; i++) {
        if (y === 3 && i === 0) continue; // swallow-tail
        place(along + i, y, y === 6 ? WOOD : i === 0 ? PALE : ACCENT);
      }
    }
  };
  for (const x of [8, 40, 56, 72, 88, 120]) {
    hang(x, (a, y, type) => put(world, a, y, INNER.north - 1, type));
    hang(x, (a, y, type) => put(world, a, y, INNER.south + 1, type));
  }
  for (const z of [24, 72]) {
    hang(z, (a, y, type) => put(world, INNER.west - 1, y, a, type));
    hang(z, (a, y, type) => put(world, INNER.east + 1, y, a, type));
  }
}

// -------------------------------------------------------------------- layout

export function addCitadelOuterWard(world) {
  curtainHeraldry(world);

  // Lean-tos sit between the spawn anchors, mirrored on both team sides.
  for (const [x, len] of [[24, 6], [43, 6], [60, 8], [79, 6], [97, 7]]) {
    leanTo(world, 'north', x, len);
    leanTo(world, 'south', x, len);
  }
  for (const [z, len] of [[19, 7], [32, 6], [51, 7], [65, 6]]) leanTo(world, 'west', z, len, ROOF);
  for (const [z, len] of [[28, 6], [41, 7], [55, 7], [83, 6]]) leanTo(world, 'east', z, len, ROOF);

  // Cover a few strides in front of the team spawns. The north-west pair
  // already faces the courtyard wall.
  wagon(world, 49, 13);
  stall(world, 70, 14, 6, ACCENT);
  crates(world, 88, 12);
  stores(world, 104, 13);
  stores(world, 14, 80);
  ruin(world, 30, 81, 'x');
  wagon(world, 49, 80);
  stall(world, 70, 81, 6, TEAL_SIDING, 1);
  crates(world, 87, 83);
  ruin(world, 103, 81, 'x');

  // Away from the spawns, walls run along the walks, never across them, so
  // every walk stays a through route.

  // North-east field: the garrison camp between Site B and the north spawns.
  stall(world, 95, 22, 6, ACCENT);
  stall(world, 105, 28, 6, TEAL_SIDING);
  wagon(world, 89, 28);
  ruin(world, 117, 26, 'z');
  crates(world, 118, 10);
  woodpile(world, 103, 18, 'z');
  woodpile(world, 87, 26, 'z');
  stores(world, 112, 24);

  // East walk and the south-east corner.
  crates(world, 118, 47);
  woodpile(world, 122, 35, 'z');
  ruin(world, 116, 58, 'z');
  stall(world, 112, 69, 6, ACCENT);
  stores(world, 114, 86);
  well(world, 84, 63);

  // Between the keep and Site B.
  crates(world, 82, 31);
  ruin(world, 83, 37, 'z');
  woodpile(world, 80, 55, 'z');

  // West walk and the south-west garden. The two columns x = 10..11 stay clear
  // from the north spawn line to the south one (tools/mode-lobby-smoke.mjs
  // stages its S&D duel in that walk).
  woodpile(world, 5, 15, 'x');
  crates(world, 7, 28);
  ruin(world, 8, 39, 'z');
  stores(world, 6, 58);
  crates(world, 7, 72);
  stall(world, 35, 51, 6, ACCENT);
  well(world, 12, 68);
  ruin(world, 22, 70, 'z');
  crates(world, 42, 63);
  woodpile(world, 20, 45, 'x');
  tree(world, 7, 86, 3);
  tree(world, 121, 6, 3);
  tree(world, 85, 27);
}
