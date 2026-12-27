// VESPER. Swept ceramic wings, split tail, brass halo and two exposed turbine faces.
// Everything is authored in metres, nose -Z. Engines and their exhausts break off independently.
import { UNIT_STATE as S } from '../kit.js';
import { VESPER_MUZZLES } from '../../../../../shared/invasion/units/vesper.js';

const PI = Math.PI;
const HUB = [0, 1.05, 0];
const NACELLE = [1.73, 1.12, 0];
const EXHAUST = [1.73, 1.2, 4.12];
const left = ([x, y, z]) => [-x, y, z];

// Join octagonal cross sections [z, half width, half height, centre height].
function skin(T, mat, sections) {
  const pos = [], index = [], n = 8;
  sections.forEach(([z, w, h, y], i) => {
    for (let j = 0; j < n; j++) {
      const a = 2 * PI * (j + 0.5) / n;
      pos.push(w * Math.cos(a), y + h * Math.sin(a), z);
      const k = n * i + j, l = n * i + (j + 1) % n;
      if (i) index.push(k - n, l - n, l, l, k, k - n);
    }
  });
  const last = (sections.length - 1) * n;
  for (let j = 1; j < n - 1; j++) index.push(0, j + 1, j, last, last + j, last + j + 1);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  const out = g.toNonIndexed();
  out.userData.mat = mat;
  out.computeVertexNormals();
  return out;
}

function plate(T, mat, points, y, depth = 0.08) {
  const shape = new T.Shape(points.map(([x, z]) => new T.Vector2(x, -z)));
  const g = new T.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  g.rotateX(-PI / 2).translate(0, y, 0);
  g.userData.mat = mat;
  return g;
}

