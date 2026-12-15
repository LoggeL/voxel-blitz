import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { ViewmodelRig } from '../public/js/guns/viewmodel.js';
import { WeaponState } from '../public/js/guns/weapon-state.js';
import { LocalPlayer } from '../public/js/player/local-player.js';
import { WEAPONS, WEAPON_IDS } from '../shared/combatmath.js';
import { PlayerEntity } from '../server/sim/player.js';
import { stepMovement } from '../server/sim/movement.js';
import { VAULT_SECONDS } from '../shared/player-movement.js';
import { makeFirstPersonBody, updateFirstPersonBody, resetFirstPersonBody, disposeFirstPersonBody } from '../public/js/player/first-person-body.js';
import { footstepSurfaceAt } from '../public/js/audio/footsteps.js';
import { GRAVEL, METAL } from '../shared/world/blocks.js';

const settle = (rig, seconds, ctx, hz = 60) => {
  for (let i = 0; i < Math.round(seconds * hz); i++) rig.update(1 / hz, ctx);
};
const sampleSprint = hz => {
  const camera = new THREE.PerspectiveCamera(75, 1, 0.01, 100);
  const rig = new ViewmodelRig(camera);
  try {
    rig.setWeapon('rifle');
    settle(rig, 2, {}, hz);
    const baseline = rig.content.position.clone();
    rig.update(1 / hz, { speed: 6.2, grounded: true, isSprinting: true });
    assert.ok(rig.content.position.y > baseline.y - 0.04, 'sprint carry eases in instead of snapping down');
    settle(rig, 1 - 1 / hz, { speed: 6.2, grounded: true, isSprinting: true }, hz);
    const gait = rig.posG.position.clone();
    assert.ok(rig.content.position.y < baseline.y - 0.06, 'sprinting lowers the carried weapon');
    rig.ads(1);
    settle(rig, 2, { speed: 6.2, grounded: true, isSprinting: true }, hz);
    assert.ok(Math.abs(rig.content.rotation.y) < 0.002, 'ADS removes the sprint carry yaw');
    rig.ads(0);
    settle(rig, 2, {}, hz);
    assert.ok(rig.content.position.distanceTo(baseline) < 0.001, 'stopping restores the ready pose');
    assert.equal(camera.rotation.x, 0);
    assert.equal(camera.rotation.y, 0);
    assert.equal(camera.rotation.z, 0, 'movement animations leave camera aim untouched');
    return gait;
  } finally { rig.dispose(); }
};
const at30 = sampleSprint(30), at60 = sampleSprint(60), at120 = sampleSprint(120);
assert.ok(at30.distanceTo(at120) < 0.012 && at60.distanceTo(at120) < 0.006,
  'gait advances at comparable speed at 30, 60, and 120 Hz');

{
  const camera = new THREE.PerspectiveCamera(75, 1, 0.01, 100);
  const rig = new ViewmodelRig(camera);
  rig.setWeapon('rifle');
  settle(rig, 2, {});
  const restY = rig.content.position.y;
  let highHand = -Infinity, lowHand = Infinity;
  for (let frame = 1; frame <= 29; frame++) {
    const progress = Math.min(1, frame / 60 / VAULT_SECONDS);
    rig.update(1 / 60, { vaulting: true, grounded: false, vaultProgress: progress });
    const handY = rig._vaultHands.hands[0].position.y;
    if (progress < 0.5) highHand = Math.max(highHand, handY);
    if (progress > 0.8) lowHand = Math.min(lowHand, handY);
  }
  assert.ok(highHand > -0.12 && lowHand < highHand - 0.2,
    'vault hands reach forward then press down during the pull-up');
  assert.ok(rig.content.position.y < restY - 0.5, 'weapon clears the climbing hands');
  settle(rig, 1, { grounded: true });
  assert.equal(rig._vaultHands.root.visible, false, 'hands leave the screen after the climb');
  assert.ok(Math.abs(rig.content.position.y - restY) < 0.001, 'weapon returns after the climb');
  rig.update(1 / 60, { vaulting: true, grounded: false, vaultProgress: 0.1 });
  settle(rig, 1, { grounded: true });
  assert.equal(rig._vaultHands.root.visible, false, 'aborted early grab also recovers');
  const resources = new Set();
  rig._vaultHands.root.traverse(node => {
    if (node.geometry) resources.add(node.geometry);
    if (node.material) resources.add(node.material);
  });
  let disposed = 0;
  for (const resource of resources) resource.addEventListener('dispose', () => disposed++);
  rig.dispose(); rig.dispose();
  assert.equal(disposed, resources.size, 'shared hand resources are disposed exactly once');
  assert.equal(camera.children.length, 0);
}

