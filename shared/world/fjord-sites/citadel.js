// Flag D, Bastion Citadel (512, 512) — THE ICONIC CENTERPIECE OF IRONFJORD!
// Fortified mid-fjord rocky island bastion blending dressed Nordic granite
// coastal fortress masonry (DUST_SANDSTONE + COBBLE_WALL) with hardened naval
// concrete (CONCRETE + METAL), spanning SITE_BOXES.citadel (404..620, 432..592).
//
// Major architectural zones:
//   1. Twin Armored Steel-Truss Causeway Bridges (citadel-west & citadel-east,
//      deckY = 31, 6 m tank headroom, 19 m clear boat channels) + Twin Fortified
//      Stone Barbican Gatehouses with overhead walkway arches.
//   2. Central 3-Storey Command Keep (south inner terrace y = 36 -> 54) with
//      sweeping staircases, grand ROOFLIGHT skylight War Room, tactical map
//      table, naval command consoles, framed GLASS windows, rooftop AA deck, and
//      the Steel Naval Radar Mast (y = 55..67, exported as CITADEL_RADAR_SPEC).
//   3. Iconic Red-and-White Striped Fjord Lighthouse (northern headland, y = 32
//      -> 67) with interior spiral stairs, 360-degree glazed lantern room,
//      blazing MC_GLOWSTONE beacon and smooth revolved patinated copper dome.
//   4. Four Coastal Artillery Casemates + Lit Underground Bunker Galleries
//      connecting the Command Keep, SW/SE batteries, and the Armored South Boat
//      Landing Quay (with sheltered twin-pier boat slipway).
//   5. North-East Garrison Barracks, North Watchtower, North Amphibious Pier,
//      Flag D Ceremonial Plaza, fortified coastal ramparts, tank courtyards,
//      smoking tank wreck, Czech hedgehogs, sandbag nests and alpine snowdrifts.
//
// Generator code: import block IDs ONLY from `../blocks.js` (zero worlddata/templates).

import {
  AIR, ASPHALT, BARRICADE, CONCRETE, CORRUGATED_STEEL, COBBLE_WALL, DUST_CRATE,
  DUST_ROCK, DUST_SANDSTONE, GLASS, GRAVEL, MC_GLOWSTONE, MC_WATER, METAL, PALE,
  PLANK, ROOF, ROOFLIGHT, RUST, SAND, SOOT_BRICK, STONE, TEAL_SIDING, TERRACOTTA_ROOF,
  TIMBER, TRUCK_RED, WHITE_PLASTER, ACCENT,
} from '../blocks.js';
import {
  FJORD_CELL_KIND as KIND, FJORD_CROSSINGS, SITE_BOXES, citadelIslandDist,
} from '../fjord-terrain.js';
import { FJORD_SITES, fjordReservedCells } from './layout.js';
import { roadClearance } from './plan.js';
import {
  FJORD_PALETTE, concreteBunker, nordicBuilding, pier, quayWall, snowDrift, steepGableRoof,
} from './kit.js';
import {
  arcticTruck, concreteBarrier, czechHedgehog, furnishConsole, furnishCrateShelf,
  furnishTable, mooringBollard, sandbagNest, supplyCrates, wreckTank,
} from './props.js';

const BOX = SITE_BOXES.citadel; // { minX: 404, maxX: 620, minZ: 432, maxZ: 592 }

// ------------------------------------------------ exported specs & layout data

/**
 * Exact Steel Naval Radar Mast specification on the Command Keep rooftop AA deck,
 * exported for `@engine-limits`'s `radar-citadel` dynamic map event (Flag D).
 * Top voxel (512, 67, 534) is solid METAL with open air at y = 68..69 for the
 * Three.js rotating radar head (`mount`). Topples south off the keep away from
 * Flag D (512, 512) and the east-west axis highway.
 */
export const CITADEL_RADAR_SPEC = Object.freeze({
  x: 512.5,
  z: 534.5,
  baseY: 55,
  topY: 67,
  mount: Object.freeze({ x: 512.5, y: 68, z: 534.5, scale: 1.15 }),
  anchor: Object.freeze({ x: 512.5, y: 68, z: 534.5 }),
  box: Object.freeze({ x0: 510, y0: 55, z0: 532, x1: 514, y1: 67, z1: 536 }),
  blocks: Object.freeze([METAL, RUST, CONCRETE, PALE, ACCENT]),
  topple: Object.freeze({
    hinge: Object.freeze([512.5, 55, 536]),
    dir: Object.freeze([0, 1]),
    minRise: 3,
  }),
});

/** Shared authoritative geometry constants for `shapes/citadel.js` and `mesh-pieces/sites/fjord-citadel.js`. */
export const CITADEL_LAYOUT = Object.freeze({
  box: BOX,
  bridges: Object.freeze([
    Object.freeze({
      id: 'citadel-west',
      deckX0: 404, deckX1: 463, z0: 507, z1: 516, trussZ0: 506, trussZ1: 517, deckY: 31,
      piers: Object.freeze([[407, 409], [422, 424], [444, 446], [458, 460]]),
      trussX0: 416, trussX1: 452, trussY0: 32, trussY1: 38, bayEvery: 4,
      portalXs: Object.freeze([420, 424, 428, 440, 444, 448]),
    }),
    Object.freeze({
      id: 'citadel-east',
      deckX0: 560, deckX1: 619, z0: 507, z1: 516, trussZ0: 506, trussZ1: 517, deckY: 31,
      piers: Object.freeze([[563, 565], [577, 579], [599, 601], [614, 616]]),
      trussX0: 571, trussX1: 607, trussY0: 32, trussY1: 38, bayEvery: 4,
      portalXs: Object.freeze([575, 579, 583, 595, 599, 603]),
    }),
  ]),
  barbicans: Object.freeze([
    Object.freeze({ id: 'west-barbican-n', x0: 461, z0: 499, x1: 468, z1: 506, floorY: 32, eave: 41, ridge: 46, door: 'e', axis: 'x' }),
    Object.freeze({ id: 'west-barbican-s', x0: 461, z0: 517, x1: 468, z1: 524, floorY: 32, eave: 41, ridge: 46, door: 'e', axis: 'x' }),
    Object.freeze({ id: 'east-barbican-n', x0: 555, z0: 499, x1: 562, z1: 506, floorY: 32, eave: 41, ridge: 46, door: 'w', axis: 'x' }),
    Object.freeze({ id: 'east-barbican-s', x0: 555, z0: 517, x1: 562, z1: 524, floorY: 32, eave: 41, ridge: 46, door: 'w', axis: 'x' }),
  ]),
  barbicanArches: Object.freeze([
    Object.freeze({ x0: 463, x1: 466, z0: 507, z1: 516, floorY: 38, parapetTop: 40 }),
    Object.freeze({ x0: 557, x1: 560, z0: 507, z1: 516, floorY: 38, parapetTop: 40 }),
  ]),
  keep: Object.freeze({
    s1: Object.freeze({ x0: 496, z0: 521, x1: 528, z1: 541, floorY: 36, topY: 42 }),
    s2: Object.freeze({ x0: 499, z0: 523, x1: 525, z1: 539, floorY: 42, topY: 48 }),
    s3: Object.freeze({ x0: 506, z0: 530, x1: 518, z1: 538, floorY: 48, topY: 54 }),
  }),
  radar: CITADEL_RADAR_SPEC,
  lighthouse: Object.freeze({
    cx: 530.5, cz: 474.5, baseY: 32, plinthTop: 35, galleryY: 56, lanternY0: 57, lanternY1: 59, domeY0: 61, domeY1: 63, finialTop: 66,
    bands: Object.freeze([
      Object.freeze({ y0: 36, y1: 40, r: 3.5, thickness: 0.75, mat: WHITE_PLASTER }),
      Object.freeze({ y0: 40, y1: 44, r: 3.5, thickness: 0.75, mat: TRUCK_RED }),
      Object.freeze({ y0: 44, y1: 48, r: 3.5, thickness: 0.75, mat: WHITE_PLASTER }),
      Object.freeze({ y0: 48, y1: 52, r: 3.5, thickness: 0.75, mat: TRUCK_RED }),
      Object.freeze({ y0: 52, y1: 56, r: 3.5, thickness: 0.75, mat: WHITE_PLASTER }),
    ]),
    dome: Object.freeze({
      y0: 61,
      profile: Object.freeze([[2.5, 0], [2.5, 1], [1.5, 1], [1.5, 3]]),
      mat: TERRACOTTA_ROOF,
    }),
  }),
  barracks: Object.freeze({ id: 'citadel-north-barracks', x0: 521, z0: 491, x1: 535, z1: 503, floorY: 36 }),
  watchtower: Object.freeze({ id: 'citadel-north-watch', x0: 511, z0: 465, x1: 517, z1: 471, floorY: 32 }),
  casemates: Object.freeze([
    Object.freeze({ id: 'citadel-battery-sw', x0: 474, z0: 541, x1: 486, z1: 551, floorY: 32, slits: ['w', 's'], door: 'e' }),
    Object.freeze({ id: 'citadel-battery-se', x0: 536, z0: 541, x1: 548, z1: 551, floorY: 32, slits: ['e', 's'], door: 'w' }),
    Object.freeze({ id: 'citadel-battery-nw', x0: 475, z0: 468, x1: 485, z1: 478, floorY: 32, slits: ['w', 'n'], door: 'e' }),
    Object.freeze({ id: 'citadel-battery-e',  x0: 539, z0: 522, x1: 549, z1: 532, floorY: 32, slits: ['e'],      door: 'w' }),
  ]),
  quay: Object.freeze({ x0: 500, z0: 567, x1: 524, z1: 572, deckY: 25 }),
  tunnel: Object.freeze({ floorY: 27, ceilY: 31 }),
  plazaLamps: Object.freeze([
    Object.freeze({ x: 504, z: 505 }),
    Object.freeze({ x: 520, z: 505 }),
    Object.freeze({ x: 504, z: 518 }),
    Object.freeze({ x: 520, z: 518 }),
  ]),
  quayLamps: Object.freeze([
    Object.freeze({ x: 503, z: 571, y0: 26, y1: 28 }),
    Object.freeze({ x: 521, z: 571, y0: 26, y1: 28 }),
    Object.freeze({ x: 503, z: 458, y0: 25, y1: 27 }),
  ]),
  barriers: Object.freeze([
    Object.freeze({ x: 486, z: 504, alongX: true }),
    Object.freeze({ x: 538, z: 519, alongX: true }),
    Object.freeze({ x: 502, z: 547, alongX: true }),
    Object.freeze({ x: 522, z: 547, alongX: true }),
  ]),
});

