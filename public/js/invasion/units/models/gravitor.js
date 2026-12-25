// GRAVITY ENGINE: a drum and a crown with nothing between them but an orange core (weak point), three violet rings turning
// round it on their own axes, and pieces of the ground it has pulled up drifting along. Shut, the core is a dull coal.
import { kit as K } from '../kit.js';

const TAU = Math.PI * 2;
const CORE_Y = 3.1;
/** [radius of the ring, thickness, tilt, turns a second] */
const RINGS = [[2.55, 0.13, 0.35, 0.21], [2.05, 0.11, -0.7, -0.33], [1.6, 0.1, 1.15, 0.5]];
/** Rocks round it: [angle, distance, height, size] */
const ROCKS = [[0.2, 3.2, 1.1, 0.42], [1.5, 2.9, 4.6, 0.3], [2.6, 3.3, 3.4, 0.5], [3.7, 2.9, 0.6, 0.28], [4.6, 3.25, 5.1, 0.36], [5.5, 3, 2.3, 0.33]];

const spokes = (n, fn) => Array.from({ length: n }, (_, i) => { const a = i / n * TAU + TAU / n / 2; return fn(a, Math.sin(a), Math.cos(a)); });

function buildBase(geo) {
  return [
    geo.lathe([[0.001, 0], [0.5, 0], [0.9, 0.35], [1.75, 0.8], [1.9, 1.15], [1.75, 1.5], [1.1, 1.75], [0.8, 2], [0.001, 2.02]], { mat: 'ceramic', seg: 24 }),
    geo.torus(1.82, 0.12, { mat: 'brass', at: [0, 1.15, 0], seg: 32 }),
    geo.torus(1, 0.09, { mat: 'violet', at: [0, 1.82, 0], seg: 26 }),
    geo.torus(0.72, 0.1, { mat: 'violet', at: [0, 0.18, 0], seg: 22 }),
    spokes(6, (a, s, c) => geo.box(0.22, 0.95, 0.42, { mat: 'shade', at: [s * 1.5, 1.12, c * 1.5], rot: [0, a, 0], bevel: 0.06 })),
    spokes(6, (a, s, c) => geo.slit(0.5, 0.12, { mat: 'violet', at: [Math.sin(a + 0.52) * 1.8, 1.32, Math.cos(a + 0.52) * 1.8], rot: [0, a + 0.52, 0], d: 0.14 })),
  ];
}

function buildCrown(geo) {
  return [
    geo.lathe([[0.001, 4.2], [0.8, 4.22], [1.1, 4.45], [1.6, 4.7], [1.68, 4.95], [1.35, 5.2], [0.55, 5.4], [0.34, 5.9], [0.001, 6.4]], { mat: 'ceramic', seg: 24 }),
    geo.torus(1.62, 0.1, { mat: 'brass', at: [0, 4.92, 0], seg: 30 }),
    geo.torus(0.95, 0.09, { mat: 'violet', at: [0, 4.36, 0], seg: 26 }),
    spokes(4, (a, s, c) => geo.tube([s * 1.3, 5.05, c * 1.3], [s * 0.85, 6.1, c * 0.85], 0.12, { mat: 'steel', r2: 0.03, seg: 7 })),
  ];
}

const buildCore = geo => [
  geo.sphere(0.78, { mat: 'core', at: [0, CORE_Y, 0], seg: [20, 14] }),
  geo.cyl(0.14, 2.3, { mat: 'core', at: [0, CORE_Y, 0], seg: 10 }),
];

function buildRing(geo, [r, t]) {
  return [
    geo.torus(r, t, { mat: 'steel', at: [0, CORE_Y, 0], seg: 44 }),
    geo.torus(r + t * 0.75, t * 0.5, { mat: 'violet', at: [0, CORE_Y, 0], seg: 44 }),
    spokes(3, (a, s, c) => geo.box(0.34, 0.3, 0.34, { mat: 'brass', at: [s * r, CORE_Y, c * r], rot: [0, a, 0], bevel: 0.07 })),
  ];
}

const buildRocks = geo => ROCKS.map(([a, d, y, s], i) =>
  geo.box(s * 1.3, s, s * 1.1, { mat: 'dark', tint: 2.2, at: [Math.sin(a) * d, y, Math.cos(a) * d], rot: [i * 0.9, i * 1.7, i * 0.4], bevel: s * 0.28 }));

export default {
  id: 'gravitor',
  deathTime: 2.2,
  build({ geo }) {
    return { parts: [
      { name: 'base', parent: -1, pivot: [0, 1, 0], geometry: buildBase(geo), shadow: true },
      { name: 'core', parent: 0, pivot: [0, CORE_Y, 0], geometry: buildCore(geo), shadow: false },
      { name: 'crown', parent: 0, pivot: [0, 4.9, 0], geometry: buildCrown(geo), shadow: true },
      ...RINGS.map((ring, i) => ({ name: `ring${i}`, parent: 0, pivot: [0, CORE_Y, 0], geometry: buildRing(geo, ring), shadow: false })),
      { name: 'rocks', parent: 0, pivot: [0, CORE_Y, 0], geometry: buildRocks(geo), shadow: false },
    ] };
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE, open = u.state === S.IDLE, dying = u.state === S.DYING;
    const e = dying ? A.smooth(u.stateTime / 1.6) : 0, spin = 1 - e, hurt = 1 - u.hp;
    const bob = 0.22 * Math.sin(t * 0.9) * spin;
    p.move('base', 0, bob - 9 * e * e, 0);
    p.rot('base', 0.5 * e, t * 0.12, 0.35 * e + 0.05 * hurt * Math.sin(t * 9));
    p.move('crown', 0, 0.12 * Math.sin(t * 1.7) * spin - 1.6 * e, 0);
    RINGS.forEach(([, , tilt, turns], i) => {
      const a = t * turns * TAU * (0.6 + 0.9 * hurt);
      p.rot(`ring${i}`, tilt + 0.4 * Math.sin(t * 0.5 + i) + e * (i + 1), a, tilt * 0.6 + e);
      p.glow(`ring${i}`, dying ? 2 * (1 - e) : 1.1 + 0.3 * Math.sin(t * 3 + i * 2) + A.flinch(u));
    });
    p.rot('rocks', 0, t * 0.35, 0.08 * Math.sin(t * 0.7));
    // Under the dome the core is shut away behind the field: a coal. Open, it is the brightest thing there.
    const beat = 1 + 0.12 * Math.sin(t * 6);
    p.scale('core', open ? 1.12 * beat : 0.72);
    p.glow('core', dying ? 3 * (1 - e) : open ? 1.7 + 0.5 * Math.sin(t * 6) + 2 * A.flinch(u) : 0.22);
    p.glow('base', dying ? 1 - e : 1.1);
    p.glow('crown', dying ? 1 - e : 1.1);
  },

  custom() {},
};
