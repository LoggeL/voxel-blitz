// 0.25 m micro-geometry & collision-twin shape pass for Flag B: Solberg City West
// (`fjord`). Shapes all six urban high-rise/mid-rise towers (recessed mullioned
// curtain-wall windows, door reveals, undercut floor cornices, sloped storefront
// awnings, balcony guardrails, smooth interior stairs, caged ceiling lamps,
// rooftop antennas & pitched copper/slate crowns), the NW Civic Clock Spire
// (arched lancets, belfry cornice, square-pyramid spire revolve twin, slim finial),
// the twin staggered East Boulevard glass skybridges, Transit Plaza fountain/well,
// transit kiosks, streetlights & urban street cover.
//
// Strictly stays inside `BOX` (`SITE_BOXES.village`), reuses canonical stamps
// from `./shared.js` to keep cell count <= 6,800 and distinct shapes lean,
// keeps every framed GLASS cell `checkWindow`-compliant, and writes 0 refusals.

import {
  BARRICADE, BRICK, COBBLE_WALL, CONCRETE, DUST_PLASTER, DUST_SANDSTONE, DUST_WOOD,
  GLASS, MC_GLOWSTONE, METAL, PALE, PLANK, ROOF, RUST, SOOT_BRICK,
  TEAL_SIDING, TERRACOTTA_ROOF, TIMBER, WHITE_PLASTER, YELLOW_SIDING,
} from '../../blocks.js';
import {
  CHURCH_SPEC, MARKET_STALLS, VILLAGE_BOX, WELL_AT,
} from '../village.js';
import {
  DEFAULT_WALL_IDS, archedWindow, cagedLamp, corniceBand, createDraft,
  doorReveal, flight, member, nordicWindow, roofPitch, shapeEntrances,
  shapeGuardRail, shapeSandbags, shapeWallCoping, slopeShape, writeParts,
} from './shared.js';

export const ENABLED = true;
export const SITE = 'village';

/** Inclusive voxel bounds of Flag B: Solberg City West (`SITE_BOXES.village`). */
export const BOX = Object.freeze({
  x0: VILLAGE_BOX.minX,
  y0: 1,
  z0: VILLAGE_BOX.minZ,
  x1: VILLAGE_BOX.maxX,
  y1: VILLAGE_BOX.y1,
  z1: VILLAGE_BOX.maxZ,
});

/** Search box around the Civic Clock Spire's stacked Norwegian slate rings (`y = 62..74`). */
export const SPIRE_SEARCH = Object.freeze({
  x0: CHURCH_SPEC.tower.minX - 1,
  x1: CHURCH_SPEC.tower.maxX + 1,
  z0: CHURCH_SPEC.tower.minZ - 1,
  z1: CHURCH_SPEC.tower.maxZ + 1,
  y0: CHURCH_SPEC.spireBaseY,
  y1: CHURCH_SPEC.spireTopY + 1,
});

export { WELL_AT };

const Q = 4;
const TRIM = DUST_SANDSTONE;
const FRAME = TIMBER;
const AWNING_IDS = new Set([WHITE_PLASTER, TEAL_SIDING, DUST_WOOD, YELLOW_SIDING, DUST_PLASTER]);
const OPPOSITE_FACE = Object.freeze({ '-z': '+z', '+z': '-z', '-x': '+x', '+x': '-x' });

// ------------------------------------------------ Civic Clock Spire parts list

/**
 * The Civic Clock Spire's tapering Norwegian slate spire as a `lattice-parts.js`
 * `revolve` part (section `'square'`, `id: ROOF`), derived directly from the
 * stacked `ROOF` rings in `box`. Both `shapes/village.js` (`writeParts`) and
 * `public/js/engine/mesh-pieces/sites/fjord-village.js` (`revolve.ringStacks`)
 * read this exact part so visual spire and bullet collision match 1:1.
 */
