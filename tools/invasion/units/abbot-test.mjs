// ABBOT on a synthetic map: the cannon rings a wall, winds up and wrecks it, the ring can be left, a core hit
// during the windup breaks the shot, the turret aims on its own and the coax punishes standing still.
//   node tools/invasion/units/abbot-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { rayPlayerHitboxes } from '../../../shared/player-hitboxes.js';
import { ABBOT } from '../../../server/modes/conquest/invasion/units/behaviors/abbot.js';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };

const SX = 420, SY = 40, SZ = 120, GROUND = 2;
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
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world: makeWorld(),
    broadcast: snap => { events.push(...snap.events); } });
  const policy = game.mode.policy, units = policy.units;
  const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
  const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
  const soldier = (id, x, z) => {
    if (!game.entities.has(id)) game.addClient(id, id);
    const p = game.entities.get(id);
    Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
    return p;
  };
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  const place = (kind, x, z) => {
    const placed = policy.structures.place(kind, { x, y: GROUND, z }, 0, null, { free: true, instant: true });
    ok(placed.ok, `${kind} placed: ${placed.reason}`);
    return placed.structure;
  };
  run(100);
  units.nav.configure(policy.lines.region(game.world.dimensions), policy.lines.objective());
  return { game, policy, units, api: units.api, events, run, runUntil, soldier, fx, place };
}
const clear = f => {
  for (const u of f.units.list()) f.units.kill(u, { silent: true });
  for (const s of f.policy.structures.list()) f.policy.structures.remove(s.id);
  for (const p of f.game.entities.values()) { p.state = 'dead'; p.respawnAt = Infinity; delete p.takeDamage; }
  f.units.ordnance.length = 0;
  f.run(TICK_MS * 4);
  f.events.length = 0;
};
const spawn = f => f.units.spawn('abbot', 360.5, GROUND, 60.5, { force: true, yaw: Math.PI / 2 });
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

const f = fixture();

// --- hit zones and the boss bar -----------------------------------------------------------------------
{
  const u = spawn(f);
  const zoneAt = (from, dir) => rayPlayerHitboxes(from, { x: dir[0], y: dir[1], z: dir[2] }, u.body, 40)?.zone;
  // yaw PI/2: it faces west, its stern is east.
  ok(zoneAt([375, GROUND + 1.5, 60.5], [-1, 0, 0]) === 'core', 'a shot into the stern hits the core');
  ok(['hull', 'deck'].includes(zoneAt([345, GROUND + 1.5, 60.5], [1, 0, 0])), 'a shot from the front hits plate');
  ok(zoneAt([345, GROUND + 2.8, 60.5], [1, 0, 0]) === 'turret', 'the turret drum is a zone');
  ok(zoneAt([345, GROUND + 3.7, 60.5], [1, 0, 0]) === 'mitre', 'so is the mitre on it');
  ok(!zoneAt([345, GROUND + 3.9, 61.8], [1, 0, 0]), 'the air beside the mitre is not');
  ok(/^track/.test(zoneAt([360.5, GROUND + 0.7, 75], [0, 0, -1])), 'a low shot from the side hits a track');
  let before = u.hp;
  u.body.markHit('hull', null, 'small').takeDamage(100, false, null, 'test');
  ok(Math.abs(before - u.hp - 10) < 0.6, 'siege plate shrugs off bullets');
  before = u.hp;
  u.body.markHit('core', null, 'small').takeDamage(100, false, null, 'test');
  ok(Math.abs(before - u.hp - 10) < 0.6, 'the shuttered furnace is plate as well');
  ok(f.units.bossSnapshot().cores[0].status === 'closed' && !f.units.bossSnapshot().phase, 'and the boss bar says so');
  const bar = f.units.bossSnapshot();
  ok(bar?.name === 'ABBOT' && bar.parts.map(p => p.id).join() === 'trackL,trackR,sponsonL,sponsonR', 'it has a boss bar with both tracks and both sponsons');
  u.body.markHit('trackL', null, 'explosive').takeDamage(950, false, null, 'rocket');
  ok(u.parts === 1 && u.state === S.STAGGER, 'blowing a track off staggers it');
  ok(Math.abs(f.api.speedOf(u) - 1.8) < 0.01, 'and slows it');
  f.run(TICK_MS * 4);
  ok(!f.fx('tend').length, 'no ring to take back outside a windup');
  clear(f);
}

// --- a track stagger during the windup takes the ring back -------------------------------------------------
{
  const u = spawn(f);
  f.soldier('h1', 325.5, 60.5);
  u.data.cannonAt = f.game.now; u.data.coaxAt = Infinity;
  f.runUntil(() => u.state === S.WINDUP, 2000);
  u.body.markHit('trackL', null, 'explosive').takeDamage(950, false, null, 'rocket');
  f.run(TICK_MS * 4);
  ok(u.data.act === null && f.fx('telegraph').some(row => row[7] === u.n) && f.fx('tend').some(row => row[1] === u.n), 'the cancelled shell takes its ring with it');
  clear(f);
}

