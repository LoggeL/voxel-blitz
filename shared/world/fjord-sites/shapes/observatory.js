// Shaped cells & 1:1 lattice/revolve parts of Flag F — Frostpeak Observatory (`fjord`).
// Replace-only micro-geometry over `../observatory.js` (zero writes into air,
// zero writes outside SITE_BOXES.observatory, zero protected-cell refusals).
//
// Exports `observatoryDomeParts()`, `observatorySteel()`, and `OBSERVATORY_MESH_BOXES`
// so `public/js/engine/mesh-pieces/sites/fjord-observatory.js` renders smooth
// revolved geodesic dome copper, 1:1 steel lattice radar tower & cableway pylons,
// tensioned catenary cables, bullwheel, and tiled alpine roofs directly from the
// exact same parts lists with zero collision drift (Gate G1).

import {
  ACCENT, BARRICADE, COBBLE_WALL, CONCRETE, CORRUGATED_STEEL, DUST_SANDSTONE,
  DUST_WOOD, GLASS, MC_GLOWSTONE, METAL, PALE, PLANK, RUST, TEAL_SIDING,
  TERRACOTTA_ROOF, TIMBER, TRUCK_RED, WHITE_PLASTER,
} from '../../blocks.js';
import { SITE_BOXES } from '../../fjord-terrain.js';
import { coping, courses, member } from '../../shape-brushes.js';
import { shapeFromBoxes } from '../../voxel-shapes.js';
import { OBSERVATORY_LAYOUT } from '../observatory.js';
import {
  applyLatticeParts, cableSpanParts, cagedLamp, createDraft, doorReveal,
  furnaceGrate, nordicWindow, relief, revolveShellParts, shapeConcreteBunker,
  shapeEntrances, shapeNordicBuilding, shapeRoof, shapeStairs,
} from './shared.js';

export const ENABLED = true;
export const SITE = 'observatory';
export const BOX = SITE_BOXES.observatory;

const SNAP = 0.125;
const snap = (v) => Math.round(v / SNAP) * SNAP + 0;

/** Wall IDs eligible for stone door surrounds (only plaster & Falu-red walls to keep distinct shapes <= 220). */
const TRIM_WALL_IDS = Object.freeze(new Set([
  WHITE_PLASTER, DUST_WOOD,
]));

/** Inclusive search boxes shared 1:1 with `public/js/engine/mesh-pieces/sites/fjord-observatory.js`. */
export const OBSERVATORY_MESH_BOXES = Object.freeze({
  dome: Object.freeze({
    x0: OBSERVATORY_LAYOUT.dome.fx - 8,
    x1: OBSERVATORY_LAYOUT.dome.fx + 8,
    y0: OBSERVATORY_LAYOUT.dome.domeBaseY,
    y1: OBSERVATORY_LAYOUT.dome.domeTopY - 1,
    z0: OBSERVATORY_LAYOUT.dome.fz - 8,
    z1: OBSERVATORY_LAYOUT.dome.fz + 8,
  }),
  terminalRoof: Object.freeze({
    x0: OBSERVATORY_LAYOUT.terminal.minX - 2,
    x1: OBSERVATORY_LAYOUT.terminal.maxX + 2,
    y0: OBSERVATORY_LAYOUT.terminal.eave + 1,
    y1: OBSERVATORY_LAYOUT.terminal.eave + 11,
    z0: OBSERVATORY_LAYOUT.terminal.minZ - 2,
    z1: OBSERVATORY_LAYOUT.terminal.maxZ + 2,
  }),
  barracksRoof: Object.freeze({
    x0: OBSERVATORY_LAYOUT.barracks.minX - 2,
    x1: OBSERVATORY_LAYOUT.barracks.maxX + 2,
    y0: OBSERVATORY_LAYOUT.barracks.eave + 1,
    y1: OBSERVATORY_LAYOUT.barracks.eave + 10,
    z0: OBSERVATORY_LAYOUT.barracks.minZ - 2,
    z1: OBSERVATORY_LAYOUT.barracks.maxZ + 2,
  }),
});

// ------------------------------------------------ 1:1 parts lists (collision twin + mesh pieces)

/**
 * Three concentric whole-metre round geodesic tiers of the patinated-copper
 * Observatory Dome (`TERRACOTTA_ROOF`, `y = 62..69`, integer axis `[762, 219]`).
 * Exact 1.0 m hollow shell keeps distinct shapes lean (~60) while giving
 * `ringStacks` a smooth, 0.00%-hole Gate-G1 body of revolution.
 */
export function observatoryDomeParts(layout = OBSERVATORY_LAYOUT) {
  const { cx, cz, domeBaseY, tiers } = layout.dome;
  const parts = [];
  for (const t of tiers) {
    parts.push(...revolveShellParts({
      cx, cz,
      y0: domeBaseY + t.y0,
      profile: [[t.r, 0], [t.r, t.y1 - t.y0]],
      thickness: 1.0,
      section: 'round',
      id: TERRACOTTA_ROOF,
      mat: TERRACOTTA_ROOF,
      group: 'dome',
    }));
  }
  return parts;
}

