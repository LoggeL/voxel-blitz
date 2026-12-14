// First-person interior of the utility jeep (and the AT jeep): a split
// windscreen frame with wipers and a wing mirror, a camouflaged bonnet skin
// over the flat team panel, a riveted steel dash with live instruments, a thin
// three-spoke steering wheel under the driver's hands, door liners, seat and
// bench covers, camouflage over the rear quarters, thin whip antennas, the
// pintle's traverse ring and its weapon (HMG or TOW). Built only for the
// local player's own hull while its camera is first person (cockpit-overlay.js)
// in hull metres, so every exterior view keeps the voxel model. The needles,
// lamp and wheel follow the presented row. Presentation only. Design reference:
// docs/design/design-fixes-2026-12/models-6-jeep-cockpit/.
import * as THREE from '../vendor/three.module.js';
import { mergeGeometries } from '../vendor/utils/BufferGeometryUtils.js';
import { teamScheme } from './voxel-model/material.js';
import { vehicleDef } from '../../../shared/vehicle-defs.js';

/** The steering wheel, shared with the jeep model's hand grips (models/jeep.js). */
export const JEEP_WHEEL = Object.freeze({ pivot: Object.freeze([-0.4, 1.45, -0.34]), tilt: -0.6, radius: 0.19, grip: Math.PI / 12, spin: 1.8 });
/** Wing mirror centre, hull x and y as authored with the cowl. */
const MIRROR = Object.freeze([-1.155, 1.825]);
/** Speedometer full scale, km/h. */
export const JEEP_SPEEDO_MAX = 120;

const RUBBER = 0x1d1e1c, LEATHER = 0x2a241d, STEEL = 0x8b9089, GUNMETAL = 0x3a3f3e, BLACK = 0x121312, CHROME = 0xb9bdb6;
/** The dash and lower frame are authored this far above where they mount. */
const DROP = 0.12;
/** Paint wear tiles per hull metre. */
const WEAR_REPEAT = 1.6;
const WHITE = new THREE.Color(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0), FORWARD = new THREE.Vector3(0, 0, 1);

const shade = (hex, k) => new THREE.Color(hex).multiplyScalar(k).getHex();
/** A camouflage blot softened toward the ground coat: up close, full contrast reads as tiles. */
const mix = (base, blot) => new THREE.Color(base).lerp(new THREE.Color(blot), 0.5).getHex();
/** Matte, slightly faded interior coat: full hull saturation turns lemon-green in a low sun. */
const faded = hex => {
  const color = new THREE.Color(hex), grey = color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722;
  return color.lerp(new THREE.Color(grey, grey, grey), 0.3).multiplyScalar(0.84).getHex();
};
/** Baked cab shade on the cowl group: the dash falls into shadow toward the floor. */
const cabShade = y => THREE.MathUtils.clamp(0.64 + (y - 1.38) * 1.75, 0.64, 1.04);

/** Vertex colours with a baked sky/underside shade, so flat steel reads as solid parts. */
function tint(geometry, hex, shadeAt = null) {
  const out = geometry.index ? geometry.toNonIndexed() : geometry;
  if (out !== geometry) geometry.dispose();
  const color = new THREE.Color(hex), position = out.attributes.position, normal = out.attributes.normal, count = position.count;
  const colors = new Float32Array(count * 3), uv = out.attributes.uv;
  for (let i = 0; i < count; i++) {
    const k = (0.92 + normal.getY(i) * 0.14) * (shadeAt ? shadeAt(position.getY(i)) : 1);
    colors[i * 3] = color.r * k; colors[i * 3 + 1] = color.g * k; colors[i * 3 + 2] = color.b * k;
  }
  // Metre-true planar UVs, so paint wear has one scale on every part. One axis
  // per triangle: mixing axes inside a round tube's face smears the wear.
  const n = new THREE.Vector3();
  for (let i = 0; i < count; i += 3) {
    n.set(0, 0, 0);
    for (let j = i; j < i + 3; j++) n.x += normal.getX(j), n.y += normal.getY(j), n.z += normal.getZ(j);
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let j = i; j < i + 3; j++) {
      const u = ax > ay && ax > az ? position.getZ(j) : position.getX(j);
      const v = ay >= ax && ay > az ? position.getZ(j) : position.getY(j);
      uv.setXY(j, u * WEAR_REPEAT, v * WEAR_REPEAT);
    }
  }
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return out;
}

let wear = null;
/** Tiling grime, scratches and paint chips multiplied over the vertex paint; null without a DOM. */
function wearTexture() {
  if (wear !== null) return wear || null;
  const canvas = globalThis.document?.createElement?.('canvas');
  const g = canvas?.getContext?.('2d');
  if (!g || typeof g.createRadialGradient !== 'function' || typeof g.stroke !== 'function') { wear = false; return null; }
  const size = 256;
  canvas.width = canvas.height = size;
  g.fillStyle = '#e6e6e2'; g.fillRect(0, 0, size, size);
  // Paint grain.
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = hash(i, 3) < 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(40,36,24,0.12)';
    g.fillRect(hash(i, 1) * size, hash(i, 2) * size, 2, 2);
  }
  // Dust and oily smudges.
  for (let i = 0; i < 26; i++) {
    const x = 20 + hash(i, 5) * (size - 40), y = 20 + hash(i, 7) * (size - 40), r = 7 + hash(i, 9) * 13;
    const blot = g.createRadialGradient(x, y, 0, x, y, r);
    // Optional calls: headless canvas stubs return no gradient object.
    blot?.addColorStop(0, i % 3 ? 'rgba(60,52,32,0.2)' : 'rgba(255,248,220,0.3)');
    blot?.addColorStop(1, 'rgba(60,52,32,0)');
    g.fillStyle = blot ?? 'rgba(0,0,0,0)'; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Scratches and chips down to bare metal.
  for (let i = 0; i < 60; i++) {
    const x = hash(i, 11) * size, y = hash(i, 13) * size, a = (hash(i, 15) - 0.5) * 1.2, l = 4 + hash(i, 17) * 22;
    g.strokeStyle = i % 4 ? 'rgba(255,255,250,0.75)' : 'rgba(30,26,18,0.5)';
    g.lineWidth = i % 7 ? 0.8 : 1.8;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  wear = new THREE.CanvasTexture(canvas);
  wear.colorSpace = THREE.SRGBColorSpace;
  wear.wrapS = wear.wrapT = THREE.RepeatWrapping;
  wear.anisotropy = 4;
  wear.name = 'jeep-paint-wear';
  return wear;
}

function parts(shadeAt = null) {
  const list = [];
  const push = (geometry, hex) => list.push(tint(geometry, hex, shadeAt));
  return {
    list,
    box(min, max, hex) {
      const g = new THREE.BoxGeometry(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
      g.translate((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
      push(g, hex);
    },
    /** A box of `size` at `at`, tipped back by `tilt` radians about its own x axis. */
    slab(at, size, hex, tilt = 0) {
      const g = new THREE.BoxGeometry(...size);
      g.rotateX(-tilt); g.translate(...at);
      push(g, hex);
    },
    /** A round tube from a to b. */
    tube(a, b, radius, hex, sides = 8) {
      const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), along = to.clone().sub(from);
      const g = new THREE.CylinderGeometry(radius, radius, along.length(), sides);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, along.normalize()));
      g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
      push(g, hex);
    },
    ball(at, radius, hex) {
      // Rivet and screw heads are a few pixels: a coarse sphere is enough.
      const g = new THREE.SphereGeometry(radius, ...(radius < 0.016 ? [6, 4] : [10, 8]));
      g.translate(...at);
      push(g, hex);
    },
    ring(at, radius, thickness, hex, { normal = [0, 0, 1], arc = Math.PI * 2, start = 0, segments = 40 } = {}) {
      const g = new THREE.TorusGeometry(radius, thickness, 8, segments, arc);
      g.rotateZ(start);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(FORWARD, new THREE.Vector3(...normal).normalize()));
      g.translate(...at);
      push(g, hex);
    },
    mesh(material, name) {
      const merged = mergeGeometries(list);
      for (const g of list) g.dispose();
      const mesh = new THREE.Mesh(merged, material);
      mesh.name = name;
      return mesh;
    },
  };
}

