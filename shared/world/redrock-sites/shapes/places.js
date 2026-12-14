// Shaped cells of Coyote Well, Juniper Trading Post, Arch Rock & Signal Butte:
// docs/voxel-shapes.md, "Authoring". Replace-only art over ../locations.js.
//
// Shared 1:1 parts lists exported for `public/js/engine/mesh-pieces/sites/redrock-places.js`:
//   - `placesRevolve()`: all 6 cylindrical desert depot fuel tanks (3 at Coyote Well +
//     3 at Juniper Trading Post) revolved smoothly with stepped top caps (`revolve.js`);
//   - `placesSteel()`: Coyote Well wooden windmill tower + 12-spoke wheel, Juniper Post
//     roadside sign pole, fuel canopy columns, porch & shed posts, and Signal Butte's
//     28 m steel radio relay lattice mast (`lattice.js` -> Gate G1 clean).
//
// Generator / shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  ACCENT, ASPHALT, BARRICADE, CONCRETE, CORRUGATED_STEEL, DUST_CRATE, DUST_PLASTER,
  DUST_WOOD, METAL, PALE, PLANK, RUST, STONE, TEAL_SIDING, TIMBER, TRUCK_RED,
} from '../../blocks.js';
import {
  Q, applyLatticeParts, coping, corniceBand, courses, createDraft, doorReveal,
  flight, recessWindow, snap, viga, wallQ,
} from '../../conquest-shape-shared.js';

export const ENABLED = true;
/** Where this site writes: an inclusive voxel box. */
export const BOX = Object.freeze({ x0: 0, y0: 1, z0: 0, x1: 767, y1: 79, z1: 767 });

const SX = 768;
const DEPOT_TANKS_EAST = Object.freeze([
  Object.freeze({ x: 566.5, z: 415.5 }),
  Object.freeze({ x: 577.5, z: 415.5 }),
  Object.freeze({ x: 572.0, z: 423.5 }),
]);
const DEPOT_TANKS_WEST = Object.freeze(DEPOT_TANKS_EAST.map((t) => Object.freeze({ x: SX - t.x, z: t.z })));
const ALL_TANKS = Object.freeze([...DEPOT_TANKS_WEST, ...DEPOT_TANKS_EAST]);

/** Fixed layout constants read from ../locations.js (shared with mesh-pieces/sites/redrock-places.js). */
export const PLACES_LAYOUT = Object.freeze({
  tanks: ALL_TANKS,
  wellPump: Object.freeze({ cx: 200, cz: 404, g: 30 }),
  postCanopy: Object.freeze({ minX: 557, minZ: 400, maxX: 563, maxZ: 406, cy: 30 }),
  postSign: Object.freeze({ cx: 571, cz: 404, g: 30 }),
  postStore: Object.freeze({ minX: 541, minZ: 398, maxX: 555, maxZ: 408, floorY: 30, eave: 38 }),
  postShed: Object.freeze({ minX: 538, minZ: 416, maxX: 546, maxZ: 424, floorY: 30 }),
  butteMast: Object.freeze({ cx: 428, cz: 470, y0: 36, height: 28 }),
});

// -------------------------------------------------- 1:1 revolve & lattice lists

/** Six upright cylindrical desert depot fuel tanks (3 at Coyote Well, 3 at Juniper Post). */
export function placesRevolve(layout = PLACES_LAYOUT) {
  const profile = [[3.75, 0], [3.75, 6], [2.75, 6], [2.75, 7], [0, 7]];
  return layout.tanks.map((t) => ({
    kind: 'revolve',
    axis: [snap(t.x), snap(t.z)],
    y0: 32,
    profile,
    thickness: 0,
    grain: 1,
    id: [PALE],
    mat: PALE,
    group: 'depot-tanks',
  }));
}

/**
 * Cell-disjoint tower, windmill, canopy, sign & relay mast steel/timber lists.
 * Shared 1:1 with `public/js/engine/mesh-pieces/sites/redrock-places.js`.
 */
