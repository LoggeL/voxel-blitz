// Flag G: Borealis Foundry (730, 774, targetY = 34, SITE_BOXES.foundry = 650..810 x 696..854).
// Heavy Arctic ore-smelting complex & rail logistics yard:
//   - Monumental Blast Furnace Hall (41 x 23 m) with pitched corrugated roof + raised
//     ROOFLIGHT monitor skylight spine, twin glowing MOLTEN blast furnaces, floor-level
//     molten slag channels & casting crucible, elevated steel catwalks + stairs, and
//     overhead travelling bridge crane truss;
//   - Twin Towering Soot-Brick Smokestacks aligned 1:1 with layout.js chimney landmarks
//     (west 710.5, 754.5 rim y=72.0; east 748.5, 754.5 rim y=68.0) linked by horizontal
//     exhaust flues & a high steel truss bridge soaring 10 m over the krag-g road;
//   - East Crucible & Boiler Annex (2-storey enterable brick/corrugated turbine house)
//     linked by an elevated steel pipe bridge over krag-g road;
//   - Exterior Ore-Yard Battery of 4 Smooth-Meshed Cylindrical Ore/Fuel Silos + elevated
//     silo-top catwalk + 47 m overhead ore-conveyor truss spanning 9 m over e-g road;
//   - Rail-Yard Portal Bridge Gantry + South Slewing Portal Crane + concrete ore bins;
//   - Twin Ground-Level Rail Sidings (102 m level bed) with 4 detailed parked Arctic
//     wagons (enterable Falu-red & naval-blue boxcars, ore hopper, timber/pipe flatcar)
//     and a 31 m Covered Freight Loading Platform;
//   - Enterable 2-Storey Worker Dispatch & Locker Hall (brick/plaster + Norwegian slate
//     gable roof, dormers, interior stairs, hearth, control consoles, warm lamps);
//   - Electrical substation, horizontal fuel tanks, SW watch bunker, smoking wrecked
//     supply truck (ConquestAmbience smoke anchor), snowplow truck, containers & snowdrifts.
//
// Generator code: import block IDs ONLY from `../blocks.js`.

import {
  AIR, ACCENT, BARRICADE, BB_SAND, BRICK, BUS_YELLOW, COBBLE_WALL, CONCRETE, CORRUGATED_STEEL,
  DUST_CRATE, DUST_PLASTER, DUST_ROCK, DUST_SANDSTONE, DUST_WOOD, GLASS, GRAVEL, MC_GLOWSTONE,
  METAL, MOLTEN, PALE, PLANK, ROOF, ROOFLIGHT, RUST, SAND, SCORCHED_EARTH, SOOT_BRICK,
  STONE, TEAL_SIDING, TIMBER, TRUCK_RED, WHITE_PLASTER, YELLOW_SIDING,
} from '../blocks.js';
import { SITE_BOXES } from '../fjord-terrain.js';
import {
  FJORD_PALETTE, concreteBunker, nordicBuilding, seededRandom, snowDrift, trussScaffold,
} from './kit.js';
import {
  arcticTruck, concreteBarrier, cranePortal, fuelTankHoriz, furnishBunk,
  furnishConsole, furnishCrateShelf, furnishFurnaceHearth, furnishTable, furnishWorkbench,
  graniteBoulder, groundWall, nordicPine, sandbagLine, sandbagNest, shippingContainer,
  supplyCrates, timberStack, transformerRack, wreckTruck,
} from './props.js';

const BOX = SITE_BOXES.foundry; // { minX: 650, maxX: 810, minZ: 696, maxZ: 854, targetY: 34 }

/**
 * Authoritative geometric layout of Borealis Foundry shared by:
 *   - `shared/world/fjord-sites/foundry.js` (coarse voxels)
 *   - `shared/world/fjord-sites/shapes/foundry.js` (0.25 m shapes + lattice-parts twin)
 *   - `public/js/engine/mesh-pieces/sites/fjord-foundry.js` (smooth roofs, revolve, lattice)
 */
export const FOUNDRY_LAYOUT = Object.freeze({
  box: BOX,
  groundY: 34,
  flag: Object.freeze({ x: 730, z: 774 }),
  jeep: Object.freeze({ x: 744.5, z: 792.5, minX: 741, maxX: 748, minZ: 789, maxZ: 796 }),

  // Main Blast Furnace Hall (37 x 21 m, completely flat y = 34, 0 roads, 0 spawns)
  hall: Object.freeze({
    id: 'borealis-smelter-hall',
    minX: 690, maxX: 726, minZ: 725, maxZ: 745,
    floorY: 34, eave: 46, roofTopY: 52, monitorTopY: 55,
    catwalkY: 40, craneRailY: 45, craneY0: 46, craneY1: 49,
    pilasterXs: Object.freeze([694, 699, 704, 712, 717, 722]),
    colXs: Object.freeze([697, 704, 712, 719]),
    naveZ0: 731, naveZ1: 739,
    furnaces: Object.freeze([
      Object.freeze({ x0: 694, x1: 700, z0: 727, z1: 730, mouthX0: 696, mouthX1: 698 }),
      Object.freeze({ x0: 716, x1: 722, z0: 727, z1: 730, mouthX0: 718, mouthX1: 720 }),
    ]),
    crucible: Object.freeze({ cx: 708, cz: 735 }),
  }),

  // Twin Towering Smokestacks (1:1 aligned with layout.js chimney landmarks!)
  // Top solid rim voxel = targetY - 1 so top face = targetY (findChimneyTops returns y + 1 = targetY)
  // and ConquestAmbience plume spawns at targetY + 0.8 right above the hollow soot mouth.
  // Lower/mid stages use outer-only revolve (thickness 0) + hollow top 3 m throat (thickness 0.5)
  // so planes/helicopters see a deep dark flue while saving ~3,600 unseen interior triangles!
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

  // Horizontal overhead exhaust truss bridge connecting West & East Smokestacks (10 m over krag-g road)
  // Exact 10 x 3 = 30 m Warren span (713..743) + short steel flanges at 744..745 for 0 stub bays!
  flueBridge: Object.freeze({
    minX: 713, maxX: 743, flangeMaxX: 745, minZ: 753, maxZ: 755, y0: 44, y1: 47,
    piers: Object.freeze([728, 742]),
    westDuct: Object.freeze({ x0: 709, x1: 711, z0: 746, z1: 751, y0: 42, y1: 44 }),
    eastDuct: Object.freeze({ x0: 748, x1: 750, z0: 743, z1: 751, y0: 42, y1: 44, pierZ: 747 }),
  }),

  // East Crucible & Boiler Annex (2-storey brick & corrugated turbine house)
  annex: Object.freeze({
    id: 'borealis-boiler-annex',
    minX: 749, maxX: 765, minZ: 726, maxZ: 742,
    floorY: 36, floors: 2, storeyH: 4, eave: 44,
  }),

  // High overhead pipe & walkway truss linking Blast Furnace Hall to East Boiler Annex over krag-g road
  // Exact 6 x 3 = 18 m Warren span (730..748) + solid flange at 727..729!
  pipeBridge: Object.freeze({
    minX: 730, maxX: 748, flangeMinX: 727, minZ: 733, maxZ: 735, y0: 43, y1: 46,
    pierX: 736,
  }),

  // Battery of 4 smooth-meshed cylindrical ore & fuel silos (south-west industrial yard)
  // Unified r = 2.5 single-part cylinders (reusing chimney radius!) -> zero hidden caps, minimal shapes!
  silos: Object.freeze([
    Object.freeze({ id: 'borealis-silo-1', cx: 687.5, cz: 795.5, baseY: 34, r: 2.5, shaftY0: 37, shaftY1: 48, wallMat: CORRUGATED_STEEL, capMat: METAL }),
    Object.freeze({ id: 'borealis-silo-2', cx: 696.5, cz: 795.5, baseY: 34, r: 2.5, shaftY0: 37, shaftY1: 51, wallMat: CORRUGATED_STEEL, capMat: METAL }),
    Object.freeze({ id: 'borealis-silo-3', cx: 705.5, cz: 795.5, baseY: 34, r: 2.5, shaftY0: 37, shaftY1: 48, wallMat: CORRUGATED_STEEL, capMat: METAL }),
    Object.freeze({ id: 'borealis-silo-4', cx: 714.5, cz: 795.5, baseY: 34, r: 2.5, shaftY0: 37, shaftY1: 46, wallMat: RUST, capMat: METAL }),
  ]),
  siloCatwalk: Object.freeze({ minX: 686, maxX: 715, minZ: 790, maxZ: 791, y: 47 }),

  // Elevated Ore-Conveyor: enclosed corrugated intake chute (z = 746..757) transitioning into a
  // 30 m open steel Warren truss (10 x 3 = 30 m, z = 758..788) soaring 9 m across e-g road!
  conveyor: Object.freeze({
    minX: 695, maxX: 698, chuteMinZ: 746, minZ: 758, maxZ: 788, anchorZ: 791, y0: 43, y1: 46,
    pierZs: Object.freeze([785, 770, 758]),
  }),

  // Rail-Yard Portal Bridge Gantry straddling both rail tracks (exact 4 x 3 = 12 m Warren span!)
  railGantry: Object.freeze({
    minX: 700, maxX: 706, minZ: 821, maxZ: 833, y0: 44, y1: 47, floorY: 34,
  }),

  // Slewing Portal Crane beside Track 1
  portalCrane: Object.freeze({
    id: 'borealis-yard-crane',
    cx: 721.5, cz: 813.5, span: 6, portalH: 9, cabH: 4, boomLen: 8, boomDir: '+z', floorY: 34,
  }),

  // Twin Ground-Level Rail Sidings & Covered Freight Loading Platform
  rail: Object.freeze({
    x0: 670, x1: 772, y: 34, tracks: Object.freeze([824, 831]),
    platform: Object.freeze({ minX: 732, maxX: 762, minZ: 815, maxZ: 821, deckY: 35, eaveY: 41, ridgeY: 44 }),
  }),

  // Enterable 2-Storey Worker Dispatch & Locker Hall (23 x 19 m -> 0 roof span pins!)
  dispatch: Object.freeze({
    id: 'borealis-dispatch-hall',
    minX: 756, maxX: 778, minZ: 787, maxZ: 805,
    floorY: 36, floors: 2, storeyH: 4, eave: 44,
  }),

  // Substation, Fuel Tanks, Watch Bunker & Wreck Truck
  substation: Object.freeze({ x: 672, z: 738, cableTargetX: 690, cableY0: 40, cableY1: 40 }),
  bunker: Object.freeze({ id: 'borealis-west-bunker', minX: 660, maxX: 670, minZ: 792, maxZ: 800 }),
  wreck: Object.freeze({ id: 'borealis-wreck-truck', x: 718, z: 786, floorY: 34 }),
  floodlights: Object.freeze([
    Object.freeze({ x: 723, z: 764, baseY: 34 }),
    Object.freeze({ x: 732, z: 792, baseY: 34 }),
    Object.freeze({ x: 728, z: 810, baseY: 34 }),
    Object.freeze({ x: 766, z: 820, baseY: 35 }),
  ]),
});

