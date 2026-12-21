// DROP POD: a tapered steel casket with four armoured doors, air brakes round its head and the braking engine
// underneath, which is its weak point. `podParts` also builds the empty shells of fx/droppods.js.
import { kit as K, merge } from '../kit.js';

const PI = Math.PI;
const SIDES = [0, 1, 2, 3].map(i => ({ i, a: i * PI / 2, s: Math.sin(i * PI / 2), c: Math.cos(i * PI / 2) }));
const HINGE = 1.05, HINGE_R = 1.24;
/** Everything round is drawn this much wider than its numbers: the rack inside has to cover the shell's voxels. */
const WIDE = 1.32;
const wide = list => merge(list).scale(WIDE, 1, WIDE);

function buildHull(geo) {
  const g = [
    // engine block, floor, roof with its lifting lug
    geo.lathe([[0.001, 0.2], [0.55, 0.22], [0.98, 0.55], [1.3, 0.86], [1.34, 1.06], [0.001, 1.08]], { mat: 'steel', seg: 20 }),
    geo.torus(1.32, 0.07, { mat: 'brass', at: [0, 0.98, 0], seg: 28, tubeSeg: 5 }),
    geo.lathe([[0.001, 4.1], [1.16, 4.1], [1.22, 4.3], [0.92, 4.72], [0.42, 5.0], [0.001, 5.06]], { mat: 'ceramic', seg: 20 }),
    geo.torus(1.2, 0.06, { mat: 'brass', at: [0, 4.24, 0], seg: 26, tubeSeg: 5 }),
    geo.cyl(0.3, 0.3, { mat: 'steel', at: [0, 5.12, 0], seg: 12, bevel: 0.04 }),
    geo.cyl(0.12, 0.24, { mat: 'amber', at: [0, 5.3, 0], seg: 10 }),
  ];
  for (const S of SIDES) {
    // corner posts between the doors
    const a = S.a + PI / 4, s = Math.sin(a), c = Math.cos(a);
    g.push(
      geo.tube([s * 1.44, 1.0, c * 1.44], [s * 1.18, 4.2, c * 1.18], 0.13, { mat: 'steel', r2: 0.11, seg: 7 }),
      geo.box(0.34, 0.5, 0.34, { mat: 'ceramic', at: [s * 1.42, 1.2, c * 1.42], rot: [0, a, 0], bevel: 0.08 }),
      geo.slit(0.07, 0.6, { at: [s * 1.49, 2.4, c * 1.49], rot: [-0.08, a, 0], d: 0.06 }),
    );
  }
  return g;
}

function buildEngine(geo) {
  const g = [
    geo.lathe([[0.62, 0.02], [0.68, 0.06], [0.42, 0.42], [0.34, 0.42], [0.56, 0.05], [0.62, 0.02]], { mat: 'dark', seg: 18 }),
    geo.cyl(0.52, 0.06, { mat: 'core', at: [0, 0.12, 0], seg: 18 }),
    geo.torus(0.78, 0.09, { mat: 'core', at: [0, 0.52, 0], seg: 22, tubeSeg: 6 }),
  ];
  for (const S of SIDES) g.push(geo.cyl(0.15, 0.36, { mat: 'steel', at: [Math.sin(S.a + PI / 4) * 0.8, 0.28, Math.cos(S.a + PI / 4) * 0.8], r2: 0.2, seg: 10 }));
  return g;
}

/** The rack the load is strapped to: a cross of steel exactly round the voxels of the landed pod (droppods.js SHELL). */
function buildRack(geo) {
  const g = [
    geo.box(3.05, 2.96, 1.05, { mat: 'steel', at: [0, 2.55, 0], bevel: 0.05 }),
    geo.box(1.05, 2.96, 3.05, { mat: 'steel', at: [0, 2.55, 0], bevel: 0.05 }),
    geo.box(1.1, 0.12, 1.1, { mat: 'amber', at: [0, 3.98, 0], bevel: 0.02 }),
  ];
  for (const S of SIDES) {
    g.push(geo.box(0.8, 2.3, 0.08, { mat: 'dark', at: [S.s * 1.52, 2.5, S.c * 1.52], rot: [0, S.a, 0], bevel: 0.02 }));
    for (let k = 0; k < 3; k++) g.push(geo.slit(0.5, 0.06, { at: [S.s * 1.565, 1.75 + k * 0.75, S.c * 1.565], rot: [0, S.a, 0], d: 0.05 }));
  }
  return g;
}

