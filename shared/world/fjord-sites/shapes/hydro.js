// 0.25 m micro-geometry & 1:1 lattice-parts collision twins for Flag E:
// Glacier Hydro (`fjord`). Replace-only art over `../hydro.js`.
//
// Exports:
//   - ENABLED, SITE, BOX, shapeSite(pass, kit)  — Conquest shape-pass contract
//   - hydroParts(), HYDRO_ROOF_BOXES            — shared pure data lists drawn
//     1:1 by `public/js/engine/mesh-pieces/sites/fjord-hydro.js`!
//
// Generator / shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  BARRICADE, BUS_YELLOW, CONCRETE, DUST_SANDSTONE, METAL, RUST, SOOT_BRICK, TERRACOTTA_ROOF,
} from '../../blocks.js';
import { createShape, shapeHasMaterial } from '../../voxel-shapes.js';
import { SITE_BOXES } from '../../fjord-terrain.js';
import { HYDRO_LAYOUT } from '../hydro.js';
import {
  createDraft, nordicWindow, doorReveal, cagedLamp, furnaceGrate,
  shapeConcreteBunker, shapeRoof, shapeSandbags, shapeStairs, shapeGuardRail, shapeWallCoping,
  shapeEntrances, craneParts, cableSpanParts, revolveShellParts, applyLatticeParts,
} from './shared.js';

export const ENABLED = true;
export const SITE = 'hydro';
export const BOX = SITE_BOXES.hydro;

/** Copper pitched roof boxes processed by `shapeRoof` (R1 `roofSkins` in `fjord-hydro.js`). */
export const HYDRO_ROOF_BOXES = Object.freeze([
  Object.freeze({ name: 'west-hall-roof',  ...HYDRO_LAYOUT.westHall.roofBox }),
  Object.freeze({ name: 'east-hall-roof',  ...HYDRO_LAYOUT.eastHall.roofBox }),
  Object.freeze({
    name: 'intake-crown-roof',
    x0: HYDRO_LAYOUT.intake.crownX0,
    y0: HYDRO_LAYOUT.intake.crownEave + 1,
    z0: HYDRO_LAYOUT.intake.z0,
    x1: HYDRO_LAYOUT.intake.crownX1,
    y1: HYDRO_LAYOUT.intake.crownRidge,
    z1: HYDRO_LAYOUT.intake.z1,
  }),
]);

/**
 * Pure, snapped `lattice-parts.js` lists for Glacier Hydro, grouped into
 * cell-disjoint buckets so `shapes/hydro.js` carves the exact 0.25 m collision
 * twins AND `public/js/engine/mesh-pieces/sites/fjord-hydro.js` draws the 1:1
 * smooth client triangles with zero collision drift!
 */