export function placesSteel(layout = PLACES_LAYOUT) {
  // 1. Coyote Well timber windmill tower (two stepped tiers + 3 ring braces) + 12-spoke turbine wheel
  const windmill = [];
  {
    const { cx, cz, g } = layout.wellPump;
    const leg = { id: [DUST_WOOD, TIMBER, METAL], mat: DUST_WOOD, group: 'well-windmill' };
    const ring = { id: [TIMBER, DUST_WOOD], mat: TIMBER, group: 'well-windmill', tone: 0.94 };
    const metal = { id: [METAL, PALE], mat: METAL, group: 'well-windmill' };
    const wheelMat = { id: [PALE, METAL], mat: PALE, group: 'well-windmill', tone: 0.96 };

    // Lower tier legs (half=2, y=31..39) + ring ties at y=34 and y=38
    for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
      windmill.push({
        kind: 'member',
        a: [snap(cx + dx + 0.5), snap(g + 1), snap(cz + dz + 0.5)],
        b: [snap(cx + dx + 0.5), snap(g + 9), snap(cz + dz + 0.5)],
        w: 0.5, h: 0.5, up: [0, 0, 1], ...leg,
      });
    }
    for (const ry of [g + 4, g + 8]) {
      const yy = snap(ry + 0.5);
      const x0 = snap(cx - 1.5), x1 = snap(cx + 2.5), z0 = snap(cz - 1.5), z1 = snap(cz + 2.5);
      windmill.push(
        { kind: 'member', a: [x0, yy, z0], b: [x1, yy, z0], w: 0.25, h: 0.5, up: [0, 1, 0], ...ring },
        { kind: 'member', a: [x0, yy, z1], b: [x1, yy, z1], w: 0.25, h: 0.5, up: [0, 1, 0], ...ring },
        { kind: 'member', a: [x0, yy, z0], b: [x0, yy, z1], w: 0.25, h: 0.5, up: [0, 1, 0], ...ring },
        { kind: 'member', a: [x1, yy, z0], b: [x1, yy, z1], w: 0.25, h: 0.5, up: [0, 1, 0], ...ring },
      );
    }
    // Upper tier legs (half=1, y=39..46) + ring tie at y=42
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      windmill.push({
        kind: 'member',
        a: [snap(cx + dx + 0.5), snap(g + 9), snap(cz + dz + 0.5)],
        b: [snap(cx + dx + 0.5), snap(g + 16), snap(cz + dz + 0.5)],
        w: 0.5, h: 0.5, up: [0, 0, 1], ...leg,
      });
    }
    {
      const yy = snap(g + 12.5);
      const x0 = snap(cx - 0.5), x1 = snap(cx + 1.5), z0 = snap(cz - 0.5), z1 = snap(cz + 1.5);
      windmill.push(
        { kind: 'member', a: [x0, yy, z0], b: [x1, yy, z0], w: 0.25, h: 0.5, up: [0, 1, 0], ...ring },
        { kind: 'member', a: [x0, yy, z1], b: [x1, yy, z1], w: 0.25, h: 0.5, up: [0, 1, 0], ...ring },
        { kind: 'member', a: [x0, yy, z0], b: [x0, yy, z1], w: 0.25, h: 0.5, up: [0, 1, 0], ...ring },
        { kind: 'member', a: [x1, yy, z0], b: [x1, yy, z1], w: 0.25, h: 0.5, up: [0, 1, 0], ...ring },
      );
    }
    // Head shaft (y=46..48) + 12-blade turbine wheel on east face (x = cx+1 = 201):
    // Unbroken concentric steel rings (R=1.125 & R=2.125) + 12 radiating pale turbine vanes!
    const wcx = snap(cx + 1.5), wcy = snap(g + 17.5), wcz = snap(cz + 0.5);
    windmill.push(
      { kind: 'member', a: [snap(cx + 0.5), snap(g + 16), snap(cz + 0.5)], b: [snap(cx + 0.5), snap(g + 18), snap(cz + 0.5)], w: 0.5, h: 0.5, up: [0, 0, 1], ...metal },
      { kind: 'wheel', c: [wcx, wcy, wcz], axis: 'x', R: 1.125, r: 0.125, spokes: 0, hubR: 0.5, hubL: 0.5, ...metal },
      { kind: 'wheel', c: [wcx, wcy, wcz], axis: 'x', R: 2.125, r: 0.125, spokes: 0, hubR: 0.5, hubL: 0.5, ...metal },
    );
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6;
      const tz = Math.round(Math.cos(a) * 3), ty = Math.round(Math.sin(a) * 3);
      const len = Math.hypot(tz, ty) || 1;
      windmill.push({
        kind: 'member',
        a: [wcx, snap(wcy + (ty / len) * 0.625), snap(wcz + (tz / len) * 0.625)],
        b: [wcx, snap(wcy + ty * 1.08), snap(wcz + tz * 1.08)],
        w: 0.25, h: 0.25, up: [1, 0, 0], ...wheelMat,
      });
    }
  }

  // 2. Juniper Trading Post structural columns: roadside sign pole, fuel canopy columns, porch & shed posts
  const postSteel = [];
  {
    const colMetal = { id: [METAL], mat: METAL, group: 'post-steel' };
    const colWood = { id: [DUST_WOOD], mat: DUST_WOOD, group: 'post-steel' };
    const colTimber = { id: [TIMBER], mat: TIMBER, group: 'post-steel' };

    const { cx, cz, g } = layout.postSign;
    postSteel.push(
      { kind: 'member', a: [snap(cx + 0.5), snap(g + 1), snap(cz + 0.5)], b: [snap(cx + 0.5), snap(g + 13), snap(cz + 0.5)], w: 0.5, h: 0.5, up: [0, 0, 1], ...colMetal },
      { kind: 'member', a: [snap(cx + 0.5), snap(g + 18), snap(cz + 0.5)], b: [snap(cx + 0.5), snap(g + 19), snap(cz + 0.5)], w: 0.25, h: 0.25, up: [0, 0, 1], ...colMetal },
    );
    const c = layout.postCanopy;
    for (const [px, pz] of [[c.minX, c.minZ], [c.maxX, c.minZ], [c.minX, c.maxZ], [c.maxX, c.maxZ]]) {
      postSteel.push({
        kind: 'member',
        a: [snap(px + 0.5), snap(c.cy + 1), snap(pz + 0.5)],
        b: [snap(px + 0.5), snap(c.cy + 6), snap(pz + 0.5)],
        w: 0.5, h: 0.5, up: [0, 0, 1], ...colMetal,
      });
    }
    const s = layout.postStore;
    for (const pz of [s.minZ + 1, s.maxZ - 1]) {
      postSteel.push({
        kind: 'member',
        a: [snap(s.maxX + 3.5), snap(s.floorY + 1), snap(pz + 0.5)],
        b: [snap(s.maxX + 3.5), snap(s.floorY + 5), snap(pz + 0.5)],
        w: 0.5, h: 0.5, up: [0, 0, 1], ...colWood,
      });
    }
    const sh = layout.postShed;
    for (const [px, pz] of [[sh.minX, sh.minZ], [sh.maxX, sh.minZ], [sh.minX, sh.maxZ], [sh.maxX, sh.maxZ]]) {
      postSteel.push({
        kind: 'member',
        a: [snap(px + 0.5), snap(sh.floorY + 1), snap(pz + 0.5)],
        b: [snap(px + 0.5), snap(sh.floorY + 4), snap(pz + 0.5)],
        w: 0.5, h: 0.5, up: [0, 0, 1], ...colTimber,
      });
    }
  }

  // 3. Signal Butte 28 m tall steel radio relay lattice mast (4 slender 0.25 m legs + 7 ring girders)
  const butteMast = [];
  {
    const { cx, cz, y0, height } = layout.butteMast;
    const leg = { id: [METAL], mat: METAL, group: 'butte-mast' };
    const ring = { id: [METAL], mat: METAL, group: 'butte-mast', tone: 0.9 };
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      butteMast.push({
        kind: 'member',
        a: [snap(cx + dx + 0.5), snap(y0), snap(cz + dz + 0.5)],
        b: [snap(cx + dx + 0.5), snap(y0 + height), snap(cz + dz + 0.5)],
        w: 0.25, h: 0.25, up: [0, 0, 1], ...leg,
      });
    }
    for (let y = y0 + 3; y < y0 + height; y += 4) {
      const yy = snap(y + 0.5);
      const x0 = snap(cx - 0.5), x1 = snap(cx + 1.5), z0 = snap(cz - 0.5), z1 = snap(cz + 1.5);
      butteMast.push(
        { kind: 'member', a: [x0, yy, z0], b: [x1, yy, z0], w: 0.25, h: 0.25, up: [0, 1, 0], ...ring },
        { kind: 'member', a: [x0, yy, z1], b: [x1, yy, z1], w: 0.25, h: 0.25, up: [0, 1, 0], ...ring },
        { kind: 'member', a: [x0, yy, z0], b: [x0, yy, z1], w: 0.25, h: 0.25, up: [0, 1, 0], ...ring },
        { kind: 'member', a: [x1, yy, z0], b: [x1, yy, z1], w: 0.25, h: 0.25, up: [0, 1, 0], ...ring },
      );
    }
  }

  return { windmill, postSteel, butteMast };
}

