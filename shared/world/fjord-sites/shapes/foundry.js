// Shaped cells & 1:1 lattice/revolve parts twin of Flag G: Borealis Foundry (`fjord`).
// Replace-only micro-geometry pass over `../foundry.js`:
//   - Pitched corrugated & Norwegian slate roofs (`shapeRoof` -> smooth `roofSkins`)
//   - Framed industrial lancet & Nordic casement `GLASS` windows (`checkWindow`-safe!)
//   - Iron furnace grates (`furnaceGrate`) over glowing `MOLTEN` blast furnaces & boiler hearths
//   - Steel-caged emissive `MC_GLOWSTONE` bulkhead, ceiling & floodlight post lamps (`cagedLamp`)
//   - Walkable 0.25 m interior steel catwalk staircases & exterior entrance flights (`flight`)
//   - Doorway granite surrounds, bunker embrasure slits, sandbag courses & ore-bin coping
//   - 1:1 `lattice-parts.js` steelwork twin (`foundrySteel()`) using exact multiple-of-3 45° Warren
//     truss bays (`bayEvery = 3, dy = 3`, zero stub bays!) for lean distinct-shape reuse
//   - 1:1 `revolve` twin (`foundryRevolve()`) for twin towering soot-brick smokestacks & 4 ore silos
//
// Generator / shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  ACCENT, BARRICADE, BUS_YELLOW, CONCRETE, CORRUGATED_STEEL, DUST_SANDSTONE,
  METAL, PALE, RUST, TIMBER,
} from '../../blocks.js';
import { FOUNDRY_LAYOUT } from '../foundry.js';
import {
  applyLatticeParts, cagedLamp, catwalkParts, coping, courses, craneParts, createDraft,
  createShape, doorReveal, flight, furnaceGrate, industrialClerestory, revolveShellParts,
  shapeConcreteBunker, shapeEntrances, shapeHasMaterial, shapeNordicBuilding, shapeRoof,
  trussSpanParts,
} from './shared.js';

export const ENABLED = true;
export const SITE = 'foundry';
/** Inclusive voxel box matching SITE_BOXES.foundry (650..810 x 696..854). */
export const BOX = Object.freeze({ x0: 650, y0: 1, z0: 696, x1: 810, y1: 111, z1: 854 });

/** Exact roof search boxes consumed by `public/js/engine/mesh-pieces/sites/fjord-foundry.js`. */
export const FOUNDRY_ROOF_BOXES = Object.freeze({
  hallNorth: Object.freeze({ x0: 689, x1: 727, y0: 47, y1: 52, z0: 724, z1: 729 }),
  hallSouth: Object.freeze({ x0: 689, x1: 727, y0: 47, y1: 52, z0: 741, z1: 746 }),
  annex:     Object.freeze({ x0: 748, x1: 766, y0: 45, y1: 56, z0: 725, z1: 743 }),
  dispatch:  Object.freeze({ x0: 755, x1: 779, y0: 45, y1: 58, z0: 786, z1: 806 }),
  platform:  Object.freeze({ x0: 732, x1: 762, y0: 41, y1: 45, z0: 815, z1: 821 }),
});

/** Deterministic crane metadata matching `cranePortal()` in `../foundry.js` (no kit needed). */
function portalCraneInfo() {
  const pc = FOUNDRY_LAYOUT.portalCrane;
  const fx = Math.floor(pc.cx), fz = Math.floor(pc.cz);
  const deckY = pc.floorY + pc.portalH;
  const cabTop = deckY + pc.cabH;
  const apexY = cabTop + 5;
  const boomReach = Math.min(pc.boomLen, 8);
  const tipY = cabTop + Math.round(boomReach * 0.7);
  const hookDrop = Math.max(1, Math.min(2, 9 - boomReach));
  const hookY = Math.max(pc.floorY + 4, tipY - hookDrop);
  return {
    x: fx + 0.5, z: fz + 0.5,
    baseY: pc.floorY, deckY, cabTop, apexY,
    span: pc.span, boomDir: pc.boomDir,
    mast: [fx + 0.5, apexY + 0.5, fz + 2.5],
    tip: [fx + 0.5, tipY + 0.5, fz + boomReach + 0.5],
    hookY,
  };
}

// -------------------------------------------- 1:1 lattice steelwork parts lists

/**
 * All Borealis Foundry lattice steelwork grouped into cell-disjoint lists
 * (plain JSON-able data shared 1:1 between `writeParts` here and `drawPartsSteps`
 * in `public/js/engine/mesh-pieces/sites/fjord-foundry.js`).
 * Every truss span is an exact multiple of 3 m (`bayEvery: 3, dy: 3`, exact 45° bays!).
 */
