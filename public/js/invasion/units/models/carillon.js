// CARILLON: the Iron Choir's flak carriage. A low tracked hull, a turret like the front of a chapel, four organ pipes in
// a cradle that tips up to the sky, and a yoke of small bells behind them that swing with every shot.
// The glowing magazine at the back is the weak point. Pipes down and vents open: it has nothing to fire.
import { kit as K } from '../kit.js';

const { deepen } = K;
const PI = Math.PI, TAU = PI * 2;
/** Pivot of the pipes; behaviors/carillon.js has the same numbers. */
const TRUNNION = [0, 2.08, 0];
const MUZZLE_Z = -2.35;
/** Four pipes: x, y off the pivot, radius, length to the mouth. */
const PIPES = [[-0.24, 0.18, 0.115, 2.35], [0.24, 0.18, 0.115, 2.35], [-0.24, -0.16, 0.095, 2.05], [0.24, -0.16, 0.095, 2.05]];
const AXLE_F = -1.42, AXLE_R = 1.42, WHEEL = 0.42, TRACK_X = 1.14;
/** Metres between two cleats of a track. */
const LINK = 0.284, CLEATS = 10;

function buildChassis(geo) {
  return [
    geo.box(1.7, 0.5, 3.3, { mat: 'steel', at: [0, 0.68, 0], bevel: 0.08 }),
    geo.box(1.86, 0.34, 2.5, { at: [0, 1.06, 0.2], bevel: 0.1, seg: 2 }),
    // the sloped nose with its lancet and cross, the tail with two exhausts
    geo.box(1.74, 0.09, 1.02, { at: [0, 0.98, -1.4], rot: [-0.62, 0, 0], bevel: 0.03 }),
    geo.box(1.5, 0.4, 0.08, { mat: 'shade', at: [0, 0.6, -1.72], rot: [0.35, 0, 0], bevel: 0.02 }),
    geo.cross(0.42, { at: [0, 1.06, -1.4], rot: [-0.62 - PI / 2 + PI, 0, 0], d: 0.05, bevel: 0 }),
    [-1, 1].map(s => [
      geo.slit(0.3, 0.05, { at: [s * 0.55, 0.84, -1.72], rot: [-0.62, 0, 0], d: 0.06 }),
      geo.box(0.6, 0.07, 3.7, { at: [s * TRACK_X, 1.1, 0], bevel: 0.025 }),
      geo.box(0.05, 0.22, 3.5, { mat: 'shade', at: [s * 1.43, 1.0, 0], bevel: 0.015 }),
      [-1.1, -0.1, 0.9].map(z => geo.box(0.06, 0.26, 0.08, { mat: 'brass', at: [s * 1.44, 0.99, z], bevel: 0 })),
      geo.cyl(0.1, 0.5, { mat: 'dark', axis: 'z', at: [s * 0.52, 0.98, 1.72], seg: 9 }),
      geo.torus(0.105, 0.02, { axis: 'z', at: [s * 0.52, 0.98, 1.96], seg: 10, tubeSeg: 3 }),
    ]),
    geo.cyl(0.86, 0.12, { mat: 'dark', at: [0, 1.29, 0.05], seg: 24 }),
    geo.torus(0.86, 0.045, { mat: 'brass', at: [0, 1.3, 0.05], seg: 26, tubeSeg: 4 }),
  ];
}

