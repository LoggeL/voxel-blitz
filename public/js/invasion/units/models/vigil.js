// VIGIL: the Iron Choir's field gun. Three outriggers, a gunmetal column and a ceramic head that turns
// with the aim; twin barrels in a pitching cradle and the burning lantern on top, which is the weak point.
import { kit as K } from '../kit.js';

const PI = Math.PI;
const TRUNNION = [0, 1.84, -0.4];
const MUZZLE = [0, 1.84, -1.34];
const LEGS = [0, 1, 2].map(i => {
  const a = PI / 3 + i / 3 * PI * 2, s = Math.sin(a), c = Math.cos(a);
  return { name: `leg${i}`, a, s, c, hip: [s * 0.27, 0.62, c * 0.27] };
});

function buildBase(geo) {
  return [
    geo.cyl(0.34, 0.2, { mat: 'steel', at: [0, 0.6, 0], seg: 16, bevel: 0.04 }),
    geo.torus(0.35, 0.04, { mat: 'brass', at: [0, 0.66, 0], seg: 18, tubeSeg: 4 }),
    geo.cyl(0.24, 0.3, { mat: 'dark', at: [0, 0.4, 0], r2: 0.3, seg: 12 }),
    geo.cone(0.17, 0.3, { mat: 'brass', at: [0, 0.16, 0], seg: 10, rot: [PI, 0, 0] }),
  ];
}

function buildLeg(geo, L) {
  const at = (r, y, side = 0) => [L.s * r + L.c * side, y, L.c * r - L.s * side];
  const g = [
    geo.tube(at(0.26, 0.64), at(0.84, 0.12), 0.075, { mat: 'steel', seg: 7 }),
    geo.tube(at(0.24, 0.4), at(0.66, 0.2), 0.04, { mat: 'brass', seg: 6 }),
    geo.box(0.22, 0.2, 0.5, { at: at(0.53, 0.47), rot: [0.72, L.a, 0], bevel: 0.07 }),
    geo.cyl(0.19, 0.1, { at: at(0.84, 0.05), seg: 10, mat: 'ceramic', bevel: 0.03 }),
    geo.cyl(0.11, 0.08, { mat: 'brass', at: at(0.84, 0.13), seg: 8 }),
    geo.box(0.05, 0.05, 0.18, { mat: 'amber', at: at(0.5, 0.6), rot: [0.72, L.a, 0], bevel: 0 }),
  ];
  return g;
}

function buildColumn(geo) {
  const g = [
    geo.cyl(0.21, 0.78, { mat: 'steel', at: [0, 1.08, 0], seg: 14 }),
    geo.torus(0.23, 0.035, { mat: 'brass', at: [0, 0.79, 0], seg: 16, tubeSeg: 3 }),
    geo.torus(0.23, 0.035, { mat: 'brass', at: [0, 1.38, 0], seg: 16, tubeSeg: 3 }),
    geo.cyl(0.4, 0.1, { mat: 'dark', at: [0, 1.43, 0], seg: 18, bevel: 0.03 }),
  ];
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * PI * 2 + PI / 4;
    g.push(geo.plate(0.3, 0.46, 0.06, { at: [Math.sin(a) * 0.29, 1.08, Math.cos(a) * 0.29], rot: [0, a + PI, 0], bend: 0.9 }));
  }
  return g;
}

function buildHead(geo) {
  const g = [
    // gunmetal ring and the ceramic drum
    geo.cyl(0.6, 0.1, { mat: 'steel', at: [0, 1.52, 0], seg: 22, bevel: 0.03 }),
    geo.torus(0.615, 0.035, { mat: 'brass', at: [0, 1.56, 0], seg: 22, tubeSeg: 3 }),
    geo.lathe([[0.001, 1.53], [0.56, 1.54], [0.6, 1.66], [0.6, 1.98], [0.52, 2.12], [0.36, 2.19], [0.001, 2.2]], { mat: 'ceramic', seg: 22 }),
    // face: dark embrasure for the guns, brass brow, the amber sight
    geo.box(0.62, 0.34, 0.2, { mat: 'dark', at: [0, 1.8, -0.55], bevel: 0.06 }),
    geo.box(0.72, 0.07, 0.26, { mat: 'brass', at: [0, 2.01, -0.53], bevel: 0.02 }),
    geo.slit(0.4, 0.05, { at: [0, 2.085, -0.535], d: 0.08 }),
    geo.slit(0.07, 0.07, { at: [0, 1.62, -0.6], d: 0.06 }),
    // shield wings
    geo.box(0.12, 0.6, 0.34, { at: [0.57, 1.83, -0.4], rot: [0, -0.5, 0], bevel: 0.05 }),
    geo.box(0.12, 0.6, 0.34, { at: [-0.57, 1.83, -0.4], rot: [0, 0.5, 0], bevel: 0.05 }),
    // ammunition drum on the right flank and its feed
    geo.cyl(0.24, 0.2, { mat: 'brass', axis: 'x', at: [0.67, 1.76, 0.14], seg: 14, bevel: 0.03 }),
    geo.cyl(0.1, 0.24, { mat: 'dark', axis: 'x', at: [0.68, 1.76, 0.14], seg: 10 }),
    geo.tube([0.64, 1.9, 0.02], [0.3, 1.9, -0.42], 0.055, { mat: 'dark', seg: 6 }),
    // socket of the lantern
    geo.cyl(0.29, 0.07, { mat: 'brass', at: [0, 2.21, 0], seg: 16 }),
  ];
  for (const s of [-1, 1]) g.push(geo.slit(0.05, 0.22, { at: [s * 0.612, 1.82, -0.1], rot: [0, PI / 2, 0], d: 0.04 }));
  // the choir's cross on the left flank
  g.push(geo.cross(0.3, { at: [-0.62, 1.82, 0.2], rot: [0, -PI / 2, 0], d: 0.04 }));
  return g;
}

