// The Long Watch heightfield: a pure, deterministic surface built from the
// sector files, so the voxel generator, the map metadata (no voxels), the
// smooth ground field, damage protection and the airspace apron read the same
// ground.
//
// Per column:
//   heights    y of the top solid terrain voxel (a bridge column: its deck);
//              feet stand at heights + 1
//   ground     the terrain top under a bridge deck, else heights
//   kind       FRONTIER_CELL_KIND: GROUND, ROAD, RIVER, BRIDGE or CLIFF
//   water      y of the top water voxel, 0 on dry columns
//   surface    block id of the top voxel
//   roadIndex  1-based index into LONGWATCH_ROADS, 0 off the roads
//
// Order of work: sector heights blended over BLEND metres at the sector
// borders, the valley rim added, cliffs detected where a sector asks for them,
// then every other dry column is lowered until no two neighbours differ by
// more than one voxel (walkable everywhere that is not a cliff or water).

import { ASPHALT, BAILEY_GRAVEL, DRY_GRASS, DUST_ROCK, GRAVEL, MEADOW, MUD, STONE } from '../blocks.js';
import { FRONTIER_CELL_KIND as KIND, relax } from '../frontier-terrain.js';
import { LONGWATCH_BRIDGES, LONGWATCH_DIMENSIONS, LONGWATCH_ROADS, LONGWATCH_SECTORS, sectorAt } from './plan.js';
import { clamp, fbm, lerp, nearPath, smoothstep } from './util.js';

export { KIND as LONGWATCH_CELL_KIND };

/** Sector heights cross-fade over this many metres either side of a border. */
export const BLEND = 14;
const { sx: SX, sy: SY, sz: SZ } = LONGWATCH_DIMENSIONS;

/** Open valley floor height before the sectors shape it. */
export function baseHeight(x, z) {
  return 30 + 2 * fbm(x / 96, z / 96, 3, 11);
}

function sectorWeights() {
  // Per x column: up to two sectors and their weights.
  const out = new Array(SX);
  for (let x = 0; x < SX; x++) {
    const own = sectorAt(x), k = LONGWATCH_SECTORS.indexOf(own), list = [];
    const { x0, x1 } = own.bounds, c = x + 0.5;
    const west = k > 0 ? smoothstep(x0 - BLEND, x0 + BLEND, c) : 1;
    const east = k < LONGWATCH_SECTORS.length - 1 ? 1 - smoothstep(x1 - BLEND, x1 + BLEND, c) : 1;
    const w = west * east;
    list.push([own, w]);
    if (west < 1) list.push([LONGWATCH_SECTORS[k - 1], 1 - west]);
    if (east < 1) list.push([LONGWATCH_SECTORS[k + 1], 1 - east]);
    out[x] = list;
  }
  return out;
}

/** 0 on the valley floor, 1 on the ridges that close the map. */
function rimAt(x, z) {
  const edgeZ = Math.min(z, SZ - 1 - z), edgeX = Math.min(x, SX - 1 - x);
  return Math.max(1 - smoothstep(7, 24, edgeZ), 1 - smoothstep(3, 14, edgeX));
}

