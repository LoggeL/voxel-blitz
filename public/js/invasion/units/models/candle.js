// CANDLE: the Iron Choir's suicide drone. A wax-white candle body with a brass warhead and an amber wick for a
// nose, a flame for a tail and two ducted fan pods on short pylons. 6 parts: the body, one pod with its rotor on
// each side (a shot-off pod flies away with its rotor) and the tail flame, which stretches in the dive.
import { kit as K } from '../kit.js';

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

const POD = [0.31, 0.32, 0];
const AXIS_Y = 0.3;

/** Bake an emissive geometry at a lower albedo, so its glow stays orange under tone mapping. */
function deepen(g, k) {
  const m = K.merge([g]), c = m.getAttribute('color');
  for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * k, c.getY(i) * k * 0.72, c.getZ(i) * k * 0.5);
  return m;
}

function bodyGeometry(geo) {
  const list = [
    // The candle: wax column, brass bands, a skirt where it would drip.
    geo.cyl(0.105, 0.62, { axis: 'z', at: [0, AXIS_Y, 0.03], seg: 14, bevel: 0.01 }),
    geo.torus(0.108, 0.013, { mat: 'brass', axis: 'z', at: [0, AXIS_Y, -0.18], seg: 16, tubeSeg: 4 }),
    geo.torus(0.108, 0.013, { mat: 'brass', axis: 'z', at: [0, AXIS_Y, 0.2], seg: 16, tubeSeg: 4 }),
    geo.cyl(0.125, 0.05, { mat: 'shade', axis: 'z', at: [0, AXIS_Y, 0.09], seg: 14, r2: 0.112 }),
    // Warhead and wick.
    geo.tube([0, AXIS_Y, -0.28], [0, AXIS_Y, -0.5], 0.105, { mat: 'brass', r2: 0.03, seg: 12 }),
    deepen(geo.sphere(0.032, { mat: 'amber', at: [0, AXIS_Y, -0.525], seg: [8, 6], scale: [1, 1, 1.4] }), 0.6),
    // Tail nozzle with its ember, and four fins.
    geo.tube([0, AXIS_Y, 0.34], [0, AXIS_Y, 0.44], 0.085, { mat: 'dark', r2: 0.05, seg: 10 }),
    deepen(geo.cyl(0.042, 0.02, { mat: 'amber', axis: 'z', at: [0, AXIS_Y, 0.445], seg: 8 }), 0.6),
    // Ignition pin and emblem on the back.
    geo.tube([0, 0.395, -0.1], [0, 0.475, -0.14], 0.012, { mat: 'brass', r2: 0.005, seg: 5 }),
    geo.cross(0.11, { at: [0, 0.4, 0.06], rot: [-Math.PI / 2, 0, 0], d: 0.014 }),
  ];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
    list.push(geo.box(0.13, 0.012, 0.15, { mat: 'shade', at: [c * 0.15, AXIS_Y + s * 0.15, 0.29], rot: [0, 0, a], bevel: 0.004 }));
  }
  for (const x of [1, -1]) {
    list.push(deepen(geo.slit(0.012, 0.05, { at: [x * 0.105, AXIS_Y + 0.02, -0.14], d: 0.02 }), 0.6),
      geo.tube([x * 0.07, AXIS_Y, 0.0], [x * 0.17, 0.315, 0.0], 0.024, { mat: 'steel', seg: 6 }));
  }
  return list;
}

/** Right pod: duct ring, brass lip, hub and spokes, pylon back to the body. */
function podGeometry(geo) {
  const [cx, cy, cz] = POD;
  const list = [
    geo.torus(0.145, 0.02, { at: POD, seg: 20, tubeSeg: 5 }),
    geo.torus(0.145, 0.008, { mat: 'brass', at: [cx, cy + 0.03, cz], seg: 20, tubeSeg: 3 }),
    geo.cyl(0.035, 0.05, { mat: 'dark', at: [cx, cy - 0.012, cz], seg: 8 }),
    deepen(geo.sphere(0.022, { mat: 'amber', at: [cx, cy + 0.025, cz], seg: [8, 5] }), 0.6),
    geo.tube([0.17, 0.315, 0.0], [cx - 0.12, cy, cz], 0.02, { mat: 'steel', seg: 6 }),
  ];
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * TAU + 0.4;
    list.push(geo.tube([cx + Math.cos(a) * 0.035, cy - 0.012, cz + Math.sin(a) * 0.035],
      [cx + Math.cos(a) * 0.135, cy, cz + Math.sin(a) * 0.135], 0.007, { mat: 'steel', seg: 3 }));
  }
  return K.merge(list);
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
  build(kit) {
    const { geo, mirror } = kit;
    const pod = podGeometry(geo), rotor = rotorGeometry(geo);
    const L = p => [-p[0], p[1], p[2]];
    return { parts: [
      { name: 'body', parent: -1, pivot: [0, AXIS_Y, 0], shadow: false, geometry: bodyGeometry(geo) },
      { name: 'wingR', parent: 0, pivot: POD, shadow: false, geometry: pod },
      { name: 'rotorR', parent: 1, pivot: POD, shadow: false, geometry: rotor },
      { name: 'wingL', parent: 0, pivot: L(POD), shadow: false, geometry: mirror(pod) },
      { name: 'rotorL', parent: 3, pivot: L(POD), shadow: false, geometry: mirror(rotor) },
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
    if (u.state === S.SPECIAL) {
      // The dive: nose on the target, the fans screaming, the tail flame streaming out behind.
      pitch = clamp(u.aimPitch * 0.9, -1.2, 0.3);
      spin = 52; glow = 1.5;
      flame = 1.5 + 0.3 * Math.sin(t * 41 + sd);
      roll += 0.05 * Math.sin(t * 29);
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
      yaw = 9 * st;
      pitch = -0.7 * go;
      roll = 0.8 * go + 0.4 * Math.sin(st * 17);
      bob = 0;
      spin = 6 * Math.exp(-st * 2);
      flame = 0.9 + 0.5 * Math.abs(Math.sin(st * 37));
      glow = 1.2 + 1.1 * Math.abs(Math.sin(st * 33)) * Math.abs(Math.sin(st * 9));
    }
    pitch = clamp(pitch + flinch * 0.25, -1.3, 0.7);
    roll += flinch * 0.3 * (u.seed < 0.5 ? 1 : -1);
    d.spin = (d.spin + dt * spin) % TAU;

    p.glowAll(glow);
    p.rot('body', pitch, yaw, roll);
    p.move('body', 0, bob, 0);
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
