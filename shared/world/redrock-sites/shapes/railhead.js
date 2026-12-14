// Shaped cells of Sulphur Railhead (flag E; rails stay full):
// docs/voxel-shapes.md, "Authoring". Replace-only art over ../railhead.js.
//
// Shared 1:1 parts lists exported for `public/js/engine/mesh-pieces/sites/redrock-railhead.js`:
//   - `railheadSteel()`: water-tower braced steel trestle, station platform canopy columns,
//     and freight-dock loading hand crane (drawn via `lattice.js` -> Gate G1 clean)
//   - `railheadRevolve()`: elevated circular water tower tank (metal deck, banded yellow/rust
//     hollow stave drum, conical sheet-iron roof, finial -> drawn via `revolve.js`)
//   - `ENGINE_SHED_ROOF`: pitched corrugated engine-shed roof box (drawn via `roofs.js`)
//
// Generator / shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import {
  BRICK, BUS_YELLOW, CONCRETE, CORRUGATED_STEEL, DUST_CRATE, DUST_PLASTER, DUST_SANDSTONE,
  DUST_WOOD, GLASS, METAL, PALE, PLANK, RUST, STONE, TEAL_SIDING, TERRACOTTA_ROOF, TIMBER,
  TRUCK_RED,
} from '../../blocks.js';
import {
  Q, applyLatticeParts, blindWindow, coping, corniceBand, createDraft,
  doorReveal, flight, framedWindow, industrialClerestory, recessWindow, shapeRoof, snap,
  viga, wallQ,
} from '../../conquest-shape-shared.js';
import { RAILHEAD_SITE, WATER_TOWER } from '../railhead.js';

export const ENABLED = true;
/** Where this site writes: an inclusive voxel box. */
export const BOX = Object.freeze({ x0: 466, y0: 1, z0: 521, x1: 588, y1: 79, z1: 594 });

const [STATION, ENGINE_SHED, FREIGHT] = RAILHEAD_SITE.buildings;
const RAIL_Z = RAILHEAD_SITE.rail.z;
const SIDING_Z = RAILHEAD_SITE.rail.siding;
const TOWER_G = 31;
const CRANE_G = 31;
const BOXCAR_XS = Object.freeze([478, 490, 532, 552]);
const BOXCAR_MATS = Object.freeze(new Set([TRUCK_RED, TEAL_SIDING, RUST]));

/** Layout constants shared with `public/js/engine/mesh-pieces/sites/redrock-railhead.js`. */
export const RAILHEAD_LAYOUT = Object.freeze({
  tower: Object.freeze({ x: WATER_TOWER.x, z: WATER_TOWER.z, g: TOWER_G }),
  station: Object.freeze({ ...STATION, floorY: 31, eave: 39 }),
  shed: Object.freeze({ ...ENGINE_SHED, floorY: 31, eave: 39, ridge: 48 }),
  freight: Object.freeze({ ...FREIGHT, floorY: 31, eave: 35 }),
  crane: Object.freeze({ x: 560, z: 540, g: CRANE_G }),
});

/** Engine-shed roof search box for `mesh-pieces/roofs.js` `roofSkins()`. */
export const ENGINE_SHED_ROOF = Object.freeze({
  x0: ENGINE_SHED.minX - 1,
  x1: ENGINE_SHED.maxX + 1,
  z0: ENGINE_SHED.minZ - 1,
  z1: ENGINE_SHED.maxZ + 1,
  y0: 40,
  y1: 49,
});

// -------------------------------------------------- 1:1 lattice & revolve lists

/**
 * Cell-disjoint steelwork parts lists of Sulphur Railhead (pure data, snapped
 * to 0.125 m / 0.25 m). Both the collision twin (`writeParts`) and the smooth
 * render mesh (`drawPartsSteps`) consume these exact lists.
 */