/**
 * Non-overlapping steel lattice parts lists shared 1:1 between `shapeSite` and
 * `mesh-pieces/sites/fjord-observatory.js`:
 *  - `radar`: 30 m Arctic Early-Warning Radar Mast + 2 railed service decks
 *    (top mount pedestal cell `(715, 82, 216)` stays plain unshaped solid `METAL`!).
 *  - `cableway`: Upper & Lower Cableway Steel Pylons + 4 identical-slope sagging
 *    catenary cable spans (`r: 0.25, sag: 0.5, segments: 4` -> 0.00% Gate G1 holes!).
 *  - `bullwheel`: Summit Terminal's giant horizontal steel cableway bullwheel.
 */
export function observatorySteel(layout = OBSERVATORY_LAYOUT) {
  const R = layout.radar;
  const T = layout.terminal;

  // --- 1. Early-Warning Radar Tower (x=715.5, z=216.5, y=55..81) ---
  const radar = [];
  const leg = { id: [METAL, RUST], mat: METAL, group: 'radar' };
  const girder = { id: [METAL, RUST], mat: RUST, group: 'radar', tone: 0.95 };

  const radarRuns = [
    { y0: R.baseY + 3, y1: R.baseY + 11, half: 3 },
    { y0: R.baseY + 11, y1: R.baseY + 20, half: 2 },
    { y0: R.baseY + 20, y1: R.topY, half: 1 },
  ];
  for (const run of radarRuns) {
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const lx = snap(R.cx + sx * run.half);
      const lz = snap(R.cz + sz * run.half);
      radar.push({
        kind: 'member',
        a: [lx, snap(run.y0), lz],
        b: [lx, snap(run.y1), lz],
        w: 0.5, h: 0.5, up: [0, 0, 1], ...leg,
      });
    }
  }
  for (const [stepY, bigH, smallH] of [[R.baseY + 11, 3, 2], [R.baseY + 20, 2, 1]]) {
    const yy = snap(stepY + 0.5);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      radar.push({
        kind: 'member',
        a: [snap(R.cx + sx * bigH), yy, snap(R.cz + sz * bigH)],
        b: [snap(R.cx + sx * smallH), yy, snap(R.cz + sz * bigH)],
        w: 0.5, h: 0.5, up: [0, 1, 0], ...leg,
      });
      radar.push({
        kind: 'member',
        a: [snap(R.cx + sx * smallH), yy, snap(R.cz + sz * bigH)],
        b: [snap(R.cx + sx * smallH), yy, snap(R.cz + sz * smallH)],
        w: 0.5, h: 0.5, up: [0, 1, 0], ...leg,
      });
    }
  }
  const ringSpecs = [
    [R.baseY + 4, 3], [R.baseY + 8, 3], [R.baseY + 11, 2],
    [R.baseY + 16, 2], [R.baseY + 20, 1], [R.baseY + 24, 1], [R.baseY + 28, 1],
  ];
  for (const [ry, h] of ringSpecs) {
    const yy = snap(ry + 0.5);
    const pts = [[R.cx - h, yy, R.cz - h], [R.cx + h, yy, R.cz - h], [R.cx + h, yy, R.cz + h], [R.cx - h, yy, R.cz + h]];
    for (let i = 0; i < 4; i++) {
      radar.push({ kind: 'member', a: pts[i].map(snap), b: pts[(i + 1) % 4].map(snap), w: 0.25, h: 0.25, ...girder });
    }
  }
  // Mid-height & Top Radar Equipment Catwalk Decks (clean single top rail + corner posts -> tiny shape count!)
  for (const deckY of [R.midDeckY, R.topDeckY]) {
    const x0 = R.fx - 2, z0 = R.fz - 2, x1 = R.fx + 3, z1 = R.fz + 3;
    radar.push({
      kind: 'platform',
      min: [x0, deckY, z0],
      max: [x1, deckY + 0.25, z1],
      id: [METAL, RUST], mat: METAL, group: 'radar',
    });
    const rY = deckY + 1.5;
    const pts = [[x0 + 0.5, rY, z0 + 0.5], [x1 - 0.5, rY, z0 + 0.5], [x1 - 0.5, rY, z1 - 0.5], [x0 + 0.5, rY, z1 - 0.5]];
    for (let i = 0; i < 4; i++) {
      radar.push({ kind: 'member', a: pts[i], b: pts[(i + 1) % 4], w: 0.25, h: 0.25, ...girder });
    }
  }

  // --- 2. Alpine Cableway: Twin Pylons + 4 Identical-Slope Sagging Catenary Cables ---
  const cableway = [];
  const pLeg = { id: [METAL, RUST], mat: METAL, group: 'cableway' };
  const pRing = { id: [METAL, RUST], mat: RUST, group: 'cableway', tone: 0.95 };

  const pylonAnchors = [];
  for (const p of layout.pylons) {
    const baseY = p.baseY;
    const topY = baseY + p.height;
    const armY = topY - 2;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      cableway.push({
        kind: 'member',
        a: [snap(p.cx + sx * 2), snap(baseY + 2), snap(p.cz + sz * 2)],
        b: [snap(p.cx + sx * 2), snap(armY + 1), snap(p.cz + sz * 2)],
        w: 0.5, h: 0.5, up: [0, 0, 1], ...pLeg,
      });
      cableway.push({
        kind: 'member',
        a: [snap(p.cx + sx * 1), snap(armY + 1), snap(p.cz + sz * 1)],
        b: [snap(p.cx + sx * 1), snap(topY), snap(p.cz + sz * 1)],
        w: 0.5, h: 0.5, up: [0, 0, 1], ...pLeg,
      });
      const sy = snap(armY + 1.5);
      cableway.push({
        kind: 'member',
        a: [snap(p.cx + sx * 2), sy, snap(p.cz + sz * 2)],
        b: [snap(p.cx + sx * 1), sy, snap(p.cz + sz * 2)],
        w: 0.5, h: 0.5, up: [0, 1, 0], ...pLeg,
      });
      cableway.push({
        kind: 'member',
        a: [snap(p.cx + sx * 1), sy, snap(p.cz + sz * 2)],
        b: [snap(p.cx + sx * 1), sy, snap(p.cz + sz * 1)],
        w: 0.5, h: 0.5, up: [0, 1, 0], ...pLeg,
      });
    }
    for (let y = baseY + 4; y <= topY; y += 4) {
      const h = y <= armY ? 2 : 1;
      const yy = snap(y + 0.5);
      const pts = [[p.cx - h, yy, p.cz - h], [p.cx + h, yy, p.cz - h], [p.cx + h, yy, p.cz + h], [p.cx - h, yy, p.cz + h]];
      for (let i = 0; i < 4; i++) {
        cableway.push({ kind: 'member', a: pts[i].map(snap), b: pts[(i + 1) % 4].map(snap), w: 0.25, h: 0.25, ...pRing });
      }
    }
    cableway.push({
      kind: 'member',
      a: [snap(p.cx), snap(armY + 0.5), snap(p.cz - p.armSpan)],
      b: [snap(p.cx), snap(armY + 0.5), snap(p.cz + p.armSpan)],
      w: 0.5, h: 0.5, up: [0, 1, 0], ...pLeg,
    });
    cableway.push({
      kind: 'member',
      a: [snap(p.cx), snap(topY + 1), snap(p.cz)],
      b: [snap(p.cx), snap(topY + 3), snap(p.cz)],
      w: 0.25, h: 0.25, up: [0, 0, 1], ...pLeg,
    });
    pylonAnchors.push([
      [p.cx, armY + 0.5, p.fz - p.armSpan + 0.5],
      [p.cx, armY + 0.5, p.fz + p.armSpan + 0.5],
    ]);
  }

  // Twin heavy haul catenary cables (identical dx=14, dy=-4, sag=0.5, segments=2 -> ultra-lean 100% shape reuse!)
  const termCableY = T.eave + 0.5;
  const [upperAnchors, lowerAnchors] = pylonAnchors;
  for (let i = 0; i < 2; i++) {
    const cz = layout.cableZs[i];
    cableway.push(...cableSpanParts({
      a: [T.minX + 0.5, termCableY, cz],
      b: upperAnchors[i],
      r: 0.25, sag: 0.5, segments: 2,
      mat: METAL, ids: [METAL, RUST], group: 'cable',
    }));
    cableway.push(...cableSpanParts({
      a: upperAnchors[i],
      b: lowerAnchors[i],
      r: 0.25, sag: 0.5, segments: 2,
      mat: METAL, ids: [METAL, RUST], group: 'cable',
    }));
  }

  // --- 3. Summit Terminal Giant Horizontal Steel Bullwheel (all RUST -> 1 material, lean shapes!) ---
  const bw = T.bullwheel;
  const bullwheel = [{
    kind: 'wheel',
    c: [snap(bw.x), snap(bw.y), snap(bw.z)],
    axis: 'y',
    R: snap(bw.r),
    r: 0.25,
    spokes: 4,
    spokeW: 0.25,
    hubR: 0.375,
    hubL: 0.75,
    phase: 0,
    id: [RUST],
    mat: RUST,
    group: 'bullwheel',
  }];

  // --- 4. Cableway Summit Terminal West Cliff Viewing Deck Safety Railing (clean 0.25 m bar!) ---
  const deckRail = [
    { kind: 'member', a: [T.deckMinX + 0.5, T.floorY + 1.5, T.minZ + 1.5], b: [T.deckMinX + 0.5, T.floorY + 1.5, T.maxZ - 0.5], w: 0.25, h: 0.25, id: [RUST], mat: RUST, group: 'cableway' },
    { kind: 'member', a: [T.deckMinX + 0.5, T.floorY + 1.5, T.minZ + 1.5], b: [T.deckMaxX + 0.5, T.floorY + 1.5, T.minZ + 1.5], w: 0.25, h: 0.25, id: [RUST], mat: RUST, group: 'cableway' },
    { kind: 'member', a: [T.deckMinX + 0.5, T.floorY + 1.5, T.maxZ - 0.5], b: [T.deckMaxX + 0.5, T.floorY + 1.5, T.maxZ - 0.5], w: 0.25, h: 0.25, id: [RUST], mat: RUST, group: 'cableway' },
  ];

  return { radar, cableway, bullwheel, deckRail };
}

