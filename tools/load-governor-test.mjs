// The load governor on simulated machines, AUTO's reading of GPU names and what past matches teach it.
import assert from 'node:assert/strict';

const storage = new Map();
globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)) };
const { load } = await import('../public/js/engine/load-level.js');
const { explainFrameRate } = await import('../public/js/engine/frame-rate.js');
const { LoadGovernor, setPerformanceMode } = await import('../public/js/engine/load-governor.js');
const { autoTierFor, classifyGpu, gpuName, historyCap, recordMatch } = await import('../public/js/engine/gpu-class.js');

/** Play `seconds` on a machine whose script and GPU take `script(level)` / `gpu(level)` ms. Returns the level changes. */
function play(governor, seconds, { script, gpu = () => 4, tellsGpu = true, resolution = null, display = 1000 / 60 }) {
  let at = 0, last = load.level;
  const changes = [];
  while (at < seconds) {
    const scriptMs = script(load.level), gpuMs = gpu(load.level);
    const frame = Math.max(1, Math.ceil(Math.max(scriptMs, gpuMs) / display - 0.02)) * display;
    at += frame / 1000;
    governor.update(frame / 1000, { scriptSeconds: scriptMs / 1000, gpuMs: tellsGpu ? gpuMs : null, resolution });
    if (load.level !== last) { changes.push([+at.toFixed(1), last, load.level]); last = load.level; }
  }
  return changes;
}

// A fast machine stays at level 0.
const governor = new LoadGovernor();
assert.deepEqual(play(governor, 30, { script: () => 5 }), []);
assert.equal(governor.snapshot.limit, 'none');

// Script far over budget: up within seconds, no flapping while only the reduced level keeps the budget.
governor.reset();
const slow = play(governor, 240, { script: level => [40, 28, 14, 11][level] });
assert.ok(slow[0][0] < 8 && slow[0][2] === 2, `two levels at once after the start: ${JSON.stringify(slow)}`);
assert.ok(slow.length <= 1, `settled: ${JSON.stringify(slow)}`);

// A level that only just holds is tried again ever more rarely.
governor.reset();
const edge = play(governor, 600, { script: level => [20, 9, 8, 7][level] });
assert.ok(edge.length >= 3 && edge.length <= 14, `backs off: ${JSON.stringify(edge)}`);
assert.ok(edge.at(-1)[0] - edge.at(-3)[0] > 100);

// The fight ends: it comes back down to the tier's floor and no further.
governor.reset({ floor: 1 });
assert.equal(load.level, 1);
play(governor, 15, { script: level => (level < 3 ? 30 : 15) });
assert.equal(load.level, 3);
play(governor, 60, { script: () => 5 });
assert.equal(load.level, 1);

// A slow GPU is the resolution's job first; without the browser's GPU time it is inferred from idle script.
for (const tellsGpu of [true, false]) {
  governor.reset();
  play(governor, 30, { script: () => 5, gpu: () => 30, tellsGpu, resolution: { scale: 0.8, canLower: true, blocked: 0 } });
  assert.equal(governor.snapshot.limit, 'gpu');
  assert.equal(load.level, 1);
}
play(governor, 30, { script: () => 5, gpu: () => 30, resolution: { scale: 0.6, canLower: false, blocked: 0 } });
assert.equal(load.level, 3);

// What the player reads on a slow machine names a cause (the first is a measured one: 6x slower processor).
const read = stats => explainFrameRate({ ready: true, targetFps: 0, callbackSamples: 60, skippedFrames: 0, ...stats }).code;
assert.equal(read({ renderedFps: 2.25, callbackFps: 2.25, callbackMs: 444, callbackP95Ms: 633, cpuMs: 190, cpuRenderFrameMs: 190, gpuMs: 2.3 }), 'work');
assert.equal(read({ renderedFps: 25, callbackFps: 25, callbackMs: 40, callbackP95Ms: 66, cpuMs: 6, cpuRenderFrameMs: 6, gpuMs: 38 }), 'gpu');
assert.equal(read({ renderedFps: 25, callbackFps: 25, callbackMs: 40, callbackP95Ms: 66, cpuMs: 6, cpuRenderFrameMs: 6 }), 'gpu', 'inferred where the browser hides it');

