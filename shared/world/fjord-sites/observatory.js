// Flag F, Frostpeak Observatory (738, 248, y = 52): high-altitude Nordic arctic
// summit weather, early-warning radar & alpine cableway command station perched
// on the snowy north-east massif overlooking the entire Ironfjord battlefield.
//
// Strictly contained inside SITE_BOXES.observatory (656..816, 168..328).
// Keeps all 5 approach roads (hq-east-f, c-f, avalanche-f, krag-f, north-loop),
// Flag F (738, 248), supply cache (734.5, 252.5), flag-F-jeep pad (728.5, 226.5)
// and all 12 flag spawns completely unobstructed.
//
// Generator code: import block IDs ONLY from `../blocks.js`.

import {
  AIR, ACCENT, ASPHALT, BARRICADE, BB_SAND, BUS_YELLOW, COBBLE_WALL, CONCRETE,
  CORRUGATED_STEEL, DUST_CRATE, DUST_SANDSTONE, DUST_WOOD, GLASS, GRAVEL,
  MC_GLOWSTONE, MC_WOOL_RED, MC_WOOL_WHITE, METAL, MOLTEN, PALE, PLANK,
  ROOFLIGHT, RUST, SAND, SCORCHED_EARTH, SOOT_BRICK, TEAL_SIDING, TERRACOTTA_ROOF,
  TIMBER, TRUCK_RED, WHITE_PLASTER,
} from '../blocks.js';
import { SITE_BOXES } from '../fjord-terrain.js';
import {
  FJORD_PALETTE, concreteBunker, nordicBuilding, seededRandom, snowDrift,
  steepGableRoof,
} from './kit.js';
import {
  arcticTruck, concreteBarrier, fuelTankHoriz, furnishBunk, furnishConsole,
  furnishCrateShelf, furnishFurnaceHearth, furnishTable, furnishWorkbench,
  graniteBoulder, nordicPine, paintedRing, sandbagNest, shippingContainer,
  supplyCrates, transformerRack, wreckHeli,
} from './props.js';
import { roadClearance } from './plan.js';

const BOX = SITE_BOXES.observatory;
const FLOOR_Y = 52;
const SNAP = 0.125;
const snap = (v) => Math.round(v / SNAP) * SNAP + 0;

/**
 * Authoritative geometry constants for Frostpeak Observatory. Shared 1:1 by
 * `shapes/observatory.js` and `public/js/engine/mesh-pieces/sites/fjord-observatory.js`
 * so collision twins and procedural mesh pieces match exactly.
 */
export const OBSERVATORY_LAYOUT = Object.freeze({
  box: BOX,
  floorY: FLOOR_Y,
  flag: Object.freeze({ x: 738, z: 248 }),
  jeep: Object.freeze({ x: 728.5, z: 226.5 }),
  dome: Object.freeze({
    cx: 762,
    cz: 219,
    fx: 762,
    fz: 219,
    drumR: 7.0,
    floorY: FLOOR_Y,
    drumTop: FLOOR_Y + 9, // y = 61 (2-storey enterable rotunda)
    domeBaseY: FLOOR_Y + 10, // y = 62 (smooth revolved patinated copper dome)
    domeTopY: FLOOR_Y + 18,  // y = 70 (dome crown + ROOFLIGHT oculus)
    finialTopY: FLOOR_Y + 23, // y = 75 (anemometer mast + aviation beacon)
    // 3 whole-metre round geodesic copper tiers on integer axis (762, 219):
    // exact 1.0 m shell thickness matches revolveShellParts 1:1 (~60 distinct shapes, Gate G1 0.00% holes!)
    tiers: Object.freeze([
      Object.freeze({ r: 6.0, y0: 0, y1: 3 }),
      Object.freeze({ r: 4.0, y0: 3, y1: 6 }),
      Object.freeze({ r: 2.0, y0: 6, y1: 8 }),
    ]),
  }),
  radar: Object.freeze({
    cx: 715.5,
    cz: 216.5,
    fx: 715,
    fz: 216,
    baseY: FLOOR_Y,
    topY: FLOOR_Y + 30, // y = 82 (top solid METAL mount voxel; air above at y=83, 84)
    midDeckY: FLOOR_Y + 12, // y = 64
    topDeckY: FLOOR_Y + 26, // y = 78
    baseHalf: 3,
    topHalf: 1,
  }),
  terminal: Object.freeze({
    minX: 696, maxX: 710, minZ: 236, maxZ: 252,
    deckMinX: 693, deckMaxX: 695,
    floorY: FLOOR_Y,
    eave: FLOOR_Y + 9, // y = 61
    bullwheel: Object.freeze({ x: 699.5, y: FLOOR_Y + 8.5, z: 244.5, r: 2.5 }),
  }),
  pylons: Object.freeze([
    // Identical dy = -4 m drop per 14 m span (61.5 -> 57.5 -> 53.5) lets Span 2 reuse 100% of Span 1's cable shapes!
    Object.freeze({ id: 'frostpeak-pylon-upper', fx: 682, fz: 244, cx: 682.5, cz: 244.5, baseY: 50, height: 9, armSpan: 3 }),
    Object.freeze({ id: 'frostpeak-pylon-lower', fx: 668, fz: 244, cx: 668.5, cz: 244.5, baseY: 43, height: 12, armSpan: 3 }),
  ]),
  cableZs: Object.freeze([241.5, 247.5]),
  barracks: Object.freeze({
    minX: 758, maxX: 778, minZ: 256, maxZ: 270,
    floorY: FLOOR_Y, eave: FLOOR_Y + 8,
  }),
  solarium: Object.freeze({
    minX: 752, maxX: 758, minZ: 258, maxZ: 268,
    floorY: FLOOR_Y, roofY: FLOOR_Y + 5,
  }),
  bunker: Object.freeze({
    minX: 758, maxX: 774, minZ: 275, maxZ: 283,
    corridorMinX: 764, corridorMaxX: 769, corridorMinZ: 271, corridorMaxZ: 274,
    floorY: FLOOR_Y, height: 4,
  }),
  helipad: Object.freeze({ cx: 740.5, cz: 214.5, r: 6.5, y: FLOOR_Y }),
  aa: Object.freeze({ x: 734, z: 282, y: FLOOR_Y }),
  wreckHeli: Object.freeze({ x: 701, z: 226, y: FLOOR_Y }),
  truck: Object.freeze({ x: 774, z: 252, y: FLOOR_Y }),
});

/**
 * Authoritative radar event specification for `radar-observatory` (Flag F)
 * consumed by `shared/map-events/radar.js` (`@engine-limits`).
 * - Mount stands on plain unshaped solid METAL voxel `(715, 82, 216)` with air at `y = 83, 84`.
 * - Topple hinges on north face (`z = 213`) and falls north (`dir: [0, -1]`) down open snow slope,
 *   completely clear of Flag F, roads, jeep pad, spawns, and buildings.
 */
export const OBSERVATORY_RADAR_SPEC = Object.freeze({
  id: 'radar-observatory',
  flag: 'F',
  name: 'Frostpeak Radar',
  x: OBSERVATORY_LAYOUT.radar.cx,
  z: OBSERVATORY_LAYOUT.radar.cz,
  baseY: OBSERVATORY_LAYOUT.radar.baseY,
  topY: OBSERVATORY_LAYOUT.radar.topY,
  box: Object.freeze({
    x0: OBSERVATORY_LAYOUT.radar.fx - 3,
    y0: OBSERVATORY_LAYOUT.radar.baseY + 1,
    z0: OBSERVATORY_LAYOUT.radar.fz - 3,
    x1: OBSERVATORY_LAYOUT.radar.fx + 3,
    y1: OBSERVATORY_LAYOUT.radar.topY,
    z1: OBSERVATORY_LAYOUT.radar.fz + 3,
  }),
  anchor: Object.freeze({
    x: OBSERVATORY_LAYOUT.radar.cx,
    y: OBSERVATORY_LAYOUT.radar.topY,
    z: OBSERVATORY_LAYOUT.radar.cz,
  }),
  mount: Object.freeze({
    x: OBSERVATORY_LAYOUT.radar.cx,
    y: OBSERVATORY_LAYOUT.radar.topY + 1,
    z: OBSERVATORY_LAYOUT.radar.cz,
    scale: 1.2,
  }),
  blocks: Object.freeze([METAL, RUST, CONCRETE, PALE, TRUCK_RED, ACCENT, MC_GLOWSTONE]),
  topple: Object.freeze({
    hinge: Object.freeze([OBSERVATORY_LAYOUT.radar.cx, OBSERVATORY_LAYOUT.radar.baseY + 1, OBSERVATORY_LAYOUT.radar.fz - 3]),
    dir: Object.freeze([0, -1]),
    minRise: 3,
  }),
  chunkCap: 12,
  domeBox: Object.freeze({
    x0: 753, y0: FLOOR_Y + 1, z0: 210, x1: 772, y1: OBSERVATORY_LAYOUT.dome.finialTopY, z1: 229,
  }),
});

/** True when (x, z) lies strictly inside SITE_BOXES.observatory with optional inset. */
function inSite(x, z, pad = 0) {
  return x >= BOX.minX + pad && x <= BOX.maxX - pad && z >= BOX.minZ + pad && z <= BOX.maxZ - pad;
}

/**
 * Place a 6-connected voxel skeleton along the exact parabolic rope polyline
 * rasterized by `lattice-parts.js` (`kind: 'rope'`). Stepping at fine intervals
 * along the snapped segment chords guarantees every cell is both structurally
 * face-connected (0 pins) and crossed by the rope tube (0 orphaned cube beads).
 */
