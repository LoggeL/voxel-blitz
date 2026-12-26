// VIGIL: the Iron Choir's field gun. A wayside shrine on three jointed legs: a telescoping column, a drum with
// buttresses that turns with the aim, and a caged lantern on top, which is the weak point.
// The two lancet doors on its face are the telegraph. Closed it only watches; they fly open when it has found somebody,
// the eye behind them burns and the twin barrels run out (WINDUP). Venting, the barrels are back in and the bellows open.
import { kit as K } from '../kit.js';
import { mix, radialLeg, rotAxis, spreadLeg } from '../rig.js';

const { deepen } = K;
const A = K.anim, S = A.STATE, PI = Math.PI;
const TRUNNION = [0, 1.84, -0.3];
const MUZZLE = [0, 1.84, -1.34];
/** Metres the barrels slide back behind the closed doors. */
const STOWED = 0.78;

const LEGS = [0, 1, 2].map(i => {
  const a = PI / 3 + i / 3 * PI * 2, s = Math.sin(a), c = Math.cos(a), at = (r, y, side = 0) => [s * r + c * side, y, c * r - s * side];
  return { ...radialLeg(at(0.27, 0.6), at(0.61, 0.74), at(0.9, 0.04)), upper: `leg${i}`, lower: `shin${i}`, i, a, s, c, at };
});

