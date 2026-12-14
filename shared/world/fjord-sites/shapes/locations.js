// Micro-voxel 0.25 m shaping pass & 1:1 smooth mesh-piece twins for Ironfjord's
// six non-flag tactical combat pockets (`warden-depot`, `krag-depot`,
// `skald-crossing`, `avalanche-gallery`, `rime-quarry`, `pylon-ridge`).
//
// Shared 1:1 parts & roof boxes exported for
// `public/js/engine/mesh-pieces/sites/fjord-locations.js`:
//   - `LOCATION_ROOF_BOXES`: all 7 pitched alpine slate & corrugated roofs
//   - `locationRevolveParts()`: 3 Krag Depot upright cylindrical arctic fuel tanks
//     with welded steel hoops & beveled dome caps
//   - `locationSteelGroups()`: 3 Warden Depot 16-sided horizontal cylindrical
//     fuel vessels, Rime Quarry conveyor Warren truss & crusher portal steelwork,
//     Pylon Ridge twin stepped cableway towers & substation busbar portal, and
//     Warden/Krag overhead fuel pipe racks, canopy H-columns & checkpoint gantries
//
// Sub-block 0.25 m detailing:
//   - Framed `GLASS` `nordicWindow` casements on all 8 buildings, 2 checkpoint
//     booths, crusher control cab & arctic truck windshields (`checkWindow`-safe!)
//   - Avalanche Gallery granite colonnade parapet coping, arched upper corbels &
//     lower plinth bevels, plus undercut concrete ceiling brow cornice
//   - Skald Watchtower & outpost cornice bands, stone doorway surrounds, bunker
//     embrasure slits, concrete parapet coping & rounded sandbag courses
//   - 37 caged `MC_GLOWSTONE` lamps, `MOLTEN` cabin `furnaceGrate`, walkable
//     0.25 m interior staircases & exterior entrance flights
//
// Shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  ACCENT, COBBLE_WALL, CONCRETE, CORRUGATED_STEEL, DUST_SANDSTONE, GLASS, METAL,
  PALE, ROOF, RUST, TEAL_SIDING, TIMBER, YELLOW_SIDING,
} from '../../blocks.js';
import { SITE_BOXES } from '../../fjord-terrain.js';
import { FJORD_DEPOT_SPECS, FJORD_LOCATION_PLANS } from '../locations.js';
import {
  applyLatticeParts,
  cagedLamp,
  corniceBand,
  createDraft,
  furnaceGrate,
  nordicWindow,
  revolveShellParts,
  shapeConcreteBunker,
  shapeEntrances,
  shapeNordicBuilding,
  shapeRoof,
  shapeSandbags,
  shapeWallCoping,
  trussSpanParts,
  wallQ,
} from './shared.js';

export const ENABLED = true;
export const SITE = 'locations';

const SNAP = 0.125;
const snap = (v) => Math.round(v / SNAP) * SNAP + 0;

/** Individual non-overlapping SITE_BOXES owned by the 6 intermediate places. */
export const BOXES = Object.freeze([
  SITE_BOXES['warden-depot'],
  SITE_BOXES['krag-depot'],
  SITE_BOXES['skald-crossing'],
  SITE_BOXES['avalanche-gallery'],
  SITE_BOXES['rime-quarry'],
  SITE_BOXES['pylon-ridge'],
]);

/** Enclosing inclusive voxel box covering all 6 places (every write stays inside its own BOXES entry). */
export const BOX = Object.freeze({
  x0: Math.min(...BOXES.map((b) => b.x0)),
  y0: 1,
  z0: Math.min(...BOXES.map((b) => b.z0)),
  x1: Math.max(...BOXES.map((b) => b.x1)),
  y1: 111,
  z1: Math.max(...BOXES.map((b) => b.z1)),
});

/** Exact pitched roof boxes shared 1:1 with `mesh-pieces/sites/fjord-locations.js`. */
export const LOCATION_ROOF_BOXES = Object.freeze([
  Object.freeze({ id: 'warden-workshop',   x0: 201, y0: 42, z0: 473, x1: 219, y1: 50, z1: 487, materials: Object.freeze([ROOF]),             courses: false }),
  Object.freeze({ id: 'skald-watchtower',  x0: 374, y0: 40, z0: 492, x1: 384, y1: 47, z1: 502, materials: Object.freeze([ROOF]),             courses: true }),
  Object.freeze({ id: 'skald-shelter',     x0: 354, y0: 33, z0: 480, x1: 370, y1: 41, z1: 493, materials: Object.freeze([ROOF]),             courses: false }),
  Object.freeze({ id: 'avalanche-booth',   x0: 637, y0: 38, z0: 518, x1: 652, y1: 47, z1: 533, materials: Object.freeze([ROOF]),             courses: true }),
  Object.freeze({ id: 'avalanche-shelter', x0: 623, y0: 34, z0: 483, x1: 637, y1: 42, z1: 496, materials: Object.freeze([ROOF]),             courses: false }),
  Object.freeze({ id: 'rime-shed',         x0: 189, y0: 43, z0: 350, x1: 205, y1: 51, z1: 363, materials: Object.freeze([CORRUGATED_STEEL]), courses: false }),
  Object.freeze({ id: 'pylon-cabin',       x0: 815, y0: 50, z0: 670, x1: 831, y1: 59, z1: 685, materials: Object.freeze([ROOF]),             courses: false }),
]);