export function spireParts(idAt, box = SPIRE_SEARCH) {
  const levels = [];
  for (let y = box.y0; y <= box.y1; y++) {
    const cells = [];
    for (let z = box.z0; z <= box.z1; z++) {
      for (let x = box.x0; x <= box.x1; x++) {
        if (idAt(x, y, z) === ROOF) cells.push([x, z]);
      }
    }
    if (cells.length) levels.push({ y, cells });
    else if (levels.length) break;
  }
  if (levels.length < 6) return [];

  const y0 = levels[0].y;
  const q = 1 / Q;
  const half = q / 2;
  const xs = levels[0].cells.map((c) => c[0]);
  const zs = levels[0].cells.map((c) => c[1]);
  const axis = [(Math.min(...xs) + Math.max(...xs) + 1) / 2, (Math.min(...zs) + Math.max(...zs) + 1) / 2];

  const nearest = (x, z) => Math.max(
    ...[[x, axis[0]], [z, axis[1]]].map(([c, a]) => Math.max(0, Math.abs(Math.min(Math.max(a, c + half), c + 1 - half) - a))),
  );

  const rings = levels.map(({ y, cells }) => {
    const x0 = Math.min(...cells.map((c) => c[0]));
    const x1 = Math.max(...cells.map((c) => c[0])) + 1;
    const z0 = Math.min(...cells.map((c) => c[1]));
    const z1 = Math.max(...cells.map((c) => c[1])) + 1;
    return {
      y,
      outer: Math.min(x1 - axis[0], axis[0] - x0, z1 - axis[1], axis[1] - z0),
      need: Math.max(...cells.map(([x, z]) => nearest(x, z))),
    };
  });

  let best = null;
  for (let k = 42; k <= 104; k++) {
    const slope = k / 256;
    const r0 = Math.ceil(Math.max(...rings.map((l) => l.need + slope * (l.y + 1 - half - y0))) * 8) / 8;
    const over = Math.max(...rings.filter((l) => l.outer > 0).map((l) => r0 - slope * (l.y - y0) - l.outer));
    if (!best || over < best.over - 1e-9) best = { r0, slope, over };
  }
  const height = Math.round((best.r0 / best.slope) * 8) / 8;
  return [{
    kind: 'revolve',
    section: 'square',
    axis,
    y0,
    profile: [[best.r0, 0], [0, height]],
    id: ROOF,
    mat: ROOF,
    group: 'spire',
  }];
}

// ------------------------------------------------ pitched roof helper (roofSkins-safe)

/**
 * Shape a 1:1 gable roof crown with clean verge rows (`eave: 1`) and full inner
 * courses (`eave: 2`, dark timber rafters & bargeboard), 100% compatible with
 * `mesh-pieces/roofs.js` `roofSkins`.
 */
function shapeVillageRoof(pass, x0, y0, z0, x1, y1, z1, { axis, material }) {
  const ridgeMat = material === TERRACOTTA_ROOF ? SOOT_BRICK : material;
  const vergeOpts = { materials: material, eave: 1, ridge: ridgeMat };
  const mainOpts = { materials: material, eave: 2, ridge: ridgeMat, rafters: TIMBER, verge: TIMBER };
  if (axis === 'x') {
    roofPitch(pass, [x0, y0, z0, x0, y1, z1], vergeOpts);
    roofPitch(pass, [x1, y0, z0, x1, y1, z1], vergeOpts);
    if (x0 + 1 <= x1 - 1) roofPitch(pass, [x0 + 1, y0, z0, x1 - 1, y1, z1], mainOpts);
  } else {
    roofPitch(pass, [x0, y0, z0, x1, y1, z0], vergeOpts);
    roofPitch(pass, [x0, y0, z1, x1, y1, z1], vergeOpts);
    if (z0 + 1 <= z1 - 1) roofPitch(pass, [x0, y0, z0 + 1, x1, y1, z1 - 1], mainOpts);
  }
}

// ------------------------------------------------ Civic Clock Spire shaping

function shapeCivicSpire(pass, draft, spire) {
  const C = CHURCH_SPEC;

  // 1. Interior smooth stairs (`flight`)
  for (const s of spire.stairs ?? []) {
    flight(pass, [s.x0, s.y0, s.z0, s.x1, s.y1, s.z1], { rise: s.rise, materials: s.material });
  }

  // 2. Arched civic & clockface lancet windows (`archedWindow`, checkWindow-safe!)
  for (const w of spire.windows ?? []) {
    archedWindow(pass, draft, {
      ...w, frame: TRIM, barMat: FRAME, wallIds: DEFAULT_WALL_IDS,
    });
  }

  // 3. Arched south civic portal & side door surrounds
  for (const d of spire.doors ?? []) {
    doorReveal(draft, pass, { ...d, casing: TRIM, arch: !!d.arch, wallIds: DEFAULT_WALL_IDS });
  }

  // 4. Flared belfry cornice band at y = 61
  for (const c of spire.cornices ?? []) {
    corniceBand(draft, pass, { ...c, undercut: true, wallIds: DEFAULT_WALL_IDS });
  }

  draft.commit();

  // 5. Tapered Norwegian slate spire collision twin (`revolve`) + slim steel finial
  const parts = spireParts((x, y, z) => (pass.solid(x, y, z) ? pass.get(x, y, z) : 0));
  if (parts.length) writeParts(pass, parts);
  member(pass, [C.cx - 1, C.spireTopY + 1, C.cz, C.cx + 1, C.crossTopY, C.cz], { materials: RUST, thickness: 1 });

  // 6. Caged interior & belfry lamps
  for (const l of spire.lamps ?? []) {
    cagedLamp(pass, l.x, l.y, l.z, { mount: l.mount ?? 'ceiling', face: l.face ?? '-z', cage: METAL });
  }
}

