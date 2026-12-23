#!/usr/bin/env node
/**
 * Invasion performance bench: the real client in real scenes, measured on CPU, GPU, draw calls and wire.
 *
 * Starts the source server (INVASION_DEBUG=1), opens one muted headless Chrome on the real GPU, joins an
 * Invasion match and measures the same scenes every time. Numbers from one machine only compare with numbers
 * from the same machine: run base and change back to back (`--root <worktree>` benches another checkout).
 *
 *   node tools/invasion/perf-bench.mjs [options]
 *     --root <dir>        checkout to run (default: this one)
 *     --out <dir>         result.json, screenshots and .cpuprofile files (default .artifacts/perf-bench)
 *     --quality <tier>    auto | low | medium | high | ultra (default high)
 *     --size <W>x<H>      viewport (default 1920x1080)
 *     --scenes a,b,..     build, horde, wave5, wave9, wave11, boss (default horde)
 *     --seconds <n>       length of each measuring pass (default 5; one scene takes about a minute)
 *     --throttle <n>      CPU slowdown of the weak-machine pass (default 4, 0 = skip)
 *     --bots <n>          allied bots (default 4)
 *     --setting k=v       localStorage entry before boot (repeatable)
 *     --query <string>    extra URL parameters, e.g. shadows=0
 *     --profile           also save a CPU profile per scene
 *     --uploads           also list the objects whose data goes to the GPU, KB per frame each
 *     --trace             also trace what the browser does outside script: style, layout, paint, layers, DOM writes
 *
 * Passes per scene: free run (frame interval, script time), GPU timer queries, GL call counts, wire bytes,
 * optional CPU profile, and the free run again with the CPU slowed down.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { launchCdpSession } from '../lib/cdp-session.mjs';
import { startServer, stopServer, waitForHttp } from '../lib/server-process.mjs';
import { acquireCaptureLock } from './capture-unit.mjs';
import { startDomTrace, stopDomTrace, summarizeTrace } from './perf-trace.mjs';

const HERE = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const all = name => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : []));
const ROOT = path.resolve(opt('root', HERE));
const OUT = path.resolve(opt('out', path.join(HERE, '.artifacts', 'perf-bench')));
const QUALITY = opt('quality', 'high');
const [WIDTH, HEIGHT] = opt('size', '1920x1080').split('x').map(Number);
const SCENES = opt('scenes', 'horde').split(',');
const SECONDS = Number(opt('seconds', 5));
const THROTTLE = Number(opt('throttle', 4));
const BOTS = Number(opt('bots', 4));
const PROFILE = args.includes('--profile');
const TRACE = args.includes('--trace');
const UPLOADS = args.includes('--uploads');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const t0 = Date.now();
const log = text => console.error(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s] ${text}`);

/** Runs in the page before any script: times every animation frame, and on demand its GPU time and GL calls. */
const PROBE = `(() => {
  const P = window.__perf = { mode: 'off', cpu: [], gap: [], gpu: [], wire: 0, frames: 0, count: null, gl: null, last: 0 };
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    const gl = getContext.call(this, type, ...rest);
    if (type === 'webgl2' && gl && !P.gl && this.isConnected) { P.gl = gl; P.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); }
    return gl;
  };
  const NativeSocket = window.WebSocket;
  window.WebSocket = class extends NativeSocket {
    constructor(...a) { super(...a); this.addEventListener('message', e => { P.wire += typeof e.data === 'string' ? e.data.length : e.data.byteLength ?? e.data.size ?? 0; P.messages = (P.messages || 0) + 1; P.room(e.data); }); }
  };
  // How fast the room's clock runs: below 1 the machine starves the server and the frame rates of the pass say little.
  P.room = text => {
    if (P.mode === 'off' || typeof text !== 'string' || !text.startsWith('{"t":"tick"')) return;
    const now = parseFloat(text.slice(text.lastIndexOf('"now":') + 6, text.lastIndexOf('"now":') + 30)), at = performance.now();
    if (now > 0) { P.first ??= [now, at]; P.newest = [now, at]; }
  };
  const raf = window.requestAnimationFrame.bind(window);
  const pending = [];
  window.requestAnimationFrame = fn => raf(at => {
    const run = P.mode !== 'off' && window.__vb?.stats && fn.toString().includes('this.loop(');
    if (!run) return fn(at);
    const gl = P.gl;
    let query = null;
    if (P.mode === 'gpu' && P.ext && pending.length < 12) { query = gl.createQuery(); gl.beginQuery(P.ext.TIME_ELAPSED_EXT, query); }
    const start = performance.now();
    fn(at);
    const end = performance.now();
    if (query) { gl.endQuery(P.ext.TIME_ELAPSED_EXT); pending.push(query); }
    if (P.last) P.gap.push(at - P.last);
    P.last = at; P.cpu.push(end - start); P.frames++;
    while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = pending.shift();
      if (!gl.getParameter(P.ext.GPU_DISJOINT_EXT)) P.gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(q);
    }
  });
  const COUNTED = ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'bufferData', 'bufferSubData', 'texSubImage2D', 'texSubImage3D',
    'useProgram', 'bindFramebuffer', 'uniformMatrix4fv', 'bindTexture', 'bindVertexArray'];
  P.countOn = () => {
    const gl = P.gl, c = P.count = { draws: 0, triangles: 0, uploadKB: 0 };
    P.sent = new Map();
    for (const name of COUNTED) {
      c[name] = 0;
      const native = Object.getPrototypeOf(gl)[name];
      gl[name] = function (...a) {
        c[name]++;
        if (name.startsWith('draw')) {
          c.draws++;
          const n = name.startsWith('drawElements') ? a[1] : a[2], instances = name === 'drawElementsInstanced' ? a[4] : name === 'drawArraysInstanced' ? a[3] : 1;
          if (a[0] === 4) c.triangles += n / 3 * instances;
        } else if (name === 'bufferData') { const kb = (typeof a[1] === 'number' ? 0 : a[1]?.byteLength ?? 0) / 1024; c.uploadKB += kb; note(a[1], kb); }
        else if (name === 'texSubImage2D' && ArrayBuffer.isView(a[8])) { const kb = a[4] * a[5] * (a[7] === 5126 ? 16 : 4) / 1024; c.uploadKB += kb; note(a[8], kb); }
        else if (name === 'bufferSubData') { const kb = (a[4] ? a[4] * a[2].BYTES_PER_ELEMENT : a[2]?.byteLength ?? 0) / 1024; c.uploadKB += kb; note(a[2], kb); }
        return native.apply(this, a);
      };
    }
  };
  // Which array went up: its owner is looked up afterwards in the scenes the next frames walk (P.uploads).
  const note = (array, kb) => { if (kb) P.sent.set(array, (P.sent.get(array) ?? 0) + kb); };
  P.uploads = async () => {
    const { Object3D } = await import('/js/vendor/three.module.js'), plain = Object3D.prototype.updateMatrix, roots = new Set();
    Object3D.prototype.updateMatrix = function () { let n = this; while (n.parent) n = n.parent; roots.add(n); return plain.call(this); };
    await new Promise(done => setTimeout(done, 400));
    Object3D.prototype.updateMatrix = plain;
    const owner = new Map(), frames = Math.max(1, P.frames), sums = new Map();
    const path = o => { const names = []; for (let n = o; n && names.length < 3; n = n.parent) if (n.name) names.push(n.name); return names.reverse().join('/') || o.type; };
    for (const root of roots) root.traverse(o => {
      const g = o.geometry; if (!g) return;
      for (const [key, at] of [...Object.entries(g.attributes), ['index', g.index], ['matrix', o.instanceMatrix], ['tint', o.instanceColor]]) {
        const array = at?.data?.array ?? at?.array; if (array && !owner.has(array)) owner.set(array, path(o) + ' .' + key);
      }
    });
    for (const [array, kb] of P.sent) { const k = owner.get(array) ?? '(' + array.constructor.name + ' ' + (array.length ?? array.byteLength) + ')'; sums.set(k, (sums.get(k) ?? 0) + kb); }
    P.sent.clear();
    return [...sums].map(([k, kb]) => [k, +(kb / frames).toFixed(1)]).sort((a, b) => b[1] - a[1]).slice(0, 25);
  };
  P.countOff = () => { for (const name of COUNTED) delete P.gl[name]; };
  P.start = mode => { Object.assign(P, { cpu: [], gap: [], gpu: [], wire: 0, messages: 0, frames: 0, last: 0, first: null, newest: null, mode, at: performance.now(), heap: performance.memory?.usedJSHeapSize ?? 0 }); if (mode === 'count') P.countOn(); };
  P.stop = () => {
    const mode = P.mode; P.mode = 'off'; if (mode === 'count') P.countOff();
    const sum = list => { const s = [...list].sort((a, b) => a - b), at = p => s.length ? +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2) : null;
      return { mean: s.length ? +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(2) : null, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: s.length ? +s.at(-1).toFixed(1) : null }; };
    const seconds = (performance.now() - P.at) / 1000;
    const out = { seconds: +seconds.toFixed(1), frames: P.frames, fps: +(P.frames / seconds).toFixed(1), gap: sum(P.gap), cpu: sum(P.cpu), over33: P.gap.filter(g => g > 33.4).length };
    if (mode === 'gpu') out.gpu = sum(P.gpu);
    if (mode === 'count') { out.perFrame = {}; for (const [k, v] of Object.entries(P.count)) out.perFrame[k] = +(v / Math.max(1, P.frames)).toFixed(1); }
    out.wireKBs = +(P.wire / seconds / 1024).toFixed(1); out.messagesPerS = +(P.messages / seconds).toFixed(1);
    out.roomPace = P.first && P.newest[1] > P.first[1] ? +((P.newest[0] - P.first[0]) / (P.newest[1] - P.first[1])).toFixed(2) : null;
    return out;
  };
})()`;

