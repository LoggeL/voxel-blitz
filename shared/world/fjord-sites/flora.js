// Ironfjord alpine wilderness flora, granite boulder fields, and glacial ice
// shelves (1024 x 112 x 1024):
//   - Boreal conifer forests (nordicPine: WOOD + snow-dusted PINE_LEAVES) and
//     lower-elevation alpine birch groves (alpineBirch: BIRCH_LOG + LEAVES)
//     weighted by fjordWoodDensity(x, z), with dense timber stands flanking
//     valley roads & slopes (y 26..48), wind-stunted krummholz near the
//     snowline (y 48..58), and low sub-alpine dwarf shrubs along wood edges.
//   - Scattered alpine granite/gneiss boulder fields & scree outcrops
//     (graniteBoulder: STONE/DUST_ROCK with grounded snow-dusted crowns) on
//     talus slopes, moraines, and tactical hillcrests.
//   - Glacial blue ice shelves & coastal pack-ice floes (MC_CLAY + BB_SAND
//     crust) hugging ONLY shallow fjord shorelines & cove rims far outside the
//     navigable boat-lane, bridges, and patrol boat moorings.
//
// Strict invariants:
//   - Zero writes inside any of the 15 SITE_BOXES, any road (roadClearance >= 4),
//     any runway glide corridor, or the navigable fjord boat-lane.
//   - Block IDs imported ONLY from `../blocks.js` (zero circular imports).
//   - Every tree, shrub, boulder, and ice shelf is cleanly grounded (0 pins).

import {
  STONE, SAND, BB_SAND, WOOD, LEAVES, DUST_ROCK, PINE_LEAVES, MC_CLAY,
} from '../blocks.js';
import { FJORD_PLAN } from '../fjord-plan.js';
import {
  SITE_BOXES, FJORD_ROAD_PLAN, FJORD_RUNWAYS, FJORD_CROSSINGS, FJORD_OUTCROPS,
  FJORD_CELL_KIND as KIND, fjordTerrain, fjordWoodDensity, fjordIceWeight,
  fjordWaterDist, fjordCentreX, insideCombatArea,
} from '../fjord-terrain.js';
import { seededRandom } from './kit.js';
import { nordicPine, alpineBirch, graniteBoulder } from './props.js';
import { FJORD_DRESSING_KEEP_OUT } from './dressing.js';

const { sx: SX, sz: SZ } = FJORD_PLAN.dimensions;
const WATER_Y = FJORD_PLAN.river.surfaceY; // 22
const SITE_BOX_LIST = Object.freeze(Object.values(SITE_BOXES));

/** Patrol boat mooring pads (matches layout.js FJORD_BOAT_PADS without importing layout.js). */
const BOAT_PADS = Object.freeze([
  [318.5, 272], [383.5, 620], [640.5, 404], [641.5, 703],
]);
/** Harbor & SE cove navigation channel centrelines (kept wide open for patrol boats). */
const HARBOR_NAV = Object.freeze([[442, 366], [398, 334], [358, 294], [336, 272]]);
const SE_COVE_NAV = Object.freeze([[584, 656], [616, 682], [634, 696]]);

export const FJORD_FLORA_CAPS = Object.freeze({
  pines: 2050,
  birches: 520,
  krummholz: 220,
  shrubs: 360,
  boulders: 270,
  iceShelves: 56,
});

// --------------------------------------------------- fast exact road clearance

const ROAD_BOXES = FJORD_ROAD_PLAN.map((road) => {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of road.points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { points: road.points, hw: road.width / 2, minX, maxX, minZ, maxZ };
});

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

