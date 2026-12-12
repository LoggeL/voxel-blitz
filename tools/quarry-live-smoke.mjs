// One isolated, bot-free Fun match per viewport. The wheel, look controls,
// trigger and reload are driven through the actual input handlers. The client
// never sets match state. CDP observes the rig and the server's WebSocket.
// Run with node tools/quarry-live-smoke.mjs [desktop|phone].
// QUARRY_SLOW_FRAME=1 delays one client frame across the final extraction.
import assert from 'node:assert/strict';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { EYE_HEIGHT, FREE_WEAPON_IDS, WEAPON_IDS, WEAPONS } from '../shared/combatmath.js';
import { quarryMaterial, quarryProfile, QUARRY_RULES } from '../shared/quarry-rules.js';
import { TOUCH_LOOK_SENSITIVITY_SCALE } from '../public/js/engine/input.js';
import { MOUSE_SENSITIVITY } from '../public/js/input-settings.js';
import { clickById, screenshotTo } from './lib/browser-helpers.mjs';
import { sleep } from './lib/async.mjs';
import { launchCdpSession } from './lib/cdp-session.mjs';
import { startServer, stopServer, waitForHttp } from './lib/server-process.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const slot = WEAPON_IDS.indexOf('quarry');
const { magSize, spareMags, rpm } = WEAPONS.quarry;
const profiles = {
  desktop: { width: 1600, height: 900, mobile: false, deviceScaleFactor: 1 },
  phone: { width: 844, height: 390, mobile: true, deviceScaleFactor: 2 },
};
const self = 'window.__vb.stats.players.find(p => p.id === window.__vb.stats.localId)';
const hint = "document.querySelector('#charge-meter .vb-charge-label')?.textContent";
const waitFrames = page => page.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// Hold the client briefly between animation frames. Its server keeps
// stepping normally and the grab must survive the queued snapshots.
async function delayedFrame(page) {
  await page.waitFor(`${self}.charge >= 0.45`, { timeoutMs: 2000, intervalMs: 12 });
  const pending = page.evaluate(`new Promise(resolve => requestAnimationFrame(start => {
    debugger;
    requestAnimationFrame(end => resolve(end - start));
  }))`);
  const deadline = Date.now() + 1500;
  while (!page.events.some(e => e.method === 'Debugger.paused') && Date.now() < deadline) await sleep(10);
  await sleep(260);
  await page.send('Debugger.resume');
  const duration = await pending;
  assert.ok(duration > 200, `the intended slow frame only lasted ${duration} ms`);
  return duration;
}

