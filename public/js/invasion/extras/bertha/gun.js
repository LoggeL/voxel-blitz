// GRAND BERTHA herself: a railway gun on a viaduct along the northern ridge, behind the front line on the home side.
// Presentation only. She stands at the station of the line that is held, follows the mark with her barrel, recoils, and
// steams back along the track when a line falls. Seven draw calls; everything is built once.
import * as THREE from '../../../vendor/three.module.js';
import { BERTHA, stationOf } from '../../../../../shared/invasion/extras/bertha.js';
import { merge, paint } from '../../support/kit.js';

const OLIVE = '#5d6448', OLIVE_DARK = '#434a36', OLIVE_LIGHT = '#747a5b', STEEL = '#33383b', GREASE = '#1f2224', BRASS = '#a8843f', RED = '#8c2f22', PALE = '#cfc8ad', STONE = '#6f6557', STONE_DARK = '#544c42', WOOD = '#4d3d2d';
/** Trunnion height over the rails, muzzle distance from it, and how she lies at rest. */
const TRUNNION = 8.3, MUZZLE = 31, REST = 0.13, STEEP = 0.62;
const TURN = 0.3, LIFT = 0.17;             // rad/s of the two drives
const RECOIL = 5.2, ROLL = 3.2;            // metres of the barrel, and of the whole train
const PACE = 24, GAIN = 5;                 // m/s along the track, and per second of it
const CREW = 11;
/** She is built 48 m long over the buffers and drawn larger: she has to be a street of steel from 180 m away. */
const SCALE = 1.4;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/** A plate cut out of the XY plane, `depth` thick around z, with bevelled edges. */
function plate(points, depth, z, hex, bevel = 0.1, holes = []) {
  const shape = new THREE.Shape();
  points.forEach((p, i) => { if (!i) shape.moveTo(p[0], p[1]); else if (p.length === 4) shape.quadraticCurveTo(p[0], p[1], p[2], p[3]); else shape.lineTo(p[0], p[1]); });
  for (const [x, y, r] of holes) shape.holes.push(new THREE.Path().absellipse(x, y, r, r * 0.72, 0, Math.PI * 2, true));
  const g = new THREE.ExtrudeGeometry(shape, { depth: depth - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 9 });
  return paint(g.translate(0, 0, z - depth / 2 + bevel), hex);
}
/** A bevelled bar, long along x. */
function bar(w, h, d, x, y, z, hex, bevel = 0.09) {
  const b = Math.min(bevel, h * 0.35, d * 0.35), a = h / 2 - b, c = w / 2 - b;
  return plate([[x - c, y - a], [x + c, y - a], [x + c, y + a], [x - c, y + a]], d, z, hex, b);
}
const rod = (r0, r1, length, seg, x, y, z, hex) => paint(new THREE.CylinderGeometry(r1, r0, length, seg).rotateZ(-Math.PI / 2).translate(x, y, z), hex);
const post = (r0, r1, height, seg, x, y, z, hex) => paint(new THREE.CylinderGeometry(r1, r0, height, seg).translate(x, y, z), hex);
/** A turned body along x: [[x, radius], ...]. */
function lathe(profile, seg, hex, y = 0, z = 0) {
  const g = new THREE.LatheGeometry(profile.map(([x, r]) => new THREE.Vector2(r, x)), seg);
  return paint(g.rotateZ(-Math.PI / 2).translate(0, y, z), hex);
}
const wheel = (x, y, z, r) => [
  paint(new THREE.CylinderGeometry(r, r, 0.26, 18).rotateX(Math.PI / 2).translate(x, y, z), STEEL),
  paint(new THREE.CylinderGeometry(r * 1.12, r * 1.12, 0.07, 18).rotateX(Math.PI / 2).translate(x, y, z - Math.sign(z) * 0.14), GREASE),
  paint(new THREE.CylinderGeometry(r * 0.4, r * 0.3, 0.16, 10).rotateX(Math.PI / 2).translate(x, y, z + Math.sign(z) * 0.18), OLIVE_LIGHT),
];

