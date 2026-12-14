// Shaped cells & 1:1 lattice/revolve parts of Mesa Radar (flag D, Redrock).
// Replace-only micro-geometry over ../radar.js (zero writes into air, zero
// writes outside BOX, preserves coarse V2 hashes, bot nav, ladder climb, and
// radar-mesa map event).
//
// Exports `RADAR_LAYOUT`, `radarRadomeParts()`, `radarSteel()`, and
// `RADAR_ROOF_BOXES` so `public/js/engine/mesh-pieces/sites/redrock-radar.js`
// draws smooth revolved geodesic radome, 1:1 steel lattice dish tower + planar
// surveillance array + tubular masts, and smooth corrugated barrel-vault
// Quonset roofs directly from the exact same twins (Gate G1).
//
// Generator / shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  BARRICADE, CONCRETE, CORRUGATED_STEEL, DUST_PLASTER, METAL, PALE, PLANK, RUST,
  SOOT_BRICK, TIMBER, TRUCK_RED,
} from '../../blocks.js';
import {
  Q, applyLatticeParts, blindWindow, coping, courses, createDraft, createShape, doorReveal,
  embrasure, flight, framedWindow, relief, revolveShellParts, shapeEntrances,
  shapeFromBoxes, snap, wallQ,
} from '../../conquest-shape-shared.js';
import { RADAR_SITE } from '../radar.js';

export const ENABLED = true;
/** Where this site writes: an inclusive voxel box. */
export const BOX = Object.freeze({ x0: 482, y0: 1, z0: 194, x1: 592, y1: 79, z1: 290 });

const [OPS, HUT1, HUT2, HUT3, GENERATOR] = RADAR_SITE.buildings;
const DOME = RADAR_SITE.dome;
const DISH = RADAR_SITE.landmarks.find((l) => l.id === 'mesa-radar-dish');
const SHEDS = Object.freeze([
  Object.freeze({ minX: 540, minZ: 218, maxX: 546, maxZ: 222, floorY: 33, eave: 36 }),
  Object.freeze({ minX: 550, minZ: 226, maxX: 556, maxZ: 230, floorY: 33, eave: 36 }),
]);

/** Fixed layout derived from ../radar.js. */
export const RADAR_LAYOUT = Object.freeze({
  dome: Object.freeze({ cx: DOME.x, cz: DOME.z, r: DOME.r, drum: DOME.drum, floorY: 33, eave: 38 }),
  dish: Object.freeze({ cx: Math.floor(DISH.x), cz: Math.floor(DISH.z), ground: 31, top: 50, rise: DISH.rise }),
  ops: Object.freeze({ ...OPS, floorY: 33, eave: 41 }),
  huts: Object.freeze([
    Object.freeze({ ...HUT1, floorY: 33, id: 'mesa-radar-barracks-1' }),
    Object.freeze({ ...HUT2, floorY: 33, id: 'mesa-radar-barracks-2' }),
    Object.freeze({ ...HUT3, floorY: 32, id: 'mesa-radar-barracks-3' }),
  ]),
  generator: Object.freeze({ ...GENERATOR, floorY: 33, eave: 38 }),
  sheds: SHEDS,
});

/** Inclusive boxes of the 3 corrugated Quonset barrel vaults for mesh-pieces/roofs.js. */
export const RADAR_ROOF_BOXES = Object.freeze(
  RADAR_LAYOUT.huts.map((h) => Object.freeze({
    id: h.id,
    x0: h.minX,
    y0: h.floorY + 3,
    z0: h.minZ,
    x1: h.maxX,
    y1: h.floorY + 8,
    z1: h.maxZ,
  })),
);

// ------------------------------------------------ 1:1 parts lists (collision twin + mesh pieces)

/**
 * Smooth revolved geodesic radome (`y = 37..46`): upper concrete drum belt
 * (`y = 38`), graduated geodesic rings (`y = 39..43`) and smooth spherical
 * crown (`y = 44..46`) calibrated strictly inside the voxel shell envelope so
 * Gate G1 holds at ~0.00% holes, 0 orphans, and 0 unshaped outer cubes, while
 * keeping distinct shapes lean. The lower drum (`y = 34..36`) reuses the exact
 * `r = 6.875` ring twin (+0 distinct shapes!) so the doorway stays open.
 */
