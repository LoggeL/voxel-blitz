// Flag G: Borealis Metro East (730, 774, targetY = 34, SITE_BOXES.foundry = 650..810 x 696..854).
// Industrial-commercial Arctic high-rise city district facing Solberg City West across
// Glacier Hydro Bridge E — engineered for Voxel Blitz's sub-voxel cratering and
// dramatic rigid-chunk skyscraper collapses:
//   - 6 distinct walkable multi-story high-rise towers (28-48 m tall, 6-9 stories, y=60..84):
//       1. Borealis Corporate HQ (19x19, 9F, y=77) — glass & concrete flagship skyscraper
//          with setback executive terrace and glowing lobby atrium (houses BOREALIS FOUNDRY sign);
//       2. West Foundry Lofts (15x17, 6F, y=64) — heritage soot-brick & clinker loft tower
//          with industrial mullioned glazing, Bridge E firing balconies & skylight penthouse;
//       3. Borealis Clock & Radio Spire Tower (11x15, 8F + spire y=84) — slender Art-Deco
//          industrial landmark with fluted fins, illuminated clock belfry & steel broadcast spire;
//       4. Nordic Commerce Tower (15x15, 7F, y=70) — minimalist white-plaster & glass curtain-wall
//          tower linking both elevated avenue skybridges;
//       5. Glacier Trade Tower (17x17, 7F, y=69) — corrugated-steel exoskeleton & brick-podium
//          high-rise commanding Flag G Plaza & the south jeep motor court;
//       6. Borealis Metro Exchange (15x17, 6F, y=66) — warm Nordic commercial high-rise with
//          staggered plaza balconies & backlit rooftop glass atrium;
//   - 2 destructible elevated glass-and-truss avenue skybridges (13 m clearance over krag-g
//     and hq-east-g roads) with seismic expansion joints so every tower collapses cleanly
//     and independently via StructureSystem.checkLoads();
//   - Twin Heritage Soot-Brick Smokestacks (1:1 aligned with layout.js smoke anchors at
//     710.5, 754.5 rim y=72 and 748.5, 754.5 rim y=68) rebuilt on blastable concrete plinths;
//   - Open Borealis Metro Plaza (Flag G, supply cache, all 12 spawns, jeep motor court,
//     smoking military wreck truck, transit canopy, streetlamps, tactical cover & boreal fringe).
//
// Zero METAL on load-bearing ground-floor columns -> tanks, RPGs & grenades bring entire towers down!
// Generator code: import block IDs ONLY from `../blocks.js`.

import {
  AIR, ACCENT, BARRICADE, BB_SAND, BRICK, BUS_YELLOW, COBBLE_WALL, CONCRETE, CORRUGATED_STEEL,
  DUST_CRATE, DUST_PLASTER, GLASS, MC_GLOWSTONE, PALE, PLANK, ROOFLIGHT, RUST, SOOT_BRICK,
  TEAL_SIDING, TIMBER, TRUCK_RED, WHITE_PLASTER, YELLOW_SIDING,
} from '../blocks.js';
import { SITE_BOXES } from '../fjord-terrain.js';
import { seededRandom, trussScaffold } from './kit.js';
import {
  arcticTruck, concreteBarrier, furnishConsole, furnishCrateShelf, furnishTable,
  furnishWorkbench, graniteBoulder, nordicPine, sandbagLine, sandbagNest, shippingContainer,
  supplyCrates, wreckTruck,
} from './props.js';

const BOX = SITE_BOXES.foundry; // { minX: 650, maxX: 810, minZ: 696, maxZ: 854, targetY: 34 }

/**
 * Authoritative geometric layout of Borealis Metro East shared by:
 *   - `shared/world/fjord-sites/foundry.js` (coarse voxels)
 *   - `shared/world/fjord-sites/shapes/foundry.js` (0.25 m micro-shapes + lattice/revolve twins)
 *   - `public/js/engine/mesh-pieces/sites/fjord-foundry.js` (smooth lattice, revolve & roofs)
 */