function bogie(parts, x, axles = 4, pitch = 1.42) {
  const half = (axles - 1) * pitch / 2;
  for (let i = 0; i < axles; i++) for (const z of [-1.3, 1.3]) parts.push(...wheel(x - half + i * pitch, 0.62, z, 0.62));
  for (const z of [-1.78, 1.78]) {
    parts.push(plate([[x - half - 1, 0.75], [x - half - 0.6, 0.45], [x + half + 0.6, 0.45], [x + half + 1, 0.75], [x + half + 1, 1.3], [x + half * 0.5, 1.75], [x - half * 0.5, 1.75], [x - half - 1, 1.3]], 0.22, z, OLIVE_DARK, 0.05));
    for (let i = 0; i < axles; i++) parts.push(paint(new THREE.CylinderGeometry(0.2, 0.24, 0.2, 10).rotateX(Math.PI / 2).translate(x - half + i * pitch, 0.62, z + Math.sign(z) * 0.18), STEEL));
  }
  parts.push(bar(half * 2 + 1.6, 0.7, 2.7, x, 1.45, 0, OLIVE_DARK));
}

function railing(parts, x0, x1, y, z) {
  const n = Math.max(1, Math.round((x1 - x0) / 1.9));
  for (let i = 0; i <= n; i++) parts.push(post(0.045, 0.045, 1.05, 6, x0 + (x1 - x0) * i / n, y + 0.52, z, OLIVE_LIGHT));
  for (const h of [0.55, 1.05]) parts.push(rod(0.045, 0.045, x1 - x0, 6, (x0 + x1) / 2, y + h, z, OLIVE_LIGHT));
}