// ------------------------------------------- 1:1 smooth revolved & lattice parts
// Shared verbatim with `public/js/engine/mesh-pieces/sites/fjord-locations.js`
// so smooth triangle meshes and 0.25 m collision shapes agree 1:1 (Gate G1).

/**
 * Smooth revolved cylindrical upright fuel tanks at Krag Depot (`depot`):
 * 3 identical vertical tanks (`r = 3.5`, `y = 36..42`) with a raised `r = 3.625`
 * welded hoop at `y = 38` and a closed cylindrical dome cap (`r = 2.5`, `y = 42`).
 */
export function locationRevolveParts() {
  const parts = [];
  for (const t of FJORD_DEPOT_SPECS.east.tanks) {
    parts.push(...revolveShellParts({
      cx: t.x, cz: t.z, y0: t.y0 + 1,
      profile: [
        [3.5, 0], [3.5, 2],
        [3.625, 2], [3.625, 3],
        [3.5, 3], [3.5, 6],
        [2.5, 6], [2.5, 7], [0, 7],
      ],
      thickness: 0, section: 'round', id: [PALE, RUST], mat: null, group: 'krag-tanks',
    }));
  }
  return parts;
}

/**
 * Replicate `cablePylon()` stepped corner-leg tiers & ring girders 1:1 with
 * orthogonal snapped `0.5 m` legs and `0.25 m` horizontal rings (zero floating
 * steel, minimal distinct shapes, 0.00% Gate G1 holes!).
 */
function steppedCablePylonParts({ cx, cz, baseY, height, armSpan = 4, group = 'pylon' }) {
  const parts = [];
  const px = cx + 0.5, pz = cz + 0.5;
  const leg = { id: [METAL, RUST], mat: METAL, group };
  const ring = { id: [METAL, RUST], mat: RUST, group, tone: 0.95 };

  // Group contiguous y layers by cablePylon's exact stepped half-width
  const tiers = new Map();
  for (let y = baseY + 2; y <= baseY + height; y++) {
    const t = (y - baseY) / Math.max(1, height);
    const half = Math.max(1, Math.round(3 * (1 - t * 0.68)));
    if (!tiers.has(half)) tiers.set(half, { y0: y, y1: y + 1 });
    else tiers.get(half).y1 = y + 1;
  }

  for (const [half, span] of tiers) {
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      parts.push({
        kind: 'member',
        a: [snap(px + sx * half), snap(span.y0), snap(pz + sz * half)],
        b: [snap(px + sx * half), snap(span.y1), snap(pz + sz * half)],
        w: 0.5, h: 0.5, up: [0, 0, 1], ...leg,
      });
    }
    // Horizontal ring girders matching cablePylon's every-4m + taper-step rings
    for (let y = span.y0; y < span.y1; y++) {
      if ((y - baseY) % 4 !== 0 && y !== span.y0) continue;
      const ry = snap(y + 0.5);
      const corners = [
        [px - half, ry, pz - half], [px + half, ry, pz - half],
        [px + half, ry, pz + half], [px - half, ry, pz + half],
      ];
      for (let i = 0; i < 4; i++) {
        parts.push({ kind: 'member', a: corners[i].map(snap), b: corners[(i + 1) % 4].map(snap), w: 0.25, h: 0.25, ...ring });
      }
    }
  }

  // Overhead cross-arm (`axis: 'z'` -> spans x) + top beacon mast
  const armY = snap(baseY + height - 2 + 0.5);
  parts.push({
    kind: 'member',
    a: [snap(px - armSpan), armY, snap(pz)],
    b: [snap(px + armSpan), armY, snap(pz)],
    w: 0.5, h: 0.5, up: [0, 1, 0], ...leg,
  });
  parts.push({
    kind: 'member',
    a: [snap(px), snap(baseY + height + 1), snap(pz)],
    b: [snap(px), snap(baseY + height + 3), snap(pz)],
    w: 0.25, h: 0.25, up: [0, 0, 1], ...leg,
  });
  return parts;
}

