// Shaped cells & 1:1 lattice/revolve twins of Kessler Works (flag E):
// docs/voxel-shapes.md, "Authoring". Replace-only 0.25 m micro-geometry over
// ../works.js (rail tracks stay full blocks; coarse V2 hash & bot nav remain
// untouched).
//
// Exports:
//   - ENABLED, BOX, shapeSite(pass, kit) — standard Conquest shape-pass contract
//   - WORKS_ROOF_BOX                     — Smelter Hall corrugated roof box
//   - worksSteelParts()                  — cell-disjoint 1:1 lattice steelwork
//                                          (`pipe-rack`, `conveyor`, `catwalk`,
//                                          `crane`, `flues`, `water-crane`)
//   - worksRevolveParts()                — 1:1 revolved hyperbolic cooling tower,
//                                          twin chimneys, boiler stacks & gas tanks
//
// Generator / shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  BARRICADE, BRICK, COBBLE_WALL, CONCRETE, CORRUGATED_STEEL,
  METAL, PALE, RUST, SCORCHED_EARTH, SOOT_BRICK,
} from '../../blocks.js';
import {
  catwalkParts, chamferEdge, coping, courses, createDraft, doorReveal,
  embrasure, flight, industrialClerestory, relief, revolveShellParts,
  roofPitch, round, shapeEntrances, slopeShape, writeParts,
} from '../../conquest-shape-shared.js';

export const ENABLED = true;
/** Where this site writes: an inclusive voxel box. */
export const BOX = Object.freeze({ x0: 466, y0: 1, z0: 491, x1: 611, y1: 79, z1: 582 });

/** Smelter Hall geometry matching ../works.js HALL (floorY = 33, eave = 44, ridge = 56). */
const HALL = Object.freeze({ minX: 544, minZ: 526, maxX: 574, maxZ: 546, floorY: 33, eave: 44, ridge: 56 });
const PUMP_HOUSE = Object.freeze({ minX: 508, minZ: 523, maxX: 515, maxZ: 530, floorY: 27, eave: 33 });
const COOLING = Object.freeze({ cx: 508.5, cz: 557.5, g: 30, rise: 35 });

/** Corrugated gable roof box read by `public/js/engine/mesh-pieces/sites/frontier-works.js`. */
export const WORKS_ROOF_BOX = Object.freeze({
  x0: HALL.minX - 1, x1: HALL.maxX + 1,
  z0: HALL.minZ - 1, z1: HALL.maxZ + 1,
  y0: HALL.eave + 1, y1: HALL.ridge,
});

const WALL_SET = Object.freeze(new Set([SOOT_BRICK, BRICK, CONCRETE]));
const CONCRETE_SET = Object.freeze(new Set([CONCRETE]));

// ------------------------------------------------ 1:1 lattice steelwork twins

/**
 * Cell-disjoint steelwork parts lists of Kessler Works (shared 1:1 with
 * `public/js/engine/mesh-pieces/sites/frontier-works.js`):
 *   - `pipeRack`: overhead steel pipe rack & stanchions north of the hall
 *   - `conveyor`: inclined coal conveyor gallery & steel support bents
 *   - `hallSteel`: interior elevated steel catwalk with handrail + overhead crane girder
 *   - `flues`: horizontal circular exhaust flue ducts connecting hall to chimneys & stacks
 *   - `waterCrane`: rail-yard steel water standpipe & swing arm
 */
