// VESPER: strafe, cover, decoys, parts, crash and extraction on a synthetic range and on Longwatch.
//   node tools/invasion/units/vesper-test.mjs
import { rayPlayerHitboxes } from '../../../shared/player-hitboxes.js';
import { unitCode, unitDef } from '../../../shared/invasion/units/index.js';
import { SUPPORT_CALLS } from '../../../shared/invasion/rules.js';
import { composeWave } from '../../../server/modes/conquest/invasion/director.js';
import { createMapState, getMapMeta } from '../../../shared/world/templates.js';
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { TUNE } from '../../../server/modes/conquest/invasion/units/behaviors/vesper.js';
import { UNIT_STATE } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 48, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'north', x: x + 100, z: 30, w: 16, d: 14 }, { side: 'center', x: x + 100, z: 52, w: 16, d: 14 }, { side: 'south', x: x + 100, z: 76, w: 16, d: 14 }],
  deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [],
});
const lines = [lineRow(1, 'E', 290), lineRow(2, 'D', 180), lineRow(3, 'C', 70)];
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines, forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 70), flagRow('D', 180), flagRow('E', 290)] },
};

function makeWorld() {
  const cells = new Uint8Array(SX * SY * SZ);
  const index = (x, y, z) => (y * SZ + z) * SX + x;
  for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 1;
  return {
    dimensions: { sx: SX, sy: SY, sz: SZ },
    getBlock(x, y, z) {
      if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0) return 1;
      return y >= SY ? 0 : cells[index(x, y, z)];
    },
    setBlock(x, y, z, id) {
      if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return false;
      cells[index(x, y, z)] = id;
      return true;
    },
    findSpawns: () => [spot(20, 20)],
  };
}

function fixture() {
  const events = [];
  const world = makeWorld();
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
    broadcast: snap => { events.push(...snap.events); } });
  const policy = game.mode.policy;
  const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
  const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
  const soldier = (id, x, z) => {
    game.addClient(id, id);
    const p = game.entities.get(id);
    Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
    return p;
  };
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  return { game, world, policy, units: policy.units, events, run, runUntil, soldier, fx };
}

function sortie(f = fixture(), x = 399.5) {
  const p = f.soldier('h1', 290.5, 60.5);
  const u = f.units.spawn('vesper', x, GROUND + 26, 60.5, { force: true });
  const hit = id => {
    const zone = u.def.zones.find(z => z.id === id);
    u.body.markHit(id, null, 'explosive').takeDamage((zone.hp + 5) / (zone.weak ?? 1), false, p, 'rocket');
  };
  return { ...f, p, u, hit };
}

eq(unitCode('vesper'), 35, 'append to the wire table');
eq(unitDef(35).maxAlive, 2, 'at most a pair at once');
for (const humans of [1, 4, 8]) {
  const withJet = [];
  for (let wave = 1; wave <= 12; wave++) {
    if (composeWave(wave, humans, () => 0.6).includes('vesper')) withJet.push(wave);
  }
  eq(withJet, [7, 8, 11], 'waves for ' + humans + ' players');
}

// The orange intakes are hittable on approach. One pair of jets is the hard ceiling.
{
  const { u, units, hit, run, fx } = sortie();
  u.yaw = 0;
  const ray = x => rayPlayerHitboxes([u.x + x, u.y + 1.1, u.z - 18], { x: 0, y: 0, z: 1 }, u.body, 36)?.zone;
  eq(ray(-1.73), 'engineL', 'left intake');
  eq(ray(1.73), 'engineR', 'right intake');
  eq(ray(0), 'nose', 'armour between intakes');
  hit('engineL');
  ok(ray(-1.73) !== 'engineL', 'a torn-off engine cannot be shot twice');
  eq(ray(1.73), 'engineR', 'other engine is still hittable');
  ok(units.spawn('vesper', 393, 26, 34), 'a second flight can enter');
  eq(units.spawn('vesper', 403, 26, 90), null, 'a third must wait');
  run(TUNE.exitMs + 300);
  ok(!fx('death').some(r => r[1] === u.n), 'no kill for a repelled jet');
  ok(units.spawn('vesper', 403, 26, 90), 'departure releases its slot');
}

// The whole track is promised at once. There is time to dodge, even the first shell.
{
  const { p, u, run, runUntil, fx, units } = sortie();
  run(150);
  eq(u.state, UNIT_STATE.WINDUP, 'winds up');
  const marks = fx('telegraph');
  eq(marks.length, TUNE.rounds, 'warn of every impact');
  eq(marks.map(m => m[5]), marks.map((_, i) => TUNE.windupMs + i * TUNE.gapMs), 'timing');
  eq(marks[4].slice(1, 4), [p.x, p.y, p.z], 'centred on soldier at lock');
  const x = u.x;
  run(2110);
  eq(fx('shot').length, 0, 'no early fire');
  ok(u.x < x - 30, 'keeps moving during warning');
  p.z += 12;
  run(1250);
  const shots = fx('shot');
  eq(shots.length, 9, 'fires one burst');
  eq(fx('boom').length, 9, 'one blast per round');
  shots.forEach((s, i) => ok(Math.hypot(s[5] - marks[i][1], s[7] - marks[i][3]) < 0.45, 'no tracking after lock'));
  ok(shots[0][4] > 60.5 && shots[1][4] < 60.5, 'alternating cannons');
  eq(p.hp, 100, 'a sidestep worked');
  eq(u.data.phase, 'turn', 'extends into the turn');
  runUntil(() => !u.alive, TUNE.lifetimeMs);
  run(130);
  eq(u.data.passes, 2, 'one reattack');
  eq(fx('shot').length, 18, 'two bursts');
  ok(!u.alive && !units.list().includes(u), 'leaves the wave');
  eq(units.errors, 0, 'no update failures');
}