function build(kit) {
  const { geo, merge, mirror } = kit;

  const base = [
    geo.lathe([[0.001, 0.36], [0.16, 0.37], [0.25, 0.46], [0.29, 0.56], [0.29, 0.66], [0.22, 0.72], [0.001, 0.73]], { mat: 'steel', seg: 18 }),
    geo.torus(0.295, 0.03, { at: [0, 0.655, 0], seg: 20, tubeSeg: 4 }),
    geo.lathe([[0.001, 0.12], [0.03, 0.14], [0.085, 0.3], [0.12, 0.34], [0.12, 0.39], [0.001, 0.4]], { mat: 'brass', seg: 12 }),
    LEGS.map(L => geo.cyl(0.085, 0.2, { mat: 'brass', axis: 'x', at: L.hip, rot: [0, L.a, 0], seg: 11 })),
    LEGS.map(L => geo.plate(0.26, 0.2, 0.03, { at: [-L.s * 0.29, 0.54, -L.c * 0.29], rot: [0.12, L.a, 0], bend: 0.9 })),
  ];

  const legUpper = L => {
    const a = L.at;
    return merge([
      geo.tube(a(0.27, 0.6), a(0.61, 0.74), 0.052, { mat: 'dark', seg: 7 }),
      geo.limb(a(0.36, 0.655), a(0.53, 0.725), 0.09, { mat: 'ceramic', r2: 0.075, seg: 9 }),
      geo.torus(0.082, 0.013, { at: a(0.54, 0.728), rot: [1.18, L.a, 0], seg: 10, tubeSeg: 3 }),
      geo.tube(a(0.3, 0.49), a(0.52, 0.65), 0.022, { mat: 'steel', seg: 6 }),
    ]);
  };
  const legLower = L => {
    const a = L.at;
    return merge([
      geo.cyl(0.078, 0.17, { mat: 'brass', axis: 'x', at: L.knee, rot: [0, L.a, 0], seg: 12 }),
      geo.sphere(0.07, { mat: 'ceramic', at: a(0.665, 0.765), scale: [1, 1.05, 0.7], rot: [0, L.a, 0], seg: [9, 6] }),
      geo.limb(a(0.65, 0.66), a(0.78, 0.33), 0.078, { mat: 'ceramic', r2: 0.055, seg: 10 }),
      deepen(geo.box(0.022, 0.16, 0.03, { mat: 'amber', at: a(0.782, 0.52), rot: [-0.38, L.a, 0], bevel: 0 }), 0.7),
      geo.tube(a(0.77, 0.36), a(0.87, 0.1), 0.036, { mat: 'steel', seg: 8 }),
      geo.torus(0.05, 0.014, { at: a(0.798, 0.29), rot: [-0.38, L.a, 0], seg: 9, tubeSeg: 3 }),
      // a spade dug into the ground, two hooks beside it
      geo.sphere(0.06, { mat: 'brass', at: a(0.875, 0.11), seg: [8, 5] }),
      geo.cone(0.075, 0.24, { mat: 'steel', at: a(0.94, 0.02), rot: [PI - 0.5, L.a, 0], scale: [1, 1, 0.5], seg: 6 }),
      [1, -1].map(side => geo.limb(a(0.875, 0.1, side * 0.03), a(0.93, 0.015, side * 0.13), 0.026, { mat: 'brass', seg: 5 })),
    ]);
  };

  const column = [
    geo.cyl(0.13, 0.86, { mat: 'brass', at: [0, 1.06, 0], seg: 14 }),
    geo.cyl(0.19, 0.36, { mat: 'steel', at: [0, 0.86, 0], seg: 14 }),
    [0.78, 0.9, 1.03].map(y => geo.torus(0.195, 0.022, { mat: y === 0.9 ? 'steel' : 'brass', at: [0, y, 0], seg: 16, tubeSeg: 4 })),
    // three armour staves with a lit seam between them
    LEGS.map(L => [
      geo.plate(0.25, 0.48, 0.045, { at: [L.s * 0.235, 1.12, L.c * 0.235], rot: [0, L.a + PI, 0], bend: 1.0 }),
      geo.plate(0.26, 0.035, 0.06, { mat: 'brass', at: [L.s * 0.24, 1.35, L.c * 0.24], rot: [0, L.a + PI, 0], bend: 1.0 }),
      deepen(geo.box(0.024, 0.3, 0.024, { mat: 'amber', at: [-L.s * 0.196, 1.12, -L.c * 0.196], rot: [0, L.a, 0], bevel: 0 }), 0.6),
    ]),
    geo.lathe([[0.001, 1.36], [0.2, 1.37], [0.36, 1.43], [0.36, 1.475], [0.001, 1.48]], { mat: 'dark', seg: 20 }),
  ];

  // ---- the shrine
  const flank = [
    // cheek plates either side of the doors, a buttress with a pinnacle behind each
    geo.plate(0.34, 0.54, 0.05, { at: [0.505, 1.82, -0.375], rot: [0, -0.92, 0], bend: 0.5 }),
    geo.box(0.12, 0.62, 0.17, { mat: 'shade', at: [0.57, 1.8, 0.16], rot: [0, 0.27, 0], bevel: 0.03 }),
    geo.box(0.17, 0.06, 0.22, { mat: 'brass', at: [0.57, 2.12, 0.16], rot: [0, 0.27, 0], bevel: 0 }),
    geo.cone(0.075, 0.26, { mat: 'ceramic', at: [0.57, 2.28, 0.16], seg: 6 }),
    geo.cone(0.03, 0.09, { mat: 'brass', at: [0.57, 2.44, 0.16], seg: 5 }),
    geo.cone(0.05, 0.2, { mat: 'brass', at: [0.4, 2.26, -0.42], seg: 6 }),
    // lit lancet in the flank
    geo.arch(0.15, 0.32, 0.05, { mat: 'brass', frame: 0.022, point: 0.85, bevel: 0, at: [0.585, 1.66, -0.12], rot: [0, -PI / 2, 0] }),
    deepen(geo.arch(0.1, 0.26, 0.03, { mat: 'amber', point: 0.85, bevel: 0, at: [0.58, 1.685, -0.12], rot: [0, -PI / 2, 0] }), 0.62),
  ];
  const head = [
    geo.cyl(0.55, 0.07, { mat: 'steel', at: [0, 1.51, 0], seg: 22 }),
    geo.torus(0.565, 0.03, { at: [0, 1.555, 0], seg: 22, tubeSeg: 4 }),
    geo.lathe([[0.5, 1.54], [0.565, 1.6], [0.565, 2.0], [0.5, 2.1], [0.34, 2.17], [0.001, 2.19]], { mat: 'ceramic', seg: 22 }),
    merge(flank), mirror(merge(flank)),
    // the embrasure: a brass lancet frame around the dark, the eye above the guns
    geo.arch(0.66, 0.74, 0.16, { mat: 'brass', frame: 0.045, point: 0.8, bevel: 0.012, at: [0, 1.53, -0.5] }),
    geo.arch(0.58, 0.68, 0.1, { mat: 'dark', point: 0.8, bevel: 0, at: [0, 1.56, -0.526] }),
    geo.torus(0.082, 0.016, { axis: 'z', at: [0, 2.055, -0.565], seg: 14, tubeSeg: 4 }),
    deepen(geo.sphere(0.07, { mat: 'amber', at: [0, 2.055, -0.555], scale: [1, 1, 0.5], seg: [10, 6] }), 0.8),
    geo.cross(0.2, { at: [0, 2.31, -0.5], d: 0.03, bevel: 0 }),
    // belt drum between the buttresses at the back
    geo.cyl(0.17, 0.5, { mat: 'steel', axis: 'x', at: [0, 1.66, 0.52], seg: 14 }),
    [0.2, 0, -0.2].map(x => geo.torus(0.175, 0.016, { axis: 'x', at: [x, 1.66, 0.52], seg: 14, tubeSeg: 3 })),
    geo.lathe([[0.3, 2.16], [0.31, 2.21], [0.27, 2.25], [0.001, 2.25]], { mat: 'brass', seg: 16 }),
  ];
  // Right door: hinged on its outer edge.
  const door = [
    geo.arch(0.285, 0.6, 0.045, { mat: 'ceramic', point: 0.9, bevel: 0.008, at: [0.147, 1.555, -0.615] }),
    geo.arch(0.285, 0.6, 0.058, { mat: 'brass', frame: 0.017, point: 0.9, bevel: 0, at: [0.147, 1.555, -0.615] }),
    geo.cross(0.24, { at: [0.147, 1.8, -0.645], d: 0.02, bevel: 0 }),
    deepen(geo.box(0.012, 0.3, 0.03, { mat: 'amber', at: [0.011, 1.75, -0.615], bevel: 0 }), 0.8),
    [1.66, 1.92].map(y => geo.cyl(0.022, 0.07, { mat: 'brass', at: [0.295, y, -0.61], seg: 7 })),
  ];
  const vents = [
    [0, 1, 2, 3].map(i => geo.box(0.44 - i * 0.05, 0.05, 0.06, { mat: i % 2 ? 'brass' : 'steel', at: [0, 1.86 + i * 0.075, 0.59 - i * 0.02], rot: [-0.35, 0, 0], bevel: 0 })),
    deepen(geo.box(0.38, 0.28, 0.04, { mat: 'flame', at: [0, 1.97, 0.54], rot: [-0.18, 0, 0], bevel: 0 }), 0.7),
  ];

  const [tx, ty, tz] = TRUNNION;
  const cradle = [
    geo.box(0.36, 0.2, 0.34, { mat: 'steel', at: [tx, ty, tz - 0.08], bevel: 0.05 }),
    geo.cyl(0.075, 0.5, { mat: 'brass', axis: 'x', at: TRUNNION, seg: 10 }),
    geo.cyl(0.03, 0.4, { mat: 'brass', axis: 'z', at: [0, ty + 0.12, tz - 0.12], seg: 7 }),
  ];
  const barrels = [1, -1].map(s => {
    const x = s * 0.105;
    return [
      geo.tube([x, ty, -0.45], [x, ty, -1.2], 0.044, { mat: 'dark', seg: 9 }),
      geo.lathe([[0.058, 0], [0.078, 0.04], [0.078, 0.28], [0.06, 0.34]], { mat: 'ceramic', at: [x, ty, -0.72], rot: [-PI / 2, 0, 0], seg: 11 }),
      [0.78, 0.88, 0.98].map(z => geo.torus(0.08, 0.009, { axis: 'z', at: [x, ty, -z], seg: 11, tubeSeg: 3 })),
      geo.lathe([[0.045, 0], [0.07, 0.03], [0.07, 0.1], [0.086, 0.16], [0.05, 0.16], [0.03, 0.08]], { mat: 'brass', at: [x, ty, -1.18], rot: [-PI / 2, 0, 0], seg: 11 }),
      deepen(geo.cyl(0.034, 0.02, { mat: 'amber', axis: 'z', at: [x, ty, -1.29], seg: 8 }), 0.75),
    ];
  });

  const lantern = [
    deepen(geo.lathe([[0.001, 2.28], [0.13, 2.31], [0.185, 2.42], [0.165, 2.54], [0.08, 2.64], [0.001, 2.68]], { mat: 'core', seg: 14 }), 0.62),
    [2.28, 2.6].map(y => geo.torus(0.232, 0.021, { at: [0, y, 0], seg: 18, tubeSeg: 4 })),
    [0, 1, 2, 3, 4, 5].map(i => {
      const a = i / 6 * PI * 2, x = Math.sin(a) * 0.232, z = Math.cos(a) * 0.232;
      return [geo.tube([x, 2.25, z], [x, 2.62, z], 0.018, { mat: 'brass', seg: 5 }), geo.cone(0.022, 0.1, { mat: 'brass', at: [x, 2.67, z], seg: 5 })];
    }),
    geo.lathe([[0.25, 2.61], [0.24, 2.64], [0.12, 2.7], [0.05, 2.78], [0.02, 2.86], [0.001, 2.87]], { mat: 'brass', seg: 14 }),
    geo.cross(0.13, { at: [0, 2.92, 0], d: 0.02, bevel: 0 }),
  ];

  const part = (name, parent, pivot, geometry, shadow) => ({ name, parent, pivot, geometry: merge(geometry), shadow });
  return { parts: [
    part('base', -1, [0, 0.6, 0], base, false),
    part('column', 0, [0, 0.7, 0], column, true),
    part('head', 1, [0, 1.48, 0], head, true),
    part('doorR', 2, [0.297, 1.8, -0.6], door, false),
    part('doorL', 2, [-0.297, 1.8, -0.6], mirror(merge(door)), false),
    part('cradle', 2, TRUNNION.slice(), cradle, false),
    part('barrels', 5, TRUNNION.slice(), barrels, true),
    part('vents', 2, [0, 1.84, 0.56], vents, false),
    part('lantern', 2, [0, 2.24, 0], lantern, true),
    ...LEGS.map(L => part(L.upper, 0, L.hip.slice(), legUpper(L), true)),
    ...LEGS.map(L => part(L.lower, 9 + L.i, L.knee.slice(), legLower(L), true)),
  ] };
}

