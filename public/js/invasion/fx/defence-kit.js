// Painted primitives of the defences (defences.js) and their field modules (defence-mods.js).
import * as THREE from '../../vendor/three.module.js';
import { geo } from '../units/kit.js';

// [albedo, roughness, metalness, glow]
export const P = {
  olive: [0x596040, 0.72, 0.12, 0],
  oliveDark: [0x3b412b, 0.76, 0.14, 0],
  steel: [0x50565d, 0.4, 0.62, 0],
  gun: [0x22262a, 0.48, 0.68, 0],
  concrete: [0x8b8980, 0.92, 0, 0],
  concreteDark: [0x67665f, 0.94, 0, 0],
  bag: [0x9a8a62, 0.97, 0, 0],
  bagDark: [0x7f7250, 0.97, 0, 0],
  yellow: [0xd39b17, 0.6, 0.1, 0],
  brass: [0xa9873f, 0.36, 0.72, 0],
  lens: [0x49d8ff, 0.2, 0, 1.6],
  cross: [0x6dff9a, 0.4, 0, 1.3],
  copper: [0xc0713a, 0.32, 0.82, 0],
  ceramic: [0xe9e4d6, 0.3, 0.05, 0],
  volt: [0x7fe9ff, 0.2, 0, 2.6],
  tank: [0xa8271b, 0.42, 0.4, 0],
  pilot: [0xff8a2a, 0.3, 0, 2.6],
  gel: [0xb8d23a, 0.35, 0.05, 0.9],
  hot: [0xff5a24, 0.25, 0, 2.4],
};

export function paint(g, spec) {
  const [hex, rough, metal, glow] = spec;
  const c = new THREE.Color(hex), n = g.getAttribute('position').count;
  const color = g.getAttribute('color'), surf = g.getAttribute('surf');
  for (let i = 0; i < n; i++) {
    const k = 0.95 + ((i * 7919) % 101) / 1010;
    color.setXYZ(i, c.r * k, c.g * k, c.b * k);
    surf.setXYZW(i, rough, metal, glow, 0);
  }
  return g;
}
export const box = (spec, w, h, d, o = {}) => paint(geo.box(w, h, d, o), spec);
export const cyl = (spec, r, h, o = {}) => paint(geo.cyl(r, h, o), spec);
export const tube = (spec, a, b, r, o = {}) => paint(geo.tube(a, b, r, o), spec);
export const capsule = (spec, r, len, o = {}) => paint(geo.capsule(r, len, o), spec);
export const torus = (spec, R, r, o = {}) => paint(geo.torus(R, r, o), spec);
