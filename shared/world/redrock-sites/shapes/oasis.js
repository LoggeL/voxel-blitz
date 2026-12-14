// Shaped cells of Palmera Oasis (flag A; water untouched):
// docs/voxel-shapes.md, "Authoring". Replace-only art over ../oasis.js.
//
// Shared 1:1 parts lists exported for `public/js/engine/mesh-pieces/sites/redrock-oasis.js`:
//   - `oasisSteel()`: windpump steel lattice tower + 12-spoke turbine wheel,
//     bell-tower wooden cross, radar mast, and market stall timber posts (drawn
//     by `lattice.js` -> Gate G1 clean);
//   - `BELL_ROOF`: pitched pyramidal terracotta bell-tower roof box (`roofs.js`);
//   - `oasisRevolve()`: flared bronze mission bell inside the belfry (`revolve.js`).
//
// Generator / shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  ACCENT, DUST_PLASTER, DUST_SANDSTONE, DUST_WOOD, METAL, PALE, PLANK, RUST,
  TERRACOTTA_ROOF, TIMBER, WHITE_PLASTER,
} from '../../blocks.js';
import {
  Q, applyLatticeParts, brokenTop, coping, corniceBand, createDraft, doorReveal,
  flight, railFence, recessWindow, shapeEntrances, shapeRoof, slopeShape, snap,
  viga, wallQ, weatheredPlaster,
} from '../../conquest-shape-shared.js';
import { OASIS_SITE } from '../oasis.js';

export const ENABLED = true;
/** Where this site writes: an inclusive voxel box. */
export const BOX = Object.freeze({ x0: 176, y0: 1, z0: 194, x1: 286, y1: 79, z1: 290 });

const MISSION = OASIS_SITE.hard;
const HOUSES = OASIS_SITE.buildings.slice(1);
const BELL = Object.freeze({ minX: 262, minZ: 246, maxX: 267, maxZ: 250, floorY: 29 });
const WINDPUMP = Object.freeze({ x: 200.5, z: 262.5, g: 29 });
const STALLS = Object.freeze([
  Object.freeze({ minX: 222, minZ: 218, maxX: 228, maxZ: 222, floorY: 29 }),
  Object.freeze({ minX: 212, minZ: 226, maxX: 218, maxZ: 230, floorY: 29 }),
]);

/** Bell tower terracotta roof search box for `mesh-pieces/roofs.js` `roofSkins()`. */
export const BELL_ROOF = Object.freeze({
  x0: BELL.minX,
  x1: BELL.maxX,
  z0: BELL.minZ,
  z1: BELL.maxZ,
  y0: BELL.floorY + 18,
  y1: BELL.floorY + 19,
});

// -------------------------------------------------- 1:1 lattice & revolve lists

/**
 * Cell-disjoint structural parts lists of Palmera Oasis (pure data, snapped
 * to 0.125 m / 0.25 m). Shared 1:1 with `public/js/engine/mesh-pieces/sites/redrock-oasis.js`.
 */
