/** Models of FREIGHT 404 (freight.js): engine, three kinds of cars, a yard of track, a trestle, a tunnel mouth and its sign. */
import * as THREE from '../../vendor/three.module.js';
import { geo, merge, tone } from './forge.js';

const OLIVE = 0x4f5a38, DARK = 0x23272a, STEEL = 0x4a4f55, RUST = 0x63392a, YELLOW = 0xd9a21d, BLACK = 0x15171a, BRASS = 0xa8803e, TIMBER = 0x4b3625;
const olive = g => tone(g, OLIVE, 0.62, 0.28), dark = g => tone(g, DARK, 0.6, 0.45), steel = g => tone(g, STEEL, 0.42, 0.6);
const rust = g => tone(g, RUST, 0.78, 0.22), yellow = g => tone(g, YELLOW, 0.55, 0.15), black = g => tone(g, BLACK, 0.7, 0.2);
const brass = g => tone(g, BRASS, 0.32, 0.7), lamp = (g, hex = 0xffd9a0, glow = 4) => tone(g, hex, 0.3, 0, glow);

function bogie(z, parts) {
  parts.push(dark(geo.box(1.9, 0.42, 2.5, { at: [0, 0.72, z], bevel: 0.1 })));
  for (const dz of [-0.78, 0.78]) {
    parts.push(steel(geo.cyl(0.09, 2.3, { axis: 'x', at: [0, 0.52, z + dz], seg: 8 })));
    for (const x of [-1.02, 1.02]) parts.push(steel(geo.cyl(0.52, 0.16, { axis: 'x', at: [x, 0.52, z + dz], seg: 20, bevel: 0.05 })), dark(geo.cyl(0.2, 0.24, { axis: 'x', at: [x * 1.04, 0.52, z + dz], seg: 10 })));
  }
}
function buffers(z, parts) {
  const s = Math.sign(z);
  for (const x of [-0.85, 0.85]) parts.push(steel(geo.cyl(0.1, 0.5, { axis: 'z', at: [x, 1.15, z + s * 0.15], seg: 8 })), dark(geo.cyl(0.27, 0.09, { axis: 'z', at: [x, 1.15, z + s * 0.42], seg: 16, bevel: 0.03 })));
}
const rivets = (parts, x, y, z0, z1, n, make) => { for (let i = 0; i < n; i++) parts.push(make(geo.sphere(0.055, { seg: [6, 4], at: [x, y, z0 + (z1 - z0) * i / (n - 1)] }))); };