function buildVents(geo) {
  const g = [];
  for (let i = 0; i < 3; i++) g.push(geo.box(0.5, 0.075, 0.07, { mat: i === 1 ? 'brass' : 'steel', at: [0, 1.7 + i * 0.13, 0.62], rot: [-0.25, 0, 0], bevel: 0.015 }));
  g.push(geo.box(0.42, 0.36, 0.04, { mat: 'flame', at: [0, 1.83, 0.585], bevel: 0 }));
  return g;
}

function buildCradle(geo) {
  const [x, y, z] = TRUNNION;
  return [
    geo.box(0.46, 0.26, 0.42, { mat: 'steel', at: [x, y, z - 0.16], bevel: 0.07 }),
    geo.cyl(0.1, 0.6, { mat: 'brass', axis: 'x', at: TRUNNION, seg: 10 }),
    geo.box(0.5, 0.07, 0.3, { at: [x, y + 0.16, z - 0.2], bevel: 0.025 }),
  ];
}

function buildBarrels(geo) {
  const g = [];
  for (const s of [-1, 1]) {
    const x = s * 0.13;
    g.push(
      geo.tube([x, 1.84, -0.7], [x, 1.84, -1.22], 0.062, { mat: 'steel', seg: 10 }),
      geo.cyl(0.092, 0.2, { mat: 'ceramic', axis: 'z', at: [x, 1.84, -0.84], seg: 10, bevel: 0.02 }),
      geo.cyl(0.085, 0.14, { mat: 'brass', axis: 'z', at: [x, 1.84, -1.27], seg: 10, bevel: 0.02 }),
      geo.cyl(0.042, 0.03, { mat: 'amber', axis: 'z', at: [x, 1.84, -1.345], seg: 8 }),
    );
  }
  return g;
}

function buildLantern(geo) {
  const g = [
    geo.sphere(0.215, { mat: 'core', at: [0, 2.46, 0], scale: [1, 1.05, 1], seg: [14, 9] }),
    geo.torus(0.25, 0.026, { mat: 'brass', at: [0, 2.3, 0], seg: 16, tubeSeg: 3 }),
    geo.torus(0.25, 0.026, { mat: 'brass', at: [0, 2.6, 0], seg: 16, tubeSeg: 3 }),
    geo.lathe([[0.27, 2.62], [0.2, 2.68], [0.07, 2.72], [0.05, 2.78], [0.001, 2.8]], { mat: 'brass', seg: 16 }),
  ];
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * PI * 2;
    g.push(geo.box(0.045, 0.42, 0.045, { mat: 'brass', at: [Math.sin(a) * 0.255, 2.43, Math.cos(a) * 0.255], rot: [0, a, 0], bevel: 0 }));
  }
  return g;
}