export function railheadSteel(layout = RAILHEAD_LAYOUT) {
  const { tower, station, crane } = layout;
  const fx = Math.floor(tower.x), fz = Math.floor(tower.z), g = tower.g;

  // 1. Water-tower trestle: 4 corner legs, 3 tie-beam rings, and 3 diagonal cross-braces
  //    matching ../railhead.js `waterTower()`. Ladder column at (fx+4, fz+3) stays untouched.
  const trestle = [];
  const leg = { id: [METAL, RUST], mat: METAL, group: 'water-tower' };
  const ring = { id: [RUST, METAL], mat: RUST, group: 'water-tower', tone: 0.94 };
  const brace = { id: [METAL, RUST], mat: METAL, group: 'water-tower', tone: 0.9 };
  for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) {
    trestle.push({
      kind: 'member',
      a: [snap(fx + dx + 0.5), snap(g + 1), snap(fz + dz + 0.5)],
      b: [snap(fx + dx + 0.5), snap(g + 16), snap(fz + dz + 0.5)],
      w: 0.5, h: 0.5, up: [0, 0, 1], ...leg,
    });
  }
  for (const ry of [g + 5, g + 10, g + 15]) {
    const yy = snap(ry + 0.5);
    const w = ry === g + 15 ? 0.5 : 0.25;
    const h = 0.5;
    const x0 = snap(fx - 3 + 0.5), x1 = snap(fx + 3 + 0.5);
    const z0 = snap(fz - 3 + 0.5), z1 = snap(fz + 3 + 0.5);
    trestle.push(
      { kind: 'member', a: [x0, yy, z0], b: [x1, yy, z0], w, h, up: [0, 1, 0], ...ring },
      { kind: 'member', a: [x0, yy, z1], b: [x1, yy, z1], w, h, up: [0, 1, 0], ...ring },
      { kind: 'member', a: [x0, yy, z0], b: [x0, yy, z1], w, h, up: [0, 1, 0], ...ring },
      { kind: 'member', a: [x1, yy, z0], b: [x1, yy, z1], w, h, up: [0, 1, 0], ...ring },
    );
  }
  // Three diagonal braces along ../railhead.js kit.line() runs (slim 0.25 m steel rods)
  const yLo = snap(g + 1.5), yHi = snap(g + 10.5);
  trestle.push(
    { kind: 'brace', a: [snap(fx - 2.5), yLo, snap(fz - 2.5)], b: [snap(fx + 3.5), yHi, snap(fz - 2.5)], w: 0.25, h: 0.25, up: [0, 0, 1], ...brace },
    { kind: 'brace', a: [snap(fx + 3.5), yLo, snap(fz + 3.5)], b: [snap(fx - 2.5), yHi, snap(fz + 3.5)], w: 0.25, h: 0.25, up: [0, 0, 1], ...brace },
    { kind: 'brace', a: [snap(fx - 2.5), yLo, snap(fz + 3.5)], b: [snap(fx - 2.5), yHi, snap(fz - 2.5)], w: 0.25, h: 0.25, up: [1, 0, 0], ...brace },
  );

  // 2. Station east platform canopy columns (4 slim 0.5 m steel posts)
  const canopy = [];
  const postMat = { id: [METAL], mat: METAL, group: 'canopy' };
  for (const px of [station.maxX + 4, station.maxX + 8]) {
    for (const pz of [station.minZ + 1, station.maxZ - 1]) {
      canopy.push({
        kind: 'member',
        a: [snap(px + 0.5), snap(station.floorY + 1), snap(pz + 0.5)],
        b: [snap(px + 0.5), snap(station.floorY + 5), snap(pz + 0.5)],
        w: 0.5, h: 0.5, up: [0, 0, 1], ...postMat,
      });
    }
  }

  // 3. Freight loading dock hand crane (vertical steel mast + cantilevered jib arm)
  const craneParts = [];
  const craneMat = { id: [METAL], mat: METAL, group: 'crane' };
  const cx = snap(crane.x + 0.5), cz = snap(crane.z + 0.5);
  craneParts.push(
    { kind: 'member', a: [cx, snap(crane.g + 2), cz], b: [cx, snap(crane.g + 8), cz], w: 0.5, h: 0.5, up: [0, 0, 1], ...craneMat },
    { kind: 'member', a: [snap(crane.x + 0.75), snap(crane.g + 7.5), cz], b: [snap(crane.x - 4), snap(crane.g + 7.5), cz], w: 0.5, h: 0.5, up: [0, 1, 0], ...craneMat, tone: 0.94 },
  );

  return { trestle, canopy, crane: craneParts };
}

