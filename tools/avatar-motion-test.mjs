import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { AvatarMotion } from '../public/js/avatar/avatar-motion.js';
import { AvatarRoster } from '../public/js/avatar/avatar-roster.js';
import { makeAvatar, makeOperatorPreview, updateOperatorPreview, updateAvatarWeaponPose, updateAvatarStancePose, resetAvatarPose, disposeAvatar } from '../public/js/avatar/avatar.js';
import { WEAPON_IDS } from '../shared/combatmath.js';
import { playerHitboxes, pointPlayerDistance } from '../shared/player-hitboxes.js';
import { PICKAXE_SWING_SECONDS } from '../public/js/guns/pickaxe-swing.js';

const previousDocument = globalThis.document;
globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, {
  get: (object, key) => object[key] ?? (() => {}),
}) }) };
const motion = new AvatarMotion(0.4);
motion.update(1 / 60, { grounded: true });
assert.equal(motion.landing, 0, 'first snapshot has no invented landing');
for (let frame = 0; frame < 30; frame++) motion.update(1 / 60, { grounded: false, verticalSpeed: -8 });
assert.ok(motion.air > 0.99, 'falling eases into airborne pose');
motion.update(1 / 60, { grounded: true });
assert.ok(motion.landing > 0.7, 'actual air-to-ground transition absorbs a hard landing');
for (let frame = 0; frame < 120; frame++) motion.update(1 / 60, { grounded: true });
assert.ok(motion.landing < 1e-6 && motion.air < 1e-6, 'landing and foot tuck settle fully');
motion.reset();
assert.equal(motion.gearPitch, 0);
assert.equal(motion.seeded, false);

const responses = [30, 60, 144].map(rate => {
  const state = new AvatarMotion(0.4);
  for (let frame = 0; frame < rate / 2; frame++) {
    state.update(1 / rate, { lateralSpeed: 6, forwardSpeed: 6, turnSpeed: 5 });
  }
  return state;
});
assert.ok(Math.max(...responses.map(state => state.side)) - Math.min(...responses.map(state => state.side)) < 1e-10,
  'locomotion blend responds equally at 30, 60, and 144 Hz');
assert.ok(Math.max(...responses.map(state => state.gearRoll)) - Math.min(...responses.map(state => state.gearRoll)) < 0.002,
  'gear follow-through remains consistent across render rates');

// A leading left knee advances the opposite shoulder. The pack follows the
// turn of the chest and the visor stays trained on the aim direction.
for (const sign of [-1, 1]) {
  const m = new AvatarMotion();
  const run = { stride: 1, swing: sign, runPhase: sign * Math.PI / 2, forwardSpeed: 5.8 };
  for (let i = 0; i < 80; i++) m.update(1 / 60, run);
  assert.ok(m.chestYaw * sign > 0.075 && m.pelvisYaw * sign < -0.09, 'shoulders oppose the hip twist');
  assert.ok(m.chestPitch < -0.095 && Math.abs(m.headYaw) < 0.005, 'run leans forward under a stable gaze');
  for (let i = 0; i < 40; i++) m.update(1 / 60, { ...run, focused: true });
  assert.ok(Math.abs(m.chestYaw) < 0.04, 'steadying the upper body damps the step');
  m.reset();
  m.update(1 / 60, { ...run, stride: 0.2, swing: 0.2 * sign, prone: 1 });
  assert.ok(m.chestYaw * sign > 0.04 && m.shift * sign > 0.01, 'crawl reaches across the recovering knee');
  m.reset();
  for (let i = 0; i < 20; i++) m.update(1 / 60, { grounded: false, verticalSpeed: -8, swim: 1, stroke: sign });
  assert.ok(m.chestYaw * sign > 0.02, 'swim stroke turns the chest');
  m.update(1 / 60, { grounded: true });
  assert.equal(m.landing, 0, 'swimming down does not create an impact when wading out');
}