export function foundrySteel() {
  const { hall, flueBridge: fb, pipeBridge: pb, conveyor: cv, siloCatwalk: sc, railGantry: rg, substation: sub } = FOUNDRY_LAYOUT;

  // 1. 30 m Open Elevated Ore-Conveyor Truss soaring over e-g road (exact 10 x 3 m bays!)
  // Enclosed floor & corrugated roof hood stay solid cubes -> crisp weatherproof gallery & lean tris!
  const conveyor = [
    ...trussSpanParts({
      minX: cv.minX, maxX: cv.maxX, minZ: cv.minZ, maxZ: cv.maxZ, y0: cv.y0, y1: cv.y1,
      axis: 'z', bayEvery: 3, chordMat: METAL, webMat: RUST, ids: [METAL, RUST], group: 'conveyor',
    }),
    ...cv.pierZs.flatMap((pz) => [
      { kind: 'member', a: [cv.minX + 0.5, 36.5, pz + 0.5], b: [cv.minX + 0.5, cv.y0 + 0.5, pz + 0.5], w: 0.5, h: 0.5, id: [METAL], mat: METAL, group: 'conveyor' },
      { kind: 'member', a: [cv.maxX + 0.5, 36.5, pz + 0.5], b: [cv.maxX + 0.5, cv.y0 + 0.5, pz + 0.5], w: 0.5, h: 0.5, id: [METAL], mat: METAL, group: 'conveyor' },
      { kind: 'member', a: [cv.minX + 0.5, cv.y0 - 0.5, pz + 0.5], b: [cv.maxX + 0.5, cv.y0 - 0.5, pz + 0.5], w: 0.5, h: 0.5, id: [METAL], mat: METAL, group: 'conveyor' },
    ]),
  ];

  // 2. Twin-Chimney Overhead Exhaust Truss Bridge (exact 10 x 3 = 30 m bays!) + boxed steel flue duct
  const flueBridge = [
    ...trussSpanParts({
      minX: fb.minX, maxX: fb.maxX, minZ: fb.minZ, maxZ: fb.maxZ, y0: fb.y0, y1: fb.y1,
      axis: 'x', bayEvery: 3, chordMat: METAL, webMat: RUST, ids: [METAL, RUST], group: 'flue-bridge',
    }),
    ...fb.piers.flatMap((px) => [
      { kind: 'member', a: [px + 0.5, 36.5, fb.minZ + 0.5], b: [px + 0.5, fb.y0 + 0.5, fb.minZ + 0.5], w: 0.5, h: 0.5, id: [METAL], mat: METAL, group: 'flue-bridge' },
      { kind: 'member', a: [px + 0.5, 36.5, fb.maxZ + 0.5], b: [px + 0.5, fb.y0 + 0.5, fb.maxZ + 0.5], w: 0.5, h: 0.5, id: [METAL], mat: METAL, group: 'flue-bridge' },
      { kind: 'member', a: [px + 0.5, fb.y0 - 0.5, fb.minZ + 0.5], b: [px + 0.5, fb.y0 - 0.5, fb.maxZ + 0.5], w: 0.5, h: 0.5, id: [METAL], mat: METAL, group: 'flue-bridge' },
    ]),
    { kind: 'member', a: [fb.minX, fb.y0 + 1.5, fb.minZ + 1.5], b: [fb.maxX + 1, fb.y0 + 1.5, fb.minZ + 1.5], w: 0.75, h: 0.75, id: [RUST], mat: RUST, group: 'flue-bridge', tone: 0.92 },
  ];

  // 3. Overhead Hall-to-Annex Pipe Bridge over krag-g road (exact 6 x 3 = 18 m bays!)
  const pipeBridge = [
    ...trussSpanParts({
      minX: pb.minX, maxX: pb.maxX, minZ: pb.minZ, maxZ: pb.maxZ, y0: pb.y0, y1: pb.y1,
      axis: 'x', bayEvery: 3, chordMat: METAL, webMat: RUST, ids: [METAL, RUST], group: 'pipe-bridge',
    }),
    { kind: 'member', a: [pb.pierX + 0.5, 36.5, pb.minZ + 0.5], b: [pb.pierX + 0.5, pb.y0 + 0.5, pb.minZ + 0.5], w: 0.5, h: 0.5, id: [METAL], mat: METAL, group: 'pipe-bridge' },
    { kind: 'member', a: [pb.pierX + 0.5, 36.5, pb.maxZ + 0.5], b: [pb.pierX + 0.5, pb.y0 + 0.5, pb.maxZ + 0.5], w: 0.5, h: 0.5, id: [METAL], mat: METAL, group: 'pipe-bridge' },
    { kind: 'member', a: [pb.minX, pb.y0 + 1.5, pb.minZ + 1.5], b: [pb.maxX + 1, pb.y0 + 1.5, pb.minZ + 1.5], w: 0.5, h: 0.5, id: [RUST], mat: RUST, group: 'pipe-bridge', tone: 0.92 },
  ];

  // 4. Blast Furnace Hall Interior Elevated Steel Catwalks (top flush at y = 41.0 -> walkable off stairs!)
  //    Flanking wings (x = 691..699, 717..725) extend 1 m north to z = 741 with open entries into the
  //    west/east side balconies, while x = 700..716 sets back to z = 742 keeping z = 741 clear AIR for BOREALIS FOUNDRY sign!
  const cy = hall.catwalkY;
  const hallCatwalks = [
    { kind: 'platform', min: [hall.minX + 1, cy + 0.75, hall.maxZ - 4], max: [694, cy + 1, hall.maxZ - 2], id: [METAL], mat: METAL, group: 'catwalk' },
    ...catwalkParts({
      min: [694, cy + 0.75, hall.maxZ - 4],
      max: [700, cy + 1, hall.maxZ - 2],
      railSides: ['-z'], deckMat: METAL, railMat: RUST, ids: [METAL, RUST], group: 'catwalk',
    }),
    ...catwalkParts({
      min: [700, cy + 0.75, hall.maxZ - 3],
      max: [702, cy + 1, hall.maxZ - 2],
      railSides: ['-z'], deckMat: METAL, railMat: RUST, ids: [METAL, RUST], group: 'catwalk',
    }),
    ...catwalkParts({
      min: [714, cy + 0.75, hall.maxZ - 3],
      max: [717, cy + 1, hall.maxZ - 2],
      railSides: ['-z'], deckMat: METAL, railMat: RUST, ids: [METAL, RUST], group: 'catwalk',
    }),
    ...catwalkParts({
      min: [717, cy + 0.75, hall.maxZ - 4],
      max: [723, cy + 1, hall.maxZ - 2],
      railSides: ['-z'], deckMat: METAL, railMat: RUST, ids: [METAL, RUST], group: 'catwalk',
    }),
    { kind: 'platform', min: [723, cy + 0.75, hall.maxZ - 4], max: [hall.maxX, cy + 1, hall.maxZ - 2], id: [METAL], mat: METAL, group: 'catwalk' },
    { kind: 'platform', min: [698, cy + 0.75, hall.maxZ - 2], max: [719, cy + 1, hall.maxZ], id: [METAL], mat: METAL, group: 'catwalk' },
    ...catwalkParts({
      min: [hall.minX + 1, cy + 0.75, 731],
      max: [hall.minX + 4, cy + 1, hall.maxZ - 4],
      railSides: ['+x'], deckMat: METAL, railMat: RUST, ids: [METAL, RUST], group: 'catwalk',
    }),
    ...catwalkParts({
      min: [hall.maxX - 3, cy + 0.75, 731],
      max: [hall.maxX, cy + 1, hall.maxZ - 4],
      railSides: ['-x'], deckMat: METAL, railMat: RUST, ids: [METAL, RUST], group: 'catwalk',
    }),
  ];

  // 5. Blast Furnace Hall Overhead Travelling Bridge Crane Truss (exact 6 x 3 = 18 m bays!)
  const hallCrane = trussSpanParts({
    minX: 706, maxX: 710, minZ: hall.minZ + 1, maxZ: hall.maxZ - 1, y0: hall.craneY0, y1: hall.craneY1,
    axis: 'z', bayEvery: 3, chordMat: METAL, webMat: RUST, ids: [METAL, RUST], group: 'hall-crane',
  });

  // 6. Silo-Top Inspection Catwalk along north flank of all 4 silos (686..715, z = 790..791, y = 47..48)
  const siloCatwalk = catwalkParts({
    min: [sc.minX, sc.y + 0.75, sc.minZ],
    max: [sc.maxX + 1, sc.y + 1, sc.maxZ + 1],
    railSides: ['-z'], deckMat: METAL, railMat: RUST, ids: [METAL, RUST], group: 'silo-catwalk',
  });

  // 7. Rail-Yard Portal Bridge Gantry straddling Tracks 1 & 2 (exact 4 x 3 = 12 m bays!)
  const railGantry = [
    ...trussSpanParts({
      minX: rg.minX, maxX: rg.maxX, minZ: rg.minZ, maxZ: rg.maxZ, y0: rg.y0, y1: rg.y1,
      axis: 'z', bayEvery: 3, chordMat: METAL, webMat: RUST, ids: [METAL, RUST], group: 'gantry',
    }),
    ...[[rg.minX, rg.minZ], [rg.maxX, rg.minZ], [rg.minX, rg.maxZ], [rg.maxX, rg.maxZ]].map(([lx, lz]) => ({
      kind: 'member', a: [lx + 0.5, rg.floorY + 2, lz + 0.5], b: [lx + 0.5, rg.y0 + 0.5, lz + 0.5],
      w: 0.5, h: 0.5, id: [METAL], mat: METAL, group: 'gantry',
    })),
    { kind: 'member', a: [rg.minX + 0.5, rg.y0 - 1.5, rg.minZ + 0.5], b: [rg.maxX + 0.5, rg.y0 - 1.5, rg.minZ + 0.5], w: 0.5, h: 0.5, id: [RUST], mat: RUST, group: 'gantry' },
    { kind: 'member', a: [rg.minX + 0.5, rg.y0 - 1.5, rg.maxZ + 0.5], b: [rg.maxX + 0.5, rg.y0 - 1.5, rg.maxZ + 0.5], w: 0.5, h: 0.5, id: [RUST], mat: RUST, group: 'gantry' },
    { kind: 'member', a: [703.5, rg.y0 - 4, 824.5], b: [703.5, rg.y0 - 2, 824.5], w: 0.25, h: 0.25, id: [RUST, METAL], mat: RUST, group: 'gantry' },
  ];

  // 8. South Slewing Portal Crane (1:1 craneParts twin!)
  const portalCrane = craneParts(portalCraneInfo(), {
    ids: [METAL, RUST, BUS_YELLOW], group: 'crane',
  });

  // 9. Horizontal High-Voltage Steel Power Conductors (reuses standard 0.25 m horizontal bar!)
  const cables = [
    { kind: 'member', a: [sub.x + 2, sub.cableY0 + 0.5, sub.z - 1.5], b: [sub.cableTargetX, sub.cableY0 + 0.5, sub.z - 1.5], w: 0.25, h: 0.25, id: [METAL], mat: METAL, group: 'cables' },
    { kind: 'member', a: [sub.x + 2, sub.cableY0 + 0.5, sub.z + 2.5], b: [sub.cableTargetX, sub.cableY0 + 0.5, sub.z + 2.5], w: 0.25, h: 0.25, id: [METAL], mat: METAL, group: 'cables' },
  ];

  // 10. Sleek 0.25 m Yard Floodlight Steel Stanchions (starts at baseY + 2 above flared steel anchor shoe!)
  const floodMasts = FOUNDRY_LAYOUT.floodlights.map((fl) => ({
    kind: 'member',
    a: [fl.x + 0.5, fl.baseY + 2.0, fl.z + 0.5],
    b: [fl.x + 0.5, fl.baseY + 8.0, fl.z + 0.5],
    w: 0.25, h: 0.25, id: [METAL], mat: METAL, group: 'flood-mast',
  }));

  return { conveyor, flueBridge, pipeBridge, hallCatwalks, hallCrane, siloCatwalk, railGantry, portalCrane, cables, floodMasts };
}