export default {
  id: 'vigil',
  // A shot-off gun head loses its cradle and barrels; the head ring stays up as cover.
  breaks: { head: ['cradle'] },
  build(kit) {
    const { geo } = kit;
    const parts = [
      { name: 'base', parent: -1, pivot: [0, 0.6, 0], geometry: buildBase(geo) },
      { name: 'column', parent: 0, pivot: [0, 0.7, 0], geometry: buildColumn(geo), shadow: true },
      { name: 'head', parent: 1, pivot: [0, 1.48, 0], geometry: buildHead(geo), shadow: true },
      { name: 'cradle', parent: 2, pivot: TRUNNION.slice(), geometry: buildCradle(geo), shadow: false },
      { name: 'barrels', parent: 3, pivot: TRUNNION.slice(), geometry: buildBarrels(geo), shadow: true },
      { name: 'vents', parent: 2, pivot: [0, 1.66, 0.58], geometry: buildVents(geo), shadow: false },
      { name: 'lantern', parent: 2, pivot: [0, 2.22, 0], geometry: buildLantern(geo), shadow: true },
    ];
    for (const L of LEGS) parts.push({ name: L.name, parent: 0, pivot: L.hip.slice(), geometry: buildLeg(geo, L), shadow: true });
    return { parts };
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE, T = u.stateTime, ts = t + u.seed * 9;
    let yaw = u.aimYaw, pitch = u.aimPitch, kick = 0, vents = 0, glow = 1, eyes = 0.9 + 0.1 * Math.sin(ts * 2);
    let core = 1 + 0.15 * Math.sin(ts * 2.4), bore = 0.35, heat = 0.12;
    let column = 0, head = 0, fold = 0, lantern = 0, tiltX = 0, tiltZ = 0, droop = 0, splay = 0;

    switch (u.state) {
      case S.SPECIAL: {
        // unfolding: legs swing down, the column rises out of them, head and lantern follow
        const legs = A.easeOut(T / 0.8), rise = A.smooth((T - 0.55) / 0.9), up = A.smooth((T - 1.25) / 0.8);
        fold = 1 - legs;
        column = -0.62 * (1 - rise);
        head = -0.34 * (1 - up);
        lantern = -0.3 * (1 - A.smooth((T - 1.9) / 0.5));
        eyes = 0.2 + 0.9 * up;
        core = 0.3 + 1.2 * A.smooth((T - 1.9) / 0.6);
        break;
      }
      case S.WINDUP: {
        const c = A.smooth(T / 0.9);
        eyes = 1 + 2.2 * c + 0.35 * Math.sin(T * 26) * c;
        bore = 0.35 + 3 * c;
        core = 1 + 0.8 * c;
        kick = 0.05 * c;
        break;
      }
      case S.ATTACK:
        kick = 0.05 + A.recoil(u, 18) * 0.13;
        eyes = 2.2; bore = 1.6 + A.recoil(u, 12) * 3; core = 1.6;
        break;
      case S.SPECIAL2: {
        const open = A.smooth(T / 0.25) * (1 - A.smooth((T - 1.15) / 0.25));
        vents = open; heat = 0.12 + 1.6 * open;
        eyes = 0.55; bore = 0.35 + 1.4 * Math.exp(-T * 2.5); core = 1.5 + 0.5 * Math.sin(T * 9) * open;
        droop = 0.2 * open;
        break;
      }
      case S.DYING: {
        const e = A.smooth(T / 0.55), b = Math.abs(Math.sin(T * 8)) * Math.exp(-T * 3);
        column = -0.3 * e; head = -0.1 * e; splay = 0.35 * e;
        tiltX = -0.5 * e + 0.08 * b; tiltZ = 0.32 * e; droop = 0.75 * e;
        glow = 1 - 0.93 * A.smooth((T - 0.2) / 1.2);
        core = glow * (1 + 1.4 * b);
        break;
      }
      default: break;
    }
    const flinch = A.flinch(u);
    tiltX += flinch * 0.04;
    if (u.state === S.DYING) p.glowAll(glow);

    p.move('column', 0, column, 0);
    p.rot('head', tiltX, yaw, tiltZ);
    p.move('head', 0, head, 0);
    p.rot('cradle', pitch - droop, 0, 0);
    p.move('barrels', 0, -kick * Math.sin(pitch), kick);
    p.rot('vents', vents * 0.75, 0, 0);
    p.glow('vents', heat);
    p.glow('head', eyes * glow);
    p.glow('barrels', bore * glow);
    p.move('lantern', 0, lantern, 0);
    p.glow('lantern', core);
    for (const L of LEGS) {
      // Positive swings the foot up against the column, negative lets the leg splay out.
      const a = fold * 1.95 - splay * 0.5;
      p.rot(L.name, -L.c * a, 0, L.s * a);
    }
  },

  custom(name, args, ctx) {
    if (name !== 'lock' || !ctx?.unit) return;
    const data = ctx.unit.data ??= {};
    data.vigilSight = { x: args[0], y: args[1], z: args[2], at: 0 };
  },

  // The sight line of a running lock, and heat off the open vents.
  frame(u, dt, ctx) {
    const fx = ctx?.fx;
    if (!fx || u.dist > 140) return;
    const S = K.anim.STATE, d = u.data, sight = d.vigilSight;
    if (u.state === S.WINDUP && sight) {
      sight.at -= dt;
      if (sight.at <= 0) {
        sight.at = 0.09;
        const from = ctx.partPoint('barrels', MUZZLE);
        if (from) fx.tracer(from, [sight.x, sight.y, sight.z], 'bolt', { flash: false });
      }
    }
    if (u.state === S.SPECIAL2) {
      d.vigilSmoke = (d.vigilSmoke ?? 0) + dt * 7;
      if (d.vigilSmoke < 1) return;
      d.vigilSmoke %= 1;
      const at = ctx.partPoint('vents', [0, 1.95, 0.7]);
      if (at) fx.emit('smoke', at, { count: 1, scale: 0.5, speed: 0.9 });
    }
  },
};