// -------------------------------------------------- buildings, signs & props

function shapeAdobe(pass, draft, b, { doors = [], stairs = false } = {}) {
  const { minX: x0, maxX: x1, minZ: z0, maxZ: z1, floorY: y, eave } = b;
  const mx = (x0 + x1) >> 1, mz = (z0 + z1) >> 1;
  if (stairs) flight(pass, [x0 + 1, y + 1, z1 - 2, x0 + 4, y + 4, z1 - 1], { rise: '+x', materials: PLANK });
  for (let wy = y + 2; wy <= eave; wy += 4) recessWindow(pass, [x0, wy, z0, x1, wy, z1], { frame: TIMBER });
  for (const d of doors) {
    if (d === 'n') doorReveal(draft, pass, { face: '-z', line: z0, u0: mx - 1, u1: mx, y0: y + 1, y1: y + 3, casing: TIMBER, slim: true });
    if (d === 's') doorReveal(draft, pass, { face: '+z', line: z1, u0: mx - 1, u1: mx, y0: y + 1, y1: y + 3, casing: TIMBER, slim: true });
    if (d === 'w') doorReveal(draft, pass, { face: '-x', line: x0, u0: mz - 1, u1: mz, y0: y + 1, y1: y + 3, casing: TIMBER, slim: true });
    if (d === 'e') doorReveal(draft, pass, { face: '+x', line: x1, u0: mz - 1, u1: mz, y0: y + 1, y1: y + 3, casing: TIMBER, slim: true });
  }
  viga(pass, [x0, eave, z0 - 1, x1, eave, z1 + 1], { materials: DUST_WOOD, length: 3 });
  coping(pass, [x0, eave + 2, z0, x1, eave + 2, z1], { materials: DUST_PLASTER, style: 'shoulder' });
}

