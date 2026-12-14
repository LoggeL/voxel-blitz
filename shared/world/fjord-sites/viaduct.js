// Flag C: Valkyrie Viaduct (512, 236) — monumental Nordic alpine railway and
// armored highway tied-arch viaduct spanning the northern glacial fjord narrows.
//
// Strictly contained inside `SITE_BOXES.viaduct` (x 432..592, z 164..308).
// Preserves >= 12 m vertical boat clearance (y 23..34 open air; y 23..33 100%
// clear across the entire 20 m navigation channel x 502..521 over the boat lane
// x 508..516), unobstructed roads, all 12 flag spawns, both `flag-C-jeep_at`
// pads (472.5, 220.5) & (551.5, 220.5), and Flag C supply cache (507.5, 240.5).
//
// Exports:
//   - `VIADUCT_SPAN_SPEC`  levolution geometry contract for dynamic viaduct collapse
//   - `VIADUCT_LAYOUT`     exact authored coordinates shared with shapes & mesh-pieces
//   - `buildViaduct(kit)`  voxel generator
//
// Generator code: import block IDs ONLY from `../blocks.js`.

import {
  AIR, ASPHALT, ACCENT, BARRICADE, BB_SAND, COBBLE_WALL, CONCRETE, CORRUGATED_STEEL,
  DUST_CRATE, DUST_SANDSTONE, DUST_WOOD, GLASS, GRAVEL, MC_GLOWSTONE, MC_WATER, METAL,
  PALE, PLANK, ROOF, ROOFLIGHT, RUST, SAND, SOOT_BRICK, STONE, TEAL_SIDING,
  TERRACOTTA_ROOF, TIMBER, WHITE_PLASTER, YELLOW_SIDING,
} from '../blocks.js';
import { SITE_BOXES, FJORD_CELL_KIND as KIND } from '../fjord-terrain.js';
import {
  FJORD_PALETTE, concreteBunker, nordicBuilding, seededRandom, snowDrift,
} from './kit.js';
import {
  aaEmplacement, arcticTruck, concreteBarrier, czechHedgehog, fuelTankHoriz,
  furnishConsole, furnishCrateShelf, furnishTable, graniteBoulder, mooringBollard,
  nordicPine, sandbagLine, sandbagNest, shippingContainer, stoneWall, supplyCrates,
  wreckTruck,
} from './props.js';

const BOX = SITE_BOXES.viaduct; // minX: 432, maxX: 592, minZ: 164, maxZ: 308
const DECK_Y = 36;
const WATER_Y = 22;
const SHOULDER_Y = 34;

// ------------------------------------------------ shared geometry & levolution spec

/**
 * Exact parabolic-polygonal steel tied-arch profile over the central channel
 * (x 500..523, rising from y 44 at the pier portals to y 54 at the crown).
 * Shared identically by `viaduct.js`, `shapes/viaduct.js` and `mesh-pieces/sites/fjord-viaduct.js`
 * so the voxel skeleton, 0.25 m collision twin, and smooth mesh pieces align 1:1.
 */
export const VIADUCT_ARCH_NODES = Object.freeze([
  Object.freeze([501, 44]),
  Object.freeze([504, 50]),
  Object.freeze([508, 54]),
  Object.freeze([515, 54]),
  Object.freeze([519, 50]),
  Object.freeze([522, 44]),
]);

/** Piece-wise linear arch height (integer voxel y) for x in [500..523]. */
export function viaductArchY(x) {
  if (x <= VIADUCT_ARCH_NODES[0][0]) return VIADUCT_ARCH_NODES[0][1];
  for (let i = 1; i < VIADUCT_ARCH_NODES.length; i++) {
    const [x0, y0] = VIADUCT_ARCH_NODES[i - 1];
    const [x1, y1] = VIADUCT_ARCH_NODES[i];
    if (x <= x1) {
      const t = (x - x0) / (x1 - x0);
      return Math.round(y0 + (y1 - y0) * t);
    }
  }
  return VIADUCT_ARCH_NODES[VIADUCT_ARCH_NODES.length - 1][1];
}

/**
 * Authoritative layout coordinates for Valkyrie Viaduct structures, shared
 * directly with `shapes/viaduct.js` and `mesh-pieces/sites/fjord-viaduct.js`.
 */
export const VIADUCT_LAYOUT = Object.freeze({
  box: BOX,
  deckY: DECK_Y,
  waterY: WATER_Y,
  shoulderY: SHOULDER_Y,
  deck: Object.freeze({ x0: 484, x1: 539, z0: 230, z1: 241, y: DECK_Y }),
  trussZs: Object.freeze([229, 242]),
  westPier: Object.freeze({ x0: 498, x1: 501, z0: 229, z1: 242 }),
  eastPier: Object.freeze({ x0: 522, x1: 525, z0: 229, z1: 242 }),
  // Uniform 3 m Warren truss bays (exact 2:1 diagonals!) flanking & stiffening the central tied-arch
  approachWest: Object.freeze({ x0: 484, x1: 499, y0: 38, y1: 44, bays: Object.freeze([484, 487, 490, 493, 496, 499]) }),
  approachEast: Object.freeze({ x0: 524, x1: 539, y0: 38, y1: 44, bays: Object.freeze([524, 527, 530, 533, 536, 539]) }),
  pierPortals: Object.freeze([
    Object.freeze({ x0: 499, x1: 501, y0: 38, y1: 49, crossYs: Object.freeze([45, 48]) }),
    Object.freeze({ x0: 522, x1: 524, y0: 38, y1: 49, crossYs: Object.freeze([45, 48]) }),
  ]),
  archSpan: Object.freeze({
    x0: 501, x1: 522, y0: 38, girderY: 44, crownY: 54,
    hangers: Object.freeze([501, 504, 507, 510, 513, 516, 519, 522]),
    crossXs: Object.freeze([504, 519]),
    kneeXs: Object.freeze([507, 516]),
  }),
  westGatehouse: Object.freeze({ id: 'viaduct-gatehouse-west', minX: 470, minZ: 243, maxX: 482, maxZ: 253, floorY: 34, eave: 46, ridge: 52 }),
  westLodge: Object.freeze({ id: 'viaduct-maint-west', minX: 454, minZ: 246, maxX: 465, maxZ: 255, floorY: 34, eave: 42, ridge: 48 }),
  westBunkerNorth: Object.freeze({ id: 'viaduct-bunker-wn', minX: 485, minZ: 219, maxX: 490, maxZ: 226, floorY: 34 }),
  westSnowShed: Object.freeze({ id: 'viaduct-snowshed-west', x0: 456, x1: 473, z0: 230, z1: 241, floorY: 34, roofY: 42 }),
  eastGatehouseBunker: Object.freeze({ id: 'viaduct-bunker-es', minX: 536, minZ: 247, maxX: 546, maxZ: 255, floorY: 34 }),
  eastSignalHouse: Object.freeze({ id: 'viaduct-signal-east', minX: 536, minZ: 247, maxX: 546, maxZ: 255, floorY: 38, eave: 43, ridge: 49 }),
  eastLodge: Object.freeze({ id: 'viaduct-crew-east', minX: 556, minZ: 247, maxX: 567, maxZ: 256, floorY: 34, eave: 42, ridge: 48 }),
  eastBunkerNorth: Object.freeze({ id: 'viaduct-bunker-en', minX: 531, minZ: 219, maxX: 537, maxZ: 226, floorY: 34 }),
  eastSnowShed: Object.freeze({ id: 'viaduct-snowshed-east', x0: 555, x1: 568, z0: 230, z1: 241, floorY: 34, roofY: 42 }),
  westWaterfrontStairs: Object.freeze({ x0: 485, x1: 493, z0: 244, z1: 245, y0: 25, y1: 34, rise: '-x' }),
  eastWaterfrontStairs: Object.freeze({ x0: 530, x1: 538, z0: 244, z1: 245, y0: 25, y1: 34, rise: '+x' }),
  eastOverwatchStairs: Object.freeze({ x0: 547, x1: 547, z0: 246, z1: 249, y0: 35, y1: 38, rise: '+z' }),
});

