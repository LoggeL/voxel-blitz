// CANDLE, ZEALOT, the Choir's smoke grenades and the air plans, on a synthetic map: spawn, target choice, what
// a lost part does, smoke against sight, one ascended spawn each, and the wave plans.
//   node tools/invasion/units/new-units-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { CANDLE } from '../../../server/modes/conquest/invasion/units/behaviors/candle.js';
import { VEIL } from '../../../server/modes/conquest/invasion/units/behaviors/_veil.js';
import { ZEALOT } from '../../../server/modes/conquest/invasion/units/behaviors/zealot.js';
import { SPLIT } from '../../../server/modes/conquest/invasion/units/elite/candle.js';
import { MARTYR } from '../../../server/modes/conquest/invasion/units/elite/zealot.js';
import { planWave, composeWave } from '../../../server/modes/conquest/invasion/director.js';
import { INVASION_RULES, WAVE_PLANS } from '../../../shared/invasion/rules.js';
import { UNIT_DEFS, unitCode, unitDef } from '../../../shared/invasion/units/index.js';
import { UNIT_STATE } from '../../../shared/invasion/wire.js';
import { mulberry32 } from '../../../shared/noise.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'north', x: x + 100, z: 30, w: 16, d: 14 }, { side: 'center', x: x + 100, z: 52, w: 16, d: 14 }, { side: 'south', x: x + 100, z: 76, w: 16, d: 14 }],
  deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [],
});
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines: [lineRow(1, 'E', 290), lineRow(2, 'D', 180), lineRow(3, 'C', 70)], forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 70), flagRow('D', 180), flagRow('E', 290)] },
};
const world = {
  dimensions: { sx: SX, sy: SY, sz: SZ },
  getBlock: (x, y, z) => (x < 0 || z < 0 || x >= SX || z >= SZ || y < GROUND ? 1 : 0),
  setBlock: () => false,
  findSpawns: () => [spot(20, 20)],
};

const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
  broadcast: snap => { events.push(...snap.events); } });
const policy = game.mode.policy, units = policy.units, smoke = game.projectiles.smoke;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const custom = (u, name) => fx('custom').filter(row => row[1] === u.n && row[3] === name);
const lobs = u => fx('lob').filter(row => row[1] === u.n && row[9] === 'smoke');
const booms = () => fx('boom');

run(100);
const X = 200.5, Z = 100.5;
game.addClient('h1', 'h1');
const p = game.entities.get('h1');
let taken = {};
p.takeDamage = (amount, head, attacker, key) => { taken[key] = (taken[key] ?? 0) + amount; return false; };
const stand = (who, x, z) => Object.assign(who, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null, panic: 0 });
const reset = () => {
  for (const u of units.list()) units.kill(u, { silent: true });
  units.ordnance.length = 0;
  smoke.clear();
  run(TICK_MS * 2);
  stand(p, X, Z);
  events.length = 0;
  taken = {};
};
const hit = (u, zone, amount) => units.damage(u, { amount, zone, cls: 'small', weapon: 'test', attacker: p, point: null });
const spawn = (type, dx, opts = {}) => units.spawn(type, X + dx, type === 'candle' ? GROUND + 7 : GROUND, Z, { force: true, ...opts });
const flatTo = (x, z, to) => Math.hypot(x - to.x, z - to.z);

// --- registry ----------------------------------------------------------------------------------
eq([unitCode('candle'), unitCode('zealot')], [21, 22], 'both units are appended to the registry');
eq(UNIT_DEFS.slice(0, 21).map(d => d.id).slice(-1), ['mason'], 'and nothing before them moved');