function build({ THREE: T, geo, merge, mirror }) {
  const trim = (r, h, at, mat) => geo.cyl(r, h, { axis: 'z', at, mat, seg: 12 });
  const ring = (r, t, at, mat) => geo.torus(r, t, { axis: 'z', seg: 14, tubeSeg: 5, at, mat });
  const tile = (mat, path, y, h) => plate(T, mat, path, y, h);

  const hull = [
    skin(T, 'steel', [[-6.73, .03, .04, .94], [-3, .72, .62, 1], [.2, 1.48, .82, 1.06], [3.1, 1.21, .71, 1.1], [5.21, .32, .26, 1.19]]),
    skin(T, 'ceramic', [[-6.44, .1, .1, 1], [-4.18, .58, .48, 1.11], [-2.18, .88, .69, 1.17], [-.02, 1.2, .82, 1.11], [3.34, 1.17, .7, 1.18], [5.01, .35, .18, 1.31]]),
    skin(T, 'brass', [[-6.79, .015, .014, .94], [-5.48, .367, .308, 1.056]]),
    skin(T, 'dark', [[-4.32, .13, .07, 1.48], [-3.35, .46, .28, 1.62], [-1.97, .59, .46, 1.82], [-.39, .32, .25, 1.85]]),
    skin(T, 'cloth', [[-4.14, .09, .05, 1.56], [-3.2, .44, .31, 1.69], [-1.98, .58, .46, 1.87], [-.66, .32, .25, 1.87]]),
    skin(T, 'brass', [[-2.17, .61, .49, 1.86], [-2.04, .622, .49, 1.86]]),
    skin(T, 'ceramic', [[-1.6, .48, .4, 1.92], [-.51, .59, .46, 1.9], [2, .47, .4, 1.87], [4.1, .24, .24, 1.67], [5.22, .04, .03, 1.43]]),
    ring(.823, .092, [0, 2.15, 1.55], 'brass'),
    ring(.682, .037, [0, 2.15, 1.55], 'amber'),
    geo.cross(1.09, { at: [0, 2.43, 1.54], bevel: 0 }),
    geo.tube([0, 2.35, -.6], [0, 2.27, 2.1], .05, { mat: 'brass' }),
  ];
  const fin = tile('ceramic', [[0, -.19], [1.84, 1.87], [1.83, 2.42], [.4, 2.02], [0, 1.72]], 0, .14);
  const cap = tile('brass', [[1.27, 1.32], [1.86, 1.83], [1.86, 2.44], [1.59, 2.39]], -.01, .17);
  for (const piece of [fin, cap]) piece.rotateZ(PI / 2 - .42).translate(1.17, 1.31, 2.6);
  const wing = [
    tile('steel', [[.58, -2.36], [2.42, -.93], [7.28, 3.54], [6.9, 3.78], [3.8, 3.34], [1.24, 2.8], [.53, 1.4]], .875, .286),
    tile('ceramic', [[.68, -2.25], [2.38, -.88], [6.76, 3.08], [4.8, 2.86], [3.1, 2.4], [.88, 1.5]], 1.16, .135),
    tile('brass', [[.97, -2.1], [2.46, -.98], [7.41, 3.48], [6.87, 3.3], [2.35, -.67]], 1.185, .145),
    tile('shade', [[2.9, 2.47], [4.7, 2.94], [6.48, 3.21], [6.9, 3.6], [3.04, 3.1]], 1.15, .076),
    tile('cloth', [[4.54, 1.22], [5, 1.63], [5.09, 2.86], [4.48, 2.74]], 1.308, .016),
    tile('brass', [[4.24, 1], [4.36, 1.1], [4.25, 2.69], [4.14, 2.64]], 1.315, .016),
    tile('dark', [[3.64, .73], [3.83, .9], [3.59, 2.5], [3.42, 2.46]], 1.31, .018),
    tile('ceramic', [[.45, 3.02], [1.81, 3.01], [3.48, 5.21], [1.93, 4.95], [.42, 4.2]], 1.19, .11),
    tile('ceramic', [[.43, -3.97], [.75, -3.64], [2.45, -1.62], [1.64, -1.79], [.5, -2.43]], 1.18, .14),
    tile('brass', [[.42, -3.97], [.62, -3.83], [2.4, -1.72], [2.1, -1.82]], 1.25, .09),
    geo.cross(.59, { at: [5.5, 1.32, 2.58], rot: [-PI / 2, 0, 0], bevel: 0 }),
    geo.tube([6.66, 1.21, 2.95], [7.26, 1.84, 4.12], .095, { mat: 'dark', seg: 7 }),
    geo.tube([7.1, 1.68, 3.82], [7.32, 1.89, 4.16], .08, { mat: 'amber', seg: 7 }),
    geo.tube([.49, 1.33, -4.7], [.82, 1.42, -2.89], .078, { mat: 'amber', seg: 8 }),
    geo.tube([.82, 1.72, .31], [.51, 2.71, 1.57], .058, { mat: 'brass', seg: 7 }),
    trim(.158, 2.86, [.54, .6, -2.63], 'steel'),
    trim(.184, .21, [.54, .6, -3.99], 'brass'),
    trim(.105, .083, [.54, .6, -4.071], 'dark'),
    fin, cap,
  ];
  for (let i = 0; i < 3; i++) {
    const x = 2.69 + i * .216, len = 2.59 - i * .43;
    wing.push(trim(.103, len, [x, 1.37, 1.8], 'steel'), trim(.112, .23, [x, 1.37, 1.8 + len * .5], 'brass'));
  }
  const right = merge(wing);
  hull.push(right, mirror(right));

  // Exposed orange compressor and exhaust are visible both coming in and leaving.
  const engine = [
    trim(.69, 5.72, [1.73, 1.12, 1.01], 'steel'),
    trim(.7, .17, [1.73, 1.12, -1.92], 'brass'),
    trim(.582, .056, [1.73, 1.12, -2.03], 'dark'),
    ring(.431, .054, [1.73, 1.12, -2.074], 'core'),
    trim(.227, .121, [1.73, 1.12, -2.071], 'core'),
    ring(.686, .061, [1.73, 1.17, 3.21], 'brass'),
    trim(.534, .42, [1.73, 1.2, 3.92], 'dark'),
    trim(.451, .093, [1.73, 1.2, 4.13], 'core'),
  ];
  for (const [z, h, r] of [[-1.12, 1.21, .745], [.31, 1.47, .81], [1.76, 1.26, .784], [2.82, .72, .747]]) {
    engine.push(geo.cyl(r, h, { seg: 12, axis: 'z', at: [1.73, 1.18, z], bevel: .067 }));
  }
  for (let i = 0; i < 9; i++) {
    const a = i * 2 * PI / 9;
    engine.push(geo.box(.075, .26, .06, { mat: 'steel', bevel: 0, rot: [0, 0, a + 1.36],
      at: [1.73 + .3 * Math.cos(a), 1.12 + .3 * Math.sin(a), -2.066] }));
  }
  for (let i = 0; i < 4; i++) engine.push(trim(.681 - i * .029, .054, [1.73, 1.2, 3.41 + .158 * i], 'brass'));
  const nacelle = merge(engine);
  const tail = geo.cone(.333, 1.76, { axis: 'z', at: [1.73, 1.2, 4.98], mat: 'flame', seg: 8 });
  return { parts: [
    { name: 'body', parent: -1, pivot: HUB, geometry: hull },
    { name: 'engineR', parent: 0, pivot: NACELLE, geometry: nacelle },
    { name: 'engineL', parent: 0, pivot: left(NACELLE), geometry: mirror(nacelle) },
    { name: 'plumeR', parent: 1, pivot: EXHAUST, geometry: tail, shadow: false },
    { name: 'plumeL', parent: 2, pivot: left(EXHAUST), geometry: mirror(tail), shadow: false },
    ...VESPER_MUZZLES.map((at, i) => ({ name: 'flash' + i, parent: 0, pivot: at, shadow: false,
      geometry: geo.cone(.29, 1.28, { at: [at[0], at[1], at[2] - .61], rot: [0, PI, 0], axis: 'z', mat: 'flame', seg: 7 }) })),
  ] };
}