/**
 * Levolution contract exported for `@engine-limits` (`shared/map-events/viaduct.js`
 * and `server/modes/conquest/map-events/viaduct.js`).
 *
 * When explosives or heavy fire destroy the twin pier charge zones, the 20 m
 * central tied-arch & roadway span (`x 502..521`) collapses into the glacial
 * fjord — severing northern armor traffic while keeping the central fjord
 * `boat-lane` (`x 508..516`) completely navigable between the broken granite piers.
 */
export const VIADUCT_SPAN_SPEC = Object.freeze({
  id: 'viaduct',
  crossing: 'valkyrie-viaduct',
  flag: 'C',
  center: Object.freeze({ x: 512, y: DECK_Y + 1, z: 236 }),
  deckY: DECK_Y,
  waterY: WATER_Y,
  axis: 'x',
  detect: Object.freeze([512, DECK_Y, 236]),
  // Entire 20 m clear central steel arch & highway deck over deep fjord water (x 502..521)
  spanBox: Object.freeze({ x0: 502, y0: WATER_Y + 1, z0: 229, x1: 521, y1: 56, z1: 242 }),
  // Demolition support boxes wrapping both dressed-granite channel piers (waterline to deck)
  chargePoints: Object.freeze([
    Object.freeze({
      id: 'west-pier',
      x: 500, y: DECK_Y, z: 236,
      x0: 497, y0: WATER_Y, z0: 227, x1: 502, y1: DECK_Y + 2, z1: 244,
    }),
    Object.freeze({
      id: 'east-pier',
      x: 523, y: DECK_Y, z: 236,
      x0: 521, y0: WATER_Y, z0: 227, x1: 526, y1: DECK_Y + 2, z1: 244,
    }),
  ]),
  // Bridgeheads just outside the piers where bots hold once the crossing closes
  heads: Object.freeze([
    Object.freeze({ x: 479.5, y: DECK_Y + 1.02, z: 236.5 }),
    Object.freeze({ x: 544.5, y: DECK_Y + 1.02, z: 236.5 }),
  ]),
  // Side abutment rubble ledges & shallow channel fringe (leaves central boat-lane x 506..517 100% open!)
  rubbleZones: Object.freeze([
    Object.freeze({ id: 'west-deck-lip', x0: 498, y0: DECK_Y, z0: 230, x1: 501, y1: DECK_Y + 3, z1: 241 }),
    Object.freeze({ id: 'east-deck-lip', x0: 522, y0: DECK_Y, z0: 230, x1: 525, y1: DECK_Y + 3, z1: 241 }),
    Object.freeze({ id: 'west-submerged-debris', x0: 502, y0: 15, z0: 229, x1: 505, y1: 20, z1: 242 }),
    Object.freeze({ id: 'east-submerged-debris', x0: 518, y0: 15, z0: 229, x1: 521, y1: 20, z1: 242 }),
  ]),
  materials: Object.freeze([ASPHALT, CONCRETE, METAL, RUST, PALE, ACCENT, MC_GLOWSTONE]),
});

// -------------------------------------------------- 1. piers, abutments & deck

/**
 * Twin dressed Nordic granite ashlar channel piers (`x 498..501` & `x 522..525`)
 * with glacial ice-breaker cutwaters, deck-level combat refuge bastions, and
 * glowing pier lanterns. Core is `CONCRETE` (structural heavy) clad in 1 m
 * `DUST_SANDSTONE` ashlar so no 5x5 ground plate forms above the fjord bed
 * while every column carries full support straight up from bedrock!
 */
function buildChannelPier(kit, x0, x1) {
  const z0 = 229, z1 = 242;
  // Main pier shaft anchored deep into the fjord bed up to y 35
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      const floor = Math.min(kit.bed(x, z), 15);
      const isCore = x > x0 && x < x1 && z > z0 && z < z1;
      for (let y = floor; y <= DECK_Y - 1; y++) {
        let m;
        if (isCore) {
          m = CONCRETE;
        } else if (y <= WATER_Y + 1) {
          m = COBBLE_WALL; // dark wet granite waterline armor
        } else if (y === 25 || y === 29 || y === 33) {
          m = CONCRETE; // crisp horizontal rustication lift courses
        } else {
          m = DUST_SANDSTONE; // dressed pale Nordic granite ashlar
        }
        kit.set(x, y, z, m);
      }
    }
  }
  // Pointed glacial ice-breaker cutwaters projecting north (z 226..228) & south (z 243..245)
  for (const dir of [-1, 1]) {
    const zBase = dir < 0 ? 228 : 243;
    const zMid = dir < 0 ? 227 : 244;
    const zTip = dir < 0 ? 226 : 245;
    // Lower submerged & splash ice-breaker beak (y 15..25)
    for (let x = x0; x <= x1; x++) {
      kit.box(x, 15, zBase, x, DECK_Y, zBase, (x === x0 || x === x1) ? DUST_SANDSTONE : CONCRETE);
      if (x > x0 && x < x1) {
        kit.box(x, 15, zMid, x, DECK_Y, zMid, DUST_SANDSTONE);
        kit.box(x, 15, zTip, x, WATER_Y + 3, zTip, COBBLE_WALL);
        kit.set(x, WATER_Y + 4, zTip, DUST_SANDSTONE);
      }
      // Wet waterline armor on cutwater cheeks
      kit.box(x, 15, zBase, x, WATER_Y + 1, zBase, COBBLE_WALL);
      if (x > x0 && x < x1) kit.box(x, 15, zMid, x, WATER_Y + 1, zMid, COBBLE_WALL);
    }
    // Deck-level cantilevered combat refuge balcony on the cutwater crown (y 36 floor + y 37 stone parapet)
    kit.box(x0, DECK_Y, zBase, x1, DECK_Y, zBase, CONCRETE);
    kit.box(x0 + 1, DECK_Y, zMid, x1 - 1, DECK_Y, zMid, CONCRETE);
    kit.box(x0, DECK_Y + 1, zBase, x1, DECK_Y + 1, zBase, AIR);
    kit.box(x0 + 1, DECK_Y + 1, zMid, x1 - 1, DECK_Y + 1, zMid, DUST_SANDSTONE);
    kit.set(x0, DECK_Y + 1, zBase, DUST_SANDSTONE);
    kit.set(x1, DECK_Y + 1, zBase, DUST_SANDSTONE);
    // Caged pier post lantern + safety-orange demolition charge marker below deck
    const lx = dir < 0 ? x0 : x1;
    kit.set(lx, DECK_Y + 2, zBase, MC_GLOWSTONE);
    kit.recordLight({ x: lx, y: DECK_Y + 2, z: zBase, kind: 'pier-lantern' });
    kit.set(x0 + 1, WATER_Y + 2, zMid, ACCENT);
    kit.set(x1 - 1, DECK_Y - 1, zMid, ACCENT);
  }
  // Clear headroom over pier balconies
  kit.clear(x0 + 1, DECK_Y + 1, 228, x1 - 1, DECK_Y + 5, 228);
  kit.clear(x0 + 1, DECK_Y + 1, 243, x1 - 1, DECK_Y + 5, 243);
}

/**
 * Twin dressed-granite gorge abutments (`x 484..493` west, `x 530..539` east),
 * graceful 4 m shore side-arches (`x 494..497` & `x 526..529`), and the full
 * 56 m x 12 m viaduct deck (`y 36` tarmac/walkways over `y 35` heavy steel box
 * girder), enforcing 100% open air `y 23..33` across `x 502..521` for patrol boats.
 */
