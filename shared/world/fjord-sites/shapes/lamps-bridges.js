// Micro-shapes for Ironfjord's 168 curated world light fixtures
// (`LARGE_MAP_LIGHTS.fjord`) and both perimeter fjord crossing bridges
// (`north-bridge` at z=106 and `south-bridge` at z=918).
//
// Design contracts:
// - Every `LARGE_MAP_LIGHTS.fjord` bollard, Nordic Falu-red timber lantern, and
//   airfield/harbor flood tower is sculpted into a sleek 0.5 m tapered post,
//   pagoda lantern cap, or angled floodlight reflector + visor.
// - CRITICAL: Every emissive light lens cell (`y+2` bollard, `y+4` lantern,
//   `y+9` flood) keeps 100% solid backing flush behind all `±0.518` instanced
//   emissive faces AND preserves its coarse block ID, so `buildMapLights` keeps
//   168/168 fixtures visible and 534/534 exposed faces.
// - Perimeter bridges (`north-bridge` & `south-bridge`) receive 0.25 m beveled
//   concrete curb fascia, recessed I-beam outer girders, dressed granite coping
//   parapets, chamfered glacial cutwater prows, sculpted pier capitals/corbels,
//   sleek bridge lamp posts, and caged `MC_GLOWSTONE` bridge lanterns — replace-
//   only so 100% roadway headroom and boat channel clearance stay untouched.
// - Distinct shape budget kept lean (<= 60 distinct shapes total).
//
// Generator / shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  ACCENT, CONCRETE, DUST_SANDSTONE, DUST_WOOD, MC_GLOWSTONE, METAL, PALE, RUST,
  TEAL_SIDING, TIMBER,
} from '../../blocks.js';
import { createShape, shapeHasMaterial } from '../../voxel-shapes.js';
import { FJORD_CROSSINGS } from '../../fjord-terrain.js';
import { LARGE_MAP_LIGHTS, lightFixtureGeometry } from '../../large-map-lights.js';
import { cagedLamp, wallQ } from './shared.js';

export const ENABLED = true;
export const SITE = 'lamps-bridges';

/** Encloses every curated Ironfjord light fixture and both perimeter bridges. */
export const BOX = Object.freeze({
  x0: 28,
  y0: 1,
  z0: 28,
  x1: 995,
  y1: 110,
  z1: 995,
});

const Q = 4;
const FACES = Object.freeze(['+x', '-x', '+z', '-z']);

/** Build a canonical quarter-voxel shape from a predicate `fn(ix, iy, iz) -> material`. */
function makeShape(fn) {
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) {
    for (let iy = 0; iy < Q; iy++) {
      for (let ix = 0; ix < Q; ix++) {
        cells[ix + Q * (iy + Q * iz)] = fn(ix, iy, iz) || 0;
      }
    }
  }
  return createShape(Q, cells);
}

const isCorner = (ix, iz) => (ix === 0 || ix === 3) && (iz === 0 || iz === 3);
const isCenter = (ix, iz) => ix >= 1 && ix <= 2 && iz >= 1 && iz <= 2;
const isOuterRing = (ix, iz) => ix === 0 || ix === 3 || iz === 0 || iz === 3;

/** Guarded replace-only write: never triggers a refusal and always preserves coarse ID. */
function putClean(pass, x, y, z, expectedId, shape) {
  if (!shape || pass.get(x, y, z) !== expectedId) return false;
  if (!shapeHasMaterial(shape, expectedId)) return false;
  if (pass.refusal(x, y, z, shape) !== null) return false;
  return pass.put(x, y, z, shape);
}

// ------------------------------------------------ canonical light fixture shapes

/** Straight 0.5 m centered post (`[1..2] x [1..2]`). */
const postMid = (mat) => makeShape((ix, iy, iz) => (isCenter(ix, iz) ? mat : 0));

