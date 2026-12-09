import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { WeaponActions, syncDandelionPods } from '../public/js/guns/actions.js';
import { ViewmodelRig } from '../public/js/guns/viewmodel.js';
import { buildGun, disposeGunModels } from '../public/js/guns/assemble.js';
import { MaterialCache } from '../public/js/guns/kit.js';
import { timerFor } from '../public/js/guns/defs.js';

const T = timerFor('mgl');
const close = (actual, expected, label) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, `${label}: ${actual} != ${expected}`);
const cache = new MaterialCache();

// --- Model contract -------------------------------------------------------
{
  const model = buildGun('mgl', cache);
  const dandelion = model.extra.userData.dandelion;
  assert.ok(dandelion, 'the DANDELION publishes its tube/pod state');
  assert.equal(dandelion.pods.length, 4, 'four pods ride the side tube');
  assert.equal(model.mag.children.length, 1, 'the tube is the sole magazine child');
  assert.equal(model.mag.children[0], dandelion.tube, 'the sole magazine child is the tube');
  for (const pod of dandelion.pods) {
    let node = pod;
    while (node && node !== dandelion.tube) node = node.parent;
    assert.equal(node, dandelion.tube, 'every pod lives inside the tube');
  }
  assert.ok(Array.isArray(dandelion.glowMats) && dandelion.glowMats.length > 0,
    'the violet pod cores publish their glow materials');
  assert.ok(Math.abs(model.body.userData.sightHeight - 0.155) < 1e-9, 'sight height is 0.155');
  assert.ok(Math.abs(T.adsOffset.y + 0.155) < 1e-9, 'ADS offset matches the sight height');
  disposeGunModels([model], cache);
}

const visiblePods = (dandelion) => dandelion.pods.filter((pod) => pod.visible).length;
function assertPodSync(dandelion, mag) {
  syncDandelionPods(dandelion, mag);
  assert.equal(visiblePods(dandelion), Math.min(mag, dandelion.pods.length),
    `mag ${mag} shows exactly ${mag} pods`);
  for (let i = 0; i < dandelion.pods.length; i++) {
    assert.equal(dandelion.pods[i].visible, i < mag, `pod ${i} visibility follows mag ${mag} (tube order)`);
  }
}

{
  const model = buildGun('mgl', cache);
  const dandelion = model.extra.userData.dandelion;
  for (let mag = 0; mag <= 4; mag++) assertPodSync(dandelion, mag);
  assertPodSync(dandelion, 2);
  assertPodSync(dandelion, 9);
  assert.equal(visiblePods(dandelion), 4, 'sync clamps above the physical pod count');
  disposeGunModels([model], cache);
}

// --- Fire jerk: bolt travels and returns to rest at every frame rate -----
function fireAtRate(fps) {
  const model = buildGun('mgl', cache);
  const actions = new WeaponActions();
  const interval = 60 / T.rof;
  let recoilAtTenth = null;
  let travelled = false;
  for (let shot = 0; shot < 3; shot++) {
    assert.equal(actions.startJerk('mgl', model, T.boltTravel, 0.05), true);
    for (let frame = 1; frame <= Math.round(interval * fps); frame++) {
      actions.update(frame / fps, 1 / fps, model, T);
      if (Math.abs(model.bolt.position.z) > 0.005) travelled = true;
      if (shot === 0 && frame === Math.round(fps / 10)) {
        recoilAtTenth = model.bolt.position.z;
      }
    }
    close(model.bolt.position.z, 0, 'bolt returns before the next shot');
    close(model.triggerGroup.rotation.x, 0, 'trigger returns before the next shot');
  }
  assert.ok(travelled, 'the bolt visibly travels during the jerk');
  actions.dispose(model);
  disposeGunModels([model], cache);
  return recoilAtTenth;
}

const sample = fireAtRate(30);
for (const fps of [60, 120]) {
  close(fireAtRate(fps), sample, `${fps} fps bolt pose at 100 ms matches 30 fps`);
}

