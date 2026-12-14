// Shaped cells & 1:1 lattice/revolve parts twin of Flag G: Borealis Metro East (`fjord`).
// Replace-only micro-geometry pass over `../foundry.js`:
//   - Framed recessed glass curtain walls & industrial windows (`industrialClerestory` -> `checkWindow`-safe!)
//   - Walkable 0.25 m interior floating staircases across all 6 high-rises (`flight`)
//   - Smooth 0.5 m seismic expansion joint threshold plates at both ends of both avenue skybridges
//   - Architectural lobby doorway reveals (`doorReveal`), rooftop parapet coping (`coping`),
//     firing-balcony steel guardrails (`shapeGuardRail`) & caged emissive lamps (`cagedLamp`)
//   - Pitched corrugated penthouse & transit-shelter roofs (`shapeRoof` -> smooth `roofSkins`)
//   - 1:1 `lattice-parts.js` steelwork twin (`foundrySteel()`) for Krag & Skarvheim avenue skybridges,
//     the Borealis Clock & Radio Spire crown, and urban streetlamp stanchions
//   - 1:1 `revolve` twin (`foundryRevolve()`) for the Twin Heritage Soot-Brick Smokestacks
//
// Generator / shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  BARRICADE, CONCRETE, CORRUGATED_STEEL, METAL, PALE, RUST,
} from '../../blocks.js';
import { FOUNDRY_LAYOUT } from '../foundry.js';
import {
  applyLatticeParts, cagedLamp, coping, courses, createShape, flight,
  industrialClerestory, revolveShellParts, shapeEntrances, shapeGuardRail, shapeHasMaterial,
  shapeRoof, trussSpanParts,
} from './shared.js';

export const ENABLED = true;
export const SITE = 'foundry';
/** Inclusive voxel box matching SITE_BOXES.foundry (650..810 x 696..854). */
export const BOX = Object.freeze({ x0: 650, y0: 1, z0: 696, x1: 810, y1: 111, z1: 854 });

/** Exact roof search boxes consumed by `public/js/engine/mesh-pieces/sites/fjord-foundry.js`. */
export const FOUNDRY_ROOF_BOXES = Object.freeze({
  westLoftsCrown:  Object.freeze({ x0: 678, x1: 688, y0: 61, y1: 65, z0: 756, z1: 764 }),
  southTradeCrown: Object.freeze({ x0: 712, x1: 724, y0: 66, y1: 70, z0: 800, z1: 808 }),
  transitShelter:  Object.freeze({ x0: 736, x1: 756, y0: 40, y1: 43, z0: 816, z1: 822 }),
});

// -------------------------------------------- 1:1 lattice steelwork parts lists

/**
 * All Borealis Metro East lattice steelwork grouped into cell-disjoint lists
 * (plain JSON-able data shared 1:1 between `writeParts` here and `drawPartsSteps`
 * in `public/js/engine/mesh-pieces/sites/fjord-foundry.js`).
 */