{
  const { p, run } = sortie();
  run(3550);
  ok(p.hp < 100, 'remaining on the marks hurts');
}

{
  const { world, p, run, fx } = sortie();
  run(250);
  for (let x = 305; x < 309; x++) for (let y = 2; y < 22; y++) for (let z = 57; z < 64; z++) world.setBlock(x, y, z, 1);
  run(3310);
  eq(fx('shot').length, 9, 'still fires');
  ok(fx('shot').every(s => s[5] >= 305), 'fresh cover intercepts every shot');
  eq(p.hp, 100, 'the wall protected the soldier');
}

{
  const f = fixture();
  f.run(100);
  const caller = f.soldier('c1', 240.5, 60.5);
  f.policy.support.place(caller, 'decoys', 303.5, 84.5, 192);
  f.run(SUPPORT_CALLS.decoys.delayMs + 1200);
  const { units, u, p, run } = sortie(f);
  run(150);
  const bait = units.bait.find(b => b.id === u.target);
  ok(bait && bait.decoy, 'DECOY REGIMENT wins over a soldier');
  const mark = u.data.run.shots[4];
  ok(Math.hypot(bait.x - mark.x, bait.z - mark.z) < 0.1, 'track leads through bait');
  const mite = units.spawn('mite', mark.x, GROUND, mark.z, { force: true });
  mite.behavior = { update() {} };
  run(3410);
  eq(p.hp, 100, 'the post was spared');
  ok(!mite.alive, 'the diverted burst hits the Choir');
}

{
  const { u, hit, run, fx, p } = sortie();
  run(500);
  hit('engineL');
  eq(u.data.phase, 'exit', 'one engine forces a break');
  run(4800);
  eq(fx('tend').length, 1, 'clears all rings with one key');
  eq(fx('shot').length, 0, 'the burst was cancelled');
  ok(!u.alive && !u.motion && p.hp === 100, 'escapes cleanly');
}

{
  const { u, hit, run, fx } = sortie();
  run(2680);
  hit('engineR');
  const count = u.body.shotSeq;
  ok(count > 0 && count < TUNE.rounds, 'engine lost mid-run');
  run(300);
  hit('engineL');
  eq(u.motion?.kind, 'crash', 'second engine forces a crash');
  eq(u.state, UNIT_STATE.DYING, 'the client sees it fall');
  run(4500);
  eq(fx('shot').length, count, 'no late rounds');
  const mark = fx('telegraph').find(r => r[6] === 'rocket');
  const impacts = fx('boom').filter(b => b[4] === TUNE.crash.radius);
  eq(impacts.length, 1, 'one impact, no double explosion');
  const boom = impacts[0];
  ok(Math.hypot(mark[1] - boom[1], mark[3] - boom[3]) < 1, 'crashes inside its own warning');
  ok(!u.alive, 'wreck removed');
}

{
  const { u, p, run } = sortie();
  run(1500);
  u.body.markHit('hull', null, 'explosive').takeDamage(5000, false, p, 'rocket');
  ok(u.motion?.kind === 'crash' && u.hp === 1, 'a lethal hull hit works too');
  run(4000);
  ok(!u.alive, 'wreck dies');
}

for (const cause of ['fallback', 'stagger']) {
  const { u, policy, run, fx, units } = sortie();
  run(900);
  if (cause === 'fallback') policy.lines.front = 2;
  else units.api.stagger(u, 1100);
  run(5000);
  eq(fx('shot').length, 0, cause + ' calls off the attack');
  eq(fx('tend').length, 1, cause + ' cancels markers');
  ok(!u.alive, cause + ' does not leave a straggler');
}

// The actual entry points and elevations matter more than an empty range.
{
  const mapMeta = getMapMeta('longwatch'), world = createMapState('longwatch');
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast() {} });
  const policy = game.mode.policy, units = policy.units;
  policy.waves.step = () => null;
  policy.lines.step = () => {};
  for (const system of [policy.wardamage, policy.fieldworks, policy.barrage, policy.allies, policy.outposts, policy.pickups]) system.tick = () => {};
  const step = () => game.step(TICK_MS);
  for (const line of policy.layout.lines) {
    policy.lines.front = line.n;
    for (const side of ['north', 'center', 'south']) {
      const u = policy.waves.spawnOne('vesper', line, null, { side });
      const start = game.now, tag = line.name + ' ' + side;
      ok(u, tag + ' spawns');
      let clearance = Infinity;
      const probes = [[0, 0, 0], [0, 0, -6.7], [-7.3, 0, 2.8], [7.3, 0, 2.8], [0, 0, 5]];
      while (u.alive && game.now - start < TUNE.lifetimeMs + 500) {
        step();
        for (const point of probes) {
          const [x, y, z] = units.api.localToWorld(u, point);
          clearance = Math.min(clearance, y - units.api.topY(x, z));
        }
      }
      ok(clearance >= 2.5, tag + ' minimum clearance ' + clearance.toFixed(1) + ' m');
      eq(u.body.shotSeq, 18, tag + ' completes both runs');
      ok(!u.alive && game.now - start < TUNE.lifetimeMs, tag + ' clears wave before timeout');
    }
  }
  eq(units.errors, 0, 'Longwatch update failures');
}
console.log('VESPER:', checks, 'checks');
