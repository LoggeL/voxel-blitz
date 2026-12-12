// The belts live in the interpolated ground frame. The contact heights
// only pose the model. They never influence movement, steering or collisions.
import * as THREE from '../../vendor/three.module.js';
import { isSolidBlock } from '../../../../shared/world/blocks.js';
import { VoxelPart } from '../voxel-model/dsl.js';

const ROAD_RADIUS = 0.33, END_RADIUS = 0.31;
const END_Z = 2.36, BEND = 0.40, SOLE = 0.05, ARC_STEPS = 12;
const TURN = Math.PI * 2, DROOP = 0.19, LIFT = 0.16;

export function tankBeltParts() {
  const wheel = new VoxelPart('tank-roadwheel');
  // The face is on +X. The opposite row turns through 180 degrees around Y
  // so both dishes face outwards without reflecting their normals.
  wheel.rounds.lathe({ axis: 'x', at: [0, 0, 0], seg: 10, material: 'rubber', profile: [
    [-0.21, 0], [-0.21, ROAD_RADIUS], [0.20, ROAD_RADIUS], [0.235, 0.26, 1, 'drab'],
    [0.204, 0.16, 0.8, 'dark'], [0.235, 0.105, 1, 'panel'], [0.25, 0],
  ] });
  wheel.rounds.disc({ at: [0.252, 0, 0], normal: [1, 0, 0], r: 0.079, seg: 6, material: 'steel' });
  for (let i = 0; i < 3; i++) {
    const a = i * TURN / 3;
    wheel.rounds.disc({ at: [0.233, 0.207 * Math.cos(a), 0.207 * Math.sin(a)],
      normal: [1, 0, 0], r: 0.034, seg: 5, material: i === 0 ? 'brass' : 'dark' });
  }
  const pulley = new VoxelPart('tank-return');
  pulley.rounds.lathe({ axis: 'x', at: [0, 0, 0], seg: 10, material: 'gunmetal', profile: [
    [-0.23, 0], [-0.23, END_RADIUS], [0.23, END_RADIUS, 1, 'steel'],
    [0.24, 0.265, 1, 'dark'], [0.21, 0.13, 0.76, 'drab'], [0.26, 0.09], [0.26, 0],
  ] });
  pulley.rounds.disc({ at: [0.262, 0, 0], normal: [1, 0, 0], r: 0.083, seg: 6, material: 'steel' });
  for (let i = 0; i < 6; i++) {
    const a = i * TURN / 6;
    pulley.rounds.disc({ at: [0.236, 0.2 * Math.cos(a), 0.2 * Math.sin(a)],
      normal: [1, 0, 0], r: 0.052, seg: 5, material: 'exhaust' });
  }
  // Local Z is one pitch. The pad spans two neighbouring pins, the outer
  // raised rib leaves a distinct rhythm even at the chase camera distance.
  const cleat = new VoxelPart('tank-cleat');
  cleat.rounds.box({ min: [-0.292, -0.015, -0.505], max: [0.292, 0.036, 0.505], bevel: 0, material: 'rubber' });
  cleat.rounds.box({ min: [-0.325, -SOLE, -0.22], max: [0.325, -0.014, 0.22], bevel: 0, material: 'interior' });
  return { wheel, pulley, cleat };
}

// Sample wheel-height residuals after the main hull fit, in the same YXZ
// order as VehicleView. A missing column lets the wheel hang over the gap.
function sampleSupport(getBlock, root, target, halfTrack, stations) {
  const { position, rotation } = root;
  const sy = Math.sin(rotation.y), cy = Math.cos(rotation.y);
  const sp = Math.sin(rotation.x), cp = Math.cos(rotation.x);
  const sr = Math.sin(rotation.z), cr = Math.cos(rotation.z);
  const field = getBlock.groundField?.();
  for (let i = 0; i < target.length; i++) {
    const x = i < stations.length ? -halfTrack : halfTrack, z = stations[i % stations.length];
    const expected = position.y + x * sr * cp - z * sp;
    const dz = x * sr * sp + z * cp;
    const wx = position.x + x * cr * cy + dz * sy, wz = position.z - x * cr * sy + dz * cy;
    const bx = Math.floor(wx), bz = Math.floor(wz);
    const top = Math.floor(expected + 0.55);
    target[i] = -DROOP;
    for (let y = top; y >= Math.max(0, top - 2); y--) {
      if (!isSolidBlock(getBlock(bx, y, bz))) continue;
      const h = field && field.topY(bx, bz) === y ? field.surfaceY(wx, wz) : y + 1;
      if (!Number.isFinite(h)) break;
      const difference = (h - expected) / Math.max(0.5, cr * cp);
      target[i] = Math.abs(difference) < 0.018 ? 0 : Math.max(-DROOP, Math.min(LIFT, difference));
      break;
    }
  }
}

