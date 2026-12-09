// Vehicle frame-time bench (less-blocky vehicles, plan row V6): six hulls of one type 8-26 m in
// front of the camera on the REAL GPU (headless, muted), shadow pass on by default. Variants are
// measured in alternating rounds (A B, B A, ...) in one browser; the result is the
// paired median difference of every variant against the first.
//
//   node tools/vehicle-bench.mjs <type> <rounds> <variant> [<variant> ...]
//        [--size high|low|WxH] [--shadow on|off] [--frames 150] [--batch 8] [--warm 240] [--budget ms]
//        [--metric wall|gpu] [--inpage] [--json]
//
// A variant is `[<root>::]<query>`: the query goes onto vehicle-capture.html, the optional root is
// another checkout (default: this one). Examples:
//   node tools/vehicle-bench.mjs tank 3 vehgeo=0 vehgeo=full                 (A/B in this tree)
//   node tools/vehicle-bench.mjs jeep 3 ../veh-base:: ::vehgeo=full --size low  (against veh-base)
//   node tools/vehicle-bench.mjs jeep 3 vehgeo=0 vehgeo=0                    (A/A, noise)
//   node tools/vehicle-bench.mjs tank 10 vehgeo=0 vehgeo=0 vehgeo=full --inpage  (one page, 10 switch
//     cycles: the tightest pairing; same tree only)
// Sizes: high = 1440x900, low = 844x390 (the LOW row; pass the LOW geometry in the query, e.g.
// vehgeo=low or tier=low). The six hulls come from the page hook (VehicleView.sync), so trees without
// a bench angle (veh-base) build the same scene. Budget (plan V6): HIGH <= +0.3 ms, LOW <= +0.2 ms.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCapture, openHookedBrowser, startCaptureServer } from './vehicle-readability.mjs';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIZES = { high: [1440, 900], low: [844, 390] };

const args = process.argv.slice(2);
const valueFlags = new Set(['--size', '--shadow', '--frames', '--warm', '--batch', '--budget', '--metric']);
const positional = args.filter((arg, i) => !arg.startsWith('--') && !valueFlags.has(args[i - 1]));
const option = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] != null ? args[i + 1] : fallback; };
const [type, roundsArg, ...variantArgs] = positional;
if (!type || !variantArgs.length || args.includes('--help')) {
  console.log('node tools/vehicle-bench.mjs <type> <rounds> <[root::]query> [...] [--size high|low|WxH] [--shadow on|off] [--frames 150] [--batch 8] [--warm 240] [--budget ms] [--metric wall|gpu] [--inpage] [--json]');
  process.exit(type ? 0 : 1);
}
const rounds = Math.max(1, Number(roundsArg) || 3);
const sizeArg = option('size', 'high');
const [width, height] = SIZES[sizeArg] ?? sizeArg.split('x').map(Number);
const shadow = option('shadow', 'on') !== 'off';
const frames = Math.max(20, Number(option('frames', 150)) || 150);
const warm = Math.max(0, Number(option('warm', 240)) || 240);
const batch = Math.max(1, Number(option('batch', 8)) || 8);

// Variants: identical strings (A/A) stay separate entries, labelled by position.
const variants = variantArgs.map((arg, i) => {
  const at = arg.indexOf('::');
  const root = at < 0 ? HERE : path.resolve(arg.slice(0, at) || HERE);
  const query = at < 0 ? arg : arg.slice(at + 2);
  return { index: i, label: `#${i + 1} ${at < 0 ? '' : `${path.basename(root)}::`}${query || '(none)'}`, root, query, samples: [] };
});

