// Ironfjord roadside & coastal navigation infrastructure outside SITE_BOXES:
//   - Nordic timber/steel telegraph & power poles spaced cleanly along the paved
//     axis highway and major valley supply routes.
//   - High-visibility orange-tipped Arctic snow-marker poles (`TIMBER` + `ACCENT`
//     brøytestikker) lining mountain switchbacks (especially the climb up to F
//     Frostpeak Observatory) and fjord shore roads.
//   - Slatted Nordic timber alpine snow-fences with windward snowdrifts along
//     exposed upland ridges & road approaches.
//   - Concrete & steel cliff-edge guardrails along steep switchback drop-offs
//     and fjord bluff shoulders.
//   - Bed-anchored floating coastal marker buoys (port red / starboard naval-blue
//     with safety-orange spars) flanking the Nordhavn Shipyard inlet, boat cove
//     entrances, and bridge approaches — strictly outside the navigable boat-lane!
//
// Strict invariants:
//   - Zero writes inside any of the 15 SITE_BOXES, any road (roadClearance >= 2
//     for all roadside posts/props, zero writes on road cells), any runway glide
//     corridor, or the navigable fjord boat-lane.
//   - Block IDs imported ONLY from `../blocks.js` (zero circular imports).
//   - Every pole, fence bay, guardrail, and buoy is 6-connected & grounded (0 pins).

import {
  SAND, BB_SAND, CONCRETE, METAL, ACCENT, PLANK, PALE, RUST,
  TEAL_SIDING, TRUCK_RED, TIMBER, MC_GLOWSTONE,
} from '../blocks.js';
import { FJORD_PLAN } from '../fjord-plan.js';
import {
  SITE_BOXES, FJORD_ROAD_PLAN, FJORD_RUNWAYS, FJORD_CELL_KIND as KIND,
  fjordCentreX, fjordWaterDist, insideCombatArea,
} from '../fjord-terrain.js';
import { polylineAt, polylineLength } from '../frontier-terrain.js';
import { seededRandom } from './kit.js';
import { FJORD_DRESSING_KEEP_OUT } from './dressing.js';

const { sx: SX, sz: SZ } = FJORD_PLAN.dimensions;
const WATER_Y = FJORD_PLAN.river.surfaceY; // 22
const SITE_BOX_LIST = Object.freeze(Object.values(SITE_BOXES));

/** Patrol boat moorings (matches layout.js without importing layout.js). */
const BOAT_PADS = Object.freeze([
  [318.5, 272], [383.5, 620], [640.5, 404], [641.5, 703],
]);

/** Major routes carrying Nordic power / telegraph pole lines. */
const POLE_ROADS = new Set([
  'axis', 'hq-west-a', 'hq-west-b', 'warden-a', 'warden-b',
  'a-c', 'c-f', 'b-e', 'e-g', 'hq-east-f', 'hq-east-g', 'krag-f', 'krag-g',
  'skald-b', 'avalanche-f', 'north-loop', 'south-loop',
]);

/** Mountain switchbacks & alpine routes receiving dense Arctic snow-marker poles. */
const SWITCHBACK_ROADS = new Set(['c-f', 'hq-east-f', 'avalanche-f', 'krag-f']);
const SNOW_MARKER_ROADS = new Set([
  'axis', 'c-f', 'hq-east-f', 'avalanche-f', 'krag-f', 'hq-east-g', 'krag-g',
  'a-c', 'b-e', 'e-g', 'skald-b', 'hq-west-a', 'hq-west-b', 'north-loop', 'south-loop',
]);

/** Exposed upland & ridge approaches receiving timber alpine snow-fences. */
const SNOW_FENCE_ROADS = new Set([
  'axis', 'c-f', 'hq-east-f', 'hq-east-g', 'hq-west-b', 'krag-f', 'warden-b',
  'north-loop', 'south-loop',
]);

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