function placeRopeSkeleton(kit, a, b, sag, segments, mat) {
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    pts.push([
      snap(a[0] + (b[0] - a[0]) * t),
      snap(a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t)),
      snap(a[2] + (b[2] - a[2]) * t),
    ]);
  }
  let prev = null;
  for (let i = 0; i < segments; i++) {
    const p = pts[i], q = pts[i + 1];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    const steps = Math.max(4, Math.ceil(len * 16));
    for (let s = 0; s <= steps; s++) {
      const u = s / steps;
      const x = Math.floor(p[0] + (q[0] - p[0]) * u);
      const y = Math.floor(p[1] + (q[1] - p[1]) * u);
      const z = Math.floor(p[2] + (q[2] - p[2]) * u);
      if (prev && (prev[0] !== x || prev[1] !== y || prev[2] !== z)) {
        // Ensure 6-connected face adjacency if a step crosses a corner simultaneously
        const manhattan = Math.abs(x - prev[0]) + Math.abs(y - prev[1]) + Math.abs(z - prev[2]);
        if (manhattan > 1) {
          kit.set(x, prev[1], prev[2], mat);
          if (Math.abs(y - prev[1]) + Math.abs(z - prev[2]) > 1) kit.set(x, y, prev[2], mat);
        }
      }
      kit.set(x, y, z, mat);
      prev = [x, y, z];
    }
  }
}

// ------------------------------------------------ 1. Geodesic Observatory Dome

function buildObservatoryDome(kit) {
  const { cx, cz, fx, fz, drumR, floorY, drumTop, domeBaseY, domeTopY, finialTopY, tiers } = OBSERVATORY_LAYOUT.dome;
  const rInt = Math.ceil(drumR);

  // 1a. Grounded circular stone/concrete plinth & floor slab
  const rPlinth = drumR + 0.9;
  for (let z = Math.floor(cz - rPlinth); z <= Math.ceil(cz + rPlinth); z++) {
    for (let x = Math.floor(cx - rPlinth); x <= Math.ceil(cx + rPlinth); x++) {
      const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
      if (d > rPlinth) continue;
      const g = Math.min(kit.bed(x, z), kit.top(x, z));
      const mat = d > drumR - 0.6 ? DUST_SANDSTONE : CONCRETE;
      kit.box(x, Math.max(1, g), z, x, floorY, z, mat);
      kit.clear(x, floorY + 1, z, x, domeBaseY + 10, z);
    }
  }

  // 1b. Two-storey cylindrical rotunda drum (y = 53..61)
  // Lower cobble plinth course (y=53..54), chalk-white plaster walls (y=55..60), cornice ring (y=61)
  kit.cylinder(cx, cz, drumR, floorY + 1, floorY + 2, COBBLE_WALL, true);
  kit.cylinder(cx, cz, drumR, floorY + 3, drumTop - 1, WHITE_PLASTER, true);
  kit.cylinder(cx, cz, drumR, floorY + 5, floorY + 5, TIMBER, true); // belt course between levels
  kit.cylinder(cx, cz, drumR + 0.35, drumTop, drumTop, DUST_SANDSTONE, true); // upper stone cornice

  // Cardinal walls for integer center (762, 219) and drumR = 7.0 sit symmetrically at:
  // x in [755..768] (|x + 0.5 - 762| = 6.5 <= 7.0) and z in [212..225] (|z + 0.5 - 219| = 6.5 <= 7.0)!
  const wX = fx - 7; // 755
  const eX = fx + 6; // 768
  const nZ = fz - 7; // 212
  const sZ = fz + 6; // 225

  // Dressed granite pilasters flanking each cardinal bay (y=53..61)
  for (const [px, pz] of [
    [fx - 3, nZ], [fx + 2, nZ], [fx - 3, sZ], [fx + 2, sZ],
    [wX, fz - 3], [wX, fz + 2], [eX, fz - 3], [eX, fz + 2],
  ]) {
    kit.box(px, floorY + 1, pz, px, drumTop, pz, DUST_SANDSTONE);
  }

  // Upper observation gallery ring floor at y = 57 (floorY + 5), leaving a grand open central atrium (r < 3.5)
  for (let z = nZ + 1; z <= sZ - 1; z++) {
    for (let x = wX + 1; x <= eX - 1; x++) {
      const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
      if (d >= 3.4 && d <= drumR - 0.9) kit.set(x, floorY + 5, z, PLANK);
    }
  }
  // Inner gallery steel safety handrail around the central telescope atrium (y = 58)
  for (let z = fz - 4; z <= fz + 3; z++) {
    for (let x = fx - 4; x <= fx + 3; x++) {
      const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
      if (d >= 3.4 && d <= 4.3 && kit.solid(x, floorY + 5, z)) {
        kit.set(x, floorY + 6, z, RUST);
      }
    }
  }
  // Four grounded timber/stone structural columns tying upper gallery ring solidly to floor (0 pins)
  // North pair shifted 1 m south (z = fz - 3) so the north interior staircase corridor (z = 214..215) is 100% open!
  for (const [colX, colZ] of [[fx - 5, fz - 3], [fx + 4, fz - 3], [fx - 4, fz + 3], [fx + 3, fz + 3]]) {
    kit.box(colX, floorY + 1, colZ, colX, drumTop, colZ, TIMBER);
  }

  // Walkable 5-step interior staircase along inner north wall (rising +x from x=759..763, y=53..57, z=214..215
  // so top step at x=763, y=57 climbs 57.0->58.0 flush onto the solid upper gallery landing at x=764, y=57!)
  kit.clear(fx - 3, floorY + 5, fz - 5, fx + 1, floorY + 8, fz - 4);
  for (let s = 0; s < 5; s++) {
    kit.box(fx - 3 + s, floorY + 1, fz - 5, fx - 3 + s, floorY + 1 + s, fz - 4, PLANK);
  }
  // Ensure solid upper gallery landing right at x = fx + 2 (764), y = 57 with >= 3 m headroom
  kit.box(fx + 2, floorY + 5, fz - 5, fx + 2, floorY + 5, fz - 4, PLANK);
  kit.clear(fx + 2, floorY + 6, fz - 5, fx + 2, floorY + 8, fz - 4);
  const stairSpec = {
    x0: fx - 3, y0: floorY + 1, z0: fz - 5,
    x1: fx + 1, y1: floorY + 5, z1: fz - 4,
    rise: '+x', material: PLANK,
  };

  // Panoramic framed 1x2 vertical lancet GLASS observation windows (paired with 1 m mullions -> ultra-lean shapes!)
  const windowRuns = [];
  const uy0 = floorY + 6, uy1 = floorY + 7; // y = 58..59 (2 tall, 1 wide lancets!)
  for (const wx of [fx - 2, fx + 1]) {
    kit.box(wx, uy0, nZ, wx, uy1, nZ, GLASS);
    kit.box(wx, uy0, sZ, wx, uy1, sZ, GLASS);
    windowRuns.push(
      { face: '-z', line: nZ, u0: wx, u1: wx, y0: uy0, y1: uy1 },
      { face: '+z', line: sZ, u0: wx, u1: wx, y0: uy0, y1: uy1 },
    );
  }
  for (const wz of [fz - 2, fz + 1]) {
    kit.box(wX, uy0, wz, wX, uy1, wz, GLASS);
    kit.box(eX, uy0, wz, eX, uy1, wz, GLASS);
    windowRuns.push(
      { face: '-x', line: wX, u0: wz, u1: wz, y0: uy0, y1: uy1 },
      { face: '+x', line: eX, u0: wz, u1: wz, y0: uy0, y1: uy1 },
    );
  }
  // Lower cardinal observation windows on North and East (West and South have entrance portals!)
  const ly0 = floorY + 3, ly1 = floorY + 4; // y = 55..56
  for (const wx of [fx - 2, fx + 1]) {
    kit.box(wx, ly0, nZ, wx, ly1, nZ, GLASS);
    windowRuns.push({ face: '-z', line: nZ, u0: wx, u1: wx, y0: ly0, y1: ly1 });
  }
  for (const wz of [fz - 2, fz + 1]) {
    kit.box(eX, ly0, wz, eX, ly1, wz, GLASS);
    windowRuns.push({ face: '+x', line: eX, u0: wz, u1: wz, y0: ly0, y1: ly1 });
  }

  // Two wide enterable ground-floor doorways (West facing Flag F + South facing Barracks)
  const doorRecords = [];
  // West main entrance + projecting dressed-stone vestibule portico (x = 753..755, z = 216..221)
  kit.box(wX - 1, floorY + 1, fz - 1, wX + 1, floorY + 3, fz, AIR);
  kit.box(wX - 2, floorY, fz - 2, wX - 1, floorY, fz + 1, DUST_SANDSTONE);
  kit.box(wX - 2, floorY + 1, fz - 2, wX - 2, floorY + 4, fz - 2, DUST_SANDSTONE);
  kit.box(wX - 2, floorY + 1, fz + 1, wX - 2, floorY + 4, fz + 1, DUST_SANDSTONE);
  kit.box(wX - 2, floorY + 4, fz - 2, wX - 1, floorY + 4, fz + 1, TIMBER);
  kit.box(wX - 2, floorY + 5, fz - 2, wX - 1, floorY + 5, fz + 1, TERRACOTTA_ROOF);
  kit.set(wX - 1, floorY + 4, fz - 1, MC_GLOWSTONE); // glowing portico entry lantern
  doorRecords.push({ face: '-x', line: wX, u0: fz - 1, u1: fz, y0: floorY + 1, y1: floorY + 3 });

  // South entrance facing Research Barracks
  kit.box(fx - 1, floorY + 1, sZ - 1, fx, floorY + 3, sZ + 1, AIR);
  doorRecords.push({ face: '+z', line: sZ, u0: fx - 1, u1: fx, y0: floorY + 1, y1: floorY + 3 });

  // 1c. Central Optical Telescope Pier, Glowing Telemetry Ring & Consoles
  kit.box(fx - 1, floorY + 1, fz - 1, fx, floorY + 3, fz, CONCRETE);
  kit.box(fx, floorY + 4, fz, fx, floorY + 8, fz, METAL);
  for (const [dx, dz] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) {
    kit.set(fx + dx, floorY + 1, fz + dz, METAL);
    kit.set(fx + dx, floorY + 2, fz + dz, MC_GLOWSTONE);
  }
  kit.orthoLine(fx + 2, floorY + 6, fz, fx - 2, floorY + 11, fz, METAL);
  kit.set(fx - 2, floorY + 11, fz, PALE);
  kit.set(fx + 2, floorY + 6, fz, RUST);

  furnishConsole(kit, fx + 3, floorY, fz - 3, { alongX: false, length: 3, lit: true });
  furnishConsole(kit, fx + 3, floorY, fz + 1, { alongX: false, length: 3, lit: true });
  furnishWorkbench(kit, fx - 4, floorY, fz + 3, { alongX: true, length: 3 });
  const lampRecords = [
    { x: wX - 1, y: floorY + 4, z: fz - 1, mount: 'ceiling', material: MC_GLOWSTONE },
  ];
  for (const [lx, lz] of [[fx - 4, fz - 3], [fx + 3, fz - 3], [fx - 4, fz + 2], [fx + 3, fz + 2]]) {
    kit.set(lx, floorY + 5, lz, MC_GLOWSTONE);
    lampRecords.push({ x: lx, y: floorY + 5, z: lz, mount: 'ceiling', material: MC_GLOWSTONE });
  }

  // 1d. Smooth Stepped Patinated-Copper Geodesic Observatory Dome (y = 62..69)
  // Stone cornice terrace ring at y = 61 bridging drumR (7.0) cleanly inward to dome base tier r = 6.0
  // Covers every sub-voxel beneath Tier 1 (r = 5.0..6.0) so bottom cap is 100% backed -> 0.00% Gate G1 holes!
  for (let z = nZ - 1; z <= sZ + 1; z++) {
    for (let x = wX - 1; x <= eX + 1; x++) {
      const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
      if (d >= 4.2 && d <= drumR + 0.45) kit.set(x, drumTop, z, DUST_SANDSTONE);
    }
  }
  for (let ti = 0; ti < tiers.length; ti++) {
    const tier = tiers[ti];
    const nextR = ti + 1 < tiers.length ? tiers[ti + 1].r : 0;
    const yStart = domeBaseY + tier.y0;
    const yEnd = domeBaseY + tier.y1 - 1;
    for (let y = yStart; y <= yEnd; y++) {
      for (let z = fz - rInt - 1; z <= fz + rInt + 1; z++) {
        for (let x = fx - rInt - 1; x <= fx + rInt + 1; x++) {
          let hits = false;
          for (let iz = 0; iz < 4 && !hits; iz++) {
            for (let ix = 0; ix < 4 && !hits; ix++) {
              const d = Math.hypot(x + (ix + 0.5) / 4 - cx, z + (iz + 0.5) / 4 - cz);
              if (d <= tier.r + 1e-6 && d >= tier.r - 1.0 - 1e-6) hits = true;
            }
          }
          if (hits) kit.set(x, y, z, TERRACOTTA_ROOF);
        }
      }
    }
    // Interior structural METAL vault ring at yEnd covering 100% of sub-voxels under next tier (span 10 -> 0 pins, 0 G1 holes!)
    if (nextR > 0) {
      for (let z = fz - rInt; z <= fz + rInt; z++) {
        for (let x = fx - rInt; x <= fx + rInt; x++) {
          const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
          if (d >= nextR - 1.75 && d <= tier.r && kit.get(x, yEnd, z) === AIR) {
            kit.set(x, yEnd, z, METAL);
          }
        }
      }
    }
  }

  // Central sunlit ROOFLIGHT dome oculus aperture at y = 69 (domeBaseY + 7)
  // Embedded cleanly inside the top copper crown ring (r <= 1.1) so arctic sky light floods the rotunda!
  for (let z = fz - 2; z <= fz + 1; z++) {
    for (let x = fx - 2; x <= fx + 1; x++) {
      const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
      if (d <= 1.1 && kit.get(x, domeBaseY + 7, z) === AIR) {
        kit.set(x, domeBaseY + 7, z, ROOFLIGHT);
      }
    }
  }

  // External proud METAL observatory shutter-slit twin arch ribs (z = fz - 2 and z = fz + 1)
  // Arching cleanly OVER the outside of the 3-tier copper dome (grounded to drumTop cornice!)
  for (const sz of [fz - 2, fz + 1]) {
    // West arch climbing outside r=6 (x=755), r=4 (x=757), r=2 (x=759) up to crown y=70
    kit.box(fx - 7, drumTop, sz, fx - 7, domeBaseY + 2, sz, METAL);
    kit.box(fx - 7, domeBaseY + 3, sz, fx - 5, domeBaseY + 3, sz, METAL);
    kit.box(fx - 5, domeBaseY + 4, sz, fx - 5, domeBaseY + 5, sz, METAL);
    kit.box(fx - 5, domeBaseY + 6, sz, fx - 3, domeBaseY + 6, sz, METAL);
    kit.box(fx - 3, domeBaseY + 7, sz, fx - 3, domeTopY, sz, METAL);

    // East arch climbing outside r=6 (x=768), r=4 (x=766), r=2 (x=764) up to crown y=70
    kit.box(fx + 6, drumTop, sz, fx + 6, domeBaseY + 2, sz, METAL);
    kit.box(fx + 4, domeBaseY + 3, sz, fx + 6, domeBaseY + 3, sz, METAL);
    kit.box(fx + 4, domeBaseY + 4, sz, fx + 4, domeBaseY + 5, sz, METAL);
    kit.box(fx + 2, domeBaseY + 6, sz, fx + 4, domeBaseY + 6, sz, METAL);
    kit.box(fx + 2, domeBaseY + 7, sz, fx + 2, domeTopY, sz, METAL);

    // Crown shutter bridge at y = 70 (domeTopY)
    kit.box(fx - 3, domeTopY, sz, fx + 2, domeTopY, sz, METAL);
  }
  // Crossbars & anemometer weather spire rising from the shutter arch crown (y = 70..75)
  kit.box(fx, domeTopY, fz - 2, fx, domeTopY, fz + 1, METAL);
  kit.box(fx, domeTopY + 1, fz, fx, finialTopY - 1, fz, METAL);
  kit.box(fx - 1, finialTopY - 2, fz, fx + 1, finialTopY - 2, fz, RUST); // anemometer cross-arms
  kit.set(fx, finialTopY, fz, TRUCK_RED); // high-altitude aviation beacon tip

  // Windward snowdrift banked along NE outer plinth (clear of doors!)
  snowDrift(kit, fx + 5, fz - 9, fx + 9, fz - 6, { height: 2, wallEdge: '+z' });

  kit.feature('building', {
    id: 'frostpeak-dome',
    flag: 'F',
    minX: wX, minZ: nZ, maxX: eX, maxZ: sZ,
    floorY, eave: drumTop, ridge: finialTopY,
    enterable: true, hard: true, dome: true,
    doors: doorRecords,
    stairs: [stairSpec],
    windows: windowRuns,
    lamps: lampRecords,
  });
  kit.feature('hard-building', { flag: 'F', id: 'frostpeak-dome', minX: wX, minZ: nZ, maxX: eX, maxZ: sZ });
  kit.feature('landmark', { id: 'frostpeak-dome', kind: 'observatory dome', x: cx, y: finialTopY, z: cz, primary: true });
}