// --- CANDLE: target choice, dive, blast ------------------------------------------------------------
{
  reset();
  game.addClient('h2', 'h2');
  const far = game.entities.get('h2');
  far.takeDamage = () => false;
  stand(far, X, Z + 30);
  const u = spawn('candle', 60);
  ok(u.def.nav === 'air' && u.def.armor === 'light' && u.hp === 45, 'a light air unit with 45 hp');
  run(400);
  eq(u.target, String(p.id), 'it picks the nearest soldier');
  ok(runUntil(() => u.state === UNIT_STATE.SPECIAL, 6000) < 6000, 'it cruises in and dives');
  ok(custom(u, 'boost').length === 1, 'with a scream cue');
  ok(runUntil(() => !u.alive, 3000) < 3000, 'and goes off on contact');
  ok(taken.rocket > 100, 'which is deadly in the middle');
  eq(booms().at(-1)[4], CANDLE.blast.radius, 'a blast of its own radius');
  stand(far, 1, 1);
  stand(p, X, Z);
}
{
  // The same drone on a soldier that is out of reach of the blast: it still flies in a curve, not a line.
  reset();
  const u = spawn('candle', 80);
  const path = [];
  for (let i = 0; i < 30 && u.alive && u.state !== UNIT_STATE.SPECIAL; i++) { run(100); path.push(Math.abs(u.z - Z)); }
  ok(Math.max(...path) > 3, 'it comes in on an arc');
}

// --- CANDLE: one pod lost tumbles and misses, both pods crash and burn -----------------------------------
{
  reset();
  const u = spawn('candle', 70);
  hit(u, 'wingR', 25);
  ok(u.alive && units.api.partLost(u, 'wingR') && u.data.scatter, 'one pod gone: it flies on, out of control');
  ok(runUntil(() => !u.alive, 8000) < 8000, 'and still comes down on the target');
  const bang = booms().at(-1);
  ok(Math.hypot(bang[1] - X, bang[3] - Z) > 1.5 && !(taken.rocket > 60), 'but beside it: the dive lands wide');
}
{
  reset();
  const u = spawn('candle', 40);
  hit(u, 'wingL', 25);
  hit(u, 'wingR', 25);
  eq([u.state, u.motion?.kind], [UNIT_STATE.DYING, 'crash'], 'both pods gone: it falls');
  ok(runUntil(() => !u.alive, 3000) < 3000, 'and lands');
  eq(booms().length, 0, 'it does not go off yet');
  ok(custom(u, 'prime').length === 1, 'a hiss is cued');
  ok(fx('telegraph').some(row => row[5] === CANDLE.fall.delayMs && row[4] === CANDLE.fall.radius), 'and a ring marks the spot');
  const t0 = game.now;
  ok(runUntil(() => booms().length > 0, 2000) < 2000, 'then it goes off');
  ok(game.now - t0 >= CANDLE.fall.delayMs - TICK_MS * 2, 'after the fuse');
  eq(booms().at(-1)[4], CANDLE.fall.radius, 'smaller than a hit on target');
}
{
  reset();
  const u = spawn('candle', 40);
  hit(u, 'body', 80);
  eq([u.alive, u.motion?.kind], [true, 'crash'], 'a drone shot to pieces falls the same way');
}

