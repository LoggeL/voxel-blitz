import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { WEAPON_IDS } from '../shared/combatmath.js';
import { startServer, stopServer } from './lib/server-process.mjs';
import { launchCdpSession } from './lib/cdp-session.mjs';

const dataDir = await mkdtemp(path.join(tmpdir(), 'vb-dandelion-'));
const outputRoot = path.resolve('docs/design/dandelion/refinement');
const server = startServer({ cwd: process.cwd(),
  env: { VB_DATA_DIR: dataDir, VB_PERSISTENCE: 'file' } });
let browser;

// Weapon id 'mgl' is the durable slot-14 plumbing id; the weapon itself is
// the SP-9 DANDELION and its projectile type is 'seed'.
const SLOT = WEAPON_IDS.indexOf('mgl');
const STATES = ['held', 'scoped', 'firing', 'reload-open', 'reload-load', 'reload-charge',
  'seed-flight', 'seed-burst', 'seed-blast'];
const viewports = [
  { name: 'desktop', width: 1280, height: 720, states: STATES },
  { name: 'mobile', width: 390, height: 844, states: STATES },
  { name: 'landscape', width: 844, height: 390, states: STATES },
];

// Capture metrics were renamed with the weapon (visiblePods/podState/tubeState,
// seed trails/bursts). Accept the legacy reserve names while S3's capture
// harness lands, so this test pins behaviour rather than field spelling.
const podsOf = (m) => m.visiblePods ?? m.visibleReserve;
const podSlotsOf = (m) => m.podSlots ?? m.reserveSlots;
const podStateOf = (m) => m.podState ?? m.roundState;
const tubeStateOf = (m) => m.tubeState ?? m.cassetteState;
const trailsOf = (fx) => fx.trails ?? fx.seedTrails ?? fx.trailCount ?? 0;

