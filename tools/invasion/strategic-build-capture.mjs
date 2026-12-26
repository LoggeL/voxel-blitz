#!/usr/bin/env node
/**
 * Live browser verification & visual capture for Invasion Strategic Top-Down Build View.
 * Verifies desktop (1440x900), mobile portrait (390x844), and mobile landscape (844x390)
 * against the real authoritative server and saves screenshots to docs/design/invasion/strategic-build/
 * (plus an optional --copy-dir for swarm artifact flagging).
 *
 *   node tools/invasion/strategic-build-capture.mjs [--out <dir>] [--copy-dir <dir>]
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { launchCdpSession } from '../lib/cdp-session.mjs';
import { startServer, stopServer, waitForHttp } from '../lib/server-process.mjs';
import { acquireCaptureLock } from './capture-unit.mjs';
import * as THREE from '../../public/js/vendor/three.module.js';
import { strategicCameraPose } from '../../public/js/invasion/build/strategic.js';
import { BUILD_CATALOG, wallRunSpan } from '../../shared/invasion/build.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const t0 = Date.now();
const log = msg => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s] ${msg}`);

function parseArgs(argv) {
  const opts = { out: path.join(ROOT, 'docs/design/invasion/strategic-build'), copyDir: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) opts.out = path.resolve(argv[++i]);
    else if (argv[i] === '--copy-dir' && argv[i + 1]) opts.copyDir = path.resolve(argv[++i]);
  }
  return opts;
}

const KEY_INFO = {
  KeyB: ['b', 66], KeyC: ['c', 67], KeyF: ['f', 70], KeyR: ['r', 82], KeyW: ['w', 87], KeyA: ['a', 65], KeyS: ['s', 83], KeyD: ['d', 68],
  Digit2: ['2', 50], Digit8: ['8', 56], Digit9: ['9', 57], Escape: ['Escape', 27], Space: [' ', 32],
};

function projectStrategic(strat, wx, wy, wz, width = 1440, height = 900) {
  const pose = strategicCameraPose({ ...strat, fov: 52 });
  const cam = new THREE.PerspectiveCamera(pose.fov, width / height, 0.1, 400);
  cam.position.set(pose.x, pose.y, pose.z);
  cam.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ');
  cam.updateMatrixWorld();
  const v = new THREE.Vector3(wx, wy, wz).project(cam);
  return { x: Math.round((v.x * 0.5 + 0.5) * width), y: Math.round((-v.y * 0.5 + 0.5) * height) };
}

function createProblems() {
  return { exceptions: [], console: [], server: [] };
}
function drain(page, problems) {
  for (const { method, params } of page.events.splice(0)) {
    if (method === 'Runtime.exceptionThrown') {
      const d = params.exceptionDetails;
      problems.exceptions.push(String(d?.exception?.description || d?.text || 'exception').slice(0, 1200));
    } else if (method === 'Runtime.consoleAPICalled' && (params.type === 'error' || params.type === 'assert')) {
      problems.console.push((params.args || []).map(a => a.value !== undefined ? String(a.value) : a.description || a.type).join(' ').slice(0, 800));
    } else if (method === 'Log.entryAdded' && params.entry?.level === 'error') {
      const e = params.entry;
      problems.console.push(`${e.source}: ${e.text}`.slice(0, 800));
    }
  }
}

async function openInvasionMatch(page, { mobile = false }) {
  await page.waitFor(`!!window.__vb && document.getElementById('invasion-btn')?.disabled === false && window.__vbAssets?.idle !== false`,
    { timeoutMs: 180_000, intervalMs: 300, label: 'main menu ready' });
  const clickSel = async selector => {
    const pt = await page.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      el?.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = el?.getBoundingClientRect();
      return r && r.width && r.height && !el.disabled ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    })()`);
    assert.ok(pt, `${selector} clickable`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await page.send('Input.dispatchMouseEvent', { type, ...pt, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
    }
  };
  await clickSel('#invasion-btn');
  await page.waitFor(`document.getElementById('lobby')?.getAttribute('aria-hidden') === 'false'`, { timeoutMs: 60_000, label: 'lobby open' });
  await page.waitFor(`document.getElementById('game-mode-select').value === 'invasion' && document.getElementById('map-select').value === 'longwatch'`,
    { timeoutMs: 30_000, label: 'Longwatch selected' });
  await sleep(300);
  await page.evaluate(`(() => {
    const el = document.getElementById('bot-count');
    el.value = '0';
    el.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(900);
  const deadline = Date.now() + 30_000;
  while (!await page.evaluate(`document.getElementById('lobby-start-btn')?.disabled === false`)) {
    if (Date.now() > deadline) throw new Error('START MATCH stayed disabled');
    if (await page.evaluate(`document.getElementById('lobby-ready-btn')?.getAttribute('aria-pressed') !== 'true'`)) await clickSel('#lobby-ready-btn');
    await sleep(2200);
  }
  await clickSel('#lobby-start-btn');
  await page.waitFor(`window.__vb.stats.running && window.__vb.stats.ringLen > 0`, { timeoutMs: 240_000, intervalMs: 500, label: 'match running' });
  await page.waitFor(`!!window.__vb.stats.invasion?.state`, { timeoutMs: 60_000, intervalMs: 300, label: 'Invasion loaded' });

  // Deploy soldier.
  const depEnd = Date.now() + 60_000;
  while (Date.now() < depEnd) {
    if (await page.evaluate('window.__vb.stats.alive')) break;
    const pt = await page.evaluate(`(() => {
      const b = document.querySelector('.cq-deploy-button');
      if (!b || b.disabled || !b.offsetWidth) return null;
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (pt) {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await page.send('Input.dispatchMouseEvent', { type, ...pt, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
      }
    }
    await sleep(800);
  }
  assert.ok(await page.evaluate('window.__vb.stats.alive'), 'soldier deployed');
  await sleep(mobile ? 1200 : 1000);
}

async function saveShot(page, opts, filename) {
  const cap = await page.send('Page.captureScreenshot', { format: 'png' }, 30_000);
  const buf = Buffer.from(cap.data, 'base64');
  const dest = path.join(opts.out, filename);
  fs.writeFileSync(dest, buf);
  if (opts.copyDir) {
    fs.mkdirSync(opts.copyDir, { recursive: true });
    fs.writeFileSync(path.join(opts.copyDir, filename), buf);
  }
  log(`saved ${dest}`);
}

async function sendKey(page, code, holdMs = 80) {
  const [key, vk] = KEY_INFO[code];
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await sleep(holdMs);
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
}

async function checkNoUiOverlap(page, label, pairs) {
  const result = await page.evaluate(`(() => {
    const rects = {};
    const names = ${JSON.stringify([...new Set(pairs.flat())])};
    for (const sel of names) {
      const el = document.querySelector(sel);
      if (!el || el.hidden || getComputedStyle(el).visibility === 'hidden' || getComputedStyle(el).display === 'none') {
        rects[sel] = null; continue;
      }
      const r = el.getBoundingClientRect();
      rects[sel] = r.width > 0 && r.height > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null;
    }
    const overlaps = [];
    for (const [a, b] of ${JSON.stringify(pairs)}) {
      const ra = rects[a], rb = rects[b];
      if (!ra || !rb) continue;
      const ox = Math.min(ra.r, rb.r) - Math.max(ra.l, rb.l);
      const oy = Math.min(ra.b, rb.b) - Math.max(ra.t, rb.t);
      if (ox > 2 && oy > 2) overlaps.push({ a, b, ox: Math.round(ox), oy: Math.round(oy), ra, rb });
    }
    return { rects, overlaps };
  })()`);
  if (result.overlaps.length) {
    throw new Error(`[${label}] UI overlap detected: ${JSON.stringify(result.overlaps)}`);
  }
  log(`layout clean (${label}): ${Object.entries(result.rects).filter(([, v]) => v).map(([k, v]) => `${k}@(${Math.round(v.l)},${Math.round(v.t)} ${Math.round(v.w)}x${Math.round(v.h)})`).join(', ')}`);
}

async function runDesktop(port, opts, problems) {
  log('--- Desktop 1440x900 verification ---');
  const browser = await launchCdpSession(`http://127.0.0.1:${port}/?debug=1&headless=1`, {
    width: 1440, height: 900, headless: true, softwareRendering: false,
    extraArgs: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  try {
    const page = browser.page;
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await openInvasionMatch(page, { mobile: false });

    // Set up build-phase scenario on Line 1 with generous supply + an existing turret & walls for rich context.
    await page.evaluate(`window.__vb.act('inv:debug:x:encore_doctrine_none')`);
    await page.evaluate(`window.__vb.act('inv:debug:supply:9000')`);
    await page.evaluate(`window.__vb.act('inv:debug:tp:806_160')`);
    await page.evaluate(`window.__vb.act('inv:debug:build:mgturret_816_152_0')`);
    await page.evaluate(`window.__vb.act('inv:debug:build:wall_822_158_0')`);
    await page.evaluate(`window.__vb.act('inv:debug:build:wall_822_162_0')`);
    await sleep(650);

    // 1. Press B -> opens Strategic Top-Down Build View cleanly!
    await sendKey(page, 'KeyB');
    await sleep(650);
    const entered = await page.evaluate(`(() => {
      const s = window.__vb.stats, b = s.invasion?.build;
      const settingsOpen = !document.getElementById('settings-overlay')?.classList.contains('hidden');
      return {
        mode: b?.mode,
        strategic: b?.strategic,
        bodyClass: document.body.classList.contains('invb-strategic'),
        settingsOpen,
        structures: s.invasion?.structures?.length ?? 0,
        supply: s.invasion?.state?.supply ?? 0,
        phase: s.invasion?.state?.phase,
      };
    })()`);
    log(`entered strategic: ${JSON.stringify(entered)}`);
    assert.equal(entered.phase, 'build', 'in build phase');
    assert.equal(entered.mode, 'build', 'mode is build');
    assert.equal(entered.strategic?.active, true, 'strategic top-down active');
    assert.equal(entered.bodyClass, true, 'body.invb-strategic set');
    assert.equal(entered.settingsOpen, false, 'settings menu NOT opened on pointer lock release');

    // Move mouse over buildable ground to show crisp placement ghost + verdict!
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y: 420 });
    await sleep(500);
    await checkNoUiOverlap(page, 'desktop-build', [
      ['.inv-lines', '.invb-strat-top'],
      ['.inv-ready', '.invb-strat-top'],
      ['.invb-strat-top', '.invb-strat-rail'],
      ['.invb-strat-rail', '.invb-bar'],
      ['.invb-verdict', '.invb-bar'],
      ['.inv-radio', '.invb-verdict'],
      ['.inv-radio', '.invb-bar'],
      ['.invb-card', '.invb-strat-rail'],
      ['.invb-card', '.invb-bar'],
    ]);
    await saveShot(page, opts, 'result-desktop-build.png');

    // 2. Click on battlefield to place a real WALL via free cursor raycast!
    const beforeBuild = await page.evaluate(`({ count: window.__vb.stats.invasion.structures.length, supply: window.__vb.stats.invasion.state.supply })`);
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 700, y: 420, button: 'left', buttons: 1, clickCount: 1 });
    await sleep(80);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 700, y: 420, button: 'left', buttons: 0, clickCount: 1 });
    await page.waitFor(`window.__vb.stats.invasion.structures.length > ${beforeBuild.count}`, { timeoutMs: 8000, label: 'wall placed via top-down click' });
    const afterWall = await page.evaluate(`({ count: window.__vb.stats.invasion.structures.length, supply: window.__vb.stats.invasion.state.supply })`);
    log(`placed wall via cursor click: structures ${beforeBuild.count} -> ${afterWall.count}, supply ${beforeBuild.supply} -> ${afterWall.supply}`);
    assert.ok(afterWall.supply < beforeBuild.supply, 'supply deducted by authoritative server');

    // 3. Test pan (KeyW), zoom (wheel), rotate button, and recenter button!
    const cam0 = await page.evaluate(`window.__vb.stats.invasion.build.strategic`);
    await sendKey(page, 'KeyW', 320);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 720, y: 450, deltaX: 0, deltaY: -220 });
    await sleep(300);
    const cam1 = await page.evaluate(`window.__vb.stats.invasion.build.strategic`);
    assert.ok(Math.hypot(cam1.focus.x - cam0.focus.x, cam1.focus.z - cam0.focus.z) > 2, 'WASD pans strategic camera');
    assert.ok(cam1.height < cam0.height - 1, 'wheel zooms strategic camera in');
    // Click rotate right button on rail, then recenter button!
    await page.evaluate(`document.querySelector('[aria-label="Rotate camera right"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))`);
    await sleep(260);
    const cam2 = await page.evaluate(`window.__vb.stats.invasion.build.strategic`);
    assert.ok(Math.abs(cam2.yaw - cam1.yaw) > 0.2, 'rail rotate button rotates camera');
    await page.evaluate(`document.querySelector('[aria-label="Recenter camera"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))`);
    await sleep(350);

    // 4. Press F -> activates LEVEL GROUND ("begradigen") brush tool with glowing amber grid!
    await sendKey(page, 'KeyF');
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 740, y: 450 });
    await sleep(350);
    const levelState = await page.evaluate(`({
      tool: window.__vb.stats.invasion.build.strategic.tool,
      activeAttr: document.querySelector('.invb-level-pill')?.dataset.active,
      verdict: document.querySelector('.invb-verdict')?.textContent,
    })`);
    log(`level tool state: ${JSON.stringify(levelState)}`);
    assert.equal(levelState.tool, 'level', 'F switched to level tool');
    assert.equal(levelState.activeAttr, '1', 'LEVEL pill highlighted active');
    await checkNoUiOverlap(page, 'desktop-level', [
      ['.inv-lines', '.invb-strat-top'],
      ['.invb-strat-rail', '.invb-bar'],
      ['.invb-verdict', '.invb-bar'],
    ]);
    await saveShot(page, opts, 'result-desktop-level.png');

    // 5. Switch to MG Turret (Digit8) -> exits level tool back to build tool, then click to place MG Turret!
    await sendKey(page, 'Digit8');
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 640, y: 480 });
    await sleep(250);
    const preTurret = await page.evaluate(`window.__vb.stats.invasion.structures.length`);
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 640, y: 480, button: 'left', buttons: 1, clickCount: 1 });
    await sleep(80);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 640, y: 480, button: 'left', buttons: 0, clickCount: 1 });
    await page.waitFor(`window.__vb.stats.invasion.structures.length > ${preTurret}`, { timeoutMs: 8000, label: 'MG turret placed via top-down click' });

    // 5b. Integrated walls-turrets in Strategic Top-Down View: L-corner wall snap + wall-mounted turrets + combined refund card!
    await sendKey(page, 'Space');
    await sleep(450);
    // Zoom in slightly so merged wall corners & wall-mounted turret brackets are crisp and easy to inspect.
    await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 720, y: 450, deltaX: 0, deltaY: -220 });
    await sleep(450);
    await sendKey(page, 'Digit2');
    await sleep(150);

    const wallCtx = await page.evaluate(`(() => {
      const b = window.__vb.stats.invasion.build;
      const rows = window.__vb.stats.invasion.structures || [];
      const southWall = rows.find(r => r[1] === 'wall' && r[3] === 822 && r[5] === 162);
      return { strat: b.strategic, southWall };
    })()`);
    assert.ok(wallCtx.southWall, 'reference south wall (822, 162) present');
    const wallY = wallCtx.southWall[4];
    const wallTopY = wallY + BUILD_CATALOG.wall.size[1];
    const spanSouth = wallRunSpan('wall', { x: wallCtx.southWall[3], y: wallY, z: wallCtx.southWall[5] }, wallCtx.southWall[6]);

    // Aim just past the south end of wall_822_162_0 to snap a perpendicular 90-degree L-corner wall!
    const cornerGroundPt = projectStrategic(wallCtx.strat, spanSouth.x1 - 1.5, wallY, spanSouth.z1 + 1.5);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cornerGroundPt.x, y: cornerGroundPt.y });
    await sleep(300);
    const cornerVerdict = await page.evaluate(`document.querySelector('.invb-verdict')?.textContent || ''`);
    log(`top-down corner snap verdict: ${cornerVerdict}`);
    assert.ok(cornerVerdict.includes('CORNER'), `expected CORNER snap verdict, got "${cornerVerdict}"`);
    const preCornerCount = await page.evaluate(`window.__vb.stats.invasion.structures.length`);
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cornerGroundPt.x, y: cornerGroundPt.y, button: 'left', buttons: 1, clickCount: 1 });
    await sleep(80);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cornerGroundPt.x, y: cornerGroundPt.y, button: 'left', buttons: 0, clickCount: 1 });
    await page.waitFor(`window.__vb.stats.invasion.structures.length > ${preCornerCount}`, { timeoutMs: 8000, label: 'L-corner wall placed from Strategic Top-Down View' });
    await sleep(450);

    const cornerWall = await page.evaluate(`(() => {
      const rows = window.__vb.stats.invasion.structures || [];
      return rows.find(r => r[1] === 'wall' && (r[6] % 2) === 1 && Math.abs(r[5] - ${spanSouth.z1 + 1}) <= 1);
    })()`);
    assert.ok(cornerWall, 'perpendicular L-corner wall confirmed on authoritative server');
    log(`placed L-corner wall from top-down: ${JSON.stringify(cornerWall.slice(0, 7))}`);

    // Select MG Turret (Digit8), hover the L-corner wall top from Strategic Top-Down View -> mounts directly on top!
    await sendKey(page, 'Digit8');
    await sleep(200);
    const cornerTopPt = projectStrategic(wallCtx.strat, spanSouth.x1 + 0.5, wallTopY - 0.05, spanSouth.z1 + 0.5);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cornerTopPt.x, y: cornerTopPt.y });
    await sleep(300);
    const mountVerdict = await page.evaluate(`document.querySelector('.invb-verdict')?.textContent || ''`);
    log(`top-down wall-mount verdict: ${mountVerdict}`);
    assert.ok(mountVerdict.includes('ON WALL'), `expected ON WALL turret verdict, got "${mountVerdict}"`);
    const preMountCount = await page.evaluate(`window.__vb.stats.invasion.structures.length`);
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cornerTopPt.x, y: cornerTopPt.y, button: 'left', buttons: 1, clickCount: 1 });
    await sleep(80);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cornerTopPt.x, y: cornerTopPt.y, button: 'left', buttons: 0, clickCount: 1 });
    await page.waitFor(`window.__vb.stats.invasion.structures.length > ${preMountCount}`, { timeoutMs: 8000, label: 'wall-mounted MG turret placed from Strategic Top-Down View' });
    await sleep(500);

    const mountedTurret = await page.evaluate(`(() => {
      const rows = window.__vb.stats.invasion.structures || [];
      return rows.find(r => r[1] === 'mgturret' && r[4] === ${wallTopY});
    })()`);
    assert.ok(mountedTurret, `wall-mounted MG turret confirmed at wallTopY=${wallTopY}`);
    log(`placed wall-mounted turret from top-down: ${JSON.stringify(mountedTurret.slice(0, 7))}`);

    // Also mount a second MG turret on the northern wall segment (822, 158) so both straight-wall & corner-wall mounts are visible!
    const northWallTopPt = projectStrategic(wallCtx.strat, 822.5, wallTopY - 0.05, 158.5);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: northWallTopPt.x, y: northWallTopPt.y });
    await sleep(250);
    const preMount2 = await page.evaluate(`window.__vb.stats.invasion.structures.length`);
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: northWallTopPt.x, y: northWallTopPt.y, button: 'left', buttons: 1, clickCount: 1 });
    await sleep(80);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: northWallTopPt.x, y: northWallTopPt.y, button: 'left', buttons: 0, clickCount: 1 });
    await page.waitFor(`window.__vb.stats.invasion.structures.length > ${preMount2}`, { timeoutMs: 8000, label: 'second wall-mounted turret placed' });
    await sleep(450);

    // Switch back to WALL and click the supporting wall segment (822, 158) to pin its combined-refund card!
    await sendKey(page, 'Digit2');
    await sleep(150);
    const pinWallPt = projectStrategic(wallCtx.strat, 822.5, wallTopY - 1.0, 156.5);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pinWallPt.x, y: pinWallPt.y });
    await sleep(250);
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pinWallPt.x, y: pinWallPt.y, button: 'left', buttons: 1, clickCount: 1 });
    await sleep(80);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pinWallPt.x, y: pinWallPt.y, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(300);
    const cardState = await page.evaluate(`({
      pinnedId: window.__vb.stats.invasion.build.pinnedId,
      cardHidden: document.querySelector('.invb-card')?.hidden,
      cardName: document.querySelector('.invb-card-head b')?.textContent,
      sellText: document.querySelector('.invb-sell span')?.textContent,
    })`);
    log(`pinned supporting wall card: ${JSON.stringify(cardState)}`);
    assert.ok(cardState.pinnedId, 'supporting wall pinned on click');
    assert.equal(cardState.cardHidden, false, 'supporting wall card visible');
    assert.ok(String(cardState.cardName).includes('+ 1 TURRET'), `card shows combined wall + turret name (${cardState.cardName})`);
    await checkNoUiOverlap(page, 'desktop-walls-turrets', [
      ['.inv-lines', '.invb-strat-top'],
      ['.inv-ready', '.invb-strat-top'],
      ['.invb-strat-top', '.invb-strat-rail'],
      ['.invb-strat-rail', '.invb-bar'],
      ['.invb-card', '.invb-strat-rail'],
      ['.invb-card', '.invb-bar'],
    ]);
    await saveShot(page, opts, 'result-desktop-walls-turrets.png');

    // 6. Toggle to FIRST-PERSON (KeyC), verify, then back to TOP-DOWN (KeyC), then exit cleanly (Escape)!
    await sendKey(page, 'KeyC');
    await sleep(350);
    const fpState = await page.evaluate(`({ mode: window.__vb.stats.invasion.build.mode, strat: window.__vb.stats.invasion.build.strategic.active })`);
    assert.deepEqual(fpState, { mode: 'build', strat: false }, 'C switches cleanly to First-Person Build View');
    await sendKey(page, 'KeyC');
    await sleep(350);
    const tdAgain = await page.evaluate(`window.__vb.stats.invasion.build.strategic.active`);
    assert.equal(tdAgain, true, 'C switches cleanly back to Top-Down View');

    await sendKey(page, 'Escape');
    await sleep(350);
    const exited = await page.evaluate(`({
      mode: window.__vb.stats.invasion.build.mode,
      strat: window.__vb.stats.invasion.build.strategic.active,
      settingsOpen: !document.getElementById('settings-overlay')?.classList.contains('hidden'),
    })`);
    assert.deepEqual(exited, { mode: 'idle', strat: false, settingsOpen: false }, 'Escape exits strategic view cleanly without opening pause menu');

    // 7. Re-open strategic view, then skip to assault -> verifies automatic clean exit!
    await sendKey(page, 'KeyB');
    await sleep(300);
    assert.equal(await page.evaluate(`window.__vb.stats.invasion.build.strategic.active`), true);
    await page.evaluate(`window.__vb.act('inv:debug:skip')`);
    await page.waitFor(`window.__vb.stats.invasion.state.phase === 'assault'`, { timeoutMs: 15_000, label: 'assault started' });
    await sleep(300);
    const onAssault = await page.evaluate(`({ mode: window.__vb.stats.invasion.build.mode, strat: window.__vb.stats.invasion.build.strategic.active })`);
    assert.deepEqual(onAssault, { mode: 'idle', strat: false }, 'assault transition closes strategic view automatically');

    drain(page, problems);
  } finally {
    await browser.close().catch(() => {});
  }
}

async function runMobile(port, opts, problems) {
  log('--- Mobile 390x844 portrait + 844x390 landscape verification ---');
  const browser = await launchCdpSession(`http://127.0.0.1:${port}/?debug=1&headless=1`, {
    width: 500, height: 844, headless: true, softwareRendering: false,
    extraArgs: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  try {
    const page = browser.page;
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await page.send('Page.reload');
    await sleep(500);
    await openInvasionMatch(page, { mobile: true });

    await page.evaluate(`window.__vb.act('inv:debug:x:encore_doctrine_none')`);
    await page.evaluate(`window.__vb.act('inv:debug:supply:9000')`);
    await page.evaluate(`window.__vb.act('inv:debug:tp:806_160')`);
    await page.evaluate(`window.__vb.act('inv:debug:build:mgturret_816_152_0')`);
    await page.evaluate(`window.__vb.act('inv:debug:build:wall_822_158_0')`);
    await sleep(650);

    // Tap the BUILD slot on touch HUD!
    await page.evaluate(`document.querySelector('.invb-slot[data-id="build"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch' }))`);
    await sleep(650);
    const mobState = await page.evaluate(`({
      mode: window.__vb.stats.invasion.build.mode,
      strat: window.__vb.stats.invasion.build.strategic.active,
      touchHidden: getComputedStyle(document.querySelector('.vb-touch-controls')).visibility === 'hidden',
    })`);
    log(`mobile portrait strategic: ${JSON.stringify(mobState)}`);
    assert.deepEqual(mobState, { mode: 'build', strat: true, touchHidden: true }, 'mobile tap BUILD opens strategic view and hides FPS touch controls');

    // Verify 1-tap wall placement on mobile touch!
    const preMob = await page.evaluate(`window.__vb.stats.invasion.structures.length`);
    await page.evaluate(`(() => {
      const c = document.querySelector('canvas');
      c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 11, pointerType: 'touch', clientX: 185, clientY: 420 }));
      c.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 11, pointerType: 'touch', clientX: 185, clientY: 420 }));
    })()`);
    await page.waitFor(`window.__vb.stats.invasion.structures.length > ${preMob}`, { timeoutMs: 8000, label: 'mobile touch tap placed wall' });
    await sleep(300);
    const afterMobPlace = await page.evaluate(`({
      count: window.__vb.stats.invasion.structures.length,
      cardHidden: document.querySelector('.invb-card')?.hidden,
      pinnedId: window.__vb.stats.invasion.build.pinnedId,
    })`);
    log(`mobile touch tap placed wall: ${JSON.stringify(afterMobPlace)}`);
    assert.equal(afterMobPlace.cardHidden, true, '1-tap mobile placement does not pop an unclosable hover card');
    assert.equal(afterMobPlace.pinnedId, null, '1-tap mobile placement leaves pinnedId null');

    await checkNoUiOverlap(page, 'mobile-portrait', [
      ['.inv-lines', '.invb-strat-top'],
      ['.invb-strat-top', '.inv-ready'],
      ['.invb-strat-top', '.invb-strat-rail'],
      ['.invb-strat-rail', '.invb-bar'],
      ['.invb-touch', '.invb-bar'],
      ['.invb-verdict', '.invb-touch'],
      ['.inv-radio', '.invb-verdict'],
    ]);
    await saveShot(page, opts, 'result-mobile-portrait.png');

    // Verify tapping LEVEL on mobile keeps verdict + brush alive (overUi must NOT stick)!
    await page.evaluate(`(() => {
      const b = document.querySelector('.invb-level-pill');
      b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 12, pointerType: 'touch' }));
      b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 12, pointerType: 'touch' }));
    })()`);
    await sleep(250);
    const mobLevel = await page.evaluate(`({
      tool: window.__vb.stats.invasion.build.strategic.tool,
      verdictHidden: document.querySelector('.invb-verdict')?.hidden,
      verdictText: document.querySelector('.invb-verdict')?.textContent,
    })`);
    log(`mobile tap LEVEL: ${JSON.stringify(mobLevel)}`);
    assert.equal(mobLevel.tool, 'level', 'mobile LEVEL activated');
    assert.equal(mobLevel.verdictHidden, false, 'mobile LEVEL keeps verdict visible (overUi not stuck)');
    // Switch back to build tool for landscape capture.
    await page.evaluate(`document.querySelector('.invb-level-pill').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 13, pointerType: 'touch' }))`);
    await sleep(200);

    // Rotate to mobile landscape 844x390 and verify layout!
    await page.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
    await sleep(700);
    await checkNoUiOverlap(page, 'mobile-landscape', [
      ['.inv-lines', '.invb-strat-top'],
      ['.inv-ready', '.invb-strat-top'],
      ['.invb-strat-top', '.invb-strat-rail'],
      ['.invb-strat-rail', '.invb-bar'],
      ['.invb-touch', '.invb-bar'],
    ]);
    await saveShot(page, opts, 'result-mobile-landscape.png');

    drain(page, problems);
  } finally {
    await browser.close().catch(() => {});
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(opts.out, { recursive: true });
  const release = await acquireCaptureLock();
  const problems = createProblems();
  let server = null;
  try {
    server = startServer({ cwd: ROOT, env: { INVASION_DEBUG: '1', VB_NO_DIST: '1' }, ringBuffer: 256_000, portTimeout: 30_000, failureContext: 'strategic-build-capture' });
    const port = await server.port;
    await waitForHttp(port);
    log(`server ready on port ${port}`);
    await runDesktop(port, opts, problems);
    await runMobile(port, opts, problems);
  } finally {
    if (server) {
      problems.server.push(...String(server.stderr || '').split('\n')
        .filter(line => line.trim() && !line.startsWith('[persistence] legacy JSON storage active')));
      await stopServer(server).catch(() => {});
    }
    release();
  }
  let failed = false;
  for (const [label, list] of [['exceptions', problems.exceptions], ['console errors', problems.console], ['server errors', problems.server]]) {
    if (!list.length) continue;
    failed = true;
    console.error(`${label}: ${list.length}`);
    for (const line of [...new Set(list)].slice(0, 20)) console.error(`  - ${line}`);
  }
  if (failed) process.exit(1);
  log('ALL DESKTOP + MOBILE STRATEGIC BUILD VERIFICATION CHECKS PASSED!');
}

main().catch(err => {
  console.error(err.stack || err);
  process.exit(1);
});