export function hydroParts() {
  const B = HYDRO_LAYOUT.bridge;
  const W = HYDRO_LAYOUT.westHall;
  const E = HYDRO_LAYOUT.eastHall;

  // 1. Bridge Overhead Spillway Travelling Gantry Trusses:
  //    Transverse box-portal arches over the twin piers + longitudinal 45° Warren crane girders!
  const portalPlane = (px) => {
    const out = [];
    const x = px + 0.5, y0 = B.gantryY0 + 0.5, y1 = B.gantryY1 + 0.5;
    const zA = B.z0 + 0.5, zB = B.z1 + 0.5;
    const chord = { id: [METAL], mat: METAL, group: 'gantry' };
    out.push({ kind: 'member', a: [x, y0, zA], b: [x, y0, zB], w: 0.5, h: 0.5, up: [1, 0, 0], ...chord });
    out.push({ kind: 'member', a: [x, y1, zA], b: [x, y1, zB], w: 0.5, h: 0.5, up: [1, 0, 0], ...chord });
    for (let z = B.z0; z <= B.z1; z += 3) {
      const pz = z + 0.5;
      out.push({ kind: 'member', a: [x, y0, pz], b: [x, y1, pz], w: 0.5, h: 0.5, up: [1, 0, 0], ...chord, tone: 0.95 });
    }
    return out;
  };
  const longGirder = (gz) => {
    const out = [];
    const z = gz + 0.5, y0 = B.gantryY0 + 0.5, y1 = B.gantryY1 + 0.5;
    const xA = B.westPierX1 + 0.5, xB = B.eastPierX0 + 0.5;
    const chord = { id: [METAL], mat: METAL, group: 'gantry' };
    const web = { id: [METAL], mat: RUST, group: 'gantry', tone: 0.95 };
    out.push({ kind: 'member', a: [xA, y0, z], b: [xB, y0, z], w: 0.5, h: 0.5, up: [0, 0, 1], ...chord });
    out.push({ kind: 'member', a: [xA, y1, z], b: [xB, y1, z], w: 0.5, h: 0.5, up: [0, 0, 1], ...chord });
    for (let x = B.westPierX1, idx = 0; x <= B.eastPierX0; x += 3, idx++) {
      const px = x + 0.5;
      out.push({ kind: 'member', a: [px, y0, z], b: [px, y1, z], w: 0.5, h: 0.5, up: [0, 0, 1], ...chord, tone: 0.95 });
      if (x + 3 <= B.eastPierX0) {
        const qx = x + 3.5;
        const a = idx % 2 === 0 ? [px, y0, z] : [px, y1, z];
        const b = idx % 2 === 0 ? [qx, y1, z] : [qx, y0, z];
        out.push({ kind: 'brace', a, b, w: 0.25, h: 0.5, up: [0, 0, 1], ...web });
      }
    }
    return out;
  };
  const bridgeGantry = [
    ...portalPlane(B.westPierX0),
    ...portalPlane(B.eastPierX0),
    ...longGirder(B.z0),
    ...longGirder(B.z1),
  ];

  // 2. East Spillway Portal Crane (`glacier-hydro-gantry`)
  const crane = craneParts(HYDRO_LAYOUT.gantryCrane, {
    ids: [METAL, RUST, BUS_YELLOW],
    group: 'crane',
  });

  // 3. Four Stepped HV Switchyard Lattice Busbar Towers (matches cablePylon's stepped voxel legs 1:1
  //    using vertical corner runs + horizontal ring girders -> super-lean distinct shape budget!)
  const towers = [];
  for (const py of HYDRO_LAYOUT.pylons) {
    const cx = py.cx + 0.5, cz = py.cz + 0.5;
    const baseY = py.floorY, h = py.height;
    const leg = { id: [METAL, RUST], mat: METAL, group: 'tower' };
    const ring = { id: [METAL, RUST], mat: RUST, group: 'tower', tone: 0.95 };
    // Replicate cablePylon's exact stepped corner-leg half-width per y so every vertical segment hits exact cells
    const tiers = new Map();
    for (let y = baseY + 3; y <= baseY + h; y++) {
      const t = (y - baseY) / h;
      const half = Math.max(1, Math.round(3 * (1 - t * 0.68)));
      if (!tiers.has(half)) tiers.set(half, { y0: y, y1: y + 1 });
      else tiers.get(half).y1 = y + 1;
    }
    for (const [half, span] of tiers) {
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        towers.push({
          kind: 'member',
          a: [cx + sx * half, span.y0, cz + sz * half],
          b: [cx + sx * half, span.y1, cz + sz * half],
          w: 0.5, h: 0.5, up: [0, 0, 1], ...leg,
        });
      }
      // Horizontal ring girder at top & bottom of every tier
      for (const ry of [span.y0 + 0.5, span.y1 - 0.5]) {
        const corners = [[cx - half, ry, cz - half], [cx + half, ry, cz - half], [cx + half, ry, cz + half], [cx - half, ry, cz + half]];
        for (let i = 0; i < 4; i++) {
          towers.push({ kind: 'member', a: corners[i], b: corners[(i + 1) % 4], w: 0.25, h: 0.25, ...ring });
        }
      }
    }
    // Cross-arm carrying the overhead HV cables
    const armY = baseY + h - 2 + 0.5;
    towers.push({ kind: 'member', a: [cx - 4, armY, cz], b: [cx + 4, armY, cz], w: 0.5, h: 0.5, ...leg });
  }

  // 4. Four High-Voltage Overhead Road-Crossing Power Cables (centered on quarter-voxel 0.375 for exact 1:1 Gate G1 fit,
  //    running z = 779..796 strictly disjoint from the z = 778 tower legs!)
  const cables = [];
  for (const c of HYDRO_LAYOUT.cables) {
    const x = Math.floor(c.a[0]) + 0.375;
    const y = Math.floor(c.a[1]) + 0.375;
    cables.push(...cableSpanParts({
      a: [x, y, Math.floor(c.a[2]) + 1], b: [x, y, Math.floor(c.b[2])], r: 0.125, sag: 0, segments: 1,
      mat: METAL, ids: [METAL], group: 'cable',
    }));
  }

  // 5. Four Massive Cliffside Cylindrical Steel Penstock Pipes:
  //    Horizontal surge-header pipe + steep 45° 1:1 plunge chute -> repeats every voxel for lean shapes!
  const penstocks = [];
  for (const p of HYDRO_LAYOUT.penstocks) {
    const elbow = [p.hx + 0.5, p.ay + 0.5, p.az + 0.5];
    penstocks.push(
      { kind: 'tube', a: [p.ax + 0.5, p.ay + 0.5, p.az + 0.5], b: elbow, r: p.r, sides: 8, id: [METAL], mat: METAL, group: 'penstock' },
      { kind: 'tube', a: elbow, b: [p.bx + 0.5, p.by + 0.5, p.bz + 0.5], r: p.r, sides: 8, id: [METAL], mat: METAL, group: 'penstock' },
    );
  }

  // 6. Elevated Interior Steel Powerhouse Catwalk Grating Decks (0.25 m smooth steel plates;
  //    handrails reuse canonical `shapeGuardRail` at +0 new distinct shapes!)
  const plate = (min, max) => ({
    kind: 'platform', min, max: [max[0], min[1] + 0.25, max[2]],
    id: [METAL], mat: METAL, group: 'catwalk',
  });
  const catwalks = [
    plate([W.minX + 1, W.catwalkY, W.minZ + 4], [449, W.catwalkY + 1, 808]),
    plate([W.minX + 1, W.catwalkY, 810], [449, W.catwalkY + 1, W.maxZ - 3]),
    plate([460, W.catwalkY, W.minZ + 4], [W.maxX, W.catwalkY + 1, 808]),
    plate([460, W.catwalkY, 810], [W.maxX, W.catwalkY + 1, W.maxZ - 3]),
    plate([449, W.catwalkY, 808], [460, W.catwalkY + 1, 810]),
    plate([E.minX + 1, E.upperY, 805], [567, E.upperY + 1, E.maxZ - 1]),
    plate([578, E.upperY, 805], [E.maxX, E.upperY + 1, E.maxZ - 1]),
  ];

  // 7. Three Smooth Revolved Cylindrical Hydro Turbine Generator Drums & Copper Exciter Domes!
  //    Solid bodies of revolution (`thickness: 0`) with exact shoulder ledges over grounded CONCRETE cores
  //    -> 0 emptyCells, 0 orphans, 0.00% Gate G1 holes!
  const turbines = [];
  for (const t of HYDRO_LAYOUT.turbines) {
    turbines.push(
      ...revolveShellParts({
        cx: t.cx, cz: t.cz, y0: t.floorY + 1,
        profile: [[t.r, 0], [t.r, 2], [2.5, 2]],
        thickness: 0, id: [METAL], mat: METAL, group: 'turbine',
      }),
      ...revolveShellParts({
        cx: t.cx, cz: t.cz, y0: t.floorY + 4,
        profile: [[2.5, 0], [t.r, 0], [t.r, 1], [1.75, 1]],
        thickness: 0, id: [METAL], mat: METAL, group: 'turbine',
      }),
      ...revolveShellParts({
        cx: t.cx, cz: t.cz, y0: t.floorY + 5,
        profile: [[1.75, 0], [1.75, 1], [1.125, 1], [0.5, 2], [0, 2]],
        thickness: 0, id: [TERRACOTTA_ROOF], mat: TERRACOTTA_ROOF, group: 'turbine',
      }),
    );
  }

  return { bridgeGantry, crane, towers, cables, penstocks, catwalks, turbines };
}

