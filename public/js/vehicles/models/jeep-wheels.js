// Jeep & AT Jeep running gear: deep-dish military beadlock wheels with lug
// bolts, lightening holes, locking hubs and staggered mud-terrain tread blocks,
// matching spare wheel with tailgate carrier bracket, and optional per-wheel
// ground-hugging suspension (same presentation-only pattern as tank-tracks.js).
import * as THREE from '../../vendor/three.module.js';
import { isSolidBlock } from '../../../../shared/world/blocks.js';
import { VoxelPart } from '../voxel-model/dsl.js';

export const JEEP_WHEELS = Object.freeze([
  { x: -0.94, z: -1.18, front: true }, { x: 0.94, z: -1.18, front: true },
  { x: -0.94, z: 1.16, front: false }, { x: 0.94, z: 1.16, front: false },
]);
export const JEEP_WHEEL_RADIUS = 0.45;

const TAU = Math.PI * 2;
const DROOP = 0.14;
const LIFT = 0.13;

/** Mirror a near-half lathe profile (t < 0) to a symmetric closed profile. */
function mirrorProfile(side) {
  const mirrored = side.map(([t, r, ao], i) => [-t, r, ao, side[Math.max(0, i - 1)][3]]).reverse();
  return [...side, ...mirrored];
}

/**
 * Staggered mud-terrain tread blocks round a tyre along `axis` ('x' for road
 * wheels, 'z' for the rear-mounted spare). An even `count` keeps the wheel's
 * bounding box centred on its axle (< 1 mm wobble).
 */
function mudTread(rounds, { at = [0, 0, 0], axis = 'x', inner, outer, count, half, gap = 0.024, material = 'rubber', tag = null, singleRow = false }) {
  const pitch = TAU / count;
  const w = outer * pitch * 0.34;
  const [cx, cy, cz] = at;
  const offset = axis === 'x' ? cx : cz;
  const rows = singleRow ? [[0, -half, half]] : [[0, -half, -gap / 2], [1, gap / 2, half]];
  for (const [row, lo, hi] of rows) {
    for (let i = 0; i < count; i++) {
      const a = (i + row * 0.5) * pitch;
      const c = Math.cos(a), s = Math.sin(a);
      // round.js prisms: axis 'x' -> polygon in (y, z); axis 'z' -> polygon in (x, y).
      const p = axis === 'x'
        ? (r, o) => [cy + c * r - s * o, cz + s * r + c * o]
        : (r, o) => [cx + c * r - s * o, cy + s * r + c * o];
      rounds.prism({
        axis,
        polygon: [p(inner, -w), p(outer, -w * 0.78), p(outer, w * 0.78), p(inner, w)],
        range: [offset + lo, offset + hi],
        material,
        tag,
      });
    }
  }
}

/**
 * Deep-dish military road wheel in true metres (axle along X, symmetric left
 * and right faces so both sides present outward hubs without flipping axles).
 */
export function buildJeepWheelPart(detailed) {
  const wheel = new VoxelPart('jeep-wheel', { grid: [0, 0.1, 0.1] });
  const r = wheel.rounds;
  const tyreR = detailed ? JEEP_WHEEL_RADIUS - 0.018 : JEEP_WHEEL_RADIUS;
  const profile = mirrorProfile([
    [-0.198, 0, 1, 'gunmetal'],
    [-0.198, 0.068, 1, 'steel'],
    [-0.125, 0.102, 0.82, 'drab'],
    [-0.132, 0.288, 0.96, 'drab'],
    [-0.188, 0.312, 1.0, 'gunmetal'],
    [-0.200, 0.372, 0.96, 'rubber'],
    [-0.176, tyreR, 1.0, 'rubber'],
  ]);
  r.lathe({ at: [0, 0, 0], axis: 'x', seg: detailed ? 12 : 16, material: 'rubber', profile });
  if (detailed) {
    for (const side of [-1, 1]) {
      const n = [side, 0, 0];
      // 5 lug nuts around the hub collar (one brass accent like the tank roadwheel)
      // plus 5 dark lightening holes stamped into the deep-dish drab rim.
      for (let i = 0; i < 5; i++) {
        const a = i * TAU / 5;
        r.disc({
          at: [side * 0.128, 0.138 * Math.cos(a), 0.138 * Math.sin(a)],
          normal: n,
          r: 0.020,
          seg: 6,
          material: i === 0 ? 'brass' : 'steel',
        });
        const b = a + TAU / 10;
        r.disc({
          at: [side * 0.133, 0.222 * Math.cos(b), 0.222 * Math.sin(b)],
          normal: n,
          r: 0.026,
          seg: 6,
          material: 'exhaust',
        });
      }
    }
    // 8 staggered pairs (16 beefy mud-terrain lugs) reaching exact JEEP_WHEEL_RADIUS.
    mudTread(r, { inner: JEEP_WHEEL_RADIUS - 0.036, outer: JEEP_WHEEL_RADIUS, count: 8, half: 0.178 });
  }
  // Charred tyres stay under the wreck so the hull settles onto them.
  wheel.userData.breaks = false;
  return wheel;
}

/**
 * Tailgate-mounted spare wheel matching the road wheels' deep-dish beadlock
 * craft, bolted onto a steel carrier bracket (all tagged 'spare').
 */
