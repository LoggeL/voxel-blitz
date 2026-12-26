#!/usr/bin/env node
/**
 * Play Invasion in the real game and screenshot it.
 *
 * Starts the real server on a random port with INVASION_DEBUG=1 (source files, never a stale dist/, unless --dist), opens the client in one muted headless
 * GPU Chrome (under the machine-wide lock of capture-unit.mjs), creates an Invasion lobby, starts it,
 * deploys, runs the given steps and prints browser and server errors. Browser, server and lock are
 * always released. Exit code: 0 clean, 1 failed step or runtime error, 2 timeout.
 *
 *   node tools/invasion/capture-game.mjs [options]
 *     --out <dir>              screenshots go here (default .artifacts/invasion-capture)
 *     --script <file.json>     steps: a JSON array, or { "bots": n, "viewport": "...", "steps": [...] }
 *     --step '<json>'          one more step (repeatable; runs after the script's steps)
 *     --viewport <v>           desktop (1440x900, default), mobile (390x844, touch),
 *                              landscape (844x390, touch) or <W>x<H>
 *     --bots <n>               allied bots (default 3)
 *     --via menu|lobby         open the lobby with the INVASION button (default) or with CREATE LOBBY
 *                              and the GAME MODE menu
 *     --format png|jpg         screenshot format when a shot name has no extension (default jpg)
 *     --menu-shots             also save 00-menu and 00-lobby
 *     --no-deploy              leave the soldier on the deploy screen
 *     --no-start               stop in the lobby (menu and lobby shots only)
 *     --keep-going             run the remaining steps after a failed one
 *     --dist                   play the built client in dist/ (npm run build first), as production serves it
 *     --timeout <s>            hard limit for the whole run (default 420)
 *
 * Steps (one key names the step). Expressions see `s` (window.__vb.stats), `inv` (s.invasion:
 * { state, units: [{id,type,x,y,z,hp,state,speed,visible}], view, structures: [[id,kind,line,x,y,z,
 * facing,hp,maxHp,stage]] }) and `st` (the authoritative match.conquest.invasion state).
 *   {"wait": 2}                               seconds
 *   {"shot": "wave1"}                         screenshot (add .png or .jpg to force a format)
 *   {"debug": "wave:6"}                       inv:debug:<...>: wave:n skip spawn:<unit> spawnat:<unit>_<x>_<z>
 *                                             supply:n line:n killall tp:<x>_<z> god god:0
 *                                             build:<kind>_<x>_<z>_<facing> (free, finished, anywhere)
 *   {"act": "inv:ready"}                      any buy-frame action string
 *   {"tp": [452, 160]}                        teleport the soldier ([x, z] on the ground, or [x, y, z])
 *   {"god": true}                             soldier takes no damage (false to switch off)
 *   {"look": {"yaw": -1.57, "pitch": -0.1}}   set the view (radians; yaw -PI/2 faces +X, the Forge side)
 *   {"face": [500, 30, 160]}                  aim the view at a world point
 *   {"face": "unit"}                          aim at the nearest unit ({"face": {"unit": "acolyte"}} for a type)
 *   {"fire": 3, "track": true}                hold the trigger; track keeps aiming at the nearest unit
 *   {"fire": 3, "shot": "hit", "after": 0.6, "count": 3}   ... and take `count` screenshots while firing
 *   {"viewport": "landscape"}                   turn or resize the screen in the middle of a run (touch stays as it was)
 *   {"key": "KeyT", "hold": 0.1}              hold one key (KeyboardEvent.code) for `hold` seconds
 *   {"keys": ["KeyW","ShiftLeft"], "hold": 2} hold several keys
 *   {"click": "#some-button"}                 click the first element matching a CSS selector
 *   {"deploy": true}                          press DEPLOY until the soldier is alive
 *   {"waitFor": "st.phase === 'assault'", "timeout": 60, "label": "assault"}
 *   {"expect": "inv.units.length > 0", "label": "units on the field"}
 *   {"eval": "st.hostiles"}                   print the value
 *   {"state": "after wave 1"}                 print soldier, wave, lines and unit counts
 *   {"log": "text"}
 *
 * Example:
 *   node tools/invasion/capture-game.mjs --out /tmp/inv --step '{"debug":"skip"}' \
 *     --step '{"waitFor":"inv.units.length > 0","timeout":40}' --step '{"face":"unit"}' --step '{"shot":"first-wave"}'
 *
 * End-to-end smoke, about two minutes (vehicle, waves, rifle kill, death and respawn, walls, front move):
 *   node tools/invasion/capture-game.mjs --out <dir> --bots 0 --script tools/invasion/capture-game-smoke.json --timeout 560
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { launchCdpSession } from '../lib/cdp-session.mjs';
import { startServer, stopServer, waitForHttp } from '../lib/server-process.mjs';
import { acquireCaptureLock } from './capture-unit.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const VIEWPORTS = { desktop: [1440, 900], mobile: [390, 844], landscape: [844, 390] };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const t0 = Date.now();
const log = text => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s] ${text}`);

function parseArgs(argv) {
  const options = { out: path.join(ROOT, '.artifacts', 'invasion-capture'), steps: [], viewport: null, bots: null,
    via: 'menu', format: 'jpg', menuShots: false, deploy: true, start: true, keepGoing: false, dist: false, timeout: 420 };
  const inline = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[++i];
    };
    if (arg === '--out') options.out = path.resolve(value());
    else if (arg === '--script') {
      const script = JSON.parse(fs.readFileSync(path.resolve(value()), 'utf8'));
      const steps = Array.isArray(script) ? script : script.steps;
      if (!Array.isArray(steps)) throw new Error('script must be a step array or { steps: [...] }');
      options.steps.push(...steps);
      if (!Array.isArray(script)) {
        options.viewport ??= script.viewport ?? null;
        options.bots ??= script.bots ?? null;
      }
    } else if (arg === '--step') inline.push(JSON.parse(value()));
    else if (arg === '--viewport') options.viewport = value();
    else if (arg === '--bots') options.bots = Number(value());
    else if (arg === '--via') options.via = value();
    else if (arg === '--format') options.format = value();
    else if (arg === '--menu-shots') options.menuShots = true;
    else if (arg === '--no-deploy') options.deploy = false;
    else if (arg === '--no-start') options.start = false;
    else if (arg === '--keep-going') options.keepGoing = true;
    else if (arg === '--dist') options.dist = true;
    else if (arg === '--timeout') options.timeout = Number(value());
    else throw new Error(`unknown argument ${arg} (usage is at the top of ${path.relative(ROOT, fileURLToPath(import.meta.url))})`);
  }
  options.steps.push(...inline);
  options.viewport ??= 'desktop';
  options.bots ??= 3;
  const size = VIEWPORTS[options.viewport] ?? options.viewport.split('x').map(Number);
  if (size.length !== 2 || !size.every(n => n > 0)) throw new Error(`bad --viewport ${options.viewport}`);
  [options.width, options.height] = size;
  options.mobile = options.viewport === 'mobile' || options.viewport === 'landscape';
  if (!['menu', 'lobby'].includes(options.via)) throw new Error('--via is menu or lobby');
  if (!['png', 'jpg'].includes(options.format)) throw new Error('--format is png or jpg');
  return options;
}

const KEY_CODES = {
  Space: [' ', 32], Enter: ['Enter', 13], Escape: ['Escape', 27], Tab: ['Tab', 9],
  ShiftLeft: ['Shift', 16], ControlLeft: ['Control', 17], AltLeft: ['Alt', 18],
  PageUp: ['PageUp', 33], PageDown: ['PageDown', 34], ArrowLeft: ['ArrowLeft', 37], ArrowUp: ['ArrowUp', 38], ArrowRight: ['ArrowRight', 39], ArrowDown: ['ArrowDown', 40],
};
function keyInfo(code) {
  if (KEY_CODES[code]) return KEY_CODES[code];
  if (/^Key[A-Z]$/.test(code)) return [code[3].toLowerCase(), code.charCodeAt(3)];
  if (/^Digit\d$/.test(code)) return [code[5], code.charCodeAt(5)];
  throw new Error(`unknown key code ${code}`);
}

const problems = { exceptions: [], console: [], server: [], steps: [] };
function drain(page) {
  for (const { method, params } of page.events.splice(0)) {
    if (method === 'Runtime.exceptionThrown') {
      const d = params.exceptionDetails;
      problems.exceptions.push(String(d?.exception?.description || d?.text || 'exception').slice(0, 1500));
    } else if (method === 'Runtime.consoleAPICalled' && (params.type === 'error' || params.type === 'assert')) {
      problems.console.push((params.args || []).map(a => a.value !== undefined ? String(a.value) : a.description || a.type).join(' ').slice(0, 900));
    } else if (method === 'Log.entryAdded' && params.entry?.level === 'error') {
      const e = params.entry;
      problems.console.push(`${e.source}: ${e.text}${e.url ? ` (${e.url})` : ''}`.slice(0, 900));
    }
  }
}

/** Wrap a step expression so it sees s, inv and st. */
const scoped = expression => `(() => { const s = window.__vb.stats, inv = s.invasion, st = inv?.state; return (${expression}); })()`;