// ------------------------------------------------ 2. Early-Warning Radar Tower

function buildRadarTower(kit) {
  const { cx, cz, fx, fz, baseY, topY, midDeckY, topDeckY, baseHalf } = OBSERVATORY_LAYOUT.radar;

  // Grounded concrete equipment apron (711..719, 212..220)
  kit.foundation(fx - 4, fz - 4, fx + 4, fz + 4, baseY, CONCRETE, CONCRETE, 32);
  // Concrete anchor plinths at the 4 base corners (y = 53..54 stay full blocks)
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    kit.box(fx + sx * baseHalf, baseY + 1, fz + sz * baseHalf, fx + sx * baseHalf, baseY + 2, fz + sz * baseHalf, CONCRETE);
  }

  // Tapered 4-leg steel lattice mast (y = 55..81) with exact 3-run step profile
  // Matches `radarTowerParts()` in `shapes/observatory.js` 1:1!
  //   Run 1: y = 55..62, half = 3
  //   Run 2: y = 63..71, half = 2
  //   Run 3: y = 72..81, half = 1
  const legRuns = [
    { y0: baseY + 3, y1: baseY + 10, half: 3 },
    { y0: baseY + 11, y1: baseY + 19, half: 2 },
    { y0: baseY + 20, y1: topY - 1, half: 1 },
  ];
  let prevHalf = 3;
  for (const run of legRuns) {
    for (let y = run.y0; y <= run.y1; y++) {
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        kit.set(fx + sx * run.half, y, fz + sz * run.half, METAL);
        if (y === run.y0 && run.half !== prevHalf) {
          // Face-connected L-step linking leg runs structurally
          kit.set(fx + sx * prevHalf, y, fz + sz * prevHalf, METAL);
          kit.set(fx + sx * run.half, y, fz + sz * prevHalf, METAL);
        }
      }
      if ((y - baseY) % 4 === 0 || (y === run.y0 && run.half !== prevHalf)) {
        kit.walls(fx - run.half, fz - run.half, fx + run.half, fz + run.half, y, y, RUST);
      }
    }
    prevHalf = run.half;
  }

  // Mid-height service catwalk deck at y = 64 (baseY + 12): 5x5 steel deck + RUST handrail
  kit.box(fx - 2, midDeckY, fz - 2, fx + 2, midDeckY, fz + 2, METAL);
  kit.walls(fx - 2, fz - 2, fx + 2, fz + 2, midDeckY + 1, midDeckY + 1, RUST);
  kit.set(fx, midDeckY - 1, fz, MC_GLOWSTONE); // warning underside beacon

  // Top radar equipment platform at y = 78 (baseY + 26): 5x5 steel deck + RUST handrail + corner beacons
  kit.box(fx - 2, topDeckY, fz - 2, fx + 2, topDeckY, fz + 2, METAL);
  kit.walls(fx - 2, fz - 2, fx + 2, fz + 2, topDeckY + 1, topDeckY + 1, RUST);
  for (const [sx, sz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
    kit.set(fx + sx, topDeckY + 2, fz + sz, ACCENT);
  }

  // Central radar mount pedestal rising solidly from topDeckY (78) to topY (82)
  // Top voxel (715, 82, 216) stays a plain UNSHAPED solid METAL block with air at y=83, 84
  // so `radar-head.js` mounts cleanly at OBSERVATORY_RADAR_SPEC.mount = { x: 715.5, y: 83, z: 216.5 }!
  kit.box(fx - 1, topDeckY + 1, fz - 1, fx + 1, topDeckY + 2, fz + 1, METAL);
  kit.box(fx, topDeckY + 3, fz, fx, topY, fz, METAL);
  kit.clear(fx - 1, topY + 1, fz - 1, fx + 1, topY + 4, fz + 1);

  // Adjacent grounded electrical power substation cabinet (east of pad, clear of jeep z >= 223)
  transformerRack(kit, fx + 6, fz, { alongX: false, bays: 2, floorY: baseY });

  kit.feature('landmark', {
    id: 'frostpeak-radar-mast', kind: 'radio mast', x: cx, y: topY, z: cz,
  });
}

