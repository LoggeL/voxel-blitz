// MIMIC: one of your own pieces with a mouth. Two looks share one rig: the olive ammo crate (as fx/defences.js builds
// it) and a two-metre stretch of sandbags (as fx/structures.js stacks them, mark B). Inside: a burning throat, a ring of
// bone teeth and four jointed legs that unfold sideways out of the bottom.
// Rig: low > (lid, bags below, throat, tongue); lid > (bags above, upper teeth); four legs of two bones hang from low.
// Authored on its legs. Folded up (mark A) the whole thing comes down 0.66 m, the legs go in and the mouth shuts, but
// for a crack that opens every few seconds: that, the slow breath and the crooked stand are what gives it away.
import { kit as K } from '../kit.js';
import { P, box as pbox, tube as ptube } from '../../fx/defence-kit.js';
import { MARK_A, MARK_B } from '../../../../../shared/invasion/extras/bestiary.js';

const { deepen, THREE } = K;
const A = K.anim, S = A.STATE, PI = Math.PI;
const UP = 0.66, SEAM = 0.78;
const LEGS = [['legFL', 'shinFL', -1, -1, 0], ['legFR', 'shinFR', 1, -1, PI], ['legBL', 'shinBL', -1, 1, PI], ['legBR', 'shinBR', 1, 1, 0]];

/** Sand-coloured cloth: the kit has no such material. */
function sand(geometry, hex, k) {
  const c = new THREE.Color(hex), color = geometry.getAttribute('color'), surf = geometry.getAttribute('surf');
  for (let i = 0; i < color.count; i++) { color.setXYZ(i, c.r * k, c.g * k, c.b * k); surf.setXYZW(i, 0.97, 0, 0, 0); }
  return geometry;
}