function makeSuspension(halfTrack, stations) {
  const count = stations.length;
  const probes = [-END_Z, ...stations, END_Z];
  const travel = new Float64Array(2 * count), ends = new Float64Array(4), target = new Float64Array(2 * probes.length);
  const last = new THREE.Vector3(Infinity, Infinity, Infinity);
  let age = 1, pitch = 0, roll = 0, yaw = 0;
  return {
    travel, ends, heave: 0, pitch: 0, roll: 0, dirty: true,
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
        sampleSupport(getBlock, root, target, halfTrack, probes);
      }
      // Climb promptly on contact, ease back down into depressions.
      const rise = 1 - Math.exp(-dt * 45), fall = 1 - Math.exp(-dt * 23);
      let height = 0, lean = 0, tilt = 0;
      for (let i = 0; i < target.length; i++) {
        const side = i < probes.length ? 0 : 1, j = i % probes.length;
        const end = j === 0 || j === count + 1;
        const values = end ? ends : travel;
        const index = end ? side * 2 + (j ? 1 : 0) : side * count + j - 1;
        // A belt bridges short steps, but one side must never drag the other.
        const h = target[i] * 0.7 + 0.15 * (target[j ? i - 1 : i] + target[j <= count ? i + 1 : i]);
        const d = h - values[index];
        if (d !== 0) {
          this.dirty = true;
          values[index] = Math.abs(d) < 0.0004 ? h : values[index] + d * (d > 0 ? rise : fall);
        }
        if (end) continue;
        height += values[index];
        lean += side ? values[index] : -values[index];
        tilt += j <= count / 2 ? values[index] : -values[index];
      }
      this.heave = height / travel.length;
      this.roll = lean / (travel.length * halfTrack);
      this.pitch = tilt / (travel.length * stations[count - 1]);
      return this;
    },
  };
}

// A closed polyline with a cumulative distance at each knot. Reuse its
// storage for both sides. Walking it once avoids a search per link per frame.
function makeBeltPath(stations) {
  const size = stations.length * 2 + ARC_STEPS * 2 + 3;
  const z = new Float64Array(size), y = new Float64Array(size), length = new Float64Array(size);
  const bendZ = [], bendY = [];
  for (let i = 0; i <= ARC_STEPS; i++) {
    bendZ.push(BEND * Math.sin(i * Math.PI / ARC_STEPS));
    bendY.push(BEND * Math.cos(i * Math.PI / ARC_STEPS));
  }
  let n = 0;
  function point(zi, yi) {
    z[n] = zi; y[n] = yi;
    if (n) length[n] = length[n - 1] + Math.hypot(zi - z[n - 1], yi - y[n - 1]);
    n++;
  }
  function fit(travel, start, front, rear) {
    n = 0;
    for (let i = 0; i < stations.length; i++) point(stations[i], SOLE + travel[start + i]);
    for (let i = 0; i <= ARC_STEPS; i++) point(END_Z + bendZ[i], rear - bendY[i]);
    for (let i = stations.length - 1; i >= 0; i--) {
      point(stations[i], SOLE + 2 * BEND + Math.max(0, travel[start + i]) - 0.015);
    }
    for (let i = 0; i <= ARC_STEPS; i++) point(-END_Z - bendZ[i], front + bendY[i]);
    point(z[0], y[0]);
    return length[n - 1];
  }
  return { z, y, length, fit };
}