// ------------------------------------------------ 3. Alpine Cableway Terminal, Pylons & Cables

function buildCableway(kit) {
  const T = OBSERVATORY_LAYOUT.terminal;
  const { minX, maxX, minZ, maxZ, deckMinX, deckMaxX, floorY, eave, bullwheel } = T;
  const mz = (minZ + maxZ) >> 1; // 244

  // 3a. Grounded summit terminal foundation & cantilevered west viewing deck
  kit.foundation(minX, minZ, maxX, maxZ, floorY, CONCRETE, COBBLE_WALL, 18);
  // West cliff viewing deck (x = 693..695, z = 237..251) grounded on heavy concrete piers
  for (let z = minZ + 1; z <= maxZ - 1; z++) {
    for (let x = deckMinX; x <= deckMaxX; x++) {
      const g = kit.top(x, z);
      kit.set(x, floorY, z, PLANK);
      kit.clear(x, floorY + 1, z, x, eave + 8, z);
      // Heavy grounded concrete abutment piers every 4m along the cliff face
      if (x === deckMinX && (z === minZ + 1 || z === minZ + 5 || z === mz || z === maxZ - 5 || z === maxZ - 1)) {
        kit.box(x, Math.max(1, g), z, minX, floorY - 1, z, CONCRETE);
      } else if (x === deckMaxX) {
        kit.box(x, Math.max(1, g), z, x, floorY - 1, z, COBBLE_WALL);
      }
    }
  }
  // Steel stringer under viewing deck edge + industrial safety guardrails
  kit.box(deckMinX, floorY - 1, minZ + 1, deckMinX, floorY - 1, maxZ - 1, METAL);
  kit.box(deckMinX, floorY + 1, minZ + 1, deckMinX, floorY + 1, maxZ - 1, RUST);
  kit.box(deckMinX, floorY + 1, minZ + 1, deckMaxX, floorY + 1, minZ + 1, RUST);
  kit.box(deckMinX, floorY + 1, maxZ - 1, deckMaxX, floorY + 1, maxZ - 1, RUST);

  // 3b. Two-storey Summit Terminal Shell (y = 53..61)
  // Ground floor (y = 53..56): heavy concrete & stone machinery/boarding hall
  kit.walls(minX, minZ, maxX, maxZ, floorY + 1, floorY + 4, CONCRETE);
  kit.walls(minX, minZ, maxX, maxZ, floorY + 1, floorY + 2, COBBLE_WALL);
  // Upper floor (y = 57..61): dark Nordic timber & chalk-white plaster control loft
  kit.walls(minX, minZ, maxX, maxZ, floorY + 5, floorY + 5, TIMBER);
  kit.walls(minX, minZ, maxX, maxZ, floorY + 6, eave, WHITE_PLASTER);
  // Corner quoins & timber eaves
  for (const [cx, cz] of [[minX, minZ], [maxX, minZ], [minX, maxZ], [maxX, maxZ]]) {
    kit.box(cx, floorY + 2, cz, cx, floorY + 4, cz, DUST_SANDSTONE);
    kit.box(cx, floorY + 5, cz, cx, eave, cz, TIMBER);
  }
  // Upper floor slab at y = 57 (floorY + 5) & structural columns
  kit.box(minX + 1, floorY + 5, minZ + 1, maxX - 1, floorY + 5, maxZ - 1, PLANK);
  for (const [colX, colZ] of [[minX + 5, minZ + 5], [minX + 5, maxZ - 5], [maxX - 5, minZ + 5], [maxX - 5, maxZ - 5]]) {
    kit.box(colX, floorY + 1, colZ, colX, eave, colZ, TIMBER);
  }

  // Open west cable-car boarding bay (ground floor x = 696, z = 240..248) + cable portal above (y = 59..60)
  kit.clear(minX, floorY + 1, mz - 4, minX, floorY + 3, mz + 4);
  kit.box(minX, floorY + 1, mz, minX, floorY + 4, mz, CONCRETE); // central boarding bay pier
  // Upper cable exit portal slots at z = 240 and z = 248 (y = 60, floorY + 8)
  kit.box(minX, floorY + 8, mz - 4, minX, floorY + 8, mz + 4, METAL); // heavy steel cable gantry beam

  // Walkable 5-step interior staircase along north wall (x = 708..704, y = 53..57, z = 237..238, rising -x
  // so top step at x = 704, y = 57 climbs 57.0->58.0 flush onto the upper control loft deck at x = 703, y = 57!)
  kit.clear(maxX - 5, floorY + 5, minZ + 1, maxX - 1, floorY + 8, minZ + 2);
  kit.clear(maxX - 6, floorY + 6, minZ + 1, maxX - 6, floorY + 8, minZ + 2);
  for (let s = 0; s < 5; s++) {
    kit.box(maxX - 2 - s, floorY + 1, minZ + 1, maxX - 2 - s, floorY + 1 + s, minZ + 2, PLANK);
  }
  const stairSpec = {
    x0: maxX - 6, y0: floorY + 1, z0: minZ + 1,
    x1: maxX - 2, y1: floorY + 5, z1: minZ + 2,
    rise: '-x', material: PLANK,
  };

  // Entrance doorways (East facing Flag Plaza & South facing approach)
  const doorRecords = [];
  kit.clear(maxX, floorY + 1, mz - 1, maxX, floorY + 3, mz);
  doorRecords.push({ face: '+x', line: maxX, u0: mz - 1, u1: mz, y0: floorY + 1, y1: floorY + 3 });
  kit.clear(minX + 6, floorY + 1, maxZ, minX + 7, floorY + 3, maxZ);
  doorRecords.push({ face: '+z', line: maxZ, u0: minX + 6, u1: minX + 7, y0: floorY + 1, y1: floorY + 3 });

  // Framed 1x2 vertical Nordic GLASS windows (unified across site for ultra-lean distinct shapes!)
  const windowRuns = [];
  for (const wx of [minX + 3, minX + 6, minX + 9, minX + 12]) {
    kit.box(wx, floorY + 2, minZ, wx, floorY + 3, minZ, GLASS);
    windowRuns.push({ face: '-z', line: minZ, u0: wx, u1: wx, y0: floorY + 2, y1: floorY + 3 });
  }
  for (const wz of [minZ + 3, maxZ - 3]) {
    kit.box(maxX, floorY + 2, wz, maxX, floorY + 3, wz, GLASS);
    windowRuns.push({ face: '+x', line: maxX, u0: wz, u1: wz, y0: floorY + 2, y1: floorY + 3 });
  }
  // Upper floor panoramic 1x2 vertical windows on all 4 facades (y = 59..60, floorY + 7..8)
  const uwy0 = floorY + 7, uwy1 = floorY + 8;
  for (const wx of [minX + 3, minX + 6, minX + 9, minX + 12]) {
    kit.box(wx, uwy0, minZ, wx, uwy1, minZ, GLASS);
    kit.box(wx, uwy0, maxZ, wx, uwy1, maxZ, GLASS);
    windowRuns.push({ face: '-z', line: minZ, u0: wx, u1: wx, y0: uwy0, y1: uwy1 });
    windowRuns.push({ face: '+z', line: maxZ, u0: wx, u1: wx, y0: uwy0, y1: uwy1 });
  }
  for (const wz of [minZ + 3, mz - 1, mz + 1, maxZ - 3]) {
    kit.box(maxX, uwy0, wz, maxX, uwy1, wz, GLASS);
    windowRuns.push({ face: '+x', line: maxX, u0: wz, u1: wz, y0: uwy0, y1: uwy1 });
  }
  // West panoramic operator lancets flanking the cable portal (y = 58..59)
  for (const wz of [mz - 2, mz, mz + 2]) {
    kit.box(minX, floorY + 6, wz, minX, floorY + 7, wz, GLASS);
    windowRuns.push({ face: '-x', line: minX, u0: wz, u1: wz, y0: floorY + 6, y1: floorY + 7 });
  }
  // Heavy steel cable gantry beam at y = 61 (floorY + 9) matching identical -4 m span drop (61.5 -> 57.5 -> 53.5)
  kit.box(minX, eave, mz - 4, minX, eave, mz + 4, METAL);

  // Giant Horizontal Steel Cableway Bullwheel inside the upper drive loft (all RUST for lean shape count!)
  const bwx = Math.floor(bullwheel.x), bwy = Math.floor(bullwheel.y), bwz = Math.floor(bullwheel.z);
  kit.box(bwx, floorY + 1, bwz, bwx, eave + 1, bwz, METAL); // heavy vertical drive shaft grounded to floor!
  for (let z = bwz - 3; z <= bwz + 3; z++) {
    for (let x = bwx - 3; x <= bwx + 3; x++) {
      if (x <= minX || x >= maxX || z <= minZ || z >= maxZ) continue;
      const d = Math.hypot(x + 0.5 - bullwheel.x, z + 0.5 - bullwheel.z);
      if (d <= bullwheel.r + 0.35 && d >= bullwheel.r - 0.85) kit.set(x, bwy, z, RUST);
    }
  }
  // Cross-spokes in RUST matching rim (1 material inside wheel cells -> cuts distinct shapes in half!)
  kit.box(bwx - 2, bwy, bwz, bwx + 2, bwy, bwz, RUST);
  kit.box(bwx, bwy, bwz - 2, bwx, bwy, bwz + 2, RUST);

  // Interior furnishing & recessed ceiling lamps (clear of south doorway x = 702..703)
  furnishConsole(kit, maxX - 3, floorY + 5, mz - 2, { alongX: false, length: 5, lit: true });
  furnishWorkbench(kit, minX + 2, floorY, maxZ - 2, { alongX: true, length: 3 });
  furnishCrateShelf(kit, maxX - 3, floorY, maxZ - 3, { alongX: false, length: 2 });

  // 3c. Steep 1:1 Corrugated Arctic Steel Gable Roof (clean industrial mountain terminal, 0 mosaic snow patches!)
  kit.box(minX + 1, eave + 1, minZ + 1, maxX - 1, eave + 1, maxZ - 1, PLANK);
  const builtRoof = steepGableRoof(kit, minX, minZ, maxX, maxZ, eave + 1, {
    axis: 'x',
    roofMat: CORRUGATED_STEEL,
    gableMat: WHITE_PLASTER,
    rafterMat: TIMBER,
    ridgeMat: RUST,
    pitch: '1:1',
    overhang: 1,
    rafterEnds: true,
    snow: false,
    trussEvery: 5,
  });
  // Swap hidden covered wall-top plate ring at y = eave + 1 into dark Nordic TIMBER eave fascia (0 unshaped roof blocks!)
  for (let x = minX; x <= maxX; x++) {
    if (kit.get(x, eave + 1, minZ) === CORRUGATED_STEEL) kit.set(x, eave + 1, minZ, TIMBER);
    if (kit.get(x, eave + 1, maxZ) === CORRUGATED_STEEL) kit.set(x, eave + 1, maxZ, TIMBER);
  }
  for (let z = minZ; z <= maxZ; z++) {
    if (kit.get(minX, eave + 1, z) === CORRUGATED_STEEL) kit.set(minX, eave + 1, z, TIMBER);
    if (kit.get(maxX, eave + 1, z) === CORRUGATED_STEEL) kit.set(maxX, eave + 1, z, TIMBER);
  }

  // Recessed MC_GLOWSTONE ceiling lamps (ground & upper hall)
  const lampRecords = [];
  for (const ly of [floorY + 5, eave + 1]) {
    for (const [lx, lz] of [[minX + 4, mz - 3], [maxX - 4, mz + 3]]) {
      if (kit.solid(lx, ly, lz)) {
        kit.set(lx, ly, lz, MC_GLOWSTONE);
        lampRecords.push({ x: lx, y: ly, z: lz, mount: 'ceiling', material: MC_GLOWSTONE });
      }
    }
  }

  kit.feature('building', {
    id: 'frostpeak-cableway-terminal',
    flag: 'F',
    minX, minZ, maxX, maxZ,
    floorY, eave, ridge: builtRoof.ridgeY,
    floors: 2, storeyH: 4, axis: 'x',
    wall: WHITE_PLASTER, roofMat: CORRUGATED_STEEL, quoin: DUST_SANDSTONE, trimMat: TIMBER, roofStyle: 'gable',
    enterable: true, hard: true,
    doors: doorRecords,
    stairs: [stairSpec],
    windows: windowRuns,
    lamps: lampRecords,
  });
  kit.feature('hard-building', { flag: 'F', id: 'frostpeak-cableway-terminal', minX, minZ, maxX, maxZ });

  // 3d. Twin Down-Ridge Alpine Cableway Steel Pylons (Upper at x=682, Lower at x=668)
  const pylonAnchors = [];
  for (const p of OBSERVATORY_LAYOUT.pylons) {
    const baseY = p.baseY;
    const topY = baseY + p.height;
    const armY = topY - 2;
    // Grounded concrete footings at 4 corners (half = 2 -> base 5x5)
    for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
      const g = kit.top(p.fx + dx, p.fz + dz);
      kit.box(p.fx + dx, Math.max(1, Math.min(g, baseY)), p.fz + dz, p.fx + dx, baseY + 1, p.fz + dz, CONCRETE);
    }
    // Sturdy 4-leg lattice (half 2 up to armY so cross-arm cantilevers only 1 cell beyond vertical legs -> 0 pins!)
    const midY = armY;
    for (let y = baseY + 2; y <= topY; y++) {
      const half = y <= midY ? 2 : 1;
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        kit.set(p.fx + sx * half, y, p.fz + sz * half, METAL);
        if (y === midY + 1) {
          kit.set(p.fx + sx * 2, y, p.fz + sz * 2, METAL);
          kit.set(p.fx + sx * 1, y, p.fz + sz * 2, METAL);
        }
      }
      if ((y - baseY) % 4 === 0 || y === midY || y === midY + 1 || y === topY) {
        kit.walls(p.fx - half, p.fz - half, p.fx + half, p.fz + half, y, y, RUST);
      }
    }
    // Cross-arm along Z carrying twin cables at z = 241 and z = 247 (armSpan = 3, only 1 cell past legs!)
    kit.box(p.fx, armY, p.fz - p.armSpan, p.fx, armY, p.fz + p.armSpan, METAL);
    kit.set(p.fx, armY - 1, p.fz - p.armSpan, PALE); // cable sheave saddle
    kit.set(p.fx, armY - 1, p.fz + p.armSpan, PALE);
    // Solid cap plate + aviation warning finial (grounded cleanly to topY cap!)
    kit.box(p.fx - 1, topY, p.fz - 1, p.fx + 1, topY, p.fz + 1, METAL);
    kit.box(p.fx, topY + 1, p.fz, p.fx, topY + 2, p.fz, METAL);
    kit.set(p.fx, topY + 3, p.fz, TRUCK_RED);
    const info = {
      id: p.id, fx: p.fx, fz: p.fz, cx: p.cx, cz: p.cz, baseY, midY, topY, armY, armSpan: p.armSpan,
      anchors: [[p.cx, armY + 0.5, p.fz - p.armSpan + 0.5], [p.cx, armY + 0.5, p.fz + p.armSpan + 0.5]],
    };
    pylonAnchors.push(info);
    kit.feature('pylon', info);
  }

  // 3e. Twin Tensioned Catenary Cable Spans (Terminal -> Upper Pylon -> Lower Pylon)
  // Both spans share exact (dx = 14, dy = -4, sag = 0.5, segments = 2) -> ultra-lean 100% shape reuse!
  const termCableY = eave + 0.5; // y = 61.5 -> 57.5 -> 53.5
  const [upper, lower] = pylonAnchors;
  const cableSpans = [];
  for (let i = 0; i < 2; i++) {
    const cz = OBSERVATORY_LAYOUT.cableZs[i];
    const s1 = { a: [minX + 0.5, termCableY, cz], b: upper.anchors[i], sag: 0.5, segments: 2 };
    const s2 = { a: upper.anchors[i], b: lower.anchors[i], sag: 0.5, segments: 2 };
    placeRopeSkeleton(kit, s1.a, s1.b, s1.sag, s1.segments, METAL);
    placeRopeSkeleton(kit, s2.a, s2.b, s2.sag, s2.segments, METAL);
    cableSpans.push(s1, s2);
  }
  kit.feature('cableway-spans', { spans: cableSpans, pylons: pylonAnchors });

  // 3f. Suspended Falu-Red Alpine Gondola Cabin arriving outside West Terminal Bay!
  // Hangs cleanly from the south cable (z = 247) at x = 693..695 (2 cells from grounded gantry x=696 -> 0 pins!)
  const gx = 694, gz = 247;
  let cableY = eave;
  for (let y = eave + 1; y >= floorY + 4; y--) {
    if (kit.get(gx, y, gz) === METAL) { cableY = y; break; }
  }
  kit.box(gx, cableY - 2, gz, gx, cableY, gz, METAL);
  const roofY = cableY - 2; // 59
  const midY = roofY - 1;   // 58
  const flrY = roofY - 2;   // 57
  kit.box(gx - 1, roofY, gz - 1, gx + 1, roofY, gz + 1, METAL);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    kit.box(gx + dx, flrY, gz + dz, gx + dx, roofY, gz + dz, METAL);
  }
  kit.box(gx - 1, flrY, gz - 1, gx + 1, flrY, gz + 1, METAL);
  kit.set(gx, flrY, gz - 1, TRUCK_RED);
  kit.set(gx, flrY, gz + 1, TRUCK_RED);
  kit.set(gx - 1, flrY, gz, TRUCK_RED);
  kit.set(gx + 1, flrY, gz, TRUCK_RED);
  kit.set(gx, midY, gz - 1, GLASS);
  kit.set(gx, midY, gz + 1, GLASS);
  kit.set(gx - 1, midY, gz, GLASS);
  kit.set(gx + 1, midY, gz, GLASS);
  kit.set(gx, roofY, gz, MC_GLOWSTONE);
  kit.feature('gondola', {
    gx, gz, cableY, minX: gx - 1, maxX: gx + 1, minZ: gz - 1, maxZ: gz + 1, flrY, midY, roofY,
    windows: [
      { face: '-z', line: gz - 1, u0: gx, u1: gx, y0: midY, y1: midY },
      { face: '+z', line: gz + 1, u0: gx, u1: gx, y0: midY, y1: midY },
      { face: '-x', line: gx - 1, u0: gz, u1: gz, y0: midY, y1: midY },
      { face: '+x', line: gx + 1, u0: gz, u1: gz, y0: midY, y1: midY },
    ],
  });
}

