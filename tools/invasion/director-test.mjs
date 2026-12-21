// Invasion pacing and rules: wave plans, pushes, fallback, the front lock,
// safe deploys, reclaim and supply.
//   node tools/invasion/director-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { Director, planWave } from '../../server/modes/conquest/invasion/director.js';
import { Economy } from '../../server/modes/conquest/invasion/economy.js';
import { INVASION_RULES, WAVE_PLANS, killFactor, teamScale, waveBudget, waveBonus } from '../../shared/invasion/rules.js';
import { UNIT_DEFS } from '../../shared/invasion/units/index.js';
import { mulberry32 } from '../../shared/noise.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const def = id => UNIT_DEFS.find(d => d.id === id);
const R = INVASION_RULES;

// --- wave plans -----------------------------------------------------------------------
eq(WAVE_PLANS.length, R.waves, 'one plan per wave');
for (const humans of [1, 4, 8]) for (let wave = 1; wave <= R.waves; wave++) {
  const plan = planWave(wave, humans, mulberry32(wave));
  const all = plan.pushes.flatMap(p => p.units);
  ok(plan.pushes.length >= 2 && plan.pushes.every(p => p.units.length >= 3), `wave ${wave}: several pushes`);
  ok(new Set(plan.pushes.map(p => p.sides.join())).size >= 2, `wave ${wave}: the pushes change sides`);
  ok(plan.pushes.every(p => p.sides.every(s => ['north', 'center', 'south'].includes(s))), `wave ${wave}: valid sides`);
  ok(all.every(id => def(id).unlockWave <= wave || def(id).boss || id === R.director.miniboss), `wave ${wave}: nothing locked`);
  for (const d of UNIT_DEFS) if (d.unlockWave === wave && !d.boss && d.id !== R.director.miniboss) {
    ok(plan.fresh.includes(d.id), `wave ${wave}: ${d.id} is a debut`);
    const home = plan.pushes.find(p => p.units.includes(d.id));
    ok(home && home.units.indexOf(d.id) < 16, `wave ${wave}: ${d.id} is at the head of its push`);
  }
  ok(all.length <= R.director.maxUnits + 40, `wave ${wave}: unit count is bounded (${all.length})`);
  eq(all.includes('cathedral'), wave === 12, `wave ${wave}: CATHEDRAL only in 12`);
  eq(all.includes('basilica'), wave === 10, `wave ${wave}: BASILICA only in 10`);
  if (wave < 6 || wave === 10) ok(!all.includes('abbot'), `wave ${wave}: no ABBOT`);
  ok(all.every(id => !def(id).static), `wave ${wave}: emplacements are not bought`);
}
ok(planWave(6, 1, mulberry32(3)).pushes.at(-1).units.includes('abbot'), 'ABBOT closes wave 6');
ok(!planWave(12, 1, mulberry32(3)).pushes[0].units.includes('cathedral'), 'CATHEDRAL does not open wave 12');
ok(planWave(10, 1, mulberry32(3)).pushes.at(-1).units.includes('basilica') && planWave(10, 1, mulberry32(3)).fresh.includes('basilica'), 'BASILICA closes wave 10, announced');
ok(WAVE_PLANS.every((w, i) => i >= 3 || w.pushes.every(p => !p.mix.mason)) && WAVE_PLANS.filter(w => w.pushes.some(p => p.mix.mason > 0 && p.mix.mason < 1)).length >= 4, 'MASONs are a light part of several waves from wave 4 on');
const heavies = plan => plan.pushes.flatMap(p => p.units).filter(id => ['heavy', 'siege'].includes(def(id).armor)).length;
ok(heavies(planWave(3, 1, mulberry32(1))) === 0 && heavies(planWave(11, 1, mulberry32(1))) >= 6, 'late waves mix heavy and siege units in');
ok(waveBudget(6, 4) > waveBudget(6, 1) && waveBudget(6, 1, 8) > waveBudget(6, 1), 'humans and allied bots grow the budget');
for (let wave = 2; wave <= R.waves; wave++) {
  const step = waveBudget(wave, 1) / waveBudget(wave - 1, 1);
  ok(step > 0.8 && step < 1.75, `wave ${wave}: no cliff in the budget (${step.toFixed(2)})`);
}
ok(planWave(5, 4, mulberry32(5)).pushes.flatMap(p => p.units).length > planWave(5, 1, mulberry32(5)).pushes.flatMap(p => p.units).length, 'and the wave');