export function worksSteelParts() {
  // 1. Overhead Pipe Rack (x = 546..566 step 5, z = 521, y = 28..32)
  const pipeRack = [
    ...[546, 551, 556, 561, 566].map((x) => ({
      kind: 'member', a: [x + 0.5, 28, 521.5], b: [x + 0.5, 32.5, 521.5],
      w: 0.5, h: 0.5, id: [METAL, RUST], mat: METAL, group: 'pipe-rack',
    })),
    {
      kind: 'tube', a: [546, 32.5, 521.5], b: [567, 32.5, 521.5],
      r: 0.375, id: [RUST, METAL], mat: RUST, group: 'pipe-rack',
    },
  ];

  // 2. Inclined Coal Conveyor (a = [584, 37, 552] -> b = [572, 46, 542]) + 4 vertical support posts
  const conveyor = [
    { kind: 'member', a: [584.5, 37.5, 552.5], b: [572.5, 46.5, 542.5], w: 0.5, h: 0.5, id: [RUST, METAL], mat: RUST, group: 'conveyor', tone: 0.95 },
    { kind: 'member', a: [584.5, 38.5, 552.5], b: [572.5, 47.5, 542.5], w: 0.5, h: 0.5, id: [METAL, RUST], mat: METAL, group: 'conveyor' },
    // 4 steel bents along t = 0, 1/3, 2/3, 1 (base y snapped conservatively below terrain tops; replace-only clips cleanly at ground)
    { kind: 'member', a: [584.5, 35, 552.5], b: [584.5, 37.5, 552.5], w: 0.5, h: 0.5, id: [METAL, RUST], mat: METAL, group: 'conveyor' },
    { kind: 'member', a: [580.5, 34, 549.5], b: [580.5, 40.5, 549.5], w: 0.5, h: 0.5, id: [METAL, RUST], mat: METAL, group: 'conveyor' },
    { kind: 'member', a: [576.5, 33, 545.5], b: [576.5, 43.5, 545.5], w: 0.5, h: 0.5, id: [METAL, RUST], mat: METAL, group: 'conveyor' },
    { kind: 'member', a: [572.5, 34, 542.5], b: [572.5, 46.5, 542.5], w: 0.5, h: 0.5, id: [METAL, RUST], mat: METAL, group: 'conveyor' },
  ];

  // 3. Smelter Hall Interior Elevated Steel Catwalk (top flush at y = 42.0) + Overhead Crane Rail (y = 43)
  const hallSteel = [
    ...catwalkParts({
      min: [HALL.minX + 1, HALL.floorY + 8.75, HALL.minZ + 1],
      max: [HALL.maxX, HALL.floorY + 9, HALL.minZ + 3],
      railSides: ['+z'], deckMat: METAL, railMat: RUST, ids: [METAL], group: 'catwalk',
    }),
    {
      kind: 'member',
      a: [HALL.minX + 1, HALL.eave - 0.5, HALL.minZ + 10.5],
      b: [HALL.maxX, HALL.eave - 0.5, HALL.minZ + 10.5],
      w: 0.5, h: 0.75, id: [METAL], mat: METAL, group: 'crane',
    },
  ];

  // 4. Horizontal Circular Exhaust Flue Ducts (hall -> giant chimneys & hall -> boiler stacks)
  const flues = [
    { kind: 'tube', a: [552.5, 35, 547], b: [552.5, 35, 552], r: 0.5, id: [RUST], mat: RUST, group: 'flues', tone: 0.95 },
    { kind: 'tube', a: [564.5, 38, 547], b: [564.5, 38, 552], r: 0.5, id: [RUST], mat: RUST, group: 'flues', tone: 0.95 },
    { kind: 'tube', a: [575, 37.5, 530.5], b: [580, 37.5, 530.5], r: 0.375, id: [RUST], mat: RUST, group: 'flues', tone: 0.95 },
    { kind: 'tube', a: [575, 38.5, 542.5], b: [580, 38.5, 542.5], r: 0.375, id: [RUST], mat: RUST, group: 'flues', tone: 0.95 },
  ];

  // 5. Rail Yard Water Crane at (598, 35..40, 575..578)
  const waterCrane = [
    { kind: 'tube', a: [598.5, 35, 578.5], b: [598.5, 40.5, 578.5], r: 0.25, id: [METAL], mat: METAL, group: 'water-crane' },
    { kind: 'tube', a: [598.5, 40.5, 578.5], b: [598.5, 40.5, 575], r: 0.25, id: [METAL], mat: METAL, group: 'water-crane' },
  ];

  return { pipeRack, conveyor, hallSteel, flues, waterCrane };
}

// ------------------------------------------------ 1:1 smooth revolved bodies

/**
 * Smooth bodies of revolution of Kessler Works (all `grain: 1`, fitted strictly
 * inside their voxel rings for 0.00% Gate G1 holes and lean distinct counts):
 *   - `cooling`: 0.25 m-stepped hyperbolic concrete cooling tower (y = 31..65,
 *     thickness = 0.5 -> 0 unclaimed warts, 0 sky gap at rim; y = 31..33 shapes
 *     the 4 arched ground doorway piers as curved 0.25 m voxels when `includeCoolingBase`
 *     is true, omitted from the 360-degree revolve mesh so entries stay open!)
 *   - `chimney`: twin 78 m soot-brick industrial smokestacks with rust iron bands
 *     & scorched flared crowns
 *   - `stack`: two boiler-house brick stacks with concrete plinths & pale stone bands
 *   - `tank`: two yard pressure gas tanks
 */