// ----------------------------------------- 1:1 smooth revolved bodies parts list

/**
 * Smooth bodies of revolution for Borealis Foundry:
 *   - Twin Towering Smokestacks (chamfered concrete plinth r=2.875->2.5 + stepped brick shaft + hollow top throat!)
 *   - 4 Cylindrical Ore & Fuel Silos (chamfered concrete pedestal r=2.875->2.5 + smooth corrugated/rust drum!)
 */
export function foundryRevolve() {
  const parts = [];

  // 1. Twin Towering Soot-Brick Smokestacks (revolved cylindrical plinth + solid-core shaft + hollow top 2 m throat!)
  for (const ch of FOUNDRY_LAYOUT.chimneys) {
    const plinthH = ch.plinthTop - ch.baseY; // 3 m (y = 35..37)
    parts.push(...revolveShellParts({
      cx: ch.cx, cz: ch.cz, y0: ch.baseY + 1,
      profile: [[2.875, 0], [2.875, plinthH], [2.5, plinthH]],
      thickness: 0, section: 'round', id: CONCRETE, mat: CONCRETE, group: 'chimney',
    }));
    for (const st of ch.stages) {
      const h = st.y1 - st.y0 + 1;
      const profile = st.topR !== undefined ? [[st.r, 0], [st.r, h], [st.topR, h]] : [[st.r, 0], [st.r, h]];
      parts.push(...revolveShellParts({
        cx: ch.cx, cz: ch.cz, y0: st.y0,
        profile, thickness: st.revThick, section: 'round', id: st.mat, mat: st.mat, group: 'chimney',
      }));
    }
  }

  // 2. Battery of 4 Cylindrical Ore & Fuel Silos (revolved cylindrical concrete pedestal + continuous drum!)
  for (const s of FOUNDRY_LAYOUT.silos) {
    const plinthH = s.shaftY0 - s.baseY - 1; // 2 m (y = 35..36)
    parts.push(...revolveShellParts({
      cx: s.cx, cz: s.cz, y0: s.baseY + 1,
      profile: [[2.875, 0], [2.875, plinthH], [s.r, plinthH]],
      thickness: 0, section: 'round', id: CONCRETE, mat: CONCRETE, group: 'silo',
    }));
    parts.push(...revolveShellParts({
      cx: s.cx, cz: s.cz, y0: s.shaftY0,
      profile: [[s.r, 0], [s.r, s.shaftY1 - s.shaftY0 + 1]],
      thickness: 0, section: 'round', id: s.wallMat, mat: s.wallMat, group: 'silo',
    }));
  }

  return parts;
}