try {
  const base = `http://127.0.0.1:${await server.port}`;
  browser = await launchCdpSession(`${base}/weapon-capture.html?weapon=mgl&state=held&ammo=3`,
    { width: 1280, height: 720 });
  const page = browser.page;
  const checks = { captures: {}, dynamic: null };

  async function capture(viewport, state, ammo = 3, suffix = '') {
    const name = `${state}${suffix}`;
    const dir = path.join(outputRoot, `after-${viewport.name}`);
    await mkdir(dir, { recursive: true });
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: viewport.width, height: viewport.height,
      deviceScaleFactor: 1, mobile: viewport.name === 'mobile',
    });
    const url = `${base}/weapon-capture.html?weapon=mgl&state=${state}&ammo=${ammo}`;
    await page.send('Page.navigate', { url });
    await page.waitFor(`location.href === ${JSON.stringify(url)} &&
      document.documentElement.dataset.captureReady === 'true' &&
      window.__vbWeaponCapture?.state === ${JSON.stringify(state)} &&
      window.__vbWeaponCapture?.ammo === ${ammo}`,
    { timeoutMs: 30000, label: `${viewport.name}/${name}` });
    const metrics = await page.evaluate('window.__vbWeaponCapture');
    assert.equal(metrics.weapon, 'mgl');
    assert.equal(metrics.modelAsset, 'dandelion', `${name}: procedural DANDELION asset`);
    assert.equal(metrics.modelFinite, true, `${name}: finite model transforms`);
    assert.equal(podSlotsOf(metrics), 4, `${name}: four pod slots`);
    assert.equal(podsOf(metrics), ammo,
      `${name}: visible pods equal the magazine (no chambered round)`);
    const podState = podStateOf(metrics);
    if (podState) {
      assert.ok(podState.every((pod) => pod.position.every(Number.isFinite)),
        `${name}: all pod transforms finite`);
    }
    const tubeState = tubeStateOf(metrics);
    if (tubeState) {
      assert.ok(tubeState.position.every(Number.isFinite) &&
        tubeState.rotation.slice(0, 3).every(Number.isFinite),
      `${name}: tube transform finite`);
    }
    if (state === 'seed-flight') {
      assert.ok(metrics.fx, `${name}: flight drives the FX facade`);
      assert.ok(metrics.fx.projectiles >= 1, 'the carrier pod is in flight');
      assert.ok(trailsOf(metrics.fx) > 0, 'flight has an active seed ribbon trail');
    }
    if (state === 'seed-burst') {
      assert.ok(metrics.fx, `${name}: burst drives the FX facade`);
      assert.ok(metrics.fx.projectiles >= 3,
        `the burst puts seedlet pods in flight (got ${metrics.fx.projectiles})`);
      if (metrics.fx.bursts != null) {
        assert.ok(metrics.fx.bursts > 0, 'the burst counter fired');
      }
    }
    if (state === 'seed-blast') {
      assert.ok(metrics.fx, `${name}: blast drives the FX facade`);
      assert.ok(metrics.fx.blasts > 0, 'a seedlet explosion drives the pooled blast');
    }
    assert.equal(page.errors.length, 0, page.errors.join('\n'));
    const screenshot = await page.send('Page.captureScreenshot', { format: 'png' });
    const bytes = Buffer.from(screenshot.data, 'base64');
    assert.ok(bytes.length > 10_000, `${name}: screenshot should contain real rendering`);
    await writeFile(path.join(dir, `${name}.png`), bytes);
    checks.captures[`${viewport.name}/${name}`] = { bytes: bytes.length,
      pods: podsOf(metrics), podState, tubeState, fx: metrics.fx };
  }

  if (process.env.DANDELION_LIVE_ONLY !== '1') {
    for (const viewport of viewports) {
      for (const state of viewport.states) {
        const ammo = state.startsWith('reload-') ? 2 : 3;
        await capture(viewport, state, ammo);
      }
    }
    for (const ammo of [2, 0]) {
      await capture(viewports[0], 'held', ammo, `-ammo-${ammo}`);
    }
    checks.inspection = {};
    for (const angle of ['hero', 'front', 'left', 'right', 'rear', 'top']) {
      await page.send('Emulation.setDeviceMetricsOverride', {
        width: 1280, height: 720, deviceScaleFactor: 1, mobile: false,
      });
      const url = `${base}/weapon-capture.html?weapon=mgl&state=held&ammo=3&angle=${angle}`;
      await page.send('Page.navigate', { url });
      await page.waitFor(`location.href === ${JSON.stringify(url)} &&
        document.documentElement.dataset.captureReady === 'true' &&
        window.__vbWeaponCapture?.angle === ${JSON.stringify(angle)}`,
      { timeoutMs: 30000, label: `DANDELION stock inspection ${angle}` });
      const inspection = await page.evaluate('window.__vbWeaponCapture');
      const inspectionPods = inspection.inspectionVisiblePods
        ?? inspection.inspectionVisibleReserve ?? podsOf(inspection);
      assert.equal(inspectionPods, 3,
        `${angle}: isolated inspection model honors authoritative mag 3 (no chamber)`);
      assert.ok(inspection.inspectionBounds.size.every((value) =>
        Number.isFinite(value) && value > 0), `${angle}: model bounds finite`);
      const screenshot = await page.send('Page.captureScreenshot', { format: 'png' });
      const bytes = Buffer.from(screenshot.data, 'base64');
      assert.ok(bytes.length > 10_000, `${angle}: inspection model rendered`);
      await writeFile(path.join(outputRoot, `after-angle-${angle}.png`), bytes);
      checks.inspection[angle] = { bytes: bytes.length, visiblePods: inspectionPods };
    }

  // Exercise the same ViewmodelRig and Effects classes that the live game uses.
  // Static stills alone cannot catch a tube left displaced after reload.
    checks.dynamic = await page.evaluate(`(async () => {
    const THREE = await import('/js/vendor/three.module.js');
    const { ViewmodelRig } = await import('/js/guns/viewmodel.js');
    const { Effects } = await import('/js/weapons/effects.js');
    const rig = new ViewmodelRig(new THREE.PerspectiveCamera());
    rig.setWeapon('mgl');
    const dandelion = rig._models.mgl.extra.userData.dandelion;
    const sync = (mag) => { rig.setDandelion?.({ mag, magSize: 4 }); };
    const visible = () => dandelion.pods.filter((pod) => pod.visible).length;
    const pose = { speed: 0, vaulting: false, grounded: true, aimSwayScale: 0 };
    const run = (frames) => { for (let i = 0; i < frames; i++) rig.update(0.01, pose); };
    const finite = () => {
      rig._models.mgl.root.updateMatrixWorld(true);
      let okay = true;
      rig._models.mgl.root.traverse((part) => {
        if (!part.matrixWorld.elements.every(Number.isFinite)) okay = false;
      });
      return okay;
    };
    const tubeHome = dandelion.tube.position.clone();
    const magHome = rig._models.mgl.mag.position.clone();
    const podsByMag = [];
    for (let mag = 0; mag <= 4; mag++) { sync(mag); podsByMag.push(visible()); }

    sync(1);
    rig.reload(2.6, 'magswap');
    run(340);
    const completed = dandelion.tube.position.distanceTo(tubeHome) < 1e-6 &&
      rig._models.mgl.mag.position.distanceTo(magHome) < 1e-6 && finite();
    sync(4);
    run(10);
    const reloadedPods = visible();

    sync(3);
    rig.reload(2.6, 'magswap');
    run(60);
    const cancelled = rig.cancelReload() &&
      dandelion.tube.position.distanceTo(tubeHome) < 1e-6 &&
      rig._models.mgl.mag.position.distanceTo(magHome) < 1e-6 &&
      visible() === 3 && finite();

    sync(4);
    const fired = rig.fire();
    sync(3);
    let boltTravelled = false;
    for (let i = 0; i < 80; i++) {
      rig.update(0.01, pose);
      if (Math.abs(rig._models.mgl.bolt.position.z) > 0.005) boltTravelled = true;
    }
    const shotRecovery = fired && boltTravelled &&
      Math.abs(rig._models.mgl.bolt.position.z) < 1e-6 &&
      visible() === 3 && finite();
    rig.dispose();

    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const fx = new Effects(scene, camera, () => 0);
    let maxTrails = 0;
    const trailCount = () => fx.projectiles._seedTrailCount
      ?? fx.projectiles._mglTrailCount ?? 0;
    for (let i = 0; i < 24; i++) {
      const pid = 'stress-' + i;
      fx.projectileLaunch({ pid, type: 'seed', o: [0, 1.6, -2], v: [0, 0, -34] });
      fx.update(1 / 60);
      maxTrails = Math.max(maxTrails, trailCount());
      fx.projectileExplode({ pid, type: 'seed', x: 0, y: 1.4, z: -6, radius: 2.6 });
    }
    for (let i = 0; i < 360; i++) fx.update(1 / 60);
    const bounded = fx.projectiles.projectiles.size === 0 &&
      trailCount() === 0 && fx.projectiles.blasts.length === 0;
    fx.dispose();
    return { podsByMag, completed, reloadedPods, cancelled, shotRecovery,
      maxTrails, bounded, disposed: fx._disposed };
  })()`);
    assert.deepEqual(checks.dynamic.podsByMag, [0, 1, 2, 3, 4],
      'setDandelion shows exactly mag pods for mag 0..4');
    assert.equal(checks.dynamic.completed, true, 'reload completes with the tube seated home');
    assert.equal(checks.dynamic.reloadedPods, 4, 'pods resync to the reloaded magazine');
    assert.equal(checks.dynamic.cancelled, true, 'cancel restores tube home and authoritative pods');
    assert.equal(checks.dynamic.shotRecovery, true,
      'a fired shot travels the bolt, returns to rest, and hides its pod');
    assert.ok(checks.dynamic.maxTrails > 0, 'stress test exercised seed trails');
    assert.equal(checks.dynamic.bounded, true, 'seed trails and blasts retire after repeated shots');
    assert.equal(checks.dynamic.disposed, true, 'production Effects facade disposes its pools');
    assert.equal(page.errors.length, 0, page.errors.join('\n'));
  }

  // Enter the real Killhouse training session, then press its visible touch
  // FIRE control. Read the server tick rather than trusting local recoil.
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__seedWire = [];
    window.__seedEvents = { carriers: [], children: [], explosions: [], blocks: [] };
    const NativeSocket = window.WebSocket;
    window.WebSocket = class extends NativeSocket {
      constructor(...args) {
        super(...args);
        this.addEventListener('message', (event) => {
          if (typeof event.data !== 'string') return;
          try {
            const message = JSON.parse(event.data);
            if (message.t !== 'tick') return;
            const ownId = window.__vb?.stats?.localId;
            const self = message.players?.find((row) => row.id === ownId);
            for (const event of message.events || []) {
              if (event.kind === 'projectileLaunch' && event.type === 'seed') {
                if (event.child === true || event.salvo != null) {
                  window.__seedEvents.children.push(event);
                } else if (event.id === ownId) {
                  window.__seedEvents.carriers.push(event);
                }
              }
              if (event.kind === 'projectileExplode' && event.type === 'seed')
                window.__seedEvents.explosions.push(event);
              if (event.kind === 'block' && event.v === 0 && event.from > 0)
                window.__seedEvents.blocks.push(event);
            }
            window.__seedWire.push({ mag: self?.mag?.[${SLOT}] ?? null,
              launches: (message.events || []).filter((row) =>
                row.kind === 'projectileLaunch' && row.type === 'seed').length });
            if (window.__seedWire.length > 600) window.__seedWire.shift();
          } catch {}
        });
      }
    };
  ` });
  const liveUrl = `${base}/?debug=1&headless=1&touch=1&weapon=mgl`;
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 720, deviceScaleFactor: 1, mobile: false,
  });
  await page.send('Page.navigate', { url: liveUrl });
  await page.waitFor(`location.href === ${JSON.stringify(liveUrl)} &&
    document.getElementById('training-btn')?.disabled === false`,
  { timeoutMs: 120000, label: 'Killhouse training assets and menu' });
  await page.evaluate(`document.getElementById('training-btn').click()`);
  await page.waitFor(`window.__vb?.stats.running && window.__vb.stats.alive &&
    window.__vb.stats.weapon === 'mgl' && window.__vb.stats.lastSnapAgeMs < 1000 &&
    !window.__vb.stats.settingsOpen &&
    document.getElementById('touch-fire')?.getBoundingClientRect().width > 0 &&
    window.__seedWire?.some((row) => Number.isInteger(row.mag))`,
  { timeoutMs: 45000, label: 'authoritative Killhouse DANDELION session' });
  const liveDir = path.join(outputRoot, 'after-desktop');
  await mkdir(liveDir, { recursive: true });
  const liveShot = await page.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(path.join(liveDir, 'seed-killhouse-live.png'),
    Buffer.from(liveShot.data, 'base64'));
  // The full desktop frame is captured above. A smaller live viewport keeps
  // the headless software renderer responsive enough to drain event snapshots.
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: 640, height: 360, deviceScaleFactor: 1, mobile: false,
  });
  const liveBefore = await page.evaluate(`({
    mag: window.__seedWire.filter((row) => Number.isInteger(row.mag)).at(-1)?.mag,
    weapon: window.__vb.stats.weapon, map: document.getElementById('match-map-chip')?.textContent,
    running: window.__vb.stats.running, feet: window.__vb.stats.feet,
    yaw: window.__vb.stats.yaw, pitch: window.__vb.stats.pitch,
  })`);
  assert.equal(liveBefore.weapon, 'mgl');
  assert.ok(liveBefore.mag > 0, 'server reports a loaded launcher');
  await page.waitFor(`window.__vb.stats.spawnProtected === false`,
    { timeoutMs: 15000, label: 'spawn protection clears before the live shot' });
  await page.evaluate(`(async () => {
    const world = await import('/shared/worlddata.js');
    window.__seedWorld = world;
    const feet = window.__vb.stats.feet;
    const limits = { x0: Math.max(0, Math.floor(feet.x) - 6),
      x1: Math.min(world.SX - 1, Math.floor(feet.x) + 6),
      y0: Math.max(1, Math.floor(feet.y) - 1),
      y1: Math.min(world.SY - 1, Math.floor(feet.y) + 9),
      z0: Math.max(0, Math.floor(feet.z) - 37),
      z1: Math.min(world.SZ - 1, Math.floor(feet.z) + 3) };
    window.__seedBlockRegion = limits;
    window.__seedCountBlocks = () => {
      let count = 0;
      for (let y = limits.y0; y <= limits.y1; y++)
        for (let z = limits.z0; z <= limits.z1; z++)
          for (let x = limits.x0; x <= limits.x1; x++)
          if (world.getBlock(x, y, z) !== world.AIR) count++;
      return count;
    };
    const { Effects } = await import('/js/weapons/effects.js');
    const original = Effects.prototype.explodeBlock;
    window.__seedDebris = { calls: 0, particles: 0, materials: [] };
    Effects.prototype.explodeBlock = function (...args) {
      const before = this.impacts.particlesSpawned;
      const result = original.apply(this, args);
      window.__seedDebris.calls++;
      window.__seedDebris.particles += this.impacts.particlesSpawned - before;
      window.__seedDebris.materials.push(args[3]);
      return result;
    };
  })()`);
  const blocksBefore = await page.evaluate('window.__seedCountBlocks()');
  const pressFire = async (pointerId) => {
    await page.evaluate(`(() => {
      const fire = document.getElementById('touch-fire');
      const rect = fire.getBoundingClientRect();
      fire.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true, pointerType: 'touch', pointerId: ${pointerId},
        clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2,
      }));
    })()`);
    await page.evaluate(`(() => {
      const fire = document.getElementById('touch-fire');
      fire.dispatchEvent(new PointerEvent('pointerup', {
        bubbles: true, pointerType: 'touch', pointerId: ${pointerId},
      }));
    })()`);
  };
  // Dispatch to the actual touch control listener. CDP's emulated finger also
  // synthesizes compatibility mouse events, which can release the shared fire
  // hold in the baseline input implementation before a rendered frame sees it.
  let launched = false;
  try {
    for (let attempt = 0; attempt < 6 && !launched; attempt++) {
      const pointerId = 9381 + attempt;
      await page.evaluate(`(() => {
        const fire = document.getElementById('touch-fire');
        const rect = fire.getBoundingClientRect();
        fire.dispatchEvent(new PointerEvent('pointerdown', {
          bubbles: true, pointerType: 'touch', pointerId: ${pointerId},
          clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2,
        }));
      })()`);
      try {
        await page.waitFor(`window.__seedWire.some((row) => row.mag !== null &&
          row.mag < ${liveBefore.mag}) && window.__seedEvents.carriers.length > 0`,
        { timeoutMs: 4500, label: `server-confirmed DANDELION shot attempt ${attempt + 1}` });
        launched = true;
      } catch (error) {
        if (attempt === 5) throw error;
      } finally {
        await page.evaluate(`(() => {
          const fire = document.getElementById('touch-fire');
          fire.dispatchEvent(new PointerEvent('pointerup', {
            bubbles: true, pointerType: 'touch', pointerId: ${pointerId},
          }));
        })()`);
      }
    }
  } catch (error) {
    console.error('Live shot diagnostics:', await page.evaluate(`({
      stats: window.__vb?.stats, wire: window.__seedWire?.slice(-12),
      events: window.__seedEvents,
      input: { activeElement: document.activeElement?.id,
        firePressed: document.getElementById('touch-fire')?.getAttribute('aria-pressed'),
        elementAtCenter: document.elementFromPoint(640, 360)?.id,
        settingsOpen: window.__vb?.stats?.settingsOpen },
    })`));
    throw error;
  }
  checks.live = { ...liveBefore,
    blocksBefore,
    magAfter: await page.evaluate(`window.__seedWire.filter((row) => Number.isInteger(row.mag)).at(-1)?.mag`),
    confirmedLaunches: await page.evaluate(`window.__seedWire.reduce((sum, row) => sum + row.launches, 0)`),
  };
  // The carrier must burst into seedlets: child launches follow the carrier,
  // then seedlet explosions land. A carrier that only fuses out in the sky
  // still bursts, so this holds whatever the shot connects with.
  await page.waitFor(`window.__seedEvents.children.length >= 3`,
  { timeoutMs: 20000, label: 'server-confirmed seedlet burst launches' });
  await page.waitFor(`window.__seedEvents.explosions.length > 0`,
  { timeoutMs: 20000, label: 'server-confirmed seedlet explosions' });
  // Seedlet terrain is light (radius 1.6, power 90): spend further pods on
  // the same lane until one breaches, rather than assuming the first burst
  // connects with destructible voxels.
  for (let extra = 0; extra < 3; extra++) {
    try {
      await page.waitFor(`window.__seedEvents.blocks.length > 0 &&
        window.__seedDebris.calls > 0`,
      { timeoutMs: 8000, label: 'seedlet breach' });
      break;
    } catch {
      const magNow = await page.evaluate(
        `window.__seedWire.filter((row) => Number.isInteger(row.mag)).at(-1)?.mag`);
      if (!(magNow > 0)) break;
      await pressFire(9500 + extra);
      await page.waitFor(`window.__seedEvents.children.length >= ${5 * (extra + 2)}`,
        { timeoutMs: 8000, label: `extra DANDELION shot ${extra + 1} bursts` }).catch(() => {});
    }
  }
  try {
    await page.waitFor(`window.__seedEvents.blocks.length > 0 &&
      window.__seedDebris.calls > 0 &&
      window.__seedEvents.blocks.every((block) =>
        window.__seedWorld.getBlock(block.x, block.y, block.z) === window.__seedWorld.AIR)`,
    { timeoutMs: 20000, label: 'client applies authoritative block AIR and material debris' });
  } catch (error) {
    console.error('Client breach diagnostics:', await page.evaluate(`({
      blocks: window.__seedEvents.blocks.slice(0, 5),
      readback: window.__seedEvents.blocks.slice(0, 5).map((block) =>
        window.__seedWorld.getBlock(block.x, block.y, block.z)),
      debris: window.__seedDebris,
      explosions: window.__seedEvents.explosions,
      stats: { chunks: window.__vb.stats.chunks, lastSnapAgeMs: window.__vb.stats.lastSnapAgeMs },
    })`));
    throw error;
  }
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 720, deviceScaleFactor: 1, mobile: false,
  });
  const breachShot = await page.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(path.join(liveDir, 'seed-killhouse-breach.png'),
    Buffer.from(breachShot.data, 'base64'));
  checks.live.destruction = await page.evaluate(`({
    blocksAfter: window.__seedCountBlocks(),
    blockRegion: window.__seedBlockRegion,
    carrierLaunches: window.__seedEvents.carriers,
    childLaunches: window.__seedEvents.children,
    explosions: window.__seedEvents.explosions,
    removedBlocks: window.__seedEvents.blocks,
    localBlockReadback: window.__seedEvents.blocks.map((block) => ({
      x: block.x, y: block.y, z: block.z,
      value: window.__seedWorld.getBlock(block.x, block.y, block.z),
    })),
    debris: window.__seedDebris,
  })`);
  assert.ok(checks.live.destruction.childLaunches.length >= 3,
    'server publishes the seedlet burst launches');
  assert.ok(checks.live.destruction.removedBlocks.length > 0,
    'server removes destructible Killhouse voxels after a seedlet blast');
  assert.ok(checks.live.destruction.removedBlocks.every((block) =>
    block.v === 0 && block.from > 0), 'block events retain source material');
  assert.ok(checks.live.destruction.localBlockReadback.every((block) => block.value === 0),
    'client world applies the authoritative AIR changes');
  const region = checks.live.destruction.blockRegion;
  const removedInRegion = checks.live.destruction.removedBlocks.filter((block) =>
    block.x >= region.x0 && block.x <= region.x1 &&
    block.y >= region.y0 && block.y <= region.y1 &&
    block.z >= region.z0 && block.z <= region.z1);
  if (removedInRegion.length) assert.ok(checks.live.destruction.blocksAfter < blocksBefore,
    'local Killhouse map loses solid blocks in the sampled breach region');
  assert.ok(checks.live.destruction.debris.calls > 0 &&
    checks.live.destruction.debris.particles > 0,
  'production block FX creates material-aware debris');
  assert.ok(checks.live.magAfter < checks.live.mag, 'server ammunition decreases after touch FIRE');
  assert.ok(checks.live.confirmedLaunches > 0, 'server publishes the seed projectile');
  assert.equal(page.errors.length, 0, page.errors.join('\n'));
  checks.browserErrors = [...page.errors];
  checks.cleanupSuccessful = process.env.DANDELION_LIVE_ONLY === '1' ? null
    : checks.dynamic.bounded && checks.dynamic.disposed;

  await writeFile(path.join(outputRoot, 'browser-validation.json'),
    `${JSON.stringify(checks, null, 2)}\n`);
  console.log(`DANDELION browser QA passed: ${Object.keys(checks.captures).length} captures`);
} catch (error) {
  if (browser) console.error('Browser errors:', browser.page.errors);
  throw error;
} finally {
  await browser?.close();
  await stopServer(server);
  await rm(dataDir, { recursive: true, force: true });
}
