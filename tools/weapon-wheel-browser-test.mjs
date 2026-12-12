import assert from 'node:assert/strict';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { WEAPON_IDS } from '../shared/combatmath.js';
import { PAD_BUTTONS } from '../public/js/engine/gamepad.js';
import { WHEEL_SWITCH } from '../public/js/input-settings.js';
import { sleep } from './lib/async.mjs';
import { screenshotTo } from './lib/browser-helpers.mjs';
import { launchCdpSession } from './lib/cdp-session.mjs';
import { startServer, stopServer, waitForHttp } from './lib/server-process.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const shots = fileURLToPath(new URL('../.artifacts/weapon-wheel/browser/', import.meta.url));
const server = startServer({ cwd: root, entry: 'tools/lib/weapon-wheel-fixture.mjs', ipc: true,
  env: { VOXEL_ROOM_WARM: '0', VOXEL_BATTLEFIELD_WARM: '0', VOXEL_STRUCTURE_WARM: '0', VOXEL_NAV_WARM: '0' },
  portTimeout: 45_000, failureContext: 'weapon wheel browser test' });
const self = 'window.__vb.stats.players.find(p => p.id === window.__vb.stats.localId)';
let browser;

async function desktopBrowser() {
  // The normal screenshot helper prefers Playwright's headless-shell binary;
  // native pointer lock requires a full Chromium browser instead.
  const candidates = process.env.WEAPON_WHEEL_BROWSER ? [process.env.WEAPON_WHEEL_BROWSER] : [
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/chromium', '/usr/bin/google-chrome',
  ];
  for (const candidate of candidates) {
    try { await access(candidate); return candidate; } catch {}
  }
  throw new Error('Native pointer-lock test needs a desktop Chromium browser; set WEAPON_WHEEL_BROWSER to its executable.');
}

async function key(page, type, code = 'KeyK', repeat = false) {
  const name = code === 'Escape' ? 'Escape' : code.at(-1).toLowerCase();
  await page.send('Input.dispatchKeyEvent', {
    type, code, key: name, autoRepeat: repeat,
    windowsVirtualKeyCode: code === 'Escape' ? 27 : name.toUpperCase().charCodeAt(0),
  });
}

async function frames(page) {
  await page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
}

async function preview(page, name) {
  await page.evaluate(`(async () => {
    const root = document.getElementById('weapon-wheel');
    await Promise.all([...root.querySelectorAll('img')].filter(el => el.offsetWidth).map(el => el.decode()));
    await Promise.all(root.getAnimations({ subtree: true })
      .filter(anim => Number.isFinite(anim.effect?.getComputedTiming().endTime))
      .map(anim => anim.finished.catch(() => {})));
  })()`);
  assert.equal(await page.evaluate('__vb.wheelOpen'), true, 'the selector remains open throughout the preview');
  await screenshotTo(page, shots, name);
}

