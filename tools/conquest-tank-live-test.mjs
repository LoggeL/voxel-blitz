// Real Conquest driving in a local server with a muted Chromium client.
// Run separately with node tools/conquest-tank-live-test.mjs.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { sleep } from './lib/async.mjs';
import { clickById, screenshotTo } from './lib/browser-helpers.mjs';
import { launchCdpSession } from './lib/cdp-session.mjs';
import { startServer, stopServer, waitForHttp } from './lib/server-process.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = path.join(root, '.artifacts/r3/driving/smoke');
const vehicle = 'window.__vb.stats.vehicle';
const seat = 'window.__vb.stats.vehicleSeat?.id';
const drive = `document.querySelector('.cq-vehicle[data-type="tank"] .cq-drive')`;
const hint = `${drive}.querySelector('.cq-drive-hint').textContent`;
const heading = `document.querySelector('.cq-vehicle .cq-vehicle-role')`;
const view = `document.querySelector('.cq-view-item[data-active="true"]')?.dataset.view`;
const server = startServer({ entry: 'tools/lib/conquest-tank-live-fixture.mjs', ipc: true, cwd: root,
  env: { VOXEL_ROOM_WARM: '0', VOXEL_BATTLEFIELD_WARM: '0', VOXEL_STRUCTURE_WARM: '0', VOXEL_NAV_WARM: '0' },
  portTimeout: 75_000, failureContext: 'live Conquest driving test' });
let browser;

