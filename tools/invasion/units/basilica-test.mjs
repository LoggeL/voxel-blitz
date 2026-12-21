// BASILICA on a synthetic map: plating and guns, the factory gate with its window and its brood, the tower guns,
// the howitzer, march and fighting pace with its turn rate, walking through walls, staged death.
//   node tools/invasion/units/basilica-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { BASILICA as C } from '../../../server/modes/conquest/invasion/units/behaviors/basilica.js';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 520, SY = 48, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'center', x: x + 100, z: 52, w: 16, d: 14 }],
  deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [],
});
const lines = [lineRow(1, 'E', 210), lineRow(2, 'D', 140), lineRow(3, 'C', 70)];
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(500, 60) } },
  invasion: { lines, forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 70), flagRow('D', 140), flagRow('E', 210)] },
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

function fixture(x = 400.5, z = 60.5) {
  const events = [];
  const world = makeWorld();
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
    broadcast: snap => { events.push(...snap.events); game.lastSnapshot = snap; } });
  const policy = game.mode.policy;
  const run = (ms, each = null) => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) { each?.(); game.step(TICK_MS); } };
  const runUntil = (test, ms, each = null) => { let t = 0; while (t < ms && !test()) { each?.(); game.step(TICK_MS); t += TICK_MS; } return t; };
  const soldier = (id, sx, sz) => {
    game.addClient(id, id);
    const p = game.entities.get(id);
    Object.assign(p, { x: sx, y: GROUND, z: sz, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
    return p;
  };
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  run(100);
  const u = policy.units.spawn('basilica', x, GROUND, z, { force: true });
  policy.units.nav.configure(policy.lines.region(world.dimensions), policy.lines.objective());
  const custom = name => fx('custom').filter(row => row[1] === u.n && row[3] === name);
  return { game, world, policy, units: policy.units, u, run, runUntil, soldier, fx, custom };
}

const GUNS = ['gunL', 'gunR', 'howitzer'];
const hit = (u, zone, amount, attacker = null, { cls = 'explosive', weapon = 'rocket' } = {}) => {
  const before = u.hp;
  u.body.markHit(zone, null, cls).takeDamage(amount, false, attacker, weapon);
  return Math.round(before - u.hp);
};
const shot = (u, zone, amount) => hit(u, zone, amount, null, { cls: 'small', weapon: 'rifle' });
const idle = u => { u.data.gateAt = Infinity; u.data.salvoAt = Infinity; for (const g of u.data.guns) g.nextAt = Infinity; };

// --- plating, guns, the shut gate ------------------------------------------------------------------------
{
  const f = fixture(), u = f.u;
  idle(u);
  eq(f.units.bossSnapshot(), { name: 'BASILICA', hp: 20000, maxHp: 20000, parts: GUNS.map(id => ({ id, alive: true, hp: 1 })),
    cores: [{ id: 'core', status: 'closed', left: 0 }] }, 'boss bar: the factory, a chip per gun and the shut furnace');
  eq(shot(u, 'hull', 5000), 0, 'bullets on the plating do nothing');
  eq(shot(u, 'core', 5000), 0, 'nor on the furnace while the gate is shut');
  eq(hit(u, 'hull', 1000), 350, 'a blast on the plating counts at 35 %');
  eq(hit(u, 'gunL', 1000), 0, 'a gun hit leaves the boss bar alone');
  eq(Math.round(u.partHp.gunL), 700, 'and lands on the gun, which is a x1.5 weak part');
  eq(f.units.bossSnapshot().parts[0].hp, 0.32, 'whose health shows on the boss bar');
  hit(u, 'gunL', 1000);
  eq(f.units.bossSnapshot().parts.map(p => p.alive), [false, true, true], 'two rockets take it off');
  const caller = f.soldier('caller', 20.5, 10.5), before = u.hp;
  for (let i = 0; i < 16; i++) hit(u, 'hull', 600, caller, { weapon: 'airstrike' });
  ok(Math.abs(before - u.hp - 0.12 * u.maxHp) < 2, `one airstrike on the plating stops at 12 % (${Math.round(before - u.hp)})`);
}

// --- the factory -----------------------------------------------------------------------------------------
{
  const f = fixture(300.5), u = f.u;
  const calm = () => { u.data.salvoAt = Infinity; for (const g of u.data.guns) g.nextAt = Infinity; };
  calm();
  ok(f.runUntil(() => u.state === S.SPECIAL, C.gate.firstMs + 1500, calm) < C.gate.firstMs + 1500, 'the gate opens');
  eq(hit(u, 'core', 500, null, { cls: 'small', weapon: 'rifle' }), 0, 'the doors need a moment');
  f.run(C.gate.doorMs + 200, calm);
  eq(shot(u, 'core', 500), 1500, 'the open furnace is a x3 weak point');
  const { phase } = f.units.bossSnapshot();
  ok(phase.id === 'furnace' && phase.of === C.gate.openMs && phase.share === 0.7, `the boss bar carries the window (${JSON.stringify(phase)})`);
  const before = u.x;
  f.run(C.gate.rolls.at(-1) - C.gate.doorMs + 400, calm);
  ok(u.data.brood.length >= 5, `machines walk out of it (${u.data.brood.length})`);
  ok(u.data.brood.every(child => child.type !== 'basilica' && ['acolyte', 'hound', 'mite', 'scythe'].includes(child.type)), 'small ones');
  ok(before - u.x > 1, 'and it keeps rolling while it builds');
  shot(u, 'core', 1e6);
  ok(u.alive && Math.abs(u.hp - 15000) < 2, `one window takes 25 % at most (hp ${Math.round(u.hp)})`);
  ok(f.runUntil(() => u.state === S.SPECIAL2, 600, calm) < 600, 'then the gate slams');
  eq(shot(u, 'core', 5000), 0, 'and the furnace is shut');
  ok(f.runUntil(() => !u.data.gate, C.gate.slamMs + 600, calm) < C.gate.slamMs + 600, 'it goes back to plain rolling');
  ok(f.runUntil(() => u.state === S.SPECIAL, C.gate.everyMs, calm) < C.gate.everyMs, 'and opens again within its cycle');
  u.data.brood.push(...Array.from({ length: C.gate.maxOwn }, () => ({ alive: true })));
  const had = u.data.brood.length;
  f.run(C.gate.openMs, calm);
  eq(u.data.brood.length, had, 'at the cap nothing more comes out');
  eq(f.units.errors, 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- the gate comes round to whoever goes around it, and stays open longer without its guns -----------------
{
  const f = fixture(300.5), u = f.u;
  const man = f.soldier('m', 330.5, 60.5);
  man.takeDamage = () => false;
  const pin = () => { idle(u); u.data.brood.length = 0; Object.assign(man, { x: u.x + 2, y: GROUND, z: u.z + 32, vx: 0, vy: 0, vz: 0, state: 'alive' }); };
  const off = () => { const a = Math.atan2(u.x - man.x, u.z - man.z) - u.yaw; return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))); };
  hit(u, 'gunL', 1e5); hit(u, 'gunR', 1e5);
  u.data.gateAt = f.game.now;
  const open = () => { const at = u.data.gateAt; pin(); if (at !== Infinity) u.data.gateAt = at; };
  ok(f.runUntil(() => u.state === S.SPECIAL, 3000, open) < 3000 && off() > 1.2, 'the gate opens with the only defender off its side');
  eq(f.units.bossSnapshot().phase.of, C.gate.openMs + 2 * C.gate.perGunMs, 'two lost guns hold it open longer');
  const x = u.x;
  f.run(4000, pin);
  ok(off() < 0.6 && Math.abs(u.x - x) < 0.5, `it halts and swings the furnace to him (${off().toFixed(2)} rad off)`);
  eq(f.units.errors, 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- tower guns ------------------------------------------------------------------------------------------
{
  const f = fixture(), u = f.u;
  u.data.gateAt = Infinity;
  u.data.salvoAt = Infinity;
  u.yaw = Math.PI / 2;
  const man = f.soldier('m', 350.5, 60.5);
  const pin = () => { Object.assign(u, { x: 400.5, z: 60.5, yaw: Math.PI / 2 }); Object.assign(man, { x: 350.5, y: GROUND, z: 60.5, vx: 0, vy: 0, vz: 0 }); };
  ok(f.runUntil(() => f.custom('aim').length, 6000, pin) < 6000, 'a tower gun lays on a soldier in front');
  ok(f.fx('telegraph').some(row => row[6] === 'shell' && row[4] === C.guns.radius), 'with a ring where the shell will burst');
  eq(man.hp, 100, 'and nobody is hurt yet');
  ok(f.runUntil(() => man.hp < 100, 4000, pin) < 4000, 'staying in the ring costs');
  ok(f.custom('fire').length > 0 && f.fx('shot').some(row => row[1] === u.n && row[8] === 'shell'), 'the shell is drawn from the gun');
  hit(u, 'gunL', 1e5); hit(u, 'gunR', 1e5);
  f.run(1500, pin);
  const aimed = f.custom('aim').length;
  man.hp = 100;
  f.run(7000, pin);
  eq(f.custom('aim').length, aimed, 'without its tower guns it lays on nobody');
  eq(f.units.errors, 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- howitzer --------------------------------------------------------------------------------------------
{
  const f = fixture(), u = f.u;
  idle(u);
  const man = f.soldier('m', 290.5, 60.5);
  man.takeDamage = () => false;
  const pin = () => { u.x = 400.5; u.z = 60.5; man.x = 290.5; man.z = 60.5; u.data.gateAt = Infinity; for (const g of u.data.guns) g.nextAt = Infinity; };
  u.data.salvoAt = f.game.now;
  ok(f.runUntil(() => f.custom('salvo').length, 1500, pin) < 1500, 'the howitzer announces a salvo');
  eq(f.fx('lob').length, 0, 'and elevates before the first shell');
  f.run(C.salvo.windupMs + C.salvo.shells * C.salvo.gapMs + 400, pin);
  const lobs = f.fx('lob').filter(row => row[1] === u.n);
  eq(lobs.length, C.salvo.shells, 'six shells');
  ok(Math.hypot(lobs[0][5] - 290.5, lobs[0][7] - 60.5) < 6, 'the first one for the defender');
  ok(f.fx('telegraph').filter(row => row[6] === 'mortar').length >= C.salvo.shells, 'every impact has its ring');
  hit(u, 'howitzer', 1e5);
  u.data.salvoAt = f.game.now;
  f.run(4000, pin);
  eq(f.fx('lob').filter(row => row[1] === u.n).length, C.salvo.shells, 'shot off, it fires no more');
  eq(f.units.errors, 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- pace, turning, walls --------------------------------------------------------------------------------
{
  const f = fixture(500.5, 30.5), u = f.u;
  idle(u);
  u.yaw = -Math.PI / 2;
  const samples = [], second = Math.round(1000 / TICK_MS);
  const watch = () => { idle(u); samples.push(u.yaw); };
  f.run(16000, watch);
  let x = u.x, z = u.z;
  f.run(5000, watch);
  const march = Math.hypot(u.x - x, u.z - z) / 5;
  ok(march > 2.2 && march < 2.6, `alone it marches (${march.toFixed(2)} m/s)`);
  let worst = 0;
  for (let i = second; i < samples.length; i++) {
    const a = samples[i] - samples[i - second];
    worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(a), Math.cos(a))));
  }
  ok(worst > 0.15 && worst <= 0.3 * (1 + 2 / second), `it comes round at 0.3 rad/s and no faster (${worst.toFixed(3)} in a second)`);
  const guard = f.soldier('g', u.x - 110, u.z);
  guard.takeDamage = () => false;
  const stay = () => { guard.x = u.x - 110; guard.z = u.z; guard.state = 'alive'; idle(u); };
  f.run(6500, stay);
  x = u.x; z = u.z;
  f.run(5000, stay);
  const fight = Math.hypot(u.x - x, u.z - z) / 5;
  ok(fight > 1 && fight < 1.35, `with a defender in reach it rolls at its fighting pace (${fight.toFixed(2)} m/s)`);
  guard.state = 'dead';
  guard.respawnAt = Infinity;
  const wallX = Math.floor(u.x) - 16, walls = [];
  for (let wz = 34; wz <= 82; wz += 4) {
    const placed = f.policy.structures.place('steelwall', { x: wallX, y: GROUND, z: wz }, 0, null, { free: true, instant: true });
    if (placed.ok) walls.push(placed.structure);
  }
  ok(walls.length > 6, 'steel walls placed across its way');
  f.units.nav.configure(f.policy.lines.region(f.world.dimensions), f.policy.lines.objective());
  const t = f.runUntil(() => u.x < wallX - 9, 50000, () => idle(u));
  ok(t < 50000, `it grinds through a line of steel walls (x ${u.x.toFixed(1)}, ${Math.round(t)} ms)`);
  ok(walls.some(s => !f.policy.structures.get(s.id)), 'and they are gone');
  eq(f.units.errors, 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- death -----------------------------------------------------------------------------------------------
{
  const f = fixture(), u = f.u;
  idle(u);
  const killer = f.soldier('k1', 20.5, 10.5), kills = killer.kills;
  u.hp = 200;
  hit(u, 'hull', 5000, killer);
  ok(u.alive && u.state === S.DYING, 'the last blow starts the death sequence');
  ok(f.run(400) ?? f.custom('collapse').length, 'and is announced');
  f.run(C.die.gunsAt.at(-1) + 200);
  eq(f.units.bossSnapshot().parts.map(p => p.alive), [false, false, false], 'its guns blow one after the other');
  ok(f.fx('boom').filter(row => row[5] === 'core').length >= 6, 'explosions walk over the hull');
  hit(u, 'core', 1e6, killer);
  ok(u.alive, 'nothing shortens it');
  ok(f.runUntil(() => !u.alive, C.die.ms) < C.die.ms, 'then it is gone');
  eq(killer.kills, kills + 1, 'the shooter gets the kill');
  eq(f.units.bossSnapshot(), null, 'and the boss bar clears');
  eq(f.units.errors, 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

console.log(`invasion basilica: ${checks} checks passed`);
