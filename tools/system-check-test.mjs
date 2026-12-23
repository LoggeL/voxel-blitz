// The SYSTEM CHECK's judgement on fixed samples: each kind of trouble gets its own verdict and usable steps,
// and the chat report stays short, readable and free of anything personal.
import assert from 'node:assert/strict';
import { LIMITS, REFERENCE, REPORT_MAX, WAVE, estimateGraphics, estimateProcessor, formatReport, judge } from '../public/js/diagnostics/verdict.js';
import { cleanGpuName, isIntegratedGpu, isSoftwareRenderer } from '../public/js/diagnostics/machine.js';
import { MatchRecorder } from '../public/js/diagnostics/match-recorder.js';

const view = { width: 1920, height: 1080, pixelRatio: 1 };
const gpu = (factor) => {
  const cost = { fillMs: REFERENCE.fillMs * factor, triMs: REFERENCE.triMs * factor, drawMs: REFERENCE.drawMs * factor };
  return { ...cost, method: 'timer', waveMs: estimateGraphics(cost, view) };
};
const cpu = (factor) => ({ workMs: REFERENCE.workMs * factor, waveMs: estimateProcessor(REFERENCE.workMs * factor) });
const line = (medianMs, extra = {}) => ({ medianMs, p95Ms: medianMs + 9, late: 0, lost: 0, sent: 44, pageMs: medianMs + 2, downMbit: 48, ...extra });
const sample = (extra = {}) => ({ build: '0.4.0 · abc1234', graphics: gpu(1.1), processor: cpu(0.6), link: line(31), server: { busyPercent: 14, loopP95Ms: 6 }, match: null, ...extra,
  machine: { gpu: 'NVIDIA GeForce RTX 3060', software: false, webgl2: true, cores: 12, memoryGb: 8, ...view, pixels: 2073600, refreshHz: 60, browser: 'Chrome 143', os: 'Windows',
    preference: 'auto', tier: 'high', dynamicResolution: true, fpsCap: 0, battery: null, ...extra.machine } });