function createRunner(page, options) {
  const stats = () => page.evaluate('window.__vb.stats');
  const clickAt = async point => {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await page.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
    }
  };
  const click = async selector => {
    const point = await page.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      el?.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = el?.getBoundingClientRect();
      return r && r.width && r.height && !el.disabled ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    })()`);
    if (!point) throw new Error(`${selector} is not clickable`);
    await clickAt(point);
  };
  const select = (id, value) => page.evaluate(`(() => {
    const el = document.getElementById(${JSON.stringify(id)});
    el.value = ${JSON.stringify(value)};
    el.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const key = async (code, type) => {
    const [k, vk] = keyInfo(code);
    await page.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  };
  const sleepDraining = async ms => {
    const until = Date.now() + ms;
    do {
      drain(page);
      await sleep(Math.min(500, Math.max(0, until - Date.now())));
    } while (Date.now() < until);
    drain(page);
  };
  const shot = async name => {
    const ext = path.extname(name).slice(1).toLowerCase();
    const format = ext === 'png' || ext === 'jpg' ? ext : options.format;
    const file = path.join(options.out, ext === format ? name : `${name}.${format}`);
    const capture = await page.send('Page.captureScreenshot',
      format === 'png' ? { format: 'png' } : { format: 'jpeg', quality: 84 }, 30_000);
    fs.writeFileSync(file, Buffer.from(capture.data, 'base64'));
    log(`screenshot ${file}`);
  };
  const act = async action => {
    if (!await page.evaluate(`window.__vb.act(${JSON.stringify(action)})`)) throw new Error(`${action} was not sent`);
    await sleep(250);
  };
  const faceAt = (x, y, z) => page.evaluate(`(() => {
    const f = window.__vb.stats.feet;
    if (!f) return false;
    const dx = ${x} - f.x, dz = ${z} - f.z, dy = ${y} - (f.y + 1.6);
    return window.__vb.look(Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)));
  })()`);
  /** Aim at the nearest drawn unit (of `type` if given). Resolves to its id, or null. */
  const faceUnit = type => page.evaluate(`(() => {
    const s = window.__vb.stats, f = s.feet;
    if (!f || !s.invasion) return null;
    let best = null, bd = Infinity;
    for (const u of s.invasion.units) {
      if (!u.present || ${type ? `u.type !== ${JSON.stringify(type)}` : 'false'}) continue;
      const d = (u.x - f.x) ** 2 + (u.z - f.z) ** 2;
      if (d < bd) { bd = d; best = u; }
    }
    if (!best) return null;
    const dx = best.x - f.x, dz = best.z - f.z, dy = best.y + best.height * 0.6 - (f.y + 1.6);
    window.__vb.look(Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)));
    return best.id + ' ' + best.type + ' ' + Math.sqrt(bd).toFixed(1) + 'm';
  })()`);
  const deploy = async () => {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      if ((await stats()).alive) return;
      // Check the actual hit target before auto-deploy can hide a blocked button.
      const point = await page.evaluate(`(() => {
        const b = document.querySelector('.cq-deploy-button');
        if (!b || b.disabled || !b.offsetWidth) return null;
        b.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        const r = b.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        const hit = document.elementFromPoint(x, y);
        if (!b.contains(hit)) throw new Error('DEPLOY blocked by ' + (hit?.className || hit?.tagName || 'viewport'));
        return { x, y };
      })()`);
      if (point) await clickAt(point);
      await sleepDraining(900);
    }
    throw new Error('the soldier did not deploy within 60 s');
  };
  const summary = async label => {
    const value = await page.evaluate(scoped(`({ alive: s.alive, hp: Math.round(s.hp), feet: s.feet && [s.feet.x, s.feet.y, s.feet.z].map(n => +n.toFixed(1)),
      weapon: s.weapon, seat: s.vehicleSeat && s.vehicle && s.vehicle.type + ':' + s.vehicleSeat.id,
      wave: st && st.wave, phase: st && st.phase, front: st && st.front, supply: st && st.supply, hostiles: st && st.hostiles,
      lines: st && st.lines, structures: inv && inv.structures.length,
      units: inv && inv.units.reduce((m, u) => (m[u.type] = (m[u.type] || 0) + 1, m), {}), view: inv && inv.view,
      vehicles: s.vehicles.length, players: s.players.length, shaderErrors: s.shaderErrors.length, snapAgeMs: s.lastSnapAgeMs })`));
    log(`state ${label}: ${JSON.stringify(value)}`);
  };

  const run = async step => {
    if (step.wait !== undefined) return sleepDraining(step.wait * 1000);
    if (step.shot !== undefined && step.fire === undefined) return shot(String(step.shot));
    if (step.debug !== undefined) return act(`inv:debug:${step.debug}`);
    if (step.viewport !== undefined) {
      const [width, height] = VIEWPORTS[step.viewport] ?? String(step.viewport).split('x').map(Number);
      Object.assign(options, { width, height });
      await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: options.mobile });
      return sleep(900);
    }
    if (step.act !== undefined) return act(String(step.act));
    if (step.god !== undefined) return act(`inv:debug:god${step.god ? '' : ':0'}`);
    if (step.tp !== undefined) {
      const v = step.tp.map(Math.round), x = v[0], z = v[v.length - 1];
      await act(`inv:debug:tp:${v.join('_')}`);
      return page.waitFor(`(() => { const f = window.__vb.stats.feet; return f && Math.hypot(f.x - ${x + 0.5}, f.z - ${z + 0.5}) < 4; })()`,
        { timeoutMs: 10_000, label: `teleport to ${v.join(', ')}` });
    }
    if (step.look !== undefined) return page.evaluate(`window.__vb.look(${Number(step.look.yaw)}, ${Number(step.look.pitch)})`);
    if (step.face !== undefined) {
      if (Array.isArray(step.face)) { await faceAt(...step.face); return sleep(200); }
      const found = await faceUnit(typeof step.face === 'object' ? step.face.unit : null);
      if (!found) throw new Error('no unit to face');
      log(`facing ${found}`);
      return sleep(200);
    }
    if (step.fire !== undefined) {
      const point = { x: options.width / 2, y: options.height / 2 };
      if (step.track) await faceUnit();
      await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 });
      try {
        const started = Date.now(), until = started + step.fire * 1000;
        let shotsLeft = step.shot ? (step.count ?? 1) : 0;
        while (Date.now() < until) {
          if (step.track) await faceUnit();
          if (shotsLeft && Date.now() - started > (step.after ?? 0.6) * 1000) {
            const n = (step.count ?? 1) - shotsLeft--;
            await shot(n ? `${step.shot}-${n + 1}` : String(step.shot));
          }
          await sleep(step.track ? 90 : Math.min(300, until - Date.now()));
        }
      } finally {
        await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 });
      }
      return sleep(100);
    }
    if (step.key !== undefined || step.keys !== undefined) {
      const codes = step.keys ?? [step.key];
      for (const code of codes) await key(code, 'keyDown');
      await sleepDraining((step.hold ?? 0.1) * 1000);
      for (const code of [...codes].reverse()) await key(code, 'keyUp');
      return;
    }
    if (step.click !== undefined) return click(String(step.click));
    if (step.deploy !== undefined) return deploy();
    if (step.waitFor !== undefined) {
      const start = Date.now();
      await page.waitFor(scoped(step.waitFor), { timeoutMs: (step.timeout ?? 60) * 1000, intervalMs: 250, label: step.label || step.waitFor });
      drain(page);
      return log(`ok  ${step.label || step.waitFor} (${((Date.now() - start) / 1000).toFixed(1)} s)`);
    }
    if (step.expect !== undefined) {
      if (!await page.evaluate(scoped(step.expect))) throw new Error(`expectation failed: ${step.label || step.expect}`);
      return log(`ok  ${step.label || step.expect}`);
    }
    if (step.eval !== undefined) return log(`${step.label || step.eval} = ${JSON.stringify(await page.evaluate(scoped(step.eval)))}`);
    if (step.state !== undefined) return summary(String(step.state));
    if (step.log !== undefined) return log(String(step.log));
    throw new Error(`unknown step ${JSON.stringify(step)}`);
  };
  return { run, click, select, shot, deploy, summary, sleepDraining };
}