export const FOUNDRY_LAYOUT = Object.freeze({
  box: BOX,
  groundY: 34,
  flag: Object.freeze({ x: 730, z: 774 }),
  jeep: Object.freeze({ x: 744.5, z: 792.5, minX: 741, maxX: 748, minZ: 789, maxZ: 796 }),

  towers: Object.freeze({
    corpHq: Object.freeze({
      id: 'borealis-corp-hq',
      minX: 698, maxX: 714, minZ: 726, maxZ: 742, floorY: 34,
      storyYs: Object.freeze([34, 40, 44, 48, 52, 56, 60, 64, 68, 72]),
      setback: Object.freeze({ fromStory: 5, insetX: 2, insetZ: 2 }),
      crownTopY: 77,
      style: 'curtain',
      pierMat: CONCRETE, spandrelMat: PALE, accentMat: SOOT_BRICK,
      windowFrame: RUST, stairMat: CONCRETE, partMat: WHITE_PLASTER,
      stairCorner: 'nw',
      doors: Object.freeze([
        Object.freeze({ side: '+z', u0: 704, u1: 708, h: 4 }),
        Object.freeze({ side: '-x', u0: 732, u1: 736, h: 3 }),
        Object.freeze({ side: '+x', u0: 732, u1: 736, h: 3 }),
      ]),
      balconies: Object.freeze([
        Object.freeze({ side: '+z', story: 3, u0: 702, u1: 710 }),
        Object.freeze({ side: '-x', story: 4, u0: 730, u1: 738 }),
      ]),
      lobbySignAtrium: true,
    }),

    westLofts: Object.freeze({
      id: 'borealis-west-lofts',
      minX: 676, maxX: 690, minZ: 750, maxZ: 766, floorY: 34,
      storyYs: Object.freeze([34, 39, 43, 47, 51, 55, 59]),
      crownTopY: 65,
      style: 'loft',
      pierMat: CONCRETE, spandrelMat: SOOT_BRICK, accentMat: BRICK,
      windowFrame: RUST, stairMat: CONCRETE, partMat: BRICK,
      stairCorner: 'ne',
      doors: Object.freeze([
        Object.freeze({ side: '+z', u0: 681, u1: 685, h: 3 }),
        Object.freeze({ side: '+x', u0: 756, u1: 760, h: 3 }),
        Object.freeze({ side: '-x', u0: 756, u1: 760, h: 3 }),
      ]),
      balconies: Object.freeze([
        Object.freeze({ side: '-x', story: 2, u0: 754, u1: 762 }),
        Object.freeze({ side: '+z', story: 3, u0: 679, u1: 687 }),
        Object.freeze({ side: '+x', story: 4, u0: 754, u1: 762 }),
      ]),
      pitchedCrown: Object.freeze({ minX: 678, maxX: 688, minZ: 756, maxZ: 764, eaveY: 61, ridgeY: 65, axis: 'x' }),
    }),

    clockSpire: Object.freeze({
      id: 'borealis-clock-spire',
      minX: 718, maxX: 728, minZ: 728, maxZ: 742, floorY: 34,
      storyYs: Object.freeze([34, 38, 42, 46, 50, 54, 58, 62, 66]),
      crownTopY: 84,
      style: 'deco',
      pierMat: CONCRETE, spandrelMat: PALE, accentMat: SOOT_BRICK,
      windowFrame: RUST, stairMat: CONCRETE, partMat: PLANK,
      stairCorner: 'nw',
      doors: Object.freeze([
        Object.freeze({ side: '+z', u0: 722, u1: 724, h: 3 }),
        Object.freeze({ side: '-x', u0: 734, u1: 736, h: 3 }),
      ]),
      portals: Object.freeze([
        Object.freeze({ side: '+x', story: 3, u0: 733, u1: 737 }), // Krag Ave Skybridge (y=46 -> 47)
      ]),
      balconies: Object.freeze([
        Object.freeze({ side: '+z', story: 5, u0: 720, u1: 726 }),
      ]),
      spire: Object.freeze({
        cx: 723, cz: 735, belfryY0: 66, belfryY1: 70,
        stage1Y0: 71, stage1Y1: 75, stage1Half: 2,
        stage2Y0: 76, stage2Y1: 79, stage2Half: 1,
        mastY0: 76, mastY1: 83, beaconY: 84,
      }),
    }),

    commerce: Object.freeze({
      id: 'borealis-commerce-tower',
      minX: 750, maxX: 764, minZ: 726, maxZ: 740, floorY: 36,
      sidewalkClear: true,
      storyYs: Object.freeze([36, 42, 46, 50, 54, 58, 62, 66]),
      crownTopY: 70,
      style: 'curtain',
      pierMat: CONCRETE, spandrelMat: WHITE_PLASTER, accentMat: PALE,
      windowFrame: RUST, stairMat: CONCRETE, partMat: WHITE_PLASTER,
      stairCorner: 'ne',
      doors: Object.freeze([
        Object.freeze({ side: '-x', u0: 731, u1: 735, h: 4 }),
        Object.freeze({ side: '+z', u0: 755, u1: 759, h: 4 }),
      ]),
      portals: Object.freeze([
        Object.freeze({ side: '-x', story: 2, u0: 733, u1: 737 }), // Krag Ave Skybridge (y=46)
        Object.freeze({ side: '+z', story: 2, u0: 760, u1: 764 }), // Skarvheim Plaza Skybridge (y=46)
      ]),
      balconies: Object.freeze([
        Object.freeze({ side: '-x', story: 4, u0: 729, u1: 737 }),
        Object.freeze({ side: '+z', story: 5, u0: 753, u1: 761 }),
      ]),
    }),

    southTrade: Object.freeze({
      id: 'borealis-glacier-trade',
      minX: 710, maxX: 726, minZ: 798, maxZ: 814, floorY: 34,
      storyYs: Object.freeze([34, 40, 44, 48, 52, 56, 60, 64]),
      crownTopY: 69,
      style: 'exoskeleton',
      pierMat: CONCRETE, spandrelMat: CORRUGATED_STEEL, accentMat: BRICK,
      windowFrame: RUST, stairMat: CONCRETE, partMat: PLANK,
      stairCorner: 'se',
      doors: Object.freeze([
        Object.freeze({ side: '-z', u0: 716, u1: 720, h: 4 }),
        Object.freeze({ side: '-x', u0: 804, u1: 808, h: 3 }),
        Object.freeze({ side: '+x', u0: 804, u1: 808, h: 3 }),
      ]),
      balconies: Object.freeze([
        Object.freeze({ side: '-z', story: 3, u0: 714, u1: 722 }),
        Object.freeze({ side: '-x', story: 4, u0: 802, u1: 810 }),
      ]),
      pitchedCrown: Object.freeze({ minX: 712, maxX: 724, minZ: 800, maxZ: 808, eaveY: 66, ridgeY: 70, axis: 'x' }),
    }),

    eastExchange: Object.freeze({
      id: 'borealis-metro-exchange',
      minX: 760, maxX: 774, minZ: 770, maxZ: 786, floorY: 34,
      storyYs: Object.freeze([34, 38, 42, 46, 50, 54, 58, 62]),
      crownTopY: 66,
      style: 'nordic-modern',
      pierMat: CONCRETE, spandrelMat: DUST_PLASTER, accentMat: PALE,
      windowFrame: RUST, stairMat: CONCRETE, partMat: PLANK,
      stairCorner: 'se',
      doors: Object.freeze([
        Object.freeze({ side: '-x', u0: 776, u1: 780, h: 3 }),
        Object.freeze({ side: '+z', u0: 765, u1: 769, h: 3 }),
      ]),
      portals: Object.freeze([
        Object.freeze({ side: '-z', story: 3, u0: 760, u1: 764 }), // Skarvheim Plaza Skybridge (y=46)
      ]),
      balconies: Object.freeze([
        Object.freeze({ side: '-x', story: 2, u0: 774, u1: 782 }),
        Object.freeze({ side: '-x', story: 5, u0: 774, u1: 782 }),
      ]),
    }),
  }),

  // 2 Destructible Elevated Avenue Skybridges (exact 3 m Warren bays + seismic expansion joints!)
  skybridges: Object.freeze({
    krag: Object.freeze({
      id: 'borealis-krag-skybridge',
      axis: 'x',
      minX: 729, maxX: 749, minZ: 733, maxZ: 737,
      trussMin: 732, trussMax: 747, // 5 x 3 = 15 m exact 45° Warren bays
      y0: 47, y1: 50,
      piers: Object.freeze([733, 747]),
      jointEnds: Object.freeze([729, 749]),
    }),
    skarvheim: Object.freeze({
      id: 'borealis-skarvheim-skybridge',
      axis: 'z',
      minX: 760, maxX: 764, minZ: 741, maxZ: 769,
      trussMin: 744, trussMax: 768, // 8 x 3 = 24 m exact 45° Warren bays
      y0: 47, y1: 50,
      piers: Object.freeze([744, 749, 765]),
      jointEnds: Object.freeze([741, 769]),
    }),
  }),

  // Twin Heritage Soot-Brick Smokestacks (1:1 aligned with layout.js smoke anchors!)
  // Rebuilt on 100% blastable CONCRETE / COBBLE_WALL / SOOT_BRICK -> collapsible too!
  chimneys: Object.freeze([
    Object.freeze({
      id: 'borealis-chimney-west',
      cx: 710.5, cz: 754.5, baseY: 34, plinthTop: 37, topY: 71, rimFaceY: 72,
      stages: Object.freeze([
        Object.freeze({ y0: 38, y1: 52, r: 2.5, voxThick: 0,   revThick: 0,   mat: SOOT_BRICK }),
        Object.freeze({ y0: 53, y1: 53, r: 2.5, voxThick: 0,   revThick: 0,   topR: 2.0, mat: RUST }),
        Object.freeze({ y0: 54, y1: 69, r: 2.0, voxThick: 0,   revThick: 0,   mat: SOOT_BRICK }),
        Object.freeze({ y0: 70, y1: 71, r: 2.0, voxThick: 0.5, revThick: 0.5, mat: SOOT_BRICK }),
      ]),
    }),
    Object.freeze({
      id: 'borealis-chimney-east',
      cx: 748.5, cz: 754.5, baseY: 34, plinthTop: 37, topY: 67, rimFaceY: 68,
      stages: Object.freeze([
        Object.freeze({ y0: 38, y1: 50, r: 2.5, voxThick: 0,   revThick: 0,   mat: SOOT_BRICK }),
        Object.freeze({ y0: 51, y1: 51, r: 2.5, voxThick: 0,   revThick: 0,   topR: 2.0, mat: RUST }),
        Object.freeze({ y0: 52, y1: 65, r: 2.0, voxThick: 0,   revThick: 0,   mat: SOOT_BRICK }),
        Object.freeze({ y0: 66, y1: 67, r: 2.0, voxThick: 0.5, revThick: 0.5, mat: SOOT_BRICK }),
      ]),
    }),
  ]),

  // South Motor-Court Covered Transit & Freight Shelter
  transitShelter: Object.freeze({
    id: 'borealis-transit-shelter',
    minX: 736, maxX: 756, minZ: 816, maxZ: 822, deckY: 34, eaveY: 40, ridgeY: 43,
  }),

  // Smoking military supply wreck (1:1 synced with layout.js ConquestAmbience anchor!)
  wreck: Object.freeze({ id: 'borealis-wreck-truck', x: 718, z: 786, floorY: 34 }),

  // Urban Metro Streetlamp Stanchions (blastable RUST poles + caged MC_GLOWSTONE post lanterns)
  streetlamps: Object.freeze([
    Object.freeze({ x: 703, z: 765, baseY: 34 }),
    Object.freeze({ x: 722, z: 764, baseY: 34 }),
    Object.freeze({ x: 733, z: 791, baseY: 34 }),
    Object.freeze({ x: 754, z: 789, baseY: 34 }),
    Object.freeze({ x: 695, z: 791, baseY: 34 }),
    Object.freeze({ x: 756, z: 754, baseY: 34 }),
  ]),
});

// ------------------------------------------------ exact revolve voxel builder

function revolveVoxels(kit, cx, cz, y0, y1, rOut, thick, mat, coreMat = null, solidTop = false) {
  const rIn = thick > 0 ? Math.max(0, rOut - thick) : -1;
  const xMin = Math.floor(cx - rOut - 0.1), xMax = Math.floor(cx + rOut + 0.1);
  const zMin = Math.floor(cz - rOut - 0.1), zMax = Math.floor(cz + rOut + 0.1);
  for (let z = zMin; z <= zMax; z++) {
    for (let x = xMin; x <= xMax; x++) {
      let inside = 0;
      for (let iz = 0; iz < 4; iz++) {
        for (let ix = 0; ix < 4; ix++) {
          const d = Math.hypot(x + (ix + 0.5) / 4 - cx, z + (iz + 0.5) / 4 - cz);
          if (d <= rOut + 1e-6 && (rIn < 0 || d >= rIn - 1e-6)) inside++;
        }
      }
      if (!inside) continue;
      if (thick <= 0 && coreMat != null && inside === 16) {
        if (solidTop) {
          if (y1 > y0) kit.box(x, y0, z, x, y1 - 1, z, coreMat);
          kit.set(x, y1, z, mat);
        } else {
          kit.box(x, y0, z, x, y1, z, coreMat);
        }
      } else {
        kit.box(x, y0, z, x, y1, z, mat);
      }
    }
  }
}

// ------------------------------------------------ modular skyscraper builder

/** Bounds `[x0, z0, x1, z1]` of story index `si`, accounting for optional upper-tower setback. */
function storyBounds(T, si) {
  if (T.setback && si >= T.setback.fromStory) {
    return [
      T.minX + T.setback.insetX,
      T.minZ + T.setback.insetZ,
      T.maxX - T.setback.insetX,
      T.maxZ - T.setback.insetZ,
    ];
  }
  return [T.minX, T.minZ, T.maxX, T.maxZ];
}