const match = (fps, extra = {}) => ({ fps, p50: 1000 / fps, p95: 1500 / fps, p99: 2000 / fps, scriptMs: 5, pingMs: 34, capFps: 0, loadLevel: 0, ...extra });
/** Judges a sample and holds every report to the same rules. */
const check = (report) => {
  const verdict = judge(report);
  assert.ok(verdict.steps.length <= 3, 'at most three steps');
  const text = formatReport(report, verdict);
  assert.ok(text.length < REPORT_MAX, `report has ${text.length} characters`);
  const lines = text.split('\n');
  const last = JSON.parse(lines.pop());
  assert.doesNotMatch(lines.join('\n'), /undefined|NaN|null|Infinity|\[object/, text);
  assert.equal(last.lim, verdict.limit, 'the last line is machine-readable');
  assert.ok(text.includes(verdict.title));
  return { ...verdict, report: text, actions: verdict.steps.map(step => step.action && `${step.action.id}=${step.action.value}`).filter(Boolean) };
};

// The reference machine reproduces the bench numbers the estimate is built on.
for (const [tier, wave] of Object.entries(WAVE)) {
  const scale = { ...view, pixelRatio: wave.scale };
  if (wave.scale === 1) assert.ok(Math.abs(estimateGraphics(REFERENCE, scale)[tier] - wave.gpuMs) < 0.01, tier);
}

const fine = check(sample());
assert.equal(fine.limit, 'none');
assert.deepEqual(fine.actions, []);

const weakGpu = check(sample({ graphics: gpu(3) }));
assert.equal(weakGpu.limit, 'graphics');
assert.equal(weakGpu.actions[0], 'tier=low', 'the first step is a level that fits');
assert.equal(check(sample({ graphics: gpu(1.6) })).actions[0], 'tier=medium', 'no further down than needed');
const hopelessGpu = check(sample({ graphics: gpu(14), machine: { tier: 'low', preference: 'low', gpu: 'Intel UHD Graphics 620', integratedGpu: true, dynamicResolution: false } }));
assert.equal(hopelessGpu.limit, 'graphics');
assert.ok(!hopelessGpu.actions.some(id => id.startsWith('tier')), 'no level below LOW');
assert.equal(hopelessGpu.actions[0], 'dynamicResolution=true');

const weakCpu = check(sample({ processor: cpu(2) }));
assert.equal(weakCpu.limit, 'processor');
assert.ok(weakCpu.actions[0].startsWith('tier=') && weakCpu.actions.includes('fps=30'));
assert.ok(!check(sample({ processor: cpu(6) })).actions.includes('fps=30'), 'no cap that frames never reach');

for (const link of [line(240), line(60, { p95Ms: 420 }), line(40, { late: 4, lost: 3 }), line(40, { downMbit: 0.8 }), line(null, { p95Ms: null, lost: 44, pageMs: null, downMbit: null })]) {
  assert.equal(check(sample({ link })).limit, 'connection', JSON.stringify(link));
}
const busy = check(sample({ server: { busyPercent: 97, loopP95Ms: 41 } }));
assert.equal(busy.limit, 'server');
assert.deepEqual(busy.actions, [], 'nothing on the player\'s side fixes a busy server');

const software = check(sample({ graphics: gpu(60), processor: cpu(4), machine: { gpu: 'SwiftShader Device', software: true } }));
assert.equal(software.limit, 'software');
assert.match(software.steps[0].text, /acceleration/);
assert.equal(check(sample({ machine: { refreshHz: 30, battery: { charging: false, level: 0.4 } } })).limit, 'power');

// The screenshot that started this: 10 FPS and PING 5000 MS, on a line that answers in 30 ms.
for (const split of [{ linkMs: 30, queueMs: 4970 }, {}]) {
  const friend = check(sample({ processor: cpu(4), link: line(30, { pageMs: 180 }), match: match(22, { pingMs: 5000, scriptMs: 60, ...split, worst: { fps: 10, scriptMs: 71 } }) }));
  assert.equal(friend.limit, 'processor', 'the computer, not the connection');
  assert.match(friend.text, /10 FPS/);
  assert.match(friend.text, /line answers in 30 ms/);
  assert.match(friend.report, /Connection \(ok\)/);
}
assert.equal(check(sample({ graphics: gpu(1.5), processor: cpu(1.4), match: match(60) })).limit, 'processor', 'after a smooth match the worse estimate leads');
assert.doesNotMatch(check(sample({ match: match(59, { pingMs: 795 }) })).report, /waiting/, 'a smooth match does not blame the computer for its ping');
// Slow frames with little script are the graphics card's, whatever the estimate said.
assert.equal(check(sample({ graphics: gpu(3), match: match(14, { scriptMs: 9 }) })).limit, 'graphics');
assert.equal(check(sample({ match: match(60) })).limit, 'none');
assert.equal(check(sample({ match: match(30, { capFps: 30 }) })).limit, 'none', 'a chosen cap is not a stall');
// With the load governor's own word (GPU timer) the script share no longer decides; its MAX mode is offered once.
const governed = check(sample({ processor: cpu(3), machine: { performanceMode: 'auto', hasMinimum: true, tier: 'low' }, match: match(20, { scriptMs: 9, worst: { fps: 12, scriptMs: 14, loadLevel: 1, limit: 'processor' } }) }));
assert.equal(governed.limit, 'processor');
assert.deepEqual(governed.actions.slice(0, 2), ['tier=minimum', 'performance=max']);
// Busy is not weak: repeats that swing, a card far below its name, or a match far below what the check just measured.
const busyPc = check(sample({ processor: { ...cpu(2), swing: 2.6 }, graphics: { ...gpu(1.1), swing: 1.6 } }));
assert.equal(busyPc.limit, 'busy');
assert.deepEqual(busyPc.actions, [], 'no setting is at fault');
assert.equal(check(sample({ processor: { ...cpu(2), swing: 1.3 }, graphics: { ...gpu(1.1), swing: 1.6 } })).limit, 'processor', 'slow every time is weak');
assert.equal(check(sample({ graphics: { ...gpu(1.1), swing: 3.1 } })).sign, 'swing', 'a shared card shows even when its middle run is quick');
assert.equal(check(sample({ graphics: { ...gpu(1.1), swing: 3.1 }, link: line(240) })).limit, 'connection');
const busyCard = sample({ graphics: gpu(6), machine: { gpu: 'Apple M5 Pro', os: 'macOS', gpuPower: 1 } });
assert.equal(check(busyCard).sign, 'card');
assert.equal(check({ ...busyCard, machine: { ...busyCard.machine, gpuPower: 0.2 } }).limit, 'graphics', 'a small card is simply slow');
const slowNight = check(sample({ processor: cpu(1), link: line(20), match: match(9, { pingMs: 21, scriptMs: 30, worst: { fps: 5, scriptMs: 60 } }) }));
assert.deepEqual([slowNight.limit, slowNight.sign], ['busy', 'match']);
assert.equal(check(sample({ processor: { ...cpu(0.6), swing: 3 }, match: match(60) })).limit, 'none', 'nobody asks why a smooth game is smooth');
// A recording without a check before it: no estimates, the match alone decides.
const recorded = check(sample({ graphics: null, processor: null, link: null, match: match(10, { scriptMs: 76, recorded: true }) }));
assert.deepEqual([recorded.limit, recorded.actions[0]], ['processor', 'tier=low']);
assert.equal(check({ machine: {} }).limit, 'unknown');

assert.equal(cleanGpuName('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'NVIDIA GeForce RTX 3060');
assert.equal(cleanGpuName('ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Pro, Unspecified Version)'), 'Apple M5 Pro');
assert.equal(cleanGpuName('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)'), 'SwiftShader');
assert.ok(isIntegratedGpu('ANGLE (Intel, Intel(R) UHD Graphics 620 (0x5917) Direct3D11 vs_5_0 ps_5_0, D3D11)') && isIntegratedGpu('AMD Radeon(TM) Graphics'));
assert.ok(!isIntegratedGpu('NVIDIA GeForce RTX 3060') && !isIntegratedGpu('AMD Radeon RX 6600'));
for (const name of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'Microsoft Basic Render Driver', 'llvmpipe (LLVM 15.0.7, 256 bits)']) assert.ok(isSoftwareRenderer(name), name);

// The recorder keeps the slowest ten seconds and forgets pauses and the first seconds after joining.
{
  const recorder = new MatchRecorder();
  let at = 1000;
  const play = (seconds, fps, stats) => { for (let i = 0; i < seconds * fps; i++) recorder.frame(at += 1000 / fps, 500 / fps, stats); };
  play(4, 5, { pingMs: 900 });
  assert.equal(recorder.summary(), null, 'loading hitches do not count');
  play(30, 60, { pingMs: 30 });
  play(12, 10, { pingMs: 4000, linkMs: 30, queueMs: 3970, snapshotHz: 58 });
  at += 60_000;
  play(20, 60, { pingMs: 30 });
  const summary = recorder.summary();
  assert.ok(summary.worst.fps < 14 && summary.fps > 40, JSON.stringify(summary));
  assert.ok(summary.pingMs > 3000 && summary.queueMs > 3000, 'the ping of the bad moment survives');
  assert.ok(summary.p99 > 90);
}
assert.ok(LIMITS.graphics.good < LIMITS.frame.good);
console.log('system check test: ok');
