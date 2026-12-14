// 0.25 m micro-geometry & collision-twin shape pass for Flag B: Solberg Village
// (`fjord`). Shapes all twelve Nordic chalets/lodges, the multi-tier Borgund-style
// Stave Church (arched lancets, cloister & nave slate roofs, belfry cornice,
// square-pyramid spire revolve twin, iron cross), cobbled square well, market
// stalls, woodpile sheds, street post lanterns, interior stairs/hearths/lamps,
// terraced granite retaining walls, timber fences & sandbag barricades.
//
// Strictly stays inside `BOX` (`SITE_BOXES.village`), reuses canonical stamps
// from `./shared.js` to keep distinct shapes lean (<= 220), keeps all framed
// GLASS cells `checkWindow`-compliant, and never writes into protected pads or
// natural terrain (0 refused cells).

import {
  BARRICADE, COBBLE_WALL, DUST_PLASTER, DUST_SANDSTONE, DUST_WOOD, GLASS,
  MC_GLOWSTONE, METAL, MOLTEN, PLANK, ROOF, SOOT_BRICK, TEAL_SIDING,
  TERRACOTTA_ROOF, TIMBER, WHITE_PLASTER,
} from '../../blocks.js';
import {
  CHURCH_SPEC, LANTERN_POSTS, MARKET_STALLS, VILLAGE_BOX, WELL_AT, WOODPILE_SHEDS,
} from '../village.js';
import {
  DEFAULT_WALL_IDS, archedWindow, cagedLamp, corniceBand, createDraft, createShape,
  doorReveal, flight, furnaceGrate, member, nordicWindow, roofPitch, shapeEntrances,
  shapeFence, shapeHasMaterial, shapeSandbags, shapeWallCoping, slopeShape,
  timberFraming, wallCell, wallQ, writeParts,
} from './shared.js';

export const ENABLED = true;
export const SITE = 'village';

/** Inclusive voxel bounds of Flag B: Solberg Village (`SITE_BOXES.village`). */
export const BOX = Object.freeze({
  x0: VILLAGE_BOX.minX,
  y0: 1,
  z0: VILLAGE_BOX.minZ,
  x1: VILLAGE_BOX.maxX,
  y1: VILLAGE_BOX.y1,
  z1: VILLAGE_BOX.maxZ,
});

/** Search box around the Stave Church's stacked Norwegian slate spire rings (`y = 56..68`). */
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

// ------------------------------------------------ Stave Church spire parts list

