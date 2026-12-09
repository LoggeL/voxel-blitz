import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { Input } from '../public/js/engine/input.js';
import { KEYBINDINGS_PREF_KEY, KEYBINDING_ACTIONS, defaultKeybindings, readKeybindings, setKeybinding, resetKeybindings, bindingLabel, normalizeKeybindings, promptLabel } from '../public/js/keybindings.js';
import { runInputContracts } from './contracts/input-contracts.mjs';
import { launchCdpSession } from './lib/cdp-session.mjs';
import { installGlobals } from './lib/install-globals.mjs';
import { startServer, stopServer, waitForHttp } from './lib/server-process.mjs';

const originalStorage = globalThis.localStorage;
const storage = new Map();
globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
const input = new Input({});
input.fallback = true;
const key = (code, extra = {}) => ({ code, preventDefault() {}, repeat: false, timeStamp: 100, ...extra });
try {
  assert.deepEqual(readKeybindings(), defaultKeybindings());
  assert.equal(setKeybinding('forward', 'KeyR').conflict, 'reload');
  assert.equal(setKeybinding('forward', 'Escape').ok, false);
  assert.equal(setKeybinding('forward', 'KeyI').ok, true);
  input._onKeyDown(key('KeyW'));
  assert.equal(input.keys.forward, false, 'old binding stops moving');
  input._onKeyDown(key('KeyI'));
  assert.equal(input.keys.forward, true, 'new binding reaches movement');
  input._onKeyUp(key('KeyI'));
  assert.equal(input.keys.forward, false);
  const freshInput = new Input({}); freshInput.fallback = true;
  freshInput._onKeyDown(key('KeyI'));
  assert.equal(freshInput.keys.forward, true, 'new sessions load the saved binding');
  freshInput.dispose();
  assert.deepEqual(JSON.parse(storage.get(KEYBINDINGS_PREF_KEY)).forward, ['KeyI']);
  input._onKeyDown(key('ShiftLeft')); input._onKeyDown(key('ShiftRight'));
  input._onKeyUp(key('ShiftLeft'));
  assert.equal(input.keys.sprint, true, 'releasing one alternate key preserves the other hold');
  input._onKeyUp(key('ShiftRight'));
  assert.equal(input.keys.sprint, false);
  assert.equal(setKeybinding('grenade', 'KeyO').ok, true);
  input._onKeyDown(key('KeyO'));
  input._onKeyUp(key('KeyO', { timeStamp: 150 }));
  assert.equal(input.consumeGrenadeThrow().charge, 0.6, 'a remapped G tap quick-throws at the default power');
  input._onKeyDown(key('KeyO', { timeStamp: 1000 }));
  input._onWheel({ deltaY: -100, deltaMode: 0, timeStamp: 1100, preventDefault() {} });
  input._onWheel({ deltaY: -100, deltaMode: 0, timeStamp: 1300, preventDefault() {} });
  input._onKeyUp(key('KeyO', { timeStamp: 1500 }));
  assert.equal(input.consumeGrenadeThrow().charge, 1, 'a remapped hold steps power with the wheel');
  for (const id of ['grenadeCancel', 'grenadePrevious', 'grenadeFrag', 'grenadeClaymore', 'grenadePulse', 'grenadeMolotov', 'grenadeSmoke']) {
    assert.deepEqual(defaultKeybindings()[id], [], `${id} ships unbound`);
  }
  {
    // Contexts are separate key spaces (gameplay, spectator, replay, vehicle):
    // no key may repeat within one context.
    const seen = new Map();
    for (const action of KEYBINDING_ACTIONS) {
      for (const code of defaultKeybindings()[action.id]) {
        const key = `${action.context}:${code}`;
        assert.ok(!seen.has(key), `${code} is bound to both ${seen.get(key)} and ${action.id} by default in ${action.context}`);
        seen.set(key, action.id);
      }
    }
  }
  assert.equal(setKeybinding('grenadeSmoke', 'KeyO').conflict, 'grenade', 'quick grenade keys conflict-check like other gameplay actions');
  setKeybinding('weaponWheel', 'KeyP');
  input._onKeyDown(key('KeyP'));
  assert.equal(input.takeWheelOpenRequest(), true);
  input.setWeaponWheelOpen(true);
  input._onKeyUp(key('KeyP'));
  assert.equal(input.takeWheelRelease(), true, 'remapped wheel release confirms');
  input.setWeaponWheelOpen(false);
  setKeybinding('slot10', 'Numpad0');
  input._onKeyDown(key('Numpad0'));
  assert.equal(input.consumeWeaponSlot(), 9, 'custom direct weapon slot keeps its identity');
  setKeybinding('medkit', 'KeyK');
  input._onKeyDown(key('KeyK'));
  assert.equal(input.consumeMedkit(), true);
  assert.equal(bindingLabel('medkit'), 'K');
  input._onKeyDown(key('KeyK', { target: { tagName: 'INPUT' } }));
  assert.equal(input.consumeMedkit(), false, 'typing is never gameplay');
  setKeybinding('fire', 'Enter');
  input._onKeyDown(key('Enter')); assert.equal(input.wantFireHeld, true);
  input._onMouseDown({ button: 0 }); input._onKeyUp(key('Enter'));
  assert.equal(input.wantFireHeld, true, 'keyboard release preserves held mouse fire');
  input._onMouseUp({ button: 0 }); assert.equal(input.wantFireHeld, false);
  input._onKeyDown(key('KeyI'));
  resetKeybindings();
  assert.equal(input.keys.forward, false, 'changing bindings clears held gameplay state');
  assert.deepEqual(readKeybindings(), defaultKeybindings());
  assert.equal(setKeybinding('scoreboard', 'ArrowLeft').ok, false, 'global scoreboard cannot steal spectator keys');
  assert.equal(setKeybinding('medkit', null).ok, true);
  assert.equal(bindingLabel('medkit'), 'UNBOUND');
  assert.equal(normalizeKeybindings({ forward: ['Escape'] }).forward[0], 'KeyW');
  resetKeybindings();
} finally { input.dispose(); }