/**
 * Revolved elevated water tower tank parts (pure data, snapped to 0.125 m, `grain: 1`).
 * Stacked rings match ../railhead.js `waterTower()` layers exactly:
 *   y=47     METAL       solid circular floor deck overhanging legs (`r=4.625`)
 *   y=48..49 BUS_YELLOW  hollow stave wall (`r=4.375`, `thickness=0.75`)
 *   y=50     RUST        proud iron hoop band (`r=4.5`, `thickness=0.75`)
 *   y=51..52 BUS_YELLOW  hollow upper stave wall (`r=4.375`, `thickness=0.75`)
 *   y=53..54 RUST        conical sheet-iron roof (`r=3.5 -> 0.5`)
 *   y=55     METAL       tapered lightning finial (`r=0.375 -> 0.125`)
 */
export function railheadRevolve(layout = RAILHEAD_LAYOUT) {
  const { x, z, g } = layout.tower;
  const axis = [snap(x), snap(z)];
  return [
    { kind: 'revolve', axis, y0: snap(g + 16), profile: [[4.375, 0], [4.375, 1]], thickness: 0, grain: 1, id: [METAL], mat: METAL, group: 'water-tank' },
    { kind: 'revolve', axis, y0: snap(g + 17), profile: [[4.5, 0], [4.5, 2]], thickness: 0.5, grain: 1, id: [BUS_YELLOW], mat: BUS_YELLOW, group: 'water-tank' },
    { kind: 'revolve', axis, y0: snap(g + 19), profile: [[4.5, 0], [4.5, 1]], thickness: 0.5, grain: 1, id: [RUST], mat: RUST, tone: 0.94, group: 'water-tank' },
    { kind: 'revolve', axis, y0: snap(g + 20), profile: [[4.5, 0], [4.5, 2]], thickness: 0.5, grain: 1, id: [BUS_YELLOW], mat: BUS_YELLOW, group: 'water-tank' },
    { kind: 'revolve', axis, y0: snap(g + 22), profile: [[3.25, 0], [0.5, 2]], thickness: 0, grain: 1, id: [RUST], mat: RUST, tone: 0.95, group: 'water-tank' },
    { kind: 'revolve', axis, y0: snap(g + 24), profile: [[0.375, 0], [0.125, 1]], thickness: 0, grain: 1, id: [METAL], mat: METAL, group: 'water-tank' },
  ];
}

// -------------------------------------------------- buildings & yard detail