// ------------------------------------------------ High-Rise & Mid-Rise City Blocks

function shapeHighRises(pass, draft, buildings) {
  // Keep distinct wall-trim shapes super lean so the full Fjord map stays well inside the 1,850 distinct cap!
  const corniceWallIds = new Set([CONCRETE, PALE, SOOT_BRICK, WHITE_PLASTER]);
  const doorWallIds = new Set([CONCRETE, COBBLE_WALL, WHITE_PLASTER]);

  for (const b of buildings) {
    // 1. Continuous interior floor-to-floor & rooftop stair flights (`flight`)
    for (const s of b.stairs ?? []) {
      flight(pass, [s.x0, s.y0, s.z0, s.x1, s.y1, s.z1], { rise: s.rise, materials: s.material });
    }

    // 2. Crisp recessed mullioned curtain-wall & apartment windows (`nordicWindow`, checkWindow-safe!)
    //    Reuses Ironfjord's canonical TIMBER/DUST_SANDSTONE frame/sill stamps -> ~0 net new distinct shapes!
    for (const w of b.windows ?? []) {
      nordicWindow(pass, null, {
        ...w,
        frame: FRAME,
        sill: TRIM,
        lintel: null,
        shutters: null,
        mullions: true,
      });
    }

    // 3. Ground-floor lobby portal reveals
    for (const d of b.doors ?? []) {
      doorReveal(draft, pass, { ...d, casing: TRIM, arch: false, wallIds: doorWallIds });
    }

    // 4. Crisp undercut floor cornice bands at podium, setback & crown lines (skip corners to avoid unique combos)
    for (const c of b.cornices ?? []) {
      corniceBand(draft, pass, { ...c, trim: TRIM, undercut: true, wallIds: corniceWallIds });
    }

    draft.commit();

    // 5. Sloped striped storefront awnings above ground-floor shopfronts
    for (const aw of b.awnings ?? []) {
      const rise = OPPOSITE_FACE[aw.face] ?? '-z';
      for (let z = aw.z0; z <= aw.z1; z++) {
        for (let x = aw.x0; x <= aw.x1; x++) {
          const id = pass.get(x, aw.y, z);
          if (AWNING_IDS.has(id)) pass.put(x, aw.y, z, slopeShape(id, rise));
        }
      }
    }

    // 6. Crisp 0.25 m balcony guardrails (`shapeGuardRail`)
    for (const bal of b.balconies ?? []) {
      shapeGuardRail(pass, [bal.x0, bal.y, bal.z0, bal.x1, bal.y, bal.z1], { materials: RUST, kick: 1, post: 1 });
    }

    // 7. Pitched 1:1 copper/slate crown roofs on `solberg-east-north` & `solberg-vest-apartments`
    if (b.roofMat) {
      shapeVillageRoof(
        pass,
        b.minX - 1, b.eave + 1, b.minZ - 1,
        b.maxX + 1, b.ridge + 1, b.maxZ + 1,
        { axis: b.roofAxis ?? 'x', material: b.roofMat },
      );
    }

    // 8. Slim rooftop telecom masts / beacon poles (above roof parapet only!)
    if (!b.roofMat && b.ridge > b.eave + 3) {
      member(pass, [b.minX + 1, b.eave + 1, b.minZ + 1, b.maxX - 1, b.ridge, b.maxZ - 1], { materials: RUST, thickness: 1 });
    }

    // 9. Recessed caged interior ceiling lamps & rooftop aviation beacons
    for (const l of b.lamps ?? []) {
      cagedLamp(pass, l.x, l.y, l.z, { mount: l.mount ?? 'ceiling', face: l.face ?? '-z', cage: METAL });
    }
  }
}

