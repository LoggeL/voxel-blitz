/**
 * The four relics as things: one builder per id, used in the hands, on other soldiers' shoulders, in the field and in
 * flight. Everything is unit-kit geometry (bone ceramic, gunmetal, brass, amber) in the unit shader, so it looks like
 * what it was torn from.
 *
 * buildRelic(id, forge) -> { root, lamps, set(k), dispose, ...moving parts }
 *   root   THREE.Group in the relic's own space:
 *            clapper  haft along +Y, the right fist at the origin, head at y 0.8
 *            organ    pipes along -Z over the shoulder, the trigger grip at the origin
 *            saw      disc in XY (facing +Z, toward whoever holds it), hub at the origin; `rotor` turns
 *            censer   pot at the origin, chain up along +Y to the ring at y `reach`
 *   lamps  the glowing mesh; set(k, i) its brightness, for lamp i alone where there are several (organ)
 */
import * as THREE from '../../../vendor/three.module.js';
import { createUnitMaterial, geo, merge } from '../../units/kit.js';

const TAU = Math.PI * 2;

/** Light in dusty air: brightest where one looks through the middle of the tube, gone at its sides and toward the top. */
const VERTEX = `varying vec3 vNormalV; varying vec3 vView; varying float vUp;
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vNormalV = normalize(normalMatrix * normal); vView = -mv.xyz; vUp = uv.y; gl_Position = projectionMatrix * mv; }`;
const FRAGMENT = `uniform vec3 uColor; uniform float uOpacity; uniform float uPower; varying vec3 vNormalV; varying vec3 vView; varying float vUp;
void main() {
  float through = abs(dot(normalize(vNormalV), normalize(vView)));
  gl_FragColor = vec4(uColor, uOpacity * pow(through, 2.4) * pow(max(0.0, 1.0 - vUp), uPower) * smoothstep(0.0, 0.012, vUp));
}`;
/** Additive, for open tubes (uv.y up): the shafts over lying relics and the wave of the toll. */
export const lightMaterial = (color, power) => new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending, uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: 0 }, uPower: { value: power } } });

export class Forge {
  constructor() {
    const { material, uniforms } = createUnitMaterial();
    this.material = material;
    this.uniforms = uniforms;
    this.cache = new Map();
  }

  /** Per-vertex stand-in for the units' per-instance channel: x flash, y glow, z dissolve, w scorch. */
  _finish(list) {
    const geometry = merge(list), n = geometry.getAttribute('position').count, fx = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { fx[i * 4 + 1] = 1; fx[i * 4 + 3] = 0.12; }
    geometry.setAttribute('instanceFx', new THREE.BufferAttribute(fx, 4));
    return geometry;
  }

  /** Geometry that never changes is built once per match. */
  solid(key, build) {
    let geometry = this.cache.get(key);
    if (!geometry) this.cache.set(key, geometry = this._finish(build()));
    return this._mesh(geometry);
  }

  /** Glowing parts have their own copy: `groups` is a list of geometry lists, one per lamp. */
  lamps(groups) {
    const ranges = [];
    let start = 0;
    for (const list of groups) {
      const n = list.reduce((sum, g) => sum + g.getAttribute('position').count, 0);
      ranges.push([start, n]);
      start += n;
    }
    const mesh = this._mesh(this._finish(groups.flat()));
    const fx = mesh.geometry.getAttribute('instanceFx'), now = ranges.map(() => 1);
    mesh.userData.own = true;
    mesh.userData.set = (k, only = -1) => {
      for (let r = 0; r < ranges.length; r++) {
        if ((only >= 0 && r !== only) || Math.abs(now[r] - k) < 0.02) continue;
        now[r] = k;
        for (let i = ranges[r][0], end = i + ranges[r][1]; i < end; i++) { fx.array[i * 4 + 1] = k; fx.array[i * 4 + 3] = k < 0.2 ? 0.75 : 0; }
        fx.needsUpdate = true;
      }
    };
    return mesh;
  }

  _mesh(geometry) {
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.userData.noShadow = true;
    return mesh;
  }