let checkedFrames = 0, worstArmGap = 0;
try {
  const preview = makeOperatorPreview();
  try {
    const boots = [preview.lLeg, preview.rLeg].map(leg => leg.userData.joints.boot);
    const planted = boots.map(boot => boot.getWorldPosition(new THREE.Vector3()));
    const yaw = [];
    for (let i = 0; i < 240; i++) {
      updateOperatorPreview(preview, 1 / 60);
      yaw.push(preview.head.rotation.y);
    }
    assert.ok(Math.max(...yaw) - Math.min(...yaw) > 0.06, 'preview has an independent idle glance');
    boots.forEach((boot, i) => assert.ok(boot.getWorldPosition(new THREE.Vector3()).distanceTo(planted[i]) < 1e-8,
      'preview breathing leaves both boots planted'));
  } finally { disposeAvatar(preview); }
  const av = makeAvatar('motion-fixture', 'Motion');
  try {
    av.group.position.set(4, 2, -3);
    av.group.rotation.y = 0.8;
    const point = new THREE.Vector3();
    for (const id of ['rifle', 'sniper', 'knife']) for (const ads of [false, true]) for (const crouch of [false, true]) {
      const weapon = WEAPON_IDS.indexOf(id);
      const p = { x: 4, y: 2, z: -3, yaw: 0.8, weapon, ads, crouch, pitch: 0 };
      for (let frame = 0; frame < 120; frame++) {
        updateAvatarWeaponPose(av, { weapon, ads, crouching: crouch, dt: 1 / 60 });
        updateAvatarStancePose(av);
      }
      const samples = [];
      for (let frame = 0; frame < 180; frame++) {
        const grounded = frame < 30 || frame >= 90;
        const movement = { grounded, verticalSpeed: grounded ? 0 : frame < 60 ? 4 : -8,
          lateralSpeed: frame < 90 ? 5 : -5, turnSpeed: frame < 90 ? 4 : -4 };
        updateAvatarWeaponPose(av, { weapon, ads, crouching: crouch, movement, dt: 1 / 60 });
        updateAvatarStancePose(av);
        av.group.updateMatrixWorld(true);
        for (const [hand, anchor] of [[av.rHand, av.weaponModel.handPose.grip], [av.lHand, av.weaponModel.handPose.support]]) {
          if (!anchor) continue;
          const target = av.weaponModel.modelRoot.localToWorld(point.set(anchor.x, anchor.y, anchor.z));
          assert.ok(hand.getWorldPosition(new THREE.Vector3()).distanceTo(target) < 1e-6,
            'breathing, turns and landing keep the hands attached to their weapon');
        }
        for (const joint of [av.lArm, av.rArm, av.lElbow, av.rElbow, av.lHand, av.rHand]) {
          worstArmGap = Math.max(worstArmGap, pointPlayerDistance(joint.getWorldPosition(point).toArray(), p));
        }
        const head = playerHitboxes(p).find(box => box.zone === 'head');
        assert.ok(av.head.getWorldPosition(point).distanceTo(new THREE.Vector3(...head.center)) < 1e-8,
          'cosmetic motion never moves the authoritative head target');
        for (const leg of [av.lLeg, av.rLeg]) {
          leg.localToWorld(point.set(0, -0.65, 0));
          assert.ok(pointPlayerDistance(point.toArray(), p) < 0.01, 'airborne feet remain inside the standing leg envelope');
        }
        samples.push(av.torso.scale.z);
        checkedFrames++;
      }
      assert.ok(Math.max(...samples) - Math.min(...samples) > 0.006, 'idle breathing remains visible across the animation sequence');
    }
    assert.ok(worstArmGap < 0.025, `secondary movement stays inside existing arm margins: ${worstArmGap}`);
    resetAvatarPose(av);
    assert.deepEqual(av.torso.scale.toArray(), [1, 1, 1]);
    assert.equal(av.pack.rotation.x, 0);
    assert.equal(av.motion.landing, 0);
  } finally { disposeAvatar(av); }

  // The third-person pick, settled and through its whole swing, stays under the face (the
  // fist rides right of and ahead of it, so anything higher masks it from that side),
  // and a prone carrier does not bury its head in the floor.
  const picker = makeAvatar('pick-fixture', 'Pick');
  try {
    for (const [crouching, proneT] of [[false, 0], [true, 0], [false, 1]]) {
      for (let frame = 0; frame < 90; frame++) {
        updateAvatarWeaponPose(picker, { weapon: WEAPON_IDS.indexOf('knife'), crouching, proneT, dt: 1 / 60 });
        updateAvatarStancePose(picker);
      }
      for (let step = -1; step * 0.016 < PICKAXE_SWING_SECONDS; step++) {
        const seconds = step < 0 ? null : step * 0.016;
        picker.weaponModel.meleeSwing = seconds;
        updateAvatarWeaponPose(picker, { weapon: WEAPON_IDS.indexOf('knife'), crouching, proneT, dt: 0 });
        picker.group.updateMatrixWorld(true);
        const box = new THREE.Box3();
        picker.weaponModel.modelRoot.traverseVisible(mesh => { if (mesh.isMesh) box.expandByObject(mesh, true); });
        const headY = picker.head.getWorldPosition(new THREE.Vector3()).y;
        const at = `crouch ${crouching}, prone ${proneT}, swing ${seconds}`;
        assert.ok(box.max.y < headY - 0.12, `pick stays under the face (${at}): ${box.max.y} vs ${headY}`);
        if (proneT) assert.ok(box.min.y > 0, `prone pick stays above the floor (${at}): ${box.min.y}`);
      }
      picker.weaponModel.meleeSwing = null;
    }

    const headPoints = () => {
      picker.group.updateMatrixWorld(true);
      const points = [];
      picker.weaponModel.modelRoot.getObjectByName('pickaxe_head').traverse(mesh => {
        const position = mesh.geometry?.attributes.position;
        for (let i = 0; i < (position?.count || 0); i++) {
          points.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld));
        }
      });
      return points;
    };
    // Mining downward the fist rides at the throat: the cut still stays clear of the chest.
    const torso = playerHitboxes({ x: 0, y: 0, z: 0, yaw: 0, pitch: -1.4, weapon: WEAPON_IDS.indexOf('knife') })
      .find(zone => zone.zone === 'torso');
    for (let step = 0; step * 0.016 < PICKAXE_SWING_SECONDS; step++) {
      picker.weaponModel.meleeSwing = step * 0.016;
      updateAvatarWeaponPose(picker, { weapon: WEAPON_IDS.indexOf('knife'), pitch: -1.4, dt: 0 });
      // The zones are generous around the visible body, so count only 6 cm inside them
      // and let a corner graze.
      const points = headPoints();
      const buried = points.filter(point => torso.basis.every((axis, k) => Math.abs((point.x - torso.center[0]) * axis[0] +
        (point.y - torso.center[1]) * axis[1] + (point.z - torso.center[2]) * axis[2]) < torso.half[k] - 0.06));
      assert.ok(buried.length < points.length * 0.02,
        `pick head stays out of the chest while aiming down (swing ${step * 0.016}): ${buried.length}/${points.length}`);
    }
    // Going prone in the middle of a swing turns the head gradually, never in one pop.
    picker.weaponModel.meleeSwing = 0.048;
    let previous = null;
    for (let step = 0; step <= 50; step++) {
      picker.weaponModel.update({ weapon: 'knife', pitch: -0.45, prone: step / 50, dt: 0 });
      const points = headPoints();
      if (previous) assert.ok(points.every((point, i) => point.distanceTo(previous[i]) < 0.1),
        `no pop in the pick head going prone (${step / 50})`);
      previous = points;
    }
  } finally { disposeAvatar(picker); }

  const scene = new THREE.Scene();
  const roster = new AvatarRoster({ scene });
  try {
    const remote = { id: 'remote-motion', name: 'Remote', x: 1, y: 2, z: 3, yaw: Math.PI - 0.01,
      pitch: 0, weapon: 0, state: 'alive', grounded: true, vaulting: false, moveSpeed: 0 };
    const remotes = new Map([[remote.id, remote]]);
    const sync = () => roster.sync(remotes, 1 / 60, 0);
    sync();
    const av = roster._avatars.get(remote.id);
    remote.yaw = -Math.PI + 0.01;
    sync();
    assert.ok(Math.abs(av.motion.turn) < 0.03, 'yaw wrap is a small direction change');
    remote.grounded = false;
    for (let frame = 0; frame < 20; frame++) { remote.y -= 0.08; sync(); }
    remote.grounded = true;
    remote.vaulting = true;
    for (let frame = 0; frame < 10; frame++) sync();
    assert.ok(av.motion.air > 0.95 && av.motion.landing === 0,
      'a level mantle finish does not impersonate a landing while vaulting');
    remote.vaulting = false;
    sync();
    assert.ok(av.motion.landing > 0, 'completing traversal recovers into the grounded pose');
    roster.respawn(remote.id, { x: 12, y: 4, z: 5 });
    Object.assign(remote, { x: 12, y: 4, z: 5 });
    sync();
    assert.equal(av.motion.landing, 0, 'respawn clears previous fall and landing motion');
    assert.equal(av.verticalSpeed, 0, 'respawn teleport is not measured as falling');
    // Wading (swimming flag while grounded) keeps walking; floating swims, with
    // the head bobbing no further than the gait already moves it.
    Object.assign(remote, { swimming: true, grounded: true, moveSpeed: 2 });
    for (let frame = 0; frame < 60; frame++) sync();
    assert.equal(av.swimPose, 0, 'wading in shallow water never leans into a swim');
    remote.grounded = false;
    for (let frame = 0; frame < 120; frame++) sync();
    assert.ok(av.swimPose > 0.95, 'a floating snapshot row swims');
    assert.ok(av.head.rotation.x < -0.1, 'the roster lifts the swimmer\'s chin');
    let worstHead = 0;
    for (let frame = 0; frame < 180; frame++) {
      sync();
      av.group.updateMatrixWorld(true);
      const head = playerHitboxes({ ...remote, yaw: remote.yaw }).find(box => box.zone === 'head');
      worstHead = Math.max(worstHead, av.head.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3(...head.center)));
    }
    assert.ok(worstHead < 0.02, `the swimming head bobs within the helmet zone slack: ${worstHead.toFixed(4)}m`);
    remote.swimming = false;
    remote.grounded = true;
    for (let frame = 0; frame < 120; frame++) sync();
    assert.ok(av.swimPose < 0.01, 'climbing out of the water returns to the dry stance');
  } finally { roster.dispose(); }
} finally {
  if (previousDocument === undefined) delete globalThis.document;
  else globalThis.document = previousDocument;
}
console.log(`avatar motion tests passed: ${checkedFrames} movement frames, exact hand/head alignment, max arm gap ${worstArmGap.toFixed(4)}m, frame-rate parity, roster traversal/reset and wading/floating swim`);