function carriage() {
  const parts = [];
  for (const x of [-20, -13.4, 13.4, 20]) bogie(parts, x);
  for (const x of [-16.7, 16.7]) parts.push(bar(12.6, 0.9, 3.1, x, 2.25, 0, OLIVE_DARK, 0.16), post(1.2, 1.2, 0.5, 20, x, 2.85, 0, STEEL));
  // Two fish-bellied girders, with ribs and a tie plate on each.
  const side = [[-24, 3.3], [-23.4, 2.9], [-11, 2.9], [-8, 2.9, -6.2, 1.9], [-4, 1.35, 0, 1.35], [4, 1.35, 6.2, 1.9], [8, 2.9, 11, 2.9], [23.4, 2.9], [24, 3.3], [24, 4.7],
    [17, 5, 12, 5.9], [8.5, 6.6, 6, 6.6], [-6, 6.6], [-8.5, 6.6, -12, 5.9], [-17, 5, -24, 4.7]];
  for (const z of [-1.95, 1.95]) {
    parts.push(plate(side, 0.46, z, OLIVE, 0.11, [[-13.4, 4.1, 0.75], [-10.4, 4.3, 0.85], [10.4, 4.3, 0.85], [13.4, 4.1, 0.75]]));
    for (let x = -21; x <= 21; x += 3) if (Math.abs(Math.abs(x) - 12) > 1.4) {
      const top = 4.7 + 1.75 * clamp((21 - Math.abs(x)) / 13, 0, 1);
      parts.push(bar(0.2, top - 3.05, 0.16, x, (top + 3) / 2, z + Math.sign(z) * 0.28, OLIVE_LIGHT, 0.04));
    }
    parts.push(bar(12, 0.35, 0.3, 0, 6.25, z + Math.sign(z) * 0.24, OLIVE_LIGHT, 0.06));
  }
  parts.push(bar(47, 0.26, 3.6, 0, 4.72, 0, GREASE, 0.05));
  // Gangways outside the girders.
  for (const z of [-2.95, 2.95]) {
    for (const s of [-1, 1]) {
      parts.push(bar(14.6, 0.14, 1.35, s * 16.2, 4.72, z, WOOD, 0.03));
      railing(parts, s > 0 ? 9 : -23.4, s > 0 ? 23.4 : -9, 4.78, z + Math.sign(z) * 0.62);
    }
    parts.push(bar(18, 0.14, 1.2, 0, 6.68, z * 0.98, WOOD, 0.03));
    railing(parts, -8.9, 8.9, 6.74, z + Math.sign(z) * 0.55);
  }
  // Buffers, lamps and the loading crane over the breech.
  for (const s of [-1, 1]) for (const z of [-1.1, 1.1]) parts.push(rod(0.16, 0.16, 1.1, 10, s * 24.5, 3.5, z, STEEL), rod(0.42, 0.42, 0.14, 16, s * 25.1, 3.5, z, STEEL));
  const jib = new THREE.CatmullRomCurve3([[-19.6, 4.8, 0], [-19.8, 9, 0], [-18.8, 12.2, 0], [-15.4, 13.3, 0], [-11.8, 12.7, 0]].map(p => new THREE.Vector3(...p)));
  parts.push(paint(new THREE.TubeGeometry(jib, 22, 0.26, 9), OLIVE_LIGHT), post(1, 0.75, 1.3, 16, -19.6, 5.4, 0, OLIVE_DARK), post(0.03, 0.03, 3.2, 5, -11.9, 11, 0, GREASE), post(0.34, 0.16, 0.7, 10, -11.9, 9.3, 0, STEEL));
  // Ammunition wagon: four rounds as tall as a house lying in their cradles.
  const wagon = -34;
  bogie(parts, wagon - 4.6, 2, 1.7); bogie(parts, wagon + 4.6, 2, 1.7);
  parts.push(bar(15, 0.6, 3.5, wagon, 2.2, 0, OLIVE_DARK, 0.14), rod(0.12, 0.12, 2.6, 8, -26.3, 2.6, 0, GREASE));
  for (const [z, y] of [[-0.98, 3.32], [0.98, 3.32]]) parts.push(shellAt(wagon - 3.1, y, z, BRASS), shellAt(wagon + 4.1, y, z, z < 0 ? RED : BRASS));
  parts.push(shellAt(wagon + 0.5, 5, 0, '#7d88a0'));
  for (const x of [-6.6, -3, 0.6, 4.2]) for (const z of [-1.95, 1.95]) parts.push(plate([[wagon + x, 2.4], [wagon + x + 0.3, 2.4], [wagon + x + 0.3, 4], [wagon + x, 4]], 0.2, z, OLIVE_LIGHT, 0.04));
  // The engine that pushes her: rounded casing, cab, stack.
  const loco = -49;
  bogie(parts, loco - 4.2, 3, 1.5); bogie(parts, loco + 4.2, 3, 1.5);
  parts.push(bar(14, 0.7, 3.4, loco, 2.3, 0, GREASE, 0.14));
  const hood = new THREE.Shape().moveTo(-1.35, 2.6).lineTo(1.35, 2.6).lineTo(1.35, 4.3).quadraticCurveTo(1.3, 5.5, 0, 5.5).quadraticCurveTo(-1.3, 5.5, -1.35, 4.3).lineTo(-1.35, 2.6);
  parts.push(paint(new THREE.ExtrudeGeometry(hood, { depth: 8.4, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.18, bevelSegments: 3, curveSegments: 8 }).rotateY(Math.PI / 2).translate(loco - 2.2, 0, 0), OLIVE));
  parts.push(plate([[loco - 6.4, 2.6], [loco - 2.6, 2.6], [loco - 2.6, 5.9], [loco - 2.6, 6.3, loco - 3.2, 6.4], [loco - 5.8, 6.4], [loco - 6.4, 6.3, loco - 6.4, 5.8]], 3.3, 0, OLIVE_DARK, 0.18));
  for (const z of [-1.68, 1.68]) parts.push(bar(2.2, 1.1, 0.08, loco - 4.5, 5.2, z, '#e8c277', 0.03));
  for (let i = 0; i < 6; i++) for (const z of [-1.52, 1.52]) parts.push(bar(0.5, 1.5, 0.08, loco - 0.9 + i * 1.15, 3.6, z, GREASE, 0.03));
  parts.push(post(0.34, 0.42, 1.2, 14, loco + 4.4, 6, 0, STEEL), post(0.5, 0.5, 0.3, 14, loco + 0.4, 5.6, 0, STEEL));
  return merge(parts);
}

/** One round lying along x, base at `x` - 1.9. */
const shellAt = (x, y, z, hex) => lathe([[-3.1, 0], [-3.1, 0.72], [-2.9, 0.78], [-2.5, 0.78], [-2.45, 0.86], [-2.2, 0.86], [-2.15, 0.78], [0.7, 0.78], [1.7, 0.66], [2.5, 0.4], [3, 0.12], [3.1, 0]].map(([a, r]) => [a + x, r]), 18, hex, y, z);

function mount() {
  const parts = [post(2.7, 2.5, 0.7, 30, 0, -1.55, 0, STEEL), post(2.35, 2.2, 0.5, 30, 0, -1, 0, OLIVE_DARK)];
  for (const z of [-1.85, 1.85]) {
    parts.push(plate([[-3.4, -1.3], [3, -1.3], [2.4, 0.2, 1.1, 0.75], [0.6, 1.25, 0, 1.25], [-0.9, 1.2, -1.3, 0.6], [-2.4, -0.2, -3.4, -0.5]], 0.5, z, OLIVE, 0.12));
    parts.push(paint(new THREE.CylinderGeometry(0.62, 0.7, 0.34, 20).rotateX(Math.PI / 2).translate(0, 0, z + Math.sign(z) * 0.34), STEEL));
  }
  // The layer's cabin on her left side, with a sight hood.
  parts.push(plate([[-2.6, -1.2], [0.2, -1.2], [0.2, 0.5], [-0.3, 1.1], [-2.2, 1.1], [-2.6, 0.7]], 1.3, 3, OLIVE_LIGHT, 0.14), bar(0.9, 0.5, 0.9, 0.35, 0.55, 3, GREASE, 0.08));
  return merge(parts);
}