  /** A chain of `n` links: point(i, x, y, z, tangent) per link, then commit(). */
  chain(n, size = 1) {
    const template = this.solid('link', () => [geo.torus(0.021, 0.0062, { mat: 'steel', axis: 'z', seg: 12, tubeSeg: 5, scale: [0.72, 1.18, 1] })]);
    const mesh = new THREE.InstancedMesh(template.geometry, this.material, n);
    mesh.frustumCulled = false;
    mesh.userData.noShadow = true;
    const at = new THREE.Vector3(), dir = new THREE.Vector3(), q = new THREE.Quaternion(), twist = new THREE.Quaternion(), scale = new THREE.Vector3(size, size, size), m = new THREE.Matrix4();
    const UP = new THREE.Vector3(0, 1, 0);
    mesh.userData.link = (i, x, y, z, dx, dy, dz, stretch = 1) => {
      dir.set(dx, dy, dz).normalize();
      q.setFromUnitVectors(UP, dir).multiply(twist.setFromAxisAngle(UP, i & 1 ? Math.PI / 2 : 0));
      scale.set(size, size * stretch, size);
      mesh.setMatrixAt(i, m.compose(at.set(x, y, z), q, scale));
    };
    mesh.userData.commit = () => { mesh.instanceMatrix.needsUpdate = true; };
    return mesh;
  }

  update(seconds) { this.uniforms.unitTime.value = seconds % 3600; }

  dispose() {
    for (const geometry of this.cache.values()) geometry.dispose();
    this.cache.clear();
    this.material.dispose();
  }
}

/** Plates around a turned body: `n` of them with gaps, `r` a little outside of it. */
function shell(n, r, y, from, span, o = {}) {
  const out = [], gap = o.gap ?? 0.2;
  for (let i = 0; i < n; i++) {
    out.push(geo.sphere(r, { mat: i % 3 === 1 ? 'shade' : 'ceramic', seg: [7, 6], phi: [i / n * TAU + gap / 2, TAU / n - gap], theta: [from, span],
      scale: [1, o.tall ?? 1, 1], at: [0, y, 0] }));
  }
  return out;
}

function clapper(forge) {
  const root = new THREE.Group();
  root.add(forge.solid('clapper', () => {
    const list = [
      geo.tube([0, -0.36, 0], [0, 0.64, 0], 0.0205, { r2: 0.029, mat: 'steel', seg: 12 }),
      // The ball: cast, with a flight below it, as clappers have.
      geo.lathe([[0.029, 0.54], [0.05, 0.575], [0.062, 0.606], [0.112, 0.652], [0.156, 0.71], [0.174, 0.77], [0.176, 0.82], [0.16, 0.882], [0.12, 0.94], [0.066, 0.978],
        [0.054, 1.0], [0.064, 1.026], [0.052, 1.06], [0.0, 1.076]], { mat: 'steel', seg: 26 }),
      geo.torus(0.194, 0.0185, { at: [0, 0.8, 0], mat: 'brass', seg: 32, tubeSeg: 8 }),
      geo.torus(0.058, 0.012, { at: [0, 0.6, 0], mat: 'brass', seg: 20 }), geo.torus(0.06, 0.01, { at: [0, 1.0, 0], mat: 'brass', seg: 20 }),
      geo.lathe([[0.02, 0.2], [0.034, 0.215], [0.034, 0.245], [0.024, 0.262]], { mat: 'brass', seg: 16 }),
      geo.lathe([[0.02, -0.3], [0.031, -0.292], [0.033, -0.262], [0.021, -0.25]], { mat: 'brass', seg: 16 }),
      // The eye it hung from, torn open on one side.
      geo.torus(0.043, 0.0135, { at: [0, -0.408, 0], axis: 'z', mat: 'steel', seg: 18, tubeSeg: 7, arc: 5.1, rot: [0, 0, 0.6] }),
      ...shell(6, 0.2, 0.8, 0.84, 0.6, { gap: 0.3 }), ...shell(6, 0.2, 0.8, 1.7, 0.6, { gap: 0.3 }),
    ];
    // Cloth around the haft where the hands go, a turn of it over the next.
    for (let i = 0; i < 13; i++) list.push(geo.torus(0.0245 + (i % 2) * 0.0012, 0.0078, { at: [0, -0.215 + i * 0.0232, 0], mat: 'cloth', seg: 14, tubeSeg: 5, rot: [0.16, i, 0], tint: 0.85 + (i * 7 % 5) * 0.08 }));
    for (let i = 0; i < 4; i++) list.push(geo.box(0.012, 0.3, 0.012, { at: [Math.cos(i * TAU / 4) * 0.035, 0.42, Math.sin(i * TAU / 4) * 0.035], mat: 'brass', rot: [0, -i * TAU / 4, 0] }));
    return list;
  }));
  const lamps = forge.lamps([[geo.sphere(0.191, { mat: 'core', seg: [30, 12], theta: [0.8, 1.54], at: [0, 0.8, 0] })]]);
  const tail = forge.chain(5, 1.25);
  root.add(lamps, tail);
  return { root, lamps, tail, tailAt: -0.455, set: lamps.userData.set };
}