export function oasisSteel() {
  // 1. Windpump steel tower (two stepped tiers) + hub axle + 12-spoke turbine wheel
  const windpump = [];
  const cx = Math.floor(WINDPUMP.x), cz = Math.floor(WINDPUMP.z), g = WINDPUMP.g;
  const leg = { id: [METAL, PALE], mat: METAL, group: 'windpump' };
  const wheelMat = { id: [PALE, METAL], mat: PALE, group: 'windpump', tone: 0.96 };

  // Lower tier legs (half=2, y = g+1..g+5 -> 30..35)
  for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
    windpump.push({
      kind: 'member',
      a: [snap(cx + dx + 0.5), snap(g + 1), snap(cz + dz + 0.5)],
      b: [snap(cx + dx + 0.5), snap(g + 6), snap(cz + dz + 0.5)],
      w: 0.5, h: 0.5, up: [0, 0, 1], ...leg,
    });
  }
  // Upper tier legs (half=1, y = g+6..g+13 -> 35..43)
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    windpump.push({
      kind: 'member',
      a: [snap(cx + dx + 0.5), snap(g + 6), snap(cz + dz + 0.5)],
      b: [snap(cx + dx + 0.5), snap(g + 14), snap(cz + dz + 0.5)],
      w: 0.5, h: 0.5, up: [0, 0, 1], ...leg,
    });
  }
  // Central head post (y = g+14..g+15 -> 43..45)
  windpump.push({
    kind: 'member',
    a: [snap(cx + 0.5), snap(g + 14), snap(cz + 0.5)],
    b: [snap(cx + 0.5), snap(g + 16), snap(cz + 0.5)],
    w: 0.5, h: 0.5, up: [0, 0, 1], ...leg,
  });
  // Twelve-blade desert windpump wheel on south face (z = cz+1 = 263):
  // Two unbroken concentric steel stabilizer rings (R=1.125 & R=2.125 inside the solid core)
  // plus 12 radiating pale metal turbine vanes matching ../oasis.js exact k*pi/6 rays!
  const wcx = snap(cx + 0.5), wcy = snap(g + 15.5), wcz = snap(cz + 1.5);
  windpump.push(
    { kind: 'wheel', c: [wcx, wcy, wcz], axis: 'z', R: 1.125, r: 0.125, spokes: 0, hubR: 0.5, hubL: 0.5, ...leg },
    { kind: 'wheel', c: [wcx, wcy, wcz], axis: 'z', R: 2.125, r: 0.125, spokes: 0, hubR: 0.5, hubL: 0.5, ...leg },
  );
  for (let k = 0; k < 12; k++) {
    const a = (k * Math.PI) / 6;
    const tx = Math.round(Math.cos(a) * 3), ty = Math.round(Math.sin(a) * 3);
    const len = Math.hypot(tx, ty) || 1;
    windpump.push({
      kind: 'member',
      a: [snap(wcx + (tx / len) * 0.625), snap(wcy + (ty / len) * 0.625), wcz],
      b: [snap(wcx + tx * 1.08), snap(wcy + ty * 1.08), wcz],
      w: 0.25, h: 0.25, up: [0, 0, 1], ...wheelMat,
    });
  }

  // 2. Mission bell-tower cross (DUST_WOOD) & radar mast (METAL, stopping cleanly below protected y=57 beacon)
  const spireWork = [];
  const crossMat = { id: [DUST_WOOD], mat: DUST_WOOD, group: 'bell-iron' };
  const mastMat = { id: [METAL], mat: METAL, group: 'bell-iron' };
  const by = BELL.floorY;
  spireWork.push(
    { kind: 'member', a: [snap(BELL.minX + 2.5), snap(by + 20), snap(BELL.minZ + 2.5)], b: [snap(BELL.minX + 2.5), snap(by + 24), snap(BELL.minZ + 2.5)], w: 0.25, h: 0.25, up: [0, 0, 1], ...crossMat },
    { kind: 'member', a: [snap(BELL.minX + 1.125), snap(by + 22.5), snap(BELL.minZ + 2.5)], b: [snap(BELL.minX + 3.875), snap(by + 22.5), snap(BELL.minZ + 2.5)], w: 0.25, h: 0.25, up: [0, 1, 0], ...crossMat },
    { kind: 'member', a: [snap(BELL.maxX - 0.5), snap(by + 20), snap(BELL.minZ + 1.5)], b: [snap(BELL.maxX - 0.5), snap(by + 28), snap(BELL.minZ + 1.5)], w: 0.25, h: 0.25, up: [0, 0, 1], ...mastMat },
  );

  // 3. Market stall timber corner posts (slim 0.5 m DUST_WOOD posts)
  const stalls = [];
  const postMat = { id: [DUST_WOOD], mat: DUST_WOOD, group: 'stalls' };
  for (const s of STALLS) {
    for (const [px, pz] of [[s.minX, s.minZ], [s.maxX, s.minZ], [s.minX, s.maxZ], [s.maxX, s.maxZ]]) {
      stalls.push({
        kind: 'member',
        a: [snap(px + 0.5), snap(s.floorY + 1), snap(pz + 0.5)],
        b: [snap(px + 0.5), snap(s.floorY + 4), snap(pz + 0.5)],
        w: 0.5, h: 0.5, up: [0, 0, 1], ...postMat,
      });
    }
  }

  return { windpump, spireWork, stalls };
}

