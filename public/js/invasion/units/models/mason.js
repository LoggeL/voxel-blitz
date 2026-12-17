// MASON: the Iron Choir's combat engineer. A stooped walker with a welding hood, a torch for a right hand,
// a clamped armour brick in the left and the burning gas cell on its back, which is the weak point.
import { kit as K } from '../kit.js';

const PI = Math.PI;
const TIP = [0.74, 1.02, -0.98];
const HIP = 0.98;

function buildPelvis(geo) {
  return [
    geo.box(0.66, 0.24, 0.42, { mat: 'steel', at: [0, 1.0, 0.02], bevel: 0.08 }),
    geo.box(0.72, 0.06, 0.46, { mat: 'brass', at: [0, 1.11, 0.02], bevel: 0.015 }),
    geo.plate(0.34, 0.3, 0.06, { at: [0, 0.88, -0.24], bend: 0.6 }),
    geo.cyl(0.11, 0.84, { mat: 'dark', axis: 'x', at: [0, HIP, 0.02], seg: 10 }),
  ];
}

function buildTorso(geo) {
  const g = [
    geo.cyl(0.24, 0.22, { mat: 'dark', at: [0, 1.22, 0], seg: 12 }),
    geo.box(1.0, 0.72, 0.62, { at: [0, 1.66, -0.08], rot: [-0.16, 0, 0], bevel: 0.2, seg: 2 }),
    geo.plate(0.84, 0.52, 0.08, { at: [0, 1.66, -0.45], rot: [-0.16, 0, 0], bend: 0.7 }),
    geo.cross(0.34, { at: [0, 1.66, -0.5], rot: [-0.16, 0, 0], d: 0.04 }),
    geo.box(0.9, 0.07, 0.6, { mat: 'brass', at: [0, 1.36, -0.05], rot: [-0.16, 0, 0], bevel: 0.015 }),
    geo.box(0.5, 0.16, 0.34, { mat: 'steel', at: [0, 2.0, -0.16], rot: [-0.16, 0, 0], bevel: 0.06 }),
    // frame that carries the cell
    geo.box(0.7, 0.66, 0.1, { mat: 'steel', at: [0, 1.66, 0.3], bevel: 0.03 }),
  ];
  for (const s of [-1, 1]) {
    g.push(
      geo.sphere(0.21, { mat: 'ceramic', seg: [12, 6], theta: [0, PI * 0.6], scale: [1.05, 0.9, 1.2], rot: [0, 0, -s * 0.55], at: [s * 0.56, 1.92, -0.08] }),
      geo.slit(0.2, 0.045, { at: [s * 0.3, 1.9, -0.44], rot: [-0.3, 0, 0] }),
      geo.tube([s * 0.2, 1.95, 0.3], [s * 0.3, 2.04, -0.2], 0.04, { mat: 'dark', seg: 6 }),
    );
  }
  return g;
}

function buildHead(geo) {
  return [
    geo.box(0.46, 0.46, 0.5, { at: [0, 2.32, -0.22], rot: [-0.18, 0, 0], bevel: 0.15, seg: 2 }),
    geo.plate(0.42, 0.4, 0.06, { mat: 'steel', at: [0, 2.28, -0.48], rot: [-0.18, 0, 0], bend: 0.8 }),
    geo.slit(0.28, 0.055, { at: [0, 2.35, -0.53], rot: [-0.18, 0, 0], d: 0.06 }),
    geo.box(0.34, 0.035, 0.07, { mat: 'brass', at: [0, 2.43, -0.515], rot: [-0.18, 0, 0], bevel: 0 }),
    geo.cyl(0.07, 0.52, { mat: 'brass', axis: 'x', at: [0, 2.31, -0.18], seg: 8 }),
    geo.cone(0.07, 0.2, { mat: 'brass', at: [0, 2.6, -0.14], seg: 8 }),
  ];
}