/**
 * All cell-disjoint lattice & cylindrical tube part groups across the 6
 * outposts, shared 1:1 with `public/js/engine/mesh-pieces/sites/fjord-locations.js`.
 */
export function locationSteelGroups() {
  // 1. Warden Depot: 3 smooth 16-sided horizontal cylindrical fuel vessels:
  //    One continuous r=1.875 PALE body (zero buried internal end-cap disks!)
  //    plus two raised r=2.0 RUST welded steel hoop collars -> Gate G1 clean!
  const wardenTanks = [];
  const tankBody = { id: [PALE, RUST], mat: PALE, group: 'warden-tanks' };
  const tankBand = { id: [RUST, PALE], mat: RUST, group: 'warden-tanks', tone: 0.92 };
  for (const t of FJORD_DEPOT_SPECS.west.tanks) {
    const x0 = t.box.x0, x1 = t.box.x1 + 1;
    const cy = snap(t.y0 + 4.5);
    const cz = snap(Math.floor(t.z) + 0.5);
    wardenTanks.push({
      kind: 'tube', a: [snap(x0), cy, cz], b: [snap(x1), cy, cz],
      r: 1.875, sides: 16, ...tankBody,
    });
    // Raised welded steel reinforcing collars at the two saddle stations (x0+1, x1-2)
    for (const bx of [x0 + 1, x1 - 2]) {
      wardenTanks.push({
        kind: 'tube', a: [snap(bx), cy, cz], b: [snap(bx + 1), cy, cz],
        r: 2.0, sides: 16, ...tankBand,
      });
    }
  }

  // 2. Depot industrial steelwork: overhead fuel pipes, canopy portal H-columns & checkpoint clearance gantries
  const depotSteel = [];
  const steelCol = { id: [METAL], mat: METAL, group: 'depot-steel' };
  const pipeRust = { id: [RUST], mat: RUST, group: 'depot-steel', tone: 0.92 };
  // Warden overhead fuel transfer pipe (x=216, z=519..526, y=39) + stanchions
  depotSteel.push(
    { kind: 'tube', a: [216.5, 39.5, 519], b: [216.5, 39.5, 527], r: 0.375, sides: 8, ...pipeRust },
    { kind: 'member', a: [216.5, 35, 520.5], b: [216.5, 39.5, 520.5], w: 0.5, h: 0.5, up: [0, 0, 1], ...steelCol },
    { kind: 'member', a: [216.5, 35, 525.5], b: [216.5, 39.5, 525.5], w: 0.5, h: 0.5, up: [0, 0, 1], ...steelCol },
  );
  // Krag overhead fuel transfer pipe (x=808, z=500..505, y=40) + stanchions
  depotSteel.push(
    { kind: 'tube', a: [808.5, 40.5, 500], b: [808.5, 40.5, 506], r: 0.375, sides: 8, ...pipeRust },
    { kind: 'member', a: [808.5, 36, 501.5], b: [808.5, 40.5, 501.5], w: 0.5, h: 0.5, up: [0, 0, 1], ...steelCol },
    { kind: 'member', a: [808.5, 35, 504.5], b: [808.5, 40.5, 504.5], w: 0.5, h: 0.5, up: [0, 0, 1], ...steelCol },
  );
  // Warden & Krag checkpoint overhead clearance gantries (x=268 and x=756, z=505..519, y=35..41)
  for (const gx of [268, 756]) {
    depotSteel.push(
      { kind: 'member', a: [gx + 0.5, 35, 505.5], b: [gx + 0.5, 41.5, 505.5], w: 0.5, h: 0.5, up: [0, 0, 1], ...steelCol },
      { kind: 'member', a: [gx + 0.5, 35, 519.5], b: [gx + 0.5, 41.5, 519.5], w: 0.5, h: 0.5, up: [0, 0, 1], ...steelCol },
      { kind: 'member', a: [gx + 0.5, 41.5, 505], b: [gx + 0.5, 41.5, 520], w: 0.5, h: 0.5, up: [1, 0, 0], ...steelCol },
    );
  }
  // Warden & Krag vehicle service canopy portal steel columns (y=37..40 above ACCENT hazard band y=36)
  for (const c of [FJORD_LOCATION_PLANS.warden.canopy, FJORD_LOCATION_PLANS.krag.canopy]) {
    const mx = (c.x0 + c.x1) >> 1;
    for (const px of [c.x0, mx, c.x1]) {
      for (const pz of [c.z0, c.z1]) {
        depotSteel.push({
          kind: 'member',
          a: [px + 0.5, c.floorY + 3, pz + 0.5],
          b: [px + 0.5, c.roofY, pz + 0.5],
          w: 0.5, h: 0.5, up: [0, 0, 1], ...steelCol,
        });
      }
    }
  }
  // Warden & Krag highway sign pylons: slim twin 0.5 m steel H-posts below the sign board (y=35..48)
  for (const [px, pz] of [[225, 499], [798, 524]]) {
    depotSteel.push(
      { kind: 'member', a: [px + 0.5, 35, pz + 0.5], b: [px + 0.5, 48, pz + 0.5], w: 0.5, h: 0.5, up: [0, 0, 1], ...steelCol },
      { kind: 'member', a: [px + 1.5, 35, pz + 0.5], b: [px + 1.5, 48, pz + 0.5], w: 0.5, h: 0.5, up: [0, 0, 1], ...steelCol },
    );
  }

  // 3. Rime Quarry: Warren steel conveyor truss + Crusher Tower portal legs & mast
  const Q = FJORD_LOCATION_PLANS.quarry;
  const T = Q.conveyor;
  const C = Q.crusher;
  const qStyle = { id: [METAL], mat: METAL, group: 'quarry-steel' };
  const quarrySteel = [
    ...trussSpanParts({
      minX: T.minX, maxX: T.maxX, minZ: T.minZ, maxZ: T.maxZ,
      y0: T.y0, y1: T.y1, axis: T.axis, bayEvery: T.bayEvery,
      chordW: 0.5, webW: 0.25, chordMat: METAL, webMat: RUST, ids: [METAL, RUST], group: 'quarry-steel',
    }),
    // Grounded steel legs under conveyor truss corners (z=333, 347)
    ...[[T.minX, T.minZ], [T.maxX, T.minZ], [T.minX, T.maxZ], [T.maxX, T.maxZ]].map(([lx, lz]) => ({
      kind: 'member',
      a: [lx + 0.5, 38, lz + 0.5],
      b: [lx + 0.5, T.y0 + 0.5, lz + 0.5],
      w: 0.5, h: 0.5, up: [0, 0, 1], ...qStyle,
    })),
    // Crusher Tower 4 tall structural steel portal legs (y=37..44) + roof beacon mast
    ...[[C.x0, C.z0], [C.x1, C.z0], [C.x0, C.z1], [C.x1, C.z1]].map(([lx, lz]) => ({
      kind: 'member',
      a: [lx + 0.5, C.floorY + 1, lz + 0.5],
      b: [lx + 0.5, C.floorY + 8.5, lz + 0.5],
      w: 0.5, h: 0.5, up: [0, 0, 1], ...qStyle,
    })),
    // Crusher discharge chute steel stanchion & rooftop mast
    { kind: 'member', a: [207.5, 40, 335.5], b: [207.5, 45.5, 335.5], w: 0.5, h: 0.5, up: [0, 0, 1], ...qStyle },
    { kind: 'member', a: [200.5, 59, 329.5], b: [200.5, 61, 329.5], w: 0.25, h: 0.25, up: [0, 0, 1], ...qStyle },
  ];

  // 4. Pylon Ridge: Twin towering stepped alpine cableway pylons + substation busbar portal
  const P = FJORD_LOCATION_PLANS.pylon;
  const subLeg = { id: [METAL], mat: METAL, group: 'pylon-steel' };
  const subBus = { id: [RUST], mat: RUST, group: 'pylon-steel', tone: 0.94 };
  const pylonSteel = [
    ...steppedCablePylonParts({ ...P.mainPylon, armSpan: 4, group: 'pylon-steel' }),
    ...steppedCablePylonParts({ ...P.southPylon, armSpan: 4, group: 'pylon-steel' }),
    // Electrical transformer rack overhead portal (855..859 x 692..699, y=43..49)
    ...[[855, 692], [859, 692], [855, 699], [859, 699]].map(([lx, lz]) => ({
      kind: 'member', a: [lx + 0.5, 43, lz + 0.5], b: [lx + 0.5, 49.5, lz + 0.5],
      w: 0.5, h: 0.5, up: [0, 0, 1], ...subLeg,
    })),
    { kind: 'member', a: [855.5, 49.5, 692.5], b: [859.5, 49.5, 692.5], w: 0.25, h: 0.25, ...subBus },
    { kind: 'member', a: [855.5, 49.5, 699.5], b: [859.5, 49.5, 699.5], w: 0.25, h: 0.25, ...subBus },
    { kind: 'member', a: [855.5, 49.5, 692.5], b: [855.5, 49.5, 699.5], w: 0.25, h: 0.25, ...subBus },
    { kind: 'member', a: [859.5, 49.5, 692.5], b: [859.5, 49.5, 699.5], w: 0.25, h: 0.25, ...subBus },
  ];

  return { wardenTanks, depotSteel, quarrySteel, pylonSteel };
}