/** Belt, road wheels and end wheels of one side; the cleats are a part of their own that slides. */
function buildTrack(geo, s) {
  const x = s * TRACK_X, y = WHEEL + 0.06, out = [];
  for (const top of [0, 1]) out.push(geo.box(0.44, 0.07, AXLE_R - AXLE_F, { mat: 'dark', bevel: 0, at: [x, top ? y + WHEEL : 0.05, 0] }));
  for (const [z, dir] of [[AXLE_F, -1], [AXLE_R, 1]]) {
    for (let i = 0; i < 5; i++) {
      const a = (i + 0.5) / 5 * PI;
      out.push(geo.box(0.44, 0.08, 0.3, { mat: 'dark', bevel: 0, at: [x, y + Math.cos(a) * WHEEL, z + dir * Math.sin(a) * WHEEL], rot: [dir * a, 0, 0] }));
    }
    out.push(geo.cyl(WHEEL - 0.06, 0.34, { mat: 'steel', axis: 'x', at: [x, y, z], seg: 12 }), geo.cyl(0.2, 0.42, { mat: 'brass', axis: 'x', at: [x, y, z], seg: 9 }));
  }
  for (const z of [-0.72, 0, 0.72]) out.push(geo.cyl(0.33, 0.32, { mat: 'steel', axis: 'x', at: [x, 0.42, z], seg: 12 }), geo.cyl(0.14, 0.4, { mat: 'brass', axis: 'x', at: [x, 0.42, z], seg: 8 }));
  return out;
}

const buildCleats = (geo, s) => Array.from({ length: CLEATS }, (_, i) => [0.012, 2 * WHEEL + 0.12].map(y =>
  geo.box(0.5, 0.045, 0.1, { mat: 'steel', bevel: 0, at: [s * TRACK_X, y, AXLE_F + LINK * (i + 0.5)] })));

function buildTurret(geo) {
  const g = [
    geo.lathe([[0.001, 1.36], [0.78, 1.38], [0.84, 1.48], [0.8, 1.62], [0.001, 1.66]], { mat: 'steel', seg: 22, at: [0, 0, 0.05] }),
    // the magazine: a burning drum in a cage at the back
    deepen(geo.cyl(0.36, 0.86, { mat: 'core', axis: 'x', at: [0, 1.94, 1.06], seg: 16 }), 0.62),
    [-0.42, -0.14, 0.14, 0.42].map(x => geo.torus(0.385, 0.034, { axis: 'x', at: [x, 1.94, 1.06], seg: 18, tubeSeg: 4 })),
    [0.3, 1.5, 2.7].map(a => geo.box(0.92, 0.05, 0.05, { mat: 'brass', bevel: 0, at: [0, 1.94 + Math.sin(a) * 0.39, 1.06 + Math.cos(a) * 0.39] })),
    geo.box(1.0, 0.2, 0.5, { mat: 'steel', at: [0, 1.52, 0.92], bevel: 0.04 }),
    // the lancet between the cheeks, under the pipes
    geo.arch(0.62, 0.42, 0.1, { mat: 'brass', frame: 0.045, point: 0.8, bevel: 0, at: [0, 1.4, -0.74] }),
    deepen(geo.arch(0.5, 0.34, 0.05, { mat: 'amber', point: 0.8, bevel: 0, at: [0, 1.42, -0.74] }), 0.55),
  ];
  for (const s of [-1, 1]) g.push(
    // cheeks that carry the trunnion, with a gable and a pinnacle each
    geo.box(0.2, 0.94, 1.1, { at: [s * 0.66, 1.92, -0.02], bevel: 0.06, seg: 2 }),
    geo.box(0.26, 0.09, 1.16, { mat: 'brass', at: [s * 0.66, 2.38, -0.02], bevel: 0.02 }),
    geo.arch(0.7, 0.42, 0.16, { mat: 'shade', point: 0.9, bevel: 0.02, at: [s * 0.66, 2.42, -0.02], rot: [0, PI / 2, 0] }),
    geo.cone(0.07, 0.36, { mat: 'brass', at: [s * 0.66, 2.98, -0.02], seg: 6 }),
    geo.cyl(0.21, 0.1, { mat: 'steel', axis: 'x', at: [s * 0.79, TRUNNION[1], 0], seg: 14 }),
    geo.torus(0.21, 0.028, { axis: 'x', at: [s * 0.84, TRUNNION[1], 0], seg: 16, tubeSeg: 4 }),
    geo.slit(0.05, 0.3, { at: [s * 0.77, 1.7, -0.38], rot: [0, PI / 2, 0], d: 0.05 }),
    geo.plate(0.5, 0.62, 0.06, { at: [s * 0.6, 1.78, -0.7], rot: [0, -s * 0.5, 0], bend: 0.5 }),
  );
  return g;
}