function buildCell(geo) {
  const g = [
    geo.capsule(0.23, 0.42, { mat: 'core', at: [0, 1.7, 0.6], seg: 12 }),
    geo.torus(0.255, 0.035, { mat: 'brass', at: [0, 1.48, 0.6], seg: 16, tubeSeg: 3 }),
    geo.torus(0.255, 0.035, { mat: 'brass', at: [0, 1.92, 0.6], seg: 16, tubeSeg: 3 }),
    geo.cyl(0.14, 0.12, { mat: 'brass', at: [0, 2.14, 0.6], seg: 10, bevel: 0.03 }),
    geo.cyl(0.17, 0.12, { mat: 'brass', at: [0, 1.26, 0.6], seg: 10, bevel: 0.03 }),
    geo.tube([0.12, 2.14, 0.6], [0.5, 1.98, 0.16], 0.04, { mat: 'dark', seg: 6 }),
  ];
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * PI * 2 + PI / 4;
    g.push(geo.box(0.05, 0.56, 0.05, { mat: 'brass', at: [Math.sin(a) * 0.27, 1.7, 0.6 + Math.cos(a) * 0.27], rot: [0, a, 0], bevel: 0 }));
  }
  return g;
}

function buildUpperArm(geo, s) {
  return [
    geo.sphere(0.15, { mat: 'brass', at: [s * 0.62, 1.84, -0.08], seg: [10, 6] }),
    geo.limb([s * 0.64, 1.8, -0.08], [s * 0.72, 1.4, -0.14], 0.1, { mat: 'steel', seg: 8 }),
    geo.plate(0.26, 0.34, 0.06, { at: [s * 0.8, 1.62, -0.11], rot: [0, -s * PI / 2, -s * 0.2], bend: 0.9 }),
  ];
}

function buildTorch(geo) {
  return [
    geo.sphere(0.11, { mat: 'brass', at: [0.72, 1.38, -0.14], seg: [10, 6] }),
    geo.limb([0.72, 1.36, -0.16], [0.74, 1.12, -0.52], 0.105, { mat: 'ceramic', seg: 8 }),
    geo.tube([0.74, 1.12, -0.5], [0.74, 1.05, -0.84], 0.055, { mat: 'steel', seg: 8 }),
    geo.cone(0.075, 0.18, { mat: 'brass', axis: 'z', at: [0.74, 1.035, -0.88], rot: [0, PI, 0], seg: 8 }),
    geo.sphere(0.055, { mat: 'flame', at: TIP, scale: [0.8, 0.8, 1.5], seg: [8, 6] }),
    geo.tube([0.64, 1.3, -0.1], [0.66, 1.08, -0.6], 0.03, { mat: 'dark', seg: 5 }),
  ];
}

function buildClamp(geo) {
  return [
    geo.sphere(0.11, { mat: 'brass', at: [-0.72, 1.38, -0.14], seg: [10, 6] }),
    geo.limb([-0.72, 1.36, -0.16], [-0.74, 1.14, -0.5], 0.105, { mat: 'ceramic', seg: 8 }),
    geo.box(0.07, 0.34, 0.2, { mat: 'steel', at: [-0.57, 1.06, -0.62], bevel: 0.02 }),
    geo.box(0.07, 0.34, 0.2, { mat: 'steel', at: [-0.93, 1.06, -0.62], bevel: 0.02 }),
    geo.box(0.42, 0.08, 0.14, { mat: 'steel', at: [-0.75, 1.2, -0.58], bevel: 0.02 }),
    // the armour brick it carries to the work
    geo.box(0.3, 0.26, 0.4, { mat: 'shade', at: [-0.75, 1.02, -0.68], bevel: 0.05 }),
    geo.box(0.31, 0.04, 0.1, { mat: 'brass', at: [-0.75, 1.05, -0.68], bevel: 0 }),
  ];
}

function buildThigh(geo, s) {
  return [
    geo.sphere(0.14, { mat: 'brass', at: [s * 0.33, HIP, 0.02], seg: [10, 6] }),
    geo.limb([s * 0.34, HIP - 0.04, 0], [s * 0.38, 0.54, -0.2], 0.1, { mat: 'steel', seg: 8 }),
    geo.plate(0.26, 0.38, 0.07, { at: [s * 0.37, 0.78, -0.26], rot: [0.4, 0, 0], bend: 0.9 }),
  ];
}

