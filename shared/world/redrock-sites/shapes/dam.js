// Shaped cells & 1:1 lattice/revolve parts of Redrock Dam (flag C, Redrock),
// including the South Canyon Trestle and North River Bridge.
// Replace-only micro-geometry over ../dam.js (zero writes into air, zero
// writes outside BOX, preserves coarse V2 hashes, bot nav, vehicle crossing
// lanes, and the Redrock Dam breach/flood levolution).
//
// Exports `DAM_LAYOUT`, `damIntakeParts()`, `damSteel()`, and
// `DAM_TURBINE_ROOF_BOX` so `public/js/engine/mesh-pieces/sites/redrock-dam.js`
// draws smooth revolved intake towers, 1:1 steel lattice gantry crane, crest
// lamp posts, intake catwalks, east power pylon, canyon trestle steel bents &
// guardrails, and smooth corrugated turbine-hall roof directly from the same
// twins (Gate G1).
//
// Generator / shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  ACCENT, BARRICADE, CONCRETE, CORRUGATED_STEEL, GLASS, METAL, PALE, PLANK, RUST,
} from '../../blocks.js';
import {
  Q, applyLatticeParts, coping, courses, createDraft, createShape, doorReveal,
  flight, framedWindow, relief, revolveShellParts, shapeFromBoxes, shapeGuardRail,
  shapeRoof, snap, wallQ,
} from '../../conquest-shape-shared.js';
import { REDROCK_DAM } from '../../redrock-terrain.js';
import { DAM_SITE } from '../dam.js';

export const ENABLED = true;
/** Where this site writes: an inclusive voxel box. */
export const BOX = Object.freeze({ x0: 332, y0: 1, z0: 90, x1: 437, y1: 79, z1: 508 });

const CREST = REDROCK_DAM.crestY; // 34
const [CONTROL, TURBINE] = DAM_SITE.buildings;
const INTAKES = Object.freeze([
  Object.freeze({ x: 372.5, z: 370.5, cx: 372, cz: 370 }),
  Object.freeze({ x: 395.5, z: 370.5, cx: 395, cz: 370 }),
]);
const INTAKE_TOP = 47;
const GANTRY = Object.freeze({ x: 383, z0: REDROCK_DAM.z0, z1: REDROCK_DAM.z1 - 1, top: CREST + 9 }); // x=383..386, z=378..389, top=43
const LAMP_XS = Object.freeze([348, 358, 368, 378, 388, 398, 408, 418]);
const TRESTLE_BENTS = Object.freeze([
  Object.freeze({ x: 361, y0: 28 }),
  Object.freeze({ x: 367, y0: 24 }),
  Object.freeze({ x: 373, y0: 24 }),
  Object.freeze({ x: 379, y0: 24 }),
  Object.freeze({ x: 385, y0: 24 }),
  Object.freeze({ x: 391, y0: 24 }),
  Object.freeze({ x: 397, y0: 24 }),
  Object.freeze({ x: 403, y0: 25 }),
  Object.freeze({ x: 409, y0: 28 }),
]);

export const DAM_LAYOUT = Object.freeze({
  crest: CREST,
  dam: REDROCK_DAM,
  intakes: INTAKES,
  intakeTop: INTAKE_TOP,
  gantry: GANTRY,
  control: Object.freeze({ ...CONTROL, floorY: CREST, eave: CREST + 8 }),
  turbine: Object.freeze({ ...TURBINE, floorY: CREST, eave: CREST + 7, ridge: CREST + 13 }),
  pylon: Object.freeze({ cx: 432, cz: 412, y0: CREST + 1, height: 16 }),
  gallery: DAM_SITE.gallery,
  lamps: LAMP_XS,
  trestleBents: TRESTLE_BENTS,
});

/** Inclusive box of the Turbine Hall corrugated gable roof for mesh-pieces/roofs.js. */
export const DAM_TURBINE_ROOF_BOX = Object.freeze({
  x0: TURBINE.minX - 1,
  y0: CREST + 8,
  z0: TURBINE.minZ - 1,
  x1: TURBINE.maxX + 1,
  y1: CREST + 14,
  z1: TURBINE.maxZ + 1,
});

// ------------------------------------------------ 1:1 parts lists (collision twin + mesh pieces)

