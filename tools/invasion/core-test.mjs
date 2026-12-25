// Invasion server core on a synthetic map: units spawn, navigate and take
// zone damage, walls block and break, posts fall, snapshots roundtrip.
//   node tools/invasion/core-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS, parseBuyFrame } from '../../server/protocol/admission.js';
import { holdTickDeltas, mergeHeldDeltas } from '../../server/protocol/tick-backlog.js';
import { fireMountedRay } from '../../server/sim/combat.js';
import { InvasionPolicy } from '../../server/modes/conquest/invasion/policy.js';
import { composeWave } from '../../server/modes/conquest/invasion/director.js';
import { combatDamage } from '../../shared/combat-balance.js';
import { CONQUEST_VARIANTS } from '../../shared/conquest-contract.js';
import { parseInvasionAction, formatInvasionAction } from '../../shared/invasion/actions.js';
import { INVASION_RULES } from '../../shared/invasion/rules.js';
import { UNIT_DEFS } from '../../shared/invasion/units/index.js';
import { ARMOR_FACTOR, UNIT_STATE, decodeUnit } from '../../shared/invasion/wire.js';
import { mulberry32 } from '../../shared/noise.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const near = (actual, expected, message, eps = 0.5) => ok(Math.abs(actual - expected) <= eps, `${message}: ${actual} vs ${expected}`);

const SX = 420, SY = 40, SZ = 120, GROUND = 2;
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
  const events = [], frames = [];
  const world = makeWorld();
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
    broadcast: snap => { events.push(...snap.events); if (snap.units) frames.push(snap.units); game.lastSnapshot = snap; } });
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
  return { game, world, policy, units: policy.units, events, frames, run, runUntil, soldier, fx };
}
const clear = f => { for (const u of f.units.list()) f.units.kill(u, { silent: true }); };

// --- contract, actions, director ------------------------------------------------------
{
  ok(CONQUEST_VARIANTS.includes('invasion'), 'variant registered');
  for (const text of ['inv:ready', 'inv:build:wall:310:2:60:0', 'inv:repair:s3', 'inv:sell:s3', 'inv:call:lance:300:2:60:64', 'inv:debug:wave:6']) {
    eq(formatInvasionAction(parseInvasionAction(text)), text, text);
    ok(parseBuyFrame({ t: 'buy', weapon: text }), `admission accepts ${text}`);
  }
  eq(parseInvasionAction('inv:build:wall:310:2:60:9'), null, 'bad facing refused');
  for (let wave = 1; wave <= INVASION_RULES.waves; wave++) {
    const list = composeWave(wave, 2, mulberry32(wave));
    ok(list.length > 0, `wave ${wave} buys units`);
    ok(list.every(id => { const def = UNIT_DEFS.find(d => d.id === id); return def && (def.unlockWave <= wave || def.boss || id === 'abbot'); }), `wave ${wave} respects unlocks`);
    for (const def of UNIT_DEFS) if (def.unlockWave === wave && !def.boss && def.id !== 'abbot') ok(list.includes(def.id), `wave ${wave} shows ${def.id}`);
  }
  ok(composeWave(6, 1, mulberry32(1)).includes('abbot'), 'miniboss on wave 6');
  ok(composeWave(12, 1, mulberry32(1)).includes('cathedral'), 'boss on wave 12');
}

const f = fixture();
const { game, policy, units } = f;
ok(policy instanceof InvasionPolicy, 'the invasion variant builds InvasionPolicy');
eq(game.mode.variant, 'invasion');
eq(policy.weather.tuple ?? null, null, 'weather is off');

// --- units spawn and walk to the post -------------------------------------------------
{
  const u = units.spawn('acolyte', 345.5, GROUND, 60.5);
  ok(u && u.alive && u.id.startsWith('choir:'), 'a unit spawns');
  const post = policy.lines.objective();
  const t = f.runUntil(() => Math.hypot(u.x - post.x, u.z - post.z) < 8, 30000);
  ok(t < 30000, `the unit reaches the post (x ${u.x.toFixed(1)} z ${u.z.toFixed(1)})`);
  near(u.y, GROUND, 'it stays on the ground', 1.1);
  clear(f);
}