// --- the first build clock ------------------------------------------------------------
{
  const human = { state: 'dead' };
  const d = new Director({ matchSeed: 1, fx: [], humanIds: () => ['h'], humanCount: () => 1,
    engine: { entities: new Map([['h', human]]) } });
  d.step(0);
  d.step(R.firstBuildMs * 2);
  const loading = d.phase;
  human.state = 'alive';
  d.step(R.firstBuildMs * 2 + TICK_MS);
  human.state = 'dead';
  d.step(R.firstBuildMs * 3);
  const running = d.phase;
  d.step(R.firstBuildMs * 3 + TICK_MS * 2);
  eq([loading, running, d.phase], ['build', 'build', 'assault'], 'the first build timer waits for a human to be alive, then runs');
}

// --- supply ---------------------------------------------------------------------------
{
  const e = new Economy();
  eq(e.onKill({ def: { supply: 16 } }, 2, 3), 16, 'early kills pay in full');
  ok(killFactor(12, 1) < 0.5 && killFactor(12, 4) < killFactor(12, 1), 'late kills and big teams pay less per kill');
  ok(waveBonus(5, { held: true }) > waveBonus(5, { held: false }), 'holding the line pays');
  // Start supply plus two solo waves pay for a line: 8 walls, a gate, two MG turrets, wire.
  let bank = R.startSupply;
  for (const wave of [1, 2]) {
    bank += waveBonus(wave);
    for (const id of planWave(wave, 1, mulberry32(wave)).pushes.flatMap(p => p.units)) bank += def(id).supply * killFactor(wave, teamScale(1));
  }
  ok(bank >= 8 * 150 + 300 + 2 * 550 + 2 * 80, `a real line by wave 3 (${Math.round(bank)})`);
}

// --- a running match ------------------------------------------------------------------
const SX = 420, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 6 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i) * 5), z + Math.round(Math.sin(i) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'north', x: x + 100, z: 10, w: 16, d: 14 }, { side: 'center', x: x + 100, z: 52, w: 16, d: 14 }, { side: 'south', x: x + 100, z: 96, w: 16, d: 14 }],
  deploy: ring(x - 40, 60), airEntry: [{ x: x + 110, y: 26, z: 20 }, { x: x + 110, y: 26, z: 60 }, { x: x + 110, y: 26, z: 100 }], vehiclePads: [],
});
const lines = [lineRow(1, 'E', 290), lineRow(2, 'D', 180), lineRow(3, 'C', 70)];
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 40, 60) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines, forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 70), flagRow('D', 180), flagRow('E', 290)] },
};
const cells = new Uint8Array(SX * SY * SZ);
cells.fill(1, 0, SX * SZ * GROUND);
const world = {
  dimensions: { sx: SX, sy: SY, sz: SZ },
  getBlock: (x, y, z) => (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 ? 1 : y >= SY ? 0 : cells[(y * SZ + z) * SX + x]),
  setBlock: () => false,
  findSpawns: () => [spot(20, 20)],
};
const events = [];
let last = null;
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
  broadcast: snap => { events.push(...snap.events); last = snap; } });
const policy = game.mode.policy, { units, waves } = policy;
const spawn = units.spawn.bind(units), entered = [];
units.spawn = (...args) => {
  const u = spawn(...args);
  if (u) { u.behavior = { update() {} }; entered.push(u); }
  return u;
};
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); };
const state = () => policy._conquestExtras().invasion;
const at = (n, type = 'mite', count = 8, where = lines[n - 1].post) => {
  for (let i = 0; i < count; i++) units.spawn(type, where.x + (i % 3) - 1, GROUND, where.z + Math.floor(i / 3) - 1, { force: true });
};