// ------------------------------------------------------------ keep-out helpers

function inSiteBox(x, z) {
  return x >= BOX.minX && x <= BOX.maxX && z >= BOX.minZ && z <= BOX.maxZ;
}

/** Build an exact keep-out tester covering all Flag D spawns, tank pads, flag, cache & road. */
function createKeepOut() {
  const rects = fjordReservedCells().filter(
    (r) => r.maxX >= BOX.minX && r.minX <= BOX.maxX && r.maxZ >= BOX.minZ && r.minZ <= BOX.maxZ,
  );
  // Explicit flag & supply cache keep-outs + tank drive-out corridors
  rects.push(
    { minX: 509, maxX: 515, minZ: 509, maxZ: 515 }, // Flag D (512, 512)
    { minX: 516, maxX: 521, minZ: 510, maxZ: 515 }, // Supply cache (518.5, 512.5)
    { minX: 472, maxX: 482, minZ: 517, maxZ: 534 }, // West tank pad + drive-out corridor to highway
    { minX: 542, maxX: 552, minZ: 490, maxZ: 507 }, // East tank pad + drive-out corridor to highway
  );
  return (x, z, margin = 1) => {
    if (!inSiteBox(x, z)) return true;
    if (roadClearance(x + 0.5, z + 0.5) < margin) return true;
    for (const r of rects) {
      if (x >= r.minX - margin && x <= r.maxX + margin && z >= r.minZ - margin && z <= r.maxZ + margin) return true;
    }
    return false;
  };
}

/** Fill only voxel cells that overlap a circular revolve band [rOuter - thickness, rOuter]. */
function fillRevolveBand(kit, cx, cz, y0, y1, rOuter, thickness, mat) {
  const rInner = Math.max(0, rOuter - thickness);
  const xMin = Math.floor(cx - rOuter - 0.5), xMax = Math.ceil(cx + rOuter + 0.5);
  const zMin = Math.floor(cz - rOuter - 0.5), zMax = Math.ceil(cz + rOuter + 0.5);
  for (let z = zMin; z <= zMax; z++) {
    for (let x = xMin; x <= xMax; x++) {
      let hit = false;
      for (let iz = 0; iz < 4 && !hit; iz++) {
        for (let ix = 0; ix < 4 && !hit; ix++) {
          const px = x + (ix + 0.5) / 4, pz = z + (iz + 0.5) / 4;
          const d = Math.hypot(px - cx, pz - cz);
          if (d <= rOuter + 1e-6 && d >= rInner - 1e-6) hit = true;
        }
      }
      if (hit) kit.box(x, y0, z, x, y1, z, mat);
    }
  }
}

/** Fill only voxel cells overlapping a solid revolve dome profile (matching `lattice-parts.js`). */
function fillRevolveDome(kit, cx, cz, y0, profile, mat) {
  const maxR = Math.max(...profile.map((p) => p[0]));
  const maxH = profile[profile.length - 1][1];
  const radiusAt = (ry) => {
    for (let i = 0; i + 1 < profile.length; i++) {
      const [r0, h0] = profile[i], [r1, h1] = profile[i + 1];
      if (ry >= h0 && ry <= h1) return h1 === h0 ? Math.max(r0, r1) : r0 + ((r1 - r0) * (ry - h0)) / (h1 - h0);
    }
    return -1;
  };
  for (let y = y0; y < y0 + maxH; y++) {
    for (let z = Math.floor(cz - maxR - 0.5); z <= Math.ceil(cz + maxR + 0.5); z++) {
      for (let x = Math.floor(cx - maxR - 0.5); x <= Math.ceil(cx + maxR + 0.5); x++) {
        let hit = false;
        for (let iy = 0; iy < 4 && !hit; iy++) {
          const r = radiusAt(y - y0 + (iy + 0.5) / 4);
          if (r <= 0) continue;
          for (let iz = 0; iz < 4 && !hit; iz++) {
            for (let ix = 0; ix < 4 && !hit; ix++) {
              const d = Math.hypot(x + (ix + 0.5) / 4 - cx, z + (iz + 0.5) / 4 - cz);
              if (d <= r + 1e-6) hit = true;
            }
          }
        }
        if (hit) kit.set(x, y, z, mat);
      }
    }
  }
}

// ------------------------------------------------ 1. Twin bridges & barbicans

function buildCausewayBridges(kit) {
  const { kind } = kit.terrain;
  for (const br of CITADEL_LAYOUT.bridges) {
    const { deckX0, deckX1, z0, z1, trussZ0, trussZ1, deckY, piers, trussX0, trussX1, trussY0, trussY1, bayEvery, portalXs } = br;

    // 1a. Grounded Nordic granite & concrete piers (leaving a 19 m clear boat channel in the center!)
    for (const [px0, px1] of piers) {
      for (let z = trussZ0; z <= trussZ1; z++) {
        for (let x = px0; x <= px1; x++) {
          const bed = Math.min(kit.bed(x, z), kit.top(x, z));
          for (let y = Math.max(1, bed); y <= deckY - 1; y++) {
            let m = CONCRETE;
            if (y <= 23) m = COBBLE_WALL;
            else if (y <= 28) m = DUST_SANDSTONE;
            kit.set(x, y, z, m);
          }
        }
      }
      // Pointed granite cutwater noses projecting 1 m N/S into the fjord current
      const midX = (px0 + px1) >> 1;
      for (const cz of [trussZ0 - 1, trussZ1 + 1]) {
        const bed = Math.min(kit.bed(midX, cz), kit.top(midX, cz));
        for (let y = Math.max(1, bed); y <= 27; y++) {
          kit.set(midX, y, cz, y <= 23 ? COBBLE_WALL : DUST_SANDSTONE);
        }
      }
    }

    // 1b. Heavy METAL structural bridge deck underside (y = 30, span 10 -> supports 19 m channel!)
    //     plus ASPHALT road deck (y = 31) with PALE curbs and CONCRETE outer parapet fenders.
    for (let x = deckX0; x <= deckX1; x++) {
      for (let z = trussZ0; z <= trussZ1; z++) {
        kit.set(x, deckY - 1, z, METAL);
        if (z >= z0 && z <= z1) {
          const edge = z === z0 || z === z1;
          kit.set(x, deckY, z, edge ? PALE : ASPHALT);
          // Guarantee >= 6 m open headroom for tanks (y = 32..37)
          kit.box(x, deckY + 1, z, x, deckY + 6, z, AIR);
        } else {
          // Outer steel/concrete fender curb at trussZ0/trussZ1
          kit.set(x, deckY, z, CONCRETE);
          kit.set(x, deckY + 1, z, CONCRETE);
        }
      }
    }

    // Also fill any remaining KIND.BRIDGE cells matching terrain (safety belt)
    const crossing = FJORD_CROSSINGS.find((c) => c.id === br.id);
    if (crossing) {
      for (let z = z0; z <= z1; z++) {
        for (let x = deckX0; x <= deckX1; x++) {
          if (kind[z * kit.SX + x] === KIND.BRIDGE) {
            kit.set(x, deckY - 1, z, METAL);
            kit.set(x, deckY, z, (z === z0 || z === z1) ? PALE : ASPHALT);
          }
        }
      }
    }

    // 1c. Twin armored overhead steel Warren trusses along trussZ0 & trussZ1 (y = 32..38)
    for (const tz of [trussZ0, trussZ1]) {
      kit.box(trussX0, trussY0, tz, trussX1, trussY0, tz, METAL); // bottom chord
      kit.box(trussX0, trussY1, tz, trussX1, trussY1, tz, METAL); // top chord
      let bay = 0;
      for (let x = trussX0; x <= trussX1; x += bayEvery, bay++) {
        kit.box(x, trussY0, tz, x, trussY1, tz, METAL); // vertical post
        const nx = Math.min(trussX1, x + bayEvery);
        if (nx > x) {
          if (bay % 2 === 0) kit.orthoLine(x, trussY0, tz, nx, trussY1, tz, RUST);
          else kit.orthoLine(x, trussY1, tz, nx, trussY0, tz, RUST);
        }
      }
    }

    // Overhead portal cross-ties at y = 38 (7 m above deckY -> 6 m clear air y = 32..37!)
    // Placed at stations within <= 4 m of a pier so METAL span stays well inside 10 (0 pins!).
    for (const px of portalXs) {
      kit.box(px, trussY1, trussZ0, px, trussY1, trussZ1, METAL);
    }
    // Bridge deck bulkhead beacon lamps recessed under the twin main pier portal headers
    for (const px of [portalXs[1], portalXs[portalXs.length - 2]]) {
      kit.set(px, trussY1, 511, MC_GLOWSTONE);
      kit.set(px, trussY1, 512, MC_GLOWSTONE);
      kit.feature('citadel-lamp', { x: px, y: trussY1, z: 511, mount: 'ceiling' });
      kit.feature('citadel-lamp', { x: px, y: trussY1, z: 512, mount: 'ceiling' });
    }

    // Low armored parapet rail on bridge ends outside the truss
    for (const tz of [trussZ0, trussZ1]) {
      for (let x = deckX0; x < trussX0; x++) kit.set(x, deckY + 1, tz, (x % 3 === 0) ? METAL : CONCRETE);
      for (let x = trussX1 + 1; x <= deckX1; x++) kit.set(x, deckY + 1, tz, (x % 3 === 0) ? METAL : CONCRETE);
    }

    kit.feature('bridge', { id: br.id, x: (deckX0 + deckX1) / 2, z: 512, deckY });
  }
}