// Runs in the page against the real deserialized world. Spawn points vary.
// Pick the middle of a broad upright face with some room to turn left after
// the grab. The second lift favours a different material from the first.
async function findCover(eyeHeight, range, preferred, avoid) {
  const { getBlock, isSolidBlock, shapeAt } = await import('/shared/worlddata.js');
  const { raycastVoxels } = await import('/shared/raycast.js');
  const { canQuarryBlock, quarryMaterial } = await import('/shared/quarry-rules.js');
  const { feet, yaw } = window.__vb.stats;
  const eye = [feet.x, feet.y + eyeHeight, feet.z];
  const solid = (x, y, z) => isSolidBlock(getBlock(x, y, z));
  solid.shapeAt = shapeAt;
  let best = null;
  for (let turn = -Math.PI; turn <= Math.PI; turn += 0.045) {
    const theta = yaw + turn;
    for (const slope of [0, -0.10, 0.10, -0.20, 0.18]) {
      const hit = raycastVoxels(solid, ...eye, -Math.sin(theta), slope, -Math.cos(theta), range - 0.5);
      if (!hit || hit.t < 3 || hit.ny || hit.sub || hit.y < 1) continue;
      const cell = [hit.x, hit.y, hit.z], block = getBlock(...cell);
      if (!canQuarryBlock(block) || quarryMaterial(block) === avoid) continue;
      const face = [hit.x + 0.5 + hit.nx / 2, hit.y + 0.5, hit.z + 0.5 + hit.nz / 2];
      const delta = face.map((n, i) => n - eye[i]);
      const distance = Math.hypot(...delta);
      const incidence = -(delta[0] * hit.nx + delta[2] * hit.nz) / distance;
      if (incidence < 0.55) continue;
      const score = Math.abs(turn) + Math.abs(distance - 6) / 4 + 0.4 * Math.abs(delta[1])
        + (quarryMaterial(block) === preferred ? 0 : 20);
      if (best && score >= best.score) continue;
      const heading = Math.atan2(-delta[0], -delta[2]), pitch = Math.asin(delta[1] / distance);
      // Avoid slivers behind other props where a one-pixel difference in
      // pointer or touch movement would select a nearer voxel.
      const clear = (dx, dy) => {
        const line = raycastVoxels(solid, ...eye, -Math.sin(heading + dx), Math.tan(pitch + dy), -Math.cos(heading + dx), range);
        return line && line.x === hit.x && line.y === hit.y && line.z === hit.z;
      };
      if (clear(0, 0) && [-0.01, 0.01].every(dx => clear(dx, -0.01) && clear(dx, 0.01)))
        best = { cell, block, score, distance, yaw: heading, pitch };
    }
  }
  if (!best) return null;
  // Leave enough open ground after the turn to see both the flight and
  // the drop. Facing a nearby truck at some spawns can hide an entire shot.
  let longest = -1;
  for (let angle = 0.46; angle < 1.65; angle += 0.07) {
    const yaw = best.yaw + angle;
    const clearance = Math.min(...[-0.13, 0, 0.13].map(offset =>
      raycastVoxels(solid, ...eye, -Math.sin(yaw + offset), -0.02, -Math.cos(yaw + offset), 22)?.t ?? 22));
    if (clearance > longest) { longest = clearance; best.releaseYaw = yaw; }
  }
  return best;
}