/**
 * Smooth revolved geodesic radome (`y = 37..46`) for `revolve.drawParts`:
 * continuous sloped geodesic profile from `y = 40` (`6.875 -> 6.625 -> 6.0 ->
 * 5.25 -> 4.375 -> 2.625 -> 0`) with zero horizontal wedding-cake shelves.
 * On `y = 40` (`0.25 m` total taper), `radomeTwinParts()` uses the exact
 * midpoint vertical ring `r = 6.75` (±0.125 m max deviation -> 0.00% B holes,
 * saving ~36 distinct shapes!) while the visual dome stays 100% continuous.
 */
export function radarRadomeParts(layout = RADAR_LAYOUT) {
  const { cx, cz, floorY, drum } = layout.dome;
  const eave = floorY + drum; // 38
  const rev = (y0, profile, thickness, id, mat) => revolveShellParts({
    cx, cz, y0, profile, thickness, section: 'round', grain: 1, id, mat, group: 'radome',
  });
  return [
    ...rev(eave - 1, [[6.875, 0], [6.875, 1]], 0.25, [PALE], PALE),
    ...rev(eave, [[6.875, 0], [6.875, 1]], 0.25, [CONCRETE, PLANK], CONCRETE),
    ...rev(eave + 1, [[6.875, 0], [6.875, 1]], 0.25, [PALE], PALE),
    ...rev(eave + 2, [
      [6.875, 0],
      [6.625, 1],
      [6.0, 2],
      [5.875, 2.25],
      [5.25, 3],
      [4.375, 4],
      [2.625, 5],
    ], 0.25, [PALE], PALE),
    ...rev(eave + 7, [[2.625, 0], [2.125, 0.5], [1.25, 1.0], [0, 1.0]], 0, [PALE], PALE),
  ];
}

/** Collision twin for the radome (matches `radarRadomeParts` within <= 0.125 m everywhere; uses midpoint r=6.75 on y=40 to stay lean on distinct shapes). */
function radomeTwinParts(layout = RADAR_LAYOUT) {
  const { cx, cz, floorY, drum } = layout.dome;
  const eave = floorY + drum; // 38
  const rev = (y0, profile, thickness, id, mat) => revolveShellParts({
    cx, cz, y0, profile, thickness, section: 'round', grain: 1, id, mat, group: 'radome',
  });
  return [
    ...rev(floorY + 1, [[6.875, 0], [6.875, 3]], 0.25, [CONCRETE, PALE], CONCRETE),
    ...rev(eave - 1, [[6.875, 0], [6.875, 1]], 0.25, [PALE], PALE),
    ...rev(eave, [[6.875, 0], [6.875, 1]], 0.25, [CONCRETE, PLANK], CONCRETE),
    ...rev(eave + 1, [[6.875, 0], [6.875, 1]], 0.25, [PALE], PALE),
    ...rev(eave + 2, [[6.75, 0], [6.75, 1]], 0.25, [PALE], PALE),
    ...rev(eave + 3, [
      [6.625, 0],
      [6.0, 1],
      [5.875, 1.25],
      [5.25, 2],
      [4.375, 3],
      [2.625, 4],
    ], 0.25, [PALE], PALE),
    ...rev(eave + 7, [[2.625, 0], [2.125, 0.5], [1.25, 1.0], [0, 1.0]], 0, [PALE], PALE),
  ];
}

/**
 * Non-overlapping steelwork parts lists of Mesa Radar, shared 1:1 between
 * `shapeSite` (collision twin via `writeParts`) and `redrock-radar.js`
 * (`drawPartsSteps`):
 *  - `dish`: stepped 4-leg surveillance tower (vertical leg runs for ultra-lean
 *    distinct count!), 4 open Warren-truss ring girders with uniform 45° web
 *    braces, flush top platform & perimeter handrail, tilted open-louver planar
 *    radar array, rear tubular antenna mast, and sculpted red aviation beacon.
 *  - `masts`: ops-block rooftop whip antenna, interior hatch pole, generator
 *    cylindrical exhaust stack, and open-shed slim corner posts.
 */