function buildBarbicanGatehouses(kit) {
  const towers = [];
  for (const t of CITADEL_LAYOUT.barbicans) {
    const { id, x0, z0, x1, z1, floorY, eave, door, axis } = t;
    const h = eave - floorY; // 9 m tall (2 storeys: floor 32, upper 38, eave 41)
    const midY = floorY + 6; // y = 38 (aligns 100% flush with the y = 38 barbican arch walkway!)

    // Grounded heavy foundation + stone tower shell
    kit.foundation(x0, z0, x1, z1, floorY, CONCRETE, COBBLE_WALL, h + 8);
    kit.walls(x0, z0, x1, z1, floorY + 1, eave, DUST_SANDSTONE);
    kit.walls(x0, z0, x1, z1, floorY + 1, floorY + 2, COBBLE_WALL);
    // Corner quoins in dressed granite & concrete reinforcement
    for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
      kit.box(cx, floorY + 1, cz, cx, eave, cz, CONCRETE);
    }
    // Second floor slab at y = 38 (interior clear 33..37 on ground, 39..41 on upper!)
    kit.box(x0 + 1, midY, z0 + 1, x1 - 1, midY, z1 - 1, CONCRETE);
    // Ceiling slab at eave + 1 = 42
    kit.box(x0 + 1, eave + 1, z0 + 1, x1 - 1, eave + 1, z1 - 1, PLANK);

    // Interior walkable staircase (north/south side away from arch door) rising 32 -> 38 (5 steps!)
    const stairZ = z0 < 512 ? z0 + 1 : z1 - 1;
    const stairX0 = x0 + 1; // 5 steps: x0+1 .. x0+5 (33..37 -> lands flush on 38 at x0+6!)
    kit.box(stairX0, midY, stairZ, x1 - 2, midY, stairZ, AIR); // headroom slot
    for (let s = 0; s < 5; s++) {
      kit.box(stairX0 + s, floorY + 1, stairZ, stairX0 + s, floorY + 1 + s, stairZ, PLANK);
    }
    const stairRec = { x0: stairX0, y0: floorY + 1, z0: stairZ, x1: stairX0 + 4, y1: floorY + 5, z1: stairZ, rise: '+x', material: PLANK };

    // Ground doorway opening toward the island courtyard (2 wide x 3 tall)
    const mz = (z0 + z1) >> 1;
    const doorX = door === 'e' ? x1 : x0;
    const doorFace = door === 'e' ? '+x' : '-x';
    kit.box(doorX, floorY + 1, mz - 1, doorX, floorY + 3, mz, AIR);
    const doorRecs = [{ face: doorFace, line: doorX, u0: mz - 1, u1: mz, y0: floorY + 1, y1: floorY + 3 }];

    // Upper doorway opening flush onto the overhead barbican arch walkway (x = 464..465 / 558..559, y = 38)
    const archWallZ = z0 < 512 ? z1 : z0;
    const archFace = z0 < 512 ? '+z' : '-z';
    const mx = (x0 + x1) >> 1;
    kit.box(mx, midY + 1, archWallZ, mx + 1, midY + 3, archWallZ, AIR);
    doorRecs.push({ face: archFace, line: archWallZ, u0: mx, u1: mx + 1, y0: midY + 1, y1: midY + 3 });

    // Grounded GLASS observation windows (y = 34..35 on ground, y = 40 on upper)
    const windowRecs = [];
    const outerBridgeX = door === 'e' ? x0 : x1;
    const outerBridgeFace = door === 'e' ? '-x' : '+x';
    const outerSideZ = z0 < 512 ? z0 : z1;
    const outerSideFace = z0 < 512 ? '-z' : '+z';
    for (const [wy0, wy1] of [[floorY + 2, floorY + 3], [midY + 2, midY + 2]]) {
      // Facing the approaching bridge
      kit.box(outerBridgeX, wy0, mz - 1, outerBridgeX, wy1, mz, GLASS);
      windowRecs.push({ face: outerBridgeFace, line: outerBridgeX, u0: mz - 1, u1: mz, y0: wy0, y1: wy1 });
      // Facing the open fjord water
      kit.box(mx - 1, wy0, outerSideZ, mx, wy1, outerSideZ, GLASS);
      windowRecs.push({ face: outerSideFace, line: outerSideZ, u0: mx - 1, u1: mx, y0: wy0, y1: wy1 });
    }

    // Pitched 1:1 Norwegian dark slate gable roof (compatible with roofPitch + roofSkins!)
    const builtRoof = steepGableRoof(kit, x0, z0, x1, z1, eave + 1, {
      axis, roofMat: ROOF, gableMat: DUST_SANDSTONE, rafterMat: TIMBER, pitch: '1:1', overhang: 1, rafterEnds: true,
    });

    // Recessed interior ceiling lamps
    const lamps = [
      { x: mx, y: midY, z: mz, mount: 'ceiling' },
      { x: mx, y: eave + 1, z: mz, mount: 'ceiling' },
    ];
    for (const l of lamps) kit.set(l.x, l.y, l.z, MC_GLOWSTONE);

    const rec = kit.feature('building', {
      id, flag: 'D', minX: x0, minZ: z0, maxX: x1, maxZ: z1,
      floorY, eave, ridge: builtRoof.ridgeY, floors: 2, storeyH: 5, axis,
      wall: DUST_SANDSTONE, roofMat: ROOF, quoin: CONCRETE, trimMat: TIMBER, roofStyle: 'gable',
      enterable: true, hard: true,
      doors: doorRecs, stairs: [stairRec], windows: windowRecs, lamps,
    });
    kit.feature('hard-building', { flag: 'D', id, minX: x0, minZ: z0, maxX: x1, maxZ: z1 });
    towers.push(rec);
  }

  // Overhead armored Barbican Gatehouse Arch Bridges spanning z = 507..516 at y = 38 (6 m clear headroom!)
  for (const arch of CITADEL_LAYOUT.barbicanArches) {
    const { x0, x1, z0, z1, floorY, parapetTop } = arch;
    // Heavy METAL underside floor at y = 38 (span 10 -> 5 steps max from towers at 506 & 517 -> 0 pins!)
    kit.box(x0, floorY, z0, x1, floorY, z1, METAL);
    // Stone bridge parapet walls on west & east edges (y = 39..40) with crenellated merlons
    for (let z = z0; z <= z1; z++) {
      kit.set(x0, floorY + 1, z, DUST_SANDSTONE);
      kit.set(x1, floorY + 1, z, DUST_SANDSTONE);
      if ((z - z0) % 2 === 0) {
        kit.set(x0, parapetTop, z, DUST_SANDSTONE);
        kit.set(x1, parapetTop, z, DUST_SANDSTONE);
      }
    }
    // Warm recessed archway ceiling lamps centered over the roadway
    const mx = (x0 + x1) >> 1;
    kit.set(mx, floorY, 511, MC_GLOWSTONE);
    kit.set(mx, floorY, 512, MC_GLOWSTONE);
    kit.feature('citadel-lamp', { x: mx, y: floorY, z: 511, mount: 'ceiling' });
    kit.feature('citadel-lamp', { x: mx, y: floorY, z: 512, mount: 'ceiling' });
  }
  return towers;
}

// ------------------------------------------------ 2. Central 3-Storey Command Keep