function pose(p, u, t) {
  const st = u.state, T = u.stateTime, ts = t + u.seed * 9, broken = u.lost('head');
  const slow = Math.sin(ts * 0.9), flinch = A.flinch(u);
  let yaw = u.aimYaw, pitch = u.aimPitch, out = 0, open = 0.05 + 0.04 * Math.max(0, slow), vents = 0;
  let sink = 0, column = 0.008 * slow, nod = 0, tilt = 0, lantern = 0, kick = 0, droop = 0;
  let eyes = 0.9 + 0.12 * Math.sin(ts * 2), core = 1 + 0.16 * Math.sin(ts * 2.4), bore = 0.4, heat = 0.12, all = 1;
  let unfold = 1, fall = 0, buckle = 0;

  switch (st) {
    case S.SPECIAL: {
      // Dropped as a closed pod: legs stab out one after the other, jacks, the shrine rises turning, the lantern catches.
      unfold = 0;
      sink = -0.4 * (1 - A.smooth((T - 0.7) / 0.5)) + 0.035 * A.bump((T - 1.15) / 0.3);
      const rise = A.smooth((T - 1.0) / 0.6);
      column = -0.6 * (1 - rise) + 0.03 * A.bump((T - 1.55) / 0.25);
      yaw += (1 - A.smooth((T - 1.0) / 1.2)) * -PI * 1.5;
      lantern = -0.34 * (1 - A.easeOut((T - 1.75) / 0.3));
      core = 0.15 + 1.1 * A.smooth((T - 2.0) / 0.2) + 1.2 * A.bump((T - 2.0) / 0.4);
      eyes = 0.15 + 0.85 * A.smooth((T - 2.1) / 0.2);
      open = 0.9 * A.bump((T - 2.05) / 0.4);
      break;
    }
    case S.WINDUP: {
      const c = A.smooth(T / 0.9);
      open = A.easeOut(T / 0.16) + 0.12 * A.bump((T - 0.12) / 0.2);
      out = A.smooth((T - 0.14) / 0.3) + 0.05 * A.bump((T - 0.4) / 0.2);
      nod = -0.07 * A.smooth(T / 0.3); sink = -0.05 * c;
      eyes = 1 + 2.4 * c + 0.4 * Math.sin(T * 26) * c; bore = 0.4 + 2.6 * c; core = 1 + 0.9 * c;
      tilt = 0.006 * Math.sin(T * 70) * c;
      break;
    }
    case S.ATTACK: {
      open = 1; out = 1;
      const r = A.recoil(u, 17), slowR = A.recoil(u, 7);
      kick = r * 0.17; nod = -0.07 + slowR * 0.075; sink = -0.05 - slowR * 0.03; tilt = r * 0.02 * Math.sin(t * 90);
      eyes = 2.4; bore = 1.5 + r * 3; core = 1.6 + r * 0.5;
      break;
    }
    case S.SPECIAL2: {
      const shut = A.smooth((T - 1.1) / 0.3);
      vents = A.easeOut(T / 0.2) * (1 - shut);
      out = 1 - A.smooth(T / 0.35); open = mix(1, 0.05, A.smooth((T - 0.3) / 0.3));
      droop = 0.18 * vents; nod = -0.14 * vents; sink = -0.09 * vents;
      heat = 0.12 + 1.7 * vents; eyes = 0.5; bore = 0.4 + 2 * Math.exp(-T * 2.5); core = 1.3 + 0.5 * Math.sin(T * 9) * vents;
      tilt = 0.008 * Math.sin(T * 48) * vents;
      break;
    }
    case S.DYING: {
      // Two legs give way, it goes over like a felled tower.
      const f = A.clamp01((T - 0.28) / 0.75);
      buckle = A.smooth(T / 0.32); fall = f * f; open = mix(0.4, 1.1, buckle); out = 0.5;
      column = -0.1 * buckle; droop = 0.5 * buckle; lantern = 0.05 * fall; nod = -0.25 * A.bump(T / 0.5);
      all = (1 - 0.94 * A.smooth((T - 0.3) / 1)) * (0.62 + 0.38 * Math.sign(Math.sin(T * 31) + Math.sin(T * 53)));
      break;
    }
    default: break;
  }
  if (broken && st !== S.DYING) {
    // The gun is gone: the drum hangs, the lantern gutters.
    nod = -0.16; tilt = 0.13; eyes = 0.05; core = 0.55 + 0.3 * Math.sin(t * 13) * Math.sin(t * 5.1); vents = 0.6; heat = 0.3; yaw = u.aimYaw; column = -0.08;
  }

  const side = A.fallSide(u);
  const bx = -0.25 * fall + flinch * 0.02, bz = -side * (0.12 * buckle * (1 - fall) + 1.38 * fall) + side * 0.05 * (st === S.DYING ? A.bump((T - 1.03) / 0.25) : 0);
  const by = sink - 0.12 * buckle - 0.2 * fall;
  p.rot('base', bx, 0, bz);
  p.move('base', side * 0.25 * fall, by, 0);
  p.move('column', 0, column, 0);
  p.rot('head', nod + flinch * 0.04, yaw, tilt);
  p.rot('doorR', 0, -1.95 * open, 0);
  p.rot('doorL', 0, 1.95 * open, 0);
  p.rot('cradle', (pitch - nod) * out - droop, 0, 0);
  p.move('barrels', 0, 0, STOWED * (1 - out) + kick);
  p.rot('vents', vents * 0.8, 0, 0);
  p.move('lantern', 0, lantern, 0);
  if (lantern < 0) p.scale('lantern', 1 + lantern * 0.8);

  for (const L of LEGS) {
    // Feet stay where they were dug in; unfolding, each is thrown out and stabs down in turn.
    let r = 0.9, y = L.foot[1];
    if (!unfold) {
      const at = 0.15 + L.i * 0.17, reach = A.smooth((T - at) / 0.26), stab = A.smooth((T - at - 0.2) / 0.1);
      r = mix(0.34, 0.9, reach); y = mix(mix(0.5, 0.62, reach), L.foot[1], stab);
    }
    let vx = L.s * r - L.hip[0], vy = y - 0.6 - by - (L.hip[1] - 0.6), vz = L.c * r - L.hip[2];
    if (buckle) {
      // Toppling: the legs go with the base and curl in.
      vy = mix(vy, y - L.hip[1] + 0.3 * fall, buckle); vx *= 1 + 0.15 * buckle - 0.25 * fall; vz *= 1 + 0.15 * buckle - 0.25 * fall;
    }
    const a = spreadLeg(L, vx, vy, vz);
    rotAxis(p, L.upper, L.nx, L.nz, a.upper, a.yaw);
    rotAxis(p, L.lower, L.nx, L.nz, a.lower);
  }

  p.glowAll(all);
  p.glow('head', eyes);
  p.glow('doorR', 0.8 + eyes * 0.3); p.glow('doorL', 0.8 + eyes * 0.3);
  p.glow('barrels', bore);
  p.glow('vents', heat);
  p.glow('lantern', core);
}