/**
 * Open-riser floating staircase flight from `yFrom` up to `yTo` (4 or 5 or 6 steps).
 * - Step `s = 0` sits at `yFrom + 1` (grounded on `yFrom`, NOT 6-connected to `s = 1`).
 * - Steps `s = 1 .. h - 1` have a 45° diagonal soffit stringer (`y + 1 + s` and `y + s` for `s >= 2`)
 *   with open AIR at `yFrom + 1` beneath them, so ground-floor stairs NEVER anchor the tower's
 *   bearing convex hull when exterior columns are blasted away!
 * - Clears generous 3 m headroom through the upper slab `yTo` across all climbing steps.
 */
function buildFloatingStair(kit, { xStart, z0, z1, yFrom, yTo, dirX, mat }) {
  const h = yTo - yFrom;
  const xEnd = xStart + dirX * (h - 1);
  const bx0 = Math.min(xStart, xEnd), bx1 = Math.max(xStart, xEnd);
  // Clear headroom in upper slab `yTo` & above every step (leave final step `xEnd` flush in `yTo`!)
  const clearX0 = dirX > 0 ? xStart - 1 : xEnd + 1;
  const clearX1 = dirX > 0 ? xEnd - 1 : xStart + 1;
  kit.clear(Math.min(clearX0, clearX1), yTo, z0, Math.max(clearX0, clearX1), yTo + 2, z1);
  // Step 0 rests directly on `yFrom`
  kit.box(xStart, yFrom + 1, z0, xStart, yFrom + 1, z1, mat);
  // Upper steps `s = 1 .. h - 1` form a sleek floating stair stringer tied into `yTo`
  for (let s = 1; s < h; s++) {
    const sx = xStart + dirX * s;
    const sy = yFrom + 1 + s;
    kit.box(sx, sy, z0, sx, sy, z1, mat);
    if (s >= 2) kit.box(sx, sy - 1, z0, sx, sy - 1, z1, mat);
  }
  // Ensure 2-block landing right before `xStart` is open air
  const entryX = xStart - dirX;
  kit.clear(entryX, yFrom + 1, z0, entryX, yFrom + 3, z1);
  return {
    x0: bx0, y0: yFrom + 1, z0,
    x1: bx1, y1: yTo, z1,
    rise: dirX > 0 ? '+x' : '-x',
    material: mat,
  };
}

/**
 * Paint one wall of a story `[y0..y1]` between `[x0..x1] x [z0..z1]` with distinct
 * architectural cladding, structural piers (blastable `CONCRETE` / `SOOT_BRICK`),
 * horizontal spandrel beams, and framed `GLASS` curtain walls.
 */
function buildStoryWalls(kit, T, si, x0, z0, x1, z1, yBot, yTop) {
  const isGround = si === 0;
  const isPodium = T.style === 'exoskeleton' && si <= 1;
  const wallH = yTop - yBot; // solid floor at yBot, ceiling/next slab at yTop

  // Determine pier spacing & facade materials per architectural style
  const bayEvery = T.style === 'deco' ? 3 : T.style === 'loft' ? 4 : 4;
  const cornerMat = T.pierMat;
  const spandrelMat = isPodium ? T.accentMat : T.spandrelMat;
  const pierMat = isGround
    ? T.pierMat
    : T.style === 'loft'
      ? T.spandrelMat
      : T.style === 'deco'
        ? T.accentMat
        : T.style === 'exoskeleton'
          ? (isPodium ? T.accentMat : CONCRETE)
          : T.pierMat;

  const paintFacade = (side) => {
    const alongX = side === '-z' || side === '+z';
    const line = side === '-z' ? z0 : side === '+z' ? z1 : side === '-x' ? x0 : x1;
    const u0 = alongX ? x0 : z0;
    const u1 = alongX ? x1 : z1;
    const span = u1 - u0;

    // 1. Solid perimeter beam at yBot (ground sill / floor spandrel) & top ring at yTop
    for (let u = u0; u <= u1; u++) {
      const [x, z] = alongX ? [u, line] : [line, u];
      kit.set(x, yBot, z, isGround ? CONCRETE : spandrelMat);
      kit.set(x, yTop, z, spandrelMat);
    }

    // 2. Vertical structural piers & recessed glazing bays along yBot+1 .. yTop-1
    for (let u = u0; u <= u1; u++) {
      const [x, z] = alongX ? [u, line] : [line, u];
      const d = Math.min(u - u0, u1 - u);
      const isCorner = d === 0 || (T.style === 'curtain' && d === 1 && span >= 16);
      const isBayPier = d > 0 && ((u - u0) % bayEvery === 0) && (u1 - u) >= 2;

      if (isCorner) {
        kit.box(x, yBot + 1, z, x, yTop - 1, z, cornerMat);
        continue;
      }
      if (isBayPier) {
        kit.box(x, yBot + 1, z, x, yTop - 1, z, pierMat);
        // Heritage brick loft pilasters step 1 m inward/textured with clinker brick accents
        if (T.style === 'loft' && !isGround && si % 2 === 1) {
          kit.set(x, yBot + 1, z, T.accentMat);
        }
        continue;
      }

      // Glazing / spandrel bay between piers
      if (isGround) {
        // Tall street-level glass storefront resting on solid yBot CONCRETE slab (or 1 m plinth on lofts)
        if (T.style === 'loft') {
          kit.set(x, yBot + 1, z, COBBLE_WALL);
          kit.box(x, yBot + 2, z, x, yTop - 1, z, GLASS);
        } else {
          // Modern floor-to-ceiling corporate lobby glass (sill at yBot+1 = CONCRETE on corner flanks, GLASS center)
          if (d <= 2) {
            kit.set(x, yBot + 1, z, CONCRETE);
            kit.box(x, yBot + 2, z, x, yTop - 1, z, GLASS);
          } else {
            kit.box(x, yBot + 1, z, x, yTop - 1, z, GLASS);
          }
        }
      } else if (T.style === 'curtain') {
        // Full floor-to-ceiling panoramic GLASS curtain wall on CONCRETE/PALE floor spandrel
        kit.box(x, yBot + 1, z, x, yTop - 1, z, GLASS);
      } else if (T.style === 'loft') {
        // Industrial masonry sill at yBot+1 + 2 m tall mullioned factory windows
        kit.set(x, yBot + 1, z, si % 2 === 0 ? SOOT_BRICK : BRICK);
        kit.box(x, yBot + 2, z, x, yTop - 1, z, GLASS);
      } else if (T.style === 'deco') {
        // Vertical Art-Deco fluted piers & recessed 2 m lancet glass strips
        kit.set(x, yBot + 1, z, PALE);
        kit.box(x, yBot + 2, z, x, yTop - 1, z, GLASS);
      } else if (T.style === 'exoskeleton') {
        // Brick lower podium + dark corrugated/glass industrial bays above
        if (isPodium) {
          kit.set(x, yBot + 1, z, BRICK);
          kit.box(x, yBot + 2, z, x, yTop - 1, z, GLASS);
        } else {
          kit.set(x, yBot + 1, z, CORRUGATED_STEEL);
          kit.box(x, yBot + 2, z, x, yTop - 1, z, GLASS);
        }
      } else {
        // Nordic-modern warm plaster lower sill + wide horizontal ribbon glazing
        kit.set(x, yBot + 1, z, DUST_PLASTER);
        kit.box(x, yBot + 2, z, x, yTop - 1, z, GLASS);
      }
      void wallH;
    }
  };

  for (const side of ['-z', '+z', '-x', '+x']) paintFacade(side);
}

