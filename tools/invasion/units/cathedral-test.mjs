// CATHEDRAL on a synthetic map: closed heart, knees, blasts that miss the knees, kneel windows, staged death,
// stomp with its shockwave, independent turrets, mites, march and fighting pace, turn rate, walking through walls.
//   node tools/invasion/units/cathedral-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { CATHEDRAL as C } from '../../../server/modes/conquest/invasion/units/behaviors/cathedral.js';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 48, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'center', x: x + 100, z: 52, w: 16, d: 14 }],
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
    broadcast: snap => { events.push(...snap.events); game.lastSnapshot = snap; } });
  const policy = game.mode.policy;
  const run = (ms, each = null) => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) { each?.(); game.step(TICK_MS); } };
  const runUntil = (test, ms, each = null) => { let t = 0; while (t < ms && !test()) { each?.(); game.step(TICK_MS); t += TICK_MS; } return t; };
  const soldier = (id, x, z) => {
    game.addClient(id, id);
    const p = game.entities.get(id);
    Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
    return p;
  };
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  return { game, world, policy, units: policy.units, events, run, runUntil, soldier, fx };
}

const KNEES = ['kneeFL', 'kneeFR', 'kneeRL', 'kneeRR'], GUNS = ['turretFL', 'turretFR', 'turretRL', 'turretRR'];
const hit = (u, zone, amount, attacker = null, { cls = 'explosive', weapon = 'rocket', point = null } = {}) => {
  const before = u.hp;
  u.body.markHit(zone, point, cls).takeDamage(amount, false, attacker, weapon);
  return before - u.hp;
};
const shot = (u, zone, amount) => hit(u, zone, amount, null, { cls: 'small', weapon: 'rifle' });
const fxOf = u => u.body.lastDamage.unitFx ?? null;