export function radarSteel(layout = RADAR_LAYOUT) {
  const D = layout.dish;
  const cx = D.cx + 0.5, cz = D.cz + 0.5;
  const g = D.ground, top = D.top;
  const deckY = top + 1; // 51

  const steel = { id: [METAL, RUST], mat: METAL, group: 'dish' };
  const rust = { id: [RUST, METAL], mat: RUST, group: 'dish', tone: 0.95 };
  const pale = { id: [PALE, METAL], mat: PALE, group: 'dish' };
  const dish = [];

  // 1. Four continuous tapered Eiffel-style steel legs (zero floating steps or sticking-up stubs!)
  //    Matching 1:4 diagonal knees at y=35->39 (±3->±2) and y=45->47 (±2->±1.5) meeting ±1.375->±1.0 into y=47 ring!
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const pt = (out, yy) => [snap(cx + sx * out), snap(yy), snap(cz + sz * out)];
    dish.push(
      { kind: 'member', a: pt(3, g + 3), b: pt(3, g + 4), w: 0.5, h: 0.5, up: [0, 0, 1], ...steel },
      { kind: 'member', a: pt(3, g + 4), b: pt(2, g + 8), w: 0.5, h: 0.5, up: [0, 1, 0], ...steel },
      { kind: 'member', a: pt(2, g + 8), b: pt(2, g + 14), w: 0.5, h: 0.5, up: [0, 0, 1], ...steel },
      { kind: 'member', a: pt(2, g + 14), b: pt(1.5, g + 16), w: 0.5, h: 0.5, up: [0, 1, 0], ...steel },
      { kind: 'member', a: pt(1.5, g + 16), b: pt(1, g + 17), w: 0.5, h: 0.5, up: [0, 1, 0], ...steel },
      { kind: 'member', a: pt(1, g + 17), b: pt(1, deckY), w: 0.5, h: 0.5, up: [0, 0, 1], ...steel },
    );
  }

  // 2. Four open Warren-truss ring girders (y = 35, 39, 43, 47) with uniform 1 m diagonal web panels
  const ringSpecs = [
    [g + 4, 3],   // y=35
    [g + 8, 2],   // y=39
    [g + 12, 2],  // y=43
    [g + 16, 1],  // y=47
  ];
  for (const [ry, half] of ringSpecs) {
    const low = ry + 0.125, high = ry + 0.875;
    const panels = half * 2; // exact 1.0 m square panels -> 45° braces reuse 2 canonical shapes!
    for (const side of [0, 1, 2, 3]) {
      const at = (s, yy) => (side < 2 ? [snap(cx + s), yy, snap(cz + (side ? half : -half))] : [snap(cx + (side === 3 ? half : -half)), yy, snap(cz + s)]);
      const plane = side < 2 ? [0, 0, 1] : [1, 0, 0];
      dish.push({ kind: 'member', a: at(-half, low), b: at(half, low), w: 0.25, h: 0.25, ...steel });
      dish.push({ kind: 'member', a: at(-half, high), b: at(half, high), w: 0.25, h: 0.25, ...rust });
      for (let i = 0; i < panels; i++) {
        const s0 = -half + i, s1 = s0 + 1;
        const rising = (i + side) & 1;
        dish.push({
          kind: 'brace',
          a: at(s0, rising ? low : high),
          b: at(s1, rising ? high : low),
          w: 0.25, h: 0.25, up: plane, ...rust,
        });
      }
    }
  }

  // 3. Flush head platform (y = 51.75..52.0 so ladder landing (571, 51, 266) is 100% flush!)
  dish.push({
    kind: 'platform',
    min: [D.cx - 2, deckY + 0.75, D.cz - 2],
    max: [D.cx + 3, deckY + 1, D.cz + 3],
    id: [METAL], mat: METAL, group: 'dish',
  });
  // SE ladder-approach catwalk plates (explicitly skipping protected ladder cell (571, 51, 266) -> 0 refusals!)
  dish.push({
    kind: 'platform',
    min: [D.cx + 3, deckY + 0.75, D.cz + 2],
    max: [D.cx + 5, deckY + 1, D.cz + 3],
    id: [METAL], mat: METAL, group: 'dish',
  });
  dish.push({
    kind: 'platform',
    min: [D.cx + 3, deckY + 0.75, D.cz + 3],
    max: [D.cx + 4, deckY + 1, D.cz + 4],
    id: [METAL], mat: METAL, group: 'dish',
  });

  // 4. Open steel perimeter handrail at y = 52 (stopping cleanly at SE gap (cx+2, 52, cz+2))
  const e = 0.125;
  const rx0 = D.cx - 2 + e, rx1 = D.cx + 3 - e;
  const rz0 = D.cz - 2 + e, rz1 = D.cz + 3 - e;
  const railY = deckY + 1;
  dish.push({
    kind: 'rail',
    path: [
      [rx1, railY, D.cz + 1.875],
      [rx1, railY, rz0],
      [rx0, railY, rz0],
      [rx0, railY, rz1],
      [D.cx + 1.875, railY, rz1],
    ],
    closed: false,
    rails: [0.375, 0.75],
    w: 0.25,
    postEvery: 1,
    postH: 0.875,
    id: [METAL], mat: METAL, group: 'dish',
  });

  // 5. Tilted planar surveillance radar array (y = 53..57, z = 259..267)
  //    Exact 1:2 plane x(y) = (D.cx - 0.75) + 0.5 * (y - 53.5) passes dead center through every voxel!
  const ay0 = deckY + 2; // 53
  const xAt = (yy) => snap(D.cx - 0.75 + 0.5 * (yy - (ay0 + 0.5)));
  const zMin = D.cz - 4 + 0.125;
  const zMax = D.cz + 5 - 0.125;

  dish.push({
    kind: 'member',
    a: [xAt(ay0 + 0.5), ay0 + 0.375, zMin],
    b: [xAt(ay0 + 0.5), ay0 + 0.375, zMax],
    w: 0.25, h: 0.25, up: [0, 1, 0], ...steel, id: [METAL],
  });
  dish.push({
    kind: 'member',
    a: [xAt(ay0 + 4.5), ay0 + 4.625, zMin],
    b: [xAt(ay0 + 4.5), ay0 + 4.625, zMax],
    w: 0.25, h: 0.25, up: [0, 1, 0], ...steel, id: [METAL],
  });
  for (const ez of [D.cz - 4 + 0.375, D.cz + 5 - 0.375]) {
    dish.push({
      kind: 'member',
      a: [xAt(ay0 + 0.5), ay0 + 0.375, ez],
      b: [xAt(ay0 + 4.5), ay0 + 4.625, ez],
      w: 0.25, h: 0.25, up: [0, 0, 1], ...steel, id: [METAL],
    });
  }
  // Open louvered horizontal pale reflector ribs (2 per metre -> crisp see-through surveillance array!)
  for (const ry of [ay0 + 1.125, ay0 + 1.625, ay0 + 2.125, ay0 + 2.625, ay0 + 3.125, ay0 + 3.625]) {
    dish.push({
      kind: 'member',
      a: [xAt(ry), ry, D.cz - 3 + 0.125],
      b: [xAt(ry), ry, D.cz + 4 - 0.125],
      w: 0.25, h: 0.25, up: [0, 1, 0], ...pale, id: [PALE, METAL],
    });
  }
  for (const dz of [-2, 0, 2]) {
    const sz = D.cz + dz + 0.5;
    dish.push({
      kind: 'member',
      a: [xAt(ay0 + 0.5), ay0 + 0.375, sz],
      b: [xAt(ay0 + 4.5), ay0 + 4.625, sz],
      w: 0.25, h: 0.25, up: [0, 0, 1], ...steel, id: [METAL, PALE],
    });
  }

  // 6. Rear tubular antenna mast (x = cx + 1, y = 53..58) + sculpted red beacon (y = 58)
  const mx = D.cx + 1.5, mz = D.cz + 0.5;
  dish.push({
    kind: 'tube',
    a: [mx, ay0, mz],
    b: [mx, g + D.rise + 1, mz],
    r: 0.25, sides: 8, id: [METAL], mat: METAL, group: 'dish',
  });
  dish.push({
    kind: 'tube',
    a: [mx, g + D.rise + 1, mz],
    b: [mx, g + D.rise + 1.75, mz],
    r: 0.25, sides: 8, id: [TRUCK_RED], mat: TRUCK_RED, group: 'dish',
  });

  // --- Secondary masts, generator exhaust stack, and open-shed posts (cell-disjoint from dish) ---
  // Note: r=0.125 vertical tubes sit on sub-voxel center (x+0.375, z+0.375) so sub-voxel (1,1) hits dead-on (0% G1 holes!).
  const masts = [];
  const O = layout.ops;
  const G = layout.generator;

  // Ops-block rooftop whip antenna (504, 43..49, 262)
  masts.push({
    kind: 'tube',
    a: [O.maxX - 2 + 0.375, O.eave + 2, O.maxZ - 2 + 0.375],
    b: [O.maxX - 2 + 0.375, O.eave + 9, O.maxZ - 2 + 0.375],
    r: 0.125, sides: 8, id: [METAL], mat: METAL, group: 'masts',
  });
  // Ops-block interior upper-floor ladder pole (494, 38..41, 252)
  masts.push({
    kind: 'tube',
    a: [O.minX + 2 + 0.375, O.floorY + 5, O.minZ + 2 + 0.375],
    b: [O.minX + 2 + 0.375, O.eave + 1, O.minZ + 2 + 0.375],
    r: 0.125, sides: 8, id: [METAL], mat: METAL, group: 'masts',
  });
  // Generator shed cylindrical steel exhaust stack (550, 39..42, 278)
  masts.push({
    kind: 'tube',
    a: [G.maxX - 1.5, G.eave + 1, G.maxZ - 1.5],
    b: [G.maxX - 1.5, G.eave + 5, G.maxZ - 1.5],
    r: 0.375, sides: 10, id: [METAL], mat: METAL, group: 'masts',
  });
  // Open-shed slim timber corner posts (0.5 m square)
  for (const s of layout.sheds) {
    for (const [px, pz] of [[s.minX, s.minZ], [s.maxX, s.minZ], [s.minX, s.maxZ], [s.maxX, s.maxZ]]) {
      masts.push({
        kind: 'member',
        a: [px + 0.5, s.floorY + 1, pz + 0.5],
        b: [px + 0.5, s.eave + 1, pz + 0.5],
        w: 0.5, h: 0.5, up: [0, 0, 1],
        id: [TIMBER], mat: TIMBER, group: 'masts',
      });
    }
  }

  return { dish, masts };
}

