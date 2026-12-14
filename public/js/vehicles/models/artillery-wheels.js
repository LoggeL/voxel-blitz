// Heavy 6x6 off-road wheels, animated telescopic elevation rams and ground-contact
// suspension for the rocket artillery truck (`artillery`). Authored in true metres
// for the `round` geometry profile; `?vehgeo=0` stays in artillery.js unchanged.
import * as THREE from '../../vendor/three.module.js';
import { isSolidBlock } from '../../../../shared/world/blocks.js';
import { VoxelPart } from '../voxel-model/dsl.js';

const TURN = Math.PI * 2;
const DROOP = 0.11, LIFT = 0.10;

/**
 * Heavy military 6x6 off-road tire (radius 0.55 m, width 0.48 m) with its deep
 * dished face on +X (left wheels rotate 180° around Y so all six dishes face out):
 * staggered radial off-road tread lugs, beadlock rim, bolted planetary hub cap and
 * central tire inflation (CTIS) valve boss. Even lug counts keep the wheel centered
 * within 0.000 m on its axle.
 */
export function artilleryWheelPart(radius, detailed) {
  const wheel = new VoxelPart('artillery-wheel');
  const g = wheel.rounds;
  const r = detailed ? radius - 0.024 : radius;
  const seg = detailed ? 12 : 14;
  // Inner brake drum on -X, bulged sidewall + beadlock + deep drab dish + planetary hub on +X.
  g.lathe({
    at: [0, 0, 0], axis: 'x', seg, material: 'rubber',
    profile: [
      [-0.21, 0, 0.7, 'dark'],
      [-0.215, r, 1, 'rubber'],
      [0.215, r, 1, 'rubber'],
      [0.236, 0.35, 0.9, 'dark'],
      [0.19, 0.31, 0.8, 'drab'],
      [0.165, 0.18, 0.78, 'drab'],
      [0.235, 0.14, 0.95, 'gunmetal'],
      [0.25, 0, 1, 'panel'],
    ],
  });
  // Central CTIS cap + bolted hub detail on the +X face.
  g.disc({ at: [0.252, 0, 0], normal: [1, 0, 0], r: 0.068, seg: 6, material: 'steel' });
  const bolts = detailed ? 6 : 4;
  for (let i = 0; i < bolts; i++) {
    const a = i * TURN / bolts;
    const c = Math.cos(a), s = Math.sin(a);
    // Lug nuts around the recessed drab dish; one brass CTIS valve accent like Tank roadwheels.
    g.disc({ at: [0.198, 0.235 * c, 0.235 * s], normal: [1, 0, 0], r: 0.032, seg: 5, material: i === 0 ? 'brass' : 'steel' });
  }
  if (detailed) {
    // Central tire inflation hose stub from hub cap out to the rim bead.
    g.tube({ points: [[0.246, 0.06, 0], [0.225, 0.29, 0.04]], r: 0.014, seg: 4, caps: false, material: 'dark' });
    // 8 even-count staggered radial tread pairs (16 blocks) reaching exact `radius` (0.550 m).
    const count = 8;
    const pitch = TURN / count;
    const halfW = radius * pitch * 0.27;
    const inner = radius - 0.034;
    for (const [row, x0, x1] of [[0, -0.215, -0.022], [1, 0.022, 0.215]]) {
      for (let i = 0; i < count; i++) {
        const a = (i + row * 0.5) * pitch;
        const c = Math.cos(a), s = Math.sin(a);
        const p = (rad, off) => [c * rad - s * off, s * rad + c * off];
        g.prism({
          axis: 'x',
          polygon: [p(inner, -halfW), p(radius, -halfW * 0.80), p(radius, halfW * 0.80), p(inner, halfW)],
          range: [x0, x1],
          material: 'rubber',
        });
      }
    }
  }
  // Charred tires stay on the wreck: the hull settles onto them.
  wheel.userData.breaks = false;
  return wheel;
}

/**
 * Telescopic hydraulic elevation ram authored along local +Y from 0 (turntable base pin)
 * to 1 (pod clevis pin). Instanced twice (left & right) under the turntable and oriented/scaled
 * smoothly in animate() to track the live launcher pod elevation from 0° stowed to 80° elevated.
 */
export function artilleryRamPart() {
  const ram = new VoxelPart('artillery-ram');
  ram.rounds.lathe({
    at: [0, 0, 0], axis: 'y', seg: 8, material: 'gunmetal',
    profile: [
      [0.00, 0, 0.7, 'dark'],
      [0.02, 0.088, 1, 'gunmetal'],
      [0.52, 0.088, 1, 'gunmetal'],
      [0.53, 0.102, 1, 'hazard'],
      [0.58, 0.102, 1, 'dark'],
      [0.59, 0.048, 1, 'steel'],
      [0.97, 0.048, 1, 'steel'],
      [1.00, 0, 0.8, 'dark'],
    ],
  });
  ram.userData.breaks = true;
  return ram;
}