function fastRoadClearance(px, pz) {
  let best = Infinity;
  for (let r = 0; r < ROAD_BOXES.length; r++) {
    const rb = ROAD_BOXES[r];
    // Fast AABB lower-bound reject
    const dx = px < rb.minX ? rb.minX - px : px > rb.maxX ? px - rb.maxX : 0;
    const dz = pz < rb.minZ ? rb.minZ - pz : pz > rb.maxZ ? pz - rb.maxZ : 0;
    if (dx - rb.hw >= best || dz - rb.hw >= best) continue;
    const pts = rb.points;
    for (let i = 1; i < pts.length; i++) {
      const d = segDist(px, pz, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) - rb.hw;
      if (d < best) best = d;
    }
  }
  return best;
}

function polyDist(px, pz, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const d = segDist(px, pz, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    if (d < best) best = d;
  }
  return best;
}

function inAnySiteBox(x, z, margin = 0) {
  for (let i = 0; i < SITE_BOX_LIST.length; i++) {
    const b = SITE_BOX_LIST[i];
    if (x >= b.minX - margin && x <= b.maxX + margin && z >= b.minZ - margin && z <= b.maxZ + margin) {
      return true;
    }
  }
  return false;
}

function inRunwayCorridor(x, margin = 38) {
  const px = x + 0.5;
  for (let i = 0; i < FJORD_RUNWAYS.length; i++) {
    if (Math.abs(px - FJORD_RUNWAYS[i].x) < margin) return true;
  }
  return false;
}

function boatLaneOffset(px, pz) {
  const w = Math.max(0, Math.min(1, 1 - Math.abs(pz - 512) / 172));
  const sw = w * w * (3 - 2 * w);
  const lx = fjordCentreX(pz) * (1 - sw) + 434 * sw;
  return Math.abs(px - lx);
}

/** Keep BOTH the west (boat-lane) and east central-basin bypass channels unobstructed. */
function inNavigableChannel(px, pz, margin = 20) {
  if (boatLaneOffset(px, pz) < margin) return true;
  // East basin mirror bypass around Bastion Citadel (x ~ 590, z 360..660)
  if (pz >= 350 && pz <= 670) {
    const w = Math.max(0, Math.min(1, 1 - Math.abs(pz - 512) / 172));
    const sw = w * w * (3 - 2 * w);
    const eastX = fjordCentreX(pz) * (1 - sw) + 590 * sw;
    if (Math.abs(px - eastX) < margin) return true;
  }
  if (polyDist(px, pz, HARBOR_NAV) < 14) return true;
  if (polyDist(px, pz, SE_COVE_NAV) < 14) return true;
  for (let i = 0; i < BOAT_PADS.length; i++) {
    if (Math.hypot(px - BOAT_PADS[i][0], pz - BOAT_PADS[i][1]) < 26) return true;
  }
  for (let i = 0; i < FJORD_CROSSINGS.length; i++) {
    if (Math.abs(pz - FJORD_CROSSINGS[i].z) < 22) return true;
  }
  return false;
}

function nearDressing(px, pz, extra = 2) {
  for (let i = 0; i < FJORD_DRESSING_KEEP_OUT.length; i++) {
    const k = FJORD_DRESSING_KEEP_OUT[i];
    const r = k.r + extra;
    if (Math.abs(px - k.x) < r && Math.abs(pz - k.z) < r && Math.hypot(px - k.x, pz - k.z) < r) {
      return true;
    }
  }
  return false;
}

function nearBoatPad(px, pz, radius = 14) {
  for (let i = 0; i < BOAT_PADS.length; i++) {
    if (Math.hypot(px - BOAT_PADS[i][0], pz - BOAT_PADS[i][1]) < radius) return true;
  }
  return false;
}