/** Stepped pedestal base: octagonal plinth on `iy=0`, 0.5 m post on `iy=1..3`. */
const postBase = (mat, plinth = mat) => makeShape((ix, iy, iz) => {
  if (isCenter(ix, iz)) return mat;
  if (iy === 0 && !isCorner(ix, iz)) return plinth;
  return 0;
});

/** Flood mast plinth: bolted concrete flange `iy=0`, octagonal steel gusset `iy=1`, 0.5 m mast `iy=2..3`. */
const floodMastBase = () => makeShape((ix, iy, iz) => {
  if (isCenter(ix, iz)) return METAL;
  if (iy === 0) return CONCRETE;
  if (iy === 1 && !isCorner(ix, iz)) return METAL;
  return 0;
});

/** Upper post neck: 0.5 m post on `iy=0..2`, flared octagonal corbel collar on `iy=3`. */
const postNeck = (mat, collar = mat) => makeShape((ix, iy, iz) => {
  if (isCenter(ix, iz)) return mat;
  if (iy === 3 && !isCorner(ix, iz)) return collar;
  return 0;
});

/** Terminal bridge post finial: 0.5 m post on `iy=0..1`, tapered bevel crown on `iy=2`. */
const postFinial = (mat) => makeShape((ix, iy, iz) => {
  if (iy <= 1 && isCenter(ix, iz)) return mat;
  if (iy === 2 && !isCorner(ix, iz)) return mat;
  return 0;
});

/**
 * Flush caged lamp head for bollards & lanterns:
 * Keeps all 4 outer vertical faces 100% solid so `±0.518` emissive quads sit
 * strictly flush with zero gap, while framing the 4 corner verticals and top/bottom
 * outer bezels in dark steel (`METAL`) or Nordic dark timber (`TIMBER`).
 */
const lampHead = (bodyMat, cageMat) => makeShape((ix, iy, iz) => {
  if (isCorner(ix, iz)) return cageMat;
  if ((iy === 0 || iy === 3) && isOuterRing(ix, iz)) return cageMat;
  return bodyMat;
});

/** Low beveled industrial bollard dome cap (convex stepped top -> 0 dropOn traps). */
const bollardCap = () => makeShape((ix, iy, iz) => {
  if (iy === 0) return METAL;
  if (iy === 1 && isCenter(ix, iz)) return METAL;
  return 0;
});

/** Stepped Nordic pagoda lantern cap: full eaves `iy=0`, octagonal hip `iy=1`, spire crown `iy=2`. */
const pagodaCap = () => makeShape((ix, iy, iz) => {
  if (iy === 0) return METAL;
  if (iy === 1 && !isCorner(ix, iz)) return METAL;
  if (iy === 2 && isCenter(ix, iz)) return METAL;
  return 0;
});

/** Flared T-bracket neck at `y+7` supporting the 3 m floodlight crossbar. */
const floodNeck = (acrossX) => makeShape((ix, iy, iz) => {
  if (isCenter(ix, iz)) return METAL;
  if (iy === 3 && (acrossX ? (iz >= 1 && iz <= 2) : (ix >= 1 && ix <= 2))) return METAL;
  return 0;
});

/**
 * Lower floodlight chassis (`y+8`):
 * - Center cell: 0.5 m vertical mast rising into a directional lower reflector tray (`d=0..2`).
 * - Outer arms (`±1`): airy cantilevered reflector shelf (`iy=3`, `d=0..2` + `iy=2` rear stiffener `d=1..2`).
 */
const floodLowerCenter = (face) => makeShape((ix, iy, iz) => {
  const [, d] = wallQ(face, ix, iz);
  if (iy <= 1) return isCenter(ix, iz) ? METAL : 0;
  if (iy === 2) return d >= 1 && d <= 2 ? METAL : 0;
  return d <= 2 ? METAL : 0;
});

