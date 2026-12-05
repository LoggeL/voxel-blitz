// The three Bastion vehicles as hard-surface parts (docs/design/wave-2026-12-05/
// modes-2-bastion/vehicles-reference.jpg). Every part stays inside the hit
// boxes of shared/bastion-hulls.js; thin antennae and exhaust tips are the
// only overhang. Geometry is built once per kind and shared by every spawn.
import { BASTION_ENEMIES } from '../../../shared/bastion.js';
import { WALKER_LEGS } from '../../../shared/bastion-hulls.js';
import { HardSurface, paint, taperTop, taperBottom } from './bastion-geometry.js';

const mirror = [-1, 1];

/** Knobby off-road wheel on the X axle, centred on its hub. */
function wheel(radius, width, rim, hubPaint, { knobs = 14, cell = 0.12 } = {}) {
  const s = new HardSurface({ cell, bevel: 0.016, seed: 3 });
  const core = radius - 0.055;
  s.cyl(core, width * 0.9, [0, 0, 0], 'rubber', { axis: 'x', segments: 16 });
  for (let i = 0; i < knobs; i++) {
    const a = i / knobs * Math.PI * 2;
    // Alternating chevron lugs round the tread.
    for (const side of mirror) {
      const angle = a + (side > 0 ? Math.PI / knobs : 0);
      s.box([width * 0.46, 0.07, radius * 0.24], [side * width * 0.25, Math.cos(angle) * (radius - 0.035), Math.sin(angle) * (radius - 0.035)],
        'rubber', { rotation: [angle, side * 0.28, 0], bevel: 0.014 });
    }
  }
  for (const side of mirror) {
    s.cyl(radius * 0.56, 0.03, [side * width * 0.47, 0, 0], rim, { axis: 'x', segments: 12 });
    s.cyl(radius * 0.24, 0.08, [side * width * 0.5, 0, 0], hubPaint, { axis: 'x', segments: 8 });
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2;
      s.cyl(0.022, 0.03, [side * width * 0.5, Math.cos(a) * radius * 0.4, Math.sin(a) * radius * 0.4], 'steel', { axis: 'x', segments: 6 });
    }
  }
  return s.build({ name: 'bastion-wheel' });
}