function nearDressing(px, pz, extra = 1) {
  for (let i = 0; i < FJORD_DRESSING_KEEP_OUT.length; i++) {
    const k = FJORD_DRESSING_KEEP_OUT[i];
    const r = k.r + extra;
    if (Math.abs(px - k.x) < r && Math.abs(pz - k.z) < r && Math.hypot(px - k.x, pz - k.z) < r) {
      return true;
    }
  }
  return false;
}

/** True when dry verge cell (x, z) is clean for a roadside post/fence/guardrail. */
function vergeOpen(kit, x, z, { minRoad = 2.1, siteMargin = 1 } = {}) {
  if (x < 30 || z < 30 || x >= SX - 30 || z >= SZ - 30) return false;
  if (!insideCombatArea(x + 0.5, z + 0.5)) return false;
  if (inAnySiteBox(x, z, siteMargin)) return false;
  if (inRunwayCorridor(x, 38)) return false;
  const { kind, water, roadIndex } = kit.terrain;
  const idx = z * SX + x;
  if (water[idx] || kind[idx] !== KIND.GROUND || roadIndex[idx]) return false;
  const px = x + 0.5, pz = z + 0.5;
  if (fastRoadClearance(px, pz) < minRoad) return false;
  if (nearDressing(px, pz, 1)) return false;
  const g = kit.top(x, z);
  return !kit.solid(x, g + 1, z);
}

// ------------------------------------------- verified coastal marker buoys

/**
 * 24 pre-verified coastal navigation buoys framing the Nordhavn Shipyard
 * harbor inlet, north/south bridge & viaduct/hydro approaches, and protected
 * boat coves. Every spot is >= 14.4 m off the boat-lane, >= 40 m off patrol
 * boat pads, and >= 3 m outside all SITE_BOXES.
 */
const COASTAL_BUOYS = Object.freeze([
  // Nordhavn Shipyard harbor inlet channel gates (port red / starboard blue)
  { id: 'buoy-inlet-n1',   x: 427, z: 336, side: 'starboard', lit: true },
  { id: 'buoy-inlet-s1',   x: 405, z: 358, side: 'port',      lit: true },
  { id: 'buoy-inlet-n2',   x: 390, z: 305, side: 'starboard', lit: false },
  { id: 'buoy-inlet-s2',   x: 369, z: 326, side: 'port',      lit: false },
  // North Bridge approaches
  { id: 'buoy-nbridge-nw', x: 499, z: 84,  side: 'port',      lit: false },
  { id: 'buoy-nbridge-ne', x: 532, z: 83,  side: 'starboard', lit: false },
  { id: 'buoy-nbridge-sw', x: 493, z: 130, side: 'port',      lit: false },
  { id: 'buoy-nbridge-se', x: 527, z: 134, side: 'starboard', lit: false },
  // Valkyrie Viaduct outer approaches (outside viaduct SITE_BOX z=164..308)
  { id: 'buoy-viaduct-nw', x: 474, z: 154, side: 'port',      lit: false },
  { id: 'buoy-viaduct-ne', x: 530, z: 154, side: 'starboard', lit: false },
  { id: 'buoy-viaduct-sw', x: 488, z: 322, side: 'port',      lit: true },
  { id: 'buoy-viaduct-se', x: 546, z: 322, side: 'starboard', lit: false },
  // Glacier Hydro outer approaches (outside hydro SITE_BOX z=716..860)
  { id: 'buoy-hydro-nw',   x: 478, z: 704, side: 'port',      lit: true },
  { id: 'buoy-hydro-ne',   x: 532, z: 704, side: 'starboard', lit: false },
  { id: 'buoy-hydro-sw',   x: 496, z: 874, side: 'port',      lit: false },
  { id: 'buoy-hydro-se',   x: 550, z: 874, side: 'starboard', lit: false },
  // South Bridge approaches
  { id: 'buoy-sbridge-nw', x: 497, z: 891, side: 'port',      lit: false },
  { id: 'buoy-sbridge-ne', x: 533, z: 893, side: 'starboard', lit: false },
  { id: 'buoy-sbridge-sw', x: 492, z: 942, side: 'port',      lit: false },
  { id: 'buoy-sbridge-se', x: 525, z: 945, side: 'starboard', lit: false },
  // Protected central basin & SE Borealis cove mouths
  { id: 'buoy-swcove-n',   x: 416, z: 596, side: 'port',      lit: false },
  { id: 'buoy-necove-s',   x: 608, z: 428, side: 'starboard', lit: false },
  { id: 'buoy-secove-n',   x: 610, z: 660, side: 'starboard', lit: false },
  { id: 'buoy-secove-s',   x: 598, z: 684, side: 'port',      lit: false },
].map((b) => Object.freeze(b)));

