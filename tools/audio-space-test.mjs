import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { AudioEngine } from '../public/js/audio/engine.js';
import { launchCdpSession } from './lib/cdp-session.mjs';
import { startServer, stopServer, waitForHttp } from './lib/server-process.mjs';

// A stopped audio clock must not retain old sounds through a resume or map change.
const suspended = new AudioEngine();
suspended._ctx = { currentTime: 0, state: 'suspended' };
const heard = [];
suspended._queueCue('fire', () => heard.push('stale'));
suspended._queuedCues[0].queuedAt -= 1000;
suspended._ctx.state = 'running';
suspended._flushQueuedCues();
assert.deepEqual(heard, []);
suspended._ctx.state = 'suspended';
suspended._queueCue('impact', () => heard.push('old world'));
suspended.setWorld({ getBlock: () => 0 });
suspended._queueCue('footstep', () => heard.push('old step'));
suspended._queueCue('footstep', () => heard.push('new step'));
suspended._ctx.state = 'running';
suspended._flushQueuedCues();
assert.deepEqual(heard, ['new step']);

// Real stereo PCM with native listener transforms, HRTF, room sends and master.
async function measure() {
  const { AudioEngine, buildMasterGraph } = await import('/js/audio/engine.js');
  const { VoicePool } = await import('/js/audio/voices.js');
  const { STONE, MC_WATER } = await import('/shared/world/blocks.js');
  const rate = 48000;
  const listener = [0.5, 2.5, 0.5];
  const right = [5, 0, 0];
  const front = [0, 0, -5];
  function rig() {
    const ctx = new OfflineAudioContext(2, rate * 1.4, rate);
    const engine = new AudioEngine();
    const master = buildMasterGraph(ctx, 0.8);
    engine._ctx = ctx;
    engine._bus = master.bus;
    return { ctx, engine, master, pool: new VoicePool(engine) };
  }
  async function render(offset, space = 'air', quaternion) {
    const { ctx, engine, pool } = rig();
    engine.setWorld({ getBlock(x, y, z) {
      if (space === 'room' && (Math.abs(x) === 7 || Math.abs(z) === 9 || y === 0 || y === 5)) return STONE;
      if (space === 'tunnel' && (Math.abs(x) === 3 || y === 0 || y === 5)) return STONE;
      if (space === 'water' && y < 3) return MC_WATER;
      return 0;
    } });
    engine.setListener({ pos: listener, fwd: [0, 0, -1], quaternion });
    const pos = offset.map((v, i) => listener[i] + v);
    const out = pool.acquire({ pos }, 1.4);
    const src = ctx.createBufferSource();
    src.buffer = ctx.createBuffer(1, rate / 10, rate);
    const data = src.buffer.getChannelData(0);
    let seed = 51;
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 2147483648 - 1) * 0.07 * Math.min(1, i / 50, (data.length - i) / 50);
    }
    src.connect(out);
    src.start(0.1);
    const rendered = await ctx.startRendering();
    const l = rendered.getChannelData(0), r = rendered.getChannelData(1);
    function band(start, end) {
      let left = 0, right = 0, diff = 0;
      for (let i = Math.floor(start * rate); i < Math.floor(end * rate); i++) {
        left += l[i] ** 2;
        right += r[i] ** 2;
        diff += (l[i] - l[i - 1]) ** 2 + (r[i] - r[i - 1]) ** 2;
      }
      return { dbRight: 10 * Math.log10(right / left), energy: left + right, brightness: diff / (left + right) };
    }
    const result = { direct: band(0.1, 0.215), late: band(0.25, 0.55), tail: band(0.62, 1.3) };
    pool.disposeAll();
    engine.setWorld(null);
    return result;
  }

  async function movingSource() {
    const { ctx, engine, pool } = rig();
    engine.setWorld({ getBlock: (_x, y) => y < 2 ? MC_WATER : 0 });
    engine.setListener({ pos: listener, fwd: [0, 0, -1] });
    const out = pool.acquire({ pos: right }, 1.4);
    const entry = pool._byOutput.get(out);
    const tone = ctx.createOscillator();
    tone.connect(out);
    tone.start();
    const probes = {};
    const at = (time, callback) => ctx.suspend(time).then(() => {
      try { callback(); } finally { void ctx.resume(); }
    });
    const checkpoints = [
      at(0.016, () => pool.refresh(out, { pos: [-5, 0, 0] }, 1.4)),
      at(0.06, () => {
        probes.x = entry.panner.positionX.value;
        probes.traces = engine.acousticsDiagnostics().model.samples;
        engine.setListener({ pos: [0.5, 1.5, 0.5] });
      }),
      at(0.25, () => {
        probes.submerged = entry.environment.filter.frequency.value;
        engine.setListener({ pos: listener });
      }),
      at(0.5, () => { probes.restored = entry.environment.filter.frequency.value; }),
    ];
    await Promise.all([ctx.startRendering(), ...checkpoints]);
    pool.disposeAll();
    engine.setWorld(null);
    return probes;
  }

  const { ctx, master, engine, pool } = rig();
  engine.setListener({ pos: listener, fwd: [0, 1, 0] });
  engine.setListener({ pos: [1, 2, 3] });
  const vertical = engine.acousticsDiagnostics();
  const report = pool.acquireFire('rifle', { pos: right }, 1);
  for (let i = 0; i < 50; i++) pool.acquire({ pos: front }, 0.2);
  const survived = pool._byOutput.has(report);
  pool.disposeAll();
  const anchors = Array.from({ length: 24 }, () => pool.acquire({ pos: right, priority: 3 }, 1));
  const rejected = pool.acquireFire('lmg', { pos: front }, 0.3);
  const admission = !pool._byOutput.has(rejected) && !pool._lmgActive.length &&
    anchors.every(out => pool._byOutput.has(out));
  pool.disposeAll();
  const steps = Array.from({ length: 18 }, () => pool.acquire({ pos: front }, 0.3));
  for (let i = 0; i < 10; i++) pool.acquireFire('lmg', { pos: right }, 0.3);
  const singleEviction = steps.every(out => pool._byOutput.has(out)) && pool._lmgActive.length === 6;
  pool.disposeAll();

  // Sweep the post-compressor input across both knees, including overload.
  const test = ctx.createBufferSource();
  test.buffer = ctx.createBuffer(1, rate, rate);
  const sweep = test.buffer.getChannelData(0);
  for (let i = 0; i < rate; i++) sweep[i] = -2 + 4 * i / rate;
  test.connect(master.headroom);
  test.start();
  const processed = (await ctx.startRendering()).getChannelData(0);
  let error = 0, peak = 0, monotonic = true;
  for (let i = 0; i < rate; i++) {
    const expected = -2 + 4 * i / rate;
    if (Math.abs(expected) <= 0.82) error = Math.max(error, Math.abs(expected - processed[i]));
    peak = Math.max(peak, Math.abs(processed[i]));
    if (i && processed[i] < processed[i - 1]) monotonic = false;
  }
  return {
    vertical, survived, admission, singleEviction, error, peak, monotonic, moving: await movingSource(),
    right: await render(right), left: await render([-5, 0, 0]),
    reversed: await render(right, 'air', { x: 0, y: 1, z: 0, w: 0 }),
    rolled: await render([0, 5, 0], 'air', { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }),
    near: await render(front), far: await render([0, 0, -100]), wet: await render(front, 'water'),
    room: await render(front, 'room'), roomSide: await render(right, 'room'),
    tunnel: await render(front, 'tunnel'),
  };
}