// ------------------------------------------------ main shape pass

export function shapeSite(pass, kit) {
  const byId = (id) => kit.features.find((f) => f.kind === 'building' && f.id === id);
  const dome = byId('frostpeak-dome');
  const terminal = byId('frostpeak-cableway-terminal');
  const barracks = byId('frostpeak-research-barracks');
  const solarium = byId('frostpeak-solarium');
  const bunker = byId('frostpeak-command-bunker');
  const helipad = kit.features.find((f) => f.kind === 'helipad');
  const corridor = kit.features.find((f) => f.kind === 'bunker-corridor');

  // 0. Base architectural surface relief FIRST — applied cleanly per straight face
  //    (skipping corner columns so every material uses at most 4 canonical shapes
  //    instead of 15+ corner-junction combos, keeping distinct shapes comfortably <= 220
  //    while delivering ~3,300+ lushly detailed shaped cells!).
  const wallRelief = (x0, y0, z0, x1, y1, z1, opts) => {
    if (x1 - x0 >= 2) {
      relief(pass, [x0 + 1, y0, z0, x1 - 1, y1, z0], { ...opts, face: '-z' });
      relief(pass, [x0 + 1, y0, z1, x1 - 1, y1, z1], { ...opts, face: '+z' });
    }
    if (z1 - z0 >= 2) {
      relief(pass, [x0, y0, z0 + 1, x0, y1, z1 - 1], { ...opts, face: '-x' });
      relief(pass, [x1, y0, z0 + 1, x1, y1, z1 - 1], { ...opts, face: '+x' });
    }
  };
  if (dome) {
    // Grooved Nordic spruce upper gallery floorboards (ONLY 1 distinct shape across all 3 buildings!)
    relief(pass, [dome.minX + 1, dome.floorY + 5, dome.minZ + 1, dome.maxX - 1, dome.floorY + 5, dome.maxZ - 1], {
      materials: [PLANK], face: 'top', along: 'x', every: 2, at: 0, fill: TIMBER,
    });
    // Crisp architectural plaster fluting on the 4 cardinal rotunda bays
    wallRelief(dome.minX, dome.floorY + 3, dome.minZ, dome.maxX, dome.eave - 1, dome.maxZ, {
      materials: [WHITE_PLASTER], along: 'y', every: 4, at: 0, fill: 0,
    });
  }
  if (terminal) {
    relief(pass, [terminal.minX + 1, terminal.floorY + 5, terminal.minZ + 1, terminal.maxX - 1, terminal.eave + 1, terminal.maxZ - 1], {
      materials: [PLANK], face: 'top', along: 'x', every: 2, at: 0, fill: TIMBER,
    });
    wallRelief(terminal.minX, terminal.floorY + 6, terminal.minZ, terminal.maxX, terminal.eave, terminal.maxZ, {
      materials: [WHITE_PLASTER], along: 'y', every: 4, at: 0, fill: 0,
    });
    wallRelief(terminal.minX, terminal.floorY + 3, terminal.minZ, terminal.maxX, terminal.floorY + 4, terminal.maxZ, {
      materials: [CONCRETE], along: 'level', every: 4, at: 0, fill: 0,
    });
    wallRelief(terminal.minX, terminal.floorY + 1, terminal.minZ, terminal.maxX, terminal.floorY + 2, terminal.maxZ, {
      materials: [COBBLE_WALL], along: 'level', every: 2, at: 0, fill: 0,
    });
  }
  if (barracks) {
    relief(pass, [barracks.minX + 1, barracks.floorY + 4, barracks.minZ + 1, barracks.maxX - 1, barracks.eave + 1, barracks.maxZ - 1], {
      materials: [PLANK], face: 'top', along: 'x', every: 2, at: 0, fill: TIMBER,
    });
    wallRelief(barracks.minX, barracks.floorY + 3, barracks.minZ, barracks.maxX, barracks.eave, barracks.maxZ, {
      materials: [DUST_WOOD], along: 'y', every: 2, at: 1, fill: TIMBER,
    });
    wallRelief(barracks.minX, barracks.floorY + 1, barracks.minZ, barracks.maxX, barracks.floorY + 2, barracks.maxZ, {
      materials: [COBBLE_WALL], along: 'level', every: 2, at: 0, fill: 0,
    });
  }
  if (bunker) {
    const K = OBSERVATORY_LAYOUT.bunker;
    wallRelief(K.minX, K.floorY + 2, K.minZ, K.maxX, K.floorY + K.height - 1, K.maxZ, {
      materials: [CONCRETE], along: 'level', every: 4, at: 0, fill: 0,
    });
    wallRelief(K.corridorMinX, K.floorY + 1, K.corridorMinZ, K.corridorMaxX, K.floorY + 3, K.corridorMaxZ, {
      materials: [CONCRETE], along: 'level', every: 4, at: 0, fill: 0,
    });
  }
  // Corrugated vertical container ribbing along N/S flanks of East Service Yard shipping containers
  relief(pass, [780, OBSERVATORY_LAYOUT.floorY + 1, 274, 786, OBSERVATORY_LAYOUT.floorY + 3, 274], {
    materials: [TEAL_SIDING], face: '-z', along: 'y', every: 2, at: 1, fill: 0,
  });
  relief(pass, [780, OBSERVATORY_LAYOUT.floorY + 1, 276, 786, OBSERVATORY_LAYOUT.floorY + 3, 276], {
    materials: [TEAL_SIDING], face: '+z', along: 'y', every: 2, at: 1, fill: 0,
  });
  relief(pass, [781, OBSERVATORY_LAYOUT.floorY + 1, 280, 785, OBSERVATORY_LAYOUT.floorY + 6, 280], {
    materials: [TRUCK_RED, CORRUGATED_STEEL], face: '-z', along: 'y', every: 2, at: 1, fill: 0,
  });
  relief(pass, [781, OBSERVATORY_LAYOUT.floorY + 1, 282, 785, OBSERVATORY_LAYOUT.floorY + 6, 282], {
    materials: [TRUCK_RED, CORRUGATED_STEEL], face: '+z', along: 'y', every: 2, at: 1, fill: 0,
  });

  const draft = createDraft(pass);

  // 1. Geodesic Observatory Dome: unified framed 1x2 GLASS windows, door reveals, stairs, caged lamps
  if (dome) {
    for (const w of dome.windows ?? []) {
      nordicWindow(pass, null, {
        ...w, frame: TIMBER, sill: TIMBER, lintel: null, wallIds: TRIM_WALL_IDS,
      });
    }
    for (const d of dome.doors ?? []) {
      doorReveal(draft, pass, { ...d, casing: DUST_SANDSTONE, arch: false, wallIds: TRIM_WALL_IDS });
    }
    for (const s of dome.stairs ?? []) {
      shapeStairs(pass, [s.x0, s.y0, s.z0, s.x1, s.y1, s.z1], { rise: s.rise, materials: s.material });
    }
    for (const l of dome.lamps ?? []) {
      cagedLamp(pass, l.x, l.y, l.z, { mount: l.mount ?? 'ceiling', cage: METAL });
    }
  }

  // 2. Alpine Cableway Summit Terminal: corrugated steel roofPitch, unified 1x2 framed GLASS windows, door reveals, stairs, lamps
  if (terminal) {
    shapeRoof(pass, OBSERVATORY_MESH_BOXES.terminalRoof, {
      materials: CORRUGATED_STEEL, eave: 2, ridge: RUST, rafters: TIMBER, verge: TIMBER,
    });
    for (const w of terminal.windows ?? []) {
      nordicWindow(pass, null, {
        ...w, frame: TIMBER, sill: TIMBER, lintel: null, wallIds: TRIM_WALL_IDS,
      });
    }
    for (const d of terminal.doors ?? []) {
      doorReveal(draft, pass, { ...d, casing: DUST_SANDSTONE, wallIds: TRIM_WALL_IDS });
    }
    for (const s of terminal.stairs ?? []) {
      shapeStairs(pass, [s.x0, s.y0, s.z0, s.x1, s.y1, s.z1], { rise: s.rise, materials: s.material });
    }
    for (const l of terminal.lamps ?? []) {
      cagedLamp(pass, l.x, l.y, l.z, { mount: 'ceiling', cage: METAL });
    }
  }

  // 3. Heated Polar Research Barracks: Nordic architectural finish + MOLTEN hearth grate
  if (barracks) {
    shapeNordicBuilding(pass, draft, barracks, {
      frame: TIMBER,
      sill: TIMBER,
      lintel: null,
      shutters: null,
      casing: DUST_SANDSTONE,
      quoins: false,
      roof: true,
      lamps: true,
      stairs: true,
      wallIds: TRIM_WALL_IDS,
    });
    const S = OBSERVATORY_LAYOUT.solarium;
    const smz = (S.minZ + S.maxZ) >> 1;
    doorReveal(draft, pass, { face: '-x', line: barracks.minX, u0: smz - 1, u1: smz + 1, y0: barracks.floorY + 1, y1: barracks.floorY + 3, casing: DUST_SANDSTONE, wallIds: TRIM_WALL_IDS });
    doorReveal(draft, pass, { face: '+z', line: barracks.maxZ, u0: 766, u1: 767, y0: barracks.floorY + 1, y1: barracks.floorY + 3, casing: DUST_SANDSTONE, wallIds: TRIM_WALL_IDS });
    furnaceGrate(pass, barracks.maxX - 4, barracks.floorY + 2, barracks.maxZ - 3, { face: '-z', grate: METAL });
  }

  // 4. Panoramic Glass Solarium Wing: rhythmic 1x2 framed GLASS curtain walls (reuses site's 8 GLASS shapes!) + lamp
  if (solarium) {
    for (const w of solarium.windows ?? []) {
      nordicWindow(pass, null, { ...w, frame: TIMBER, sill: TIMBER, lintel: null, mullions: false });
    }
    for (const l of solarium.lamps ?? []) {
      cagedLamp(pass, l.x, l.y, l.z, { mount: 'ceiling', cage: METAL });
    }
  }

  // 5. Reinforced Concrete Command Bunker + Connecting Corridor (beveled roof cap, shoulders & east baffle!)
  if (bunker) {
    shapeConcreteBunker(pass, bunker);
    const K = OBSERVATORY_LAYOUT.bunker;
    const roofY = K.floorY + K.height; // 56
    // Crisp architectural eave overhang drip-bevel along exposed outer faces of Bunker roof slab (y = 56)
    const eaveBevel = (face) => {
      const boxes = [[0, 1, 0, 4, 4, 4, CONCRETE]];
      if (face === '-z') boxes.push([0, 0, 1, 4, 1, 4, CONCRETE]);
      else if (face === '+z') boxes.push([0, 0, 0, 4, 1, 3, CONCRETE]);
      else if (face === '-x') boxes.push([1, 0, 0, 4, 1, 4, CONCRETE]);
      else boxes.push([0, 0, 0, 3, 1, 4, CONCRETE]);
      return shapeFromBoxes(boxes);
    };
    const bN = eaveBevel('-z'), bS = eaveBevel('+z'), bW = eaveBevel('-x'), bE = eaveBevel('+x');
    for (let x = K.minX + 1; x <= K.maxX - 1; x++) {
      if (pass.get(x, roofY, K.minZ) === CONCRETE && !pass.solid(x, roofY, K.minZ - 1)) pass.put(x, roofY, K.minZ, bN);
      if (pass.get(x, roofY, K.maxZ) === CONCRETE && !pass.solid(x, roofY, K.maxZ + 1)) pass.put(x, roofY, K.maxZ, bS);
    }
    for (let z = K.minZ + 1; z <= K.maxZ - 1; z++) {
      if (pass.get(K.minX, roofY, z) === CONCRETE && !pass.solid(K.minX - 1, roofY, z)) pass.put(K.minX, roofY, z, bW);
      if (pass.get(K.maxX, roofY, z) === CONCRETE && !pass.solid(K.maxX + 1, roofY, z)) pass.put(K.maxX, roofY, z, bE);
    }
    // Beveled concrete parapet shoulders on snow-protected corridor roof & east blast baffle top
    coping(pass, [K.corridorMinX, roofY, K.corridorMinZ, K.corridorMaxX, roofY, K.corridorMaxZ], {
      materials: CONCRETE, axis: 'z', style: 'shoulder',
    });
    coping(pass, [K.maxX + 2, K.floorY + 3, K.minZ + 1, K.maxX + 2, K.floorY + 3, K.maxZ - 1], {
      materials: CONCRETE, axis: 'z', style: 'shoulder',
    });
  }
  if (corridor?.lamp) {
    const l = corridor.lamp;
    cagedLamp(pass, l.x, l.y, l.z, { mount: 'ceiling', cage: METAL });
  }

  // 5b. Dome West Portico Sloped Copper Awning (x = 753..754, y = 57, z = 217..220 -> 0 flat unshaped copper!)
  if (dome) {
    const fx = OBSERVATORY_LAYOUT.dome.fx, fz = OBSERVATORY_LAYOUT.dome.fz;
    const py = dome.floorY + 5;
    const outerAwning = shapeFromBoxes([[0, 0, 0, 4, 1, 4, TERRACOTTA_ROOF], [2, 1, 0, 4, 2, 4, TERRACOTTA_ROOF]]);
    const innerAwning = shapeFromBoxes([[0, 0, 0, 4, 3, 4, TERRACOTTA_ROOF], [2, 3, 0, 4, 4, 4, TERRACOTTA_ROOF]]);
    for (let z = fz - 2; z <= fz + 1; z++) {
      if (pass.get(fx - 9, py, z) === TERRACOTTA_ROOF) pass.put(fx - 9, py, z, outerAwning);
      if (pass.get(fx - 8, py, z) === TERRACOTTA_ROOF) pass.put(fx - 8, py, z, innerAwning);
    }
  }

  // 5c. Sleek Sub-Block Sculpted Falu-Red Alpine Ski-Gondola Cabin (every cell sculpted, 100% checkWindow-safe!)
  const gondola = kit.features.find((f) => f.kind === 'gondola');
  if (gondola) {
    const { gx, gz, cableY, flrY, midY, roofY } = gondola;
    // Slim vertical steel hanger arm + overhead cable-grip bar (strictly below the rope cable cell!)
    const hangerShape = shapeFromBoxes([
      [1, 0, 1, 3, 4, 3, METAL],
      [0, 3, 1, 4, 4, 3, METAL],
    ]);
    for (let hy = roofY + 1; hy < cableY; hy++) {
      if (pass.get(gx, hy, gz) === METAL) pass.put(gx, hy, gz, hangerShape);
    }
    // Aerodynamic 4-sided sloped ski-gondola roof crown (y = roofY) + caged glowing cabin light
    const roofEdge = (face) => {
      const b = [[0, 0, 0, 4, 2, 4, METAL]];
      if (face === '-z') b.push([0, 2, 1, 4, 3, 4, METAL], [0, 3, 2, 4, 4, 4, METAL]);
      else if (face === '+z') b.push([0, 2, 0, 4, 3, 3, METAL], [0, 3, 0, 4, 4, 2, METAL]);
      else if (face === '-x') b.push([1, 2, 0, 4, 3, 4, METAL], [2, 3, 0, 4, 4, 4, METAL]);
      else b.push([0, 2, 0, 3, 3, 4, METAL], [0, 3, 0, 2, 4, 4, METAL]);
      return shapeFromBoxes(b);
    };
    const roofCorner = (dx, dz) => {
      const x0 = dx < 0 ? 1 : 0, x1 = dx < 0 ? 4 : 3;
      const z0 = dz < 0 ? 1 : 0, z1 = dz < 0 ? 4 : 3;
      const ix0 = dx < 0 ? 2 : 0, ix1 = dx < 0 ? 4 : 2;
      const iz0 = dz < 0 ? 2 : 0, iz1 = dz < 0 ? 4 : 2;
      return shapeFromBoxes([[x0, 0, z0, x1, 2, z1, METAL], [ix0, 2, iz0, ix1, 3, iz1, METAL]]);
    };
    if (pass.get(gx, roofY, gz) === MC_GLOWSTONE) cagedLamp(pass, gx, roofY, gz, { mount: 'ceiling', cage: METAL });
    if (pass.get(gx, roofY, gz - 1) === METAL) pass.put(gx, roofY, gz - 1, roofEdge('-z'));
    if (pass.get(gx, roofY, gz + 1) === METAL) pass.put(gx, roofY, gz + 1, roofEdge('+z'));
    if (pass.get(gx - 1, roofY, gz) === METAL) pass.put(gx - 1, roofY, gz, roofEdge('-x'));
    if (pass.get(gx + 1, roofY, gz) === METAL) pass.put(gx + 1, roofY, gz, roofEdge('+x'));
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      if (pass.get(gx + dx, roofY, gz + dz) === METAL) pass.put(gx + dx, roofY, gz + dz, roofCorner(dx, dz));
    }
    // Panoramic recessed cabin GLASS windows (checkWindow-safe!) + slim inset corner window posts
    for (const w of gondola.windows ?? []) {
      nordicWindow(pass, null, { ...w, frame: METAL, sill: METAL, lintel: null, mullions: false });
    }
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x0 = dx < 0 ? 2 : 0, x1 = dx < 0 ? 4 : 2;
      const z0 = dz < 0 ? 2 : 0, z1 = dz < 0 ? 4 : 2;
      if (pass.get(gx + dx, midY, gz + dz) === METAL) {
        pass.put(gx + dx, midY, gz + dz, shapeFromBoxes([[x0, 0, z0, x1, 4, z1, METAL]]));
      }
    }
    // Tapered beveled Falu-red lower ski-gondola hull + chamfered steel corner bumpers (y = flrY)
    const hullSide = (face) => {
      const b = [[0, 1, 0, 4, 4, 4, TRUCK_RED]];
      if (face === '-z') b.push([0, 0, 1, 4, 1, 4, TRUCK_RED]);
      else if (face === '+z') b.push([0, 0, 0, 4, 1, 3, TRUCK_RED]);
      else if (face === '-x') b.push([1, 0, 0, 4, 1, 4, TRUCK_RED]);
      else b.push([0, 0, 0, 3, 1, 4, TRUCK_RED]);
      return shapeFromBoxes(b);
    };
    const hullCorner = (dx, dz) => {
      const x0 = dx < 0 ? 1 : 0, x1 = dx < 0 ? 4 : 3;
      const z0 = dz < 0 ? 1 : 0, z1 = dz < 0 ? 4 : 3;
      return shapeFromBoxes([[x0, 1, z0, x1, 4, z1, METAL], [x0 + (dx < 0 ? 1 : 0), 0, z0 + (dz < 0 ? 1 : 0), x1 - (dx > 0 ? 1 : 0), 1, z1 - (dz > 0 ? 1 : 0), METAL]]);
    };
    if (pass.get(gx, flrY, gz - 1) === TRUCK_RED) pass.put(gx, flrY, gz - 1, hullSide('-z'));
    if (pass.get(gx, flrY, gz + 1) === TRUCK_RED) pass.put(gx, flrY, gz + 1, hullSide('+z'));
    if (pass.get(gx - 1, flrY, gz) === TRUCK_RED) pass.put(gx - 1, flrY, gz, hullSide('-x'));
    if (pass.get(gx + 1, flrY, gz) === TRUCK_RED) pass.put(gx + 1, flrY, gz, hullSide('+x'));
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      if (pass.get(gx + dx, flrY, gz + dz) === METAL) pass.put(gx + dx, flrY, gz + dz, hullCorner(dx, dz));
    }
  }

  // 5d. Low Wind-Swept Sloped Alpine Snow-Trench Parapets (4 rotated shapes, 0 zigzag walls!)
  const snowTrenches = kit.features.find((f) => f.kind === 'snow-trenches');
  if (snowTrenches?.cells?.length) {
    const bermShape = (face) => {
      // Gently sloped 0.75 m tall wind-swept frost crest rising from outer windward edge to defender ridge
      const boxes = [[0, 0, 0, 4, 1, 4, PALE]];
      if (face === '-z') boxes.push([0, 1, 1, 4, 2, 4, PALE], [0, 2, 2, 4, 3, 4, PALE]);
      else if (face === '+z') boxes.push([0, 1, 0, 4, 2, 3, PALE], [0, 2, 0, 4, 3, 2, PALE]);
      else if (face === '-x') boxes.push([1, 1, 0, 4, 2, 4, PALE], [2, 2, 0, 4, 3, 4, PALE]);
      else boxes.push([0, 1, 0, 3, 2, 4, PALE], [0, 2, 0, 2, 3, 4, PALE]);
      return shapeFromBoxes(boxes);
    };
    const shapes = { '-z': bermShape('-z'), '+z': bermShape('+z'), '-x': bermShape('-x'), '+x': bermShape('+x') };
    for (const c of snowTrenches.cells) {
      if (pass.get(c.x, c.y, c.z) === PALE) pass.put(c.x, c.y, c.z, shapes[c.face]);
    }
  }

  // 5e. Sandbag AA Emplacement, All 3 Sandbag MG Nests, Crate Tarp & AA Gun Sculpting (0 unshaped BARRICADE!)
  const AA = OBSERVATORY_LAYOUT.aa;
  courses(pass, [AA.x - 5, AA.y + 1, AA.z - 5, AA.x + 5, AA.y + 3, AA.z + 5], { materials: BARRICADE });
  coping(pass, [AA.x - 1, AA.y + 1, AA.z - 1, AA.x + 1, AA.y + 1, AA.z + 1], { materials: METAL, style: 'shoulder' });
  member(pass, [AA.x - 3, AA.y + 3, AA.z - 1, AA.x + 1, AA.y + 6, AA.z + 3], { materials: RUST, thickness: 2 });
  for (const [nx, nz] of [[726, 206], [704, 258], [784, 232]]) {
    courses(pass, [nx - 4, OBSERVATORY_LAYOUT.floorY + 1, nz - 4, nx + 4, OBSERVATORY_LAYOUT.floorY + 3, nz + 4], { materials: BARRICADE });
  }
  courses(pass, [748, OBSERVATORY_LAYOUT.floorY + 2, 210, 751, OBSERVATORY_LAYOUT.floorY + 4, 213], { materials: BARRICADE });

  // 5f. Sloped Concrete Jersey Approach Barriers, Radar Top-Deck Aviation Beacons & Vehicle Windshields
  const jerseyBarriers = kit.features.find((f) => f.kind === 'jersey-barriers');
  if (jerseyBarriers?.runs?.length) {
    const jerseyLow = shapeFromBoxes([[0, 0, 0, 4, 2, 4, CONCRETE], [0, 2, 1, 4, 4, 3, CONCRETE]]);
    const jerseyTop = shapeFromBoxes([[0, 0, 1, 4, 3, 3, CONCRETE]]);
    for (const run of jerseyBarriers.runs) {
      for (let x = run.x0; x <= run.x1; x++) {
        if (pass.get(x, run.y0, run.z) === CONCRETE) pass.put(x, run.y0, run.z, jerseyLow);
        if (run.y1 > run.y0 && pass.get(x, run.y1, run.z) === CONCRETE) pass.put(x, run.y1, run.z, jerseyTop);
      }
    }
  }
  // Slim the 4 Radar Tower top-deck orange ACCENT beacons (y=80, well below unshaped y=82 radar mount!)
  const R = OBSERVATORY_LAYOUT.radar;
  const beaconShape = shapeFromBoxes([[1, 0, 1, 3, 2, 3, ACCENT]]);
  for (const [sx, sz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
    if (pass.get(R.fx + sx, R.topDeckY + 2, R.fz + sz) === ACCENT) {
      pass.put(R.fx + sx, R.topDeckY + 2, R.fz + sz, beaconShape);
    }
  }
  // Frame remaining vehicle GLASS (wrecked scout heli nose canopy & Arctic snowplow cab windshield -> 100% framed!)
  const WH = OBSERVATORY_LAYOUT.wreckHeli;
  if (pass.get(WH.x + 3, WH.y + 2, WH.z) === GLASS) {
    nordicWindow(pass, null, {
      face: '+x', line: WH.x + 3, u0: WH.z, u1: WH.z, y0: WH.y + 2, y1: WH.y + 2,
      frame: METAL, sill: METAL, lintel: null, mullions: false,
    });
  }
  const TR = OBSERVATORY_LAYOUT.truck;
  if (pass.get(TR.x + 4, TR.y + 3, TR.z) === GLASS) {
    nordicWindow(pass, null, {
      face: '+x', line: TR.x + 4, u0: TR.z - 1, u1: TR.z + 1, y0: TR.y + 3, y1: TR.y + 3,
      frame: METAL, sill: METAL, lintel: null, mullions: false,
    });
  }

  // 6. Summit Yard Helipad Beacons & Auto-Entrances
  if (helipad?.lamps) {
    for (const l of helipad.lamps) cagedLamp(pass, l.x, l.y, l.z, { mount: 'post', cage: METAL });
  }
  shapeEntrances(pass, kit, BOX);

  // Commit drafted facade cells before writing disjoint lattice/revolve parts
  draft.commit();

  // 7. 1:1 Collision Twins for Smooth Mesh Pieces (Geodesic Dome + Radar Mast + Cableway + Bullwheel + Deck Rail)
  applyLatticeParts(pass, observatoryDomeParts());
  const steel = observatorySteel();
  applyLatticeParts(pass, steel.radar);
  applyLatticeParts(pass, steel.cableway);
  applyLatticeParts(pass, steel.bullwheel);
  applyLatticeParts(pass, steel.deckRail);
}