// ------------------------------------------------------------ prop builders

/**
 * Nordic power / telegraph pole with orthogonal cross-arm (0 pins):
 *   - Paved axis: 8 m `TIMBER` + `METAL` cap pole, 3-voxel `PLANK` cross-arm
 *     at `g+7`, and twin `PALE` porcelain insulators at `g+8`.
 *   - Gravel supply routes: 7 m `TIMBER` pole with 3-voxel `TIMBER` cross-arm at `g+6`.
 */
function buildTelegraphPole(kit, x, z, nx, nz, isAxis) {
  if (!vergeOpen(kit, x, z, { minRoad: 3.1, siteMargin: 2 })) return false;
  // Cross-arm spans 1 voxel perpendicular to the road along cardinal axis of (nx, nz)
  const armX = Math.abs(nx) >= Math.abs(nz) ? 1 : 0;
  const armZ = armX ? 0 : 1;
  // Verify cross-arm tips also respect SITE_BOXES & roadClearance >= 2.0
  for (const s of [-1, 1]) {
    const ax = x + armX * s, az = z + armZ * s;
    if (inAnySiteBox(ax, az, 0) || fastRoadClearance(ax + 0.5, az + 0.5) < 2.0) return false;
    if (kit.terrain.roadIndex[az * SX + ax]) return false;
  }
  const g = kit.top(x, z);
  const h = isAxis ? 8 : 7;
  const armY = g + h - 1;
  kit.box(x, g + 1, z, x, g + h - 1, z, TIMBER);
  kit.set(x, g + h, z, isAxis ? METAL : TIMBER);
  for (const s of [-1, 1]) {
    const ax = x + armX * s, az = z + armZ * s;
    kit.set(ax, armY, az, isAxis ? PLANK : TIMBER);
    if (isAxis) kit.set(ax, armY + 1, az, PALE);
  }
  return true;
}

/** High-visibility orange-tipped Nordic snow-marker pole (`TIMBER` + `ACCENT`). */
function buildSnowMarker(kit, x, z, tall) {
  if (!vergeOpen(kit, x, z, { minRoad: 2.1, siteMargin: 1 })) return false;
  const g = kit.top(x, z);
  if (tall) {
    kit.box(x, g + 1, z, x, g + 2, z, TIMBER);
    kit.set(x, g + 3, z, ACCENT);
  } else {
    kit.set(x, g + 1, z, TIMBER);
    kit.set(x, g + 2, z, ACCENT);
  }
  return true;
}

/**
 * Grounded slatted alpine snow-fence along a road verge + subtle windward drift.
 * Places full grounded `TIMBER` posts every 3rd cell AND at every height step
 * (`g !== prevG || g !== nextG`) so horizontal `PLANK` rails never float (0 pins).
 */