function buildCommandKeep(kit) {
  const { s1, s2, s3 } = CITADEL_LAYOUT.keep;
  const stairs = [];
  const windows = [];
  const doors = [];
  const lamps = [];

  // ----- STOREY 1: Ground Fortress Hall & Stepped Granite Bastion (496..528, 521..541, y = 36..42)
  kit.foundation(s1.x0, s1.z0, s1.x1, s1.z1, s1.floorY, CONCRETE, COBBLE_WALL, 24);
  kit.walls(s1.x0, s1.z0, s1.x1, s1.z1, s1.floorY + 1, s1.topY, DUST_SANDSTONE);
  kit.walls(s1.x0, s1.z0, s1.x1, s1.z1, s1.floorY + 1, s1.floorY + 2, COBBLE_WALL);

  // Massive 3x3 concrete armored corner bastion buttresses (anchor the whole fortress silhouette)
  for (const [bx, bz] of [
    [s1.x0, s1.z0], [s1.x1 - 2, s1.z0], [s1.x0, s1.z1 - 2], [s1.x1 - 2, s1.z1 - 2],
  ]) {
    kit.box(bx, s1.floorY + 1, bz, bx + 2, s1.topY + 1, bz + 2, CONCRETE);
    kit.box(bx, s1.floorY + 1, bz, bx + 2, s1.floorY + 2, bz + 2, COBBLE_WALL);
  }
  // Vertical exterior granite pilasters every 6 m along north & south facades
  for (let x = s1.x0 + 6; x <= s1.x1 - 6; x += 6) {
    kit.box(x, s1.floorY + 1, s1.z0, x, s1.topY, s1.z0, CONCRETE);
    kit.box(x, s1.floorY + 1, s1.z1, x, s1.topY, s1.z1, CONCRETE);
  }

  // Storey 2 floor slab at y = 42 (heavy CONCRETE span 10 + interior column grid -> 0 pins!)
  kit.box(s1.x0 + 1, s1.topY, s1.z0 + 1, s1.x1 - 1, s1.topY, s1.z1 - 1, CONCRETE);
  // Battlement parapet rim around the outer Storey 2 terrace promenade (y = 43..44)
  kit.walls(s1.x0, s1.z0, s1.x1, s1.z1, s1.topY + 1, s1.topY + 1, DUST_SANDSTONE);
  for (let x = s1.x0 + 3; x <= s1.x1 - 3; x += 2) {
    kit.set(x, s1.topY + 2, s1.z0, DUST_SANDSTONE);
    kit.set(x, s1.topY + 2, s1.z1, DUST_SANDSTONE);
  }
  for (let z = s1.z0 + 3; z <= s1.z1 - 3; z += 2) {
    kit.set(s1.x0, s1.topY + 2, z, DUST_SANDSTONE);
    kit.set(s1.x1, s1.topY + 2, z, DUST_SANDSTONE);
  }

  // Interior structural support columns on an aligned grid (y = 37..41) directly beneath Storey 2/3 load walls!
  for (const cx of [506, 512, 518]) {
    for (const cz of [527, 530, 536]) {
      kit.box(cx, s1.floorY + 1, cz, cx, s1.topY - 1, cz, CONCRETE);
    }
  }

  // Ground-floor doorways: Grand North Portal facing Flag D (510..514), East/West flank portals, South portal
  kit.box(510, s1.floorY + 1, s1.z0, 514, s1.floorY + 4, s1.z0, AIR);
  doors.push({ face: '-z', line: s1.z0, u0: 510, u1: 514, y0: s1.floorY + 1, y1: s1.floorY + 4, arch: true });
  kit.box(s1.x0, s1.floorY + 1, 530, s1.x0, s1.floorY + 3, 532, AIR);
  doors.push({ face: '-x', line: s1.x0, u0: 530, u1: 532, y0: s1.floorY + 1, y1: s1.floorY + 3 });
  kit.box(s1.x1, s1.floorY + 1, 530, s1.x1, s1.floorY + 3, 532, AIR);
  doors.push({ face: '+x', line: s1.x1, u0: 530, u1: 532, y0: s1.floorY + 1, y1: s1.floorY + 3 });
  kit.box(511, s1.floorY + 1, s1.z1, 513, s1.floorY + 3, s1.z1, AIR);
  doors.push({ face: '+z', line: s1.z1, u0: 511, u1: 513, y0: s1.floorY + 1, y1: s1.floorY + 3 });

  // Ground-floor framed GLASS windows (y = 39..40 on solid plinth/wall sill)
  for (const [u0, u1] of [[500, 501], [504, 505], [519, 520], [523, 524]]) {
    kit.box(u0, 39, s1.z0, u1, 40, s1.z0, GLASS);
    windows.push({ face: '-z', line: s1.z0, u0, u1, y0: 39, y1: 40 });
    kit.box(u0, 39, s1.z1, u1, 40, s1.z1, GLASS);
    windows.push({ face: '+z', line: s1.z1, u0, u1, y0: 39, y1: 40 });
  }
  for (const [u0, u1] of [[525, 526], [535, 536]]) {
    kit.box(s1.x0, 39, u0, s1.x0, 40, u1, GLASS);
    windows.push({ face: '-x', line: s1.x0, u0, u1, y0: 39, y1: 40 });
    kit.box(s1.x1, 39, u0, s1.x1, 40, u1, GLASS);
    windows.push({ face: '+x', line: s1.x1, u0, u1, y0: 39, y1: 40 });
  }

  // Sweeping twin interior Grand Staircases rising Storey 1 (36) -> Storey 2 (42)
  // West stair: x = 501..505, z = 524..525, rises +x onto solid landing x = 506; East stair: 519..523 rises -x onto 518!
  kit.box(501, s1.topY, 524, 505, s1.topY, 525, AIR);
  for (let s = 0; s < 5; s++) kit.box(501 + s, s1.floorY + 1, 524, 501 + s, s1.floorY + 1 + s, 525, DUST_SANDSTONE);
  stairs.push({ x0: 501, y0: s1.floorY + 1, z0: 524, x1: 505, y1: s1.floorY + 5, z1: 525, rise: '+x', material: DUST_SANDSTONE });

  kit.box(519, s1.topY, 524, 523, s1.topY, 525, AIR);
  for (let s = 0; s < 5; s++) kit.box(523 - s, s1.floorY + 1, 524, 523 - s, s1.floorY + 1 + s, 525, DUST_SANDSTONE);
  stairs.push({ x0: 519, y0: s1.floorY + 1, z0: 524, x1: 523, y1: s1.floorY + 5, z1: 525, rise: '-x', material: DUST_SANDSTONE });

  // Ground-floor tactical furnishings (clear of doors, stairs & underground descent at 501..503, 532..539) & ceiling lamps
  furnishCrateShelf(kit, 498, s1.floorY, 535, { alongX: false, length: 4 });
  furnishCrateShelf(kit, 526, s1.floorY, 535, { alongX: false, length: 4 });
  furnishTable(kit, 500, s1.floorY, 527, { w: 3, d: 2 });
  furnishTable(kit, 521, s1.floorY, 527, { w: 3, d: 2 });
  for (const lx of [500, 508, 516, 524]) {
    for (const lz of [528, 536]) {
      kit.set(lx, s1.topY, lz, MC_GLOWSTONE);
      lamps.push({ x: lx, y: s1.topY, z: lz, mount: 'ceiling' });
    }
  }

  // ----- STOREY 2: GRAND WAR ROOM WITH ROOFLIGHT SKYLIGHTS (499..525, 523..539, y = 42..48)
  kit.walls(s2.x0, s2.z0, s2.x1, s2.z1, s2.floorY + 1, s2.topY, DUST_SANDSTONE);
  for (const [cx, cz] of [[s2.x0, s2.z0], [s2.x1, s2.z0], [s2.x0, s2.z1], [s2.x1, s2.z1]]) {
    kit.box(cx, s2.floorY + 1, cz, cx, s2.topY, cz, CONCRETE);
  }
  // Storey 2 ceiling slab at y = 48 (CONCRETE frame + grand ROOFLIGHT skylight bays over War Room!)
  kit.box(s2.x0, s2.topY, s2.z0, s2.x1, s2.topY, s2.z1, CONCRETE);
  // Support columns in War Room (aligned directly over Storey 1 columns & carrying Storey 3 + skylight purlins!)
  for (const cx of [506, 512, 518]) {
    for (const cz of [530, 538]) {
      if (cx === 512 && cz === 538) continue; // keep Storey 2->3 stairwell landing clear
      kit.box(cx, s2.floorY + 1, cz, cx, s2.topY - 1, cz, CONCRETE);
    }
  }
  // North War Room center column supporting the skylight ridge purlin (aligned over (512, 527)!)
  kit.box(512, s2.floorY + 1, 527, 512, s2.topY - 1, 527, CONCRETE);
  // Grand ROOFLIGHT skylight ceiling bays (strictly outside Storey 3 footprint 506..518, 530..538!)
  // Purlin ribs left every 4 cells so ROOFLIGHT (span 6) has huge structural margin!
  for (let x = s2.x0 + 2; x <= s2.x1 - 2; x++) {
    for (let z = s2.z0 + 2; z <= s2.z1 - 2; z++) {
      if (x >= s3.x0 - 1 && x <= s3.x1 + 1 && z >= s3.z0 - 1 && z <= s3.z1 + 1) continue;
      if ((x - s2.x0) % 4 === 0 || (z - s2.z0) % 4 === 0) continue;
      kit.set(x, s2.topY, z, ROOFLIGHT);
    }
  }
  // Low concrete parapet rim + sandbag fighting positions around Storey 2 roof deck
  kit.walls(s2.x0, s2.z0, s2.x1, s2.z1, s2.topY + 1, s2.topY + 1, CONCRETE);
  for (const [bx0, bz0, bx1, bz1] of [
    [s2.x0 + 1, s2.z0 + 1, s2.x0 + 5, s2.z0 + 1],
    [s2.x1 - 5, s2.z0 + 1, s2.x1 - 1, s2.z0 + 1],
    [s2.x0 + 1, s2.z1 - 1, s2.x0 + 4, s2.z1 - 1],
    [s2.x1 - 4, s2.z1 - 1, s2.x1 - 1, s2.z1 - 1],
  ]) {
    kit.box(bx0, s2.topY + 1, bz0, bx1, s2.topY + 1, bz1, BARRICADE);
  }

  // Exterior doorways opening onto Storey 2 armored battlement walkway (West & East & North balcony)
  kit.box(s2.x0, s2.floorY + 1, 530, s2.x0, s2.floorY + 3, 532, AIR);
  doors.push({ face: '-x', line: s2.x0, u0: 530, u1: 532, y0: s2.floorY + 1, y1: s2.floorY + 3 });
  kit.box(s2.x1, s2.floorY + 1, 530, s2.x1, s2.floorY + 3, 532, AIR);
  doors.push({ face: '+x', line: s2.x1, u0: 530, u1: 532, y0: s2.floorY + 1, y1: s2.floorY + 3 });

  // Panoramic tall arched War Room GLASS observation windows (y = 44..46!) overlooking Flag D & fjord
  for (const [u0, u1] of [[502, 504], [508, 510], [514, 516], [520, 522]]) {
    kit.box(u0, 44, s2.z0, u1, 46, s2.z0, GLASS);
    windows.push({ face: '-z', line: s2.z0, u0, u1, y0: 44, y1: 46, arched: true });
  }
  for (const [u0, u1] of [[502, 503], [521, 522]]) {
    kit.box(u0, 44, s2.z1, u1, 46, s2.z1, GLASS);
    windows.push({ face: '+z', line: s2.z1, u0, u1, y0: 44, y1: 46, arched: true });
  }
  for (const [u0, u1] of [[526, 527], [534, 535]]) {
    kit.box(s2.x0, 44, u0, s2.x0, 46, u1, GLASS);
    windows.push({ face: '-x', line: s2.x0, u0, u1, y0: 44, y1: 46 });
    kit.box(s2.x1, 44, u0, s2.x1, 46, u1, GLASS);
    windows.push({ face: '+x', line: s2.x1, u0, u1, y0: 44, y1: 46 });
  }

  // War Room centerpiece: Tactical Fjord Map Table + Naval Command Consoles + ceiling lamps
  kit.box(509, s2.floorY + 1, 527, 515, s2.floorY + 1, 529, TIMBER);
  kit.box(510, s2.floorY + 1, 528, 514, s2.floorY + 1, 528, TEAL_SIDING); // fjord channel map inlay
  kit.set(512, s2.floorY + 1, 528, MC_GLOWSTONE); // glowing Bastion marker
  furnishConsole(kit, 501, s2.floorY, 535, { alongX: true, length: 4, lit: true });
  furnishConsole(kit, 520, s2.floorY, 535, { alongX: true, length: 4, lit: true });
  for (const [lx, lz] of [[503, 527], [512, 526], [521, 527], [503, 535], [521, 535], [512, 534]]) {
    if (kit.get(lx, s2.topY, lz) === CONCRETE) {
      kit.set(lx, s2.topY, lz, MC_GLOWSTONE);
      lamps.push({ x: lx, y: s2.topY, z: lz, mount: 'ceiling' });
    }
  }

  // Interior staircase rising Storey 2 (42) -> Storey 3 Command Bridge (48) inside Storey 3 footprint!
  // x = 508..512, z = 536..537, rises +x (5 steps: 43..47 -> lands flush on solid slab x = 513!)
  kit.box(508, s2.topY, 536, 512, s2.topY, 537, AIR);
  for (let s = 0; s < 5; s++) kit.box(508 + s, s2.floorY + 1, 536, 508 + s, s2.floorY + 1 + s, 537, PLANK);
  stairs.push({ x0: 508, y0: s2.floorY + 1, z0: 536, x1: 512, y1: s2.floorY + 5, z1: 537, rise: '+x', material: PLANK });

  // ----- STOREY 3: ARMORED NAVAL COMMAND BRIDGE & ROOFTOP AA/RADAR DECK (506..518, 530..538, y = 48..54)
  kit.walls(s3.x0, s3.z0, s3.x1, s3.z1, s3.floorY + 1, s3.topY, CONCRETE);
  kit.walls(s3.x0, s3.z0, s3.x1, s3.z1, s3.floorY + 1, s3.floorY + 1, DUST_SANDSTONE);
  // Roof AA & Radar deck at y = 54 (CONCRETE + METAL reinforcement under radar mast!)
  kit.box(s3.x0, s3.topY, s3.z0, s3.x1, s3.topY, s3.z1, CONCRETE);
  kit.box(510, s3.topY, 532, 514, s3.topY, 536, METAL);
  // Armored rooftop parapet rim (y = 55) with firing crenellations
  kit.walls(s3.x0, s3.z0, s3.x1, s3.z1, s3.topY + 1, s3.topY + 1, CONCRETE);
  for (let x = s3.x0 + 2; x <= s3.x1 - 2; x += 2) {
    kit.set(x, s3.topY + 1, s3.z0, BARRICADE);
    kit.set(x, s3.topY + 1, s3.z1, BARRICADE);
  }

  // Command Bridge doorway out onto Storey 2 roof deck (north face x = 511..513)
  kit.box(511, s3.floorY + 1, s3.z0, 513, s3.floorY + 3, s3.z0, AIR);
  doors.push({ face: '-z', line: s3.z0, u0: 511, u1: 513, y0: s3.floorY + 1, y1: s3.floorY + 3 });

  // Wrap-around armored bridge GLASS windows (y = 50..51)
  for (const [u0, u1] of [[508, 509], [515, 516]]) {
    kit.box(u0, 50, s3.z0, u1, 51, s3.z0, GLASS);
    windows.push({ face: '-z', line: s3.z0, u0, u1, y0: 50, y1: 51 });
  }
  kit.box(509, 50, s3.z1, 515, 51, s3.z1, GLASS);
  windows.push({ face: '+z', line: s3.z1, u0: 509, u1: 515, y0: 50, y1: 51 });
  for (const [u0, u1] of [[532, 535]]) {
    kit.box(s3.x0, 50, u0, s3.x0, 51, u1, GLASS);
    windows.push({ face: '-x', line: s3.x0, u0, u1, y0: 50, y1: 51 });
    kit.box(s3.x1, 50, u0, s3.x1, 51, u1, GLASS);
    windows.push({ face: '+x', line: s3.x1, u0, u1, y0: 50, y1: 51 });
  }

  // Bridge consoles (clear of north door 511..513, stair hatch 508..514 z=536..537, & east rooftop stair 516..517!)
  furnishConsole(kit, 508, s3.floorY, 532, { alongX: true, length: 2, lit: true });
  furnishConsole(kit, 511, s3.floorY, 534, { alongX: true, length: 3, lit: true });
  kit.set(509, s3.topY, 534, MC_GLOWSTONE);
  kit.set(515, s3.topY, 534, MC_GLOWSTONE);
  lamps.push({ x: 509, y: s3.topY, z: 534, mount: 'ceiling' }, { x: 515, y: s3.topY, z: 534, mount: 'ceiling' });

  // Staircase from Storey 3 (48) up to Rooftop AA & Radar Deck (54) on east wing (x = 516..517, z = 532..536, rises +z)
  // Leaves z = 531 open as a clean interior floor entry landing and z = 537 as the rooftop step-off!
  kit.box(516, s3.topY, 532, 517, s3.topY, 536, AIR);
  for (let s = 0; s < 5; s++) kit.box(516, s3.floorY + 1, 532 + s, 517, s3.floorY + 1 + s, 532 + s, METAL);
  stairs.push({ x0: 516, y0: s3.floorY + 1, z0: 532, x1: 517, y1: s3.floorY + 5, z1: 536, rise: '+z', material: METAL });

  // Rooftop twin-barrel AA pedestal on west deck wing (x = 508, z = 534, y = 55)
  kit.box(507, s3.topY + 1, 533, 509, s3.topY + 1, 535, METAL);
  kit.set(508, s3.topY + 2, 534, METAL);
  kit.orthoLine(508, s3.topY + 2, 534, 506, s3.topY + 4, 532, RUST);

  // ----- STEEL NAVAL RADAR MAST (CITADEL_RADAR_SPEC: x 510..514, z 532..536, y = 55..67)
  buildNavalRadarMast(kit);

  const keepRec = kit.feature('building', {
    id: 'citadel-command-keep', flag: 'D',
    minX: s1.x0, minZ: s1.z0, maxX: s1.x1, maxZ: s1.z1,
    floorY: s1.floorY, eave: s3.topY, ridge: CITADEL_RADAR_SPEC.topY,
    floors: 3, storeyH: 6, axis: 'x',
    wall: DUST_SANDSTONE, roofMat: CONCRETE, quoin: CONCRETE, trimMat: TIMBER, roofStyle: 'flat',
    enterable: true, hard: true,
    doors, stairs, windows, lamps,
  });
  kit.feature('hard-building', { flag: 'D', id: 'citadel-command-keep', minX: s1.x0, minZ: s1.z0, maxX: s1.x1, maxZ: s1.z1 });
  kit.feature('landmark', { id: 'bastion-radar-dome', kind: 'radar', x: CITADEL_RADAR_SPEC.x, y: CITADEL_RADAR_SPEC.topY, z: CITADEL_RADAR_SPEC.z });
  return keepRec;
}

