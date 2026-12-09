// First-person grip table against the shipped glove asset and the built guns (no browser, no GPU).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../public/js/vendor/three.module.js';
import { buildGun, disposeGunModels } from '../public/js/guns/assemble.js';
import { applyAttachmentModel } from '../public/js/guns/attachment-model.js';
import { restChains, poseChain } from '../public/js/guns/hand-fit.js';
import { HAND_FITS } from '../public/js/guns/hand-fits.js';
import { MaterialCache } from '../public/js/guns/kit.js';
import { normalizeAttachments } from '../shared/weapon-attachments.js';
import { WEAPON_IDS } from '../shared/combatmath.js';

const gltf = JSON.parse(readFileSync(new URL('../public/assets/blender/hands.gltf', import.meta.url), 'utf8'));
const skeletons = new Map(gltf.nodes.filter(n => n.extras?.skeleton).map(n => [n.name, n.extras.skeleton]));
for (const pose of ['grip', 'trigger', 'support', 'cradle']) {
  const skeleton = skeletons.get(pose);
  assert.ok(skeleton?.length === 5 && skeleton.every(c => c.points.length === 4), `${pose} exports five finger chains`);
}

const cache = new MaterialCache();
for (const id of WEAPON_IDS) {
  const fit = HAND_FITS[id];
  if (id === 'knife') { assert.equal(fit, undefined); continue; }
  const model = buildGun(id, cache);
  const support = model.root.getObjectByName('hand_l');
  assert.equal(fit?.grip, undefined, `${id}: the trigger hand keeps the pose the gun builder gave it`);
  assert.equal(!!fit?.support, !!support?.visible, `${id}: a shown support hand is fitted`);
  assert.equal(!!fit?.foregrip, !!fit?.support && normalizeAttachments(id, { grip: 'vertical' }).grip === 'vertical',
    `${id}: a mountable foregrip has its own hand fit`);
  for (const entry of [fit?.support, fit?.foregrip].filter(Boolean)) {
    const chains = restChains(skeletons.get(entry.pose));
    chains.forEach((chain, i) => {
      const { joints } = poseChain(chain, i < 4 ? entry.curl[i] : entry.thumb);
      chain.lengths.forEach((length, k) => assert.ok(Math.abs(joints[k].distanceTo(joints[k + 1]) - length) < 1e-6,
        `${id}: curling keeps every finger segment its length`));
    });
  }
  if (id === 'shotgun') {
    model.root.updateMatrixWorld(true);
    applyAttachmentModel(model, id, { grip: 'vertical' });
    const clamp = model.pump.getObjectByName('attachment-pump-grip');
    assert.ok(clamp?.children.length, 'the shotgun foregrip rides the pump');
    model.root.updateMatrixWorld(true);
    assert.ok(clamp.getWorldPosition(new THREE.Vector3()).distanceTo(model.root.getWorldPosition(new THREE.Vector3())) < 1e-6,
      'the pump-mounted grip keeps its gun-local coordinates at pump rest');
    applyAttachmentModel(model, id, { grip: 'standard' });
    assert.equal(model.pump.getObjectByName('attachment-pump-grip'), undefined, 'removing the grip clears the pump');
  }
  disposeGunModels([model], cache);
}
console.log('hand-fit-test: ok');