function pose(p, u, t) {
  const dying = u.state === S.DYING, firing = u.state === S.ATTACK;
  const broken = Number(u.lost('engineL')) - Number(u.lost('engineR'));
  const roll = dying ? u.stateTime * 4.2 : Math.max(-.38, Math.min(.38, u.aimYaw)) + broken * .18;
  p.rot(0, dying ? -.45 : firing ? 0 : Math.max(-.16, Math.min(.18, u.aimPitch)), 0, roll);
  for (let i = 0; i < 2; i++) {
    if (u.lost(i === 0 ? 'engineR' : 'engineL')) p.hide(1 + i);
    p.glow(1 + i, u.state === S.WINDUP ? 1.6 + .4 * Math.sin(24 * t) : .93);
    if (dying) p.hide(3 + i);
    else p.scale(3 + i, (u.state === S.SPECIAL2 ? 1.38 : .95) + .17 * Math.sin(t * 45 + i));
    if (u.shotTime >= .071 || !firing) p.hide(5 + i);
    else p.scale(5 + i, 1.24 - 8 * u.shotTime);
  }
}

export default {
  id: 'vesper', build, pose,
  frame(u, dt, ctx) {
    if (!ctx?.fx || !ctx.partPoint || (!u.parts && u.state !== S.DYING)) return;
    if ((u.data.smokeIn = (u.data.smokeIn ?? 0) - dt) > 0) return;
    u.data.smokeIn = .065;
    const at = ctx.partPoint(0, [u.lost('engineL') ? -1.34 : 1.34, 1.18, 3.42]);
    if (at) ctx.fx.emit('smoke', at, { count: 2, scale: 1.4 });
  },
  custom(name, _args, ctx) {
    if (name !== 'part' || !ctx?.fx || !ctx.partPoint) return;
    const at = ctx.partPoint(0, HUB);
    if (at) ctx.fx.sparks(...at, 14, { speed: 7, life: .4 });
  },
};