// ------------------------------------------------------------ guarded pass API

/**
 * Guarded pass view scoped strictly to one place's `SITE_BOXES[id]`.
 * Prevents out-of-box spillover AND skips cells that `pass.refusal` protects
 * (e.g. ground-level paving on sloped foundations), guaranteeing `refused === 0`.
 */
function scopedPass(pass, b) {
  return {
    mapId: pass.mapId,
    dimensions: pass.dimensions,
    get: (x, y, z) => pass.get(x, y, z),
    solid: (x, y, z) => pass.solid(x, y, z),
    refusal: (x, y, z, s) => (pass.refusal ? pass.refusal(x, y, z, s) : null),
    put(x, y, z, shape) {
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ || y < b.y0 || y > b.y1) return false;
      if (pass.refusal && pass.refusal(x, y, z, shape)) return false;
      return pass.put(x, y, z, shape);
    },
  };
}

function buildingsIn(kit, locationId) {
  return kit.features.filter((f) => f.kind === 'building' && f.location === locationId);
}

/** Shared Nordic building finisher: framed windows, stairs, pitched roofs, lamps & door surrounds. */
function finishBuilding(sp, draft, b, { roof = true, doors = false } = {}) {
  shapeNordicBuilding(sp, draft, doors ? b : { ...b, doors: [] }, {
    frame: TIMBER,
    sill: DUST_SANDSTONE,
    lintel: null,
    shutters: null,
    casing: DUST_SANDSTONE,
    quoins: false,
    roof: roof && (b.roofMat === ROOF || b.roofMat === CORRUGATED_STEEL),
    lamps: true,
    stairs: true,
  });
}