// --- the cannon against a wall: ring, windup, shot, rubble ------------------------------------------------
{
  const walls = [52, 56, 60, 64].map(z => f.place('wall', 330, z));
  const health = () => walls.reduce((sum, s) => sum + s.hp, 0);
  const u = spawn(f);
  ok(f.runUntil(() => u.state === S.WINDUP, 8000) < 8000, 'it winds up on the wall');
  ok(u.data.shot.kind === 'structure', 'the locked target is the wall');
  const full = health(), x0 = u.x;
  f.run(1500);
  ok(u.state === S.WINDUP && health() === full, 'the windup is long and harmless');
  ok(Math.abs(u.x - x0) < 0.6, 'it halts to fire');
  const rings = f.fx('telegraph').filter(row => row[6] === 'shell');
  ok(rings.length === 1 && rings[0][5] >= 1900 && Math.abs(rings[0][1] - 330) < 3.5, 'a ring on the wall announces the shell');
  ok(f.fx('custom').some(row => row[3] === 'charge'), 'the model hears the charge');
  ok(f.runUntil(() => u.state === S.ATTACK, 1500) < 1500, 'then it fires');
  const pitch = u.aimPitch, [rx, , rz] = f.api.localToWorld(u, [0, 0, -0.05]);
  f.run(900);
  const tracer = f.fx('shot').find(row => row[1] === u.n && row[8] === 'shell');
  ok(tracer, 'with a shell tracer');
  // It leaves the bell of the model: trunnion 1.15 m ahead of the turret ring at 2.98 m, muzzle 3.9 m out.
  ok(Math.abs(Math.hypot(tracer[2] - rx, tracer[4] - rz) - 1.15 - 3.9 * Math.cos(pitch)) < 0.1
    && Math.abs(tracer[3] - u.y - 2.98 - 3.9 * Math.sin(pitch)) < 0.1, 'from the drawn muzzle');
  ok(full - health() >= 1000, `one shell wrecks the wall (${Math.round(full - health())} damage)`);
  clear(f);
}

// --- the ring can be left -------------------------------------------------------------------------------
for (const dodge of [false, true]) {
  const u = spawn(f);
  const p = f.soldier('h1', 325.5, 60.5);
  u.data.cannonAt = f.game.now; u.data.coaxAt = Infinity;
  ok(f.runUntil(() => u.state === S.WINDUP, 2000) < 2000 && u.data.shot.kind === 'soldier', 'it lays the gun on a soldier');
  f.run(600);
  if (dodge) p.z += 10;
  f.runUntil(() => u.state === S.ATTACK, 2500);
  f.run(1000);
  if (dodge) ok(p.hp === 100, `leaving the ring avoids the shell (hp ${p.hp})`);
  else ok(p.hp < 60, `standing in the ring hurts (hp ${p.hp})`);
  clear(f);
}

// --- a core hit during the windup breaks the shot ---------------------------------------------------------
{
  const u = spawn(f);
  const p = f.soldier('h1', 325.5, 60.5);
  u.data.cannonAt = f.game.now; u.data.coaxAt = Infinity;
  f.runUntil(() => u.state === S.WINDUP, 2000);
  u.body.markHit('hull', null, 'small').takeDamage(900, false, p, 'test');
  ok(u.state === S.WINDUP, 'bullets on the plate do not');
  u.body.markHit('core', null, 'small').takeDamage(160, false, p, 'test');
  ok(u.state === S.STAGGER, 'enough damage on the core does');
  f.run(3600);
  ok(!f.fx('shot').some(row => row[1] === u.n) && p.hp === 100, 'no shell comes');
  ok(f.fx('custom').some(row => row[3] === 'misfire'), 'the model hears the misfire');
  ok(f.fx('tend').some(row => row[1] === u.n), 'and the ring is taken back');
  clear(f);
}

// --- a track lost during the windup costs the shell ----------------------------------------------------
{
  const u = spawn(f);
  f.soldier('h1', 325.5, 60.5);
  u.data.cannonAt = f.game.now; u.data.coaxAt = Infinity;
  f.runUntil(() => u.state === S.WINDUP, 2000);
  u.body.markHit('trackR', null, 'explosive').takeDamage(950, false, null, 'rocket');
  const t = f.runUntil(() => u.state === S.WINDUP, 9000);
  ok(t >= ABBOT.cannon.reloadMs - 100, `it has to load again (${Math.round(t)} ms)`);
  clear(f);
}

