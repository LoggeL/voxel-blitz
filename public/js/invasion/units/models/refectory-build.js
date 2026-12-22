// Geometry of the REFECTORY (refectory.js): the dining hall, its oven front, the roof with boiler and chimneys, the tray
// on its hoist, two broadside guns, the cable ladders and six legs. The roof and what stands on it are drawn where
// shared/invasion/extras/strider.js has them solid.
import { kit as K } from '../kit.js';
import { BODY, CHIMNEYS, DECK, HATCH, HIP, LADDER, LEGS, SERVE, VALVE } from '../../../../../shared/invasion/extras/strider.js';

const { THREE } = K;
const PI = Math.PI, TAU = PI * 2;

/** The leg at rest, in the plane through its hip: elevations of thigh and shin, and where the knee is. */
export const REST = (() => {
  const r = HIP.footX - HIP.x, h = HIP.ankle - HIP.y, d = Math.hypot(r, h);
  const thigh = Math.atan2(h, r) + Math.acos((HIP.upper ** 2 + d * d - HIP.lower ** 2) / (2 * HIP.upper * d));
  const kx = Math.cos(thigh) * HIP.upper, ky = Math.sin(thigh) * HIP.upper;
  return Object.freeze({ thigh, shin: Math.atan2(h - ky, r - kx), knee: Object.freeze([HIP.x + kx, HIP.y + ky]) });
})();
/** Turning centre of a gun (right side), of a door leaf, of the hoist's hook. */
export const GUN = Object.freeze([5.4, 9.5, 3.8]);
export const DOOR = Object.freeze([2.5, 7.35, -9.3]);
export const HOOK = Object.freeze([0, 11.55, -12.5]);
export const CHAIN_M = 4, BAIL = 2;
export const BELL = Object.freeze([-3.65, 11.35, -10.35]);
export const WHEEL = Object.freeze([VALVE.x, 13.62, VALVE.z]);
export const GRATE = Object.freeze([0, 5.75, 0]);

/** 5x7 letters: the signs are bulbs on a board. */
const GLYPH = {
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'], O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'], P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'], L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'], E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  V: ['10001', '10001', '10001', '10001', '01010', '01010', '00100'], D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
};