const hash = (x, z) => { const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return n - Math.floor(n); };

/**
 * Camouflage tiles over a flat voxel deck at height `y`, `nx` by `nz` squares of
 * 0.1 m from (x0, z0): up close they replace the saturated recognition panels
 * that other players read from outside. `seed` varies the pattern per deck.
 */
function camoDeck(p, scheme, x0, z0, nx, nz, y, seed = 0) {
  const [base, ...blots] = scheme.body;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    let hex = base[0];
    blots.forEach(([blot, share], k) => { if (hash(Math.floor((i + seed + k * 2) / 3) + k * 17, Math.floor((j + k) / 3)) < share * 0.8) hex = mix(base[0], blot); });
    const x = x0 + i * 0.1, z = z0 + j * 0.1;
    p.box([x, y, z], [x + 0.1, y + 0.012, z + 0.1], shade(faded(hex), 0.99 + hash(i + seed, j) * 0.09));
  }
}

/** Bonnet skin: camouflage over the flat recognition panel, hinge, louvres, latches and a team stripe. */
function bonnet(p, scheme) {
  camoDeck(p, scheme, -0.8, -1.8, 16, 12, 1.4);
  const paint = faded(scheme.body[0][0]), worn = shade(paint, 1.35), dark = shade(paint, 0.55);
  // Centre hinge, edge rails and the nose lip with its bare worn edge.
  p.tube([0, 1.418, -1.79], [0, 1.418, -0.62], 0.016, dark);
  for (const z of [-1.62, -1.2, -0.8]) p.tube([0, 1.418, z - 0.07], [0, 1.418, z + 0.07], 0.022, GUNMETAL);
  for (const x of [-0.785, 0.785]) p.tube([x, 1.412, -1.8], [x, 1.412, -0.6], 0.016, dark);
  p.tube([-0.8, 1.405, -1.8], [0.8, 1.405, -1.8], 0.018, worn);
  // Recognition stripe down the passenger side.
  p.box([0.5, 1.41, -1.79], [0.62, 1.416, -0.6], scheme.recog);
  // Cooling louvres.
  for (const x of [-0.42, 0.28]) for (let i = 0; i < 5; i++) {
    const z = -1.12 + i * 0.075;
    p.box([x - 0.15, 1.41, z], [x + 0.15, 1.416, z + 0.034], BLACK);
    p.slab([x, 1.424, z - 0.004], [0.32, 0.01, 0.036], worn, 0.35);
  }
  // Hold-down latches and bolts.
  for (const x of [-0.68, 0.68]) {
    p.box([x - 0.03, 1.41, -1.58], [x + 0.03, 1.45, -1.52], GUNMETAL);
    p.box([x - 0.07, 1.45, -1.575], [x + 0.07, 1.472, -1.525], STEEL);
  }
  for (const x of [-0.74, -0.06, 0.06, 0.74]) for (const z of [-1.73, -0.68]) p.tube([x, 1.41, z], [x, 1.423, z], 0.014, STEEL, 6);
}

/**
 * The rear bed as the gunner and rear passenger see it: camouflage over the
 * rear quarter tops, the bench under canvas and, in place of the voxel posts
 * (folded away with the roll cage), two thin whip antennas on sprung bases.
 */
function rearBed(p, scheme) {
  const paint = faded(scheme.body[0][0]), worn = shade(paint, 1.35);
  const canvas = faded(scheme.canvas[0][0]), seam = shade(canvas, 0.62);
  for (const side of [-1, 1]) {
    camoDeck(p, scheme, side < 0 ? -1.2 : 0.8, 0.6, 4, 14, 1.4, side < 0 ? 31 : 53);
    p.tube([side * 1.19, 1.41, 0.6], [side * 1.19, 1.41, 2.0], 0.016, worn);
    p.tube([side * 0.8, 1.405, 1.995], [side * 1.2, 1.405, 1.995], 0.016, worn);
    for (const z of [0.68, 1.3, 1.72]) p.tube([side * 1.12, 1.41, z], [side * 1.12, 1.423, z], 0.014, STEEL, 6);
    const x = side * 0.9, z = 1.9;
    p.tube([x, 1.41, z], [x, 1.47, z], 0.045, GUNMETAL, 12);
    for (let i = 0; i < 4; i++) p.ring([x, 1.485 + i * 0.022, z], 0.02, 0.006, BLACK, { normal: [0, 1, 0], segments: 12 });
    p.tube([x, 1.47, z], [x, 2.4, z], 0.007, BLACK, 6);
    p.ball([x, 2.4, z], 0.012, BLACK);
  }
  // Bench cushion and back, stitched like the front seat covers.
  p.box([-0.805, 0.995, 1.19], [-0.195, 1.012, 1.59], canvas);
  p.box([-0.805, 1.0, 1.585], [-0.195, 1.605, 1.805], canvas);
  p.tube([-0.76, 1.6, 1.695], [-0.24, 1.6, 1.695], 0.05, canvas, 12);
  for (const x of [-0.76, -0.24]) p.ball([x, 1.6, 1.695], 0.05, canvas);
  for (const y of [1.18, 1.38]) p.box([-0.74, y, 1.58], [-0.26, y + 0.008, 1.587], seam);
  p.box([-0.503, 1.0, 1.58], [-0.497, 1.56, 1.587], seam);
  p.tube([-0.8, 1.008, 1.2], [-0.2, 1.008, 1.2], 0.016, seam, 6);
}