export function foundrySteel() {
  const { skybridges, towers, streetlamps } = FOUNDRY_LAYOUT;

  // 1. Krag Avenue Elevated Skybridge (exact 5 x 3 = 15 m 45° Warren truss over krag-g road)
  const kb = skybridges.krag;
  const kragSkybridge = trussSpanParts({
    minX: kb.trussMin, maxX: kb.trussMax, minZ: kb.minZ, maxZ: kb.maxZ, y0: kb.y0, y1: kb.y1,
    axis: 'x', bayEvery: 3, chordMat: CORRUGATED_STEEL, webMat: RUST,
    ids: [CORRUGATED_STEEL, RUST], group: 'krag-bridge',
  });

  // 2. Skarvheim Plaza Elevated Skybridge (exact 8 x 3 = 24 m 45° Warren truss over hq-east-g road)
  const sb = skybridges.skarvheim;
  const skarvheimSkybridge = trussSpanParts({
    minX: sb.minX, maxX: sb.maxX, minZ: sb.trussMin, maxZ: sb.trussMax, y0: sb.y0, y1: sb.y1,
    axis: 'z', bayEvery: 3, chordMat: CORRUGATED_STEEL, webMat: RUST,
    ids: [CORRUGATED_STEEL, RUST], group: 'skarvheim-bridge',
  });

  // 3. Borealis Clock & Radio Spire Crown (stepped Art-Deco steel-lattice broadcast tower, y=71..83)
  const sp = towers.clockSpire.spire;
  const cx = sp.cx + 0.5, cz = sp.cz + 0.5;
  const spireIds = [CORRUGATED_STEEL, RUST];
  const clockSpire = [];
  // Stage 1: 4 vertical steel legs at cx+-2, cz+-2 (y=71..76) + top collar & cross-beams at y=75.5
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const lx = cx + sx * sp.stage1Half, lz = cz + sz * sp.stage1Half;
    clockSpire.push({
      kind: 'member', a: [lx, sp.stage1Y0, lz], b: [lx, sp.stage1Y1 + 1, lz],
      w: 0.5, h: 0.5, id: spireIds, mat: CORRUGATED_STEEL, group: 'clock-spire',
    });
  }
  const s1y = sp.stage1Y1 + 0.5, h1 = sp.stage1Half;
  clockSpire.push(
    { kind: 'member', a: [cx - h1, s1y, cz - h1], b: [cx + h1, s1y, cz - h1], w: 0.375, h: 0.375, id: spireIds, mat: RUST, group: 'clock-spire' },
    { kind: 'member', a: [cx - h1, s1y, cz + h1], b: [cx + h1, s1y, cz + h1], w: 0.375, h: 0.375, id: spireIds, mat: RUST, group: 'clock-spire' },
    { kind: 'member', a: [cx - h1, s1y, cz - h1], b: [cx - h1, s1y, cz + h1], w: 0.375, h: 0.375, id: spireIds, mat: RUST, group: 'clock-spire' },
    { kind: 'member', a: [cx + h1, s1y, cz - h1], b: [cx + h1, s1y, cz + h1], w: 0.375, h: 0.375, id: spireIds, mat: RUST, group: 'clock-spire' },
    { kind: 'member', a: [cx - h1, s1y, cz - 1], b: [cx + h1, s1y, cz - 1], w: 0.375, h: 0.375, id: spireIds, mat: RUST, group: 'clock-spire' },
    { kind: 'member', a: [cx - h1, s1y, cz + 1], b: [cx + h1, s1y, cz + 1], w: 0.375, h: 0.375, id: spireIds, mat: RUST, group: 'clock-spire' },
  );
  // Stage 2: 4 vertical steel legs at cx+-1, cz+-1 (y=76..80) + top collar at y=79.5 + central antenna (y=76..84)
  const s2y = sp.stage2Y1 + 0.5, h2 = sp.stage2Half;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const lx = cx + sx * h2, lz = cz + sz * h2;
    clockSpire.push({
      kind: 'member', a: [lx, sp.stage2Y0, lz], b: [lx, sp.stage2Y1 + 1, lz],
      w: 0.375, h: 0.375, id: spireIds, mat: CORRUGATED_STEEL, group: 'clock-spire',
    });
  }
  clockSpire.push(
    { kind: 'member', a: [cx - h2, s2y, cz - h2], b: [cx + h2, s2y, cz - h2], w: 0.25, h: 0.25, id: spireIds, mat: RUST, group: 'clock-spire' },
    { kind: 'member', a: [cx - h2, s2y, cz + h2], b: [cx + h2, s2y, cz + h2], w: 0.25, h: 0.25, id: spireIds, mat: RUST, group: 'clock-spire' },
    { kind: 'member', a: [cx - h2, s2y, cz - h2], b: [cx - h2, s2y, cz + h2], w: 0.25, h: 0.25, id: spireIds, mat: RUST, group: 'clock-spire' },
    { kind: 'member', a: [cx + h2, s2y, cz - h2], b: [cx + h2, s2y, cz + h2], w: 0.25, h: 0.25, id: spireIds, mat: RUST, group: 'clock-spire' },
    { kind: 'member', a: [cx - h2, s2y, cz], b: [cx + h2, s2y, cz], w: 0.25, h: 0.25, id: spireIds, mat: RUST, group: 'clock-spire' },
    { kind: 'member', a: [cx, s2y, cz - h2], b: [cx, s2y, cz + h2], w: 0.25, h: 0.25, id: spireIds, mat: RUST, group: 'clock-spire' },
    { kind: 'member', a: [cx, sp.mastY0, cz], b: [cx, sp.mastY1 + 1, cz], w: 0.25, h: 0.25, id: spireIds, mat: RUST, group: 'clock-spire' },
  );

  // 4. Sleek 0.25 m Metro Streetlamp Stanchions (blastable RUST poles)
  const streetMasts = streetlamps.map((sl) => ({
    kind: 'member',
    a: [sl.x + 0.5, sl.baseY + 1.0, sl.z + 0.5],
    b: [sl.x + 0.5, sl.baseY + 8.0, sl.z + 0.5],
    w: 0.25, h: 0.25, id: [RUST], mat: RUST, group: 'street-mast',
  }));

  return { kragSkybridge, skarvheimSkybridge, clockSpire, streetMasts };
}