function make(kit) {
  const { geo } = kit;
  const box = (w, h, d, o = {}) => geo.box(w, h, d, { bevel: 0, ...o });
  const slab = (w, h, d, o = {}) => geo.box(w, h, d, { bevel: Math.min(w, h, d) * 0.18, ...o });
  const archPath = (path, w, h, at = [0, 0]) => {
    const r = w / 2, [x, y] = at;
    path.moveTo(x - r, y);
    path.lineTo(x - r, y + h - r);
    path.absarc(x, y + h - r, r, PI, 0, true);
    path.lineTo(x + r, y);
    path.lineTo(x - r, y);
    return path;
  };
  const extrude = (shape, depth, o, curve = 7) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: curve, steps: 1 });
    g.translate(0, 0, -depth / 2);
    g.deleteAttribute('uv');
    g.clearGroups();
    g.userData.mat = o.mat ?? 'ceramic';
    const out = kit.merge([g]);
    if (o.rot) out.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...o.rot, 'YXZ')));
    if (o.at) out.translate(...o.at);
    return out;
  };
  /** A round-headed slab on y 0, hollow with o.frame. */
  const arch = (w, h, d, o = {}) => {
    const shape = archPath(new THREE.Shape(), w, h);
    if (o.frame) shape.holes.push(archPath(new THREE.Path(), w - o.frame * 2, h - o.frame, [0, 0.001]));
    return extrude(shape, d, o, o.curve ?? 7);
  };
  /** A line of bulbs centred on `at`, read from outside: `turn` is the yaw of the board (0 faces -Z). */
  const sign = (text, pitch, at, turn) => {
    const out = [], width = (text.length * 6 - 1) * pitch, m = new THREE.Matrix4().makeRotationY(turn).setPosition(...at);
    [...text].forEach((letter, n) => GLYPH[letter]?.forEach((row, j) => [...row].forEach((on, i) => {
      // Seen from -Z the world's +X is on the left.
      if (on !== '1') return;
      const bulb = new THREE.PlaneGeometry(pitch * 0.76, pitch * 0.76).rotateY(PI).translate(width / 2 - (n * 6 + i + 0.5) * pitch, (3 - j) * pitch, 0);
      bulb.deleteAttribute('uv');
      bulb.userData.mat = 'amber';
      out.push(bulb);
    })));
    const g = kit.merge(out);
    g.applyMatrix4(m);
    return g;
  };
  const pot = (x, y, z, r, h, o = {}) => [
    geo.lathe([[0.02, 0], [r * 0.86, 0], [r, h * 0.18], [r, h * 0.86], [r * 1.08, h * 0.9], [r * 1.08, h], [r * 0.9, h], [r * 0.88, h * 0.8], [0.02, h * 0.78]], { mat: o.mat ?? 'brass', at: [x, y, z], seg: o.seg ?? 12 }),
  ];
  const rivets = (list, r = 0.07) => list.map(([x, y, z]) => geo.sphere(r, { mat: 'brass', at: [x, y, z], seg: [5, 4] }));

  // ---- hall ------------------------------------------------------------------------------------------------
  const Y = DECK.y, X = 4, WINDOWS = [-7.1, -5.4, -3.7, -2.0, -0.3, 1.4, 6.2, 7.9];
  const hall = [
    // floor and keel: a riveted steel belly between the hips
    slab(8.2, 0.7, 18, { mat: 'steel', at: [0, 7.15, 0] }),
    extrude((() => { const s = new THREE.Shape(); s.moveTo(-3.7, 0.2); s.quadraticCurveTo(-3.2, -1.15, -1.4, -1.25); s.lineTo(1.4, -1.25); s.quadraticCurveTo(3.2, -1.15, 3.7, 0.2); s.lineTo(-3.7, 0.2); return s; })(), 15.4, { mat: 'steel', at: [0, 6.95, 0.4] }, 5),
    box(8.36, 0.2, 18.1, { mat: 'brass', at: [0, 7.5, 0] }),
    // the roof soldiers stand on
    box(9.98, 0.34, 17.98, { mat: 'steel', at: [0, Y - 0.17, 0] }),
    slab(9.5, 0.3, 17.6, { mat: 'shade', at: [0, Y - 0.46, 0] }),
    // back wall with an apse
    slab(8, 4.6, 0.5, { at: [0, 9.6, 8.75] }),
    geo.cyl(2.5, 4.3, { mat: 'ceramic', scale: [1, 1, 0.42], at: [0, 9.6, 8.95], seg: 18, bevel: 0.25 }),
    geo.cyl(2.58, 0.22, { mat: 'brass', scale: [1, 1, 0.42], at: [0, 11.3, 8.95], seg: 18 }),
    geo.cyl(2.58, 0.22, { mat: 'brass', scale: [1, 1, 0.42], at: [0, 8.0, 8.95], seg: 18 }),
    // the fire door of the back kitchen, plates on the wall beside it
    geo.cyl(0.92, 0.16, { mat: 'amber', axis: 'z', at: [0, 9.65, 9.98], seg: 18 }), geo.torus(0.98, 0.14, { axis: 'z', at: [0, 9.65, 10.02], seg: 18, tubeSeg: 5 }),
    [-0.5, 0, 0.5].map(x => box(0.1, Math.sqrt(0.92 ** 2 - x * x) * 2, 0.1, { mat: 'steel', at: [x, 9.65, 10.1] })), box(1.8, 0.1, 0.1, { mat: 'steel', at: [0, 9.65, 10.12] }),
    [-1, 1].flatMap(s => [8.5, 9.65, 10.8].map(y => geo.lathe([[0.02, 0.05], [0.24, 0.05], [0.4, 0.14], [0.38, 0], [0.02, 0]], { mat: 'brass', rot: [PI / 2, 0, 0], at: [s * 3.25, y, 9.02], seg: 12 }))),
  ];
  for (let i = 0; i < 7; i++) hall.push(box(9.4, 0.02, 0.1, { mat: 'dark', at: [0, Y + 0.005, -7.6 + i * 2.55] }));
  for (const x of [-2.35, 0, 2.35]) hall.push(box(0.08, 0.02, 17.4, { mat: 'dark', at: [x, Y + 0.005, 0] }));
  for (const s of [-1, 1]) {
    // An arcade of windows cut through it: the tables stand behind them.
    const wall = new THREE.Shape();
    wall.moveTo(-8.3, 7.4); wall.lineTo(9, 7.4); wall.lineTo(9, 11.6); wall.lineTo(-8.3, 11.6); wall.lineTo(-8.3, 7.4);
    for (const z of WINDOWS) wall.holes.push(archPath(new THREE.Path(), 1.2, 1.9, [z, 8.62]));
    // Shape x runs along +Z: turned by -90 degrees around Y.
    hall.push(extrude(wall, 0.36, { mat: 'ceramic', rot: [0, -PI / 2, 0], at: [s * (X - 0.18), 0, 0] }, 6));
    const out = s < 0 ? PI / 2 : -PI / 2;
    for (const z of WINDOWS) {
      hall.push(arch(1.46, 2.06, 0.24, { mat: 'brass', frame: 0.13, rot: [0, out, 0], at: [s * (X + 0.03), 8.56, z], curve: 6 }),
        // glowing fanlight over an open lower half, a mullion through both
        extrude((() => { const f = new THREE.Shape(); f.moveTo(-0.6, -0.42); f.lineTo(-0.6, 0); f.absarc(0, 0, 0.6, PI, 0, true); f.lineTo(0.6, -0.42); f.lineTo(-0.6, -0.42); return f; })(), 0.08, { mat: 'amber', rot: [0, out, 0], at: [s * (X - 0.1), 9.92, z] }, 6),
        box(0.12, 1.85, 0.07, { mat: 'brass', at: [s * (X - 0.02), 9.55, z] }), box(0.12, 0.08, 1.2, { mat: 'brass', at: [s * (X - 0.02), 9.5, z] }),
        box(0.42, 0.14, 1.5, { mat: 'steel', at: [s * (X + 0.12), 8.52, z] }));
    }
    // pilasters between the windows, corbels under the cornice
    for (const z of [-7.95, -6.25, -4.55, -2.85, -1.15, 0.55, 2.25, 5.35, 7.05, 8.75]) {
      hall.push(box(0.36, 2.2, 0.26, { at: [s * (X + 0.1), 9.5, z] }));
      if (Math.abs(z + 2.1) > 4.6) hall.push(geo.lathe([[0.02, 0], [0.2, 0.05], [0.42, 0.55], [0.42, 0.7], [0.02, 0.7]], { mat: 'brass', at: [s * (X + 0.2), 10.72, z], seg: 8 }));
    }
    // cornice and parapet, open where the ladder comes up
    hall.push(box(1.0, 0.16, 18, { mat: 'brass', at: [s * 4.52, 11.46, 0] }));
    for (const [z0, z1] of [[-9, LADDER.z - 1.1], [LADDER.z + 1.1, 9]]) {
      hall.push(slab(0.42, 0.6, z1 - z0, { at: [s * 4.76, Y + 0.3, (z0 + z1) / 2] }), slab(0.54, 0.14, z1 - z0 + 0.05, { mat: 'brass', at: [s * 4.76, Y + 0.67, (z0 + z1) / 2] }));
    }
    for (const q of [-1, 1]) hall.push(geo.lathe([[0.02, 0], [0.24, 0], [0.24, 0.75], [0.32, 0.85], [0.2, 1.0], [0.04, 1.35]], { mat: 'brass', at: [s * 4.76, Y, LADDER.z + q * 1.12], seg: 8 }),
      geo.sphere(0.13, { mat: 'amber', at: [s * 4.76, Y + 1.38, LADDER.z + q * 1.12], seg: [8, 6] }));
    // what the walls say
    hall.push(slab(0.16, 0.92, 8.6, { mat: 'dark', at: [s * (X + 0.3), 11.05, -2.1] }), sign('ALL ARE SERVED', 0.1, [s * (X + 0.42), 11.05, -2.1], out));
    // pipes from the belly to the boiler
    hall.push(geo.tube([s * 4.5, 7.4, 7.9], [s * 4.5, 11.5, 7.9], 0.16, { mat: 'brass', seg: 7 }), geo.tube([s * 4.62, 7.35, -7.6], [s * 4.62, 7.35, 7.9], 0.13, { mat: 'brass', seg: 7 }));
    // hip sockets
    for (const leg of LEGS) if (leg.side === s) hall.push(
      geo.cyl(1.05, 0.7, { mat: 'steel', axis: 'x', at: [s * 3.95, HIP.y, leg.hipZ], seg: 14, bevel: 0.12 }),
      geo.torus(0.98, 0.12, { axis: 'x', at: [s * 4.25, HIP.y, leg.hipZ], seg: 14, tubeSeg: 5 }));
    // long tables with bowls, benches, and lamps over them
    hall.push(slab(1.15, 0.14, 14.6, { mat: 'shade', at: [s * 1.75, 8.55, 0.7] }), box(0.36, 0.1, 14.2, { mat: 'steel', at: [s * 2.75, 8.1, 0.7] }), box(0.36, 0.1, 14.2, { mat: 'steel', at: [s * 0.75, 8.1, 0.7] }));
    for (let i = 0; i < 6; i++) hall.push(box(0.8, 1.0, 0.16, { mat: 'steel', at: [s * 1.75, 8.0, -5.8 + i * 2.6] }));
    for (let i = 0; i < 10; i++) hall.push(geo.lathe([[0.02, 0], [0.12, 0], [0.22, 0.14], [0.02, 0.1]], { mat: 'brass', at: [s * (1.75 + (i & 1 ? 0.28 : -0.28)), 8.62, -6 + i * 1.45], seg: 7 }));
    hall.push(box(0.3, 0.1, 13.6, { mat: 'amber', at: [s * 1.75, 11.12, 0.7] }), box(0.46, 0.1, 13.8, { mat: 'dark', at: [s * 1.75, 11.22, 0.7] }));
    // a congregation of empty frames at the table
    for (let i = 0; i < 5; i++) hall.push(geo.lathe([[0.3, 0], [0.34, 0.5], [0.2, 0.95], [0.25, 1.1], [0.19, 1.4], [0.02, 1.5]], { mat: 'cloth', at: [s * 2.75, 8.12, -5 + i * 2.6 + (s > 0 ? 0.7 : 0)], seg: 7 }));
  }
  for (const [x, z] of [[1.75, -2.4], [-1.75, 2.8], [1.75, 6.2]]) hall.push(pot(x, 8.6, z, 0.42, 0.55));

  // ---- the oven front --------------------------------------------------------------------------------------------
  const front = new THREE.Shape();
  front.moveTo(-4.05, 7.1); front.lineTo(4.05, 7.1); front.lineTo(4.05, 11.6); front.lineTo(-4.05, 11.6); front.lineTo(-4.05, 7.1);
  front.holes.push(archPath(new THREE.Path(), 4.9, 3.75, [0, 7.35]));
  const facade = [
    extrude(front, 0.9, { mat: 'ceramic', at: [0, 0, -8.75] }, 9),
    arch(5.5, 4.2, 0.3, { mat: 'brass', frame: 0.3, at: [0, 7.2, -9.22], curve: 9 }),
    // gable with the sign, a bowl with a ladle through it on top
    extrude((() => { const s = new THREE.Shape(); s.moveTo(-3, 0); s.lineTo(3, 0); s.lineTo(3, 1.15); s.quadraticCurveTo(1.9, 1.35, 1.35, 2.35); s.lineTo(-1.35, 2.35); s.quadraticCurveTo(-1.9, 1.35, -3, 1.15); s.lineTo(-3, 0); return s; })(), 0.8, { at: [0, Y, -8.75] }, 6),
    slab(5.3, 1.32, 0.22, { mat: 'dark', at: [0, Y + 0.68, -9.24] }),
    sign('SOUP', 0.17, [0, Y + 0.68, -9.39], 0),
    box(5.5, 0.12, 0.34, { mat: 'brass', at: [0, Y + 1.38, -9.24] }), box(5.5, 0.12, 0.34, { mat: 'brass', at: [0, Y, -9.24] }),
    geo.lathe([[0.02, 0], [0.4, 0], [0.5, 0.12], [1.05, 0.6], [1.12, 0.72], [0.98, 0.72], [0.02, 0.5]], { mat: 'brass', scale: [1, 1, 0.5], at: [0, Y + 1.55, -9.2], seg: 16 }),
    geo.tube([-0.2, Y + 2.0, -9.3], [1.25, Y + 3.1, -9.3], 0.07, { mat: 'steel', seg: 6 }),
    geo.sphere(0.2, { mat: 'steel', at: [1.32, Y + 3.14, -9.3], seg: [8, 6] }),
    [-0.45, 0, 0.45].map((x, i) => geo.torus(0.17, 0.05, { mat: 'amber', axis: 'z', arc: PI, rot: [0, 0, i & 1 ? PI / 2 : -PI / 2], at: [x, Y + 2.55, -9.2], seg: 8, tubeSeg: 4 })),
  ];
  hall.push(
    // the oven behind the doors: glowing back, racks, side ribs
    kit.deepen(box(4.8, 3.5, 0.2, { mat: 'core', at: [0, 9.1, -8.0] }), 0.62),
    box(5.0, 0.2, 2.6, { mat: 'dark', at: [0, 7.4, -7.9] }),
    [8.05, 8.85, 9.65, 10.4].map(y => box(4.7, 0.1, 0.5, { mat: 'dark', at: [0, y, -8.35] })),
    [-1.6, -0.55, 0.55, 1.6].map(x => geo.cyl(0.09, 3.3, { mat: 'core', at: [x, 9.0, -8.2], seg: 6 })),
    slab(5.2, 0.3, 0.8, { mat: 'steel', at: [0, 7.2, -9.35] }),
    // hoist beam over the doors
    slab(0.42, 0.5, 5.0, { mat: 'steel', at: [0, 11.85, -10.6] }),
    geo.tube([0, 13.4, -9.1], [0, 12.05, -12.2], 0.09, { mat: 'brass', seg: 6 }),
    geo.cyl(0.36, 0.26, { mat: 'brass', axis: 'x', at: [0, 11.75, -12.5], seg: 12 }),
  );
  for (const s of [-1, 1]) facade.push(
    slab(0.95, 4.6, 0.95, { at: [s * 3.72, 9.35, -9.0] }),
    geo.lathe([[0.62, 0], [0.62, 0.2], [0.42, 0.3], [0.42, 1.0], [0.56, 1.15], [0.3, 1.5], [0.03, 2.6]], { at: [s * 3.95, Y, -8.75], seg: 8 }),
    geo.sphere(0.26, { mat: 'amber', at: [s * 3.72, 10.4, -9.52], seg: [10, 7] }), geo.torus(0.3, 0.07, { axis: 'z', at: [s * 3.72, 10.4, -9.5], seg: 12, tubeSeg: 4 }),
    rivets([8.1, 8.8, 9.5].map(y => [s * 3.72, y, -9.5]), 0.09));
  hall.push(facade);
  // belly furnace: a grate over the coals, under the keel
  hall.push(
    geo.lathe([[0.02, 0.5], [2.0, 0.5], [2.3, 0.2], [2.3, 0], [1.75, -0.1], [1.75, 0.2], [0.02, 0.25]], { mat: 'brass', at: [0, 5.55, 0], seg: 18 }),
    kit.deepen(geo.cyl(1.7, 0.12, { mat: 'core', at: [0, 5.68, 0], seg: 18 }), 0.6),
    [-1.2, -0.6, 0, 0.6, 1.2].map(x => box(0.13, 0.13, Math.sqrt(1.75 ** 2 - x * x) * 2, { mat: 'dark', at: [x, 5.52, 0] })));

  // ---- on the roof ---------------------------------------------------------------------------------------------------
  hall.push(
    // the boiler: a drum in brass bands on a cradle, gauges toward the valve
    geo.cyl(0.66, 2.0, { mat: 'brass', axis: 'x', at: [0, Y + 0.72, VALVE.z], seg: 18, bevel: 0.16 }),
    [-0.75, -0.25, 0.25, 0.75].map(x => geo.torus(0.68, 0.05, { mat: 'steel', axis: 'x', at: [x, Y + 0.72, VALVE.z], seg: 18, tubeSeg: 4 })),
    slab(2.0, 0.34, 1.4, { mat: 'steel', at: [0, Y + 0.16, VALVE.z] }),
    geo.cyl(0.12, 0.42, { mat: 'steel', at: [0, Y + 1.42, VALVE.z], seg: 8 }),
    [-0.5, 0.5].map(x => [geo.cyl(0.2, 0.08, { mat: 'amber', axis: 'z', at: [x, Y + 0.95, VALVE.z - 0.68], seg: 12 }), geo.torus(0.21, 0.04, { axis: 'z', at: [x, Y + 0.95, VALVE.z - 0.7], seg: 12, tubeSeg: 4 })]),
    geo.tube([0, Y + 0.3, 1.9], [0, Y + 0.3, 6.6], 0.2, { mat: 'brass', seg: 8 }),
    // coaming of the hatch, the glow under it
    [[0, -1.18, 2.5, 0.22], [0, 1.18, 2.5, 0.22]].map(([x, z, w, d]) => slab(w, 0.55, d, { mat: 'steel', at: [HATCH.x + x, Y + 0.27, HATCH.z + z] })),
    [-1.14, 1.14].map(x => slab(0.22, 0.55, 2.4, { mat: 'steel', at: [HATCH.x + x, Y + 0.27, HATCH.z] })),
    kit.deepen(box(2.1, 0.06, 2.1, { mat: 'core', at: [HATCH.x, Y + 0.1, HATCH.z] }), 0.6),
    // two barrels of yesterday's soup
    pot(-3.62, Y, -0.62, 0.56, 1.25, { mat: 'shade' }), pot(3.62, Y, 3.88, 0.56, 1.25, { mat: 'shade' }),
  );
  const chimney = (x, z, i) => {
    const top = i === 2 ? 18 : 17.3;
    return [geo.lathe([[0.74, Y], [0.74, Y + 0.9], [0.62, Y + 1.0], [0.52, Y + 3.2], [0.46, top - 0.9], [0.7, top - 0.45], [0.74, top - 0.2], [0.58, top], [0.44, top], [0.4, top - 0.5]], { mat: 'brass', at: [x, 0, z], seg: 14 }),
      slab(1.5, 0.9, 1.5, { mat: 'shade', at: [x, Y + 0.45, z] }),
      [2.2, 3.7].map(h => geo.torus(0.56 - h * 0.012, 0.07, { mat: 'steel', at: [x, Y + h, z], seg: 14, tubeSeg: 4 })),
      geo.cyl(0.38, 0.1, { mat: 'flame', at: [x, top - 0.4, z], seg: 10 })];
  };
  CHIMNEYS.forEach(([x, z], i) => hall.push(chimney(x, z, i)));
  hall.push(geo.tube([CHIMNEYS[0][0], 15.6, 6.5], [CHIMNEYS[1][0], 15.6, 6.5], 0.05, { mat: 'steel', seg: 5 }));

  // ---- doors, tray, chain, hatch, wheel, bell ---------------------------------------------------------------------------
  const door = s => {
    // A quarter arch: the leaf on this side of the middle.
    const q = new THREE.Shape(), r = 2.4;
    q.moveTo(0.02, 0); q.lineTo(r, 0); q.lineTo(r, 1.3); q.absarc(0, 1.3, r, 0, PI / 2, false); q.lineTo(0.02, 0);
    const leaf = [extrude(q, 0.26, { mat: 'steel', at: [0, 7.38, -9.42] }, 8),
      [7.7, 8.7, 9.7].map(y => box(1.9, 0.16, 0.12, { mat: 'brass', at: [1.25, y, -9.6] })),
      box(0.16, 1.5, 0.14, { mat: 'amber', at: [0.7, 8.7, -9.6] }), box(0.16, 1.0, 0.14, { mat: 'amber', at: [1.3, 8.6, -9.6] }),
      geo.torus(0.24, 0.05, { axis: 'z', at: [0.3, 8.25, -9.68], seg: 12, tubeSeg: 4 }),
      rivets([[1.95, 7.7, -9.68], [1.95, 8.7, -9.68], [1.85, 9.7, -9.68]])];
    const g = kit.merge(leaf);
    return s < 0 ? kit.mirror(g) : g;
  };
  const T = SERVE.tray.y, tray = [
    slab(4.3, 0.18, 2.6, { mat: 'steel', at: [0, T, -6] }),
    [-1.3, 1.3].map(z => slab(4.4, 0.34, 0.12, { mat: 'brass', at: [0, T + 0.14, -6 + z] })), [-2.15, 2.15].map(x => slab(0.12, 0.34, 2.6, { mat: 'brass', at: [x, T + 0.14, -6] })),
    [-1, 1].flatMap(s => [-1.2, 1.2].map(z => geo.tube([s * 2.1, T + 0.2, -6 + z], [0, T + BAIL, -6], 0.05, { mat: 'steel', seg: 5 }))),
    geo.torus(0.16, 0.06, { axis: 'x', at: [0, T + BAIL, -6], seg: 10, tubeSeg: 4 }),
  ];
  const chain = [];
  for (let i = 0; i < 16; i++) chain.push(geo.torus(0.1, 0.035, { mat: 'steel', axis: i & 1 ? 'x' : 'z', scale: [1, 1.5, 1], at: [HOOK[0], HOOK[1] - (i + 0.5) * CHAIN_M / 16, HOOK[2]], seg: 8, tubeSeg: 3 }));
  const lid = [
    slab(2.4, 0.2, 2.4, { mat: 'steel', at: [HATCH.x, HATCH.y - 0.1, HATCH.z] }), box(2.1, 0.08, 0.16, { mat: 'brass', at: [HATCH.x, HATCH.y + 0.02, HATCH.z - 0.6] }),
    box(2.1, 0.08, 0.16, { mat: 'brass', at: [HATCH.x, HATCH.y + 0.02, HATCH.z + 0.6] }), geo.torus(0.3, 0.06, { at: [HATCH.x, HATCH.y + 0.08, HATCH.z], seg: 12, tubeSeg: 4 }),
  ];
  const wheel = [geo.torus(0.55, 0.075, { mat: 'cloth', at: [...WHEEL], seg: 20, tubeSeg: 6 }), geo.cyl(0.12, 0.16, { mat: 'brass', at: [...WHEEL], seg: 8 }),
    [0, 1, 2].map(i => geo.tube([WHEEL[0] - Math.cos(i * PI / 3) * 0.55, WHEEL[1], WHEEL[2] - Math.sin(i * PI / 3) * 0.55], [WHEEL[0] + Math.cos(i * PI / 3) * 0.55, WHEEL[1], WHEEL[2] + Math.sin(i * PI / 3) * 0.55], 0.045, { mat: 'steel', seg: 5 }))];
  const bell = [geo.lathe([[0.02, 0], [0.16, -0.02], [0.24, -0.2], [0.3, -0.62], [0.46, -0.86], [0.42, -0.86], [0.24, -0.6], [0.02, -0.3]], { mat: 'brass', at: [...BELL], seg: 14 }), geo.sphere(0.1, { mat: 'steel', at: [BELL[0], BELL[1] - 0.84, BELL[2]], seg: [8, 6] })];
  hall.push(geo.tube([BELL[0], BELL[1] + 0.05, -9.2], [BELL[0], BELL[1] + 0.05, BELL[2] - 0.15], 0.07, { mat: 'steel', seg: 6 }));

  // ---- cable ladder, right side -------------------------------------------------------------------------------------------
  const ladder = [];
  for (const z of [-0.5, 0.5]) ladder.push(geo.tube([LADDER.x + 0.12, Y + 0.1, LADDER.z + z], [LADDER.x + 0.12, LADDER.bottom + 0.3, LADDER.z + z], 0.055, { mat: 'brass', seg: 6 }));
  for (let y = LADDER.bottom + 0.5; y < Y; y += 0.42) ladder.push(box(0.09, 0.07, 1.0, { mat: 'amber', at: [LADDER.x + 0.12, y, LADDER.z] }));

  // ---- gun, right side: pointing forward, the pose turns it out ---------------------------------------------------------------
  const [gx, gy, gz] = GUN;
  const gun = [
    geo.sphere(1.05, { mat: 'ceramic', at: [gx, gy, gz], seg: [16, 11] }), geo.torus(1.06, 0.1, { axis: 'y', at: [gx, gy, gz], seg: 18, tubeSeg: 5 }),
    [PI / 2, -PI / 2, PI].map(a => geo.cyl(0.36, 0.2, { mat: 'core', axis: 'z', rot: [0, a, 0], at: [gx + Math.sin(a) * 0.98, gy, gz + Math.cos(a) * 0.98], seg: 10 })),
    geo.cyl(0.46, 1.1, { mat: 'steel', axis: 'z', at: [gx, gy, gz - 1.2], seg: 12, bevel: 0.08 }),
    geo.cyl(0.3, 2.2, { mat: 'steel', axis: 'z', at: [gx, gy, gz - 2.5], seg: 12 }), geo.torus(0.35, 0.07, { mat: 'amber', axis: 'z', at: [gx, gy, gz - 2.2], seg: 12, tubeSeg: 4 }),
    // the muzzle is a pepper pot
    geo.cyl(0.42, 0.7, { mat: 'brass', axis: 'z', at: [gx, gy, gz - 3.35], seg: 12, bevel: 0.1 }), geo.cyl(0.24, 0.08, { mat: 'dark', axis: 'z', at: [gx, gy, gz - 3.71], seg: 10 }),
  ];
  for (const s of [-1, 1]) hall.push(geo.cyl(1.35, 1.3, { mat: 'steel', axis: 'x', at: [s * 4.3, gy, gz], seg: 16, bevel: 0.2 }), geo.torus(1.32, 0.12, { axis: 'x', at: [s * 4.95, gy, gz], seg: 18, tubeSeg: 5 }));

  // ---- legs, right side ----------------------------------------------------------------------------------------------------------
  // Drawn along +X from the joint and turned into their rest elevation, so plates lie on top of the limb.
  const laid = (list, a, at) => { const g = kit.merge(list); g.applyMatrix4(new THREE.Matrix4().makeRotationZ(a).setPosition(...at)); return g; };
  const U = HIP.upper, L = HIP.lower;
  const thigh = z => laid([
    geo.sphere(0.78, { mat: 'steel', seg: [14, 9] }),
    geo.limb([0.3, 0, 0], [U - 0.4, 0, 0], 0.46, { mat: 'steel', r2: 0.36, seg: 10 }),
    geo.box(U - 2.2, 0.62, 1.15, { at: [U / 2 - 0.1, 0.34, 0], bevel: 0.24 }), box(U - 2.0, 0.1, 1.2, { mat: 'brass', at: [U / 2 - 0.1, 0.08, 0] }),
    [-1, 1].map(q => [geo.tube([0.9, -0.42, q * 0.42], [3.2, -0.5, q * 0.42], 0.17, { mat: 'brass', seg: 8 }), geo.tube([3.2, -0.5, q * 0.42], [U - 0.8, -0.22, q * 0.42], 0.09, { mat: 'steel', seg: 6 })]),
    geo.box(1.0, 0.2, 0.7, { mat: 'amber', at: [1.7, 0.62, 0], bevel: 0.08 }),
  ], REST.thigh, [HIP.x, HIP.y, z]);
  const shin = z => laid([
    // the knee: a cooking pot lid over a glowing joint
    geo.cyl(0.62, 1.0, { mat: 'steel', axis: 'z', seg: 12, bevel: 0.1 }), [-1, 1].map(q => geo.cyl(0.5, 0.16, { mat: 'core', axis: 'z', at: [0, 0, q * 0.56], seg: 12 })), [-1, 1].map(q => geo.torus(0.55, 0.09, { axis: 'z', at: [0, 0, q * 0.58], seg: 10, tubeSeg: 3 })),
    geo.limb([0.2, 0, 0], [L - 0.4, 0, 0], 0.42, { mat: 'steel', r2: 0.24, seg: 10 }),
    geo.lathe([[0.3, 0], [0.62, 0.3], [0.68, 1.6], [0.5, 4.2], [0.34, 5.4], [0.28, 5.4]], { rot: [0, 0, -PI / 2], at: [0.7, 0, 0], seg: 10 }),
    geo.torus(0.7, 0.09, { axis: 'x', at: [1.6, 0, 0], seg: 10, tubeSeg: 3 }), geo.torus(0.46, 0.09, { axis: 'x', at: [5.7, 0, 0], seg: 10, tubeSeg: 3 }),
    // the weak ring over the ankle
    geo.cyl(0.42, 0.9, { mat: 'core', axis: 'x', at: [7.4, 0, 0], seg: 12 }), [6.9, 7.4, 7.9].map(x => geo.torus(0.45, 0.06, { axis: 'x', at: [x, 0, 0], seg: 10, tubeSeg: 3 })),
    // a hoof like an upturned pot
    geo.lathe([[0.3, -1.1], [0.5, -0.7], [0.95, 0.1], [1.12, 0.55], [1.08, 0.72], [0.8, 0.86], [0.02, 0.9]], { rot: [0, 0, -PI / 2], at: [L, 0, 0], seg: 12 }),
    geo.torus(1.1, 0.1, { axis: 'x', at: [L + 0.52, 0, 0], seg: 14, tubeSeg: 4 }),
  ], REST.shin, [...REST.knee, z]);

  const parts = [{ name: 'hall', parent: -1, pivot: [0, BODY.pivotY, 0], geometry: hall, shadow: true }];
  const add = (name, parent, pivot, geometry, shadow = false) => { parts.push({ name, parent, pivot, geometry, shadow }); return parts.length - 1; };
  add('doorL', 0, [-DOOR[0], DOOR[1], DOOR[2]], door(-1)); add('doorR', 0, [...DOOR], door(1));
  add('tray', 0, [0, T, -6], tray); add('chain', 0, [...HOOK], chain); add('hatch', 0, [HATCH.x, HATCH.y - 0.2, HATCH.z + 1.2], lid);
  add('wheel', 0, [...WHEEL], wheel); add('bell', 0, [...BELL], bell);
  const right = kit.merge(ladder), rightGun = kit.merge(gun);
  add('ladderL', 0, [-LADDER.x, Y, LADDER.z], kit.mirror(right)); add('ladderR', 0, [LADDER.x, Y, LADDER.z], right);
  add('gunL', 0, [-gx, gy, gz], kit.mirror(rightGun)); add('gunR', 0, [...GUN], rightGun);
  for (const { id, side, hipZ } of LEGS) {
    const flip = g => (side < 0 ? kit.mirror(g) : g), at = add(`thigh${id.slice(3)}`, 0, [side * HIP.x, HIP.y, hipZ], flip(thigh(hipZ)), true);
    add(id, at, [side * REST.knee[0], REST.knee[1], hipZ], flip(shin(hipZ)), true);
  }
  // A bay of the wall after the burst: the window arch, half its sill, a stump of cornice.
  const bay = () => [arch(2.6, 3.4, 0.42, { frame: 0.55, at: [0, -1.7, 0] }), slab(1.5, 0.4, 0.7, { at: [-0.7, -1.7, 0] }), slab(1.9, 0.5, 0.62, { at: [0.5, 1.7, 0], rot: [0, 0, 0.12] }),
    slab(1.2, 0.12, 0.74, { mat: 'brass', at: [0.3, 2.0, 0] })];
  return { parts, facade, chimney, thigh, shin, bay };
}