const TURRETS = [['mgturret', 12, -8], ['mgturret', 12, 8], ['atturret', 8, 0], ['mgturret', 12, -22], ['mgturret', 12, 22], ['wall', 20, -12], ['wall', 20, -4], ['wall', 20, 4], ['wall', 20, 12]];
const HORDE = ['acolyte', 'acolyte', 'scythe', 'acolyte', 'hound', 'warden', 'mite', 'zealot', 'acolyte', 'templar', 'censer', 'deacon', 'mite', 'moth', 'candle', 'stilt', 'plowshare', 'sexton', 'acolyte', 'bulwark'];

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const release = await acquireCaptureLock();
  const result = { root: ROOT, quality: QUALITY, size: `${WIDTH}x${HEIGHT}`, throttle: THROTTLE, settings: all('setting'), query: opt('query', ''), scenes: {}, errors: [] };
  let server = null, browser = null;
  try {
    server = startServer({ cwd: ROOT, env: { INVASION_DEBUG: '1', VB_NO_DIST: '1' }, ringBuffer: 256_000, portTimeout: 30_000 });
    const port = await server.port;
    await waitForHttp(port);
    const base = `http://127.0.0.1:${port}/`;
    browser = await launchCdpSession(`${base}healthz`, { width: WIDTH, height: HEIGHT, softwareRendering: false,
      extraArgs: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--enable-webgl-developer-extensions', '--enable-webgl-draft-extensions'] });
    const page = browser.page;
    await page.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
    // Dynamic resolution would hide what a change costs; --setting vb-dynamic-resolution=1 turns it back on.
    const settings = { 'vb-graphics-quality': QUALITY, 'vb-dynamic-resolution': '0', ...Object.fromEntries(all('setting').map(s => s.split('='))) };
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `for (const [k, v] of Object.entries(${JSON.stringify(settings)})) try { localStorage.setItem(k, v); } catch {}\n${PROBE}` });
    await page.send('Page.navigate', { url: `${base}?debug=1&headless=1${opt('query', '') ? `&${opt('query', '')}` : ''}` });
    const ev = e => page.evaluate(e);
    const click = async selector => {
      const p = await ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el?.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = el?.getBoundingClientRect(); return r && r.width && !el.disabled ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
      if (!p) throw new Error(`${selector} is not clickable`);
      for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, ...p, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
    };
    const debug = async (command, wait = 60) => { await ev(`window.__vb.act(${JSON.stringify(`inv:debug:${command}`)})`); await sleep(wait); };

    await page.waitFor(`!!window.__vb && document.getElementById('invasion-btn')?.disabled === false && window.__vbAssets?.idle !== false`, { timeoutMs: 180_000, label: 'menu' });
    result.gpu = await ev(`(() => { const g = window.__perf.gl, e = g?.getExtension('WEBGL_debug_renderer_info'); return { name: e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : null, timer: !!window.__perf.ext }; })()`);
    await click('#invasion-btn');
    await page.waitFor(`document.getElementById('lobby')?.getAttribute('aria-hidden') === 'false' && document.getElementById('game-mode-select').value === 'invasion'`, { timeoutMs: 60_000, label: 'lobby' });
    await sleep(400);
    await ev(`(() => { const el = document.getElementById('bot-count'); el.value = '${BOTS}'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(900);
    for (const until = Date.now() + 30_000; !await ev(`document.getElementById('lobby-start-btn')?.disabled === false`);) {
      if (Date.now() > until) throw new Error('START never became available');
      if (await ev(`document.getElementById('lobby-ready-btn')?.getAttribute('aria-pressed') !== 'true'`)) await click('#lobby-ready-btn');
      await sleep(2300);
    }
    const joinAt = Date.now();
    await click('#lobby-start-btn');
    await page.waitFor(`window.__vb.stats.running && !!window.__vb.stats.invasion?.state`, { timeoutMs: 240_000, label: 'match' });
    result.joinSeconds = (Date.now() - joinAt) / 1000;
    result.gpu = await ev(`(() => { const g = window.__perf.gl, e = g?.getExtension('WEBGL_debug_renderer_info'); return { name: e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : null, timer: !!window.__perf.ext }; })()`);
    for (const until = Date.now() + 60_000; !(await ev('window.__vb.stats.alive'));) {
      if (Date.now() > until) throw new Error('never deployed');
      await ev(`(() => { const b = document.querySelector('.cq-deploy-button'); if (b && b.offsetParent !== null) b.click(); })()`);
      await sleep(900);
    }
    log(`in the match on ${result.gpu.name}, timer queries ${result.gpu.timer}`);
    await debug('god');

    const lines = [[800, 160], [645, 160]];
    let front = 1;
    const stand = async () => {
      const [x, z] = lines[front - 1];
      await debug(`tp:${x + 2}_${z}`, 400);
      await ev('window.__vb.look(-Math.PI / 2, -0.03)');
    };
    const populate = async () => {
      const [x, z] = lines[front - 1];
      await debug('killall', 300);
      let n = 0;
      for (let ring = 0; ring < 3; ring++) for (const type of HORDE) {
        const a = (n * 0.61803 % 1 - 0.5) * 1.5, d = 26 + ring * 20 + (n * 7) % 14; n++;
        await debug(`spawnat:${type}_${Math.round(x + Math.cos(a) * d)}_${Math.round(z + Math.sin(a) * d)}`, 12);
      }
      await sleep(900);
    };
    const base0 = async () => { const [x, z] = lines[front - 1]; for (const [kind, dx, dz] of TURRETS) await debug(`build:${kind}_${x + dx}_${z + dz}_0`); };
    const fire = async on => page.send('Input.dispatchMouseEvent', { type: on ? 'mousePressed' : 'mouseReleased', x: WIDTH / 2, y: HEIGHT / 2, button: 'left', buttons: on ? 1 : 0, clickCount: 1 });

    const measure = async (name, { before = async () => {}, shooting = false } = {}) => {
      const scene = result.scenes[name] = {};
      const mainThreadCpu = async () => (await page.send('Performance.getMetrics')).metrics.find(m => m.name === 'TaskDuration').value * 1000;
      await page.send('Performance.enable', { timeDomain: 'threadTicks' });
      const pass = async (mode, seconds, key) => {
        await before(); await stand();
        if (shooting) await fire(true);
        const cpuBefore = await mainThreadCpu();
        await ev(`window.__perf.start('${mode}')`);
        await sleep(seconds * 1000);
        scene[key] = await ev('window.__perf.stop()');
        scene[key].threadMsPerFrame = +((await mainThreadCpu() - cpuBefore) / Math.max(1, scene[key].frames)).toFixed(2);
        if (shooting) await fire(false);
        scene[key].units = await ev('window.__vb.stats.invasion?.units.filter(u => u.present).length');
      };
      await pass('run', SECONDS, 'free');
      if (result.gpu.timer) await pass('gpu', Math.min(SECONDS, 4), 'gpuPass');
      await pass('count', 2, 'calls');
      if (UPLOADS) for (const [what, kb] of scene.uploads = await ev('window.__perf.uploads()')) if (kb >= 1) log(`  ${kb} KB  ${what}`);
      await ev('window.__perf.sent?.clear()');
      const shot = await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
      fs.writeFileSync(path.join(OUT, `${name}.jpg`), Buffer.from(shot.data, 'base64'));
      if (PROFILE) {
        await before(); await stand();
        await page.send('Profiler.enable'); await page.send('Profiler.setSamplingInterval', { interval: 200 }); await page.send('Profiler.start');
        if (shooting) await fire(true);
        await ev(`window.__perf.start('run')`); await sleep(SECONDS * 1000); scene.profiled = await ev('window.__perf.stop()');
        if (shooting) await fire(false);
        const { profile } = await page.send('Profiler.stop', {}, 120_000);
        fs.writeFileSync(path.join(OUT, `${name}.cpuprofile`), JSON.stringify(profile));
      }
      if (TRACE) {
        await before(); await stand();
        if (shooting) await fire(true);
        await startDomTrace(page);
        await ev(`window.__perf.start('run')`); await sleep(3000); const { frames } = await ev('window.__perf.stop()');
        const trace = await stopDomTrace(page);
        if (shooting) await fire(false);
        fs.writeFileSync(path.join(OUT, `${name}.trace.json`), JSON.stringify(trace.events));
        scene.browser = { frames, ...summarizeTrace(trace.events, frames), dom: trace.dom };
        log(`${name}: browser work per frame ${JSON.stringify(scene.browser.main)}`);
      }
      if (THROTTLE > 1) {
        await before(); await stand();
        await page.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
        await sleep(1500);
        if (shooting) await fire(true);
        const cpuBefore = await mainThreadCpu();
        await ev(`window.__perf.start('run')`); await sleep(SECONDS * 1000); scene.throttled = await ev('window.__perf.stop()');
        // CPU time, not wall time: the number that a busy machine does not change much.
        scene.throttled.threadMsPerFrame = +((await mainThreadCpu() - cpuBefore) / Math.max(1, scene.throttled.frames)).toFixed(2);
        if (PROFILE) {
          await page.send('Profiler.enable'); await page.send('Profiler.setSamplingInterval', { interval: 500 }); await page.send('Profiler.start');
          await ev(`window.__perf.start('run')`); await sleep(SECONDS * 1000); scene.throttledProfiled = await ev('window.__perf.stop()');
          fs.writeFileSync(path.join(OUT, `${name}-throttled.cpuprofile`), JSON.stringify((await page.send('Profiler.stop', {}, 120_000)).profile));
        }
        // A backlog of messages shows here long before it shows anywhere else.
        scene.throttled.net = await ev(`(() => { const n = window.__vb.stats.network; return n ? { ...n, pingHistory: n.pingHistory.slice(-12) } : { pingMs: window.__vb.stats.ping }; })()`);
        if (shooting) await fire(false);
        await page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      }
      const s = await ev(`(() => { const s = window.__vb.stats; return { wave: s.invasion?.state?.wave, phase: s.invasion?.state?.phase, geometries: s.geometries, textures: s.textures, heapMB: Math.round(performance.memory.usedJSHeapSize / 1e6), sceneObjects: s.sceneObjects, view: s.invasion?.view, load: s.load, limit: s.frameRate?.limit?.label }; })()`);
      Object.assign(scene, { info: s });
      const f = scene.free, t = scene.throttled, c = scene.calls.perFrame;
      log(`${name}: ${f.units} units | fps ${f.fps} cpu ${f.cpu.mean}/${f.cpu.p95} ms | gpu ${scene.gpuPass?.gpu?.mean ?? '-'} ms | ${c.draws} draws ${Math.round(c.triangles / 1000)}k tris ${c.uploadKB} KB up | ${f.wireKBs} KB/s wire | x${THROTTLE}: fps ${t?.fps ?? '-'} cpu ${t?.cpu.mean ?? '-'}/${t?.cpu.p95 ?? '-'} p95 gap ${t?.gap.p95 ?? '-'} ping ${t?.net?.pingMs ?? '-'} msg/s ${t?.messagesPerS ?? '-'} room pace ${t?.roomPace ?? '-'} thread ${f.threadMsPerFrame}/${t?.threadMsPerFrame ?? '-'} ms a frame`);
    };

    await base0();
    await sleep(4000);
    for (const name of SCENES) {
      if (name === 'build') await measure(name);
      else if (name === 'horde') { await measure(name, { before: populate, shooting: true }); await debug('killall', 1500); }
      else {
        const wave = name === 'boss' ? 12 : Number(name.replace('wave', ''));
        await debug(`wave:${wave}`, 500);
        await page.waitFor(`window.__vb.stats.invasion?.state?.phase === 'assault' && window.__vb.stats.invasion.units.length >= 14`, { timeoutMs: 90_000, label: `wave ${wave}` });
        await sleep(9000);
        await measure(name, { shooting: true });
      }
    }
    result.shaderErrors = await ev('window.__vb.stats.shaderErrors');
  } catch (error) { result.errors.push(error.stack || String(error)); } finally {
    if (browser) { result.errors.push(...new Set(browser.page.errors)); await browser.close().catch(() => {}); }
    if (server) await stopServer(server).catch(() => {});
    release();
  }
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(result, null, 1));
  if (result.errors.length) { console.error(`errors:\n${result.errors.slice(0, 12).join('\n')}`); process.exitCode = 1; }
}
main().catch(error => { console.error(error); process.exit(1); });