const floodLowerArm = (face) => makeShape((ix, iy, iz) => {
  const [, d] = wallQ(face, ix, iz);
  if (iy === 3 && d <= 2) return METAL;
  if (iy === 2 && d >= 1 && d <= 2) return METAL;
  return 0;
});

/**
 * Floodlight luminous bar (`y+9`, coarse `PALE`):
 * Keeps front half (`d=0..1`) 100% solid `PALE` across the full width so the
 * `2.68 x 0.72` emissive panel at `±0.518` stays completely flush, while sculpting
 * the rear half (`d=2..3`) into a beveled dark-steel reflector housing.
 */
const floodLampBar = (face) => makeShape((ix, iy, iz) => {
  const [, d] = wallQ(face, ix, iz);
  if (d <= 1) return PALE;
  if (d === 2) return METAL;
  return iy >= 1 && iy <= 2 ? METAL : 0;
});

/** Slim 0.5 m downward-angled glare visor / snow hood (`y+10`, coarse `METAL`). */
const floodVisor = (face) => makeShape((ix, iy, iz) => {
  const [, d] = wallQ(face, ix, iz);
  if (iy === 0) return METAL;
  if (iy === 1 && d >= 1) return METAL;
  return 0;
});

const LIGHT_SHAPES = Object.freeze({
  bollardStem: postBase(METAL),
  bollardCap: bollardCap(),
  bollardHead: Object.freeze({
    [TEAL_SIDING]: lampHead(TEAL_SIDING, METAL),
    [ACCENT]: lampHead(ACCENT, METAL),
  }),
  lanternBase: postBase(DUST_WOOD, DUST_SANDSTONE),
  lanternMid: postMid(DUST_WOOD),
  lanternNeck: postNeck(DUST_WOOD, TIMBER),
  lanternCap: pagodaCap(),
  lanternHead: Object.freeze({
    [ACCENT]: lampHead(ACCENT, TIMBER),
    [TEAL_SIDING]: lampHead(TEAL_SIDING, TIMBER),
  }),
  floodBase: floodMastBase(),
  floodHazard: postMid(ACCENT),
  floodMast: postMid(METAL),
  floodNeckX: floodNeck(true),
  floodNeckZ: floodNeck(false),
  floodLowerCenter: Object.freeze(Object.fromEntries(FACES.map(f => [f, floodLowerCenter(f)]))),
  floodLowerArm: Object.freeze(Object.fromEntries(FACES.map(f => [f, floodLowerArm(f)]))),
  floodBar: Object.freeze(Object.fromEntries(FACES.map(f => [f, floodLampBar(f)]))),
  floodVisor: Object.freeze(Object.fromEntries(FACES.map(f => [f, floodVisor(f)]))),
});

// ------------------------------------------------- canonical perimeter bridge shapes

/** Dressed granite parapet with 0.25 m chamfered crown & inner curb relief (`side` = outer face). */
const bridgeParapet = (side) => makeShape((ix, iy, iz) => {
  const [, d] = wallQ(side, ix, iz);
  if (iy === 0) return DUST_SANDSTONE;
  if (iy <= 2) return d <= 2 ? DUST_SANDSTONE : 0;
  return d <= 2 ? CONCRETE : 0;
});

/** Square pier-post granite pedestal with beveled upper cap (`y=33` at pier columns). */
const bridgePierPlinth = () => makeShape((ix, iy, iz) => {
  if (iy <= 2) return DUST_SANDSTONE;
  return !isCorner(ix, iz) ? DUST_SANDSTONE : 0;
});

/** Outer concrete bridge deck curb fascia with lower drip chamfer (`side` = outer face). */
const bridgeCurbFascia = (side) => makeShape((ix, iy, iz) => {
  const [, d] = wallQ(side, ix, iz);
  if (iy === 0 && d === 0) return 0;
  return CONCRETE;
});

