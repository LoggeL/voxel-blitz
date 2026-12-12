// QV-6 motions run against the same articulated model contract in both rigs.
import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { ViewmodelRig } from '../public/js/guns/viewmodel.js';
import { AvatarWeaponModel } from '../public/js/avatar/avatar-weapon.js';
import { WEAPONS } from '../shared/combatmath.js';
import { BRICK, WOOD, BARRICADE, AIR } from '../shared/world/blocks.js';

const close = (a, b, label) => assert.ok(Math.abs(a - b) < 1e-8, label + ': ' + a + ' vs ' + b);
const visibleCells = p => p.cells.filter(c => c.visible).length;
const rig = new ViewmodelRig(new THREE.PerspectiveCamera(75, 16 / 9, 0.01, 100));
const remote = new AvatarWeaponModel();
const frame = { speed: 0, grounded: true, aimSwayScale: 0 };
function advance(seconds, hz = 60) {
  const count = Math.ceil(seconds * hz);
  for (let i = 0; i < count; i++) rig.update(seconds / count, frame);
}

try {
  rig.setWeapon('quarry');
  const model = rig._cur;
  const motion = rig._quarry;
  const p = motion.parts;
  const support = model.root.getObjectByName('hand_l');
  const contacts = [];
  rig.onReloadClick = i => contacts.push(i);
  rig.onMuzzleFlash = rig.onShellEject = () => assert.fail('a field pulse has neither powder nor brass');
  assert.equal(p.cells.length, WEAPONS.quarry.magSize);
  assert.ok(p.cells.every(cell => cell.parent === model.mag));
  assert.equal(p.mag, model.mag);
  assert.equal(p.core.position.y, model.T.muzzle[1]);
  advance(WEAPONS.quarry.deployTime * 0.65);
  assert.ok(p.leftFork.rotation.y > 0.035, 'both jaws check their travel during the draw');
  advance(0.9);
  close(p.leftFork.rotation.y, 0, 'settled forks');
  assert.ok(rig.getMuzzleWorldPos().equals(p.core.getWorldPosition(new THREE.Vector3())));

  // Late-mounted meshes retain both of their own hooks and the next owner
  // sees the exact original callbacks after removal.
  const accessory = new THREE.Mesh();
  const draws = [];
  const gpu = { depthRange: (near, far) => draws.push([near, far]) };
  const renderer = { getContext: () => gpu };
  function before(r) { assert.equal(this, accessory); assert.equal(r, renderer); draws.push('before'); }
  function after(r) { assert.equal(this, accessory); assert.equal(r, renderer); draws.push('after'); }
  accessory.onBeforeRender = before;
  accessory.onAfterRender = after;
  model.body.add(accessory);
  accessory.onBeforeRender(renderer, null, rig.camera);
  accessory.onAfterRender(renderer, null, rig.camera);
  assert.deepEqual(draws, ['before', [0, 0.5], [0, 1], 'after']);
  accessory.removeFromParent();
  assert.equal(accessory.onBeforeRender, before);
  assert.equal(accessory.onAfterRender, after);
  accessory.geometry.dispose();
  accessory.material.dispose();

  // The solution for angular displacement has to agree after large and small frames.
  const simulated = hz => {
    motion.reset();
    for (let i = 0; i < hz / 2; i++) motion.update(1 / hz, 1);
    const spin = p.rotor.rotation.x;
    const atSpeed = motion.rpm;
    for (let i = 0; i < hz / 5; i++) motion.update(1 / hz, 0);
    return [spin, atSpeed, p.rotor.rotation.x, motion.rpm, p.needle.rotation.z];
  };
  const expected = simulated(120);
  for (const hz of [10, 30, 60]) simulated(hz).forEach((value, i) => close(value, expected[i], 'inertial rotor and dial'));
  assert.ok(expected[1] > 230 && expected[3] < expected[1] * 0.45 && expected[3] > 80, 'rotor coasts after power cut');
  motion.reset();
  for (const invalid of [-1, 0, BARRICADE, 1e6]) {
    rig.setQuarry({ mag: 6, charge: 1, block: invalid });
    advance(0.15);
    assert.ok(!p.core.visible && !motion.chunk, 'full pressure cannot fabricate a catch');
  }
  close(p.needle.rotation.z, -4.18, 'vacuum dial reaches its high mark');
  assert.ok(p.emitters.length && p.emitters.every(m => m.emissiveIntensity > 2));
  assert.ok(model.triggerGroup.rotation.x < -0.15);
  assert.ok(!rig._chargeOrb.visible);

  // A catch pays one cell on arrival. Repeated snapshots must not restart it.
  for (let i = 1; i <= 30; i++) {
    rig.setQuarry({ mag: 5, charge: 1, block: BRICK });
    rig.update(0.01, { ...frame, mapId: 'dust' });
    assert.equal(visibleCells(p), 5);
    assert.equal(p.core.visible, i > 12);
    if (i === 15) assert.ok(motion.chunk.scale.x > 0 && motion.chunk.scale.x < 1);
    if (i === 19) assert.ok(motion.catchPull > 0.98 && p.leftFork.rotation.y > 0.1);
    close(p.leftFork.rotation.y, -p.rightFork.rotation.y, 'matched opening');
  }
  const rock = motion.chunk.getObjectByName('quarry-material');
  const brick = rock.material.map;
  assert.ok(brick && rock.material.normalMap);
  assert.equal(motion.chunk.userData.mapId, 'dust');
  rig.setCharge(0);
  assert.ok(rig.fire());
  const heavy = rig._spr.push.v;
  assert.ok(motion.heavy && !p.core.visible && !motion.block);
  rig.setQuarry({ mag: 5, block: AIR, charge: 0 });
  advance(0.03);
  assert.ok(p.leftFork.rotation.y > 0.11 && p.leftFork.rotation.y <= 0.13);
  assert.ok(!model.flash.grp.visible && model.flash.light.intensity === 0);
  assert.equal(visibleCells(p), 5);
  advance(1);
  close(p.leftFork.rotation.y, 0, 'after loaded release');
  assert.ok(rig.fire());
  assert.ok(!motion.heavy && rig._spr.push.v < heavy * 0.65, 'pressure ring has a lighter impulse');
  advance(1);

  rig.setQuarry({ mag: 0, charge: 1, block: WOOD });
  rig.update(0.19, { ...frame, reducedMotion: true });
  assert.equal(visibleCells(p), 0);
  assert.ok(p.core.visible && !motion.catchPull, 'the last cell can hold a real block without additional camera motion');
  assert.notEqual(rock.material.map, brick);
  assert.equal(p.core.children.length, 1, 'subsequent catches reuse one mesh');
  const rotation = rock.quaternion.clone();
  rig.update(0.2, { ...frame, reducedMotion: true });
  assert.ok(rotation.equals(rock.quaternion) && motion.chunk.position.length() === 0);
  assert.ok(p.needle.rotation.z < -4, 'reduced motion retains pressure feedback');

  const rest = support.position.clone();
  const orientation = support.quaternion.clone();
  rig.reload(1, 'magswap');
  rig.setQuarry({ mag: 0, block: WOOD, charge: 1 });
  advance(0.175);
  assert.ok(!p.core.visible && p.latch.rotation.x < -0.74 && p.mag.position.length() === 0);
  assert.deepEqual(contacts, [1]);
  advance(0.155);
  assert.ok(p.mag.position.y < -0.11 && p.mag.position.x === 0 && p.mag.rotation.x === 0,
    'straight extraction clears the socket before turning');
  const heldLocal = () => support.position.clone().sub(p.mag.position).applyQuaternion(p.mag.quaternion.clone().invert());
  const local = heldLocal();
  for (let i = 1; i <= 39; i++) {
    advance(0.01);
    close(heldLocal().distanceTo(local), 0, 'the palm stays on the moving pack');
    if (i !== 14) assert.equal(p.mag.visible, i < 14 || i > 17, 'exchange occurs below the camera');
  }
  advance(0.035);
  close(p.mag.position.length(), 0, 'fully seated before the lock');
  assert.deepEqual(contacts, [1, 2]);
  advance(0.26);
  assert.deepEqual(contacts, [1, 2, 3]);
  assert.ok(support.position.equals(rest) && support.quaternion.equals(orientation));
  close(p.latch.rotation.x, 0, 'locked');
  assert.equal(visibleCells(p), 0, 'the animation cannot issue ammunition');
  rig.setQuarry({ mag: 6 });
  const clickCount = contacts.length;
  for (const f of [0.19, 0.33, 0.49, 0.64, 0.76, 0.88]) {
    rig.reload(1, 'magswap', null, f);
    assert.ok(rig.cancelReload());
    assert.ok(p.mag.visible && p.mag.position.length() === 0 && p.mag.quaternion.equals(new THREE.Quaternion()));
    assert.ok(support.position.equals(rest) && support.quaternion.equals(orientation));
    close(p.latch.rotation.x, 0, 'interrupted latch');
  }
  assert.equal(contacts.length, clickCount, 'recovering a reload skips past clicks');
  rig.reload(1, 'magswap', null, 0.7);
  advance(0.4, 5);
  assert.deepEqual(contacts.slice(clickCount), [2, 3], 'sparse frames keep the remaining seat and lock contacts');

  const snapshot = options => remote.update({ weapon: 'quarry', dt: 1 / 60, ...options });
  snapshot({ mag: 1 });
  snapshot({ mag: 0, quarryBlock: BRICK, charge: 1, dt: 0.2 });
  const carrier = remote._quarry;
  assert.ok(carrier.parts.core.visible && carrier.shotAge === Infinity, 'a capture does not fire the remote tool');
  assert.equal(visibleCells(carrier.parts), 0);
  assert.ok(!carrier.chunk.getObjectByName('quarry-suspended-grains'), 'the world LOD skips tiny orbiting grains');
  assert.ok(remote.getMuzzleWorldPosition().equals(carrier.parts.core.getWorldPosition(new THREE.Vector3())));
  snapshot({ mag: 0, firing: true });
  assert.ok(!carrier.parts.core.visible && carrier.heavy && carrier.parts.leftFork.rotation.y > 0.1);
  snapshot({ mag: 0, firing: true, dt: 0.3 });
  assert.ok(carrier.shotAge > 0.3 && !remote._model.flash.grp.visible, 'a repeated snapshot cannot restart release');
  snapshot({ mag: 6 });
  snapshot({ mag: 5 });
  assert.ok(carrier.shotAge < 0.02 && !carrier.heavy, 'a missed tap frame still spends a visible cell');
  snapshot({ mag: 4, quarryBlock: WOOD, dt: 0.3 });
  remote.stopDeathEffects();
  assert.ok(!carrier.parts.core.visible && carrier.rpm === 0 && visibleCells(carrier.parts) === 4);
  remote.setWeapon('rifle');
  assert.equal(remote._quarry, null);

  rig.setQuarry({ mag: 3, block: BRICK, charge: 1 });
  advance(0.3);
  rig.setWeapon('rifle');
  rig.setWeapon('quarry');
  assert.ok(!p.core.visible && motion.rpm === 0 && visibleCells(p) === 3);
  for (let i = 0; i < 2; i++) {
    rig.setQuarry({ mag: 3, block: BRICK, charge: 1, heldSeconds: 0.5 });
    rig.update(1 / 60, frame);
    assert.ok(p.core.visible && motion.dial === 1 && !motion.catchPull);
    close(motion.catchAge, 0.5 + (i + 1) / 60, 'replay starts with an existing catch');
  }
  console.log('QUARRY animation passed: both rigs, catch timing, motion at 10 to 120 Hz, last-cell release, pack contacts, interruptions and reduced motion');
} finally {
  remote.dispose();
  rig.dispose();
}