// ------------------------------------------------ canonical micro-shapes

const SHED_DECK_PLAIN = shapeFromBoxes([[0, 0, 0, 4, 2, 4, CORRUGATED_STEEL]]);
const SHED_DECK_RIB = shapeFromBoxes([
  [0, 0, 0, 4, 2, 4, CORRUGATED_STEEL],
  [1, 2, 0, 3, 3, 4, RUST],
]);
const SHED_EAVE_CACHE = new Map();
function shedEaveShape(outMask) {
  let s = SHED_EAVE_CACHE.get(outMask);
  if (s) return s;
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) for (let iy = 0; iy <= 1; iy++) for (let ix = 0; ix < Q; ix++) {
    const outerX = ((outMask & 1) && ix === 0) || ((outMask & 2) && ix === Q - 1);
    const outerZ = ((outMask & 4) && iz === 0) || ((outMask & 8) && iz === Q - 1);
    if (iy === 1 && (outerX || outerZ)) continue;
    cells[ix + Q * (iy + Q * iz)] = iy === 0 && (outerX || outerZ) ? RUST : CORRUGATED_STEEL;
  }
  s = createShape(Q, cells);
  SHED_EAVE_CACHE.set(outMask, s);
  return s;
}

const BLAST_X_LOW = shapeFromBoxes([[0, 0, 0, 4, 2, 4, CONCRETE], [0, 2, 1, 4, 4, 3, CONCRETE]]);
const BLAST_X_TOP = shapeFromBoxes([[0, 0, 1, 4, 3, 3, CONCRETE]]);
const BLAST_Z_LOW = shapeFromBoxes([[0, 0, 0, 4, 2, 4, CONCRETE], [1, 2, 0, 3, 4, 4, CONCRETE]]);
const BLAST_Z_TOP = shapeFromBoxes([[1, 0, 0, 3, 3, 4, CONCRETE]]);