function buildCradle(geo) {
  return [
    geo.cyl(0.13, 1.16, { mat: 'brass', axis: 'x', at: TRUNNION, seg: 12 }),
    geo.box(0.82, 0.66, 0.56, { mat: 'steel', at: [0, TRUNNION[1], -0.1], bevel: 0.07 }),
    geo.box(0.88, 0.1, 0.42, { mat: 'ceramic', at: [0, TRUNNION[1] + 0.37, -0.12], bevel: 0.03 }),
    geo.cyl(0.05, 0.9, { mat: 'brass', axis: 'z', at: [0, TRUNNION[1] + 0.01, -0.72], seg: 8 }),
  ];
}

/** Pipes `i` and its diagonal partner: they kick together. */
function buildPipes(geo, list) {
  return list.map(([px, py, r, len]) => {
    const y = TRUNNION[1] + py;
    return [
      geo.tube([px, y, -0.3], [px, y, -len + 0.1], r * 0.82, { mat: 'steel', seg: 12 }),
      // the foot of the pipe, its lip with the light behind it, three collars and the flared mouth
      geo.lathe([[r * 0.9, 0], [r * 1.28, 0.08], [r * 1.28, 0.5], [r * 0.95, 0.66]], { mat: 'ceramic', at: [px, y, -0.42], rot: [-PI / 2, 0, 0], seg: 12 }),
      deepen(geo.box(r * 1.1, 0.03, 0.16, { mat: 'amber', bevel: 0, at: [px, y + (py > 0 ? r * 1.24 : -r * 1.24), -0.76] }), 0.75),
      [0.34, 0.56, 0.78].map(k => geo.torus(r * 0.9, 0.018, { axis: 'z', at: [px, y, -0.42 - (len - 0.42) * k], seg: 12, tubeSeg: 3 })),
      geo.lathe([[r * 0.82, 0], [r * 1.02, 0.06], [r * 1.22, 0.24], [r * 1.0, 0.24], [r * 0.7, 0.08]], { mat: 'brass', at: [px, y, -len + 0.24], rot: [-PI / 2, 0, 0], seg: 12 }),
      deepen(geo.cyl(r * 0.7, 0.03, { mat: 'amber', axis: 'z', at: [px, y, -len + 0.13], seg: 9 }), 0.7),
    ];
  });
}

/** Three bells on a yoke over the magazine. */
function buildBells(geo) {
  return [
    geo.cyl(0.035, 1.2, { mat: 'brass', axis: 'x', at: [0, 2.72, 0.62], seg: 7 }),
    [[-0.36, 0.13], [0, 0.17], [0.36, 0.13]].map(([x, r]) => [
      geo.lathe([[0.001, 0], [r * 0.45, -0.02], [r * 0.62, -r * 0.9], [r * 1.05, -r * 1.9], [r * 0.9, -r * 1.9], [0.001, -r * 1.2]], { mat: 'brass', at: [x, 2.7, 0.62], seg: 12 }),
      deepen(geo.sphere(r * 0.3, { mat: 'amber', at: [x, 2.7 - r * 2, 0.62], seg: [7, 5] }), 0.7),
    ]),
  ];
}

function buildVents(geo) {
  return [-1, 1].map(s => [
    geo.box(0.3, 0.05, 0.62, { mat: 'steel', at: [s * 0.62, 1.7, 0.62], rot: [0, 0, -s * 0.35], bevel: 0.015 }),
    deepen(geo.box(0.22, 0.05, 0.5, { mat: 'flame', at: [s * 0.62, 1.66, 0.62], rot: [0, 0, -s * 0.35], bevel: 0 }), 0.7),
  ]);
}