/** Windscreen header, raked posts and door tops (the lower frame mounts with the dash). */
function frame(p, scheme) {
  const paint = faded(scheme.body[0][0]), dark = shade(paint, 0.62);
  p.box([-1.01, 2.22, -0.5], [1.01, 2.265, -0.44], paint);
  p.box([-0.95, 2.207, -0.49], [0.95, 2.22, -0.455], RUBBER);
  for (const side of [-1, 1]) {
    p.tube([side * 0.975, 1.46, -0.54], [side * 0.965, 2.255, -0.47], 0.028, paint, 12);
    p.tube([side * 0.94, 1.54, -0.53], [side * 0.932, 2.215, -0.47], 0.009, RUBBER, 6);
  }
  p.tube([0, 1.54, -0.528], [0, 2.225, -0.47], 0.012, paint, 8);
  // Door tops: rubber trim with a grab strap.
  for (const side of [-1, 1]) {
    p.tube([side * 0.9, 1.215, -0.42], [side * 0.9, 1.215, 0.58], 0.035, RUBBER);
    p.box([side * 0.9 - 0.1, 1.195, -0.5], [side * 0.9 + 0.1, 1.212, 0.6], dark);
  }
}

/** Bottom rail, wipers, hinge plates and the wing mirror (authored DROP high). */
function lowerFrame(p, scheme) {
  const paint = faded(scheme.body[0][0]), worn = shade(paint, 1.3), dark = shade(paint, 0.62);
  p.box([-1.01, 1.61, -0.57], [1.01, 1.66, -0.5], paint);
  p.tube([-1.0, 1.662, -0.503], [1.0, 1.662, -0.503], 0.006, worn);
  p.box([-0.95, 1.655, -0.545], [0.95, 1.672, -0.52], RUBBER);
  for (const side of [-1, 1]) {
    p.box([side * 0.975 - 0.03, 1.66, -0.535], [side * 0.975 + 0.03, 1.738, -0.497], dark);
    for (const y of [1.68, 1.718]) p.tube([side * 0.975, y, -0.5], [side * 0.975, y, -0.49], 0.008, GUNMETAL, 10);
  }
  p.box([-0.03, 1.66, -0.55], [0.03, 1.685, -0.505], dark);
  // Wipers parked low on both panes.
  for (const [pivot, tip] of [[[-0.12, 1.668, -0.5], [-0.52, 1.712, -0.505]], [[0.62, 1.668, -0.5], [0.22, 1.712, -0.505]]]) {
    p.tube(pivot, tip, 0.004, GUNMETAL, 6);
    p.tube([pivot[0] - 0.14, pivot[1] + 0.02, pivot[2] - 0.008], [tip[0] - 0.05, tip[1] + 0.003, tip[2] - 0.008], 0.005, BLACK, 6);
    p.tube([pivot[0], pivot[1], pivot[2] - 0.01], [pivot[0], pivot[1], pivot[2] + 0.012], 0.009, GUNMETAL, 10);
  }
  // Wing mirror clear of the post: two stays off the frame, a rounded shell.
  const [mx, my] = MIRROR, hw = 0.06, hh = 0.08;
  p.tube([-0.99, 1.71, -0.53], [mx + hw, my - 0.07, -0.615], 0.01, GUNMETAL);
  p.tube([-0.99, 1.86, -0.52], [mx + hw, my + 0.05, -0.615], 0.01, GUNMETAL);
  p.box([mx - hw, my - hh, -0.628], [mx + hw, my + hh, -0.602], BLACK);
  for (const x of [mx - hw, mx + hw]) p.tube([x, my - hh, -0.608], [x, my + hh, -0.608], 0.013, GUNMETAL, 12);
  for (const y of [my - hh, my + hh]) p.tube([mx - hw, y, -0.608], [mx + hw, y, -0.608], 0.013, GUNMETAL, 12);
  for (const x of [mx - hw, mx + hw]) for (const y of [my - hh, my + hh]) p.ball([x, y, -0.608], 0.013, GUNMETAL);
}