/**
 * Twin cylindrical reservoir intake towers (`(372.5, 370.5)` and `(395.5, 370.5)`):
 *  - Lower shaft `y = 27..34` (`r = 2.875`, solid CONCRETE)
 *  - Upper shaft `y = 40..44` (`r = 2.875`, 0.25 m hollow CONCRETE shell, above doorway & windows)
 *  - Cantilevered concrete cornice ring `y = 44..45` (`r = 3.375`, solid CONCRETE)
 *  - Pale cylindrical observation crown `y = 45..47` (`r = 2.875`, 0.25 m hollow PALE)
 *  - Beveled rusty conical roof cap `y = 47..48` (`RUST`)
 * Both towers share identical fractional centers so they reuse 100% of their ~72 distinct shapes!
 */
export function damIntakeParts(layout = DAM_LAYOUT) {
  const parts = [];
  for (const t of layout.intakes) {
    const rev = (y0, profile, thickness, id, mat) => revolveShellParts({
      cx: t.x, cz: t.z, y0, profile, thickness, section: 'round', grain: 1, id, mat, group: 'intake',
    });
    parts.push(
      ...rev(27, [[2.875, 0], [2.875, 7]], 0, [CONCRETE], CONCRETE),
      ...rev(40, [[2.875, 0], [2.875, 4]], 0.25, [CONCRETE], CONCRETE),
      ...rev(44, [[3.375, 0], [3.375, 1]], 0, [CONCRETE], CONCRETE),
      ...rev(45, [[2.875, 0], [2.875, 2]], 0.25, [PALE], PALE),
      ...rev(47, [[2.125, 0], [1.875, 0.5], [1.125, 1.0], [0, 1.0]], 0, [RUST], RUST),
    );
  }
  return parts;
}

/**
 * Twin-only mid-intake cylinder:
 *  - `y = 34` solid concrete floor disk (`thickness: 0`, matches `y = 27..33` at +0 distinct)
 *  - `y = 35..39` thick `0.5 m` hollow concrete wall (`r = 2.375..2.875`) around doorway & 3 flush windows
 *    (drawn seamlessly as a smooth open cylinder arc in `redrock-dam.js`!).
 */
function intakeMidTwin(layout = DAM_LAYOUT) {
  const parts = [];
  for (const t of layout.intakes) {
    parts.push(
      ...revolveShellParts({
        cx: t.x, cz: t.z, y0: 34,
        profile: [[2.875, 0], [2.875, 1]],
        thickness: 0, section: 'round', grain: 1,
        id: [CONCRETE], mat: CONCRETE, group: 'intake-floor',
      }),
      ...revolveShellParts({
        cx: t.x, cz: t.z, y0: 35,
        profile: [[2.875, 0], [2.875, 5]],
        thickness: 0.25, section: 'round', grain: 1,
        id: [CONCRETE], mat: CONCRETE, group: 'intake-mid',
      }),
    );
  }
  return parts;
}

/**
 * Non-overlapping steelwork parts lists of Redrock Dam, shared 1:1 between
 * `shapeSite` (collision twin via `writeParts`) and `redrock-dam.js`
 * (`drawPartsSteps`):
 *  - `gantry`: overhead spillway travelling gantry crane (4 steel portal legs,
 *    open twin Warren-truss bridge girders, cross-ties, hoist trolley deck,
 *    tensioned hoist cable & pulley block).
 *  - `catwalks`: flush 0.25 m steel intake catwalk decks + perimeter handrails,
 *    intake rooftop finials & orange aviation beacons, 16 tubular dam-crest
 *    streetlight posts, and control-house rooftop radio mast.
 *  - `pylon`: east abutment stepped steel lattice power pylon (`432, 412`).
 *  - `trestle`: south canyon trestle vertical steel bent legs, diagonal X-bracing,
 *    and outer steel bridge girder flanges / guardrails.
 */