/** Brick station house: recessed framed windows, doors, stairs, cornice, nameboard, clock & canopy. */
function shapeStation(pass, draft, b) {
  const { minX: x0, maxX: x1, minZ: z0, maxZ: z1, floorY: y, eave: top } = b;
  const mx = (x0 + x1) >> 1, mz = (z0 + z1) >> 1;

  // Interior 4-step stairs climbing -x to upper floor (y+4)
  flight(pass, [x1 - 4, y + 1, z1 - 2, x1 - 1, y + 4, z1 - 1], { rise: '-x', materials: PLANK });

  // Framed recessed GLASS windows on north (z0) and east (x1); stone lintels/sills on open south/west windows
  for (const wy of [y + 2, y + 6]) {
    for (let x = x0 + 2; x < x1 - 1; x += 3) {
      framedWindow(pass, draft, { face: '-z', line: z0, u0: x, y0: wy, y1: wy + 1, frame: TIMBER, sill: CONCRETE, lintel: CONCRETE });
      // Open south windows: lintel above & sill below
      if (pass.solid(x, wy + 2, z1)) draft.paint(x, wy + 2, z1, (ix, iy, iz) => (wallQ('+z', ix, iz)[1] === 0 && iy === 0 ? CONCRETE : undefined));
      if (pass.solid(x, wy - 1, z1)) draft.paint(x, wy - 1, z1, (ix, iy, iz) => (wallQ('+z', ix, iz)[1] === 0 && iy === 3 ? CONCRETE : undefined));
    }
    for (let z = z0 + 2; z < z1 - 1; z += 3) {
      framedWindow(pass, draft, { face: '+x', line: x1, u0: z, y0: wy, y1: wy + 1, frame: TIMBER, sill: CONCRETE, lintel: CONCRETE });
      // Open west windows: lintel above & sill below
      if (pass.solid(x0, wy + 2, z)) draft.paint(x0, wy + 2, z, (ix, iy, iz) => (wallQ('-x', ix, iz)[1] === 0 && iy === 0 ? CONCRETE : undefined));
      if (pass.solid(x0, wy - 1, z)) draft.paint(x0, wy - 1, z, (ix, iy, iz) => (wallQ('-x', ix, iz)[1] === 0 && iy === 3 ? CONCRETE : undefined));
    }
  }

  // Dressed stone/concrete door surrounds
  doorReveal(draft, pass, { face: '-z', line: z0, u0: mx - 1, u1: mx, y0: y + 1, y1: y + 3, casing: CONCRETE });
  doorReveal(draft, pass, { face: '-x', line: x0, u0: mz - 1, u1: mz, y0: y + 1, y1: y + 3, casing: CONCRETE });
  doorReveal(draft, pass, { face: '+x', line: x1, u0: mz - 1, u1: mz, y0: y + 1, y1: y + 3, casing: CONCRETE });

  // Concrete cornice band at top+1 (undercut) and shouldered brick parapet coping at top+2
  corniceBand(draft, pass, { face: '-z', line: z0, u0: x0 + 1, u1: x1 - 1, y: top + 1, trim: CONCRETE, undercut: true });
  corniceBand(draft, pass, { face: '+z', line: z1, u0: x0 + 1, u1: x1 - 1, y: top + 1, trim: CONCRETE, undercut: true });
  corniceBand(draft, pass, { face: '-x', line: x0, u0: z0 + 1, u1: z1 - 1, y: top + 1, trim: CONCRETE, undercut: true });
  corniceBand(draft, pass, { face: '+x', line: x1, u0: z0 + 1, u1: z1 - 1, y: top + 1, trim: CONCRETE, undercut: true });
  coping(pass, [x0, top + 2, z0, x1, top + 2, z1], { materials: BRICK, style: 'shoulder' });

  // Slim station nameboard plaque (z0-1, top-1) & circular station clock (z0-1, top-2)
  for (let x = mx - 3; x <= mx + 2; x++) {
    if (pass.get(x, top - 1, z0 - 1) !== PALE) continue;
    draft.add(x, top - 1, z0 - 1, (ix, iy, iz) => {
      if (iz < 2) return 0;
      return iz === 3 ? TIMBER : PALE;
    });
  }
  if (pass.get(mx - 1, top - 2, z0 - 1) === METAL) {
    draft.add(mx - 1, top - 2, z0 - 1, (ix, iy, iz) => {
      if (iz < 2) return 0;
      const corner = (ix === 0 || ix === 3) && (iy === 0 || iy === 3);
      if (corner) return 0;
      if (iz === 2 && ix >= 1 && ix <= 2 && iy >= 1 && iy <= 2) return PALE;
      return METAL;
    });
  }

  // East platform canopy roof slab (y+5, TERRACOTTA_ROOF): slim cantilevered awning
  const cy = y + 5;
  for (let z = z0; z <= z1; z++) {
    for (let x = x1 + 1; x <= x1 + 9; x++) {
      if (pass.get(x, cy, z) !== TERRACOTTA_ROOF) continue;
      draft.paint(x, cy, z, (ix, iy) => (iy < 2 ? 0 : undefined));
    }
  }
}