/** The steel dash: cowl deck, slanted instrument face, switches, radio, grab handle and column. */
function dash(p, scheme) {
  const paint = faded(scheme.body[0][0]), face = shade(paint, 0.82), worn = shade(paint, 1.32), dark = shade(paint, 0.55);
  const slant = 0.69; // radians back from upright
  const onFace = (x, y, lift = 0) => [x, y + lift * Math.sin(slant), -0.46 + (1.62 - y) * (0.1 / 0.12) + lift * Math.cos(slant)];
  p.box([-0.98, 1.56, -0.57], [0.98, 1.62, -0.46], paint);
  p.slab([0, 1.56, -0.41], [1.96, 0.156, 0.012], face, slant);
  p.box([-0.98, 1.16, -0.44], [0.98, 1.5, -0.36], dark);
  p.tube([-0.98, 1.62, -0.46], [0.98, 1.62, -0.46], 0.011, worn);
  p.tube([-0.98, 1.5, -0.355], [0.98, 1.5, -0.355], 0.018, paint);
  // Rivets along the cowl and panel seams.
  for (let x = -0.9; x <= 0.91; x += 0.12) p.tube([x, 1.62, -0.482], [x, 1.628, -0.482], 0.008, STEEL, 6);
  for (const x of [-0.65, -0.19, 0.46, 0.9]) p.slab(onFace(x, 1.56, 0.008), [0.008, 0.15, 0.004], dark, slant);
  // Instrument binnacle behind the wheel, proud of the cowl, with its glare visor.
  p.slab([-0.39, 1.652, -0.436], [0.39, 0.155, 0.044], GUNMETAL, 0.45);
  p.tube([-0.575, 1.734, -0.448], [-0.205, 1.734, -0.448], 0.011, BLACK);
  for (const x of [-0.575, -0.205]) { p.ball([x, 1.734, -0.448], 0.011, BLACK); p.tube([x, 1.734, -0.448], [x, 1.643, -0.404], 0.007, BLACK, 6); }
  // Transmission tunnel shifter & 4WD transfer lever between the front seats (visible when glancing down/right).
  p.box([-0.08, 0.92, -0.32], [0.08, 1.06, 0.08], dark);
  p.tube([0.0, 1.04, -0.18], [0.02, 1.36, -0.12], 0.011, GUNMETAL, 8);
  p.ball([0.02, 1.375, -0.118], 0.024, BLACK);
  p.tube([-0.045, 1.04, -0.02], [-0.045, 1.24, 0.02], 0.009, GUNMETAL, 6);
  p.ball([-0.045, 1.252, 0.022], 0.018, LEATHER);
  // Switch plate: three bat-handle toggles and the starter button.
  p.slab(onFace(0.045, 1.565, 0.012), [0.18, 0.085, 0.008], GUNMETAL, slant);
  for (let i = 0; i < 3; i++) {
    const x = -0.015 + i * 0.043, root = onFace(x, 1.565, 0.016), tip = onFace(x, 1.585, 0.052);
    p.tube(root, tip, 0.0042, CHROME, 6);
    p.tube(onFace(x, 1.565, 0.012), onFace(x, 1.565, 0.022), 0.012, STEEL);
  }
  p.tube(onFace(0.112, 1.565, 0.012), onFace(0.112, 1.565, 0.032), 0.017, BLACK, 12);
  for (const x of [-0.033, 0.123]) for (const y of [1.533, 1.598]) p.tube(onFace(x, y, 0.014), onFace(x, y, 0.022), 0.006, CHROME, 6);
  // Field radio with knobs and a speaker grille.
  p.slab(onFace(0.3, 1.563, 0.025), [0.27, 0.1, 0.045], 0x4a5036, slant);
  for (let i = 0; i < 5; i++) p.slab(onFace(0.23, 1.535 + i * 0.014, 0.049), [0.09, 0.005, 0.003], BLACK, slant);
  for (const x of [0.325, 0.385]) {
    p.tube(onFace(x, 1.552, 0.045), onFace(x, 1.552, 0.078), 0.018, BLACK, 10);
    p.slab(onFace(x, 1.595, 0.05), [0.04, 0.012, 0.004], STEEL, slant);
  }
  // Passenger grab handle on two brackets, taped in the middle.
  const left = onFace(0.52, 1.575, 0.055), right = onFace(0.84, 1.575, 0.055);
  p.tube(left, right, 0.016, GUNMETAL);
  p.tube(onFace(0.6, 1.575, 0.055), onFace(0.76, 1.575, 0.055), 0.019, RUBBER);
  for (const x of [0.52, 0.84]) {
    p.tube(onFace(x, 1.575, 0.004), onFace(x, 1.575, 0.058), 0.017, GUNMETAL);
    p.slab(onFace(x, 1.575, 0.01), [0.06, 0.07, 0.008], dark, slant);
  }
  // Defroster slots and the steering column.
  for (const x of [-0.8, 0.14, 0.72]) for (let i = 0; i < 4; i++) p.box([x + i * 0.035, 1.62, -0.55], [x + i * 0.035 + 0.018, 1.623, -0.5], BLACK);
  const [wx, wy, wz] = JEEP_WHEEL.pivot;
  p.tube([wx, wy + DROP, wz], [wx, 1.4, -0.46], 0.028, GUNMETAL);
}

/**
 * Painted liners over the inner faces of the half doors and rear quarters (the
 * voxel hull carries the saturated recognition colour through to the inside)
 * and canvas covers on the front seats.
 */
function cabin(p, scheme) {
  const paint = faded(scheme.body[0][0]), face = shade(paint, 0.82), dark = shade(paint, 0.55), worn = shade(paint, 1.28);
  const canvas = faded(scheme.canvas[0][0]), seam = shade(canvas, 0.62);
  for (const side of [-1, 1]) {
    const x = out => side * (0.8 - out);
    const plate = (y0, y1, z0, z1, hex, out = 0.014) => p.box([Math.min(x(0), x(out)), y0, z0], [Math.max(x(0), x(out)), y1, z1], hex);
    plate(0.8, 1.2, -0.6, 0.6, face);
    plate(0.8, 1.4, 0.6, 1.8, face);
    // Pressed stiffeners, a grab handle and screw heads along the top edges.
    for (const y of [0.9, 1.1]) p.tube([x(0.016), y, -0.54], [x(0.016), y, 0.54], 0.01, dark, 6);
    for (const z of [0.78, 1.12, 1.46]) p.tube([x(0.016), 0.86, z], [x(0.016), 1.34, z], 0.012, dark, 6);
    p.tube([x(0.04), 1.15, 0.2], [x(0.04), 1.15, 0.38], 0.011, GUNMETAL);
    for (const z of [0.2, 0.38]) p.tube([x(0.012), 1.15, z], [x(0.044), 1.15, z], 0.012, GUNMETAL);
    for (let z = -0.52; z <= 0.53; z += 0.21) p.ball([x(0.015), 1.178, z], 0.008, STEEL);
    p.tube([x(0.012), 1.398, 0.62], [x(0.012), 1.398, 1.79], 0.012, worn, 6);
    // Canvas map pocket with its strap.
    plate(0.85, 1.04, -0.42, -0.04, canvas, 0.045);
    plate(1.0, 1.055, -0.43, -0.03, seam, 0.052);
    plate(0.92, 1.04, -0.25, -0.2, LEATHER, 0.056);
    // Seat covers around the voxel seats: back, rounded top roll, side bolsters and stitched seams.
    const cx = side * 0.4;
    p.box([cx - 0.21, 1.0, 0.185], [cx + 0.21, 1.605, 0.415], canvas);
    p.tube([cx - 0.18, 1.6, 0.3], [cx + 0.18, 1.6, 0.3], 0.05, canvas, 12);
    for (const edge of [-0.18, 0.18]) {
      p.tube([cx + edge, 1.02, 0.19], [cx + edge, 1.58, 0.19], 0.032, canvas, 10);
      p.ball([cx + edge, 1.6, 0.3], 0.05, canvas);
    }
    for (const y of [1.18, 1.38]) p.box([cx - 0.15, y, 0.18], [cx + 0.15, y + 0.008, 0.187], seam);
    p.box([cx - 0.205, 0.995, -0.205], [cx + 0.205, 1.012, 0.19], canvas);
    for (const edge of [-0.19, 0.19]) p.tube([cx + edge, 1.005, -0.2], [cx + edge, 1.005, 0.19], 0.016, seam, 6);
  }
}