function buildViaductDeckAndPiers(kit) {
  // 1. Twin channel piers (west 498..501, east 522..525)
  buildChannelPier(kit, 498, 501);
  buildChannelPier(kit, 522, 525);

  // 2. Bank gorge retaining abutments (west x 484..493, east x 530..539)
  for (const [ax0, ax1, faceX] of [[484, 493, 493], [530, 539, 530]]) {
    // Solid dressed granite/concrete embankment under the approach spans (z 229..242)
    for (let z = 229; z <= 242; z++) {
      for (let x = ax0; x <= ax1; x++) {
        const floor = Math.min(kit.bed(x, z), kit.top(x, z), 20);
        const onFace = x === faceX || z === 229 || z === 242;
        for (let y = floor; y <= DECK_Y - 1; y++) {
          let m = CONCRETE;
          if (onFace) {
            if (y <= WATER_Y + 1) m = COBBLE_WALL;
            else if (y === 27 || y === 31 || y === 34) m = CONCRETE;
            else m = DUST_SANDSTONE;
          }
          kit.set(x, y, z, m);
        }
      }
    }
    // Wing retaining walls flaring out along the gorge rim (z 225..228 & z 243..246)
    for (const [wz0, wz1] of [[225, 228], [243, 246]]) {
      for (let z = wz0; z <= wz1; z++) {
        const g = Math.min(kit.bed(faceX, z), 19);
        kit.box(faceX, g, z, faceX, SHOULDER_Y, z, DUST_SANDSTONE);
        kit.box(faceX, g, z, faceX, WATER_Y + 1, z, COBBLE_WALL);
        const backX = faceX === 493 ? faceX - 1 : faceX + 1;
        kit.box(backX, g, z, backX, SHOULDER_Y, z, CONCRETE);
      }
    }
    // Protective waist-high abutment shoulder parapet on north wing (z 226..228)
    kit.box(faceX, SHOULDER_Y + 1, 226, faceX, SHOULDER_Y + 1, 228, DUST_SANDSTONE);
  }

  // 3. Shore side-arch vaults (`x 494..497` & `x 526..529`, 4 m clear water span)
  // Vault ribs at y 32..34 leave y 23..31 clear over shallow margins while locking piers to banks.
  for (const [sx0, sx1] of [[494, 497], [526, 529]]) {
    for (let z = 229; z <= 242; z++) {
      const outer = z === 229 || z === 242;
      // Springing haunches at outer edges of the 4 m arch
      kit.box(sx0, 32, z, sx0, 34, z, outer ? DUST_SANDSTONE : CONCRETE);
      kit.box(sx1, 32, z, sx1, 34, z, outer ? DUST_SANDSTONE : CONCRETE);
      // Arch crown voussoirs
      kit.box(sx0 + 1, 34, z, sx1 - 1, 34, z, outer ? DUST_SANDSTONE : CONCRETE);
      kit.box(sx0, 35, z, sx1, 35, z, outer ? METAL : CONCRETE);
      // Guarantee clean open passage underneath (y 23..31)
      kit.clear(sx0, WATER_Y + 1, z, sx1, 31, z);
    }
  }

  // 4. Full 56 m drivable viaduct deck (x 484..539, z 229..242, deckY = 36)
  // All central span blocks (x 502..521) are `heavy` (span 10): ASPHALT, CONCRETE, METAL.
  for (let x = 484; x <= 539; x++) {
    // Structural steel box-girder soffit at y 35 across full width z 229..242
    kit.box(x, DECK_Y - 1, 229, x, DECK_Y - 1, 242, METAL);
    // Steel fascia girders at y 36 along outer edges z 229 & z 242
    kit.set(x, DECK_Y, 229, METAL);
    kit.set(x, DECK_Y, 242, METAL);
    // Pedestrian armored concrete walkways at z 230..231 & z 240..241 (y 36, flush for cache!)
    kit.box(x, DECK_Y, 230, x, DECK_Y, 231, CONCRETE);
    kit.box(x, DECK_Y, 240, x, DECK_Y, 241, CONCRETE);
    // Central 8 m frost-cracked arctic tarmac highway at z 232..239 (y 36)
    kit.box(x, DECK_Y, 232, x, DECK_Y, 239, ASPHALT);
    // Clear 7 m road & walkway headroom above deck (truss cross-beams sit at y >= 44!)
    kit.clear(x, DECK_Y + 1, 230, x, DECK_Y + 7, 241);
  }

  // Subtle steel haunch brackets right against the twin pier cheeks at y 34 ONLY (leaves y 23..33 100% clear!)
  for (const x of [502, 503, 520, 521]) {
    kit.set(x, 34, 229, METAL);
    kit.set(x, 34, 242, METAL);
  }

  // Guarantee 100% open boat navigation channel (x 502..521, y 23..33, z 229..242)
  kit.clear(502, WATER_Y + 1, 229, 521, 33, 242);
  kit.clear(504, 34, 229, 519, 34, 242);

  // Armored deck-edge parapet rail at y 37 along z 229 & z 242 (open at pier refuge alcoves x 499..500 & 523..524!)
  for (const z of [229, 242]) {
    for (let x = 484; x <= 539; x++) {
      const isAlcoveDoor = (x === 499 || x === 500 || x === 523 || x === 524);
      if (isAlcoveDoor) continue;
      const onSpan = x >= 501 && x <= 522;
      kit.set(x, DECK_Y + 1, z, onSpan ? METAL : CONCRETE);
    }
  }

  // Smooth asphalt approach paving linking road seamlessly onto deck (x 474..483 & x 540..549)
  for (let x = 474; x <= 483; x++) {
    for (let z = 232; z <= 239; z++) kit.set(x, kit.top(x, z), z, ASPHALT);
  }
  for (let x = 540; x <= 549; x++) {
    for (let z = 232; z <= 239; z++) kit.set(x, kit.top(x, z), z, ASPHALT);
  }

  kit.feature('bridge', { id: 'valkyrie-viaduct', x: 512, z: 236, deckY: DECK_Y, x0: 484, x1: 539, z0: 230, z1: 241 });
}

// ----------------------------------------- 2. soaring steel tied-arch & Warren trusses

/**
 * Trace the exact 6-connected voxel cells crossed by the straight line segment
 * from cell centre `(ax+0.5, ay+0.5, z)` to `(bx+0.5, by+0.5, z)` (supercover
 * DDA). Every placed cell lies directly on the lattice-parts member axis, so
 * SupportField stays 100% face-connected (0 pins) AND `writeParts` carves 100%
 * of cells cleanly with 0 stray full-cube beads!
 */
function traceSteelLine(kit, ax, ay, bx, by, z, mat) {
  let x = ax, y = ay;
  kit.set(x, y, z, mat);
  const dx = bx - ax, dy = by - ay;
  const sx = Math.sign(dx), sy = Math.sign(dy);
  const adx = Math.abs(dx), ady = Math.abs(dy);
  if (adx === 0 && ady === 0) return;
  let tMaxX = adx > 0 ? 0.5 / adx : Infinity;
  let tMaxY = ady > 0 ? 0.5 / ady : Infinity;
  const tDeltaX = adx > 0 ? 1 / adx : Infinity;
  const tDeltaY = ady > 0 ? 1 / ady : Infinity;
  while (x !== bx || y !== by) {
    if (Math.abs(tMaxX - tMaxY) < 1e-6) {
      // Exact corner crossing: step y first (vertical link) then x so both cells touch centerline
      y += sy; tMaxY += tDeltaY; kit.set(x, y, z, mat);
      x += sx; tMaxX += tDeltaX; kit.set(x, y, z, mat);
    } else if (tMaxX < tMaxY) {
      x += sx; tMaxX += tDeltaX; kit.set(x, y, z, mat);
    } else {
      y += sy; tMaxY += tDeltaY; kit.set(x, y, z, mat);
    }
  }
}

