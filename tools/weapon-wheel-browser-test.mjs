import assert from 'node:assert/strict';
import { access, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { launchCdpSession } from './lib/cdp-session.mjs';
import { startServer, stopServer, waitForHttp } from './lib/server-process.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const server = startServer({ cwd: root, failureContext: 'weapon wheel browser test' });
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
  const name = code === 'Escape' ? 'Escape' : code.slice(3).toLowerCase();
  await page.send('Input.dispatchKeyEvent', {
    type, code, key: name, autoRepeat: repeat,
    windowsVirtualKeyCode: code === 'Escape' ? 27 : name.toUpperCase().charCodeAt(0),
  });
}

async function frames(page) {
  await page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
}

async function startMatch(page, url) {
  await page.send('Page.navigate', { url });
  await page.waitFor(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete' &&
    window.__vb && !window.__vb.stats.running &&
    document.getElementById('menu')?.getAttribute('aria-hidden') === 'false' &&
    document.getElementById('create-lobby-btn')?.disabled === false`, {
    label: 'new document and main menu are ready',
  });
  await page.evaluate(`document.getElementById('create-lobby-btn').click()`);
  await page.waitFor(`document.getElementById('lobby')?.getAttribute('aria-hidden') === 'false'`);
  for (const [id, value] of [['game-mode-select', 'fun'], ['map-select', 'depot'], ['bot-count', '0']]) {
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
    timeoutMs: 30_000, label: 'live Fun match with no bots',
  });
}

async function openWheel(page) {
  await key(page, 'keyDown');
  await page.waitFor(`window.__vb.wheelOpen &&
    document.getElementById('weapon-wheel')?.getAttribute('aria-hidden') === 'false' &&
    document.querySelectorAll('#weapon-wheel .vb-wheel-slot').length === 8`, {
    label: 'held K opens the category weapon wheel',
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
  await page.waitFor(`!window.__vb.wheelOpen && window.__vb.stats.weapon === ${JSON.stringify(id)}`, { label });
  console.log(`ok - ${label}`);
}

async function mouse(page, point) {
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
}

try {
  const port = await server.port;
  await waitForHttp(port);
  const url = `http://127.0.0.1:${port}/?debug=1&headless=1`;
  browser = await launchCdpSession(url + '&touch=1');
  let { page } = browser;
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 800, deviceScaleFactor: 1, mobile: false,
  });
  await startMatch(page, url + '&touch=1');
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

  // Left is the one-weapon SIDEARM segment, right the PRECISION category.
  const leftWeapon = 'revolver';
  const rightWeapon = 'sniper';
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
  await hover(page, 'selvedge');
  assert.equal(await page.evaluate("document.querySelector('#weapon-wheel .vb-wheel-hub-cls').textContent"), 'PIN TWO SURFACES TO SEND A PULSE');
  await key(page, 'keyUp');
  await expectSelection(page, 'selvedge', 'K release equips the SELVEDGE from its category tray');

  await openWheel(page);
  await mouse(page, { x: wheel.center.x + wheel.radius * 1.55, y: wheel.center.y });
  await frames(page);
  assert.equal(await page.evaluate('window.__vb.wheelOpen'), true, 'a flick toward a category waits for the choice');
  await key(page, 'keyUp');
  await expectSelection(page, rightWeapon, 'K release takes the pointed category\'s weapon');

  await openWheel(page);
  await mouse(page, { x: wheel.center.x - wheel.radius * 1.55, y: wheel.center.y });
  await expectSelection(page, leftWeapon, 'outward radial mouse movement equips before K release');
  for (let i = 0; i < 3; i++) await key(page, 'keyDown', 'KeyK', true);
  await frames(page);
  assert.equal(await page.evaluate('window.__vb.wheelOpen'), false,
    'a continued K hold does not reopen after radial selection');
  await key(page, 'keyUp');
  await frames(page);
  assert.equal(await page.evaluate('window.__vb.stats.weapon'), leftWeapon);
  console.log('ok - radial selection stays closed until the held K is released');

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
  wheel = await hover(page, 'knife');
  await page.evaluate(`(() => {
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyK', key: 'k', bubbles: true }));
    document.getElementById('weapon-wheel').dispatchEvent(new PointerEvent('pointermove', {
      pointerType: 'mouse', clientX: ${wheel.center.x + wheel.radius * 1.55},
      clientY: ${wheel.center.y}, bubbles: true,
    }));
  })()`);
  await expectSelection(page, 'knife', 'unlocked pointer movement after K release preserves the released choice');

  await browser.close();
  // Chromium headless rejects native pointer lock, so this phase uses a
  // disposable desktop window and still drives every action through CDP.
  browser = await launchCdpSession(url, { browser: await desktopBrowser(), headless: false });
  page = browser.page;
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 800, deviceScaleFactor: 1, mobile: false,
  });
  await startMatch(page, url);
  await page.send('Page.bringToFront');
  const center = await page.evaluate('({ x: innerWidth / 2, y: innerHeight / 2 })');
  await mouse(page, center);
  await frames(page);
  await page.evaluate(`document.getElementById('game').requestPointerLock()`);
  await page.waitFor(`document.pointerLockElement === document.getElementById('game')`, {
    label: 'real desktop pointer lock',
  });
  await mouse(page, center);
  await frames(page);
  const aim = await page.evaluate('({ yaw: window.__vb.stats.yaw, pitch: window.__vb.stats.pitch })');
  await openWheel(page);
  wheel = await geometry(page, leftWeapon);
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

  const steer = dx => page.evaluate(`document.dispatchEvent(new MouseEvent('mousemove', { movementX: ${dx}, movementY: 0, bubbles: true }))`);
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
  await takeRight();

  // One task delivers all three events before the next animation frame. The
  // queued mouse delta and release must survive opening on that later frame.
  await page.evaluate(`(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK', key: 'k', bubbles: true }));
    document.dispatchEvent(new MouseEvent('mousemove', { movementX: ${-wheel.radius}, movementY: 0, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyK', key: 'k', bubbles: true }));
  })()`);
  await expectSelection(page, leftWeapon, 'a K press, move and release in one frame equips the intended weapon');
  await page.evaluate(`(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK', key: 'k', bubbles: true }));
    document.dispatchEvent(new MouseEvent('mousemove', { movementX: ${wheel.radius}, movementY: 0, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyK', key: 'k', bubbles: true }));
    document.dispatchEvent(new MouseEvent('mousemove', { movementX: ${-wheel.radius * 3}, movementY: 0, bubbles: true }));
  })()`);
  await expectSelection(page, rightWeapon, 'movement after K release cannot overwrite the released selection');
  assert.equal(await page.evaluate(`document.pointerLockElement === document.getElementById('game')`), true);
  assert.deepEqual(page.errors, [], 'no browser runtime or resource errors');
  console.log('Weapon wheel browser: unlocked and locked hover/release, radial selection, K repeat, cancel, dead zone and fast input verified.');
} catch (error) {
  if (browser) {
    console.error('Weapon wheel failure state:', await browser.page.evaluate(`({
      stats: window.__vb?.stats, wheelOpen: window.__vb?.wheelOpen,
      pointerLocked: !!document.pointerLockElement,
      highlight: [...document.querySelectorAll('#weapon-wheel .vb-wheel-slot')].findIndex(slot => slot.classList.contains('is-hl')),
      errors: document.querySelector('#error-overlay')?.textContent,
    })`).catch(() => null));
  }
  throw error;
} finally {
  await browser?.close();
  await stopServer(server);
}