// --- zones, armour, explosives, parts --------------------------------------------------
let shooter;
{
  shooter = f.soldier('h1', 40.5, 110.5);
  eq(policy.teamFor(shooter), 'alpha', 'humans defend as alpha');
  policy.setLobbyTeam(shooter, 'bravo');
  eq(policy.teamFor(shooter), 'alpha', 'lobby team changes stay alpha');
  Object.assign(shooter, { x: 40.5, y: GROUND, z: 110.5, state: 'alive', hp: 100, spawnProtected: false, spawnProtectedUntil: 0 });
  const def = UNIT_DEFS.find(d => d.armor === 'heavy' && d.zones.some(z => z.weak) && !d.boss);
  const weak = def.zones.find(z => z.weak);
  const u = units.spawn(def.id, 360.5, GROUND, 60.5, { force: true });
  let before = u.hp;
  u.body.markHit(null, null, 'small').takeDamage(100, false, shooter, 'test');
  near(before - u.hp, 100 * ARMOR_FACTOR.heavy, `${def.id}: armour cuts bullets`);
  before = u.hp;
  u.body.markHit(null, null, 'explosive').takeDamage(100, false, shooter, 'rocket');
  near(before - u.hp, 100, `${def.id}: explosives ignore armour`);
  before = u.hp;
  u.body.markHit(weak.id, null, 'small').takeDamage(40, false, shooter, 'test');
  near(before - u.hp, 40 * weak.weak, `${def.id}: the weak zone multiplies and ignores armour`);
  clear(f);

  // A real ray through the combat path lands on a zone of an acolyte's back and front.
  const a = units.spawn('acolyte', 360.5, GROUND, 60.5, { yaw: 0 });
  a.body.record(game.now);
  shooter.bot = true; // no lag rewind
  const ctx = game.contexts.combat, weapon = { damage: 20, cls: 'small', range: 100, key: 'test' };
  before = a.hp;
  const core = fireMountedRay(shooter, [360.5, GROUND + 1.34, 55.5], [0, 0, 1], weapon, ctx);
  eq(core.victimId, a.id, 'hitscan finds the unit');
  near(before - a.hp, combatDamage(20) * 2.5, 'the chest core is the weak zone', 1.5);
  before = a.hp;
  fireMountedRay(shooter, [360.5, GROUND + 0.5, 55.5], [0, 0, 1], weapon, ctx);
  near(before - a.hp, combatDamage(20), 'the legs take plain damage', 1.5);
  const supply = policy.economy.supply, kills = shooter.kills;
  fireMountedRay(shooter, [360.5, GROUND + 0.5, 55.5], [0, 0, 1], { ...weapon, damage: 900 }, ctx);
  ok(!a.alive, 'a lethal hit kills the unit');
  eq(shooter.kills, kills + 1, 'kill credit');
  eq(policy.economy.supply, supply + a.def.supply, 'the kill pays supply');
  f.run(TICK_MS * 2);
  const kill = f.events.find(e => e.kind === 'kill' && e.victim === a.id);
  ok(kill && kill.vtype === 'acolyte' && kill.killer === 'h1', 'the kill event names the unit');
  ok(f.fx('death').some(row => row[1] === a.n), 'a death effect goes out');

  const partDef = UNIT_DEFS.find(d => !d.boss && d.zones.some(z => z.hp));
  const zone = partDef.zones.find(z => z.hp), bit = partDef.zones.filter(z => z.hp).indexOf(zone);
  const p = units.spawn(partDef.id, 360.5, partDef.nav === 'air' ? 20 : GROUND, 40.5, { force: true });
  p.body.markHit(zone.id, null, 'explosive').takeDamage(zone.hp / (zone.weak ?? 1) + 5, false, shooter, 'rocket');
  ok((p.parts >> bit) & 1, `${partDef.id}: destroying ${zone.id} sets its bit`);
  clear(f);

  // Splash and fire reach units through the shared target set.
  const s = units.spawn('acolyte', 360.5, GROUND, 80.5);
  before = s.hp;
  units.api.explode(360.5, GROUND + 1, 82.5, { radius: 6, damage: 40, owner: shooter, weapon: 'frag' });
  ok(s.hp < before, 'splash damage reaches units');
  clear(f);
  const b = units.spawn('acolyte', 360.5, GROUND, 80.5);
  b.body.burn = { owner: shooter, remaining: 2, elapsed: 0 };
  before = b.hp;
  f.run(700);
  ok(b.hp < before, 'afterburn ticks on units');
  clear(f);
}