/** Length and place of the six pipes, lowest note first. */
export const PIPES = Object.freeze([0.94, 0.86, 0.76, 0.67, 0.58, 0.5].map((length, i) => Object.freeze({ length, r: 0.041 - i * 0.0022, x: (i - 2.5) * 0.079, y: 0.115 + Math.sin((i + 0.5) / 6 * Math.PI) * 0.03 })));

function organ(forge) {
  const root = new THREE.Group(), back = 0.26;
  root.add(forge.solid('organ', () => {
    const list = [
      // Wind chest under the pipes, bone over steel.
      geo.box(0.49, 0.085, 0.27, { at: [0, 0.055, 0.12], mat: 'ceramic', bevel: 0.026, seg: 2 }),
      geo.box(0.5, 0.03, 0.2, { at: [0, 0.018, 0.12], mat: 'steel', bevel: 0.01 }),
      geo.box(0.44, 0.07, 0.03, { at: [0, 0.06, -0.022], mat: 'brass', bevel: 0.01 }),
      geo.box(0.2, 0.045, 0.24, { at: [-0.02, -0.018, 0.15], mat: 'cloth', bevel: 0.02, seg: 2 }),
      // Trigger grip and the handle in front.
      geo.limb([0, 0.0, 0.0], [0, -0.115, 0.03], 0.019, { mat: 'dark' }),
      geo.torus(0.03, 0.005, { at: [0, -0.035, -0.035], axis: 'x', mat: 'brass', seg: 16 }),
      geo.tube([-0.1, 0.05, -0.26], [-0.1, -0.035, -0.27], 0.013, { mat: 'steel' }),
      geo.limb([-0.145, -0.045, -0.27], [-0.045, -0.045, -0.27], 0.0185, { mat: 'dark' }),
      geo.box(0.47, 0.018, 0.034, { at: [0, 0.078, -0.26], mat: 'steel', bevel: 0.006 }),
    ];
    for (const [i, p] of PIPES.entries()) {
      const z1 = back - p.length, mid = (back + z1) / 2, metal = i % 2 ? 'shade' : 'brass';
      list.push(geo.cyl(p.r, p.length, { axis: 'z', at: [p.x, p.y, mid], open: true, seg: 18, mat: metal, tint: 0.92 + i * 0.03 }));
      list.push(geo.cyl(p.r * 0.86, p.length - 0.02, { axis: 'z', at: [p.x, p.y, mid], open: true, seg: 14, mat: 'dark', scale: [-1, 1, 1] }));
      list.push(geo.torus(p.r, 0.0065, { axis: 'z', at: [p.x, p.y, z1], mat: 'brass', seg: 20 }));
      for (const z of [0.1, -0.2]) if (z > z1 + 0.05) list.push(geo.torus(p.r + 0.002, 0.0048, { axis: 'z', at: [p.x, p.y, z], mat: 'steel', seg: 18 }));
      // The mouth of the pipe: a dark cut under a raised lip.
      list.push(geo.box(p.r * 1.2, 0.006, 0.026, { at: [p.x, p.y + p.r * 0.97, 0.005], mat: 'dark', bevel: 0.002 }));
      list.push(geo.arch(p.r * 1.3, 0.06, 0.008, { at: [p.x, p.y + p.r + 0.003, 0.03], rot: [Math.PI / 2, 0, 0], mat: metal, point: 0.8 }));
      list.push(geo.sphere(p.r * 0.98, { at: [p.x, p.y, back], mat: metal, seg: [12, 6], scale: [1, 1, 0.55] }));
    }
    return list;
  }));
  // A lamp per pipe: a ring in the muzzle, the fire behind it and the light in its mouth.
  const lamps = forge.lamps(PIPES.map(p => [
    geo.cyl(p.r * 0.84, 0.006, { axis: 'z', at: [p.x, p.y, back - p.length + 0.05], mat: 'core', seg: 14 }),
    geo.torus(p.r * 0.8, 0.006, { axis: 'z', at: [p.x, p.y, back - p.length + 0.014], mat: 'amber', seg: 16 }),
    geo.slit(p.r * 1.1, 0.005, { d: 0.02, at: [p.x, p.y + p.r + 0.0015, 0.004] }),
  ]));
  const bellows = forge.solid('bellows', () => Array.from({ length: 5 }, (_, i) => geo.box(0.36 - (i % 2) * 0.05, 0.018, 0.17 - (i % 2) * 0.03, { at: [0.0, 0.012 + i * 0.0165, 0], mat: i % 2 ? 'dark' : 'cloth', bevel: 0.006 })));
  bellows.position.set(0.02, 0.095, 0.14);
  root.add(lamps, bellows);
  return { root, lamps, bellows, set: lamps.userData.set, muzzle: i => [PIPES[i].x, PIPES[i].y, back - PIPES[i].length] };
}