/** Tapered upper wing tips of the interior radome dish (y = 44) so they stay cleanly enclosed inside the curved dome shell. */
const INNER_DISH_TIP_W = shapeFromBoxes([[2, 0, 0, 4, 2, 4, RUST]]);
const INNER_DISH_TIP_E = shapeFromBoxes([[0, 0, 0, 2, 2, 4, RUST]]);

// ------------------------------------------------ building shapers

/**
 * Quonset barracks hut: smooth 0.25 m half-barrel corrugated vault along X
 * (directly compatible with `roofSkins` in mesh-pieces/roofs.js, only ~14
 * distinct shapes reused identically across all 3 huts!), chamfered curb,
 * and framed gable doorways + overhead louver vents.
 */
function shapeQuonsetHut(pass, draft, hut) {
  const { minX: x0, maxX: x1, minZ: z0, maxZ: z1, floorY: y } = hut;
  const cz = (z0 + z1 + 1) / 2;

  const sliceCache = new Map();
  for (let z = z0 + 1; z <= z1 - 1; z++) {
    for (let yy = y + 3; yy <= y + 7; yy++) {
      const key = `${z - z0},${yy - y}`;
      let shape = sliceCache.get(key);
      if (shape === undefined) {
        const grid = new Uint8Array(Q ** 3);
        let filled = 0;
        for (let iz = 0; iz < Q; iz++) {
          const pz = z + (iz + 0.5) / Q;
          const u = pz - cz;
          // Smooth quadratic barrel-vault arch peaking at y+7.25 (eliminates the y+7 ridge fin!)
          const outerY = y + 7.25 - 0.2 * u * u;
          const innerY = outerY - 0.875;
          for (let iy = 0; iy < Q; iy++) {
            const py = yy + (iy + 0.5) / Q;
            if (py <= outerY && py >= innerY) {
              for (let ix = 0; ix < Q; ix++) grid[ix + Q * (iy + Q * iz)] = CORRUGATED_STEEL;
              filled += Q;
            }
          }
        }
        shape = filled ? createShape(Q, grid) : null;
        sliceCache.set(key, shape);
      }
      if (!shape) continue;
      for (let x = x0; x <= x1; x++) {
        if (pass.get(x, yy, z) === CORRUGATED_STEEL) pass.put(x, yy, z, shape);
      }
    }
  }

  coping(pass, [x0 + 1, y + 1, z0, x1 - 1, y + 1, z0], { materials: CORRUGATED_STEEL, axis: 'x', style: 'shoulder' });
  coping(pass, [x0 + 1, y + 1, z1, x1 - 1, y + 1, z1], { materials: CORRUGATED_STEEL, axis: 'x', style: 'shoulder' });

  const midZ = z0 + Math.floor((z1 - z0) / 2);
  const plasterOnly = new Set([DUST_PLASTER]);
  for (const [face, gx] of [['-x', x0], ['+x', x1]]) {
    doorReveal(draft, pass, {
      face, line: gx, u0: midZ - 1, u1: midZ, y0: y + 1, y1: y + 3,
      casing: METAL, slim: true, wallIds: plasterOnly,
    });
    blindWindow(draft, pass, {
      face, line: gx, u0: midZ, u1: midZ, y0: y + 5, y1: y + 5,
      frame: RUST, backing: SOOT_BRICK,
    });
  }
}

