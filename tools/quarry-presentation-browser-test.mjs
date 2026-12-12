import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { WEAPONS } from '../shared/combatmath.js';
import { BRICK, WOOD, GLASS, METAL } from '../shared/world/blocks.js';
import { startServer, stopServer } from './lib/server-process.mjs';
import { launchCdpSession } from './lib/cdp-session.mjs';

const output = new URL('../.artifacts/quarry/presentation/', import.meta.url);
await mkdir(output, { recursive: true });
const capacity = WEAPONS.quarry.magSize;
const views = [
  ['desktop', 1280, 720, [
    'held', 'empty', 'charge-low', 'charge-high', 'quarry-loaded', 'quarry-scoped',
    'quarry-scoped&optic=reflex&grip=angled&block=' + WOOD,
    'quarry-scoped&optic=scope2&grip=vertical&block=' + METAL,
    'quarry-flight', 'quarry-pulse', 'reload-open', 'reload-eject', 'reload-load', 'reload-charge',
    'quarry-loaded&angle=hero&ammo=3',
  ]],
  ['landscape', 844, 390, ['quarry-loaded&block=' + GLASS, 'quarry-scoped']],
  ['portrait', 390, 844, ['quarry-loaded&ammo=0&block=' + WOOD, 'quarry-scoped', 'reload-load']],
];
const rows = [];
const server = startServer({ entry: 'tools/capture-server.mjs' });
let browser;

// Exercise the real .05 m near plane. The second camera has identical
// projection but must see an occluded model, like any external observer.
async function checkWallDepth() {
  const THREE = await import('/js/vendor/three.module.js');
  const { ViewmodelRig } = await import('/js/guns/viewmodel.js');
  const { WEAPONS } = await import('/shared/combatmath.js');
  const { weaponWithAttachments } = await import('/shared/weapon-attachments.js');
  const { BRICK } = await import('/shared/world/blocks.js');
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 400);
  const rig = new ViewmodelRig(camera);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: 0x263c52 }));
  const key = new THREE.DirectionalLight(0xfff0d8, 2.4);
  key.position.set(-3, 5, 4);
  scene.add(camera, wall, key, new THREE.HemisphereLight(0xc9e0ff, 0x463a30, 1.6));
  const renderer = new THREE.WebGLRenderer();
  const gl = renderer.getContext();
  const w = 960, h = 540;
  renderer.setSize(w, h);
  const pixels = new Uint8Array(w * h * 4);
  function coverage(distance, eye = camera) {
    wall.position.z = -distance;
    renderer.render(scene, eye);
    const range = gl.getParameter(gl.DEPTH_RANGE);
    if (range[0] !== 0 || range[1] !== 1) throw Error('viewmodel leaked its WebGL depth range');
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] !== pixels[0] || pixels[i + 1] !== pixels[1] || pixels[i + 2] !== pixels[2]) count++;
    }
    return count;
  }
  const results = [];
  for (const pose of ['loaded', 'reload', 'other', 'return', 'optic']) {
    const weapon = pose === 'other' ? 'rifle' : 'quarry';
    const optic = pose === 'optic';
    const weaponDef = weaponWithAttachments(WEAPONS[weapon], optic ? { optic: 'scope2', grip: 'vertical' } : {});
    camera.fov = optic ? weaponDef.adsFov : 75;
    camera.updateProjectionMatrix();
    rig.setWeapon(weapon);
    rig.ads(optic ? 1 : 0);
    if (weapon === 'quarry') rig.setQuarry({ mag: 4, block: pose === 'reload' ? 0 : BRICK });
    const frame = { weaponDef, grounded: true, speed: 0, aimSwayScale: 0 };
    for (let i = 0; i < 90; i++) rig.update(1 / 60, frame);
    if (pose === 'reload') { rig.reload(1, 'magswap', null, 0.33); rig.update(0.001, frame); }
    const far = coverage(10);
    const near = coverage(0.12);
    const png = pose === 'loaded' ? renderer.domElement.toDataURL('image/png').split(',')[1] : null;
    const external = coverage(0.12, camera.clone(false));
    results.push({ pose, far, near, external, png });
  }
  rig.dispose();
  renderer.dispose();
  return results;
}