/** Retro desert fuel dispenser column (2 cells tall, TRUCK_RED) shared across Coyote Well & Juniper Post. */
function shapeFuelPump(pass, draft, x, y0, z) {
  if (pass.get(x, y0, z) === TRUCK_RED) {
    draft.paint(x, y0, z, (ix, iy, iz) => {
      if (ix === 0 || ix === 3 || iz === 0 || iz === 3) return iy === 0 ? METAL : 0;
      return undefined;
    });
  }
  if (pass.get(x, y0 + 1, z) === TRUCK_RED) {
    draft.paint(x, y0 + 1, z, (ix, iy, iz) => {
      if (ix === 0 || ix === 3 || iz === 0 || iz === 3) return 0;
      if (iy === 3 && (ix === 1 || ix === 2) && (iz === 1 || iz === 2)) return METAL;
      if ((iy === 1 || iy === 2) && (ix === 1 || ix === 2) && (iz === 1 || iz === 2)) return iy === 2 ? PALE : undefined;
      return undefined;
    });
  }
}

/** Coyote Well: ranch adobe, windmill tail vane, fuel pumps, wrecked truck & crates. */
function shapeCoyoteWell(pass, draft, kit) {
  const ranch = kit.features.find((f) => f.kind === 'building' && f.id === 'coyote-well-ranch');
  if (ranch) shapeAdobe(pass, draft, ranch, { doors: ['w', 's', 'e'] });

  // Windmill sheet-metal tail vane (ACCENT, x=196..199, y=47..48, z=404)
  for (let y = 47; y <= 48; y++) {
    for (let x = 196; x <= 199; x++) {
      if (pass.get(x, y, 404) !== ACCENT) continue;
      draft.paint(x, y, 404, (ix, iy, iz) => (iz !== 1 && iz !== 2 ? 0 : undefined));
    }
  }

  // Pump island retro dispensers (x=208, y=31..32, z=402 & 404)
  for (const pz of [402, 404]) shapeFuelPump(pass, draft, 208, 31, pz);

  // Wrecked truck (228, 420, alongX=false, x=227..229, z=416..424, g=30 -> y=31..33)
  const wy = 31;
  for (let z = 416; z <= 424; z++) {
    const isWheel = z === 417 || z === 418 || z === 422 || z === 423;
    for (const [face, x] of [['-x', 227], ['+x', 229]]) {
      if (pass.get(x, wy, z) !== RUST) continue;
      draft.paint(x, wy, z, (ix, iy, iz) => {
        const [, d] = wallQ(face, ix, iz);
        if (d > 0 || iy > 1) return undefined;
        if (!isWheel) return iy === 0 ? 0 : undefined;
        return iy === 0 ? ((iz === 1 || iz === 2) ? ASPHALT : 0) : ((iz === 1 || iz === 2) ? ASPHALT : undefined);
      });
    }
  }
  for (const [face, x] of [['-x', 227], ['+x', 229]]) {
    recessWindow(pass, [x, wy + 2, 423, x, wy + 2, 423], { face, frame: RUST });
  }
  coping(pass, [227, wy + 1, 416, 227, wy + 1, 421], { materials: CORRUGATED_STEEL, style: 'shoulder' });
}