// --- ZEALOT: spray, bite, pack ---------------------------------------------------------------------------
const shotsOf = u => fx('shot').filter(row => row[1] === u.n).length;
{
  reset();
  const u = spawn('zealot', 30);
  let rattled = 0;
  for (let t = 0; t < 4000; t += 100) { run(100); rattled = Math.max(rattled, p.panic || 0); }
  const shots = shotsOf(u);
  ok(shots >= 12, 'it sprays as it runs');
  ok((taken.choir_bolt ?? 0) < shots * ZEALOT.spray.damage * 0.6, 'and most of it misses');
  ok(rattled > 0, 'what misses still rattles the soldier');
  ok(u.def.speed > unitDef('acolyte').speed, 'it is faster than the line');
}
{
  // The rifle shot off: no more fire, and it bites.
  reset();
  const u = spawn('zealot', 25);
  run(500);
  hit(u, 'gun', 50);
  ok(units.api.partLost(u, 'gun'), 'the rifle is a part');
  events.length = 0;
  ok(runUntil(() => (taken.choir_melee ?? 0) > 0, 9000) < 9000, 'it runs in and bites instead');
  eq(shotsOf(u), 0, 'and fires no more');
}
{
  // The pack: a hit trips it; a burst one leaves it dry.
  reset();
  const u = spawn('zealot', 40);
  run(300);
  hit(u, 'pack', 4);
  eq(u.state, UNIT_STATE.STAGGER, 'a hit on the pack trips it');
  run(TICK_MS * 2);
  ok(custom(u, 'trip').length === 1, 'with its cue');
  run(ZEALOT.trip.staggerMs + 200);
  hit(u, 'pack', 4);
  ok(u.state !== UNIT_STATE.STAGGER, 'once in a while');
  const wet = spawn('zealot', 40), dry = spawn('zealot', 40);
  hit(dry, 'pack', 40);
  ok(units.api.partLost(dry, 'pack'), 'the pack bursts');
  for (const z of [wet, dry]) z.data.pace = 0.001;
  events.length = 0;
  run(8000);
  ok(shotsOf(dry) > 0 && shotsOf(dry) < shotsOf(wet) * 0.7, 'a dry zealot fires in short bursts');
}

// --- smoke: sight, the grenade, the budget -------------------------------------------------------------------
{
  reset();
  const a = spawn('acolyte', 44);
  const eye = [a.x, a.y + a.def.height * 0.8, a.z], to = [X, GROUND + 1.1, Z];
  ok(units.api.canSee(a, ...to), 'in the open the line sees the soldier');
  smoke.deployField({ id: 't', x: X + 22, y: GROUND + 1.3, z: Z, radius: 5, durationMs: 4000 }, game.now);
  run(1200);
  ok(!units.api.canSee(a, ...to) && smoke.blocksSight(to, eye, game.now), 'behind a cloud neither sees the other');
  eq(units.api.findEnemy(a, { range: 60, los: true }), null, 'a unit finds no one through it');
  run(4500);
  ok(units.api.canSee(a, ...to), 'until it is gone');
}
{
  // Under fire from range an acolyte covers itself; one cloud per throw, a cooldown per unit, two clouds at most.
  reset();
  const crew = [0, 4, 8].map(i => units.spawn('acolyte', X + 46 + i * 0.5, GROUND, Z + i - 4, { force: true, data: { veilAt: 0 } }));
  for (const u of crew) hit(u, 'legs', 1);
  run(300);
  ok(crew.some(u => lobs(u).length), 'an acolyte under fire at range throws a canister');
  run(VEIL.flightMs + 300);
  const clouds = () => [...smoke.active.keys()].filter(id => id.startsWith('veil-')).length;
  ok(clouds() >= 1 && clouds() <= VEIL.maxClouds, 'it blooms into a cloud');
  let most = 0;
  for (let t = 0; t < 10000; t += 500) { for (const u of crew) hit(u, 'legs', 1); run(500); most = Math.max(most, clouds()); }
  ok(most <= VEIL.maxClouds, 'never more than two at once');
  ok(crew.every(u => lobs(u).length <= 1), 'and a unit throws once per cooldown');
}
for (const type of ['cantor', 'warden']) {
  // The budget is the line's, not the unit's: wait until the clouds of the case before are gone.
  run(VEIL.flightMs + VEIL.durationMs + 500);
  reset();
  const u = units.spawn(type, X + 44, GROUND, Z, { force: true, data: { veilAt: 0 } });
  hit(u, 'legs', 1);
  ok(runUntil(() => lobs(u).length > 0, 3000) < 3000, `a ${type} throws smoke when shot from range`);
}