function smoothstep(a, b, v) {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// ------------------------------------------------ dry land placement validator

function dryGroundAllowed(x, z, terrain, { siteMargin = 4, roadMargin = 4.5, maxSlope = 1 } = {}) {
  if (x < 34 || z < 34 || x >= SX - 34 || z >= SZ - 34) return false;
  if (!insideCombatArea(x + 0.5, z + 0.5)) return false;
  if (inAnySiteBox(x, z, siteMargin)) return false;
  if (inRunwayCorridor(x, 38)) return false;
  const { kind, heights, water, roadIndex } = terrain;
  const centerIdx = z * SX + x;
  if (water[centerIdx] || kind[centerIdx] !== KIND.GROUND || roadIndex[centerIdx]) return false;
  const h0 = heights[centerIdx];
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const j = (z + dz) * SX + (x + dx);
      const k = kind[j];
      if (water[j] || k !== KIND.GROUND || roadIndex[j]) return false;
      if (Math.abs(heights[j] - h0) > maxSlope) return false;
    }
  }
  const px = x + 0.5, pz = z + 0.5;
  if (nearDressing(px, pz, siteMargin >= 4 ? 3 : 1)) return false;
  if (nearBoatPad(px, pz, 14)) return false;
  return fastRoadClearance(px, pz) >= roadMargin;
}

/** Guarded view of `kit` preventing any crown or boulder cell from touching a SITE_BOX or road. */
function guardedDryKit(kit, roadMargin = 1.5) {
  const { roadIndex, water, kind } = kit.terrain;
  const allowCell = (x, z) => {
    if (x < 28 || z < 28 || x >= SX - 28 || z >= SZ - 28) return false;
    if (inAnySiteBox(x, z, 0)) return false;
    const i = z * SX + x;
    if (roadIndex[i] || water[i] || kind[i] === KIND.BRIDGE) return false;
    if (roadMargin > 0 && fastRoadClearance(x + 0.5, z + 0.5) < roadMargin) return false;
    return true;
  };
  const view = Object.create(kit);
  view.set = (x, y, z, m) => {
    const ix = Math.floor(x), iz = Math.floor(z);
    if (!allowCell(ix, iz)) return;
    kit.set(ix, Math.floor(y), iz, m);
  };
  view.box = (x0, y0, z0, x1, y1, z1, m) => {
    const ax = Math.floor(Math.min(x0, x1)), bx = Math.floor(Math.max(x0, x1));
    const ay = Math.floor(Math.min(y0, y1)), by = Math.floor(Math.max(y0, y1));
    const az = Math.floor(Math.min(z0, z1)), bz = Math.floor(Math.max(z0, z1));
    for (let z = az; z <= bz; z++) {
      for (let x = ax; x <= bx; x++) {
        if (!allowCell(x, z)) continue;
        kit.box(x, ay, z, x, by, z, m);
      }
    }
  };
  view.fillAir = (x0, y0, z0, x1, y1, z1, m) => {
    const ax = Math.floor(Math.min(x0, x1)), bx = Math.floor(Math.max(x0, x1));
    const ay = Math.floor(Math.min(y0, y1)), by = Math.floor(Math.max(y0, y1));
    const az = Math.floor(Math.min(z0, z1)), bz = Math.floor(Math.max(z0, z1));
    for (let z = az; z <= bz; z++) {
      for (let x = ax; x <= bx; x++) {
        if (!allowCell(x, z)) continue;
        kit.fillAir(x, ay, z, x, by, z, m);
      }
    }
  };
  view.fillStrictAir = (x0, y0, z0, x1, y1, z1, m) => {
    const ax = Math.floor(Math.min(x0, x1)), bx = Math.floor(Math.max(x0, x1));
    const ay = Math.floor(Math.min(y0, y1)), by = Math.floor(Math.max(y0, y1));
    const az = Math.floor(Math.min(z0, z1)), bz = Math.floor(Math.max(z0, z1));
    for (let z = az; z <= bz; z++) {
      for (let x = ax; x <= bx; x++) {
        if (!allowCell(x, z)) continue;
        kit.fillStrictAir(x, ay, z, x, by, z, m);
      }
    }
  };
  view.isRoad = (x, z, margin = 0) => fastRoadClearance(x + 0.5, z + 0.5) < margin;
  return view;
}

// ------------------------------------------------------ deterministic planner

let cachedPlan = null;