/** Build one complete high-rise tower from `FOUNDRY_LAYOUT.towers[key]`. */
function buildSkyscraper(kit, T) {
  const { minX, maxX, minZ, maxZ, floorY, storyYs } = T;
  const roofY = storyYs[storyYs.length - 1];

  // 0. If on gently sloped ground (T4 at floorY=36), carve a clean 1 m recessed concrete sidewalk
  //    apron around the perimeter so ZERO natural ground touches walls at y >= floorY + 1!
  if (T.sidewalkClear) {
    for (let z = minZ - 1; z <= maxZ + 1; z++) {
      for (let x = minX - 1; x <= maxX + 1; x++) {
        if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) continue;
        const t = kit.top(x, z);
        if (t > floorY) {
          kit.clear(x, floorY + 1, z, x, t + 2, z);
          kit.set(x, floorY, z, CONCRETE);
        } else if (t === floorY && !kit.isRoad(x, z, 0)) {
          kit.set(x, floorY, z, CONCRETE);
        }
      }
    }
  }

  // 1. Grounded concrete foundation slab (structural CONCRETE at y=floorY, COBBLE_WALL under)
  kit.foundation(minX, minZ, maxX, maxZ, floorY, CONCRETE, COBBLE_WALL, T.crownTopY - floorY + 6);

  // 2. Build each floor slab & exterior facade walls
  const lamps = [];
  for (let si = 0; si < storyYs.length - 1; si++) {
    const yBot = storyYs[si];
    const yTop = storyYs[si + 1];
    const [x0, z0, x1, z1] = storyBounds(T, si);

    // Interior concrete floor slab (max interior span <= 9 <= 10 CONCRETE -> 0 pins!)
    if (si > 0) {
      kit.box(x0 + 1, yBot, z0 + 1, x1 - 1, yBot, z1 - 1, CONCRETE);
    }

    // If this story steps inward (`setback`), finish the exposed lower terrace parapet around the outer rim!
    if (T.setback && si === T.setback.fromStory) {
      kit.box(minX, yBot, minZ, maxX, yBot, maxZ, CONCRETE);
      kit.walls(minX, minZ, maxX, maxZ, yBot + 1, yBot + 1, PALE);
      // Clear doorway openings onto the outdoor executive setback terrace on south & west sides
      const mx = (x0 + x1) >> 1, mz = (z0 + z1) >> 1;
      kit.clear(mx - 1, yBot + 1, z1, mx + 1, yBot + 3, z1);
      kit.clear(x0, yBot + 1, mz - 1, x0, yBot + 3, mz + 1);
    }

    buildStoryWalls(kit, T, si, x0, z0, x1, z1, yBot, yTop);

    // Recessed ceiling MC_GLOWSTONE bulkhead lamps embedded flush in the upper CONCRETE slab `yTop`
    const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1;
    const lampOffsets = (x1 - x0 >= 14) ? [[-3, 0], [3, 0]] : [[0, 0]];
    for (const [dx, dz] of lampOffsets) {
      const lx = cx + dx, lz = cz + dz;
      // Avoid T1 south lobby atrium cutout & stair cutouts (stairwell is at corner!)
      kit.set(lx, yTop, lz, MC_GLOWSTONE);
      lamps.push({ x: lx, y: yTop, z: lz, mount: 'ceiling' });
    }
  }

  // 3. Top roof concrete deck + rooftop parapet wall (CONCRETE cap for lean distinct coping shapes!)
  const [rx0, rz0, rx1, rz1] = storyBounds(T, storyYs.length - 1);
  kit.box(rx0, roofY, rz0, rx1, roofY, rz1, CONCRETE);
  kit.walls(rx0, rz0, rx1, rz1, roofY + 1, roofY + 1, CONCRETE);
  // Architectural corner roof piers
  for (const [cx, cz] of [[rx0, rz0], [rx1, rz0], [rx0, rz1], [rx1, rz1]]) {
    kit.box(cx, roofY + 1, cz, cx, roofY + 2, cz, T.pierMat);
  }

  // 4. T1 Special: Double-Height Lobby Atrium & Solid Amber Wall Sign Backing for SIGNS.fjord!
  //    SIGNS.fjord: ['BOREALIS FOUNDRY', 'SECTOR G · SMELTER WORKS', 708, 41, 742, 12, 2.0, '-z', 'amber']
  //    Needs solid non-GLASS backing at x = 702..713, y = 40..41, z = 742 with AIR at z = 741!
  if (T.lobbySignAtrium) {
    const y2 = storyYs[1]; // 40
    // Open double-height atrium along south interior gallery (z = 740..741, x = 702..maxX-1 = 702..713)
    kit.clear(702, y2, maxZ - 2, maxX - 1, y2 + 2, maxZ - 1);
    // Protective indoor mezzanine balcony railing overlooking the lobby atrium at z = 739
    kit.box(702, y2 + 1, maxZ - 3, maxX - 1, y2 + 1, maxZ - 3, RUST);
    // Solid unshaped SOOT_BRICK fascia on south wall at z = 742, y = 40..41 backing the glowing sign
    kit.box(minX, y2, maxZ, maxX, y2, maxZ, CONCRETE);
    kit.box(702, y2, maxZ, 713, y2 + 1, maxZ, SOOT_BRICK);
  }

  // 5. Cut Wide Ground-Floor Walkable Doorways (3-5 m wide, guaranteed open both sides!)
  const doorRecs = [];
  for (const d of T.doors) {
    const dy1 = floorY + d.h;
    if (d.side === '+z') {
      kit.clear(d.u0, floorY + 1, maxZ, d.u1, dy1, maxZ);
      kit.box(d.u0 - 1, floorY + 1, maxZ, d.u0 - 1, dy1 + 1, maxZ, T.pierMat);
      kit.box(d.u1 + 1, floorY + 1, maxZ, d.u1 + 1, dy1 + 1, maxZ, T.pierMat);
      kit.box(d.u0, dy1 + 1, maxZ, d.u1, dy1 + 1, maxZ, T.pierMat);
      doorRecs.push({ face: '+z', line: maxZ, u0: d.u0, u1: d.u1, y0: floorY + 1, y1: dy1 });
    } else if (d.side === '-z') {
      kit.clear(d.u0, floorY + 1, minZ, d.u1, dy1, minZ);
      kit.box(d.u0 - 1, floorY + 1, minZ, d.u0 - 1, dy1 + 1, minZ, T.pierMat);
      kit.box(d.u1 + 1, floorY + 1, minZ, d.u1 + 1, dy1 + 1, minZ, T.pierMat);
      kit.box(d.u0, dy1 + 1, minZ, d.u1, dy1 + 1, minZ, T.pierMat);
      doorRecs.push({ face: '-z', line: minZ, u0: d.u0, u1: d.u1, y0: floorY + 1, y1: dy1 });
    } else if (d.side === '-x') {
      kit.clear(minX, floorY + 1, d.u0, minX, dy1, d.u1);
      kit.box(minX, floorY + 1, d.u0 - 1, minX, dy1 + 1, d.u0 - 1, T.pierMat);
      kit.box(minX, floorY + 1, d.u1 + 1, minX, dy1 + 1, d.u1 + 1, T.pierMat);
      kit.box(minX, dy1 + 1, d.u0, minX, dy1 + 1, d.u1, T.pierMat);
      doorRecs.push({ face: '-x', line: minX, u0: d.u0, u1: d.u1, y0: floorY + 1, y1: dy1 });
    } else if (d.side === '+x') {
      kit.clear(maxX, floorY + 1, d.u0, maxX, dy1, d.u1);
      kit.box(maxX, floorY + 1, d.u0 - 1, maxX, dy1 + 1, d.u0 - 1, T.pierMat);
      kit.box(maxX, floorY + 1, d.u1 + 1, maxX, dy1 + 1, d.u1 + 1, T.pierMat);
      kit.box(maxX, dy1 + 1, d.u0, maxX, dy1 + 1, d.u1, T.pierMat);
      doorRecs.push({ face: '+x', line: maxX, u0: d.u0, u1: d.u1, y0: floorY + 1, y1: dy1 });
    }
  }

  // 6. Walkable Multi-Story Open-Riser Switchback Stairwell (Ground Lobby -> Roof!)
  //    Tucked cleanly in `T.stairCorner` (inside upper setback bounds so stairs climb straight up!)
  const stairs = [];
  const [sx0, sz0, sx1, sz1] = storyBounds(T, storyYs.length - 1);
  const isNorth = T.stairCorner.includes('n');
  const isWest = T.stairCorner.includes('w');
  // Two parallel 2 m stair lanes along X inside the chosen corner
  const laneA = isNorth ? [sz0 + 1, sz0 + 2] : [sz1 - 2, sz1 - 1];
  const laneB = isNorth ? [sz0 + 3, sz0 + 4] : [sz1 - 4, sz1 - 3];

  for (let si = 0; si < storyYs.length - 1; si++) {
    const yFrom = storyYs[si];
    const yTo = storyYs[si + 1];
    const h = yTo - yFrom;
    const useLaneA = (si % 2) === 0;
    const [lz0, lz1] = useLaneA ? laneA : laneB;
    const dirX = useLaneA ? (isWest ? 1 : -1) : (isWest ? -1 : 1);
    const xStart = dirX > 0 ? (isWest ? sx0 + 2 : sx1 - h - 1) : (isWest ? sx0 + h + 1 : sx1 - 2);
    const fl = buildFloatingStair(kit, {
      xStart, z0: lz0, z1: lz1, yFrom, yTo, dirX, mat: T.stairMat,
    });
    stairs.push(fl);

    // For tall 6 m ground lobbies with setback inset (e.g. T1), tie stair mid-stringer (yFrom+3)
    // horizontally into the outer north/south perimeter wall (strictly above ground cut yFrom+1..+2!)
    // so step s=1 stays well within CONCRETE span 10 with 0 pins & 0 ground-floor bearing contact!
    if (si === 0 && h >= 5 && T.setback) {
      const tieX = xStart + dirX * 2;
      const wallZ = isNorth ? minZ : maxZ;
      const nearZ = isNorth ? lz0 : lz1;
      kit.box(tieX, yFrom + 3, Math.min(wallZ, nearZ), tieX, yFrom + 3, Math.max(wallZ, nearZ), CONCRETE);
    }

    // Ensure setback floor slab connects smoothly to stair top on transition story
    if (T.setback && si + 1 === T.setback.fromStory) {
      kit.box(sx0 + 1, yTo, Math.min(laneA[0], laneB[0]), sx1 - 1, yTo, Math.max(laneA[1], laneB[1]), CONCRETE);
      // Re-clear the stair headroom cutout we just ran through yTo
      const xEnd = xStart + dirX * (h - 1);
      const clearX0 = dirX > 0 ? xStart - 1 : xEnd + 1;
      const clearX1 = dirX > 0 ? xEnd - 1 : xStart + 1;
      kit.clear(Math.min(clearX0, clearX1), yTo, lz0, Math.max(clearX0, clearX1), yTo + 2, lz1);
      // Restore top step flush in yTo
      kit.box(xEnd, yTo, lz0, xEnd, yTo, lz1, T.stairMat);
    }
  }

  // Rooftop stair bulkhead shelter around the top landing (open exit facing toward roof center!)
  const topFlight = stairs[stairs.length - 1];
  if (topFlight) {
    const bhX0 = Math.max(rx0 + 1, topFlight.x0 - 1);
    const bhX1 = Math.min(rx1 - 1, topFlight.x1 + 1);
    const bhZ0 = Math.max(rz0 + 1, topFlight.z0 - 1);
    const bhZ1 = Math.min(rz1 - 1, topFlight.z1 + 1);
    kit.walls(bhX0, bhZ0, bhX1, bhZ1, roofY + 1, roofY + 3, CORRUGATED_STEEL);
    kit.box(bhX0, roofY + 4, bhZ0, bhX1, roofY + 4, bhZ1, CONCRETE);
    // Open wide doorway facing the center of the roof deck
    const exitZ = isNorth ? bhZ1 : bhZ0;
    const midX = (bhX0 + bhX1) >> 1;
    kit.clear(midX - 1, roofY + 1, exitZ, midX + 1, roofY + 3, exitZ);
  }

  // 7. Destructible CQB Interior Partitions & Office/Loft Furnishings (Stories 1..N-2)
  const stairZoneZ0 = Math.min(laneA[0], laneB[0]) - 1;
  const stairZoneZ1 = Math.max(laneA[1], laneB[1]) + 1;
  for (let si = 1; si < storyYs.length - 1; si++) {
    const [x0, z0, x1, z1] = storyBounds(T, si);
    const fy = storyYs[si];
    const cy = storyYs[si + 1];
    // Skip stories with a skybridge portal so the elevated bridge transit lane stays wide open!
    if (T.portals?.some((p) => p.story === si)) continue;
    // Skip T1 Floor 2 where the double-height atrium sits
    if (T.lobbySignAtrium && si === 1) continue;

    // Place one tactical destructible interior partition wall with a wide 3 m breaching doorway
    const partZ = isNorth ? z1 - 4 : z0 + 4;
    if (partZ > stairZoneZ1 + 1 || partZ < stairZoneZ0 - 1) {
      const mat = si % 2 === 0 ? PLANK : T.partMat;
      kit.box(x0 + 1, fy + 1, partZ, x1 - 1, cy - 1, partZ, mat);
      const midX = (x0 + x1) >> 1;
      kit.clear(midX - 1, fy + 1, partZ, midX + 1, fy + 3, partZ);
      // Interior glass office window strip on concrete/plaster partitions
      if (mat !== PLANK && x1 - x0 >= 12) {
        kit.box(x0 + 2, fy + 2, partZ, x0 + 3, fy + 2, partZ, GLASS);
        kit.box(x1 - 3, fy + 2, partZ, x1 - 2, fy + 2, partZ, GLASS);
      }
    }
    // Lightweight office/loft cover furniture strictly clear of stairwell & doorway
    const furnZ = isNorth ? z1 - 2 : z0 + 2;
    const furnX = (x0 + x1) >> 1;
    if (si % 3 === 1 && x1 - x0 >= 12) {
      furnishConsole(kit, furnX - 1, fy, furnZ, { alongX: true, length: 3, lit: true });
    } else if (si % 3 === 2 && x1 - x0 >= 12) {
      furnishTable(kit, furnX - 1, fy, furnZ, { w: 3, d: 2 });
    } else if (x1 - x0 >= 12) {
      furnishCrateShelf(kit, x1 - 3, fy, furnZ, { alongX: false, length: 2 });
    }
  }
  // Ground-floor lobby furnishings (tucked safely away from every doorway & stair!)
  const lcx = (minX + maxX) >> 1, lcz = (minZ + maxZ) >> 1;
  if (T.style === 'loft') {
    furnishWorkbench(kit, lcx - 1, floorY, lcz, { alongX: true, length: 3 });
  } else {
    furnishConsole(kit, lcx - 1, floorY, lcz, { alongX: true, length: 3, lit: true });
  }

  // 8. Cantilevered Firing Balconies Overlooking Flag G & Glacier Hydro Bridge E
  const balconies = [];
  for (const b of T.balconies ?? []) {
    const [x0, z0, x1, z1] = storyBounds(T, b.story);
    const fy = storyYs[b.story];
    if (b.side === '+z') {
      kit.box(b.u0, fy, z1 + 1, b.u1, fy, z1 + 2, CONCRETE);
      kit.box(b.u0, fy + 1, z1 + 2, b.u1, fy + 1, z1 + 2, RUST);
      kit.set(b.u0, fy + 1, z1 + 1, RUST);
      kit.set(b.u1, fy + 1, z1 + 1, RUST);
      const mid = (b.u0 + b.u1) >> 1;
      kit.clear(mid - 1, fy + 1, z1, mid + 1, fy + 3, z1);
      balconies.push({ minX: b.u0, maxX: b.u1, minZ: z1 + 1, maxZ: z1 + 2, y: fy, side: '+z' });
    } else if (b.side === '-z') {
      kit.box(b.u0, fy, z0 - 2, b.u1, fy, z0 - 1, CONCRETE);
      kit.box(b.u0, fy + 1, z0 - 2, b.u1, fy + 1, z0 - 2, RUST);
      kit.set(b.u0, fy + 1, z0 - 1, RUST);
      kit.set(b.u1, fy + 1, z0 - 1, RUST);
      const mid = (b.u0 + b.u1) >> 1;
      kit.clear(mid - 1, fy + 1, z0, mid + 1, fy + 3, z0);
      balconies.push({ minX: b.u0, maxX: b.u1, minZ: z0 - 2, maxZ: z0 - 1, y: fy, side: '-z' });
    } else if (b.side === '-x') {
      kit.box(x0 - 2, fy, b.u0, x0 - 1, fy, b.u1, CONCRETE);
      kit.box(x0 - 2, fy + 1, b.u0, x0 - 2, fy + 1, b.u1, RUST);
      kit.set(x0 - 1, fy + 1, b.u0, RUST);
      kit.set(x0 - 1, fy + 1, b.u1, RUST);
      const mid = (b.u0 + b.u1) >> 1;
      kit.clear(x0, fy + 1, mid - 1, x0, fy + 3, mid + 1);
      balconies.push({ minX: x0 - 2, maxX: x0 - 1, minZ: b.u0, maxZ: b.u1, y: fy, side: '-x' });
    } else if (b.side === '+x') {
      kit.box(x1 + 1, fy, b.u0, x1 + 2, fy, b.u1, CONCRETE);
      kit.box(x1 + 2, fy + 1, b.u0, x1 + 2, fy + 1, b.u1, RUST);
      kit.set(x1 + 1, fy + 1, b.u0, RUST);
      kit.set(x1 + 1, fy + 1, b.u1, RUST);
      const mid = (b.u0 + b.u1) >> 1;
      kit.clear(x1, fy + 1, mid - 1, x1, fy + 3, mid + 1);
      balconies.push({ minX: x1 + 1, maxX: x1 + 2, minZ: b.u0, maxZ: b.u1, y: fy, side: '+x' });
    }
  }

  // 9. Elevated Skybridge Open Loggia Portals (Seismic Expansion Joint: 0 6-connected faces to skybridge!)
  //    Floor sits at y = 46; facade wall at y = 47..51 is cleared to ALL AIR across [u0..u1]!
  for (const p of T.portals ?? []) {
    const fy = storyYs[p.story]; // 46
    const [x0, z0, x1, z1] = storyBounds(T, p.story);
    if (p.side === '+x') {
      kit.clear(x1, fy + 1, p.u0, x1, fy + 5, p.u1);
      kit.box(x1, fy, p.u0, x1, fy, p.u1, CONCRETE);
      kit.box(x1, fy + 6, p.u0, x1, fy + 6, p.u1, CONCRETE);
      // Clear 2 m interior approach corridor so players walk cleanly off the skybridge!
      kit.clear(x1 - 2, fy + 1, p.u0 + 1, x1 - 1, fy + 3, p.u1 - 1);
    } else if (p.side === '-x') {
      kit.clear(x0, fy + 1, p.u0, x0, fy + 5, p.u1);
      kit.box(x0, fy, p.u0, x0, fy, p.u1, CONCRETE);
      kit.box(x0, fy + 6, p.u0, x0, fy + 6, p.u1, CONCRETE);
      kit.clear(x0 + 1, fy + 1, p.u0 + 1, x0 + 2, fy + 3, p.u1 - 1);
    } else if (p.side === '+z') {
      kit.clear(p.u0, fy + 1, z1, p.u1, fy + 5, z1);
      kit.box(p.u0, fy, z1, p.u1, fy, z1, CONCRETE);
      kit.box(p.u0, fy + 6, z1, p.u1, fy + 6, z1, CONCRETE);
      kit.clear(p.u0 + 1, fy + 1, z1 - 2, p.u1 - 1, fy + 3, z1 - 1);
    } else if (p.side === '-z') {
      kit.clear(p.u0, fy + 1, z0, p.u1, fy + 5, z0);
      kit.box(p.u0, fy, z0, p.u1, fy, z0, CONCRETE);
      kit.box(p.u0, fy + 6, z0, p.u1, fy + 6, z0, CONCRETE);
      kit.clear(p.u0 + 1, fy + 1, z0 + 1, p.u1 - 1, fy + 3, z0 + 2);
    }
  }

  // 10. Signature Rooftop Crowns (unique skyline silhouette per tower!)
  if (T.spire) {
    // T3 Borealis Clock & Radio Spire: illuminated clock-belfry lantern + stepped Art-Deco radio spire!
    const sp = T.spire;
    const bx0 = sp.cx - 3, bx1 = sp.cx + 3, bz0 = sp.cz - 3, bz1 = sp.cz + 3;
    // Illuminated 4-sided Clock Belfry (y = 67..70)
    kit.walls(bx0, bz0, bx1, bz1, sp.belfryY0 + 1, sp.belfryY1, PALE);
    kit.box(bx0, sp.belfryY1, bz0, bx1, sp.belfryY1, bz1, CONCRETE);
    // Walkable observation arches on all 4 corners + glowing illuminated clock dials!
    for (let dx = -1; dx <= 1; dx++) {
      kit.box(sp.cx + dx, sp.belfryY0 + 2, bz0, sp.cx + dx, sp.belfryY0 + 3, bz0, MC_GLOWSTONE);
      kit.box(sp.cx + dx, sp.belfryY0 + 2, bz1, sp.cx + dx, sp.belfryY0 + 3, bz1, MC_GLOWSTONE);
      kit.box(bx0, sp.belfryY0 + 2, sp.cz + dx, bx0, sp.belfryY0 + 3, sp.cz + dx, MC_GLOWSTONE);
      kit.box(bx1, sp.belfryY0 + 2, sp.cz + dx, bx1, sp.belfryY0 + 3, sp.cz + dx, MC_GLOWSTONE);
    }
    kit.set(sp.cx, sp.belfryY0 + 2, bz0, SOOT_BRICK); // clock center boss
    kit.set(sp.cx, sp.belfryY0 + 2, bz1, SOOT_BRICK);
    kit.set(bx0, sp.belfryY0 + 2, sp.cz, SOOT_BRICK);
    kit.set(bx1, sp.belfryY0 + 2, sp.cz, SOOT_BRICK);
    // Stepped Art-Deco Steel-Lattice Broadcast Spire (1:1 matched by foundrySteel() in shapes/foundry.js!)
    // Stage 1 (y = 71..75, half = 2 -> corners at cx+-2, cz+-2)
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      kit.box(sp.cx + sx * sp.stage1Half, sp.stage1Y0, sp.cz + sz * sp.stage1Half,
        sp.cx + sx * sp.stage1Half, sp.stage1Y1, sp.cz + sz * sp.stage1Half, CORRUGATED_STEEL);
    }
    kit.walls(sp.cx - sp.stage1Half, sp.cz - sp.stage1Half, sp.cx + sp.stage1Half, sp.cz + sp.stage1Half,
      sp.stage1Y1, sp.stage1Y1, RUST);
    // Stage 2 (y = 76..79, half = 1 -> corners at cx+-1, cz+-1, tied directly onto Stage 1 cross-beams!)
    kit.box(sp.cx - sp.stage1Half, sp.stage1Y1, sp.cz - 1, sp.cx + sp.stage1Half, sp.stage1Y1, sp.cz - 1, RUST);
    kit.box(sp.cx - sp.stage1Half, sp.stage1Y1, sp.cz + 1, sp.cx + sp.stage1Half, sp.stage1Y1, sp.cz + 1, RUST);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      kit.box(sp.cx + sx * sp.stage2Half, sp.stage2Y0, sp.cz + sz * sp.stage2Half,
        sp.cx + sx * sp.stage2Half, sp.stage2Y1, sp.cz + sz * sp.stage2Half, CORRUGATED_STEEL);
    }
    kit.box(sp.cx - sp.stage2Half, sp.stage2Y1, sp.cz - sp.stage2Half,
      sp.cx + sp.stage2Half, sp.stage2Y1, sp.cz + sp.stage2Half, RUST);
    // Central Broadcast Mast & Glowing Aviation Beacon (y = 76..84)
    kit.box(sp.cx, sp.mastY0, sp.cz, sp.cx, sp.mastY1, sp.cz, RUST);
    kit.set(sp.cx, sp.beaconY, sp.cz, MC_GLOWSTONE);
    lamps.push({ x: sp.cx, y: sp.beaconY, z: sp.cz, mount: 'post' });
  } else if (T.pitchedCrown) {
    // T2 & T5: Pitched 1:1 CORRUGATED_STEEL Industrial Loft / Skyline Penthouse Crown (roofSkins twin!)
    // Walls reach `pc.eaveY` (inclusive) so `gableRoof` overhangs tie solidly with 0 structural pins!
    const pc = T.pitchedCrown;
    kit.walls(pc.minX + 1, pc.minZ + 1, pc.maxX - 1, pc.maxZ - 1, roofY + 1, pc.eaveY, CORRUGATED_STEEL);
    // Backlit clerestory band around penthouse (only over solid roof deck -> 0 GLASS pins!)
    for (let x = pc.minX + 2; x <= pc.maxX - 2; x += 2) {
      if (kit.solid(x, roofY, pc.minZ + 1)) kit.set(x, roofY + 1, pc.minZ + 1, GLASS);
      if (kit.solid(x, roofY, pc.maxZ - 1)) kit.set(x, roofY + 1, pc.maxZ - 1, GLASS);
    }
    kit.gableRoof(pc.minX, pc.minZ, pc.maxX, pc.maxZ, pc.eaveY, pc.axis, CORRUGATED_STEEL, SOOT_BRICK, {
      trussMat: RUST, trussEvery: 4,
    });
  } else if (T.id === 'borealis-corp-hq') {
    // T1 Corporate HQ: Modern architectural glass-and-concrete rooftop comms crown + helipad bezel
    const cx = (rx0 + rx1) >> 1, cz = (rz0 + rz1) >> 1;
    kit.box(cx - 2, roofY, cz - 2, cx + 2, roofY, cz + 2, CORRUGATED_STEEL);
    kit.box(cx - 1, roofY, cz - 1, cx + 1, roofY, cz + 1, CONCRETE);
    kit.box(cx, roofY, cz - 1, cx, roofY, cz + 1, RUST);
    // Iconic horizontal roof crown fin frame on south side (clear of NW stair bulkhead!)
    kit.box(rx0 + 2, roofY + 1, rz1 - 1, rx1 - 2, roofY + 3, rz1 - 1, CONCRETE);
    kit.box(rx0 + 3, roofY + 2, rz1 - 1, rx1 - 3, roofY + 2, rz1 - 1, GLASS);
    kit.box(rx0 + 2, roofY + 4, rz1 - 1, rx1 - 2, roofY + 4, rz1 - 1, PALE);
    // Twin blastable rooftop communications antennas
    for (const ax of [rx0 + 2, rx1 - 2]) {
      kit.box(ax, roofY + 5, rz1 - 1, ax, T.crownTopY - 1, rz1 - 1, RUST);
      kit.set(ax, T.crownTopY, rz1 - 1, MC_GLOWSTONE);
      lamps.push({ x: ax, y: T.crownTopY, z: rz1 - 1, mount: 'post' });
    }
  } else if (T.id === 'borealis-metro-exchange') {
    // T6 Metro Exchange: Backlit ROOFLIGHT skylight gallery crown
    const cx = (rx0 + rx1) >> 1, cz = (rz0 + rz1) >> 1;
    kit.walls(cx - 3, cz - 4, cx + 3, cz + 4, roofY + 1, roofY + 3, CONCRETE);
    kit.box(cx - 2, roofY + 2, cz - 4, cx + 2, roofY + 2, cz - 4, GLASS);
    kit.box(cx - 2, roofY + 2, cz + 4, cx + 2, roofY + 2, cz + 4, GLASS);
    kit.box(cx - 3, roofY + 4, cz - 4, cx + 3, roofY + 4, cz + 4, CONCRETE);
    kit.box(cx - 2, roofY + 4, cz - 3, cx + 2, roofY + 4, cz + 3, ROOFLIGHT);
  } else {
    // T4 Commerce Tower: Architectural concrete penthouse & skyline roof canopy
    const cx = (rx0 + rx1) >> 1, cz = (rz0 + rz1) >> 1;
    kit.walls(cx - 3, cz - 3, cx + 3, cz + 3, roofY + 1, roofY + 3, WHITE_PLASTER);
    kit.box(cx - 2, roofY + 2, cz - 3, cx + 2, roofY + 2, cz - 3, GLASS);
    kit.box(cx - 2, roofY + 2, cz + 3, cx + 2, roofY + 2, cz + 3, GLASS);
    kit.box(cx - 3, roofY + 4, cz - 3, cx + 3, roofY + 4, cz + 3, PALE);
    kit.set(cx, roofY + 5, cz, RUST);
    kit.set(cx, roofY + 6, cz, MC_GLOWSTONE);
    lamps.push({ x: cx, y: roofY + 6, z: cz, mount: 'post' });
  }

  return kit.feature('building', {
    id: T.id, flag: 'G',
    minX, minZ, maxX, maxZ,
    floorY, eave: roofY, ridge: T.crownTopY,
    floors: storyYs.length - 1,
    wall: T.spandrelMat, roofMat: CORRUGATED_STEEL, trimMat: T.windowFrame,
    enterable: true, hard: true,
    doors: doorRecs, stairs, lamps, balconies,
  });
}