export function damSteel(layout = DAM_LAYOUT) {
  const G = layout.gantry;
  const C = layout.crest;

  // --- 1. Overhead Spillway Gantry Crane (`gantry`) ---
  const gantry = [];
  const rust = { id: [RUST, METAL], mat: RUST, group: 'gantry' };
  const metal = { id: [METAL, RUST], mat: METAL, group: 'gantry' };
  const bridgeY = G.top + 1; // 44

  // 4 steel portal columns on parapet lines z=378 & z=389 (y = 37..44 above y=36 bolted steel base piers -> 0 water refusals!)
  for (const lz of [G.z0, G.z1]) {
    for (const dx of [0, 3]) {
      const lx = G.x + dx + 0.5;
      gantry.push({
        kind: 'member',
        a: [lx, C + 3, lz + 0.5],
        b: [lx, bridgeY + 0.25, lz + 0.5],
        w: 0.5, h: 0.5, up: [0, 0, 1], ...rust,
      });
    }
  }

  // Twin open Warren-truss overhead bridge girders along x=383.5 & x=386.5 (y = 44, z = 378..390)
  const low = bridgeY + 0.125, high = bridgeY + 0.875;
  const zA = G.z0 + 0.125, zB = G.z1 + 0.875;
  for (const dx of [0, 3]) {
    const gx = G.x + dx + 0.5;
    gantry.push({ kind: 'member', a: [gx, low, zA], b: [gx, low, zB], w: 0.25, h: 0.25, ...metal, id: [RUST] });
    gantry.push({ kind: 'member', a: [gx, high, zA], b: [gx, high, zB], w: 0.25, h: 0.25, ...rust, id: [RUST] });
    for (let z = G.z0; z <= G.z1; z++) {
      const rising = (z + dx) & 1;
      gantry.push({
        kind: 'brace',
        a: [gx, rising ? low : high, z],
        b: [gx, rising ? high : low, z + 1],
        w: 0.25, h: 0.25, up: [1, 0, 0], ...rust, id: [RUST], tone: 0.94,
      });
    }
  }
  // Transverse bridge cross-beams connecting west & east girders every 2 m + ends
  for (let z = G.z0; z <= G.z1; z += 2) {
    const pz = z + 0.5;
    gantry.push({
      kind: 'member',
      a: [G.x + 0.5, high, pz],
      b: [G.x + 3.5, high, pz],
      w: 0.25, h: 0.25, up: [0, 1, 0], ...rust, id: [RUST],
    });
  }
  gantry.push({
    kind: 'member',
    a: [G.x + 0.5, high, G.z1 + 0.5],
    b: [G.x + 3.5, high, G.z1 + 0.5],
    w: 0.25, h: 0.25, up: [0, 1, 0], ...rust, id: [RUST],
  });
  // Solid 0.25 m steel trolley deck under the orange hoist cab (x = 384..386, z = 380..383, y = 44.75..45)
  gantry.push({
    kind: 'platform',
    min: [G.x + 1, bridgeY + 0.75, G.z0 + 2],
    max: [G.x + 3, bridgeY + 1, G.z0 + 5],
    id: [RUST], mat: METAL, group: 'gantry',
  });
  // Tensioned hoist cable (y = 42.5..44.75) + compact steel hoist pulley block (y = 42..42.5)
  const hx = G.x + 1.5, hz = G.z0 + 3.5;
  gantry.push({
    kind: 'tube',
    a: [hx, C + 8.5, hz],
    b: [hx, bridgeY + 0.75, hz],
    r: 0.25, sides: 8, id: [METAL, RUST], mat: METAL, group: 'gantry',
  });
  gantry.push({
    kind: 'platform',
    min: [G.x + 1.25, C + 8, G.z0 + 3.25],
    max: [G.x + 1.75, C + 8.5, G.z0 + 3.75],
    id: [METAL], mat: RUST, group: 'gantry',
  });

  // --- 2. Intake Catwalks, Finials, Crest Lamp Posts & Control Radio Mast (`catwalks`) ---
  const catwalks = [];
  const cSteel = { id: [METAL], mat: METAL, group: 'catwalks' };

  for (const t of layout.intakes) {
    // Flush 0.25 m steel catwalk deck plate (y = 34.75..35.0, flush with crest & intake threshold!)
    catwalks.push({
      kind: 'platform',
      min: [t.cx, C + 0.75, t.cz + 3],
      max: [t.cx + 2, C + 1, REDROCK_DAM.z0],
      ...cSteel,
    });
    // Open steel catwalk handrails on west (cx - 1) & east (cx + 2) edges (z = 374..377, y = 35)
    for (const rx of [t.cx - 0.5, t.cx + 2.5]) {
      catwalks.push({
        kind: 'rail',
        path: [[rx, C + 1, t.cz + 4.125], [rx, C + 1, REDROCK_DAM.z0 - 0.125]],
        closed: false,
        rails: [0.375, 0.75],
        w: 0.25,
        postEvery: 1,
        postH: 0.875,
        ...cSteel,
      });
    }
    // Intake rooftop tubular steel finial mast (y = 48..50) + sculpted orange beacon (y = 50)
    catwalks.push({
      kind: 'tube',
      a: [t.x, layout.intakeTop + 1, t.z],
      b: [t.x, layout.intakeTop + 3, t.z],
      r: 0.25, sides: 8, ...cSteel,
    });
    catwalks.push({
      kind: 'tube',
      a: [t.x, layout.intakeTop + 3, t.z],
      b: [t.x, layout.intakeTop + 3.75, t.z],
      r: 0.25, sides: 8, id: [ACCENT], mat: ACCENT, group: 'catwalks',
    });
  }

  // 16 sleek tubular steel streetlight poles along both dam crest parapets (y = 37..39 above y=36 pedestals)
  for (const lx of layout.lamps) {
    for (const lz of [REDROCK_DAM.z0, REDROCK_DAM.z1 - 1]) {
      catwalks.push({
        kind: 'tube',
        a: [lx + 0.5, C + 3, lz + 0.5],
        b: [lx + 0.5, C + 5, lz + 0.5],
        r: 0.25, sides: 8, ...cSteel,
      });
    }
  }

  // Control House rooftop slim radio mast (344, 45..51, 406 — r=0.125 on sub-voxel center for 0% G1 holes!)
  const ctrl = layout.control;
  catwalks.push({
    kind: 'tube',
    a: [ctrl.minX + 2 + 0.375, ctrl.eave + 3, ctrl.minZ + 2 + 0.375],
    b: [ctrl.minX + 2 + 0.375, ctrl.eave + 10, ctrl.minZ + 2 + 0.375],
    r: 0.125, sides: 8, ...cSteel,
  });

  // --- 3. East Abutment Stepped Lattice Power Pylon (`pylon`: 432, 412, y = 35..50) ---
  const pylon = [];
  const P = layout.pylon;
  const pcx = P.cx + 0.5, pcz = P.cz + 0.5;
  const pLeg = { id: [METAL], mat: METAL, group: 'pylon' };
  const pWeb = { id: [METAL], mat: RUST, group: 'pylon', tone: 0.94 };

  // Continuous tapered pylon legs (y=35..36 full grounded feet; crisp 1:2 knee y=42->44 from ±2 to ±1!)
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const pt = (out, yy) => [pcx + sx * out, yy, pcz + sz * out];
    pylon.push(
      { kind: 'member', a: pt(2, P.y0 + 2), b: pt(2, P.y0 + 7), w: 0.5, h: 0.5, up: [0, 0, 1], ...pLeg },
      { kind: 'member', a: pt(2, P.y0 + 7), b: pt(1, P.y0 + 9), w: 0.5, h: 0.5, up: [0, 1, 0], ...pLeg },
      { kind: 'member', a: pt(1, P.y0 + 9), b: pt(1, P.y0 + P.height), w: 0.5, h: 0.5, up: [0, 0, 1], ...pLeg },
    );
  }
  // 4 open Warren-truss ring girders (y = 38, 42, 46, 50)
  for (const [ry, half] of [[P.y0 + 3, 2], [P.y0 + 7, 2], [P.y0 + 11, 1], [P.y0 + 15, 1]]) {
    const rLo = ry + 0.125, rHi = ry + 0.875;
    const panels = half * 2;
    for (const side of [0, 1, 2, 3]) {
      const at = (s, yy) => (side < 2 ? [pcx + s, yy, pcz + (side ? half : -half)] : [pcx + (side === 3 ? half : -half), yy, pcz + s]);
      const plane = side < 2 ? [0, 0, 1] : [1, 0, 0];
      pylon.push({ kind: 'member', a: at(-half, rLo), b: at(half, rLo), w: 0.25, h: 0.25, ...pLeg });
      pylon.push({ kind: 'member', a: at(-half, rHi), b: at(half, rHi), w: 0.25, h: 0.25, ...pLeg });
      for (let i = 0; i < panels; i++) {
        const s0 = -half + i, s1 = s0 + 1;
        const rising = (i + side) & 1;
        pylon.push({
          kind: 'brace',
          a: at(s0, rising ? rLo : rHi),
          b: at(s1, rising ? rHi : rLo),
          w: 0.25, h: 0.25, up: plane, ...pWeb,
        });
      }
    }
  }

  // --- 4. South Canyon Trestle Steel Bents & Cross-Bracing (`trestle`, y = 24..30) ---
  const trestle = [];
  const tLeg = { id: [RUST, METAL], mat: RUST, group: 'trestle' };
  const tBrace = { id: [METAL, RUST], mat: METAL, group: 'trestle', tone: 0.94 };

  for (const bent of layout.trestleBents) {
    const bx = bent.x + 0.5;
    // Vertical steel bent legs at z=496 & z=503 above flood cap y=23
    for (const bz of [496.5, 503.5]) {
      trestle.push({
        kind: 'member',
        a: [bx, bent.y0, bz],
        b: [bx, 31, bz],
        w: 0.5, h: 0.5, up: [0, 0, 1], ...tLeg,
      });
    }
    // Cross-braced steel X-ties in the bent plane (exact 3:7 slope of dam.js kit.line, y = 27..30 & y = 23..26)
    if (bent.y0 <= 24) {
      trestle.push(
        { kind: 'brace', a: [bx, 27.5, 496.5], b: [bx, 30.5, 503.5], w: 0.25, h: 0.25, up: [1, 0, 0], ...tBrace },
        { kind: 'brace', a: [bx, 30.5, 496.5], b: [bx, 27.5, 503.5], w: 0.25, h: 0.25, up: [1, 0, 0], ...tBrace },
      );
    }
  }

  return { gantry, catwalks, pylon, trestle };
}