/**
 * Pure deterministic flora plan over the 1024 x 1024 Ironfjord heightfield:
 *   - `trees`: ~2,200..2,700 conifers (`pine`), lower-valley birches (`birch`),
 *     and high-altitude snowline krummholz (`krummholz`).
 *   - `shrubs`: low frosted sub-alpine dwarf shrub clumps along wood edges.
 *   - `boulders`: ~240..270 granite/gneiss talus outcrops & ridge cover clusters.
 *   - `iceShelves`: ~50..64 glacial blue ice shelves hugging shallow fjord rims.
 */
export function fjordFloraPlan() {
  if (cachedPlan) return cachedPlan;
  const terrain = fjordTerrain();
  const { heights, water, kind, ground } = terrain;
  const rng = seededRandom(0xf102a71e);

  const trees = [];
  const shrubs = [];
  const boulders = [];
  const iceShelves = [];

  // Spatial hash for minimum spacing between trunks / boulders
  const taken = new Map();
  const CELL = 6;
  const isNear = (x, z, gap) => {
    const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const list = taken.get((gz + dz) * 256 + (gx + dx));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          if (Math.hypot(list[i][0] - x, list[i][1] - z) < gap) return true;
        }
      }
    }
    return false;
  };
  const markTaken = (x, z) => {
    const key = Math.floor(z / CELL) * 256 + Math.floor(x / CELL);
    let list = taken.get(key);
    if (!list) { list = []; taken.set(key, list); }
    list.push([x, z]);
  };

  // 1. Boreal conifer forests (y 26..48), lower-elevation birch groves (y 24..34),
  //    and wind-stunted snowline krummholz (y 48..58).
  const PITCH = 5.3;
  let nPine = 0, nBirch = 0, nKrumm = 0;
  for (let gz = Math.floor(36 / PITCH); gz * PITCH < SZ - 36; gz++) {
    for (let gx = Math.floor(36 / PITCH); gx * PITCH < SX - 36; gx++) {
      const jx = rng(), jz = rng(), roll = rng(), spRoll = rng(), hRoll = rng(), seed = Math.floor(rng() * 0x7fffffff);
      const x = Math.floor((gx + 0.1 + jx * 0.8) * PITCH);
      const z = Math.floor((gz + 0.1 + jz * 0.8) * PITCH);
      if (x < 36 || z < 36 || x >= SX - 36 || z >= SZ - 36) continue;
      const h = heights[z * SX + x];
      if (h < 25 || h > 58) continue;

      const px = x + 0.5, pz = z + 0.5;
      // High-altitude wind-stunted krummholz near the snowline (y 48..58)
      if (h >= 48) {
        if (nKrumm >= FJORD_FLORA_CAPS.krummholz) continue;
        const krummChance = 0.16 * (1 - smoothstep(49, 58, h)) + 0.06;
        if (roll >= krummChance || isNear(x, z, 4.6)) continue;
        if (!dryGroundAllowed(x, z, terrain, { siteMargin: 4, roadMargin: 5, maxSlope: 2 })) continue;
        // Skip pure blue glacier tongues
        if (fjordIceWeight(px, pz) > 0.52) continue;
        markTaken(x, z);
        nKrumm++;
        trees.push(Object.freeze({ species: 'krummholz', x, z, height: 4 + Math.floor(hRoll * 3), snowCap: true, seed }));
        continue;
      }

      // Main valley & slope woodland (y 25..48) weighted by fjordWoodDensity(x, z)
      const wd = fjordWoodDensity(px, pz);
      const chance = wd > 0.05 ? smoothstep(0.05, 0.42, wd) * 0.92 : (h <= 44 ? 0.048 : 0.025);
      if (roll >= chance || isNear(x, z, 3.2)) continue;
      if (!dryGroundAllowed(x, z, terrain, { siteMargin: 4, roadMargin: 4.8, maxSlope: 1 })) continue;
      if (fjordIceWeight(px, pz) > 0.45) continue;

      // Species choice: alpineBirch in lower fjord valleys & banks (y <= 34), nordicPine across slopes
      const birchBias = h <= 31 ? 0.32 : h <= 34 ? 0.22 : 0.04;
      if (spRoll < birchBias && nBirch < FJORD_FLORA_CAPS.birches) {
        markTaken(x, z);
        nBirch++;
        trees.push(Object.freeze({ species: 'birch', x, z, height: 6 + Math.floor(hRoll * 4), snowCap: false, seed }));
      } else if (nPine < FJORD_FLORA_CAPS.pines) {
        markTaken(x, z);
        nPine++;
        // Cap pine height at 13 so nordicPine uses half <= 2 (guaranteed 0 structural pins & fast meshing!)
        const coreBonus = wd > 0.65 ? 2 : wd > 0.35 ? 1 : 0;
        const height = Math.min(13, 7 + Math.floor(hRoll * 5) + coreBonus);
        trees.push(Object.freeze({ species: 'pine', x, z, height, snowCap: h >= 35, seed }));
      }
    }
  }

  // 2. Alpine granite boulder fields & scree outcrops (~240..270 boulders)
  const brng = seededRandom(0xb01de255);
  const BPITCH = 12;
  for (let gz = Math.floor(40 / BPITCH); gz * BPITCH < SZ - 40 && boulders.length < FJORD_FLORA_CAPS.boulders; gz++) {
    for (let gx = Math.floor(40 / BPITCH); gx * BPITCH < SX - 40 && boulders.length < FJORD_FLORA_CAPS.boulders; gx++) {
      const x = Math.floor((gx + 0.15 + brng() * 0.7) * BPITCH);
      const z = Math.floor((gz + 0.15 + brng() * 0.7) * BPITCH);
      const roll = brng(), rRoll = brng(), clusterRoll = brng(), seed = Math.floor(brng() * 0x7fffffff);
      const h = heights[z * SX + x];
      if (h < 26 || h > 66) continue;
      const px = x + 0.5, pz = z + 0.5;
      const nearOutcrop = FJORD_OUTCROPS.some((o) => Math.hypot(px - o.x, pz - o.z) < o.r + 28);
      const nearGlacier = fjordIceWeight(px, pz) > 0.12;
      const wd = fjordWoodDensity(px, pz);
      // Higher density on rocky talus slopes, ridges (y >= 35), outcrops & moraines; lighter in dense pine cores
      let chance = 0.065;
      if (nearOutcrop) chance += 0.28;
      if (nearGlacier) chance += 0.16;
      if (h >= 35 && h <= 58) chance += 0.07;
      if (wd > 0.55) chance *= 0.45;
      if (roll >= chance || isNear(x, z, 4.2)) continue;
      if (!dryGroundAllowed(x, z, terrain, { siteMargin: 5, roadMargin: 5.5, maxSlope: 2 })) continue;

      const radius = +(1.35 + rRoll * 1.15).toFixed(2);
      markTaken(x, z);
      boulders.push(Object.freeze({ x, z, radius, snow: h >= 32, seed }));

      // Optional companion scree boulder forming a natural 2-rock talus cluster
      if (clusterRoll < 0.48 && boulders.length < FJORD_FLORA_CAPS.boulders) {
        const ang = brng() * Math.PI * 2;
        const dist = 3.2 + brng() * 2.2;
        const cx = Math.round(x + Math.cos(ang) * dist);
        const cz = Math.round(z + Math.sin(ang) * dist);
        if (!isNear(cx, cz, 3.0) && dryGroundAllowed(cx, cz, terrain, { siteMargin: 5, roadMargin: 5.5, maxSlope: 2 })) {
          markTaken(cx, cz);
          boulders.push(Object.freeze({
            x: cx, z: cz, radius: +(1.2 + brng() * 0.85).toFixed(2),
            snow: heights[cz * SX + cx] >= 32, seed: Math.floor(brng() * 0x7fffffff),
          }));
        }
      }
    }
  }

  // 3. Low sub-alpine dwarf shrub clumps along forest fringes & valley flanks (y 25..40)
  const srng = seededRandom(0x5420b5ee);
  const SPITCH = 8.5;
  for (let gz = Math.floor(38 / SPITCH); gz * SPITCH < SZ - 38 && shrubs.length < FJORD_FLORA_CAPS.shrubs; gz++) {
    for (let gx = Math.floor(38 / SPITCH); gx * SPITCH < SX - 38 && shrubs.length < FJORD_FLORA_CAPS.shrubs; gx++) {
      const x = Math.floor((gx + 0.15 + srng() * 0.7) * SPITCH);
      const z = Math.floor((gz + 0.15 + srng() * 0.7) * SPITCH);
      const roll = srng(), size = srng(), tall = srng();
      const h = heights[z * SX + x];
      if (h < 25 || h > 41) continue;
      const wd = fjordWoodDensity(x + 0.5, z + 0.5);
      const chance = (wd > 0.04 && wd < 0.65) ? 0.32 : 0.035;
      if (roll >= chance || isNear(x, z, 2.6)) continue;
      if (!dryGroundAllowed(x, z, terrain, { siteMargin: 3, roadMargin: 4.2, maxSlope: 1 })) continue;
      const cells = [[0, 0, tall < 0.4 ? 2 : 1]];
      const extra = 1 + Math.floor(size * 3);
      const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]];
      const start = Math.floor(size * 4);
      for (let k = 0; k < extra; k++) {
        const [dx, dz] = dirs[(start + k) % 4];
        cells.push([dx, dz, 1]);
      }
      shrubs.push(Object.freeze({ x, z, cells: Object.freeze(cells.map((c) => Object.freeze(c))) }));
    }
  }

  // 4. Glacial blue ice shelves & coastal pack-ice floes hugging shallow fjord edges & coves ONLY
  const irng = seededRandom(0x1ce54e1f);
  const icePlaced = [];
  for (let z = 44; z < SZ - 44 && iceShelves.length < FJORD_FLORA_CAPS.iceShelves; z += 5) {
    for (let x = 350; x < SX - 350 && iceShelves.length < FJORD_FLORA_CAPS.iceShelves; x += 2) {
      const idx = z * SX + x;
      if (!water[idx] || kind[idx] === KIND.BRIDGE) continue;
      // Fast shoreline filter: require a dry neighbour within 3 cells
      const nearDry = !water[idx - 2] || !water[idx + 2] || !water[idx - SX * 2] || !water[idx + SX * 2];
      if (!nearDry) continue;
      if (inAnySiteBox(x, z, 5)) continue;
      const px = x + 0.5, pz = z + 0.5;
      if (inNavigableChannel(px, pz, 20)) continue;
      const wd = fjordWaterDist(px, pz);
      const depth = water[idx] + 1 - ground[idx];
      if (!(depth <= 4 || (wd > -2.8 && wd <= -0.1))) continue;
      if (icePlaced.some(([ix, iz]) => Math.hypot(x - ix, z - iz) < 14)) continue;
      if (irng() > 0.48) continue;
      const rx = +(2.2 + irng() * 2.0).toFixed(2);
      const rz = +(2.8 + irng() * 2.8).toFixed(2);
      icePlaced.push([x, z]);
      iceShelves.push(Object.freeze({ x, z, rx, rz, snowTop: irng() < 0.78 }));
    }
  }

  cachedPlan = Object.freeze({
    trees: Object.freeze(trees),
    shrubs: Object.freeze(shrubs),
    boulders: Object.freeze(boulders),
    iceShelves: Object.freeze(iceShelves),
    counts: Object.freeze({
      pines: nPine,
      birches: nBirch,
      krummholz: nKrumm,
      totalTrees: trees.length,
      shrubs: shrubs.length,
      boulders: boulders.length,
      iceShelves: iceShelves.length,
    }),
  });
  return cachedPlan;
}