/**
 * Overhead steel Warren approach & stiffening girder (`x 484..539`, `y 38..44`,
 * uniform 3 m bays with exact 2:1 diagonals), monumental twin pier portal
 * catenary towers (`x 499..501` & `x 522..524`, `y 38..49`), and soaring central
 * steel tied-arch (`x 501..522`, rising to `y 54` at crown `510..513`).
 */
function buildViaductSteelwork(kit) {
  const [zN, zS] = VIADUCT_LAYOUT.trussZs; // 229, 242
  const yBot = 38;
  const yGirder = 44;

  // 1. Approach Warren Trusses (west 484..499, east 524..539 — 5 identical 3 m bays each!)
  for (const side of [VIADUCT_LAYOUT.approachWest, VIADUCT_LAYOUT.approachEast]) {
    const { x0, x1, bays } = side;
    for (const z of [zN, zS]) {
      kit.box(x0, yGirder, z, x1, yGirder, z, METAL);
      for (let i = 0; i < bays.length; i++) {
        const bx = bays[i];
        kit.box(bx, yBot, z, bx, yGirder, z, METAL);
        if (i + 1 < bays.length) {
          const nx = bays[i + 1];
          if (i % 2 === 0) traceSteelLine(kit, bx, yBot, nx, yGirder, z, RUST);
          else traceSteelLine(kit, bx, yGirder, nx, yBot, z, RUST);
        }
      }
    }
    // Overhead portal cross-girders at every bay station (100% grounded on banks/piers!)
    for (const bx of bays) {
      kit.box(bx, yGirder, zN, bx, yGirder, zS, METAL);
    }
    // Roadway bulkhead lamps mounted at y 42 on the middle approach bay (z 230 & 241)
    const lampX = bays[2];
    kit.set(lampX, 42, zN + 1, MC_GLOWSTONE);
    kit.set(lampX, 42, zS - 1, MC_GLOWSTONE);
    kit.recordLight({ x: lampX, y: 42, z: zN + 1, kind: 'bridge-sconce' });
    kit.recordLight({ x: lampX, y: 42, z: zS - 1, kind: 'bridge-sconce' });
  }

  // 2. Twin Monumental Pier Portal Towers (x 499..501 & x 522..524, y 38..49)
  for (const p of VIADUCT_LAYOUT.pierPortals) {
    const midX = (p.x0 + p.x1) >> 1;
    for (const z of [zN, zS]) {
      kit.box(p.x0, p.y0, z, p.x0, p.y1, z, METAL);
      kit.box(p.x1, p.y0, z, p.x1, p.y1, z, METAL);
      kit.box(p.x0, p.y1, z, p.x1, p.y1, z, METAL);
      kit.box(p.x0, 45, z, p.x1, 45, z, METAL);
      // Exact 2:1 X-bracing between pier portal legs (dx=2, dy=4!)
      traceSteelLine(kit, p.x0, 45, p.x1, p.y1, z, RUST);
      traceSteelLine(kit, p.x1, 45, p.x0, p.y1, z, RUST);
      // Finial beacon spire atop pier tower
      kit.box(midX, p.y1 + 1, z, midX, p.y1 + 2, z, METAL);
      kit.set(midX, p.y1 + 3, z, ACCENT);
    }
    // Monumental twin-chord overhead signal catenary gantry spanning z 229..242
    for (const cy of p.crossYs) {
      kit.box(p.x0, cy, zN, p.x0, cy, zS, METAL);
      kit.box(p.x1, cy, zN, p.x1, cy, zS, METAL);
    }
    for (let z = zN + 2; z <= zS - 2; z += 3) {
      kit.box(p.x0, p.crossYs[0], z, p.x0, p.crossYs[1], z, RUST);
      kit.box(p.x1, p.crossYs[0], z, p.x1, p.crossYs[1], z, RUST);
    }
    kit.set(p.x0, 44, 235, MC_GLOWSTONE);
    kit.set(p.x1, 44, 236, MC_GLOWSTONE);
    kit.recordLight({ x: p.x0, y: 44, z: 235, kind: 'portal-lamp' });
    kit.recordLight({ x: p.x1, y: 44, z: 236, kind: 'portal-lamp' });
  }

  // 3. Central Stiffening Warren Girder (y 38..44) + Soaring Tied-Arch (x 501..522, crown y 54)
  const { x0, x1, hangers, crossXs, kneeXs } = VIADUCT_LAYOUT.archSpan;
  for (const z of [zN, zS]) {
    // Horizontal stiffening top chord at y 44 linking pier portals cleanly across central span
    kit.box(x0, yGirder, z, x1, yGirder, z, METAL);
    // Exact 2:1 Warren diagonals in the stiffening girder (rising toward center -> 0 pins!)
    for (const [xa, xb, riseRight] of [[501, 504, true], [504, 507, true], [507, 510, true], [513, 516, false], [516, 519, false], [519, 522, false]]) {
      if (riseRight) traceSteelLine(kit, xa, yBot, xb, yGirder, z, RUST);
      else traceSteelLine(kit, xb, yBot, xa, yGirder, z, RUST);
    }
    // Arched steel top rib built from exact clean rational slopes (2:1, 1:1, 1:3, 0:1)
    for (let i = 1; i < VIADUCT_ARCH_NODES.length; i++) {
      const [ax, ay] = VIADUCT_ARCH_NODES[i - 1];
      const [bx, by] = VIADUCT_ARCH_NODES[i];
      traceSteelLine(kit, ax, ay, bx, by, z, METAL);
    }
    // Vertical steel hangers tying bottom chord (y 38) -> stiffening girder (y 44) -> arch rib
    for (const hx of hangers) {
      kit.box(hx, yBot, z, hx, viaductArchY(hx), z, METAL);
    }
    // Mid-height walkway lamps on pier-adjacent hangers (x 504 & 519)
    kit.set(504, 42, z === zN ? zN + 1 : zS - 1, MC_GLOWSTONE);
    kit.set(519, 42, z === zN ? zN + 1 : zS - 1, MC_GLOWSTONE);
  }

  // Overhead lateral arch wind-bracing beams at x 504 & 519 (dx = 3 from piers -> support = 38 > 0!)
  for (const cx of crossXs) {
    const cy = viaductArchY(cx);
    kit.box(cx, cy, zN, cx, cy, zS, METAL);
  }
  // Haunch cantilever knee-ribs at x 507 & 516
  for (const kx of kneeXs) {
    const ky = viaductArchY(kx);
    kit.box(kx, ky, zN, kx, ky, zN + 2, METAL);
    kit.box(kx, ky, zS - 2, kx, ky, zS, METAL);
  }

  kit.feature('landmark', { id: 'valkyrie-viaduct-arch', kind: 'viaduct', x: 512.5, y: 54, z: 236.5 });
}

// ----------------------------------------- 3. waterfront stairwells & inspection ledges

/**
 * Covered granite stone stairwells descending both gorge faces (`z 244..245`)
 * down to grounded waterfront inspection ledges (`y 24`) directly overlooking
 * the glacial fjord channel and twin pier demolition points.
 */
