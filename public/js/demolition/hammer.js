import * as T from '../vendor/three.module.js';
import { mulberry32 } from '../../../shared/noise.js';
import { canvasMap, grain, stripes, lettering } from './finishes.js';

function steelMap() {
  const rand = mulberry32(919);
  return canvasMap(512, 256, (g, w, h) => {
    g.fillStyle = '#353a41';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#c08732';
    g.lineWidth = 4;
    g.strokeRect(153, 64, 207, 127);
    lettering(g, 'VB', 232, 137, 123, '#dca33b', 0.85);
    stripes(g, 315, 82, 28, 90, 25, '#e0a137');
    for (let i = 0; i < 3000; i++) {
      const x = rand() * w,
        y = rand() * h;
      const edge = Math.min(x, y, w - x, h - y);
      g.fillStyle = edge < 13 ? '#d4c6a691' : rand() < 0.52 ? '#0000004b' : '#dec89d34';
      g.fillRect(x, y, rand() ** 3 * 16, rand() * 3);
    }
    grain(g, w, h, rand, 37);
  });
}

function gripMap() {
  const rng = mulberry32(8);
  return canvasMap(256, 768, (g, w, h) => {
    g.fillStyle = '#bf7136';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1300; i++) {
      g.strokeStyle = rng() > 0.5 ? '#38190133' : '#ffb96848';
      const x = rng() * w,
        y = rng() * h;
      g.lineWidth = rng() * 2.5;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + 2 + rng() * 4, y + 111, x, y + 20 + rng() * 280);
      g.stroke();
    }
    grain(g, w, h, rng, 19);
  });
}

function chamfered(width, height, length, b = 0.01) {
  const w = width / 2,
    h = height / 2;
  const path = new T.Shape();
  path.moveTo(-w + b, h);
  for (const [x, y] of [
    [w - b, h],
    [w, h - b],
    [w, -h + b],
    [w - b, -h],
    [-w + b, -h],
    [-w, -h + b],
    [-w, h - b],
  ])
    path.lineTo(x, y);
  path.closePath();
  const geometry = new T.ExtrudeGeometry(path, {
    depth: length,
    bevelSegments: 1,
    bevelSize: b * 0.42,
    bevelThickness: b * 0.55,
  });
  geometry.translate(0, 0, -length * 0.5);
  const a = geometry.attributes;
  for (let i = 0; i < a.position.count; i++) {
    const x = a.position.getX(i) / width,
      y = a.position.getY(i) / height,
      z = a.position.getZ(i) / length;
    const top = Math.abs(a.normal.getY(i)) > 0.65;
    a.uv.setXY(i, 0.5 + (top ? x : z), 0.5 + (top ? -z : y));
  }
  return geometry;
}

const keys = [
  // phase, head in view space, handle direction, wrist roll
  [0, 0.458, -0.079, -0.78, 0.68, 0.38, -0.625, -0.16],
  [0.14, 0.57, 0.153, -0.62, 0.68, 0.68, -0.32, -0.41],
  [0.24, 0.33, 0.238, -0.74, 0.4, 0.75, -0.53, -0.44],
  [0.36, 0.004, -0.026, -1.03, -0.35, 0.45, -0.82, 0.05],
  [0.43, -0.048, -0.124, -0.96, -0.4, 0.24, -0.87, 0.12],
  [0.56, 0.014, -0.078, -0.86, -0.24, 0.36, -0.9, 0.18],
  [0.81, 0.385, -0.17, -0.72, 0.62, 0.27, -0.72, -0.09],
  [1, 0.458, -0.079, -0.78, 0.68, 0.38, -0.625, -0.16],
];
export const SWING = 0.76,
  CONTACT = 0.36;
const xAxis = new T.Vector3(1, 0, 0);
const vec = (...a) => new T.Vector3(...a);
const material = (color, roughness = 0.7, metalness = 0.1, map = null) =>
  new T.MeshStandardMaterial({ color, roughness, metalness, map });

