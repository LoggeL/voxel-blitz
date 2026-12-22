// ROSARY: one bead of the chain. A bone-ceramic ball of two halves with gunmetal cleats and brass caps rolls inside a
// yoke that stays level; the coupling at the back of the yoke holds the cable (drawn by extras/bestiary/cables.js).
// The bead in front (mark A) wears a brass prow with a lamp. Squeezing a tower or lying dazed the halves come apart
// and show the burning seam between them; torn loose (mark B) the seam runs white hot.
// Rig: roll > (left half, right half, seam); yoke > (link, prow).
import { kit as K } from '../kit.js';
import { BEAD_RADIUS, MARK_A, MARK_B } from '../../../../../shared/invasion/extras/bestiary.js';

const { deepen } = K;
const A = K.anim, S = A.STATE, PI = Math.PI;
const R = BEAD_RADIUS, Y = R;

function build(kit) {
  const { geo, merge, mirror } = kit;

  // The right half, cut along x = 0.03.
  const half = [
    geo.sphere(R, { mat: 'ceramic', at: [0, Y, 0], rot: [0, 0, -PI / 2], seg: [28, 9], theta: [0, PI / 2 - 0.05] }),
    geo.sphere(R * 0.93, { mat: 'dark', at: [0.005, Y, 0], rot: [0, 0, -PI / 2], seg: [22, 6], theta: [0, PI / 2] }),
    // cleats across the tread, two rows out of step
    Array.from({ length: 12 }, (_, i) => {
      const a = i / 12 * PI * 2, c = Math.cos(a), s = Math.sin(a);
      return geo.box(0.24, 0.075, 0.13, { mat: 'steel', at: [0.18, Y + c * R * 0.965, s * R * 0.965], rot: [a, 0, 0], bevel: 0.028 });
    }),
    Array.from({ length: 8 }, (_, i) => {
      const a = (i + 0.5) / 8 * PI * 2, r = R * 0.78;
      return geo.sphere(0.052, { mat: 'brass', at: [R * 0.63, Y + Math.cos(a) * r, Math.sin(a) * r], seg: [8, 6] });
    }),
    geo.torus(R * 0.86, 0.026, { axis: 'x', at: [R * 0.51, Y, 0], seg: 30, tubeSeg: 5 }),
    geo.torus(R * 0.985, 0.028, { axis: 'x', at: [0.055, Y, 0], seg: 36, tubeSeg: 5 }),
    // hub cap: a small rose window
    geo.cyl(0.25, 0.09, { mat: 'brass', axis: 'x', at: [R * 0.95, Y, 0], seg: 20, bevel: 0.03 }),
    geo.cyl(0.19, 0.1, { mat: 'dark', axis: 'x', at: [R * 0.955, Y, 0], seg: 18 }),
    Array.from({ length: 6 }, (_, i) => {
      const a = i / 6 * PI * 2;
      return deepen(geo.sphere(0.042, { mat: 'amber', at: [R * 0.955 + 0.05, Y + Math.cos(a) * 0.115, Math.sin(a) * 0.115], scale: [0.5, 1, 1], seg: [7, 5] }), 0.7);
    }),
    geo.sphere(0.06, { mat: 'brass', at: [R * 0.955 + 0.045, Y, 0], seg: [9, 6] }),
  ];
  const seam = [
    deepen(geo.cyl(R * 0.9, 0.1, { mat: 'core', axis: 'x', at: [0, Y, 0], seg: 30 }), 0.6),
    geo.cyl(0.11, 0.5, { mat: 'brass', axis: 'x', at: [0, Y, 0], seg: 12 }),
    Array.from({ length: 6 }, (_, i) => geo.box(0.12, 0.1, 0.1, { mat: 'brass', at: [0, Y + Math.cos(i / 6 * PI * 2) * R * 0.86, Math.sin(i / 6 * PI * 2) * R * 0.86], rot: [i / 6 * PI * 2, 0, 0], bevel: 0.03 })),
  ];

  // The yoke: two arms from the hubs to an eye in front and one behind, above the rolling ball's equator.
  const arm = s => [
    geo.cyl(0.13, 0.07, { mat: 'steel', axis: 'x', at: [s * (R + 0.1), Y, 0], seg: 16, bevel: 0.02 }),
    geo.torus(R + 0.1, 0.042, { mat: 'steel', arc: PI / 2, at: [0, Y, 0], rot: [0, s > 0 ? 0 : PI / 2, 0], seg: 12, tubeSeg: 6 }),
    geo.torus(R + 0.1, 0.042, { mat: 'steel', arc: PI / 2, at: [0, Y, 0], rot: [0, s > 0 ? -PI / 2 : PI, 0], seg: 12, tubeSeg: 6 }),
  ];
  const yoke = [
    arm(1), arm(-1),
    geo.box(0.22, 0.16, 0.12, { mat: 'steel', at: [0, Y, -(R + 0.11)], bevel: 0.035 }),
    geo.torus(0.075, 0.028, { axis: 'x', at: [0, Y, -(R + 0.2)], seg: 14, tubeSeg: 6 }),
    geo.box(0.22, 0.16, 0.12, { mat: 'steel', at: [0, Y, R + 0.11], bevel: 0.035 }),
  ];
  const link = [
    geo.torus(0.1, 0.034, { axis: 'x', at: [0, Y, R + 0.24], seg: 16, tubeSeg: 6 }),
    geo.cyl(0.075, 0.2, { mat: 'brass', axis: 'z', at: [0, Y, R + 0.16], seg: 12, bevel: 0.02 }),
    deepen(geo.torus(0.082, 0.022, { mat: 'amber', axis: 'z', at: [0, Y, R + 0.2], seg: 14, tubeSeg: 5 }), 0.8),
  ];
  const prow = [
    geo.plate(0.62, 0.42, 0.06, { mat: 'brass', at: [0, Y + 0.02, -(R + 0.3)], bend: 1.7 }),
    geo.plate(0.66, 0.07, 0.09, { mat: 'steel', at: [0, Y + 0.24, -(R + 0.29)], bend: 1.7 }),
    geo.plate(0.66, 0.07, 0.09, { mat: 'steel', at: [0, Y - 0.2, -(R + 0.29)], bend: 1.7 }),
    [-0.18, 0, 0.18].map(x => geo.cone(0.05, 0.26, { mat: 'brass', axis: 'z', at: [x, Y + 0.02, -(R + 0.42) + Math.abs(x) * 0.35], rot: [0, PI, 0], seg: 9 })),
    geo.cyl(0.12, 0.16, { mat: 'steel', axis: 'z', at: [0, Y + 0.42, -(R + 0.16)], seg: 14, bevel: 0.03 }),
    deepen(geo.cyl(0.09, 0.17, { mat: 'amber', axis: 'z', at: [0, Y + 0.42, -(R + 0.175)], seg: 12 }), 0.8),
    geo.limb([0, Y + 0.32, -(R + 0.1)], [0, Y + 0.08, -(R + 0.12)], 0.045, { mat: 'steel', seg: 7 }),
  ];
  const right = merge(half);
  return { parts: [
    { name: 'seam', parent: -1, pivot: [0, Y, 0], geometry: merge(seam), shadow: false },
    { name: 'halfR', parent: 0, pivot: [0, Y, 0], geometry: right, shadow: true },
    { name: 'halfL', parent: 0, pivot: [0, Y, 0], geometry: mirror(right), shadow: true },
    { name: 'yoke', parent: -1, pivot: [0, Y, 0], geometry: merge(yoke) },
    { name: 'link', parent: 3, pivot: [0, Y, R + 0.16], geometry: merge(link) },
    { name: 'prow', parent: 3, pivot: [0, Y, -(R + 0.12)], geometry: merge(prow) },
  ] };
}