function buildNavalRadarMast(kit) {
  const { box: rb, baseY, topY } = CITADEL_RADAR_SPEC;
  const cx = 512, cz = 534;
  // Base heavy concrete/steel corner footings on the y = 54 roof deck (y = 55..56)
  for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
    kit.box(cx + dx, baseY, cz + dz, cx + dx, baseY + 1, cz + dz, CONCRETE);
    kit.box(cx + dx, baseY + 2, cz + dz, cx + dx, baseY + 5, cz + dz, METAL); // y = 57..60
  }
  // Ring girder at y = 58 (baseHalf = 2)
  kit.walls(cx - 2, cz - 2, cx + 2, cz + 2, 58, 58, RUST);
  // Step-in ring girder at y = 61 (face-connected L-step from half=2 to half=1 -> 0 pins!)
  kit.walls(cx - 2, cz - 2, cx + 2, cz + 2, 61, 61, METAL);
  kit.walls(cx - 1, cz - 1, cx + 1, cz + 1, 61, 61, METAL);
  // Upper 4 lattice legs (half = 1, y = 62..67)
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    kit.box(cx + dx, 62, cz + dz, cx + dx, topY, cz + dz, METAL);
  }
  // Upper ring girder at y = 64
  kit.walls(cx - 1, cz - 1, cx + 1, cz + 1, 64, 64, RUST);
  // Mid-level horizontal steel cross-bracing & intermediate vertical masts (clean lattice, reuses METAL/RUST shapes!)
  for (const [dx, dz] of [[0, -2], [0, 2], [-2, 0], [2, 0]]) {
    kit.box(cx + dx, 58, cz + dz, cx + dx, 61, cz + dz, RUST);
  }
  for (const [dx, dz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
    kit.box(cx + dx, 61, cz + dz, cx + dx, 67, cz + dz, RUST);
  }
  // Top radar platform at y = 67 with solid central mount block (512, 67, 534) & open air above!
  kit.box(cx - 1, topY, cz - 1, cx + 1, topY, cz + 1, METAL);
  kit.set(cx, topY, cz, METAL);
  kit.box(rb.x0, topY + 1, rb.z0, rb.x1, topY + 4, rb.z1, AIR);
}

// ------------------------------------------------ 3. Striped Fjord Lighthouse