export default {
  id: 'vigil',
  deathTime: 1.35,
  // A shot-off gun head loses its doors, cradle and barrels; the drum stays up as cover.
  breaks: { head: ['cradle', 'doorR', 'doorL'] },
  motion: { legs: LEGS.map(L => ({ upper: L.upper, lower: L.lower, ankle: L.foot, group: L.i })), head: null, torso: null, pivot: 0.3, fall: null },
  build,
  pose,

  custom(name, args, ctx) {
    if (name === 'lock' && ctx?.unit) {
      const data = ctx.unit.data ??= {};
      data.vigilSight = { x: args[0], y: args[1], z: args[2], at: 0 };
    } else if (name === 'part' && ctx?.fx && ctx.partPoint) {
      const at = ctx.partPoint('head', [0, 1.85, -0.5]);
      if (at) { ctx.fx.sparks(at[0], at[1], at[2], 22, { speed: 7, size: 0.9, life: 0.5 }); ctx.fx.emit('smoke', at, { count: 3, scale: 0.8 }); }
    }
  },

  // The sight line of a running lock, and heat off the open vents.
  frame(u, dt, ctx) {
    const fx = ctx?.fx;
    if (!fx || u.dist > 140) return;
    const d = u.data, sight = d.vigilSight;
    if (u.state === S.WINDUP && sight) {
      sight.at -= dt;
      if (sight.at <= 0) {
        const air = sight.y > u.y + 6;
        sight.at = air ? 0.18 : 0.09;
        const from = ctx.partPoint('barrels', MUZZLE);
        if (from) fx.tracer(from, [sight.x, sight.y, sight.z], air ? 'flak' : 'bolt', { flash: false });
      }
    }
    if (u.state === S.SPECIAL2) {
      d.vigilSmoke = (d.vigilSmoke ?? 0) + dt * 7;
      if (d.vigilSmoke < 1) return;
      d.vigilSmoke %= 1;
      const at = ctx.partPoint('vents', [0, 2.05, 0.68]);
      if (at) fx.emit('smoke', at, { count: 1, scale: 0.5, speed: 0.9 });
    }
  },
};