// --- units hurt soldiers -----------------------------------------------------------------
{
  const victim = f.soldier('h2', 352.5, 100.5);
  const u = units.spawn('acolyte', 360.5, GROUND, 100.5);
  units.api.hitscan(u, { to: [victim.x, victim.y + 1.1, victim.z], damage: 30 });
  ok(victim.hp < 100, 'a unit bolt hurts a soldier');
  victim.hp = 5;
  units.api.hitscan(u, { to: [victim.x, victim.y + 1.1, victim.z], damage: 60 });
  eq(victim.state, 'dead', 'and kills him');
  f.run(TICK_MS * 2);
  const kill = f.events.find(e => e.kind === 'kill' && e.victim === 'h2');
  ok(kill && kill.killer === u.id && kill.ktype === 'acolyte', 'the death event names the unit');
  ok(f.events.some(e => e.kind === 'hit' && e.victim === 'h2' && e.from), 'the hit event has a direction');
  victim.respawnAt = Infinity;
  clear(f);
}

// --- a wall blocks, takes hits, breaks ------------------------------------------------------
{
  // A 16 m corridor west of the spawn, closed by four WALL segments.
  for (let x = 318; x <= 350; x++) for (let y = GROUND; y < GROUND + 7; y++) {
    for (let z = 0; z < 52; z++) f.world.setBlock(x, y, z, 1);
    for (let z = 68; z < SZ; z++) f.world.setBlock(x, y, z, 1);
  }
  const walls = [];
  for (let i = 0; i < 4; i++) {
    const placed = policy.structures.place('wall', { x: 334, y: GROUND, z: 54 + i * 4 }, 0, null, { free: true, instant: true });
    ok(placed.ok, `wall ${i} placed: ${placed.reason}`);
    walls.push(placed.structure);
  }
  ok(f.world.getBlock(334, GROUND, 55) !== 0, 'a wall is voxels');
  ok(policy.structures.blockingAt(334.5, 55.5), 'and blocks its column');
  units.nav.configure(policy.lines.region(f.world.dimensions), policy.lines.objective());
  const u = units.spawn('acolyte', 345.5, GROUND, 60.5);
  f.run(9000);
  ok(u.x > 334.5, `the wall holds the unit (x ${u.x.toFixed(1)})`);
  ok(walls.some(s => s.hp < s.maxHp), 'the unit hits the wall');
  const s = walls.reduce((a, b) => (b.hp < a.hp ? b : a));
  policy.structures.damage(s.id, s.hp - s.maxHp * 0.5, null);
  eq(s.stage, 1, 'below 66 % the wall cracks');
  policy.structures.damage(s.id, s.hp - s.maxHp * 0.2, null);
  eq(s.stage, 2, 'below 33 % it is ruined');
  policy.structures.repair(s.id, s.maxHp, null);
  eq(s.stage, 0, 'repair restores it');
  for (const wall of walls) policy.structures.damage(wall.id, wall.hp, u);
  eq(policy.structures.list().length, 0, 'at 0 hp the walls collapse');
  f.run(TICK_MS * 2);
  ok(f.fx('breach').length >= 4, 'collapses emit breach');
  ok(f.fx('wall').some(row => row[2] === 3), 'and their stage');
  const t = f.runUntil(() => u.x < 326, 25000);
  ok(t < 25000, `the unit walks through the breach (x ${u.x.toFixed(1)})`);
  clear(f);
}