function buildSnowFence(kit, cells, outNx, outNz) {
  const valid = [];
  for (let i = 0; i < cells.length; i++) {
    const [x, z] = cells[i];
    if (!vergeOpen(kit, x, z, { minRoad: 3.0, siteMargin: 2 })) continue;
    valid.push([x, z, kit.top(x, z)]);
  }
  if (valid.length < 4) return false;
  for (let i = 0; i < valid.length; i++) {
    const [x, z, g] = valid[i];
    const prev = i > 0 ? valid[i - 1] : null;
    const next = i + 1 < valid.length ? valid[i + 1] : null;
    const adjacentPrev = prev && (Math.abs(prev[0] - x) + Math.abs(prev[1] - z) === 1) && prev[2] === g;
    const adjacentNext = next && (Math.abs(next[0] - x) + Math.abs(next[1] - z) === 1) && next[2] === g;
    const isPost = (i % 3 === 0) || !adjacentPrev || !adjacentNext;
    if (isPost) {
      kit.box(x, g + 1, z, x, g + 2, z, TIMBER);
    } else {
      // Slatted rail at g+2 connected face-to-face to adjacent grounded posts (span <= 2 <= 4 -> 0 pins)
      kit.set(x, g + 2, z, PLANK);
    }
    // Windward snowdrift tucked 1 m behind the fence
    if ((i & 1) === 0) {
      const dx = x + Math.round(outNx), dz = z + Math.round(outNz);
      if (vergeOpen(kit, dx, dz, { minRoad: 3.5, siteMargin: 2 })) {
        const dg = kit.top(dx, dz);
        kit.set(dx, dg + 1, dz, (i & 2) ? SAND : BB_SAND);
      }
    }
  }
  kit.feature('cover', { cover: 'snow-fence', x: valid[0][0] + 0.5, z: valid[0][1] + 0.5, height: 2 });
  return true;
}

/**
 * Grounded concrete/steel cliff-edge guardrail along a steep road shoulder.
 * Continuous `CONCRETE` curb (`g+1`) with `METAL` upright posts & `ACCENT`
 * reflector markers at `g+2` every 4th cell (100% grounded -> 0 pins).
 */
function buildCliffGuardrail(kit, cells) {
  const valid = [];
  for (let i = 0; i < cells.length; i++) {
    const [x, z] = cells[i];
    if (!vergeOpen(kit, x, z, { minRoad: 2.1, siteMargin: 1 })) continue;
    valid.push([x, z, kit.top(x, z)]);
  }
  if (valid.length < 3) return false;
  for (let i = 0; i < valid.length; i++) {
    const [x, z, g] = valid[i];
    const prev = i > 0 ? valid[i - 1] : null;
    const next = i + 1 < valid.length ? valid[i + 1] : null;
    const flatCont = prev && next
      && (Math.abs(prev[0] - x) + Math.abs(prev[1] - z) === 1) && prev[2] === g
      && (Math.abs(next[0] - x) + Math.abs(next[1] - z) === 1) && next[2] === g;
    // Grounded curb block on every cell
    kit.set(x, g + 1, z, CONCRETE);
    if (i % 4 === 0 || !flatCont) {
      kit.set(x, g + 2, z, (i % 8 === 0) ? ACCENT : METAL);
    } else {
      kit.set(x, g + 2, z, RUST);
    }
  }
  kit.feature('cover', { cover: 'guardrail', x: valid[0][0] + 0.5, z: valid[0][1] + 0.5, height: 2 });
  return true;
}

/**
 * Bed-anchored coastal marker buoy in open fjord water outside the boat-lane:
 * vertical `RUST` anchor chain from `bed + 1` to `WATER_Y - 1`, `METAL` base
 * float at `WATER_Y`, painted hull (`TRUCK_RED` port / `TEAL_SIDING` starboard)
 * at `WATER_Y + 1`, `ACCENT` spar at `WATER_Y + 2`, and optional top beacon.
 * Pure vertical column anchored to solid fjord bed -> 0 structural pins!
 */