function buildTerrain() {
  const N = SX * SZ;
  const heights = new Int16Array(N), ground = new Int16Array(N);
  const kind = new Uint8Array(N), water = new Uint8Array(N), surface = new Uint8Array(N);
  const roadIndex = new Uint8Array(N), crater = new Uint8Array(N), drivable = new Uint8Array(N);
  const cliffy = new Uint8Array(N), surfaceOf = new Int16Array(N);
  const weights = sectorWeights();

  // 1. Blended sector heights and the rim.
  for (let z = 0, i = 0; z < SZ; z++) {
    for (let x = 0; x < SX; x++, i++) {
      const base = baseHeight(x, z);
      let h = 0, total = 0;
      for (const [s, w] of weights[x]) {
        if (w <= 0) continue;
        h += w * s.height(x, z, base); total += w;
      }
      h = total ? h / total : base;
      const rim = rimAt(x, z);
      if (rim > 0) {
        h = lerp(h, Math.max(h, 57 + 11 * fbm(x / 47, z / 47, 3, 7)), rim * rim);
        if (rim > 0.02) cliffy[i] = 1;
      }
      const own = weights[x][0][0];
      if (own.cliffs?.(x, z)) cliffy[i] = 1;
      heights[i] = Math.round(clamp(h, 2, SY - 8));
      const wet = own.water?.(x, z) || 0;
      if (wet > heights[i]) { water[i] = wet; kind[i] = KIND.RIVER; }
    }
  }

  // 2. Cliffs: where steep ground is allowed, both sides of a 2 m step keep their height.
  for (let z = 0, i = 0; z < SZ; z++) {
    for (let x = 0; x < SX; x++, i++) {
      if (!cliffy[i] || water[i]) continue;
      const h = heights[i];
      let steep = false;
      for (let dz = -1; dz <= 1 && !steep; dz++) {
        const nz = z + dz;
        if (nz < 0 || nz >= SZ) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= SX) continue;
          const n = nz * SX + nx;
          if (!water[n] && Math.abs(heights[n] - h) >= 2) { steep = true; break; }
        }
      }
      if (steep) kind[i] = KIND.CLIFF;
    }
  }

  // 3. One voxel per cell at most between walkable neighbours.
  const active = new Uint8Array(N);
  for (let i = 0; i < N; i++) active[i] = kind[i] === KIND.GROUND ? 1 : 0;
  relax(heights, active, -1, SX, SZ);
  ground.set(heights);

  // 4. Bridge decks over the terrain (the bed stays in `ground`).
  for (const b of LONGWATCH_BRIDGES) {
    for (let z = b.z0; z <= b.z1; z++) {
      for (let x = b.x0; x <= b.x1; x++) {
        const i = z * SX + x;
        if (b.deckY <= ground[i]) { heights[i] = ground[i]; kind[i] = KIND.GROUND; continue; }
        heights[i] = b.deckY; kind[i] = KIND.BRIDGE;
      }
    }
  }

  // 5. Roads paint the walkable ground they cross.
  LONGWATCH_ROADS.forEach((road, index) => {
    const half = road.width / 2;
    let x0 = SX, x1 = 0, z0 = SZ, z1 = 0;
    for (const [px, pz] of road.points) { x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz); }
    for (let z = Math.max(0, Math.floor(z0 - half)); z <= Math.min(SZ - 1, Math.ceil(z1 + half)); z++) {
      for (let x = Math.max(0, Math.floor(x0 - half)); x <= Math.min(SX - 1, Math.ceil(x1 + half)); x++) {
        const i = z * SX + x;
        if (roadIndex[i] || (kind[i] !== KIND.GROUND && kind[i] !== KIND.ROAD)) continue;
        if (nearPath(road.points, x + 0.5, z + 0.5).d > half) continue;
        kind[i] = KIND.ROAD; roadIndex[i] = index + 1;
        surfaceOf[i] = road.kind === 'paved' ? ASPHALT : BAILEY_GRAVEL;
      }
    }
  });

  // 6. Top materials and drivability.
  for (let z = 0, i = 0; z < SZ; z++) {
    for (let x = 0; x < SX; x++, i++) {
      const k = kind[i], h = heights[i];
      const own = weights[x][0][0];
      if (k === KIND.ROAD) surface[i] = surfaceOf[i];
      else if (k === KIND.RIVER || k === KIND.BRIDGE) surface[i] = water[i] ? GRAVEL : MUD;
      else if (k === KIND.CLIFF) surface[i] = own.rock?.(x, h, z) ?? (h > 60 ? DUST_ROCK : STONE);
      else surface[i] = own.surface?.(x, z, h) || (fbm(x / 23, z / 23, 2, 13) > 0.18 ? DRY_GRASS : MEADOW);
      drivable[i] = k === KIND.GROUND || k === KIND.ROAD || k === KIND.BRIDGE ? 1 : 0;
    }
  }

  return Object.freeze({ sx: SX, sz: SZ, heights, ground, surface, kind, water, roadIndex, crater, drivable, roads: LONGWATCH_ROADS });
}

let terrain = null;
/** The memoised heightfield (see the module header). */
export function longwatchTerrain() {
  return (terrain ??= buildTerrain());
}

/** Top solid terrain voxel y at continuous (x, z), clamped to the map. */
export function longwatchTopY(x, z) {
  const t = longwatchTerrain();
  return t.heights[clamp(Math.floor(z), 0, SZ - 1) * SX + clamp(Math.floor(x), 0, SX - 1)];
}

/** Standing height (feet) on the terrain at continuous (x, z). */
export function longwatchSurfaceY(x, z) {
  return longwatchTopY(x, z) + 1;
}
