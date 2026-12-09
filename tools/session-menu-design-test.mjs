import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { launchCdpSession } from './lib/cdp-session.mjs';
import { startServer, stopServer, waitForHttp } from './lib/server-process.mjs';
const server = startServer({ cwd: process.cwd(), failureContext: 'session menu design' });
let browser;
try {
  const port = await server.port; await waitForHttp(port);
  browser = await launchCdpSession(`http://127.0.0.1:${port}/?debug=1&headless=1`, { width: 1536, height: 1024 });
  const page = browser.page;
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1536, height: 1024, deviceScaleFactor: 1, mobile: false });
  await page.waitFor(`window.__vbBoot?.readyMs > 0 &&
    document.getElementById('create-lobby-btn')?.disabled === false`,
  { timeoutMs: 120000, label: 'lobby creation ready after background assets' });
  await page.evaluate(`document.getElementById('create-lobby-btn').click()`);
  await page.waitFor(`document.getElementById('lobby')?.getAttribute('aria-hidden') === 'false'`);
  await mkdir('.artifacts', { recursive: true });
  const capture = async name => {
    const shot = await page.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(`.artifacts/${name}.png`, Buffer.from(shot.data, 'base64'));
  };
  await page.waitFor(`document.getElementById('lobby-map-preview').complete`);
  await capture('waiting-lobby-redesign');
  // The waiting lobby opens at the top and, except on portrait phones, fits one screen.
  assert.equal(await page.evaluate(`document.getElementById('lobby').scrollTop`), 0, 'lobby opens at the top');
  for (const [width, height, oneScreen] of [[1440, 900, true], [1280, 720, true], [844, 390, true], [667, 375, true], [390, 844, false]]) {
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const fit = await page.evaluate(`(() => {
      const lobby = document.getElementById('lobby');
      lobby.scrollTop = 0;
      const outside = ['lobby-title', 'lobby-code-val', 'lobby-copy-btn', 'lobby-leave-btn', 'lobby-ready-btn', 'lobby-start-btn']
        .filter(id => { const r = document.getElementById(id).getBoundingClientRect();
          return r.top < 0 || r.left < 0 || r.bottom > innerHeight + .5 || r.right > innerWidth + .5; });
      const preview = document.querySelector('.vb-lobby-mission-frame').getBoundingClientRect();
      return { outside, overflow: lobby.scrollHeight - lobby.clientHeight, preview: Math.min(preview.width, preview.height) };
    })()`);
    assert.deepEqual(fit.outside, [], `title, room code and actions are on screen at ${width}x${height}`);
    if (oneScreen) assert.ok(fit.overflow <= 1, `no page scroll at ${width}x${height} (overflow ${fit.overflow})`);
    assert.ok(fit.preview >= 90, `the map preview shows at ${width}x${height} (${fit.preview}px)`);
  }
  for (const width of [1280, 800, 390, 320]) {
    await page.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    assert.ok(await page.evaluate(`document.getElementById('lobby').scrollWidth <= innerWidth`));
    if (width === 390) await capture('waiting-lobby-mobile');
  }
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1536, height: 1024, deviceScaleFactor: 1, mobile: false });
  // The invite link keeps its real casing, and one Esc only asks before leaving.
  await page.evaluate(`document.getElementById('lobby-qr-btn').click()`);
  await page.waitFor(`document.getElementById('lobby-qr-dialog')?.open`);
  assert.ok(await page.evaluate(`document.querySelector('.vb-invite-qr-link').innerText.includes('?lobby=')`), 'QR dialog prints the link as it is');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: false });
  assert.ok(await page.evaluate(`(() => { const d = document.getElementById('lobby-qr-dialog'); return d.scrollHeight <= d.clientHeight + 1; })()`),
    'the whole QR dialog is visible on a landscape phone');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1536, height: 1024, deviceScaleFactor: 1, mobile: false });
  await page.evaluate(`document.getElementById('lobby-qr-close').click()`);
  for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  assert.deepEqual(await page.evaluate(`[document.getElementById('lobby').getAttribute('aria-hidden'), document.getElementById('lobby-leave-btn').textContent]`),
    ['false', 'LEAVE?'], 'the first Esc keeps the lobby and asks for confirmation');
  await page.evaluate(`document.getElementById('lobby-ready-btn').click()`);
  await page.waitFor(`!document.getElementById('lobby-start-btn').disabled`);
  await page.evaluate(`document.getElementById('lobby-start-btn').click()`);
  await page.waitFor(`window.__vb?.stats.running`, { timeoutMs: 30000 });
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await page.waitFor(`window.__vb.stats.settingsOpen`);
  await capture('ingame-menu-redesign');
  for (const [tab, visible, hidden] of [['display','showPing','sens-slider'],['debug','showHitboxes','showPing'],['controls','sens-slider','showHitboxes']]) {
    await page.evaluate(`document.getElementById('settings-tab-${tab}').click()`);
    assert.ok(await page.evaluate(`document.getElementById('settings-${visible}').getClientRects().length > 0 && document.getElementById('settings-${hidden}').getClientRects().length === 0`), tab);
  }
  await page.evaluate(`document.getElementById('settings-tab-controls').focus()`);
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight' });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight' });
  assert.equal(await page.evaluate(`document.activeElement.id`), 'settings-tab-keyboard');
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight' });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight' });
  assert.equal(await page.evaluate(`document.activeElement.id`), 'settings-tab-display');
  await page.evaluate(`document.getElementById('settings-tab-controls').click()`);
  for (const width of [1280,800,390,320]) {
    await page.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    assert.ok(await page.evaluate(`document.getElementById('settings-overlay').scrollWidth <= innerWidth`));
    if (width === 390) await capture('ingame-menu-mobile');
  }
  // With Conquest's RESPAWN as a third exit and its longest match line, the rail down to the
  // music slider fits without scrolling, no exit is squashed under its text and no tab is cut.
  await page.evaluate(`Object.assign(document.getElementById('settings-respawn-btn'), { hidden: false }).style.display = '';
    document.querySelector('#settings-overlay .vb-pause-match-name').textContent = 'CONQUEST · REDROCK CANYON'`);
  for (const [width, height] of [[568, 320], [667, 375], [800, 360], [844, 390], [800, 600], [761, 701], [390, 844], [1280, 580], [1280, 720]]) {
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const fit = await page.evaluate(`(() => {
      const rail = document.querySelector('#settings-overlay .vb-pause-rail');
      const cut = [...document.querySelectorAll('#settings-overlay :is(.vb-resume-btn,.vb-respawn-btn,.vb-leave-match-btn,.vb-settings-tab)')]
        .filter(b => b.scrollHeight > b.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1).map(b => b.textContent);
      return { over: rail.scrollHeight - rail.clientHeight, cut };
    })()`);
    assert.ok(fit.over <= 1, `pause rail fits ${width}x${height} (overflow ${fit.over}px)`);
    assert.deepEqual(fit.cut, [], `exits and tabs hold their labels at ${width}x${height}`);
  }
  // A long tab scrolls inside its panel; RESUME stays on screen.
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await page.evaluate(`document.getElementById('settings-tab-keyboard').click()`);
  assert.ok(await page.evaluate(`(() => {
    const list = document.getElementById('settings-category-panel');
    list.scrollTop = list.scrollHeight;
    const resume = document.getElementById('settings-resume-btn').getBoundingClientRect();
    return list.scrollTop > 0 && resume.top >= 0 && resume.bottom <= innerHeight;
  })()`), 'resume stays visible while keyboard bindings scroll');
  await page.evaluate(`document.getElementById('settings-resume-btn').click()`);
  await page.waitFor(`!window.__vb.stats.settingsOpen`);
  console.log('SESSION MENU DESIGN: OK (host setup, ready/start, tabs, keyboard navigation, responsive layout, resume)');
} finally { await browser?.close(); await stopServer(server); }