/** One door, hinged at its foot; it falls outward into a ramp. */
function buildDoor(geo, S) {
  // Outward is (s, c) in x/z; rot y turns the plate there.
  const at = (r, y, side = 0) => [S.s * r + S.c * side, y, S.c * r - S.s * side], lean = 0.03;
  const g = [
    geo.box(1.7, 3.0, 0.16, { mat: 'ceramic', at: at(1.3, 2.6), rot: [-lean, S.a, 0], bevel: 0.07 }),
    geo.box(1.36, 0.5, 0.08, { mat: 'shade', at: at(1.42, 1.6), rot: [-lean, S.a, 0], bevel: 0.03 }),
    geo.box(1.36, 0.9, 0.08, { mat: 'shade', at: at(1.39, 2.6), rot: [-lean, S.a, 0], bevel: 0.03 }),
    geo.box(1.76, 0.1, 0.24, { mat: 'brass', at: at(1.26, 4.0), rot: [-lean, S.a, 0], bevel: 0.03 }),
    geo.box(1.5, 2.6, 0.06, { mat: 'dark', at: at(1.22, 2.6), rot: [-lean, S.a, 0], bevel: 0 }),
  ];
  if (S.i % 2 === 0) g.push(geo.cross(0.8, { at: at(1.38, 3.4), rot: [-lean, S.a, 0], d: 0.05 }));
  else g.push(geo.slit(0.9, 0.08, { at: at(1.38, 3.4), rot: [-lean, S.a, 0], d: 0.06 }));
  return g;
}

function buildBrake(geo, S) {
  const a = S.a + PI / 4, s = Math.sin(a), c = Math.cos(a);
  return [
    geo.box(0.7, 1.0, 0.07, { mat: 'steel', at: [s * 1.16, 4.72, c * 1.16], rot: [-0.12, a, 0], bevel: 0.03 }),
    geo.box(0.5, 0.1, 0.1, { mat: 'amber', at: [s * 1.1, 5.18, c * 1.1], rot: [-0.12, a, 0], bevel: 0.02 }),
  ];
}

export const podParts = geo => [
  { name: 'hull', parent: -1, pivot: [0, 0, 0], geometry: merge([wide(buildHull(geo)), ...buildRack(geo)]), shadow: true },
  { name: 'engine', parent: 0, pivot: [0, 0.5, 0], geometry: wide(buildEngine(geo)), shadow: false },
  ...SIDES.map(S => ({ name: `door${S.i}`, parent: 0, pivot: [S.s * HINGE_R * WIDE, HINGE, S.c * HINGE_R * WIDE], geometry: wide(buildDoor(geo, S)), shadow: true })),
  ...SIDES.map(S => ({ name: `brake${S.i}`, parent: 0, pivot: [Math.sin(S.a + PI / 4) * 1.16 * WIDE, 4.26, Math.cos(S.a + PI / 4) * 1.16 * WIDE], geometry: wide(buildBrake(geo, S)), shadow: false })),
];

/** Doors open by `k` (0..1), each a moment after the last. */
export function openDoors(p, k) {
  for (const S of SIDES) {
    const e = K.anim.smooth(k * 1.5 - S.i * 0.12), a = 1.98 * e;
    p.rot(`door${S.i}`, S.c * a, 0, -S.s * a);
  }
}
/** Air brakes swung out by `k`. */
export function openBrakes(p, k) {
  for (const S of SIDES) {
    const a = S.a + PI / 4, r = 1.15 * k;
    p.rot(`brake${S.i}`, Math.cos(a) * r, 0, -Math.sin(a) * r);
  }
}