// ------------------------------------------------ exact revolve voxel builder

/**
 * Fill exact voxel cells overlapping a round revolved profile `[rOut - thick, rOut]`
 * (or solid `[0, rOut]` when `thick <= 0`) at 0.25 m sub-voxel precision so that
 * `writeParts` (`revolveShellParts`) and `revolve.drawParts` cover 100% of cells
 * with zero clipped diagonal corners and zero uncarved protruding blocks.
 * When `thick <= 0` and `coreMat != null`, completely occluded pure-interior columns
 * (all 16 horizontal 0.25 m sub-cells strictly inside `rOut`) use `coreMat` so
 * `revolve.drawParts` skips them (`emptyCells === 0`) while keeping solid backing
 * (`0.00%` Gate G1 holes). Pass `solidTop = true` when the top layer `y1` has an
 * exposed roof/flue disk that owns those top-layer interior cells.
 */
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

// ------------------------------------------- 1. Monumental Blast Furnace Hall

function buildBlastFurnaceHall(kit) {
  const H = FOUNDRY_LAYOUT.hall;
  const { minX: x0, maxX: x1, minZ: z0, maxZ: z1, floorY: y, eave, catwalkY } = H;

  // Grounded concrete & cobble foundation slab + clear tall interior envelope
  kit.foundation(x0, z0, x1, z1, y, CONCRETE, COBBLE_WALL, 24);

  // Exterior masonry walls (SOOT_BRICK) + heavy cobble plinth + granite corner quoins
  kit.walls(x0, z0, x1, z1, y + 1, eave, SOOT_BRICK);
  kit.walls(x0, z0, x1, z1, y + 1, y + 2, COBBLE_WALL);
  kit.walls(x0, z0, x1, z1, y + 6, y + 6, RUST);              // mid structural steel belt
  kit.walls(x0, z0, x1, z1, eave - 2, eave - 1, CORRUGATED_STEEL); // upper corrugated fascia band
  kit.walls(x0, z0, x1, z1, eave, eave, RUST);                // heavy steel eave beam
  for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
    kit.box(cx, y + 1, cz, cx, eave, cz, DUST_SANDSTONE);
  }

  // Exterior brick buttress pilasters along north & south facades (every 5 m)
  for (const px of H.pilasterXs) {
    kit.box(px, kit.top(px, z0 - 1) + 1, z0 - 1, px, eave, z0 - 1, BRICK);
    kit.box(px, kit.top(px, z1 + 1) + 1, z1 + 1, px, eave, z1 + 1, BRICK);
    kit.set(px, eave, z0 - 1, DUST_SANDSTONE);
    kit.set(px, eave, z1 + 1, DUST_SANDSTONE);
  }

  // Interior heavy steel nave H-columns (8 m spacing -> 0 structural pins across whole roof!)
  for (const cx of H.colXs) {
    for (const cz of [H.naveZ0, H.naveZ1]) {
      kit.box(cx, y + 1, cz, cx, H.monitorTopY - 1, cz, METAL);
    }
    // High transverse steel roof tie beams at eave & monitor base
    kit.box(cx, eave, z0 + 1, cx, eave, z1 - 1, METAL);
    kit.box(cx, H.roofTopY, H.naveZ0, cx, H.roofTopY, H.naveZ1, METAL);
  }

  // Tall framed industrial lancet clerestory GLASS windows on all 4 facades (1 wide x 2 tall, sill y=40!)
  // Reusing 1x2 window geometry across Hall & Annex keeps GLASS distinct shapes ultra-lean!
  const windowRuns = [];
  const winY0 = y + 7, winY1 = y + 8; // y = 41..42 (2 m tall lancets!)
  for (let ux = x0 + 2; ux <= x1 - 2; ux += 3) {
    if (H.pilasterXs.includes(ux)) continue;
    kit.box(ux, winY0, z0, ux, winY1, z0, GLASS);
    kit.box(ux, winY0, z1, ux, winY1, z1, GLASS);
    windowRuns.push({ face: '-z', line: z0, u0: ux, u1: ux, y0: winY0, y1: winY1 });
    windowRuns.push({ face: '+z', line: z1, u0: ux, u1: ux, y0: winY0, y1: winY1 });
  }
  for (const uz of [728, 731, 739, 742]) {
    kit.box(x0, winY0, uz, x0, winY1, uz, GLASS);
    kit.box(x1, winY0, uz, x1, winY1, uz, GLASS);
    windowRuns.push({ face: '-x', line: x0, u0: uz, u1: uz, y0: winY0, y1: winY1 });
    windowRuns.push({ face: '+x', line: x1, u0: uz, u1: uz, y0: winY0, y1: winY1 });
  }

  // Four wide walkable factory doorways
  const doors = [
    { face: '+z', line: z1, u0: 706, u1: 710, y0: y + 1, y1: y + 5 }, // Grand south blast door (5x5 m)
    { face: '-x', line: x0, u0: 733, u1: 737, y0: y + 1, y1: y + 4 }, // West ore-intake bay (5x4 m)
    { face: '+x', line: x1, u0: 734, u1: 736, y0: y + 1, y1: y + 3 }, // East yard door (3x3 m)
    { face: '-z', line: z0, u0: 707, u1: 709, y0: y + 1, y1: y + 3 }, // North service door (3x3 m)
  ];
  for (const d of doors) {
    if (d.face[1] === 'z') kit.clear(d.u0, d.y0, d.line, d.u1, d.y1, d.line);
    else kit.clear(d.line, d.y0, d.u0, d.line, d.y1, d.u1);
  }

  // Pitched 1:1 CORRUGATED_STEEL lower roof slopes (6 courses: z = 724..729 and 741..746, y = 47..52)
  // Compatible 1:1 with roofPitch + mesh-pieces/roofs.js roofSkins!
  const rx0 = x0 - 1, rx1 = x1 + 1;
  kit.walls(x0, z0, x1, z1, eave + 1, eave + 1, SOOT_BRICK); // solid eave ring tie (non-roof id so plainSet=0)
  for (let c = 0; c <= 5; c++) {
    const yy = eave + 1 + c; // y = 47..52
    const zN = (z0 - 1) + c; // 724..729
    const zS = (z1 + 1) - c; // 746..741
    kit.box(rx0, yy, zN, rx1, yy, zN, CORRUGATED_STEEL);
    kit.box(rx0, yy, zS, rx1, yy, zS, CORRUGATED_STEEL);
    // Solid SOOT_BRICK end gables cleanly under the pitched slopes
    if (c > 0) {
      kit.box(x0, yy, zN + 1, x0, yy, zS - 1, SOOT_BRICK);
      kit.box(x1, yy, zN + 1, x1, yy, zS - 1, SOOT_BRICK);
      // Grounded internal steel roof rafters at every nave column station (zero pins!)
      for (const cx of H.colXs) {
        kit.box(cx, eave, zN, cx, yy - 1, zN, METAL);
        kit.box(cx, eave, zS, cx, yy - 1, zS, METAL);
      }
    }
  }
  // Short top roof shoulders at z = 730 and 740 connecting top of slope cleanly to monitor walls at 731/739
  kit.box(x0, H.roofTopY, 730, x1, H.roofTopY, 730, METAL);
  kit.box(x0, H.roofTopY, 740, x1, H.roofTopY, 740, METAL);

  // Raised Clerestory Monitor Skylight Spine along the central nave (z = 731..739, y = 52..55)
  // Uses heavy steel/soot walls (non-roof IDs) so roofSkins never mistakes monitor walls for plain stair roof!
  kit.walls(x0, H.naveZ0, x1, H.naveZ1, H.roofTopY, H.monitorTopY - 1, METAL);
  kit.box(x0, H.roofTopY, H.naveZ0 + 1, x0, H.monitorTopY - 1, H.naveZ1 - 1, SOOT_BRICK);
  kit.box(x1, H.roofTopY, H.naveZ0 + 1, x1, H.monitorTopY - 1, H.naveZ1 - 1, SOOT_BRICK);
  for (let x = x0 + 2; x <= x1 - 2; x++) {
    if ((x - x0) % 3 === 0) {
      kit.set(x, H.roofTopY + 1, H.naveZ0, METAL);
      kit.set(x, H.roofTopY + 1, H.naveZ1, METAL);
    } else if ((x - x0) % 3 === 1) {
      kit.set(x, H.roofTopY + 1, H.naveZ0, GLASS);
      kit.set(x, H.roofTopY + 1, H.naveZ1, GLASS);
    } else {
      kit.set(x, H.roofTopY + 1, H.naveZ0, METAL);
      kit.set(x, H.roofTopY + 1, H.naveZ1, METAL);
    }
  }
  // Monitor roof deck at y = 57: METAL structural purlins every 4 m + glowing backlit ROOFLIGHT bays!
  kit.box(x0, H.monitorTopY, H.naveZ0, x1, H.monitorTopY, H.naveZ1, METAL);
  for (let x = x0 + 1; x <= x1 - 1; x++) {
    if ((x - x0) % 4 === 0) continue;
    for (let z = H.naveZ0 + 1; z <= H.naveZ1 - 1; z++) {
      if (z === 735) continue; // central steel ridge purlin keeps ROOFLIGHT span <= 3!
      kit.set(x, H.monitorTopY, z, ROOFLIGHT);
    }
  }

  // ---------------- Interior: Twin Monumental Blast Furnaces & MOLTEN Slag Floor!
  const grates = [];
  for (const fn of H.furnaces) {
    // Massive stepped soot-brick & clinker-brick furnace tower (y = 35..46)
    kit.box(fn.x0, y + 1, fn.z0, fn.x1, y + 6, fn.z1, SOOT_BRICK);
    kit.box(fn.x0, y + 1, fn.z0, fn.x1, y + 2, fn.z1, BRICK);
    kit.box(fn.x0 + 1, y + 7, fn.z0 + 1, fn.x1 - 1, eave, fn.z1 - 1, SOOT_BRICK);
    // Steel tension bands around furnace hearth & stack
    kit.walls(fn.x0, fn.z0, fn.x1, fn.z1, y + 5, y + 5, RUST);
    kit.walls(fn.x0 + 1, fn.z0 + 1, fn.x1 - 1, fn.z1 - 1, y + 10, y + 10, METAL);
    // Fiery MOLTEN furnace throat opening facing south into the main casting nave
    kit.box(fn.mouthX0, y + 2, fn.z1 - 1, fn.mouthX1, y + 3, fn.z1, MOLTEN);
    kit.box(fn.mouthX0, y + 1, fn.z1, fn.mouthX1, y + 1, fn.z1, METAL); // heavy cast-iron sill
    for (let gx = fn.mouthX0; gx <= fn.mouthX1; gx++) {
      grates.push({ x: gx, y: y + 2, z: fn.z1, face: '+z' });
      grates.push({ x: gx, y: y + 3, z: fn.z1, face: '+z' });
    }
    // Overhead iron hot-blast pipe looping from furnace stack to north wall
    const mx = (fn.x0 + fn.x1) >> 1;
    kit.box(mx, y + 9, z0 + 1, mx, y + 9, fn.z0, RUST);
  }

  // Recessed floor-level glowing MOLTEN slag channels (flush at y = 34 so fully walkable!)
  // running from both furnace mouths south into the central Molten Crucible Vat at (708, 735)
  const { cx: cruX, cz: cruZ } = H.crucible;
  // West & east furnace slag feeders (z = 731..735)
  for (const fx of [697, 719]) {
    kit.box(fx - 1, y, 731, fx + 1, y, 735, METAL);
    kit.box(fx, y, 731, fx, y, 735, MOLTEN);
  }
  // Main east-west molten slag trough connecting both feeders to central crucible (x = 697..719, z = 735)
  kit.box(697, y, 734, 719, y, 736, METAL);
  kit.box(697, y, 735, 719, y, 735, MOLTEN);
  // Steel walk grates bridging cleanly over the molten trough
  for (const bx of [701, 715]) kit.set(bx, y, 735, METAL);

  // Central Molten Casting Crucible Vat (706..710, 733..737)
  kit.box(cruX - 2, y, cruZ - 2, cruX + 2, y, cruZ + 2, METAL);
  kit.walls(cruX - 2, cruZ - 2, cruX + 2, cruZ + 2, y + 1, y + 1, METAL);
  kit.set(cruX - 2, y + 1, cruZ - 2, ACCENT);
  kit.set(cruX + 2, y + 1, cruZ - 2, ACCENT);
  kit.set(cruX - 2, y + 1, cruZ + 2, ACCENT);
  kit.set(cruX + 2, y + 1, cruZ + 2, ACCENT);
  kit.box(cruX - 1, y, cruZ - 1, cruX + 1, y + 1, cruZ + 1, MOLTEN); // dramatic molten cauldron glow!

  // ---------------- Interior: Elevated Steel Catwalks (y = 40) & Walkable Steel Stairs
  // South mezzanine catwalk:
  //   - Flanking wings (x = 691..699 and 717..725) reach z = 741..744 (2 m wide past the stair cutouts!)
  //   - Central span (x = 700..716) sets back to z = 742..744 so z = 741 is crisp open AIR across the
  //     entire 12 m glowing amber BOREALIS FOUNDRY wall sign at (708, 41, 742, 12x2, -z)!
  kit.box(x0 + 1, catwalkY, z1 - 3, x1 - 1, catwalkY, z1 - 1, METAL);
  kit.box(x0 + 1, catwalkY, z1 - 4, 699, catwalkY, z1 - 4, METAL);
  kit.box(717, catwalkY, z1 - 4, x1 - 1, catwalkY, z1 - 4, METAL);
  // Rusted-steel guardrails along north catwalk edges (outside the solid central sign parapet,
  // and keeping x = 691..693 & x = 723..725 wide open into the west & east side balconies!)
  kit.box(694, catwalkY + 1, z1 - 4, 699, catwalkY + 1, z1 - 4, RUST);
  kit.box(700, catwalkY + 1, z1 - 3, 701, catwalkY + 1, z1 - 3, RUST);
  kit.box(714, catwalkY + 1, z1 - 3, 716, catwalkY + 1, z1 - 3, RUST);
  kit.box(717, catwalkY + 1, z1 - 4, 722, catwalkY + 1, z1 - 4, RUST);
  // Solid unshaped SOOT_BRICK parapet fascia backing SIGNS.fjord BOREALIS FOUNDRY (x = 702..713, y = 40..41, z = 742)
  kit.box(702, catwalkY, z1 - 3, 713, catwalkY + 1, z1 - 3, SOOT_BRICK);
  // Grounded steel support posts under south catwalk & sign fascia (avoiding grand south blast door 706..710)
  for (const px of [692, 698, 704, 712, 718, 724]) {
    kit.box(px, y + 1, z1 - 3, px, catwalkY - 1, z1 - 3, METAL);
  }
  // West & east side balconies (z = 731..740, y = 40), connecting flush into z = 741 flanking wings!
  kit.box(x0 + 1, catwalkY, 731, x0 + 3, catwalkY, z1 - 5, METAL);
  kit.box(x0 + 3, catwalkY + 1, 731, x0 + 3, catwalkY + 1, z1 - 5, RUST);
  kit.box(x0 + 3, y + 1, 731, x0 + 3, catwalkY - 1, 731, METAL);
  kit.box(x1 - 3, catwalkY, 731, x1 - 1, catwalkY, z1 - 5, METAL);
  kit.box(x1 - 3, catwalkY + 1, 731, x1 - 3, catwalkY + 1, z1 - 5, RUST);
  kit.box(x1 - 3, y + 1, 731, x1 - 3, catwalkY - 1, 731, METAL);

  // Two walkable 2 m wide steel staircases from ground y=34 up to catwalk y=40 (6 steps!)
  const stairs = [];
  // SW staircase along z = 743..744 climbing +x (x = 692..697)
  kit.clear(691, catwalkY, z1 - 2, 697, catwalkY + 1, z1 - 1);
  for (let s = 0; s < 6; s++) {
    kit.box(692 + s, y + 1, z1 - 2, 692 + s, y + 1 + s, z1 - 1, METAL);
  }
  stairs.push({ x0: 692, y0: y + 1, z0: z1 - 2, x1: 697, y1: catwalkY, z1: z1 - 1, rise: '+x', material: METAL });

  // SE staircase along z = 743..744 climbing -x (x = 719..724)
  kit.clear(719, catwalkY, z1 - 2, 725, catwalkY + 1, z1 - 1);
  for (let s = 0; s < 6; s++) {
    kit.box(724 - s, y + 1, z1 - 2, 724 - s, y + 1 + s, z1 - 1, METAL);
  }
  stairs.push({ x0: 719, y0: y + 1, z0: z1 - 2, x1: 724, y1: catwalkY, z1: z1 - 1, rise: '-x', material: METAL });

  // Catwalk control console against south wall (z = 744) leaving z = 743 corridor wide open!
  furnishConsole(kit, 706, catwalkY, z1 - 1, { alongX: true, length: 5, lit: true });
  furnishWorkbench(kit, x0 + 2, y, z0 + 1, { alongX: true, length: 3 });
  furnishCrateShelf(kit, x1 - 4, y, z0 + 1, { alongX: true, length: 3 });
  furnishCrateShelf(kit, x0 + 2, y, z1 - 6, { alongX: false, length: 3 });

  // ---------------- Interior: Overhead Travelling Bridge Crane Truss (exact 6 x 3 = 18 m, 45° bays!)
  kit.box(x0 + 1, H.craneRailY, z0 + 1, x1 - 1, H.craneRailY, z0 + 1, METAL);
  kit.box(x0 + 1, H.craneRailY, z1 - 1, x1 - 1, H.craneRailY, z1 - 1, METAL);
  trussScaffold(kit, 706, z0 + 1, 710, z1 - 1, H.craneY0, H.craneY1, {
    axis: 'z', bayEvery: 3, chordMat: METAL, webMat: RUST, legs: false,
  });
  // Tie bridge crane girders directly to nave columns (x=704..712) + cross-beam over trolley (zero pins!)
  for (const cz of [H.naveZ0, H.naveZ1]) {
    kit.box(704, H.craneY0, cz, 712, H.craneY0, cz, METAL);
  }
  kit.box(706, H.craneY0, cruZ - 1, 710, H.craneY0, cruZ + 1, METAL);
  // Yellow hoist trolley crab suspended directly under crane bridge beam (span <= 10 -> 0 pins!)
  kit.box(707, H.craneY0 - 2, cruZ - 1, 709, H.craneY0 - 1, cruZ + 1, BUS_YELLOW);
  kit.set(708, H.craneY0 - 2, cruZ, METAL);

  // ---------------- Interior: Warm Recessed & Suspended MC_GLOWSTONE Lamps
  const lamps = [];
  // Under-catwalk bulkhead ceiling lamps recessed flush into south edge (z = 744, clear of stairs & walkway!)
  for (const lx of [700, 705, 711, 716]) {
    kit.set(lx, catwalkY, z1 - 1, MC_GLOWSTONE);
    lamps.push({ x: lx, y: catwalkY, z: z1 - 1, mount: 'ceiling' });
  }
  for (const lx of H.colXs) {
    // High nave roof-beam lamps (recessed directly into transverse steel tie beams at H.colXs, y = 46!)
    kit.set(lx, eave, H.naveZ0 + 2, MC_GLOWSTONE);
    lamps.push({ x: lx, y: eave, z: H.naveZ0 + 2, mount: 'ceiling' });
  }
  kit.recordLight({ x: 708, y: 36, z: 735, radius: 16, kind: 'furnace' });

  // Windward snowdrifts along north exterior wall (avoiding north door 707..709)
  snowDrift(kit, x0, z0 - 2, 704, z0 - 1, { height: 2, wallEdge: '+z' });
  snowDrift(kit, 712, z0 - 2, x1, z0 - 1, { height: 2, wallEdge: '+z' });

  return kit.feature('building', {
    id: H.id, flag: 'G',
    minX: x0, minZ: z0, maxX: x1, maxZ: z1,
    floorY: y, eave, ridge: H.monitorTopY, floors: 2, storeyH: 6, axis: 'x',
    wall: SOOT_BRICK, roofMat: CORRUGATED_STEEL, quoin: DUST_SANDSTONE, trimMat: RUST,
    roofStyle: 'monitor', enterable: true, hard: true,
    doors, stairs, windows: windowRuns, lamps, grates,
  });
}