function buildCoastalBuoy(kit, b) {
  const { x, z, side, lit } = b;
  const { water, kind, ground } = kit.terrain;
  if (inAnySiteBox(x, z, 2)) return false;
  const idx = z * SX + x;
  if (!water[idx] || kind[idx] === KIND.BRIDGE) return false;
  const px = x + 0.5, pz = z + 0.5;
  if (boatLaneOffset(px, pz) < 13.5) return false;
  if (BOAT_PADS.some(([bx, bz]) => Math.hypot(px - bx, pz - bz) < 18)) return false;
  const bedY = ground[idx];
  kit.box(x, Math.max(1, bedY + 1), z, x, WATER_Y - 1, z, RUST);
  kit.set(x, WATER_Y, z, METAL);
  kit.set(x, WATER_Y + 1, z, side === 'port' ? TRUCK_RED : TEAL_SIDING);
  kit.set(x, WATER_Y + 2, z, ACCENT);
  if (lit) kit.set(x, WATER_Y + 3, z, MC_GLOWSTONE);
  kit.feature('buoy', { id: b.id, x: px, y: WATER_Y + (lit ? 4 : 3), z: pz, side });
  return true;
}

/** True when terrain outside (px, pz) along outward normal (ox, oz) drops steeply or meets fjord water. */
function isCliffShoulder(kit, px, pz, ox, oz) {
  const x0 = Math.floor(px), z0 = Math.floor(pz);
  if (x0 < 30 || z0 < 30 || x0 >= SX - 30 || z0 >= SZ - 30) return false;
  const { heights, water } = kit.terrain;
  const h0 = heights[z0 * SX + x0];
  for (const dist of [4, 7]) {
    const sx = Math.max(0, Math.min(SX - 1, Math.floor(px + ox * dist)));
    const sz = Math.max(0, Math.min(SZ - 1, Math.floor(pz + oz * dist)));
    const si = sz * SX + sx;
    if (water[si] || h0 - heights[si] >= 3) return true;
  }
  return fjordWaterDist(px + ox * 5, pz + oz * 5) < 2;
}

/** Deduplicate consecutive integer cells along a road offset sample. */
function dedupCells(rawCells) {
  const out = [];
  for (let i = 0; i < rawCells.length; i++) {
    const c = rawCells[i];
    if (out.length && out[out.length - 1][0] === c[0] && out[out.length - 1][1] === c[1]) continue;
    out.push(c);
  }
  return out;
}

// ---------------------------------------------------------------- main entry

/**
 * Author all Ironfjord roadside infrastructure & coastal navigation buoys:
 *   - Telegraph & power poles along major roads
 *   - High-visibility orange-tipped Arctic snow-marker poles
 *   - Timber alpine snow-fences along windward ridges
 *   - Concrete/steel cliff-edge guardrails
 *   - Bed-anchored floating coastal marker buoys (outside boat-lane!)
 */