export const build = kit => ({ parts: make(kit).parts });

/** Bent legs of the wreck: side, hip on the ground plan, elevation of the thigh, yaw. */
const DEAD_LEGS = [[-1, -5.4, 1.12, 0.25], [1, -4.2, 0.98, -0.35], [-1, 5.2, 0.9, -0.5], [1, 6.4, 1.2, 0.4]];

/** What is left of it, y 0 on the ground: the oven front still up and leaning, a chimney, four legs in the air. */
export function buildWreck(kit) {
  const { facade, chimney, thigh, shin } = make(kit), out = [];
  const put = (list, matrix) => { const g = kit.merge(list); g.applyMatrix4(matrix); out.push(g); };
  const at = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z);
  // The front keeps a good two metres of its oven arch above the ground.
  put(facade, at(0.4, -0.2, -6.4, 0.2, 0.12, 0.07).multiply(new THREE.Matrix4().makeTranslation(0, -8.3, 8.75)));
  put(chimney(0, 0, 0), at(-1.6, 0.4, 5.2, 0.16, 0, 0.3).multiply(new THREE.Matrix4().makeTranslation(0, -DECK.y, 0)));
  for (const [side, z, up, yaw] of DEAD_LEGS) {
    const g = [], hip = new THREE.Matrix4().makeTranslation(-HIP.x, -HIP.y, 0), knee = new THREE.Matrix4().makeTranslation(-REST.knee[0], -REST.knee[1], 0);
    const kx = Math.cos(up) * HIP.upper, ky = Math.sin(up) * HIP.upper, drop = -Math.asin(Math.min(1, (ky + 0.9) / HIP.lower));
    const t = kit.merge([thigh(0)]), s = kit.merge([shin(0)]);
    t.applyMatrix4(new THREE.Matrix4().makeRotationZ(up - REST.thigh).multiply(hip));
    s.applyMatrix4(at(kx, ky, 0, 0, 0, drop - REST.shin).multiply(knee));
    g.push(t, s);
    const leg = kit.merge(g);
    put([side < 0 ? kit.mirror(leg) : leg], at(side * 2.6, 0.7, z, 0, yaw, 0));
  }
  return kit.merge(out);
}

/** A piece of the walls that burst. */
export const buildBay = kit => kit.merge(make(kit).bay());

/** A pot, a bowl, a lid: the kitchen that comes down again (one geometry, scaled per piece). */
export function buildPot(kit) {
  const { geo } = kit;
  return kit.merge([geo.lathe([[0.02, 0], [0.4, 0], [0.46, 0.1], [0.46, 0.55], [0.52, 0.6], [0.44, 0.62], [0.42, 0.2], [0.02, 0.16]], { mat: 'brass', at: [0, -0.3, 0], seg: 10 }),
    [-1, 1].map(s => geo.torus(0.12, 0.035, { mat: 'steel', axis: 'z', at: [s * 0.52, 0.1, 0], seg: 8, tubeSeg: 3 }))]);
}