function cradle() {
  const parts = [lathe([[-4.6, 1.3], [-4.6, 1.52], [-4.2, 1.62], [6.6, 1.62], [7.4, 1.42], [8.6, 1.36], [8.6, 1.1]], 28, OLIVE)];
  for (const [y, z] of [[1.72, 0.62], [1.72, -0.62], [-1.66, 0.75], [-1.66, -0.75]]) parts.push(rod(0.36, 0.36, 9.5, 14, 1.6, y, z, OLIVE_DARK), rod(0.2, 0.2, 2.6, 10, 7.6, y, z, PALE));
  for (const x of [-3, 0, 3, 6]) parts.push(rod(1.72, 1.72, 0.3, 28, x, 0, 0, OLIVE_LIGHT));
  return merge(parts);
}

function barrel() {
  const m = MUZZLE;
  return merge([
    lathe([[-8.4, 0], [-8.4, 1.15], [-8.1, 1.34], [-5.2, 1.34], [-4.9, 1.12], [6, 1.06], [6.1, 1.16], [6.7, 1.16], [6.8, 0.98], [15, 0.9], [15.1, 0.99], [15.6, 0.99], [15.7, 0.86], [m - 3, 0.7], [m - 2.4, 0.84], [m - 0.3, 0.88], [m, 0.8], [m, 0.5], [m - 1.6, 0.48]], 30, STEEL),
    paint(new THREE.CircleGeometry(0.5, 20).rotateY(Math.PI / 2).translate(m - 1.6, 0, 0), '#050505'),
    bar(1.5, 2.9, 1.7, -7, 0, 0, OLIVE_DARK, 0.2), bar(0.5, 0.5, 3.4, -7.2, 0.4, 0, PALE, 0.1),
    // White rings: what she has done before.
    ...[0, 1, 2, 3, 4].map(i => rod(0.86 - i * 0.012, 0.86 - i * 0.012, 0.16, 26, 17.4 + i * 0.5, 0, 0, PALE)),
  ]);
}

function figure() {
  const parts = [post(0.13, 0.12, 0.8, 7, -0.02, 0.4, 0.13, '#3b3f33'), post(0.13, 0.12, 0.8, 7, 0.02, 0.4, -0.13, '#3b3f33'), post(0.2, 0.27, 0.72, 9, 0, 1.12, 0, '#5b6148'),
    paint(new THREE.SphereGeometry(0.15, 9, 7).translate(0, 1.62, 0), '#a77f64'), paint(new THREE.SphereGeometry(0.22, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.64, 0), '#474d3b')];
  for (const z of [-0.3, 0.3]) parts.push(paint(new THREE.CylinderGeometry(0.07, 0.08, 0.66, 6).rotateZ(0.5).translate(0.16, 1.16, z), '#5b6148'));
  return merge(parts);
}

function lights() {
  const parts = [], bulb = (x, y, z, hex, glow, r = 0.17) => parts.push(paint(new THREE.SphereGeometry(r, 8, 6).translate(x, y, z), hex, glow));
  for (const z of [-3.62, 3.62]) { for (const x of [-23, -16, -9.4, 9.4, 16, 23]) bulb(x, 6.05, z, '#ffca7a', 3.2); for (const x of [-8.6, 0, 8.6]) bulb(x, 8, z * 0.97, '#ffca7a', 3.2); }
  for (const z of [-1.1, 1.1]) { bulb(-56.4, 4.2, z, '#ff3a22', 3.4, 0.22); bulb(25.3, 4.4, z, '#ffe2a8', 3.6, 0.26); }
  return merge(parts);
}