/** Optional per-wheel ground-contact residual sampler (mirrors tank-tracks.js). */
function makeWheelSuspension(wheelSpecs) {
  const count = wheelSpecs.length;
  const travel = new Float64Array(count), target = new Float64Array(count);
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
        const { position, rotation } = root;
        const sy = Math.sin(rotation.y), cy = Math.cos(rotation.y);
        const sp = Math.sin(rotation.x), cp = Math.cos(rotation.x);
        const sr = Math.sin(rotation.z), cr = Math.cos(rotation.z);
        const field = getBlock.groundField?.();
        for (let i = 0; i < count; i++) {
          const { x, z } = wheelSpecs[i];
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
            const diff = (h - expected) / Math.max(0.5, cr * cp);
            target[i] = Math.abs(diff) < 0.018 ? 0 : Math.max(-DROOP, Math.min(LIFT, diff));
            break;
          }
        }
      }
      const rise = 1 - Math.exp(-dt * 42), fall = 1 - Math.exp(-dt * 22);
      let height = 0, lean = 0, tilt = 0;
      for (let i = 0; i < count; i++) {
        const d = target[i] - travel[i];
        if (d !== 0) {
          this.dirty = true;
          travel[i] = Math.abs(d) < 0.0004 ? target[i] : travel[i] + d * (d > 0 ? rise : fall);
        }
        height += travel[i];
        lean += wheelSpecs[i].x > 0 ? travel[i] : -travel[i];
        tilt += wheelSpecs[i].z < 0 ? travel[i] : -travel[i];
      }
      this.heave = height / count;
      this.roll = lean / (count * 1.1);
      this.pitch = tilt / (count * 2.5);
      return this;
    },
  };
}

/**
 * Mount the six instanced off-road wheels under `group` and return the wheel mesh,
 * per-wheel pose updater and optional `wheelSuspension` sampler. Left wheels turn
 * 180° around Y so all six dished faces point outward without reflecting normals.
 */
export function mountArtilleryWheels(kit, group, wheelPart, wheelSpecs, radius, outwardFaces) {
  const wheelTransforms = wheelSpecs.map(w => ({ position: [w.x, radius + 0.02, w.z], ...w }));
  const wheels = kit.instances(group, wheelPart, wheelTransforms, 'artillery-wheels');
  const suspension = outwardFaces ? makeWheelSuspension(wheelSpecs) : null;
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ'), unit = new THREE.Vector3(1, 1, 1);
  let spin = 0, steer = 0;

  const write = () => {
    wheelTransforms.forEach((transform, i) => {
      const lift = suspension ? suspension.travel[i] : 0;
      position.set(transform.position[0], transform.position[1] + lift, transform.position[2]);
      const steerYaw = transform.front ? -steer : 0;
      if (outwardFaces && transform.x < 0) {
        quaternion.setFromEuler(euler.set(-spin, steerYaw + Math.PI, 0, 'YXZ'));
      } else {
        quaternion.setFromEuler(euler.set(spin, steerYaw, 0, 'YXZ'));
      }
      matrix.compose(position, quaternion, unit);
      wheels.setMatrixAt(i, matrix);
    });
    wheels.instanceMatrix.needsUpdate = true;
    if (suspension) suspension.dirty = false;
  };
  write();

  const updateWheels = (dt, speed = 0, visualSteer = 0) => {
    const lastSpin = spin, lastSteer = steer;
    if (dt > 0 && Number.isFinite(speed)) spin = (spin - speed * dt / radius) % TURN;
    steer = Number.isFinite(visualSteer) ? Math.max(-0.6, Math.min(0.6, visualSteer)) : 0;
    if (spin !== lastSpin || steer !== lastSteer || suspension?.dirty) write();
  };

  return { wheels, updateWheels, wheelSuspension: suspension };
}

/**
 * Mount the twin hydraulic elevation rams under `turntable` (in turntable-local
 * space, so they slew with the launcher automatically) and return a zero-alloc
 * updater that connects the turntable base pins to the pod's underside clevis pins
 * for any pod pitch angle.
 */
export function mountArtilleryRams(kit, turntable, ramPart, basePivot, podPivot) {
  const RAM_X = 0.92;
  // Base pin on turntable subframe (hull coords -> turntable local).
  const baseLocal = [0, 1.36 - basePivot[1], 1.68 - basePivot[2]];
  // Pod underside clevis pin relative to podPivot when stowed (pitch = 0).
  const podOffset = [0, 1.50 - podPivot[1], 0.78 - podPivot[2]];
  const pivotLocal = [podPivot[0] - basePivot[0], podPivot[1] - basePivot[1], podPivot[2] - basePivot[2]];

  const transforms = [-1, 1].map(side => ({ position: [side * RAM_X, baseLocal[1], baseLocal[2]], side }));
  const rams = kit.instances(turntable, ramPart, transforms, 'artillery-rams');
  // Leave room in the bounding sphere for full elevation travel (0°..80°).
  rams.boundingSphere.set(new THREE.Vector3(0, 1.2, -0.7), 2.5);

  const up = new THREE.Vector3(0, 1, 0);
  const start = new THREE.Vector3(), end = new THREE.Vector3(), dir = new THREE.Vector3();
  const quat = new THREE.Quaternion(), scale = new THREE.Vector3(), mat = new THREE.Matrix4();
  let lastPitch = NaN;

  const updateRams = (pitch = 0) => {
    const p = Number.isFinite(pitch) ? pitch : 0;
    if (Math.abs(p - lastPitch) < 1e-4) return;
    lastPitch = p;
    const cp = Math.cos(p), sp = Math.sin(p);
    // Rotate podOffset around +X (matching launcher.rotation.x = pitch).
    const tipY = pivotLocal[1] + podOffset[1] * cp - podOffset[2] * sp;
    const tipZ = pivotLocal[2] + podOffset[1] * sp + podOffset[2] * cp;
    for (let i = 0; i < 2; i++) {
      const x = transforms[i].side * RAM_X;
      start.set(x, baseLocal[1], baseLocal[2]);
      end.set(x, tipY, tipZ);
      dir.subVectors(end, start);
      const len = Math.max(0.25, dir.length());
      dir.divideScalar(len);
      quat.setFromUnitVectors(up, dir);
      scale.set(1, len, 1);
      mat.compose(start, quat, scale);
      rams.setMatrixAt(i, mat);
    }
    rams.instanceMatrix.needsUpdate = true;
  };
  updateRams(0);

  return { rams, updateRams };
}