// --- Slide-out tube reload through the actions/rig seam -------------------
{
  const rig = new ViewmodelRig(new THREE.PerspectiveCamera());
  rig.setWeapon('mgl');
  const model = rig._models.mgl;
  const dandelion = model.extra.userData.dandelion;
  const pose = { speed: 0, vaulting: false, grounded: true, aimSwayScale: 0 };
  const run = (frames) => { for (let i = 0; i < frames; i++) rig.update(0.01, pose); };
  const tubeHome = dandelion.tube.position.clone();
  const magHome = model.mag.position.clone();

  for (let mag = 0; mag <= 4; mag++) {
    rig.setDandelion({ mag, magSize: 4 });
    assert.equal(visiblePods(dandelion), mag, `setDandelion(${mag}) shows ${mag} pods`);
  }

  // Bespoke slide-out tube swap: the tube slides rearward off its booking
  // rails (support hand tracking the grab point), swaps hidden at full
  // travel, then the fresh tube slides home and the plunger racks.
  rig.setDandelion({ mag: 1, magSize: 4 });
  rig.reload(2.6, 'magswap');
  run(90); // frac ≈0.35, inside the slide-out window (timeline start 0.16)
  assert.ok(dandelion.tube.position.distanceTo(dandelion.tube.userData.homePosition) > 0.05,
    'mid-reload the tube has slid off its cradle');
  {
    const hand = model.extra.userData.reloadHand?.hand || model.root.getObjectByName('hand_l');
    assert.ok(hand, 'the support hand rides the tube swap');
    model.root.updateMatrixWorld(true);
    const handWorld = hand.getWorldPosition(new THREE.Vector3());
    const tubeWorld = dandelion.tube.getWorldPosition(new THREE.Vector3());
    assert.ok(handWorld.distanceTo(tubeWorld) < 0.12,
      `support hand stays on the sliding tube (gap ${handWorld.distanceTo(tubeWorld).toFixed(3)} m)`);
  }
  run(250);
  assert.ok(dandelion.tube.position.distanceTo(dandelion.tube.userData.homePosition) < 1e-6,
    'completed reload seats the tube at its home position');
  assert.equal(dandelion.tube.visible, true, 'the fresh tube is visible once seated');
  assert.ok(model.mag.position.distanceTo(magHome) < 1e-6, 'the magazine group returns home');
  // Authority lands the fresh tube; pods follow the new magazine count.
  rig.setDandelion({ mag: 4, magSize: 4 });
  run(10);
  assert.equal(visiblePods(dandelion), 4, 'pods resync to the reloaded magazine');

  // Cancelling mid-swap restores the tube and the authoritative pod count.
  rig.setDandelion({ mag: 3, magSize: 4 });
  rig.reload(2.6, 'magswap');
  run(60);
  assert.equal(rig.cancelReload(), true);
  run(5);
  assert.ok(model.mag.position.distanceTo(magHome) < 1e-6, 'cancelled swap seats the magazine home');
  assert.ok(dandelion.tube.position.distanceTo(dandelion.tube.userData.homePosition) < 1e-6,
    'cancelled slide-out restores the tube to its home position');
  assert.equal(dandelion.tube.visible, true, 'cancelled swap un-hides the tube');
  assert.equal(visiblePods(dandelion), 3, 'cancelled swap restores the authoritative pods');

  // Firing through the rig jerks the bolt and returns it to rest.
  rig.setDandelion({ mag: 4, magSize: 4 });
  assert.equal(rig.fire(), true);
  rig.setDandelion({ mag: 3, magSize: 4 });
  let travelled = false;
  for (let i = 0; i < 60; i++) {
    rig.update(0.01, pose);
    if (Math.abs(model.bolt.position.z) > 0.005) travelled = true;
  }
  assert.ok(travelled, 'rig fire travels the bolt');
  close(model.bolt.position.z, 0, 'rig bolt returns to rest');
  assert.equal(visiblePods(dandelion), 3, 'the fired pod stays hidden after the shot');

  // Weapon swap mid-reload leaves no displaced tube behind.
  rig.setDandelion({ mag: 2, magSize: 4 });
  rig.reload(2.6, 'magswap');
  run(40);
  rig.equipWeapon('rifle');
  rig.setWeapon('mgl');
  rig.setDandelion({ mag: 2, magSize: 4 });
  run(5);
  assert.ok(model.mag.position.distanceTo(magHome) < 1e-6, 'swap seats the tube home');
  assert.equal(visiblePods(dandelion), 2, 'swap restores the authoritative pods');

  rig.dispose();
}

console.log('DANDELION animation: pod sync 0..4 in tube order, bolt jerk rest pose at 30/60/120 fps, slide-out reload tube home with hand tracking, cancel and swap restore passed.');