// ----------------------------------------- 1:1 smooth revolved bodies parts list

/** Smooth revolved twin heritage soot-brick smokestacks aligned 1:1 with layout.js smoke anchors. */
export function foundryRevolve() {
  const parts = [];
  for (const ch of FOUNDRY_LAYOUT.chimneys) {
    const plinthH = ch.plinthTop - ch.baseY;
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
  return parts;
}

// ------------------------------------------------ canonical sub-block helpers

const Q = 4;
const HALF_SLAB_CONCRETE = (() => {
  const cells = new Uint8Array(Q ** 3);
  for (let iz = 0; iz < Q; iz++)
    for (let iy = 0; iy < 2; iy++)
      for (let ix = 0; ix < Q; ix++)
        cells[ix + Q * (iy + Q * iz)] = CONCRETE;
  return createShape(Q, cells);
})();

const putChecked = (pass, x, y, z, shape) => {
  const id = pass.get(x, y, z);
  return !!id && !!shape && shapeHasMaterial(shape, id) && pass.put(x, y, z, shape);
};

// --------------------------------------------------------------- site shape pass

export function shapeSite(pass, kit) {
  const { towers, skybridges } = FOUNDRY_LAYOUT;
  const building = (id) => kit.features.find((f) => f.kind === 'building' && f.id === id);

  // 1. Pitched 1:1 Corrugated Penthouse & Transit Shelter Roofs (matched 1:1 by roofSkins!)
  for (const box of Object.values(FOUNDRY_ROOF_BOXES)) {
    shapeRoof(pass, [box.x0, box.y0, box.z0, box.x1, box.y1, box.z1], {
      materials: CORRUGATED_STEEL, eave: 2, ridge: RUST, rafters: RUST, verge: RUST,
    });
  }

  // 2. All 6 High-Rise Towers: framed glass curtain walls (checkWindow-safe!), walkable 0.25 m
  //    interior staircases, balcony guardrails, rooftop coping & caged lamps!
  for (const T of Object.values(towers)) {
    const rec = building(T.id);
    if (!rec) continue;
    const roofY = T.storyYs[T.storyYs.length - 1];
    const [rx0, rz0, rx1, rz1] = T.setback
      ? [T.minX + T.setback.insetX, T.minZ + T.setback.insetZ, T.maxX - T.setback.insetX, T.maxZ - T.setback.insetZ]
      : [T.minX, T.minZ, T.maxX, T.maxZ];

    // Frame lower 4 stories' glass curtain walls using unified RUST architectural steel mullions
    // (reuses canonical Fjord shapes -> minimal distinct shapes, 100% checkWindow-safe!)
    const glazeMaxY = Math.min(roofY - 1, T.storyYs[Math.min(4, T.storyYs.length - 1)] - 1);
    industrialClerestory(pass, [T.minX, T.floorY + 1, T.minZ, T.maxX, glazeMaxY, T.minZ], { face: '-z', frame: RUST, bars: true });
    industrialClerestory(pass, [T.minX, T.floorY + 1, T.maxZ, T.maxX, glazeMaxY, T.maxZ], { face: '+z', frame: RUST, bars: true });
    industrialClerestory(pass, [T.minX, T.floorY + 1, T.minZ, T.minX, glazeMaxY, T.maxZ], { face: '-x', frame: RUST, bars: true });
    industrialClerestory(pass, [T.maxX, T.floorY + 1, T.minZ, T.maxX, glazeMaxY, T.maxZ], { face: '+x', frame: RUST, bars: true });

    // Walkable 0.25 m interior floating staircases across every story
    for (const s of rec.stairs ?? []) {
      flight(pass, [s.x0, s.y0, s.z0, s.x1, s.y1, s.z1], { rise: s.rise, materials: s.material });
    }

    // Firing-balcony steel guardrails & T1 atrium mezzanine railing
    for (const b of rec.balconies ?? []) {
      shapeGuardRail(pass, [b.minX, b.y + 1, b.minZ, b.maxX, b.y + 1, b.maxZ], { materials: [RUST] });
    }
    if (T.lobbySignAtrium) {
      shapeGuardRail(pass, [702, T.storyYs[1] + 1, T.maxZ - 3, T.maxX - 1, T.storyYs[1] + 1, T.maxZ - 3], { materials: [RUST] });
    }

    // Beveled rooftop parapet coping (unified CONCRETE cap -> reuses canonical Fjord coping!)
    coping(pass, [rx0, roofY + 1, rz0, rx1, roofY + 1, rz1], { materials: CONCRETE });
    if (T.setback) {
      const sy = T.storyYs[T.setback.fromStory];
      coping(pass, [T.minX, sy + 1, T.minZ, T.maxX, sy + 1, T.maxZ], { materials: PALE });
    }

    // Caged interior ceiling bulkhead lamps & rooftop aviation beacons (reuses canonical METAL cage!)
    for (const l of rec.lamps ?? []) {
      cagedLamp(pass, l.x, l.y, l.z, { mount: l.mount ?? 'ceiling', cage: METAL });
    }
  }

  // 3. Elevated Skybridges: 0.5 m Seismic Expansion Threshold Half-Slabs + Caged Ceiling Lamps!
  for (const sb of Object.values(skybridges)) {
    for (const end of sb.jointEnds) {
      if (sb.axis === 'x') {
        for (let z = sb.minZ + 1; z <= sb.maxZ - 1; z++) putChecked(pass, end, sb.y0, z, HALF_SLAB_CONCRETE);
      } else {
        for (let x = sb.minX + 1; x <= sb.maxX - 1; x++) putChecked(pass, x, sb.y0, end, HALF_SLAB_CONCRETE);
      }
    }
  }
  const inBox = (x, z) => x >= BOX.x0 && x <= BOX.x1 && z >= BOX.z0 && z <= BOX.z1;
  const skyIds = new Set(Object.values(skybridges).map((s) => s.id));
  for (const rec of kit.features.filter((f) => f.kind === 'skybridge' && skyIds.has(f.id))) {
    for (const l of rec.lamps ?? []) {
      if (inBox(l.x, l.z)) cagedLamp(pass, l.x, l.y, l.z, { mount: 'ceiling', cage: METAL });
    }
  }

  // 4. Transit Shelter, Streetlamps, Wreck/Snowplow Windshields, Sandbags & Entrances
  const canopyRec = kit.features.find((f) => f.kind === 'canopy' && f.id === FOUNDRY_LAYOUT.transitShelter.id);
  for (const l of canopyRec?.lamps ?? []) {
    if (inBox(l.x, l.z)) cagedLamp(pass, l.x, l.y, l.z, { mount: 'ceiling', cage: METAL });
  }

  const lampRec = kit.features.find((f) => f.kind === 'streetlamps' && f.id === 'borealis-streetlamps');
  for (const l of lampRec?.lamps ?? []) {
    if (inBox(l.x, l.z)) cagedLamp(pass, l.x, l.y, l.z, { mount: 'post', cage: METAL });
  }

  // Framed cab windshields on wreck truck (718, 786) & arctic snowplow (762, 807)
  industrialClerestory(pass, [721, 37, 785, 721, 37, 787], { face: '+x', frame: RUST, bars: true });
  industrialClerestory(pass, [766, 37, 806, 766, 37, 808], { face: '+x', frame: RUST, bars: true });

  courses(pass, [BOX.x0, 34, BOX.z0, BOX.x1, 40, BOX.z1], { materials: BARRICADE });
  shapeEntrances(pass, kit, BOX);

  // 5. 1:1 Lattice Steelwork Collision Twin (Krag & Skarvheim skybridges, Clock Spire & streetlamp poles)
  applyLatticeParts(pass, Object.values(foundrySteel()).flat());

  // 6. 1:1 Smooth Revolved Collision Twin (Twin Heritage Soot-Brick Smokestacks)
  applyLatticeParts(pass, foundryRevolve());
}
