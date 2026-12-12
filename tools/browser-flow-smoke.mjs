import path from 'node:path';
import jsQR from 'jsqr';
import { WEAPON_IDS } from '../shared/combatmath.js';
import { TOUCH_ACTIONS } from '../public/js/engine/touch-controls.js';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { launchCdpSession } from './lib/cdp-session.mjs';
import { startServer, stopServer, waitForHttp } from './lib/server-process.mjs';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIVE_WIDTH = Math.max(320, Number(process.env.BROWSER_SMOKE_WIDTH) || 1280);
const LIVE_HEIGHT = Math.max(320, Number(process.env.BROWSER_SMOKE_HEIGHT) || 720);

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
  console.log(`ok - ${message}`);
}

async function clickElement(page, id) {
  // On both initial load and invite navigation the directory can finish
  // before the assets. A disabled JOIN button cannot submit the form.
  if (id === 'join-lobby-btn') {
    await page.waitFor(`document.getElementById('join-lobby-btn')?.disabled === false`,
      { label: 'game assets ready for joining a room' });
  }
  const point = await page.evaluate(`(() => {
    const element = document.getElementById(${JSON.stringify(id)});
    element?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const rect = element?.getBoundingClientRect();
    return rect && rect.width > 0 && rect.height > 0
      ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      : null;
  })()`);
  if (!point) throw new Error(`cannot click missing or hidden #${id}`);
  await page.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1,
  });
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1,
  });
}

async function pressEscape(page) {
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
  });
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
  });
}

async function requireCareerLayout(page, label) {
  const errors = await page.evaluate(`(async () => {
    const rank = document.querySelector('.vb-career-badge');
    const ammo = document.getElementById('ammo');
    const weapon = document.getElementById('weaponname');
    const charge = document.getElementById('charge-meter');
    const network = document.getElementById('net-meter');
    const training = document.querySelector('.vb-run-hud:not(.hidden)');
    if (!rank || !ammo || !weapon || !charge || !network || !rank.textContent.trim()) {
      return ['missing live rank or ammo display'];
    }
    const { PROGRESSION_TREE } = await import('/shared/career.js');
    const longestTitle = PROGRESSION_TREE.filter(item => item.kind === 'title')
      .reduce((longest, item) => item.name.length > longest.name.length ? item : longest);
    const errors = [], chargeClass = charge.className, rankText = rank.textContent;
    const rankHidden = document.documentElement.classList.contains('vb-touch-mode') &&
      matchMedia('(orientation: landscape) and (max-height: 480px) and (min-width: 480px) and (max-width: 640px)').matches;
    if ((getComputedStyle(rank).display === 'none') !== rankHidden) errors.push('unexpected rank ribbon visibility');
    rank.textContent = 'LV ' + longestTitle.level + ' · ' + longestTitle.name;
    const chargeLabel = charge.querySelector('.vb-charge-label'), chargeText = chargeLabel.textContent;
    const intersects = (a, b) => a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0 &&
      a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const controls = [...document.querySelectorAll('#touch-controls .vb-touch-button:not(.is-hidden), #touch-controls .vb-touch-stick-base')]
      .map(node => [node.id || 'movement stick', node]);
    try {
      for (const heavyCharge of [false, true]) {
        charge.classList.toggle('is-visible', heavyCharge);
        charge.classList.toggle('is-thermal', heavyCharge);
        if (heavyCharge) chargeLabel.textContent = 'SWEET SPOT 67% · +35% DMG';
        const r = rank.getBoundingClientRect();
        if (!rankHidden && (r.width <= 0 || r.height <= 0 || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight)) {
          errors.push('rank ribbon is clipped');
        }
        for (const [name, node] of [['ammo', ammo], ['weapon name', weapon], ['charge', charge], ['telemetry', network],
          ['health/medkit', document.getElementById('healthbar')], ['economy', document.getElementById('econ-cluster')],
          ...(training ? [['Training panel', training]] : []), ...controls]) {
          const b = node.getBoundingClientRect();
          if (getComputedStyle(node).display !== 'none' && intersects(r, b)) {
            errors.push((heavyCharge ? 'heavy charge: ' : '') + 'rank ribbon overlaps ' + name);
          }
        }
        if (training) {
          const t = training.getBoundingClientRect();
          if (t.width <= 0 || t.height <= 0 || t.left < 0 || t.top < 0 || t.right > innerWidth || t.bottom > innerHeight ||
            training.scrollWidth > training.clientWidth + 1) errors.push('Training panel is clipped');
          for (const [name, node] of [['health/medkit', document.getElementById('healthbar')],
            ['economy', document.getElementById('econ-cluster')], ['telemetry', network], ['ammo', ammo], ['charge', charge], ...controls]) {
            if (getComputedStyle(node).display !== 'none' && intersects(t, node.getBoundingClientRect())) errors.push('Training panel overlaps ' + name);
          }
        }
      }
      if (getComputedStyle(network).display !== 'none') {
        const n = network.getBoundingClientRect();
        if (n.left < 0 || n.top < 0 || n.right > innerWidth || n.bottom > innerHeight || network.scrollWidth > network.clientWidth + 1) {
          errors.push('enabled telemetry is clipped');
        }
        for (const [name, node] of [['health/medkit', document.getElementById('healthbar')],
          ['economy', document.getElementById('econ-cluster')],
          ...(training ? [['Training panel', training]] : []), ...controls]) {
          const b = node.getBoundingClientRect();
          if (getComputedStyle(node).display !== 'none' && intersects(n, b)) {
            errors.push('enabled telemetry overlaps ' + name);
          }
        }
      }
    } finally { charge.className = chargeClass; chargeLabel.textContent = chargeText; rank.textContent = rankText; }
    return errors;
  })()`);
  requireCondition(errors.length === 0, label + ': ' + errors.join('; '));
}