/** Rails, sleepers and the arches under them, from beyond the west edge to a little east of the first station. */
function viaduct(x0, x1) {
  const parts = [], bay = 17, shape = new THREE.Shape();
  shape.moveTo(x0, 40).lineTo(x1, 40).lineTo(x1, -1.7 + BERTHA.track.y).lineTo(x0, -1.7 + BERTHA.track.y).lineTo(x0, 40);
  for (let x = x0 + 4; x + bay < x1; x += bay) shape.holes.push(new THREE.Path().moveTo(x, 41).lineTo(x, 55).quadraticCurveTo(x + 0.6, 62.5, x + (bay - 4) / 2, 62.5).quadraticCurveTo(x + bay - 4.6, 62.5, x + bay - 4, 55).lineTo(x + bay - 4, 41).lineTo(x, 41));
  parts.push(paint(new THREE.ExtrudeGeometry(shape, { depth: 6.4, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -3.2), STONE));
  const long = x1 - x0, mid = (x0 + x1) / 2, y = BERTHA.track.y;
  parts.push(bar(long, 0.8, 8, mid, y - 1.35, 0, STONE_DARK, 0.2), bar(long, 0.5, 5, mid, y - 0.75, 0, '#4a443c', 0.15));
  for (const z of [-1.3 * SCALE, 1.3 * SCALE]) parts.push(bar(long, 0.26, 0.26, mid, y - 0.13, z, '#7b6a5a', 0.04));
  for (const z of [-3.85, 3.85]) parts.push(bar(long, 0.75, 0.3, mid, y - 0.65, z, STONE, 0.08));
  for (let x = x0 + 0.8; x < x1; x += 1.7) parts.push(paint(new THREE.BoxGeometry(0.5, 0.24, 4.6).translate(x, y - 0.4, 0), WOOD));
  return merge(parts).translate(0, 0, BERTHA.track.z);
}

function nameplate() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 64;
  const g = canvas.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#e4dcc0';
  g.font = '700 50px "Arial Narrow", Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('G R A N D   B E R T H A', 256, 34, 500);
  // Forty years of weather.
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 90; i++) { const s = Math.sin(i * 91.7) * 43758.5, r = s - Math.floor(s); g.globalAlpha = 0.5; g.fillRect((i * 57.3) % 512, r * 64, 2 + r * 9, 1 + r * 2); }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(11.4, 1.42), new THREE.MeshLambertMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  mesh.position.set(0, 4.6, 2.22);
  return mesh;
}