// --- build, repair, sell, debug gate -------------------------------------------------------------
{
  const builder = f.soldier('h3', 300.5, 40.5);
  policy.economy.set(1000);
  ok(game.mode.purchase('h3', 'inv:build:sandbags:304:2:40:0'), 'a build action is handled');
  eq(policy.economy.supply, 940, 'and paid from team supply');
  const s = policy.structures.list()[0];
  ok(s && s.kind === 'sandbags', 'the structure stands');
  policy.structures.damage(s.id, 300, null);
  ok(game.mode.purchase('h3', `inv:repair:${s.id}`), 'repair is handled');
  eq(s.hp, s.maxHp, 'and restores it');
  ok(game.mode.purchase('h3', `inv:sell:${s.id}`), 'sell is handled');
  eq(policy.structures.list().length, 0, 'and removes it');
  game.mode.purchase('h3', 'inv:debug:supply:99999');
  ok(policy.economy.supply < 2000, 'debug actions are off without INVASION_DEBUG');
  f.run(TICK_MS * 2);
  ok(f.fx('refused').some(row => row[1] === 'h3' && row[2] === 'debug'), 'a refusal is reported');
  policy.debugEnabled = true;
  game.mode.purchase('h3', 'inv:debug:supply:4321');
  eq(policy.economy.supply, 4321, 'debug supply');
  policy.debugEnabled = false;
  builder.state = 'dead';
  builder.respawnAt = Infinity;
}

// --- snapshot and wire ---------------------------------------------------------------------------
{
  shooter.state = 'dead';
  shooter.respawnAt = Infinity;
  const u = units.spawn('acolyte', 380.5, GROUND, 20.5);
  f.frames.length = 0;
  f.run(TICK_MS * 7);
  ok(f.frames.length >= 2 && f.frames.length <= 3, `unit frames every ${INVASION_RULES.snapshot.everyTicks} ticks (${f.frames.length} in 7)`);
  const frame = JSON.parse(JSON.stringify(f.frames.at(-1)));
  const row = decodeUnit(frame.rows.find(r => r[0] === u.n));
  eq(row.id, u.id);
  eq(row.code, u.code);
  near(row.x, u.x, 'wire x', 0.5);
  near(row.z, u.z, 'wire z', 0.5);
  const inv = game.lastSnapshot.match.conquest.invasion;
  eq([inv.waves, inv.phase, inv.front, inv.lines.length, inv.hostiles.alive], [12, 'build', 1, 3, 1], 'match.conquest.invasion');
  ok(inv.calls.lance.cost === 450 && Number.isFinite(inv.supply), 'calls and supply ride the match state');

  // A dropped unit frame rides the next tick that has none.
  const held = holdTickDeltas(null, { t: 'tick', events: [], blocks: [], units: frame });
  eq(mergeHeldDeltas(held, { t: 'tick', events: [], blocks: [] }).units, frame, 'the backlog keeps the dropped unit frame');
  clear(f);
}

// --- support calls --------------------------------------------------------------------------------
{
  const caller = f.soldier('h4', 300.5, 90.5);
  policy.economy.set(5000);
  const u = units.spawn('acolyte', 392.5, GROUND, 100.5);
  u.behavior = { update() {} };
  ok(game.mode.purchase('h4', 'inv:call:lance:392:2:100:0'), 'a support call is handled');
  eq(policy.economy.supply, 4550, 'and paid');
  f.run(4200);
  ok(!u.alive, 'the lance kills what stands under it');
  caller.state = 'dead';
  caller.respawnAt = Infinity;
  clear(f);
}