// ------------------------------------------------------------ voxel builders

/** Wind-stunted alpine snowline spruce (compact half=1 crown -> guaranteed 0 structural pins). */
function plantKrummholz(safe, kit, tree) {
  const { x, z, height } = tree;
  const g = kit.top(x, z);
  if (kit.solid(x, g + 1, z)) return;
  const trunkH = Math.max(1, Math.min(2, height - 3));
  safe.fillAir(x, g + 1, z, x, g + trunkH, z, WOOD);
  const crownBase = g + trunkH;
  safe.fillAir(x - 1, crownBase, z - 1, x + 1, crownBase + 1, z + 1, PINE_LEAVES);
  safe.fillAir(x, crownBase + 2, z, x, g + height, z, PINE_LEAVES);
  safe.fillStrictAir(x, g + height + 1, z, x, g + height + 1, z, SAND);
}

/**
 * Grounded alpine granite boulder outcrop: uses `graniteBoulder(..., { snow: false })`
 * then anchors any overhang cells straight down to terrain and applies snow
 * dusting directly on top of solid boulder blocks (0 floating snow disks, 0 pins!).
 */
function plantBoulder(safe, kit, b) {
  const { x, z, radius, snow, seed } = b;
  const rng = seededRandom(seed);
  const g = kit.top(x, z);
  if (kit.solid(x, g + 1, z)) return false;
  graniteBoulder(safe, x, z, rng, { radius, snow: false });

  const rCeil = Math.ceil(radius) + 1;
  const maxY = Math.min(kit.SY - 2, g + Math.ceil(radius) + 2);
  for (let bz = z - rCeil; bz <= z + rCeil; bz++) {
    for (let bx = x - rCeil; bx <= x + rCeil; bx++) {
      if (inAnySiteBox(bx, bz, 0) || fastRoadClearance(bx + 0.5, bz + 0.5) < 4) continue;
      const bg = kit.top(bx, bz);
      // Find lowest and highest boulder stone voxel in this column above terrain
      let lo = Infinity, hi = -1, rockMat = STONE;
      for (let y = bg + 1; y <= maxY; y++) {
        const m = kit.get(bx, y, bz);
        if (m === STONE || m === DUST_ROCK) {
          if (y < lo) lo = y;
          if (y > hi) { hi = y; rockMat = m; }
        }
      }
      if (hi < 0) continue;
      // Ground underside gap if the ellipsoid rim extended over a downslope cell
      if (lo > bg + 1) safe.box(bx, bg + 1, bz, bx, lo - 1, bz, rockMat);
      // Natural snow cap resting directly on top of actual solid boulder rock
      if (snow && hi >= bg + 2 && !kit.solid(bx, hi + 1, bz)) {
        safe.set(bx, hi + 1, bz, SAND);
      }
    }
  }
  return true;
}