{
  const camera = new THREE.PerspectiveCamera(75, 1, 0.01, 100);
  const rig = new ViewmodelRig(camera);
  const body = makeFirstPersonBody();
  const player = new LocalPlayer({ body, input: {
    consumeDelta: () => ({ dx: 0, dy: 0 }), getKeys: () => ({}), setGameplayEnabled() {},
  } });
  const weapon = new WeaponState({ rig,
    audio: { draw() {}, reloadClick() {}, fire() {} }, effects: { shoot() {} },
    network: { isCurrentGeneration: () => true, isRunning: () => true },
    feedback: { addExhaustion() {}, addRecoil() {} }, now: () => 2000,
  });
  try {
    weapon.resetToLoadout();
    weapon.forceWeapon(WEAPON_IDS.indexOf('sniper'), { now: 0 });
    weapon.applyIntents({ wantAds: true }, 2000, { alive: true });
    player.wantAds = true;
    const frame = vaulting => {
      player.physics.vault = vaulting ? { elapsed: VAULT_SECONDS * 0.35 } : null;
      weapon.settleFrame(1 / 60, { vaulting });
      player.updateCamera(1 / 60, camera, WEAPONS.sniper, weapon.adsT, 75);
      rig.update(1 / 60, { vaulting, vaultProgress: 0.35 });
      weapon.syncRigAds();
    };
    for (let i = 0; i < 120; i++) frame(false);
    const scopedFov = camera.fov;
    assert.ok(weapon.scopeActive && player.scopeActive && !rig.root.visible,
      'sniper starts fully scoped with the gun and body hidden');
    frame(true);
    assert.ok(!weapon.scopeActive && !player.scopeActive && rig.root.visible && body.group.visible,
      'starting a vault immediately removes both scope readbacks and reveals hands/body');
    assert.ok(weapon.adsT > 0 && weapon.adsT < 1 && camera.fov > scopedFov && camera.fov < 75,
      'vaulting eases out of scoped zoom instead of snapping the field of view');
    for (let i = 0; i < 28; i++) frame(true);
    assert.ok(weapon.wantAds && rig._vaultHands.root.visible && !weapon.scopeActive,
      'holding ADS throughout the climb keeps the hands visible and remembers the input');
    for (let i = 0; i < 120; i++) frame(false);
    assert.ok(weapon.scopeActive && player.scopeActive && !rig.root.visible
      && Math.abs(camera.fov - scopedFov) < 0.01,
    'held ADS resumes its previous sniper zoom after the climb');

    const cliff = (x, y, z) => y < 10 || (x >= 20 && x < 23 && y < 13);
    const server = new PlayerEntity('vault-ads', 'vault-ads', { x: 19.5, y: 11.2, z: 24.5 }, false);
    server.weapon = WEAPON_IDS.indexOf('sniper');
    server.deployT = 0;
    server.adsT = 1;
    server.input = { yaw: -Math.PI / 2, pitch: 0, wantAds: true, keys: { jump: true } };
    let caught = false, lastAds = 1;
    for (let i = 0; i < 10; i++) {
      stepMovement(server, 1 / 20, { solidAt: cliff, now: i * 50, onFall() {} });
      caught ||= !!server.vault;
      assert.ok(!server.ads && server.adsT <= lastAds && (i > 0 || server.adsT < 1),
        'authority eases ADS down during the entire pull-up, including its first and last ticks');
      lastAds = server.adsT;
      if (caught && !server.vault) break;
    }
    assert.ok(caught && !server.vault && server.y === 13);
    stepMovement(server, 1 / 20, { solidAt: cliff, now: 550, onFall() {} });
    assert.ok(server.ads && server.adsT > lastAds, 'authority resumes held ADS after the climb');
  } finally { weapon.dispose(); player.dispose(); rig.dispose(); disposeFirstPersonBody(body); }
}

