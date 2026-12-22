#!/usr/bin/env node
// Contact sheet of one Iron Choir unit model (front, three-quarter, side, back, 1.8 m human reference).
//
//   node tools/invasion/capture-unit.mjs <id> --out <file.png> [--state move|attack|windup|idle|special]
//     [--zones] [--t <seconds>] [--aim <yawDeg>,<pitchDeg>] [--lost <zoneId,zoneId>] [--flags <bits of the unit row>] [--size <W>x<H>]
// More shots after a lone + share one browser and one turn at the lock.
//
// Film strip, to judge motion: the unit runs through a state sequence at 60 Hz with its motion layer (weight, planted
// feet, hits) on a grid that stands still, and N evenly spaced frames are drawn side by side.
//   node tools/invasion/capture-unit.mjs <id> --out <file.png> --strip <N>
//     [--seq idle:0.4,move:1.2,move@1.5:0.6,windup:0.5,attack:0.7]   state[@metres per second]:seconds (default --state)
//     [--from <seconds>] [--span <seconds>]   part of the sequence that is drawn (default: all of it)
//     [--view side|front|back|quarter|rear] [--turn <deg/s>] [--strafe <deg off its facing>] [--seed <0..1>]
//     [--hit <seconds>@<deg>,...]             hits, by the heading they push toward (0 = the way the unit faces)
//     [--impact <deg>,<bullet|blast|fire|crush>,<over>]   what killed it, for a sequence that ends in dying
//
// Also accepts --state special2|stagger|jump|climb|dying. Headless GPU Chromium, muted, one capture at a
// time machine-wide: every tools/invasion/capture-*.mjs goes through acquireCaptureLock / withCapturePage.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { staticHandler } from '../../server/static.js';
import { launchCdpSession } from '../lib/cdp-session.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
/** INVASION_CAPTURE_LOCK: one lock file shared by several worktrees. */
export const CAPTURE_LOCK_PATH = process.env.INVASION_CAPTURE_LOCK || path.join(ROOT, '.artifacts', 'invasion-capture.lock');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
}

function lockOwner(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).pid ?? null; } catch (error) { return error.code === 'ENOENT' ? undefined : null; }
}

/** Remove `file` if its owner process is gone. A short-lived second lock keeps two waiters from racing. */
function reapStale(file) {
  const guard = `${file}.reap`;
  try {
    fs.closeSync(fs.openSync(guard, 'wx'));
  } catch {
    try { if (Date.now() - fs.statSync(guard).mtimeMs > 30_000) fs.unlinkSync(guard); } catch {}
    return;
  }
  try {
    const owner = lockOwner(file);
    if (owner !== undefined && !pidAlive(owner)) fs.unlinkSync(file);
  } catch {} finally {
    try { fs.unlinkSync(guard); } catch {}
  }
}

/**
 * Take the machine-wide capture lock (waits up to `timeoutMs`, reaps locks of dead processes).
 * Resolves to an idempotent release function; the lock is also dropped when the process exits.
 */
export async function acquireCaptureLock({ timeoutMs = 15 * 60_000, file = CAPTURE_LOCK_PATH, log = message => console.error(message) } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  const started = Date.now();
  let announced = false;
  for (;;) {
    fs.writeFileSync(temp, JSON.stringify({ pid: process.pid, at: new Date().toISOString(), argv: process.argv.slice(1) }));
    try {
      // link() is atomic and fails when the lock exists, so the file never appears half written.
      fs.linkSync(temp, file);
      fs.unlinkSync(temp);
      break;
    } catch (error) {
      fs.unlinkSync(temp);
      if (error.code !== 'EEXIST') throw error;
    }
    const owner = lockOwner(file);
    if (owner !== undefined && !pidAlive(owner)) { reapStale(file); await sleep(100); continue; }
    if (Date.now() - started > timeoutMs) throw new Error(`capture lock ${file} still held by pid ${owner} after ${Math.round(timeoutMs / 1000)} s`);
    if (!announced) { announced = true; log(`waiting for the capture lock (pid ${owner})...`); }
    await sleep(400 + Math.random() * 400);
  }
  let held = true;
  const release = () => {
    if (!held) return;
    held = false;
    process.off('exit', release);
    try { if (lockOwner(file) === process.pid) fs.unlinkSync(file); } catch {}
  };
  process.on('exit', release);
  return release;
}