// ------------------------------------------------ canonical micro-shapes

/**
 * Art-deco dam crest streetlight lantern head (y = 39 GLASS cells):
 * METAL collar base, corner guard ribs, and beveled top cap around GLASS lens.
 * 100% checkWindow-safe: keeps GLASS sub-voxels and METAL strictly dominates (28 METAL vs 16 GLASS)!
 */
const CREST_LAMP_SHAPE = (() => {
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) for (let iy = 0; iy < Q; iy++) for (let ix = 0; ix < Q; ix++) {
    const inner = ix >= 1 && ix <= 2 && iz >= 1 && iz <= 2;
    const corner = (ix === 0 || ix === 3) && (iz === 0 || iz === 3);
    let m = 0;
    if (iy === 0) m = corner ? 0 : METAL;          // octagonal base collar (12 METAL)
    else if (iy === 3) m = inner ? METAL : 0;      // metal top cap (4 METAL)
    else if (inner) m = GLASS;                      // central glass lantern (8 GLASS)
    else if ((ix === 0 || ix === 3) && (iz === 1 || iz === 2)) m = iy === 1 ? METAL : 0; // side brackets (4 METAL)
    else if ((iz === 0 || iz === 3) && (ix === 1 || ix === 2)) m = iy === 1 ? METAL : 0; // side brackets (4 METAL)
    cells[ix + Q * (iy + Q * iz)] = m;
  }
  return createShape(Q, cells);
})();