/** Two-storey concrete Operations Block (hard point). */
function shapeOpsBlock(pass, draft, ops) {
  const { minX: x0, maxX: x1, minZ: z0, maxZ: z1, floorY: y, eave } = ops;
  const mx = (x0 + x1) >> 1, mz = (z0 + z1) >> 1;

  // Horizontal concrete formwork lift seams on straight walls (4 canonical shapes total!)
  for (const [face, box] of [
    ['-z', [x0 + 1, y + 1, z0, x1 - 1, eave, z0]],
    ['+z', [x0 + 1, y + 1, z1, x1 - 1, eave, z1]],
    ['-x', [x0, y + 1, z0 + 1, x0, eave, z1 - 1]],
    ['+x', [x1, y + 1, z0 + 1, x1, eave, z1 - 1]],
  ]) {
    relief(pass, box, { materials: CONCRETE, face, along: 'level', every: 4, at: 0, fill: 0 });
  }

  // Framed recessed GLASS windows on N, S, E walls + west concrete embrasure firing slits
  const concreteOnly = new Set([CONCRETE]);
  for (const wy of [y + 2, y + 6]) {
    for (let x = x0 + 2; x < x1 - 1; x += 4) {
      framedWindow(pass, null, { face: '-z', line: z0, u0: x, u1: x + 1, y0: wy, y1: wy, frame: METAL, sill: METAL, mullions: false });
      framedWindow(pass, null, { face: '+z', line: z1, u0: x, u1: x + 1, y0: wy, y1: wy, frame: METAL, sill: METAL, mullions: false });
    }
    for (let z = z0 + 3; z < z1 - 1; z += 4) {
      framedWindow(pass, null, { face: '+x', line: x1, u0: z, u1: z + 1, y0: wy, y1: wy, frame: METAL, sill: METAL, mullions: false });
      embrasure(pass, [x0, wy, z, x0, wy, z + 1], { face: '-x', roof: wy === y + 6 ? eave + 1 : undefined, materials: CONCRETE });
    }
  }

  // Steel doorway reveals on primary N & W approaches
  doorReveal(draft, pass, { face: '-z', line: z0, u0: mx - 1, u1: mx, y0: y + 1, y1: y + 3, casing: METAL, slim: true, wallIds: concreteOnly });
  doorReveal(draft, pass, { face: '-x', line: x0, u0: mz - 1, u1: mz, y0: y + 1, y1: y + 3, casing: METAL, slim: true, wallIds: concreteOnly });

  // Interior 4-step PLANK stair flight + rooftop sandbag courses
  flight(pass, [x0 + 1, y + 1, z1 - 2, x0 + 4, y + 4, z1 - 1], { rise: '+x', materials: PLANK });
  courses(pass, [x0, eave + 2, z0, x1, eave + 2, z1], { materials: BARRICADE });
}