/** The engine: a boiler in armour plate behind a plough, about 9.4 m, front at -Z. */
export function engineGeometry() {
  const parts = [];
  bogie(-2.4, parts); bogie(0.6, parts); bogie(3.2, parts);
  parts.push(dark(geo.box(2.7, 0.5, 9.2, { at: [0, 1.15, 0], bevel: 0.12 })));
  // Boiler with bands, smokebox door and the one big lamp.
  parts.push(olive(geo.cyl(1.28, 5.4, { axis: 'z', at: [0, 2.62, -1.5], seg: 28, bevel: 0.16 })));
  for (const z of [-3.6, -2.2, -0.8, 0.6]) parts.push(brass(geo.torus(1.29, 0.055, { axis: 'z', at: [0, 2.62, z], seg: 30, tubeSeg: 5 })));
  parts.push(dark(geo.cyl(1.36, 0.5, { axis: 'z', at: [0, 2.62, -4.15], seg: 28, bevel: 0.12 })), steel(geo.sphere(1.05, { at: [0, 2.62, -4.3], scale: [1, 1, 0.34], seg: [24, 12] })));
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; parts.push(steel(geo.sphere(0.07, { seg: [6, 4], at: [Math.cos(a) * 1.18, 2.62 + Math.sin(a) * 1.18, -4.42] }))); }
  parts.push(dark(geo.cyl(0.56, 0.42, { axis: 'z', at: [0, 3.0, -4.7], seg: 22, bevel: 0.06 })), brass(geo.torus(0.54, 0.07, { axis: 'z', at: [0, 3.0, -4.92], seg: 22 })), lamp(geo.sphere(0.47, { at: [0, 3.0, -4.84], scale: [1, 1, 0.35] }), 0xffe2b0, 7));
  for (const x of [-1.02, 1.02]) parts.push(dark(geo.cyl(0.27, 0.3, { axis: 'z', at: [x, 1.62, -4.75], seg: 14, bevel: 0.05 })), lamp(geo.sphere(0.21, { at: [x, 1.62, -4.9], scale: [1, 1, 0.4] }), 0xffc878, 6));
  // Plough: two swept plates with hazard bars.
  for (const s of [-1, 1]) {
    parts.push(steel(geo.plate(2.1, 1.5, 0.16, { at: [s * 0.86, 0.86, -5.15], rot: [-0.18, s * -0.72, 0], bend: 0.35 })));
    for (let i = 0; i < 4; i++) parts.push((i % 2 ? black : yellow)(geo.box(0.42, 1.18, 0.07, { at: [s * (0.3 + i * 0.36), 0.88 + 0.02 * i, -5.56 + i * 0.29], rot: [-0.18, s * -0.72, s * 0.5], bevel: 0.02 })));
    parts.push(steel(geo.tube([s * 0.4, 1.3, -4.4], [s * 0.6, 0.9, -5.2], 0.09)));
    // Side armour hung over the wheels.
    parts.push(olive(geo.box(0.14, 1.15, 8.2, { at: [s * 1.55, 1.18, 0.35], rot: [0, 0, s * 0.08], bevel: 0.05 })));
    rivets(parts, s * 1.67, 1.62, -3.6, 4.2, 14, steel);
    parts.push(yellow(geo.box(0.05, 0.13, 8.2, { at: [s * 1.62, 0.7, 0.35], bevel: 0.02 })));
    parts.push(steel(geo.tube([s * 1.32, 3.25, -3.8], [s * 1.4, 3.3, 1.2], 0.045, { seg: 6 })));
    // Pipes along the boiler.
    parts.push(brass(geo.tube([s * 1.2, 2.05, -3.9], [s * 1.2, 2.05, 1.0], 0.08, { seg: 8 })));
  }
  parts.push(dark(geo.cyl(0.36, 1.0, { r2: 0.5, at: [0, 4.15, -3.2], seg: 18, bevel: 0.06 })), brass(geo.torus(0.5, 0.07, { at: [0, 4.6, -3.2], seg: 20 })));
  parts.push(brass(geo.dome(0.52, { at: [0, 3.78, -1.7] })), steel(geo.dome(0.42, { at: [0, 3.8, -0.4] })));
  for (const s of [-1, 1]) parts.push(brass(geo.cyl(0.05, 1.0, { r2: 0.05, axis: 'z', at: [s * 0.28, 4.35, -0.6], seg: 8 })), brass(geo.cone(0.2, 0.4, { axis: 'z', at: [s * 0.28, 4.35, -1.15], seg: 14 })));
  // Cab.
  parts.push(olive(geo.box(3.0, 2.7, 2.7, { at: [0, 2.75, 2.75], bevel: 0.2, seg: 2 })), dark(geo.plate(3.3, 3.2, 0.14, { at: [0, 4.14, 2.8], rot: [Math.PI / 2, 0, 0], bend: 0.5 })));
  for (const s of [-1, 1]) {
    parts.push(lamp(geo.slit(1.3, 0.26, { d: 0.1, at: [s * 1.5, 3.3, 2.7], rot: [0, Math.PI / 2, 0] }), 0xffb35c, 2.2), dark(geo.box(0.1, 0.12, 1.6, { at: [s * 1.56, 3.52, 2.7], bevel: 0.03 })));
    parts.push(lamp(geo.slit(0.7, 0.24, { d: 0.1, at: [s * 0.95, 3.72, 1.38] }), 0xffb35c, 2.2));
  }
  parts.push(olive(geo.box(2.7, 1.5, 1.0, { at: [0, 2.0, 4.4], bevel: 0.14 })));
  buffers(4.7, parts);
  return merge(parts);
}

function carFrame(parts) {
  bogie(-3.1, parts); bogie(3.1, parts);
  parts.push(dark(geo.box(2.7, 0.42, 9.2, { at: [0, 1.2, 0], bevel: 0.1 })));
  buffers(-4.65, parts); buffers(4.65, parts);
}

/** An armoured box car. */
export function boxCarGeometry() {
  const parts = [];
  carFrame(parts);
  parts.push(rust(geo.box(3.05, 2.6, 8.7, { at: [0, 2.7, 0], bevel: 0.14, seg: 2 })), dark(geo.plate(3.35, 8.8, 0.13, { at: [0, 4.0, 0], rot: [Math.PI / 2, 0, 0], bend: 0.7 })));
  for (const s of [-1, 1]) {
    for (let i = 0; i < 8; i++) parts.push(dark(geo.box(0.12, 2.55, 0.14, { at: [s * 1.55, 2.7, -4.0 + i * 1.143], bevel: 0.03 })));
    parts.push(olive(geo.box(0.14, 2.1, 1.9, { at: [s * 1.6, 2.6, 0], bevel: 0.05 })), steel(geo.tube([s * 1.68, 1.9, -0.7], [s * 1.68, 3.2, 0.7], 0.05, { seg: 6 })), dark(geo.box(0.1, 0.1, 5.2, { at: [s * 1.66, 3.78, 0], bevel: 0.03 })));
    parts.push(lamp(geo.slit(0.75, 0.14, { d: 0.1, at: [s * 1.56, 3.3, 2.9], rot: [0, Math.PI / 2, 0] }), 0xffb35c, 1.6), yellow(geo.box(0.05, 0.12, 8.6, { at: [s * 1.56, 1.5, 0], bevel: 0.02 })));
  }
  return merge(parts);
}