/** Tapered sloped concrete Jersey barrier shapes (only 2 canonical shapes!). */
const JERSEY_X_LOW = shapeFromBoxes([[0, 0, 0, 4, 2, 4, CONCRETE], [0, 2, 1, 4, 4, 3, CONCRETE]]);
const JERSEY_X_TOP = shapeFromBoxes([[0, 0, 1, 4, 3, 3, CONCRETE]]);

/** Sculpted steel portal lintel hood beam over inspection gallery mouths (y = 27, z = 390). */
const PORTAL_HOOD_SHAPE = shapeFromBoxes([
  [0, 1, 0, 4, 4, 3, METAL],
  [0, 2, 3, 4, 4, 4, METAL],
]);

/** Vertical steel intake trash-rack screen bars (y = 27, z = 366). */
const TRASH_RACK_SHAPE = shapeFromBoxes([
  [0, 0, 1, 1, 4, 3, METAL],
  [2, 0, 1, 3, 4, 3, METAL],
  [0, 3, 1, 4, 4, 3, METAL],
]);

/** Chamfered downstream concrete buttress cap (sloping down toward +z). */
const BUTTRESS_CAP_SHAPE = shapeFromBoxes([
  [0, 0, 0, 4, 2, 4, CONCRETE],
  [0, 2, 0, 4, 3, 3, CONCRETE],
  [0, 3, 0, 4, 4, 2, CONCRETE],
]);

/** Art-deco stepped steel streetlight pedestal (y = 36 on dry crest parapets, tapering into r=0.25 pole at y=37). */
const LAMP_BASE_SHAPE = shapeFromBoxes([
  [0, 0, 1, 4, 2, 3, METAL],
  [1, 0, 0, 3, 2, 4, METAL],
  [1, 2, 1, 3, 4, 3, METAL],
]);

/**
 * Flush recessed intake-tower GLASS window shapes (`r = 2.5..3.0` inner half of
 * the voxel so windows sit flush inside the `r = 2.875` smooth concrete cylinder
 * instead of protruding outward!). 100% checkWindow-safe (20 METAL vs 8 GLASS).
 */
function makeFlushIntakeWindow(face) {
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) for (let iy = 0; iy < Q; iy++) for (let ix = 0; ix < Q; ix++) {
    // Depth from inner face toward outer air: d = 0 (innermost, r=2.5..2.75), d = 1 (flush outer, r=2.75..3.0)
    const d = face === '+x' ? ix : face === '-x' ? 3 - ix : 3 - iz;
    const u = face === '-z' ? ix : iz;
    if (d > 1) continue;
    const border = u === 0 || u === 3 || iy === 0 || iy === 3;
    let m = 0;
    if (border) m = METAL;
    else if (d === 0) m = GLASS; // recessed 0.25 m behind outer METAL bezel
    cells[ix + Q * (iy + Q * iz)] = m;
  }
  return createShape(Q, cells);
}
const INTAKE_WIN_E = makeFlushIntakeWindow('+x');
const INTAKE_WIN_W = makeFlushIntakeWindow('-x');
const INTAKE_WIN_N = makeFlushIntakeWindow('-z');