/** Generator Shed: sheet-metal fascia eave, framed doors, and south/west cooling louvers. */
function shapeGeneratorShed(pass, draft, gen) {
  const { minX: x0, maxX: x1, minZ: z0, maxZ: z1, floorY: y, eave } = gen;
  const corrOnly = new Set([CORRUGATED_STEEL]);

  // Stepped corrugated roof fascia along straight edges (4 canonical shapes — skip corners for lean budget)
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      const onX = x === x0 || x === x1, onZ = z === z0 || z === z1;
      if (onX === onZ) continue;
      if (pass.get(x, eave, z) !== CORRUGATED_STEEL) continue;
      draft.paint(x, eave, z, (ix, iy, iz, cur, id) => {
        const edge = Math.min(x === x0 ? ix : 4, x === x1 ? 3 - ix : 4, z === z0 ? iz : 4, z === z1 ? 3 - iz : 4);
        if (iy === 3) return edge < 2 ? 0 : CORRUGATED_STEEL;
        if (iy === 2) return edge === 0 ? RUST : CORRUGATED_STEEL;
        return iy === 1 && edge === 0 ? RUST : id;
      });
    }
  }

  // Equipment bay doorway surround (north face) + south/west cooling-louver strips
  doorReveal(draft, pass, { face: '-z', line: z0, u0: x0 + 3, u1: x0 + 6, y0: y + 1, y1: y + 4, casing: RUST, slim: true, wallIds: corrOnly });

  // Single-column industrial cooling-louver strips on south & west walls (prominent in radar-90m, only 4 distinct shapes!)
  for (const x of [x0 + 2, x0 + 6, x0 + 10]) {
    blindWindow(draft, pass, { face: '+z', line: z1, u0: x, u1: x, y0: y + 2, y1: y + 3, frame: RUST, backing: SOOT_BRICK });
  }
  for (const z of [z0 + 2, z0 + 5]) {
    blindWindow(draft, pass, { face: '-x', line: x0, u0: z, u1: z, y0: y + 2, y1: y + 3, frame: RUST, backing: SOOT_BRICK });
  }
}