// --------------------------------------------------------------- site shaper

const Q = 4;

function inHydroBox(x, z) {
  return x >= BOX.minX && x <= BOX.maxX && z >= BOX.minZ && z <= BOX.maxZ;
}

/**
 * Shape the top c=7 copper roof crest courses (y = 53) that abut the horizontal
 * ROOFLIGHT skylight deck using the exact 4-tread 1:1 pitch, SOOT_BRICK ridge
 * cap, and overhanging METAL verge/rafter geometry of `roofPitch` so `roofSkins`
 * wraps the entire powerhouse roof continuously from eave to skylight!
 */
function shapeSkylightRoofCrest(pass, x, y, z0, z1, rise) {
  for (let z = z0; z <= z1; z++) {
    if (pass.get(x, y, z) !== TERRACOTTA_ROOF || pass.solid(x, y + 1, z)) continue;
    const overhang = z === z0 || z === z1;
    const cells = new Uint8Array(Q ** 3);
    for (let iz = 0; iz < Q; iz++) {
      for (let iy = 0; iy < Q; iy++) {
        for (let ix = 0; ix < Q; ix++) {
          const h = 1 + (rise === '+x' ? ix : Q - 1 - ix);
          const low = overhang ? Math.max(0, h - 2) : 0;
          let m = 0;
          if (iy < h) {
            if (iy >= low) {
              const onVerge = overhang && iy === low && ((z === z0 && iz === 0) || (z === z1 && iz === Q - 1));
              if (onVerge) m = METAL;
              else if (h === Q && iy === Q - 1) m = SOOT_BRICK;
              else m = TERRACOTTA_ROOF;
            } else if (overhang && iy === low - 1 && iz === 1) {
              m = METAL;
            }
          }
          cells[ix + Q * (iy + Q * iz)] = m;
        }
      }
    }
    const shape = createShape(Q, cells);
    if (shape && shapeHasMaterial(shape, TERRACOTTA_ROOF)) pass.put(x, y, z, shape);
  }
}