// ------------------------------------------- 2. Twin Smokestacks & Exhaust Flues

function buildChimneysAndFlues(kit) {
  for (const ch of FOUNDRY_LAYOUT.chimneys) {
    const { cx, cz, baseY, plinthTop, topY, stages } = ch;
    const fx = Math.floor(cx), fz = Math.floor(cz);

    // Grounded below-grade concrete footing (y <= baseY) + smooth revolved chamfered concrete plinth (y = 35..37)
    // Pure interior core uses STONE so revolve.drawParts skips occluded interior cells (emptyCells = 0!).
    for (let z = Math.floor(cz - 3.1); z <= Math.ceil(cz + 3.1); z++) {
      for (let x = Math.floor(cx - 3.1); x <= Math.ceil(cx + 3.1); x++) {
        if ((x + 0.5 - cx) ** 2 + (z + 0.5 - cz) ** 2 > 3.0 * 3.0) continue;
        const g = Math.min(kit.bed(x, z), kit.top(x, z));
        kit.box(x, Math.max(1, g), z, x, baseY, z, CONCRETE);
      }
    }
    revolveVoxels(kit, cx, cz, baseY + 1, plinthTop, 2.875, 0, CONCRETE, STONE, false);

    // Stepped-taper cylindrical soot-brick & banded-steel chimney shaft (exact revolve voxel shell!)
    // Solid CONCRETE interior core below the top 2 m hollow throat -> 0 emptyCells & 0.00% Gate G1 holes!
    stages.forEach((st, si) => {
      const solidTop = si === 2; // top of solid shaft directly beneath hollow flue throat owns the flue floor disk!
      revolveVoxels(kit, cx, cz, st.y0, st.y1, st.r, st.voxThick, st.mat, st.voxThick <= 0 ? CONCRETE : null, solidTop);
    });

    kit.feature('landmark', {
      id: ch.id, kind: 'chimney', x: cx, y: ch.rimFaceY, z: cz, baseY, topY,
    });
  }

  // Horizontal overhead exhaust flue ducts & Twin-Chimney Steel Truss Bridge (10 m over krag-g road!)
  const fb = FOUNDRY_LAYOUT.flueBridge;
  // Grounded steel trestle piers flanking krag-g road (0 road hits, 0 spawn hits!)
  for (const px of fb.piers) {
    for (const pz of [fb.minZ, fb.maxZ]) {
      const g = kit.top(px, pz);
      kit.box(px, g, pz, px, g + 1, pz, CONCRETE);
      kit.box(px, g + 2, pz, px, fb.y1, pz, METAL);
    }
    kit.box(px, fb.y0 - 1, fb.minZ, px, fb.y0 - 1, fb.maxZ, METAL);
  }
  // Warren steel truss bridge spanning exact 30 m (713..743, 10 x 3 m 45° bays!) + solid connector flange 744..745
  trussScaffold(kit, fb.minX, fb.minZ, fb.maxX, fb.maxZ, fb.y0, fb.y1, {
    axis: 'x', bayEvery: 3, chordMat: METAL, webMat: RUST, legs: false,
  });
  kit.box(fb.maxX + 1, fb.y0, fb.minZ, fb.flangeMaxX, fb.y1, fb.maxZ, METAL);
  // Central horizontal steel exhaust duct pipe cradled inside the truss
  kit.box(fb.minX, fb.y0 + 1, fb.minZ + 1, fb.flangeMaxX, fb.y0 + 2, fb.minZ + 1, RUST);

  // North-South flue duct: Main Blast Furnace Hall (z=746) -> West Chimney (z=752)
  const wd = fb.westDuct;
  kit.box(wd.x0, wd.y0, wd.z0, wd.x1, wd.y1, wd.z1, RUST);
  kit.box(wd.x0, wd.y0, wd.z0, wd.x1, wd.y0, wd.z1, METAL);

  // North-South flue duct: East Boiler Annex (z=742) -> East Chimney (z=752)
  const ed = fb.eastDuct;
  kit.box(ed.x0, ed.y0, ed.z0, ed.x1, ed.y1, ed.z1, RUST);
  kit.box(ed.x0, ed.y0, ed.z0, ed.x1, ed.y0, ed.z1, METAL);
  // Intermediate steel support pier at z = 747 (span <= 5 m -> 0 pins!)
  for (const px of [ed.x0, ed.x1]) {
    kit.box(px, kit.top(px, ed.pierZ), ed.pierZ, px, ed.y0 - 1, ed.pierZ, METAL);
  }
}

