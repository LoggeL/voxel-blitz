// CANDLE: the Iron Choir's suicide drone. A run-down wax candle in a brass stick with a cherub's death mask for a nose,
// a flame for a tail and a ducted fan with ceramic feathers on each side (a shot-off wing flies away with its rotor).
// The dive is its telegraph: the wings fold back, the jaw tears open and it corkscrews down its own flame.
import { kit as K } from '../kit.js';

const { deepen } = K;

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

const POD = [0.31, 0.32, 0], ROOT = [0.1, 0.32, 0];
const AXIS_Y = 0.3;

function bodyGeometry(geo) {
  const y = AXIS_Y, along = points => geo.lathe(points, { mat: 'ceramic', rot: [-Math.PI / 2, 0, 0], at: [0, y, 0], seg: 16 });
  const ring = (z, r, tube = 0.012) => geo.torus(r, tube, { axis: 'z', at: [0, y, z], seg: 16, tubeSeg: 4 });
  return [
    // The candle: a wax pillar, fat at the shoulders, held in a brass stick. Lathe heights run toward the nose.
    along([[0.001, -0.27], [0.088, -0.265], [0.098, -0.2], [0.09, -0.08], [0.1, 0.04], [0.118, 0.13], [0.108, 0.19], [0.001, 0.2]]),
    // wax that ran back along it
    [0.4, 1.35, 2.2, 3.3, 4.4, 5.4].map((a, i) => {
      const c = Math.cos(a), v = Math.sin(a), z1 = 0.02 + (i * 0.37 % 0.2);
      return geo.limb([c * 0.106, y + v * 0.106, -0.13], [c * 0.098, y + v * 0.098, z1], 0.02, { mat: 'ceramic', r2: 0.028, seg: 6 });
    }),
    ring(0.2, 0.103), ring(0.262, 0.09, 0.016),
    geo.lathe([[0.095, 0], [0.12, 0.02], [0.125, 0.05], [0.1, 0.075]], { mat: 'brass', rot: [Math.PI / 2, 0, 0], at: [0, y, 0.18], seg: 14 }),
    geo.tube([0, y, 0.25], [0, y, 0.42], 0.075, { mat: 'dark', r2: 0.048, seg: 10 }),
    deepen(geo.cyl(0.042, 0.02, { mat: 'amber', axis: 'z', at: [0, y, 0.425], seg: 8 }), 0.6),
    // charge collar behind the face: three lit cells
    ring(-0.215, 0.098, 0.017),
    [0, 1, 2].map(i => { const a = Math.PI / 2 + i / 3 * TAU; return deepen(geo.sphere(0.024, { mat: 'core', at: [Math.cos(a) * 0.112, y + Math.sin(a) * 0.112, -0.17], seg: [8, 5] }), 0.6); }),
    // tail: four barbed brass fins
    [0, 1, 2, 3].map(i => {
      const a = Math.PI / 4 + i * Math.PI / 2, c = Math.cos(a), v = Math.sin(a);
      return [geo.box(0.12, 0.011, 0.12, { mat: 'brass', at: [c * 0.13, y + v * 0.13, 0.32], rot: [0, 0, a], bevel: 0 }),
        geo.cone(0.018, 0.12, { mat: 'brass', axis: 'z', at: [c * 0.19, y + v * 0.19, 0.42], seg: 5 })];
    }),
    // sockets of the wings
    [1, -1].map(x => geo.sphere(0.036, { mat: 'brass', at: [x * 0.105, 0.32, 0], seg: [9, 6] })),
  ];
}