/** Shape a `checkpointGate` concrete guard booth's framed windows & caged ceiling lamp. */
function shapeGateBooth(sp, { cx, cz, floorY }) {
  nordicWindow(sp, null, { face: '-z', line: cz - 2, u0: cx, u1: cx, y0: floorY + 2, y1: floorY + 2, frame: TIMBER, sill: DUST_SANDSTONE, lintel: null });
  nordicWindow(sp, null, { face: '+z', line: cz + 2, u0: cx, u1: cx, y0: floorY + 2, y1: floorY + 2, frame: TIMBER, sill: DUST_SANDSTONE, lintel: null });
  cagedLamp(sp, cx, floorY + 4, cz, { mount: 'ceiling', cage: METAL });
}

/** Slim 0.25 m tapered fascia chamfer around a flat depot vehicle-service canopy overhang (`y = roofY`). */
function bevelCanopyOverhang(draft, sp, { x0, z0, x1, z1, roofY }) {
  const ox0 = x0 - 1, ox1 = x1 + 1, oz0 = z0 - 1, oz1 = z1 + 1;
  const ok = (id) => id === CORRUGATED_STEEL || id === ACCENT || id === TEAL_SIDING;
  for (let x = ox0; x <= ox1; x++) {
    if (ok(sp.get(x, roofY, oz0))) draft.paint(x, roofY, oz0, (ix, iy, iz) => (iy === 0 || (iy === 1 && iz === 0) ? 0 : undefined));
    if (ok(sp.get(x, roofY, oz1))) draft.paint(x, roofY, oz1, (ix, iy, iz) => (iy === 0 || (iy === 1 && iz === 3) ? 0 : undefined));
  }
  for (let z = oz0 + 1; z <= oz1 - 1; z++) {
    if (ok(sp.get(ox0, roofY, z))) draft.paint(ox0, roofY, z, (ix, iy) => (iy === 0 || (iy === 1 && ix === 0) ? 0 : undefined));
    if (ok(sp.get(ox1, roofY, z))) draft.paint(ox1, roofY, z, (ix, iy) => (iy === 0 || (iy === 1 && ix === 3) ? 0 : undefined));
  }
}

/** Chamfer top & bottom outer edges of a depot highway sign pylon board (`x..x+1, z-2..z+2, y=48..53`). */
function bevelSignBoard(draft, sp, px, pz) {
  const ok = (id) => id === ACCENT || id === YELLOW_SIDING || id === PALE;
  for (let x = px; x <= px + 1; x++) {
    for (let z = pz - 2; z <= pz + 2; z++) {
      if (ok(sp.get(x, 48, z))) draft.paint(x, 48, z, (ix, iy) => (iy === 0 && (x === px ? ix === 0 : ix === 3) ? 0 : undefined));
      if (ok(sp.get(x, 53, z))) draft.paint(x, 53, z, (ix, iy) => (iy === 3 && (x === px ? ix === 0 : ix === 3) ? 0 : undefined));
    }
  }
}