async function start(page, port) {
  await page.send('Page.navigate', { url: `http://127.0.0.1:${port}/?debug=1&headless=1` });
  await page.waitFor(`!!window.__vb && document.getElementById('create-lobby-btn')?.disabled === false`,
    { timeoutMs: 120_000, label: 'live menu' });
  await clickById(page, 'create-lobby-btn');
  await page.waitFor(`document.getElementById('lobby')?.getAttribute('aria-hidden') === 'false'`);
  for (const [id, value] of [['game-mode-select', 'conquest'], ['map-select', 'frontier'], ['bot-count', '0']]) {
    await page.evaluate(`(() => {
      const field = document.getElementById('${id}');
      field.value = '${value}';
      field.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await page.waitFor(`document.getElementById('${id}').value === '${value}'`);
  }
  await clickById(page, 'lobby-ready-btn');
  await page.waitFor(`document.getElementById('lobby-start-btn').disabled === false`);
  await clickById(page, 'lobby-start-btn');
  await page.waitFor(`(window.__vb.stats.running && window.__vb.stats.ringLen > 0 && window.__vb.stats.alive) ||
      /could not prepare/i.test(document.body.innerText)`,
    { timeoutMs: 150_000, label: 'solo Conquest spawn' });
  assert.ok(await page.evaluate('window.__vb.stats.alive'), await page.evaluate('document.body.innerText.slice(0,480)'));
}

// Inspect the rendered model and the client's copy of the terrain without
// replacing any methods on the simulation, renderer or input controller.
async function observe(page, { id, cratePos }) {
  const { result } = await page.send('Runtime.evaluate', {
    expression: "import('/js/vehicles/vehicle-fx.js').then(m => m.VehicleFx.prototype)", awaitPromise: true,
  });
  const { objects } = await page.send('Runtime.queryObjects', { prototypeObjectId: result.objectId });
  return async () => {
    const state = await page.send('Runtime.callFunctionOn', {
      objectId: objects.objectId, returnByValue: true, arguments: [{ value: id }, { value: cratePos }],
      functionDeclaration: `function(id, pos) {
        const fx = this.find(f => f.view?.item(id));
        if (!fx) return null;
        const model = fx.view.item(id).model;
        const first = mesh => Array.from(mesh.instanceMatrix.array.slice(0, 16));
        return { crate: fx.getBlock(...pos), columns: fx.tankGround.columns.size,
          wheel: first(model.wheels[0]), belt: first(model.trackCleats),
          travel: Array.from(model.suspension.travel) };
      }`,
    });
    if (state.exceptionDetails) throw new Error(state.exceptionDetails.exception?.description || 'model inspection failed');
    return state.result.value;
  };
}

try {
  await mkdir(dir, { recursive: true });
  const port = await server.port;
  await waitForHttp(port);
  const mac = process.platform === 'darwin';
  browser = await launchCdpSession('about:blank', {
    width: 1440, height: 810, softwareRendering: !mac,
    extraArgs: mac ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [],
  });
  const { page } = browser;
  const shot = name => screenshotTo(page, dir, name + '.png');
  const key = (name, down) => {
    const upper = name.toUpperCase();
    const code = name === 'F2' ? 'F2' : name === ' ' ? 'Space' : 'Key' + upper;
    return page.send('Input.dispatchKeyEvent', {
      type: down ? 'keyDown' : 'keyUp', key: name, code,
      windowsVirtualKeyCode: name === 'F2' ? 113 : upper.charCodeAt(0),
    });
  };
  const tap = async name => { await key(name, true); await sleep(100); await key(name, false); };
  const wait = (goal, label) => page.waitFor(goal, { intervalMs: 40, label });
  const switchView = async name => {
    await tap('v');
    await wait(`${view} === '${name}'`, 'select ' + name);
    await sleep(450); // wait for the camera blend before capturing
    await shot(name);
  };
  const observations = {};
  const sample = async name => {
    const data = await server.request('state');
    assert.equal(data.phase, 'live');
    observations[name] = data;
    console.log(`${name}  x=${data.x.toFixed(2)} z=${data.z.toFixed(2)} m/s=${data.speed.toFixed(2)}`);
    return data;
  };
  await start(page, port);
  const parked = await server.request('stage');
  await wait(`Math.abs(window.__vb.stats.feet.x - ${parked.x}) < 1`, 'server spawn reaches client');
  const model = await observe(page, parked);
  await tap('t');
  await wait(`${seat} === 'driver' && ${vehicle}.id === '${parked.id}' && ${drive}?.hidden === false`,
    'interact enters the driver seat');
  await wait(`${drive}.dataset.gear === 'N' && ${heading}.textContent === 'E 090°'`, 'parked heading');
  const idle = await sample('idle');
  assert.equal(idle.seat, 'driver');
  assert.equal(idle.speed, 0);
  await switchView('chase');
  const before = await model();
  assert.equal(before?.crate, parked.crate, 'client loaded the road obstacle');

  // Wait on snapshots to accommodate software rendering and busy hosts.
  await key('w', true);
  await wait(`${vehicle}.speed > 1 && ${drive}.dataset.pedal === 'drive'`, 'first forward motion');
  const startMoving = await sample('starting');
  await wait(`${vehicle}.speed > 9 && ${drive}.dataset.gear === 'D'`, 'build speed');
  const running = await sample('rolling');
  assert.ok(startMoving.speed > 0 && startMoving.speed < running.speed);
  assert.ok(running.x > idle.x + 5 && running.y < idle.y, 'road slopes downhill');
  const moving = await model();
  assert.ok([...moving.wheel, ...moving.belt, ...moving.travel].every(Number.isFinite));
  // The rotational components must change even if the suspension also moves.
  assert.notDeepEqual(moving.wheel.slice(5, 7), before.wheel.slice(5, 7), 'rendered wheels turn');
  assert.notDeepEqual(moving.belt, before.belt, 'rendered belts advance');
  assert.ok(moving.columns > before.columns, 'the tracks leave ground impressions');
  await shot('rolling');

  await wait(`${vehicle}.x > ${parked.cratePos[0] + 2}`, 'drive through the road obstacle');
  const crossed = await sample('crossed');
  assert.equal(crossed.crate, 0, 'server removed the soft obstacle');
  assert.ok(crossed.revision > parked.revision);
  assert.equal((await model()).crate, 0, 'client terrain received the removal');
  const speedKmh = await page.evaluate("Number(document.querySelector('.cq-drive-speed').textContent)");
  assert.ok(Math.abs(speedKmh - crossed.speed * 3.6) < 3, 'HUD shows the moving vehicle speed in km/h');
  await key('w', false);
  await wait(`${drive}.dataset.pedal === 'coast' && ${vehicle}.speed < ${crossed.speed - 0.6}`, 'coast on release');
  const coast = await sample('coasting');
  assert.ok(coast.x > crossed.x && coast.speed > 0 && coast.speed < crossed.speed);
  await key(' ', true);
  await wait(`${drive}.dataset.pedal === 'brake' && ${hint} === 'BRAKING'`, 'show braking');
  // Stationary snapshots omit the zero-valued speed and track fields.
  await wait(`(${vehicle}.speed ?? 0) === 0 && ${drive}.dataset.gear === 'N'`, 'brake to a stop');
  await key(' ', false);
  const brake = await sample('stopped');
  assert.ok(brake.x > coast.x + 0.3 && brake.speed === 0, 'braking takes distance');

  await key('d', true);
  await wait(`${heading}.dataset.turn === 'right' && ${hint} === 'PIVOT' && ${vehicle}.yaw < ${brake.yaw - 0.7}`,
    'turn right on the spot');
  const pivot = await sample('pivot');
  await key('d', false);
  assert.ok(pivot.leftTrackSpeed > 0 && pivot.rightTrackSpeed < 0, 'counter-rotating tracks');
  assert.ok(Math.hypot(pivot.x - brake.x, pivot.z - brake.z) < 0.1);
  await wait(`${heading}.dataset.turn === ''`, 'steering settles');
  await shot('pivot');
  await key('s', true);
  await wait(`${vehicle}.speed < -2 && ${drive}.dataset.gear === 'R'`, 'engage reverse');
  await wait(`${vehicle}.z < ${pivot.z - 3}`, 'reverse to the verge');
  const reverse = await sample('reverse');
  assert.ok(reverse.speed < 0 && reverse.z < pivot.z - 2);
  await shot('reverse');
  await key('s', false);
  await key(' ', true);
  await wait(`(${vehicle}.speed ?? 0) === 0`, 'stop after reversing');
  await key(' ', false);

  await switchView('action');
  await switchView('driver');
  assert.equal(await page.evaluate(`${drive}.getClientRects().length`), 0, 'no duplicate periscope dashboard');
  await switchView('cockpit');
  await wait(`${drive}.getClientRects().length === 1`, 'restore the cockpit instruments');
  await tap('F2');
  await wait(`${seat} === 'commander' && ${drive}.hidden`, 'clear driver instruments on seat change');
  assert.equal((await sample('passenger')).seat, 'commander');
  await tap('t');
  await wait(`!${vehicle} && !${seat}`, 'leave vehicle');
  assert.equal((await sample('dismounted')).seat, null);
  assert.deepEqual(await page.evaluate('window.__vb.stats.shaderErrors'), []);
  assert.equal(await page.evaluate("document.getElementById('game').getContext('webgl2').getError()"), 0);
  assert.deepEqual(page.errors, []);
  await writeFile(path.join(dir, 'report.json'), JSON.stringify({ parked, observations, before, moving, speedKmh }, null, 2));
  console.log('Conquest driving verified', dir);
} catch (error) {
  const page = browser?.page;
  if (page) {
    await screenshotTo(page, dir, 'failure.png').catch(() => {});
    console.log('Errors', page.errors.slice(-3));
    const s = await page.evaluate('window.__vb?.stats').catch(() => ({}));
    await writeFile(path.join(dir, 'failure.json'), JSON.stringify(s || {}, null, 2));
    console.log('Observation', s?.running, s?.alive, s?.feet, s?.vehicleSeat, s?.vehicle?.id);
    console.log('server', await server.request('state').catch(e => e.message));
  }
  throw error;
} finally {
  await browser?.close();
  await stopServer(server);
}