/** The face on the nose: a cherub's death mask, wick burning on its brow. */
function headGeometry(geo) {
  const y = AXIS_Y, z = -0.29;
  return [
    geo.sphere(0.098, { mat: 'dark', at: [0, y, z + 0.02], scale: [0.95, 1.02, 0.95], seg: [12, 8] }),
    geo.sphere(0.112, { mat: 'ceramic', at: [0, y + 0.012, z + 0.01], scale: [0.96, 1.04, 1.12], seg: [14, 6], theta: [0, 1.36] }),
    geo.limb([0.068, y - 0.012, z - 0.06], [0.026, y - 0.03, z - 0.098], 0.022, { mat: 'ceramic', r2: 0.016, seg: 6 }),
    geo.limb([-0.068, y - 0.012, z - 0.06], [-0.026, y - 0.03, z - 0.098], 0.022, { mat: 'ceramic', r2: 0.016, seg: 6 }),
    geo.box(0.02, 0.05, 0.03, { mat: 'ceramic', at: [0, y + 0.006, z - 0.104], bevel: 0 }),
    [1, -1].map(x => deepen(geo.sphere(0.023, { mat: 'amber', at: [x * 0.041, y + 0.014, z - 0.086], scale: [1.15, 0.8, 0.7], seg: [8, 5] }), 0.7)),
    deepen(geo.sphere(0.03, { mat: 'core', at: [0, y - 0.05, z - 0.06], seg: [8, 5] }), 0.6),
    [-1, 0, 1].map(i => geo.cone(0.0075, 0.024, { mat: 'brass', at: [i * 0.02, y - 0.05, z - 0.1], rot: [Math.PI, 0, 0], seg: 4 })),
    // crown with the wick
    geo.torus(0.062, 0.011, { at: [0, y + 0.1, z + 0.02], seg: 12, tubeSeg: 4 }),
    geo.cone(0.02, 0.09, { mat: 'dark', at: [0, y + 0.14, z + 0.02], seg: 6 }),
    deepen(geo.sphere(0.017, { mat: 'amber', at: [0, y + 0.185, z + 0.02], scale: [1, 1.7, 1], seg: [7, 5] }), 0.65),
  ];
}

function jawGeometry(geo) {
  const y = AXIS_Y, z = -0.29;
  return [
    geo.plate(0.09, 0.034, 0.02, { mat: 'ceramic', at: [0, y - 0.085, z - 0.078], bend: 1.8 }),
    [1, -1].map(x => geo.limb([x * 0.045, y - 0.082, z - 0.05], [x * 0.075, y - 0.035, z + 0.02], 0.012, { mat: 'brass', seg: 5 })),
    [-1.5, -0.5, 0.5, 1.5].map(i => geo.cone(0.0075, 0.026, { mat: 'brass', at: [i * 0.017, y - 0.06, z - 0.088], seg: 4 })),
  ];
}

/** Right wing: a ducted fan with three ceramic feathers behind it. */
function podGeometry(geo) {
  const [cx, cy, cz] = POD;
  const feather = (x, z, yaw, l) => [
    geo.box(0.055, 0.01, l, { mat: 'ceramic', at: [x, cy - 0.004, z + l / 2], rot: [0.08, yaw, 0], bevel: 0 }),
    geo.cone(0.028, 0.07, { mat: 'brass', axis: 'z', scale: [1, 0.2, 1], at: [x + Math.sin(yaw) * (l / 2 + 0.03), cy - 0.012, z + l / 2 + Math.cos(yaw) * (l / 2 + 0.03)], rot: [0.08, yaw, 0], seg: 5 }),
  ];
  return K.merge([
    geo.lathe([[0.128, -0.022], [0.152, -0.026], [0.162, 0.0], [0.15, 0.026], [0.13, 0.02]], { mat: 'ceramic', at: POD, seg: 20 }),
    geo.torus(0.148, 0.009, { mat: 'brass', at: [cx, cy + 0.028, cz], seg: 20, tubeSeg: 3 }),
    geo.cyl(0.033, 0.05, { mat: 'dark', at: [cx, cy - 0.012, cz], seg: 8 }),
    deepen(geo.sphere(0.021, { mat: 'amber', at: [cx, cy + 0.025, cz], seg: [8, 5] }), 0.6),
    geo.limb([0.1, 0.32, 0], [cx - 0.13, cy, cz], 0.026, { mat: 'steel', seg: 6 }),
    geo.tube([0.1, 0.32, -0.02], [cx - 0.09, cy, cz - 0.11], 0.011, { mat: 'brass', seg: 5 }),
    [0, 1, 2, 3].map(i => {
      const a = i / 4 * TAU + 0.4;
      return geo.tube([cx + Math.cos(a) * 0.03, cy - 0.012, cz + Math.sin(a) * 0.03], [cx + Math.cos(a) * 0.135, cy, cz + Math.sin(a) * 0.135], 0.007, { mat: 'steel', seg: 3 });
    }),
    feather(cx - 0.06, cz + 0.14, 0.05, 0.15), feather(cx + 0.015, cz + 0.145, 0.28, 0.19), feather(cx + 0.085, cz + 0.115, 0.55, 0.16),
  ]);
}