function build(kit) {
  const { geo, merge, mirror } = kit;
  const at = (x, y, z) => ({ at: [x, y + UP, z] });

  // ---- the crate, cut at its dark band
  const low = [
    pbox(P.olive, 2.1, SEAM, 1.12, { ...at(0, SEAM / 2, 0), bevel: 0.1, seg: 2 }),
    pbox(P.oliveDark, 2.16, 0.1, 1.18, { ...at(0, 0.08, 0), bevel: 0.03 }),
    pbox(P.oliveDark, 2.16, 0.045, 1.18, { ...at(0, SEAM - 0.022, 0), bevel: 0.02 }),
    [-0.72, 0.72].map(x => pbox(P.oliveDark, 0.14, SEAM, 1.19, { ...at(x, SEAM / 2, 0), bevel: 0.04 })),
    [-1, 1].map(s => [
      pbox(P.cross, 0.46, 0.14, 0.04, { ...at(0, 0.45, s * 0.575), bevel: 0.015 }),
      pbox(P.cross, 0.14, 0.46, 0.04, { ...at(0, 0.45, s * 0.575), bevel: 0.015 }),
    ]),
  ];
  const lid = [
    pbox(P.olive, 2.1, 1.07 - SEAM, 1.12, { ...at(0, (1.07 + SEAM) / 2, 0), bevel: 0.1, seg: 2 }),
    pbox(P.oliveDark, 2.16, 0.045, 1.18, { ...at(0, SEAM + 0.022, 0), bevel: 0.02 }),
    [-0.72, 0.72].map(x => [
      pbox(P.oliveDark, 0.14, 1.1 - SEAM, 1.19, { ...at(x, (1.1 + SEAM) / 2, 0), bevel: 0.04 }),
      [-1, 1].map(s => pbox(P.brass, 0.14, 0.2, 0.07, { ...at(x, 0.8, s * 0.62), bevel: 0.02 })),
    ]),
    pbox(P.cross, 0.6, 0.04, 0.18, { ...at(0, 1.075, 0), bevel: 0.015 }),
    pbox(P.cross, 0.18, 0.04, 0.6, { ...at(0, 1.075, 0), bevel: 0.015 }),
    // The aerial it grew is a little too short, and bent.
    ptube(P.gun, [0.92, 1.0 + UP, 0.4], [0.95, 1.36 + UP, 0.38], 0.025),
    ptube(P.gun, [0.95, 1.36 + UP, 0.38], [0.82, 1.62 + UP, 0.3], 0.022),
  ];

  // ---- the sandbags: two rows below, the rest above the mouth
  const tones = [0xa08c5e, 0x8d7a4f, 0xb9a374], CORE = [0.12, 0.34, 0.56];
  const bag = (x, h, z, i, roll = 0) => sand(geo.sphere(0.5, { scale: [0.62, 0.35, 0.5], at: [x, h + 0.165 + UP, z], rot: [0, 0, roll], seg: [10, 6] }), tones[(i * 7) % 3], 0.7 + (i % 4) * 0.04);
  const row = (h, off, z, n = 4) => Array.from({ length: n }, (_, i) => bag(-0.75 + i * 0.5 + off, h, z, i + Math.round(h * 9) + (z > 0 ? 2 : 0), 0.04 * ((i % 3) - 1)));
  const bagsLow = [row(0, 0, -0.49), row(0, 0, 0.49), row(0.33, 0.12, -0.49), row(0.33, -0.1, 0.49),
    CORE.map(h => sand(geo.box(1.98, 0.2, 0.98, { at: [0, h + UP, 0], bevel: 0.03 }), 0x5a3d22, 0.62)), sand(geo.box(1.9, 0.66, 0.92, { at: [0, 0.33 + UP, 0], bevel: 0.03 }), 0x2c1d10, 0.7)];
  const bagsTop = [row(0.67, 0, -0.49), row(0.67, 0.06, 0.49), row(0.93, 0.1, 0, 4),
    sand(geo.box(1.98, 0.2, 0.98, { at: [0, 0.89 + UP, 0], bevel: 0.03 }), 0x5a3d22, 0.62), sand(geo.box(1.9, 0.18, 0.92, { at: [0, 0.8 + UP, 0], bevel: 0.03 }), 0x2c1d10, 0.7)];

  // ---- what is inside
  const Z = 0.45, mouth = SEAM + UP;
  const throat = [
    deepen(geo.box(1.62, 0.12, 0.66, { mat: 'core', at: [0, mouth - 0.03, 0.02], bevel: 0.05 }), 0.5),
    deepen(geo.sphere(0.42, { mat: 'core', at: [0, mouth - 0.06, 0.05], scale: [1.7, 0.42, 0.76], seg: [18, 8] }), 0.7),
    Array.from({ length: 13 }, (_, i) => geo.cone(0.062, 0.2 + (i % 3) * 0.05, { mat: 'ceramic', at: [-0.9 + i * 0.15, mouth + 0.07, -Z], rot: [0.18, 0, 0], seg: 6 })),
    [-1, 1].map(s => [-0.3, -0.08, 0.14].map((z, i) => geo.cone(0.055, 0.2, { mat: 'ceramic', at: [s * 0.96, mouth + 0.06, z], rot: [0, 0, s * -0.16], seg: 6, scale: 1 - i * 0.14 }))),
    geo.box(1.96, 0.07, 0.1, { mat: 'shade', at: [0, mouth - 0.02, -Z + 0.02], bevel: 0.03 }),
  ];
  const teeth = [
    Array.from({ length: 12 }, (_, i) => geo.cone(0.062, 0.22 + ((i + 1) % 3) * 0.05, { mat: 'ceramic', at: [-0.825 + i * 0.15, mouth - 0.07, -Z - 0.005], rot: [PI - 0.18, 0, 0], seg: 6 })),
    geo.box(1.96, 0.07, 0.1, { mat: 'shade', at: [0, mouth + 0.045, -Z + 0.02], bevel: 0.03 }),
    geo.box(1.7, 0.05, 0.8, { mat: 'dark', at: [0, mouth + 0.03, 0.02], bevel: 0.02 }),
    // two lamps under the lid look out once it is open
    [-1, 1].map(s => deepen(geo.sphere(0.075, { mat: 'amber', at: [s * 0.42, mouth + 0.04, -Z + 0.12], seg: [10, 7] }), 0.8)),
  ];
  const tongue = [
    geo.limb([0, mouth, 0.1], [0, mouth + 0.05, -0.3], 0.085, { mat: 'dark', r2: 0.075, seg: 9 }),
    geo.limb([0, mouth + 0.05, -0.3], [0, mouth + 0.02, -0.66], 0.075, { mat: 'dark', r2: 0.05, seg: 9 }),
    [0, 1, 2, 3].map(i => geo.torus(0.082 - i * 0.007, 0.014, { axis: 'z', at: [0, mouth + 0.03 + Math.sin(i) * 0.015, -0.08 - i * 0.16], seg: 11, tubeSeg: 4 })),
    geo.cone(0.05, 0.16, { mat: 'brass', axis: 'z', at: [0, mouth + 0.015, -0.76], rot: [0, PI, 0], seg: 8 }),
  ];

  // ---- a leg, right front: hip under the edge, knee out and up, a spike for a foot
  const thigh = z => merge([
    geo.sphere(0.12, { mat: 'steel', at: [0.82, 0.76, z], seg: [10, 7] }),
    geo.limb([0.84, 0.76, z], [1.22, 0.94, z * 1.35], 0.07, { mat: 'dark', seg: 8 }),
    geo.limb([0.95, 0.84, z * 1.1], [1.16, 0.93, z * 1.28], 0.105, { mat: 'ceramic', r2: 0.085, seg: 10 }),
    geo.cyl(0.095, 0.16, { mat: 'brass', axis: 'z', at: [1.22, 0.94, z * 1.35], seg: 12 }),
  ]);
  const shin = z => merge([
    geo.limb([1.22, 0.94, z * 1.35], [1.3, 0.42, z * 1.45], 0.058, { mat: 'steel', r2: 0.045, seg: 8 }),
    geo.limb([1.235, 0.84, z * 1.36], [1.285, 0.52, z * 1.42], 0.09, { mat: 'ceramic', r2: 0.06, seg: 10 }),
    geo.cone(0.06, 0.46, { mat: 'steel', at: [1.315, 0.23, z * 1.47], rot: [PI, 0, 0.04], seg: 8 }),
    geo.torus(0.055, 0.015, { at: [1.305, 0.42, z * 1.45], seg: 11, tubeSeg: 4 }),
  ]);
  const legs = LEGS.flatMap(([upper, lower, side, fore]) => {
    const z = fore * 0.36, u = thigh(z), l = shin(z);
    return [
      { name: upper, parent: 0, pivot: [side * 0.82, 0.76, z], geometry: side > 0 ? u : mirror(u) },
      { name: lower, parent: upper, pivot: [side * 1.22, 0.94, z * 1.35], geometry: side > 0 ? l : mirror(l) },
    ];
  });

  const parts = [
    // The root carries the crate's lower half; a hidden parent would hide everything, so the sandbags get their own parts.
    { name: 'hull', parent: -1, pivot: [0, UP, 0], geometry: geo.box(1.5, 0.1, 0.7, { mat: 'dark', at: [0, UP + 0.12, 0], bevel: 0.03 }) },
    { name: 'low', parent: 0, pivot: [0, UP, 0], geometry: merge(low), shadow: true },
    { name: 'bagsLow', parent: 0, pivot: [0, UP, 0], geometry: merge(bagsLow), shadow: true },
    { name: 'throat', parent: 0, pivot: [0, mouth, 0], geometry: merge(throat) },
    { name: 'tongue', parent: 0, pivot: [0, mouth, 0.12], geometry: merge(tongue) },
    { name: 'teeth', parent: 0, pivot: [0, mouth, 0.52], geometry: merge(teeth) },
    { name: 'lid', parent: 5, pivot: [0, mouth, 0.52], geometry: merge(lid), shadow: true },
    { name: 'bagsTop', parent: 5, pivot: [0, mouth, 0.52], geometry: merge(bagsTop), shadow: true },
  ];
  for (const leg of legs) parts.push({ ...leg, parent: typeof leg.parent === 'string' ? parts.findIndex(q => q.name === leg.parent) : leg.parent });
  return { parts };
}