// ------------------------------------------- 3. East Crucible & Boiler Annex

function buildEastBoilerAnnex(kit) {
  const A = FOUNDRY_LAYOUT.annex;
  const annex = nordicBuilding(kit, A.minX, A.minZ, A.maxX, A.maxZ, {
    id: A.id, flag: 'G',
    floors: A.floors, storeyH: A.storeyH, axis: 'x',
    doors: ['s', 'w'],
    wall: BRICK, plinth: COBBLE_WALL, quoin: DUST_SANDSTONE,
    floorMat: CONCRETE, roofMat: CORRUGATED_STEEL, trimMat: RUST,
    roofStyle: 'gable', pitchOverhang: 1,
    skylights: false, lights: true, partitions: false,
    stairs: false, windows: true, windowH: 2,
    hard: true, floorY: A.floorY, snowDrifts: true, interior: 'empty',
  });

  // Walkable 4-step interior concrete staircase (NE corner, rising -x along z = 727..728, x = 762 -> 759)
  // Full 4 m rise (y = 37..40) meets Floor 2 slab (y = 40, top 41.0) seamlessly with 2 m ground entry!
  const y = A.floorY;
  const y2 = y + A.storeyH;
  kit.clear(A.maxX - 5, y2, A.minZ + 1, A.maxX - 3, y2 + 3, A.minZ + 2);
  for (let s = 0; s < A.storeyH; s++) {
    kit.box(A.maxX - 3 - s, y + 1, A.minZ + 1, A.maxX - 3 - s, y + 1 + s, A.minZ + 2, CONCRETE);
  }
  annex.stairs.push({
    x0: A.maxX - 6, y0: y + 1, z0: A.minZ + 1,
    x1: A.maxX - 3, y1: y2, z1: A.minZ + 2,
    rise: '-x', material: CONCRETE,
  });

  // Ground-floor glowing boiler furnace hearth + twin steel turbine drums
  furnishFurnaceHearth(kit, A.minX + 4, y, A.minZ + 3, { face: '+z', height: 4, molten: true });
  kit.box(A.minX + 9, y + 1, A.minZ + 4, A.minX + 13, y + 3, A.minZ + 6, METAL);
  kit.box(A.minX + 10, y + 2, A.minZ + 4, A.minX + 12, y + 2, A.minZ + 6, RUST);
  furnishWorkbench(kit, A.minX + 2, y, A.maxZ - 3, { alongX: true, length: 4 });
  // Second-floor boiler control console overlooking the smelter yard (clear of stair landing z=727..728!)
  furnishConsole(kit, A.minX + 3, y2, A.minZ + 4, { alongX: true, length: 5, lit: true });
  furnishCrateShelf(kit, A.minX + 2, y2, A.maxZ - 3, { alongX: true, length: 4 });

  // High Overhead Hall-to-Annex Steel Pipe Bridge spanning over krag-g road (9 m clearance!)
  const pb = FOUNDRY_LAYOUT.pipeBridge;
  for (const pz of [pb.minZ, pb.maxZ]) {
    const g = kit.top(pb.pierX, pz);
    kit.box(pb.pierX, g, pz, pb.pierX, g + 1, pz, CONCRETE);
    kit.box(pb.pierX, g + 2, pz, pb.pierX, pb.y1, pz, METAL);
  }
  trussScaffold(kit, pb.minX, pb.minZ, pb.maxX, pb.maxZ, pb.y0, pb.y1, {
    axis: 'x', bayEvery: 3, chordMat: METAL, webMat: RUST, legs: false,
  });
  // Solid steel flange tying west end of pipeBridge cleanly into Blast Furnace Hall east wall (727..729)
  kit.box(pb.flangeMinX, pb.y0, pb.minZ, pb.minX - 1, pb.y1, pb.maxZ, METAL);
  // Overhead insulated steam & slag pipe cradled in truss
  kit.box(pb.flangeMinX, pb.y0 + 1, pb.minZ + 1, pb.maxX, pb.y0 + 1, pb.minZ + 1, RUST);

  return annex;
}