function buildShin(geo, s) {
  return [
    geo.sphere(0.115, { mat: 'brass', at: [s * 0.38, 0.52, -0.2], seg: [10, 6] }),
    geo.limb([s * 0.38, 0.5, -0.19], [s * 0.4, 0.13, 0.08], 0.095, { mat: 'ceramic', r2: 0.075, seg: 8 }),
    geo.box(0.26, 0.14, 0.52, { mat: 'steel', at: [s * 0.41, 0.07, -0.02], bevel: 0.05 }),
    geo.box(0.22, 0.05, 0.2, { mat: 'brass', at: [s * 0.41, 0.155, -0.14], bevel: 0.015 }),
    geo.slit(0.04, 0.16, { at: [s * 0.385, 0.34, -0.14], rot: [-0.62, 0, 0] }),
  ];
}

export default {
  id: 'mason',
  build(kit) {
    const { geo } = kit;
    return { parts: [
      { name: 'pelvis', parent: -1, pivot: [0, HIP, 0], geometry: buildPelvis(geo) },
      { name: 'torso', parent: 0, pivot: [0, 1.14, 0], geometry: buildTorso(geo), shadow: true },
      { name: 'head', parent: 1, pivot: [0, 2.06, -0.16], geometry: buildHead(geo), shadow: true },
      { name: 'cell', parent: 1, pivot: [0, 1.7, 0.36], geometry: buildCell(geo), shadow: true },
      { name: 'armR', parent: 1, pivot: [0.62, 1.84, -0.08], geometry: buildUpperArm(geo, 1) },
      { name: 'torch', parent: 4, pivot: [0.72, 1.38, -0.14], geometry: buildTorch(geo) },
      { name: 'armL', parent: 1, pivot: [-0.62, 1.84, -0.08], geometry: buildUpperArm(geo, -1) },
      { name: 'clamp', parent: 6, pivot: [-0.72, 1.38, -0.14], geometry: buildClamp(geo) },
      { name: 'thighL', parent: 0, pivot: [-0.33, HIP, 0.02], geometry: buildThigh(geo, -1) },
      { name: 'shinL', parent: 8, pivot: [-0.38, 0.52, -0.2], geometry: buildShin(geo, -1), shadow: true },
      { name: 'thighR', parent: 0, pivot: [0.33, HIP, 0.02], geometry: buildThigh(geo, 1) },
      { name: 'shinR', parent: 10, pivot: [0.38, 0.52, -0.2], geometry: buildShin(geo, 1), shadow: true },
    ] };
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE, T = u.stateTime, ts = t + u.seed * 9;
    const g = A.gait(u, 1.5), k = g.k;
    let drop = Math.sin(ts * 1.6) * 0.012 * (1 - k) - 0.03 * k + Math.sin(g.ph * 2) * 0.03 * k;
    let lean = -0.1 * k, twist = g.s * 0.08 * k, roll = g.s * 0.03 * k;
    let headX = Math.sin(ts * 0.9) * 0.04, headY = Math.sin(ts * 0.55) * 0.25 * (1 - k);
    let armR = -g.s * 0.45 * k, torch = 0.1, torchY = 0, armL = g.s * 0.45 * k, clamp = 0.1;
    let thighL = g.s * 0.5 * k, thighR = -g.s * 0.5 * k;
    let shinL = -Math.max(0, g.c) * 0.7 * k, shinR = -Math.max(0, -g.c) * 0.7 * k;
    let flame = 0.35, eyes = 0.9 + 0.1 * Math.sin(ts * 2.2), cell = 1 + 0.15 * Math.sin(ts * 2.6);

    switch (u.state) {
      case S.SPECIAL: {
        // welding: stooped over the work, the torch arm weaving, the brick held in place
        const c = A.smooth(T / 0.45);
        lean = -0.5 * c; drop -= 0.14 * c;
        thighL = 0.35 * c; thighR = 0.35 * c; shinL = -0.6 * c; shinR = -0.6 * c;
        armR = (0.55 + 0.1 * Math.sin(ts * 3.3)) * c; torch = (0.04 + 0.12 * Math.sin(ts * 4.7)) * c; torchY = Math.sin(ts * 2.6) * 0.3 * c;
        armL = 0.8 * c; clamp = 0.35 * c;
        headX = -0.22 * c; headY = Math.sin(ts * 2.6) * 0.1 * c;
        flame = 0.35 + (2.4 + 0.9 * Math.sin(ts * 31)) * c;
        eyes = 1 + 0.8 * c; cell = 1.3 + 0.5 * Math.sin(ts * 7) * c;
        break;
      }
      case S.WINDUP: {
        const c = A.smooth(T / 0.55);
        lean = 0.16 * c; twist = 0.5 * c;
        armR = 2.2 * c; torch = 0.5 * c;
        flame = 0.35 + 2.6 * c; eyes = 1 + 1.2 * c;
        break;
      }
      case S.ATTACK: {
        const c = A.easeOut(T / 0.16), back = 1 - A.smooth((T - 0.22) / 0.3);
        lean = -0.35 * c * back; twist = -0.4 * c * back;
        armR = 0.7 + 1.5 * (1 - c); torch = 0.5 * (1 - c);
        flame = 0.35 + 2 * back; eyes = 1.6;
        break;
      }
      case S.STAGGER: {
        const b = Math.exp(-T * 2.6);
        lean = 0.3 * b; roll = 0.2 * b * Math.sin(T * 10); drop -= 0.12 * b;
        armR = 0.6 * b; armL = 0.6 * b;
        break;
      }
      case S.JUMP: case S.CLIMB:
        armR = 1.9; armL = 1.9; thighL = 0.7; thighR = 0.35; shinL = -1; shinR = -0.7;
        break;
      case S.DYING: {
        const e = A.smooth(T / 0.6);
        drop = -0.55 * e; lean = -1.05 * e; roll = 0.25 * e;
        thighL = 1.05 * e; thighR = 0.8 * e; shinL = -1.9 * e; shinR = -1.6 * e;
        armR = 1.2 * e; armL = 0.5 * e; torch = 0.6 * e; headX = -0.5 * e;
        const fade = 1 - 0.93 * A.smooth((T - 0.2) / 1.2);
        p.glowAll(fade * (T < 1 ? 0.75 + 0.25 * Math.sin(T * 37) : 1));
        flame = 0; eyes = fade; cell = fade * (1 + 1.2 * A.bump(T / 0.5));
        break;
      }
      default: break;
    }
    lean += A.flinch(u) * 0.08;

    p.move('pelvis', 0, drop, 0);
    p.rot('torso', lean, twist, roll);
    p.glow('torso', eyes);
    p.rot('head', headX, headY, 0);
    p.glow('head', eyes);
    p.glow('cell', cell);
    p.rot('armR', armR, 0, 0);
    p.rot('torch', torch, torchY, 0);
    p.glow('torch', flame);
    p.rot('armL', armL, 0, 0);
    p.rot('clamp', clamp, 0, 0);
    p.rot('thighL', thighL, 0, 0);
    p.rot('shinL', shinL, 0, 0);
    p.rot('thighR', thighR, 0, 0);
    p.rot('shinR', shinR, 0, 0);
  },

  // Sparks where the voxels are changing.
  custom(name, args, ctx) {
    const fx = ctx?.fx;
    if (!fx || name !== 'weld') return;
    const [x, y, z] = args;
    if (![x, y, z].every(Number.isFinite)) return;
    fx.sparks(x, y, z, 16, { speed: 5.5 });
    fx.emit('smoke', [x, y, z], { count: 2, scale: 0.55, speed: 0.9 });
    fx.emit('dust', [x, y, z], { count: 3, scale: 0.6, speed: 1.2 });
  },

  // And a steady spray off the torch while it welds.
  frame(u, dt, ctx) {
    const fx = ctx?.fx;
    if (!fx || u.dist > 110 || u.state !== K.anim.STATE.SPECIAL) return;
    const d = u.data;
    d.masonSpark = (d.masonSpark ?? 0) + dt * (u.dist > 55 ? 6 : 14);
    if (d.masonSpark < 1) return;
    d.masonSpark %= 1;
    const at = ctx.partPoint('torch', TIP);
    if (at) fx.sparks(at[0], at[1], at[2], 5, { speed: 4 });
  },
};
