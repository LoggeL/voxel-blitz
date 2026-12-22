// TITHE: the Choir's collection box. A strongbox in bone ceramic with brass bands and a round belly window, on two
// stubby legs with enormous feet, a coin drawer for a backside and one small organ pipe that squeals.
// Rig: body > (lid, heap, drawer, pipe, two scoop arms); two legs with feet hang from the body too.
// Everything about it is too much weight on too little leg: it waddles from side to side, the lid rattles, and with
// loot in the belly (mark A) it throws its arms up and runs.
import { kit as K } from '../kit.js';
import { MARK_A } from '../../../../../shared/invasion/extras/bestiary.js';

const { deepen } = K;
const A = K.anim, S = A.STATE, PI = Math.PI;
const STRIDE = 1.25;

function build(kit) {
  const { geo, merge, mirror } = kit;
  const both = f => [1, -1].map(f);

  const body = [
    // The box: wider at the belly than at the rim.
    geo.box(1.16, 0.8, 0.9, { at: [0, 0.98, -0.02], bevel: 0.2, seg: 3 }),
    geo.box(1.24, 0.42, 0.98, { mat: 'shade', at: [0, 0.76, -0.02], bevel: 0.2, seg: 3 }),
    geo.box(1.06, 0.1, 0.82, { mat: 'dark', at: [0, 0.54, -0.02], bevel: 0.04 }),
    // brass bands with bolts
    both(s => [
      geo.box(0.1, 0.9, 1.0, { mat: 'brass', at: [s * 0.38, 0.97, -0.02], bevel: 0.045, seg: 2 }),
      [0.7, 0.98, 1.24].map(y => geo.sphere(0.028, { mat: 'steel', at: [s * 0.38, y, -0.525], seg: [7, 5] })),
      geo.cyl(0.13, 0.1, { mat: 'brass', axis: 'x', at: [s * 0.6, 1.12, -0.12], seg: 14, bevel: 0.03 }),
      geo.box(0.06, 0.5, 0.12, { mat: 'steel', at: [s * 0.61, 0.86, 0.22], bevel: 0.02 }),
    ]),
    geo.box(1.2, 0.09, 1.0, { mat: 'brass', at: [0, 1.38, -0.02], bevel: 0.04, seg: 2 }),
    geo.box(1.0, 0.03, 0.8, { mat: 'dark', at: [0, 1.43, -0.02], bevel: 0 }),
    // two eyes and a round window into the belly
    both(s => [
      geo.torus(0.085, 0.022, { axis: 'z', at: [s * 0.17, 1.2, -0.5], seg: 16, tubeSeg: 5 }),
      deepen(geo.cyl(0.068, 0.03, { mat: 'amber', axis: 'z', at: [s * 0.17, 1.2, -0.495], seg: 14 }), 0.75),
      geo.box(0.2, 0.05, 0.05, { mat: 'steel', at: [s * 0.18, 1.3, -0.515], rot: [0, 0, s * -0.22], bevel: 0.015 }),
    ]),
    geo.torus(0.235, 0.04, { axis: 'z', at: [0, 0.8, -0.52], seg: 24, tubeSeg: 6 }),
    geo.cyl(0.22, 0.02, { mat: 'dark', axis: 'z', at: [0, 0.8, -0.495], seg: 22 }),
    both(s => geo.box(0.022, 0.42, 0.03, { mat: 'brass', at: [s * 0.075, 0.8, -0.545], bevel: 0 })),
  ];

  // What shows through the window, and the heap under the lid: only while it carries something.
  const coin = (x, y, z, a, b, r = 0.075) => geo.cyl(r, 0.022, { mat: 'brass', at: [x, y, z], rot: [a, 0, b], seg: 12 });
  const heap = [
    deepen(geo.sphere(0.2, { mat: 'core', at: [0, 0.78, -0.45], scale: [1, 0.95, 0.4], seg: [14, 8] }), 0.55),
    [[-0.1, 0.7], [0.07, 0.68], [0.0, 0.8], [-0.08, 0.88], [0.11, 0.84]].map(([x, y], i) => coin(x, y, -0.535, PI / 2 - 0.25 + i * 0.13, i * 0.7, 0.062)),
    deepen(geo.sphere(0.4, { mat: 'core', at: [0, 1.36, -0.02], scale: [1, 0.36, 0.8], seg: [16, 8] }), 0.42),
    Array.from({ length: 13 }, (_, i) => {
      const a = i * 2.4, r = 0.1 + (i % 5) * 0.07;
      return coin(Math.cos(a) * r, 1.5 - r * 0.24 + (i % 3) * 0.012, -0.02 + Math.sin(a) * r * 0.8, Math.sin(i * 1.7) * 0.5, Math.cos(i * 2.3) * 0.5, 0.085);
    }),
  ];

  const lid = [
    geo.lathe([[0.52, 0], [0.58, 0], [0.56, 0.09], [0.46, 0.24], [0.3, 0.37], [0.12, 0.43], [0.001, 0.44]], { at: [0, 1.44, -0.02], scale: [1.08, 1, 0.86], seg: 26 }),
    geo.lathe([[0.001, 0.41], [0.12, 0.4], [0.29, 0.34], [0.44, 0.22], [0.53, 0.08], [0.54, 0]], { mat: 'dark', at: [0, 1.44, -0.02], scale: [1.08, 1, 0.86], seg: 20 }),
    geo.torus(0.585, 0.035, { at: [0, 1.46, -0.02], scale: [1.08, 1, 0.86], seg: 28, tubeSeg: 6 }),
    // collection slot with a worn brass lip
    geo.box(0.42, 0.05, 0.13, { mat: 'brass', at: [0, 1.87, -0.02], bevel: 0.02 }),
    geo.box(0.32, 0.02, 0.045, { mat: 'dark', at: [0, 1.897, -0.02], bevel: 0 }),
    [-0.7, 0, 0.7].map(a => geo.torus(0.42, 0.018, { axis: 'z', arc: PI, at: [0, 1.44, -0.02 + a * 0.32], scale: [1.18 - Math.abs(a) * 0.2, 0.98 - Math.abs(a) * 0.12, 1], seg: 16, tubeSeg: 4 })),
    both(s => geo.box(0.14, 0.1, 0.1, { mat: 'steel', at: [s * 0.3, 1.47, 0.49], bevel: 0.025 })),
    geo.box(0.18, 0.2, 0.06, { mat: 'steel', at: [0, 1.46, -0.53], bevel: 0.025 }),
    deepen(geo.cyl(0.03, 0.07, { mat: 'amber', axis: 'z', at: [0, 1.45, -0.54], seg: 8 }), 0.7),
  ];

  const drawer = [
    geo.box(0.76, 0.46, 0.22, { mat: 'brass', at: [0, 0.91, 0.56], bevel: 0.05, seg: 2 }),
    geo.box(0.62, 0.32, 0.03, { mat: 'dark', at: [0, 0.91, 0.675], bevel: 0.01 }),
    deepen(geo.box(0.56, 0.26, 0.03, { mat: 'core', at: [0, 0.91, 0.682], bevel: 0.01 }), 0.6),
    [-0.19, 0, 0.19].map(x => geo.box(0.035, 0.34, 0.035, { mat: 'brass', at: [x, 0.91, 0.7], bevel: 0.01 })),
    geo.torus(0.09, 0.02, { axis: 'z', at: [0, 0.73, 0.73], seg: 14, tubeSeg: 5 }),
  ];

  // An organ pipe on a bellows, off to its right.
  const pipe = [
    geo.lathe([[0.001, 1.6], [0.05, 1.62], [0.1, 1.76], [0.1, 1.82], [0.09, 1.86], [0.09, 2.32], [0.11, 2.36], [0.075, 2.37]], { mat: 'brass', at: [0.4, 0, 0.12], seg: 14 }),
    geo.box(0.1, 0.05, 0.05, { mat: 'dark', at: [0.4, 1.88, 0.035], bevel: 0.01 }),
    geo.box(0.12, 0.035, 0.07, { mat: 'steel', at: [0.4, 1.92, 0.03], rot: [0.5, 0, 0], bevel: 0.01 }),
    geo.torus(0.1, 0.015, { at: [0.4, 2.2, 0.12], seg: 14, tubeSeg: 4 }),
    geo.limb([0.4, 1.62, 0.14], [0.3, 1.34, 0.4], 0.035, { mat: 'dark', seg: 6 }),
  ];

  // Scoops like coal shovels, on short arms.
  const armR = merge([
    geo.sphere(0.1, { mat: 'steel', at: [0.66, 1.12, -0.12], seg: [10, 7] }),
    geo.limb([0.68, 1.1, -0.14], [0.78, 0.92, -0.42], 0.05, { mat: 'dark', seg: 8 }),
    geo.limb([0.72, 1.03, -0.24], [0.77, 0.95, -0.37], 0.075, { mat: 'ceramic', r2: 0.06, seg: 9 }),
    geo.sphere(0.075, { mat: 'brass', at: [0.78, 0.92, -0.42], seg: [9, 6] }),
    geo.plate(0.3, 0.3, 0.03, { mat: 'steel', at: [0.75, 0.86, -0.62], rot: [-1.05, 0, 0], bend: -1.1 }),
    geo.box(0.3, 0.035, 0.05, { mat: 'brass', at: [0.75, 0.79, -0.74], bevel: 0.012 }),
  ]);
  const legR = merge([
    geo.sphere(0.15, { mat: 'dark', at: [0.3, 0.55, 0], seg: [11, 7] }),
    geo.limb([0.3, 0.52, 0], [0.34, 0.2, 0.02], 0.085, { mat: 'steel', seg: 9 }),
    geo.lathe([[0.09, 0.26], [0.145, 0.29], [0.15, 0.4], [0.11, 0.48], [0.05, 0.49]], { at: [0.315, 0, 0], seg: 14 }),
  ]);
  const footR = merge([
    geo.cyl(0.08, 0.2, { mat: 'brass', axis: 'x', at: [0.34, 0.17, 0.02], seg: 11 }),
    geo.sphere(0.24, { mat: 'ceramic', at: [0.36, 0.09, -0.1], scale: [0.78, 0.62, 1.25], seg: [16, 7], theta: [0, 1.75] }),
    geo.box(0.36, 0.07, 0.6, { mat: 'dark', at: [0.36, 0.035, -0.1], bevel: 0.03 }),
    geo.torus(0.17, 0.02, { at: [0.36, 0.09, -0.1], scale: [1.08, 1, 1.72], seg: 18, tubeSeg: 4 }),
  ]);

  return { parts: [
    { name: 'body', parent: -1, pivot: [0, 0.56, 0], geometry: merge(body), shadow: true },
    { name: 'lid', parent: 0, pivot: [0, 1.46, 0.48], geometry: merge(lid), shadow: true },
    { name: 'heap', parent: 0, pivot: [0, 1.1, 0], geometry: merge(heap) },
    { name: 'drawer', parent: 0, pivot: [0, 0.91, 0.5], geometry: merge(drawer) },
    { name: 'pipe', parent: 0, pivot: [0.36, 1.5, 0.2], geometry: merge(pipe) },
    { name: 'armR', parent: 0, pivot: [0.66, 1.12, -0.12], geometry: armR },
    { name: 'armL', parent: 0, pivot: [-0.66, 1.12, -0.12], geometry: mirror(armR) },
    { name: 'legR', parent: -1, pivot: [0.3, 0.55, 0], geometry: legR },
    { name: 'legL', parent: -1, pivot: [-0.3, 0.55, 0], geometry: mirror(legR) },
    { name: 'footR', parent: 7, pivot: [0.34, 0.17, 0.02], geometry: footR },
    { name: 'footL', parent: 8, pivot: [-0.34, 0.17, 0.02], geometry: mirror(footR) },
  ] };
}