// ---------------------------------------------------------------- buggy ----
function buggy(look) {
  const body = paint(look.suit), trim = paint(look.dark, { rough: 0.8 });
  const opts = { cell: 0.13, ground: 0.75, seed: 11 };
  const hull = new HardSurface(opts), panelA = new HardSurface(opts), panelB = new HardSurface(opts);
  // Tub, floor and sills.
  hull.box([1.22, 0.3, 2.5], [0, 0.64, 0.02], body, { bevel: 0.06, deform: taperBottom(0.86, 0.95) });
  hull.box([1.1, 0.08, 2.55], [0, 0.47, 0.02], 'frame');
  for (const x of mirror) {
    hull.box([0.12, 0.2, 1.05], [x * 0.67, 0.7, 0.02], trim);
    hull.bolts([-0.4, -0.13, 0.14, 0.41].map(z => [x * 0.737, 0.72, z]), 'x');
    // Wishbones to the hubs.
    for (const z of [-0.98, 0.96]) {
      hull.tube([x * 0.45, 0.55, z - 0.2], [x * 0.78, 0.45, z], 0.035, 'gunmetal');
      hull.tube([x * 0.45, 0.55, z + 0.2], [x * 0.78, 0.45, z], 0.035, 'gunmetal');
      hull.tube([x * 0.52, 0.9, z], [x * 0.76, 0.52, z], 0.045, 'steel');
      hull.tube([x * 0.52, 0.9, z], [x * 0.72, 0.58, z], 0.07, 'hazard', { segments: 8 });
    }
    // Fenders shear off under fire; each sits inside its wheel's hit box.
    panelB.box([0.36, 0.06, 0.78], [x * 0.9, 0.94, 0.96], body, { bevel: 0.025 });
    (x > 0 ? panelB : hull).box([0.36, 0.06, 0.78], [x * 0.9, 0.94, -0.98], body, { bevel: 0.025, rotation: [-0.08, 0, 0] });
    hull.box([0.1, 0.18, 0.1], [x * 0.7, 0.85, -0.98], 'frame');
    hull.box([0.1, 0.18, 0.1], [x * 0.7, 0.85, 0.96], 'frame');
    hull.box([0.12, 0.08, 0.05], [x * 0.55, 0.76, 1.37], 'tail', { bevel: 0.012 });
    hull.box([0.18, 0.13, 0.08], [x * 0.46, 0.8, -1.36], 'frame');
    hull.box([0.13, 0.09, 0.05], [x * 0.46, 0.8, -1.4], 'lamp', { bevel: 0.012 });
  }
  // Nose: engine hood (a damage panel), grille and radiator.
  hull.box([1.04, 0.16, 0.8], [0, 0.82, -0.9], 'frame');
  panelA.box([1.18, 0.14, 0.86], [0, 0.93, -0.9], body, { bevel: 0.05, rotation: [-0.1, 0, 0] });
  for (let i = 0; i < 4; i++) panelA.box([0.46, 0.025, 0.07], [0, 1.005 - i * 0.012, -1.06 + i * 0.13], 'dark', { rotation: [-0.1, 0, 0], bevel: 0.008 });
  panelA.bolts([-0.5, 0.5].flatMap(x => [[x, 1.04, -0.58], [x, 0.96, -1.22]]), 'y');
  hull.box([0.64, 0.24, 0.07], [0, 0.72, -1.34], 'dark');
  for (let x = -0.25; x <= 0.251; x += 0.1) hull.box([0.035, 0.22, 0.03], [x, 0.72, -1.385], 'steel', { bevel: 0.006 });
  // Spiked ram.
  hull.box([1.78, 0.11, 0.12], [0, 0.56, -1.47], 'gunmetal');
  hull.box([1.4, 0.07, 0.08], [0, 0.78, -1.44], 'gunmetal');
  for (const x of [-0.72, -0.36, 0, 0.36, 0.72]) {
    hull.cyl(0.07, 0.17, [x, 0.56, -1.60], 'steel', { axis: 'z', segments: 6, r2: 0.07 });
    hull.cyl(0.004, 0.12, [x, 0.56, -1.64], 'steel', { axis: 'z', segments: 6, r2: 0.07 });
  }
  for (const x of [-0.55, 0.55]) hull.tube([x, 0.56, -1.45], [x, 0.78, -1.42], 0.035, 'gunmetal');
  // Cab: seats and a driver behind the screen frame.
  for (const x of [-0.3, 0.3]) {
    hull.box([0.42, 0.1, 0.42], [x, 0.82, 0.18], 'leather');
    hull.box([0.42, 0.52, 0.11], [x, 1.08, 0.42], 'leather', { rotation: [0.12, 0, 0] });
  }
  hull.box([0.36, 0.4, 0.24], [-0.3, 1.1, 0.16], 'canvas', { bevel: 0.06 });
  hull.box([0.24, 0.23, 0.24], [-0.3, 1.43, 0.13], 'frame', { bevel: 0.07 });
  hull.box([0.19, 0.05, 0.02], [-0.3, 1.45, 0.0], 'visorOrange', { bevel: 0.008 });
  hull.tube([-0.42, 1.18, 0.1], [-0.38, 1.02, -0.24], 0.05, 'canvas');
  hull.tube([-0.18, 1.18, 0.1], [-0.22, 1.02, -0.24], 0.05, 'canvas');
  hull.cyl(0.12, 0.035, [-0.3, 1.02, -0.3], 'dark', { axis: 'z', segments: 10 });
  hull.box([1.16, 0.18, 0.16], [0, 0.94, -0.42], trim, { bevel: 0.04 });
  // Roll cage.
  for (const x of [-0.66, 0.66]) {
    hull.tube([x, 0.8, -0.55], [x * 0.96, 1.56, -0.42], 0.045, 'frame');
    hull.tube([x * 0.96, 1.56, -0.42], [x * 0.96, 1.56, 0.78], 0.045, 'frame');
    hull.tube([x * 0.96, 1.56, 0.78], [x, 0.8, 0.82], 0.045, 'frame');
    hull.tube([x * 0.96, 1.54, 0.78], [x * 0.86, 0.95, 1.3], 0.038, 'frame');
    hull.tube([x * 0.96, 1.54, -0.4], [x * 0.98, 0.82, 0.3], 0.032, 'frame');
  }
  for (const z of [-0.42, 0.2, 0.78]) hull.tube([-0.63, 1.56, z], [0.63, 1.56, z], 0.04, 'frame');
  // Canvas side screens and a roof plate carry the paint up the cage.
  hull.box([0.92, 0.04, 0.5], [0, 1.585, 0.5], body, { bevel: 0.015 });
  // The screens stay: their hit boxes do not change with damage.
  for (const x of mirror) hull.box([0.07, 0.34, 0.62], [x * 0.68, 0.99, 0.05], body, { bevel: 0.025 });
  // Roof gun pintle.
  hull.cyl(0.1, 0.1, [0, 1.62, 0.1], 'gunmetal', { segments: 10 });
  hull.cyl(0.05, 0.16, [0, 1.70, 0.1], 'steel', { segments: 8 });
  // Rear: exposed engine, exhausts and the red fuel cells (weak point).
  hull.box([0.68, 0.34, 0.44], [0, 0.88, 1.32], 'gunmetal', { bevel: 0.05 });
  for (let i = 0; i < 4; i++) hull.box([0.74, 0.03, 0.05], [0, 0.98, 1.16 + i * 0.1], 'steel', { bevel: 0.008 });
  for (const x of mirror) {
    hull.tube([x * 0.42, 0.75, 1.2], [x * 0.5, 0.85, 1.45], 0.065, 'rust');
    hull.tube([x * 0.5, 0.85, 1.45], [x * 0.5, 1.3, 1.5], 0.06, 'rust');
    hull.box([0.36, 0.24, 0.3], [x * 0.23, 1.17, 1.36], paint(0x9c2a1e), { bevel: 0.05 });
    hull.box([0.24, 0.09, 0.03], [x * 0.23, 1.17, 1.525], 'weakRed', { bevel: 0.008 });
    hull.box([0.24, 0.03, 0.2], [x * 0.23, 1.295, 1.36], 'weakRed', { bevel: 0.008 });
    hull.box([0.38, 0.045, 0.32], [x * 0.23, 1.075, 1.36], 'hazard', { bevel: 0.01 });
  }

  const signal = new HardSurface({ cell: 0.2, seed: 12 });
  signal.box([0.62, 0.07, 0.07], [0, 1.57, -0.47], paint(0x6b6f72), { bevel: 0.02 });

  const gun = new HardSurface({ cell: 0.12, seed: 13, bevel: 0.025 });
  gun.box([0.2, 0.17, 0.46], [0, 0.0, 0.0], 'gunmetal', { bevel: 0.035 });
  gun.box([0.14, 0.13, 0.18], [0, 0.0, 0.3], 'frame');
  gun.cyl(0.042, 0.62, [0, 0.015, -0.5], 'frame', { axis: 'z', segments: 8 });
  gun.cyl(0.062, 0.2, [0, 0.015, -0.34], 'gunmetal', { axis: 'z', segments: 8 });
  gun.box([0.1, 0.09, 0.13], [0, 0.015, -0.86], 'steel', { bevel: 0.018 });
  gun.box([0.14, 0.16, 0.22], [0.18, -0.03, 0.02], 'hazard', { bevel: 0.025 });
  for (let i = 0; i < 4; i++) gun.box([0.03, 0.045, 0.06], [0.1, 0.06 - i * 0.006, -0.06 + i * 0.05], 'brass', { bevel: 0.008 });
  gun.box([0.28, 0.04, 0.04], [0, -0.02, 0.4], 'frame');

  return {
    hull: hull.build(), panels: [panelA.build(), panelB.build()], signal: signal.build(), glow: null,
    turret: { pivot: [0, 1.83, 0.1], geometry: gun.build(), muzzle: [0, 0.015, -0.95] },
    wheels: { geometry: wheel(0.44, 0.33, 'gunmetal', body), radius: 0.44,
      positions: [[-0.92, 0.44, -0.98, 1], [0.92, 0.44, -0.98, 1], [-0.92, 0.44, 0.96, 0], [0.92, 0.44, 0.96, 0]] },
    legs: null,
    vents: [[0, 1.15, -0.8], [0.2, 1.25, 1.35]], fires: [[0.25, 1.05, -0.9], [-0.35, 0.95, 1.1]],
    top: 2.04, shadow: 1.35, bob: 0.014,
  };
}