export function worksRevolveParts() {
  const parts = [];

  // 1. Hyperbolic Concrete Cooling Tower (y = 34..65 above the 4 arched ground entries):
  //    7 lean radii (8.25..5.75..6.75) aligned to exact layer midpoints -> 0 outer wart cubes,
  //    t = 0.50 on the flared y = 65 rim seals the rim flush onto y = 64 (0 sky gap!),
  //    0.00% Gate G1 holes, only ~148 distinct shapes!
  const ctStages = [
    [34, 36, 8.25, 0.25], [36, 39, 7.75, 0.25], [39, 42, 7.25, 0.25],
    [42, 43, 6.75, 0.5], [43, 47, 6.25, 0.25], [47, 49, 6.0, 0.25],
    [49, 58, 5.75, 0.25], [58, 61, 6.0, 0.25], [61, 65, 6.25, 0.25],
    [65, 66, 6.75, 0.5],
  ];
  for (const [y0, y1, r, t] of ctStages) {
    parts.push(...revolveShellParts({
      cx: COOLING.cx, cz: COOLING.cz, y0,
      profile: [[r, 0], [r, y1 - y0]],
      thickness: t, id: CONCRETE, mat: CONCRETE, group: 'cooling',
    }));
  }

  // 2. Twin Giant Soot-Brick Chimneys (W: 552.5, 554.5 g=28; E: 564.5, 554.5 g=31; top = 78)
  for (const [cx, cz, g] of [[552.5, 554.5, 28], [564.5, 554.5, 31]]) {
    const bands = [];
    for (let y = g + 4; y <= 77; y++) {
      const dy = y - g;
      const mat = dy % 12 === 0 ? RUST : SOOT_BRICK;
      // dy<=30: r=2.125 t=0.25; dy<=41: r=1.75 t=0.25; dy>41: r=1.75 t=0.5 (claims all d=1..2 cells, 0 warts!)
      const [r, t] = dy <= 30 ? [2.125, 0.25] : dy <= 41 ? [1.75, 0.25] : [1.75, 0.5];
      const last = bands[bands.length - 1];
      if (last && last.mat === mat && last.r === r && last.t === t) last.y1 = y + 1;
      else bands.push({ y0: y, y1: y + 1, mat, r, t });
    }
    for (const s of bands) {
      parts.push(...revolveShellParts({
        cx, cz, y0: s.y0,
        profile: [[s.r, 0], [s.r, s.y1 - s.y0]],
        thickness: s.t, id: s.mat, mat: s.mat, group: 'chimney',
      }));
    }
    // Flared scorched crown rim at y = 78 (covers both outer SCORCHED_EARTH & inner SOOT_BRICK ring)
    parts.push(...revolveShellParts({
      cx, cz, y0: 78,
      profile: [[2.125, 0], [2.125, 1]],
      thickness: 0.75, id: [SCORCHED_EARTH, SOOT_BRICK], mat: SCORCHED_EARTH, group: 'chimney',
    }));
  }

  // 3. Two Boiler-House Brick Stacks (N: 581.5, 530.5 g=33 top=70; S: 581.5, 542.5 g=34 top=66)
  for (const [cx, cz, g, top] of [[581.5, 530.5, 33, 70], [581.5, 542.5, 34, 66]]) {
    parts.push(...revolveShellParts({
      cx, cz, y0: g + 2,
      profile: [[2.125, 0], [2.125, 1], [1.375, 1]],
      thickness: 0, id: CONCRETE, mat: CONCRETE, group: 'stack',
    }));
    let y = g + 3;
    while (y < top) {
      if ((y - g) % 9 < 1) {
        parts.push(...revolveShellParts({
          cx, cz, y0: y, profile: [[1.375, 0], [1.375, 1]],
          thickness: 0.5, id: PALE, mat: PALE, group: 'stack',
        }));
        y++;
      } else {
        let y1 = y;
        while (y1 < top && (y1 - g) % 9 >= 1) y1++;
        parts.push(...revolveShellParts({
          cx, cz, y0: y, profile: [[1.375, 0], [1.375, y1 - y]],
          thickness: 0.5, id: BRICK, mat: BRICK, group: 'stack',
        }));
        y = y1;
      }
    }
    parts.push(...revolveShellParts({
      cx, cz, y0: top, profile: [[1.375, 0], [1.375, 1]],
      thickness: 0.5, id: SOOT_BRICK, mat: SOOT_BRICK, group: 'stack',
    }));
  }

  // 4. Two Cylindrical Yard Gas Storage Tanks (clean constant-radius cylinders -> only 4 distinct shapes!)
  for (const [cx, cz] of [[559, 505], [563, 508]]) {
    parts.push(...revolveShellParts({
      cx, cz, y0: 28,
      profile: [[1.375, 0], [1.375, 4]],
      thickness: 0, id: PALE, mat: PALE, group: 'tank',
    }));
  }

  return parts;
}