// ------------------------------------------------ 2 elevated avenue skybridges

function buildOneSkybridge(kit, sb) {
  const { axis, minX, maxX, minZ, maxZ, trussMin, trussMax, y0, y1, piers } = sb;
  const lamps = [];

  // 1. Blastable slim CONCRETE ground piers flanking the avenue (NO METAL -> collapsible!)
  for (const p of piers) {
    const pairs = axis === 'x' ? [[p, minZ], [p, maxZ]] : [[minX, p], [maxX, p]];
    for (const [px, pz] of pairs) {
      const g = Math.min(kit.bed(px, pz), kit.top(px, pz));
      kit.box(px, Math.max(1, g), pz, px, y0 - 1, pz, CONCRETE);
    }
    // Pier capital tie beam directly beneath deck (`y0 - 1`)
    if (axis === 'x') kit.box(p, y0 - 1, minZ, p, y0 - 1, maxZ, CONCRETE);
    else kit.box(minX, y0 - 1, p, maxX, y0 - 1, p, CONCRETE);
  }

  // 2. Continuous walkable CONCRETE skybridge deck (`y0`) + backlit ROOFLIGHT & corrugated roof (`y1`)
  //    Note: the two extreme end cells (`minX`/`maxX` or `minZ`/`maxZ`) sit 1 m above the tower's
  //    `y=46` portal floor and are sculpted to 0.5 m half-slabs in shapes/foundry.js -> zero-jump
  //    walkable seismic expansion joint with ZERO 6-connected faces to either tower!
  if (axis === 'x') {
    kit.box(minX, y0, minZ + 1, maxX, y0, maxZ - 1, CONCRETE);
    kit.box(trussMin, y0, minZ, trussMax, y0, maxZ, CORRUGATED_STEEL);
    kit.box(minX, y0, minZ + 1, maxX, y0, maxZ - 1, CONCRETE);
    // Low side guardrails on the non-truss entry wings (clear of truss & clear of towers!)
    for (const wx of [minX + 1, maxX - 1]) {
      kit.box(wx, y0, minZ, wx, y0 + 1, minZ, CONCRETE);
      kit.box(wx, y0, maxZ, wx, y0 + 1, maxZ, CONCRETE);
    }
    // 45° Warren truss spanning exact multiples of 3 m (1:1 matched by foundrySteel()!)
    trussScaffold(kit, trussMin, minZ, trussMax, maxZ, y0, y1, {
      axis: 'x', bayEvery: 3, chordMat: CORRUGATED_STEEL, webMat: RUST, legs: false,
    });
    // Re-assert crisp CONCRETE walkway strip down the center (`z = minZ+1 .. maxZ-1`)
    kit.box(minX, y0, minZ + 1, maxX, y0, maxZ - 1, CONCRETE);
    // Roof cover with backlit ROOFLIGHT skylight panels + recessed ceiling lamps (between cross-ties!)
    kit.box(trussMin, y1, minZ + 1, trussMax, y1, maxZ - 1, ROOFLIGHT);
    for (let x = trussMin; x <= trussMax; x += 3) {
      kit.box(x, y1, minZ + 1, x, y1, maxZ - 1, CORRUGATED_STEEL);
      if (x + 1 < trussMax) {
        kit.set(x + 1, y1, (minZ + maxZ) >> 1, MC_GLOWSTONE);
        lamps.push({ x: x + 1, y: y1, z: (minZ + maxZ) >> 1, mount: 'ceiling' });
      }
    }
  } else {
    kit.box(minX + 1, y0, minZ, maxX - 1, y0, maxZ, CONCRETE);
    kit.box(minX, y0, trussMin, maxX, y0, trussMax, CORRUGATED_STEEL);
    kit.box(minX + 1, y0, minZ, maxX - 1, y0, maxZ, CONCRETE);
    for (const wz of [minZ + 1, minZ + 2]) {
      kit.box(minX, y0, wz, minX, y0 + 1, wz, CONCRETE);
      kit.box(maxX, y0, wz, maxX, y0 + 1, wz, CONCRETE);
    }
    trussScaffold(kit, minX, trussMin, maxX, trussMax, y0, y1, {
      axis: 'z', bayEvery: 3, chordMat: CORRUGATED_STEEL, webMat: RUST, legs: false,
    });
    kit.box(minX + 1, y0, minZ, maxX - 1, y0, maxZ, CONCRETE);
    kit.box(minX + 1, y1, trussMin, maxX - 1, y1, trussMax, ROOFLIGHT);
    for (let z = trussMin; z <= trussMax; z += 3) {
      kit.box(minX + 1, y1, z, maxX - 1, y1, z, CORRUGATED_STEEL);
      if (z + 1 < trussMax && ((z - trussMin) % 6 === 0)) {
        kit.set((minX + maxX) >> 1, y1, z + 1, MC_GLOWSTONE);
        lamps.push({ x: (minX + maxX) >> 1, y: y1, z: z + 1, mount: 'ceiling' });
      }
    }
  }

  kit.feature('skybridge', { id: sb.id, axis, minX, maxX, minZ, maxZ, y0, y1, lamps });
}