// OFF and MAX are absolute and act at once.
setPerformanceMode('off');
play(governor, 0.1, { script: () => 60 });
assert.deepEqual([load.level, governor.snapshot.mode], [0, 'off']);
setPerformanceMode('max');
governor.reset();
assert.equal(load.level, 3);
setPerformanceMode('auto');
governor.reset();

// GPU names as browsers really write them.
const angle = (vendor, name) => `ANGLE (${vendor}, ${name} Direct3D11 vs_5_0 ps_5_0, D3D11)`;
const desktop = { deviceMemory: 8, cores: 8, width: 1920, height: 1080 };
for (const [renderer, kind, tier] of [
  [angle('Intel', 'Intel(R) UHD Graphics 620 (0x00005917)'), 'integrated', 'minimum'],
  [angle('Intel', 'Intel(R) Iris(R) Xe Graphics (0x00009A49)'), 'entry', 'low'],
  [angle('AMD', 'AMD Radeon(TM) Vega 8 Graphics (0x000015D8)'), 'integrated', 'minimum'],
  [angle('AMD', 'AMD Radeon 780M Graphics (0x000015BF)'), 'entry', 'medium'],
  [angle('AMD', 'AMD Radeon RX 6700 XT (0x000073DF)'), 'high', 'high'],
  [angle('NVIDIA', 'NVIDIA GeForce GTX 1050 (0x00001C81)'), 'entry', 'low'],
  [angle('NVIDIA', 'NVIDIA GeForce GTX 1060 6GB (0x00001C03)'), 'mid', 'medium'],
  [angle('NVIDIA', 'NVIDIA GeForce RTX 4070 (0x00002786)'), 'high', 'high'],
  [angle('NVIDIA', 'NVIDIA GeForce GT 730 (0x00001287)'), 'integrated', 'minimum'],
  ['ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Pro, Unspecified Version)', 'high', 'high'],
  ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'software', 'minimum'],
  [angle('Microsoft', 'Microsoft Basic Render Driver (0x0000008C)'), 'software', 'minimum'],
  ['Some GPU of the future', 'unknown', 'medium'],
]) {
  assert.equal(classifyGpu(renderer).kind, kind, renderer);
  assert.equal(autoTierFor({ ...desktop, renderer }), tier, renderer);
}
const RTX = angle('NVIDIA', 'NVIDIA GeForce RTX 4070 (0x00002786)');
assert.equal(gpuName(RTX), 'NVIDIA GeForce RTX 4070');
assert.equal(autoTierFor({ ...desktop, renderer: RTX, cores: 4 }), 'medium', 'few cores carry fewer draws');
assert.equal(autoTierFor({ ...desktop, renderer: RTX, deviceMemory: 4 }), 'low');

// A match that ran badly lowers AUTO on this GPU only; matches that ran well bring it back.
const DAY = 86_400_000, match = (tier, slowShare, now) => recordMatch({ renderer: RTX, tier, seconds: 400, slowShare }, now);
assert.equal(historyCap(RTX, 0), null);
recordMatch({ renderer: RTX, tier: 'high', seconds: 20, slowShare: 1 }, 0);
assert.equal(historyCap(RTX, 0), null, 'too short to judge');
match('high', 0.8, 0);
assert.equal(historyCap(RTX, 0), 'medium');
assert.equal(historyCap('another GPU', 0), null);
assert.equal(autoTierFor({ ...desktop, renderer: RTX, cap: historyCap(RTX, 0) }), 'medium');
match('medium', 0, 0); match('medium', 0, 0);
assert.equal(historyCap(RTX, 0), 'high');
match('high', 0.8, 0);
for (let i = 0; i < 3; i++) match('medium', 0, 0);
assert.equal(historyCap(RTX, 0), 'medium', 'a tier that failed twice waits longer');
match('high', 0, 0);
assert.equal(historyCap(RTX, 0), 'high', 'unless the player shows that it runs');
match('high', 0.8, 0);
assert.equal(historyCap(RTX, 50 * DAY), null, 'old verdicts expire');

console.log('load governor: levels, back-off, floors, GPU limits, modes; GPU classes and match history passed');