async function main() {
  const server = startServer({
    cwd: PROJECT_ROOT,
    failureContext: 'browser flow smoke',
  });
  let browser = null;
  try {
    const port = await server.port;
    await waitForHttp(port);
    const url = `http://127.0.0.1:${port}/?debug=1&headless=1&touch=1`;
    // Keep the live input checks on the same renderer as the wheel and tank
    // suites. SwiftShader on macOS can take a full second to draw one frame.
    browser = await launchCdpSession(url, process.platform === 'darwin'
      ? { softwareRendering: false, extraArgs: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } : {});
    const page = browser.page;
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.__testSockets = [];
      const NativeWebSocket = window.WebSocket;
      window.WebSocket = class extends NativeWebSocket {
        constructor(...args) { super(...args); window.__testSockets.push(this); }
      };
    ` });
    await page.send('Page.reload');

    await page.waitFor(`document.readyState === 'complete' &&
      !!document.getElementById('play-btn') &&
      !document.getElementById('menu')?.classList.contains('hidden')`, {
      label: 'main menu readiness',
    });
    const menu = await page.evaluate(`(() => ({
      quick: document.getElementById('play-btn')?.textContent.trim(),
      hint: document.getElementById('play-btn')?.parentNode?.querySelector('.vb-action-hint')?.textContent.trim(),
      create: document.getElementById('create-lobby-btn')?.textContent.trim(),
      join: document.getElementById('join-lobby-btn')?.textContent.trim(),
      joinInBrowser: document.getElementById('join-code-input')?.closest('dialog')?.id === 'lobby-browser',
      browserClosed: !document.getElementById('lobby-browser')?.open,
    }))()`);
    requireCondition(menu.quick === 'QUICK PLAY' && menu.create === 'CREATE LOBBY' && menu.join === 'JOIN',
      'browser renders the complete first menu step');
    requireCondition(/AUTO ARENA/.test(menu.hint),
      'Quick Play truthfully advertises automatic arena rotation');
    requireCondition(menu.joinInBrowser && menu.browserClosed,
      'room code entry belongs to Find a Lobby and is hidden from the main menu');

    await page.evaluate(`document.querySelector('#menu [data-music-volume]').focus()`);
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 });
    requireCondition(await page.evaluate(`localStorage.getItem('vb-music-volume') === '0' &&
      document.querySelector('#menu [data-music-volume]').value === '0'`),
    'menu music can be disabled independently and persists its preference');
    await page.send('Page.reload');
    await page.waitFor(`document.querySelector('#menu [data-music-volume]')?.value === '0'`,
      { label: 'muted music after reload' });
    await page.evaluate(`document.querySelector('#menu [data-music-volume]').focus()`);
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
    requireCondition(await page.evaluate(`localStorage.getItem('vb-music-volume') === '100' &&
      document.querySelector('#menu [data-music-volume]').value === '100'`),
    'menu music can be re-enabled from a user gesture');
    requireCondition(await page.evaluate(`(async () => {
      const { DEFAULT_MENU_TRACK } = await import('/js/audio/music.js');
      const ctx = new AudioContext();
      try {
        const response = await fetch(DEFAULT_MENU_TRACK);
        const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
        const data = buffer.getChannelData(0);
        const edgeSamples = Math.round(buffer.sampleRate * 0.25);
        const edgeRms = (start) => Math.sqrt(data.slice(start, start + edgeSamples)
          .reduce((sum, sample) => sum + sample * sample, 0) / edgeSamples);
        return response.ok && buffer.duration > 45 && buffer.duration < 90 &&
          buffer.numberOfChannels === 2 && edgeRms(0) > 0.001 &&
          edgeRms(data.length - edgeSamples) > 0.001;
      } finally { await ctx.close(); }
    })()`), 'menu soundtrack loads as a stereo loop with active audio at both boundaries');

    await page.send('Emulation.setDeviceMetricsOverride', {
      width: LIVE_WIDTH, height: LIVE_HEIGHT, deviceScaleFactor: 1, mobile: false,
    });
    await page.waitFor(`document.querySelector('.vb-training-image')?.complete &&
      document.querySelector('.vb-training-image')?.naturalWidth > 0`, { label: 'Killhouse menu preview' });
    requireCondition(await page.evaluate(`document.getElementById('menu').scrollWidth <= innerWidth`),
      'redesigned main menu has no horizontal overflow at the requested viewport');
    if (process.env.BROWSER_SMOKE_SCREENSHOT) {
      await page.evaluate(`document.getElementById('menu').scrollTop = 0`);
      const screenshot = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, 15_000);
      const output = path.resolve(PROJECT_ROOT, process.env.BROWSER_SMOKE_SCREENSHOT).replace(/\.png$/, '-menu.png');
      await writeFile(output, Buffer.from(screenshot.data, 'base64'));
    }

    await clickElement(page, 'browse-lobbies-btn');
    await page.waitFor(`document.querySelector('.vb-browser-status')?.textContent.includes('No lobbies yet')`,
      { label: 'empty lobby browser' });
    requireCondition(await page.evaluate(`document.activeElement.id === 'lobby-search-input'`),
      'Find a Lobby focuses room search');
    await clickElement(page, 'join-lobby-btn');
    requireCondition(await page.evaluate(`document.getElementById('lobby-browser').open &&
      document.getElementById('lobby-browser-join-status').textContent.includes('ENTER 5-CHARACTER')`),
      'empty room codes display validation inside Find a Lobby');
    await page.evaluate(`document.getElementById('join-code-input').value = 'AB'`);
    await clickElement(page, 'join-lobby-btn');
    requireCondition(await page.evaluate(`document.getElementById('lobby-browser-join-status').textContent.includes('MUST BE 5')`),
      'short room codes stay in the dialog for correction');
    await pressEscape(page);
    await page.waitFor(`document.activeElement.id === 'browse-lobbies-btn'`, { label: 'Escape restores browse focus' });
    requireCondition(await page.evaluate(`!document.getElementById('lobby-browser').open &&
      document.activeElement.id === 'browse-lobbies-btn'`),
      'Escape closes the lobby browser and returns focus to Find a Lobby');
    await page.send('Page.navigate', { url: url + '&lobby=abcde' });
    await page.waitFor(`document.getElementById('lobby-browser')?.open &&
      document.getElementById('join-code-input')?.value === 'ABCDE' &&
      document.activeElement.id === 'join-code-input'`, { label: 'invitation opens code entry' });
    requireCondition(true, 'invitation links open Find a Lobby with the normalized room code focused');
    await clickElement(page, 'lobby-browser-close');
    await page.waitFor(`document.activeElement.id === 'browse-lobbies-btn'`, { label: 'Back restores browse focus' });
    requireCondition(await page.evaluate(`!document.getElementById('lobby-browser').open &&
      document.activeElement.id === 'browse-lobbies-btn'`),
      'Back closes the invitation and returns focus to Find a Lobby');
    await page.evaluate(`history.replaceState(null, '', ${JSON.stringify(url)})`);
    await page.evaluate(`new Promise((resolve, reject) => {
      const ws = window.__directoryHost = new WebSocket('ws://' + location.host);
      ws.onopen = () => ws.send(JSON.stringify({ t: 'create', name: 'DirectoryHost', bots: 0, password: 'test room' }));
      ws.onmessage = (event) => {
        if (typeof event.data === 'string') {
          const frame = JSON.parse(event.data);
          if (frame.t === 'lobbyState') { window.__directoryCode = frame.code; resolve(true); }
        }
      };
      ws.onerror = reject;
    })`);
    await clickElement(page, 'browse-lobbies-btn');
    await page.waitFor(`document.querySelector('.vb-browser-room input')`, { label: 'protected directory entry' });
    requireCondition(await page.evaluate(`document.querySelector('.vb-browser-room').textContent.includes('DirectoryHost')
      && document.querySelector('.vb-browser-room').textContent.includes('Password required')
      && document.getElementById('lobby-browser').scrollWidth <= document.getElementById('lobby-browser').clientWidth`),
      'directory shows protected rooms without horizontal overflow');
    if (process.env.BROWSER_SMOKE_SCREENSHOT) {
      const screenshot = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      await writeFile(path.resolve(PROJECT_ROOT, process.env.BROWSER_SMOKE_SCREENSHOT).replace(/\.png$/, '-find-lobby.png'),
        Buffer.from(screenshot.data, 'base64'));
    }
    await page.evaluate(`(() => {
      document.getElementById('join-code-input').value = window.__directoryCode.toLowerCase();
      document.getElementById('join-code-input').dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await clickElement(page, 'join-lobby-btn');
    await page.waitFor(`document.getElementById('lobby-browser')?.open &&
      document.getElementById('lobby-browser-join-status')?.textContent.includes('password')`,
      { label: 'manual code admission error stays in Find a Lobby' });
    requireCondition(await page.evaluate(`document.getElementById('join-code-input').value === window.__directoryCode &&
      document.getElementById('join-password-input').value === ''`),
      'manual admission failures preserve the normalized code without storing a password');
    await page.evaluate(`(() => {
      document.getElementById('join-password-input').closest('details').open = true;
      const password = document.getElementById('join-password-input');
      password.value = 'test room'; password.focus();
    })()`);
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await page.waitFor(`document.getElementById('lobby')?.getAttribute('aria-hidden') === 'false'`,
      { label: 'manual protected room join' });
    requireCondition(await page.evaluate(`document.getElementById('lobby-code-val').textContent === window.__directoryCode &&
      !document.getElementById('lobby-browser').open`),
      'Enter from the optional password joins the requested protected room');
    await clickElement(page, 'lobby-leave-btn');
    await page.waitFor(`document.getElementById('menu')?.getAttribute('aria-hidden') === 'false'`,
      { label: 'leave manually joined room' });
    await clickElement(page, 'browse-lobbies-btn');
    await page.waitFor(`document.querySelector('.vb-browser-room input')`, { label: 'directory password entry' });
    await page.evaluate(`(() => {
      document.querySelector('.vb-browser-room input').value = 'wrong';
      document.querySelector('.vb-browser-room').requestSubmit();
    })()`);
    await page.waitFor(`document.getElementById('lobby-browser')?.open &&
      document.getElementById('lobby-browser-join-status')?.textContent.includes('Incorrect lobby password')`,
      { label: 'wrong lobby password feedback' });
    requireCondition(await page.evaluate(`document.getElementById('join-code-input').value === window.__directoryCode &&
      document.getElementById('join-password-input').closest('details').open &&
      document.getElementById('join-password-input').value === ''`),
      'directory admission errors reopen Find a Lobby with the attempted room and password option');
    await page.waitFor(`document.querySelector('.vb-browser-room input')`, { label: 'password retry' });
    await page.evaluate(`(() => {
      document.querySelector('.vb-browser-room input').value = 'test room';
      document.querySelector('.vb-browser-room').requestSubmit();
    })()`);
    await page.waitFor(`document.getElementById('lobby')?.getAttribute('aria-hidden') === 'false'`,
      { label: 'direct join from directory' });
    requireCondition(true, 'correct password joins a directory room without entering a code');
    await clickElement(page, 'lobby-leave-btn');
    await page.waitFor(`document.getElementById('menu')?.getAttribute('aria-hidden') === 'false'`, { label: 'leave directory lobby' });
    await page.evaluate(`window.__directoryHost.close()`);
    await page.evaluate(`document.getElementById('create-password-input').value = 'host password'`);

    await clickElement(page, 'create-lobby-btn');
    await page.waitFor(`document.getElementById('lobby')?.getAttribute('aria-hidden') === 'false' &&
      document.getElementById('lobby-map-preview')?.naturalWidth > 0`, { label: 'immediate waiting lobby' });
    requireCondition(await page.evaluate(`new URL(location.href).searchParams.get('lobby') ===
      document.getElementById('lobby-code-val').textContent &&
      document.getElementById('lobby-invite-input').value.includes('?lobby=')`),
      'Create immediately exposes an active code in the URL and invitation');
    await page.evaluate(`(() => {
      const select = document.getElementById('game-mode-select');
      select.value = 'tdm'; select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await page.waitFor(`document.getElementById('lobby-mode-val').textContent.includes('TEAM')`,
      { label: 'authoritative mode edit' });
    await page.evaluate(`(() => {
      const select = document.getElementById('map-select');
      select.value = 'depot'; select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await page.waitFor(`document.getElementById('lobby-map-val').textContent.includes('DEPOT')`,
      { label: 'authoritative map edit' });
    requireCondition(await page.evaluate(`document.getElementById('lobby').scrollWidth <= innerWidth`),
      'editable lobby fits the requested viewport');
    if (process.env.BROWSER_SMOKE_SCREENSHOT) {
      const screenshot = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      await writeFile(path.resolve(PROJECT_ROOT, process.env.BROWSER_SMOKE_SCREENSHOT).replace(/\.png$/, '-lobby.png'),
        Buffer.from(screenshot.data, 'base64'));
    }
    await clickElement(page, 'lobby-qr-btn');
    await page.waitFor(`document.getElementById('lobby-qr-dialog')?.open`, { label: 'large invitation QR dialog' });
    const qrPixels = await page.evaluate(`(() => {
      const canvas = document.getElementById('lobby-qr-canvas');
      return { width: canvas.width, height: canvas.height,
        pixels: Array.from(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data),
        url: document.getElementById('lobby-invite-input').value };
    })()`);
    const decoded = jsQR(new Uint8ClampedArray(qrPixels.pixels), qrPixels.width, qrPixels.height);
    requireCondition(decoded?.data === qrPixels.url, 'rendered QR independently decodes to the exact lobby invitation URL');
    requireCondition(await page.evaluate(`(() => {
      const r = document.getElementById('lobby-qr-dialog').getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
    })()`), 'large QR dialog stays within the viewport');
    if (process.env.BROWSER_SMOKE_SCREENSHOT) {
      const screenshot = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      await writeFile(path.resolve(PROJECT_ROOT, process.env.BROWSER_SMOKE_SCREENSHOT).replace(/\.png$/, '-qr.png'),
        Buffer.from(screenshot.data, 'base64'));
    }
    await pressEscape(page);
    requireCondition(await page.evaluate(`!document.getElementById('lobby-qr-dialog').open &&
      document.getElementById('lobby').getAttribute('aria-hidden') === 'false' &&
      document.activeElement.id === 'lobby-qr-btn'`), 'Escape closes only the QR dialog and restores button focus');
    const reconnectCode = await page.evaluate(`document.getElementById('lobby-code-val').textContent`);
    await page.evaluate(`new Promise((resolve, reject) => {
      window.__interruptedSocket = window.__testSockets.at(-1);
      const peer = window.__recoveryPeer = new WebSocket(location.origin.replace(/^http/, 'ws'));
      peer.onopen = () => peer.send(JSON.stringify({t: 'join', name: 'RecoveryWitness',
        lobby: document.getElementById('lobby-code-val').textContent, password: 'host password'}));
      peer.onmessage = (event) => {
        if (typeof event.data === 'string' && JSON.parse(event.data).t === 'lobbyState') resolve(true);
      };
      peer.onerror = reject;
    })`);
    await page.evaluate(`window.__interruptedSocket.close(1000, 'simulated transport interruption')`);
    await page.waitFor(`document.getElementById('join-status')?.textContent.includes('Reconnecting')`,
      { label: 'automatic reconnect feedback' });
    await page.waitFor(`document.getElementById('lobby')?.getAttribute('aria-hidden') === 'false' &&
      document.getElementById('lobby-code-val').textContent === ${JSON.stringify(reconnectCode)}`,
      { label: 'automatic waiting lobby recovery' });
    requireCondition(true, 'lost connection automatically returns to the same configured lobby');
    await page.evaluate(`window.__recoveryPeer.close()`);
    await clickElement(page, 'lobby-leave-btn');
    await page.waitFor(`document.getElementById('menu')?.getAttribute('aria-hidden') === 'false'`,
      { label: 'leave immediate lobby' });

    await page.evaluate(`(() => {
      const name = document.getElementById('name-input');
      name.value = 'BrowserQA';
      name.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('join-code-input').value = 'ABCDE';
      name.focus();
      return true;
    })()`);
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await page.waitFor(`window.__vb?.stats?.running === true &&
      window.__vb.stats.ringLen > 0 && window.__vb.stats.avatars >= 5`, {
      timeoutMs: 30_000,
      label: 'Quick Play live handoff',
    });
    const live = await page.evaluate(`window.__vb.stats`);
    requireCondition(live.alive && live.running && live.avatars >= 5,
      'Enter from player name starts Quick Play with five bots despite a stale hidden room code');
    requireCondition(live.lastSnapAgeMs < 1_000 && live.ping >= 0,
      'browser receives fresh authoritative snapshots');
    requireCondition(live.shader?.enabled === true && live.shader.frames > 0 &&
      live.shader.fallbacks === 0 && live.shader.bufferWidth > 0 && live.shader.bufferHeight > 0,
    'combat post-process compiles and renders through its bounded target');

    const touchControls = await page.evaluate(`(() => { const stats = window.__vb.stats; return {
      active: document.getElementById('touch-controls')?.classList.contains('is-active'),
      actions: [...document.querySelectorAll('#touch-controls .vb-touch-button')].map(button => button.dataset.action).sort(),
      visible: [...document.querySelectorAll('#touch-controls .vb-touch-button:not(.is-hidden)')].map(button => button.dataset.action),
      fire: !!document.querySelector('#touch-controls .vb-touch-fire:not(.is-hidden)'),
      weapon: !!document.querySelector('#touch-controls .vb-touch-weapon:not(.is-hidden)'),
      move: !!document.getElementById('touch-move-zone'),
      look: !!document.getElementById('touch-look-zone'),
      coarseClass: document.documentElement.classList.contains('vb-touch-mode'),
      grenade: !!document.querySelector('#touch-grenade:not(.is-hidden)'),
      pouch: !!document.querySelector('#touch-pouch:not(.is-hidden)'),
      grenadeType: document.getElementById('touch-grenade')?.dataset.type,
      grenadeCount: document.querySelector('.vb-touch-grenade-count')?.textContent,
      ready: stats.throwable.ready,
      counts: stats.throwable.counts,
    }; })()`);
    const expectedTouchActions = ['pause', ...TOUCH_ACTIONS].sort();
    const coreTouchActions = ['ads', 'crouch', 'fire', 'grenade', 'jump', 'melee', 'pause', 'pouch', 'weapon'];
    const arenaTouchActions = [...coreTouchActions, 'medkit', 'reload'];
    requireCondition(touchControls.active && touchControls.actions.join(',') === expectedTouchActions.join(',') &&
      coreTouchActions.every(action => touchControls.visible.includes(action)) &&
      touchControls.visible.every(action => arenaTouchActions.includes(action)) && touchControls.fire && touchControls.weapon &&
      touchControls.move && touchControls.look && touchControls.coarseClass,
    'mobile live play exposes core touch actions with contextual reload and medkit: ' + touchControls.visible.join(', '));
    const { GRENADE_TYPE_IDS } = await import('../shared/grenade-rules.js');
    const readyIndex = GRENADE_TYPE_IDS.indexOf(touchControls.ready);
    requireCondition(readyIndex >= 0 && touchControls.counts[readyIndex] > 0 && touchControls.grenade && touchControls.pouch
      && touchControls.grenadeType === touchControls.ready && touchControls.grenadeCount === `×${touchControls.counts[readyIndex]}`,
    'stocked grenade and pouch controls show the authoritative ready type and count');

    const mobileLayout = await page.evaluate(`(async () => {
      const { TouchControls } = await import('/js/engine/touch-controls.js');
      const fixture = new TouchControls();
      fixture.mount();
      fixture.setContext({ alive: true, canFire: true, canReload: true, canMedkit: true, weaponCount: 2, canInteract: true,
        canThrow: true, grenadeTotal: 1, grenadeReady: 0, grenadeCounts: [1, 0, 0, 0, 0] });
      fixture.setEnabled(true);
      const errors = [];
      try {
        for (const size of ['small', 'medium', 'large']) {
          for (const hand of ['right', 'left']) {
            fixture.setOptions({ size, hand });
            const targets = [...fixture.root.querySelectorAll('.vb-touch-button:not(.is-hidden)')]
              .map((el) => ({ id: el.id, rect: el.getBoundingClientRect() }));
            for (let i = 0; i < targets.length; i++) {
              const { id, rect: r } = targets[i];
              if (r.width < 44 || r.height < 44 || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) {
                errors.push(size + '/' + hand + ': clipped or undersized ' + id);
              }
              for (const { id: other, rect: b } of targets.slice(i + 1)) {
                if (r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top) {
                  errors.push(size + '/' + hand + ': ' + id + ' overlaps ' + other);
                }
              }
            }
          }
        }
      } finally { fixture.dispose(); }
      // The fixture shares this global capability class with the live controls.
      document.documentElement.classList.add('vb-touch-mode');
      return errors;
    })()`);
    requireCondition(mobileLayout.length === 0,
      'all mobile sizes and hands have separate, in-bounds targets of at least 44px: ' + mobileLayout.join('; '));

    const matchLayout = await page.evaluate(`(async () => {
      const { MatchHud } = await import('/js/ui/match-hud.js');
      const root = document.createElement('div');
      root.style.cssText = 'position:fixed;inset:0;pointer-events:none';
      document.body.appendChild(root);
      const fixture = new MatchHud();
      fixture.build(root);
      const errors = [];
      try {
        for (const mode of ['fun', 'training', 'tdm', 'snd', 'gungame']) {
          fixture.setMatchState({ mode, phase: 'live', round: 13, phaseEndsAt: Date.now() + 90000,
            scores: { alpha: 12, bravo: 11 }, attackers: 'alpha',
            bomb: { state: 'planted', site: 'B', explodeAt: Date.now() + 30000 } },
            { id: 'qa', team: 'alpha', state: 'alive', score: 4 }, [], Date.now());
          const header = fixture.dom.header;
          const r = header.getBoundingClientRect();
          if (header.scrollWidth > header.clientWidth + 1 || r.left < 0 || r.right > innerWidth || r.bottom > 64) {
            errors.push(mode + ': header overlaps health/ammo or clips (' + r.width + ' x ' + r.height + ')');
          }
        }
      } finally { fixture.dispose(); root.remove(); }
      return errors;
    })()`);
    requireCondition(matchLayout.length === 0, 'mobile headers fit above health and ammo in every mode: ' + matchLayout.join('; '));

    await requireCareerLayout(page, 'live XP rank stays in bounds and clear of ammo, charge and touch controls');

    const mobileInput = await page.evaluate(`(async () => {
      const pointer = (type, target, init) => target.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true,
        buttons: type === 'pointerup' ? 0 : 1, ...init,
      }));
      const look = document.getElementById('touch-look-zone');
      const controls = document.getElementById('touch-controls');
      const waitUntilControllable = async () => {
        for (let i = 0; i < 120; i += 1) {
          if (window.__vb.stats.alive && controls.classList.contains('is-active')) return true;
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        return false;
      };
      await waitUntilControllable();
      const lookRect = look.getBoundingClientRect();
      pointer('pointerdown', look, { pointerId: 71, clientX: lookRect.left + 80, clientY: lookRect.top + 80 });
      const lookEngaged = look.classList.contains('is-engaged');
      pointer('pointermove', look, { pointerId: 71, clientX: lookRect.left + 118, clientY: lookRect.top + 62 });
      pointer('pointerup', look, { pointerId: 71, clientX: lookRect.left + 118, clientY: lookRect.top + 62 });
      const lookReleased = !look.classList.contains('is-engaged');

      const move = document.getElementById('touch-move-zone');
      const base = move.querySelector('.vb-touch-stick-base').getBoundingClientRect();
      const cx = base.left + base.width / 2;
      const cy = base.top + base.height / 2;
      pointer('pointerdown', move, { pointerId: 72, clientX: cx, clientY: cy });
      pointer('pointermove', move, { pointerId: 72, clientX: cx, clientY: cy - 52 });
      await new Promise((resolve) => setTimeout(resolve, 80));
      const knob = move.querySelector('.vb-touch-stick-knob').style.transform;
      pointer('pointerup', move, { pointerId: 72, clientX: cx, clientY: cy - 52 });

      await waitUntilControllable();
      const fire = document.getElementById('touch-fire');
      pointer('pointerdown', fire, { pointerId: 73, clientX: 0, clientY: 0 });
      const fireHeld = fire.getAttribute('aria-pressed') === 'true';
      pointer('pointerup', fire, { pointerId: 73, clientX: 0, clientY: 0 });
      return {
        lookEngaged,
        lookReleased,
        knob,
        fireHeld,
        fireReleased: fire.getAttribute('aria-pressed') === 'false',
        aliveAfter: window.__vb.stats.alive,
        controlsActiveAfter: document.getElementById('touch-controls')?.classList.contains('is-active'),
      };
    })()`);
    requireCondition(mobileInput.lookEngaged && mobileInput.lookReleased &&
      mobileInput.knob !== 'translate(0px, 0px)' &&
      mobileInput.fireHeld && mobileInput.fireReleased,
    `mobile pointer lifecycles route look, persistent joystick, and fire hold/release ${JSON.stringify(mobileInput)}`);

    if (process.env.BROWSER_SMOKE_SCREENSHOT) {
      const screenshot = await page.send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: false,
      }, 15_000);
      const output = path.resolve(PROJECT_ROOT, process.env.BROWSER_SMOKE_SCREENSHOT);
      await writeFile(output, Buffer.from(screenshot.data, 'base64'));
      console.log(`mobile screenshot: ${output}`);
    }

    await clickElement(page, 'touch-pause');
    await page.waitFor(`window.__vb.stats.settingsOpen === true &&
      document.getElementById('settings-overlay')?.getAttribute('aria-hidden') === 'false' &&
      document.activeElement?.id === 'settings-resume-btn'`, {
      label: 'pause menu opening',
    });
    const pause = await page.evaluate(`(() => ({
      resume: document.getElementById('settings-resume-btn')?.textContent.trim(),
      leave: document.getElementById('settings-leave-btn')?.textContent.trim(),
    }))()`);
    requireCondition(pause.resume === 'RESUME' && pause.leave === 'QUIT TO MAIN MENU',
      'pause menu exposes Resume and an honest match exit');

    await clickElement(page, 'settings-resume-btn');
    await page.waitFor(`window.__vb.stats.settingsOpen === false`, {
      label: 'pause resume',
    });
    requireCondition(true, 'Resume returns the browser to live play');

    await pressEscape(page);
    await page.evaluate(`new Promise((resolve) => setTimeout(resolve, 250))`);
    if (!await page.evaluate(`window.__vb.stats.settingsOpen`)) await pressEscape(page);
    await page.waitFor(`window.__vb.stats.settingsOpen === true`, {
      label: 'pause menu reopening',
    });
    await clickElement(page, 'settings-leave-btn');
    await page.waitFor(`window.__vb.stats.running === false &&
      !document.getElementById('menu')?.classList.contains('hidden') &&
      document.getElementById('menu')?.getAttribute('aria-hidden') === 'false'`, {
      label: 'quit to main menu',
    });
    requireCondition(true, 'Quit tears down live resources and returns to the main menu');

    await clickElement(page, 'create-lobby-btn');
    await page.waitFor(`document.getElementById('lobby')?.getAttribute('aria-hidden') === 'false'`,
      { label: 'new lobby after live match' });
    await page.evaluate(`(() => {
      const select = document.getElementById('game-mode-select');
      select.value = 'training'; select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await page.waitFor(`document.getElementById('map-select').value === 'killhouse' &&
      document.getElementById('bot-count').disabled`, { label: 'authoritative Training configuration' });
    await clickElement(page, 'lobby-ready-btn');
    await page.waitFor(`document.getElementById('lobby-start-btn')?.disabled === false`, {
      label: 'Training ready gate',
    });
    await clickElement(page, 'lobby-start-btn');
    await page.waitFor(`window.__vb.stats.running && window.__vb.stats.avatars === 17 &&
      document.getElementById('run-overlay') &&
      !document.getElementById('run-overlay').classList.contains('hidden')`, {
      label: 'Training live handoff', timeoutMs: 30_000,
    });
    requireCondition(true, 'Training starts with exactly 17 targets and its run overlay after a previous match');
    requireCondition(await page.evaluate(`!new URL(location.href).searchParams.has('lobby')`),
      'entering live play removes the invite code from the address bar');
    await page.evaluate(`new Promise((resolve, reject) => {
      window.__interruptedSocket = window.__testSockets.at(-1);
      const peer = window.__recoveryPeer = new WebSocket(location.origin.replace(/^http/, 'ws'));
      peer.onopen = () => peer.send(JSON.stringify({t: 'join', name: 'LiveWitness',
        lobby: document.getElementById('lobby-code-val').textContent, password: 'host password'}));
      peer.onmessage = (event) => {
        if (typeof event.data === 'string' && JSON.parse(event.data).t === 'lobbyState') resolve(true);
      };
      peer.onerror = reject;
    })`);
    await page.evaluate(`window.__interruptedSocket.close(1000, 'simulated live interruption')`);
    await page.waitFor(`document.getElementById('join-status')?.textContent.includes('Reconnecting')`,
      { label: 'live reconnect feedback' });
    await page.waitFor(`window.__vb.stats.running && window.__vb.stats.lastSnapAgeMs < 1000`,
      { label: 'live match automatic recovery', timeoutMs: 30000 });
    await page.evaluate(`window.__recoveryPeer.close()`);
    requireCondition(true, 'a lost live connection automatically rejoins the running match');
    const initialWeapon = await page.evaluate('window.__vb.stats.weapon');
    const ammoPoint = await page.evaluate(`(() => {
      const r = document.getElementById('ammo').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...ammoPoint, id: 1 }] });
    await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitFor('window.__vb.stats.weapon !== ' + JSON.stringify(initialWeapon), { label: 'ammo-panel weapon swap' });
    requireCondition(await page.evaluate('!window.__vb.wheelOpen'), 'tapping the ammo panel swaps weapons without opening a wheel');
    if (process.env.BROWSER_SMOKE_SCREENSHOT) {
      const screenshot = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, 15_000);
      const output = path.resolve(PROJECT_ROOT, process.env.BROWSER_SMOKE_SCREENSHOT).replace(/\.png$/, '-training.png');
      await writeFile(output, Buffer.from(screenshot.data, 'base64'));
    }
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK' });
    await page.waitFor(`window.__vb.wheelOpen`, { label: 'K opens weapon wheel while held' });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK' });
    await page.waitFor('!window.__vb.wheelOpen', { label: 'K release closes the weapon wheel' });
    requireCondition(true, 'K release closes the weapon wheel');
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK' });
    await page.waitFor('window.__vb.wheelOpen', { label: 'held K reopens wheel for selection' });
    requireCondition(await page.evaluate(`(() => {
      const slots = [...document.querySelectorAll('#weapon-wheel .vb-wheel-slot')];
      const knife = document.querySelector('#weapon-wheel .vb-wheel-slot[data-weapon-id="knife"]');
      return slots.length === 8 && knife?.querySelector('.vb-wheel-key').textContent === '0';
    })()`), 'live weapon wheel shows eight categories with the correct zero key for the knife');
    // Points at a weapon: its category segment, then its tray card when it shares one.
    const pointAtWeapon = async (id) => {
      const segment = JSON.stringify(`#weapon-wheel .vb-wheel-slot[data-members~="${id}"]`);
      const card = JSON.stringify(`#weapon-wheel .vb-wheel-tray:not(.hidden) .vb-wheel-card[data-weapon-id="${id}"]`);
      for (const selector of [segment, card]) {
        const point = await page.evaluate(`(() => {
          const rect = document.querySelector(${selector})?.getBoundingClientRect();
          return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
        })()`);
        if (!point) continue;
        await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
        await page.waitFor(`document.querySelector(${selector}).classList.contains('is-hl')`, { label: `${id} highlighted` });
      }
    };
    await pointAtWeapon('knife');
    requireCondition(await page.evaluate(`window.__vb.wheelOpen && window.__vb.stats.weapon !== 'knife'`),
      'hover previews the weapon without equipping it');
    if (process.env.BROWSER_SMOKE_SCREENSHOT) {
      const screenshot = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, 15_000);
      const output = path.resolve(PROJECT_ROOT, process.env.BROWSER_SMOKE_SCREENSHOT).replace(/\.png$/, '-wheel.png');
      await writeFile(output, Buffer.from(screenshot.data, 'base64'));
    }
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK' });
    await page.waitFor(`!window.__vb.wheelOpen && window.__vb.stats.weapon === 'knife'`, {
      label: 'weapon wheel knife selection',
    });
    requireCondition(true, 'wheel selection equips the knife and closes through the live controller');
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK' });
    await page.waitFor('window.__vb.wheelOpen', { label: 'flamethrower wheel selection' });
    await pointAtWeapon('flamethrower');
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK' });
    await page.waitFor(`!window.__vb.wheelOpen && window.__vb.stats.weapon === 'flamethrower'`,
      { label: 'flamethrower equipped' });
    await page.evaluate(`(() => {
      const fire = document.getElementById('touch-fire');
      const dispatch = type => fire.dispatchEvent(new PointerEvent(type,
        { bubbles: true, pointerId: 81, pointerType: 'touch', clientX: 0, clientY: 0 }));
      const result = window.__flameCheck = {
        before: window.__vb.stats.flameStream.fuel, samples: [], released: false, drained: false,
      };
      let started = null;
      let releasing = false;
      // Sample completed render frames. On software-rendered CI a 100 ms timer
      // can read the same frame repeatedly, before held/released input is drawn.
      const sample = now => {
        const state = window.__vb.stats.flameStream;
        if (!releasing) {
          if (started === null && state.active && state.particles > 0) started = now;
          if (started !== null) {
            result.samples.push(state);
            if (now - started >= 1000 && result.samples.length >= 3) {
              dispatch('pointerup');
              releasing = true;
            }
          }
        } else {
          result.released ||= !state.active;
          result.drained = result.released && state.particles === 0;
          if (result.drained) return;
        }
        requestAnimationFrame(sample);
      };
      dispatch('pointerdown');
      requestAnimationFrame(sample);
    })()`);
    await page.waitFor('window.__flameCheck.drained', { timeoutMs: 30000,
      label: 'flamethrower activation, held frames, release and particle drain' });
    const stream = await page.evaluate('window.__flameCheck');
    console.log('live flame stream samples:', JSON.stringify(stream));
    requireCondition(stream.samples.length >= 3 && stream.samples.every(s => s.active && s.particles > 0)
      && stream.before - stream.samples.at(-1).fuel >= 15 && stream.released && stream.drained,
      'live held flamethrower consumes fuel continuously, keeps its jet visible, stops on release and drains particles');

    // Observe real server ticks alongside the visible HUD. Inputs still enter
    // through the live wheel/touch controls; no weapon state is injected.
    await page.evaluate(`(() => {
      window.__heavyAuthority = null;
      window.__heavyWatchers = [];
      for (const socket of window.__testSockets.filter(socket => socket.readyState === WebSocket.OPEN)) {
        const observe = event => {
          if (typeof event.data !== 'string') return;
          const tick = JSON.parse(event.data);
          if (tick.t !== 'tick') return;
          const self = tick.players?.find(row => row.id === window.__vb.stats.localId);
          if (self) window.__heavyAuthority = {
            weapon: self.weapon, mag: self.mag[${WEAPON_IDS.indexOf('minigun')}],
            spin: self.minigun?.spin, heat: self.minigun?.heat,
            overheated: self.minigun?.overheated, ads: self.ads, firing: self.firing,
          };
        };
        socket.addEventListener('message', observe);
        window.__heavyWatchers.push({ socket, observe });
      }
      window.__heavyRead = () => ({
        authority: window.__heavyAuthority,
        ammo: Number(document.getElementById('ammocount').textContent),
        label: document.querySelector('#charge-meter .vb-charge-label').textContent,
        adsT: window.__vb.stats.adsT,
      });
      window.__heavyPointer = (action, type, pointerId) =>
        document.getElementById('touch-' + action).dispatchEvent(new PointerEvent(type,
          { bubbles: true, pointerId, pointerType: 'touch', clientX: 0, clientY: 0 }));
    })()`);
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK' });
    await page.waitFor('window.__vb.wheelOpen', { label: 'minigun wheel selection' });
    await pointAtWeapon('minigun');
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK' });
    await page.waitFor(`!window.__vb.wheelOpen && window.__vb.stats.weapon === 'minigun' &&
      window.__heavyAuthority?.weapon === ${WEAPON_IDS.indexOf('minigun')} &&
      window.__heavyRead().ammo === window.__heavyAuthority.mag`, { label: 'minigun authority and HUD equipped' });
    const minigunBefore = await page.evaluate('window.__heavyRead()');
    await page.evaluate(`window.__heavyPointer('ads', 'pointerdown', 82)`);
    // The authoritative rotor can be ready before the rendered ADS blend.
    await page.waitFor(`window.__heavyAuthority?.spin === 1 && window.__heavyAuthority.ads &&
      window.__heavyRead().label.includes('ROTOR READY') && window.__heavyRead().adsT > 0.9`,
      { label: 'ADS-only minigun reaches firing speed and rendered aim' });
    const minigunPrimed = await page.evaluate('window.__heavyRead()');
    console.log('live minigun ready:', JSON.stringify({ before: minigunBefore, primed: minigunPrimed }));
    requireCondition(minigunPrimed.authority.mag === minigunBefore.authority.mag
      && minigunPrimed.ammo === minigunBefore.ammo && minigunPrimed.authority.heat === 0
      && !minigunPrimed.authority.firing && minigunPrimed.adsT > 0.9,
    'live ADS-only minigun reaches rotor ready without ammunition use, heat or authoritative shots');
    await page.evaluate(`window.__heavyPointer('fire', 'pointerdown', 83)`);
    await page.waitFor(`window.__heavyAuthority?.mag <= ${minigunPrimed.authority.mag - 16} &&
      window.__heavyAuthority.heat > 0.15 && window.__heavyRead().ammo < ${minigunPrimed.ammo}`,
      { label: 'pre-spun minigun fires live rounds' });
    const minigunFiring = await page.evaluate('window.__heavyRead()');
    await page.evaluate(`window.__heavyPointer('fire', 'pointerup', 83)`);
    await page.waitFor(`!window.__heavyAuthority?.firing && window.__heavyRead().label.includes('ROTOR READY') &&
      window.__heavyRead().ammo === window.__heavyAuthority.mag`, { label: 'minigun trigger released while ADS remains held' });
    const minigunPause = await page.evaluate('window.__heavyRead()');
    await page.waitFor(`window.__heavyAuthority?.heat < ${minigunPause.authority.heat - 0.04}`,
      { label: 'ADS-held minigun cools between bursts' });
    const minigunCooled = await page.evaluate('window.__heavyRead()');
    requireCondition(minigunFiring.authority.mag < minigunPrimed.authority.mag
      && minigunFiring.authority.heat > 0.15 && minigunCooled.authority.spin === 1
      && minigunCooled.authority.ads && !minigunCooled.authority.firing
      && minigunCooled.authority.mag === minigunPause.authority.mag
      && minigunCooled.ammo === minigunPause.ammo && minigunCooled.label.includes('ROTOR READY'),
    'live trigger uses minigun ammunition and heat, then ADS preserves a ready rotor while cooling without firing');
    await page.evaluate(`window.__heavyPointer('ads', 'pointerup', 82)`);
    await page.waitFor(`window.__heavyAuthority?.spin === 0 && !window.__heavyAuthority.ads &&
      window.__heavyRead().label.includes('AIM TO PRE-SPIN')`, { label: 'released minigun coasts to a complete stop' });
    const minigunReleased = await page.evaluate('window.__heavyRead()');
    requireCondition(!minigunReleased.authority.firing && minigunReleased.authority.mag === minigunCooled.authority.mag,
      'releasing ADS stops the minigun rotor without spending further ammunition');
    console.log('live minigun lifecycle:', JSON.stringify({
      before: minigunBefore, primed: minigunPrimed, firing: minigunFiring,
      pause: minigunPause, cooled: minigunCooled, released: minigunReleased,
    }));
    await page.evaluate(`(() => {
      for (const { socket, observe } of window.__heavyWatchers) socket.removeEventListener('message', observe);
      delete window.__heavyWatchers; delete window.__heavyAuthority;
      delete window.__heavyRead; delete window.__heavyPointer;
    })()`);

    await pressEscape(page);
    await page.waitFor(`window.__vb.stats.settingsOpen`, { label: 'Training pause' });
    requireCondition(await page.evaluate(`(() => {
      for (const key of ['showPing', 'showFps', 'showNetwork', 'showHitboxes', 'showWireframes']) {
        const select = document.getElementById('settings-' + key);
        if (!select) return false;
        select.value = '1';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        if (localStorage.getItem('vb-display-' + key) !== '1') return false;
      }
      return true;
    })()`), 'all display and debug settings are available and persisted');
    await page.waitFor(`getComputedStyle(document.getElementById('net-meter')).display !== 'none'`, {
      label: 'enabled telemetry visible on touch layout',
    });
    await requireCareerLayout(page, 'XP rank, Training panel and enabled telemetry stay clear of health, economy and touch controls');
    if (process.env.BROWSER_SMOKE_SCREENSHOT) {
      await clickElement(page, 'settings-resume-btn');
      await page.waitFor(`!window.__vb.stats.settingsOpen`, { label: 'telemetry screenshot after resume' });
      const aliveBefore = await page.evaluate(`window.__vb.stats.alive`);
      if (aliveBefore) {
        const screenshot = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, 15_000);
        const output = path.resolve(PROJECT_ROOT, process.env.BROWSER_SMOKE_SCREENSHOT).replace(/\.png$/, '-telemetry.png');
        await writeFile(output, Buffer.from(screenshot.data, 'base64'));
        const aliveAfter = await page.evaluate(`window.__vb.stats.alive`);
        console.log('telemetry screenshot:', JSON.stringify({ output, aliveBefore, aliveAfter }));
      } else console.log('telemetry screenshot skipped: authoritative player is dead');
      await pressEscape(page);
      await page.waitFor(`window.__vb.stats.settingsOpen`, { label: 'Training pause after telemetry screenshot' });
    }
    await clickElement(page, 'settings-leave-btn');
    await page.waitFor(`!window.__vb.stats.running && !document.getElementById('run-overlay')`, {
      label: 'Training teardown',
    });
    requireCondition(true, 'leaving Training disposes its overlay and returns to the menu');

    const appError = await page.evaluate(`document.documentElement.dataset.vbLastError || ''`);
    if (appError || page.errors.length) {
      console.error('browser runtime/resource diagnostics:', JSON.stringify({
        appError,
        errors: page.errors,
        logEntries: page.events
          .filter((event) => event.method === 'Log.entryAdded' && event.params?.entry?.level === 'error')
          .map((event) => event.params.entry),
      }));
    }
    requireCondition(!appError && page.errors.length === 0,
      'full browser flow completes without runtime or resource errors');
    console.log('BROWSER FLOW SMOKE: OK');
  } catch (error) {
    if (browser) {
      try {
        const capture = await browser.page.send('Page.captureScreenshot', { format: 'png' }, 15_000);
        await writeFile(path.join(PROJECT_ROOT, '.artifacts/browser-flow-failure.png'), Buffer.from(capture.data, 'base64'));
        console.error('browser failure state:', await browser.page.evaluate(`JSON.stringify({
          stats: window.__vb?.stats,
          leave: document.getElementById('settings-leave-btn')?.getBoundingClientRect().toJSON(),
        })`));
      } catch { /* Preserve the original browser failure if diagnostics cannot run. */ }
    }
    throw error;
  } finally {
    await browser?.close();
    await stopServer(server);
  }
}

main().catch((error) => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});