function buildWaterfrontLedges(kit) {
  // West Waterfront Stairwell (x 485..493 -> y 34 down to y 25) & Quay Ledge (x 493..496, z 243..249, y 24)
  {
    const ledgeY = 24;
    for (let z = 243; z <= 249; z++) {
      for (let x = 493; x <= 496; x++) {
        const floor = Math.min(kit.bed(x, z), 15);
        kit.box(x, floor, z, x, ledgeY - 1, z, x === 496 ? COBBLE_WALL : CONCRETE);
        kit.set(x, ledgeY, z, x === 496 ? DUST_SANDSTONE : CONCRETE);
        kit.clear(x, ledgeY + 1, z, x, ledgeY + 6, z);
      }
    }
    // Steel guardrail on outer water edge (x 496) + mooring bollards + bulkhead lamp
    kit.box(496, ledgeY + 1, 244, 496, ledgeY + 1, 248, RUST);
    mooringBollard(kit, 496, 243, ledgeY);
    mooringBollard(kit, 496, 249, ledgeY);
    kit.set(493, ledgeY + 3, 247, MC_GLOWSTONE);
    kit.recordLight({ x: 493, y: ledgeY + 3, z: 247, kind: 'waterfront-sconce' });

    // Concrete steps descending east from x 485 (y 33) down to x 493 (y 25) along z 244..245
    // Uses CONCRETE treads (not NATURAL_IN_GROUND) so flight() shapes every tread with 0 refusals!
    for (let i = 0; i < 9; i++) {
      const sx = 485 + i;
      const sy = 33 - i; // 33 down to 25 (step 0 drops 1 m from y 34 courtyard; step 8 sits 1 m above y 24 ledge)
      kit.box(sx, 18, 244, sx, sy, 245, CONCRETE);
      kit.clear(sx, sy + 1, 244, sx, Math.max(sy + 4, 38), 245);
      // Retaining wall along south cheek (z 246)
      kit.box(sx, sy, 246, sx, Math.max(sy + 1, 34), 246, COBBLE_WALL);
    }
    kit.feature('stairs', { ...VIADUCT_LAYOUT.westWaterfrontStairs });
  }

  // East Waterfront Stairwell (x 538..530 -> y 34 down to y 25) & Quay Ledge (x 527..530, z 243..249, y 24)
  {
    const ledgeY = 24;
    for (let z = 243; z <= 249; z++) {
      for (let x = 527; x <= 530; x++) {
        const floor = Math.min(kit.bed(x, z), 15);
        kit.box(x, floor, z, x, ledgeY - 1, z, x === 527 ? COBBLE_WALL : CONCRETE);
        kit.set(x, ledgeY, z, x === 527 ? DUST_SANDSTONE : CONCRETE);
        kit.clear(x, ledgeY + 1, z, x, ledgeY + 6, z);
      }
    }
    kit.box(527, ledgeY + 1, 244, 527, ledgeY + 1, 248, RUST);
    mooringBollard(kit, 527, 243, ledgeY);
    mooringBollard(kit, 527, 249, ledgeY);
    kit.set(530, ledgeY + 3, 247, MC_GLOWSTONE);
    kit.recordLight({ x: 530, y: ledgeY + 3, z: 247, kind: 'waterfront-sconce' });

    // Concrete steps descending west from x 538 (y 33) down to x 530 (y 25) along z 244..245
    for (let i = 0; i < 9; i++) {
      const sx = 538 - i;
      const sy = 33 - i;
      kit.box(sx, 18, 244, sx, sy, 245, CONCRETE);
      kit.clear(sx, sy + 1, 244, sx, Math.max(sy + 4, 38), 245);
      kit.box(sx, sy, 246, sx, Math.max(sy + 1, 34), 246, COBBLE_WALL);
    }
    kit.feature('stairs', { ...VIADUCT_LAYOUT.eastWaterfrontStairs });
  }
}

// ----------------------------------------- 4. approach armored concrete snow-shed galleries

/**
 * Heavy Alpine reinforced-concrete avalanche snow-shed gallery arching over the
 * approach road (`z 232..239`). Solid concrete blast/avalanche wall along the
 * north edge (`z 230`), open concrete-and-granite arched colonnade piers along
 * the south edge (`z 241`), sloped snow-laden roof at `y 41..42` keeping a full
 * 7 m of open road clearance for tanks/trucks, and recessed ceiling tunnel lamps.
 */
function buildSnowShedGallery(kit, { id, x0, x1, z0, z1, floorY, roofY }) {
  // North avalanche wall (z0 = 230) solidly grounded along full run
  for (let x = x0; x <= x1; x++) {
    const g = Math.min(kit.top(x, z0), floorY);
    kit.box(x, g, z0, x, roofY, z0, CONCRETE);
    if ((x - x0) % 4 === 0 || x === x1) {
      kit.box(x, g, z0, x, roofY, z0, DUST_SANDSTONE); // dressed granite buttress pilaster
    }
  }
  // South colonnade arcade piers (z1 = 241) every 4 m with overhead concrete lintel beam
  for (let x = x0; x <= x1; x++) {
    const isPier = (x - x0) % 4 === 0 || x === x1;
    const g = Math.min(kit.top(x, z1), floorY);
    if (isPier) {
      kit.box(x, g, z1, x, roofY - 1, z1, DUST_SANDSTONE);
      kit.box(x, g, z1, x, g + 1, z1, COBBLE_WALL);
    } else {
      // Low armored sill wall (1 m high) creating infantry firing gallery bays overlooking south fjord!
      kit.box(x, g, z1, x, floorY + 1, z1, CONCRETE);
      kit.clear(x, floorY + 2, z1, x, roofY - 2, z1);
    }
    // Continuous upper fascia girder linking the south colonnade piers
    kit.box(x, roofY - 1, z1, x, roofY, z1, CONCRETE);
  }
  // Sloped heavy concrete gallery roof spanning z0..z1 (12 m total -> 6 m from north wall + 6 m from south beam <= span 10!)
  // Steps cleanly from y = roofY (z0..z0+5) down to y = roofY - 1 (z0+6..z1) for realistic snow shedding!
  kit.box(x0, roofY, z0, x1, roofY, z0 + 5, CONCRETE);
  kit.box(x0, roofY - 1, z0 + 6, x1, roofY - 1, z1, CONCRETE);
  // Roof parapet & wind-blown snowdrift blanket on top of gallery
  kit.box(x0, roofY + 1, z0, x1, roofY + 1, z0, CONCRETE);
  kit.box(x0 + 1, roofY + 1, z0 + 1, x1 - 1, roofY + 1, z0 + 5, SAND);
  kit.box(x0 + 1, roofY, z0 + 6, x1 - 1, roofY, z1 - 1, BB_SAND);

  // Guarantee >= 6 m open road clearance inside gallery (`z 231..240`, `y floorY+1..roofY-2`)
  for (let x = x0; x <= x1; x++) {
    for (let z = z0 + 1; z <= z1 - 1; z++) {
      const roadY = kit.top(x, z);
      kit.clear(x, roadY + 1, z, x, roofY - 2, z);
    }
  }

  // Recessed warm overhead gallery lamps every 6 m (centered at z 235)
  const lamps = [];
  for (let lx = x0 + 3; lx <= x1 - 2; lx += 6) {
    const ly = roofY - 1;
    kit.set(lx, ly + 1, 235, CONCRETE); // cap backing
    kit.set(lx, ly, 235, MC_GLOWSTONE);
    lamps.push({ x: lx, y: ly, z: 235, mount: 'ceiling' });
    kit.recordLight({ x: lx, y: ly, z: 235, kind: 'gallery-lamp' });
  }

  // Hazard markers flanking the gallery portals
  for (const px of [x0, x1]) {
    kit.set(px, floorY + 2, z0, ACCENT);
    kit.set(px, floorY + 2, z1, ACCENT);
  }

  kit.feature('snowshed', { id, x0, x1, z0, z1, floorY, roofY, lamps });
}

// ----------------------------------------- 5. twin gatehouses, signal houses & bunkers