export default {
  id: 'carillon',
  deathTime: 1.5,
  breaks: { pipes: ['cradle'], trackL: ['trackL'], trackR: ['trackR'], hull: [], turret: [] },
  motion: { sway: ['chassis'], torso: null, fall: null, free: ['cleatsL', 'cleatsR'] },
  build({ geo }) {
    const part = (name, parent, pivot, geometry, shadow) => ({ name, parent, pivot, geometry, shadow });
    return { parts: [
      part('chassis', -1, [0, 0.6, 0], buildChassis(geo), true),
      part('trackL', 0, [-TRACK_X, 0.45, 0], buildTrack(geo, -1), true),
      part('trackR', 0, [TRACK_X, 0.45, 0], buildTrack(geo, 1), true),
      part('cleatsL', 1, [-TRACK_X, 0.45, 0], buildCleats(geo, -1), false),
      part('cleatsR', 2, [TRACK_X, 0.45, 0], buildCleats(geo, 1), false),
      part('turret', 0, [0, 1.36, 0.05], buildTurret(geo), true),
      part('cradle', 5, TRUNNION.slice(), buildCradle(geo), false),
      part('pipesA', 6, TRUNNION.slice(), buildPipes(geo, [PIPES[0], PIPES[3]]), true),
      part('pipesB', 6, TRUNNION.slice(), buildPipes(geo, [PIPES[1], PIPES[2]]), true),
      part('bells', 5, [0, 2.72, 0.62], buildBells(geo), false),
      part('vents', 5, [0, 1.72, 0.62], buildVents(geo), false),
    ] };
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE, T = u.stateTime, ts = t + u.seed * 9, moving = Math.min(1, u.speed / 1.5);
    let yaw = u.aimYaw, pitch = u.aimPitch, kickA = 0, kickB = 0, swing = 0.05 * Math.sin(ts * 1.7) + 0.16 * moving * Math.sin(u.walk * 1.9);
    let bore = 0.35, core = 1 + 0.14 * Math.sin(ts * 2.6), vents = 0, eyes = 1, heat = 0.1, shake = 0, sink = 0, tiltX = 0, tiltZ = 0;
    switch (u.state) {
      case S.WINDUP: {
        const c = A.smooth(T / 0.8);
        bore = 0.35 + 2.4 * c + 0.4 * Math.sin(T * 34) * c; eyes = 1 + 1.6 * c; core = 1 + 0.8 * c;
        swing += 0.2 * c * Math.sin(T * 13); shake = 0.004 * c;
        break;
      }
      case S.ATTACK: {
        // The pairs hammer in turn, seven strokes a second each, for as long as shots keep coming.
        const on = u.shotTime < 0.25 ? 1 : 0, beat = t * 7.1, saw = x => Math.exp(-(x - Math.floor(x)) * 4.5);
        kickA = on * 0.2 * saw(beat); kickB = on * 0.2 * saw(beat + 0.5);
        bore = 1.6 + on * 2.6 * Math.max(saw(beat), saw(beat + 0.5)); eyes = 2.2; core = 1.9 + 0.4 * Math.sin(T * 40);
        swing += on * 0.75 * Math.sin(T * 21); shake = on * 0.012; sink = -0.03 * on;
        break;
      }
      case S.SPECIAL2:
        vents = A.smooth(T / 0.25) * (1 - A.smooth((T - 2) / 0.35)); heat = 0.1 + 2 * vents;
        bore = 0.35 + 2.2 * Math.exp(-T * 1.6); core = 1.3 + 0.5 * Math.sin(T * 8) * vents; eyes = 0.5; swing *= 1 + 4 * Math.exp(-T);
        break;
      case S.STAGGER:
        tiltX = 0.05 * Math.sin(T * 9) * Math.exp(-T); yaw += 0.25 * Math.sin(T * 6) * Math.exp(-T); eyes = Math.sin(T * 37) > 0 ? 1.5 : 0.1; bore = 0.1;
        swing += 0.6 * Math.sin(T * 9) * Math.exp(-T);
        break;
      case S.DYING: {
        const e = A.smooth(T / 0.7);
        sink = -0.12 * e; tiltX = 0.1 * e; tiltZ = -0.14 * e * A.fallSide(u); pitch = pitch * (1 - e) - 0.45 * e + 0.1 * A.bump(T / 0.4);
        eyes = bore = (1 - e) * 2; core = 2.5 * (1 - A.smooth((T - 0.6) / 0.7)) * (Math.sin(T * 41) > -0.3 ? 1 : 0.2); swing += 0.8 * Math.sin(T * 8) * (1 - e);
        break;
      }
      default: break;
    }
    // A track shot off drops that side onto its wheels.
    const lostL = u.lost('trackL'), lostR = u.lost('trackR');
    if (lostL !== lostR) tiltZ += lostL ? 0.1 : -0.1; else if (lostL) sink -= 0.14;
    p.rot('chassis', tiltX + shake * Math.sin(t * 91), 0, tiltZ + shake * Math.sin(t * 73));
    p.move('chassis', 0, sink + 0.012 * moving * Math.sin(u.walk * 6), 0);
    const slide = (u.walk / LINK % 1) * LINK;
    p.move('cleatsL', 0, 0, slide - LINK / 2); p.move('cleatsR', 0, 0, slide - LINK / 2);
    p.rot('turret', 0, yaw, 0);
    p.rot('cradle', pitch, 0, 0);
    p.move('pipesA', 0, 0, kickA); p.move('pipesB', 0, 0, kickB);
    p.rot('bells', swing, 0, 0);
    p.move('vents', 0, 0.2 * vents, 0);
    p.glow('vents', heat); p.glow('pipesA', bore); p.glow('pipesB', bore); p.glow('bells', 0.6 + bore * 0.4);
    p.glow('turret', Math.max(core * 0.9, eyes * 0.6) + A.flinch(u)); p.glow('chassis', eyes);
  },

  custom(name, args, ctx) {
    if (name !== 'part' || !ctx?.fx || !ctx.partPoint) return;
    const at = args[0] === 'pipes' ? ctx.partPoint('turret', [0, 2.2, -0.4]) : ctx.partPoint('chassis', [args[0] === 'trackL' ? -1.2 : 1.2, 0.5, 0]);
    if (!at) return;
    ctx.fx.sparks(at[0], at[1], at[2], 24, { speed: 7, size: 0.95, life: 0.5 });
    ctx.fx.emit('smoke', at, { count: 4, scale: 0.8 });
  },

  // Muzzle flashes while it fires, heat off the open vents.
  frame(u, dt, ctx) {
    const fx = ctx?.fx, S = K.anim.STATE, d = u.data;
    if (!fx || u.dist > 170 || (u.state !== S.ATTACK && u.state !== S.SPECIAL2)) return;
    d.puffAt = (d.puffAt ?? 0) - dt;
    if (d.puffAt > 0) return;
    if (u.state === S.ATTACK) {
      d.puffAt = 0.14;
      if (u.shotTime > 0.25) return;
      const at = ctx.partPoint('cradle', [0, TRUNNION[1], MUZZLE_Z - 0.2]);
      if (at) fx.emit('smoke', at, { count: 1, scale: 0.5 });
    } else {
      d.puffAt = 0.12;
      const at = ctx.partPoint('vents', [Math.random() < 0.5 ? -0.62 : 0.62, 1.85, 0.62]);
      if (at) fx.emit('smoke', at, { count: 1, scale: 0.5, speed: 1 });
    }
  },
};