/**
 * The Stave Church's tapering Norwegian slate spire as a `lattice-parts.js`
 * `revolve` part (section `'square'`, `id: ROOF`), derived directly from the
 * stacked `ROOF` rings in `box`. Both `shapes/village.js` (`writeParts`) and
 * `public/js/engine/mesh-pieces/sites/fjord-village.js` (`revolve.drawParts`)
 * consume this exact list so visual spire and bullet collision match 1:1.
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

  // Search straight-pyramid taper (in 1/256 steps) leaving matter in every ring cell's top quarter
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
 * Shape a 1:1 gable roof with clean gable-end verge rows (`eave: 1`, no hanging
 * rafter staircase along the gable overhang) and full inner courses (`eave: 2`,
 * dark timber rafters & bargeboard). Uses `ridge: ROOF` for `ROOF` slate roofs
 * (so `roofs.js` `ROOFING[ROOF]` skins 100% of ridge columns seamlessly!) and
 * `ridge: SOOT_BRICK` for `TERRACOTTA_ROOF` copper roofs.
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

// ------------------------------------------------ Stave Church shaping

function shapeStaveChurch(pass, draft, church) {
  const C = CHURCH_SPEC;

  // 1. Interior walkable spiral tower staircase (`flight`)
  for (const s of church.stairs ?? []) {
    flight(pass, [s.x0, s.y0, s.z0, s.x1, s.y1, s.z1], { rise: s.rise, materials: s.material });
  }

  // 2. Tall arched sanctuary, clerestory & belfry lancet windows (`archedWindow`) + cloister casements
  for (const w of church.windows ?? []) {
    if (w.arched) {
      archedWindow(pass, draft, {
        ...w, frame: TRIM, barMat: FRAME, wallIds: DEFAULT_WALL_IDS,
      });
    } else {
      nordicWindow(pass, draft, {
        ...w, frame: FRAME, sill: TRIM, lintel: TRIM, shutters: null, wallIds: DEFAULT_WALL_IDS,
      });
    }
  }

  // 3. Grand arched South Portal & side cloister door surrounds
  for (const d of church.doors ?? []) {
    doorReveal(draft, pass, { ...d, casing: TRIM, arch: !!d.arch, wallIds: DEFAULT_WALL_IDS });
  }

  // 4. Undercut belfry cornice ring at y = 55 (`268..276, 743..751`)
  const cx0 = C.tower.minX - 1, cx1 = C.tower.maxX + 1;
  const cz0 = C.tower.minZ - 1, cz1 = C.tower.maxZ + 1;
  corniceBand(draft, pass, { face: '-z', line: cz0, u0: cx0, u1: cx1, y: C.belfryY, trim: TRIM, undercut: true });
  corniceBand(draft, pass, { face: '+z', line: cz1, u0: cx0, u1: cx1, y: C.belfryY, trim: TRIM, undercut: true });
  corniceBand(draft, pass, { face: '-x', line: cx0, u0: cz0, u1: cz1, y: C.belfryY, trim: TRIM, undercut: true });
  corniceBand(draft, pass, { face: '+x', line: cx1, u0: cz0, u1: cz1, y: C.belfryY, trim: TRIM, undercut: true });

  // 5. Commit wall draft edits before roof & spire shaping
  draft.commit();

  // 6. Tiered Norwegian dark-slate roofs: north apse gable, west/east cloister skirts, upper nave gable
  shapeVillageRoof(
    pass,
    C.apse.minX - 1, C.apseEave + 1, C.apse.minZ - 1,
    C.apse.maxX + 1, C.apseEave + 6, C.apse.maxZ + 1,
    { axis: 'z', material: ROOF },
  );
  // Tier 1 Cloister lean-to skirt roofs (1:1 single slopes against nave walls)
  roofPitch(pass, [C.cloister.minX - 1, C.cloisterEave, C.cloister.minZ, C.cloister.minX + 1, C.cloisterEave + 2, C.cloister.maxZ], {
    materials: ROOF, eave: 2, ridge: ROOF, rafters: TIMBER,
  });
  roofPitch(pass, [C.cloister.maxX - 1, C.cloisterEave, C.cloister.minZ, C.cloister.maxX + 1, C.cloisterEave + 2, C.cloister.maxZ], {
    materials: ROOF, eave: 2, ridge: ROOF, rafters: TIMBER,
  });
  // Tier 2 Tall Upper Nave steep slate gable
  shapeVillageRoof(
    pass,
    C.nave.minX - 1, C.naveEave + 1, C.nave.minZ - 1,
    C.nave.maxX + 1, C.naveRidge + 1, C.nave.maxZ + 1,
    { axis: 'z', material: ROOF },
  );

  // 7. Tier 3 Tapered Slate Spire collision twin (`revolve` square pyramid) + slim iron cross finial
  const parts = spireParts((x, y, z) => (pass.solid(x, y, z) ? pass.get(x, y, z) : 0));
  if (parts.length) writeParts(pass, parts);
  member(pass, [C.cx - 1, C.spireTopY + 1, 747, C.cx + 1, C.crossTopY, 747], { materials: METAL, thickness: 1 });

  // 8. Sculpted chandeliers, stairwell sconces, altar candles & sanctuary molten brazier
  for (const l of church.lamps ?? []) {
    cagedLamp(pass, l.x, l.y, l.z, { mount: l.mount ?? 'ceiling', face: l.face ?? '-z', cage: METAL });
  }
}

// ------------------------------------------------ Chalets, Inn, Bakery & Town Hall

function shapeChalets(pass, draft, buildings) {
  // Keep distinct wall-trim shapes comfortably <= 220 across the whole site:
  // lintels & Nordic olive shutters (`BARRICADE`) paint onto white plaster &
  // Falu-red upper walls, while `dress-mesh.js` automatically dresses granite
  // quoins/sills on every `fjord` building.
  const trimWallIds = new Set([WHITE_PLASTER, DUST_WOOD]);
  const doorWallIds = new Set([WHITE_PLASTER]);

  for (const b of buildings) {
    const spec = b.villageSpec ?? {};
    const isCore = spec.tier === 'core';
    const upperY = b.floorY + b.storeyH + 1;

    // 1. Walkable interior stairs (`flight`)
    for (const s of b.stairs ?? []) {
      flight(pass, [s.x0, s.y0, s.z0, s.x1, s.y1, s.z1], { rise: s.rise, materials: s.material });
    }

    // 2. Framed recessed Nordic casement windows (checkWindow-compliant!) + crisp lintels & shutters
    //    (Nordic olive shutters on chalk-white plaster lodges; crisp stone lintels on white & Falu-red core facades)
    for (const w of b.windows ?? []) {
      const upper = w.y0 >= upperY;
      const uMin = w.face[1] === 'z' ? b.minX : b.minZ;
      const uMax = w.face[1] === 'z' ? b.maxX : b.maxZ;
      const shutters = isCore && b.wall === WHITE_PLASTER && upper && w.u0 >= uMin + 2 && w.u1 <= uMax - 2 ? BARRICADE : null;
      nordicWindow(pass, draft, {
        ...w,
        frame: FRAME,
        sill: TRIM,
        lintel: isCore ? TRIM : null,
        shutters,
        wallIds: trimWallIds,
      });
    }

    // 3. Dressed granite door surrounds on civic chalk-white lodges (Town Hall & South Chalet)
    if (isCore && b.wall === WHITE_PLASTER) {
      for (const d of b.doors ?? []) {
        doorReveal(draft, pass, { ...d, casing: TRIM, arch: spec.role === 'townhall', wallIds: doorWallIds });
      }
    }

    draft.commit();

    // 4. Pitched 1:1 slate / patinated copper roofs (100% compatible with `roofSkins`)
    if (b.roofMat) {
      shapeVillageRoof(
        pass,
        b.minX - 1, b.eave + 1, b.minZ - 1,
        b.maxX + 1, b.ridge + 1, b.maxZ + 1,
        { axis: b.axis, material: b.roofMat },
      );
    }

    // 5. Recessed caged interior ceiling lamps & iron hearth fireplace grates
    for (const l of b.lamps ?? []) {
      cagedLamp(pass, l.x, l.y, l.z, { mount: l.mount ?? 'ceiling', cage: METAL });
    }
    for (const h of b.hearths ?? []) {
      furnaceGrate(pass, h.x, h.y, h.z, { face: h.face, grate: METAL });
    }
  }
}

// ------------------------------------------------ Market Square Well, Stalls & Street Props

/** Round dressed granite kerb w/ capstones, slim timber canopy posts & pitched slate canopy (`revolve.well` compatible!). */
function shapeWell(pass, draft, kit, at) {
  const wx = Math.floor(at.x), wz = Math.floor(at.z);
  const g = kit.top(wx, wz);

  // Round stone kerb with dressed Nordic granite capstones (matches revolve.js well() exact rule)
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

  // Twin slim canopy posts standing cleanly on the kerb
  const posts = [[wx - 1, wz - 1, 2, 2], [wx + 1, wz + 1, 0, 0]];
  for (const [px, pz, ox, oz] of posts) {
    for (let y = g + 2; y <= g + 3; y++) {
      if (pass.get(px, y, pz) !== TIMBER) continue;
      draft.paint(px, y, pz, (ix, iy, iz) => (ix >= ox && ix < ox + 2 && iz >= oz && iz < oz + 2 ? undefined : 0));
    }
  }

  // Small pitched slate canopy roof over the well (pitched across z -> roofSkins picks it up!)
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

/** Market stalls, woodpile sheds & village street lantern posts. */
function shapeSquareProps(pass, kit) {
  // Slim timber posts & sloped striped awnings on market stalls
  for (const st of MARKET_STALLS) {
    const g = kit.maxTop(st.x0, st.z0, st.x1, st.z1);
    member(pass, [st.x0, g + 1, st.z0, st.x1, g + 3, st.z1], { materials: TIMBER, thickness: 2 });
    const rise = st.axis === 'x' ? '-z' : '-x';
    for (let z = st.z0; z <= st.z1; z++) {
      for (let x = st.x0; x <= st.x1; x++) {
        const id = pass.get(x, g + 4, z);
        if (id === WHITE_PLASTER || id === DUST_WOOD || id === DUST_PLASTER) {
          pass.put(x, g + 4, z, slopeShape(id, rise));
        }
      }
    }
    // Hanging stall lantern (`cagedLamp`)
    const lx = st.axis === 'x' ? (st.x0 + st.x1) >> 1 : st.x1;
    const lz = st.axis === 'x' ? st.z1 : (st.z0 + st.z1) >> 1;
    cagedLamp(pass, lx, g + 3, lz, { mount: 'ceiling', cage: METAL });
  }

  // Woodpile shed posts & sloped plank shelter roofs
  for (const sh of WOODPILE_SHEDS) {
    const g = kit.maxTop(sh.x0, sh.z0, sh.x1, sh.z1);
    member(pass, [sh.x0, g + 1, sh.z0, sh.x1, g + 2, sh.z1], { materials: TIMBER, thickness: 2 });
    const slope = slopeShape(PLANK, '-z');
    for (let z = sh.z0; z <= sh.z1; z++) {
      for (let x = sh.x0; x <= sh.x1; x++) {
        if (pass.get(x, g + 3, z) === PLANK) pass.put(x, g + 3, z, slope);
      }
    }
  }

  // Village street lantern posts: slim 0.5 m timber pole + sculpted post lantern globe
  for (const f of kit.features) {
    if (f.kind !== 'lantern-post') continue;
    if (f.x < BOX.x0 || f.x > BOX.x1 || f.z < BOX.z0 || f.z > BOX.z1) continue;
    member(pass, [f.x, f.y - 3, f.z, f.x, f.y - 1, f.z], { materials: TIMBER, thickness: 2 });
    cagedLamp(pass, f.x, f.y, f.z, { mount: 'post', cage: METAL });
  }
}

/** Coping on terraced cobble retaining walls, thin Nordic timber fences & rounded sandbag courses. */
function shapeVillageCover(pass, kit) {
  const inside = ([x, z]) => x >= BOX.x0 && x <= BOX.x1 && z >= BOX.z0 && z <= BOX.z1;
  for (const f of kit.features) {
    if (f.kind !== 'cover') continue;
    if (f.cover === 'stone wall' && Array.isArray(f.points) && f.points.every(inside)) {
      const xs = f.points.map((p) => p[0]);
      const zs = f.points.map((p) => p[1]);
      const x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs));
      const z0 = Math.floor(Math.min(...zs)), z1 = Math.ceil(Math.max(...zs));
      shapeWallCoping(pass, [x0, 30, z0, x1, 52, z1], { materials: COBBLE_WALL, style: 'shoulder' });
    } else if (f.cover === 'fence' && Array.isArray(f.points) && f.points.every(inside)) {
      const xs = f.points.map((p) => p[0]);
      const zs = f.points.map((p) => p[1]);
      const x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs));
      const z0 = Math.floor(Math.min(...zs)), z1 = Math.ceil(Math.max(...zs));
      shapeFence(pass, [x0, 30, z0, x1, 52, z1], { materials: [TIMBER, PLANK], post: 2 });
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
 * Shape pass for Flag B: Solberg Village (`fjord`).
 */