// ------------------------------------ 4. Ore Silo Battery & Conveyor Truss

function buildSilosAndConveyor(kit) {
  for (const s of FOUNDRY_LAYOUT.silos) {
    const { cx, cz, baseY, r, shaftY0, shaftY1, wallMat, capMat } = s;

    // Below-grade concrete footing (y <= baseY) + smooth revolved chamfered concrete pedestal (y = 35..36)
    const rPlinth = 2.875;
    for (let z = Math.floor(cz - 3.1); z <= Math.ceil(cz + 3.1); z++) {
      for (let x = Math.floor(cx - 3.1); x <= Math.ceil(cx + 3.1); x++) {
        if ((x + 0.5 - cx) ** 2 + (z + 0.5 - cz) ** 2 > 3.0 * 3.0) continue;
        const g = Math.min(kit.bed(x, z), kit.top(x, z));
        kit.box(x, Math.max(1, g), z, x, baseY, z, CONCRETE);
      }
    }
    revolveVoxels(kit, cx, cz, baseY + 1, shaftY0 - 1, rPlinth, 0, CONCRETE, STONE, false);

    // Cylindrical steel silo drum: CONCRETE occluded interior core below top disk -> 0 emptyCells & 0.00% holes!
    revolveVoxels(kit, cx, cz, shaftY0, shaftY1, r, 0, wallMat, CONCRETE, true);
    // Centered rotary roof cowl vent stack on silo crown (sculpted to 0.25 m flanged turbine cowl in shapes!)
    const fx = Math.floor(cx), fz = Math.floor(cz);
    kit.set(fx, shaftY1 + 1, fz, capMat);
    kit.set(fx, shaftY1 + 2, fz, RUST);

    kit.feature('silo', {
      id: s.id, x: cx, z: cz, r, baseY, topY: shaftY1, crownY: shaftY1 + 2, wallMat,
    });
  }

  // Elevated steel inspection catwalk running tangent along the north flank of all 4 silos (z = 790..791, y = 47)
  // Stays strictly outside every silo revolve shell (z >= 793) with grounded steel support columns!
  const sc = FOUNDRY_LAYOUT.siloCatwalk;
  for (const px of [687, 696, 705, 714]) {
    const g = kit.top(px, sc.minZ);
    kit.box(px, g + 1, sc.minZ, px, sc.y - 1, sc.minZ, METAL);
  }
  kit.box(sc.minX, sc.y, sc.minZ, sc.maxX, sc.y, sc.maxZ, METAL);
  kit.box(sc.minX, sc.y + 1, sc.minZ, sc.maxX, sc.y + 1, sc.minZ, RUST);

  // Elevated Ore-Conveyor: enclosed corrugated intake gallery (z = 746..757) -> 30 m open Warren truss (z = 758..788)!
  const cv = FOUNDRY_LAYOUT.conveyor;
  for (const pz of cv.pierZs) {
    for (const px of [cv.minX, cv.maxX]) {
      const g = kit.top(px, pz);
      kit.box(px, g, pz, px, g + 1, pz, CONCRETE);
      kit.box(px, g + 2, pz, px, cv.y1, pz, METAL);
    }
    kit.box(cv.minX, cv.y0 - 1, pz, cv.maxX, cv.y0 - 1, pz, METAL);
  }
  // Enclosed corrugated steel ore-intake chute entering Blast Furnace Hall (746..757)
  kit.box(cv.minX, cv.y0, cv.chuteMinZ, cv.maxX, cv.y0, cv.minZ - 1, METAL);
  kit.walls(cv.minX, cv.chuteMinZ, cv.maxX, cv.minZ - 1, cv.y0 + 1, cv.y1 - 1, CORRUGATED_STEEL);
  kit.box(cv.minX, cv.y1, cv.chuteMinZ, cv.maxX, cv.y1, cv.minZ - 1, CORRUGATED_STEEL);
  // Anchor south end (789..791) cleanly into grounded silo catwalk steel posts!
  for (const px of [cv.minX, cv.maxX]) {
    const g = kit.top(px, cv.anchorZ);
    kit.box(px, g + 1, cv.anchorZ, px, cv.y1, cv.anchorZ, METAL);
  }
  kit.box(cv.minX, cv.y0, cv.maxZ + 1, cv.maxX, cv.y1, cv.anchorZ, METAL);
  // 30 m Open Steel Warren Truss soaring 9 m above e-g road (exact 10 x 3 m 45° bays!)
  trussScaffold(kit, cv.minX, cv.minZ, cv.maxX, cv.maxZ, cv.y0, cv.y1, {
    axis: 'z', bayEvery: 3, chordMat: METAL, webMat: RUST, legs: false,
  });
  kit.box(cv.minX + 1, cv.y0, cv.minZ, cv.maxX - 1, cv.y0, cv.maxZ, METAL);
  kit.box(cv.minX + 1, cv.y1, cv.minZ, cv.maxX - 1, cv.y1, cv.maxZ, CORRUGATED_STEEL);
}

// ------------------------- 5. Ore Bins, Portal Crane & Rail-Yard Bridge Gantry

function buildOreYardAndCranes(kit) {
  // Concrete Ore Stockpile Bunkers (x = 674..692, z = 806..816) with dark iron-ore heaps
  const bx0 = 674, bx1 = 692, bz0 = 806, bz1 = 816, by = 34;
  kit.foundation(bx0, bz0, bx1, bz1, by, CONCRETE, COBBLE_WALL, 6);
  // Three-sided heavy concrete retaining walls (open south toward rail siding!)
  kit.box(bx0, by + 1, bz0, bx1, by + 3, bz0, CONCRETE); // north back wall
  kit.box(bx0, by + 1, bz0, bx0, by + 3, bz1, CONCRETE); // west wing
  kit.box(bx1, by + 1, bz0, bx1, by + 3, bz1, CONCRETE); // east wing
  kit.box(683, by + 1, bz0, 683, by + 3, bz1 - 2, CONCRETE); // center bay divider
  // Heaped crushed dark iron ore & coal piles (clean dark natural mounds, no boxy white snow slab!)
  kit.ellipsoid(678.5, by + 1.5, 811.0, 3.6, 2.8, 3.8, SCORCHED_EARTH, true);
  kit.ellipsoid(687.5, by + 1.5, 811.0, 3.6, 2.5, 3.6, DUST_ROCK, true);
  kit.feature('cover', { cover: 'ore bins', minX: bx0, minZ: bz0, maxX: bx1, maxZ: bz1, x: 683, z: 811, height: 4 });

  // Tall Slewing Portal Crane (south yard, swinging BUS_YELLOW boom out over Track 1!)
  const pc = FOUNDRY_LAYOUT.portalCrane;
  const crane = cranePortal(kit, pc.cx, pc.cz, {
    id: pc.id, span: pc.span, portalH: pc.portalH, cabH: pc.cabH,
    boomLen: pc.boomLen, boomDir: pc.boomDir, floorY: pc.floorY, bodyMat: BUS_YELLOW,
  });
  // Framed side operator windows on west & east flanks of yellow cab (grounded on y=44 BUS_YELLOW sill -> 0 pins!)
  const pfx = Math.floor(pc.cx), pfz = Math.floor(pc.cz), pCabY = pc.floorY + pc.portalH + 2;
  kit.box(pfx - 2, pCabY, pfz, pfx - 2, pCabY, pfz + 1, GLASS);
  kit.box(pfx + 2, pCabY, pfz, pfx + 2, pCabY, pfz + 1, GLASS);

  // Rail-Yard Portal Bridge Gantry straddling BOTH rail tracks (x = 700..706, z = 820..834)
  const rg = FOUNDRY_LAYOUT.railGantry;
  for (const [lx, lz] of [[rg.minX, rg.minZ], [rg.maxX, rg.minZ], [rg.minX, rg.maxZ], [rg.maxX, rg.maxZ]]) {
    const g = kit.top(lx, lz);
    kit.box(lx, Math.min(g, rg.floorY), lz, lx, rg.floorY + 1, lz, CONCRETE);
    kit.box(lx, rg.floorY + 2, lz, lx, rg.y1, lz, METAL);
  }
  // Portal end cross-braces at north & south legs
  kit.box(rg.minX, rg.y0 - 2, rg.minZ, rg.maxX, rg.y0 - 2, rg.minZ, RUST);
  kit.box(rg.minX, rg.y0 - 2, rg.maxZ, rg.maxX, rg.y0 - 2, rg.maxZ, RUST);
  trussScaffold(kit, rg.minX, rg.minZ, rg.maxX, rg.maxZ, rg.y0, rg.y1, {
    axis: 'z', bayEvery: 3, chordMat: METAL, webMat: RUST, legs: false,
  });
  // Tie beam directly over the suspended crane crab so hook hangs within span (0 pins!)
  kit.box(rg.minX, rg.y0, 823, rg.maxX, rg.y0, 825, METAL);
  // Suspended yellow crane trolley crab & grab hook over Track 1 (z = 824)
  kit.box(rg.minX + 2, rg.y0 - 2, 823, rg.maxX - 2, rg.y0 - 1, 825, BUS_YELLOW);
  kit.box(703, rg.y0 - 4, 824, 703, rg.y0 - 3, 824, RUST);
  kit.set(703, rg.y0 - 4, 824, METAL);

  return crane;
}