{
  const body = makeFirstPersonBody();
  const pos = { x: 0, y: 2, z: 0 };
  const step = (motion, speed = 0, crouch = false, frames = 1) => {
    for (let i = 0; i < frames; i++) updateFirstPersonBody(body, 1 / 60, pos, 0, speed,
      crouch, true, 0, 1, false, 0, motion);
  };
  const world = node => node.getWorldPosition(new THREE.Vector3());
  const sole = boot => new THREE.Box3().setFromObject(boot, true).min.y - pos.y;
  try {
    step({ grounded: true });
    step({ grounded: false, verticalVelocity: 5 }, 5, false, 20);
    for (const { leg, knee, boot } of [body.left, body.right]) {
      assert.ok(world(knee).z < world(leg).z - 0.14 && world(knee).z < world(boot).z - 0.09
        && sole(boot) > 0.03, 'both knees fold forward and the soles lift off the ground in a jump');
    }
    step({ grounded: false, verticalVelocity: -9 }, 0, false, 10);
    step({ grounded: true });
    const landingY = body.hips.position.y;
    step({ grounded: true }, 0, false, 90);
    assert.ok(landingY < body.hips.position.y - 0.06, 'landing compresses and recovers the body');
    step({ grounded: true }, 0, true);
    assert.ok(body.crouch > 0 && body.crouch < 0.5, 'crouch enters smoothly');
    resetFirstPersonBody(body);
    step({ grounded: true, forwardSpeed: 0, lateralSpeed: 5 }, 5, false, 25);
    assert.ok(Math.abs(body.left.leg.rotation.z) > 0.1 && Math.abs(body.left.leg.rotation.x) < 0.02,
      'strafing steps sideways instead of playing a forward run');
    resetFirstPersonBody(body);
    assert.equal(body.air, 0);
    assert.equal(body.land, 0);
    step({ grounded: true });
    assert.equal(body.land, 0, 'the first grounded frame after a reset has no landing impulse');
    // Swimming: wading walks, floating blends into a lean with trailing legs,
    // treading keeps a gentle bob, and leaving the water recovers.
    step({ grounded: true, swimming: true }, 2, false, 60);
    assert.equal(body.swim, 0, 'wading with the feet on the bottom keeps the walk');
    step({ grounded: false, swimming: true, verticalVelocity: -1 }, 2.6, false, 1);
    assert.ok(body.swim > 0.05 && body.swim < 0.2, 'the first-person swim eases in over frames');
    step({ grounded: false, swimming: true, verticalVelocity: -1 }, 2.6, false, 90);
    assert.ok(body.swim > 0.95, 'half a second settles the swim');
    assert.ok(body.torso.rotation.x < -0.25 && body.hips.rotation.x < -0.15, 'the local body leans into the stroke');
    assert.ok(body.left.leg.rotation.x < -0.2 && body.right.leg.rotation.x < -0.2, 'the local legs trail behind');
    assert.ok(body.left.knee.rotation.x < -0.1 && body.right.knee.rotation.x < -0.1, 'heels lift for the flutter kick');
    const swimKicks = [];
    for (let frame = 0; frame < 120; frame++) {
      step({ grounded: false, swimming: true, verticalVelocity: -1 }, 2.6, false, 1);
      swimKicks.push(body.left.leg.rotation.x - body.right.leg.rotation.x);
      for (const part of [body.hips, body.torso, body.left.leg, body.right.leg, body.left.knee, body.right.knee]) {
        assert.ok([...part.position.toArray(), part.rotation.x, part.rotation.z].every(Number.isFinite), 'swim pose stays finite');
      }
    }
    assert.ok(Math.max(...swimKicks) > 0.1 && Math.min(...swimKicks) < -0.1, 'the local flutter kick alternates');
    const hipsBefore = body.hips.position.y;
    step({ grounded: false, swimming: true, verticalVelocity: -1 }, 0, false, 120);
    assert.ok(body.torso.rotation.x < -0.05 && body.torso.rotation.x > -0.2, 'treading is nearly upright');
    const treadHips = [];
    for (let frame = 0; frame < 180; frame++) {
      step({ grounded: false, swimming: true, verticalVelocity: -1 }, 0, false, 1);
      treadHips.push(body.hips.position.y);
    }
    assert.ok(Math.max(...treadHips) - Math.min(...treadHips) > 0.02 && Math.max(...treadHips) - Math.min(...treadHips) < 0.08,
      'treading bobs the local body gently');
    assert.ok(Number.isFinite(hipsBefore));
    step({ grounded: false, swimming: true, verticalVelocity: -1 }, 2.6, true, 60);
    assert.ok(Math.abs(body.torso.rotation.x - (body.crouch * 0.12)) < 0.2,
      'crouching (the dive input) shows the crouch under the swim');
    for (const { leg, knee, boot } of [body.left, body.right]) {
      assert.ok(world(knee).z < world(leg).z - 0.2 && world(knee).z < world(boot).z - 0.2
        && Math.abs(sole(boot)) < 0.001, 'dive folds the knees forward and draws both heels under the hips');
    }
    step({ grounded: true, swimming: false }, 0, false, 1);
    assert.ok(body.swim < 1 && body.swim > 0.8, 'leaving the water blends out over frames');
    step({ grounded: true, swimming: false }, 0, false, 120);
    assert.ok(body.swim < 0.01 && Math.abs(body.torso.rotation.x) < 0.02 && Math.abs(body.left.leg.rotation.x) < 0.02,
      'the dry stance returns');
    step({ grounded: false, swimming: true }, 2.6, false, 30);
    resetFirstPersonBody(body);
    assert.equal(body.swim, 0);
    assert.equal(body.swimPhase, 0, 'respawn clears the swim cycle');
  } finally { disposeFirstPersonBody(body); }
}