/** Juniper Trading Post: 2-storey store, porch, fuel canopy, roadside sign pylon & storage shed. */
function shapeJuniperPost(pass, draft, kit) {
  const store = kit.features.find((f) => f.kind === 'building' && f.id === 'juniper-post-store');
  if (store) shapeAdobe(pass, draft, store, { doors: ['e', 's', 'n'], stairs: true });

  // East porch roof slab (556..558, y=35, 398..408, TIMBER): thin 0.5 m plank awning
  for (let z = 398; z <= 408; z++) {
    for (let x = 556; x <= 558; x++) {
      if (pass.get(x, 35, z) !== TIMBER) continue;
      draft.paint(x, 35, z, (ix, iy) => (iy < 2 ? 0 : undefined));
    }
  }

  // Fuel canopy fascia (556..564, y=36, 399..407, TEAL_SIDING): sleek 0.5 m service station canopy
  for (let z = 399; z <= 407; z++) {
    for (let x = 556; x <= 564; x++) {
      if (pass.get(x, 36, z) !== TEAL_SIDING) continue;
      draft.paint(x, 36, z, (ix, iy) => (iy < 2 ? 0 : undefined));
    }
  }
  // Fuel dispensers under canopy (x=560, y=31..32, z=402 & 404)
  for (const pz of [402, 404]) shapeFuelPump(pass, draft, 560, 31, pz);

  // Tall roadside sign pylon cabinet (x=571, y=43..47, z=401..407): slim double-sided sign board
  for (let y = 43; y <= 47; y++) {
    for (let z = 401; z <= 407; z++) {
      const id = pass.get(571, y, z);
      if (id === PALE) {
        draft.paint(571, y, z, (ix) => (ix === 0 || ix === 3 ? 0 : undefined));
      } else if (id === TRUCK_RED) {
        draft.paint(571, y, z, (ix) => (ix === 0 || ix === 3 ? 0 : undefined));
      }
    }
  }

  // Open corrugated storage shed roof (537..547, y=34, 415..425, CORRUGATED_STEEL): slim sheet roof
  for (let z = 415; z <= 425; z++) {
    for (let x = 537; x <= 547; x++) {
      if (pass.get(x, 34, z) !== CORRUGATED_STEEL) continue;
      draft.paint(x, 34, z, (ix, iy) => (iy < 2 ? 0 : undefined));
    }
  }

  // Crate stack by store (554..555, y=31, 412..413, DUST_CRATE)
  for (let z = 412; z <= 413; z++) {
    for (let x = 554; x <= 555; x++) {
      if (pass.get(x, 31, z) !== DUST_CRATE) continue;
      draft.paint(x, 31, z, (ix, iy, iz) => {
        const midY = iy === 1 || iy === 2;
        if (midY && (ix === 0 || ix === 3) && (iz === 1 || iz === 2)) return TIMBER;
        if (midY && (iz === 0 || iz === 3) && (ix === 1 || ix === 2)) return TIMBER;
        return undefined;
      });
    }
  }
}