// -------------------- 6. Rail Yard, Arctic Wagons & Covered Loading Platform

function buildRailYard(kit) {
  const R = FOUNDRY_LAYOUT.rail;
  const { x0, x1, y, tracks, platform: P } = R;

  // Level 102 m crushed-slate rail embankment at y = 34 (stepped stone footing where terrain slopes west)
  kit.foundation(x0, 822, x1, 834, y, GRAVEL, COBBLE_WALL, 6);
  // Twin ground-level tracks (TIMBER sleepers every 2 m + continuous METAL steel rails)
  for (const tz of tracks) {
    for (let x = x0 + 1; x <= x1 - 1; x++) {
      if (x % 2 === 0) kit.box(x, y, tz - 1, x, y, tz + 1, TIMBER);
      kit.set(x, y + 1, tz - 1, METAL);
      kit.set(x, y + 1, tz + 1, METAL);
    }
    // Heavy timber & rusted-steel buffer stops at both dead-end track termini
    for (const bx of [x0, x1]) {
      kit.box(bx, y + 1, tz - 1, bx, y + 2, tz + 1, TIMBER);
      kit.set(bx, y + 2, tz, ACCENT);
    }
  }

  // Classic rail-yard steel water/sand standpipe crane at (766, 827)
  kit.box(766, y + 1, 827, 766, y + 6, 827, METAL);
  kit.box(766, y + 6, 825, 766, y + 6, 827, RUST);

  // ---- 4 Detailed Parked Arctic Rail Wagons
  // Helper: wagon wheel bogies + steel chassis frame (sits flush on y+1 rails!)
  const wagonChassis = (wx0, wx1, tz) => {
    kit.box(wx0, y + 2, tz - 1, wx1, y + 2, tz + 1, METAL);
    // Steel wheel bogies at both ends resting directly on rails (y+1)
    kit.box(wx0 + 1, y + 1, tz - 1, wx0 + 2, y + 1, tz + 1, ASPHALT_WHEEL);
    kit.box(wx1 - 2, y + 1, tz - 1, wx1 - 1, y + 1, tz + 1, ASPHALT_WHEEL);
  };
  const ASPHALT_WHEEL = METAL;

  // Wagon 1 (Track 1): Open Iron-Ore Hopper Car (676..688, z = 824)
  {
    const wx0 = 676, wx1 = 688, tz = tracks[0];
    wagonChassis(wx0, wx1, tz);
    kit.walls(wx0, tz - 1, wx1, tz + 1, y + 3, y + 4, RUST);
    kit.box(wx0 + 1, y + 3, tz, wx1 - 1, y + 4, tz, SCORCHED_EARTH);
    kit.box(wx0 + 2, y + 5, tz, wx1 - 2, y + 5, tz, DUST_ROCK);
    kit.box(wx0 + 4, y + 5, tz, wx1 - 4, y + 5, tz, SAND); // frost snow crust on ore!
    kit.feature('cover', { cover: 'ore-wagon', x: (wx0 + wx1) / 2, z: tz, height: 5 });
  }

  // Wagon 2 (Track 1): Enterable Falu-Red Nordic Freight Boxcar (700..714, z = 824)
  {
    const wx0 = 700, wx1 = 714, tz = tracks[0];
    wagonChassis(wx0, wx1, tz);
    kit.walls(wx0, tz - 1, wx1, tz + 1, y + 3, y + 5, DUST_WOOD);
    for (const [cx, cz] of [[wx0, tz - 1], [wx1, tz - 1], [wx0, tz + 1], [wx1, tz + 1]]) {
      kit.box(cx, y + 3, cz, cx, y + 5, cz, METAL);
    }
    kit.clear(wx0 + 1, y + 3, tz, wx1 - 1, y + 5, tz);
    // Open sliding cargo doors on both sides + walkable steel boarding steps (clear of rails & gantry leg x=706!)
    kit.clear(706, y + 3, tz - 1, 708, y + 4, tz + 1);
    kit.box(707, y, tz - 4, 708, y, tz - 4, METAL); // bottom step meeting y=33 yard flush!
    kit.box(707, y, tz - 3, 708, y + 1, tz - 3, METAL);
    kit.box(707, y + 1, tz - 2, 708, y + 2, tz - 2, METAL);
    kit.box(707, y + 1, tz + 3, 708, y + 1, tz + 3, METAL);
    kit.box(707, y + 1, tz + 2, 708, y + 2, tz + 2, METAL);
    kit.box(wx0, y + 6, tz - 1, wx1, y + 6, tz + 1, CORRUGATED_STEEL);
    kit.box(wx0 + 1, y + 7, tz, wx1 - 1, y + 7, tz, BB_SAND);
    kit.box(wx0 + 2, y + 3, tz, wx0 + 3, y + 3, tz, DUST_CRATE);
    kit.feature('cover', { cover: 'boxcar', x: (wx0 + wx1) / 2, z: tz, height: 6 });
  }

  // Wagon 3 (Track 2): Steel & Nordic Timber Flatcar (684..696, z = 831)
  {
    const wx0 = 684, wx1 = 696, tz = tracks[1];
    wagonChassis(wx0, wx1, tz);
    kit.box(wx0, y + 3, tz - 1, wx1, y + 3, tz + 1, PLANK);
    kit.box(wx0 + 1, y + 4, tz - 1, wx1 - 1, y + 4, tz, TIMBER);
    kit.box(wx0 + 1, y + 4, tz + 1, wx1 - 1, y + 4, tz + 1, RUST);
    kit.box(wx0 + 2, y + 5, tz, wx1 - 2, y + 5, tz, TIMBER);
    for (const sx of [wx0 + 2, wx1 - 2]) {
      kit.box(sx, y + 3, tz - 1, sx, y + 5, tz - 1, METAL);
      kit.box(sx, y + 3, tz + 1, sx, y + 5, tz + 1, METAL);
    }
    kit.feature('cover', { cover: 'flatcar', x: (wx0 + wx1) / 2, z: tz, height: 4 });
  }

  // Wagon 4 (Track 2): Enterable Naval-Blue Nordic Boxcar (736..750, z = 831)
  {
    const wx0 = 736, wx1 = 750, tz = tracks[1];
    wagonChassis(wx0, wx1, tz);
    kit.walls(wx0, tz - 1, wx1, tz + 1, y + 3, y + 5, TEAL_SIDING);
    for (const [cx, cz] of [[wx0, tz - 1], [wx1, tz - 1], [wx0, tz + 1], [wx1, tz + 1]]) {
      kit.box(cx, y + 3, cz, cx, y + 5, cz, METAL);
    }
    kit.clear(wx0 + 1, y + 3, tz, wx1 - 1, y + 5, tz);
    kit.clear(742, y + 3, tz - 1, 744, y + 4, tz + 1);
    // Walkable steel boarding steps on north side + flush steel dock bridge onto south snow ridge (y=36)!
    kit.box(742, y + 1, tz - 3, 744, y + 1, tz - 3, METAL);
    kit.box(742, y + 1, tz - 2, 744, y + 2, tz - 2, METAL);
    kit.box(742, y + 1, tz + 3, 744, y + 2, tz + 3, METAL);
    kit.box(742, y + 2, tz + 2, 744, y + 2, tz + 2, METAL);
    kit.box(wx0, y + 6, tz - 1, wx1, y + 6, tz + 1, CORRUGATED_STEEL);
    kit.box(wx0 + 1, y + 7, tz, wx1 - 1, y + 7, tz, SAND);
    kit.box(wx1 - 3, y + 3, tz, wx1 - 2, y + 3, tz, DUST_CRATE);
    kit.feature('cover', { cover: 'boxcar', x: (wx0 + wx1) / 2, z: tz, height: 6 });
  }

  // ---- Covered Freight Loading Platform (732..762, z = 815..821)
  kit.foundation(P.minX, P.minZ, P.maxX, P.maxZ, P.deckY, CONCRETE, COBBLE_WALL, 12);
  // Pale safety coping strip along the rail edge (z = 821)
  kit.box(P.minX, P.deckY, P.maxZ, P.maxX, P.deckY, P.maxZ, PALE);
  // Walkable loading ramps at both ends
  kit.box(P.minX - 1, P.deckY, P.minZ + 1, P.minX - 1, P.deckY, P.maxZ - 1, CONCRETE);
  kit.box(P.maxX + 1, P.deckY, P.minZ + 1, P.maxX + 1, P.deckY, P.maxZ - 1, CONCRETE);

  // Grounded steel canopy columns every 6 m + steel eave tie beams
  for (let cx = P.minX + 2; cx <= P.maxX - 2; cx += 6) {
    kit.box(cx, P.deckY + 1, P.minZ + 1, cx, P.eaveY - 1, P.minZ + 1, METAL);
    kit.box(cx, P.deckY + 1, P.maxZ - 1, cx, P.eaveY - 1, P.maxZ - 1, METAL);
    kit.box(cx, P.eaveY - 1, P.minZ + 1, cx, P.eaveY - 1, P.maxZ - 1, METAL);
  }
  kit.box(P.minX, P.eaveY - 1, P.minZ + 1, P.maxX, P.eaveY - 1, P.minZ + 1, METAL);
  kit.box(P.minX, P.eaveY - 1, P.maxZ - 1, P.maxX, P.eaveY - 1, P.maxZ - 1, METAL);

  // Pitched 1:1 CORRUGATED_STEEL canopy roof (z = 815..821, y = 41..44 -> shaped by roofPitch + roofSkins!)
  kit.gableRoof(P.minX, P.minZ, P.maxX, P.maxZ, P.eaveY, 'x', CORRUGATED_STEEL, null, {
    trussMat: RUST, trussEvery: 6,
  });

  // Overhead caged platform lamps recessed directly into steel cross-tie beams (y = P.eaveY - 1 = 40 -> 0 pins!)
  const platformLamps = [];
  for (const lx of [734, 746, 758]) {
    kit.set(lx, P.eaveY - 1, (P.minZ + P.maxZ) >> 1, MC_GLOWSTONE);
    platformLamps.push({ x: lx, y: P.eaveY - 1, z: (P.minZ + P.maxZ) >> 1, mount: 'ceiling' });
  }
  supplyCrates(kit, 735, 817, { w: 3, d: 2, h: 2, floorY: P.deckY, tarp: true });
  supplyCrates(kit, 750, 817, { w: 2, d: 2, h: 2, floorY: P.deckY });
  timberStack(kit, 757, 818, { alongX: true, length: 4, rows: 1, floorY: P.deckY });

  kit.feature('canopy', {
    id: 'borealis-loading-platform',
    minX: P.minX, maxX: P.maxX, minZ: P.minZ, maxZ: P.maxZ,
    deckY: P.deckY, eaveY: P.eaveY, ridgeY: P.ridgeY, lamps: platformLamps,
  });
}