function pose(p, u, t) {
  const g = A.gait(u, STRIDE), loaded = ((u.flags ?? MARK_A) & MARK_A) !== 0, lame = u.lost('legs');
  const run = loaded && u.state === S.MOVE ? g.k : 0, flinch = A.flinch(u);
  if (!loaded) p.hide('heap');
  p.glow('heap', 0.8 + 0.35 * Math.sin(t * 7 + u.seed * 9));

  let bx = 0.04 + 0.1 * run, bz = 0, by = 0, bodyY = 0, lid = 0.03 + 0.05 * Math.max(0, Math.sin(t * 1.3 + u.seed * 20));
  let armR = 0, armL = 0, spread = 0.1, drawer = 0;
  // The waddle: the whole box leans over the leg it stands on.
  const sway = g.s * (0.16 + 0.07 * run) * g.k;
  bz += sway + (lame ? 0.13 * g.k * Math.abs(g.s) : 0);
  by += g.c * 0.13 * g.k;
  bodyY += Math.abs(g.c) * 0.055 * g.k - (lame ? 0.06 : 0);
  // The lid jumps with every step.
  lid += Math.abs(Math.sin(g.ph)) ** 3 * (0.12 + 0.3 * run) * g.k;
  drawer = loaded ? Math.abs(g.c) ** 4 * 0.05 * g.k : 0;
  for (const [leg, foot, side] of [['legR', 'footR', 1], ['legL', 'footL', -1]]) {
    const s = Math.sin(g.ph + (side > 0 ? 0 : PI)), c = Math.cos(g.ph + (side > 0 ? 0 : PI));
    const lift = Math.max(0, c) * g.k;
    p.rot(leg, s * 0.62 * g.go, 0, side * 0.05);
    p.move(leg, 0, lift * 0.13 * (lame && side > 0 ? 0.2 : 1), 0);
    p.rot(foot, -s * 0.62 * g.go + lift * 0.45, 0, 0);
  }
  armR = 0.25 * g.s * g.k; armL = -0.25 * g.s * g.k;

  if (run > 0) {
    // Home, home, home: arms up, shovels rattling.
    const w = Math.sin(t * 17 + u.seed * 7) * 0.22;
    armR = A.lerp(armR, 2.2 + w, run); armL = A.lerp(armL, 2.2 - w, run);
    spread = 0.1 + 0.35 * run;
  }
  switch (u.state) {
    case S.SPECIAL: {
      // Shovelling: down with one, over the head with the other, into the open top.
      const k = A.smooth(u.stateTime / 0.25), a = u.stateTime * 11;
      bx += k * (0.34 + 0.07 * Math.sin(a * 2)); bodyY -= 0.08 * k;
      lid = A.lerp(lid, 0.95 + 0.12 * Math.sin(a * 2), k);
      armR = A.lerp(armR, 1.0 + 1.35 * Math.sin(a), k); armL = A.lerp(armL, 1.0 - 1.35 * Math.sin(a), k);
      break;
    }
    case S.JUMP: {
      // Tucked in, lid wide open, one full turn.
      const k = A.clamp01(u.stateTime / 0.56), e = A.bump(k);
      by += (u.seed < 0.5 ? 1 : -1) * A.smooth(k) * PI * 2;
      bx -= 0.25 * e; lid = 0.1 + 0.95 * e; armR = armL = 2.5 * e; spread = 0.1 + 0.7 * e;
      p.rot('legR', 0.9 * e, 0, 0.2 * e); p.rot('legL', 0.9 * e, 0, -0.2 * e);
      p.move('legR', 0, 0.18 * e, 0); p.move('legL', 0, 0.18 * e, 0);
      break;
    }
    case S.STAGGER: {
      // Sits down on its drawer, feet in the air.
      const k = A.smooth(u.stateTime / 0.16), b = Math.exp(-u.stateTime * 4) * Math.sin(u.stateTime * 26);
      bx -= k * 0.42; bodyY -= k * 0.36; lid = 0.5 * k + 0.4 * b; bz += 0.1 * b;
      p.rot('legR', 1.25 * k, 0, 0.25 * k); p.rot('legL', 1.25 * k, 0, -0.25 * k);
      p.move('legR', 0, -0.3 * k, 0); p.move('legL', 0, -0.3 * k, 0);
      p.rot('footR', 0.35 * Math.sin(t * 19), 0, 0); p.rot('footL', -0.35 * Math.sin(t * 19), 0, 0);
      armR = armL = 0.8 * k + 0.3 * b;
      break;
    }
    case S.DYING: {
      // The belly swells until the bands give.
      const k = A.clamp01(u.stateTime / 0.6);
      p.scale('body', 1 + 0.32 * k * k + 0.03 * Math.sin(u.stateTime * 60) * k);
      lid = 0.2 + 0.9 * k; bodyY += 0.1 * k; armR = armL = 2.4 * k; spread = 0.6 * k;
      p.glow('body', 1 + 4 * k); p.glow('drawer', 1 + 5 * k); p.glow('heap', 1 + 4 * k);
      break;
    }
    case S.IDLE: by += 0.35 * Math.sin(t * 0.9 + u.seed * 11) * (1 - g.k); break;
    default: break;
  }
  bx -= 0.16 * flinch; lid += 0.35 * flinch;
  p.rot('body', bx, by, bz);
  p.move('body', 0, bodyY, 0);
  p.rot('lid', lid, 0, 0.04 * Math.sin(t * 23) * run);
  p.move('drawer', 0, 0, drawer + 0.05 * flinch);
  p.rot('armR', armR, 0, spread); p.rot('armL', armL, 0, -spread);
  // The pipe leans into every squeal.
  const squeal = u.data.squeal !== undefined ? Math.exp(-Math.max(0, t - u.data.squeal) * 3) : 0;
  p.rot('pipe', 0.06 * g.s * g.k - 0.3 * squeal * Math.sin(t * 40), 0, 0.05 * g.c * g.k);
}

export default {
  id: 'tithe',
  build,
  pose,
  deathTime: 0.6,
  breaks: { lid: ['lid'], pipe: ['pipe'] },
  custom(name, args, ctx) {
    const u = ctx.unit;
    if (!u) return;
    if (name === 'squeal') {
      u.data.squeal = (ctx.ctx.serverTime?.() ?? 0) / 1000 % 3600;
      ctx.ctx.sound?.('bestiarySqueal', [u.x, u.y + 2, u.z], { args: [u.seed], ref: 14, max: 130, priority: 2 });
    } else if (name === 'mute') ctx.ctx.sound?.('bestiaryMute', [u.x, u.y + 2, u.z], { ref: 12, max: 110, priority: 2 });
  },
};
