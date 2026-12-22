// Runs the SYSTEM CHECK: about 30 seconds, from the menu or in a match, one part after the other.
import { assetUrl } from '../boot/asset-url.js';
import { summarize } from '../engine/connection-diagnostics.js';
import { createBenchContext, measureGraphics, releaseBenchContext } from './gpu-bench.js';
import { measureProcessor } from './cpu-bench.js';
import { measureRefresh, readMachine } from './machine.js';
import { probe } from './link-probe.js';
import { matchRecorder } from './match-recorder.js';
import { estimateGraphics, estimateProcessor } from './verdict.js';

const PING_URL = '/api/ping';
const STREAM_URL = '/assets/audio/conquest/atmosphere/battle-bed-high.ogg'; // 1.4 MB that no server compresses
const PINGS = 46;
const PING_EVERY_MS = 250;
const STREAM_MS = 2500;
const LATE_MS = 1000;

/** `ms` only drives the progress bar. */
const PARTS = Object.freeze([
  { key: 'machine', ms: 1700, label: 'Reading your computer and display' },
  { key: 'graphics', ms: 7000, label: 'Drawing a big wave off screen' },
  { key: 'processor', ms: 4000, label: 'Running the script work of a big wave' },
  { key: 'connection', ms: 14500, label: 'Measuring the way to the game server' },
]);
const TOTAL_MS = PARTS.reduce((sum, part) => sum + part.ms, 0);

const now = () => performance.now();
const frame = (fn) => requestAnimationFrame(fn);
const pause = () => new Promise(resolve => setTimeout(resolve, 0));

function linkWorker() {
  const url = globalThis.__VB_WORKERS__?.linkProbe
    || (import.meta.url.includes('/dist/') ? '/js/diagnostics/link-worker.js' : new URL('./link-worker.js', import.meta.url));
  return new Worker(url, { type: 'module', name: 'link-probe' });
}

async function measureLink(signal) {
  const pageSamples = [], samples = [], loads = [];
  let refused = 0, downMbit = null, worker = null;
  const take = (sample) => {
    if (sample.refused) refused++;
    else samples.push(sample);
    if (sample.load) loads.push(sample.load);
  };
  const done = new Promise((resolve) => {
    try {
      worker = linkWorker();
      worker.onmessage = ({ data }) => {
        // The first two set up the connection.
        if (data.type === 'ping') { if (data.index > 1) take(data); }
        else if (data.type === 'done') { downMbit = data.downMbit; resolve(true); }
      };
      worker.onerror = (event) => { event.preventDefault?.(); resolve(false); };
      worker.postMessage({ type: 'start', pingUrl: new URL(PING_URL, location.href).href, streamUrl: new URL(assetUrl(STREAM_URL), location.href).href,
        pings: PINGS, everyMs: PING_EVERY_MS, streamMs: STREAM_MS });
    } catch { resolve(false); }
  });
  let finished = null;
  void done.then((ok) => { finished = ok; });
  // The same question from the page itself, half as often: what the game would see.
  const page = [];
  for (let i = 0; finished === null && !signal.aborted && i < PINGS * 2; i++) {
    if (i < PINGS / 2) page.push(probe(PING_URL, `p${i}`).then((sample) => { if (i && sample.ok) pageSamples.push(sample.seenMs); }));
    await Promise.race([done, new Promise(resolve => setTimeout(resolve, PING_EVERY_MS * 2))]);
  }
  worker?.terminate();
  if (signal.aborted) return null;
  if (!finished) {
    // No worker: the page's own samples are all there is.
    await Promise.allSettled(page);
    samples.length = 0;
    for (const seenMs of pageSamples) samples.push({ ok: true, wireMs: seenMs, seenMs });
  }
  const good = samples.filter(sample => sample.ok);
  const stats = summarize(good.map(sample => sample.wireMs));
  if (!stats) return refused || !samples.length ? null : { link: { medianMs: null, p95Ms: null, late: 0, lost: samples.length, sent: samples.length }, server: null };
  const middle = (key) => summarize(loads.map(load => load?.[key]))?.median ?? null;
  return {
    link: { medianMs: stats.median, p95Ms: stats.p95, late: good.filter(sample => sample.seenMs > LATE_MS).length, lost: samples.length - good.length,
      sent: samples.length, pageMs: summarize(pageSamples)?.median ?? null, downMbit },
    server: loads.length ? { busyPercent: middle('busy'), loopP95Ms: middle('late') } : null,
  };
}

/**
 * Resolves to the report verdict.js judges, or null when `signal` stopped it. A part that fails is left out;
 * the others still count. `onProgress(share, label)` runs a few times a second.
 */
export async function runSystemCheck({ signal, onProgress = () => {}, build = '' }) {
  const report = { build, at: new Date().toISOString(), machine: {}, graphics: null, processor: null, link: null, server: null, match: matchRecorder.summary() };
  let before = 0;
  const part = async (index, work) => {
    const { ms, label } = PARTS[index];
    const from = now();
    const show = () => onProgress((before + Math.min(ms, now() - from)) / TOTAL_MS, label);
    show();
    const timer = setInterval(show, 250);
    try { if (!signal.aborted) await work(); } catch (error) { console.warn('[system check]', PARTS[index].key, error?.message || error); } finally { clearInterval(timer); }
    before += ms;
  };
  let gl = null;
  await part(0, async () => {
    gl = createBenchContext();
    report.machine = await readMachine(gl);
    report.machine.refreshHz = await measureRefresh(frame, now);
  });
  await part(1, async () => {
    if (!gl) return;
    const { width, height, pixelRatio } = report.machine;
    const cost = await measureGraphics(gl, { width, height, now, pause, signal });
    if (cost) report.graphics = { ...cost, waveMs: estimateGraphics(cost, { width, height, pixelRatio }) };
  });
  releaseBenchContext(gl);
  await part(2, async () => {
    const { workMs } = await measureProcessor({ now, pause, signal });
    report.processor = { workMs, waveMs: estimateProcessor(workMs) };
  });
  await part(3, async () => { Object.assign(report, await measureLink(signal)); });
  onProgress(1, 'Done');
  return signal.aborted ? null : report;
}

/** Folds the existing 60 s connection check of a match into the report: its line and server numbers are the best there are. */
export function addRecording(report, recording, match) {
  const m = recording?.metrics;
  if (!match && !m) return report;
  const linkMs = m?.serverRtt?.median ?? match?.linkMs ?? null;
  return { ...report,
    server: m?.serverTickP95 || m?.serverEventLoopP95 ? { ...report.server, tickP95Ms: m.serverTickP95?.median ?? null, loopP95Ms: m.serverEventLoopP95?.median ?? null } : report.server,
    match: match ? { ...match, recorded: true, linkMs, pingMs: Math.max(match.pingMs ?? 0, m?.browserRtt?.median ?? 0) || null } : report.match };
}