// ---------------------- 7. Enterable 2-Storey Worker Dispatch & Locker Hall

function buildDispatchHall(kit) {
  const D = FOUNDRY_LAYOUT.dispatch;
  const hall = nordicBuilding(kit, D.minX, D.minZ, D.maxX, D.maxZ, {
    id: D.id, flag: 'G',
    floors: D.floors, storeyH: D.storeyH, axis: 'x',
    doors: ['w', 'n', 's'],
    wall: WHITE_PLASTER, plinth: COBBLE_WALL, quoin: DUST_SANDSTONE,
    floorMat: PLANK, roofMat: ROOF, gableMat: WHITE_PLASTER, trimMat: TIMBER,
    roofStyle: 'gable', pitchOverhang: 1,
    skylights: false, lights: true, partitions: false,
    stairs: false, windows: true, windowH: 2,
    hard: true, floorY: D.floorY, snowDrifts: true, dormers: false, interior: 'empty',
  });

  // Walkable 4-step interior timber staircase (NE corner, rising -x along z = 788..789, x = 775 -> 772)
  // Full 4 m rise (y = 37..40) meets Floor 2 plank slab (y = 40, top 41.0) cleanly with 2 m ground entry!
  const y = D.floorY;
  const y2 = y + D.storeyH;
  kit.clear(D.maxX - 5, y2, D.minZ + 1, D.maxX - 3, y2 + 3, D.minZ + 2);
  for (let s = 0; s < D.storeyH; s++) {
    kit.box(D.maxX - 3 - s, y + 1, D.minZ + 1, D.maxX - 3 - s, y + 1 + s, D.minZ + 2, PLANK);
  }
  hall.stairs.push({
    x0: D.maxX - 6, y0: y + 1, z0: D.minZ + 1,
    x1: D.maxX - 3, y1: y2, z1: D.minZ + 2,
    rise: '-x', material: PLANK,
  });

  // Replace nordicBuilding's interior column at (766, 802) with symmetric timber posts flanking the South Door
  // (765 & 768, 802, full height to eave) so South Door (766..767, 805) is wide open AND SupportField has 0 pins!
  kit.clear(766, y + 1, D.maxZ - 3, 766, y + 3, D.maxZ - 3);
  kit.clear(766, y2 + 1, D.maxZ - 3, 766, D.eave, D.maxZ - 3);
  kit.box(765, y + 1, D.maxZ - 3, 765, D.eave, D.maxZ - 3, TIMBER);
  kit.box(768, y + 1, D.maxZ - 3, 768, D.eave, D.maxZ - 3, TIMBER);

  // Architectural two-tone facade contrast: northern clinker BRICK lower storey (y = 37..39)
  // beneath crisp chalk-white Nordic plaster upper storey & dark timber belt trim!
  for (let yy = y + 2; yy <= y + 3; yy++) {
    for (let x = D.minX + 1; x <= D.maxX - 1; x++) {
      if (kit.get(x, yy, D.minZ) === WHITE_PLASTER) kit.set(x, yy, D.minZ, BRICK);
      if (kit.get(x, yy, D.maxZ) === WHITE_PLASTER) kit.set(x, yy, D.maxZ, BRICK);
    }
    for (let z = D.minZ + 1; z <= D.maxZ - 1; z++) {
      if (kit.get(D.minX, yy, z) === WHITE_PLASTER) kit.set(D.minX, yy, z, BRICK);
      if (kit.get(D.maxX, yy, z) === WHITE_PLASTER) kit.set(D.maxX, yy, z, BRICK);
    }
  }

  // Grounded attic timber king-post rafters at mid-bay x=770 so Norwegian slate ROOF stays 0 pins!
  for (const rz of [793, 799]) {
    kit.box(770, D.floorY + 1, rz, 770, D.eave + 7, rz, TIMBER);
  }
  // Tactical off-center ground-floor interior partition at x = 770 (clear of north/south doors at x=766..767!)
  kit.box(770, D.floorY + 1, D.minZ + 1, 770, D.floorY + 3, D.maxZ - 1, WHITE_PLASTER);
  kit.clear(770, D.floorY + 1, 795, 770, D.floorY + 3, 797); // wide 3x3 interior passage!
  kit.box(770, D.eave + 7, 793, 770, D.eave + 7, 799, TIMBER);
  kit.box(770, D.eave + 8, 794, 770, D.eave + 8, 798, TIMBER);
  kit.box(770, D.eave + 9, 795, 770, D.eave + 9, 797, TIMBER);

  // Rich enterable interior:
  // Ground floor (west half = worker mess & warming hearth; east half = locker/equipment bays)
  furnishFurnaceHearth(kit, D.minX + 5, y, D.minZ + 2, { face: '+z', height: 4, molten: true });
  furnishTable(kit, D.minX + 3, y, D.minZ + 7, { w: 4, d: 2 });
  furnishBunk(kit, D.maxX - 5, y, D.maxZ - 3, { alongX: true });
  furnishBunk(kit, D.maxX - 5, y, D.maxZ - 6, { alongX: true });
  furnishCrateShelf(kit, D.maxX - 2, y, D.minZ + 6, { alongX: false, length: 4 });
  furnishWorkbench(kit, D.minX + 3, y, D.maxZ - 3, { alongX: true, length: 4 });

  // Second floor: Foundry Dispatch & Rail Switch Control Room (warm glowing consoles!)
  furnishConsole(kit, D.minX + 3, y2, D.minZ + 3, { alongX: false, length: 5, lit: true });
  furnishConsole(kit, D.minX + 3, y2, D.maxZ - 7, { alongX: false, length: 5, lit: true });
  furnishTable(kit, D.minX + 10, y2, D.minZ + 8, { w: 4, d: 3 });
  furnishCrateShelf(kit, D.maxX - 5, y2, D.maxZ - 3, { alongX: true, length: 4 });

  return hall;
}

// --------- 8. Substation, Fuel Depot, Bunker, Yard Props, Wreck & Perimeter