/**
 * The .50 M2 on the pintle as seen from inside the jeep, in the pitch node's
 * frame (muzzle toward -z): shield plate with its vision slot and side wing,
 * receiver, perforated barrel jacket, spade grips (the crew model's hands),
 * sights, ammunition box and belt. The outline matches the voxel gun it replaces.
 */
function pintleGun(p, scheme) {
  const paint = faded(scheme.body[0][0]), worn = shade(paint, 1.3), dark = shade(paint, 0.55);
  const drab = faded(scheme.drab), brass = 0x9a7b35;
  // Shield: plates around the barrel port and the vision slot, an angled wing.
  const plate = (x0, y0, x1, y1) => p.box([x0, y0, -0.53], [x1, y1, -0.5], paint);
  plate(-0.3, -0.3, 0.5, -0.07);
  plate(-0.3, -0.07, -0.07, 0.07);
  plate(0.07, -0.07, 0.5, 0.07);
  plate(-0.3, 0.07, 0.12, 0.3);
  plate(0.28, 0.07, 0.5, 0.3);
  plate(0.12, 0.07, 0.28, 0.12);
  plate(0.12, 0.26, 0.28, 0.3);
  plate(-0.3, 0.3, 0.5, 0.5);
  p.box([0.47, -0.3, -0.5], [0.5, 0.5, -0.24], paint);
  // Rolled edges, brace and bolt heads.
  p.tube([-0.3, 0.5, -0.515], [0.5, 0.5, -0.515], 0.02, worn);
  p.tube([-0.3, -0.3, -0.515], [-0.3, 0.5, -0.515], 0.016, worn);
  p.tube([0.485, 0.5, -0.515], [0.485, 0.5, -0.24], 0.016, worn);
  for (const x of [-0.24, -0.04, 0.2, 0.42]) for (const y of [-0.24, 0.43]) for (const [from, to] of [[-0.5, -0.492], [-0.53, -0.538]]) p.tube([x, y, from], [x, y, to], 0.012, STEEL, 6);
  // The front face hangs just behind the front seats: pressed ribs break it up.
  for (const y of [-0.14, 0.36]) p.tube([-0.27, y, -0.532], [0.47, y, -0.532], 0.012, dark, 6);
  p.tube([-0.06, -0.09, -0.2], [-0.22, -0.2, -0.5], 0.014, dark);
  p.tube([0.06, -0.09, -0.2], [0.3, -0.2, -0.5], 0.014, dark);
  // Receiver with its top cover and charging handle.
  p.box([-0.065, -0.085, -0.34], [0.065, 0.05, 0.2], GUNMETAL);
  p.box([-0.05, 0.05, -0.3], [0.05, 0.085, 0.06], BLACK);
  p.box([-0.07, -0.1, -0.3], [0.07, -0.085, 0.16], BLACK);
  for (const z of [-0.26, -0.08, 0.1]) for (const x of [-0.067, 0.067]) p.ball([x, -0.02, z], 0.009, STEEL);
  p.tube([0.065, -0.02, 0.02], [0.115, -0.02, 0.02], 0.011, STEEL);
  // Barrel, perforated cooling jacket and muzzle.
  p.tube([0, 0, -1.0], [0, 0, -0.34], 0.024, BLACK, 12);
  p.tube([0, 0, -0.68], [0, 0, -0.34], 0.042, GUNMETAL, 14);
  for (let i = 0; i < 5; i++) p.ring([0, 0, -0.64 + i * 0.06], 0.043, 0.005, BLACK, { segments: 20 });
  p.tube([0, 0, -1.0], [0, 0, -0.93], 0.034, GUNMETAL, 12);
  // Sights: front post + rear machined anti-air / reflex ring sight.
  p.box([-0.008, 0.02, -0.92], [0.008, 0.09, -0.9], BLACK);
  p.box([-0.035, 0.085, 0.01], [0.035, 0.102, 0.06], GUNMETAL);
  p.ring([0, 0.154, 0.035], 0.046, 0.0055, BLACK, { segments: 24 });
  p.tube([-0.044, 0.154, 0.035], [-0.016, 0.154, 0.035], 0.0025, STEEL, 6);
  p.tube([0.016, 0.154, 0.035], [0.044, 0.154, 0.035], 0.0025, STEEL, 6);
  p.tube([0, 0.108, 0.035], [0, 0.132, 0.035], 0.0025, STEEL, 6);
  // Spade grips and butterfly trigger.
  for (const x of [-0.14, 0.14]) {
    p.tube([x * 0.35, -0.03, 0.2], [x, -0.03, 0.27], 0.014, GUNMETAL);
    p.tube([x, -0.11, 0.28], [x, 0.04, 0.28], 0.022, BLACK, 10);
    for (const y of [-0.11, 0.04]) p.ball([x, y, 0.28], 0.024, GUNMETAL);
  }
  p.tube([-0.14, 0.04, 0.28], [0.14, 0.04, 0.28], 0.01, GUNMETAL);
  p.box([-0.045, -0.035, 0.21], [0.045, -0.005, 0.235], STEEL);
  // Ammunition box on its tray, lid open, the belt running into the feed.
  p.box([-0.33, -0.3, -0.2], [-0.12, -0.06, 0.16], drab);
  p.box([-0.335, -0.07, -0.205], [-0.115, -0.055, 0.165], shade(drab, 0.7));
  p.box([-0.3, -0.2, 0.16], [-0.15, -0.14, 0.166], 0xd8d2b0);
  p.box([-0.34, -0.32, -0.22], [-0.07, -0.3, 0.18], GUNMETAL);
  for (let i = 0; i <= 6; i++) {
    const t = i / 6, x = -0.2 + t * 0.14, y = -0.055 + Math.sin(t * Math.PI * 0.72) * 0.085;
    p.tube([x, y, -0.13], [x, y, -0.02], 0.012, brass, 8);
    p.tube([x, y, -0.16], [x, y, -0.13], 0.007, STEEL, 6);
  }
}

/**
 * The AT jeep's TOW launcher in the pitch node's frame (muzzle toward -z): the
 * launch tube with its bands and breech cap, the optical sight on the left,
 * traverse unit and grips. The outline matches the voxel launcher it replaces.
 */