// On-screen prompts follow the flags on <html>: a pad outranks touch, touch outranks the keyboard.
const originalDocument = globalThis.document;
const flags = (...set) => { globalThis.document = { documentElement: { classList: { contains: flag => set.includes(flag) } } }; };
const prompt = () => promptLabel('reload', { touch: 'LOAD', pad: 'X' });
flags(); assert.equal(prompt(), bindingLabel('reload'));
flags('vb-touch-mode'); assert.equal(prompt(), 'LOAD'); assert.equal(promptLabel('skipReplay', { touch: '', pad: 'A' }), '');
flags('vb-touch-mode', 'vb-pad-active'); assert.equal(prompt(), 'X');
globalThis.document = originalDocument;

// Existing desktop, trackpad, pad, touch, and wheel input behavior is preserved.
let contracts = 0;
await runInputContracts((value, message) => { assert.ok(value, message); contracts++; }, installGlobals);
globalThis.localStorage = originalStorage;
console.log(`Keyboard bindings: persistence, conflicts, holds, combat, slots and ${contracts} existing input contracts passed.`);

if (!process.argv.includes('--browser')) process.exit(0);

const server = startServer({ failureContext: 'keyboard settings browser test' });
let browser;
try {
  const port = await server.port;
  await waitForHttp(port);
  browser = await launchCdpSession(`http://127.0.0.1:${port}/js/ui/hud-support.js`);
  await browser.page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  const result = await browser.page.evaluate(`(async () => {
    const { SettingsController } = await import('/js/ui/settings-panel.js');
    const { Input } = await import('/js/engine/input.js');
    const { readKeybindings, resetKeybindings } = await import('/js/keybindings.js');
    document.body.innerHTML = '';
    const markup = await (await fetch('/')).text();
    const sources = [...markup.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(match => new URL(match[1], location.origin + '/').href);
    await Promise.all(sources.map(href => new Promise(resolve => { const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = href; link.onload = resolve; link.onerror = resolve; document.head.append(link); })));
    resetKeybindings();
    const input = new Input(document.createElement('canvas'));
    input.fallback = true; input.bind();
    const settings = new SettingsController();
    settings.openSettings();
    document.getElementById('settings-tab-keyboard').click();
    const press = (code, key = code.slice(3)) => document.dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true, cancelable: true }));
    document.getElementById('settings-bind-forward').click(); press('KeyR', 'r');
    const conflict = document.getElementById('settings-keybinding-status').textContent.includes('Reload') && readKeybindings().forward[0] === 'KeyW';
    press('KeyI', 'i');
    const saved = readKeybindings().forward[0] === 'KeyI' && document.getElementById('settings-bind-forward').textContent === 'I';
    const noLeakedInput = !input.keys.forward;
    settings.closeSettings(); press('KeyI', 'i');
    const movement = input.keys.forward;
    settings.openSettings();
    document.getElementById('settings-bind-medkit').click(); press('Escape', 'Escape');
    const cancelled = settings.isOpen && readKeybindings().medkit[0] === 'KeyJ';
    document.getElementById('settings-clear-reload').click();
    document.getElementById('settings-bind-forward').click(); press('KeyR', 'r');
    const reassigned = readKeybindings().forward[0] === 'KeyR' && readKeybindings().reload.length === 0;
    document.getElementById('settings-keybindings-reset').click();
    const reset = readKeybindings().forward[0] === 'KeyW' && readKeybindings().reload[0] === 'KeyR';
    const scrollableContent = document.querySelectorAll('[id^="settings-bind-"]').length;
    await new Promise(resolve => setTimeout(resolve, 30));
    document.getElementById('settings-bind-crouch').scrollIntoView({ block: 'center' });
    const noHorizontalOverflow = document.querySelector('.vb-keyboard-settings').scrollWidth <= document.querySelector('.vb-keyboard-settings').clientWidth + 1;
    window.bindingSettingsTest = { input, settings };
    return { conflict, saved, noLeakedInput, movement, cancelled, reassigned, reset, scrollableContent, noHorizontalOverflow };
  })()`);
  for (const [name, value] of Object.entries(result)) assert.ok(value, name);
  assert.equal(result.scrollableContent, KEYBINDING_ACTIONS.length, 'every keyboard action has a settings row');
  const screenshot = await browser.page.send('Page.captureScreenshot', { format: 'png' });
  await writeFile('/tmp/voxel-keyboard-settings-390.png', Buffer.from(screenshot.data, 'base64'));
  await browser.page.evaluate(`(async () => { const { setKeybinding } = await import('/js/keybindings.js'); setKeybinding('forward', 'KeyI'); window.bindingSettingsTest.settings.closeSettings(); })()`);
  await browser.page.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyI', key: 'i', windowsVirtualKeyCode: 73 });
  assert.equal(await browser.page.evaluate('window.bindingSettingsTest.input.keys.forward'), true, 'real browser keyboard input uses the new binding');
  await browser.page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyI', key: 'i', windowsVirtualKeyCode: 73 });
  assert.equal(await browser.page.evaluate('window.bindingSettingsTest.input.keys.forward'), false);
  await browser.page.evaluate('window.bindingSettingsTest.input.dispose(); window.bindingSettingsTest.settings.dispose();');
  await browser.page.evaluate(`(async () => {
    const { Input } = await import('/js/engine/input.js');
    const canvas = document.createElement('canvas'); document.body.append(canvas);
    const input = new Input(canvas); input.fallback = true; input._touchMode = true; input.bind();
    input.setTouchContext({ alive: true, canFire: true, canReload: true, weaponCount: 2 });
    window.touchBindingTest = input;
  })()`);
  for (const [width, height] of [[390, 844], [844, 390], [1280, 720]]) {
    await browser.page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    const positions = await browser.page.evaluate(`(() => {
      const centre = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
      return { move: centre('.vb-touch-stick-base'), fire: centre('#touch-fire') };
    })()`);
    await browser.page.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyI', key: 'i', windowsVirtualKeyCode: 73 });
    await browser.page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...positions.move, id: 1 }] });
    await browser.page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...positions.move, y: positions.move.y - 40, id: 1 }] });
    await browser.page.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyI', key: 'i', windowsVirtualKeyCode: 73 });
    assert.equal(await browser.page.evaluate('window.touchBindingTest.getKeys().forward'), true, `${width}x${height}: keyboard release preserves native touch movement`);
    await browser.page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    assert.equal(await browser.page.evaluate('window.touchBindingTest.getKeys().forward'), false, `${width}x${height}: native joystick release clears movement`);
    await browser.page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...positions.fire, id: 2 }] });
    assert.equal(await browser.page.evaluate('window.touchBindingTest.wantFireHeld && document.querySelector("#touch-fire").getAttribute("aria-pressed") === "true"'), true, `${width}x${height}: native touch holds fire`);
    await browser.page.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    assert.equal(await browser.page.evaluate('window.touchBindingTest.wantFireHeld'), false, `${width}x${height}: native cancellation releases fire`);
  }
  await browser.page.evaluate('window.touchBindingTest.dispose();');
  await browser.page.send('Page.reload');
  await browser.page.waitFor('document.readyState === "complete"');
  assert.equal(await browser.page.evaluate(`(async () => { const { readKeybindings } = await import('/js/keybindings.js'); return readKeybindings().forward[0]; })()`), 'KeyI', 'custom binding survives page reload');
  console.log('Keyboard settings browser: dialog, conflicts, native keyboard/touch isolation, cancellation at 390x844, 844x390 and 1280x720, persistence and reset passed.');
} finally {
  await browser?.close();
  await stopServer(server);
}