function pose(p, u, t) {
  const d = u.data, flags = u.flags ?? 0, posed = (flags & MARK_A) !== 0, bags = (flags & MARK_B) !== 0;
  const dt = A.clamp01(t - (d.t ?? t));
  d.t = t;
  // 1 folded up, 0 on its legs.
  const want = posed ? 1 : u.state === S.SPECIAL ? A.smooth(u.stateTime / 0.9) : 0;
  if (d.fold === undefined) d.fold = want;
  d.fold += (want - d.fold) * (want > d.fold ? 1 : Math.min(1, dt * (d.fold > 0.5 ? 13 : 9)));
  const f = d.fold, out = 1 - f, g = A.gait(u, 1.5), flinch = A.flinch(u), stump = u.lost('legsL') && u.lost('legsR');
  p.hide(bags ? 'low' : 'bagsLow'); p.hide(bags ? 'lid' : 'bagsTop');

  let y = -UP * f, jaw = 0, rx = 0, rz = 0, ry = 0, tongue = 0, glow = 1;
  const seed = u.seed * 40;
  if (f > 0.02) {
    // Asleep: a slow breath, and every few seconds the seam opens a crack and something looks out.
    const c = (t + seed) / 5.4, k = c - Math.floor(c), peek = k < 0.24 ? A.bump(k / 0.24) : 0;
    p.scale('hull', 1 + f * 0.012 * Math.sin((t + seed) * 1.7));
    jaw += f * (0.012 + 0.012 * Math.sin((t + seed) * 1.7) + 0.13 * peek);
    ry += f * 0.035 * peek * Math.sin((t + seed) * 9);
    glow = 0.5 + 1.6 * peek;
  }
  if (out > 0.02) {
    const run = g.k * out;
    y += out * (-0.05 + 0.03 * Math.sin(t * 2.1 + seed) + 0.09 * Math.abs(g.s) * run);
    rx += out * (-0.05 - 0.1 * run + 0.08 * g.s * run);
    rz += out * 0.09 * g.c * run;
    jaw += out * (0.34 + 0.16 * Math.sin(t * 3.1 + seed) + 0.34 * Math.max(0, g.s) * run);
    tongue = out * (0.2 * Math.sin(t * 4.3 + seed) + 0.25 * run);
    glow = 1.1;
  }
  switch (u.state) {
    case S.WINDUP: {
      // Rears up with the lid thrown back.
      const k = A.smooth(u.stateTime / 0.3);
      jaw = A.lerp(jaw, 1.35, k); rx = A.lerp(rx, 0.34, k); y += 0.16 * k * out; tongue = 0.7 * k; glow = 1 + 1.6 * k;
      break;
    }
    case S.ATTACK: {
      const snap = A.clamp01(u.stateTime / 0.09), back = A.smooth((u.stateTime - 0.2) / 0.3), k = snap * (1 - back);
      jaw = A.lerp(1.35, 0.02, snap) + 0.35 * back + 0.05 * Math.sin(u.stateTime * 70) * k;
      rx = A.lerp(0.34, -0.36, snap) * (1 - back); y -= 0.08 * k;
      p.move('hull', 0, 0, -0.42 * k);
      glow = 2 - back;
      break;
    }
    case S.STAGGER: {
      // Caught: flopped open like a dropped suitcase, legs any which way.
      const k = A.smooth(u.stateTime / 0.14), b = Math.exp(-u.stateTime * 3.5) * Math.sin(u.stateTime * 24);
      jaw = A.lerp(jaw, 1.75 + 0.3 * b, k); y -= 0.3 * k * out; rz += 0.12 * b + 0.07 * k; tongue = -0.5 * k; glow = 1.5 + 0.7 * Math.sin(t * 30);
      break;
    }
    case S.SPECIAL2: {
      // Unfolds behind somebody's back, quietly, and licks its lips.
      const k = A.clamp01(u.stateTime / 0.5);
      tongue = Math.sin(k * PI) * 0.9; jaw = 0.25 + 0.3 * k;
      break;
    }
    case S.CLIMB: rx += 0.5; break;
    case S.DYING: {
      const k = A.clamp01(u.stateTime / 0.7);
      jaw = 0.6 + 1.5 * A.smooth(k); y -= 0.5 * k * out; rz += A.fallSide(u) * 0.4 * k; tongue = -0.8 * k; glow = 2.5 * (1 - k) + 0.2;
      break;
    }
    default: break;
  }
  if (stump) y = Math.min(y, -UP + 0.06);
  jaw += 0.2 * flinch * out;
  if (f > 0.97 && !(jaw > 0.05)) p.hide('tongue');
  p.move('hull', 0, y, 0);
  p.rot('hull', rx, ry, rz);
  p.rot('teeth', jaw, 0, 0);
  p.rot('tongue', tongue - 0.25 * jaw, 0.25 * Math.sin(t * 3.3 + seed) * out, 0);
  p.scale('tongue', 0.35 + 0.65 * out);
  p.glow('throat', glow); p.glow('teeth', glow);

  for (const [upper, lower, side, , ph] of LEGS) {
    if (f > 0.93) { p.hide(upper); continue; }
    const s = Math.sin(g.ph + ph), c = Math.cos(g.ph + ph), lift = Math.max(0, c) * g.k * out;
    const slack = u.state === S.STAGGER ? A.smooth(u.stateTime / 0.14) : 0;
    p.scale(upper, 1 - 0.75 * f);
    // Folded in: the thigh swings down and under, the shin up against it.
    p.rot(upper, 0, side * (s * 0.42 * g.go), side * (0.42 * lift - 0.9 * f + 0.35 * slack) - rz * 0.8);
    p.rot(lower, 0, 0, side * (0.25 * lift - 2.1 * f + 0.55 * slack));
  }
}

export default {
  id: 'mimic',
  build,
  pose,
  deathTime: 0.8,
  breaks: { lid: ['lid', 'bagsTop'], legsL: ['legFL', 'legBL'], legsR: ['legFR', 'legBR'] },
  motion: { sway: ['hull'], hit: 0.6 },
  custom(name, args, ctx) {
    const u = ctx.unit;
    if (name === 'chomp' && u) ctx.ctx.sound?.('bestiaryChomp', [u.x, u.y + 1, u.z], { ref: 7, max: 70, priority: 2 });
  },
};