function towTube(p, scheme) {
  const drab = faded(scheme.drab), dark = shade(drab, 0.62), worn = shade(drab, 1.25);
  p.tube([0, 0, -0.8], [0, 0, 0.58], 0.16, drab, 28);
  for (const z of [-0.79, -0.46, 0.14, 0.55]) p.ring([0, 0, z], 0.164, 0.018, z < -0.5 ? BLACK : dark);
  p.tube([0, 0, -0.81], [0, 0, -0.8], 0.14, BLACK, 28);
  p.tube([0, 0, 0.58], [0, 0, 0.74], 0.185, GUNMETAL, 28);
  p.ring([0, 0, 0.74], 0.165, 0.014, STEEL);
  p.tube([0, 0, 0.74], [0, 0, 0.746], 0.12, BLACK, 24);
  // Carry handle and data plate along the top.
  p.tube([0, 0.2, -0.3], [0, 0.2, 0.04], 0.016, BLACK);
  for (const z of [-0.3, 0.04]) { p.tube([0, 0.15, z], [0, 0.2, z], 0.014, GUNMETAL); p.ball([0, 0.2, z], 0.016, BLACK); }
  p.slab([0.095, 0.134, 0.34], [0.09, 0.006, 0.16], 0xcdbf6a);
  // Optical sight: armoured box, hooded thermal objective, micrometer knobs, umbilical cable & rubber eyepiece.
  p.box([-0.37, -0.12, -0.42], [-0.19, 0.12, 0.2], GUNMETAL);
  p.box([-0.38, 0.12, -0.44], [-0.18, 0.138, 0.02], worn);
  p.tube([-0.28, 0, -0.45], [-0.28, 0, -0.42], 0.075, BLACK, 20);
  p.tube([-0.28, 0, -0.452], [-0.28, 0, -0.45], 0.054, 0x2e706c, 20);
  p.ring([-0.28, 0, -0.452], 0.068, 0.008, STEEL, { segments: 20 });
  p.tube([-0.28, 0.03, 0.2], [-0.28, 0.03, 0.31], 0.036, BLACK, 16);
  p.ring([-0.28, 0.03, 0.31], 0.038, 0.014, RUBBER, { segments: 20 });
  // Coiled guidance cable from optical unit to traverse box.
  p.tube([-0.24, -0.12, 0.12], [-0.12, -0.22, 0.24], 0.011, BLACK, 8);
  for (const z of [-0.3, -0.05, 0.12]) p.ball([-0.28, 0.142, z], 0.012, STEEL);
  for (const z of [-0.16, 0.06]) p.tube([-0.378, 0.06, z], [-0.41, 0.06, z], 0.026, BLACK, 12);
  p.tube([-0.2, -0.02, -0.1], [-0.12, -0.02, -0.1], 0.03, dark);
  // Traverse unit under the breech and the two hand grips.
  p.box([-0.13, -0.3, 0.18], [0.13, -0.15, 0.52], dark);
  for (const x of [-0.21, 0.21]) {
    p.tube([x * 0.5, -0.2, 0.34], [x, -0.08, 0.34], 0.016, GUNMETAL);
    p.tube([x, -0.15, 0.34], [x, 0.02, 0.34], 0.024, BLACK, 10);
    p.ball([x, 0.02, 0.34], 0.026, GUNMETAL);
  }
}

/** The loaded missile's nose in the tube mouth, same frame. */
function towNose(p) {
  p.tube([0, 0, -0.87], [0, 0, -0.81], 0.12, 0x5d6a74, 24);
  for (let i = 0; i < 3; i++) p.tube([0, 0, -0.9 - i * 0.03], [0, 0, -0.87 - i * 0.03], 0.1 - i * 0.032, 0x5d6a74, 20);
  p.tube([0, 0, -0.99], [0, 0, -0.96], 0.016, STEEL, 10);
}

/**
 * The traverse ring and trunnion yoke on the pintle post, in the yaw node's
 * frame. It hangs just above and behind the front seats, mostly seen from below.
 */
function pintleRing(p) {
  p.tube([0, 0.004, 0], [0, 0.036, 0], 0.255, GUNMETAL, 28);
  p.ring([0, 0.02, 0], 0.265, 0.02, BLACK, { normal: [0, 1, 0], segments: 32 });
  for (let i = 0; i < 28; i++) {
    const a = i / 28 * Math.PI * 2;
    p.tube([Math.cos(a) * 0.28, 0.006, Math.sin(a) * 0.28], [Math.cos(a) * 0.28, 0.034, Math.sin(a) * 0.28], 0.012, STEEL, 5);
  }
  p.ring([0, 0, 0], 0.17, 0.01, STEEL, { normal: [0, 1, 0], segments: 24 });
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) / 8 * Math.PI * 2;
    for (const y of [0.002, 0.038]) p.ball([Math.cos(a) * 0.215, y, Math.sin(a) * 0.215], 0.014, STEEL);
  }
  for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) p.tube([Math.cos(a) * 0.06, -0.004, Math.sin(a) * 0.06], [Math.cos(a) * 0.17, -0.004, Math.sin(a) * 0.17], 0.014, BLACK, 6);
  p.tube([0, -0.012, 0], [0, 0.17, 0], 0.075, GUNMETAL, 18);
  // Yoke cheeks and the trunnion pin the receiver rides on.
  for (const x of [-0.088, 0.088]) p.box([x - 0.016, 0.15, -0.05], [x + 0.016, 0.275, 0.05], GUNMETAL);
  p.tube([-0.12, 0.25, 0], [0.12, 0.25, 0], 0.018, STEEL, 10);
  // Traverse lock handle.
  p.tube([0.18, 0.036, 0.12], [0.28, 0.075, 0.19], 0.011, STEEL, 6);
  p.ball([0.28, 0.075, 0.19], 0.026, BLACK);
}

/** The wheel in its own frame (x right, y up the rim, z toward the driver). */
function wheelParts(p) {
  const r = JEEP_WHEEL.radius;
  p.ring([0, 0, 0], r, 0.017, RUBBER, { segments: 48 });
  // Stitched wraps where the hands sit.
  for (const start of [JEEP_WHEEL.grip - 0.28, Math.PI - JEEP_WHEEL.grip - 0.28]) p.ring([0, 0, 0], r, 0.0205, LEATHER, { arc: 0.56, start, segments: 10 });
  for (const angle of [0, Math.PI, Math.PI * 1.5]) {
    p.tube([Math.cos(angle) * 0.03, Math.sin(angle) * 0.03, -0.012], [Math.cos(angle) * r, Math.sin(angle) * r, 0], 0.011, GUNMETAL, 6);
  }
  p.tube([0, 0, -0.03], [0, 0, 0.012], 0.044, GUNMETAL, 18);
  p.tube([0, 0, 0.012], [0, 0, 0.02], 0.022, BLACK, 18);
  for (const a of [Math.PI / 2, Math.PI * 7 / 6, Math.PI * 11 / 6]) p.ball([Math.cos(a) * 0.032, Math.sin(a) * 0.032, 0.012], 0.005, STEEL);
}