// --- the post falls, the front moves ----------------------------------------------------------------
{
  for (const p of game.entities.values()) { p.state = 'dead'; p.respawnAt = Infinity; }
  const post = policy.lines.objective();
  for (let i = 0; i < 12; i++) units.spawn('mite', post.x + (i % 4) - 2, GROUND, post.z + Math.floor(i / 4) - 1);
  for (const u of units.list()) u.behavior = { update() {} };
  f.run(2000);
  eq(policy.lines.get(1).state, 'contested', 'units on the post contest it');
  const t = f.runUntil(() => policy.lines.front === 2, 40000);
  ok(t < 40000, 'the post falls');
  eq(policy.lines.get(1).state, 'lost');
  eq(policy.flags.find(flag => flag.id === 'E').owner, 'bravo', 'its flag turns');
  ok(f.fx('line').some(row => row[1] === 1 && row[2] === 'lost'), 'the loss is announced');
  eq(policy.hqPool(shooter), lines[1].deploy, 'soldiers deploy behind the new front');
  clear(f);

  // Reclaim in the build phase.
  const hero = f.soldier('h5', 290.5, 60.5);
  ok(f.runUntil(() => policy.lines.front === 1, 20000) < 20000, 'a soldier retakes the lost post between waves');
  hero.state = 'dead';
  hero.respawnAt = Infinity;
}

// --- waves end in victory or defeat -----------------------------------------------------------------
{
  const w = fixture();
  w.soldier('v1', 20.5, 10.5);
  w.run(100);
  w.policy.waves.jump(INVASION_RULES.waves, w.game.now);
  w.policy.waves.queue = [];
  // The battleship has a test of its own (x-flagship-test.mjs).
  w.policy.extras.module('flagship').skip();
  w.run(300);
  w.policy.invasionAction(w.game.entities.get('v1'), { type: 'x', id: 'encore', verb: 'vote', args: ['home'] });
  w.run(1700);
  eq([w.policy.phase, w.policy.matchWinner, w.policy.waves.phase], ['post', 'alpha', 'victory'], 'clearing wave 12 wins');
  const d = fixture();
  d.run(100);
  for (const line of d.policy.lines.lines) line.state = 'lost';
  d.run(100);
  eq([d.policy.phase, d.policy.matchWinner, d.policy.waves.phase], ['post', 'bravo', 'defeat'], 'losing every line is defeat');
  eq(units.errors + w.units.errors + d.units.errors, 0, 'no behavior threw');
}