/**
 * Grounded glacial blue ice shelf / coastal pack-ice floe (`MC_CLAY` + `BB_SAND` frost crust).
 * Anchors every shallow ice column down to the fjord bed (`bed + 1 .. WATER_Y`)
 * so SupportField produces 0 structural pins, while skipping every dry cell,
 * SITE_BOX, bridge, and navigable waterway cell.
 */
function plantIceShelf(kit, shelf) {
  const { x: cx, z: cz, rx, rz, snowTop } = shelf;
  const { water, kind, ground } = kit.terrain;
  const x0 = Math.max(30, Math.floor(cx - rx));
  const x1 = Math.min(SX - 31, Math.ceil(cx + rx));
  const z0 = Math.max(30, Math.floor(cz - rz));
  const z1 = Math.min(SZ - 31, Math.ceil(cz + rz));
  let wrote = 0;

  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      const q = ((x + 0.5 - cx) / rx) ** 2 + ((z + 0.5 - cz) / rz) ** 2;
      if (q > 1) continue;
      if (inAnySiteBox(x, z, 1)) continue;
      const i = z * SX + x;
      if (!water[i] || kind[i] === KIND.BRIDGE) continue;
      const px = x + 0.5, pz = z + 0.5;
      if (inNavigableChannel(px, pz, 20)) continue;
      const depth = water[i] + 1 - ground[i];
      const wd = fjordWaterDist(px, pz);
      if (!(depth <= 4 || wd > -3.5)) continue;

      const bedY = ground[i];
      // Ground straight from shallow fjord bed to water surface (y = 22) -> 0 structural pins!
      kit.box(x, Math.max(1, bedY + 1), z, x, WATER_Y, z, MC_CLAY);
      if (snowTop && q < 0.55) kit.set(x, WATER_Y + 1, z, BB_SAND);
      wrote++;
    }
  }
  if (wrote > 0) kit.feature('ice-shelf', { x: cx + 0.5, z: cz + 0.5, rx, rz, cells: wrote });
  return wrote > 0;
}

