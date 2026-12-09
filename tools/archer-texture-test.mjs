import assert from 'node:assert/strict';
import { buildGun, disposeGunModels } from '../public/js/guns/assemble.js';
import { MaterialCache } from '../public/js/guns/kit.js';
import { startServer, stopServer } from './lib/server-process.mjs';
import { launchCdpSession } from './lib/cdp-session.mjs';

// Headless construction has no image loader or glTF assets: the ARCHER's fallback must
// keep readable materials without pretending that maps were loaded.
const fallbackCache = new MaterialCache();
const fallback = buildGun('archer', fallbackCache);
const fallbackMaterials = new Set();
fallback.root.traverse(object => {
  if (object.material?.userData.imagegenTexture) fallbackMaterials.add(object.material);
});
assert.equal(fallbackMaterials.size, 2);
for (const material of fallbackMaterials) {
  assert.equal(material.map, null);
  assert.equal(material.bumpMap, null);
  assert.equal(material.color.getHex(), material.userData.paletteColor);
}
disposeGunModels([fallback], fallbackCache);

const server = startServer({ entry: 'tools/capture-server.mjs' });
let browser;
try {
  const base = `http://127.0.0.1:${await server.port}`;
  browser = await launchCdpSession(`${base}/weapon-capture.html?weapon=archer&state=held`, { width: 1200, height: 800 });
  const page = browser.page;
  await page.waitFor(`document.documentElement.dataset.captureReady === 'true'`, { timeoutMs: 30000 });
  // The browser mounts the baked-atlas Blender guns (tools/blender/titan-weapons) for all
  // three Titanfall anti-titan weapons, full for the viewmodel and reduced for avatars.
  const report = await page.evaluate(`(async () => {
    const THREE = await import('/js/vendor/three.module.js');
    const { buildGun, disposeGunModels } = await import('/js/guns/assemble.js');
    const { MaterialCache } = await import('/js/guns/kit.js');
    const { SIGHT_HEIGHT } = await import('/shared/player-hitboxes.js');
    const { animateChargeRifle } = await import('/js/guns/chargerifle-animation.js');
    const must = (condition, label) => { if (!condition) throw new Error(label); };
    const atlas = gun => {
      const meshes = [];
      gun.root.updateMatrixWorld(true);
      gun.root.traverse(object => {
        let hand = false;
        for (let node = object; node; node = node.parent) hand ||= node.name === 'hand_l' || node.name === 'hand_r';
        if (!hand && object.isMesh && object.material.map?.userData.pageOwned) meshes.push(object);
      });
      return meshes;
    };
    const triangles = meshes => meshes.reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3, 0);
    const out = {};
    for (const id of ['kraber', 'chargerifle', 'archer']) {
      const caches = [new MaterialCache(), new MaterialCache(), new MaterialCache()];
      const a = buildGun(id, caches[0]), b = buildGun(id, caches[1]), far = buildGun(id, caches[2], { lod: 'world' });
      must(a.body.userData.blenderAsset === id && a.body.userData.blenderLod === 'full', id + ' mounts its authored mesh');
      must(far.body.userData.blenderLod === 'world', id + ' avatars get the reduced mesh');
      must(a.body.userData.sightHeight === SIGHT_HEIGHT[id], id + ' sight line matches the shared hitbox table');
      const near = atlas(a), other = atlas(b);
      must(near.length > 0 && near.every(m => m.material.normalMap && m.material.roughnessMap), id + ' baked maps');
      must(new Set(near.map(m => m.material.map)).size === 1, id + ' one atlas per gun');
      must(other[0].material !== near[0].material && other[0].material.map === near[0].material.map, id + ' rigs own materials and share maps');
      const bounds = new THREE.Box3();
      for (const mesh of near) {
        mesh.geometry.computeBoundingBox();
        bounds.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
      }
      must(Math.abs(bounds.min.z - a.muzzleMarker.position.z) < 0.003, id + ' muzzle face sits on the gameplay muzzle');
      must(triangles(atlas(far)) < triangles(near) * 0.5, id + ' reduced mesh is under half the triangles');
      if (id === 'chargerifle') {
        const cells = [0, 1, 2].map(i => a.body.getObjectByName('chargerifle_cell_left_' + i));
        must(cells.every(cell => cell?.children.length > 1), 'six cells carry the authored collar hardware');
        animateChargeRifle(a.body, 0.5);
        const lit = cells.map(cell => cell.children[0].material.emissiveIntensity);
        must(lit[0] > lit[1] && lit[1] > lit[2] && cells[0].position.z < cells[0].userData.chargeCell.homeZ,
          'the authored bank fills rear to front and its collars travel');
      }
      if (id === 'archer') {
        const { chambered, round, gate, hinge } = a.extra.userData.archer;
        must(round.children.length === chambered.children.length && round.children[0].geometry === chambered.children[0].geometry,
          'the reload prop is the chambered missile');
        must(gate.position.equals(hinge) && gate.children.length > 0, 'the lid hangs on its hinge');
      }
      let disposedMaps = 0;
      near[0].material.map.addEventListener('dispose', () => disposedMaps++);
      out[id] = { full: triangles(near), world: triangles(atlas(far)) };
      for (const [index, gun] of [a, b, far].entries()) disposeGunModels([gun], caches[index]);
      must(disposedMaps === 0, id + ' disposal preserves the page-owned atlas');
    }
    return out;
  })()`);
  assert.deepEqual(page.errors, []);
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser?.close();
  await stopServer(server);
}