// In-page bench: pose the camera over the six hulls, set the shadow pass, warm up, then time
// `frames` GPU-synchronised renders (a 1-pixel readback closes each frame).
const BENCH = async ({ shadow, frames, warm, batch }) => {
  const hook = window.__vbHook;
  const { THREE, renderer, scene, camera } = hook;
  const vehicles = scene.getObjectByName('conquest-vehicles');
  const hulls = vehicles.children.filter(o => /^conquest-/.test(o.name) && o.visible).length;
  const y = hook.benchY ?? 10;
  camera.position.set(0, y + 3.5, 6);
  camera.lookAt(0, y + 1, -16);
  camera.updateMatrixWorld(true);
  if (renderer.shadowMap.enabled !== shadow) {
    renderer.shadowMap.enabled = shadow;
    scene.traverse(object => { const list = Array.isArray(object.material) ? object.material : object.material ? [object.material] : []; for (const m of list) m.needsUpdate = true; });
  }
  scene.traverse(object => { if (object.isDirectionalLight) object.castShadow = shadow; });
  const gl = renderer.getContext(), pixel = new Uint8Array(4);
  for (let i = 0; i < warm; i++) { renderer.render(scene, camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); }
  // performance.now() is coarse in a headless page (0.1 ms): each sample is the mean of `batch`
  // synchronised frames, so the medians resolve about 0.01 ms.
  const times = [];
  for (let i = 0; i < frames; i++) {
    const t0 = performance.now();
    for (let k = 0; k < batch; k++) {
      renderer.render(scene, camera);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    }
    times.push((performance.now() - t0) / batch);
  }
  times.sort((a, b) => a - b);
  const calls = renderer.info.render.calls, triangles = renderer.info.render.triangles;
  // GPU time per frame (EXT_disjoint_timer_query_webgl2), far less sensitive to CPU load from other
  // processes than the wall clock. Results arrive after the task ends, so poll for them.
  let gpu = null;
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (ext) {
    gl.getParameter(ext.GPU_DISJOINT_EXT);
    const queries = [];
    for (let i = 0; i < frames; i++) {
      const query = gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
      renderer.render(scene, camera);
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      queries.push(query);
    }
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const deadline = performance.now() + 5000;
    while (performance.now() < deadline && !gl.getQueryParameter(queries.at(-1), gl.QUERY_RESULT_AVAILABLE)) await new Promise(resolve => setTimeout(resolve, 20));
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
    const ms = [];
    for (const query of queries) {
      if (!disjoint && gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) ms.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(query);
    }
    if (ms.length >= frames * 0.8) { ms.sort((a, b) => a - b); gpu = { median: ms[ms.length >> 1], p90: ms[Math.floor(ms.length * 0.9)] }; }
  }
  return { median: times[frames >> 1], p90: times[Math.floor(frames * 0.9)], gpu, calls, triangles, hulls, shadow: renderer.shadowMap.enabled };
};

// In-page A/B (`--inpage`): one page, the geometry profile switched between the variants' `vehgeo`
// values (caches dropped, the six hulls rebuilt) every cycle, so A and B are timed seconds apart
// under the same machine load. Same tree only; `vehgeo=0` is today's mesh vertex for vertex.
const INPAGE = async ({ values, cycles, shadow, frames, warm, batch }) => {
  const hook = window.__vbHook;
  const { renderer, scene, camera } = hook;
  const [profile, assemble, common] = await Promise.all([
    import('/js/vehicles/voxel-model/geometry-profile.js'), import('/js/vehicles/voxel-model/assemble.js'), import('/js/vehicles/models/common.js')]);
  if (typeof profile.setVehicleGeometryOverride !== 'function') throw new Error('this tree has no geometry profile override');
  const [rows, players, self] = hook.lastSync;
  const gl = renderer.getContext(), pixel = new Uint8Array(4);
  const y = hook.benchY ?? 10;
  camera.position.set(0, y + 3.5, 6); camera.lookAt(0, y + 1, -16); camera.updateMatrixWorld(true);
  if (renderer.shadowMap.enabled !== shadow) {
    renderer.shadowMap.enabled = shadow;
    scene.traverse(object => { const list = Array.isArray(object.material) ? object.material : object.material ? [object.material] : []; for (const m of list) m.needsUpdate = true; });
  }
  scene.traverse(object => { if (object.isDirectionalLight) object.castShadow = shadow; });
  const use = value => {
    profile.setVehicleGeometryOverride(value);
    hook.view.sync([], players, self);
    assemble.clearVehicleGeometryCache();
    common.forgetBlueprints?.(() => true);
    hook.view.sync(rows, players, self);
    for (let i = 0; i < 3; i++) hook.view.update(1 / 60, camera);
  };
  const frame = () => { renderer.render(scene, camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); };
  const out = values.map(() => []);
  for (let cycle = 0; cycle < cycles; cycle++) {
    const order = values.map((_, i) => i);
    if (cycle % 2) order.reverse();
    for (const i of order) {
      use(values[i]);
      for (let k = 0; k < warm; k++) frame();
      const times = [];
      for (let f = 0; f < frames; f++) {
        const t0 = performance.now();
        for (let k = 0; k < batch; k++) frame();
        times.push((performance.now() - t0) / batch);
      }
      times.sort((a, b) => a - b);
      const hulls = scene.getObjectByName('conquest-vehicles').children.filter(o => /^conquest-/.test(o.name) && o.visible).length;
      out[i].push({ median: times[frames >> 1], p90: times[Math.floor(frames * 0.9)], gpu: null, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, hulls, key: profile.vehicleGeometryKey?.() });
    }
  }
  profile.setVehicleGeometryOverride(null);
  return out;
};