// ------------------------------------------------ Wave 3B sub-block sculptors

const Q = 4;
const buildSubShape = (fn) => {
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++)
    for (let iy = 0; iy < Q; iy++)
      for (let ix = 0; ix < Q; ix++)
        cells[ix + Q * (iy + Q * iz)] = fn(ix, iy, iz) || 0;
  return createShape(Q, cells);
};
const putChecked = (pass, x, y, z, shape) => {
  const id = pass.get(x, y, z);
  return !!id && !!shape && shapeHasMaterial(shape, id) && pass.put(x, y, z, shape);
};

/** Flared steel/concrete column anchor shoe (`4x4` footplate -> octagonal collar -> `2x2` shaft). */
const anchorShoeShape = (mat) => buildSubShape((ix, iy, iz) => {
  const in2 = ix >= 1 && ix <= 2 && iz >= 1 && iz <= 2;
  const inOct = in2 || ((ix === 0 || ix === 3) && iz >= 1 && iz <= 2) || ((iz === 0 || iz === 3) && ix >= 1 && ix <= 2);
  if (iy === 0) return mat;
  if (iy === 1) return inOct ? mat : 0;
  return in2 ? mat : 0;
});

/** Sleek 0.5 m dome cap (`ACCENT` bollards & horizontal fuel tank relief valves). */
const domeCapShape = (mat) => buildSubShape((ix, iy, iz) => {
  const in2 = ix >= 1 && ix <= 2 && iz >= 1 && iz <= 2;
  if (iy <= 2 && in2) return mat;
  return 0;
});