/** A tank car. */
export function tankCarGeometry() {
  const parts = [];
  carFrame(parts);
  parts.push(olive(geo.capsule(1.38, 5.9, { axis: 'z', at: [0, 2.85, 0], seg: 26 })));
  for (const z of [-3.1, -1.05, 1.05, 3.1]) parts.push(steel(geo.torus(1.4, 0.06, { axis: 'z', at: [0, 2.85, z], seg: 28, tubeSeg: 5 })), dark(geo.box(2.3, 0.55, 0.3, { at: [0, 1.6, z], bevel: 0.06 })));
  parts.push(steel(geo.cyl(0.55, 0.55, { at: [0, 4.35, 0], seg: 18, bevel: 0.08 })), brass(geo.torus(0.3, 0.05, { at: [0, 4.68, 0], seg: 16 })));
  for (const x of [-0.42, 0.42]) parts.push(steel(geo.tube([x + 1.1, 1.5, 0.5 * Math.sign(x)], [x * 0.4 + 0.6, 4.2, 0.5 * Math.sign(x)], 0.04, { seg: 6 })));
  for (const s of [-1, 1]) parts.push(yellow(geo.plate(1.6, 0.42, 0.05, { at: [s * 1.4, 2.95, 0], rot: [0, s * -Math.PI / 2, 0], bend: 0 })), yellow(geo.box(0.05, 0.12, 8.6, { at: [s * 1.36, 1.35, 0], bevel: 0.02 })));
  return merge(parts);
}

/** A flat car with three enormous shells for somebody else's gun. */
export function shellCarGeometry() {
  const parts = [];
  carFrame(parts);
  parts.push(tone(geo.box(2.95, 0.16, 8.8, { at: [0, 1.5, 0], bevel: 0.04 }), TIMBER, 0.9, 0));
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 0.98, y = 2.05;
    parts.push(steel(geo.cyl(0.46, 5.2, { axis: 'z', at: [x, y, 0.7], seg: 20, bevel: 0.05 })), rust(geo.cone(0.46, 1.9, { axis: 'z', at: [x, y, 0], seg: 20 }).rotateY(Math.PI).translate(x * 2, 0, -2.85)),
      brass(geo.torus(0.47, 0.06, { axis: 'z', at: [x, y, 2.6], seg: 20 })), yellow(geo.torus(0.47, 0.05, { axis: 'z', at: [x, y, -1.2], seg: 20 })));
  }
  for (let i = 0; i < 2; i++) parts.push(steel(geo.cyl(0.46, 5.2, { axis: 'z', at: [(i - 0.5) * 0.98, 2.88, 0.7], seg: 20, bevel: 0.05 })), rust(geo.sphere(0.45, { at: [(i - 0.5) * 0.98, 2.88, -1.9], scale: [1, 1, 2.4], seg: [18, 10] })));
  for (const z of [-0.6, 2.2]) parts.push(dark(geo.torus(1.55, 0.05, { axis: 'z', at: [0, 1.55, z], scale: [1, 1.18, 1], arc: Math.PI, seg: 22, tubeSeg: 5 })));
  for (const s of [-1, 1]) for (const z of [-4, -1.4, 1.4, 4]) parts.push(dark(geo.box(0.12, 1.1, 0.16, { at: [s * 1.46, 1.95, z], bevel: 0.03 })));
  return merge(parts);
}

/** Two metres of track, starting at z 0 and running toward -Z, top of the rail at y 0.16. */
export function trackGeometry() {
  const parts = [];
  for (const x of [-0.94, 0.94]) parts.push(steel(geo.box(0.11, 0.16, 2.02, { at: [x, 0.09, -1], bevel: 0.03 })), steel(geo.box(0.24, 0.05, 2.02, { at: [x, 0.02, -1], bevel: 0.015 })));
  for (const z of [-0.33, -1, -1.67]) parts.push(tone(geo.box(2.75, 0.17, 0.3, { at: [0, -0.07, z], bevel: 0.04 }), TIMBER, 0.92, 0));
  return merge(parts);
}