// ------------------------------------------------------ 1. Warden Depot shapes

function shapeWardenDepot(pass, kit, steel) {
  const P = FJORD_LOCATION_PLANS.warden;
  const sp = scopedPass(pass, P.box);
  const draft = createDraft(sp);

  for (const b of buildingsIn(kit, 'warden-depot')) {
    if (b.bunker) shapeConcreteBunker(sp, b);
    else finishBuilding(sp, draft, b, { roof: true, doors: false });
  }

  shapeGateBooth(sp, P.gateBooth);
  bevelCanopyOverhang(draft, sp, P.canopy);
  bevelSignBoard(draft, sp, 225, 499);
  // Frame parked arctic snowplow truck cab windshield (`checkWindow`-safe!)
  nordicWindow(sp, null, { face: '+x', line: 272, u0: 495, u1: 497, y0: 37, y1: 37, frame: TIMBER, sill: DUST_SANDSTONE, lintel: null });

  // Sandbagged fuel-tank bund & SE defensive trench sandbags
  const bund = P.bund;
  shapeSandbags(sp, [bund.x0, 35, bund.z0, bund.x1, 37, bund.z1]);
  shapeSandbags(sp, [249, 34, 529, 274, 37, 542]);

  // Munitions crate bunkers: rooftop sandbags + concrete brow coping
  for (const cb of P.crateBunkers) {
    shapeSandbags(sp, [cb.x0, cb.y1 + 1, cb.z0, cb.x1, cb.y1 + 1, cb.z1]);
  }

  // Caged overhead lamps across service canopy, munitions bunkers & booth
  for (const l of P.lamps) cagedLamp(sp, l.x, l.y, l.z, { mount: l.mount, cage: METAL });

  draft.commit();
  shapeEntrances(sp, kit, P.box);

  // 1:1 smooth 16-sided horizontal fuel vessels + depot steelwork twin
  applyLatticeParts(sp, steel.wardenTanks);
  applyLatticeParts(sp, steel.depotSteel);
}

// -------------------------------------------------------- 2. Krag Depot shapes

function shapeKragDepot(pass, kit, steel, revolve) {
  const P = FJORD_LOCATION_PLANS.krag;
  const sp = scopedPass(pass, P.box);
  const draft = createDraft(sp);

  for (const b of buildingsIn(kit, 'krag-depot')) {
    if (b.bunker) {
      shapeConcreteBunker(sp, b);
    } else {
      finishBuilding(sp, draft, b, { roof: false, doors: true });
      // Undercut concrete cornice along the maintenance garage upper eave
      corniceBand(draft, sp, { face: '-z', line: b.minZ, u0: b.minX + 1, u1: b.maxX - 1, y: b.eave, trim: DUST_SANDSTONE, undercut: true });
      corniceBand(draft, sp, { face: '+z', line: b.maxZ, u0: b.minX + 1, u1: b.maxX - 1, y: b.eave, trim: DUST_SANDSTONE, undercut: true });
      // Frame the raised monitor clerestory GLASS windows with matching TIMBER/DUST_SANDSTONE frame
      const monY = b.eave + 2;
      const mz = (b.minZ + b.maxZ) >> 1;
      for (const lz of [mz - 1, mz + 1]) {
        const face = lz < mz ? '-z' : '+z';
        for (let x = b.minX + 2; x <= b.maxX - 2; x++) {
          if (sp.get(x, monY, lz) === GLASS) {
            nordicWindow(sp, null, { face, line: lz, u0: x, u1: x, y0: monY, y1: monY, frame: TIMBER, sill: DUST_SANDSTONE, lintel: null });
          }
        }
      }
    }
  }

  shapeGateBooth(sp, P.gateBooth);
  bevelCanopyOverhang(draft, sp, P.canopy);
  bevelSignBoard(draft, sp, 798, 524);
  // Frame parked SW arctic snowplow truck cab windshield
  nordicWindow(sp, null, { face: '+x', line: 766, u0: 535, u1: 537, y0: 37, y1: 37, frame: TIMBER, sill: DUST_SANDSTONE, lintel: null });

  // Tank-farm bund sandbags & SW perimeter sandbag line
  const bund = P.bund;
  shapeSandbags(sp, [bund.x0, 36, bund.z0, bund.x1, 38, bund.z1]);
  shapeSandbags(sp, [749, 34, 527, 770, 37, 546]);

  for (const cb of P.crateBunkers) {
    shapeSandbags(sp, [cb.x0, cb.y1 + 1, cb.z0, cb.x1, cb.y1 + 1, cb.z1]);
  }

  for (const l of P.lamps) cagedLamp(sp, l.x, l.y, l.z, { mount: l.mount, cage: METAL });

  draft.commit();
  shapeEntrances(sp, kit, P.box);

  // 1:1 smooth revolved upright fuel tanks + depot steelwork twin
  applyLatticeParts(sp, revolve);
  applyLatticeParts(sp, steel.depotSteel);
}