function sawBlade(outer, inner, teeth) {
  const shape = new THREE.Shape(), step = TAU / teeth, at = (a, r) => [Math.cos(a) * r, Math.sin(a) * r];
  shape.moveTo(...at(0, outer * 0.88));
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    // A hooked tooth: long back, undercut face.
    shape.quadraticCurveTo(...at(a + step * 0.42, outer * 0.9), ...at(a + step * 0.74, outer));
    shape.lineTo(...at(a + step * 0.79, outer * 0.985));
    shape.quadraticCurveTo(...at(a + step * 0.7, outer * 0.88), ...at(a + step, outer * 0.88));
  }
  const hole = new THREE.Path();
  hole.absarc(0, 0, inner, 0, TAU, true);
  shape.holes.push(hole);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.007, bevelSize: 0.007, bevelSegments: 1, curveSegments: 4 });
  geometry.translate(0, 0, -0.006);
  return geometry;
}

function saw(forge) {
  const root = new THREE.Group(), rotor = new THREE.Group();
  rotor.add(forge.solid('sawRotor', () => {
    const blade = sawBlade(0.5, 0.31, 22);
    blade.userData.mat = 'steel';
    const list = [blade];
    // Bone segments riveted over the blade, a brass band inside, bent spokes to the hub.
    for (const side of [-1, 1]) for (let i = 0; i < 8; i++) {
      const seg = new THREE.Shape(), a0 = i / 8 * TAU + 0.05, a1 = (i + 1) / 8 * TAU - 0.05;
      seg.absarc(0, 0, 0.418, a0, a1, false);
      seg.absarc(0, 0, 0.345, a1, a0, true);
      const plate = new THREE.ExtrudeGeometry(seg, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1, curveSegments: 5 });
      plate.translate(0, 0, side > 0 ? 0.013 : -0.021);
      plate.userData.mat = i % 2 ? 'ceramic' : 'shade';
      list.push(plate);
    }
    list.push(geo.torus(0.315, 0.017, { axis: 'z', mat: 'brass', seg: 44, tubeSeg: 7 }));
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * TAU, b = a + 0.5;
      list.push(geo.limb([Math.cos(a) * 0.08, Math.sin(a) * 0.08, 0], [Math.cos(b) * 0.2, Math.sin(b) * 0.2, 0], 0.013, { mat: 'steel' }));
      list.push(geo.limb([Math.cos(b) * 0.2, Math.sin(b) * 0.2, 0], [Math.cos(b + 0.22) * 0.31, Math.sin(b + 0.22) * 0.31, 0], 0.013, { mat: 'steel', r2: 0.017 }));
    }
    return list;
  }));
  const lamps = forge.lamps([[1, -1].flatMap(side => [geo.torus(0.433, 0.0062, { axis: 'z', at: [0, 0, side * 0.012], mat: 'core', seg: 56, tubeSeg: 5 }),
    geo.torus(0.333, 0.0042, { axis: 'z', at: [0, 0, side * 0.015], mat: 'amber', seg: 40, tubeSeg: 4 })])]);
  rotor.add(lamps);
  const hold = forge.solid('sawHold', () => [
    geo.lathe([[0, -0.034], [0.05, -0.034], [0.074, -0.02], [0.08, 0], [0.074, 0.022], [0.045, 0.04], [0, 0.043]], { mat: 'ceramic', seg: 22, rot: [Math.PI / 2, 0, 0] }),
    geo.torus(0.079, 0.009, { axis: 'z', mat: 'brass', seg: 24 }),
    geo.limb([-0.115, 0, 0.082], [0.115, 0, 0.082], 0.0165, { mat: 'dark' }),
    geo.tube([-0.115, 0, 0.082], [-0.05, 0, 0.02], 0.012, { mat: 'steel' }), geo.tube([0.115, 0, 0.082], [0.05, 0, 0.02], 0.012, { mat: 'steel' }),
    ...[-1, 0, 1].map(i => geo.torus(0.019, 0.006, { axis: 'x', at: [i * 0.036, 0, 0.082], mat: 'cloth', seg: 12, tubeSeg: 5 })),
  ]);
  root.add(rotor, hold);
  return { root, rotor, lamps, hold, set: lamps.userData.set };
}