// --- the unit toolbox (units/api.js) ----------------------------------------------------------------
{
  const M = fixture();
  M.run(100);
  const api = M.units.api, place = (kind, x, z) => {
    const placed = M.policy.structures.place(kind, { x, y: GROUND, z }, 0, null, { free: true, instant: true });
    ok(placed.ok, `${kind} placed: ${placed.reason}`);
    return placed.structure;
  };
  const still = (type, x, z, y = GROUND) => {
    const u = M.units.spawn(type, x, y, z, { force: true, yaw: Math.PI / 2 });
    u.behavior = { update() {} };
    return u;
  };
  const done = u => M.runUntil(() => !u.motion, 8000) < 8000;

  let wall = place('sandbags', 334, 58);
  let u = still('mite', 337.5, 59.5);
  ok(api.tryClimb(u, { maxHeight: 3 }) && u.state === UNIT_STATE.CLIMB, 'a climb starts at sandbags');
  ok(done(u) && u.x < 334, `and ends behind them (x ${u.x.toFixed(1)})`);
  clear(M);
  M.policy.structures.remove(wall.id);

  wall = place('wall', 334, 58);
  u = still('hound', 338.5, 59.5);
  ok(!api.tryClimb(u, { maxHeight: 1 }), 'a wall is too high for a low climber');
  ok(api.leapOver(u, { maxHeight: 6, range: 14 }) && u.state === UNIT_STATE.JUMP, 'a leap over the wall starts');
  let peak = u.y;
  M.runUntil(() => { peak = Math.max(peak, u.y); return !u.motion; }, 6000);
  ok(u.x < 334 && peak > GROUND + 3, `and lands behind it (x ${u.x.toFixed(1)}, peak ${peak.toFixed(1)})`);
  clear(M);
  u = still('deacon', 340.5, 59.5);
  ok(api.hop(u, [328.5, GROUND, 59.5], { maxHeight: 9 }) && done(u) && u.x < 331, 'a jetpack hop crosses the wall');
  clear(M);

  const walls = [wall, place('wall', 334, 54), place('wall', 334, 62)];
  u = still('plowshare', 349.5, 60.5);
  ok(api.charge(u, { x: 326, z: 60.5, windupMs: 200, speed: 15, width: 12, structureDamage: 500, stunMs: 1500 }), 'a charge starts');
  ok(M.runUntil(() => u.state === UNIT_STATE.STAGGER, 8000) < 8000, 'it ends stunned');
  ok(walls.filter(s => s.hp < s.maxHp).length >= 2, 'and hit several wall segments at once');
  ok(api.staggered(u, 0.02), 'staggered() holds the unit');
  clear(M);
  for (const s of walls) M.policy.structures.remove(s.id);

  const a = still('acolyte', 360.5, 30.5), b = still('acolyte', 362.5, 30.5);
  api.explode(361.5, GROUND + 1, 30.5, { radius: 6, damage: 1, units: 5000, delayMs: 100 });
  ok(a.alive && b.alive, 'a delayed chain blast waits');
  M.run(300);
  ok(!a.alive && !b.alive, 'then kills other Choir units');

  u = still('acolyte', 360.5, 30.5);
  u.def = { ...u.def, armor: 'heavy', zones: [
    { id: 'core', min: [0, 0, 0], max: [1, 1, 1], weak: 3, states: [UNIT_STATE.ATTACK], closed: 0.5 },
    { id: 'heart', min: [0, 0, 0], max: [1, 1, 1], weak: 4, requires: ['leg'], closed: 0.1 },
    { id: 'shield', min: [0, 0, 0], max: [1, 1, 1], bullets: 0.02 },
    { id: 'leg', min: [0, 0, 0], max: [1, 1, 1], hp: 50, stagger: 500, slow: 0.5 },
  ] };
  u.hpZones = u.def.zones.filter(z => z.hp);
  u.partHp = { leg: 50 };
  u.hp = u.maxHp = 100000;
  const hit = (zone, cls, amount = 100) => { const before = u.hp; u.body.markHit(zone, null, cls).takeDamage(amount, false, null, 'test'); return before - u.hp; };
  near(hit('core', 'small'), 100 * 0.5 * ARMOR_FACTOR.heavy, 'a weak zone outside its states is closed');
  api.setState(u, UNIT_STATE.ATTACK);
  near(hit('core', 'small'), 300, 'and weak inside them');
  near(hit('heart', 'explosive'), 10, 'a zone with requires is closed before the part is gone');
  near(hit('shield', 'small'), 100 * 0.02 * ARMOR_FACTOR.heavy, 'a shield zone eats bullets');
  near(hit('shield', 'explosive'), 100, 'but not explosives');
  hit('leg', 'explosive', 60);
  ok(api.partLost(u, 'leg') && api.partsLost(u) === 1, 'part loss is readable');
  eq(u.state, UNIT_STATE.STAGGER, 'the part staggers the unit');
  near(api.speedOf(u), u.def.speed * 0.5, 'and slows it', 0.01);
  near(hit('heart', 'explosive'), 400, 'and opens the zone that required it');
  clear(M);

  u = still('moth', 360.5, 40.5, 20);
  u.behavior = { update() {}, onLethal(unit, _hit, api_) { return api_.crash(unit, { damage: 5, radius: 3 }); } };
  u.body.markHit(null, null, 'explosive').takeDamage(1e6, false, null, 'rocket');
  ok(u.alive && u.motion?.kind === 'crash', 'onLethal turns death into a crash');
  ok(M.runUntil(() => !u.alive, 9000) < 9000 && u.y < GROUND + 3, `it falls and explodes on the ground (y ${u.y.toFixed(1)})`);

  wall = place('wall', 334, 58);
  u = still('moth', 334.5, 59.5, 12);
  const top = api.topY(334.5, 59.5);
  ok(top > GROUND + 1, 'topY sees walls');
  for (let i = 0; i < 240; i++) { M.game.now += 17; api.hover(u, 1 / 60, { x: 334.5, z: 59.5, altitude: 5 }); }
  near(u.y, top + 5, 'a flyer holds its altitude over the wall');
  const squad = api.dropUnits(u, 'acolyte', 3, { spread: 7 });
  ok(squad.length > 0 && squad.every(c => c.y < GROUND + 5), 'a transport drops units on the ground');
  clear(M);
  M.policy.structures.remove(wall.id);

  wall = place('sandbags', 334, 58);
  u = still('stilt', 336.8, 59.5);
  ok(api.crush(u, 0.3, { structureDps: 200, reach: 2 }) > 0 && wall.hp < wall.maxHp, 'a large unit crushes the structure in front');
  M.policy.structures.remove(wall.id);
  const p = M.soldier('m1', 340.5, 59.5);
  api.stomp(u, { radius: 8, damage: 20, knockback: 10 });
  ok(p.hp < 100 && (p.vx !== 0 || p.vz !== 0), 'a stomp damages and throws soldiers');
  Object.assign(p, { x: u.x + 0.4, z: u.z, vx: 0, vz: 0 });
  api.pushOut(u);
  ok(p.vx > 0, 'soldiers are pushed out of a body');
  p.state = 'dead'; p.respawnAt = Infinity;

  M.game.vehicles.reset([{ id: 'jeep1', type: 'jeep', team: 'alpha', x: 355.5, y: GROUND, z: 90.5, yaw: 0 }]);
  const hull = M.game.vehicles.vehicles.get('jeep1');
  if (hull) {
    const hp = hull.hp;
    api.damageVehicle(u, hull, 60, { cls: 'he' });
    ok(hull.hp < hp, 'a unit damages a defender vehicle');
  }

  M.policy.fx.length = 0;
  api.lob(u, { to: [350, GROUND, 60], flightMs: 300, damage: 1 });
  api.missile(u, { target: [350, GROUND, 60], damage: 1 });
  api.strike(u, { x: 350, y: GROUND, z: 60, ms: 300, damage: 1 });
  eq(M.policy.fx.map(row => row[0]), ['lob', 'telegraph', 'missile', 'telegraph'], 'ordnance is announced for the client');
  M.run(2500);
  eq(M.units.ordnance.length, 0, 'and resolves');
  eq(M.units.errors, 0, `no behavior threw: ${M.units.lastError?.stack ?? ''}`);
}