// ------------------------------------------------------------------ apc ----
function apc(look) {
  const body = paint(look.suit), trim = paint(0x46534a), deep = paint(look.dark, { rough: 0.8 });
  const opts = { cell: 0.17, ground: 0.95, seed: 21, bevel: 0.04 };
  const hull = new HardSurface(opts), panelA = new HardSurface(opts), panelB = new HardSurface(opts);
  hull.box([1.98, 0.84, 3.62], [0, 1.04, 0.08], body, { bevel: 0.07, deform: taperBottom(0.78, 0.92) });
  hull.box([1.92, 0.36, 2.9], [0, 1.64, 0.28], body, { bevel: 0.06, deform: taperTop(0.86, 0.94) });
  hull.box([1.5, 0.12, 3.3], [0, 0.6, 0.05], 'dark');
  // Sloped glacis and nose.
  hull.box([1.9, 0.46, 0.7], [0, 1.50, -1.52], trim, { bevel: 0.05, deform: taperTop(0.9, 0.36, 0.2) });
  hull.box([1.76, 0.5, 0.26], [0, 1.0, -1.88], body, { bevel: 0.07, deform: taperBottom(0.8, 0.5) });
  hull.box([1.8, 0.11, 0.16], [0, 0.72, -1.94], 'gunmetal');
  for (const x of mirror) {
    // Headlamps, tow shackles and vision slits.
    hull.box([0.28, 0.2, 0.09], [x * 0.66, 1.09, -2.0], 'frame');
    hull.box([0.19, 0.11, 0.04], [x * 0.66, 1.09, -2.055], 'lamp', { bevel: 0.012 });
    hull.box([0.07, 0.17, 0.09], [x * 0.42, 0.86, -2.04], 'steel', { bevel: 0.02 });
    hull.box([0.56, 0.12, 0.09], [x * 0.42, 1.63, -1.22], 'frame');
    hull.box([0.46, 0.045, 0.03], [x * 0.42, 1.635, -1.27], 'amber', { bevel: 0.006 });
    // Wheel arches over knobby wheels.
    for (const z of [-1.22, 1.24]) {
      const panel = x > 0 && z < 0 ? panelA : hull;
      panel.box([0.42, 0.09, 0.74], [x * 1.18, 1.18, z], deep, { bevel: 0.035 });
      for (const end of mirror) {
        panel.box([0.42, 0.08, 0.32], [x * 1.18, 1.09, z + end * 0.47], deep, { bevel: 0.03, rotation: [end * 0.6, 0, 0] });
      }
      panel.bolts([-0.25, 0.25].map(dz => [x * 1.18, 1.235, z + dz]), 'y');
      hull.tube([x * 0.7, 0.62, z], [x * 1.05, 0.55, z], 0.11, 'gunmetal');
    }
    // Side armour modules between the wheels, with bolts.
    const side = x > 0 ? panelA : panelB;
    side.box([0.1, 0.5, 0.92], [x * 1.04, 1.13, 0.0], trim, { bevel: 0.035 });
    side.box([0.06, 0.2, 0.34], [x * 1.07, 1.18, -0.2], 'canvas', { bevel: 0.025 });
    side.bolts([[-0.38, 1.32], [-0.38, 0.94], [0.38, 1.32], [0.38, 0.94]].map(([z, y]) => [x * 1.095, y, z]), 'x');
    hull.box([0.07, 0.26, 0.7], [x * 0.92, 1.65, 0.7], trim, { bevel: 0.025, rotation: [0, 0, x * 0.2] });
    hull.tube([x * 0.97, 1.55, -0.9], [x * 0.97, 1.55, -0.35], 0.022, 'steel');
    // Rear lamps and exhaust stacks.
    hull.box([0.16, 0.1, 0.05], [x * 0.82, 1.34, 1.91], 'tail', { bevel: 0.012 });
    hull.cyl(0.085, 0.4, [x * 0.8, 1.67, 1.66], 'rust', { segments: 8 });
    hull.cyl(0.055, 0.05, [x * 0.8, 1.89, 1.66], 'dark', { segments: 8 });
  }
  // Rear troop hatch with the red weak panel.
  hull.box([1.24, 0.74, 0.07], [0, 1.12, 1.88], 'frame', { bevel: 0.025 });
  hull.box([0.94, 0.52, 0.04], [0, 1.12, 1.915], 'weakRed', { bevel: 0.012 });
  for (const y of [0.99, 1.12, 1.25]) hull.box([0.96, 0.045, 0.025], [0, y, 1.928], 'gunmetal', { bevel: 0.008 });
  for (const x of [-0.52, 0.52]) for (const y of [0.9, 1.34]) hull.bolts([[x, y, 1.925]], 'z', 'steel', 0.035);
  hull.box([1.3, 0.09, 0.1], [0, 0.68, 1.88], 'hazard', { bevel: 0.02 });
  // Roof: hatches, vents, stowage and the antenna.
  hull.cyl(0.24, 0.07, [-0.45, 1.84, 0.85], trim, { segments: 12 });
  hull.box([0.5, 0.07, 0.42], [0.2, 1.85, 1.05], 'frame');
  for (let i = 0; i < 4; i++) hull.box([0.46, 0.025, 0.04], [0.2, 1.89, 0.9 + i * 0.1], 'gunmetal', { bevel: 0.006 });
  hull.box([0.5, 0.14, 0.3], [-0.35, 1.84, 1.5], 'canvas', { bevel: 0.06 });
  hull.tube([-0.68, 1.82, 1.42], [-0.7, 2.86, 1.5], 0.014, 'dark', { segments: 5 });
  hull.cyl(0.07, 0.08, [-0.68, 1.86, 1.42], 'gunmetal', { segments: 8 });
  hull.cyl(0.11, 0.07, [0.55, 1.87, 1.4], 'gunmetal', { segments: 10 });
  hull.cyl(0.56, 0.09, [0, 1.87, -0.15], 'frame', { segments: 16 });

  const signal = new HardSurface({ cell: 0.2, seed: 22 });
  signal.box([0.9, 0.07, 0.05], [0, 1.42, -1.88], paint(0x6b6f72), { bevel: 0.018 });

  const glow = new HardSurface({ cell: 0.1, seed: 23 });
  glow.cyl(0.095, 0.13, [0.55, 1.96, 1.4], 'amber', { segments: 10, r2: 0.07 });

  const turret = new HardSurface({ cell: 0.14, seed: 24, bevel: 0.04 });
  // Pivot at (0, 2.07, -0.15): the turret and its twin tubes pitch together.
  turret.box([1.04, 0.36, 1.06], [0, -0.01, 0.0], body, { bevel: 0.1, deform: taperTop(0.76, 0.8) });
  panelB.box([0.7, 0.07, 0.66], [0, 2.27, -0.12], trim, { bevel: 0.025 });
  panelB.cyl(0.17, 0.07, [-0.18, 2.31, 0.0], 'gunmetal', { segments: 10 });
  turret.box([0.2, 0.12, 0.14], [0.26, 0.17, 0.2], 'frame');
  turret.box([0.12, 0.04, 0.02], [0.26, 0.18, 0.125], 'visorRed', { bevel: 0.006 });
  for (const x of mirror) {
    turret.box([0.2, 0.26, 0.4], [x * 0.5, 0.0, -0.1], trim, { bevel: 0.05 });
    turret.cyl(0.13, 0.76, [x * 0.19, 0.05, -0.8], deep, { axis: 'z', segments: 8, phase: 0.5 });
    turret.cyl(0.145, 0.12, [x * 0.19, 0.05, -1.14], 'gunmetal', { axis: 'z', segments: 8, phase: 0.5 });
    turret.cyl(0.075, 0.02, [x * 0.19, 0.05, -1.2], 'visorRed', { axis: 'z', segments: 8 });
  }
  turret.box([0.2, 0.1, 0.5], [0, 0.04, -0.68], 'frame');

  return {
    hull: hull.build(), panels: [panelA.build(), panelB.build()], signal: signal.build(), glow: glow.build(),
    turret: { pivot: [0, 2.07, -0.15], geometry: turret.build(), muzzle: [0.19, 0.05, -1.23] },
    wheels: { geometry: wheel(0.55, 0.4, trim, 'gunmetal', { knobs: 16, cell: 0.16 }), radius: 0.55,
      positions: [[-1.18, 0.55, -1.22, 1], [1.18, 0.55, -1.22, 1], [-1.18, 0.55, 1.24, 0], [1.18, 0.55, 1.24, 0]] },
    legs: null,
    vents: [[0.3, 1.95, 0.9], [-0.5, 1.9, -0.6]], fires: [[-0.6, 1.8, 0.6], [0.7, 1.45, -1.2]],
    top: 2.36, shadow: 1.75, bob: 0.01,
  };
}