export function dressSpareWheel(hull, detailed) {
  const r = hull.rounds;
  const tag = 'spare';
  const cx = 0.4, cy = 1.1, cz = 2.115;
  const outerR = 0.36;
  const tyreR = detailed ? outerR - 0.020 : outerR;
  // Asymmetric profile: flat back against tailgate, full deep-dish rim & hub on +Z.
  const profile = [
    [-0.095, 0, 0.6, 'dark'],
    [-0.095, 0.255, 0.7, 'rubber'],
    [-0.088, tyreR, 0.9, 'rubber'],
    [0.086, tyreR, 1.0, 'rubber'],
    [0.098, 0.285, 0.96, 'rubber'],
    [0.092, 0.232, 1.0, 'gunmetal'],
    [0.062, 0.198, 0.86, 'drab'],
    [0.058, 0.092, 0.74, 'drab'],
    [0.090, 0.076, 0.88, 'dark'],
    [0.098, 0.054, 1.0, 'steel'],
    [0.098, 0, 1.0, 'steel'],
  ];
  r.lathe({ at: [cx, cy, cz], axis: 'z', seg: detailed ? 12 : 14, material: 'rubber', tag, profile });
  // Sturdy steel tailgate carrier bracket & mounting hub.
  r.box({ min: [cx - 0.14, cy - 0.08, 1.985], max: [cx + 0.14, cy + 0.08, 2.025], bevel: 0, material: 'gunmetal', tag });
  r.tube({ points: [[cx, cy, 1.99], [cx, cy, 2.06]], r: 0.055, seg: 6, caps: false, material: 'gunmetal', tag });
  if (detailed) {
    // Center lock nut + 5 lug bolts (1 brass) + 5 ventilation cutouts facing +Z.
    r.disc({ at: [cx, cy, cz + 0.100], normal: [0, 0, 1], r: 0.044, seg: 6, material: 'gunmetal', tag });
    for (let i = 0; i < 5; i++) {
      const a = i * TAU / 5;
      r.disc({ at: [cx + 0.112 * Math.cos(a), cy + 0.112 * Math.sin(a), cz + 0.064], normal: [0, 0, 1], r: 0.017, seg: 6, material: i === 0 ? 'brass' : 'steel', tag });
      const b = a + TAU / 10;
      r.disc({ at: [cx + 0.168 * Math.cos(b), cy + 0.168 * Math.sin(b), cz + 0.066], normal: [0, 0, 1], r: 0.026, seg: 6, material: 'exhaust', tag });
    }
    mudTread(r, { at: [cx, cy, cz], axis: 'z', inner: outerR - 0.034, outer: outerR, count: 8, half: 0.084, singleRow: true, tag });
  }
}

// Sample terrain residuals under the four wheel contacts (presentation only).
function sampleWheelSupport(getBlock, root, target) {
  const { position, rotation } = root;
  const sy = Math.sin(rotation.y), cy = Math.cos(rotation.y);
  const sp = Math.sin(rotation.x), cp = Math.cos(rotation.x);
  const sr = Math.sin(rotation.z), cr = Math.cos(rotation.z);
  const field = getBlock.groundField?.();
  for (let i = 0; i < JEEP_WHEELS.length; i++) {
    const { x, z } = JEEP_WHEELS[i];
    const expected = position.y + x * sr * cp - z * sp;
    const dz = x * sr * sp + z * cp;
    const wx = position.x + x * cr * cy + dz * sy;
    const wz = position.z - x * cr * sy + dz * cy;
    const bx = Math.floor(wx), bz = Math.floor(wz);
    const top = Math.floor(expected + 0.55);
    target[i] = -DROOP;
    for (let y = top; y >= Math.max(0, top - 2); y--) {
      if (!isSolidBlock(getBlock(bx, y, bz))) continue;
      const h = field && field.topY(bx, bz) === y ? field.surfaceY(wx, wz) : y + 1;
      if (!Number.isFinite(h)) break;
      const diff = (h - expected) / Math.max(0.5, cr * cp);
      target[i] = Math.abs(diff) < 0.018 ? 0 : Math.max(-DROOP, Math.min(LIFT, diff));
      break;
    }
  }
}

/**
 * Independent 4-wheel suspension sampler for VehicleView (`model.wheelSuspension`):
 * keeps travel at zero until updated with a live `getBlock` world sampler.
 */
export function makeJeepWheelSuspension() {
  const travel = new Float64Array(JEEP_WHEELS.length);
  const target = new Float64Array(JEEP_WHEELS.length);
  const last = new THREE.Vector3(Infinity, Infinity, Infinity);
  let age = 1, pitch = 0, roll = 0, yaw = 0;
  return {
    travel, heave: 0, pitch: 0, roll: 0, dirty: false,
    update(getBlock, root, dt) {
      age += dt;
      if (typeof getBlock !== 'function') {
        target.fill(0);
        age = 1;
      } else if (age >= 0.2 || (age >= 1 / 30 && (last.distanceToSquared(root.position) > 0.0004 ||
          Math.abs(yaw - root.rotation.y) + Math.abs(roll - root.rotation.z) + Math.abs(pitch - root.rotation.x) > 0.005))) {
        age = 0;
        last.copy(root.position);
        pitch = root.rotation.x; roll = root.rotation.z; yaw = root.rotation.y;
        sampleWheelSupport(getBlock, root, target);
      }
      const rise = 1 - Math.exp(-dt * 40), fall = 1 - Math.exp(-dt * 20);
      let height = 0, lean = 0, tilt = 0;
      for (let i = 0; i < JEEP_WHEELS.length; i++) {
        const d = target[i] - travel[i];
        if (d !== 0) {
          this.dirty = true;
          travel[i] = Math.abs(d) < 0.0004 ? target[i] : travel[i] + d * (d > 0 ? rise : fall);
        }
        height += travel[i];
        lean += JEEP_WHEELS[i].x > 0 ? travel[i] : -travel[i];
        tilt += JEEP_WHEELS[i].front ? travel[i] : -travel[i];
      }
      this.heave = height / 4;
      this.roll = lean / (4 * 0.94);
      this.pitch = tilt / (4 * 1.17);
      return this;
    },
  };
}
