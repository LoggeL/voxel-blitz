#!/usr/bin/env node
/**
 * Invasion balance simulation: the real server rules on the real map, headless and faster than real time.
 *
 * Bots stand in for the humans, so the numbers are for comparing (wave against wave, before against after),
 * not for predicting how a good player does. Every wave runs in its own process with the supply a team has
 * by then; a standard base (walls, MG and AT turrets) is bought from it, as a team would between waves.
 *
 *   node tools/invasion/balance-sim.mjs [options]
 *     --waves 1-12 | 3,6,9   waves to run (default 1-12)
 *     --humans <n>           stand-ins for humans (default 1)
 *     --allies <n>           allied bots (default 4)
 *     --difficulty <id>      recruit | veteran | nightmare (default veteran)
 *     --seeds <n>            matches per wave (default 2)
 *     --line <n>             front line the wave starts on (default: 1 for waves 1-4, 2 for 5-8, 3 after)
 *     --no-base              nothing is built
 *     --jobs <n>             processes at once (default 4)
 *     --cap <s>              simulated seconds per wave (default 300)
 *     --wall <s>             real seconds per match before it is cut (default 60)
 *     --json <file>          raw rows
 */
import fs from 'node:fs';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };

/** Supply in hand at the start of wave w, had the base of the earlier waves been kept: income is spent as it comes. */
export function purseAt(wave, humans, rules, waveBonus) {
  let purse = rules.startSupply + (humans - 1) * rules.startSupplyPerHuman;
  for (let w = 1; w < wave; w++) purse += waveBonus(w, { held: true }) + 350 + 90 * w;
  return purse;
}

async function runWave({ wave, humans, allies, difficulty, line, seed, base, cap, wall }) {
  const [{ GameEngine }, { TICK_MS }, { attachBots }, { createMapState, getMapMeta }, rulesMod, wire] = await Promise.all([
    import('../../server/game.js'), import('../../server/protocol/admission.js'), import('../../server/bots.js'),
    import('../../shared/worlddata.js'), import('../../shared/invasion/rules.js'), import('../../shared/invasion/wire.js')]);
  const { INVASION_RULES, waveBonus } = rulesMod;
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta: getMapMeta('longwatch'),
    world: createMapState('longwatch'), broadcast() {} });
  const policy = game.mode.policy;
  policy.matchSeed = seed;
  policy.setDifficulty(difficulty);
  policy.humanCount = () => humans;
  policy.allyCount = () => allies;
  const bots = attachBots(game, humans + allies);
  for (const br of bots.brains) br.difficulty = Number(br.id.slice(4)) < humans ? 'hard' : 'easy';
  for (let i = 0; i < 30; i++) game.step(TICK_MS);

  const front = Math.min(line, policy.lines.lines.length);
  if (front > 1) policy.lines.setFront(front);
  const post = policy.lines.frontLine().def.post;
  const built = {};
  if (base) {
    policy.economy.set(purseAt(wave, humans, INVASION_RULES, waveBonus));
    const place = (kind, x, z) => {
      for (const dx of [0, -2, 2, -4, 4]) {
        const y = policy.units.api.groundY(x + dx, z);
        if (y > 0 && policy.structures.place(kind, { x: Math.floor(x + dx), y, z: Math.floor(z) }, 0).ok) { built[kind] = (built[kind] ?? 0) + 1; return; }
      }
    };
    const plan = [];
    for (const k of [0, 1, -1, 2, -2]) { plan.push(['wall', 24, k * 9], ['mgturret', 17, k * 9 + 4]); if (k % 2 === 0) plan.push(['atturret', 14, k * 7 - 3]); }
    for (const k of [3, -3, 4, -4, 5, -5, 6, -6]) plan.push(['wall', 24, k * 9], ['mgturret', 16, k * 8]);
    for (const [kind, dx, dz] of plan) place(kind, post.x + dx, post.z + dz);
  }

  const kills = {}, deathsBy = {}, weapons = {};
  let deaths = 0, killed = 0, linesLost = 0, peak = 0, alive = 0, ticks = 0, captureMax = 0, worst = 0;
  const times = [];
  const dead = policy.onUnitDead;
  policy.onUnitDead = (u, info) => {
    if (!info?.silent) { killed++; kills[u.type] = (kills[u.type] ?? 0) + 1; const w = info?.weapon || '-'; weapons[w] = (weapons[w] ?? 0) + 1; }
    return dead.call(policy, u, info);
  };
  const lost = policy.onLineLost;
  policy.onLineLost = (...a) => { linesLost++; return lost.apply(policy, a); };
  const died = policy.onPlayerDeath;
  policy.onPlayerDeath = (victim, killer, context) => {
    if (!victim?.unitBody) { deaths++; const by = killer?.unitBody ? killer.unit?.type ?? 'unit' : 'other'; deathsBy[by] = (deathsBy[by] ?? 0) + 1; }
    return died.call(policy, victim, killer, context);
  };
  policy.waves.jump(wave, game.now);
  const total = policy.waves.total, from = game.now, started = performance.now();
  let end = 'cap';
  while (game.now - from < cap * 1000) {
    const t0 = performance.now();
    game.step(TICK_MS);
    const ms = performance.now() - t0;
    times.push(ms);
    if (ms > worst) worst = ms;
    ticks++;
    const n = policy.units.mobileCount;
    alive += n; if (n > peak) peak = n;
    captureMax = Math.max(captureMax, policy.lines.frontLine()?.capture ?? 1);
    if (policy.waves.phase !== 'assault' || policy.waves.wave !== wave) { end = policy.waves.phase === 'defeat' ? 'defeat' : 'cleared'; break; }
    if (performance.now() - started > wall * 1000) { end = 'cut'; break; }
  }
  times.sort((a, b) => a - b);
  const seconds = (game.now - from) / 1000;
  return { wave, seed, end, seconds: Math.round(seconds), total, killed, left: policy.units.mobileCount + policy.waves.queue.length,
    linesLost, captureMax: Math.round(captureMax * 100) / 100, deaths, peak, alive: Math.round(alive / Math.max(1, ticks)),
    tickMean: Math.round(times.reduce((a, b) => a + b, 0) / times.length * 100) / 100, tickP95: Math.round(times[Math.floor(times.length * 0.95)] * 100) / 100, tickMax: Math.round(worst),
    errors: policy.units.errors, built, kills, weapons, deathsBy };
}