// --- the furnace: a shell window with a ceiling, the vent, the backblast ---------------------------------
{
  const u = spawn(f);
  const front = f.soldier('h1', 325.5, 60.5), back = f.soldier('h2', 340.5, 90.5);
  for (const p of [front, back]) p.takeDamage = amount => { p.taken = (p.taken ?? 0) + amount; return false; };
  const core = amount => { const before = u.hp; u.body.markHit('core', null, 'small').takeDamage(amount, false, back, 'test'); return before - u.hp; };
  const quiet = () => { u.data.coaxAt = Infinity; front.state = back.state = 'alive'; front.x = 325.5; front.z = 60.5; };
  quiet();
  u.data.cannonAt = f.game.now;
  f.runUntil(() => u.state === S.WINDUP, 2000);
  ok(f.units.bossSnapshot().phase?.id === 'aim' && f.units.bossSnapshot().cores[0].status === 'exposed', 'laying the gun opens the furnace');
  u.data.interruptAt = Infinity;
  ok(Math.abs(core(100) - 300) < 1, 'which takes triple');
  ok(Math.abs(core(1e5) - (u.maxHp * ABBOT.core.shot - 300)) < 1 && core(1000) === 0, 'up to a ceiling per shot');
  const at = () => { const [x, , z] = f.api.localToWorld(u, [0, 0, ABBOT.backblast.back]); return [x, z]; };
  const stand = () => { quiet(); [back.x, back.z] = at(); back.y = GROUND; back.vx = back.vy = back.vz = 0; };
  ok(f.runUntil(() => { quiet(); return u.state === S.SPECIAL2; }, 16000) < 16000, 'after its shells it has to vent');
  ok(u.data.shots === ABBOT.vent.shots, `after ${ABBOT.vent.shots} of them`);
  ok(f.fx('telegraph').some(row => row[6] === 'flame' && Math.hypot(row[1] - at()[0], row[3] - at()[1]) < 0.5), 'a ring burns behind the stern');
  stand();
  back.taken = 0;
  ok(f.units.bossSnapshot().phase?.id === 'backblast', 'the boss bar warns of it');
  f.runUntil(() => { stand(); return back.taken > 0; }, 2000);
  ok(back.taken > 30, `standing in it burns (${back.taken})`);
  f.run(TICK_MS * 2);
  const bar = f.units.bossSnapshot().phase;
  ok(bar?.id === 'vent' && bar.share === 1 && bar.ms > 4000, 'then the furnace lies open');
  const x0 = u.x, hp = u.hp, shells = u.data.shots;
  back.taken = 0;
  f.run(2000);
  ok(Math.abs(u.x - x0) < 0.1 && back.taken === 0 && u.data.shots === shells, 'it stands there, and nothing more comes out of the stern');
  core(1e5);
  ok(Math.abs(hp - u.hp - u.maxHp * ABBOT.core.vent) < 1, 'one vent takes a third at most');
  f.run(TICK_MS * 3);
  ok(u.state !== S.SPECIAL2 && f.fx('custom').some(row => row[3] === 'shut'), 'then the shutters drop');
  clear(f);
}

// --- nobody makes himself at home behind it ---------------------------------------------------------------
for (const [kind, reach] of [['stays', true], ['passes', false]]) {
  const u = spawn(f), p = f.soldier('h2', 366.5, 60.5);
  p.taken = 0;
  p.takeDamage = amount => { p.taken += amount; return false; };
  let t = 0, first = 0;
  f.runUntil(() => {
    t += TICK_MS;
    u.data.cannonAt = u.data.coaxAt = Infinity;
    const near = reach || t % 4000 < 1500;
    const [x, , z] = f.api.localToWorld(u, [0, 0, near ? 5.5 : 24]);
    Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, state: 'alive' });
    if (p.taken && !first) first = t;
    return first;
  }, 11000);
  if (reach) ok(first > 3500 && first < 9000, `whoever ${kind} behind it is burnt out (${Math.round(first)} ms)`);
  else ok(!first, `whoever ${kind} is not`);
  clear(f);
}

// --- independent turret, coax walks its fire onto the target ----------------------------------------------
const lost = {};
for (const sprint of [false, true]) {
  const u = spawn(f);
  const p = f.soldier('h1', 356.5, 88.5);
  u.data.cannonAt = Infinity; u.data.coaxAt = f.game.now;
  let low = 100, t = 0, seen = false, apart = 0;
  while (t < 5500) {
    if (sprint) p.x -= 7.5 * TICK_MS / 1000;
    f.game.step(TICK_MS);
    t += TICK_MS;
    low = Math.min(low, p.hp);
    if (u.state === S.SPECIAL) { seen = true; apart = Math.max(apart, Math.abs(wrap(u.aimYaw - u.yaw))); }
    else if (seen) break;
  }
  ok(seen, 'the coax opens up in SPECIAL');
  ok(f.fx('shot').some(row => row[1] === u.n && row[8] === 'bolt'), 'with bolts');
  if (!sprint) ok(apart > 0.8, `the turret tracks on its own (${apart.toFixed(2)} rad off the hull)`);
  lost[sprint] = 100 - low;
  clear(f);
}
ok(lost.false > 12, `standing in the open costs health (${Math.round(lost.false)})`);
ok(lost.true < lost.false * 0.5, `sprinting outruns the stream (${Math.round(lost.true)} vs ${Math.round(lost.false)})`);

ok(f.units.errors === 0, `no behavior threw (${f.units.lastError?.stack ?? ''})`);
console.log(`abbot-test: ${checks} checks ok`);