// ------------------------------------------------ 4. Heated Polar Research Barracks, Solarium & Connected Bunker

function buildResearchComplex(kit) {
  const B = OBSERVATORY_LAYOUT.barracks;
  const S = OBSERVATORY_LAYOUT.solarium;
  const K = OBSERVATORY_LAYOUT.bunker;

  // 4a. 2-Storey Nordic Polar Research Barracks (Falu-Red & Patinated Copper Roof!)
  const barracks = nordicBuilding(kit, B.minX, B.minZ, B.maxX, B.maxZ, {
    id: 'frostpeak-research-barracks',
    flag: 'F',
    floors: 2,
    storeyH: 4,
    axis: 'x',
    doors: ['n', 'e'],
    wall: FJORD_PALETTE.faluRed,
    plinth: COBBLE_WALL,
    quoin: DUST_SANDSTONE,
    floorMat: PLANK,
    roofMat: TERRACOTTA_ROOF,
    gableMat: WHITE_PLASTER,
    trimMat: TIMBER,
    roofStyle: 'gable',
    pitchOverhang: 1,
    skylights: false,
    lights: true,
    partitions: false,
    stairs: true,
    stairCorner: 'ne',
    windows: true,
    windowH: 2,
    floorY: B.floorY,
    snowDrifts: false,
    interior: 'empty',
    hard: true,
  });

  // Swap hidden covered wall-top copper plate ring at y = eave + 1 into dark TIMBER eave fascia (0 unshaped roof blocks!)
  for (let x = B.minX; x <= B.maxX; x++) {
    if (kit.get(x, B.eave + 1, B.minZ) === TERRACOTTA_ROOF) kit.set(x, B.eave + 1, B.minZ, TIMBER);
    if (kit.get(x, B.eave + 1, B.maxZ) === TERRACOTTA_ROOF) kit.set(x, B.eave + 1, B.maxZ, TIMBER);
  }
  for (let z = B.minZ; z <= B.maxZ; z++) {
    if (kit.get(B.minX, B.eave + 1, z) === TERRACOTTA_ROOF) kit.set(B.minX, B.eave + 1, z, TIMBER);
    if (kit.get(B.maxX, B.eave + 1, z) === TERRACOTTA_ROOF) kit.set(B.maxX, B.eave + 1, z, TIMBER);
  }

  // Extend NE staircase to a full 4-step flight (x = 776..773, y = 53..56, rise '-x') so step 4 at x = 773, y = 56
  // climbs smoothly 56.0->57.0 onto the solid 2nd-floor PLANK landing at x = 772, y = 56 without jumping!
  kit.box(B.maxX - 5, B.floorY + 1, B.minZ + 1, B.maxX - 5, B.floorY + 4, B.minZ + 2, PLANK);
  kit.clear(B.maxX - 5, B.floorY + 5, B.minZ + 1, B.maxX - 5, B.floorY + 7, B.minZ + 2);
  if (barracks.stairs?.[0]) {
    barracks.stairs[0].x0 = B.maxX - 5;
    barracks.stairs[0].y1 = B.floorY + 4;
  }

  // Glowing MOLTEN lodge hearth & soot-brick chimney in cozy SE hall (leaving East door x=778, z=262..263 wide open!)
  const hx = B.maxX - 4, hz = B.maxZ - 2; // 774, 268
  furnishFurnaceHearth(kit, hx, B.floorY, hz, { face: '-z', height: 4, molten: true });
  // Extend chimney flue solidly up through 2nd floor & copper gable roof to y = 70
  kit.box(hx - 1, B.floorY + 5, hz - 1, hx + 1, B.eave + 8, hz + 1, SOOT_BRICK);
  kit.box(hx - 1, B.eave + 9, hz - 1, hx + 1, B.eave + 9, hz + 1, DUST_SANDSTONE); // stone chimney crown
  kit.set(hx, B.eave + 9, hz, AIR); // open flue pot

  // Rich polar expedition interior (Ground: mess hall & science lab; 2nd floor: bunks & plotting station)
  furnishTable(kit, B.minX + 5, B.floorY, B.minZ + 6, { w: 4, d: 2 });
  furnishWorkbench(kit, B.minX + 2, B.floorY, B.minZ + 2, { alongX: true, length: 4 });
  furnishConsole(kit, B.minX + 10, B.floorY, B.maxZ - 2, { alongX: true, length: 4, lit: true });
  // 2nd floor (y = 56) expedition bunk beds & research consoles (clear of NE stair at x=773..777, z=257..258)
  const f2 = B.floorY + 4;
  furnishBunk(kit, B.minX + 2, f2, B.minZ + 2, { alongX: true, blanket: MC_WOOL_RED });
  furnishBunk(kit, B.minX + 2, f2, B.minZ + 6, { alongX: true, blanket: MC_WOOL_WHITE });
  furnishBunk(kit, B.minX + 2, f2, B.maxZ - 2, { alongX: true, blanket: MC_WOOL_RED });
  furnishConsole(kit, B.minX + 9, f2, B.minZ + 2, { alongX: true, length: 4, lit: true });
  furnishCrateShelf(kit, B.minX + 10, f2, B.maxZ - 2, { alongX: true, length: 4 });

  // 4b. Attached Panoramic Glass Solarium Lookout on West End (x = 752..758, z = 258..268)
  kit.foundation(S.minX, S.minZ, S.maxX - 1, S.maxZ, S.floorY, PLANK, COBBLE_WALL, 7);
  // Open wide archway connecting Barracks ground floor straight into the Solarium!
  const smz = (S.minZ + S.maxZ) >> 1; // 263
  kit.clear(S.maxX, S.floorY + 1, smz - 1, S.maxX, S.floorY + 3, smz + 1);
  // Grounded structural timber columns flanking the archway interior so upper PLANK floor has <= 3 span!
  kit.box(B.minX + 3, B.floorY + 1, smz - 2, B.minX + 3, B.eave, smz - 2, TIMBER);
  kit.box(B.minX + 3, B.floorY + 1, smz + 2, B.minX + 3, B.eave, smz + 2, TIMBER);
  // Symmetric east hall structural timber bents + attic king-post supporting the copper ridge at x = 772 (0 pins!)
  kit.box(B.maxX - 6, B.floorY + 1, smz - 2, B.maxX - 6, B.eave + 5, smz - 2, TIMBER);
  kit.box(B.maxX - 6, B.floorY + 1, smz + 2, B.maxX - 6, B.eave + 5, smz + 2, TIMBER);
  kit.box(B.maxX - 6, B.eave + 5, smz - 2, B.maxX - 6, B.eave + 5, smz + 2, TIMBER);
  kit.box(B.maxX - 6, B.eave + 5, smz, B.maxX - 6, B.eave + 8, smz, TIMBER);
  // Knee-wall plinth (y = 53) & dark timber structural corner posts (y = 53..57)
  kit.walls(S.minX, S.minZ, S.maxX, S.maxZ, S.floorY + 1, S.floorY + 1, COBBLE_WALL);
  kit.clear(S.maxX, S.floorY + 1, smz - 1, S.maxX, S.floorY + 1, smz + 1);
  for (const [px, pz] of [[S.minX, S.minZ], [S.minX, S.maxZ], [S.minX, smz - 2], [S.minX, smz + 2], [S.minX + 3, S.minZ], [S.minX + 3, S.maxZ]]) {
    kit.box(px, S.floorY + 1, pz, px, S.roofY, pz, TIMBER);
  }
  // Floor-to-ceiling rhythmic 1x2 framed GLASS curtain wall bays (separated by TIMBER mullions -> reuses site's 8 GLASS shapes!)
  const solWindows = [];
  // West panoramic facade (flanking the west double doorway at z = 262..264)
  for (const wz of [S.minZ + 1, S.minZ + 3, S.maxZ - 3, S.maxZ - 1]) {
    kit.box(S.minX, S.floorY + 2, wz, S.minX, S.floorY + 3, wz, GLASS);
    kit.set(S.minX, S.floorY + 4, wz, TIMBER);
    solWindows.push({ face: '-x', line: S.minX, u0: wz, u1: wz, y0: S.floorY + 2, y1: S.floorY + 3 });
  }
  for (const wz of [S.minZ + 2, S.maxZ - 2]) {
    kit.box(S.minX, S.floorY + 1, wz, S.minX, S.roofY, wz, TIMBER);
  }
  // North & South panoramic glass bays
  for (const wx of [S.minX + 1, S.minX + 3, S.minX + 5]) {
    kit.box(wx, S.floorY + 2, S.minZ, wx, S.floorY + 3, S.minZ, GLASS);
    kit.box(wx, S.floorY + 2, S.maxZ, wx, S.floorY + 3, S.maxZ, GLASS);
    kit.set(wx, S.floorY + 4, S.minZ, TIMBER);
    kit.set(wx, S.floorY + 4, S.maxZ, TIMBER);
    solWindows.push(
      { face: '-z', line: S.minZ, u0: wx, u1: wx, y0: S.floorY + 2, y1: S.floorY + 3 },
      { face: '+z', line: S.maxZ, u0: wx, u1: wx, y0: S.floorY + 2, y1: S.floorY + 3 },
    );
  }
  for (const wx of [S.minX + 2, S.minX + 4]) {
    kit.box(wx, S.floorY + 1, S.minZ, wx, S.roofY, S.minZ, TIMBER);
    kit.box(wx, S.floorY + 1, S.maxZ, wx, S.roofY, S.maxZ, TIMBER);
  }
  // West solarium entrance door facing Flag F plaza (x = 752, z = 262..264)
  kit.clear(S.minX, S.floorY + 1, smz - 1, S.minX, S.floorY + 3, smz + 1);
  kit.box(S.minX, S.floorY + 4, smz - 1, S.minX, S.floorY + 4, smz + 1, TIMBER); // transom header
  // Sunlit ROOFLIGHT glass solarium ceiling framed by dark TIMBER perimeter & cross-rafters (y = 57)
  kit.walls(S.minX, S.minZ, S.maxX, S.maxZ, S.roofY, S.roofY, TIMBER);
  kit.box(S.minX + 1, S.roofY, S.minZ + 1, S.maxX - 1, S.roofY, S.maxZ - 1, ROOFLIGHT);
  kit.box(S.minX + 3, S.roofY, S.minZ + 1, S.minX + 3, S.roofY, S.maxZ - 1, TIMBER); // structural purlin
  kit.box(S.minX + 1, S.roofY, smz, S.maxX - 1, S.roofY, smz, TIMBER);
  // Warm interior lamps & arctic chart table
  kit.set(S.minX + 3, S.roofY, smz, MC_GLOWSTONE);
  furnishTable(kit, S.minX + 3, S.floorY, S.minZ + 2, { w: 2, d: 2 });
  kit.feature('building', {
    id: 'frostpeak-solarium',
    flag: 'F',
    minX: S.minX, minZ: S.minZ, maxX: S.maxX, maxZ: S.maxZ,
    floorY: S.floorY, eave: S.roofY, ridge: S.roofY,
    enterable: true,
    doors: [{ face: '-x', line: S.minX, u0: smz - 1, u1: smz + 1, y0: S.floorY + 1, y1: S.floorY + 3 }],
    windows: solWindows,
    lamps: [{ x: S.minX + 3, y: S.roofY, z: smz, mount: 'ceiling', material: MC_GLOWSTONE }],
  });

  // 4c. Reinforced Concrete Command Bunker + Connecting Snow-Protected Corridor
  concreteBunker(kit, K.minX, K.minZ, K.maxX, K.maxZ, {
    id: 'frostpeak-command-bunker',
    flag: 'F',
    slits: ['s', 'w'],
    door: 'e',
    height: K.height,
    parapet: true,
    snowCap: true,
    lights: true,
    floorY: K.floorY,
    hard: true,
  });
  // Connecting snow-protected concrete corridor linking Barracks south wall (z=270) to Bunker north wall (z=275)
  const cx0 = K.corridorMinX, cx1 = K.corridorMaxX, cz0 = K.corridorMinZ, cz1 = K.corridorMaxZ;
  const cmx = (cx0 + cx1) >> 1; // 766
  kit.foundation(cx0, cz0, cx1, cz1, K.floorY, CONCRETE, CONCRETE, 6);
  kit.box(cx0, K.floorY + 1, cz0, cx0, K.floorY + 4, cz1, CONCRETE);
  kit.box(cx1, K.floorY + 1, cz0, cx1, K.floorY + 4, cz1, CONCRETE);
  kit.box(cx0, K.floorY + 4, cz0, cx1, K.floorY + 4, cz1, CONCRETE);
  kit.box(cx0 + 1, K.floorY + 5, cz0, cx1 - 1, K.floorY + 5, cz1, SAND); // centered snow crest framed by beveled concrete coping!
  // Open 2x3 passage through both Barracks south wall (z=270) and Bunker north wall (z=275)
  kit.clear(cmx, K.floorY + 1, B.maxZ, cmx + 1, K.floorY + 3, K.minZ);
  kit.set(cmx, K.floorY + 4, (cz0 + cz1) >> 1, MC_GLOWSTONE);
  kit.feature('bunker-corridor', {
    lamp: { x: cmx, y: K.floorY + 4, z: (cz0 + cz1) >> 1, mount: 'ceiling', material: MC_GLOWSTONE },
  });

  // Windward snowdrifts banked against bunker & barracks walls (split cleanly around Barracks East door z=262..263!)
  snowDrift(kit, B.maxX + 1, B.minZ + 1, B.maxX + 2, B.minZ + 4, { height: 2, wallEdge: '-x' });
  snowDrift(kit, B.maxX + 1, B.maxZ - 5, B.maxX + 2, B.maxZ - 1, { height: 2, wallEdge: '-x' });
  snowDrift(kit, K.minX, K.maxZ + 1, K.maxX, K.maxZ + 2, { height: 2, wallEdge: '-z' });

  return barracks;
}