export class Hammer {
  constructor() {
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(57, 1, 0.015, 5);
    this.root = new T.Group();
    this.scene.add(this.root);
    this.scene.add(new T.HemisphereLight(0xfff6e5, 0xa9bad2, 1.58));
    const key = new T.DirectionalLight(0xffe6c6, 3.8);
    key.position.set(-2, 3, 1);
    const rim = new T.DirectionalLight(0xbdd9ff, 2);
    rim.position.set(1, 1, -1);
    this.scene.add(key, rim);
    const black = material(0x171d24),
      steel = material(0x81868b, 0.42, 0.7),
      dark = material(0x3c4041, 0.49, 0.59);
    const gold = material(0xffb121, 0.45, 0.34),
      leather = material(0x8e4d27),
      sand = material(0xb36a38);
    const rubber = material(0x2d3031),
      cloth = material(0x3e4945),
      seam = material(0x625448);
    const add = (parent, geo, mat, x = 0, y = 0, z = 0) => {
      const m = new T.Mesh(geo, mat);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    };
    const tube = (parent, x, r, length, mat) => {
      const m = add(parent, new T.CylinderGeometry(r * 0.98, r, length, 12), mat, x);
      m.rotation.z = -Math.PI * 0.5;
      return m;
    };
    // Two forged striking faces and a socket seated on a varnished shaft.
    add(this.root, chamfered(0.157, 0.153, 0.34, 0.018), material(0xffffff, 0.5, 0.38, steelMap()));
    for (const s of [-1, 1]) {
      add(this.root, chamfered(0.159, 0.153, 0.021, 0.018), dark, 0, 0, s * 0.153);
      add(this.root, chamfered(0.15, 0.146, 0.012, 0.018), steel, 0, 0, s * 0.17);
      add(this.root, chamfered(0.14, 0.136, 0.004, 0.013), dark, 0, 0, s * 0.177);
      add(this.root, chamfered(0.161, 0.155, 0.003, 0.018), steel, 0, 0, s * 0.135);
    }
    tube(this.root, -0.54, 0.026, 1.04, material(0xffffff, 0.58, 0.02, gripMap()));
    tube(this.root, -0.123, 0.042, 0.098, black);
    tube(this.root, -0.153, 0.043, 0.012, gold);
    tube(this.root, -0.183, 0.034, 0.022, dark);
    tube(this.root, -0.207, 0.029, 0.01, black);
    tube(this.root, 0.083, 0.045, 0.009, dark);
    tube(this.root, 0.088, 0.033, 0.011, gold);
    tube(this.root, -0.943, 0.031, 0.24, black);
    for (let i = 0; i < 9; i++) tube(this.root, -0.845 - 0.025 * i, 0.0318, 0.009, rubber);
    this.hands = [];
    const cube = (parent, w, h, d, m, x, y, z) => add(parent, chamfered(w, h, d, Math.min(w, h, d) * 0.15), m, x, y, z);
    for (const side of [1, -1]) {
      const glove = new T.Group();
      this.root.add(glove);
      const hand = new T.Group();
      hand.rotation.x = side < 0 ? 0.46 : -0.19;
      glove.add(hand);
      cube(hand, 0.122, 0.107, 0.068, leather, 0, -0.013, -0.038);
      cube(hand, 0.098, 0.064, 0.03, black, 0, -0.027, -0.079);
      // Four articulated finger pads and the opposing thumb.
      for (let j = 0; j < 4; j++) {
        const x = (j - 1.5) * 0.029;
        const y = 0.039 - Math.abs(j - 1.4) * 0.003;
        const joint = cube(hand, 0.028, 0.046, 0.078, j === 3 ? sand : rubber, x, y, -0.002);
        joint.rotation.x = -0.13;
        const mid = cube(hand, 0.027, 0.063, 0.036, rubber, x, 0.01, 0.042);
        mid.rotation.x = -0.18;
        cube(hand, 0.025, 0.03, 0.044, black, x, -0.021, 0.031).rotation.x = 0.19;
        cube(hand, 0.024, 0.009, 0.049, seam, x, y + 0.022, -0.007);
        cube(hand, 0.024, 0.006, 0.029, black, x, y + 0.028, -0.004);
        cube(hand, 0.023, 0.012, 0.008, seam, x, 0.019, 0.059);
      }
      cube(hand, 0.043, 0.1, 0.049, sand, 0.063 * side, -0.02, 0.019).rotation.z = -0.42 * side;
      cube(hand, 0.038, 0.044, 0.058, leather, 0.073 * side, 0.019, 0.003).rotation.x = 0.55;
      const sleeve = new T.Group();
      this.scene.add(sleeve);
      const ring = (y, a, b, length, mat) => add(sleeve, new T.CylinderGeometry(a, b, length, 10), mat, 0, y, 0);
      ring(-0.072, 0.066, 0.071, 0.085, leather);
      ring(-0.115, 0.078, 0.079, 0.053, rubber);
      ring(-0.132, 0.081, 0.082, 0.017, gold);
      ring(-0.149, 0.082, 0.083, 0.016, black);
      ring(-0.36, 0.083, 0.12, 0.43, cloth);
      for (let j = 0; j < 5; j++)
        ring(-0.175 - 0.043 * j, 0.089 + j * 0.005, 0.093 + j * 0.005, 0.03, j % 2 ? cloth : rubber);
      this.hands.push({ glove, sleeve, side });
    }
  }

  update(phase, aspect, time, bob) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    let i = 1;
    while (i < keys.length - 1 && phase > keys[i][0]) i++;
    const a = keys[i - 1],
      b = keys[i],
      f = (phase - a[0]) / (b[0] - a[0]);
    const ease = f * f * (3 - 2 * f);
    const at = k => a[k] + (b[k] - a[k]) * ease;
    const s = aspect < 1 ? aspect / 1.64 : Math.min(1, 0.61 + (aspect - 1) * 0.507);
    this.root.scale.setScalar(Math.max(0.36, s));
    this.root.position.set(
      at(1) * s * (0.68 + 0.32 * s) + Math.sin(time * 1.6) * 0.003,
      at(2) - 0.08 * (1 - s) + Math.sin(time * 2.7) * 0.004 + bob,
      at(3)
    );
    this.root.quaternion.setFromUnitVectors(xAxis, vec(at(4), at(5), at(6)).normalize());
    this.root.rotateX(at(7));
    this.root.updateMatrixWorld(true);
    for (const { glove, sleeve, side } of this.hands) {
      glove.position.x = side > 0 ? -0.44 - Math.sin(Math.PI * phase) * 0.127 : -0.88;
      sleeve.position.copy(this.root.localToWorld(glove.position.clone()));
      const end = vec(side > 0 ? -0.34 : 0.41, -0.49, -0.095);
      end.x *= s;
      sleeve.quaternion.setFromUnitVectors(vec(0, -1, 0), end.sub(sleeve.position).normalize());
      sleeve.scale.copy(this.root.scale);
    }
  }
}