/** Authentic tapered 0.25 m concrete Jersey road barrier (wide 1.0 m foot -> slim 0.5 m waist & crest). */
function shapeJerseyBarrier(pass, cx, cz, { alongX = true, length = 4, floorY = 34 } = {}) {
  const half = Math.floor(length / 2);
  const x0 = alongX ? cx - half : cx, x1 = alongX ? x0 + length - 1 : cx;
  const z0 = alongX ? cz : cz - half, z1 = alongX ? cz : z0 + length - 1;
  const makeBase = (mat) => buildSubShape((ix, iy, iz) => {
    const q = alongX ? iz : ix;
    if (iy <= 1) return mat; // 0.5 m tall flared 1.0 m Jersey foot
    return q >= 1 && q <= 2 ? mat : 0; // tapered 0.5 m upper waist
  });
  const makeTop = (mat) => buildSubShape((ix, iy, iz) => {
    const q = alongX ? iz : ix;
    return iy <= 1 && q >= 1 && q <= 2 ? mat : 0; // 1.5 m chest-high beveled crest
  });
  const baseConc = makeBase(CONCRETE);
  const topConc = makeTop(CONCRETE);
  const topAcc = makeTop(ACCENT);
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      if (pass.get(x, floorY + 1, z) === CONCRETE) putChecked(pass, x, floorY + 1, z, baseConc);
      const topId = pass.get(x, floorY + 2, z);
      if (topId === CONCRETE) putChecked(pass, x, floorY + 2, z, topConc);
      else if (topId === ACCENT) putChecked(pass, x, floorY + 2, z, topAcc);
    }
  }
}

/** Sleek 0.25 m flanged rotary turbine roof vents atop all 4 smooth cylindrical ore silos. */
function shapeSiloVents(pass) {
  const collar = buildSubShape((ix, iy, iz) => {
    const in2 = ix >= 1 && ix <= 2 && iz >= 1 && iz <= 2;
    const inOct = in2 || ((ix === 0 || ix === 3) && iz >= 1 && iz <= 2) || ((iz === 0 || iz === 3) && ix >= 1 && ix <= 2);
    return (iy === 0 ? inOct : in2) ? METAL : 0;
  });
  const cowl = buildSubShape((ix, iy, iz) => {
    const in2 = ix >= 1 && ix <= 2 && iz >= 1 && iz <= 2;
    const inOct = in2 || ((ix === 0 || ix === 3) && iz >= 1 && iz <= 2) || ((iz === 0 || iz === 3) && ix >= 1 && ix <= 2);
    if (iy === 0) return in2 ? METAL : 0;
    if (iy === 1) return inOct ? RUST : 0;
    if (iy === 2) return in2 ? RUST : 0;
    return 0;
  });
  for (const s of FOUNDRY_LAYOUT.silos) {
    const fx = Math.floor(s.cx), fz = Math.floor(s.cz);
    putChecked(pass, fx, s.shaftY1 + 1, fz, collar);
    putChecked(pass, fx, s.shaftY1 + 2, fz, cowl);
  }
}

/** Chamfered vertical corner bevel trimming one outer vertical sub-column `(cx, cz)`. */
const cornerBevelShape = (mat, cutX, cutZ) => buildSubShape((ix, iy, iz) => (ix === cutX && iz === cutZ ? 0 : mat));

