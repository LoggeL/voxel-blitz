// How the game feels on good and bad lines, on a simulated clock (lib/line-simulator.mjs).
//
//   node tools/network-line-bench.mjs [--base <older checkout>] [--seconds 60] [--fps 59.94] [--seed 1] [--one-line]
//
// With --base, the older checkout plays the same lines first. Per line, in ms (p50/p95/p99):
//   ping    what the HUD shows (p50/p95/worst)
//   lag     how old the world on the screen is, the time for smooth movement included
//   act     from pressing a key to the tick that uses it
//   react   from pressing a key to having its effect
//   dry     frames for which no newer snapshot had come (others are extrapolated, then stand still)
//   stalled seconds per minute in which the newest snapshot was over 100 ms older than the line explains
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { LINES, STEP_MS, play, sampleRoom } from './lib/line-simulator.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const seconds = Number(opt('seconds', 60)), fps = Number(opt('fps', 59.94)), base = opt('base', null);
const here = fileURLToPath(new URL('..', import.meta.url));

async function codeOf(root) {
  const load = file => import(pathToFileURL(path.join(path.resolve(root), file)));
  return { NetClient: (await load('public/js/engine/netclient.js')).NetClient, snapshot: await load('server/protocol/snapshot.js'),
    backlog: await load('server/protocol/tick-backlog.js'), lines: await load('server/protocol/tick-lines.js').catch(() => null) };
}

// setInterval(16.667) as measured on the production host, and the beat of server/sim/ticker.js there.
const wobble = n => Math.sin(n * 12.9898) * 0.15;
const versions = [];
if (base) versions.push(['before', { code: await codeOf(base), beat: n => n * 16.232 + wobble(n) }]);
versions.push([base ? 'now' : 'this', { code: await codeOf(here), beat: n => n * STEP_MS + wobble(n), urgent: true, twoLines: !args.includes('--one-line') }]);

for (const [name, line] of Object.entries(LINES)) {
  for (const [label, version] of versions) {
    const { report: r } = await play({ ...version, line, seconds, seed: Number(opt('seed', 1)), frameMs: 1000 / fps, room: s => sampleRoom(s, 11, 16) });
    console.log(`${name.padEnd(7)}${label.padEnd(7)} ping ${r.ping.join('/').padEnd(11)} lag ${r.lag.join('/').padEnd(12)} act ${r.act.join('/').padEnd(12)} react ${r.react.join('/').padEnd(12)}`
      + ` buffer ${r.buffer.join('/').padEnd(8)} dry ${String(r.dry).padEnd(5)}% stalled ${String(r.stalled).padEnd(5)} s/min  ${r.downKBs} KB/s down ${r.upKBs} up, ${r.sockets} sockets`);
  }
}
process.exit(0);