let dials = null;
/** Dial faces (speedometer, hull gauge, RPM tachometer, mirror reflection) on one canvas; null without a DOM. */
function dialAtlas() {
  if (dials !== null) return dials || null;
  const canvas = globalThis.document?.createElement?.('canvas');
  const g = canvas?.getContext?.('2d');
  if (!g || typeof g.arc !== 'function' || typeof g.fillText !== 'function') { dials = false; return null; }
  canvas.width = 1024; canvas.height = 256;
  const face = (x0, label, unit, { start, sweep, marks, labels = [], red = null, redStart = 0 }) => {
    g.save(); g.translate(x0 + 128, 128);
    g.fillStyle = '#0f1412'; g.beginPath(); g.arc(0, 0, 126, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#25332a'; g.lineWidth = 5; g.beginPath(); g.arc(0, 0, 118, 0, Math.PI * 2); g.stroke();
    if (red) { g.strokeStyle = '#b83c28'; g.lineWidth = 14; g.beginPath(); g.arc(0, 0, 106, -start + sweep * redStart, -start + sweep * (redStart + red)); g.stroke(); }
    g.strokeStyle = '#dde6d2';
    for (let i = 0; i <= marks; i++) {
      const a = start - sweep * i / marks, major = i % 2 === 0;
      g.lineWidth = major ? 6 : 3;
      g.beginPath(); g.moveTo(Math.cos(a) * (major ? 92 : 103), -Math.sin(a) * (major ? 92 : 103));
      g.lineTo(Math.cos(a) * 115, -Math.sin(a) * 115); g.stroke();
    }
    g.fillStyle = '#e8f0dc'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 25px sans-serif';
    labels.forEach((text, i) => {
      const a = start - sweep * i / (labels.length - 1);
      g.fillText(text, Math.cos(a) * 70, -Math.sin(a) * 70);
    });
    g.font = 'bold 22px sans-serif'; g.fillText(label, 0, 46);
    if (unit) { g.font = '18px sans-serif'; g.fillStyle = '#9db29c'; g.fillText(unit, 0, 72); }
    // Subtle instrument glass reflection highlight.
    g.fillStyle = 'rgba(220,255,235,0.06)';
    g.beginPath(); g.arc(-32, -44, 72, 0, Math.PI * 2); g.fill();
    g.restore();
  };
  face(0, 'km/h', '', { start: Math.PI * 1.25, sweep: Math.PI * 1.5, marks: 12, labels: ['0', '20', '40', '60', '80', '100', '120'] });
  face(256, 'HULL', '', { start: Math.PI * 7 / 6, sweep: Math.PI * 4 / 3, marks: 8, red: 0.35, redStart: 0 });
  face(512, 'RPM', 'x1000', { start: Math.PI * 1.25, sweep: Math.PI * 1.5, marks: 10, labels: ['0', '1', '2', '3', '4', '5'], red: 0.22, redStart: 0.78 });
  // Mirror glass in neutral values (tinted by the haze): sky, a broken
  // treeline, the road falling away behind and a diagonal glint.
  const sky = g.createLinearGradient(0, 0, 0, 256);
  for (const [at, colour] of [[0, '#c4c6c8'], [0.5, '#f2f2f0'], [0.52, '#67665c'], [1, '#34342c']]) sky?.addColorStop(at, colour);
  g.fillStyle = sky ?? '#c4c6c8'; g.fillRect(768, 0, 256, 256);
  g.fillStyle = '#55584c';
  for (let i = 0; i < 22; i++) g.fillRect(768 + i * 12, 128 - Math.floor(hash(i, 21) * 4) * 7, 12, Math.floor(hash(i, 21) * 4) * 7 + 5);
  g.fillStyle = '#8b887e'; g.beginPath(); g.moveTo(888, 132); g.lineTo(908, 132); g.lineTo(1004, 256); g.lineTo(816, 256); g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.16)'; g.beginPath(); g.moveTo(796, 0); g.lineTo(856, 0); g.lineTo(768, 150); g.lineTo(768, 60); g.closePath(); g.fill();
  dials = new THREE.CanvasTexture(canvas);
  dials.colorSpace = THREE.SRGBColorSpace;
  dials.anisotropy = 4;
  dials.name = 'jeep-dials';
  return dials;
}

/** A flat geometry showing one of the four atlas cells. */
function cell(geometry, index) {
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, (index + uv.getX(i)) / 4);
  return geometry;
}

/**
 * { group, update(row), dispose } for the jeep hull in `team` livery. With the
 * hull `model`, its pintle ring (and an HMG jeep's gun) is redrawn too,
 * following the mount.
 */