/** Sculpt yellow portal crane legs, cab corners, roof cowling, counterweight & rail gantry footings. */
function shapeCraneAndGantryDetail(pass, pc) {
  const fx = Math.floor(pc.x), fz = Math.floor(pc.z);
  const half = Math.floor(pc.span / 2);
  const metalShoe = anchorShoeShape(METAL);
  const concShoe = anchorShoeShape(CONCRETE);

  // 1. 4 Portal Crane base leg anchor shoes (y = 35 -> flush with 0.5 m craneParts legs at y = 36!)
  for (const [dx, dz] of [[-half, -half], [half, -half], [-half, half], [half, half]]) {
    putChecked(pass, fx + dx, pc.baseY + 1, fz + dz, metalShoe);
  }
  // 2. 4 Rail-Yard Portal Bridge Gantry concrete footing shoes (y = 35 -> flush with 0.5 m gantry legs at y = 36!)
  const rg = FOUNDRY_LAYOUT.railGantry;
  for (const [lx, lz] of [[rg.minX, rg.minZ], [rg.maxX, rg.minZ], [rg.minX, rg.maxZ], [rg.maxX, rg.maxZ]]) {
    putChecked(pass, lx, rg.floorY + 1, lz, concShoe);
  }

  // 3. Yellow Portal Crane Cab: 4 vertical corner chamfers (y = deckY+1..cabTop-1) + beveled roof cowling (cabTop)
  for (const [x, z, cx, cz] of [
    [fx - 2, fz - 2, 0, 0], [fx + 2, fz - 2, 3, 0], [fx - 2, fz + 2, 0, 3], [fx + 2, fz + 2, 3, 3],
  ]) {
    const sh = cornerBevelShape(BUS_YELLOW, cx, cz);
    for (let y = pc.deckY + 1; y < pc.cabTop; y++) {
      if (pass.get(x, y, z) === BUS_YELLOW) putChecked(pass, x, y, z, sh);
    }
  }
  // Beveled steel cab roof cowling (reuses coping() shapes; craneParts overwrites A-frame cell (fx, cabTop, fz+2)!)
  coping(pass, [fx - 2, pc.cabTop, fz - 2, fx + 2, pc.cabTop, fz + 2], { materials: METAL });

  // 4. Cast-Concrete Counterweight behind cab (fx-1..fx+1, fz-5..fz-3, y = deckY+1..deckY+3)
  for (const [x, z, cx, cz] of [[fx - 1, fz - 5, 0, 0], [fx + 1, fz - 5, 3, 0]]) {
    const sh = cornerBevelShape(CONCRETE, cx, cz);
    for (let y = pc.deckY + 1; y <= pc.deckY + 2; y++) {
      if (pass.get(x, y, z) === CONCRETE) putChecked(pass, x, y, z, sh);
    }
  }
  coping(pass, [fx - 1, pc.deckY + 3, fz - 5, fx + 1, pc.deckY + 3, fz - 3], { materials: CONCRETE });
}

/** Longitudinal 45° barrel chamfers on the 2 west-yard horizontal arctic fuel tanks + relief dome caps. */
function shapeHorizontalFuelTanks(pass) {
  const bevelEdge = (mat, cutY, cutZ) => buildSubShape((ix, iy, iz) => (iy === cutY && iz === cutZ ? 0 : mat));
  const valveCap = domeCapShape(ACCENT);
  for (const cz of [761, 767]) {
    // Detect tank vertical center dynamically from PALE/RUST barrel voxels at x=670
    let yLo = 99, yHi = 0;
    for (let y = 32; y <= 40; y++) {
      const id = pass.get(670, y, cz);
      if (id === PALE || id === RUST) { if (y < yLo) yLo = y; if (y > yHi) yHi = y; }
    }
    if (yHi - yLo < 2) continue;
    for (let x = 667; x <= 673; x++) {
      for (const [y, z, cy, czz] of [
        [yHi, cz - 1, 3, 0], [yHi, cz + 1, 3, 3], [yLo, cz - 1, 0, 0], [yLo, cz + 1, 0, 3],
      ]) {
        const id = pass.get(x, y, z);
        if (id === PALE || id === RUST) putChecked(pass, x, y, z, bevelEdge(id, cy, czz));
      }
    }
    if (pass.get(670, yHi + 1, cz) === ACCENT) putChecked(pass, 670, yHi + 1, cz, valveCap);
  }
}

// --------------------------------------------------------------- site shape pass