export function buildFjordRoadside(kit) {
  const rng = seededRandom(0xf1020ad5);
  const stats = { poles: 0, snowMarkers: 0, snowFences: 0, guardrails: 0, buoys: 0 };
  const placedPoles = [];
  const nearPole = (x, z, gap = 14) => placedPoles.some(([px, pz]) => Math.hypot(x - px, z - pz) < gap);

  for (let r = 0; r < FJORD_ROAD_PLAN.length; r++) {
    const road = FJORD_ROAD_PLAN[r];
    const length = polylineLength(road.points);
    const half = road.width / 2;
    const isAxis = road.id === 'axis';
    const isSwitchback = SWITCHBACK_ROADS.has(road.id);

    // 1. Telegraph / power poles spaced cleanly along major routes
    if (POLE_ROADS.has(road.id)) {
      const step = isAxis ? 22 : (road.id === 'north-loop' || road.id === 'south-loop') ? 42 : 26;
      const side = (r & 1) === 0 ? 1 : -1;
      for (let s = 12; s < length - 12; s += step) {
        const p = polylineAt(road.points, s);
        const nx = -p.dz * side, nz = p.dx * side;
        const off = half + 3.6;
        const cx = Math.floor(p.x + nx * off);
        const cz = Math.floor(p.z + nz * off);
        if (nearPole(cx, cz, 16)) continue;
        if (buildTelegraphPole(kit, cx, cz, nx, nz, isAxis)) {
          placedPoles.push([cx, cz]);
          stats.poles++;
        }
      }
    }

    // 2. High-visibility orange-tipped Arctic snow-marker poles (brøytestikker)
    if (SNOW_MARKER_ROADS.has(road.id)) {
      const step = isSwitchback ? 14 : 22;
      let alt = 0;
      for (let s = 10; s < length - 10; s += step, alt++) {
        const p = polylineAt(road.points, s);
        const sides = isSwitchback ? [-1, 1] : [alt % 2 === 0 ? 1 : -1];
        for (const side of sides) {
          const nx = -p.dz * side, nz = p.dx * side;
          const off = half + 2.5;
          const cx = Math.floor(p.x + nx * off);
          const cz = Math.floor(p.z + nz * off);
          if (nearPole(cx, cz, 5)) continue;
          const h = kit.top(cx, cz);
          if (buildSnowMarker(kit, cx, cz, isSwitchback || h >= 38)) {
            placedPoles.push([cx, cz]);
            stats.snowMarkers++;
          }
        }
      }
    }

    // 3. Concrete/steel cliff-edge guardrails wherever terrain drops sharply off a shoulder
    for (const side of [-1, 1]) {
      let run = [];
      for (let s = 8; s < length - 8; s += 1) {
        const p = polylineAt(road.points, s);
        const ox = -p.dz * side, oz = p.dx * side;
        const off = half + 2.5;
        const sx = p.x + ox * off, sz = p.z + oz * off;
        const cx = Math.floor(sx), cz = Math.floor(sz);
        const cliff = isCliffShoulder(kit, sx, sz, ox, oz) && vergeOpen(kit, cx, cz, { minRoad: 2.1, siteMargin: 1 });
        if (cliff) {
          run.push([cx, cz]);
        } else if (run.length) {
          if (run.length >= 4 && buildCliffGuardrail(kit, dedupCells(run))) stats.guardrails++;
          run = [];
        }
      }
      if (run.length >= 4 && buildCliffGuardrail(kit, dedupCells(run))) stats.guardrails++;
    }

    // 4. Timber alpine snow-fences along exposed windward ridges & high approaches
    if (SNOW_FENCE_ROADS.has(road.id)) {
      let nextFence = 26 + rng() * 32;
      for (let s = 18; s < length - 24; s += 4) {
        if (s < nextFence) continue;
        const p = polylineAt(road.points, s);
        const side = rng() < 0.5 ? 1 : -1;
        const ox = -p.dz * side, oz = p.dx * side;
        const checkX = Math.floor(p.x + ox * (half + 5.2));
        const checkZ = Math.floor(p.z + oz * (half + 5.2));
        if (checkX < 34 || checkZ < 34 || checkX >= SX - 34 || checkZ >= SZ - 34) continue;
        // Prefer exposed windward uplands & elevated approaches (y >= 32)
        if (kit.top(checkX, checkZ) < 32) continue;
        nextFence = s + 64 + rng() * 56;
        const runLen = 11 + Math.floor(rng() * 7);
        const raw = [];
        for (let k = 0; k < runLen && s + k < length - 8; k++) {
          const q = polylineAt(road.points, s + k);
          const qx = -q.dz * side, qz = q.dx * side;
          raw.push([Math.floor(q.x + qx * (half + 5.2)), Math.floor(q.z + qz * (half + 5.2))]);
        }
        if (buildSnowFence(kit, dedupCells(raw), ox, oz)) stats.snowFences++;
      }
    }
  }

  // 5. Bed-anchored coastal marker buoys outside boat-lane & SITE_BOXES
  for (let i = 0; i < COASTAL_BUOYS.length; i++) {
    if (buildCoastalBuoy(kit, COASTAL_BUOYS[i])) stats.buoys++;
  }

  kit.feature('roadside-summary', { ...stats });
  return stats;
}