function censer(forge) {
  const root = new THREE.Group(), pot = new THREE.Group();
  pot.add(forge.solid('pot', () => {
    const list = [
      geo.lathe([[0, -0.17], [0.03, -0.165], [0.05, -0.145], [0.045, -0.125], [0.078, -0.105], [0.118, -0.06], [0.126, -0.03], [0.118, -0.022], [0.0, -0.022]], { mat: 'brass', seg: 26 }),
      geo.lathe([[0.124, 0.05], [0.13, 0.06], [0.124, 0.075], [0.1, 0.115], [0.062, 0.155], [0.05, 0.17], [0.054, 0.186], [0.03, 0.215], [0, 0.225]], { mat: 'ceramic', seg: 26 }),
      geo.torus(0.127, 0.011, { at: [0, -0.026, 0], mat: 'brass', seg: 30 }), geo.torus(0.127, 0.011, { at: [0, 0.056, 0], mat: 'brass', seg: 30 }),
      geo.torus(0.056, 0.008, { at: [0, 0.178, 0], mat: 'brass', seg: 20 }),
      geo.torus(0.02, 0.0055, { at: [0, 0.243, 0], axis: 'z', mat: 'steel', seg: 14 }),
      geo.cone(0.018, 0.05, { at: [0, -0.19, 0], rot: [Math.PI, 0, 0], mat: 'steel' }),
    ];
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * TAU, c = Math.cos(a), s = Math.sin(a);
      list.push(geo.limb([c * 0.127, -0.024, s * 0.127], [c * 0.127, 0.054, s * 0.127], 0.0072, { mat: 'steel', seg: 6 }));
      list.push(geo.limb([c * 0.121, 0.08, s * 0.121], [c * 0.055, 0.165, s * 0.055], 0.006, { mat: 'brass', seg: 6 }));
    }
    for (let i = 0; i < 3; i++) { const a = i / 3 * TAU + 0.3; list.push(geo.tube([Math.cos(a) * 0.13, 0.06, Math.sin(a) * 0.13], [0, 0.243, 0], 0.004, { mat: 'steel', seg: 5 })); }
    return list;
  }));
  const lamps = forge.lamps([[geo.lathe([[0.03, -0.024], [0.106, -0.018], [0.113, 0.015], [0.106, 0.05], [0.03, 0.056]], { mat: 'core', seg: 20 })]]);
  pot.add(lamps);
  const chain = forge.chain(12, 1.1);
  const ring = forge.solid('potRing', () => [geo.torus(0.045, 0.0085, { axis: 'z', mat: 'brass', seg: 22, tubeSeg: 7 }), geo.limb([-0.05, 0.0, 0], [0.05, 0.0, 0], 0.013, { mat: 'cloth' })]);
  root.add(pot, chain, ring);
  return { root, pot, lamps, chain, ring, reach: 0.62, set: lamps.userData.set };
}

const BUILD = { clapper, organ, saw, censer };

export function buildRelic(id, forge) {
  const relic = BUILD[id](forge);
  relic.id = id;
  relic.dispose = () => {
    relic.root.parent?.remove(relic.root);
    relic.root.traverse(node => { if (node.userData.own) node.geometry.dispose(); node.isInstancedMesh && node.dispose(); });
  };
  return relic;
}

/** Hang a chain mesh from a to b with a little sag. */
export function hangChain(chain, ax, ay, az, bx, by, bz, sag = 0) {
  const n = chain.count, link = chain.userData.link, length = Math.hypot(bx - ax, by - ay, bz - az);
  const stretch = Math.max(0.2, length / (n * 0.0405 * 1.1));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, s = -sag * 4 * t * (1 - t), ds = -sag * 4 * (1 - 2 * t);
    link(i, ax + (bx - ax) * t, ay + (by - ay) * t + s, az + (bz - az) * t, bx - ax, by - ay + ds, bz - az, stretch);
  }
  chain.userData.commit();
}
