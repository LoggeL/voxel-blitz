// Aiming folds the stock out of the first-person sight picture and nothing else moves.
import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { ADS_TUCK_Z } from '../public/js/guns/ads-stock-tuck.js';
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
    // The sight line stays where the weapon sheet puts it.
    assert.ok(Math.abs(rig._cur.root.parent.position.x - rig._cur.T.adsOffset.x) < 0.002);
    assert.ok(Math.abs(rig._cur.root.parent.position.y - rig._cur.T.adsOffset.y) < 0.004);
    rig.getMuzzleWorldPos(muzzle);
    assert.ok(Number.isFinite(muzzle.z));
    rig.ads(0); step();
    assert.deepEqual(tuck.items.map(({ part }) => part.position.toArray()
      .map((v) => Math.round(v * 1e6))), rest.map((p) => p.map((v) => Math.round(v * 1e6))), `${id} unfolds exactly`);
  }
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
