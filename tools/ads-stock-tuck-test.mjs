// Aiming clears the first-person sight picture: the stock folds away and the receiver narrows towards the eye;
// everything returns exactly on release.
import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { ADS_TUCK_Z } from '../public/js/guns/ads-stock-tuck.js';
import { createAdsRearTaper } from '../public/js/guns/ads-rear-taper.js';
import { buildGun, disposeGunModels } from '../public/js/guns/assemble.js';
import { MaterialCache } from '../public/js/guns/kit.js';
import { ViewmodelRig } from '../public/js/guns/viewmodel.js';

const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.01, 100);
const rig = new ViewmodelRig(camera);
const step = () => { for (let i = 0; i < 180; i++) rig.update(1 / 60, { speed: 0, grounded: true, aimSwayScale: 0 }); };
const muzzle = new THREE.Vector3();

try {
  for (const id of ['smg', 'shotgun', 'lmg']) {
    rig.setWeapon(id); rig.ads(0); step();
    const tuck = rig._cur.adsTuck;
    assert.ok(tuck, `${id} has stock to fold`);
    const rest = tuck.items.map(({ part }) => part.position.toArray());
    assert.ok(tuck.items.every(({ part }) => part.visible), `${id} hip shows the stock`);
    for (const { part } of tuck.items) {
      const index = part.geometry.index, position = part.geometry.attributes.position;
      let sum = 0;
      for (let i = 0; i < index.count; i++) sum += position.getZ(index.getX(i)) * part.scale.z + part.position.z;
      assert.ok(sum / index.count > ADS_TUCK_Z - 0.03, `${id} folds rear furniture only`);
    }
    rig.ads(1); step();
    assert.ok(tuck.items.every(({ part }) => !part.visible), `${id} aiming clears the stock`);
    // The sight line stays where the weapon sheet puts it; only the gun settles below it, by the mount's offset.
    const mount = rig._cur.adsMount.apply(1);
    assert.ok(Math.abs(rig._cur.root.parent.position.x - mount.x - rig._cur.T.adsOffset.x) < 0.002);
    assert.ok(Math.abs(rig._cur.root.parent.position.y - mount.y - rig._cur.T.adsOffset.y) < 0.004);
    rig.getMuzzleWorldPos(muzzle);
    assert.ok(Number.isFinite(muzzle.z));
    rig.ads(0); step();
    assert.deepEqual(tuck.items.map(({ part }) => part.position.toArray()
      .map((v) => Math.round(v * 1e6))), rest.map((p) => p.map((v) => Math.round(v * 1e6))), `${id} unfolds exactly`);
  }
  // The rear taper narrows a receiver towards the eye on private vertex copies that return bit for bit. (Node
  // builds stand-in guns without the shipped sights, which the sight mount leaves alone.)
  assert.ok(Object.values(rig._cur.adsMount.apply(1)).every((v) => v === 0), 'a stand-in build keeps its pose');
  const materials = new MaterialCache();
  const gun = buildGun('lmg', materials), vertex = new THREE.Vector3();
  const rear = () => {
    gun.root.updateMatrixWorld(true);
    const points = [];
    gun.body.traverse((mesh) => {
      let node = mesh;
      while (node !== gun.body && !/^hand_/.test(node.name)) node = node.parent;
      if (!mesh.isMesh || node !== gun.body) return;
      const position = mesh.geometry.attributes.position;
      for (let i = 0; i < position.count; i++) {
        vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
        points.push(vertex.x, vertex.y, vertex.z);
      }
    });
    return points;
  };
  const width = (points) => {
    let widest = 0;
    for (let i = 0; i < points.length; i += 3) {
      if (points[i + 1] > 0.02 && points[i + 1] < 0.15 && points[i + 2] > 0.07) widest = Math.max(widest, Math.abs(points[i]));
    }
    return widest;
  };
  const hip = rear(), taper = createAdsRearTaper(gun, { x: 0.62, y: 0.62 });
  taper.apply(1);
  assert.ok(width(hip) > 0.02 && width(rear()) < width(hip) * 0.8, 'the aimed receiver narrows towards the eye');
  taper.apply(0);
  assert.deepEqual(rear().map((v) => Math.round(v * 1e5)), hip.map((v) => Math.round(v * 1e5)), 'hip geometry returns');
  disposeGunModels({ lmg: gun }, materials);
  // A mounted optic rides up on its tower while aiming; the foregrip stays with the hand and the firing glow is off.
  const aimWith = (aim) => {
    rig.ads(aim);
    for (let i = 0; i < 180; i++) rig.update(1 / 60, { speed: 0, grounded: true, aimSwayScale: 0,
      weaponLoadout: { lmg: { optic: 'reflex', grip: 'vertical' } } });
    const group = rig._cur.attachmentGroup;
    return [group.getObjectByName('attachment-optic').position.y, group.position.y,
      rig._cur.bolt.getObjectByName('bolt_glow').visible];
  };
  rig.setWeapon('lmg');
  const [lift, groupY, glow] = aimWith(1);
  assert.ok(lift > 0.02 && groupY === 0 && glow === false, 'only the optic lifts, and the firing glow is off');
  assert.deepEqual(aimWith(0), [0, 0, true], 'releasing aim restores optic and glow');
  // Skin inlays on the butt frame, added after the split, leave with the stock. They mount
  // on the Blender KESTREL only, which Node cannot load, so the stand-in carries its name.
  rig.setWeapon('rifle');
  rig._cur.body.userData.blenderAsset = 'kestrel';
  rig.setCosmetics({ weaponSkins: { rifle: 'rifle-overdrive' } });
  rig.setWeapon('rifle'); rig.ads(0); step();
  const inlay = rig._cur.body.getObjectByName('overdrive_stock_inlay');
  assert.ok(inlay?.visible && inlay.children.length, 'hip shows the stock inlays');
  rig.ads(1); step();
  assert.equal(inlay.visible, false, 'no inlay floats where the folded stock was');
  rig.ads(0); step();
  assert.deepEqual([inlay.visible, ...inlay.position.toArray(), ...inlay.scale.toArray()], [true, 0, 0, 0, 1, 1, 1]);
  for (const id of ['knife', 'bubble', 'glaive']) { rig.setWeapon(id); assert.equal(rig._cur.adsTuck, null); }
  console.log('ads-stock-tuck-test: ok');
} finally {
  rig.dispose?.();
}