async function openMatch(page, runner, options) {
  await page.waitFor(`!!window.__vb && document.getElementById('invasion-btn')?.disabled === false && window.__vbAssets?.idle !== false`,
    { timeoutMs: 180_000, intervalMs: 300, label: 'main menu ready' });
  log('menu ready');
  if (options.menuShots) { await sleep(600); await runner.shot('00-menu'); }
  if (options.via === 'menu') await runner.click('#invasion-btn');
  else await runner.click('#create-lobby-btn');
  await page.waitFor(`document.getElementById('lobby')?.getAttribute('aria-hidden') === 'false'`, { timeoutMs: 60_000, label: 'lobby open' });
  if (options.via === 'lobby') {
    await sleep(500);
    await runner.select('game-mode-select', 'invasion');
  }
  await page.waitFor(`document.getElementById('game-mode-select').value === 'invasion' && document.getElementById('map-select').value === 'longwatch'`,
    { timeoutMs: 30_000, label: 'Invasion lobby on Longwatch' });
  await sleep(400);
  await runner.select('bot-count', String(options.bots));
  await page.waitFor(`document.getElementById('bot-count').value === ${JSON.stringify(String(options.bots))}`, { timeoutMs: 10_000, label: `${options.bots} allied bots` });
  await sleep(900);
  log(`lobby: ${await page.evaluate(`(document.getElementById('lobby-mode-val')?.textContent || '') + ' | ' + (document.getElementById('lobby-map-val')?.textContent || '') + ' | bots ' + document.getElementById('bot-count').value`)}`);
  if (options.menuShots) {
    await page.evaluate(`(() => { for (const el of [document.getElementById('lobby'), document.scrollingElement]) if (el) el.scrollTop = 0; })()`);
    await runner.shot('00-lobby');
  }
  if (!options.start) return false;
  // Ready changes are rate limited after a settings change.
  const deadline = Date.now() + 30_000;
  while (!await page.evaluate(`document.getElementById('lobby-start-btn')?.disabled === false`)) {
    if (Date.now() > deadline) throw new Error('START MATCH never became available');
    if (await page.evaluate(`document.getElementById('lobby-ready-btn')?.getAttribute('aria-pressed') !== 'true'`)) await runner.click('#lobby-ready-btn');
    await runner.sleepDraining(2300);
  }
  const joinStart = Date.now();
  await runner.click('#lobby-start-btn');
  await page.waitFor(`window.__vb.stats.running && window.__vb.stats.ringLen > 0`, { timeoutMs: 240_000, intervalMs: 500, label: 'match running' });
  log(`match running after ${((Date.now() - joinStart) / 1000).toFixed(1)} s`);
  await page.waitFor(`!!window.__vb.stats.invasion?.state`, { timeoutMs: 60_000, intervalMs: 300, label: 'Invasion client loaded' });
  if (options.deploy) {
    await runner.deploy();
    await runner.sleepDraining(1500);
    log('deployed');
  }
  return true;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  fs.mkdirSync(options.out, { recursive: true });
  const release = await acquireCaptureLock();
  let server = null, browser = null, exitCode = 0, closing = null;
  const cleanup = () => closing ??= (async () => {
    if (browser) { drain(browser.page); await browser.close().catch(() => {}); }
    if (server) {
      problems.server.push(...String(server.stderr || '').split('\n')
        .filter(line => line.trim() && !line.startsWith('[persistence] legacy JSON storage active')));
      await stopServer(server).catch(error => problems.server.push(String(error?.message || error)));
    }
    release();
  })();
  const abort = code => () => { void cleanup().finally(() => process.exit(code)); };
  process.once('SIGINT', abort(130));
  process.once('SIGTERM', abort(143));
  const timer = setTimeout(() => {
    console.error(`capture-game: timed out after ${options.timeout} s`);
    abort(2)();
  }, options.timeout * 1000);
  timer.unref();
  try {
    server = startServer({ cwd: ROOT, env: { INVASION_DEBUG: '1', VB_NO_DIST: options.dist ? '0' : '1' }, ringBuffer: 256_000, portTimeout: 30_000, failureContext: 'Invasion capture' });
    const port = await server.port;
    await waitForHttp(port);
    log(`server on port ${port}`);
    browser = await launchCdpSession(`http://127.0.0.1:${port}/?debug=1&headless=1`, {
      width: Math.max(500, options.width), height: options.height, headless: true, softwareRendering: false,
      extraArgs: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
    });
    const page = browser.page;
    await page.send('Emulation.setDeviceMetricsOverride', { width: options.width, height: options.height, deviceScaleFactor: 1, mobile: options.mobile });
    if (options.mobile) {
      // Touch detection happens at load time, so the page is loaded again as a phone.
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      await page.send('Page.reload');
      await sleep(500);
    }
    const runner = createRunner(page, options);
    const started = await openMatch(page, runner, options);
    if (started) {
      for (const step of options.steps) {
        try {
          await runner.run(step);
        } catch (error) {
          problems.steps.push(`${JSON.stringify(step)}: ${error.message || error}`);
          console.error(`step failed: ${JSON.stringify(step)}: ${error.message || error}`);
          await runner.shot(`failure-${problems.steps.length}`).catch(() => {});
          await runner.summary('at failure').catch(() => {});
          if (!options.keepGoing) break;
        }
        drain(page);
      }
    }
  } catch (error) {
    problems.steps.push(String(error.stack || error));
    console.error(error.stack || error);
    if (browser) {
      const runner = createRunner(browser.page, options);
      await runner.shot('failure-setup').catch(() => {});
    }
  } finally {
    clearTimeout(timer);
    await cleanup();
  }
  const groups = [['browser exceptions', problems.exceptions], ['browser console errors', problems.console],
    ['server errors', problems.server], ['failed steps', problems.steps]];
  for (const [name, list] of groups) {
    if (!list.length) continue;
    exitCode = 1;
    console.error(`${name}: ${list.length}`);
    for (const line of [...new Set(list)].slice(0, 30)) console.error(`  - ${line}`);
  }
  log(exitCode ? 'finished with problems' : 'finished clean');
  process.exitCode = exitCode;
}

main().catch(error => {
  console.error(error.stack || error);
  process.exit(1);
});