// --- the signature: knees -> kneel -> heart, three windows, staged death -----------------------------
{
  const f = fixture();
  f.run(100);
  const u = f.units.spawn('cathedral', 390.5, GROUND, 60.5, { force: true });
  // Keep stomps and mites out of this part.
  const calm = () => { u.data.stompAt = Infinity; u.data.miteAt = Infinity; };
  calm();
  eq(shot(u, 'heart', 5000), 0, 'the closed heart takes nothing');
  eq(fxOf(u), 'block', 'and the hit reads BLOCKED');
  eq(shot(u, 'hull', 5000), 0, 'the hull takes nothing from bullets');
  eq(KNEES.map(id => u.partHp[id]), [2400, 2400, 2400, 2400], 'nor do its knees');

  eq(hit(u, 'turretFL', 600), 0, 'a turret hit leaves the boss bar alone');
  eq(fxOf(u), 'part', 'a hit that wears a part down reads as a part hit');
  ok(u.partHp.turretFL < 1400 && u.partHp.turretFL > 0, 'and wears the turret down');
  let boss = f.units.bossSnapshot();
  eq(boss.parts.find(p => p.id === 'turretFL').hp, Math.round(u.partHp.turretFL / 1400 * 100) / 100, 'the boss bar carries the part health');
  eq(boss.cores, [{ id: 'heart', status: 'armored', left: 4 }], 'the heart is armored by the four knees');
  hit(u, 'turretFL', 5000);
  boss = f.units.bossSnapshot();
  eq([boss.name, boss.hp, boss.maxHp, boss.parts.length], ['CATHEDRAL', 14000, 14000, 8], 'boss bar data');
  eq(boss.parts.filter(p => !p.alive).map(p => [p.id, p.hp]), [['turretFL', 0]], 'the lost turret shows in bossSnapshot');

  for (const knee of KNEES.slice(0, 3)) { hit(u, knee, 20000); eq(u.state, S.STAGGER, `${knee} staggers it`); }
  f.run(3000, calm);
  ok(u.state !== S.SPECIAL, 'three knees are not enough to kneel');
  eq(shot(u, 'heart', 5000), 0, 'and the heart stays closed');
  ok(u.partHp[KNEES[3]] === 2400, 'the last knee is untouched');
  hit(u, KNEES[3], 20000);
  boss = f.units.bossSnapshot();
  eq(boss.parts.filter(p => KNEES.includes(p.id) && p.alive).length, 0, 'all knee pips are out');
  ok(boss.cores[0].status === 'closed' && boss.cores[0].left === 0, 'the heart is shut until it kneels, no longer armored');
  eq(boss.hp, 14000, 'knees took nothing off the bar');
  ok(f.runUntil(() => u.state === S.SPECIAL, 4000, calm) < 4000, 'it kneels after the last knee');
  eq(shot(u, 'heart', 500), 0, 'the doors need a moment to open');
  f.run(1100, calm);
  eq(f.units.bossSnapshot().cores[0].status, 'exposed', 'kneeling opens the heart');
  const { phase } = f.units.bossSnapshot();
  ok(phase.id === 'heart' && phase.of === C.kneel.ms && phase.ms < C.kneel.ms - 900 && phase.share === 1, 'the boss bar carries the window');
  ok(hit(u, 'heart', 500) === 1500, 'the open heart is a x3 weak point');
  eq(fxOf(u), 'weak', 'and reads as a weak point hit');
  eq(shot(u, 'hull', 5000), 0, 'bullets on the plating still do nothing');
  ok(Math.abs(hit(u, 'hull', 500) - 300) < 1, 'a blast on the plating reaches the open heart at 60 %');
  hit(u, 'heart', 1e6);
  ok(u.alive && Math.abs(u.hp - 9800) < 1, `one window takes 30 % at most (hp ${u.hp})`);
  f.run(300, calm);
  ok(u.state === S.IDLE, 'the doors slam at once and stay shut while it gets up');
  ok(f.runUntil(() => u.state !== S.SPECIAL, 2500, calm) < 2500, 'then the doors slam and it rises');
  eq(shot(u, 'heart', 1e6), 0, 'and the heart is closed again');
  f.run(C.kneel.standUpMs, calm);
  eq(f.units.bossSnapshot().phase?.id, 'march', 'and the boss bar counts down to the next one');
  f.run(3000, calm);
  ok(u.state !== S.SPECIAL, 'it stays up for a while');

  u.data.kneelAt = f.game.now;
  ok(f.runUntil(() => u.state === S.SPECIAL, 4000, calm) < 4000, 'later it kneels again');
  f.run(1100, calm);
  hit(u, 'heart', 1e6);
  ok(Math.abs(u.hp - 5600) < 1, `second window (hp ${u.hp})`);
  for (const which of ['third', 'fourth']) {
    f.runUntil(() => u.state !== S.SPECIAL, 2500, calm);
    f.run(2200, calm);
    u.data.kneelAt = f.game.now;
    ok(f.runUntil(() => u.state === S.SPECIAL, 4000, calm) < 4000, `${which} kneel`);
    f.run(1100, calm);
    if (which === 'third') hit(u, 'heart', 1e6);
  }
  const killer = f.soldier('k1', 20.5, 10.5);
  const kills = killer.kills;
  hit(u, 'heart', 1e6, killer);
  ok(u.alive && u.state === S.DYING, 'the last blow starts the collapse');
  f.run(C.dieMs - 500);
  ok(u.alive && u.state === S.DYING, 'it takes its time to fall');
  hit(u, 'heart', 1e6, killer);
  ok(u.alive, 'nothing shortens the collapse');
  ok(f.runUntil(() => !u.alive, 2500) < 2500, 'then it is gone');
  eq(killer.kills, kills + 1, 'the heart shooter gets the kill');
  eq(f.units.bossSnapshot(), null, 'and the boss bar clears');
  eq(f.units.errors, 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- rockets and support calls that miss the knees -------------------------------------------------------
{
  const f = fixture();
  f.run(100);
  const u = f.units.spawn('cathedral', 390.5, GROUND, 60.5, { force: true });
  u.yaw = 0;
  const near = (x, z) => ({ point: [390.5 + x, GROUND + 6, 60.5 + z] });
  eq(hit(u, 'hull', 400, null, near(7, -7)), 0, 'a rocket on the hull leaves the boss bar alone');
  eq(KNEES.map(id => Math.round(u.partHp[id])), [2400, 2160, 2400, 2400], 'and hurts the knee nearest to where it burst');
  hit(u, null, 1000, null, { weapon: 'lance' });
  eq(Math.round(u.partHp.kneeFR), 1560, 'a lance without a point goes into the weakest knee');
  hit(u, 'legRL', 300, null, { cls: 'fire', weapon: 'napalm', ...near(-7, 7) });
  eq(Math.round(u.partHp.kneeRL), 2295, 'fire counts for less');
  const caller = f.soldier('caller', 20.5, 10.5);
  const before = KNEES.reduce((sum, id) => sum + u.partHp[id], 0);
  for (let i = 0; i < 16; i++) hit(u, 'hull', 420, caller, { weapon: 'airstrike', ...near(-7, -7) });
  const taken = before - KNEES.reduce((sum, id) => sum + u.partHp[id], 0);
  ok(Math.abs(taken - 3000) < 1, `one airstrike moves a knee and a quarter at most (${Math.round(taken)})`);
  ok(u.parts && KNEES.filter(id => u.partHp[id] <= 0).length === 1, 'it breaks one knee and no more');
  eq(u.hp, 14000, 'and none of it came off the bar');
  eq(f.units.errors, 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- kneeling, the heart follows the defenders ----------------------------------------------------------
{
  const f = fixture();
  f.run(100);
  const u = f.units.spawn('cathedral', 390.5, GROUND, 60.5, { force: true });
  const man = f.soldier('m', 370.5, 60.5);
  man.takeDamage = () => false;
  let angle = 0;
  const pin = () => {
    u.data.stompAt = u.data.miteAt = Infinity;
    for (const id of GUNS) if (u.partHp[id] > 0) f.units.api.hurtPart(u, id, 1e6);
    Object.assign(man, { x: u.x - Math.sin(angle) * 22, y: GROUND, z: u.z - Math.cos(angle) * 22, vx: 0, vy: 0, vz: 0, state: 'alive' });
  };
  angle = u.yaw;
  for (const knee of KNEES) hit(u, knee, 1e5);
  ok(f.runUntil(() => u.state === S.SPECIAL, 6000, pin) < 6000, 'it kneels');
  const off = () => Math.abs(Math.atan2(Math.sin(angle - u.yaw), Math.cos(angle - u.yaw)));
  f.run(6000, pin);
  angle += Math.PI;
  ok(off() > 2.5, 'late in the window he is behind it');
  f.run(5200, pin);
  ok(u.state === S.SPECIAL && off() < 0.5, `and it has come round to him (${off().toFixed(2)} rad off)`);
  eq(f.units.errors, 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- pace and turning -------------------------------------------------------------------------------------
{
  const f = fixture();
  f.run(100);
  const u = f.units.spawn('cathedral', 398.5, GROUND, 30.5, { force: true });
  const calm = () => { u.data.stompAt = Infinity; u.data.miteAt = Infinity; };
  calm();
  f.units.nav.configure(f.policy.lines.region(f.world.dimensions), f.policy.lines.objective());
  // Nobody alive near it: it marches. It starts facing away from the post, so it first has to come round.
  u.yaw = -Math.PI / 2;
  const samples = [], second = Math.round(1000 / TICK_MS);
  const watch = () => { calm(); samples.push(u.yaw); };
  f.run(14000, watch);
  let x = u.x, z = u.z;
  f.run(5000, watch);
  const march = Math.hypot(u.x - x, u.z - z) / 5;
  ok(march > 2.2 && march < 2.6, `alone it marches (${march.toFixed(2)} m/s)`);
  // Over any second: a unit far from everyone is stepped at half rate, with twice the dt.
  let worst = 0;
  for (let i = second; i < samples.length; i++) {
    const a = samples[i] - samples[i - second];
    worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(a), Math.cos(a))));
  }
  ok(worst > 0.2 && worst <= 0.35 * (1 + 2 / second), `it comes round at 0.35 rad/s and no faster (${worst.toFixed(3)} in a second)`);
  const guard = f.soldier('g', u.x - 110, u.z);
  guard.takeDamage = () => false;
  const stay = () => { guard.x = u.x - 110; guard.z = u.z; guard.state = 'alive'; calm(); };
  f.run(6000, stay);
  x = u.x; z = u.z;
  f.run(5000, stay);
  const fight = Math.hypot(u.x - x, u.z - z) / 5;
  ok(fight > 0.8 && fight < 1.1, `with a defender in reach it walks at its fighting pace (${fight.toFixed(2)} m/s)`);
  eq(f.units.errors, 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- stomp: a readable windup, the impact, and a shockwave a jump beats --------------------------------
{
  const f = fixture();
  f.run(100);
  const u = f.units.spawn('cathedral', 392.5, GROUND, 60.5, { force: true });
  for (const id of GUNS) hit(u, id, 1e5);
  u.data.miteAt = Infinity;
  u.data.stompAt = f.game.now;
  const close = f.soldier('a', 384.5, 63.5), grounded = f.soldier('b', 365.5, 63.5), jumper = f.soldier('c', 365.5, 57.5);
  const pin = () => {
    for (const [p, x, y, z] of [[close, 384.5, GROUND, 63.5], [grounded, 365.5, GROUND, 63.5], [jumper, 365.5, GROUND + 1.3, 57.5]]) {
      Object.assign(p, { x, y, z, vx: 0, vy: 0, vz: 0 });
    }
  };
  ok(f.runUntil(() => u.state === S.WINDUP, 1500, pin) < 1500, 'an enemy in front starts a stomp');
  const began = f.game.now, at = { ...u.data.stomp };
  const windup = f.runUntil(() => u.state === S.ATTACK, 3000, pin);
  ok(windup > 1300, `the windup is long enough to react (${Math.round(windup)} ms)`);
  eq([close.hp, grounded.hp, jumper.hp], [100, 100, 100], 'nobody is hurt during the windup');
  ok(f.fx('telegraph').some(row => row[6] === 'stomp' && row[4] === C.stomp.radius), 'the impact ring is telegraphed');
  ok(Math.abs(at.x - u.x) < 12 && Math.abs(at.z - u.z) < 12 && f.game.now > began, 'the ring lies at a front foot');
  f.runUntil(() => close.hp < 100, 1000, pin);
  ok(close.hp < 100, 'the impact hits whoever stayed in the ring');
  eq(grounded.hp, 100, 'the shockwave has not reached the far soldier yet');
  f.run(2400, pin);
  ok(grounded.hp < 100, 'then the shockwave hits a soldier standing on the ground');
  eq(jumper.hp, 100, 'and passes under one who jumped');
  ok(f.fx('telegraph').some(row => row[4] === C.stomp.wave.radius), 'the shockwave is drawn as a ring');
  eq(f.units.errors, 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

// --- turrets fire on their own and stop when shot off; mites come out of the belly; walls do not hold it --
{
  const f = fixture();
  f.run(100);
  const u = f.units.spawn('cathedral', 390.5, GROUND, 60.5, { force: true });
  u.data.stompAt = Infinity;
  u.data.miteAt = Infinity;
  const north = f.soldier('n', 390.5, 20.5), south = f.soldier('s', 390.5, 105.5);
  for (const p of [north, south]) p.takeDamage = () => false;
  const pin = () => { u.x = 390.5; u.z = 60.5; north.x = 390.5; north.z = 20.5; south.x = 390.5; south.z = 105.5; };
  const aimed = f.runUntil(() => f.fx('custom').some(row => row[1] === u.n && row[3] === 'aim'), 5000, pin);
  ok(aimed < 5000, 'a turret announces its target');
  f.run(C.turrets.aimMs - 200, pin);
  eq(f.fx('shot').length, 0, 'and swings onto it before the first bolt');
  f.run(7000, pin);
  const shots = f.fx('shot').filter(row => row[1] === u.n);
  const zs = shots.map(row => row[4]);
  ok(shots.length >= 12, `the turrets fire (${shots.length} bolts)`);
  ok(zs.some(z => z < 60) && zs.some(z => z > 61), 'from both flanks');
  for (const id of GUNS) hit(u, id, 1e5);
  f.run(4500, pin);
  const before = f.fx('shot').length;
  f.run(4000, pin);
  eq(f.fx('shot').length, before, 'without turrets it does not shoot');

  u.data.miteAt = f.game.now;
  ok(f.runUntil(() => u.state === S.SPECIAL2, 1500, pin) < 1500, 'it opens the belly hatch');
  f.run(C.mites.ms + 300, pin);
  ok(f.units.countOf('mite') >= 3, `and coughs out mites (${f.units.countOf('mite')})`);
  for (const m of f.units.list()) if (m.type === 'mite') f.units.kill(m, { silent: true });
  u.data.miteAt = Infinity;
  north.state = south.state = 'dead';
  north.respawnAt = south.respawnAt = Infinity;

  const walls = [];
  for (let z = 50; z <= 66; z += 4) {
    const placed = f.policy.structures.place('steelwall', { x: 374, y: GROUND, z }, 0, null, { free: true, instant: true });
    ok(placed.ok, `steel wall placed: ${placed.reason}`);
    walls.push(placed.structure);
  }
  f.units.nav.configure(f.policy.lines.region(f.world.dimensions), f.policy.lines.objective());
  const t = f.runUntil(() => u.x < 366, 45000, () => { u.data.stompAt = Infinity; u.data.miteAt = Infinity; });
  ok(t < 45000, `it walks through a line of steel walls (x ${u.x.toFixed(1)}, ${Math.round(t)} ms)`);
  ok(walls.some(s => !f.policy.structures.get(s.id)), 'and they are gone');
  eq(f.units.errors, 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
}

console.log(`invasion cathedral: ${checks} checks passed`);