/** Recessed outer steel I-beam web (`y=31`, outer deck edges). */
const bridgeGirderEdge = (side) => makeShape((ix, iy, iz) => {
  const [, d] = wallQ(side, ix, iz);
  if ((iy === 1 || iy === 2) && d === 0) return 0;
  return METAL;
});

/** Pointed glacial ice-breaker cutwater prow (`side` = nose direction `-z` or `+z`). */
const cutwaterProw = (side) => makeShape((ix, iy, iz) => {
  const [u, d] = wallQ(side, ix, iz);
  if (d === 0) return u >= 1 && u <= 2 ? DUST_SANDSTONE : 0;
  return DUST_SANDSTONE;
});

/** Sloped glacial ice-breaker cutwater cap (`y=25`). */
const cutwaterCap = (side) => makeShape((ix, iy, iz) => {
  const [u, d] = wallQ(side, ix, iz);
  if (iy <= 1) return (d === 0 ? u >= 1 && u <= 2 : true) ? DUST_SANDSTONE : 0;
  if (iy === 2) return d >= 1 && u >= 1 && u <= 2 ? DUST_SANDSTONE : 0;
  return d >= 2 && u >= 1 && u <= 2 ? DUST_SANDSTONE : 0;
});

/** Outer granite pier pilaster with chamfered outer vertical edges (`side` = `-z` or `+z`). */
const pierPilaster = (side) => makeShape((ix, iy, iz) => {
  const [u, d] = wallQ(side, ix, iz);
  if (d === 0 && (u === 0 || u === 3)) return 0;
  return DUST_SANDSTONE;
});

/** Outer granite pier capital corbel supporting the `y=31` bridge girder. */
const pierCapital = (side) => makeShape((ix, iy, iz) => {
  const [u, d] = wallQ(side, ix, iz);
  if (iy <= 1 && d === 0 && (u === 0 || u === 3)) return 0;
  return DUST_SANDSTONE;
});

/** Recessed steel channel-pier H-column web (`y=24..29`) and flared bearing head (`y=30`). */
const pierSteelCol = () => makeShape((ix, iy, iz) => {
  if ((ix === 0 || ix === 3) && (iz === 1 || iz === 2)) return 0;
  return METAL;
});

const pierSteelHead = () => makeShape((ix, iy, iz) => {
  if (iy <= 1 && (ix === 0 || ix === 3) && (iz === 1 || iz === 2)) return 0;
  return METAL;
});

/** Stepped granite abutment arch-springing corbel (`face` = `+x` west abutment / `-x` east abutment). */
const abutmentCorbel = (face) => makeShape((ix, iy, iz) => {
  const [, d] = wallQ(face, ix, iz);
  if (iy <= 1 && d === 0) return 0;
  return DUST_SANDSTONE;
});

const BRIDGE_SHAPES = Object.freeze({
  parapetN: bridgeParapet('-z'),
  parapetS: bridgeParapet('+z'),
  pierPlinth: bridgePierPlinth(),
  curbN: bridgeCurbFascia('-z'),
  curbS: bridgeCurbFascia('+z'),
  girderN: bridgeGirderEdge('-z'),
  girderS: bridgeGirderEdge('+z'),
  cutwaterProwN: cutwaterProw('-z'),
  cutwaterProwS: cutwaterProw('+z'),
  cutwaterCapN: cutwaterCap('-z'),
  cutwaterCapS: cutwaterCap('+z'),
  pilasterN: pierPilaster('-z'),
  pilasterS: pierPilaster('+z'),
  capitalN: pierCapital('-z'),
  capitalS: pierCapital('+z'),
  pierSteelCol: pierSteelCol(),
  pierSteelHead: pierSteelHead(),
  corbelW: abutmentCorbel('+x'),
  corbelE: abutmentCorbel('-x'),
  rustBase: postBase(RUST),
  rustMid: postMid(RUST),
  rustFinial: postFinial(RUST),
  metalNeck: postNeck(METAL),
});

// ------------------------------------------------------------ site shape passes