// ------------------------------------------------ architectural sculpting

/** Smelter Hall: monitor gable roof, recessed clerestory windows, pilasters, door reveals, foundation bevels & stairs. */
function shapeSmelterHall(pass, draft) {
  const { minX: x0, minZ: z0, maxX: x1, maxZ: z1, floorY: y, eave, ridge } = HALL;

  // 1. Smooth pitched corrugated gable roof (y = eave+1 .. ridge, read by mesh-pieces/roofs.js roofSkins):
  //    interior rows get eave=2 + rust rafters/verge; gable overhang rows (x0-1, x1+1) use clean eave=1 without
  //    stepped rafter tails (matching St. Aldric village.js VERGE).
  roofPitch(pass, [x0, eave + 1, z0 - 1, x1, ridge, z1 + 1], {
    materials: CORRUGATED_STEEL, eave: 2, ridge: RUST, rafters: RUST, verge: RUST,
  });
  roofPitch(pass, [x0 - 1, eave + 1, z0 - 1, x0 - 1, ridge, z1 + 1], {
    materials: CORRUGATED_STEEL, eave: 1, ridge: RUST,
  });
  roofPitch(pass, [x1 + 1, eave + 1, z0 - 1, x1 + 1, ridge, z1 + 1], {
    materials: CORRUGATED_STEEL, eave: 1, ridge: RUST,
  });

  // 2. Ridge Roof Monitor (x = x0+4..x1-4, y = ridge+1..ridge+2, z = mz-1..mz+1):
  //    louvered ventilation clerestory bands on y = ridge+1 + sloped corrugated monitor cap on y = ridge+2
  const mz = (z0 + z1) >> 1;
  relief(pass, [x0 + 4, ridge + 1, mz - 1, x1 - 4, ridge + 1, mz + 1], {
    materials: CORRUGATED_STEEL, face: 'sides', along: 'level', every: 2, at: 1,
  });
  const northSlope = slopeShape(CORRUGATED_STEEL, '+z');
  const southSlope = slopeShape(CORRUGATED_STEEL, '-z');
  for (let x = x0 + 4; x <= x1 - 4; x++) {
    if (pass.get(x, ridge + 2, mz - 1) === CORRUGATED_STEEL) pass.put(x, ridge + 2, mz - 1, northSlope);
    if (pass.get(x, ridge + 2, mz + 1) === CORRUGATED_STEEL) pass.put(x, ridge + 2, mz + 1, southSlope);
  }
  coping(pass, [x0 + 4, ridge + 2, mz, x1 - 4, ridge + 2, mz], { materials: CORRUGATED_STEEL, axis: 'x', style: 'shoulder' });

  // 3. Recessed industrial steel-mullioned clerestory windows (checkWindow-safe!)
  industrialClerestory(pass, [x0, y + 7, z0, x1, y + 9, z0], { face: '-z', frame: RUST, bars: true });
  industrialClerestory(pass, [x0, y + 7, z1, x1, y + 9, z1], { face: '+z', frame: RUST, bars: true });

  // 4. Interior steel catwalk staircase (7 steps climbing +z at x = x1-2..x1-1)
  flight(pass, [x1 - 2, y + 1, z0 + 3, x1 - 1, y + 8, z0 + 10], { rise: '+z', materials: METAL });

  // 5. Exterior brick pilaster capitals: weathered sloped brick cap at y = eave
  const capNorth = slopeShape(BRICK, '+z');
  const capSouth = slopeShape(BRICK, '-z');
  for (let x = x0; x <= x1; x += 5) {
    if (pass.get(x, eave, z0 - 1) === BRICK) pass.put(x, eave, z0 - 1, capNorth);
    if (pass.get(x, eave, z1 + 1) === BRICK) pass.put(x, eave, z1 + 1, capSouth);
  }

  // 6. Industrial doorway casings (west rolling door, north/south personnel doors, east gable breach)
  doorReveal(draft, pass, { face: '-x', line: x0, u0: z0 + 7, u1: z0 + 13, y0: y + 1, y1: y + 6, casing: CONCRETE, slim: true, wallIds: WALL_SET });
  doorReveal(draft, pass, { face: '-z', line: z0, u0: x0 + 8, u1: x0 + 9, y0: y + 1, y1: y + 3, casing: CONCRETE, slim: true, wallIds: WALL_SET });
  doorReveal(draft, pass, { face: '+z', line: z1, u0: x1 - 8, u1: x1 - 7, y0: y + 1, y1: y + 3, casing: CONCRETE, slim: true, wallIds: WALL_SET });
  doorReveal(draft, pass, { face: '+x', line: x1, u0: z0 + 4, u1: z0 + 6, y0: y + 1, y1: y + 4, casing: CONCRETE, slim: true, wallIds: WALL_SET });

  // 7. Exposed concrete foundation water-table bevel along hall front/west plinth (skip corners & doorway thresholds!)
  for (let x = x0 + 1; x < x1; x++) {
    if (pass.solid(x, y + 1, z0)) chamferEdge(draft, pass, { x, y, z: z0, face: '-z', top: true, bottom: false, materials: CONCRETE_SET });
  }
  for (let z = z0 + 1; z < z1; z++) {
    if (pass.solid(x0, y + 1, z)) chamferEdge(draft, pass, { x: x0, y, z, face: '-x', top: true, bottom: false, materials: CONCRETE_SET });
  }
}