function buildBankBuildings(kit) {
  // 1. WEST GATEHOUSE SIGNAL TOWER (landmark `valkyrie-gatehouse-west` at 476.5, 248.5, top y 56!)
  const wg = VIADUCT_LAYOUT.westGatehouse;
  const westTower = nordicBuilding(kit, wg.minX, wg.minZ, wg.maxX, wg.maxZ, {
    id: wg.id,
    flag: 'C',
    floors: 3,
    storeyH: 4,
    axis: 'x',
    doors: ['n', 'w', 'e'],
    wall: DUST_SANDSTONE,
    plinth: COBBLE_WALL,
    quoin: CONCRETE,
    floorMat: CONCRETE,
    roofMat: ROOF, // Norwegian dark slate shingles
    gableMat: DUST_SANDSTONE,
    trimMat: TIMBER,
    roofStyle: 'gable',
    pitchOverhang: 1,
    skylights: true,
    lights: true,
    partitions: true,
    stairs: false, // custom alternating-corner flights below for 100% full headroom across all 3 storeys!
    windows: true,
    windowH: 2,
    hard: true,
    floorY: wg.floorY,
    snowDrifts: true,
    interior: 'empty',
  });
  // Alternating-corner 3-storey stairs inside West Gatehouse (full 3 m headroom on every step!)
  // Flight 1 (Floor 1 y=34 -> Floor 2 y=38): SW corner (x 471..473, z 251..252, rise +x)
  kit.clear(wg.minX + 1, wg.floorY + 4, wg.maxZ - 2, wg.minX + 4, wg.floorY + 7, wg.maxZ - 1);
  for (let s = 0; s < 3; s++) {
    kit.box(wg.minX + 1 + s, wg.floorY + 1, wg.maxZ - 2, wg.minX + 1 + s, wg.floorY + 1 + s, wg.maxZ - 1, CONCRETE);
  }
  westTower.stairs.push({
    x0: wg.minX + 1, y0: wg.floorY + 1, z0: wg.maxZ - 2,
    x1: wg.minX + 3, y1: wg.floorY + 3, z1: wg.maxZ - 1,
    rise: '+x', material: CONCRETE,
  });
  // Flight 2 (Floor 2 y=38 -> Floor 3 y=42): NW corner (x 471..473, z 244..245, rise +x)
  kit.clear(wg.minX + 1, wg.floorY + 8, wg.minZ + 1, wg.minX + 4, wg.floorY + 11, wg.minZ + 2);
  for (let s = 0; s < 3; s++) {
    kit.box(wg.minX + 1 + s, wg.floorY + 5, wg.minZ + 1, wg.minX + 1 + s, wg.floorY + 5 + s, wg.minZ + 2, CONCRETE);
  }
  westTower.stairs.push({
    x0: wg.minX + 1, y0: wg.floorY + 5, z0: wg.minZ + 1,
    x1: wg.minX + 3, y1: wg.floorY + 7, z1: wg.minZ + 2,
    rise: '+x', material: CONCRETE,
  });
  // Furnish 3rd-floor Signal Control Room (`y = 42`, east of NW stairwell) & lower floors
  furnishConsole(kit, wg.minX + 6, wg.floorY + 8, wg.minZ + 1, { alongX: true, length: 5, lit: true });
  furnishTable(kit, wg.minX + 7, wg.floorY + 4, wg.maxZ - 3, { w: 3, d: 2 });
  furnishCrateShelf(kit, wg.minX + 8, wg.floorY, wg.maxZ - 2, { alongX: true, length: 3 });

  // Steel signal semaphore & antenna mast atop West Gatehouse ridge (reaches exact y 56!)
  // Hidden attic post (y 47..52) feeds full structural support straight up through the y=53 ROOF ridge
  // without breaking roofPitch/roofSkins continuity, while the y=55 crossarm clears the ridge by 2 m!
  const cx = 476, cz = 248;
  kit.box(cx, wg.eave + 1, cz, cx, westTower.ridge - 1, cz, METAL);
  kit.box(cx, westTower.ridge + 1, cz, cx, 55, cz, METAL);
  kit.box(cx - 2, 55, cz, cx - 1, 55, cz, RUST);
  kit.box(cx + 1, 55, cz, cx + 2, 55, cz, RUST);
  kit.set(cx, 56, cz, ACCENT);
  kit.feature('landmark', { id: 'valkyrie-gatehouse-west', kind: 'tower', x: 476.5, y: 56, z: 248.5 });

  // 2. WEST SOUTH MAINTENANCE LODGE (Nordic chalk-white plaster + patinated copper gable roof!)
  const wl = VIADUCT_LAYOUT.westLodge;
  nordicBuilding(kit, wl.minX, wl.minZ, wl.maxX, wl.maxZ, {
    id: wl.id,
    flag: 'C',
    floors: 2,
    storeyH: 4,
    axis: 'x',
    doors: ['n', 'e'],
    wall: WHITE_PLASTER,
    plinth: COBBLE_WALL,
    quoin: DUST_SANDSTONE,
    floorMat: PLANK,
    roofMat: TERRACOTTA_ROOF, // patinated arctic copper/zinc!
    gableMat: WHITE_PLASTER,
    trimMat: TIMBER,
    roofStyle: 'gable',
    pitchOverhang: 1,
    skylights: false,
    lights: true,
    partitions: false,
    stairs: true,
    stairCorner: 'sw',
    windows: true,
    windowH: 2,
    floorY: wl.floorY,
    snowDrifts: true,
    interior: 'workshop',
  });

  // 3. WEST NORTH ABUTMENT BUNKER (commanding fire over fjord narrows & deck)
  const wbn = VIADUCT_LAYOUT.westBunkerNorth;
  concreteBunker(kit, wbn.minX, wbn.minZ, wbn.maxX, wbn.maxZ, {
    id: wbn.id,
    flag: 'C',
    slits: ['e', 's'],
    door: 'n',
    height: 4,
    parapet: true,
    snowCap: true,
    lights: true,
    floorY: wbn.floorY,
    hard: true,
  });

  // 4. EAST GATEHOUSE FORTIFIED BUNKER + UPPER SIGNAL BLOCKHOUSE
  const egb = VIADUCT_LAYOUT.eastGatehouseBunker;
  concreteBunker(kit, egb.minX, egb.minZ, egb.maxX, egb.maxZ, {
    id: egb.id,
    flag: 'C',
    slits: ['w', 'n'],
    door: 's',
    height: 4,
    parapet: false, // upper signal blockhouse sits directly on roofY = 38!
    snowCap: false,
    lights: true,
    floorY: egb.floorY,
    hard: true,
  });
  // Upper East Overwatch Signal Blockhouse perched atop the casemate (`floorY = 38`)
  const esh = VIADUCT_LAYOUT.eastSignalHouse;
  const eastSignal = nordicBuilding(kit, esh.minX, esh.minZ, esh.maxX, esh.maxZ, {
    id: esh.id,
    flag: 'C',
    floors: 1,
    storeyH: 5,
    axis: 'x',
    doors: ['e'],
    wall: DUST_SANDSTONE,
    plinth: CONCRETE,
    quoin: CONCRETE,
    floorMat: CONCRETE,
    roofMat: TERRACOTTA_ROOF, // patinated arctic copper roof
    gableMat: DUST_SANDSTONE,
    trimMat: TIMBER,
    roofStyle: 'gable',
    pitchOverhang: 1,
    skylights: true,
    lights: true,
    partitions: false,
    stairs: false,
    windows: true,
    windowH: 2,
    hard: true,
    floorY: esh.floorY,
    snowDrifts: false,
    interior: 'office',
  });
  furnishConsole(kit, esh.minX + 2, esh.floorY, esh.minZ + 1, { alongX: true, length: 4, lit: true });
  // Exterior concrete stairwell climbing up east side (x 547..548, z 246..249 -> y 35..38) onto east door landing (z 250..251, y 38!)
  for (let s = 0; s < 4; s++) {
    const sz = 246 + s;
    const sy = 35 + s;
    kit.box(547, 34, sz, 548, sy, sz, CONCRETE);
    kit.clear(547, sy + 1, sz, 548, sy + 4, sz);
  }
  // Flush concrete landing balcony directly outside the east doorway (z 250..251, y 38)
  kit.box(547, 34, 250, 548, 38, 251, CONCRETE);
  kit.clear(547, 39, 250, 548, 42, 251);
  kit.feature('stairs', { ...VIADUCT_LAYOUT.eastOverwatchStairs });
  // Small signal aerial on East Blockhouse ridge
  kit.box(541, eastSignal.ridge + 1, 251, 541, eastSignal.ridge + 3, 251, METAL);
  kit.set(541, eastSignal.ridge + 4, 251, ACCENT);

  // 5. EAST SOUTH NORDIC CREW LODGE (classic Falu-red painted timber + dark slate roof!)
  const el = VIADUCT_LAYOUT.eastLodge;
  nordicBuilding(kit, el.minX, el.minZ, el.maxX, el.maxZ, {
    id: el.id,
    flag: 'C',
    floors: 2,
    storeyH: 4,
    axis: 'x',
    doors: ['n', 'w'],
    wall: DUST_WOOD, // Falu-red Nordic timber!
    plinth: COBBLE_WALL,
    quoin: DUST_SANDSTONE,
    floorMat: PLANK,
    roofMat: ROOF, // Norwegian dark slate shingles
    gableMat: DUST_WOOD,
    trimMat: TIMBER,
    roofStyle: 'gable',
    pitchOverhang: 1,
    skylights: false,
    lights: true,
    partitions: false,
    stairs: true,
    stairCorner: 'se',
    windows: true,
    windowH: 2,
    floorY: el.floorY,
    snowDrifts: true,
    interior: 'quarters',
  });

  // 6. EAST NORTH ABUTMENT BUNKER
  const ebn = VIADUCT_LAYOUT.eastBunkerNorth;
  concreteBunker(kit, ebn.minX, ebn.minZ, ebn.maxX, ebn.maxZ, {
    id: ebn.id,
    flag: 'C',
    slits: ['w', 's'],
    door: 'n',
    height: 4,
    parapet: true,
    snowCap: true,
    lights: true,
    floorY: ebn.floorY,
    hard: true,
  });
}