function buildFjordLighthouse(kit) {
  const lh = CITADEL_LAYOUT.lighthouse;
  const { cx, cz, baseY, plinthTop, galleryY, lanternY0, lanternY1, domeY0, finialTop, bands, dome } = lh;
  const fx = Math.floor(cx), fz = Math.floor(cz); // 530, 474

  // 3a. Grounded circular dressed-granite plinth (r = 4.3, terrain -> y = 35)
  for (let z = fz - 5; z <= fz + 5; z++) {
    for (let x = fx - 5; x <= fx + 5; x++) {
      const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
      if (d > 4.35) continue;
      const g = Math.min(kit.bed(x, z), kit.top(x, z));
      kit.box(x, Math.max(1, g), z, x, baseY, z, COBBLE_WALL);
      if (d >= 2.7) {
        kit.box(x, baseY + 1, z, x, plinthTop, z, yPlinthMat(x, z, fx, fz));
      } else {
        kit.box(x, baseY + 1, z, x, plinthTop, z, AIR);
      }
    }
  }
  function yPlinthMat(x, z, cx0, cz0) {
    return ((x - cx0) === 0 || (z - cz0) === 0) ? CONCRETE : DUST_SANDSTONE;
  }

  // Entry doorway on south face of plinth (z = fz + 2..5, x = fx - 1..fx)
  kit.box(fx - 1, baseY + 1, fz + 2, fx, baseY + 3, fz + 5, AIR);

  // 3b. Clear hollow interior first, then fill uniform-radius red-and-white striped cylindrical shaft (y = 36..55)
  //     matching revolveShellParts 1:1 (r = 3.5, thickness = 0.75 -> rInner = 2.75, zero overlap with spiral stairs!)
  for (let y = baseY + 1; y < galleryY; y++) {
    for (let z = fz - 3; z <= fz + 3; z++) {
      for (let x = fx - 3; x <= fx + 3; x++) {
        if (Math.hypot(x + 0.5 - cx, z + 0.5 - cz) < 2.65) kit.set(x, y, z, AIR);
      }
    }
  }
  for (const band of bands) {
    fillRevolveBand(kit, cx, cz, band.y0, band.y1 - 1, band.r, band.thickness, band.mat);
  }

  // 3c. Central steel core column + face-connected walkable interior spiral staircase climbing y = 32 -> 56!
  kit.box(fx, baseY + 1, fz, fx, galleryY, fz, METAL);
  const ring = [
    [0, 2], [-1, 2], [-2, 1], [-2, 0], [-2, -1], [-1, -2], [0, -2], [1, -2], [2, -1], [2, 0], [2, 1], [1, 2],
  ];
  const innerRing = [
    [0, 1], [-1, 1], [-1, 0], [-1, 0], [-1, -1], [0, -1], [0, -1], [1, -1], [1, 0], [1, 0], [1, 1], [0, 1],
  ];
  for (let step = 0; step < 24; step++) {
    const sy = baseY + 1 + step; // 33..55
    if (sy >= galleryY) break;
    const k = step % ring.length;
    const [dx, dz] = ring[k];
    const [ix, iz] = innerRing[k];
    // Guarantee direct 6-face connection to the central METAL core column (0 structural pins!)
    if (ix !== 0 && iz !== 0) kit.set(fx + ix, sy, fz, PLANK);
    kit.set(fx + ix, sy, fz + iz, PLANK);
    kit.set(fx + dx, sy, fz + dz, PLANK);
    // Warm glowing lantern ring every 6 m on the central core column (solid emissive core!)
    if (step % 6 === 3) kit.set(fx, sy, fz, MC_GLOWSTONE);
  }

  // 3d. Outdoor Gallery Deck (y = 56, r = 4.0) with steel parapet handrail (y = 57)
  kit.cylinder(cx, cz, 4.0, galleryY, galleryY, METAL, false);
  // Stair hatch opening at (fx + 1, galleryY, fz + 1) so climbers step right onto gallery deck!
  kit.set(fx + 1, galleryY, fz + 1, AIR);
  kit.set(fx, galleryY, fz + 2, AIR);
  kit.cylinder(cx, cz, 4.0, galleryY + 1, galleryY + 1, RUST, true);

  // 3e. 360-degree Glazed Lantern Room (y = 57..59) + blazing MC_GLOWSTONE Beacon Core!
  for (let z = fz - 2; z <= fz + 2; z++) {
    for (let x = fx - 2; x <= fx + 2; x++) {
      const onRim = Math.abs(x - fx) === 2 || Math.abs(z - fz) === 2;
      const isCorner = Math.abs(x - fx) === 2 && Math.abs(z - fz) === 2;
      if (isCorner) {
        kit.box(x, lanternY0, z, x, lanternY1, z, METAL);
      } else if (onRim) {
        kit.box(x, lanternY0, z, x, lanternY1, z, GLASS);
      }
    }
  }
  // Entry doorway into lantern room from south gallery with solid METAL lintel header (no floating GLASS!)
  kit.box(fx, lanternY0, fz + 2, fx, lanternY0 + 1, fz + 2, AIR);
  kit.set(fx, lanternY1, fz + 2, METAL);
  // Blazing central Fresnel beacon lamp core (visible across the entire 1024 m fjord!)
  kit.box(fx - 1, lanternY0, fz - 1, fx + 1, lanternY1, fz + 1, MC_GLOWSTONE);
  kit.set(fx, lanternY0, fz, METAL); // brass pedestal inside glow core

  // 3f. Armored steel lantern cornice deck (y = 60, seals lantern top cleanly) + single continuous
  //     revolved Patinated Arctic Copper Cupola Dome (y = 61..63) + lightning finial (y = 64..66)
  kit.cylinder(cx, cz, 3.0, domeY0 - 1, domeY0 - 1, METAL, false);
  fillRevolveDome(kit, cx, cz, dome.y0, dome.profile, dome.mat);
  kit.box(fx, domeY0 + 3, fz, fx, finialTop - 1, fz, METAL);
  kit.set(fx, finialTop, fz, TRUCK_RED);

  kit.feature('landmark', { id: 'bastion-lighthouse', kind: 'lighthouse', x: cx, y: finialTop, z: cz });
  return { cx, cz, baseY, finialTop };
}

// ------------------------------------------------ 4. Casemates, Underground Galleries & South Boat Quay