/** Runtime.evaluate with a long timeout (the session's evaluate stops after 30 s). */
async function evaluateLong(page, expression, timeoutMs) {
  const result = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, timeoutMs);
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'browser evaluation failed');
  return result.result?.value;
}

const servers = new Map();
const serverFor = async root => { if (!servers.has(root)) servers.set(root, await startCaptureServer(root)); return servers.get(root); };
const errors = [];
// One browser for the whole run (navigating between the variants' capture servers): a fresh
// browser per sample added more spread than the geometry differences being measured.
let session = null;
const inpage = args.includes('--inpage');
try {
  session = await openHookedBrowser(HERE, { width, height });
  if (inpage) {
    // Every variant: same root, same query apart from `vehgeo`; `rounds` = switch cycles.
    const strip = query => { const q = new URLSearchParams(query); q.delete('vehgeo'); q.sort(); return q.toString(); };
    if (new Set(variants.map(v => `${v.root}::${strip(v.query)}`)).size !== 1) throw new Error('--inpage: the variants may differ only in vehgeo (same root, same other query)');
    const values = variants.map(v => new URLSearchParams(v.query).get('vehgeo') ?? 'full');
    const { port } = await serverFor(variants[0].root);
    const url = new URL(`http://127.0.0.1:${port}/vehicle-capture.html`);
    for (const [k, v] of Object.entries({ type, angle: 'hero', fx: '0', crew: '0', rotor: '0', vbbench: '1' })) url.searchParams.set(k, v);
    for (const [k, v] of new URLSearchParams(strip(variants[0].query))) url.searchParams.set(k, v);
    await loadCapture(session, url.href);
    const results = await evaluateLong(session.page, `(${INPAGE.toString()})(${JSON.stringify({ values, cycles: rounds, shadow, frames, warm, batch })})`, 420_000);
    results.forEach((list, i) => {
      for (const result of list) if (result.hulls !== 6) throw new Error(`expected 6 hulls in view, got ${result.hulls}`);
      variants[i].samples.push(...list);
      console.error(`  ${variants[i].label} (profile ${list[0]?.key}): ${list.map(r => r.median.toFixed(3)).join(' ')} ms, ${list[0]?.calls} calls ${list[0]?.triangles} tris`);
    });
    if (session.page.errors.length) errors.push(session.page.errors.join(' | '));
  }
  for (let round = 0; !inpage && round < rounds; round++) {
    // A B ... then ... B A: neither variant always runs first or right after a page load.
    const order = round % 2 ? [...variants].reverse() : variants;
    for (const variant of order) {
      const { port } = await serverFor(variant.root);
      const url = new URL(`http://127.0.0.1:${port}/vehicle-capture.html`);
      for (const [k, v] of Object.entries({ type, angle: 'hero', fx: '0', crew: '0', rotor: '0', vbbench: '1' })) url.searchParams.set(k, v);
      for (const [k, v] of new URLSearchParams(variant.query)) url.searchParams.set(k, v);
      await loadCapture(session, url.href);
      const result = await session.page.evaluate(`(${BENCH.toString()})(${JSON.stringify({ shadow, frames, warm, batch })})`);
      if (result.hulls !== 6) throw new Error(`expected 6 hulls in view, got ${result.hulls}`);
      variant.samples.push(result);
      if (session.page.errors.length) errors.push(`${variant.label}: ${session.page.errors.join(' | ')}`);
      console.error(`  round ${round + 1} ${variant.label}: wall ${result.median.toFixed(3)} ms, gpu ${result.gpu ? result.gpu.median.toFixed(3) : '-'} ms, ${result.calls} calls ${result.triangles} tris`);
    }
  }
} finally {
  await session?.close();
  for (const server of servers.values()) server.stop();
}