/** Static server for public/ and shared/ on a random loopback port. */
export async function startCaptureServer() {
  const server = http.createServer(async (request, response) => {
    try {
      if (await staticHandler(request, response)) return;
      response.writeHead(404);
      response.end('not found');
    } catch (error) {
      if (!response.headersSent) response.writeHead(500);
      response.end(String(error?.message || error));
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); }),
  };
}

/**
 * Run `fn(page, base)` with a muted headless GPU page at `pathAndQuery` (relative to public/), holding the
 * capture lock. Server, browser and lock are always released, also on SIGINT / SIGTERM.
 */
export async function withCapturePage(pathAndQuery, { width = 1280, height = 720 } = {}, fn) {
  const release = await acquireCaptureLock();
  let server = null, session = null;
  const abort = () => {
    void Promise.resolve(session?.close()).finally(() => { release(); process.exit(130); });
  };
  process.once('SIGINT', abort);
  process.once('SIGTERM', abort);
  try {
    server = await startCaptureServer();
    session = await launchCdpSession(`${server.base}/${pathAndQuery}`, {
      width, height, headless: true, softwareRendering: false, extraArgs: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
    });
    await session.page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    return await fn(session.page, server.base);
  } finally {
    process.off('SIGINT', abort);
    process.off('SIGTERM', abort);
    await session?.close().catch(() => {});
    await server?.close();
    release();
  }
}

/** Wait until the page sets window.__captureReady; throws with window.__captureError if it sets that. */
export async function waitForCapture(page, timeoutMs = 25_000) {
  await page.waitFor('window.__captureReady === true || !!window.__captureError', { timeoutMs, label: 'capture page' });
  const error = await page.evaluate('window.__captureError || null');
  if (error) throw new Error(`capture page failed: ${error}`);
}

const STRIP_ARGS = new Set(['--strip', '--seq', '--from', '--span', '--view', '--turn', '--strafe', '--seed', '--hit', '--impact']);

function parseArgs(argv) {
  const options = { id: null, out: null, query: new URLSearchParams(), width: 1600, height: 1100 };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[++i];
    };
    if (arg === '--out') options.out = value();
    else if (arg === '--state') options.query.set('state', value());
    else if (arg === '--t') options.query.set('t', value());
    else if (arg === '--aim') options.query.set('aim', value());
    else if (arg === '--flags') options.query.set('flags', value());
    else if (arg === '--lost') options.query.set('lost', value());
    else if (STRIP_ARGS.has(arg)) options.query.set(arg.slice(2), value());
    else if (arg === '--zones') options.query.set('zones', '1');
    else if (arg === '--elite') options.query.set('elite', '1');
    // Film strip of a death instead: --death "cause=bullet&over=0.3&zone=head&dir=180" (public/js/capture/invasion-death-capture.js).
    else if (arg === '--death') { options.query.set('death', '1'); for (const [key, set] of new URLSearchParams(value())) options.query.set(key, set); }
    else if (arg === '--size') [options.width, options.height] = value().split('x').map(Number);
    else if (!arg.startsWith('--') && !options.id) options.id = arg;
    else throw new Error(`unknown argument ${arg}`);
  }
  if (!options.id || !options.out) throw new Error('usage: node tools/invasion/capture-unit.mjs <id> --out <file.png> [+ <id> --out <file.png> ...] [--state move|attack|windup|idle|special] [--zones] [--t <seconds>]');
  options.query.set('id', options.id);
  options.query.set('width', String(options.width));
  options.query.set('height', String(options.height));
  return options;
}

/** Several shots separated by a lone `+` share one page and one turn at the lock. */
function splitShots(argv) {
  const shots = [[]];
  for (const arg of argv) if (arg === '+') shots.push([]); else shots.at(-1).push(arg);
  return shots.map(parseArgs);
}

async function main() {
  const shots = splitShots(process.argv.slice(2)), first = shots[0];
  const url = shot => `invasion-capture.html?${shot.query}`;
  await withCapturePage(url(first), first, async (page, base) => {
    for (const shot of shots) {
      const started = Date.now(), { width, height } = shot, out = path.resolve(shot.out);
      if (shot !== first) {
        await page.evaluate('window.__captureReady = window.__captureError = null');
        await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
        await page.send('Page.navigate', { url: `${base}/${url(shot)}` });
      }
      await waitForCapture(page);
      const image = await page.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 } });
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, Buffer.from(image.data, 'base64'));
      console.log(`${out} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error.message || error);
    process.exit(1);
  });
}