// --- load: 120 units, 16 soldiers ------------------------------------------------------------------------
{
  const L = fixture();
  L.run(100);
  for (let i = 0; i < 16; i++) {
    const p = L.soldier(`s${i}`, 280.5 + (i % 4) * 3, 48.5 + Math.floor(i / 4) * 6);
    p.takeDamage = () => false;
  }
  const types = UNIT_DEFS.filter(def => !def.boss && def.cost < 30 && !['bellringer', 'ark'].includes(def.id));
  for (let i = 0; i < 120; i++) {
    const def = types[i % types.length];
    L.units.spawn(def.id, 340.5 + (i % 12) * 5, def.nav === 'air' ? 24 : GROUND, 22.5 + Math.floor(i / 12) * 8, { force: true });
  }
  eq(L.units.aliveCount, 120, '120 units alive');
  L.run(1500);
  const times = [];
  let bytes = 0, frames = 0;
  L.frames.length = 0;
  for (let i = 0; i < 600; i++) {
    const at = performance.now();
    L.game.step(TICK_MS);
    times.push(performance.now() - at);
  }
  for (const frame of L.frames) { bytes += JSON.stringify(frame).length; frames++; }
  times.sort((a, b) => a - b);
  const p50 = times[300], p95 = times[570], kbps = bytes / (600 * TICK_MS / 1000) / 1024;
  console.log(`load: ${L.units.aliveCount} units, 16 soldiers, 600 ticks: p50 ${p50.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms, max ${times.at(-1).toFixed(1)} ms; units wire ${kbps.toFixed(1)} KB/s (${frames} frames)`);
  ok(p95 < 25, 'p95 step time is in range');
  ok(kbps < 80, 'unit snapshots stay under 80 KB/s');
  eq(L.units.errors, 0, `no behavior threw: ${L.units.lastError?.stack ?? ''}`);
}

console.log(`invasion core: ${checks} checks passed`);
