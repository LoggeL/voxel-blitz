// BULWARK: the point defence of a fabricator. A squat ring mount, a ceramic drum that turns with what it
// tracks, four long barrels in a pitching cradle, and the tracking lens (weak point) in a cage on top.
import { kit as K } from '../kit.js';

const PI = Math.PI;
const TRUNNION = [0, 2.62, -0.1];
/** The four muzzles, model space at rest. */
export const MUZZLES = [[-0.42, 2.78, -1.7], [0.42, 2.78, -1.7], [-0.42, 2.46, -1.7], [0.42, 2.46, -1.7]];

function buildBase(geo) {
  const g = [
    geo.cyl(0.92, 0.22, { mat: 'steel', at: [0, 0.11, 0], seg: 24, bevel: 0.05 }),
    geo.lathe([[0.001, 0.2], [0.84, 0.22], [0.62, 0.56], [0.46, 0.7], [0.001, 0.72]], { mat: 'shade', seg: 20 }),
    geo.torus(0.86, 0.04, { mat: 'brass', at: [0, 0.24, 0], seg: 26, tubeSeg: 4 }),
    geo.cyl(0.34, 1.6, { mat: 'steel', at: [0, 1.4, 0], seg: 16 }),
    geo.cyl(0.42, 0.14, { mat: 'brass', at: [0, 1.15, 0], seg: 18, bevel: 0.03 }),
    geo.cyl(0.56, 0.12, { mat: 'dark', at: [0, 2.12, 0], seg: 20, bevel: 0.03 }),
  ];
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * PI * 2 + PI / 4, s = Math.sin(a), c = Math.cos(a);
    g.push(
      geo.box(0.34, 0.3, 0.5, { mat: 'ceramic', at: [s * 0.8, 0.22, c * 0.8], rot: [0.25, a, 0], bevel: 0.07 }),
      geo.tube([s * 0.72, 0.4, c * 0.72], [s * 0.33, 1.1, c * 0.33], 0.07, { mat: 'brass', seg: 7 }),
      geo.plate(0.4, 0.7, 0.07, { at: [s * 0.4, 1.66, c * 0.4], rot: [0, a + PI, 0], bend: 0.9 }),
    );
  }
  return g;
}

function buildHead(geo) {
  const g = [
    geo.lathe([[0.001, 2.18], [0.6, 2.2], [0.7, 2.36], [0.66, 2.74], [0.46, 2.98], [0.001, 3.02]], { mat: 'ceramic', seg: 22 }),
    geo.torus(0.7, 0.04, { mat: 'brass', at: [0, 2.36, 0], seg: 24, tubeSeg: 4 }),
    geo.slit(0.34, 0.06, { at: [0, 2.9, -0.55], rot: [-0.6, 0, 0], d: 0.07 }),
    // the ammunition ring at the back
    geo.cyl(0.34, 0.36, { mat: 'brass', axis: 'z', at: [0, 2.6, 0.68], seg: 16, bevel: 0.04 }),
    geo.cyl(0.13, 0.42, { mat: 'dark', axis: 'z', at: [0, 2.6, 0.69], seg: 10 }),
  ];
  for (const s of [-1, 1]) g.push(
    geo.box(0.16, 0.66, 0.62, { mat: 'shade', at: [s * 0.72, 2.62, -0.08], bevel: 0.06 }),
    geo.slit(0.05, 0.3, { at: [s * 0.81, 2.64, -0.1], rot: [0, PI / 2, 0], d: 0.05 }),
  );
  return g;
}

function buildBarrels(geo) {
  const g = [geo.cyl(0.09, 1.1, { mat: 'brass', axis: 'x', at: TRUNNION, seg: 10 })];
  for (const [x, y, z] of MUZZLES) g.push(
    geo.box(0.17, 0.2, 0.5, { mat: 'steel', at: [x, y, -0.42], bevel: 0.05 }),
    geo.tube([x, y, -0.6], [x, y, z + 0.1], 0.05, { mat: 'steel', seg: 8 }),
    geo.cyl(0.075, 0.24, { mat: 'dark', axis: 'z', at: [x, y, z + 0.12], seg: 9 }),
    geo.cyl(0.04, 0.03, { mat: 'amber', axis: 'z', at: [x, y, z + 0.005], seg: 8 }),
  );
  return g;
}

function buildVents(geo) {
  const g = [];
  for (const s of [-1, 1]) g.push(
    geo.box(0.08, 0.34, 0.44, { mat: 'flame', at: [s * 0.5, 2.98, 0.26], rot: [0, 0, s * 0.5], bevel: 0 }),
    geo.box(0.05, 0.4, 0.5, { mat: 'steel', at: [s * 0.56, 3.02, 0.26], rot: [0, 0, s * 0.5], bevel: 0.015 }),
  );
  return g;
}