// --------------------------------------------------------------- walker ----
function walker(look) {
  const body = paint(look.suit), trim = paint(0x46315a), deep = paint(look.dark, { rough: 0.78 });
  const opts = { cell: 0.18, ground: -Infinity, seed: 31, bevel: 0.05 };
  const hull = new HardSurface(opts), panelA = new HardSurface(opts), panelB = new HardSurface(opts);
  // Core box with a sloped back and a deep front visor recess.
  hull.box([1.96, 1.3, 1.86], [0, 2.74, 0], body, { bevel: 0.14, deform: taperTop(0.9, 0.86) });
  hull.box([1.6, 0.3, 1.6], [0, 2.04, 0], deep, { bevel: 0.08, deform: taperBottom(0.74) });
  hull.cyl(0.34, 0.2, [0, 1.99, 0], 'gunmetal', { segments: 12 });
  // Front armour: brow, cheek plates and the red sensor slit.
  panelB.box([1.6, 0.34, 0.2], [0, 3.16, -1.0], body, { bevel: 0.07, rotation: [-0.12, 0, 0] });
  hull.box([1.2, 0.2, 0.12], [0, 2.92, -0.99], 'dark');
  hull.box([0.94, 0.07, 0.04], [0, 2.92, -1.06], 'visorRed', { bevel: 0.012 });
  panelB.box([1.28, 0.54, 0.17], [0, 2.52, -1.02], trim, { bevel: 0.06, deform: taperBottom(0.7, 1) });
  panelB.bolts([-0.5, -0.17, 0.17, 0.5].map(x => [x, 2.7, -1.115]), 'z', 'steel', 0.035);
  hull.box([1.3, 0.56, 0.1], [0, 2.52, -0.92], 'frame');
  hull.box([0.24, 0.06, 0.03], [0, 2.4, -0.98], 'hazard', { bevel: 0.01 });
  for (const x of mirror) {
    panelB.box([0.34, 0.5, 0.26], [x * 0.84, 2.62, -0.9], body, { bevel: 0.08, rotation: [0, x * 0.35, 0] });
    // Side armour; one flank breaks away first.
    const side = x < 0 ? panelA : hull;
    side.box([0.14, 0.92, 1.3], [x * 1.02, 2.74, 0.1], trim, { bevel: 0.05 });
    side.bolts([[0.32, -0.45], [0.32, 0.65], [-0.32, -0.45], [-0.32, 0.65]].map(([y, z]) => [x * 1.095, 2.74 + y, z]), 'x', 'steel', 0.04);
    side.box([0.05, 0.12, 0.5], [x * 1.1, 2.5, 0.1], 'hazard', { bevel: 0.012 });
    hull.tube([x * 0.98, 2.88, -0.3], [x * 1.16, 2.88, -0.42], 0.16, 'gunmetal', { segments: 10 });
    // Smoke stacks behind the shoulders.
    hull.cyl(0.12, 0.3, [x * 0.66, 3.36, 0.72], 'gunmetal', { segments: 8 });
    hull.cyl(0.08, 0.05, [x * 0.66, 3.52, 0.72], 'dark', { segments: 8 });
    // Grab rails.
    hull.tube([x * 0.62, 3.52, -0.1], [x * 0.62, 3.52, 0.4], 0.03, 'steel');
    // Hoses feeding the rear core.
    hull.tube([x * 0.62, 2.3, 0.86], [x * 0.5, 2.45, 1.14], 0.07, 'rust');
    hull.tube([x * 0.62, 2.3, 0.86], [x * 0.78, 2.2, 0.5], 0.07, 'rust');
  }
  // Cupola with its sensor.
  hull.box([1.02, 0.28, 0.86], [0, 3.55, -0.55], body, { bevel: 0.08, deform: taperTop(0.8) });
  hull.box([0.5, 0.07, 0.05], [0, 3.55, -0.975], 'visorRed', { bevel: 0.012 });
  panelA.box([0.6, 0.07, 0.5], [0, 3.69, -0.5], trim, { bevel: 0.025 });
  // Mortar on the back deck, angled up and forward.
  hull.box([0.58, 0.2, 0.56], [0, 3.52, 0.46], 'frame');
  for (const x of mirror) hull.box([0.08, 0.34, 0.26], [x * 0.24, 3.74, 0.48], 'gunmetal');
  const tilt = [-0.5, 0, 0];
  hull.cyl(0.17, 0.72, [0, 3.84, 0.46], 'gunmetal', { segments: 12, rotation: tilt });
  hull.cyl(0.205, 0.13, [0, 4.12, 0.31], 'frame', { segments: 12, rotation: tilt });
  hull.cyl(0.13, 0.02, [0, 4.19, 0.272], 'dark', { segments: 12, rotation: tilt });
  hull.cyl(0.2, 0.1, [0, 3.7, 0.54], 'steel', { segments: 12, rotation: tilt });
  // Rear core cage around the orange reactor (weak point).
  hull.box([0.9, 0.82, 0.16], [0, 2.7, 1.04], 'frame', { bevel: 0.05 });
  for (const x of mirror) {
    hull.box([0.12, 0.8, 0.3], [x * 0.41, 2.7, 1.24], 'gunmetal', { bevel: 0.04 });
    hull.bolts([[x * 0.41, 3.0, 1.4], [x * 0.41, 2.4, 1.4]], 'z', 'steel', 0.035);
  }
  for (const y of [2.34, 3.06]) hull.box([0.94, 0.12, 0.3], [0, y, 1.24], 'gunmetal', { bevel: 0.04 });
  for (const x of [-0.17, 0, 0.17]) hull.box([0.045, 0.62, 0.045], [x, 2.7, 1.37], 'steel', { bevel: 0.012 });
  // Hip drums.
  for (const x of mirror) for (const z of mirror) {
    hull.cyl(0.2, 0.34, [x * 0.8, 2.15, z * 0.8], 'gunmetal', { axis: 'x', segments: 12 });
    hull.cyl(0.11, 0.06, [x * 0.99, 2.15, z * 0.8], 'steel', { axis: 'x', segments: 8 });
  }

  const signal = new HardSurface({ cell: 0.2, seed: 32 });
  signal.box([0.7, 0.07, 0.05], [0, 3.05, -1.1], paint(0x6b6f72), { bevel: 0.015 });

  const glow = new HardSurface({ cell: 0.1, seed: 33 });
  glow.box([0.68, 0.58, 0.14], [0, 2.7, 1.2], 'coreOrange', { bevel: 0.05 });

  // Both gun pods pitch about the shoulder axle at (0, 2.88, -0.45).
  const pods = new HardSurface({ cell: 0.15, seed: 34, bevel: 0.05 });
  for (const x of mirror) {
    pods.box([0.46, 0.52, 0.96], [x * 1.36, 0, 0.05], body, { bevel: 0.1 });
    pods.box([0.06, 0.3, 0.6], [x * 1.57, 0, 0.1], trim, { bevel: 0.02 });
    pods.box([0.4, 0.1, 0.5], [x * 1.36, 0.23, 0.15], deep, { bevel: 0.03 });
    pods.box([0.36, 0.34, 0.14], [x * 1.36, 0, -0.45], 'frame');
    for (const dx of [-0.09, 0.09]) {
      pods.cyl(0.062, 0.62, [x * 1.36 + dx, -0.02, -0.74], 'gunmetal', { axis: 'z', segments: 8 });
      pods.cyl(0.078, 0.1, [x * 1.36 + dx, -0.02, -1.02], 'steel', { axis: 'z', segments: 8 });
      pods.cyl(0.04, 0.02, [x * 1.36 + dx, -0.02, -1.075], 'dark', { axis: 'z', segments: 8 });
    }
  }

  // Leg segments are built along -Y from their joint; the gait aims them.
  const { hip, knee, ankle } = WALKER_LEGS[0];
  const leg = { upper: Math.hypot(...knee.map((v, i) => v - hip[i])), lower: Math.hypot(...ankle.map((v, i) => v - knee[i])) };
  const upper = new HardSurface({ cell: 0.16, seed: 35, bevel: 0.05 });
  upper.box([0.26, leg.upper * 0.82, 0.34], [0, -leg.upper * 0.5, 0], body, { bevel: 0.08 });
  upper.box([0.32, leg.upper * 0.4, 0.2], [0, -leg.upper * 0.44, -0.12], trim, { bevel: 0.05 });
  upper.tube([0, -0.08, 0.2], [0, -leg.upper * 0.62, 0.2], 0.075, 'gunmetal');
  upper.tube([0, -leg.upper * 0.55, 0.2], [0, -leg.upper * 0.98, 0.1], 0.045, 'steel');
  upper.cyl(0.18, 0.38, [0, -leg.upper, 0], 'gunmetal', { axis: 'x', segments: 12 });
  upper.cyl(0.09, 0.4, [0, -leg.upper, 0], 'steel', { axis: 'x', segments: 8 });
  const lower = new HardSurface({ cell: 0.16, seed: 36, bevel: 0.045 });
  lower.box([0.2, leg.lower * 0.94, 0.2], [0, -leg.lower * 0.5, 0], 'frame', { bevel: 0.04 });
  lower.box([0.3, leg.lower * 0.52, 0.3], [0, -leg.lower * 0.34, 0], body, { bevel: 0.08, deform: taperBottom(0.74) });
  lower.box([0.34, 0.12, 0.34], [0, -leg.lower * 0.17, 0], trim, { bevel: 0.03 });
  for (const x of mirror) {
    lower.tube([x * 0.1, -leg.lower * 0.4, 0.14], [x * 0.1, -leg.lower * 0.78, 0.13], 0.05, 'gunmetal');
    lower.tube([x * 0.1, -leg.lower * 0.72, 0.13], [x * 0.08, -leg.lower * 0.98, 0.04], 0.032, 'steel');
  }
  lower.cyl(0.12, 0.32, [0, -leg.lower, 0], 'steel', { axis: 'x', segments: 10 });
  const foot = new HardSurface({ cell: 0.16, seed: 37, bevel: 0.04, ground: -0.04 });
  // Ankle origin; the pad's underside sits 0.28 below it.
  foot.box([0.32, 0.2, 0.34], [0, -0.1, 0], body, { bevel: 0.07, deform: taperTop(0.7) });
  foot.box([0.54, 0.13, 0.7], [0, -0.21, -0.02], deep, { bevel: 0.045 });
  for (const x of [-0.17, 0, 0.17]) {
    foot.box([0.13, 0.09, 0.14], [x, -0.23, -0.4], 'steel', { bevel: 0.03 });
    foot.box([0.13, 0.09, 0.12], [x, -0.23, 0.36], 'gunmetal', { bevel: 0.03 });
  }

  return {
    hull: hull.build(), panels: [panelA.build(), panelB.build()], signal: signal.build(), glow: glow.build(),
    turret: { pivot: [0, 2.88, -0.45], geometry: pods.build(), muzzle: [1.27, -0.02, -1.1] },
    wheels: null,
    legs: { upper: upper.build(), lower: lower.build(), foot: foot.build(),
      upperLength: leg.upper, lowerLength: leg.lower },
    vents: [[0.66, 3.55, 0.72], [-0.66, 3.55, 0.72]], fires: [[-0.8, 3.3, 0.2], [0.5, 3.4, -0.5]],
    top: 4.22, shadow: 2.0, bob: 0.035,
  };
}

const BUILDERS = { buggy, apc, walker };
const cache = new Map();

/** The shared part geometries and anchors of one vehicle kind. */
export function vehicleModel(kind) {
  const key = Object.hasOwn(BUILDERS, kind) ? kind : 'buggy';
  let model = cache.get(key);
  if (!model) {
    const look = BASTION_ENEMIES[key]?.look ?? { suit: 0x8a8a8a, dark: 0x222222 };
    model = Object.freeze(BUILDERS[key](look));
    cache.set(key, model);
  }
  return model;
}