export function makeJeepCockpit({ team = 'neutral', model = null } = {}) {
  const scheme = teamScheme(team);
  const map = dialAtlas(), paintWear = wearTexture();
  const materials = {
    solid: new THREE.MeshStandardMaterial({ vertexColors: true, map: paintWear, roughness: 0.7, metalness: 0.2 }),
    dial: new THREE.MeshBasicMaterial({ color: map ? 0xd6d6d0 : 0x303430, map, toneMapped: false }),
    mirror: new THREE.MeshBasicMaterial({ color: map ? 0x9aa6ae : 0x303430, map, toneMapped: false }),
    needle: new THREE.MeshBasicMaterial({ color: 0xff6a2c, toneMapped: false }),
    lamp: new THREE.MeshBasicMaterial({ color: 0x3a120c, toneMapped: false }),
  };
  materials.solid.name = 'cockpit-frame'; materials.dial.name = 'cockpit-displays'; materials.mirror.name = 'cockpit-mirror';
  // The wear map averages below white; lift the paint back to its authored value.
  if (paintWear) materials.solid.color.setScalar(1.28);
  const group = new THREE.Group();
  group.name = 'cockpit-overlay-jeep';
  group.userData.cockpitOverlay = true;
  // An interior is lit by the probe at the eye and gets no silhouette rim: the
  // rim bleached the flat bonnet to grey at its grazing angle (character-light.js).
  group.userData.characterNear = true;

  const body = parts();
  bonnet(body, scheme); frame(body, scheme); cabin(body, scheme); rearBed(body, scheme);
  // Everything on the cowl is authored together and mounted DROP lower.
  const cowl = parts(cabShade);
  lowerFrame(cowl, scheme); dash(cowl, scheme);

  // Gauges: face, chrome bezel and a needle pivoting in the face's own frame.
  const gauge = (x, y, z, radius, index, tilt, name) => {
    const holder = new THREE.Group();
    holder.name = `${name}-gauge`;
    holder.position.set(x, y - DROP, z);
    holder.rotation.x = -tilt;
    const dial = new THREE.Mesh(cell(new THREE.CircleGeometry(radius, 32), index), materials.dial);
    const needle = new THREE.Mesh(new THREE.PlaneGeometry(radius * 0.92, radius * 0.07).translate(radius * 0.36, 0, 0), materials.needle);
    needle.name = `${name}-needle`;
    needle.position.z = 0.003;
    holder.add(dial, needle);
    group.add(holder);
    const normal = [0, Math.sin(tilt), Math.cos(tilt)];
    cowl.ring([x, y + normal[1] * 0.002, z + normal[2] * 0.002], radius, radius * 0.1, CHROME, { normal, segments: 32 });
    return needle;
  };
  // Between the hands: hull gauge left, speedometer centre, RPM tachometer right, warning lamp upper-right.
  const speedNeedle = gauge(-0.4, 1.6645, -0.408, 0.058, 0, 0.45, 'speed');
  const hullNeedle = gauge(-0.502, 1.6465, -0.399, 0.032, 1, 0.45, 'hull');
  const rpmNeedle = gauge(-0.298, 1.6465, -0.399, 0.032, 2, 0.45, 'rpm');
  // Low-hull warning lamp upper-right of the speedometer.
  const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.014, 16), materials.lamp);
  lamp.name = 'hull-lamp';
  lamp.position.set(-0.242, 1.688 - DROP, -0.418);
  lamp.rotation.x = -0.45;
  group.add(lamp);
  cowl.ring([-0.242, 1.688, -0.417], 0.016, 0.004, CHROME, { normal: [0, Math.sin(0.45), Math.cos(0.45)], segments: 18 });

  const glass = new THREE.Mesh(cell(new THREE.PlaneGeometry(0.112, 0.152), 3), materials.mirror);
  glass.name = 'wing-mirror';
  glass.position.set(MIRROR[0], MIRROR[1] - DROP, -0.594);
  // The glass takes the weather: its sky is whatever colour the horizon haze is.
  glass.onBeforeRender = (renderer, scene) => {
    const haze = scene.fog?.color ?? (scene.background?.isColor ? scene.background : null);
    if (haze) materials.mirror.color.copy(haze).lerp(WHITE, 0.1).multiplyScalar(0.42);
  };
  group.add(glass);
  group.add(body.mesh(materials.solid, 'cockpit-overlay-jeep-frame'));
  const lower = cowl.mesh(materials.solid, 'cockpit-overlay-jeep-dash');
  lower.position.y = -DROP;
  group.add(lower);

  const wheel = new THREE.Group();
  wheel.name = 'cockpit-steering-wheel';
  wheel.position.fromArray(JEEP_WHEEL.pivot);
  const rim = parts();
  wheelParts(rim);
  wheel.add(rim.mesh(materials.solid, 'cockpit-overlay-jeep-wheel'));
  group.add(wheel);

  // Ring and gun hang beside the cockpit group's other parts and copy the
  // mount's pose, so they hide with the rest of the dressing.
  const built = (build, name) => {
    const steel = parts();
    build(steel, scheme);
    return steel.mesh(materials.solid, name);
  };
  const mounted = (name, build) => {
    const holder = new THREE.Group();
    holder.name = `cockpit-pintle-${name}`;
    holder.matrixAutoUpdate = false;
    holder.add(built(build, `cockpit-overlay-jeep-${name}`));
    group.add(holder);
    return holder;
  };
  const ring = model?.firstPersonRing ? mounted('ring', pintleRing) : null;
  const gun = model?.firstPersonPintle ? mounted('gun', model.towRound ? towTube : pintleGun) : null;
  const nose = gun && model.towRound ? built(towNose, 'cockpit-overlay-jeep-missile') : null;
  if (nose) gun.add(nose);

  const update = (row, ctx = null) => {
    if (ring) {
      model.turret.updateMatrix();
      ring.matrix.copy(model.turret.matrix);
      ring.matrixWorldNeedsUpdate = true;
    }
    if (gun) {
      model.gun.updateMatrix();
      gun.matrix.multiplyMatrices(model.turret.matrix, model.gun.matrix);
      gun.matrixWorldNeedsUpdate = true;
    }
    if (nose) nose.visible = model.towRound.visible;
    const steer = Number.isFinite(row?.visualSteer) ? THREE.MathUtils.clamp(row.visualSteer, -0.6, 0.6) : 0;
    wheel.rotation.set(JEEP_WHEEL.tilt, 0, -steer * JEEP_WHEEL.spin);
    const kmh = Math.abs(Number.isFinite(row?.speed) ? row.speed : 0) * 3.6;
    speedNeedle.rotation.z = Math.PI * (1.25 - 1.5 * Math.min(1, kmh / JEEP_SPEEDO_MAX));
    const t = Number.isFinite(ctx?.time) ? ctx.time : Number.isFinite(ctx?.clock) ? ctx.clock : 0;
    const rpmFrac = THREE.MathUtils.clamp(0.16 + Math.min(1, kmh / JEEP_SPEEDO_MAX) * 0.72 + Math.sin(t * 28) * 0.015, 0.12, 0.96);
    rpmNeedle.rotation.z = Math.PI * (1.25 - 1.5 * rpmFrac);
    const max = vehicleDef(row?.type ?? row?.kind)?.hp;
    const hull = Number.isFinite(row?.hp) && max > 0 ? THREE.MathUtils.clamp(row.hp / max, 0, 1) : 1;
    hullNeedle.rotation.z = Math.PI * (7 / 6 - 4 / 3 * hull);
    materials.lamp.color.setHex(hull < 0.35 ? 0xff3018 : 0x3a120c);
  };
  update(null);

  return {
    group,
    update,
    dispose() {
      group.removeFromParent();
      group.traverse(object => { if (object.isMesh) object.geometry.dispose(); });
      for (const material of Object.values(materials)) material.dispose();
    },
  };
}