function shapeFjordLights(pass) {
  for (const light of LARGE_MAP_LIGHTS.fjord) {
    const { cells, foundation } = lightFixtureGeometry(light);
    if (!pass.solid(...foundation)) continue;
    // Only shape intact authored fixtures (never touch cells replaced by another structure).
    if (!cells.every(([cx, cy, cz, mat]) => pass.get(cx, cy, cz) === mat)) continue;
    const { x, y, z, kind, face, color } = light;
    const headMat = color === 'cyan' ? TEAL_SIDING : ACCENT;

    if (kind === 'bollard') {
      putClean(pass, x, y + 1, z, METAL, LIGHT_SHAPES.bollardStem);
      putClean(pass, x, y + 2, z, headMat, LIGHT_SHAPES.bollardHead[headMat]);
      putClean(pass, x, y + 3, z, METAL, LIGHT_SHAPES.bollardCap);
    } else if (kind === 'lantern') {
      putClean(pass, x, y + 1, z, DUST_WOOD, LIGHT_SHAPES.lanternBase);
      putClean(pass, x, y + 2, z, DUST_WOOD, LIGHT_SHAPES.lanternMid);
      putClean(pass, x, y + 3, z, DUST_WOOD, LIGHT_SHAPES.lanternNeck);
      putClean(pass, x, y + 4, z, headMat, LIGHT_SHAPES.lanternHead[headMat]);
      putClean(pass, x, y + 5, z, METAL, LIGHT_SHAPES.lanternCap);
    } else if (kind === 'flood') {
      const acrossX = face.endsWith('z');
      putClean(pass, x, y + 1, z, METAL, LIGHT_SHAPES.floodBase);
      putClean(pass, x, y + 2, z, ACCENT, LIGHT_SHAPES.floodHazard);
      for (let rise = 3; rise <= 6; rise++) {
        putClean(pass, x, y + rise, z, METAL, LIGHT_SHAPES.floodMast);
      }
      putClean(pass, x, y + 7, z, METAL, acrossX ? LIGHT_SHAPES.floodNeckX : LIGHT_SHAPES.floodNeckZ);
      for (const across of [-1, 0, 1]) {
        const ax = x + (acrossX ? across : 0);
        const az = z + (acrossX ? 0 : across);
        putClean(pass, ax, y + 8, az, METAL,
          across === 0 ? LIGHT_SHAPES.floodLowerCenter[face] : LIGHT_SHAPES.floodLowerArm[face]);
        putClean(pass, ax, y + 9, az, PALE, LIGHT_SHAPES.floodBar[face]);
        putClean(pass, ax, y + 10, az, METAL, LIGHT_SHAPES.floodVisor[face]);
      }
    }
  }
}