// ---------------------------------------------------- 3. Skald Crossing shapes

function shapeSkaldCrossing(pass, kit) {
  const P = FJORD_LOCATION_PLANS.skald;
  const sp = scopedPass(pass, P.box);
  const draft = createDraft(sp);

  for (const b of buildingsIn(kit, 'skald-crossing')) {
    if (b.bunker) {
      shapeConcreteBunker(sp, b);
    } else {
      finishBuilding(sp, draft, b, { roof: true, doors: true });
      // Architectural cornice molding under the watchtower & shelter eaves
      corniceBand(draft, sp, { face: '-z', line: b.minZ, u0: b.minX + 1, u1: b.maxX - 1, y: b.eave, trim: DUST_SANDSTONE, undercut: true });
      corniceBand(draft, sp, { face: '+z', line: b.maxZ, u0: b.minX + 1, u1: b.maxX - 1, y: b.eave, trim: DUST_SANDSTONE, undercut: true });
      corniceBand(draft, sp, { face: '-x', line: b.minX, u0: b.minZ + 1, u1: b.maxZ - 1, y: b.eave, trim: DUST_SANDSTONE, undercut: true });
      corniceBand(draft, sp, { face: '+x', line: b.maxX, u0: b.minZ + 1, u1: b.maxZ - 1, y: b.eave, trim: DUST_SANDSTONE, undercut: true });
    }
  }

  // Forward trench sandbag parapets & MG nest + concrete trench wall coping
  shapeSandbags(sp, [353, 28, 475, 400, 33, 543]);
  shapeWallCoping(sp, [353, 30, 475, 398, 32, 503], { materials: CONCRETE });

  draft.commit();
  shapeEntrances(sp, kit, P.box);
}

// ------------------------------------------------- 4. Avalanche Gallery shapes

function shapeAvalancheGallery(pass, kit) {
  const P = FJORD_LOCATION_PLANS.avalanche;
  const sp = scopedPass(pass, P.box);
  const draft = createDraft(sp);

  // Attached concrete checkpoint booth, NW guard shelter & NE flank pillbox
  for (const b of buildingsIn(kit, 'avalanche-gallery')) {
    if (b.bunker) {
      shapeConcreteBunker(sp, b);
    } else {
      finishBuilding(sp, draft, b, { roof: true, doors: b.wall === CONCRETE });
      if (b.wall === CONCRETE) {
        corniceBand(draft, sp, { face: '-z', line: b.minZ, u0: b.minX + 1, u1: b.maxX - 1, y: b.eave, trim: DUST_SANDSTONE, undercut: true });
        corniceBand(draft, sp, { face: '+z', line: b.maxZ, u0: b.minX + 1, u1: b.maxX - 1, y: b.eave, trim: DUST_SANDSTONE, undercut: true });
      }
    }
  }

  // Downhill dressed granite colonnade parapet coping, arched upper corbels & lower plinth bevels!
  shapeWallCoping(sp, [623, 32, 518, 673, 32, 519], { materials: DUST_SANDSTONE });
  for (const px of P.pillarXs) {
    for (const [colX, edge] of [[px, 'left'], [px + 1, 'right']]) {
      if (colX > 673) continue;
      for (const z of [518, 519]) {
        // Upper 0.25 m arch corbel chamfer under the tunnel ceiling lintel (y = 37)
        if (sp.get(colX, 37, z) === DUST_SANDSTONE) {
          draft.paint(colX, 37, z, (ix, iy, iz) => {
            const [q] = wallQ('-z', ix, iz);
            if (iy === 0 && ((edge === 'left' && q === 0) || (edge === 'right' && q === 3))) return 0;
            return undefined;
          });
        }
        // Lower granite plinth shoulder bevel resting on parapet sill (y = 33)
        if (sp.get(colX, 33, z) === DUST_SANDSTONE) {
          draft.paint(colX, 33, z, (ix, iy, iz) => {
            const [q] = wallQ('-z', ix, iz);
            if (iy === 3 && ((edge === 'left' && q === 0) || (edge === 'right' && q === 3))) return 0;
            return undefined;
          });
        }
      }
    }
  }

  // Undercut concrete brow cornice running along the south gallery ceiling lintel (y = 38, z = 519)
  // plus sleek beveled underside on the orange ACCENT tunnel portal beams (x = 623, 634, 647, 673)
  for (const w of [P.westWing, P.eastWing]) {
    corniceBand(draft, sp, { face: '+z', line: 519, u0: w.x0 + 1, u1: w.x1 - 1, y: w.ceilingY, trim: DUST_SANDSTONE, undercut: true });
    for (const [mx, outerX] of [[w.x0, 0], [w.x1, 3]]) {
      for (let z = 509; z <= 514; z++) {
        if (sp.get(mx, w.ceilingY, z) !== ACCENT) continue;
        draft.paint(mx, w.ceilingY, z, (ix, iy) => (iy === 0 && ix === outerX ? 0 : undefined));
      }
    }
  }

  // Tunnel ceiling & inner north-wall recessed caged warm lamps
  for (const l of P.lamps) {
    cagedLamp(sp, l.x, l.y, l.z, { mount: l.mount, face: l.face ?? '+z', cage: METAL });
  }

  // Flanking sandbag defenses
  shapeSandbags(sp, [624, 29, 524, 670, 34, 537]);

  draft.commit();
  shapeEntrances(sp, kit, P.box);
}