// ------------------------------------------------ 5. Summit Helipad, Fortifications, Vehicles & Alpine Terrain

function buildSummitYard(kit) {
  const H = OBSERVATORY_LAYOUT.helipad;

  // 5a. Summit Helipad (740.5, 214.5, r=6.5, y=52)
  for (let z = Math.floor(H.cz - H.r - 1); z <= Math.ceil(H.cz + H.r + 1); z++) {
    for (let x = Math.floor(H.cx - H.r - 1); x <= Math.ceil(H.cx + H.r + 1); x++) {
      const d = Math.hypot(x + 0.5 - H.cx, z + 0.5 - H.cz);
      if (d > H.r + 0.4) continue;
      kit.set(x, H.y, z, d > H.r - 0.3 ? CONCRETE : ASPHALT);
      kit.clear(x, H.y + 1, z, x, H.y + 8, z);
    }
  }
  paintedRing(kit, H.cx, H.cz, 4.9, 5.9, H.y, PALE);
  // Crisp safety-orange "H" helipad emblem
  const hfx = Math.floor(H.cx), hfz = Math.floor(H.cz); // 740, 214
  kit.box(hfx - 2, H.y, hfz - 2, hfx - 2, H.y, hfz + 2, ACCENT);
  kit.box(hfx + 2, H.y, hfz - 2, hfx + 2, H.y, hfz + 2, ACCENT);
  kit.box(hfx - 1, H.y, hfz, hfx + 1, H.y, hfz, ACCENT);
  // 4 corner perimeter helipad marker lights
  const padLamps = [];
  for (const [dx, dz] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) {
    kit.set(hfx + dx, H.y + 1, hfz + dz, CONCRETE);
    kit.set(hfx + dx, H.y + 2, hfz + dz, MC_GLOWSTONE);
    padLamps.push({ x: hfx + dx, y: H.y + 2, z: hfz + dz, mount: 'post', material: MC_GLOWSTONE });
  }
  // Arctic windsock pole on NW edge of helipad (733, 209)
  kit.box(733, H.y + 1, 209, 733, H.y + 6, 209, METAL);
  kit.set(732, H.y + 6, 209, ACCENT);
  kit.set(731, H.y + 6, 209, WHITE_PLASTER);
  kit.set(730, H.y + 6, 209, ACCENT);
  kit.feature('helipad', { cx: H.cx, cz: H.cz, y: H.y, lamps: padLamps });

  // 5b. South Wedge AA Emplacement (734, 282) — with 6-connected gun barrel (0 structural pins!)
  const AA = OBSERVATORY_LAYOUT.aa;
  kit.foundation(AA.x - 4, AA.z - 4, AA.x + 4, AA.z + 4, AA.y, CONCRETE, CONCRETE, 6);
  kit.cylinder(AA.x + 0.5, AA.z + 0.5, 4.2, AA.y + 1, AA.y + 2, BARRICADE, true);
  kit.clear(AA.x - 1, AA.y + 1, AA.z - 5, AA.x, AA.y + 2, AA.z - 3); // north entry gap toward Flag F
  kit.box(AA.x - 1, AA.y + 1, AA.z - 1, AA.x + 1, AA.y + 1, AA.z + 1, METAL);
  kit.box(AA.x, AA.y + 2, AA.z, AA.x, AA.y + 3, AA.z, METAL);
  kit.orthoLine(AA.x, AA.y + 3, AA.z, AA.x - 2, AA.y + 5, AA.z + 2, RUST); // twin-feel elevated barrel facing SW fjord
  kit.box(AA.x + 2, AA.y + 1, AA.z - 2, AA.x + 3, AA.y + 1, AA.z - 1, DUST_CRATE);
  kit.feature('cover', { cover: 'aa-pit', x: AA.x + 0.5, z: AA.z + 0.5, height: 4 });

  // 5c. Smoking Wrecked Scout Helicopter on NW Ridge Crest (701, 226) — 6-connected rotor & tail (0 pins!)
  const WH = OBSERVATORY_LAYOUT.wreckHeli;
  wreckHeli(kit, WH.x, WH.z, { smoking: true, id: 'frostpeak-wreck-heli', floorY: WH.y });
  // Clear wreckHeli's diagonal rotor & unlinked tail fin and rebuild 100% 6-connected!
  kit.clear(WH.x - 9, WH.y + 1, WH.z - 6, WH.x + 5, WH.y + 5, WH.z + 6);
  kit.box(WH.x - 2, WH.y + 1, WH.z - 1, WH.x + 2, WH.y + 2, WH.z + 1, METAL);
  kit.box(WH.x - 1, WH.y + 3, WH.z - 1, WH.x + 1, WH.y + 3, WH.z + 1, METAL);
  kit.set(WH.x + 3, WH.y + 1, WH.z, METAL);
  kit.set(WH.x + 3, WH.y + 2, WH.z, GLASS); // glazed nose canopy resting on solid nose skid
  kit.box(WH.x - 7, WH.y + 1, WH.z, WH.x - 3, WH.y + 2, WH.z, RUST); // grounded tail boom
  kit.box(WH.x - 7, WH.y + 3, WH.z, WH.x - 7, WH.y + 4, WH.z, RUST); // vertical tail fin directly atop boom
  // 6-connected cross rotor blades centered directly atop rotor mast (WH.x, WH.y + 4, WH.z)
  kit.box(WH.x - 4, WH.y + 4, WH.z, WH.x + 4, WH.y + 4, WH.z, METAL);
  kit.box(WH.x, WH.y + 4, WH.z - 4, WH.x, WH.y + 4, WH.z + 4, METAL);
  kit.box(WH.x - 3, WH.y, WH.z - 2, WH.x + 3, WH.y, WH.z + 2, SCORCHED_EARTH);

  // 5d. Parked Arctic Tracked Snowplow Truck along East Road Shoulder (774, 252)
  const TR = OBSERVATORY_LAYOUT.truck;
  arcticTruck(kit, TR.x, TR.z, { alongX: true, snowplow: true, colour: BUS_YELLOW, floorY: TR.y });

  // 5e. East Service Yard: Twin Arctic Heating Fuel Tanks + Expedition Shipping Containers + Supply Crates
  fuelTankHoriz(kit, 785, 260, { alongX: true, length: 8, r: 1.6, floorY: FLOOR_Y, mat: PALE });
  fuelTankHoriz(kit, 785, 266, { alongX: true, length: 8, r: 1.6, floorY: FLOOR_Y, mat: PALE });
  shippingContainer(kit, 783, 275, { alongX: true, length: 8, colour: TEAL_SIDING, openEnds: true, stack: 1, floorY: FLOOR_Y });
  shippingContainer(kit, 783, 281, { alongX: true, length: 7, colour: TRUCK_RED, openEnds: false, stack: 2, floorY: FLOOR_Y });

  supplyCrates(kit, 749, 211, { w: 2, d: 2, h: 2, floorY: FLOOR_Y, tarp: true });
  supplyCrates(kit, 712, 238, { w: 2, d: 3, h: 2, floorY: FLOOR_Y, tarp: false });
  supplyCrates(kit, 779, 254, { w: 2, d: 2, h: 1, floorY: FLOOR_Y, tarp: false });

  // 5f. Axis-Aligned Low Wind-Swept Snow-Trench Parapets (replacing zigzag 1m white snowBerm walls!)
  // Each trench pairs a frost-packed BB_SAND windward apron (smoothly blended by GroundSurface/OrganicShapes)
  // with a low 1 m PALE frost-revetment crest beveled into a wind-swept 0.25 m sloped parapet in shapes/observatory.js!
  const snowTrenches = [];
  const placeSnowTrench = (x0, z0, x1, z1, face, gapAt = null) => {
    const alongX = z0 === z1;
    const dx = face === '+x' ? 1 : face === '-x' ? -1 : 0;
    const dz = face === '+z' ? 1 : face === '-z' ? -1 : 0;
    const len = alongX ? Math.abs(x1 - x0) : Math.abs(z1 - z0);
    const stepX = alongX ? Math.sign(x1 - x0) : 0;
    const stepZ = alongX ? 0 : Math.sign(z1 - z0);
    for (let i = 0; i <= len; i++) {
      if (gapAt && i >= gapAt[0] && i <= gapAt[1]) continue;
      const x = x0 + stepX * i, z = z0 + stepZ * i;
      if (!inSite(x, z, 2) || kit.isRoad(x, z, 2.5)) continue;
      const g = kit.top(x, z);
      kit.set(x, g + 1, z, PALE);
      // Windward frost-packed BB_SAND drift toe painted smoothly into the snow terrain
      const ax = x + dx, az = z + dz;
      if (inSite(ax, az, 2) && !kit.isRoad(ax, az, 2.0)) kit.paint(ax, az, BB_SAND);
      snowTrenches.push({ x, y: g + 1, z, face });
    }
  };
  placeSnowTrench(708, 204, 722, 204, '-z', [6, 7]);   // North-West crest trench (clear of sandbagNest 726,206)
  placeSnowTrench(749, 205, 774, 205, '-z', [12, 13]); // North-East crest trench
  placeSnowTrench(694, 215, 694, 232, '-x', [8, 9]);   // West ridge flank trench
  placeSnowTrench(695, 256, 701, 256, '+z');           // SW foreground Terminal trench (clean axis-aligned, zero zigzag!)
  placeSnowTrench(753, 287, 775, 287, '+z', [10, 11]); // South Command Bunker flank trench
  kit.feature('snow-trenches', { cells: snowTrenches });

  // Sandbag MG Nests guarding North crest, SW climb & East road approach
  sandbagNest(kit, 726, 206, { facing: '-z', snowCap: true, floorY: FLOOR_Y });
  sandbagNest(kit, 704, 258, { facing: '-x', snowCap: true, floorY: FLOOR_Y });
  sandbagNest(kit, 784, 232, { facing: '+x', snowCap: true, floorY: FLOOR_Y });

  // Concrete Jersey Barriers flanking the East Road Entry (strictly clear of road width!)
  concreteBarrier(kit, 786, 236, { alongX: true, length: 4, height: 2, floorY: FLOOR_Y });
  concreteBarrier(kit, 786, 252, { alongX: true, length: 4, height: 2, floorY: FLOOR_Y });
  concreteBarrier(kit, 747, 256, { alongX: true, length: 3, height: 1, floorY: FLOOR_Y });
  kit.feature('jersey-barriers', {
    runs: [
      { x0: 784, x1: 787, z: 236, y0: FLOOR_Y + 1, y1: FLOOR_Y + 2, alongX: true },
      { x0: 784, x1: 787, z: 252, y0: FLOOR_Y + 1, y1: FLOOR_Y + 2, alongX: true },
      { x0: 746, x1: 748, z: 256, y0: FLOOR_Y + 1, y1: FLOOR_Y + 1, alongX: true },
    ],
  });

  // 5g. Subtle Flag Plaza Gravel/Concrete Apron around Flag F (avoiding roads, spawns & cache)
  for (let z = 243; z <= 253; z++) {
    for (let x = 733; x <= 743; x++) {
      if (kit.isRoad(x, z, 0)) continue;
      if (Math.hypot(x + 0.5 - 738, z + 0.5 - 248) <= 5.2) {
        kit.paint(x, z, GRAVEL);
      }
    }
  }

  // 5h. Outer Alpine Ridge Blending: granite outcrops & wind-stunted snow-capped spruce krummholz
  // Strictly inside SITE_BOXES.observatory with >= 4 m road clearance and clear of cableway & plateau!
  const rng = seededRandom(0x46525354);
  for (let i = 0; i < 65; i++) {
    const x = BOX.minX + 5 + Math.floor(rng() * (BOX.maxX - BOX.minX - 10));
    const z = BOX.minZ + 5 + Math.floor(rng() * (BOX.maxZ - BOX.minZ - 10));
    if (!inSite(x, z, 5)) continue;
    // Keep flat summit plateau, cableway corridor, and radar topple lane clean
    if (Math.hypot(x - 738, z - 248) < 46) continue;
    if (x >= 656 && x <= 712 && z >= 234 && z <= 256) continue; // cableway lane
    if (x >= 709 && x <= 722 && z >= 180 && z <= 220) continue; // radar topple lane
    if (roadClearance(x + 0.5, z + 0.5) < 4.5) continue;
    const h = kit.top(x, z);
    if (h < 32 || h > 50) continue;
    if (rng() < 0.42) {
      graniteBoulder(kit, x, z, rng, { radius: 1.4 + rng() * 1.1, snow: false });
    } else if (h <= 47) {
      nordicPine(kit, x, z, 6 + Math.floor(rng() * 4), rng, { snowCap: true });
    }
  }

  // Reserve jeep pad cleanly (keeps 5m headroom above pad)
  const J = OBSERVATORY_LAYOUT.jeep;
  kit.reserve(J.x - 3.5, J.z - 3.5, J.x + 3.5, J.z + 3.5, 5, 'flag-F-jeep');
}

/**
 * Build Flag F — Frostpeak Observatory (`fjord`).
 * Writes strictly inside `SITE_BOXES.observatory` (656..816, 168..328).
 */
export function buildObservatory(kit) {
  buildObservatoryDome(kit);
  buildRadarTower(kit);
  buildCableway(kit);
  buildResearchComplex(kit);
  buildSummitYard(kit);
}