const median = list => { const s = [...list].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };
const base = variants[0];
// The verdict metric: the wall clock of synchronised frames; `--metric gpu` uses the GPU timer
// query instead (when every sample has one; on this Mac it spread more than the wall clock).
const metric = option('metric', 'wall') === 'gpu' && variants.every(v => v.samples.every(s => s.gpu)) ? 'gpu' : 'wall';
const value = sample => (metric === 'gpu' ? sample.gpu.median : sample.median);
const rows = variants.map(variant => {
  const diffs = variant.samples.map((sample, r) => value(sample) - value(base.samples[r]));
  return {
    variant: variant.label,
    wallMs: +median(variant.samples.map(s => s.median)).toFixed(3),
    gpuMs: variant.samples.every(s => s.gpu) ? +median(variant.samples.map(s => s.gpu.median)).toFixed(3) : null,
    gpuP90Ms: variant.samples.every(s => s.gpu) ? +median(variant.samples.map(s => s.gpu.p90)).toFixed(3) : null,
    pairedDiffMs: variant === base ? 0 : +median(diffs).toFixed(3),
    calls: variant.samples[0]?.calls, tris: variant.samples[0]?.triangles,
    rounds: variant.samples.map(s => value(s).toFixed(3)).join(' '),
  };
});
// Noise rule (plan section 5): variants that repeat an earlier one (same root and query) are A/A
// runs; their largest paired difference is the noise. A row is `inconclusive` when the noise is
// above half the budget, else pass or fail against the budget (HIGH 0.3 ms, LOW 0.2 ms).
const budget = Number(option('budget', width * height <= 844 * 390 * 1.01 ? 0.2 : 0.3));
const key = variant => `${variant.root}::${variant.query}`;
let noise = null;
variants.forEach((variant, i) => {
  const twin = variants.slice(0, i).find(other => key(other) === key(variant));
  if (!twin) return;
  const diffs = variant.samples.map((sample, r) => value(sample) - value(twin.samples[r]));
  noise = Math.max(noise ?? 0, Math.abs(median(diffs)));
  rows[i].aaOf = twin.label;
});
for (const [i, row] of rows.entries()) {
  if (i === 0 || row.aaOf) { row.verdict = i === 0 ? 'reference' : 'A/A'; continue; }
  if (noise != null && noise > budget / 2) row.verdict = 'inconclusive';
  else row.verdict = row.pairedDiffMs <= budget ? (noise == null ? 'pass (no A/A run)' : 'pass') : 'fail';
}
const result = { type, size: `${width}x${height}`, shadow, frames, batch, rounds, metric, budgetMs: budget, noiseMs: noise, rows, errors };
if (!args.includes('--json')) {
  console.log(`vehicle-bench ${type} ${width}x${height} shadow ${shadow ? 'on' : 'off'}, ${rounds} rounds x ${frames} samples of ${batch} frames (paired median of ${metric} time vs ${base.label})`);
  console.table(rows);
  console.log(`budget +${budget} ms, A/A noise ${noise == null ? 'not measured (repeat the first variant to measure it)' : `${noise.toFixed(3)} ms`}`);
  if (errors.length) console.log('page errors:', errors.join('\n'));
}
console.log(JSON.stringify(result));