const plume = (geo, h, r, mat) => geo.lathe([[r * 0.7, 0], [r, -h * 0.18], [r * 0.55, -h * 0.6], [0.001, -h]].map(([x, y]) => [x, y + 3]), { mat, seg: 14 });

export default {
  id: 'pod',
  deathTime: 1.4,
  build({ geo }) {
    return { parts: [
      ...podParts(geo),
      // Kept inside the hull at rest; the pose pushes them out under the engine.
      { name: 'plume', parent: 0, pivot: [0, 3, 0], geometry: [plume(geo, 2.4, 0.5, 'flame'), plume(geo, 1.5, 0.3, 'amber')], shadow: false },
    ] };
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE, T = u.stateTime;
    let doors = 0, brakes = 0, burn = 0, engine = 0.5, lamps = 1 + 0.6 * Math.sin(t * 9 + u.seed * 6);
    if (u.state === S.JUMP) {
      // The brakes come out and the engine fires for the last stretch.
      brakes = A.smooth((T - 1.3) / 0.5);
      burn = A.smooth((T - 1.6) / 0.3);
      engine = 1 + 2.5 * burn;
      p.rot('hull', 0.05 * Math.sin(t * 11), 0, 0.05 * Math.sin(t * 13));
    } else if (u.state === S.SPECIAL) {
      brakes = 1; engine = 2 * Math.exp(-T * 2) + 0.4;
      // It settles, and the doors strain before they blow.
      p.move('hull', 0, -0.18 * Math.exp(-T * 5) + 0.03 * Math.sin(T * 60) * A.smooth((T - 0.55) / 0.2), 0);
      lamps = Math.sin(T * 30) > 0 ? 3 : 0.4;
    } else if (u.state === S.ATTACK) {
      brakes = 1; doors = A.easeOut(T / 0.45) - 0.05 * Math.exp(-T * 3) * Math.abs(Math.sin(T * 14));
      lamps = 1.8; engine = 0.4;
    } else if (u.state === S.DYING) {
      engine = 3; burn = 0.6; brakes = 1; lamps = 0.2;
      doors = 0.25 * A.smooth(T / 0.8);
    }
    openDoors(p, doors);
    openBrakes(p, brakes);
    p.glow('hull', lamps);
    p.glow('engine', engine + A.flinch(u) * 2);
    if (burn > 0.02) {
      p.scale('plume', (0.75 + 0.25 * Math.sin(t * 53)) * burn * 1.5);
      p.move('plume', 0, -2.75, 0);
      p.glow('plume', 1.6);
    } else p.hide('plume');
  },

  custom() {},

  // Burning all the way down: re-entry fire along the hull and a dark trail that hangs in the sky.
  frame(u, dt, ctx) {
    const fx = ctx?.fx, S = K.anim.STATE;
    if (!fx || (u.state !== S.JUMP && u.state !== S.DYING)) return;
    // Laid by distance, so the trail has no gaps however fast it falls.
    const d = u.data, last = d.trail ??= [u.x, u.y + 4, u.z], at = d.puff ??= [0, 0, 0];
    const dx = u.x - last[0], dy = u.y + 4 - last[1], dz = u.z - last[2], length = Math.hypot(dx, dy, dz);
    if (length < 1.2) return;
    const n = Math.min(8, Math.floor(length / 1.2));
    for (let i = 1; i <= n; i++) {
      const k = i / n;
      at[0] = last[0] + dx * k; at[1] = last[1] + dy * k; at[2] = last[2] + dz * k;
      fx.emit('fire', at, { count: 2, scale: 2.2, spread: 2 });
      if (i % 2) fx.emit('smokeColumn', at, { count: 1, scale: 0.62, speed: 0.4 });
    }
    if (u.dist < 160) fx.emit('ember', at, { count: 4, scale: 2 });
    last[0] = u.x; last[1] = u.y + 4; last[2] = u.z;
  },
};