if (process.send && args[0] === '--job') {
  process.once('message', async job => {
    try { process.send({ row: await runWave(job) }); } catch (error) { process.send({ error: error.stack }); }
    process.exit(0);
  });
} else {
  const span = String(opt('waves', '1-12'));
  const waves = span.split(',').flatMap(part => { const [a, b = a] = part.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); });
  const seeds = Number(opt('seeds', 2)), line = opt('line', null);
  const jobs = waves.flatMap(wave => Array.from({ length: seeds }, (_, i) => ({ wave, seed: 1000 + i * 77, humans: Number(opt('humans', 1)), allies: Number(opt('allies', 4)),
    difficulty: opt('difficulty', 'veteran'), base: !args.includes('--no-base'), cap: Number(opt('cap', 300)), wall: Number(opt('wall', 60)),
    line: line ? Number(line) : wave <= 4 ? 1 : wave <= 8 ? 2 : 3 })));
  const rows = [], queue = jobs.slice();
  const worker = async () => {
    for (let job; (job = queue.shift());) {
      await new Promise(resolve => {
        const child = fork(SELF, ['--job'], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
        child.on('message', m => { if (m.row) rows.push(m.row); else console.error(`wave ${job.wave}: ${m.error}`); });
        child.on('exit', resolve);
        child.send(job);
      });
    }
  };
  await Promise.all(Array.from({ length: Number(opt('jobs', 4)) }, worker));
  rows.sort((a, b) => a.wave - b.wave || a.seed - b.seed);
  const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} ${v}`).join(', ');
  console.log('wave end      sec  killed/total left lost capt deaths peak mean | tick ms mean p95 max | killed by / soldiers killed by');
  for (const r of rows) {
    console.log(`${String(r.wave).padStart(4)} ${r.end.padEnd(8)} ${String(r.seconds).padStart(4)}  ${String(r.killed).padStart(4)}/${String(r.total).padEnd(5)} ${String(r.left).padStart(4)} ${String(r.linesLost).padStart(4)} ${r.captureMax.toFixed(2)} ${String(r.deaths).padStart(6)} ${String(r.peak).padStart(4)} ${String(r.alive).padStart(4)} | ${r.tickMean} ${r.tickP95} ${r.tickMax} | ${top(r.weapons, 4)} / ${top(r.deathsBy, 4)}${r.errors ? `  ERRORS ${r.errors}` : ''}`);
  }
  if (opt('json', null)) fs.writeFileSync(opt('json'), JSON.stringify(rows, null, 1));
}