/** Revolved flared bronze mission bell hanging inside the belfry (264..265, y=44, 247..248). */
export function oasisRevolve() {
  return [
    {
      kind: 'revolve',
      axis: [snap(BELL.minX + 3.0), snap(BELL.minZ + 2.0)],
      y0: snap(BELL.floorY + 15),
      profile: [[0.875, 0], [0.625, 0.5], [0.5, 1.0]],
      thickness: 0,
      grain: 1,
      id: [RUST],
      mat: RUST,
      tone: 0.92,
      group: 'mission-bell',
    },
  ];
}

// -------------------------------------------------- adobe & mission sculpting

/** Shared desert adobe building finisher (recessed windows, vigas, door casings, coping, stairs). */
function shapeAdobeBuilding(pass, draft, b, { doors = [], plaster = DUST_PLASTER, archDoors = false, stairs = false } = {}) {
  const { minX: x0, maxX: x1, minZ: z0, maxZ: z1, floorY: y, eave } = b;
  const mx = (x0 + x1) >> 1, mz = (z0 + z1) >> 1;

  // Interior stairs on 2-storey adobes (props.js: x0+1..x0+3, z1-2..z1-1 climbing +x)
  if (stairs) {
    flight(pass, [x0 + 1, y + 1, z1 - 2, x0 + 4, y + 4, z1 - 1], { rise: '+x', materials: PLANK });
  }

  // Recessed timber windows on all storeys
  for (let wy = y + 2; wy <= eave; wy += 4) {
    recessWindow(pass, [x0, wy, z0, x1, wy, z1], { frame: TIMBER });
  }

  // Door surrounds
  const doorCasing = archDoors ? DUST_SANDSTONE : TIMBER;
  for (const d of doors) {
    if (d === 'n') doorReveal(draft, pass, { face: '-z', line: z0, u0: mx - 1, u1: mx, y0: y + 1, y1: y + 3, casing: doorCasing, arch: archDoors, slim: !archDoors });
    if (d === 's') doorReveal(draft, pass, { face: '+z', line: z1, u0: mx - 1, u1: mx, y0: y + 1, y1: y + 3, casing: doorCasing, arch: archDoors, slim: !archDoors });
    if (d === 'w') doorReveal(draft, pass, { face: '-x', line: x0, u0: mz - 1, u1: mz, y0: y + 1, y1: y + 3, casing: doorCasing, arch: archDoors, slim: !archDoors });
    if (d === 'e') doorReveal(draft, pass, { face: '+x', line: x1, u0: mz - 1, u1: mz, y0: y + 1, y1: y + 3, casing: doorCasing, arch: archDoors, slim: !archDoors });
  }

  // Slim vigas projecting along north & south walls
  viga(pass, [x0, eave, z0 - 1, x1, eave, z1 + 1], { materials: DUST_WOOD, length: 3 });

  // Shouldered parapet coping
  coping(pass, [x0, eave + 2, z0, x1, eave + 2, z1], { materials: plaster, style: 'shoulder' });
}