// ---------------------------------------------------------------- main entry

/**
 * Plant all Ironfjord alpine flora, granite boulder fields, and glacial ice shelves.
 * Runs cleanly after site & dressing passes (fills air only on land; never overwrites
 * authored structures, SITE_BOXES, roads, runways, or the navigable fjord boat-lane).
 */
export function buildFjordFlora(kit) {
  const plan = fjordFloraPlan();
  const safe = guardedDryKit(kit, 2);
  const planted = { pines: 0, birches: 0, krummholz: 0, shrubs: 0, boulders: 0, iceShelves: 0 };

  // 1. Boreal conifer forests, birch groves & snowline krummholz
  for (let i = 0; i < plan.trees.length; i++) {
    const t = plan.trees[i];
    const g = kit.top(t.x, t.z);
    if (kit.solid(t.x, g + 1, t.z) || kit.solid(t.x, g + 2, t.z)) continue;
    const rng = seededRandom(t.seed);
    if (t.species === 'pine') {
      nordicPine(safe, t.x, t.z, t.height, rng, { snowCap: t.snowCap });
      planted.pines++;
    } else if (t.species === 'birch') {
      alpineBirch(safe, t.x, t.z, t.height, rng);
      planted.birches++;
    } else {
      plantKrummholz(safe, kit, t);
      planted.krummholz++;
    }
  }

  // 2. Alpine granite boulder fields & scree outcrops
  for (let i = 0; i < plan.boulders.length; i++) {
    if (plantBoulder(safe, kit, plan.boulders[i])) planted.boulders++;
  }

  // 3. Sub-alpine frosted dwarf shrub clumps
  for (let i = 0; i < plan.shrubs.length; i++) {
    const sh = plan.shrubs[i];
    let ok = false;
    for (let k = 0; k < sh.cells.length; k++) {
      const [dx, dz, h] = sh.cells[k];
      const cx = sh.x + dx, cz = sh.z + dz;
      if (inAnySiteBox(cx, cz, 0) || fastRoadClearance(cx + 0.5, cz + 0.5) < 3.5) continue;
      const g = kit.top(cx, cz);
      if (kit.isWater(cx, cz) || kit.solid(cx, g + 1, cz)) continue;
      safe.fillAir(cx, g + 1, cz, cx, g + h, cz, LEAVES);
      ok = true;
    }
    if (ok) planted.shrubs++;
  }

  // 4. Glacial blue ice shelves & coastal pack-ice floes (shallow rims only, 0 boat-lane writes)
  for (let i = 0; i < plan.iceShelves.length; i++) {
    if (plantIceShelf(kit, plan.iceShelves[i])) planted.iceShelves++;
  }

  const totalTrees = planted.pines + planted.birches + planted.krummholz;
  kit.feature('forest', { id: 'boreal-forest', name: 'Boreal spruce & alpine birch woods', trees: totalTrees, ...planted });
  return { ...planted, totalTrees };
}