async function startMatch(page) {
  await page.waitFor("window.__vb && document.getElementById('create-lobby-btn')?.disabled === false",
    { label: 'main menu', timeoutMs: 120000 });
  await clickById(page, 'create-lobby-btn');
  await page.waitFor("document.getElementById('lobby')?.getAttribute('aria-hidden') === 'false'");
  for (const [id, value] of [['game-mode-select', 'fun'], ['map-select', 'depot'], ['bot-count', '0']]) {
    await page.evaluate(`(() => {
      const el = document.getElementById('${id}');
      el.value = '${value}';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await page.waitFor(`document.getElementById('${id}').value === '${value}'`);
  }
  await clickById(page, 'lobby-ready-btn');
  await page.waitFor("document.getElementById('lobby-start-btn')?.disabled === false");
  await clickById(page, 'lobby-start-btn');
  await page.waitFor(`__vb.stats.running && __vb.stats.alive && __vb.stats.grounded &&
    ${self}?.mag && !${self}.spawnProtected && !__vb.stats.settingsOpen`, { timeoutMs: 120000, label: 'authoritative Fun spawn' });
}

// Find the active game rig without replacing a game method or publishing it on window.
async function inspectRig(page) {
  const { result } = await page.send('Runtime.evaluate', {
    expression: "import('/js/guns/viewmodel.js').then(m => m.ViewmodelRig.prototype)", awaitPromise: true,
  });
  const { objects } = await page.send('Runtime.queryObjects', { prototypeObjectId: result.objectId });
  return async () => {
    const state = await page.send('Runtime.callFunctionOn', { objectId: objects.objectId, returnByValue: true, awaitPromise: true,
      functionDeclaration: `async function () {
        const rig = this.find(r => !r._disposed && r._id === 'quarry');
        const q = rig?._quarry;
        if (!q) return null;
        // A core behind the housing would still be inside the frustum.
        // Require an unobstructed line of sight to its centre as well.
        let surface = null;
        if (q.parts.core.visible) {
          const { Raycaster, Vector3 } = await import('/js/vendor/three.module.js');
          const eye = rig.camera.getWorldPosition(new Vector3());
          const ray = new Raycaster(eye, q.chunk.getWorldPosition(new Vector3()).sub(eye).normalize());
          const solids = [];
          rig.root.traverseVisible(o => {
            if (o.isMesh && (!o.material.transparent || o.name === 'quarry-material')) solids.push(o);
          });
          surface = ray.intersectObjects(solids, false)[0]?.object.name;
        }
        const body = rig._cur.body;
        const atlas = body.children.find(m => m.material?.map?.name === 'textures/quarry/quarry-albedo.webp')?.material;
        const textures = ['map','normalMap','roughnessMap','metalnessMap'].map(key => {
          const texture = atlas?.[key];
          return { key, name: texture?.name, width: texture?.image?.width, height: texture?.image?.height };
        });
        return { model: body.userData.blenderAsset ?? 'fallback', lod: body.userData.blenderLod, textures,
          cells: q.parts.cells.filter(c => c.visible).length, held: q.parts.core.visible, surface,
          block: q.parts.core.visible ? q.chunk?.userData.block : 0,
          socket: rig.getMuzzleWorldPos().project(rig.camera).toArray() };
      }` });
    assert.ok(!state.exceptionDetails, state.exceptionDetails?.text);
    return state.result.value;
  };
}

function observe(page, report) {
  for (const { method, params } of page.events.splice(0)) {
    if (method === 'Network.webSocketFrameSent' && params.response.opcode === 1) {
      const { t, weapon, seq, yaw, pitch, wantFire } = JSON.parse(params.response.payloadData);
      if (t !== 'input' || weapon !== slot) continue;
      // Retain the release edge even if a slow screenshot spans several
      // subsequent network frames. Start a new trace on the next press.
      if (!report.inputs.at(-1)?.wantFire) {
        if (!wantFire) continue;
        report.inputs.length = 0;
        report.pressSeq = seq;
      }
      report.inputs.push({ seq, yaw, pitch, wantFire });
      if (report.inputs.length > 12) report.inputs.shift();
    } else if (method === 'Network.webSocketFrameReceived' && params.response.opcode === 1) {
      const tick = JSON.parse(params.response.payloadData);
      for (const event of tick.events || []) {
        if (event.quarry || (event.id === report.id &&
            (event.w === 'quarry' || event.type === 'quarry' || event.kind === 'quarryGrab'))) {
          report.events.push({ ...event, ms: tick.now });
        }
      }
    } else if (method === 'Network.responseReceived' && params.response.status >= 400) {
      report.errors.push(`${params.response.status} ${params.response.url}`);
    } else if (method === 'Runtime.consoleAPICalled' && ['assert', 'error'].includes(params.type)) {
      report.errors.push(params.args.map(arg => arg.value ?? arg.description).join(' '));
    }
  }
}

async function run(base, profile) {
  const metrics = profiles[profile], { width, height, mobile } = metrics;
  const dir = path.join(root, '.artifacts/quarry/live', profile);
  await mkdir(dir, { recursive: true });
  const browser = await launchCdpSession('about:blank', { width, height,
    softwareRendering: process.platform !== 'darwin',
    extraArgs: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [] });
  const { page } = browser;
  const report = { profile, ...metrics, events: [], errors: [], grabs: [], inputs: [] };
  const capture = name => screenshotTo(page, dir, name + '.png');
  const point = selector => page.evaluate(`(() => {
    const r = document.querySelector('${selector}')?.getBoundingClientRect();
    if (!r?.width || !r?.height) throw Error('missing target ${selector}');
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  const touch = (type, where) => page.send('Input.dispatchTouchEvent', { type, touchPoints: where ? [where] : [] });
  const key = (type, name) => page.send('Input.dispatchKeyEvent', {
    type, key: name, code: 'Key' + name.toUpperCase(), windowsVirtualKeyCode: name.toUpperCase().charCodeAt(0),
  });
  const mouse = (type, where) => page.send('Input.dispatchMouseEvent', { type, ...where,
    ...(type === 'mouseMoved' ? {} : { button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 }) });
  const center = { x: width / 2, y: height / 2 };
  const press = async () => mobile ? touch('touchStart', await point('#touch-fire')) : mouse('mousePressed', center);
  const release = () => mobile ? touch('touchEnd') : mouse('mouseReleased', center);
  const ammo = (count, packs = spareMags) => page.waitFor(`
    ${self}.mag[${slot}] === ${count} && ${self}.reserve[${slot}] === ${packs} &&
    +document.getElementById('ammocount').textContent === ${count} &&
    +document.getElementById('ammoreserve').textContent === ${packs}`,
  { intervalMs: 25, timeoutMs: 5000, label: `server and HUD agree on ${count} cells and ${packs} packs` });
  async function waitEvent(kind, offset) {
    const deadline = Date.now() + 4500;
    do {
      observe(page, report);
      const found = report.events.slice(offset).find(ev => ev.kind === kind);
      if (found) return found;
      await sleep(20);
    } while (Date.now() < deadline);
    throw new Error(`Missing ${kind} in ${JSON.stringify(report.events.slice(offset))}`);
  }
  async function equip() {
    if (mobile) await touch('touchStart', await point('#touch-weapon'));
    else await key('keyDown', 'k');
    await page.waitFor('__vb.wheelOpen && document.querySelector("#weapon-wheel .vb-wheel-slot[data-members]")');
    if (mobile) await touch('touchEnd');
    report.wheel = await page.evaluate(`Array.from(document.querySelectorAll('#weapon-wheel .vb-wheel-slot'),
      s => s.dataset.members.split(' ')).flat()`);
    assert.deepEqual([...report.wheel].sort(), [...FREE_WEAPON_IDS].sort(), 'the wheel contains every free weapon once');
    assert.ok(!report.wheel.some(id => ['mgl', 'selvedge'].includes(id)));
    const tray = '#weapon-wheel .vb-wheel-tray:not(.hidden) .vb-wheel-card[data-weapon-id="quarry"]';
    const segment = await point('#weapon-wheel .vb-wheel-slot[data-members~="quarry"]');
    if (mobile) { await touch('touchStart', segment); await touch('touchEnd'); }
    else await mouse('mouseMoved', segment);
    await page.waitFor(`document.querySelector('${tray}')`);
    const card = await point(tray);
    if (mobile) await touch('touchStart', card);
    else await mouse('mouseMoved', card);
    await page.waitFor(`document.querySelector('${tray}').classList.contains('is-hl')`);
    await waitFrames(page);
    await capture('01-wheel');
    if (mobile) await touch('touchEnd');
    else await key('keyUp', 'k');
    await page.waitFor(`!__vb.wheelOpen && __vb.stats.weapon === 'quarry' && ${self}.weapon === ${slot} &&
      !${self}.deploying && document.querySelector('#charge-meter.is-visible.is-quarry') && ${hint}.includes('HOLD')`,
    { label: 'QUARRY equipped through the weapon wheel' });
    await page.waitFor(`document.querySelector('#weapon-icon[data-weapon-id="quarry"]')?.naturalWidth > 0 &&
      document.getElementById('weaponname').textContent === '${WEAPONS.quarry.name}' &&
      document.getElementById('ammoreserve').title === 'Spare power packs'`,
    { label: 'QUARRY artwork, name and spare pack caption' });
    if (!mobile) await mouse('mouseMoved', center);
    await waitFrames(page);
  }

  // Headless relative mouse movement enters the regular look listener. On
  // phones swipe to aim, then drag the same finger holding FIRE for the turn.
  async function aim(yaw, pitch, carrying = false) {
    const fire = mobile && carrying ? await point('#touch-fire') : null;
    const scale = MOUSE_SENSITIVITY.default * (mobile ? TOUCH_LOOK_SENSITIVITY_SCALE : 1);
    for (let step = 0; step < 16; step++) {
      const pose = await page.evaluate('({ yaw: __vb.stats.yaw, pitch: __vb.stats.pitch })');
      const dx = wrap(pose.yaw - yaw), dy = pose.pitch - pitch;
      if (Math.hypot(dx, dy) < 0.007) {
        // The spring crosses zero on its way to overshoot. Wait for angular
        // velocity too, so the shot belongs to a settled turn.
        return page.evaluate(`new Promise((resolve, reject) => {
          const history = [], deadline = performance.now() + 2100;
          function sample(at) {
            const { yaw, pitch, gunLag: lag } = __vb.stats;
            history.push({ at, yaw, pitch, lag: lag.yaw, tilt: lag.pitch, speed: lag.speed });
            if (history.length > 12) history.shift();
            if (Math.hypot(lag.yaw, lag.pitch) < 0.004 && lag.speed < 0.04) resolve(history);
            else if (at >= deadline) reject(Error('look did not settle ' + JSON.stringify(history)));
            else requestAnimationFrame(sample);
          }
          requestAnimationFrame(sample);
        })`);
      }
      if (mobile) {
        const finger = fire ?? { ...center };
        if (!carrying) await touch('touchStart', finger);
        finger.x += Math.max(-80, Math.min(80, dx / scale));
        finger.y += Math.max(-80, Math.min(80, dy / scale));
        await touch('touchMove', finger);
        if (!carrying) await touch('touchEnd');
      } else {
        await page.evaluate(`document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true,
          movementX: ${Math.round(dx / scale)}, movementY: ${Math.round(dy / scale)} }))`);
      }
      await waitFrames(page);
    }
    throw new Error('look did not settle on selected cover');
  }

  async function pulse(remaining, packs = spareMags) {
    const offset = report.events.length;
    await press(); await sleep(65); await release();
    if (remaining === magSize - 2) { await waitFrames(page); await capture('05-pulse'); }
    const shot = await waitEvent('projectileLaunch', offset);
    assert.equal(shot.block, 0, 'short tap fires an empty pressure ring');
    assert.equal(shot.fuse, quarryProfile().lifetimeMs);
    assert.ok(Math.abs(Math.hypot(...shot.v) - quarryProfile().speed) < 0.02);
    await ammo(remaining, packs);
    await sleep(60000 / rpm + 155);
  }

  try {
    await page.send('Network.enable');
    await page.send('Emulation.setDeviceMetricsOverride', metrics);
    if (mobile) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await page.send('Page.navigate', { url: base + '/?headless=1' + (mobile ? '&touch=1' : '') });
    await startMatch(page);
    report.id = await page.evaluate('__vb.stats.localId');
    assert.deepEqual((await page.evaluate(`${self}.owned`)).sort(), [...FREE_WEAPON_IDS].sort());
    await equip();
    const rig = await inspectRig(page);
    await ammo(magSize);
    report.ready = await rig();
    assert.equal(report.ready.model, 'quarry', 'the actual Blender asset is attached to the live camera');
    assert.equal(report.ready.lod, 'full');
    for (const texture of report.ready.textures) {
      assert.ok(texture.name?.startsWith('textures/quarry/') && texture.width > 0 && texture.height > 0,
        `QUARRY housing has a decoded ${texture.key} texture`);
    }
    assert.ok(await page.evaluate("import('/js/engine/blender-assets.js').then(m => m.hasBlenderAsset('quarry-world'))"),
      'remote avatar asset loaded');
    assert.equal(report.ready.cells, magSize);
    assert.equal(report.ready.held, false);

    async function lift(preferred, remaining, first) {
      const avoid = report.grabs[0]?.material ?? 'air';
      const source = await page.evaluate(`(${findCover})(${EYE_HEIGHT},${QUARRY_RULES.range},'${preferred}','${avoid}')`);
      assert.ok(source, 'there is destructible cover inside the reach of this spawn');
      const entry = { source, material: quarryMaterial(source.block) };
      report.grabs.push(entry);
      await aim(source.yaw, source.pitch);
      if (first) await capture('02-cover');
      const slow = !remaining && process.env.QUARRY_SLOW_FRAME === '1';
      if (slow) await page.send('Debugger.enable');
      const offset = report.events.length;
      await press();
      if (slow) {
        try { entry.slowFrameMs = await delayedFrame(page); }
        finally { await page.send('Debugger.disable'); }
      }
      const grab = await waitEvent('quarryGrab', offset);
      entry.pressSeq = report.pressSeq;
      if (first) { await waitFrames(page); await capture('02-pull'); }
      assert.deepEqual(grab.o.map(Math.floor), source.cell, 'server removed the targeted voxel');
      assert.equal(grab.block, source.block);
      assert.ok(report.events.slice(offset).some(ev => ev.kind === 'block' && ev.quarry && ev.v === 0 &&
        ev.from === grab.block && [ev.x, ev.y, ev.z].every((v, i) => v === source.cell[i])), 'authoritative block mutation');
      const material = quarryMaterial(grab.block).toUpperCase();
      await page.waitFor(`${self}.quarryBlock === ${grab.block} && !${self}.reloading &&
        document.querySelector('#charge-meter.is-visible.is-full') && ${hint}.includes('${material}') &&
        document.querySelector('#quarry-ladder:not([hidden])') &&
        import('/shared/worlddata.js').then(w => w.getBlock(${source.cell}) === w.AIR)`,
      { timeoutMs: 2200, intervalMs: 30, label: `${material} held, HUD ready and previous map cell now empty` });
      await ammo(remaining);
      entry.ackSeq = await page.evaluate(`${self}.quarryInputSeq`);
      assert.ok(entry.ackSeq >= entry.pressSeq, 'the confirmed block belongs to this trigger press');
      await sleep(285);
      entry.hint = await page.evaluate(hint);
      entry.rig = await rig();
      assert.equal(entry.rig.cells, remaining);
      assert.equal(entry.rig.block, grab.block, 'rendered material is the captured material, even on the last charge');
      assert.ok(entry.rig.socket.every(v => Math.abs(v) < 1), 'the loaded core is in the view frustum');
      assert.equal(entry.rig.surface, 'quarry-material', 'held core is visible through the open jaws');
      await capture(first ? '03-lift' : '06-last-cell');
      const { releaseYaw } = source;
      entry.turn = await aim(releaseYaw, -0.02, true);
      assert.equal((await rig()).block, grab.block, 'the same core remains held through the turn');
      assert.equal(await page.evaluate(`${self}.quarryBlock`), grab.block);
      if (first) await capture('04-carry');
      await release();
      if (first) { await waitFrames(page); await capture('05-release'); }
      const launch = await waitEvent('projectileLaunch', offset);
      entry.inputs = report.inputs.slice();
      const input = entry.inputs.find((row, i) => !row.wantFire && entry.inputs[i - 1]?.wantFire);
      const shoot = report.events.slice(offset).find(ev => ev.kind === 'shoot');
      assert.ok(input && shoot, 'wire release edge and shot event observed');
      assert.ok(input.seq > entry.ackSeq, 'block confirmation preceded trigger release');
      const serverYaw = Math.atan2(-shoot.d[0], -shoot.d[2]);
      assert.ok(Math.abs(wrap(serverYaw - input.yaw)) < 0.002 && Math.abs(Math.asin(shoot.d[1]) - input.pitch) < 0.002,
        'the server used the release packet aim before kick and spread');
      assert.equal(launch.block, grab.block);
      assert.ok(Math.abs(Math.hypot(...launch.v) - quarryProfile(grab.block).speed) < 0.02, 'material-specific velocity');
      assert.ok(Math.abs(wrap(Math.atan2(-launch.v[0], -launch.v[2]) - releaseYaw)) < 0.055,
        'the shot leaves along the new aim, not the grab direction');
      await page.waitFor(`!${self}.quarryBlock && !document.querySelector('#charge-meter.is-full') &&
        document.getElementById('quarry-ladder').hidden`,
        { timeoutMs: 1600, intervalMs: 25, label: 'release clears the carried block' });
      await ammo(remaining);
      const impact = await waitEvent('projectileExplode', report.events.indexOf(launch) + 1);
      assert.equal(impact.pid, launch.pid);
      assert.equal(impact.block, grab.block);
      assert.equal(impact.radius, 0);
      assert.ok(!impact.expired && impact.n, 'the material physically hit the Depot geometry');
      const { gravity, radius } = quarryProfile(grab.block);
      const t = Math.hypot(impact.x - launch.o[0], impact.z - launch.o[2]) / Math.hypot(launch.v[0], launch.v[2]);
      const y = launch.o[1] + t * launch.v[1] - 0.5 * gravity * t * t;
      assert.ok(Math.abs(impact.y - y) < radius + 0.09, 'contact lies on the material-specific ballistic arc');
    }

    await lift('wood', magSize - 1, true);
    await sleep(60000 / rpm + 125);
    for (let left = magSize - 2; left >= 1; left--) await pulse(left);
    await lift('metal', 0, false);
    assert.notEqual(report.grabs[0].material, report.grabs[1].material, 'two distinct live materials');
    await page.waitFor(`${self}.reloading`, { timeoutMs: 3500, label: 'the final loaded throw triggers automatic reload' });
    await page.waitFor('__vb.stats.weaponAnimation.reload?.phase >= 0.36', { intervalMs: 30, timeoutMs: 3000 });
    await capture('07-empty-reload');
    await ammo(magSize, spareMags - 1);
    await page.waitFor(`!${self}.reloading && !__vb.stats.weaponAnimation.reload`);
    await pulse(magSize - 1, spareMags - 1);
    if (mobile) { await touch('touchStart', await point('#touch-reload')); await touch('touchEnd'); }
    else { await key('keyDown', 'r'); await sleep(70); await key('keyUp', 'r'); }
    await page.waitFor(`${self}.reloading`, { timeoutMs: 3000, label: 'server accepted manual pack change' });
    await ammo(magSize, spareMags - 2);
    await page.waitFor(`!${self}.reloading && !__vb.stats.weaponAnimation.reload`);
    report.reloaded = await rig();
    assert.equal(report.reloaded.cells, magSize);
    assert.equal(report.reloaded.held, false);
    await capture('08-reloaded');
    observe(page, report);
    const count = kind => report.events.filter(e => e.kind === kind).length;
    assert.equal(count('quarryGrab'), 2, 'one extraction per sustained hold, none for taps');
    for (const kind of ['shoot', 'projectileLaunch', 'projectileExplode']) assert.equal(count(kind), magSize + 1, kind);
    report.errors.push(...page.errors, ...await page.evaluate('__vb.stats.shaderErrors'));
    assert.deepEqual(report.errors, [], 'HTTP, input, console and shader diagnostics');
    await rm(path.join(dir, 'failure.png'), { force: true });
    report.ok = true;
    console.log(`QUARRY ${profile} passed. ${report.grabs.map(g => g.hint).join(', ')}, ${count('shoot')} shots, auto and manual reload. ${dir}`);
  } catch (error) {
    observe(page, report);
    report.failure = String(error.stack || error);
    report.diagnostics = await page.evaluate(`(() => {
      const s = window.__vb?.stats;
      return s && { feet:s.feet, yaw:s.yaw, pitch:s.pitch, weapon:s.weapon, hint:${hint}, row:${self}, shaderErrors:s.shaderErrors };
    })()`).catch(() => null);
    report.errors = [...new Set([...report.errors, ...page.errors])];
    await capture('failure').catch(() => {});
    throw error;
  } finally {
    await writeFile(path.join(dir, 'report.json'), JSON.stringify(report, null, 2) + '\n');
    await browser.close();
  }
}

const selected = process.argv[2] ? [process.argv[2]] : Object.keys(profiles);
assert.ok(selected.every(p => Object.hasOwn(profiles, p)), 'choose desktop or phone');
const server = startServer({ cwd: root, portTimeout: 30000, failureContext: 'QUARRY live smoke',
  // Skip the throwaway Conquest bot match and Redrock precomputation on this Depot-only server.
  env: { VOXEL_ROOM_WARM: '0', VOXEL_BATTLEFIELD_WARM: '0' } });
try {
  const port = await server.port;
  await waitForHttp(port);
  for (const profile of selected) await run(`http://127.0.0.1:${port}`, profile);
} finally { await stopServer(server); }