export function createGun(ctx) {
  const root = new THREE.Group(), train = new THREE.Group(), turn = new THREE.Group(), lift = new THREE.Group();
  root.name = 'invasion-bertha';
  const posts = (ctx.mapMeta?.invasion?.lines ?? []).slice().sort((a, b) => a.n - b.n).map(line => line.post);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.28 });
  const stone = new THREE.MeshLambertMaterial({ vertexColors: true });
  const track = new THREE.Mesh(viaduct(-140, stationOf(posts[0] ?? { x: 700 }).x + 75), stone);
  const body = new THREE.Mesh(carriage(), material), stand = new THREE.Mesh(mount(), material), sleeve = new THREE.Mesh(cradle(), material), tube = new THREE.Mesh(barrel(), material);
  const plateMesh = nameplate();
  const crew = new THREE.InstancedMesh(figure(), material, CREW);
  crew.frustumCulled = false;
  lift.add(sleeve, tube);
  turn.add(stand, lift);
  turn.position.y = TRUNNION;
  train.add(body, turn, crew);
  if (plateMesh) train.add(plateMesh);
  // Working lights along the gangways, a red one at the tail: her outline after sunset.
  const lamps = new THREE.Mesh(lights(), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  train.add(lamps);
  train.scale.setScalar(SCALE);
  train.position.set(0, BERTHA.track.y, BERTHA.track.z);
  root.add(track, train);
  for (const mesh of [track, body, stand, sleeve, tube, crew, lamps, plateMesh]) if (mesh) mesh.userData.noShadow = true;
  ctx.root.add(root);

  const muzzle = new THREE.Vector3(), aimed = new THREE.Matrix4(), figureAt = new THREE.Matrix4(), look = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  let x = null, speed = 0, yaw = 0, pitch = REST, mark = null, kick = 0, firedAt = -1e9, clock = 0, puffAt = 0, crewAt = 0;

  function goal(front) {
    const post = posts[clamp((front || 1) - 1, 0, posts.length - 1)];
    return post ? stationOf(post).x : 0;
  }

  /** Crew on the gangways: carrying, hurrying, holding on to something when she speaks. */
  function drawCrew(busy) {
    for (let i = 0; i < CREW; i++) {
      const s = Math.sin(i * 12.99) * 43758.5, r = s - Math.floor(s), side = i % 2 ? 1 : -1, high = i % 3 === 0;
      const from = high ? -7.5 : i % 4 < 2 ? 10 : -22, span = high ? 14 : 12, pace = busy ? 2.7 : 0.9 + r * 0.5;
      const t = (clock * pace + r * 50) % (span * 2 + 5), wait = 2.5, a = t < span ? t : t < span + wait ? span : t < span * 2 + wait ? span * 2 + wait - t : 0;
      const walking = t < span || (t > span + wait && t < span * 2 + wait);
      at.set(from + a, (high ? 6.76 : 4.8) + (walking ? Math.abs(Math.sin(clock * pace * 2.4 + r * 9)) * 0.07 : 0), side * 2.95);
      look.setFromAxisAngle(UP, walking ? (t < span ? 0 : Math.PI) : side * -1.57);
      figureAt.compose(at, look, one);
      crew.setMatrixAt(i, figureAt);
    }
    crew.instanceMatrix.needsUpdate = true;
  }
  drawCrew(false);

  return {
    root,
    /** Point her at [x, y, z], or null to rest. */
    lay(target) { mark = target; },
    /** Where the shell leaves, as [x, y, z]. */
    muzzle() {
      train.updateMatrixWorld(true);
      aimed.copy(tube.matrixWorld);
      muzzle.set(MUZZLE + 1, 0, 0).applyMatrix4(aimed);
      return [muzzle.x, muzzle.y, muzzle.z];
    },
    get x() { return x; },
    get moving() { return Math.abs(speed) > 0.4; },
    fire() { firedAt = clock; kick = 1; },
    /** `front`: number of the line that is held. `onSteam(x, y, z)` for the engine's smoke. */
    update(dt, front, onSteam = null) {
      clock += dt;
      const to = goal(front);
      if (x === null) x = to;
      const gap = to - x;
      if (Math.abs(gap) > 0.05) {
        // Pull away gently, brake in time.
        const want = Math.sign(gap) * Math.min(PACE, Math.sqrt(2 * GAIN * Math.abs(gap)));
        speed += clamp(want - speed, -GAIN * dt, GAIN * dt);
        x += Math.abs(speed * dt) > Math.abs(gap) ? gap : speed * dt;
      } else { x = to; speed = 0; }
      const since = clock - firedAt;
      // The barrel comes back at once and creeps forward again; the whole train follows a moment later.
      const back = since < 0.12 ? since / 0.12 : since < 0.7 ? 1 : Math.max(0, 1 - (since - 0.7) / 3.4);
      const roll = since < 0.5 ? Math.sin(since / 0.5 * Math.PI / 2) : Math.max(0, 1 - (since - 0.5) / 5.5);
      tube.position.x = -RECOIL * back * back * (3 - 2 * back);
      train.position.x = x - ROLL * roll * roll;
      let wantYaw = 0, wantPitch = REST;
      if (mark) {
        wantYaw = -Math.atan2(mark[2] - BERTHA.track.z, mark[0] - x);
        wantPitch = clamp(0.36 + Math.hypot(mark[0] - x, mark[2] - BERTHA.track.z) / 1300, REST, STEEP);
      }
      yaw += clamp(wrap(wantYaw - yaw), -TURN * dt, TURN * dt);
      pitch += clamp(wantPitch - pitch, -LIFT * dt, LIFT * dt);
      turn.rotation.y = yaw;
      lift.rotation.z = pitch + (since < 1.2 ? Math.sin(since * 26) * 0.012 * (1 - since / 1.2) : 0);
      const camera = ctx.camera?.position, far = camera ? Math.hypot(camera.x - x, camera.z - BERTHA.track.z) > 420 : false;
      crew.visible = !far;
      if (!far && clock - crewAt > 0.033) { crewAt = clock; drawCrew(!!mark || Math.abs(speed) > 0.4); }
      if (Math.abs(speed) > 1 && clock > puffAt && onSteam) { puffAt = clock + 0.34; onSteam(train.position.x - 44.6 * SCALE, BERTHA.track.y + 7 * SCALE, BERTHA.track.z); }
    },
    dispose() {
      root.parent?.remove(root);
      for (const mesh of [track, body, stand, sleeve, tube, crew, lamps, plateMesh]) mesh?.geometry.dispose();
      lamps.material.dispose();
      plateMesh?.material.map.dispose(); plateMesh?.material.dispose();
      crew.dispose?.();
      material.dispose(); stone.dispose();
    },
  };
}