/** A trestle two metres long and one high; scaled to the drop. */
export function trestleGeometry() {
  const parts = [];
  for (const s of [-1, 1]) parts.push(tone(geo.tube([s * 1.5, -1, -1], [s * 1.0, 0, -1], 0.13, { seg: 7 }), TIMBER, 0.92, 0), tone(geo.tube([s * 1.45, -0.95, -1], [s * -1.0, -0.05, -1], 0.07, { seg: 6 }), TIMBER, 0.92, 0));
  parts.push(tone(geo.box(2.5, 0.12, 0.26, { at: [0, -0.06, -1], bevel: 0.03 }), TIMBER, 0.92, 0));
  return merge(parts);
}

/** A tunnel mouth without a hill. The opening lies in the plane z 0 and faces -Z. */
export function portalGeometry() {
  const parts = [
    steel(geo.arch(6.6, 6.7, 1.3, { frame: 0.75, point: 0.12, bevel: 0.12, at: [0, 0, 0.5] })),
    dark(geo.arch(7.1, 6.95, 0.5, { frame: 0.4, point: 0.12, bevel: 0.08, at: [0, 0, 0.75] })),
  ];
  for (const s of [-1, 1]) {
    parts.push(olive(geo.box(0.9, 4.3, 2.3, { at: [s * 3.5, 2.0, 1.0], rot: [0, 0, s * 0.07], bevel: 0.14 })), dark(geo.box(1.25, 0.6, 2.7, { at: [s * 3.6, 0.2, 1.0], bevel: 0.12 })));
    for (let i = 0; i < 5; i++) parts.push((i % 2 ? black : yellow)(geo.box(0.7, 0.36, 0.08, { at: [s * 3.45, 0.75 + i * 0.36, -0.2], rot: [0, 0, 0.5], bevel: 0.02 })));
    parts.push(dark(geo.cyl(0.3, 0.3, { axis: 'z', at: [s * 3.35, 4.75, -0.15], seg: 16, bevel: 0.05 })), lamp(geo.sphere(0.23, { at: [s * 3.35, 4.75, -0.3], scale: [1, 1, 0.5] }), 0xff4a22, 5));
  }
  parts.push(dark(geo.box(4.9, 1.6, 0.35, { at: [0, 7.5, 0.35], bevel: 0.08 })), steel(geo.tube([-1.8, 6.4, 0.5], [-1.8, 7, 0.4], 0.09)), steel(geo.tube([1.8, 6.4, 0.5], [1.8, 7, 0.4], 0.09)));
  return merge(parts);
}
/** The black behind the opening. */
export function mouthGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(-2.65, 0); shape.lineTo(-2.65, 3.6); shape.bezierCurveTo(-2.65, 5.2, -1.4, 6.05, 0, 6.05); shape.bezierCurveTo(1.4, 6.05, 2.65, 5.2, 2.65, 3.6); shape.lineTo(2.65, 0); shape.closePath();
  return new THREE.ShapeGeometry(shape, 10).rotateY(Math.PI);
}

/** The departure board over the first mouth. */
export function createBoard() {
  const canvas = document.createElement('canvas');
  canvas.width = 384; canvas.height = 112;
  const texture = new THREE.CanvasTexture(canvas), g = canvas.getContext('2d');
  texture.colorSpace = THREE.SRGBColorSpace;
  let shown = '';
  return { texture, show(status, tone) {
    if (shown === status) return;
    shown = status;
    g.fillStyle = '#0b0d0c'; g.fillRect(0, 0, 384, 112);
    g.textBaseline = 'middle';
    g.font = '700 46px "Arial Narrow", Arial, sans-serif';
    g.fillStyle = '#ffc55a'; g.textAlign = 'left'; g.fillText('FREIGHT', 14, 32);
    g.textAlign = 'right'; g.fillText('404', 370, 32);
    g.textAlign = 'center'; g.font = '700 48px "Arial Narrow", Arial, sans-serif'; g.fillStyle = tone; g.fillText(status, 192, 82);
    // Slats of the split-flap rows.
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, 31, 384, 2); g.fillRect(0, 81, 384, 2); g.fillRect(0, 56, 384, 3);
    texture.needsUpdate = true;
  } };
}
export function createNumber() {
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 64;
  const g = canvas.getContext('2d'), texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  g.fillStyle = '#e9dfc4'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 58px "Arial Narrow", Arial, sans-serif';
  g.fillText('404', 64, 34);
  return texture;
}