// --- ascended: one spawn each ------------------------------------------------------------------------------------
{
  reset();
  const u = spawn('candle', 50, { elite: true });
  eq([u.def.name, u.scale], ['ASCENDED CANDLE', 1.3], 'an ascended candle');
  ok(runUntil(() => !u.alive, 8000) < 8000, 'it flies in');
  ok(fx('telegraph').filter(row => row[5] === SPLIT.delayMs).length === SPLIT.count, 'and leaves three charges, each with a ring');
  run(SPLIT.delayMs + 200);
  ok(booms().length >= 1 + SPLIT.count, 'which go off after the blast');
  eq(units.errors, 0, 'without a fault');
}
{
  reset();
  const u = spawn('zealot', 25, { elite: true });
  eq([u.def.name, u.scale], ['ASCENDED ZEALOT', 1.25], 'an ascended zealot');
  run(1500);
  units.kill(u, {});
  run(TICK_MS * 2);
  ok(fx('telegraph').some(row => row[5] === MARTYR.delayMs), 'it leaves its pack burning, with a ring');
  const before = booms().length;
  run(MARTYR.delayMs + 200);
  ok(booms().length > before, 'and the pack blows');
  eq(units.errors, 0, 'without a fault');
}

// --- plans ---------------------------------------------------------------------------------------------------------------
{
  const air = id => unitDef(id)?.nav === 'air';
  const plan = (wave, humans, seed = 1, budget = 1) => planWave(wave, humans, mulberry32(wave * 977 + seed), { budget });
  ok(plan(2, 2).fresh.includes('zealot') && plan(4, 2).fresh.includes('candle'), 'both debut with a showcase');
  const lead = (planned, id) => { const at = planned.units.indexOf(id); return planned.units.slice(at, at + 6); };
  eq(lead(plan(2, 2).pushes[0], 'zealot'), Array(6).fill('zealot'), 'a pack of six zealots leads their wave');
  eq(lead(plan(4, 2).pushes[1], 'candle'), Array(6).fill('candle'), 'and a swarm of six candles theirs');
  let swarm = 0;
  for (let wave = 5; wave <= 12; wave++) {
    for (const humans of [1, 2, 4]) for (const budget of [0.7, 1, 1.4]) for (const seed of [1, 2, 3]) {
      const planned = plan(wave, humans, seed, budget);
      planned.pushes.forEach((push, i) => ok(push.units.some(air), `wave ${wave} push ${i + 1} brings an air target (${humans} humans, x${budget})`));
      for (const push of planned.pushes) {
        let run_ = 0;
        for (const id of push.units) { run_ = id === 'candle' ? run_ + 1 : 0; swarm = Math.max(swarm, run_); }
      }
    }
  }
  ok(swarm >= 3, 'candles come in bunches');
  for (let wave = 9; wave <= 12; wave++) {
    ok(plan(wave, 2).pushes.some(push => push.units.filter(air).length >= 3), `wave ${wave} has a push with three or more air units`);
  }
  ok(Math.max(...[9, 10, 11, 12].flatMap(w => plan(w, 2).pushes.map(push => push.units.filter(air).length))) >= 4, 'up to four at once and more');
  for (let wave = 1; wave <= WAVE_PLANS.length; wave++) {
    for (const humans of [1, 2, 4, 8]) for (const budget of [0.7, 1, 1.4]) {
      const list = composeWave(wave, humans, mulberry32(wave), { budget });
      ok(list.length <= INVASION_RULES.director.maxUnits, `wave ${wave} stays under maxUnits (${humans} humans, x${budget}): ${list.length}`);
      for (const id of ['candle', 'zealot']) ok(list.filter(x => x === id).length <= unitDef(id).maxAlive * 8, `${id} stays bounded`);
    }
  }
  for (const id of ['candle', 'zealot']) {
    const def = unitDef(id);
    ok(!WAVE_PLANS.slice(0, def.unlockWave - 1).some(w => w.pushes.some(push => push.mix[id] > 0)), `${id} is not planned before wave ${def.unlockWave}`);
    ok(WAVE_PLANS.some(w => w.pushes.some(push => push.mix[id] > 0)), `${id} is planned`);
  }
}

console.log(`new units: ${checks} checks ok`);
process.exit(0);