// ------------------------------------------------ twin heritage smokestacks

function buildHeritageStacks(kit) {
  for (const ch of FOUNDRY_LAYOUT.chimneys) {
    const { cx, cz, baseY, plinthTop, topY, stages } = ch;
    // Below-grade concrete footing (y <= baseY) + smooth revolved chamfered concrete plinth (y=35..37)
    // Pure interior uses structural COBBLE_WALL (kind=2!) -> 0 emptyCells AND 100% collapsible!
    for (let z = Math.floor(cz - 3.1); z <= Math.ceil(cz + 3.1); z++) {
      for (let x = Math.floor(cx - 3.1); x <= Math.ceil(cx + 3.1); x++) {
        if ((x + 0.5 - cx) ** 2 + (z + 0.5 - cz) ** 2 > 3.0 * 3.0) continue;
        const g = Math.min(kit.bed(x, z), kit.top(x, z));
        kit.box(x, Math.max(1, g), z, x, baseY, z, CONCRETE);
      }
    }
    revolveVoxels(kit, cx, cz, baseY + 1, plinthTop, 2.875, 0, CONCRETE, COBBLE_WALL, false);
    stages.forEach((st, si) => {
      const solidTop = si === 2;
      revolveVoxels(kit, cx, cz, st.y0, st.y1, st.r, st.voxThick, st.mat, st.voxThick <= 0 ? CONCRETE : null, solidTop);
    });
    kit.feature('landmark', {
      id: ch.id, kind: 'chimney', x: cx, y: ch.rimFaceY, z: cz, baseY, topY,
    });
  }
}