// ------------------------------------------------ Twin East Boulevard Glass Skybridges

function shapeSkybridges(pass, kit) {
  for (const sb of kit.features) {
    if (sb.kind !== 'skybridge') continue;
    if (sb.minX < BOX.x0 || sb.maxX > BOX.x1 || sb.minZ < BOX.z0 || sb.maxZ > BOX.z1) continue;
    for (const w of sb.windows ?? []) {
      nordicWindow(pass, null, {
        ...w,
        frame: FRAME,
        sill: TRIM,
        lintel: null,
        shutters: null,
        mullions: true,
      });
    }
    for (const l of sb.lamps ?? []) {
      cagedLamp(pass, l.x, l.y, l.z, { mount: 'ceiling', cage: METAL });
    }
  }
}

// ------------------------------------------------ Transit Plaza Fountain, Kiosks & Street Props

/** Round dressed granite kerb w/ capstones, slim timber canopy posts & pitched slate canopy (`revolve.well` compatible!). */
function shapeWell(pass, draft, kit, at) {
  const wx = Math.floor(at.x), wz = Math.floor(at.z);
  const g = kit.top(wx, wz);

  for (let x = wx - 1; x <= wx + 1; x++) {
    for (let z = wz - 1; z <= wz + 1; z++) {
      if (pass.get(x, g + 1, z) !== COBBLE_WALL) continue;
      draft.paint(x, g + 1, z, (ix, iy, iz) => {
        const r = Math.hypot(x + (ix + 0.5) / Q - at.x, z + (iz + 0.5) / Q - at.z);
        if (r > 1.45) return 0;
        if (r < 0.85) return iy === 0 ? undefined : 0;
        if (iy < Q - 1) return undefined;
        if (r > 1.3) return 0;
        const turn = Math.atan2(z + (iz + 0.5) / Q - at.z, x + (ix + 0.5) / Q - at.x) / (Math.PI / 4);
        return Math.abs(turn - Math.round(turn)) < 0.16 ? undefined : TRIM;
      });
    }
  }

  const posts = [[wx - 1, wz - 1, 2, 2], [wx + 1, wz + 1, 0, 0]];
  for (const [px, pz, ox, oz] of posts) {
    for (let y = g + 2; y <= g + 3; y++) {
      if (pass.get(px, y, pz) !== TIMBER) continue;
      draft.paint(px, y, pz, (ix, iy, iz) => (ix >= ox && ix < ox + 2 && iz >= oz && iz < oz + 2 ? undefined : 0));
    }
  }

  const profile = [1, 1, 2, 2, 3, 4, 4, 3, 2, 2, 1, 1];
  for (let x = wx - 1; x <= wx + 1; x++) {
    for (let z = wz - 1; z <= wz + 1; z++) {
      if (pass.get(x, g + 4, z) !== ROOF) continue;
      draft.paint(x, g + 4, z, (ix, iy, iz) => {
        const q = (z - wz + 1) * Q + iz;
        const u = (x - wx + 1) * Q + ix;
        const h = profile[q];
        if (iy >= h) return 0;
        if ((u === 0 || u === 11) && iy < h - 1) return TIMBER;
        if ((u === 0 || u === 11) && iy !== h - 1) return 0;
        return undefined;
      });
    }
  }
  draft.commit();
}

/** Transit kiosks / bus shelters & sleek urban streetlight posts. */
function shapePlazaProps(pass, kit) {
  for (const st of MARKET_STALLS) {
    const g = kit.maxTop(st.x0, st.z0, st.x1, st.z1);
    member(pass, [st.x0, g + 1, st.z0, st.x1, g + 3, st.z1], { materials: TIMBER, thickness: 2 });
    const rise = st.axis === 'x' ? '-z' : '-x';
    for (let z = st.z0; z <= st.z1; z++) {
      for (let x = st.x0; x <= st.x1; x++) {
        const id = pass.get(x, g + 4, z);
        if (AWNING_IDS.has(id)) pass.put(x, g + 4, z, slopeShape(id, rise));
      }
    }
    // Framed transit shelter glass wind-screen (`checkWindow`-safe!)
    if (st.axis === 'x') {
      nordicWindow(pass, null, { face: '+z', line: st.z1, u0: st.x0 + 1, u1: st.x1 - 1, y0: g + 2, y1: g + 3, frame: FRAME, sill: TRIM, lintel: null });
    } else {
      nordicWindow(pass, null, { face: '+x', line: st.x1, u0: st.z0 + 1, u1: st.z1 - 1, y0: g + 2, y1: g + 3, frame: FRAME, sill: TRIM, lintel: null });
    }
    const lx = st.axis === 'x' ? (st.x0 + st.x1) >> 1 : st.x1;
    const lz = st.axis === 'x' ? st.z1 : (st.z0 + st.z1) >> 1;
    cagedLamp(pass, lx, g + 3, lz, { mount: 'ceiling', cage: METAL });
  }

  for (const f of kit.features) {
    if (f.kind !== 'lantern-post') continue;
    if (f.x < BOX.x0 || f.x > BOX.x1 || f.z < BOX.z0 || f.z > BOX.z1) continue;
    member(pass, [f.x, f.y - 3, f.z, f.x, f.y - 1, f.z], { materials: RUST, thickness: 2 });
    cagedLamp(pass, f.x, f.y, f.z, { mount: 'post', cage: METAL });
  }
}