function buildCasematesAndUnderground(kit) {
  const casemateRecs = [];
  for (const c of CITADEL_LAYOUT.casemates) {
    const rec = concreteBunker(kit, c.x0, c.z0, c.x1, c.z1, {
      id: c.id, flag: 'D', slits: c.slits, door: c.door,
      height: 4, parapet: true, snowCap: true, lights: true, floorY: c.floorY, hard: true,
    });
    // Dress exposed coastal seawall foundation prow beneath each casemate (y = 22..31) with
    // weathered dark granite/cobble seawall courses + pale ashlar belt + corner buttress ribs
    // so the cliff-side foundations integrate organically into the dark fjord bastion!
    const fx0 = c.x0 - 1, fx1 = c.x1 + 1, fz0 = c.z0 - 1, fz1 = c.z1 + 1;
    for (let z = fz0; z <= fz1; z++) {
      for (let x = fx0; x <= fx1; x++) {
        const onRim = x === fx0 || x === fx1 || z === fz0 || z === fz1;
        if (!onRim) continue;
        const isCorner = (x === fx0 || x === fx1) && (z === fz0 || z === fz1);
        const isRib = !isCorner && ((x === fx0 || x === fx1) ? ((z - fz0) % 4 === 0) : ((x - fx0) % 4 === 0));
        for (let y = 23; y <= c.floorY - 1; y++) {
          if (kit.get(x, y, z) !== CONCRETE) continue;
          let m = COBBLE_WALL;
          if (isCorner || isRib) m = CONCRETE;
          else if (y === c.floorY - 1 || y === c.floorY - 2) m = DUST_SANDSTONE;
          kit.set(x, y, z, m);
        }
      }
    }
    casemateRecs.push(rec);
  }

  // ----- UNDERGROUND GLOWING BUNKER GALLERIES (floor y = 27, ceiling y = 31 beneath y = 32..36 terrace!)
  const { floorY, ceilY } = CITADEL_LAYOUT.tunnel;
  const tunnelLamps = [];
  const tunnelStairs = [];

  // Helper to carve an encased 3 m wide reinforced concrete tunnel segment (span 3 -> 0 pins!)
  const carveTunnelZ = (xMid, z0, z1) => {
    kit.box(xMid - 2, floorY, z0, xMid + 2, ceilY, z1, CONCRETE);
    kit.clear(xMid - 1, floorY + 1, z0, xMid + 1, ceilY - 1, z1);
    for (let z = z0 + 3; z <= z1 - 3; z += 8) {
      kit.set(xMid, ceilY, z, MC_GLOWSTONE);
      tunnelLamps.push({ x: xMid, y: ceilY, z, mount: 'ceiling' });
    }
  };
  const carveTunnelX = (x0, x1, zMid) => {
    kit.box(x0, floorY, zMid - 2, x1, ceilY, zMid + 2, CONCRETE);
    kit.clear(x0, floorY + 1, zMid - 1, x1, ceilY - 1, zMid + 1);
    for (let x = x0 + 4; x <= x1 - 4; x += 8) {
      kit.set(x, ceilY, zMid, MC_GLOWSTONE);
      tunnelLamps.push({ x, y: ceilY, z: zMid, mount: 'ceiling' });
    }
  };

  // Main N-S Spinal Tunnel: x = 511..513 (walled 510..514), z = 545..566 (to South Sea-Gate!)
  carveTunnelZ(512, 545, 566);
  // West & East cross-gallery branches to SW & SE Coastal Casemates (z = 546..548, walled 545..549)
  carveTunnelX(486, 511, 547);
  carveTunnelX(513, 536, 547);
  // Keep connector spur running north under Keep south wall (x = 501..503, z = 540..547 — clear of all Storey 1 columns!)
  carveTunnelZ(502, 540, 547);
  // Open junctions at (512, 547) and (502, 547)
  kit.clear(510, floorY + 1, 546, 514, ceilY - 1, 548);
  kit.clear(501, floorY + 1, 546, 503, ceilY - 1, 548);
  kit.set(512, ceilY, 547, MC_GLOWSTONE);
  kit.set(502, ceilY, 547, MC_GLOWSTONE);
  tunnelLamps.push({ x: 512, y: ceilY, z: 547, mount: 'ceiling' }, { x: 502, y: ceilY, z: 547, mount: 'ceiling' });

  // Stair 1: Armored underground descent inside Keep SW hall (x = 501..503, z = 532..540)
  // Keeps Keep South Door (511..513) & all Storey 1 pillars (506, 512, 518) 100% unobstructed!
  // 8 steps across z = 532..539 descending y = 35 -> 28, landing on tunnel floor y = 27 at z = 540!
  for (let s = 0; s < 8; s++) {
    const z = 539 - s; // 539 (stepTop 28) .. 532 (stepTop 35) -> meets Keep floor y=36 at z=531!
    const stepTop = floorY + 1 + s; // 28..35
    kit.box(500, floorY, z, 500, 36, z, CONCRETE);
    kit.box(504, floorY, z, 504, 36, z, CONCRETE);
    kit.box(501, floorY, z, 503, stepTop, z, CONCRETE);
    kit.clear(501, stepTop + 1, z, 503, 40, z);
  }
  // Ensure clean walking headroom at bottom landing z = 540 (y = 28..30) beneath Keep south wall
  kit.clear(501, floorY + 1, 540, 503, ceilY - 1, 540);
  // Low protective steel safety curb beside stairwell opening inside Keep (z = 532..539)
  kit.box(500, 37, 532, 500, 37, 539, METAL);
  kit.box(504, 37, 532, 504, 37, 539, METAL);
  kit.box(500, 37, 540, 504, 37, 540, METAL);
  tunnelStairs.push({ x0: 501, y0: floorY + 1, z0: 532, x1: 503, y1: 35, z1: 539, rise: '-z', material: CONCRETE });

  // Stair 2: West branch rising from tunnel (x=492, y=27) -> SW Casemate rear vestibule (x=488, y=32)!
  for (let s = 0; s < 5; s++) {
    const x = 492 - s; // 492..488
    const stepTop = floorY + 1 + s; // 28..32
    kit.box(x, floorY, 545, x, Math.min(34, stepTop + 3), 545, CONCRETE);
    kit.box(x, floorY, 549, x, Math.min(34, stepTop + 3), 549, CONCRETE);
    kit.box(x, floorY, 546, x, stepTop, 548, CONCRETE);
    kit.clear(x, stepTop + 1, 546, x, Math.max(35, stepTop + 3), 548);
  }
  // Open entry landing directly in front of SW Casemate baffled east door (x = 487..488, z = 546..548)
  kit.clear(487, 33, 546, 488, 35, 548);
  // Only shape steps strictly below the y = 32 ground landing (y = 28..31) so paving-ground stays 0 refused!
  tunnelStairs.push({ x0: 489, y0: floorY + 1, z0: 546, x1: 492, y1: 31, z1: 548, rise: '-x', material: CONCRETE });

  // Stair 3: East branch rising from tunnel (x=530, y=27) -> SE Casemate rear vestibule (x=534, y=32)!
  for (let s = 0; s < 5; s++) {
    const x = 530 + s; // 530..534
    const stepTop = floorY + 1 + s; // 28..32
    kit.box(x, floorY, 545, x, Math.min(34, stepTop + 3), 545, CONCRETE);
    kit.box(x, floorY, 549, x, Math.min(34, stepTop + 3), 549, CONCRETE);
    kit.box(x, floorY, 546, x, stepTop, 548, CONCRETE);
    kit.clear(x, stepTop + 1, 546, x, Math.max(35, stepTop + 3), 548);
  }
  kit.clear(534, 33, 546, 535, 35, 548);
  tunnelStairs.push({ x0: 530, y0: floorY + 1, z0: 546, x1: 533, y1: 31, z1: 548, rise: '+x', material: CONCRETE });

  // South Sea-Gate Exit stepping down from tunnel (z = 564..566, y = 27 -> 25) onto Boat Quay!
  kit.box(510, 25, 565, 514, 31, 566, CONCRETE);
  kit.box(511, 25, 565, 513, 26, 565, CONCRETE);
  kit.box(511, 25, 566, 513, 25, 566, CONCRETE);
  kit.clear(511, 27, 565, 513, 30, 565);
  kit.clear(511, 26, 566, 513, 30, 566);
  // Decorative granite sea-gate lintel arch at z = 566
  kit.box(509, 26, 566, 510, 31, 566, DUST_SANDSTONE);
  kit.box(514, 26, 566, 515, 31, 566, DUST_SANDSTONE);
  kit.box(509, 31, 566, 515, 32, 566, DUST_SANDSTONE);
  tunnelStairs.push({ x0: 511, y0: 26, z0: 565, x1: 513, y1: 27, z1: 565, rise: '-z', material: CONCRETE });

  // ----- ARMORED SOUTH BOAT LANDING QUAY (x = 500..524, z = 567..572, deckY = 25) + TWIN FINGER PIERS
  const q = CITADEL_LAYOUT.quay;
  quayWall(kit, q.x0, q.z0, q.x1, q.z1, q.deckY, {
    waterEdge: '+z', wallMat: CONCRETE, wetMat: COBBLE_WALL, copingMat: PALE, deckMat: CONCRETE,
    fenderEvery: 4, bollardEvery: 8,
  });
  // Sheltered Patrol Boat Slipway twin piers (leaving x = 506..518 open deep-water boat berth!)
  pier(kit, 502, 573, 505, 578, 24, { axis: 'z', deckMat: PLANK, pileMat: TIMBER, pileEvery: 3, bollards: true });
  pier(kit, 519, 573, 522, 578, 24, { axis: 'z', deckMat: PLANK, pileMat: TIMBER, pileEvery: 3, bollards: true });
  // Step down 1 m from quay y=25 onto piers y=24 is naturally walkable!
  // Warm quay beacon lantern posts on pier shoulders
  for (const lx of [503, 521]) {
    kit.box(lx, 26, 571, lx, 28, 571, METAL);
    kit.set(lx, 29, 571, MC_GLOWSTONE);
    tunnelLamps.push({ x: lx, y: 29, z: 571, mount: 'post' });
  }
  // Cargo crates & sandbag landing cover on quay flanks (clear of twin quay stairs 501..503 / 521..523 & Sea-Gate 511..513!)
  supplyCrates(kit, 506, 568, { w: 2, d: 2, h: 2, floorY: 25 });
  supplyCrates(kit, 517, 568, { w: 2, d: 2, h: 2, floorY: 25 });

  // Twin exterior stone flank staircases climbing from South Quay (y = 25, z = 567) -> Outer Terrace (y = 32, z = 561)
  // Built in CONCRETE proud of the sloping beach (z = 567..561) so every shaped tread lies cleanly above terrain!
  for (const [sx0, sx1] of [[501, 503], [521, 523]]) {
    for (let s = 0; s < 7; s++) {
      const z = 567 - s; // 567 (topY=26) .. 561 (topY=32)
      const topY = 26 + s;
      const g = Math.min(kit.bed(sx0, z), kit.top(sx0, z));
      kit.box(sx0, Math.max(1, g), z, sx1, topY, z, COBBLE_WALL);
      kit.box(sx0, topY, z, sx1, topY, z, CONCRETE);
      kit.clear(sx0, topY + 1, z, sx1, topY + 4, z);
    }
    // Shape steps y = 26..31 (strictly above terrain top at z = 567..562; top landing z=561 stays full flat block!)
    tunnelStairs.push({ x0: sx0, y0: 26, z0: 562, x1: sx1, y1: 31, z1: 567, rise: '-z', material: CONCRETE });
  }

  for (const l of tunnelLamps) kit.feature('citadel-lamp', l);
  for (const st of tunnelStairs) kit.feature('citadel-stair', st);
  return { casemateRecs, tunnelLamps, tunnelStairs };
}

// ------------------------------------------------ 5. North Barracks, Watchtower & Pier

function buildNorthQuarter(kit) {
  const nb = CITADEL_LAYOUT.barracks;
  const barracks = nordicBuilding(kit, nb.x0, nb.z0, nb.x1, nb.z1, {
    id: nb.id, flag: 'D', floors: 2, storeyH: 4, axis: 'x',
    doors: ['s', 'w'],
    wall: DUST_SANDSTONE, plinth: COBBLE_WALL, quoin: CONCRETE,
    floorMat: CONCRETE, roofMat: ROOF, gableMat: DUST_SANDSTONE, trimMat: TIMBER,
    roofStyle: 'gable', pitchOverhang: 1, skylights: false, lights: true,
    partitions: false, stairs: true, stairCorner: 'ne', windows: true, windowH: 2,
    hard: true, floorY: nb.floorY, snowDrifts: true, interior: 'quarters',
  });

  // Close the 1 m upper-floor cutout right past the top step so stairs land flush onto Floor 2!
  kit.box(530, nb.floorY + 4, 492, 530, nb.floorY + 4, 493, CONCRETE);

  const nw = CITADEL_LAYOUT.watchtower;
  const watchtower = nordicBuilding(kit, nw.x0, nw.z0, nw.x1, nw.z1, {
    id: nw.id, flag: 'D', floors: 2, storeyH: 4, axis: 'z',
    doors: ['s'],
    wall: DUST_SANDSTONE, plinth: COBBLE_WALL, quoin: CONCRETE,
    floorMat: CONCRETE, roofMat: ROOF, gableMat: DUST_SANDSTONE, trimMat: TIMBER,
    roofStyle: 'gable', pitchOverhang: 1, skylights: false, lights: true,
    partitions: false, stairs: true, stairCorner: 'nw', windows: true, windowH: 2,
    hard: false, floorY: nw.floorY, snowDrifts: false, interior: 'office',
  });
  kit.box(515, nw.floorY + 4, 466, 515, nw.floorY + 4, 467, CONCRETE);

  // Northern amphibious landing timber pier (x = 503..507, z = 451..458, deckY = 24)
  pier(kit, 503, 451, 507, 458, 24, { axis: 'z', deckMat: PLANK, pileMat: TIMBER, pileEvery: 3, bollards: true });
  mooringBollard(kit, 503, 452, 24);
  mooringBollard(kit, 507, 452, 24);
  kit.box(503, 25, 458, 503, 27, 458, METAL);
  kit.set(503, 28, 458, MC_GLOWSTONE);
  kit.feature('citadel-lamp', { x: 503, y: 28, z: 458, mount: 'post' });

  return { barracks, watchtower };
}