export function mountTankBelts(kit, parts, halfTrack, stations, links) {
  const count = stations.length;
  const instances = (part, size, name) => {
    const transforms = Array.from({ length: 2 * size }, (_, i) => ({ position: [i < size ? -halfTrack : halfTrack, 0, 0] }));
    const mesh = kit.instances(kit.group, part, transforms, name);
    // Initial matrices are placeholders. Leave room for full suspension travel.
    mesh.boundingSphere.set(new THREE.Vector3(0, 0.5, 0), 3.4);
    return mesh;
  };
  const wheels = instances(parts.wheel, count, 'tank-roadwheels');
  const pulleys = instances(parts.pulley, 2, 'tank-returns');
  const cleats = instances(parts.cleat, links, 'tank-track-cleats');
  const matrix = new THREE.Matrix4(), travel = [0, 0];
  const suspension = makeSuspension(halfTrack, stations);
  const path = makeBeltPath(stations);
  const perimeter = path.fit(suspension.travel, 0, SOLE + BEND, SOLE + BEND);

  function disc(mesh, index, angle, side, height, z) {
    const s = Math.sin(angle), c = Math.cos(angle);
    matrix.set(side, 0, 0, side * halfTrack, 0, c, -s * side, height, 0, s, c * side, z, 0, 0, 0, 1);
    mesh.setMatrixAt(index, matrix);
  }
  function pose(belt, distance) {
    const side = belt ? 1 : -1, start = belt * count;
    const heights = suspension.travel;
    travel[belt] += distance;
    for (let i = 0; i < count; i++) {
      disc(wheels, start + i, -travel[belt] / ROAD_RADIUS + i * 0.7, side,
        SOLE + 0.036 + ROAD_RADIUS + heights[start + i], stations[i]);
    }
    const front = SOLE + BEND + suspension.ends[belt * 2], rear = SOLE + BEND + suspension.ends[belt * 2 + 1];
    disc(pulleys, belt * 2, -travel[belt] / END_RADIUS, side, front, -END_Z);
    disc(pulleys, belt * 2 + 1, -travel[belt] / END_RADIUS, side, rear, END_Z);

    const span = path.fit(heights, start, front, rear), pitch = span / links;
    let offset = ((travel[belt] % perimeter) / perimeter + 1) % 1 * span;
    let segment = 1, prevY = 0, prevZ = 0;
    for (let i = 0; i <= links; i++) {
      if (offset >= span) { offset -= span; segment = 1; }
      while (offset > path.length[segment]) segment++;
      const a = segment - 1, b = segment;
      const w = (offset - path.length[a]) / (path.length[b] - path.length[a]);
      const y = path.y[a] + (path.y[b] - path.y[a]) * w;
      const z = path.z[a] + (path.z[b] - path.z[a]) * w;
      if (i) {
        const dy = y - prevY, dz = z - prevZ, inv = 1 / Math.hypot(dy, dz);
        // Chord along Z, inward normal along Y. Adjacent pins stay coincident
        // through a bend, instead of opening a gap between rotating blocks.
        matrix.set(1, 0, 0, side * halfTrack, 0, dz * inv, dy, (y + prevY) / 2,
          0, -dy * inv, dz, (z + prevZ) / 2, 0, 0, 0, 1);
        cleats.setMatrixAt(belt * links + i - 1, matrix);
      }
      prevY = y; prevZ = z;
      offset += pitch;
    }
  }

  function animateTracks(left = 0, right = 0) {
    if (!Number.isFinite(left)) left = 0;
    if (!Number.isFinite(right)) right = 0;
    if (!suspension.dirty && !left && !right) return;
    if (suspension.dirty || left) pose(0, left);
    if (suspension.dirty || right) pose(1, right);
    wheels.instanceMatrix.needsUpdate = pulleys.instanceMatrix.needsUpdate = cleats.instanceMatrix.needsUpdate = true;
    suspension.dirty = false;
  }
  animateTracks();
  return { wheels, cleats, animateTracks, suspension, perimeter };
}