function shapePerimeterBridges(pass) {
  const bridges = FJORD_CROSSINGS.filter(c => c.id === 'north-bridge' || c.id === 'south-bridge');
  const postXs = new Set([494, 503, 521, 530]);
  for (const c of bridges) {
    const x0 = Math.floor(c.x - c.halfSpan);      // 488
    const x1 = Math.ceil(c.x + c.halfSpan) - 1;   // 535
    const z0 = Math.floor(c.z - c.width / 2);     // 102 / 914
    const z1 = Math.ceil(c.z + c.width / 2) - 1;  // 109 / 921
    const y = c.deckY;                            // 32
    const zN = z0 - 1;
    const zS = z1 + 1;

    // 1. Parapet coping (y=33), outer concrete curb fascia (y=32) & steel I-beam outer girder (y=31).
    for (let x = x0 - 2; x <= x1 + 2; x++) {
      const isPost = postXs.has(x);
      putClean(pass, x, y + 1, zN, DUST_SANDSTONE, isPost ? BRIDGE_SHAPES.pierPlinth : BRIDGE_SHAPES.parapetN);
      putClean(pass, x, y + 1, zS, DUST_SANDSTONE, isPost ? BRIDGE_SHAPES.pierPlinth : BRIDGE_SHAPES.parapetS);
      putClean(pass, x, y, zN, CONCRETE, BRIDGE_SHAPES.curbN);
      putClean(pass, x, y, zS, CONCRETE, BRIDGE_SHAPES.curbS);
      putClean(pass, x, y - 1, zN, METAL, BRIDGE_SHAPES.girderN);
      putClean(pass, x, y - 1, zS, METAL, BRIDGE_SHAPES.girderS);
    }

    // 2. Bridge lamp posts & caged MC_GLOWSTONE lanterns over piers/abutments.
    for (const px of [494, 503, 521, 530]) {
      const isChannelPier = px === 503 || px === 521;
      for (const pz of [zN, zS]) {
        if (isChannelPier) {
          putClean(pass, px, y + 2, pz, METAL, LIGHT_SHAPES.bollardStem);
          putClean(pass, px, y + 3, pz, METAL, LIGHT_SHAPES.floodMast);
          putClean(pass, px, y + 4, pz, METAL, BRIDGE_SHAPES.metalNeck);
          if (pass.get(px, y + 5, pz) === MC_GLOWSTONE) {
            cagedLamp(pass, px, y + 5, pz, { mount: 'post', cage: METAL });
          }
        } else {
          putClean(pass, px, y + 2, pz, RUST, BRIDGE_SHAPES.rustBase);
          putClean(pass, px, y + 3, pz, RUST, BRIDGE_SHAPES.rustMid);
          putClean(pass, px, y + 4, pz, RUST, BRIDGE_SHAPES.rustFinial);
        }
      }
    }

    // 3. Twin channel piers (px=503, 521): pointed glacial cutwater prows, outer granite pilasters,
    //    capital corbels and recessed steel H-columns strictly above water contact (y >= 24).
    for (const px of [503, 521]) {
      putClean(pass, px, 24, zN - 1, DUST_SANDSTONE, BRIDGE_SHAPES.cutwaterProwN);
      putClean(pass, px, 25, zN - 1, DUST_SANDSTONE, BRIDGE_SHAPES.cutwaterCapN);
      putClean(pass, px, 24, zS + 1, DUST_SANDSTONE, BRIDGE_SHAPES.cutwaterProwS);
      putClean(pass, px, 25, zS + 1, DUST_SANDSTONE, BRIDGE_SHAPES.cutwaterCapS);

      for (let py = 24; py <= y - 3; py++) {
        putClean(pass, px, py, zN, DUST_SANDSTONE, BRIDGE_SHAPES.pilasterN);
        putClean(pass, px, py, zS, DUST_SANDSTONE, BRIDGE_SHAPES.pilasterS);
      }
      putClean(pass, px, y - 2, zN, DUST_SANDSTONE, BRIDGE_SHAPES.capitalN);
      putClean(pass, px, y - 2, zS, DUST_SANDSTONE, BRIDGE_SHAPES.capitalS);

      for (let z = z0; z <= z1; z++) {
        for (let py = 24; py <= y - 3; py++) {
          putClean(pass, px, py, z, METAL, BRIDGE_SHAPES.pierSteelCol);
        }
        putClean(pass, px, y - 2, z, METAL, BRIDGE_SHAPES.pierSteelHead);
      }
    }

    // 4. Granite abutment arch-springing corbels at the bank faces (x=494 facing +x, x=530 facing -x).
    for (let z = zN; z <= zS; z++) {
      putClean(pass, 494, y - 2, z, DUST_SANDSTONE, BRIDGE_SHAPES.corbelW);
      putClean(pass, 530, y - 2, z, DUST_SANDSTONE, BRIDGE_SHAPES.corbelE);
    }
  }
}

export function shapeSite(pass) {
  shapeFjordLights(pass);
  shapePerimeterBridges(pass);
}