/** Mission bell tower: arched belfry openings, terracotta hipped roof, sloped buttresses & radar dish. */
function shapeMissionAndBell(pass, draft, mission) {
  const { minX: x0, maxX: x1, minZ: z0, maxZ: z1, eave } = mission;
  shapeAdobeBuilding(pass, draft, mission, { doors: ['n', 'w', 'e'], plaster: WHITE_PLASTER, archDoors: true, stairs: true });

  // Weathered sandstone patches near Mission base
  weatheredPlaster(draft, pass, { face: '+z', line: z1, u: x0 + 2, y: mission.floorY + 1, underMat: DUST_SANDSTONE, variant: 0 });
  weatheredPlaster(draft, pass, { face: '-x', line: x0, u: z1 - 2, y: mission.floorY + 1, underMat: DUST_SANDSTONE, variant: 1 });

  // Four sandstone buttresses: weathered sloped top cap toward the Mission wall
  for (const z of [z0 + 4, z0 + 10]) {
    if (pass.get(x0 - 1, eave - 2, z) === DUST_SANDSTONE) pass.put(x0 - 1, eave - 2, z, slopeShape(DUST_SANDSTONE, '+x'));
    if (pass.get(x1 + 1, eave - 2, z) === DUST_SANDSTONE) pass.put(x1 + 1, eave - 2, z, slopeShape(DUST_SANDSTONE, '-x'));
  }

  // Bell tower shaft, arched belfry, cornice, terracotta roof & radar dish
  const { minX: bx0, maxX: bx1, minZ: bz0, maxZ: bz1, floorY: by } = BELL;
  doorReveal(draft, pass, { face: '-z', line: bz0, u0: bx0 + 2, u1: bx0 + 3, y0: by + 1, y1: by + 3, casing: DUST_SANDSTONE, arch: true });

  // Arched belfry corner haunches at top of openings (y = by+16 -> 45)
  const archY = by + 16;
  for (const [cx, cz, inX, inZ] of [
    [bx0, bz0, 3, 3], [bx1, bz0, 0, 3], [bx0, bz1, 3, 0], [bx1, bz1, 0, 0],
  ]) {
    if (pass.get(cx, archY, cz) !== WHITE_PLASTER) continue;
    draft.paint(cx, archY, cz, (ix, iy, iz) => {
      if (iy === 0 && (ix === inX || iz === inZ)) return 0;
      return undefined;
    });
  }

  // Belfry cornice molding under the terracotta roof (y = by+17 -> 46)
  const cy = by + 17;
  corniceBand(draft, pass, { face: '-z', line: bz0, u0: bx0, u1: bx1, y: cy, trim: DUST_SANDSTONE, undercut: true });
  corniceBand(draft, pass, { face: '+z', line: bz1, u0: bx0, u1: bx1, y: cy, trim: DUST_SANDSTONE, undercut: true });
  corniceBand(draft, pass, { face: '-x', line: bx0, u0: bz0 + 1, u1: bz1 - 1, y: cy, trim: DUST_SANDSTONE, undercut: true });
  corniceBand(draft, pass, { face: '+x', line: bx1, u0: bz0 + 1, u1: bz1 - 1, y: cy, trim: DUST_SANDSTONE, undercut: true });

  // Hipped pyramidal terracotta bell-tower roof (pairs with mesh-pieces/roofs.js roofSkins)
  shapeRoof(pass, [bx0, by + 18, bz0, bx1, by + 19, bz1], {
    materials: TERRACOTTA_ROOF, eave: 2, ridge: TERRACOTTA_ROOF, rafters: DUST_WOOD, verge: DUST_WOOD,
  });

  // Shallow parabolic radar dish (bx1, y = by+24..26, bz0..bz0+2) & feed horn (leaving protected y=57 beacon alone)
  const dyMid = by + 25, dzMid = bz0 + 1;
  for (let y = by + 24; y <= by + 26; y++) {
    for (let z = bz0; z <= bz0 + 2; z++) {
      if (pass.get(bx1, y, z) !== PALE) continue;
      const dy = y - dyMid, dz = z - dzMid;
      draft.paint(bx1, y, z, (ix, iy, iz) => {
        const r = Math.hypot(dy * Q + iy - 1.5, dz * Q + iz - 1.5);
        if (r > 6.2) return 0;
        return ix === (r > 3.5 ? 1 : 0) ? undefined : 0;
      });
    }
  }
  if (pass.get(bx1, dyMid, dzMid) === METAL) {
    draft.paint(bx1, dyMid, dzMid, (ix, iy, iz) => {
      if (ix === 0) return undefined;
      if (ix < 3) return iy === 1 && iz === 1 ? undefined : 0;
      return iy >= 1 && iy <= 2 && iz >= 1 && iz <= 2 ? undefined : 0;
    });
  }
}