// ------------------------------------------------------- 5. Rime Quarry shapes

function shapeRimeQuarry(pass, kit, steel) {
  const P = FJORD_LOCATION_PLANS.quarry;
  const sp = scopedPass(pass, P.box);
  const draft = createDraft(sp);

  // Blasting shed (`nordicBuilding`, Falu-red Nordic timber + pitched corrugated roof -> smooth roofSkins!)
  for (const b of buildingsIn(kit, 'rime-quarry')) {
    finishBuilding(sp, draft, b, { roof: true, doors: true });
  }

  // Crusher tower control-cab framed GLASS windows & caged lamps
  const C = P.crusher;
  nordicWindow(sp, null, { face: '-x', line: C.x0, u0: C.z0 + 2, u1: C.z1 - 2, y0: C.floorY + 13, y1: C.floorY + 14, frame: TIMBER, sill: DUST_SANDSTONE, lintel: null });
  nordicWindow(sp, null, { face: '-z', line: C.z0, u0: C.x0 + 2, u1: C.x1 - 2, y0: C.floorY + 13, y1: C.floorY + 14, frame: TIMBER, sill: DUST_SANDSTONE, lintel: null });
  // Frame parked arctic dump truck cab windshield
  nordicWindow(sp, null, { face: '+z', line: 344, u0: 191, u1: 193, y0: 39, y1: 39, frame: TIMBER, sill: DUST_SANDSTONE, lintel: null });
  for (const l of P.lamps) cagedLamp(sp, l.x, l.y, l.z, { mount: l.mount, face: l.face ?? '-x', cage: METAL });

  shapeSandbags(sp, [188, 36, 325, 195, 39, 327]);

  draft.commit();
  shapeEntrances(sp, kit, P.box);

  // 1:1 smooth Warren conveyor truss + Crusher Tower steel portal legs & mast
  applyLatticeParts(sp, steel.quarrySteel);
}

// ------------------------------------------------------- 6. Pylon Ridge shapes

function shapePylonRidge(pass, kit, steel) {
  const P = FJORD_LOCATION_PLANS.pylon;
  const sp = scopedPass(pass, P.box);
  const draft = createDraft(sp);

  // Cozy Falu-red mountain guard cabin & Overlook Bunker
  for (const b of buildingsIn(kit, 'pylon-ridge')) {
    if (b.bunker) shapeConcreteBunker(sp, b);
    else finishBuilding(sp, draft, b, { roof: true, doors: true });
  }

  // Sculpt iron fireplace grate over the cabin's glowing MOLTEN hearth
  const H = P.hearth;
  furnaceGrate(sp, H.x, H.y, H.z, { face: H.face, grate: METAL });

  // Western crest sandbag firing line & south Y-junction MG nest
  shapeSandbags(sp, [815, 42, 664, 830, 50, 723]);

  draft.commit();
  shapeEntrances(sp, kit, P.box);

  // 1:1 twin stepped alpine steel cableway towers & substation busbar portal
  applyLatticeParts(sp, steel.pylonSteel);
}

// ------------------------------------------------------------ master entrypoint

/** Shape all 6 Ironfjord non-flag tactical combat pockets. */
export function shapeSite(pass, kit) {
  const steel = locationSteelGroups();
  const revolve = locationRevolveParts();
  shapeWardenDepot(pass, kit, steel);
  shapeKragDepot(pass, kit, steel, revolve);
  shapeSkaldCrossing(pass, kit);
  shapeAvalancheGallery(pass, kit);
  shapeRimeQuarry(pass, kit, steel);
  shapePylonRidge(pass, kit, steel);
}