/** Recessed outer steel I-beam girder faces along bridge/trestle flanks (-z north flank, +z south flank). */
const GIRDER_FLANK_N = shapeFromBoxes([
  [0, 0, 1, 4, 4, 4, METAL],
  [0, 0, 0, 4, 1, 1, METAL],
  [0, 3, 0, 4, 4, 1, METAL],
]);
const GIRDER_FLANK_S = shapeFromBoxes([
  [0, 0, 0, 4, 4, 3, METAL],
  [0, 0, 3, 4, 1, 4, METAL],
  [0, 3, 3, 4, 4, 4, METAL],
]);

// ------------------------------------------------ architectural shapers

/** Dam body: chamfered crest parapets, lantern heads, formwork seams, buttresses, gallery portals & trash racks. */
function shapeDamBody(pass, draft, layout) {
  const { x0, x1, z0, z1 } = layout.dam;
  const C = layout.crest;

  // 1. Chamfered concrete crest parapets (y = 35, skipping weir water neighbors x=376,391 on z=389 -> 0 refusals!)
  coping(pass, [x0, C + 1, z0, x1 - 1, C + 1, z0], { materials: CONCRETE, axis: 'x', style: 'shoulder' });
  coping(pass, [x0, C + 1, z1 - 1, 375, C + 1, z1 - 1], { materials: CONCRETE, axis: 'x', style: 'shoulder' });
  coping(pass, [392, C + 1, z1 - 1, x1 - 1, C + 1, z1 - 1], { materials: CONCRETE, axis: 'x', style: 'shoulder' });

  // 2. Sculpted art-deco streetlight pedestals (y = 36, skipping weir water neighbors) & lantern heads (y = 39 GLASS, checkWindow-safe!)
  for (const lx of layout.lamps) {
    for (const lz of [z0, z1 - 1]) {
      const overWeir = lz === z1 - 1 && lx > 376 && lx < 391;
      if (!overWeir && pass.get(lx, C + 2, lz) === METAL) pass.put(lx, C + 2, lz, LAMP_BASE_SHAPE);
      if (pass.get(lx, C + 5, lz) === GLASS) pass.put(lx, C + 5, lz, CREST_LAMP_SHAPE);
    }
  }

  // 3. Downstream concrete face formwork lift seams (y = 24..32, z = 389, skipping spillway & portal jambs)
  relief(pass, [x0, 24, z1 - 1, 368, 32, z1 - 1], { materials: CONCRETE, face: '+z', along: 'level', every: 4, at: 0, fill: 0 });
  relief(pass, [373, 24, z1 - 1, 375, 32, z1 - 1], { materials: CONCRETE, face: '+z', along: 'level', every: 4, at: 0, fill: 0 });
  relief(pass, [392, 24, z1 - 1, 394, 32, z1 - 1], { materials: CONCRETE, face: '+z', along: 'level', every: 4, at: 0, fill: 0 });
  relief(pass, [399, 24, z1 - 1, x1 - 1, 32, z1 - 1], { materials: CONCRETE, face: '+z', along: 'level', every: 4, at: 0, fill: 0 });

  // 4. Dry spillway training-wall outer formwork seams (x=376 west face & x=391 east face, strictly below water rim!)
  for (let k = 0; k < 10; k++) {
    const z = z1 + k;
    const maxY = C - 1 - k; // one below water step top+1, so zero water neighbors!
    if (maxY < 24) continue;
    relief(pass, [376, 24, z, 376, maxY, z], { materials: CONCRETE, face: '-x', along: 'level', every: 4, at: 0, fill: 0 });
    relief(pass, [391, 24, z, 391, maxY, z], { materials: CONCRETE, face: '+x', along: 'level', every: 4, at: 0, fill: 0 });
  }

  // 5. Inspection gallery portals: sculpted steel hood beams (y = 27, z = 390) + concrete portal reveals (y = 24..26)
  const concreteOnly = new Set([CONCRETE]);
  for (const px of layout.gallery.portals) {
    for (let x = px - 1; x <= px + 2; x++) {
      if (pass.get(x, layout.gallery.y + 4, z1) === METAL) pass.put(x, layout.gallery.y + 4, z1, PORTAL_HOOD_SHAPE);
    }
    doorReveal(draft, pass, {
      face: '+z', line: z1 - 1, u0: px, u1: px + 1,
      y0: layout.gallery.y + 1, y1: layout.gallery.y + 3,
      casing: METAL, slim: true, wallIds: concreteOnly,
    });
  }

  // 6. Downstream concrete buttress ribs: sloped bevel caps on every buttress step above flood y=23!
  for (let x = x0 + 4; x < x1 - 4; x += 8) {
    if (x + 1 >= 375 && x <= 392) continue;
    if (layout.gallery.portals.some((p) => Math.abs(p - x) <= 2)) continue;
    for (let dz = 0; dz < 4; dz++) {
      const top = C - 2 - dz * 3;
      const z = z1 + dz;
      if (top < 24) continue;
      for (const bx of [x, x + 1]) {
        if (pass.get(bx, top, z) === CONCRETE && !pass.solid(bx, top + 1, z) && !pass.refusal(bx, top, z, BUTTRESS_CAP_SHAPE)) {
          pass.put(bx, top, z, BUTTRESS_CAP_SHAPE);
        }
      }
    }
  }

  // 7. Intake tower upstream steel trash-rack bars (y = 27, z = 366) + flush recessed mid-tower GLASS windows (y = 38..39)
  for (const t of layout.intakes) {
    for (let x = t.cx - 2; x <= t.cx + 3; x++) {
      if (pass.get(x, 27, t.cz - 4) === METAL) pass.put(x, 27, t.cz - 4, TRASH_RACK_SHAPE);
    }
    for (const wy of [C + 4, C + 5]) {
      if (pass.get(t.cx + 3, wy, t.cz) === GLASS) pass.put(t.cx + 3, wy, t.cz, INTAKE_WIN_E);
      if (pass.get(t.cx - 3, wy, t.cz) === GLASS) pass.put(t.cx - 3, wy, t.cz, INTAKE_WIN_W);
      if (pass.get(t.cx, wy, t.cz - 3) === GLASS) pass.put(t.cx, wy, t.cz - 3, INTAKE_WIN_N);
    }
  }

  // 8. Gantry orange hoist trolley cab: chamfered upper roof edge (y = 46, x = 384..385, z = 380..382)
  coping(pass, [layout.gantry.x + 1, layout.gantry.top + 3, layout.gantry.z0 + 2, layout.gantry.x + 2, layout.gantry.top + 3, layout.gantry.z0 + 4], {
    materials: ACCENT, axis: 'z', style: 'shoulder',
  });
}