export function shapeSite(pass, kit) {
  const within = (b) => b.minX >= BOX.x0 && b.maxX <= BOX.x1 && b.minZ >= BOX.z0 && b.maxZ <= BOX.z1;
  const buildings = kit.features.filter((f) => f.kind === 'building' && within(f) && !f.open);
  const church = buildings.find((b) => b.church || b.id === CHURCH_SPEC.id);
  const chalets = buildings.filter((b) => b !== church);
  const draft = createDraft(pass);

  // 1. Iconic Multi-Tier Nordic Stave Church (arched windows, roofs, spire twin, cross, chandeliers)
  if (church) shapeStaveChurch(pass, draft, church);

  // 2. Twelve Terraced Chalets, Town Hall Lodge, Inn, Bakery & Smithy Barn
  shapeChalets(pass, draft, chalets);

  // 3. Exterior entrance flights built by `buildEntrances(kit)`
  shapeEntrances(pass, kit, BOX);

  // 4. Dressed Granite Market Square Well (`revolve.well` compatible)
  const wellFeat = kit.features.find((f) => f.kind === 'cover' && f.cover === 'well' && f.x >= BOX.x0 && f.x <= BOX.x1 && f.z >= BOX.z0 && f.z <= BOX.z1);
  if (wellFeat) shapeWell(pass, draft, kit, wellFeat);

  // 5. Market Stalls, Woodpile Sheds & Street Post Lanterns
  shapeSquareProps(pass, kit);

  // 6. Terraced Retaining Walls, Nordic Fences & Sandbag Barricades
  shapeVillageCover(pass, kit);
}