function inspect(label, capture, params) {
  const { weapon, state, angle, ammo, quarry: q } = capture;
  assert.equal(weapon, 'quarry');
  assert.equal(capture.modelAsset, 'quarry', label + ' must use the authored model');
  assert.ok(q.finite && q.cells.length === capacity, label);
  const loaded = state === 'quarry-loaded' || state === 'quarry-scoped';
  const flying = state === 'quarry-flight' || state === 'quarry-pulse';
  const reload = state.startsWith('reload-');
  const remaining = params.has('ammo') ? Number(params.get('ammo'))
    : reload || state === 'empty' ? 0 : capacity - Number(loaded || flying);
  assert.equal(ammo, remaining, label);
  assert.equal(q.cells.filter(Boolean).length, remaining, label + ' matches the actual pack');
  assert.equal(q.core, loaded, label);
  assert.equal(q.block, loaded ? Number(params.get('block')) || BRICK : 0, label);
  assert.equal(q.projectiles, flying ? 1 : 0, label);
  assert.ok(Math.abs(q.spread[0] + q.spread[1]) < 1e-8 && q.spread[0] <= 0.13, label);
  if (state.startsWith('charge-')) {
    assert.ok(q.rotor > 0 && q.spread[0] > 0 && !q.core);
    assert.ok(state === 'charge-low' ? q.needle < -0.75 && q.needle > -1 : q.needle < -3.8, label);
  }
  if (angle) {
    assert.equal(capture.inspectionVisibleCells, remaining);
    assert.ok(capture.inspectionBounds.size[2] > 0.65 && capture.inspectionBounds.size[2] < 1, label);
  } else if (loaded) {
    const [x, y] = q.coreNdc;
    assert.ok(q.visibility.clear && q.visibility.visible >= 8,
      label + ' keeps the aim axis clear and the captured material visible: ' + JSON.stringify(q.visibility));
    assert.ok(Math.abs(x) < 0.45 && y > -0.5 && y + 2.2 * q.visibility.radius < -0.07,
      label + ' leaves clearance over a rotating block');
    assert.ok(q.needle < -4 && q.spread[0] > 0.075, label + ' reaches full pressure');
  }
  if (reload) {
    if (state === 'reload-charge') {
      assert.ok(q.latch > -0.35 && q.cartridge[1] === 0, label + ' seats before locking');
    } else {
      assert.ok(q.latch < -0.73, label + ' released catch');
      assert.ok(state === 'reload-open' ? q.cartridge[1] === 0 : q.cartridge[1] < -0.10, label);
    }
  }
}

try {
  const base = 'http://127.0.0.1:' + await server.port + '/weapon-capture.html?weapon=quarry&state=';
  const mac = process.platform === 'darwin';
  browser = await launchCdpSession('about:blank', {
    softwareRendering: !mac, extraArgs: mac ? ['--use-angle=metal', '--enable-gpu'] : [],
  });
  const page = browser.page;
  for (const [layout, width, height, shots] of views) {
    await page.send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 1, mobile: layout !== 'desktop',
    });
    for (const shot of shots) {
      const url = base + shot + '&layout=' + layout;
      const params = new URL(url).searchParams;
      const label = [layout, params.get('state'), params.get('angle'), params.get('optic')].filter(Boolean).join('-');
      await page.send('Page.navigate', { url });
      await page.waitFor('location.href === ' + JSON.stringify(url) + ' && !!window.__vbWeaponCapture',
        { timeoutMs: 30000, label });
      const result = await page.evaluate('window.__vbWeaponCapture');
      assert.deepEqual(page.errors, [], label);
      const png = Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64');
      assert.ok(png.length > 3000 && png.readUInt32BE(16) === width && png.readUInt32BE(20) === height, label);
      await writeFile(new URL(label + '.png', output), png);
      inspect(label, result, params);
      rows.push({ label, width, height, ...result });
    }
  }
  const depth = await page.evaluate('(' + checkWallDepth.toString() + ')()');
  assert.deepEqual(page.errors, []);
  for (const { pose, far, near, external, png } of depth) {
    assert.ok(far > 10000 && external < far * 0.05, pose + ' has an opaque wall between model and observer');
    assert.equal(near, pose === 'other' ? external : far, pose + ' keeps the correct first-person depth');
    if (png) await writeFile(new URL('near-wall.png', output), Buffer.from(png, 'base64'));
  }
  await writeFile(new URL('checks.json', output), JSON.stringify(rows, null, 2) + '\n');
  console.log('QUARRY presentation passed ' + rows.length + ' desktop, landscape and portrait views, loaded optics, pack handling and near-wall depth through swaps');
} finally {
  await browser?.close();
  await stopServer(server);
}