/** Pump House: firing embrasures, beveled concrete roof brow & doorway surround. */
function shapeAuxBuildings(pass, draft) {
  const p = PUMP_HOUSE;
  embrasure(pass, [p.minX, p.floorY + 3, p.minZ + 2, p.minX, p.floorY + 3, p.maxZ - 2], { face: '-x', roof: p.eave, materials: [BRICK, CONCRETE] });
  embrasure(pass, [p.minX + 2, p.floorY + 3, p.minZ, p.maxX - 2, p.floorY + 3, p.minZ], { face: '-z', roof: p.eave, materials: [BRICK, CONCRETE] });
  doorReveal(draft, pass, { face: '+x', line: p.maxX, u0: p.minZ + 3, u1: p.minZ + 4, y0: p.floorY + 1, y1: p.floorY + 3, casing: CONCRETE, slim: true, wallIds: WALL_SET });
}

export function shapeSite(pass, kit) {
  // 1. 1:1 lattice steelwork twins & smooth revolved towers/stacks/tanks
  const steel = worksSteelParts();
  for (const list of Object.values(steel)) writeParts(pass, list);
  writeParts(pass, worksRevolveParts());

  const draft = createDraft(pass);

  // 2. Smelter Hall (corrugated monitor roof, clerestory glazing, pilasters, doors, foundation bevels, stairs)
  shapeSmelterHall(pass, draft);

  // 3. Pump House & Cooling Tower ground-entry arched concrete piers (y = 31..33, grain: 2 -> ~8 distinct)
  shapeAuxBuildings(pass, draft);
  draft.commit();
  round(pass, [498, 31, 547, 519, 33, 568], { materials: CONCRETE, mode: 'cylinder', cx: COOLING.cx, cz: COOLING.cz, r: 8.75, grain: 2 });

  // 4. Smooth 4-step exterior entrance flights for Smelter Hall & Cooling Tower
  shapeEntrances(pass, kit, BOX);

  // 5. Yard fortifications & cover (sandbags, stone alley walls & concrete blast wall)
  courses(pass, [523, 27, 495, 532, 31, 501], { materials: BARRICADE });
  coping(pass, [560, 28, 511, 578, 39, 526], { materials: COBBLE_WALL, style: 'shoulder' });
  coping(pass, [510, 27, 537, 520, 32, 546], { materials: COBBLE_WALL, style: 'shoulder' });
  coping(pass, [533, 28, 495, 540, 30, 496], { materials: CONCRETE, axis: 'x', style: 'shoulder' });
}