run(300);
{
  const s = state();
  eq([s.phase, s.next.wave, s.next.name], ['build', 1, 'FIRST CONTACT'], 'the build phase forecasts wave 1');
  ok(s.next.sides.length > 0 && s.push === null && s.fallback === null && s.reclaim === null, 'forecast fields');
  const sides = s.next.sides;
  waves.skip(game.now);
  run(100);
  const a = state();
  eq([a.phase, a.push.n, a.push.of, a.push.sides], ['assault', 1, 3, sides], 'the assault enters where the forecast said');
  ok(a.push.at > game.now && a.total === a.hostiles.queued && a.total > 10, 'push 1 is announced before it arrives');
  run(2500);
  eq(entered.length, 0, 'nobody enters during the warning');
  ok(runUntil(() => entered.length > 0, 6000) < 6000, 'then push 1 enters');
  const rects = lines[0].spawns.filter(r => sides.includes(r.side));
  ok(entered.every(u => rects.some(r => u.x >= r.x - 2 && u.x <= r.x + r.w + 2 && u.z >= r.z - 2 && u.z <= r.z + r.d + 2)), 'from the announced side');
  run(TICK_MS * 3);
  ok(fx('intro').length >= 1, 'a debuting type is announced');

  const first = waves.plan.pushes[0].units.length;
  ok(runUntil(() => waves.pushLeft === 0, 40000) < 40000, 'the whole push comes in');
  eq(entered.length, first, 'and nothing of the next one');
  clear();
  ok(runUntil(() => waves.pushIndex === 1, 2000) < 2000, 'a beaten push calls the next');
  const before = entered.length;
  run(waves.pushAt - game.now - 1500);
  eq(entered.length, before, 'after a lull');
  ok(runUntil(() => entered.length > before, 5000) < 5000, 'push 2 enters');
  run(TICK_MS * 3);
  ok(fx('push').some(row => row[1] === 2 && row[2] === 3), 'and was announced');
  waves.queue = [];
  clear();
  run(300);
  eq([waves.phase, waves.wave], ['build', 1], 'a cleared wave leads into the next build phase');
  ok(fx('supply').some(row => row[2] === 'wave'), 'with its bonus');
}

// --- fallback, lock, deploys ----------------------------------------------------------
{
  waves.jump(3, game.now);
  run(5000);
  clear();
  waves.queue = ['acolyte', 'acolyte'];
  waves.pushLeft = 2;
  waves.pushAt = waves.nextGroupAt = game.now + 2000;
  const supply = policy.economy.supply;
  ok(policy.lines.forceLoss(), 'line 1 falls');
  eq(policy.economy.supply, supply + R.income.fallbackGrant, 'the retreat is funded');
  const fell = game.now, s = state();
  eq([s.front, s.fallback.from, s.fallback.to], [2, 1, 2], 'the retreat window is in the match state');
  eq(units.api.objective().line, 1, 'the Choir holds on the fallen post first');
  eq(policy.lines.objective().line, 2, 'defenders already hold line 2');
  const before = entered.length;
  run(R.capture.fallbackMs - 2000);
  eq(entered.length, before, 'no push enters while the team runs west');
  run(3500);
  eq(units.api.objective().line, 2, 'then it marches on the new front');
  ok(runUntil(() => entered.length > before, 6000) < 6000, 'and the push resumes');

  waves.queue = [];
  waves.pushLeft = 0;
  clear();
  at(2, 'mite', 9);
  waves.queue = ['acolyte'];
  waves.holdUntil = Infinity;
  runUntil(() => game.now >= fell + R.capture.relockMs - 5000, R.capture.relockMs);
  eq(policy.lines.front, 2, 'the new front does not fall while it is locked');
  ok(policy.lines.get(2).capture <= R.capture.lockCap + 1e-9 && policy.lines.get(2).capture > R.capture.lockCap - 0.05, 'its bar stops short of full');
  ok(runUntil(() => policy.lines.front === 3, 30000) < 30000, 'after the lock it can');
  ok(game.now - fell >= R.capture.relockMs, 'and not before');
  clear();

  const own = lines[2].deploy;
  run(TICK_MS);
  eq(policy.hqPool(null), own, 'quiet deploy points are all offered');
  units.spawn('mite', own[0].x, GROUND, own[0].z, { force: true });
  const last = policy.hqPool(null);
  ok(last.length >= 2 && last.every(p => own.includes(p)) && !last.includes(own[0]), 'a pressed last line offers the points with a gap to the units');
  policy.lines.setFront(2);
  clear();
  for (const p of lines[1].deploy) units.spawn('mite', p.x, GROUND, p.z, { force: true });
  ok(policy.hqPool(null).every(p => own.includes(p)), 'overrun deploy points send soldiers one line west');
  run(700);
  eq(policy.flags.find(f => f.id === 'D').state, 'contested', 'and close that flag on the deploy screen');
  const mate = { id: 'm1', team: 'alpha', state: 'alive', ...lines[1].deploy[0] };
  policy.engine.entities.set('m1', mate);
  eq(policy.deployView().players.find(p => p.id === 'm1').state, 'engaged', 'a squadmate inside the horde is no spawn');
  policy.engine.entities.delete('m1');
  clear();
  run(700);
  eq(policy.flags.find(f => f.id === 'D').state, 'idle', 'it opens again once the units are gone');
}