{
  const rig = new ViewmodelRig(new THREE.PerspectiveCamera(75, 1, 0.01, 100));
  const body = makeFirstPersonBody();
  const player = new LocalPlayer({ body, input: {
    consumeDelta: () => ({ dx: 0, dy: 0 }), getKeys: () => ({}), setGameplayEnabled() {},
  } });
  const pos = { x: 0.5, y: 3, z: 4.2 };
  const plant = (phase, speed, landing = 0) => {
    const groundContact = { phase, landing };
    const ctx = { grounded: true, groundContact, speed, forwardSpeed: speed };
    rig.update(1 / 60, ctx);
    updateFirstPersonBody(body, 1 / 60, pos, 0, speed, false, true, 0, 1, false, 0, ctx);
  };
  try {
    rig.setWeapon('rifle');
    const soleY = () => {
      body.group.updateMatrixWorld(true);
      return new THREE.Box3().setFromObject(body.left.boot, true).min.y;
    };
    plant(0, 0);
    const restY = soleY();
    assert.ok(Math.abs(restY - pos.y) < 0.01, 'the fallback boot stands on the support plane');
    for (let i = 0; i < 150; i++) plant(Math.PI / 2, 5);
    const leftGun = rig.posG.position.clone();
    assert.ok(body.left.leg.rotation.x > 0.4 && leftGun.x < -0.004,
      'at the left footfall the left boot is forward and the hold has shifted left');
    assert.ok(Math.abs(soleY() - restY) < 1e-5, 'the leading boot has reached the ground at its footfall');
    const crossing = (_x, _y, z) => z < 4 ? GRAVEL : METAL;
    assert.equal(footstepSurfaceAt(crossing, pos), 'metal');
    assert.equal(footstepSurfaceAt(crossing, pos, player.plantedBootPosition()), 'gravel',
      'the forward boot sounds on gravel while the body is still over metal');
    plant(0, 5);
    assert.ok(rig.posG.position.y > leftGun.y + 0.012, 'the weapon rises between footfalls');
    assert.ok(soleY() - restY > 0.05, 'the same boot clears the floor during its swing');
    plant(-Math.PI / 2, 5);
    assert.ok(body.right.leg.rotation.x > 0.4 && rig.posG.position.x > 0.004,
      'the right foot and the held weapon use the opposite side of the same phase');
    for (let i = 0; i < 180; i++) plant(0, 0);
    const restHips = body.hips.position.y;
    plant(Math.PI / 2, 0, 0.25);
    const lightDip = restHips - body.hips.position.y;
    const lightKick = -rig._air.v;
    for (let i = 0; i < 180; i++) plant(0, 0);
    plant(Math.PI / 2, 0, 1);
    assert.ok(restHips - body.hips.position.y > lightDip * 2 && -rig._air.v > lightKick * 2,
      'a harder landing produces greater knee compression and weapon dip');
    assert.ok(Math.abs(soleY() - restY) < 1e-5,
      'compression preserves the height of the planted sole');
    assert.deepEqual(rig.camera.rotation.toArray().slice(0, 3), [0, 0, 0],
      'the footfalls and landing leave the horizon steady');
  } finally { player.dispose(); disposeFirstPersonBody(body); rig.dispose(); }
}
console.log('Movement animations passed: frame rates, sprint/ADS, vaults, directional legs, shared foot plants, weighted landing, planted sole, first-person swim and reset.');