/** Windpump rudder tail vane, market stall awnings, hitching rail & oasis perimeter walls. */
function shapeOasisYard(pass, draft, kit) {
  // Windpump sheet-metal tail vane (ACCENT, x=200, y=44..46, z=258..261): slim central blade
  const wx = Math.floor(WINDPUMP.x), wz = Math.floor(WINDPUMP.z), g = WINDPUMP.g;
  for (let y = g + 15; y <= g + 17; y++) {
    for (let z = wz - 4; z <= wz - 1; z++) {
      if (pass.get(wx, y, z) !== ACCENT) continue;
      const taperTop = y === g + 17 && z >= wz - 2;
      draft.paint(wx, y, z, (ix, iy, iz) => {
        if (ix !== 1 && ix !== 2) return 0;
        if (taperTop && iy >= 2) return 0;
        return undefined;
      });
    }
  }

  // Market stalls: thin fabric awning roofs (y=33, ACCENT)
  for (const s of STALLS) {
    const ry = s.floorY + 4;
    for (let z = s.minZ - 1; z <= s.maxZ + 1; z++) {
      for (let x = s.minX - 1; x <= s.maxX + 1; x++) {
        if (pass.get(x, ry, z) !== ACCENT) continue;
        draft.paint(x, ry, z, (ix, iy) => (iy < 2 ? 0 : undefined));
      }
    }
  }

  // Hitching rail by the mission (262..268, y=30, z=270): open timber rail & posts
  const hy = kit.top(262, 270) + 1;
  railFence(pass, [262, hy, 270, 268, hy, 270], { materials: TIMBER, style: 'fence', post: 2 });

  // Oasis adobe & sandstone perimeter walls: ragged coping + ruined breaks on select ends
  coping(pass, [180, 29, 286, 206, 33, 286], { materials: DUST_PLASTER });
  brokenTop(pass, [207, 29, 286, 214, 33, 286], { materials: DUST_PLASTER });
  coping(pass, [268, 29, 248, 282, 33, 276], { materials: DUST_PLASTER });
  brokenTop(pass, [268, 29, 277, 282, 33, 284], { materials: DUST_PLASTER });
  coping(pass, [188, 29, 198, 222, 33, 206], { materials: DUST_SANDSTONE });
}

export function shapeSite(pass, kit) {
  const building = (id) => kit.features.find((f) => f.kind === 'building' && f.id === id);
  const mission = building('palmera-mission');

  // Entrance flights into Mission & house-3
  shapeEntrances(pass, kit, BOX);

  const draft = createDraft(pass);
  if (mission) shapeMissionAndBell(pass, draft, mission);

  HOUSES.forEach((h, n) => {
    const rec = building(`palmera-house-${n + 1}`);
    if (!rec) return;
    shapeAdobeBuilding(pass, draft, rec, {
      doors: n % 2 ? ['s', 'w'] : ['n', 'e'],
      plaster: DUST_PLASTER,
      stairs: n === 1,
    });
  });

  shapeOasisYard(pass, draft, kit);
  draft.commit();

  // 1:1 lattice & revolve twins (windpump tower + 12-spoke wheel, bell cross/mast, stall posts, bronze bell)
  const steel = oasisSteel();
  applyLatticeParts(pass, [...steel.windpump, ...steel.spireWork, ...steel.stalls]);
  applyLatticeParts(pass, oasisRevolve());
}