// ----------------------------------- metro plaza, transit shelter & streetscape

function buildTransitShelter(kit) {
  const S = FOUNDRY_LAYOUT.transitShelter;
  kit.foundation(S.minX, S.minZ, S.maxX, S.maxZ, S.deckY, CONCRETE, COBBLE_WALL, 12);
  kit.box(S.minX, S.deckY, S.minZ, S.maxX, S.deckY, S.minZ, PALE);
  // Blastable CONCRETE canopy columns every 5 m + eave tie beams (NO METAL!)
  for (let cx = S.minX + 2; cx <= S.maxX - 2; cx += 6) {
    kit.box(cx, S.deckY + 1, S.minZ + 1, cx, S.eaveY - 1, S.minZ + 1, CONCRETE);
    kit.box(cx, S.deckY + 1, S.maxZ - 1, cx, S.eaveY - 1, S.maxZ - 1, CONCRETE);
    kit.box(cx, S.eaveY - 1, S.minZ + 1, cx, S.eaveY - 1, S.maxZ - 1, CORRUGATED_STEEL);
  }
  kit.box(S.minX, S.eaveY - 1, S.minZ + 1, S.maxX, S.eaveY - 1, S.minZ + 1, CORRUGATED_STEEL);
  kit.box(S.minX, S.eaveY - 1, S.maxZ - 1, S.maxX, S.eaveY - 1, S.maxZ - 1, CORRUGATED_STEEL);
  kit.gableRoof(S.minX, S.minZ, S.maxX, S.maxZ, S.eaveY, 'x', CORRUGATED_STEEL, null, {
    trussMat: RUST, trussEvery: 6,
  });
  const lamps = [];
  for (const lx of [S.minX + 2, S.minX + 8, S.minX + 14]) {
    kit.set(lx, S.eaveY - 1, (S.minZ + S.maxZ) >> 1, MC_GLOWSTONE);
    lamps.push({ x: lx, y: S.eaveY - 1, z: (S.minZ + S.maxZ) >> 1, mount: 'ceiling' });
  }
  supplyCrates(kit, S.minX + 3, S.minZ + 3, { w: 3, d: 2, h: 2, floorY: S.deckY, tarp: true });
  supplyCrates(kit, S.maxX - 5, S.minZ + 3, { w: 2, d: 2, h: 2, floorY: S.deckY });
  kit.feature('canopy', {
    id: S.id, minX: S.minX, maxX: S.maxX, minZ: S.minZ, maxZ: S.maxZ,
    deckY: S.deckY, eaveY: S.eaveY, ridgeY: S.ridgeY, lamps,
  });
}