/** Slim a vertical 1 m beacon spire mast into a clean 0.5 m steel pole. */
function shapeSlimMast(pass, x, y0, y1, z, mat = METAL) {
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 1; iz <= 2; iz++) {
    for (let iy = 0; iy < Q; iy++) {
      for (let ix = 1; ix <= 2; ix++) cells[ix + Q * (iy + Q * iz)] = mat;
    }
  }
  const shape = createShape(Q, cells);
  if (!shape) return;
  for (let y = y0; y <= y1; y++) {
    if (pass.get(x, y, z) === mat) pass.put(x, y, z, shape);
  }
}

/** Beveled copper cap course with a central 0.5 m pedestal supporting a pylon beacon above. */
function shapeCopperBeaconCap(pass, x, y, z) {
  if (pass.get(x, y, z) !== TERRACOTTA_ROOF) return;
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) {
    for (let iy = 0; iy < Q; iy++) {
      for (let ix = 0; ix < Q; ix++) {
        const keep = iy < Q - 1 || (ix >= 1 && ix <= 2 && iz >= 1 && iz <= 2);
        cells[ix + Q * (iy + Q * iz)] = keep ? TERRACOTTA_ROOF : 0;
      }
    }
  }
  const shape = createShape(Q, cells);
  if (shape && shapeHasMaterial(shape, TERRACOTTA_ROOF)) pass.put(x, y, z, shape);
}