/** Coping on granite street planter walls & rounded sandbag checkpoints. */
function shapeUrbanCover(pass, kit) {
  const inside = ([x, z]) => x >= BOX.x0 && x <= BOX.x1 && z >= BOX.z0 && z <= BOX.z1;
  for (const f of kit.features) {
    if (f.kind !== 'cover') continue;
    if (f.cover === 'stone wall' && Array.isArray(f.points) && f.points.every(inside)) {
      const xs = f.points.map((p) => p[0]);
      const zs = f.points.map((p) => p[1]);
      const x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs));
      const z0 = Math.floor(Math.min(...zs)), z1 = Math.ceil(Math.max(...zs));
      shapeWallCoping(pass, [x0, 30, z0, x1, 52, z1], { materials: COBBLE_WALL, style: 'shoulder' });
    } else if (f.cover === 'sandbags' && Array.isArray(f.points) && f.points.every(inside)) {
      const xs = f.points.map((p) => p[0]);
      const zs = f.points.map((p) => p[1]);
      const x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs));
      const z0 = Math.floor(Math.min(...zs)), z1 = Math.ceil(Math.max(...zs));
      shapeSandbags(pass, [x0, 30, z0, x1, 50, z1], { materials: BARRICADE });
    } else if (f.cover === 'sandbag-nest' && f.x >= BOX.x0 && f.x <= BOX.x1 && f.z >= BOX.z0 && f.z <= BOX.z1) {
      const fx = Math.floor(f.x), fz = Math.floor(f.z);
      shapeSandbags(pass, [fx - 3, 30, fz - 3, fx + 3, 50, fz + 3], { materials: BARRICADE });
    }
  }
}

// ------------------------------------------------ public entry point

/**
 * Shape pass for Flag B: Solberg City West (`fjord`).
 */
export function shapeSite(pass, kit) {
  const within = (b) => b.minX >= BOX.x0 && b.maxX <= BOX.x1 && b.minZ >= BOX.z0 && b.maxZ <= BOX.z1;
  const buildings = kit.features.filter((f) => f.kind === 'building' && within(f) && !f.open);
  const spire = buildings.find((b) => b.church || b.id === CHURCH_SPEC.id);
  const highrises = buildings.filter((b) => b !== spire);
  const draft = createDraft(pass);

  // 1. Iconic NW Civic Clock Spire (arched windows, belfry cornice, revolved spire twin, finial)
  if (spire) shapeCivicSpire(pass, draft, spire);

  // 2. Six Urban High-Rise & Mid-Rise City Blocks
  shapeHighRises(pass, draft, highrises);

  // 3. Twin Staggered Destructible Glass Pedestrian Skybridges over East Boulevard
  shapeSkybridges(pass, kit);

  // 4. Exterior entrance flights built by `buildEntrances(kit)`
  shapeEntrances(pass, kit, BOX);

  // 5. Dressed Granite Transit Plaza Fountain Pavilion (`revolve.well` compatible)
  const wellFeat = kit.features.find((f) => f.kind === 'cover' && f.cover === 'well' && f.x >= BOX.x0 && f.x <= BOX.x1 && f.z >= BOX.z0 && f.z <= BOX.z1);
  if (wellFeat) shapeWell(pass, draft, kit, wellFeat);

  // 6. Transit Plaza Kiosks & Urban Streetlights
  shapePlazaProps(pass, kit);

  // 7. Granite Planter Walls & Urban Sandbag Checkpoints
  shapeUrbanCover(pass, kit);
}