/** Signal Butte bunker, sandbags, microwave dishes, beacon & Arch Rock roadside stone cairn. */
function shapeButteAndArch(pass, draft, kit) {
  const bunker = kit.features.find((f) => f.kind === 'building' && f.id === 'signal-butte-bunker');
  if (bunker) {
    const { minX: x0, maxX: x1, minZ: z0, maxZ: z1, floorY: y, eave } = bunker;
    // Recessed armored bunker slits on south wall
    recessWindow(pass, [x0, y + 3, z1, x1, y + 3, z1], { face: '+z', frame: METAL });
    // Doorway surrounds on north & east bunker doors
    doorReveal(draft, pass, { face: '-z', line: z0, u0: x0 + 3, u1: x0 + 4, y0: y + 1, y1: y + 3, casing: METAL });
    doorReveal(draft, pass, { face: '+x', line: x1, u0: z0 + 3, u1: z0 + 4, y0: y + 1, y1: y + 3, casing: METAL });
    // Beveled reinforced concrete roof brow around all 4 top edges (y = eave)
    coping(pass, [x0, eave, z0, x1, eave, z1], { materials: CONCRETE, style: 'shoulder' });
  }

  // Signal Butte stacked desert sandbag barricades (3 emplacements)
  courses(pass, [418, 30, 460, 432, 35, 478], { materials: BARRICADE });

  // Signal Butte mast microwave relay drums (y=57, PALE) & top warning beacon (428, 64, 470, TRUCK_RED)
  const dishes = [
    [430, 57, 470, '+x'], [426, 57, 470, '-x'], [428, 57, 472, '+z'], [428, 57, 468, '-z'],
  ];
  for (const [dx, dy, dz, face] of dishes) {
    if (pass.get(dx, dy, dz) !== PALE) continue;
    draft.add(dx, dy, dz, (ix, iy, iz) => {
      const [u, d] = wallQ(face, ix, iz);
      // Outward circular drum (d=0..1) + slim steel mount strut back toward mast (d=2..3)
      if (d <= 1) {
        if ((u === 0 || u === 3) && (iy === 0 || iy === 3)) return 0;
        return PALE;
      }
      return (u === 1 || u === 2) && (iy === 1 || iy === 2) ? METAL : 0;
    });
  }
  if (pass.get(428, 64, 470) === TRUCK_RED) {
    draft.add(428, 64, 470, (ix, iy, iz) => {
      if (ix < 1 || ix > 2 || iz < 1 || iz > 2 || iy > 2) return 0;
      return iy === 0 ? METAL : TRUCK_RED;
    });
  }

  // Arch Rock canyon trail cairn (342, y=31..33, 464, STONE): tapered stacked desert stones
  const ag = kit.top(342, 464);
  if (pass.get(342, ag + 1, 464) === STONE) {
    draft.paint(342, ag + 1, 464, (ix, iy, iz) => (iy === 3 && (ix === 0 || ix === 3) && (iz === 0 || iz === 3) ? 0 : undefined));
  }
  if (pass.get(342, ag + 2, 464) === STONE) {
    draft.paint(342, ag + 2, 464, (ix, iy, iz) => ((ix === 0 || ix === 3) && (iz === 0 || iz === 3) ? 0 : undefined));
  }
  if (pass.get(342, ag + 3, 464) === STONE) {
    draft.add(342, ag + 3, 464, (ix, iy, iz) => (ix >= 1 && ix <= 2 && iz >= 1 && iz <= 2 && iy <= 1 ? STONE : 0));
  }
}

export function shapeSite(pass, kit) {
  const draft = createDraft(pass);
  shapeCoyoteWell(pass, draft, kit);
  shapeJuniperPost(pass, draft, kit);
  shapeButteAndArch(pass, draft, kit);
  draft.commit();

  // 1:1 smooth revolved depot fuel tanks & structural steel/timber towers
  applyLatticeParts(pass, placesRevolve());
  const steel = placesSteel();
  applyLatticeParts(pass, [...steel.windmill, ...steel.postSteel, ...steel.butteMast]);
}