// ----------------------------------------- 5b. dressed-granite gorge embankments

/** Known LARGE_MAP_LIGHTS.fjord coordinates inside SITE_BOXES.viaduct (kept 100% clear). */
const VIADUCT_LIGHTS = Object.freeze([
  [462, 222], [466, 248], [562, 222], [568, 257],
  [482, 218], [483, 254], [540, 210], [544, 257],
  [446, 224], [445, 245], [578, 224], [576, 242],
  [477, 227], [546, 244],
]);

function nearLight(x, z, r = 2) {
  for (const [lx, lz] of VIADUCT_LIGHTS) {
    if (Math.abs(x - lx) <= r && Math.abs(z - lz) <= r) return true;
  }
  return false;
}

/**
 * Dress the steep south & north fjord gorge embankments (`z 212..224` & `250..270`)
 * in stepped Nordic granite ashlar (`DUST_SANDSTONE`) with wet `COBBLE_WALL`
 * footings, `CONCRETE` horizontal lift courses, projecting chamfered buttress
 * piers every 5 m, low granite coping parapets, and feathered snowdrifts —
 * replacing raw exposed brown dirt/cliff stripes while staying far outside the
 * `x 502..521` central boat navigation channel.
 */
function buildGorgeEmbankments(kit) {
  const buttresses = [];
  const parapets = [];
  const liftCourses = [];

  for (const side of ['west', 'east']) {
    const isEast = side === 'east';
    const waterDir = isEast ? -1 : 1; // step toward the fjord channel
    const face = isEast ? '-x' : '+x';

    for (const [zStart, zEnd, addParapet] of [[250, 270, true], [212, 224, false]]) {
      for (let z = zStart; z <= zEnd; z++) {
        // Locate exact dry cliff rim bordering the fjord water
        let rimX = -1;
        if (isEast) {
          for (let x = 526; x <= 554; x++) {
            if (!kit.isWater(x, z)) { rimX = x; break; }
          }
        } else {
          for (let x = 498; x >= 472; x--) {
            if (!kit.isWater(x, z)) { rimX = x; break; }
          }
        }
        if (rimX < 0) continue;
        const topY = kit.top(rimX, z);
        if (topY < 30) continue;
        if (nearLight(rimX, z, 1)) continue;
        // Keep strictly clear of buildings & waterfront stairwells
        if (z <= 255 && ((isEast && rimX >= 535) || (!isEast && rimX <= 483))) continue;

        // 1. Dressed Nordic granite retaining wall replacing raw exposed DIRT/STONE cliff face
        for (let y = 19; y <= topY - 1; y++) {
          let m;
          if (y <= WATER_Y + 2) m = COBBLE_WALL;
          else if (y === 28 || y === 31) m = CONCRETE;
          else m = DUST_SANDSTONE;
          kit.set(rimX, y, z, m);
          if (y === 28 || y === 31) liftCourses.push({ x: rimX, y, z, face });
        }
        // Dressed coping kerb flush at ground level (only where not overwriting concrete bunker foundation)
        if (kit.get(rimX, topY, z) !== CONCRETE && kit.get(rimX, topY, z) !== ASPHALT) {
          kit.set(rimX, topY, z, DUST_SANDSTONE);
        }

        // 2. Projecting stepped granite buttress pier every 5 m (far outside boat channel x 502..521!)
        const bx = rimX + waterDir;
        const safeBoatMargin = isEast ? bx >= 527 : bx <= 496;
        if (addParapet && safeBoatMargin && (z - 252) % 5 === 0 && z <= 267) {
          const bTop = topY - 1;
          for (let y = 18; y <= bTop; y++) {
            const m = y <= WATER_Y + 2 ? COBBLE_WALL : (y === 28 || y === 31) ? CONCRETE : DUST_SANDSTONE;
            kit.set(bx, y, z, m);
          }
          // Stepped buttress cap one course below parapet (shaped into sloped granite cap!)
          kit.set(bx, topY, z, CONCRETE);
          buttresses.push({ x: bx, y: topY, z, face });
        }

        // 3. Low granite embankment parapet (y = topY + 1) along south vista rim (z 250..265)
        if (addParapet && z <= 265 && !nearLight(rimX, z, 2) && kit.get(rimX, topY + 1, z) === AIR) {
          // Leave clean 1 m embrasure gaps every 6 m for sightlines over the fjord
          if ((z - 250) % 6 !== 5) {
            kit.set(rimX, topY + 1, z, CONCRETE);
            parapets.push({ x: rimX, y: topY + 1, z, face });
          }
        }

        // 4. Organic feathered snowdrifts banking gently behind the south parapet (never over lights/buildings/spawns!)
        if (addParapet && z >= 257 && z <= 268) {
          const sx1 = rimX - waterDir;
          const sx2 = rimX - waterDir * 2;
          if (!nearLight(sx1, z, 2) && !kit.isRoad(sx1, z, 1) && kit.get(sx1, topY + 1, z) === AIR) {
            // Skip spawns on west side (481..483, 267..269) and east side
            const nearWestSpawn = !isEast && sx1 <= 484 && z >= 255;
            if (!nearWestSpawn) {
              kit.set(sx1, topY + 1, z, (z & 1) ? SAND : BB_SAND);
              if (!nearLight(sx2, z, 2) && (z % 3 !== 0) && kit.get(sx2, topY + 1, z) === AIR) {
                kit.set(sx2, topY + 1, z, BB_SAND);
              }
            }
          }
        }
      }
    }
  }

  kit.feature('embankment', { buttresses, parapets, liftCourses });
}

// ----------------------------------------- 6. defenses, vehicle pads, wrecks & alpine perimeter