function pose(p, u, t) {
  // Without a row (the codex) it is the one that leads.
  const flags = u.flags ?? MARK_A, d = u.data, dt = A.clamp01(t - (d.t ?? t));
  d.t = t;
  const open = u.state === S.SPECIAL ? 0.75 + 0.25 * Math.sin(t * 9 + u.seed * 6) : u.state === S.STAGGER ? 1 : u.state === S.WINDUP ? 0.3 : 0;
  d.open = (d.open ?? 0) + (open - (d.open ?? 0)) * Math.min(1, dt * 7);
  // Winding up it spins on the spot.
  d.spin = (d.spin ?? 0) + (u.state === S.WINDUP ? 16 * A.clamp01(u.stateTime / 0.6) * dt : 0);
  const roll = -(u.walk / R + d.spin) + u.seed * PI * 2, shake = u.state === S.WINDUP ? 0.02 * Math.sin(t * 70) : 0;
  p.rot('seam', roll, 0, 0);
  const gap = 0.015 + 0.13 * d.open;
  p.move('halfR', gap, 0, 0); p.move('halfL', -gap, 0, 0);
  p.glow('seam', (flags & MARK_B ? 2.6 : 0.6) + 1.3 * d.open);
  if (!(flags & MARK_A)) p.hide('prow');
  p.glow('prow', u.state === S.WINDUP || u.state === S.ATTACK ? 3 : 1.1);
  p.move('seam', shake, Math.abs(shake), 0); p.move('yoke', shake, 0, 0);
  p.rot('yoke', 0.05 * Math.sin(t * 5 + u.seed * 30) * A.clamp01(u.speed / 3), 0, 0);
  if (u.state === S.STAGGER) p.rot('yoke', 0.12 * Math.sin(t * 3 + u.seed * 9), 0, 0.2 * Math.sin(t * 2.1));
  if (u.state === S.DYING) {
    const k = A.clamp01(u.stateTime / 0.3);
    p.move('halfR', gap + 0.4 * k, 0, 0); p.move('halfL', -gap - 0.4 * k, 0, 0);
    p.glow('seam', 2 + 7 * k); p.scale('seam', 1 + 0.12 * k);
  }
}

export default {
  id: 'rosary',
  build,
  pose,
  deathTime: 0.3,
  breaks: { link: ['link'] },
  // Its effects belong to the chain (extras/bestiary).
  custom() {},
  // A ball has no weight to shift, no feet to plant and no way to flinch.
  motion: { sway: [], lean: 0, hit: 0, blend: 0, fall: null, free: ['seam', 'halfL', 'halfR', 'yoke'] },
};