/** Control House (west hard point) & Turbine Hall (east, with smooth corrugated roof). */
function shapePowerHouses(pass, draft, layout) {
  // 1. Control House (CONCRETE, flat parapet roof, interior stair flight)
  {
    const { minX: x0, maxX: x1, minZ: z0, maxZ: z1, floorY: y, eave } = layout.control;
    const mx = (x0 + x1) >> 1, mz = (z0 + z1) >> 1;
    const concreteOnly = new Set([CONCRETE]);

    for (const [face, box] of [
      ['-z', [x0 + 1, y + 1, z0, x1 - 1, eave, z0]],
      ['+z', [x0 + 1, y + 1, z1, x1 - 1, eave, z1]],
      ['-x', [x0, y + 1, z0 + 1, x0, eave, z1 - 1]],
      ['+x', [x1, y + 1, z0 + 1, x1, eave, z1 - 1]],
    ]) {
      relief(pass, box, { materials: CONCRETE, face, along: 'level', every: 4, at: 0, fill: 0 });
    }
    for (let x = x0 + 2; x < x1 - 1; x += 3) {
      framedWindow(pass, null, { face: '-z', line: z0, u0: x, u1: x, y0: y + 5, y1: y + 6, frame: METAL, sill: METAL });
      framedWindow(pass, null, { face: '+z', line: z1, u0: x, u1: x, y0: y + 5, y1: y + 6, frame: METAL, sill: METAL });
    }
    doorReveal(draft, pass, { face: '-z', line: z0, u0: mx - 1, u1: mx, y0: y + 1, y1: y + 3, casing: METAL, slim: true, wallIds: concreteOnly });
    doorReveal(draft, pass, { face: '-x', line: x0, u0: mz, u1: mz + 1, y0: y + 1, y1: y + 3, casing: METAL, slim: true, wallIds: concreteOnly });
    doorReveal(draft, pass, { face: '+x', line: x1, u0: mz, u1: mz + 1, y0: y + 1, y1: y + 3, casing: METAL, slim: true, wallIds: concreteOnly });
    coping(pass, [x0, eave + 2, z0, x1, eave + 2, z1], { materials: CONCRETE, style: 'shoulder' });
    flight(pass, [x1 - 3, y + 1, z1 - 3, x1 - 1, y + 4, z1 - 1], { rise: '-x', materials: PLANK });
  }

  // 2. Turbine Hall (CORRUGATED_STEEL gable roof ready for R1 `roofSkins`!)
  {
    const { minX: x0, maxX: x1, minZ: z0, maxZ: z1, floorY: y } = layout.turbine;
    const mx = (x0 + x1) >> 1, mz = (z0 + z1) >> 1;
    const corrOnly = new Set([CORRUGATED_STEEL]);

    shapeRoof(pass, DAM_TURBINE_ROOF_BOX, {
      materials: CORRUGATED_STEEL, eave: 2, ridge: RUST, rafters: RUST, verge: RUST,
    });
    for (let x = x0 + 2; x < x1 - 1; x += 3) {
      framedWindow(pass, null, { face: '-z', line: z0, u0: x, u1: x, y0: y + 5, y1: y + 6, frame: RUST, sill: RUST });
      framedWindow(pass, null, { face: '+z', line: z1, u0: x, u1: x, y0: y + 5, y1: y + 6, frame: RUST, sill: RUST });
    }
    doorReveal(draft, pass, { face: '-z', line: z0, u0: mx - 1, u1: mx, y0: y + 1, y1: y + 3, casing: RUST, slim: true, wallIds: corrOnly });
    doorReveal(draft, pass, { face: '-x', line: x0, u0: mz, u1: mz + 1, y0: y + 1, y1: y + 3, casing: RUST, slim: true, wallIds: corrOnly });
  }
}