// ------------------------------------------------ 6. Perimeter Ramparts, Courtyards & Props

function buildPerimeterAndCourtyards(kit, isKeepOut) {
  // 6a. Flag D Ceremonial Plaza paving accents & 4 corner harbor post-lanterns
  for (const { x, z } of CITADEL_LAYOUT.plazaLamps) {
    if (isKeepOut(x, z, 0)) continue;
    const g = kit.top(x, z);
    kit.box(x, g + 1, z, x, g + 3, z, METAL);
    kit.set(x, g + 4, z, MC_GLOWSTONE);
    kit.feature('citadel-lamp', { x, y: g + 4, z, mount: 'post' });
  }
  // Low dressed-granite plaza curb along south edge of Flag D road (z = 518, clear of road 507..516)
  for (let x = 505; x <= 519; x++) {
    if (x >= 510 && x <= 514) continue; // grand walkway into Keep portal!
    if (!isKeepOut(x, 518, 0)) kit.set(x, kit.top(x, 518), 518, PALE);
  }

  // 6b. Armored Tank Courtyard aprons (levelled concrete/gravel pads flush with existing y=32 terrain)
  // West tank courtyard around flag-D-tank (476.5, 528.5)
  for (let z = 522; z <= 535; z++) {
    for (let x = 471; x <= 484; x++) {
      if (kit.top(x, z) === 32 && !kit.isRoad(x, z, 0)) {
        kit.set(x, 32, z, (x === 471 || x === 484 || z === 535) ? CONCRETE : GRAVEL);
      }
    }
  }
  // East tank courtyard around flag-D-tank alt (547.5, 495.5)
  for (let z = 490; z <= 503; z++) {
    for (let x = 541; x <= 553; x++) {
      if (kit.top(x, z) === 32 && !kit.isRoad(x, z, 0)) {
        kit.set(x, 32, z, (x === 541 || x === 553 || z === 490) ? CONCRETE : GRAVEL);
      }
    }
  }

  // 6c. Curved Fortified Coastal Ramparts around the outer y=32 island perimeter!
  // Base course COBBLE_WALL (y = 33) + upper crenellated DUST_SANDSTONE parapet (y = 34..35)
  // so no shaped DUST_SANDSTONE cell ever touches outer cliff DUST_ROCK.
  const rampartCells = [];
  for (let z = 461; z <= 562; z++) {
    for (let x = 466; x <= 557; x++) {
      const d = citadelIslandDist(x + 0.5, z + 0.5);
      if (d < 0.78 || d > 0.85) continue;
      // Leave clean gaps at bridges/barbicans, north landing beach, south quay stairs, and buildings!
      if (z >= 498 && z <= 525 && (x <= 472 || x >= 551)) continue; // barbican gates
      if (z < 467 && x >= 501 && x <= 519) continue; // north landing beach + watchtower
      if (z > 556 && x >= 498 && x <= 526) continue; // south quay stairs + sea gate
      if (isKeepOut(x, z, 1)) continue;
      if (kit.top(x, z) !== 32) continue;
      // Never overwrite existing buildings/bunkers/lighthouse
      if (kit.solid(x, 33, z) || kit.solid(x, 34, z)) continue;
      // Skip if adjacent to DUST_ROCK cliff so shape pass never refuses coping
      let nearCliff = false;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (kit.get(x + dx, 32, z + dz) === DUST_ROCK || kit.get(x + dx, 33, z + dz) === DUST_ROCK) nearCliff = true;
      }
      if (nearCliff) continue;
      kit.set(x, 33, z, COBBLE_WALL);
      kit.set(x, 34, z, DUST_SANDSTONE);
      if (((x + z) & 1) === 0) kit.set(x, 35, z, DUST_SANDSTONE);
      rampartCells.push([x, z]);
    }
  }
  kit.feature('citadel-rampart', { cells: rampartCells.length });

  // 6d. Iconic Smoking Tank Wreck in the West Courtyard (ConquestAmbience smoke column!)
  wreckTank(kit, 489, 526, { alongX: true, smoking: true, id: 'citadel-wreck-tank', floorY: 32 });

  // Parked Arctic Utility Truck on the SE courtyard apron (clear of all roads/pads/spawns)
  arcticTruck(kit, 534, 535, { alongX: false, snowplow: true, floorY: 32 });

  // 6e. Tactical Sandbag MG Nests, grounded Czech Hedgehogs, Concrete Barriers & Supply Crates
  const nests = [
    { x: 472, z: 486, facing: '-x' },
    { x: 550, z: 538, facing: '+x' },
    { x: 494, z: 555, facing: '+z' },
    { x: 529, z: 555, facing: '+z' },
    { x: 492, z: 471, facing: '-z' },
    { x: 539, z: 483, facing: '+x' },
  ];
  for (const n of nests) {
    if (!isKeepOut(n.x, n.z, 2) && kit.top(n.x, n.z) === 32 && !kit.solid(n.x, 33, n.z)) {
      sandbagNest(kit, n.x, n.z, { facing: n.facing, snowCap: false, floorY: 32 });
    }
  }

  // Grounded 6-connected Czech anti-tank hedgehogs flanking bridge approaches (clear of barbican doorways!)
  const hedgehogs = [
    [471, 498], [471, 524], [552, 525], [552, 486], [490, 519], [534, 519],
  ];
  for (const [hx, hz] of hedgehogs) {
    if (!isKeepOut(hx, hz, 1) && !kit.solid(hx, kit.top(hx, hz) + 1, hz)) {
      const g = kit.top(hx, hz);
      // 6-face connected steel anti-tank X-frame (grounded core + splayed arms + welded upper horns)
      kit.box(hx - 1, g + 1, hz, hx + 1, g + 1, hz, RUST);
      kit.box(hx, g + 1, hz - 1, hx, g + 1, hz + 1, RUST);
      kit.box(hx, g + 1, hz, hx, g + 2, hz, METAL);
      kit.set(hx - 1, g + 2, hz, RUST);
      kit.set(hx + 1, g + 2, hz, RUST);
      kit.set(hx - 1, g + 3, hz, RUST);
      kit.set(hx + 1, g + 3, hz, RUST);
      kit.feature('cover', { cover: 'hedgehog', x: hx, z: hz, height: 3 });
    }
  }

  // Concrete Jersey barriers protecting the central approach flanks (tracked in CITADEL_LAYOUT for 0.25 m Jersey shaping!)
  for (const b of CITADEL_LAYOUT.barriers) {
    if (!isKeepOut(b.x, b.z, 2) && !kit.solid(b.x, kit.top(b.x, b.z) + 1, b.z)) {
      concreteBarrier(kit, b.x, b.z, { alongX: b.alongX, length: 4, height: 2 });
    }
  }

  // Munitions crates beside casemates & barbicans
  for (const [cx, cz] of [[491, 535], [532, 524], [520, 485], [471, 480]]) {
    if (!isKeepOut(cx, cz, 1) && !kit.solid(cx, kit.top(cx, cz) + 1, cz)) {
      supplyCrates(kit, cx, cz, { w: 2, d: 2, h: 2, tarp: true });
    }
  }

  // 6f. Windward Alpine Snowdrifts banked softly along bastion walls (keeping Keep W/E doors z=529..533 open!)
  snowDrift(kit, 496, 542, 508, 543, { height: 2, wallEdge: '-z' });
  snowDrift(kit, 516, 542, 528, 543, { height: 2, wallEdge: '-z' });
  snowDrift(kit, 494, 522, 495, 528, { height: 2, wallEdge: '+x' });
  snowDrift(kit, 494, 534, 495, 539, { height: 2, wallEdge: '+x' });
  snowDrift(kit, 529, 522, 530, 528, { height: 2, wallEdge: '-x' });
  snowDrift(kit, 529, 534, 530, 539, { height: 2, wallEdge: '-x' });
  snowDrift(kit, 461, 497, 468, 498, { height: 2, wallEdge: '+z' });
  snowDrift(kit, 555, 497, 562, 498, { height: 2, wallEdge: '+z' });
}

// --------------------------------------------------------------- public entry

/**
 * Build Flag D: Bastion Citadel strictly inside `SITE_BOXES.citadel` (404..620, 432..592).
 */
export function buildCitadel(kit) {
  const isKeepOut = createKeepOut();
  buildCausewayBridges(kit);
  buildBarbicanGatehouses(kit);
  buildCommandKeep(kit);
  buildFjordLighthouse(kit);
  buildCasematesAndUnderground(kit);
  buildNorthQuarter(kit);
  buildPerimeterAndCourtyards(kit, isKeepOut);

  // Register primary Flag D site landmark metadata (matches FJORD_SITES.D)
  const siteD = FJORD_SITES.find((s) => s.flag === 'D');
  if (siteD) {
    kit.feature('site', { flag: 'D', site: 'citadel', x: siteD.x, z: siteD.z, radar: CITADEL_RADAR_SPEC });
  }
}