function rotorGeometry(geo) {
  const list = [];
  for (let i = 0; i < 3; i++) {
    const blade = geo.box(0.11, 0.006, 0.034, { mat: 'steel', at: [0.07, 0, 0], bevel: 0, tint: 0.8 });
    blade.rotateX(0.3);
    blade.rotateY(i / 3 * TAU);
    list.push(blade);
  }
  const g = K.merge(list);
  g.translate(POD[0], POD[1] + 0.012, POD[2]);
  return g;
}

function flameGeometry(geo) {
  return K.merge([
    deepen(geo.cone(0.075, 0.55, { mat: 'flame', axis: 'z', at: [0, AXIS_Y, 0.73], seg: 8 }), 0.55),
    deepen(geo.cone(0.04, 0.34, { mat: 'amber', axis: 'z', at: [0, AXIS_Y, 0.62], seg: 6 }), 0.7),
  ]);
}

export default {
  id: 'candle',
  // It banks by itself.
  motion: { lean: 0.5, free: ['rotorR', 'rotorL', 'flame'], fall: null },
  build(kit) {
    const { geo, mirror } = kit;
    const pod = podGeometry(geo), rotor = rotorGeometry(geo);
    const L = p => [-p[0], p[1], p[2]];
    return { parts: [
      { name: 'body', parent: -1, pivot: [0, AXIS_Y, 0], shadow: false, geometry: bodyGeometry(geo) },
      { name: 'wingR', parent: 0, pivot: ROOT, shadow: false, geometry: pod },
      { name: 'rotorR', parent: 1, pivot: POD, shadow: false, geometry: rotor },
      { name: 'wingL', parent: 0, pivot: L(ROOT), shadow: false, geometry: mirror(pod) },
      { name: 'rotorL', parent: 3, pivot: L(POD), shadow: false, geometry: mirror(rotor) },
      { name: 'head', parent: 0, pivot: [0, AXIS_Y, -0.25], shadow: false, geometry: headGeometry(geo) },
      { name: 'jaw', parent: 5, pivot: [0, AXIS_Y - 0.035, -0.27], shadow: false, geometry: jawGeometry(geo) },
      { name: 'flame', parent: 0, pivot: [0, AXIS_Y, 0.46], shadow: false, geometry: flameGeometry(geo) },
    ] };
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE, d = u.data, st = u.stateTime, sd = u.seed * TAU;
    const pace = clamp(u.speed / (u.def?.speed || 12), 0, 1.7);
    if (d.t === undefined) { d.t = t; d.yaw = u.yaw; d.bank = 0; d.spin = sd; }
    let dt = t - d.t;
    dt = dt > 0 ? Math.min(dt, 0.1) : 0;
    d.t = t;
    if (dt > 1e-4) {
      const dy = u.yaw - d.yaw, turn = Math.atan2(Math.sin(dy), Math.cos(dy)) / dt;
      d.yaw = u.yaw;
      d.bank += (clamp(turn * 0.2, -0.9, 0.9) - d.bank) * (1 - Math.exp(-dt * 6));
    }
    const flinch = A.flinch(u, 10), hurt = (u.lost('wingL') ? 1 : 0) + (u.lost('wingR') ? 1 : 0);
    let pitch = -0.18 * pace + clamp(u.vy * 0.03, -0.3, 0.3), roll = d.bank + 0.04 * Math.sin(t * 1.7 + sd), yaw = 0;
    let bob = 0.02 * Math.sin(t * 3.1 + sd), spin = 24 + 12 * pace, flame = 0.75 + 0.45 * pace, glow = 1;
    // Wings beat with the pace, dip into a turn and look around.
    let sweep = 0.1 * pace, flap = 0.07 * Math.sin(t * 5.3 + sd) + 0.05 * Math.sin(t * 13 + sd), gape = 0.12 + 0.08 * Math.sin(t * 2.3 + sd), hx = -0.1 * pace, hy = 0.4 * Math.sin(t * 1.3 + sd) * Math.sin(t * 0.47 + sd);
    if (u.state === S.SPECIAL) {
      // The dive: nose on the target, wings folded back, jaw torn open, the whole thing corkscrewing down its flame.
      const go = A.smooth(st / 0.18);
      sweep = 0.95 * go; flap = 0.25 * go + 0.03 * Math.sin(t * 60); gape = go * (0.85 + 0.12 * Math.sin(t * 47)); hx = 0.12 * go; hy = 0;
      pitch = clamp(u.aimPitch * 0.9, -1.2, 0.3);
      spin = 52; glow = 1.5;
      flame = 1.5 + 0.3 * Math.sin(t * 41 + sd);
      roll += (hurt ? 0 : st * 5.5 * (u.seed < 0.5 ? 1 : -1)) + 0.05 * Math.sin(t * 29);
    }
    if (hurt === 1) {
      // One pod gone: it cartwheels off its heading.
      roll += 0.95 * Math.sin(t * 6.5 + sd);
      pitch += 0.35 * Math.sin(t * 4.3 + sd * 1.7);
      yaw = 0.45 * Math.sin(t * 3.3 + sd);
      spin *= 0.6;
    }
    if (u.state === S.DYING) {
      // Down and burning; on the ground the fuse hisses: the flame flares and the whole body sparks.
      const go = A.smooth(st / 0.25);
      yaw = 9 * st; gape = 0.5; flap = -0.5 * go;
      pitch = -0.7 * go;
      roll = 0.8 * go + 0.4 * Math.sin(st * 17);
      bob = 0;
      spin = 6 * Math.exp(-st * 2);
      flame = 0.9 + 0.5 * Math.abs(Math.sin(st * 37));
      glow = 1.2 + 1.1 * Math.abs(Math.sin(st * 33)) * Math.abs(Math.sin(st * 9));
    }
    pitch = clamp(pitch + flinch * 0.25, -1.3, 0.7);
    roll -= flinch * 0.3 * A.fallSide(u);
    d.spin = (d.spin + dt * spin) % TAU;

    p.glowAll(glow);
    p.rot('body', pitch, yaw, roll);
    p.move('body', 0, bob, 0);
    p.rot('head', hx - pitch * 0.35 * (u.state === S.SPECIAL ? 0 : 1), hy, 0);
    p.rot('jaw', -gape, 0, 0);
    p.glow('head', glow * (0.8 + gape));
    p.rot('wingR', 0, -sweep, flap - 0.35 * d.bank);
    p.rot('wingL', 0, sweep, -flap - 0.35 * d.bank);
    p.rot('rotorR', 0, d.spin, 0);
    p.rot('rotorL', 0, -d.spin, 0);
    p.scale('flame', flame);
    p.glow('flame', glow * (0.9 + 0.2 * Math.sin(t * 37 + sd)));
  },

  custom(name, args, ctx) {
    if (!ctx?.fx || !ctx.partPoint) return;
    if (name === 'boost') {
      const at = ctx.partPoint('body', [0, AXIS_Y, 0.3]);
      if (at) ctx.fx.sparks(at[0], at[1], at[2], 10, { color: 0xffb347, speed: 4, size: 0.6, life: 0.35 });
    } else if (name === 'part') {
      const at = ctx.partPoint('body', [args?.[0] === 'wingL' ? -POD[0] : POD[0], POD[1], 0]);
      if (at) {
        ctx.fx.sparks(at[0], at[1], at[2], 10, { speed: 5, size: 0.7, life: 0.4 });
        ctx.fx.emit('smoke', at, { count: 2, scale: 0.4 });
      }
    }
  },

  // The trail of sparks behind it, and a hiss of them while it burns down.
  frame(u, dt, ctx) {
    if (u.dist > 110 || !ctx?.fx || !ctx.partPoint) return;
    const d = u.data, dying = u.state === K.anim.STATE.DYING;
    d.fx = (d.fx || 0) - dt;
    if (d.fx > 0) return;
    d.fx = dying ? 0.03 : u.dist > 55 ? 0.1 : 0.05;
    const at = ctx.partPoint('flame', [0, AXIS_Y, 0.6]);
    if (!at) return;
    ctx.fx.sparks(at[0], at[1], at[2], dying ? 4 : 2, { color: 0xffb347, speed: dying ? 3.5 : 1.4, size: dying ? 0.7 : 0.5, life: dying ? 0.45 : 0.3 });
    if (dying || Math.random() < 0.25) ctx.fx.emit('smoke', at, { count: 1, scale: 0.35 });
  },
};