/** Open storage sheds: sleek 0.5 m cantilevered corrugated canopy roof with tapered eaves. */
function shapeOpenSheds(pass, sheds) {
  // Open storage sheds: sleek 0.5 m cantilevered corrugated canopy roof with tapered straight eaves (5 canonical shapes!)
  for (const s of sheds) {
    const ry = s.eave + 1;
    for (let z = s.minZ - 1; z <= s.maxZ + 1; z++) {
      for (let x = s.minX - 1; x <= s.maxX + 1; x++) {
        if (pass.get(x, ry, z) !== CORRUGATED_STEEL) continue;
        const onX = x === s.minX - 1 ? 1 : x === s.maxX + 1 ? 2 : 0;
        const onZ = z === s.minZ - 1 ? 4 : z === s.maxZ + 1 ? 8 : 0;
        if (onX && !onZ) pass.put(x, ry, z, shedEaveShape(onX));
        else if (onZ && !onX) pass.put(x, ry, z, shedEaveShape(onZ));
        else pass.put(x, ry, z, SHED_DECK_PLAIN);
      }
    }
  }
}

/** Perimeter sandbag courses + tapered concrete blast walls. */
function shapePerimeter(pass) {
  courses(pass, [484, 28, 246, 590, 38, 288], { materials: BARRICADE });

  for (let z = 197; z <= 207; z++) {
    for (let x = 545; x <= 581; x++) {
      for (let y = 30; y <= 37; y++) {
        if (pass.get(x, y, z) !== CONCRETE) continue;
        const above = pass.get(x, y + 1, z) === CONCRETE;
        const below = pass.get(x, y - 1, z) === CONCRETE;
        if (!above && !below) continue;
        const alongX = pass.get(x - 1, y, z) === CONCRETE || pass.get(x + 1, y, z) === CONCRETE;
        const alongZ = pass.get(x, y, z - 1) === CONCRETE || pass.get(x, y, z + 1) === CONCRETE;
        if (alongX && !alongZ) pass.put(x, y, z, above ? BLAST_X_LOW : BLAST_X_TOP);
        else if (alongZ && !alongX) pass.put(x, y, z, above ? BLAST_Z_LOW : BLAST_Z_TOP);
      }
    }
  }
}

// ------------------------------------------------ main shape pass

export function shapeSite(pass, kit) {
  const { dome, ops, huts, generator, sheds } = RADAR_LAYOUT;

  // 1. Radome interior 4-step PLANK stair flight + tuck upper interior RUST dish tips neatly inside dome curve
  flight(pass, [561, dome.floorY + 1, 252, 565, dome.eave, 253], { rise: '+x', materials: PLANK });
  const dcx = Math.floor(dome.cx), dcz = Math.floor(dome.cz);
  if (pass.get(dcx - 3, dome.eave + 6, dcz) === RUST) pass.put(dcx - 3, dome.eave + 6, dcz, INNER_DISH_TIP_W);
  if (pass.get(dcx + 3, dome.eave + 6, dcz) === RUST) pass.put(dcx + 3, dome.eave + 6, dcz, INNER_DISH_TIP_E);

  // 2. Three Quonset barracks huts, Operations Block, Generator Shed, Open Sheds
  const draft = createDraft(pass);
  for (const h of huts) shapeQuonsetHut(pass, draft, h);
  shapeOpsBlock(pass, draft, ops);
  shapeGeneratorShed(pass, draft, generator);
  shapeOpenSheds(pass, sheds);

  // 3. Perimeter sandbags, concrete blast walls, and exterior entrance stair flights
  shapePerimeter(pass);
  shapeEntrances(pass, kit, BOX);

  // Commit drafted facade edits BEFORE writing disjoint 1:1 lattice/revolve collision twins
  draft.commit();

  // 4. 1:1 Collision Twins: seamless geodesic radome + lower drum, dish tower, masts
  applyLatticeParts(pass, radomeTwinParts());
  const steel = radarSteel();
  applyLatticeParts(pass, steel.dish);
  applyLatticeParts(pass, steel.masts);
}