function buildYardAndPerimeter(kit) {
  const rng = seededRandom(0xB07EA115);

  // Concrete industrial casting plaza & jeep motor apron (respecting roads!)
  const paintDryConcrete = (x0, z0, x1, z1, mat = CONCRETE) => {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if (kit.isRoad(x, z, 0) || kit.isWater(x, z)) continue;
        kit.paint(x, z, mat);
      }
    }
  };
  paintDryConcrete(704, 747, 756, 785, CONCRETE); // central yard & Flag G casting plaza
  paintDryConcrete(736, 785, 753, 813, CONCRETE); // jeep apron & dispatch approach
  paintDryConcrete(684, 786, 730, 816, CONCRETE); // ore-yard & crane apron
  // Painted pale concrete striping framing flag-G-jeep pad (741..748, 789..796)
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

  // High-Voltage Foundry Substation (west of Blast Furnace Hall) + overhead cable anchor masts
  const sub = FOUNDRY_LAYOUT.substation;
  transformerRack(kit, sub.x, sub.z, { alongX: false, bays: 3 });
  // Horizontal overhead steel power conductors linking substation busbar straight into hall west wall (0 pins!)
  for (const cz of [sub.z - 2, sub.z + 2]) {
    kit.box(sub.x + 2, sub.cableY0, cz, sub.cableTargetX - 1, sub.cableY0, cz, METAL);
    const g = kit.top(681, cz);
    kit.box(681, g + 1, cz, 681, sub.cableY0, cz, METAL);
  }

  // Twin Horizontal Arctic Fuel/Heating Oil Tanks in low concrete containment berm (west yard)
  const ftY = kit.maxTop(665, 758, 675, 770);
  kit.foundation(665, 758, 675, 770, ftY, CONCRETE, COBBLE_WALL, 6);
  kit.walls(665, 758, 675, 770, ftY + 1, ftY + 1, CONCRETE);
  kit.clear(675, ftY + 1, 763, 675, ftY + 1, 765); // entry gap
  fuelTankHoriz(kit, 670, 761, { alongX: true, length: 7, r: 1.5, floorY: ftY, mat: PALE });
  fuelTankHoriz(kit, 670, 767, { alongX: true, length: 7, r: 1.5, floorY: ftY, mat: PALE });

  // SW Fortified Concrete Watch Bunker guarding the west e-g road approach (660..670, 792..800)
  const bk = FOUNDRY_LAYOUT.bunker;
  concreteBunker(kit, bk.minX, bk.minZ, bk.maxX, bk.maxZ, {
    id: bk.id, flag: 'G', slits: ['w', 'n'], door: 'e',
    height: 4, parapet: true, snowCap: true, lights: true, hard: true,
  });

  // Smoking Ruined Military Supply Truck (ConquestAmbience dark smoke + embers anchor!)
  const wk = FOUNDRY_LAYOUT.wreck;
  wreckTruck(kit, wk.x, wk.z, { alongX: true, smoking: true, id: wk.id, floorY: wk.floorY });

  // Parked Arctic Utility Snowplow Truck beside Dispatch Hall & Loading Platform
  arcticTruck(kit, 764, 811, { alongX: true, snowplow: true, colour: BUS_YELLOW });

  // Painted Arctic Shipping Containers (tactical cover & walk-through choke!)
  shippingContainer(kit, 685, 756, { alongX: true, length: 8, colour: TEAL_SIDING, stack: 2, snowTop: true });
  shippingContainer(kit, 685, 763, { alongX: true, length: 8, colour: TRUCK_RED, openEnds: true, stack: 1, snowTop: true });
  shippingContainer(kit, 769, 773, { alongX: false, length: 8, colour: YELLOW_SIDING, stack: 2, snowTop: true });
  shippingContainer(kit, 775, 774, { alongX: false, length: 7, colour: TEAL_SIDING, openEnds: true, stack: 1, snowTop: true });

  // Tactical Approach Cover (sandbags, Jersey barriers, timber stacks, crate clusters, hedgehogs)
  // Placed strictly clear of all roads, spawns, flag, cache, and jeep pad!
  sandbagLine(kit, [[703, 766], [707, 766], [707, 763]], { height: 2, snowCap: true, roadMargin: 2 });
  sandbagLine(kit, [[746, 764], [752, 764], [752, 761]], { height: 2, snowCap: true, roadMargin: 2 });
  sandbagNest(kit, 725, 786, { facing: '-z', snowCap: true, floorY: 34 });
  sandbagNest(kit, 761, 767, { facing: '-z', snowCap: true, floorY: 34 });
  concreteBarrier(kit, 704, 784, { alongX: true, length: 5, height: 2, floorY: 34 });
  concreteBarrier(kit, 722, 766, { alongX: true, length: 4, height: 2, floorY: 34 });
  concreteBarrier(kit, 748, 785, { alongX: true, length: 4, height: 2, floorY: 34 });
  concreteBarrier(kit, 757, 775, { alongX: false, length: 4, height: 2, floorY: 34 });
  // Grounded concrete & steel anti-vehicle bollards (zero diagonal pins!)
  for (const [bx, bz] of [[678, 788], [682, 788], [754, 748]]) {
    const g = kit.top(bx, bz);
    kit.box(bx, g + 1, bz, bx, g + 2, bz, CONCRETE);
    kit.set(bx, g + 2, bz, ACCENT);
  }
  supplyCrates(kit, 732, 747, { w: 2, d: 2, h: 2, floorY: 34, tarp: true });
  supplyCrates(kit, 752, 785, { w: 2, d: 2, h: 2, floorY: 34 });
  supplyCrates(kit, 727, 804, { w: 3, d: 2, h: 2, floorY: 34, tarp: true });
  timberStack(kit, 682, 771, { alongX: true, length: 6, rows: 2 });
  timberStack(kit, 771, 816, { alongX: true, length: 6, rows: 2 });

  // 4 Industrial Yard Floodlight Stanchions (sleek 0.25 m steel pole via foundrySteel + cagedLamp lantern!)
  const postLamps = [];
  for (const fl of FOUNDRY_LAYOUT.floodlights) {
    if (kit.isRoad(fl.x, fl.z, 1.5)) continue;
    const g = fl.baseY;
    kit.box(fl.x, g + 1, fl.z, fl.x, g + 7, fl.z, METAL);
    kit.set(fl.x, g + 8, fl.z, MC_GLOWSTONE);
    postLamps.push({ x: fl.x, y: g + 8, z: fl.z, mount: 'post', baseY: g });
    kit.recordLight({ x: fl.x, y: g + 8, z: fl.z, radius: 14, kind: 'floodlight' });
  }
  kit.feature('floodlights', { lamps: postLamps });

  // Industrial Concrete Perimeter Security Walls (auto-skips roads with 2.5 m clearance!)
  groundWall(kit, [[664, 720], [728, 720]], 3, CONCRETE, { gapEvery: 18, gapWidth: 4, cap: RUST, kind: 'factory wall', roadMargin: 2.5 });
  groundWall(kit, [[664, 720], [664, 755]], 3, CONCRETE, { gapEvery: 14, gapWidth: 3, cap: RUST, kind: 'factory wall', roadMargin: 2.5 });
  groundWall(kit, [[748, 718], [776, 718], [776, 742]], 3, CONCRETE, { gapEvery: 14, gapWidth: 3, cap: RUST, kind: 'factory wall', roadMargin: 2.5 });

  // Windward Snowdrift Banks along perimeter walls & outer yard edges
  snowDrift(kit, 665, 718, 726, 719, { height: 2, wallEdge: '+z' });
  snowDrift(kit, 672, 835, 770, 837, { height: 2, wallEdge: '-z', material: BB_SAND });
  snowDrift(kit, 782, 786, 784, 806, { height: 2, wallEdge: '-x' });

  // Organic Boreal Pine (height 10..13 -> half <= 2 -> 0 foliage pins!) & Nordic Granite Boulders
  const fringePines = [
    [656, 706, 12], [664, 704, 13], [674, 706, 11], [688, 704, 12], [702, 706, 13],
    [718, 704, 12], [732, 706, 11], [774, 706, 13], [786, 712, 12], [798, 706, 13],
    [656, 728, 11], [656, 748, 12], [656, 768, 13], [656, 814, 12], [662, 842, 13],
    [680, 846, 12], [704, 846, 13], [728, 846, 11], [752, 846, 12], [796, 766, 13],
    [798, 786, 12], [796, 804, 11],
  ];
  for (const [px, pz, h] of fringePines) {
    if (px < BOX.minX + 3 || px > BOX.maxX - 3 || pz < BOX.minZ + 3 || pz > BOX.maxZ - 3) continue;
    nordicPine(kit, px, pz, h, rng, { snowCap: false });
  }
  const fringeBoulders = [
    [658, 716], [696, 712], [766, 710], [792, 756], [790, 778], [792, 796],
    [664, 836], [692, 842], [740, 842], [766, 844],
  ];
  for (const [bx, bz] of fringeBoulders) {
    graniteBoulder(kit, bx, bz, rng, { snow: false });
  }
}

// --------------------------------------------------------------- site entry

/** Build Flag G: Borealis Foundry strictly inside SITE_BOXES.foundry. */
export function buildFoundry(kit) {
  buildBlastFurnaceHall(kit);
  buildChimneysAndFlues(kit);
  buildEastBoilerAnnex(kit);
  buildSilosAndConveyor(kit);
  // Rail yard bed FIRST so rail-yard portal gantry legs ground solidly on top of it (0 pins!)
  buildRailYard(kit);
  buildOreYardAndCranes(kit);
  buildDispatchHall(kit);
  buildYardAndPerimeter(kit);
}