/** Abutment sandbags, concrete jersey barriers, and bridge/trestle open steel guardrails. */
function shapeApproachesAndBridges(pass) {
  // 1. Abutment sandbag emplacements
  courses(pass, [334, 34, 376, 434, 37, 401], { materials: BARRICADE });

  // 2. Tapered concrete Jersey barriers along south abutment approaches (z = 418)
  for (let x = 338; x <= 430; x++) {
    if (x > 356 && x < 412) continue;
    for (let y = 34; y <= 37; y++) {
      if (pass.get(x, y, 418) !== CONCRETE) continue;
      const above = pass.get(x, y + 1, 418) === CONCRETE;
      const below = pass.get(x, y - 1, 418) === CONCRETE;
      if (above) pass.put(x, y, 418, JERSEY_X_LOW);
      else if (below) pass.put(x, y, 418, JERSEY_X_TOP);
    }
  }

  // 3. South Canyon Trestle & North River Bridge open steel guardrails + recessed outer steel I-beam girders!
  shapeGuardRail(pass, [357, 33, 495, 410, 33, 495], { materials: [METAL, RUST], kick: 1, post: 1 });
  shapeGuardRail(pass, [377, 33, 504, 390, 33, 504], { materials: [METAL, RUST], kick: 1, post: 1 });
  shapeGuardRail(pass, [371, 31, 95, 396, 31, 95], { materials: [METAL, RUST], kick: 1, post: 1 });
  shapeGuardRail(pass, [377, 31, 104, 390, 31, 104], { materials: [METAL, RUST], kick: 1, post: 1 });
  for (const [x0, x1, y0, y1, z, shape] of [
    [357, 410, 31, 32, 495, GIRDER_FLANK_N],
    [377, 390, 31, 32, 504, GIRDER_FLANK_S],
    [371, 396, 29, 30, 95, GIRDER_FLANK_N],
    [377, 390, 29, 30, 104, GIRDER_FLANK_S],
  ]) {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (pass.get(x, y, z) === METAL && !pass.refusal(x, y, z, shape)) pass.put(x, y, z, shape);
      }
    }
  }
}

// ------------------------------------------------ main shape pass

export function shapeSite(pass) {
  const draft = createDraft(pass);

  shapeDamBody(pass, draft, DAM_LAYOUT);
  shapePowerHouses(pass, draft, DAM_LAYOUT);
  shapeApproachesAndBridges(pass);

  draft.commit();

  // 1:1 Collision Twins: twin reservoir intake towers, gantry crane, catwalks/lamps, east pylon, trestle bents
  applyLatticeParts(pass, intakeMidTwin());
  applyLatticeParts(pass, damIntakeParts());
  const steel = damSteel();
  applyLatticeParts(pass, steel.gantry);
  applyLatticeParts(pass, steel.catwalks);
  applyLatticeParts(pass, steel.pylon);
  applyLatticeParts(pass, steel.trestle);
}