function buildMetroStreetscape(kit) {
  const rng = seededRandom(0xB07EA225);

  // 1. Urban Concrete Plaza, Sidewalks & Crosswalk Paving (strictly preserves roads & water!)
  const paintUrban = (x0, z0, x1, z1, mat = CONCRETE) => {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if (kit.isRoad(x, z, 0) || kit.isWater(x, z)) continue;
        kit.paint(x, z, mat);
      }
    }
  };
  paintUrban(674, 722, 777, 816, CONCRETE);
  // Architectural PALE granite plaza paving strips framing Flag G (730, 774) & Metro walkways
  for (let x = 716; x <= 744; x += 2) {
    if (!kit.isRoad(x, 767, 0)) kit.paint(x, 767, PALE);
    if (!kit.isRoad(x, 782, 0)) kit.paint(x, 782, PALE);
  }
  for (let z = 758; z <= 790; z += 2) {
    if (!kit.isRoad(722, z, 0)) kit.paint(722, z, PALE);
    if (!kit.isRoad(738, z, 0)) kit.paint(738, z, PALE);
  }

  // Painted pale concrete striping framing flag-G-jeep motor pad (741..748, 789..796)
  const jp = FOUNDRY_LAYOUT.jeep;
  for (let x = jp.minX; x <= jp.maxX; x++) {
    kit.paint(x, jp.minZ, PALE);
    kit.paint(x, jp.maxZ, PALE);
  }
  for (let z = jp.minZ; z <= jp.maxZ; z++) {
    kit.paint(jp.minX, z, PALE);
    kit.paint(jp.maxX, z, PALE);
  }
  kit.reserve(jp.minX, jp.minZ, jp.maxX, jp.maxZ, 5, 'flag-G-jeep');

  // 2. Smoking Ruined Military Supply Truck (1:1 synced with layout.js ConquestAmbience anchor!)
  const wk = FOUNDRY_LAYOUT.wreck;
  wreckTruck(kit, wk.x, wk.z, { alongX: true, smoking: true, id: wk.id, floorY: wk.floorY });

  // Parked Arctic Utility Snowplow Truck beside the motor court & transit shelter
  arcticTruck(kit, 762, 807, { alongX: true, snowplow: true, colour: BUS_YELLOW });

  // 3. Industrial Freight Containers in outer urban loading alleys (clear of roads/spawns/towers/lights!)
  shippingContainer(kit, 686, 804, { alongX: true, length: 8, colour: TEAL_SIDING, stack: 1, snowTop: false });
  shippingContainer(kit, 698, 816, { alongX: true, length: 7, colour: TRUCK_RED, openEnds: true, stack: 1, snowTop: false });
  shippingContainer(kit, 774, 796, { alongX: false, length: 8, colour: YELLOW_SIDING, stack: 1, snowTop: false });

  // 4. Tactical Plaza & Boulevard Street Cover (strictly clear of all 12 spawns, roads, cache, flag & jeep!)
  sandbagLine(kit, [[703, 766], [707, 766], [707, 763]], { height: 2, snowCap: false, roadMargin: 2 });
  sandbagNest(kit, 725, 786, { facing: '-z', snowCap: false, floorY: 34 });
  sandbagNest(kit, 756, 766, { facing: '-x', snowCap: false, floorY: 34 });
  concreteBarrier(kit, 704, 785, { alongX: true, length: 5, height: 2, floorY: 34 });
  concreteBarrier(kit, 722, 766, { alongX: true, length: 4, height: 2, floorY: 34 });
  concreteBarrier(kit, 749, 785, { alongX: true, length: 4, height: 2, floorY: 34 });
  concreteBarrier(kit, 756, 776, { alongX: false, length: 4, height: 2, floorY: 34 });
  concreteBarrier(kit, 694, 760, { alongX: false, length: 4, height: 2, floorY: 34 });
  supplyCrates(kit, 731, 747, { w: 2, d: 2, h: 2, floorY: 34, tarp: true });
  supplyCrates(kit, 731, 804, { w: 3, d: 2, h: 2, floorY: 34, tarp: true });
  supplyCrates(kit, 698, 794, { w: 2, d: 2, h: 2, floorY: 34 });

  // 5. Sleek Urban Metro Streetlamp Stanchions (blastable RUST poles + caged MC_GLOWSTONE lanterns!)
  const postLamps = [];
  for (const sl of FOUNDRY_LAYOUT.streetlamps) {
    if (kit.isRoad(sl.x, sl.z, 1.5)) continue;
    const g = sl.baseY;
    kit.box(sl.x, g + 1, sl.z, sl.x, g + 7, sl.z, RUST);
    kit.set(sl.x, g + 8, sl.z, MC_GLOWSTONE);
    postLamps.push({ x: sl.x, y: g + 8, z: sl.z, mount: 'post', baseY: g });
    kit.recordLight({ x: sl.x, y: g + 8, z: sl.z, radius: 14, kind: 'streetlight' });
  }
  kit.feature('streetlamps', { id: 'borealis-streetlamps', lamps: postLamps });

  // 6. Outer Alpine Boreal Pine Fringe & Nordic Granite Boulders (strictly outside the city blocks!)
  const fringePines = [
    [656, 706, 12], [666, 704, 13], [678, 706, 11], [692, 704, 12], [708, 706, 13],
    [724, 706, 12], [776, 708, 13], [790, 712, 12], [800, 708, 13],
    [656, 730, 11], [656, 750, 12], [656, 768, 13], [658, 814, 12], [664, 840, 13],
    [682, 844, 12], [706, 844, 13], [730, 844, 11], [754, 844, 12], [796, 766, 13],
    [798, 786, 12], [796, 804, 11],
  ];
  for (const [px, pz, h] of fringePines) {
    if (px < BOX.minX + 3 || px > BOX.maxX - 3 || pz < BOX.minZ + 3 || pz > BOX.maxZ - 3) continue;
    nordicPine(kit, px, pz, h, rng, { snowCap: false });
  }
  const fringeBoulders = [
    [660, 716], [696, 712], [768, 712], [792, 756], [790, 778], [792, 796],
    [666, 834], [694, 840], [740, 840], [766, 842],
  ];
  for (const [bx, bz] of fringeBoulders) {
    graniteBoulder(kit, bx, bz, rng, { snow: false });
  }
  void DUST_CRATE;
  void BB_SAND;
  void TIMBER;
  void ACCENT;
}

// --------------------------------------------------------------- site entry

/** Build Flag G: Borealis Metro East strictly inside SITE_BOXES.foundry. */
export function buildFoundry(kit) {
  // 1. Six distinct towering industrial-modern high-rises framing Borealis Metro Plaza
  for (const tower of Object.values(FOUNDRY_LAYOUT.towers)) {
    buildSkyscraper(kit, tower);
  }
  // 2. Two destructible elevated avenue skybridges (with seismic expansion joints!)
  buildOneSkybridge(kit, FOUNDRY_LAYOUT.skybridges.krag);
  buildOneSkybridge(kit, FOUNDRY_LAYOUT.skybridges.skarvheim);
  // 3. Twin Heritage Soot-Brick Smokestacks (1:1 aligned with layout.js smoke anchors)
  buildHeritageStacks(kit);
  // 4. South Motor-Court Covered Transit & Freight Shelter
  buildTransitShelter(kit);
  // 5. Metro Plaza paving, jeep motor court, smoking wreck, streetlamps, tactical cover & fringe
  buildMetroStreetscape(kit);
}