async function startMatch(page, url, mode = 'fun') {
  await page.send('Page.navigate', { url });
  await page.waitFor(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete' &&
    window.__vb && !window.__vb.stats.running &&
    document.getElementById('menu')?.getAttribute('aria-hidden') === 'false' &&
    document.getElementById('create-lobby-btn')?.disabled === false`, {
    label: 'new document and main menu are ready',
  });
  await page.evaluate(`document.getElementById('create-lobby-btn').click()`);
  await page.waitFor(`document.getElementById('lobby')?.getAttribute('aria-hidden') === 'false'`);
  for (const [id, value] of [['game-mode-select', mode], ['map-select', mode === 'snd' ? 'citadel' : 'depot'], ['bot-count', '0']]) {
    await page.evaluate(`(() => {
      const select = document.getElementById(${JSON.stringify(id)});
      select.value = ${JSON.stringify(value)};
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await page.waitFor(`document.getElementById(${JSON.stringify(id)}).value === ${JSON.stringify(value)}`);
  }
  await page.evaluate(`document.getElementById('lobby-ready-btn').click()`);
  await page.waitFor(`document.getElementById('lobby-start-btn')?.disabled === false`);
  await page.evaluate(`document.getElementById('lobby-start-btn').click()`);
  await page.waitFor(`window.__vb.stats.running && window.__vb.stats.alive &&
    window.__vb.stats.ringLen > 0 && !window.__vb.stats.settingsOpen`, {
    timeoutMs: 30_000, label: `live ${mode} match with no bots`,
  });
}

async function openWheel(page, count = 8) {
  await key(page, 'keyDown');
  await page.waitFor(`window.__vb.wheelOpen &&
    document.getElementById('weapon-wheel')?.getAttribute('aria-hidden') === 'false' &&
    document.querySelectorAll('#weapon-wheel .vb-wheel-slot').length === ${count}`, {
    label: `held K opens the ${count}-segment weapon wheel`, intervalMs: 20,
  });
}

/** The ring plus the segment that holds weapon `id`. */
const segmentOf = id => `document.querySelector('#weapon-wheel .vb-wheel-slot[data-members~="${id}"]')`;
const cardOf = id => `document.querySelector('#weapon-wheel .vb-wheel-tray:not(.hidden) .vb-wheel-card[data-weapon-id="${id}"]')`;

async function geometry(page, id) {
  return page.evaluate(`(() => {
    const ring = document.querySelector('#weapon-wheel .vb-wheel-ring').getBoundingClientRect();
    const slot = ${segmentOf(id)}.getBoundingClientRect();
    return {
      center: { x: ring.left + ring.width / 2, y: ring.top + ring.height / 2 },
      radius: ring.width / 2,
      slot: { x: slot.left + slot.width / 2, y: slot.top + slot.height / 2 },
    };
  })()`);
}

/** Hovers `id`: its category segment, then its tray card when it shares one. */
async function hover(page, id) {
  const wheel = await geometry(page, id);
  await mouse(page, wheel.slot);
  await page.waitFor(`${segmentOf(id)}.classList.contains('is-hl')`, { label: `${id} segment is highlighted by pointer hover` });
  const card = await page.evaluate(`(() => {
    const box = ${cardOf(id)}?.getBoundingClientRect();
    return box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null;
  })()`);
  if (card) {
    await mouse(page, card);
    await page.waitFor(`${cardOf(id)}.classList.contains('is-hl')`, { label: `${id} tray card is highlighted by pointer hover` });
  }
  return wheel;
}

async function expectSelection(page, id, label) {
  await page.waitFor(`!window.__vb.wheelOpen && window.__vb.stats.weapon === ${JSON.stringify(id)}
    && ${self}?.weapon === ${WEAPON_IDS.indexOf(id)}`, { label, intervalMs: 20, timeoutMs: 5000 });
  console.log(`ok - ${label}`);
}

async function mouse(page, point) {
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
}

async function click(page, button, point) {
  for (const type of ['mousePressed', 'mouseReleased']) {
    const buttons = type === 'mousePressed' ? { left: 1, right: 2, middle: 4 }[button] : 0;
    await page.send('Input.dispatchMouseEvent', { type, ...point, button, buttons, clickCount: 1 });
  }
}

async function setViewport(page, width, height, mobile) {
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: 5 });
  await frames(page);
}