/** Long corrugated engine shed: pitched roof, ridge ventilators, clerestory windows, track doors. */
function shapeEngineShed(pass, draft, b) {
  const { minX: x0, maxX: x1, minZ: z0, maxZ: z1, floorY: y, eave, ridge } = b;

  // 1. Pitched corrugated steel gable roof (pairs 1:1 with mesh-pieces/roofs.js roofSkins)
  shapeRoof(pass, [x0 - 1, eave + 1, z0 - 1, x1 + 1, ridge + 1, z1 + 1], {
    materials: CORRUGATED_STEEL, eave: 2, ridge: RUST, rafters: RUST, verge: RUST,
  });

  // 2. Industrial clerestory windows on north & south walls
  industrialClerestory(pass, [x0, y + 5, z0, x1, y + 6, z0], { face: '-z', frame: RUST, bars: true });
  industrialClerestory(pass, [x0, y + 5, z1, x1, y + 6, z1], { face: '+z', frame: RUST, bars: true });

  // 3. Heavy rusty-steel frames around both gable track openings & north/south side doors
  doorReveal(draft, pass, { face: '-x', line: x0, u0: SIDING_Z - 3, u1: SIDING_Z + 3, y0: y + 1, y1: y + 6, casing: RUST });
  doorReveal(draft, pass, { face: '+x', line: x1, u0: SIDING_Z - 3, u1: SIDING_Z + 3, y0: y + 1, y1: y + 6, casing: RUST });
  doorReveal(draft, pass, { face: '-z', line: z0, u0: x0 + 7, u1: x0 + 8, y0: y + 1, y1: y + 3, casing: RUST });
  doorReveal(draft, pass, { face: '+z', line: z1, u0: x0 + 7, u1: x0 + 8, y0: y + 1, y1: y + 3, casing: RUST });

  // 4. Gable loft blind windows in both upper corrugated gable triangles
  for (const [face, line] of [['-x', x0], ['+x', x1]]) {
    blindWindow(draft, pass, { face, line, u0: SIDING_Z - 1, u1: SIDING_Z + 1, y0: eave + 3, y1: eave + 4, frame: RUST });
  }

  // 5. Four louvered iron ridge smoke vents along the shed crest (y = ridge+1..ridge+2, z = mz..mz+1)
  const mz = (z0 + z1) >> 1;
  for (let vx = x0 + 2; vx < x1; vx += 5) {
    for (let dx = 0; dx <= 1; dx++) {
      const x = vx + dx;
      // Flush ridge slope on the corrugated cell directly under each vent's north overhang
      if (pass.get(x, ridge, mz) === CORRUGATED_STEEL) {
        draft.paint(x, ridge, mz, (ix, iy, iz) => (iz === 0 && iy >= 2 ? 0 : undefined));
      }
      if (pass.get(x, ridge + 1, mz) === RUST) {
        draft.add(x, ridge + 1, mz, (ix, iy, iz) => (iz === 0 ? 0 : (iy === 1 || iy === 3) ? METAL : RUST));
      }
      if (pass.get(x, ridge + 1, mz + 1) === RUST) {
        draft.add(x, ridge + 1, mz + 1, (ix, iy, iz) => (iz > 1 || (iz === 1 && iy === 0) ? 0 : (iy === 1 || iy === 3) ? METAL : RUST));
      }
      if (pass.get(x, ridge + 2, mz) === RUST) {
        draft.add(x, ridge + 2, mz, (ix, iy, iz) => (iy >= 2 || iz === 0 ? 0 : iy === 1 ? RUST : METAL));
      }
      if (pass.get(x, ridge + 2, mz + 1) === RUST) {
        draft.add(x, ridge + 2, mz + 1, (ix, iy, iz) => (iy >= 2 || iz > 2 ? 0 : iy === 1 ? RUST : iz > 1 ? 0 : METAL));
      }
    }
  }
}

/** Adobe freight office: recessed timber windows, slim vigas, door casings, worn parapet coping. */
function shapeAdobeOffice(pass, draft, b) {
  const { minX: x0, maxX: x1, minZ: z0, maxZ: z1, floorY: y, eave } = b;
  const mx = (x0 + x1) >> 1, mz = (z0 + z1) >> 1;

  recessWindow(pass, [x0, y + 2, z0, x1, y + 2, z1], { frame: TIMBER });
  doorReveal(draft, pass, { face: '-x', line: x0, u0: mz - 1, u1: mz, y0: y + 1, y1: y + 3, casing: TIMBER, slim: true });
  doorReveal(draft, pass, { face: '+z', line: z1, u0: mx - 1, u1: mx, y0: y + 1, y1: y + 3, casing: TIMBER, slim: true });
  viga(pass, [x0, eave, z0 - 1, x1, eave, z1 + 1], { materials: DUST_WOOD, length: 3 });
  coping(pass, [x0, eave + 2, z0, x1, eave + 2, z1], { materials: DUST_PLASTER, style: 'shoulder' });
}