function buildLens(geo) {
  const g = [
    geo.cyl(0.2, 0.16, { mat: 'steel', at: [0, 3.08, 0], seg: 14 }),
    geo.sphere(0.32, { mat: 'core', at: [0, 3.46, 0], seg: [18, 12] }),
    geo.torus(0.38, 0.035, { mat: 'brass', axis: 'x', at: [0, 3.46, 0], seg: 22, tubeSeg: 4 }),
    geo.torus(0.38, 0.035, { mat: 'brass', at: [0, 3.46, 0], seg: 22, tubeSeg: 4 }),
    geo.cyl(0.03, 0.4, { mat: 'brass', at: [0, 3.98, 0], seg: 6 }),
  ];
  return g;
}

export default {
  id: 'bulwark',
  deathTime: 1.5,
  build({ geo }) {
    return { parts: [
      { name: 'base', parent: -1, pivot: [0, 0, 0], geometry: buildBase(geo), shadow: true },
      { name: 'head', parent: 0, pivot: [0, 2.12, 0], geometry: buildHead(geo), shadow: true },
      { name: 'barrels', parent: 1, pivot: TRUNNION.slice(), geometry: buildBarrels(geo), shadow: true },
      { name: 'vents', parent: 1, pivot: [0, 2.9, 0.26], geometry: buildVents(geo), shadow: false },
      { name: 'lens', parent: 1, pivot: [0, 3.05, 0], geometry: buildLens(geo), shadow: false },
    ] };
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE, T = u.stateTime, ts = t + u.seed * 7;
    let yaw = u.aimYaw, pitch = u.aimPitch, kick = 0, sink = 0, lift = 0, vents = 0;
    let lens = 1 + 0.12 * Math.sin(ts * 3), bore = 0.4, eyes = 1, tiltX = 0, tiltZ = 0;
    switch (u.state) {
      case S.SPECIAL: {
        const up = A.smooth(T / 1.2);
        sink = 1.45 * (1 - up);
        pitch = pitch * A.smooth((T - 1.1) / 0.6) - 0.9 * (1 - up);
        lens = 0.1 + 1.4 * A.smooth((T - 1.4) / 0.4);
        eyes = 0.2 + up;
        break;
      }
      case S.WINDUP:
        lens = 2.2 + 0.6 * Math.sin(T * 50);
        bore = 2.4; eyes = 2;
        break;
      case S.ATTACK:
        kick = 0.34 * Math.exp(-T * 9);
        bore = 0.6 + 4 * Math.exp(-T * 7);
        lens = 1.8; eyes = 1.6;
        break;
      case S.SPECIAL2:
        // Reloading: barrels down, vents open and glowing, the lens dark.
        vents = A.smooth(T / 0.3) * (1 - A.smooth((T - 4.2) / 0.4));
        lens = 0.25; bore = 0.4 + 1.6 * Math.exp(-T * 1.2); eyes = 0.35;
        lift = -0.1 * vents;
        break;
      case S.STAGGER:
        // Jammed: the head hangs and jerks, the lens flickers.
        yaw += 0.5 * Math.sin(T * 7) * Math.exp(-T * 0.6);
        tiltX = 0.14; tiltZ = 0.12 * Math.sin(T * 5);
        lens = Math.sin(T * 41) > 0.2 ? 1.6 : 0.05;
        eyes = 0.3;
        break;
      case S.DYING: {
        const e = A.smooth(T / 0.8);
        tiltX = 0.4 * e; tiltZ = -0.5 * e; lift = -0.35 * e; pitch = -0.5 * e;
        lens = bore = eyes = 0.05 + 2 * (1 - e) * (Math.sin(T * 47) > 0 ? 1 : 0);
        break;
      }
      default: break;
    }
    p.rot('head', tiltX, yaw, tiltZ);
    p.move('head', 0, lift - sink, 0);
    p.rot('barrels', pitch, 0, 0);
    p.move('barrels', 0, -kick * Math.sin(pitch), kick * Math.cos(pitch));
    p.move('vents', 0, 0.22 * vents, 0);
    p.glow('vents', 0.1 + 1.6 * vents);
    p.glow('barrels', bore);
    p.glow('head', eyes);
    p.glow('lens', lens + A.flinch(u) * 2);
  },

  custom() {},

  // Smoke off the open vents while it reloads, sparks while it is jammed.
  frame(u, dt, ctx) {
    const fx = ctx?.fx, S = K.anim.STATE;
    if (!fx || u.dist > 130 || (u.state !== S.SPECIAL2 && u.state !== S.STAGGER)) return;
    const d = u.data;
    d.puffAt = (d.puffAt ?? 0) - dt;
    if (d.puffAt > 0) return;
    d.puffAt = 0.16;
    const jammed = u.state === S.STAGGER, at = ctx.partPoint(jammed ? 'lens' : 'vents', jammed ? [0, 3.46, 0] : [0, 3.3, 0.3]);
    if (!at) return;
    if (jammed) fx.sparks(at[0], at[1], at[2], 4, { speed: 5, size: 0.8, life: 0.3 });
    else fx.emit('smoke', at, { count: 1, scale: 0.55 });
  },
};