function buildDefensesAndProps(kit) {
  const rng = seededRandom(0x56414c4b); // 'VALK'

  // 1. Clean flat paved concrete motor-pool aprons for both `flag-C-jeep_at` pads
  // West pad: (472.5, 220.5) -> reserved 469..476, 217..224
  kit.foundation(468, 216, 477, 225, SHOULDER_Y, CONCRETE, CONCRETE, 6);
  kit.paintRect(469, 217, 476, 224, ASPHALT);
  kit.set(468, SHOULDER_Y + 1, 216, ACCENT);
  kit.set(477, SHOULDER_Y + 1, 216, ACCENT);
  kit.reserve(469, 217, 476, 224, 5, 'flag-C-jeep_at');

  // East alt pad: (551.5, 220.5) -> reserved 548..555, 217..224
  kit.foundation(547, 216, 556, 225, SHOULDER_Y, CONCRETE, CONCRETE, 6);
  kit.paintRect(548, 217, 555, 224, ASPHALT);
  kit.set(547, SHOULDER_Y + 1, 216, ACCENT);
  kit.set(556, SHOULDER_Y + 1, 216, ACCENT);
  kit.reserve(548, 217, 555, 224, 5, 'flag-C-jeep_at alt');

  // 2. North Bastion AA Emplacement (west flank ridge overlooking the glacial fjord!)
  aaEmplacement(kit, 459, 207, { floorY: SHOULDER_Y, snowCap: true });
  // Ensure 6-connected (face-sharing) AA gun barrel so SupportField records 0 pins
  kit.orthoLine(459, SHOULDER_Y + 3, 207, 462, SHOULDER_Y + 5, 205, RUST);
  stoneWall(kit, [[452, 214], [452, 202], [464, 202]], { height: 2, snowCap: true });

  // 3. East North Bastion Fortified Supply Yard & Sandbagged MG Alcove
  shippingContainer(kit, 565, 209, { alongX: true, length: 8, colour: TEAL_SIDING, openEnds: true, stack: 1, snowTop: true });
  fuelTankHoriz(kit, 565, 216, { alongX: true, length: 7, r: 1.5, mat: PALE });
  sandbagNest(kit, 560, 202, { facing: '-x', snowCap: false });

  // 4. Bridgehead Sandbagged Machine-Gun Alcoves (clear of all roads, spawns & pads!)
  sandbagNest(kit, 463, 223, { facing: '+x', snowCap: true });
  sandbagNest(kit, 488, 254, { facing: '+x', snowCap: true });
  sandbagNest(kit, 535, 211, { facing: '-x', snowCap: true });
  sandbagNest(kit, 552, 260, { facing: '-x', snowCap: true });

  // 5. Smoking Wrecked Military Supply Truck (west approach south shoulder — smoke plume!)
  wreckTruck(kit, 448, 242, { alongX: true, smoking: true, id: 'viaduct-wreck-truck-west' });

  // 6. Parked Arctic Snowplow Utility Truck (east approach south courtyard)
  arcticTruck(kit, 574, 244, { alongX: true, snowplow: true, colour: YELLOW_SIDING });

  // 7. Roadside Armored Barricades, 6-Connected Steel Hedgehogs & Supply Crates (strictly off roads!)
  const groundedHedgehog = (hx, hz, acrossX) => {
    const g = kit.top(hx, hz);
    const [ux, uz] = acrossX ? [1, 0] : [0, 1];
    kit.box(hx, g + 1, hz, hx, g + 2, hz, METAL);
    for (const k of [-1, 1]) {
      kit.box(hx + ux * k, g + 1, hz + uz * k, hx + ux * k, g + 2, hz + uz * k, RUST);
      kit.set(hx + ux * k, g + 3, hz + uz * k, RUST);
      kit.set(hx + uz * k, g + 1, hz + ux * k, RUST);
    }
    kit.feature('cover', { cover: 'hedgehog', x: hx, z: hz, height: 3 });
  };
  // West approach shoulders
  concreteBarrier(kit, 444, 226, { alongX: true, length: 4, height: 2 });
  concreteBarrier(kit, 452, 242, { alongX: true, length: 4, height: 2 });
  groundedHedgehog(449, 225, true);
  groundedHedgehog(453, 227, false);
  groundedHedgehog(468, 243, true);
  supplyCrates(kit, 466, 250, { w: 2, d: 2, h: 2, tarp: true });
  supplyCrates(kit, 484, 248, { w: 2, d: 2, h: 2, tarp: false });

  // East approach shoulders
  concreteBarrier(kit, 574, 225, { alongX: true, length: 4, height: 2 });
  concreteBarrier(kit, 572, 239, { alongX: true, length: 4, height: 2 });
  groundedHedgehog(569, 224, true);
  groundedHedgehog(576, 238, false);
  groundedHedgehog(553, 249, true);
  supplyCrates(kit, 549, 253, { w: 2, d: 2, h: 2, tarp: true });
  supplyCrates(kit, 569, 251, { w: 2, d: 2, h: 2, tarp: false });

  // Approach sandbag & stone flanking walls
  sandbagLine(kit, [[476, 228], [483, 228]], { height: 2, snowCap: true });
  sandbagLine(kit, [[531, 228], [539, 228]], { height: 2, snowCap: true });
  stoneWall(kit, [[446, 252], [452, 258], [462, 260]], { height: 2, gapEvery: 8, gapWidth: 2, snowCap: true });
  stoneWall(kit, [[571, 252], [571, 261], [561, 263]], { height: 2, gapEvery: 8, gapWidth: 2, snowCap: true });

  // Windward snowdrifts along concrete galleries & bunkers
  snowDrift(kit, 456, 228, 473, 229, { height: 2, wallEdge: '+z' });
  snowDrift(kit, 555, 228, 568, 229, { height: 2, wallEdge: '+z' });

  // 8. Alpine Perimeter Dressing inside SITE_BOXES.viaduct (granite boulders & boreal pines)
  // Carefully placed well clear of roads, spawns, pads, buildings, and fjord water!
  const boulders = [
    [440, 212], [444, 198], [462, 190], [442, 262], [456, 274],
    [580, 206], [576, 192], [556, 190], [582, 262], [568, 274],
  ];
  for (const [bx, bz] of boulders) {
    if (bx >= BOX.minX + 3 && bx <= BOX.maxX - 3 && bz >= BOX.minZ + 3 && bz <= BOX.maxZ - 3) {
      graniteBoulder(kit, bx, bz, rng, { radius: 1.8, snow: true });
    }
  }

  // Keep conifer height <= 13 (crown half = 2 -> Manhattan radius 4 <= foliage span 4 -> 0 pins!)
  const pines = [
    [438, 178, 12], [448, 184, 13], [460, 176, 12], [440, 204, 11],
    [438, 254, 13], [446, 268, 12], [458, 282, 13], [442, 290, 12],
    [584, 178, 13], [572, 182, 13], [562, 174, 12], [582, 198, 11],
    [584, 256, 13], [576, 270, 13], [562, 284, 13], [582, 294, 12],
  ];
  for (const [px, pz, h] of pines) {
    if (px >= BOX.minX + 4 && px <= BOX.maxX - 4 && pz >= BOX.minZ + 4 && pz <= BOX.maxZ - 4) {
      nordicPine(kit, px, pz, h, rng, { snowCap: true });
    }
  }
}

// ------------------------------------------------------------ site entry

export function buildViaduct(kit) {
  buildViaductDeckAndPiers(kit);
  buildViaductSteelwork(kit);
  buildWaterfrontLedges(kit);
  buildSnowShedGallery(kit, VIADUCT_LAYOUT.westSnowShed);
  buildSnowShedGallery(kit, VIADUCT_LAYOUT.eastSnowShed);
  buildBankBuildings(kit);
  buildGorgeEmbankments(kit);
  buildDefensesAndProps(kit);
}