const server = startServer({ cwd: fileURLToPath(new URL('..', import.meta.url)), entry: 'tools/capture-server.mjs',
  failureContext: 'stereo audio test' });
let browser;
try {
  const port = await server.port;
  await waitForHttp(port, { path: '/audio-preview.html' });
  browser = await launchCdpSession(`http://127.0.0.1:${port}/audio-preview.html`);
  const result = await browser.page.evaluate(`(${measure.toString()})()`);
  const { vertical, right, left, reversed, rolled, near, far, wet, room, roomSide, tunnel } = result;
  assert.deepEqual(vertical.forward, [0, 1, 0]);
  assert.deepEqual(vertical.up, [0, 0, 1], 'vertical look keeps an orthogonal up axis on position refresh');
  assert.ok(right.direct.dbRight > 5 && left.direct.dbRight < -5, 'opposite sides favor opposite ears');
  assert.ok(reversed.direct.dbRight < -5 && rolled.direct.dbRight > 5, 'camera yaw and roll turn the ears');
  assert.ok(far.direct.energy < near.direct.energy / 100, 'distance attenuates the direct signal');
  assert.ok(far.direct.brightness < near.direct.brightness * 0.4, 'air softens a distant source');
  assert.ok(wet.direct.brightness < near.direct.brightness * 0.1, 'submersion muffles the world');
  assert.ok(result.moving.x < 0 && result.moving.traces === 1,
    'a fast source crosses ears between voxel traces without spending more of the ray budget');
  assert.ok(result.moving.submerged < 1400 && result.moving.restored > 18000,
    'entering and leaving water updates an existing voice');
  assert.ok(roomSide.direct.dbRight > 5 && Math.abs(roomSide.late.dbRight) < 2,
    'late reflections spread into both ears without centering the direct sound');
  assert.ok(tunnel.tail.energy > room.tail.energy * 3 && room.tail.energy > 0, 'long tunnels ring out after rooms');
  assert.ok(result.survived && result.admission, 'debris cannot steal a report or a rejected report a fire slot');
  assert.ok(result.singleEviction, 'replacing a rapid-fire report preserves unrelated steps at the positional cap');
  assert.ok(result.error < 1e-6 && result.monotonic, 'post-compressor processing is linear at normal levels and monotonic');
  assert.ok(result.peak > 0.93 && result.peak < 0.951, 'soft overload protection leaves output headroom');
  assert.deepEqual(browser.page.errors, []);
  console.log('Audio space: stereo orientation, atmosphere, reflections, priority, resume and peak protection passed.');
} finally {
  await browser?.close();
  await stopServer(server);
}