/** Four rail boxcars along the south main line: bogie wheel clearance & curved catwalk roof. */
function shapeBoxcars(pass, draft, kit) {
  for (const cx of BOXCAR_XS) {
    const g = kit.top(cx, RAIL_Z) + 1;
    const x0 = cx - 4, x1 = cx + 4, z0 = RAIL_Z - 1, z1 = RAIL_Z + 1;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const isWheel = Math.abs(dx) === 3 || Math.abs(dx) === 2;
      for (const z of [z0, z1]) {
        const idLo = pass.get(x, g + 1, z);
        if (BOXCAR_MATS.has(idLo)) {
          const face = z === z0 ? '-z' : '+z';
          draft.paint(x, g + 1, z, (ix, iy, iz) => {
            const [, d] = wallQ(face, ix, iz);
            if (iy !== 0) return undefined;
            if (!isWheel) return d <= 1 ? 0 : undefined;
            return d === 0 ? ((ix === 1 || ix === 2) ? METAL : 0) : undefined;
          });
        }
      }
      // Curved chamfered steel roof (g+4) with central timber catwalk
      for (let z = z0; z <= z1; z++) {
        if (pass.get(x, g + 4, z) !== METAL) continue;
        draft.paint(x, g + 4, z, (ix, iy, iz) => {
          if (iy === 3) {
            if ((z === z0 && iz <= 1) || (z === z1 && iz >= 2)) return 0;
            if (z === RAIL_Z && (iz === 1 || iz === 2)) return TIMBER;
          }
          if (iy === 2 && ((z === z0 && iz === 0) || (z === z1 && iz === 3))) return 0;
          return undefined;
        });
      }
    }
  }
}

/** Loading crane concrete pad bevel, crate stacks & east stone stock wall coping. */
function shapeYard(pass, draft, kit) {
  // Crane concrete plinth (558..562, y=32, 538..542)
  const cy = CRANE_G + 1;
  coping(pass, [558, cy, 538, 562, cy, 542], { materials: CONCRETE, style: 'shoulder' });

  // Crate stack by freight office (540..541, 540..541, 2 high): framed crate inset panels
  const cg = kit.top(540, 540);
  for (let y = cg + 1; y <= cg + 2; y++) {
    for (let z = 540; z <= 541; z++) {
      for (let x = 540; x <= 541; x++) {
        if (pass.get(x, y, z) !== DUST_CRATE) continue;
        draft.paint(x, y, z, (ix, iy, iz) => {
          const midY = iy === 1 || iy === 2;
          if (midY && (ix === 0 || ix === 3) && (iz === 1 || iz === 2)) return TIMBER;
          if (midY && (iz === 0 || iz === 3) && (ix === 1 || ix === 2)) return TIMBER;
          return undefined;
        });
      }
    }
  }

  // Timber stack (512..514, 528, 1 high): plank stack grooves
  const tg = kit.top(512, 528);
  for (let x = 512; x <= 514; x++) {
    if (pass.get(x, tg + 1, 528) !== TIMBER) continue;
    draft.paint(x, tg + 1, 528, (ix, iy, iz) => {
      if (iy === 3 && (iz === 0 || iz === 3)) return 0;
      if (iy === 1 && (iz === 0 || iz === 3)) return PLANK;
      return undefined;
    });
  }

  // East stone stock wall coping
  coping(pass, [564, 31, 548, 564, 36, 590], { materials: STONE });
}

export function shapeSite(pass, kit) {
  const building = (id) => kit.features.find((f) => f.kind === 'building' && f.id === id);
  const station = building('sulphur-station');
  const shed = building('sulphur-engine-shed');
  const freight = building('sulphur-freight-office');

  const draft = createDraft(pass);
  if (station) shapeStation(pass, draft, station);
  if (shed) shapeEngineShed(pass, draft, shed);
  if (freight) shapeAdobeOffice(pass, draft, freight);
  shapeBoxcars(pass, draft, kit);
  shapeYard(pass, draft, kit);
  draft.commit();

  // 1:1 lattice steelwork & revolved elevated water tower tank twins
  const steel = railheadSteel();
  applyLatticeParts(pass, [...steel.trestle, ...steel.canopy, ...steel.crane]);
  applyLatticeParts(pass, railheadRevolve());
}
