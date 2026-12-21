// AEGIS PYLON: a mast on three claws with an open coil in the middle, where the power for the dome runs
// (weak point), and a crown of four emitter horns that folds open when it is put down.
import { kit as K } from '../kit.js';

const PI = Math.PI;
const HORNS = [0, 1, 2, 3].map(i => {
  const a = i / 4 * PI * 2 + PI / 4;
  return { name: `horn${i}`, s: Math.sin(a), c: Math.cos(a), a };
});

function buildBase(geo) {
  const g = [
    geo.lathe([[0.001, 0], [0.74, 0], [0.7, 0.24], [0.52, 0.4], [0.46, 1.1], [0.56, 1.22], [0.56, 1.36], [0.001, 1.38]], { mat: 'shade', seg: 18 }),
    geo.torus(0.6, 0.05, { mat: 'brass', at: [0, 0.4, 0], seg: 22, tubeSeg: 4 }),
    geo.torus(0.55, 0.05, { mat: 'brass', at: [0, 1.29, 0], seg: 20, tubeSeg: 4 }),
    geo.cyl(0.42, 0.34, { mat: 'steel', at: [0, 1.5, 0], seg: 16 }),
  ];
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * PI * 2 + PI, s = Math.sin(a), c = Math.cos(a);
    g.push(
      geo.tube([s * 0.4, 0.95, c * 0.4], [s * 0.92, 0.16, c * 0.92], 0.12, { mat: 'steel', r2: 0.09, seg: 8 }),
      geo.box(0.34, 0.2, 0.42, { mat: 'ceramic', at: [s * 0.92, 0.1, c * 0.92], rot: [0, a, 0], bevel: 0.06 }),
      geo.box(0.3, 0.62, 0.12, { mat: 'ceramic', at: [s * 0.54, 0.82, c * 0.54], rot: [0.22, a, 0], bevel: 0.05 }),
      geo.slit(0.07, 0.4, { at: [s * 0.615, 0.84, c * 0.615], rot: [0.22, a, 0], d: 0.05 }),
    );
  }
  return g;
}

function buildCage(geo) {
  const g = [
    geo.cyl(0.5, 0.1, { mat: 'brass', at: [0, 1.72, 0], seg: 20, bevel: 0.03 }),
    geo.cyl(0.5, 0.12, { mat: 'brass', at: [0, 2.8, 0], seg: 20, bevel: 0.03 }),
  ];
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * PI * 2, s = Math.sin(a) * 0.45, c = Math.cos(a) * 0.45;
    g.push(geo.tube([s, 1.72, c], [s, 2.8, c], 0.045, { mat: 'steel', seg: 6 }));
  }
  return g;
}

function buildCoil(geo) {
  const g = [geo.cyl(0.17, 1.0, { mat: 'core', at: [0, 2.26, 0], seg: 14 })];
  for (let i = 0; i < 4; i++) g.push(geo.torus(0.3, 0.055, { mat: 'core', at: [0, 1.92 + i * 0.23, 0], seg: 20, tubeSeg: 6 }));
  return g;
}

function buildCrown(geo) {
  return [
    geo.lathe([[0.001, 2.84], [0.5, 2.86], [0.42, 3.05], [0.24, 3.18], [0.2, 3.7], [0.001, 3.72]], { mat: 'ceramic', seg: 18 }),
    geo.torus(0.26, 0.045, { mat: 'brass', at: [0, 3.2, 0], seg: 16, tubeSeg: 4 }),
    geo.sphere(0.24, { mat: 'amber', at: [0, 3.92, 0], seg: [14, 10] }),
    geo.torus(0.29, 0.03, { mat: 'brass', at: [0, 3.92, 0], seg: 18, tubeSeg: 4 }),
  ];
}

const horn = (geo, H) => {
  const at = (r, y) => [H.s * r, y, H.c * r];
  return [
    geo.tube(at(0.3, 2.98), at(0.6, 3.45), 0.085, { mat: 'steel', r2: 0.075, seg: 7 }),
    geo.tube(at(0.6, 3.45), at(0.5, 4.2), 0.1, { mat: 'ceramic', r2: 0.05, seg: 7 }),
    geo.tube(at(0.5, 4.2), at(0.36, 4.55), 0.045, { mat: 'amber', r2: 0.015, seg: 6 }),
  ];
};

export default {
  id: 'aegis',
  deathTime: 1.6,
  build({ geo }) {
    return { parts: [
      { name: 'base', parent: -1, pivot: [0, 0, 0], geometry: buildBase(geo), shadow: true },
      { name: 'cage', parent: 0, pivot: [0, 1.7, 0], geometry: buildCage(geo), shadow: true },
      { name: 'coil', parent: 1, pivot: [0, 2.26, 0], geometry: buildCoil(geo), shadow: false },
      { name: 'crown', parent: 1, pivot: [0, 2.84, 0], geometry: buildCrown(geo), shadow: true },
      ...HORNS.map(H => ({ name: H.name, parent: 3, pivot: [H.s * 0.3, 2.98, H.c * 0.3], geometry: horn(geo, H), shadow: true })),
    ] };
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE, T = u.stateTime, ts = t + u.seed * 7;
    let up = 1, open = 1, coil = 1.1 + 0.25 * Math.sin(ts * 5), lamp = 1 + 0.2 * Math.sin(ts * 2.2), tilt = 0, sink = 0;
    if (u.state === S.SPECIAL) {
      up = A.smooth(T / 1.1);
      open = A.easeOut((T - 1) / 0.9);
      coil = 0.05 + 1.6 * A.smooth((T - 1.7) / 0.6);
      lamp = 0.1 + A.smooth((T - 1.7) / 0.6);
    } else if (u.state === S.DYING) {
      const e = A.smooth(T / 1.1);
      tilt = 0.55 * e; sink = 0.25 * e; open = 1 - 1.4 * e;
      coil = lamp = Math.random() < 0.4 ? 2.4 * (1 - e) : 0.1;
    }
    coil += A.flinch(u) * 2.5;
    p.rot('cage', tilt, 0, tilt * 0.4);
    p.move('cage', 0, -1.5 * (1 - up) - sink, 0);
    // The coil turns while there is power in it.
    p.rot('coil', 0, ts * 2.4, 0);
    p.glow('coil', coil);
    p.glow('crown', lamp);
    p.glow('base', 0.7 * lamp);
    for (const H of HORNS) {
      const a = (1 - open) * 0.62;
      p.rot(H.name, -H.c * a, 0, H.s * a);
      p.glow(H.name, lamp * 1.3);
    }
  },

  custom() {},

  // Sparks jump out of a coil that is being shot to pieces.
  frame(u, dt, ctx) {
    if (!ctx?.fx || u.dist > 90 || u.hp > 0.55) return;
    const d = u.data;
    d.sparkAt = (d.sparkAt ?? 0) - dt;
    if (d.sparkAt > 0) return;
    d.sparkAt = 0.25 + u.hp * 0.9;
    const at = ctx.partPoint('coil', [0, 2.3, 0]);
    if (at) ctx.fx.sparks(at[0], at[1], at[2], 5, { speed: 5, size: 0.8, life: 0.35 });
  },
};
