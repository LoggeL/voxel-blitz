// Proves the menu is immediately interactive and playable before heavy assets
// finish. Every Blender file and weapon sample is parked at the network layer
// (CDP Fetch) while the menu is used: all Play buttons and lobby directory
// actions are enabled right away without gating on Blender assets, clicking
// Play while assets are paused opens the loading overlay and waits for the
// held assets, and once unpaused quick play completes cleanly into live play.
// Usage: node tools/menu-first-boot-test.mjs
import assert from 'node:assert/strict';
import { launchCdpSession } from './lib/cdp-session.mjs';
import { startServer, stopServer, waitForHttp } from './lib/server-process.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const server = startServer({ failureContext: 'menu-first boot test' });
let browser;
try {
  const port = await server.port;
  await waitForHttp(port);
  const origin = `http://127.0.0.1:${port}`;
  // Start on a neutral same-origin document so interception is armed before the game loads.
  browser = await launchCdpSession(`${origin}/assets/ui/menu-type-scuffs.svg`);
  const { page } = browser;
  const held = new Map();
  const collectHeld = () => {
    for (const event of page.events) {
      if (event.method !== 'Fetch.requestPaused') continue;
      const { requestId, request } = event.params;
      if (!held.has(requestId)) held.set(requestId, request.url);
    }
    return held.size;
  };
  await page.send('Fetch.enable', { patterns: [
    { urlPattern: '*/assets/blender/*', requestStage: 'Request' },
    { urlPattern: '*/assets/audio/weapons/*', requestStage: 'Request' },
  ] });
  await page.send('Page.navigate', { url: `${origin}/?headless=1&lobby=abcde` });
  await page.waitFor(`window.__vbBoot?.readyMs > 0 && !document.getElementById('loading-screen').open && !!document.getElementById('play-btn')`,
    { timeoutMs: 60_000, label: 'interactive menu' });
  const readyMs = await page.evaluate('window.__vbBoot.readyMs');

  // The model library is loading in the background and its requests are parked.
  await page.waitFor(`window.__vbAssets.status.tasks.models === 'active'`, { label: 'model library loading in the background' });
  for (let attempt = 0; attempt < 200 && collectHeld() === 0; attempt++) await sleep(50);
  assert.ok(held.size > 0, 'Blender requests are held at the network layer');
  const pending = JSON.parse(await page.evaluate('JSON.stringify(window.__vbAssets.status)'));
  assert.equal(pending.idle, false);
  assert.equal(pending.tasks.models, 'active');
  assert.notEqual(pending.tasks.audio, 'done');

  // Instant-Play contract: the menu is immediately interactive and Play buttons
  // are NOT gated on Blender models or audio samples.
  assert.equal(await page.evaluate(`document.getElementById('play-btn').disabled`), false, 'quick play is enabled immediately while heavy assets load');
  assert.equal(await page.evaluate(`document.getElementById('create-lobby-btn').disabled`), false, 'lobby creation is enabled immediately while heavy assets load');
  assert.equal(await page.evaluate(`document.getElementById('browse-lobbies-btn').disabled`), false, 'lobby browsing is enabled immediately while heavy assets load');
  assert.equal(await page.evaluate(`document.getElementById('training-btn').disabled`), false, 'training is enabled immediately while heavy assets load');
  assert.equal(await page.evaluate(`document.getElementById('menu-load-bar').hidden`), true, 'the old gating load bar stays hidden under instant-Play');

  // ?lobby= invitation still opens the browser with its normalized code focused.
  await page.waitFor(`document.getElementById('lobby-browser').open && document.getElementById('join-code-input').value === 'ABCDE'`,
    { label: 'invite code opens lobby browser' });
  assert.equal(await page.evaluate(`document.activeElement.id`), 'join-code-input', 'the invitation focuses its normalized code');
  await page.evaluate(`document.getElementById('lobby-browser-close').click()`);
  await page.waitFor(`document.activeElement.id === 'browse-lobbies-btn'`, { label: 'closing invitation returns focus to browse button' });

  // Lobby directory rows and controls are immediately usable while heavy assets load.
  await page.evaluate(`(() => {
    window.__originalDirectoryFetch = window.fetch;
    window.fetch = (url, options) => url === '/api/lobbies'
      ? Promise.resolve({ ok: true, json: async () => ({ lobbies: [
        { code: 'FGHIJ', host: 'Open room', gameMode: 'tdm', map: 'foundry', players: 1, capacity: 8, phase: 'waiting', passwordRequired: false },
        { code: 'KLMNO', host: 'Full room', gameMode: 'duel', map: 'depot', players: 2, capacity: 2, phase: 'waiting', passwordRequired: false }
      ] }) }) : window.__originalDirectoryFetch(url, options);
    document.getElementById('browse-lobbies-btn').click();
  })()`);
  await page.waitFor(`document.querySelectorAll('.vb-browser-room').length === 2`);
  assert.equal(await page.evaluate(`document.querySelectorAll('.vb-browser-room button')[0].disabled`), false,
    'open directory room admission is enabled immediately while heavy assets load');
  assert.equal(await page.evaluate(`document.querySelectorAll('.vb-browser-room button')[1].disabled`), true,
    'full directory rooms remain disabled');
  await page.evaluate(`window.fetch = window.__originalDirectoryFetch; delete window.__originalDirectoryFetch; document.getElementById('lobby-browser-refresh').click()`);
  await page.waitFor(`!!document.querySelector('.vb-browser-empty')`);
  assert.equal(await page.evaluate(`!document.getElementById('join-lobby-btn').disabled && !document.getElementById('browser-create-lobby-btn').disabled && !document.querySelector('.vb-browser-empty button').disabled`), true,
    'code, sidebar and empty-directory actions are enabled immediately while heavy assets load');
  assert.equal(await page.evaluate(`document.getElementById('lobby-browser-join-status').textContent`), '',
    'no gating status message appears while heavy assets load');
  await page.evaluate(`document.getElementById('lobby-browser-close').click()`);

  // ARMORY entry and background asset status strip are present on first paint.
  assert.ok(await page.evaluate(`!!document.getElementById('career-open') && !document.getElementById('workshop-open')`),
    'the single ARMORY entry is part of the first menu');
  assert.equal(await page.evaluate(`document.getElementById('career-open').disabled`), false, 'the armory entry responds while assets load');
  assert.match(await page.evaluate(`document.getElementById('career-open').textContent`), /ARMORY/);
  const indicator = await page.evaluate(`(() => { const el = document.getElementById('asset-status'); return { hidden: el.hidden, text: el.textContent }; })()`);
  assert.equal(indicator.hidden, false, 'the menu shows the background progress line');
  assert.match(indicator.text, /PREPARING ASSETS\d+ \/ \d+/);

  // Clicking Quick Play while Blender & weapon audio assets are still paused
  // immediately opens the loading overlay and waits for the held assets.
  await page.evaluate(`document.getElementById('play-btn').click()`);
  await page.waitFor(`document.getElementById('loading-screen').open === true`,
    { timeoutMs: 15_000, label: 'loading overlay opens when clicking Play while assets are paused' });
  await page.waitFor(`document.getElementById('loading-screen').dataset.stage === 'arena' && !!document.querySelector('#loading-steps [data-step="models"]')`,
    { timeoutMs: 15_000, label: 'loading overlay advances to arena asset loading stage' });
  assert.equal(await page.evaluate(`Boolean(window.__vb?.stats?.running)`), false,
    'match waits for held match assets before entering live play');
  assert.equal(await page.evaluate(`window.__vbAssets.status.tasks.models`), 'active',
    'models task remains active while Blender requests are paused');

  // Release everything; the loading overlay completes cleanly into live play.
  for (let round = 0; round < 3; round++) {
    collectHeld();
    for (const [requestId, url] of held) {
      if (url === null) continue;
      await page.send('Fetch.continueRequest', { requestId }).catch(() => {});
      held.set(requestId, null);
    }
    await sleep(100);
  }
  await page.send('Fetch.disable');

  await page.waitFor('window.__vb?.stats?.running === true', { timeoutMs: 120_000, label: 'live match' });
  assert.equal(await page.evaluate(`document.getElementById('loading-screen').open`), false,
    'loading overlay closes once live play begins');
  assert.equal(await page.evaluate(`document.getElementById('asset-status').hidden`), true,
    'the indicator leaves with the menu');
  await page.waitFor('window.__vbAssets.idle === true', { timeoutMs: 120_000, label: 'background assets idle' });
  const errors = page.errors.filter((error) => /ReferenceError|TypeError|SyntaxError|Failed to load resource/.test(error));
  assert.deepEqual(errors, [], 'no browser errors');
  console.log(`ok - menu interactive & Play enabled after ${readyMs} ms with ${held.size} heavy requests held; clicking Play showed loading overlay and went live cleanly once released`);
} finally {
  await browser?.close();
  await stopServer(server);
}