/** Shape the Intake Crown ridge cell beneath the central steel beacon mast with matching tent pitch + flashing collar. */
function shapeCrownMastRidge(pass, x, y, z) {
  if (pass.get(x, y, z) !== TERRACOTTA_ROOF) return;
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++) {
    const h = 1 + Math.min(iz, Q - 1 - iz);
    for (let iy = 0; iy < Q; iy++) {
      for (let ix = 0; ix < Q; ix++) {
        let m = 0;
        if (ix >= 1 && ix <= 2 && iz >= 1 && iz <= 2) {
          m = iy < h ? TERRACOTTA_ROOF : METAL; // central 0.5 m steel mast flashing collar
        } else if (iy < h) {
          m = (h === Q && iy === Q - 1) ? SOOT_BRICK : TERRACOTTA_ROOF;
        }
        cells[ix + Q * (iy + Q * iz)] = m;
      }
    }
  }
  const shape = createShape(Q, cells);
  if (shape && shapeHasMaterial(shape, TERRACOTTA_ROOF)) pass.put(x, y, z, shape);
}

/** Carve every Glacier Hydro 0.25 m architectural detail, framed window & 1:1 lattice twin. */
export function shapeSite(pass, kit) {
  const draft = createDraft(pass);
  const B = HYDRO_LAYOUT.bridge;
  const I = HYDRO_LAYOUT.intake;
  const W = HYDRO_LAYOUT.westHall;
  const E = HYDRO_LAYOUT.eastHall;
  const G = HYDRO_LAYOUT.gantryCrane;

  // 1. Pitched standing-seam patinated copper roofs (R1 `roofSkins`-ready!)
  for (const rb of HYDRO_ROOF_BOXES) {
    shapeRoof(pass, [rb.x0, rb.y0, rb.z0, rb.x1, rb.y1, rb.z1], {
      materials: TERRACOTTA_ROOF,
      eave: 2,
      ridge: SOOT_BRICK,
      rafters: METAL,
      verge: METAL,
    });
  }
  // Top c=7 copper roof crest slopes abutting the ROOFLIGHT skylight deck on both powerhouses
  shapeSkylightRoofCrest(pass, 450, W.eave + 8, W.minZ - 1, W.maxZ + 1, '+x');
  shapeSkylightRoofCrest(pass, 458, W.eave + 8, W.minZ - 1, W.maxZ + 1, '-x');
  shapeSkylightRoofCrest(pass, 568, E.eave + 8, E.minZ - 1, E.maxZ + 1, '+x');
  shapeSkylightRoofCrest(pass, 576, E.eave + 8, E.minZ - 1, E.maxZ + 1, '-x');
  // Intake Crown ridge cell directly beneath the central beacon mast + slimmed steel beacon masts
  shapeCrownMastRidge(pass, I.beaconX, I.crownRidge, I.beaconZ);
  shapeSlimMast(pass, I.beaconX, I.crownRidge + 1, I.beaconTop - 1, I.beaconZ, METAL);
  shapeSlimMast(pass, Math.floor(G.mast[0]), G.apexY + 1, G.apexY + 2, Math.floor(G.mast[2]), METAL);
  // Flat patinated-copper cap courses atop twin bridge pylons & intake pier towers (outside HYDRO_ROOF_BOXES)
  shapeWallCoping(pass, [B.westPierX0, B.gantryY1 + 1, I.z0, B.westPierX1, B.gantryY1 + 1, B.z1], {
    materials: TERRACOTTA_ROOF, style: 'shoulder',
  });
  shapeWallCoping(pass, [B.eastPierX0, B.gantryY1 + 1, I.z0, B.eastPierX1, B.gantryY1 + 1, B.z1], {
    materials: TERRACOTTA_ROOF, style: 'shoulder',
  });
  for (const px of [B.westPierX0, B.eastPierX0]) {
    for (const pz of [B.z0, B.z1]) {
      shapeCopperBeaconCap(pass, px, B.gantryY1 + 1, pz);
      cagedLamp(pass, px, B.gantryY1 + 2, pz, { mount: 'post', cage: METAL });
    }
  }
  cagedLamp(pass, Math.floor(G.mast[0]), G.apexY + 3, Math.floor(G.mast[2]), { mount: 'post', cage: METAL });
  // Dressed Nordic granite skylight gable curbs capping West & East powerhouse gable walls
  shapeWallCoping(pass, [451, W.eave + 8, W.minZ, 457, W.eave + 8, W.minZ], { materials: DUST_SANDSTONE, axis: 'x', style: 'shoulder' });
  shapeWallCoping(pass, [451, W.eave + 8, W.maxZ, 457, W.eave + 8, W.maxZ], { materials: DUST_SANDSTONE, axis: 'x', style: 'shoulder' });
  shapeWallCoping(pass, [569, E.eave + 8, E.minZ, 575, E.eave + 8, E.minZ], { materials: DUST_SANDSTONE, axis: 'x', style: 'shoulder' });
  shapeWallCoping(pass, [569, E.eave + 8, E.maxZ, 575, E.eave + 8, E.maxZ], { materials: DUST_SANDSTONE, axis: 'x', style: 'shoulder' });

  // 2. Buildings recorded inside SITE_BOXES.hydro (Powerhouses, Intake House & Guard Bunkers)
  for (const f of kit.features) {
    if (f.kind !== 'building') continue;
    if (!inHydroBox(f.minX, f.minZ) || !inHydroBox(f.maxX, f.maxZ)) continue;

    if (f.bunker) {
      shapeConcreteBunker(pass, f);
      continue;
    }

    // Framed recessed industrial GLASS windows (checkWindow-compliant!)
    if (Array.isArray(f.windows)) {
      for (const w of f.windows) {
        nordicWindow(pass, draft, {
          ...w, frame: METAL, sill: DUST_SANDSTONE, lintel: null, mullions: true,
        });
      }
    }

    // Crisp doorway casing & rebates on concrete upper lintels/jambs (never narrowing walkable openings!)
    if (Array.isArray(f.doors)) {
      const concreteOnly = new Set([CONCRETE]);
      for (const d of f.doors) {
        doorReveal(draft, pass, { ...d, casing: DUST_SANDSTONE, arch: false, wallIds: concreteOnly });
      }
    }

    // Walkable 0.25 m interior steel staircases
    if (Array.isArray(f.stairs)) {
      for (const s of f.stairs) {
        shapeStairs(pass, [s.x0, s.y0, s.z0, s.x1, s.y1, s.z1], { rise: s.rise, materials: s.material });
      }
    }

    // Sculpted 0.25 m steel-caged emissive lamps (keeping MC_GLOWSTONE coarse ID!)
    if (Array.isArray(f.lamps)) {
      for (const l of f.lamps) {
        cagedLamp(pass, l.x, l.y, l.z, { mount: l.mount ?? 'ceiling', face: l.face ?? '-z', cage: METAL });
      }
    }
  }

  // 3. Bridge parapets, safety guardrails & illuminated post lanterns (strictly above protected deck y = 35..36!)
  const deckY = HYDRO_LAYOUT.deckY;
  shapeWallCoping(pass, [B.x0, deckY + 1, B.z0, B.x1, deckY + 1, B.z0], { materials: CONCRETE });
  shapeWallCoping(pass, [B.x0, deckY + 1, B.z1, B.x1, deckY + 1, B.z1], { materials: CONCRETE });
  shapeGuardRail(pass, [B.x0, deckY + 2, B.z0, B.x1, deckY + 2, B.z0], { materials: [RUST] });
  shapeGuardRail(pass, [B.x0, deckY + 2, B.z1, B.x1, deckY + 2, B.z1], { materials: [RUST] });
  // South pier observation balconies rails (z = 794..795, y = 38)
  shapeGuardRail(pass, [B.westPierX0 - 1, deckY + 2, B.z1 + 1, B.westPierX1 + 1, deckY + 2, B.z1 + 2], { materials: [RUST] });
  shapeGuardRail(pass, [B.eastPierX0 - 1, deckY + 2, B.z1 + 1, B.eastPierX1 + 1, deckY + 2, B.z1 + 2], { materials: [RUST] });
  // Intake upper walkways handrails (y = 44) & interior powerhouse catwalk rails (reusing canonical guardrails!)
  shapeGuardRail(pass, [I.x0, I.upperY + 2, I.z0, I.x1, I.upperY + 2, I.z1], { materials: [RUST] });
  shapeGuardRail(pass, [W.minX + 1, W.catwalkY + 1, W.minZ + 1, W.maxX - 1, W.catwalkY + 1, W.maxZ - 1], { materials: [RUST] });
  shapeGuardRail(pass, [E.minX + 1, E.upperY + 1, E.minZ + 1, E.maxX - 1, E.upperY + 1, E.maxZ - 1], { materials: [RUST] });

  // Bridge lamp lanterns (`cagedLamp`, mount: 'post')
  for (const f of kit.features) {
    if (f.kind === 'bridge' && f.id === 'glacier-hydro-bridge' && Array.isArray(f.lamps)) {
      for (const l of f.lamps) cagedLamp(pass, l.x, l.y, l.z, { mount: 'post', cage: METAL });
    }
  }

  // 4. Remaining auxiliary cab & vehicle GLASS windows (100% checkWindow-compliant!)
  //    East spillway portal crane cab, bridge hoist cab, arctic snowplow truck & smoking wreck truck
  nordicWindow(pass, null, { face: '-x', line: 545, u0: 773, u1: 775, y0: 44, y1: 45, frame: METAL, sill: METAL, lintel: null, mullions: true });
  nordicWindow(pass, null, { face: '+x', line: 505, u0: 783, u1: 783, y0: 49, y1: 49, frame: METAL, sill: METAL, lintel: null, mullions: false });
  nordicWindow(pass, null, { face: '+x', line: 562, u0: 752, u1: 754, y0: 33, y1: 33, frame: METAL, sill: METAL, lintel: null, mullions: true });
  nordicWindow(pass, null, { face: '+x', line: 475, u0: 824, u1: 826, y0: 35, y1: 35, frame: RUST, sill: RUST, lintel: null, mullions: true });

  // 4b. Tactical sandbag nests, perimeter sandbag lines, and crate tarps (all remaining BARRICADE cells!)
  shapeSandbags(pass, [BOX.minX, 1, BOX.minZ, BOX.maxX, 111, BOX.maxZ], { materials: BARRICADE });

  // 4c. Dressed Nordic granite coping along steep south gorge embankment rims (strictly y = top + 1 -> 0 natural refusals!)
  for (const [x0, x1] of [[484, 496], [530, 550]]) {
    for (let z = 796; z <= 824; z++) {
      for (let x = x0; x <= x1; x++) {
        const cy = kit.top(x, z) + 1;
        if (pass.get(x, cy, z) === DUST_SANDSTONE) {
          shapeWallCoping(pass, [x, cy, z, x, cy, z], { materials: DUST_SANDSTONE, style: 'shoulder' });
        }
      }
    }
  }
  // Chamfered concrete Jersey barriers guarding switchyards & side approaches
  for (const box of [
    [442, 32, 780, 460, 36, 780],
    [566, 32, 780, 584, 36, 780],
    [438, 32, 794, 444, 36, 799],
    [580, 32, 794, 586, 36, 799],
  ]) {
    shapeWallCoping(pass, box, { materials: CONCRETE, style: 'shoulder' });
  }

  // 5. Glowing turbine copper-coil equatorial grates (`furnaceGrate` around all 3 turbines!)
  for (const t of HYDRO_LAYOUT.turbines) {
    const fx = Math.floor(t.cx), fz = Math.floor(t.cz), fy = t.floorY + 3;
    furnaceGrate(pass, fx, fy, fz - 2, { face: '-z', grate: METAL });
    furnaceGrate(pass, fx, fy, fz + 2, { face: '+z', grate: METAL });
    furnaceGrate(pass, fx - 2, fy, fz, { face: '-x', grate: METAL });
    furnaceGrate(pass, fx + 2, fy, fz, { face: '+x', grate: METAL });
  }

  // 6. Auto-built entrance stairs outside elevated doorways
  shapeEntrances(pass, kit, BOX);

  // Commit drafted facade details BEFORE applying lattice parts so cells never clash
  draft.commit();

  // 7. Apply all 1:1 shared `lattice-parts.js` collision twins (trusses, crane, towers, cables, penstocks, catwalks, revolved turbines)
  const parts = hydroParts();
  for (const list of Object.values(parts)) {
    applyLatticeParts(pass, list);
  }
}