export function shapeSite(pass, kit) {
  const { hall, rail } = FOUNDRY_LAYOUT;
  const building = (id) => kit.features.find((f) => f.kind === 'building' && f.id === id);
  const hallRec = building(FOUNDRY_LAYOUT.hall.id);
  const annexRec = building(FOUNDRY_LAYOUT.annex.id);
  const dispatchRec = building(FOUNDRY_LAYOUT.dispatch.id);
  const bunkerRec = building(FOUNDRY_LAYOUT.bunker.id);
  const canopyRec = kit.features.find((f) => f.kind === 'canopy' && f.id === 'borealis-loading-platform');
  const floodRec = kit.features.find((f) => f.kind === 'floodlights');

  // 1. Pitched 1:1 Industrial Corrugated Roofs (matched 1:1 by roofSkins in fjord-foundry.js!)
  shapeRoof(pass, [689, 47, 724, 727, 52, 729], { materials: CORRUGATED_STEEL, eave: 2, ridge: RUST, rafters: RUST, verge: RUST });
  shapeRoof(pass, [689, 47, 741, 727, 52, 746], { materials: CORRUGATED_STEEL, eave: 2, ridge: RUST, rafters: RUST, verge: RUST });
  const P = rail.platform;
  shapeRoof(pass, [P.minX, P.eaveY, P.minZ, P.maxX, P.ridgeY, P.maxZ], { materials: CORRUGATED_STEEL, eave: 2, ridge: RUST, rafters: RUST, verge: RUST });

  // 2. Blast Furnace Hall: framed 1x2 industrial lancet windows (checkWindow-safe!),
  //    walkable steel catwalk stairs, glowing furnace grates & caged ceiling lamps
  const draft = createDraft(pass);
  if (hallRec) {
    industrialClerestory(pass, [hall.minX, hall.floorY + 7, hall.minZ, hall.maxX, hall.floorY + 8, hall.minZ], { face: '-z', frame: RUST, bars: true });
    industrialClerestory(pass, [hall.minX, hall.floorY + 7, hall.maxZ, hall.maxX, hall.floorY + 8, hall.maxZ], { face: '+z', frame: RUST, bars: true });
    industrialClerestory(pass, [hall.minX, hall.floorY + 7, hall.minZ, hall.minX, hall.floorY + 8, hall.maxZ], { face: '-x', frame: RUST, bars: true });
    industrialClerestory(pass, [hall.maxX, hall.floorY + 7, hall.minZ, hall.maxX, hall.floorY + 8, hall.maxZ], { face: '+x', frame: RUST, bars: true });
    // Raised monitor skylight clerestory glazing (single 1x1 bays -> reuses minimal shapes!)
    industrialClerestory(pass, [hall.minX + 2, hall.roofTopY + 1, hall.naveZ0, hall.maxX - 2, hall.roofTopY + 1, hall.naveZ0], { face: '-z', frame: RUST, bars: true });
    industrialClerestory(pass, [hall.minX + 2, hall.roofTopY + 1, hall.naveZ1, hall.maxX - 2, hall.roofTopY + 1, hall.naveZ1], { face: '+z', frame: RUST, bars: true });
    // Grand south blast door granite surround
    doorReveal(draft, pass, { ...hallRec.doors[0], casing: DUST_SANDSTONE, arch: true });
    // Walkable 0.25 m interior steel catwalk staircases
    for (const s of hallRec.stairs ?? []) {
      flight(pass, [s.x0, s.y0, s.z0, s.x1, s.y1, s.z1], { rise: s.rise, materials: s.material });
    }
    // Iron furnace grates in front of glowing MOLTEN blast furnace mouths!
    for (const g of hallRec.grates ?? []) {
      furnaceGrate(pass, g.x, g.y, g.z, { face: g.face, grate: METAL });
    }
    // Caged interior ceiling bulkhead lamps
    for (const l of hallRec.lamps ?? []) {
      cagedLamp(pass, l.x, l.y, l.z, { mount: l.mount ?? 'ceiling', cage: METAL });
    }
  }

  // 3. East Boiler Annex (1x2 industrial RUST windows sharing Hall shapes, stairs, corrugated roof, lamps)
  if (annexRec) {
    for (const s of annexRec.stairs ?? []) flight(pass, [s.x0, s.y0, s.z0, s.x1, s.y1, s.z1], { rise: s.rise, materials: s.material });
    industrialClerestory(pass, [annexRec.minX, annexRec.floorY + 2, annexRec.minZ, annexRec.maxX, annexRec.eave - 1, annexRec.minZ], { face: '-z', frame: RUST, bars: true });
    industrialClerestory(pass, [annexRec.minX, annexRec.floorY + 2, annexRec.maxZ, annexRec.maxX, annexRec.eave - 1, annexRec.maxZ], { face: '+z', frame: RUST, bars: true });
    industrialClerestory(pass, [annexRec.minX, annexRec.floorY + 2, annexRec.minZ, annexRec.minX, annexRec.eave - 1, annexRec.maxZ], { face: '-x', frame: RUST, bars: true });
    industrialClerestory(pass, [annexRec.maxX, annexRec.floorY + 2, annexRec.minZ, annexRec.maxX, annexRec.eave - 1, annexRec.maxZ], { face: '+x', frame: RUST, bars: true });
    shapeRoof(pass, [annexRec.minX - 2, annexRec.eave + 1, annexRec.minZ - 2, annexRec.maxX + 2, annexRec.ridge + 1, annexRec.maxZ + 2], {
      materials: CORRUGATED_STEEL, eave: 2, ridge: RUST, rafters: RUST, verge: RUST,
    });
    for (const l of annexRec.lamps ?? []) cagedLamp(pass, l.x, l.y, l.z, { mount: 'ceiling', cage: METAL });
  }

  // 4. 2-Storey Worker Dispatch Hall (Nordic framed timber windows, stairs, slate gable roof, caged lamps!)
  if (dispatchRec) {
    shapeNordicBuilding(pass, draft, dispatchRec, {
      frame: TIMBER, sill: DUST_SANDSTONE, lintel: null, shutters: null,
      casing: DUST_SANDSTONE, quoins: false, roof: true, lamps: true, stairs: true,
    });
  }

  // Furnace grates over all recorded interior hearths (East Boiler Annex & Worker Dispatch Hall)
  for (const h of kit.features.filter((f) => f.kind === 'hearth')) {
    if (h.x < BOX.x0 || h.x > BOX.x1 || h.z < BOX.z0 || h.z > BOX.z1) continue;
    const fx = h.face === '-x' ? h.x - 1 : h.face === '+x' ? h.x + 1 : h.x;
    const fz = h.face === '-z' ? h.z - 1 : h.face === '+z' ? h.z + 1 : h.z;
    furnaceGrate(pass, fx, h.y, fz, { face: h.face, grate: METAL });
  }

  draft.commit();

  // 5. Portal Crane operator cab (front + west/east side windows!) & Truck windshields glazing (100% checkWindow-safe!)
  const pc = portalCraneInfo();
  const pfx = Math.floor(pc.x), pfz = Math.floor(pc.z);
  industrialClerestory(pass, [pfx - 1, pc.deckY + 2, pfz + 2, pfx + 1, pc.deckY + 3, pfz + 2], { face: '+z', frame: RUST, bars: true });
  industrialClerestory(pass, [pfx - 2, pc.deckY + 2, pfz, pfx - 2, pc.deckY + 2, pfz + 1], { face: '-x', frame: RUST, bars: true });
  industrialClerestory(pass, [pfx + 2, pc.deckY + 2, pfz, pfx + 2, pc.deckY + 2, pfz + 1], { face: '+x', frame: RUST, bars: true });
  industrialClerestory(pass, [721, 37, 785, 721, 37, 787], { face: '+x', frame: RUST, bars: true });
  industrialClerestory(pass, [768, 38, 810, 768, 38, 812], { face: '+x', frame: RUST, bars: true });

  // Walkable 0.25 m steel boarding stairs on both open-door Arctic rail boxcars!
  const ry = rail.y;
  flight(pass, [707, ry, 820, 708, ry + 2, 822], { rise: '+z', materials: METAL });
  flight(pass, [707, ry + 1, 826, 708, ry + 2, 827], { rise: '-z', materials: METAL });
  flight(pass, [742, ry + 1, 828, 744, ry + 2, 829], { rise: '+z', materials: METAL });

  // 6. Loading Platform & Yard Floodlight Caged Emissive Lamps + Flared Steel Floodlight Anchor Shoes
  const metalShoe = anchorShoeShape(METAL);
  for (const l of canopyRec?.lamps ?? []) cagedLamp(pass, l.x, l.y, l.z, { mount: 'ceiling', cage: METAL });
  for (const l of floodRec?.lamps ?? []) {
    cagedLamp(pass, l.x, l.y, l.z, { mount: 'post', cage: METAL });
    if (Number.isFinite(l.baseY)) putChecked(pass, l.x, l.baseY + 1, l.z, metalShoe);
  }

  // 7. Wave 3B Anti-Blocky Site Polish: Silo rotary vents, sloped Jersey barriers, safety bollards,
  //    all yard BARRICADE sandbag courses, crane/gantry chamfers, ore-bin & berm coping, horizontal fuel tanks
  shapeSiloVents(pass);
  shapeJerseyBarrier(pass, 704, 784, { alongX: true, length: 5, floorY: 34 });
  shapeJerseyBarrier(pass, 722, 766, { alongX: true, length: 4, floorY: 34 });
  shapeJerseyBarrier(pass, 748, 785, { alongX: true, length: 4, floorY: 34 });
  shapeJerseyBarrier(pass, 757, 775, { alongX: false, length: 4, floorY: 34 });
  const concShoe = anchorShoeShape(CONCRETE);
  const accDome = domeCapShape(ACCENT);
  for (const [bx, bz] of [[678, 788], [682, 788], [754, 748]]) {
    for (let y = 32; y <= 38; y++) {
      if (pass.get(bx, y, bz) === CONCRETE && pass.get(bx, y + 1, bz) === ACCENT) {
        putChecked(pass, bx, y, bz, concShoe);
        putChecked(pass, bx, y + 1, bz, accDome);
        break;
      }
    }
  }
  shapeCraneAndGantryDetail(pass, pc);
  coping(pass, [674, 37, 806, 692, 37, 816], { materials: CONCRETE }); // ore stockpile bin wall caps
  coping(pass, [665, 33, 758, 675, 35, 770], { materials: CONCRETE }); // fuel berm coping
  shapeHorizontalFuelTanks(pass);

  // SW Watch Bunker (embrasure slits + sandbag courses + lamps), ALL yard BARRICADE sandbags & Exterior Entrances
  if (bunkerRec) shapeConcreteBunker(pass, bunkerRec);
  courses(pass, [BOX.x0, 34, BOX.z0, BOX.x1, 42, BOX.z1], { materials: BARRICADE });
  shapeEntrances(pass, kit, BOX);

  // 8. 1:1 Lattice Steelwork Collision Twin (exact 45° trusses, catwalks, cranes, power conductors & floodlight masts)
  applyLatticeParts(pass, Object.values(foundrySteel()).flat());

  // 9. 1:1 Smooth Revolved Collision Twin (twin towering smokestacks, chamfered concrete plinths & 4 ore silos)
  applyLatticeParts(pass, foundryRevolve());
}