// Hold the actual swap chip, then send browser pointer streams through the
// overlay. No calls to the wheel, the HUD or the slot controller.
async function touchCases(page) {
  const touch = (type, ...touchPoints) => page.send('Input.dispatchTouchEvent', { type, touchPoints });
  const center = selector => page.evaluate(`(() => {
    const r = ${selector}.getBoundingClientRect();
    if (!r.width || !r.height) throw new Error('Empty touch target');
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  const open = async () => {
    await touch('touchStart', await center('document.getElementById("touch-weapon")'));
    await page.waitFor('__vb.wheelOpen', { label: 'hold swap button', timeoutMs: 3000 });
    await touch('touchEnd');
    await frames(page);
  };
  const slot = id => center(segmentOf(id));
  const card = async id => {
    await page.waitFor(`!!${cardOf(id)}`, { label: `${id} tray is visible`, timeoutMs: 3000 });
    return center(cardOf(id));
  };
  const before = await page.evaluate('__vb.stats.weapon');
  await setViewport(page, 390, 844, true);
  await open();
  await touch('touchStart', await slot('knife'));
  await touch('touchCancel');
  await expectSelection(page, before, 'a cancelled touch closes the wheel without changing item');

  // Release actual browser capture, as when another overlay takes ownership.
  await open();
  await page.evaluate(`document.getElementById('weapon-wheel').addEventListener('gotpointercapture', e => {
    window.__wheelCaptured = e.pointerId;
  }, { once: true })`);
  await touch('touchStart', await slot('knife'));
  await touch('touchMove', await slot('shotgun'));
  await page.waitFor('Number.isInteger(window.__wheelCaptured)', { label: 'touch captured by the selector', timeoutMs: 2000 });
  await page.evaluate(`document.getElementById('weapon-wheel').releasePointerCapture(window.__wheelCaptured);
    delete window.__wheelCaptured`);
  await touch('touchMove', await slot('knife'));
  await touch('touchEnd');
  await expectSelection(page, before, 'loss of pointer capture cancels the gesture');

  await open();
  await touch('touchStart', await slot('quarry'));
  await touch('touchEnd');
  const quarry = await card('quarry');
  assert.equal(await page.evaluate('__vb.wheelOpen'), true, 'tapping a group leaves its cards open');
  await touch('touchStart', quarry);
  await page.waitFor(`${cardOf('quarry')}.classList.contains('is-hl')`, { label: 'touched card preview' });
  await preview(page, 'portrait.png');
  await touch('touchEnd');
  await expectSelection(page, 'quarry', 'two taps select one item in portrait');
  await open();
  const primary = { ...await slot('knife'), id: 1 };
  const secondary = { ...await slot('revolver'), id: 2 };
  await touch('touchStart', primary);
  await touch('touchStart', primary, secondary);
  await frames(page);
  assert.equal(await page.evaluate(`${segmentOf('knife')}.classList.contains('is-hl')`), true,
    'a second finger cannot steal the first finger’s active selection');
  await touch('touchEnd');
  await expectSelection(page, 'knife', 'only the first touch owns the gesture');

  await open();
  await touch('touchStart', await slot('quarry'));
  const first = await card('rocket'), second = await card('quarry');
  await touch('touchMove', { x: (first.x + second.x) / 2, y: second.y });
  await touch('touchEnd');
  await expectSelection(page, 'knife', 'lifting between tray cards cannot select a neighbour');

  await open();
  await touch('touchStart', await slot('revolver'));
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: 844, height: 390, deviceScaleFactor: 1, mobile: true,
  });
  await expectSelection(page, 'knife', 'rotating the phone during a drag cancels the gesture');
  await touch('touchEnd');
  await open();
  const start = await slot('shotgun');
  await touch('touchStart', start);
  const end = await card('shotgun');
  // Cross the seam toward the far card, rather than jumping over neighbouring sectors.
  for (let n = 1; n <= 8; n++) {
    await touch('touchMove', { x: start.x + (end.x - start.x) * n / 8, y: start.y + (end.y - start.y) * n / 8 });
  }
  await page.waitFor(`${cardOf('shotgun')}.classList.contains('is-hl')`, { label: 'dragged card preview' });
  await preview(page, 'landscape.png');
  await touch('touchEnd');
  await expectSelection(page, 'shotgun', 'one touch drag from group to tray equips on lift');
  await open();
  const { center: origin, radius, slot: left } = await geometry(page, 'revolver');
  await touch('touchStart', left);
  await touch('touchMove', { x: origin.x - 1.55 * radius, y: origin.y });
  await frames(page);
  assert.equal(await page.evaluate('__vb.wheelOpen'), true, 'a finger outside the ring cannot auto-confirm');
  await touch('touchCancel');
  await expectSelection(page, 'shotgun', 'interrupting an outward drag also cancels it');
  await setViewport(page, 1280, 800, false);
}

// Chromium has no CDP gamepad injection. Feed the standard navigator API;
// polling, deadzones, input routing, weapon state and the server are real.
async function padCases(page) {
  const pad = async (buttons = [], x = 0, y = 0) => {
    const pressed = buttons.map(action => PAD_BUTTONS[action]);
    await page.evaluate(`Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [{
      connected: true, id: 'QA', index: 0, mapping: 'standard', axes: [0, 0, ${x}, ${y}],
      buttons: Array.from({ length: 17 }, (_, i) => {
        const pressed = ${JSON.stringify(pressed)}.includes(i);
        return { pressed, touched: pressed, value: Number(pressed) };
      }),
    }] }) && true`);
    await frames(page);
  };
  const holdY = async () => {
    await pad(['weapon']);
    await page.waitFor('__vb.wheelOpen', { timeoutMs: 3000, label: 'pad Y hold' });
    await pad();
    assert.equal(await page.evaluate('__vb.wheelOpen'), true, 'releasing Y keeps the wheel open');
  };
  await pad();
  await holdY();
  await pad([], -1);
  await sleep(250);
  assert.equal(await page.evaluate(`__vb.wheelOpen && ${segmentOf('revolver')}.classList.contains('is-hl')`),
    true, 'a held stick points to the same segment without accumulating a flick');
  await pad([], 1);
  assert.equal(await page.evaluate(`${segmentOf('sniper')}.classList.contains('is-hl')`), true,
    'reversing the stick points directly to the opposite segment');
  await pad(['slotUp'], 1);
  await pad([], 1);
  assert.equal(await page.evaluate(`${cardOf('lance')}?.classList.contains('is-hl')`), true,
    'a held stick cannot undo a D-pad step inside the group');
  await pad([], 0.02);
  assert.equal(await page.evaluate(`${cardOf('lance')}?.classList.contains('is-hl')`), true,
    'resting the stick in the dead zone preserves the chosen card');
  await pad(['crouch']);
  await expectSelection(page, 'shotgun', 'B cancels the gamepad wheel');
  await pad();
  await holdY();
  await pad([], -1);
  await pad();
  await page.evaluate("Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] }) && true");
  await expectSelection(page, 'shotgun', 'disconnecting the pad owner cancels the wheel');
  await pad();
  await holdY();
  await pad([], -1);
  await pad();
  const slot = WEAPON_IDS.indexOf('revolver');
  const rounds = await page.evaluate(`${self}.mag[${slot}]`);
  await pad(['fire']);
  await expectSelection(page, 'revolver', 'RT confirms the stick selection');
  await page.waitFor(`!${self}.deploying && !${self}.spawnProtected`, { label: 'selected item ready' });
  await sleep(350);
  assert.equal(await page.evaluate(`${self}.mag[${slot}]`), rounds, 'a still-held RT cannot fire after selection');
  await pad();
  await pad(['fire']);
  await pad();
  await page.waitFor(`${self}.mag[${slot}] === ${rounds - 1}`, { label: 'fresh RT press fires once', timeoutMs: 3000 });
  await page.evaluate('delete navigator.getGamepads');
  console.log('ok - RT must be released before a new trigger press is accepted');
}

async function inventoryCases(page, url) {
  await startMatch(page, url, 'snd');
  const roster = async command => {
    const ids = await server.request(command);
    await page.waitFor(`${self}?.owned?.join() === ${JSON.stringify(ids.join())}`,
      { label: `S&D loadout update ${command}` });
    await frames(page);
    return ids.length;
  };
  let count = await roster('issue');
  await openWheel(page, count);
  await hover(page, 'shotgun');
  count = await roster('removeFirst');
  assert.equal(await page.evaluate(`${segmentOf('shotgun')}.classList.contains('is-hl')`), true,
    'removing an earlier slot keeps the selection by ID');
  await key(page, 'keyUp');
  await expectSelection(page, 'shotgun', 'the intended slot survives a server inventory reorder');
  await openWheel(page, count);
  await hover(page, 'smg');
  count = await roster('removePointed');
  await key(page, 'keyUp');
  await expectSelection(page, 'shotgun', 'a removed item cannot switch to its old neighbour');
  await setViewport(page, 390, 844, true);
  count = await roster('issue');
  await openWheel(page, count);
  const { slot } = await geometry(page, 'knife');
  await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [slot] });
  await page.waitFor(`${segmentOf('knife')}.classList.contains('is-hl')`, { label: 'finger held over an owned item' });
  count = await roster('removeFirst');
  await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await key(page, 'keyUp');
  await expectSelection(page, 'shotgun', 'a changing inventory cancels an active drag without switching');
  await openWheel(page, count);
  await hover(page, 'knife');
  await roster('clear');
  await page.waitFor('!__vb.wheelOpen', { label: 'empty loadout dismisses the wheel', timeoutMs: 3000 });
  await key(page, 'keyUp');
  await frames(page);
  assert.equal(await page.evaluate('__vb.wheelOpen'), false, 'no ghost wheel on late release');
  console.log('ok - empty inventory dismisses the wheel and ignores the late release');
}

// A single page task guarantees that no animation frame runs between press,
// movement, scroll, release and any late events. Native pointer lock stays on.
async function fastInput(page, radius) {
  const task = events => page.evaluate(`(() => {
    for (const token of ${JSON.stringify(events)}) {
      if (token === 'scroll') document.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true }));
      else if (typeof token === 'number') document.dispatchEvent(new MouseEvent('mousemove', {
        movementX: Math.round(token * ${radius}), movementY: 0, bubbles: true,
      }));
      else {
        const code = token.slice(1);
        window.dispatchEvent(new KeyboardEvent(token[0] === '+' ? 'keydown' : 'keyup', {
          code, key: code.at(-1).toLowerCase(), bubbles: true,
        }));
      }
    }
  })()`);
  const digit = ['+Digit5', '-Digit5'];
  await task(['+KeyK', -1, '-KeyK']);
  await expectSelection(page, 'revolver', 'a K press, move and release in one frame equips the intended weapon');
  await task(['+KeyK', 1, '-KeyK', -3]);
  await expectSelection(page, 'sniper', 'movement after K release cannot overwrite the released selection');
  await task(['+KeyK', ...digit, '-KeyK']);
  await expectSelection(page, WEAPON_IDS[4], 'a digit before the first wheel frame is accepted');
  await task(['+KeyK', 1, 'scroll', '-KeyK']);
  await expectSelection(page, 'lance', 'same-frame movement chooses a group before scrolling within it');
  await sleep(WHEEL_SWITCH.cooldownMs + 20);
  await task(['+KeyK', -1, '-KeyK', 3, 'scroll', ...digit]);
  await expectSelection(page, 'revolver', 'movement, scrolling and digits after release do not overwrite it');
  await frames(page);
  assert.equal(await page.evaluate('__vb.stats.weapon'), 'revolver', 'late input does not leak to the next frame');
}

// Left is the one-weapon SIDEARM segment, right the PRECISION category.
const leftWeapon = 'revolver';
const rightWeapon = 'sniper';

async function unlockedCases(page) {
  assert.equal(await page.evaluate('document.pointerLockElement === null'), true,
    'unlocked session uses the rendered pointer target');

  const before = await page.evaluate('window.__vb.stats.weapon');
  await openWheel(page);
  await key(page, 'keyDown', 'KeyK', true);
  await key(page, 'keyDown', 'KeyW');
  await key(page, 'keyUp', 'KeyW');
  await frames(page);
  assert.equal(await page.evaluate('window.__vb.wheelOpen'), true,
    'K repeat and an ordinary movement key do not cancel the wheel');
  console.log('ok - K repeat and movement keys keep the wheel open');

  let wheel = await hover(page, 'knife');
  assert.equal(await page.evaluate('window.__vb.stats.weapon'), before,
    'hovering a segment previews without equipping before K release');
  assert.equal(await page.evaluate('window.__vb.wheelOpen'), true);
  if (process.env.WEAPON_WHEEL_SCREENSHOT) {
    const screenshot = await page.send('Page.captureScreenshot', { format: 'png' }, 15_000);
    await writeFile(process.env.WEAPON_WHEEL_SCREENSHOT, Buffer.from(screenshot.data, 'base64'));
  }
  await key(page, 'keyUp');
  await expectSelection(page, 'knife', 'K release equips the visibly highlighted card');

  await openWheel(page);
  await hover(page, 'quarry');
  assert.equal(await page.evaluate("document.querySelector('#weapon-wheel .vb-wheel-hub-cls').textContent"), 'TAP TO PULSE · HOLD TO LIFT A BLOCK');
  await preview(page, 'desktop.png');
  await key(page, 'keyUp');
  await expectSelection(page, 'quarry', 'K release equips the QUARRY from its category tray');
  await page.waitFor(`document.querySelector('#charge-meter.is-visible.is-quarry .vb-charge-label')?.textContent === 'TAP · HOLD ON COVER'`,
    { label: 'QUARRY explains how to lift cover on equip' });

  await openWheel(page);
  await mouse(page, { x: wheel.center.x + wheel.radius * 1.55, y: wheel.center.y });
  await frames(page);
  assert.equal(await page.evaluate('window.__vb.wheelOpen'), true, 'a flick toward a category waits for the choice');
  await key(page, 'keyUp');
  await expectSelection(page, rightWeapon, 'K release takes the pointed category\'s weapon');

  await openWheel(page);
  await mouse(page, { x: wheel.center.x - wheel.radius * 1.55, y: wheel.center.y });
  await frames(page);
  assert.equal(await page.evaluate('__vb.wheelOpen'), true, 'unlocked hover cannot auto-commit a singleton');
  await key(page, 'keyUp');
  await expectSelection(page, leftWeapon, 'an unlocked selection waits for release even outside the ring');
  await openWheel(page);
  const cancel = await hover(page, 'knife');
  await click(page, 'right', cancel.slot);
  await expectSelection(page, leftWeapon, 'right mouse cancels under an unlocked pointer');
  await key(page, 'keyUp');

  await openWheel(page);
  wheel = await geometry(page, 'knife');
  await mouse(page, wheel.center);
  await key(page, 'keyUp');
  await expectSelection(page, leftWeapon, 'releasing K in the center keeps the current weapon');
  await openWheel(page);
  await key(page, 'keyDown', 'Escape');
  await key(page, 'keyUp', 'Escape');
  await key(page, 'keyUp');
  await expectSelection(page, leftWeapon, 'Escape cancels selection without changing the weapon');
  assert.equal(await page.evaluate('window.__vb.stats.settingsOpen'), false,
    'wheel Escape does not also open the pause menu');
  await openWheel(page);
  await hover(page, 'knife');
  await key(page, 'keyDown', 'Digit2');
  await key(page, 'keyUp', 'Digit2');
  await expectSelection(page, 'smg', 'a digit overrides a hovered item before K release');
  await key(page, 'keyUp');
  await openWheel(page);
  const { slot } = await geometry(page, leftWeapon);
  await click(page, 'left', slot);
  await expectSelection(page, leftWeapon, 'an unlocked click selects its target without waiting for K release');
  await key(page, 'keyUp');
  await openWheel(page);
  wheel = await hover(page, 'knife');
  await page.evaluate(`(() => {
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyK', key: 'k', bubbles: true }));
    document.getElementById('weapon-wheel').dispatchEvent(new PointerEvent('pointermove', {
      pointerType: 'mouse', clientX: ${wheel.center.x + wheel.radius * 1.55},
      clientY: ${wheel.center.y}, bubbles: true,
    }));
  })()`);
  await expectSelection(page, 'knife', 'unlocked pointer movement after K release preserves the released choice');
  await openWheel(page);
  const left = await hover(page, leftWeapon);
  await page.evaluate("window.dispatchEvent(new Event('blur'))");
  await expectSelection(page, 'knife', 'focus loss cancels the current preview');
  await page.evaluate("window.dispatchEvent(new Event('focus'))");
  await key(page, 'keyUp');
  await page.evaluate(`(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK', key: 'k', bubbles: true }));
    document.dispatchEvent(new MouseEvent('mousemove', {
      clientX: ${left.slot.x}, clientY: ${left.slot.y}, bubbles: true,
    }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyK', key: 'k', bubbles: true }));
  })()`);
  await expectSelection(page, leftWeapon, 'a fast unlocked pointer gesture survives opening on the next frame');
}

async function lockedCases(page) {
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await page.send('Page.bringToFront');
  const center = await page.evaluate('({ x: innerWidth / 2, y: innerHeight / 2 })');
  await mouse(page, center);
  await frames(page);
  await page.evaluate(`document.pointerLockElement || document.getElementById('game').requestPointerLock()`);
  await page.waitFor(`document.pointerLockElement === document.getElementById('game')`, {
    label: 'real desktop pointer lock',
  });
  await mouse(page, center);
  // Let the initial lock and camera recenter finish before measuring whether
  // the radial gesture changes the view. Native mouse events can lag the lock.
  await page.waitFor('window.__vb.stats.grounded', { label: 'settled spawn' });
  await page.evaluate('new Promise(resolve => setTimeout(resolve, 280))');
  await frames(page);
  const aim = await page.evaluate('({ yaw: window.__vb.stats.yaw, pitch: window.__vb.stats.pitch })');
  await openWheel(page);
  const wheel = await geometry(page, leftWeapon);
  await mouse(page, { x: center.x - wheel.radius, y: center.y });
  await page.waitFor(`${segmentOf(leftWeapon)}.classList.contains('is-hl')`, {
    label: 'locked movement highlights the left segment at its visible radius',
  });
  assert.equal(await page.evaluate('window.__vb.wheelOpen'), true,
    'locked movement to the segment waits for release');
  await key(page, 'keyUp');
  await expectSelection(page, leftWeapon, 'locked pointer hover and K release equip the left segment');
  const aimAfter = await page.evaluate('({ yaw: window.__vb.stats.yaw, pitch: window.__vb.stats.pitch })');
  assert.deepEqual(aimAfter, aim, 'steering the locked wheel does not turn the player view');

  const steer = (dx, dy = 0) => page.evaluate(`document.dispatchEvent(new MouseEvent('mousemove', {
    movementX: ${dx}, movementY: ${dy}, bubbles: true,
  }))`);
  // The category on the right never commits on a flick; K release takes its weapon.
  const takeRight = async () => {
    await openWheel(page);
    await steer(wheel.radius);
    await key(page, 'keyUp');
    await expectSelection(page, rightWeapon, 'locked movement to a category and K release take its weapon');
  };
  await takeRight();
  await openWheel(page);
  await steer(-wheel.radius * 1.55);
  await expectSelection(page, leftWeapon, 'one fast locked radial motion keeps its full distance and equips');
  await key(page, 'keyDown', 'KeyK', true);
  await frames(page);
  assert.equal(await page.evaluate('window.__vb.wheelOpen'), false);
  await key(page, 'keyUp');
  await expectSelection(page, leftWeapon, 'holding K after a locked flick never reopens the wheel');
  await takeRight();

  await fastInput(page, wheel.radius);
  await click(page, 'middle', center);
  await page.waitFor('__vb.wheelOpen', { label: 'middle-button click opens the wheel' });
  await steer(wheel.radius);
  await click(page, 'middle', center);
  await expectSelection(page, leftWeapon, 'another middle-button click cancels without equipping');
  await openWheel(page);
  await steer(0, wheel.radius * .7);
  await page.waitFor(`${cardOf('rocket')}?.classList.contains('is-hl')`, { label: 'downward aim opens launcher cards' });
  await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...center, deltaX: 0, deltaY: 100 });
  await page.waitFor(`${cardOf('quarry')}?.classList.contains('is-hl')`, { label: 'scroll moves to the second card' });
  await preview(page, 'desktop-locked.png');
  await key(page, 'keyUp');
  await expectSelection(page, 'quarry', 'a mouse wheel notch selects within the pointed category');
  await openWheel(page);
  await steer(0, wheel.radius * .7);
  await page.waitFor(`${cardOf('quarry')}?.matches('.is-hl.is-current')`, { label: 'equipped choice is restored' });
  await preview(page, 'desktop-equipped.png');
  await key(page, 'keyUp');
  await expectSelection(page, 'quarry', 'the equipped item is previewed when its group is reopened');
  assert.equal(await page.evaluate(`document.pointerLockElement === document.getElementById('game')`), true);
  assert.deepEqual(page.errors, [], 'no browser runtime or resource errors');
}

try {
  await mkdir(shots, { recursive: true });
  const port = await server.port;
  await waitForHttp(port);
  const url = `http://127.0.0.1:${port}/?debug=1&headless=1`;
  const renderer = process.platform === 'darwin'
    ? { softwareRendering: false, extraArgs: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } : {};
  browser = await launchCdpSession('about:blank', renderer);
  const { page } = browser;
  await setViewport(page, 1280, 800, false);
  await startMatch(page, url + '&touch=1');
  await unlockedCases(page);
  await touchCases(page);
  await padCases(page);
  await inventoryCases(page, url + '&touch=1');
  assert.deepEqual(page.errors, [], 'no browser runtime or resource errors during touch, gamepad or S&D');

  await browser.close();
  // Chromium headless rejects native pointer lock, so this phase uses a
  // disposable desktop window and still drives every action through CDP.
  browser = await launchCdpSession('about:blank', { ...renderer, browser: await desktopBrowser(), headless: false });
  await setViewport(browser.page, 1280, 800, false);
  await startMatch(browser.page, url);
  await lockedCases(browser.page);
  console.log('Weapon wheel: free and locked mouse, keyboard, touch, virtual gamepad and S&D inventory transitions passed.');
} catch (error) {
  if (browser) {
    await screenshotTo(browser.page, shots, 'failure.png').catch(() => {});
    console.error('Weapon wheel failure state:', await browser.page.evaluate(`({
      running: window.__vb?.stats?.running, weapon: window.__vb?.stats?.weapon,
      wheelOpen: window.__vb?.wheelOpen, settingsOpen: window.__vb?.stats?.settingsOpen,
      pointerLocked: !!document.pointerLockElement,
      highlight: [...document.querySelectorAll('#weapon-wheel .vb-wheel-slot')].findIndex(slot => slot.classList.contains('is-hl')),
      errors: document.querySelector('#error-overlay')?.textContent,
    })`).catch(() => null));
    if (browser.page.errors.length) console.error('Browser errors:', browser.page.errors);
    if (server.stderr) console.error('Fixture server:', server.stderr);
  }
  throw error;
} finally {
  await browser?.close();
  await stopServer(server);
}
