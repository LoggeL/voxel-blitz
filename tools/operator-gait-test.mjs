import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { AvatarRoster } from '../public/js/avatar/avatar-roster.js';
import { makeAvatar, resetAvatarPose, updateAvatarStancePose, disposeAvatar } from '../public/js/avatar/avatar.js';
import { pointPlayerDistance } from '../shared/player-hitboxes.js';
import { PHYSICS } from '../shared/player-movement.js';

const previous = globalThis.document;
globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, {
  get: (object, key) => object[key] ?? (() => {}),
}) }) };
const world = part => part.getWorldPosition(new THREE.Vector3());
const av = makeAvatar('gait', 'Gait');
const left = av.lLeg.userData.joints, right = av.rLeg.userData.joints;
const half = Math.PI / 2;
function pose(phase, { stride = 1, forward = 1, side = 0, crouch = false, air = 0, fallSpeed = 0 } = {}) {
  av.runPhase = phase;
  av.crouchPose = Number(crouch);
  Object.assign(av.motion, { forward, side, air, fallSpeed });
  updateAvatarStancePose(av, { stride, swing: Math.sin(phase) * stride });
  av.group.updateMatrixWorld(true);
}
let samples = 0, steps = 0;
try {
  // Contacts alternate at the two shared footstep phase crossings.
  pose(half);
  assert.ok(world(left.boot).z < -0.18 && world(right.boot).y > 0.25, 'left strike and right heel recovery');
  pose(3 * half);
  assert.ok(world(right.boot).z < -0.18 && world(left.boot).y > 0.25, 'right strike and left heel recovery');
  pose(half, { forward: -1 });
  assert.ok(world(left.boot).z > 0.14, 'backpedal lands behind the hip');
  pose(half, { forward: 0, side: 1 });
  const strafeX = world(left.boot).x;
  pose(half, { forward: 0, side: -1 });
  assert.ok(strafeX - world(left.boot).x > 0.05, 'lateral placement follows strafe direction');
  av.motionSeeded = true;
  pose(half, { forward: 0.06 });
  const braking = world(left.boot);
  pose(half, { forward: -0.06 });
  assert.ok(world(left.boot).distanceTo(braking) < 0.05, 'direction change eases through the hips');
  pose(0, { air: 1 });
  const tucked = world(left.boot);
  assert.ok(tucked.y > world(right.boot).y + 0.04, 'jump tucks the leading knee');
  pose(0, { air: 1, fallSpeed: 8 });
  assert.ok(world(left.boot).y < tucked.y - 0.05, 'the leading foot extends on descent');

  for (const gait of [{}, { stride: 0.5 }, { forward: -1 }, { forward: 0, side: 1 },
    { forward: 0.8, side: -0.6 }, { stride: 0.4, crouch: true }]) {
    const player = { x: 0, y: 0, z: 0, moveSpeed: (gait.stride ?? 1) * 5.8, crouch: gait.crouch };
    for (let frame = 0; frame < 96; frame++) {
      pose(frame * Math.PI / 48, gait);
      for (const { thigh, knee, boot } of [left, right]) {
        const hip = world(thigh), joint = world(knee), foot = world(boot);
        for (const length of [hip.distanceTo(joint), joint.distanceTo(foot)]) {
          assert.ok(Math.abs(length - 0.325) < 1e-8, 'IK keeps segment length');
        }
        for (const point of [joint, foot]) {
          assert.ok(pointPlayerDistance(point.toArray(), player) < 0.001, 'joint stays inside the combat envelope');
        }
        for (const z of [-0.19, 0.06]) {
          const sole = boot.localToWorld(new THREE.Vector3(0, -0.068, z));
          assert.ok(sole.y > -0.001, 'toe and heel clear the floor');
        }
        samples++;
      }
    }
  }
  resetAvatarPose(av);
  for (const leg of [av.lLeg, av.rLeg]) {
    assert.equal(Math.abs(leg.rotation.z), 0, 'reset clears side step');
    assert.ok(leg.userData.joints.boot.quaternion.angleTo(new THREE.Quaternion()) < 1e-7, 'reset levels the sole');
  }

  // Check real roster motion in world space with the same phase that emits
  // sound. The ground foot should stay in place as the player runs past it.
  for (const hz of [30, 60, 120]) for (const moveSpeed of [PHYSICS.walk, PHYSICS.sprint]) {
    const remote = { id: 'mover', name: 'Remote', x: 0, y: 1, z: 0, yaw: 0.6, pitch: 0, weapon: 0,
      state: 'alive', grounded: true, moveSpeed };
    const rows = new Map([[remote.id, remote]]);
    let planted = null, start, phase, contacts = 0;
    const roster = new AvatarRoster({ scene: new THREE.Scene(), footstep: (_row, _volume, avatar) => {
      phase = Math.sin(avatar.runPhase) > 0 ? half : 3 * half;
      planted = (phase === half ? avatar.lLeg : avatar.rLeg).userData.joints.boot;
      start = null;
    } });
    try {
      for (let tick = 0; tick < hz * 3; tick++) {
        remote.x -= Math.sin(remote.yaw) * remote.moveSpeed / hz;
        remote.z -= Math.cos(remote.yaw) * remote.moveSpeed / hz;
        roster.sync(rows, 1 / hz, tick * 1000 / hz);
        if (!planted || tick < hz) continue;
        const avatar = roster._avatars.get(remote.id);
        const t = (avatar.runPhase - phase) % (2 * Math.PI);
        if (t > 0.9) continue;
        const point = world(planted);
        if (!start) { start = point; contacts++; }
        assert.ok(Math.abs(point.y - remote.y - 0.075) < 0.005, 'contact at the audio cue');
        assert.ok(point.distanceTo(start) < 0.02, 'stance foot stays fixed in world space');
        assert.equal(avatar.group.position.y, remote.y, 'the stride does not lift the entire avatar');
      }
      assert.ok(contacts >= 6, 'multiple alternating footfalls observed at ' + hz + ' Hz');
      steps += contacts;
    } finally { roster.dispose(); }
  }
} finally {
  disposeAvatar(av);
  if (previous === undefined) delete globalThis.document;
  else globalThis.document = previous;
}
console.log(`Operator gait passed: ${samples} leg samples, ${steps} footfalls at 30, 60 and 120 Hz.`);