// --- reclaim --------------------------------------------------------------------------
{
  policy.lines.setFront(3);
  waves.queue = [];
  waves.holdUntil = 0;
  clear();
  run(300);
  eq(waves.phase, 'build', 'build phase');
  eq(state().reclaim.n, 2, 'the last lost line is offered for reclaim');
  game.addClient('h1', 'h1');
  const p = game.entities.get('h1');
  const stand = n => Object.assign(p, { ...lines[n - 1].post, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
  stand(2);
  waves.phaseEndsAt = game.now + 6000;
  const t = runUntil(() => { stand(2); return policy.lines.front === 2; }, 25000);
  ok(t > 10000 && t < 25000, 'a running reclaim holds the build phase open');
  ok(waves.phase === 'build' && waves.phaseEndsAt - game.now > R.build.reclaimWindowMs - 1000, 'and leaves time to dig in');
  eq(state().reclaim, null, 'one reclaim per build phase');
  for (let i = 0; i < 900; i++) { stand(1); game.step(TICK_MS); }
  eq(policy.lines.front, 2, 'standing on the next lost post does nothing');
  eq(units.errors, 0, 'no behavior threw');
}

// --- the big ones come from the back and may take their time -------------------------
{
  policy.lines.setFront(1);
  clear();
  run(300);
  const front = policy.lines.frontLine().def, back = { x: 396, z: 20, w: 16, d: 12 };
  policy.layout.bossEntry = back;
  const inBack = u => u.x >= back.x && u.x <= back.x + back.w && u.z >= back.z && u.z <= back.z + back.d;
  const rect = front.spawns[1];
  for (const type of ['abbot', 'basilica', 'cathedral']) {
    const u = waves.spawnOne(type, front, rect, { side: 'center' });
    ok(u && inBack(u), `${type} enters at the boss entry, not at the front's`);
    units.kill(u, { silent: true });
  }
  const grunt = waves.spawnOne('acolyte', front, rect, { side: 'center' });
  ok(grunt && !inBack(grunt), 'everybody else enters at the front entries');
  ok(units.nav.region.x1 >= Math.min(SX, back.x + back.w), 'the flow fields reach back to it');
  clear();
  waves.step = Director.prototype.step.bind(waves);
  policy.lines.step = () => {};
  units.stragglers.drive = () => false;
  run(1500);
  Object.assign(waves, { phase: 'assault', wave: 6, queue: [], pushLeft: 0, holdUntil: 0, lastAlive: -1, plan: null });
  const far = units.spawn('abbot', front.post.x + 110.5, GROUND, 60.5, { force: true });
  const walk = (ms, speed) => {
    for (let t = 0; t < ms && far.alive; t += 1000) { far.x -= speed; run(1000); }
  };
  walk(230000, 0.19);
  ok(far.alive, 'a miniboss that keeps closing in from far out outlives the stall clock');
  walk(200000, 0);
  ok(!far.alive, 'one that stopped coming does not');
}

console.log(`invasion director: ${checks} checks passed`);
