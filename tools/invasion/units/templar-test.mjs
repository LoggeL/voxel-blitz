// TEMPLAR on a synthetic map: the burst walks in and suppresses, the vent opens the furnace, the shield turns late
// to whoever hurts it most, every lost part changes the fight, walls do not hold it up, the ascended exhaust.
//   node tools/invasion/units/templar-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { TEMPLAR as T, muzzleOf } from '../../../server/modes/conquest/invasion/units/behaviors/templar.js';
import { EXHAUST } from '../../../server/modes/conquest/invasion/units/elite/templar.js';
import { UNIT_DEFS, unitCode } from '../../../shared/invasion/units/index.js';
import { ARC, KNEEL_DROP } from '../../../shared/invasion/units/templar.js';
import { rayPlayerHitboxes } from '../../../shared/player-hitboxes.js';
import { ARMOR_FACTOR, UNIT_STATE as S } from '../../../shared/invasion/wire.js';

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

const f = fixture(), { units, policy } = f, api = units.api;
f.run(100);
const X = 200.5, Z = 100.5, WEST = Math.PI / 2;
const p = f.soldier('h1', X, Z), q = f.soldier('h2', 1.5, 1.5);
let taken = 0, biggest = 0, nerves = 0;
for (const who of [p, q]) who.takeDamage = amount => { taken += amount; biggest = Math.max(biggest, amount); return false; };
const place = (who, x, z) => Object.assign(who, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', panic: 0, suppressionBudget: undefined, suppressionAt: undefined, suppressionGainAt: undefined });
/** Keeps the two soldiers where they are put while time passes. */
const hold = (ms, test = () => false) => {
  const a = [p.x, p.z], b = [q.x, q.z];
  return f.runUntil(() => { p.x = a[0]; p.z = a[1]; q.x = b[0]; q.z = b[1]; p.y = q.y = GROUND; p.vx = p.vz = q.vx = q.vz = 0; nerves = Math.max(nerves, p.panic); return test(); }, ms);
};
const reset = () => {
  for (const u of units.list()) units.kill(u, { silent: true });
  units.ordnance.length = 0;
  for (const s of [...policy.structures.list?.() ?? []]) policy.structures.damage(s.id, 1e6, null);
  place(p, X, Z); place(q, 1.5, 1.5);
  f.run(TICK_MS * 2);
  f.events.length = 0;
  taken = biggest = nerves = 0;
};
const spawn = (dx, opts = {}) => { const u = units.spawn('templar', X + dx, GROUND, Z, { force: true, yaw: WEST, ...opts }); u.yaw = WEST; return u; };
const hit = (u, zone, amount, by = p, cls = 'small') => units.damage(u, { amount, zone, cls, weapon: 'test', attacker: by, point: null });
const breakPart = (u, zone, by = p) => { for (let i = 0; i < 40 && !api.partLost(u, zone); i++) { u.hp = u.maxHp; hit(u, zone, 200, by); } u.hp = Math.max(u.hp, u.maxHp * 0.8); };
const until = (u, state, ms) => hold(ms, () => u.state === state) < ms;
const shots = u => f.fx('shot').filter(row => row[1] === u.n);
const rings = style => f.fx('telegraph').filter(row => row[6] === style);
/** First zone a ray hits, from `from` in unit space toward -Z or along `dir`. */
const ray = (u, from, dir) => {
  const o = api.localToWorld(u, from), t = api.localToWorld(u, from.map((v, i) => v + dir[i]));
  return rayPlayerHitboxes(o, { x: t[0] - o[0], y: t[1] - o[1], z: t[2] - o[2] }, u.body, 30, { preferCore: true })?.zone ?? null;
};

eq([UNIT_DEFS[23].id, unitCode('templar')], ['templar', 23], 'its wire code stays');

// --- spin-up, burst, suppression, vent --------------------------------------------------------------------
{
  reset();
  const u = spawn(17);
  ok(until(u, S.WINDUP, 4000), 'it spins up on a soldier in sight');
  const ring = rings('bolt').at(-1);
  ok(ring && Math.abs(ring[1] - (X + T.gun.lead)) < 0.8 && ring[5] === T.gun.windupMs, 'under a ring where the burst starts, short of him');
  eq(shots(u).length, 0, 'without a shot so far');
  ok(until(u, S.ATTACK, T.gun.windupMs + 200), 'then it fires');
  const x0 = u.x;
  hold(500);
  ok(taken === 0, 'the first half second lands short');
  hold(T.gun.burstMs - 700);
  ok(taken > 15 && taken < 90 && biggest <= T.gun.damage, `standing still in the open costs ${taken.toFixed(0)} hp a burst, ${biggest} at most at once`);
  ok(nerves > 0.06, `and his nerves (${nerves.toFixed(2)})`);
  ok(shots(u).length > 25 && Math.hypot(u.x - x0) < 0.05, 'a long burst from a planted stance');
  ok(until(u, S.SPECIAL2, 1200), 'then it vents');
  const hp = u.hp;
  hit(u, 'core', 10);
  eq(hp - u.hp, 20, 'the furnace is open: double damage, no armour');
  hold(400);
  eq(ray(u, [0, 1.8, -6], [0, 0, 1]), 'core', 'and nothing stands in front of it');
  ok(hold(T.gun.ventMs + 300, () => u.state !== S.SPECIAL2) < T.gun.ventMs + 300, 'until the shutters close');
  const closed = u.hp;
  hit(u, 'core', 10);
  eq(closed - u.hp, 10 * 0.5 * ARMOR_FACTOR.medium, 'closed it is plating');
}
{
  // A soldier who runs across the lane is not caught by the burst.
  reset();
  const u = spawn(17);
  until(u, S.ATTACK, 5500);
  for (let i = 0; i < 40; i++) { const z = Z - 9 + (i % 40) * 0.42; place(p, X, z); f.run(75); }
  ok(taken < 14, `sprinting across costs ${taken.toFixed(0)} hp`);
  // Out of sight the burst stays on the last spot.
  reset();
  const v = spawn(17);
  until(v, S.ATTACK, 5500);
  hold(1200);
  place(p, 1.5, 3.5);
  const n = shots(v).length;
  hold(900);
  ok(shots(v).length > n + 6 && Math.abs(shots(v).at(-1)[5] - X) < 14, 'the lane stays under fire after he left it');
}

// --- the shield: soaks bullets, turns late, two shooters open it ---------------------------------------------------
{
  reset();
  const u = spawn(12);
  hold(200);
  eq([ray(u, [-0.3, 1.2, -6], [0, 0, 1]), ray(u, [0.72, 1.6, -6], [0, 0, 1]), ray(u, [0, 2.6, -6], [0, 0, 1]), ray(u, [0, 1.8, 6], [0, 0, -1])],
    ['shield', 'gun', 'head', 'drum'], 'left half behind the shield, cannon and helm beside and above it, drum on the back');
  let hp = u.hp;
  const door = u.partHp.shield;
  hit(u, 'shield', 100);
  ok(hp - u.hp < 2 && door - u.partHp.shield > 15, 'a bullet stays in the shield');
  hp = u.hp;
  hit(u, 'shield', 100, p, 'at');
  ok(Math.abs(hp - u.hp - 50) < 1, 'half of a rocket goes through');

  reset();
  const v = spawn(14);
  hold(300);
  place(q, X + 14, Z + 12);
  const yaw = v.yaw;
  hit(v, 'body', 40, q);
  hold(T.reactMs - 100);
  ok(Math.abs(v.yaw - yaw) < 0.1 || v.state === S.WINDUP, 'a flank shot is noticed late');
  const off = () => { const a = Math.atan2(v.x - q.x, v.z - q.z) - v.yaw; return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))); };
  let t = 0;
  for (; t < 6000 && off() > 0.4; t += 200) { hit(v, 'body', 10, q); hold(200); }
  ok(t > 800 && t < 5000, `then the shield comes round to the flanker, in ${t} ms`);
  ok(ray(v, [6, 1.6, 0], [-1, 0, 0]) !== 'shield', 'and its right side is open to the other one');
}
{
  // Pulled off its lane by a flanker it stops firing and vents early.
  reset();
  const u = spawn(17);
  until(u, S.ATTACK, 5500);
  place(q, X + 19, Z - 14);
  const t = hold(T.gun.burstMs, () => { hit(u, 'armR', 3, q); u.hp = u.maxHp; return u.state === S.SPECIAL2; });
  ok(t < T.gun.burstMs - 100, `a flanker ends the burst after ${Math.round(t)} ms`);
  ok(shots(u).every(row => Math.hypot(row[5] - u.x, row[7] - u.z) > 0.5), 'no shot into itself');
}

// --- parts -----------------------------------------------------------------------------------------------------
{
  reset();
  const u = spawn(17);
  breakPart(u, 'shield');
  eq(u.state, S.STAGGER, 'losing the shield staggers it');
  ok(ray(u, [-0.3, 1.2, -6], [0, 0, 1]) !== 'shield', 'the shield is gone from the hit volume');
  ok(until(u, S.WINDUP, 6000) && u.stateUntil - u.stateSince === T.braced.windupMs, 'it braces: a longer spin-up');
  ok(api.speedMul && u.data._speed.braced.factor === T.braced.speed, 'and a slower walk');
}
{
  reset();
  const u = spawn(17);
  until(u, S.ATTACK, 5500);
  hold(300);
  breakPart(u, 'drum');
  eq([u.state, u.data.phase], [S.STAGGER, 'march'], 'a hit drum ends the burst');
  const mite = units.spawn('mite', u.x + 1.5, GROUND, Z + 1.2, { force: true });
  hold(T.drum.delayMs + 100, () => { if (mite.alive) { mite.x = u.x + 1.5; mite.z = Z + 1.2; } return false; });
  ok(!mite.alive && f.fx('boom').some(row => row[4] === T.drum.radius), 'the drum cooks off among its own');
  ok(u.alive, 'which it survives');
  place(p, X, Z);
  ok(until(u, S.ATTACK, 7000) && u.stateUntil - u.stateSince <= T.belt.burstMs + 1, 'afterwards the belt is good for short bursts');
}
{
  reset();
  const u = spawn(17);
  breakPart(u, 'gun');
  ok(hold(6000, () => u.motion?.kind === 'charge') < 6000, 'without the cannon it charges');
  ok(rings('stomp').length > 2, 'down a marked lane');
  hold(500);
  eq(ray(u, [0.3, 1.2, -6], [0, 0, 1]), 'shield', 'with the shield square in front');
  ok(hold(5000, () => taken > 0) < 5000 && biggest <= T.charge.damage && biggest < 60, 'and hits hard, not deadly');
  ok(hold(3000, () => u.state === S.STAGGER) < 3000, 'then it stands winded');
  const n = shots(u).length;
  hold(3000);
  eq(shots(u).length, n, 'it never shoots again');
}
{
  reset();
  const u = spawn(17);
  const [, standing] = muzzleOf(u, api);
  breakPart(u, 'legR');
  ok(standing - muzzleOf(u, api)[1] > 0.3, 'on one knee the cannon sits lower');
  hold(T.leg.staggerMs + 200);
  eq(ray(u, [0, 2.6, -6], [0, 0, 1]), null, 'and so does the helm');
  eq(ray(u, [0, 2.6 - KNEEL_DROP, -6], [0, 0, 1]), 'head', 'to where it is drawn');
  const x0 = u.x;
  ok(until(u, S.ATTACK, 6000) && Math.abs(u.x - x0) < 0.3, 'it fights on as a turret');
  place(p, 1.5, 3.5);
  hold(9000);
  ok(Math.abs(u.x - x0) > 1.5, 'and hobbles on when nothing is left to shoot');
  place(p, X, Z);
  breakPart(u, 'legL');
  hold(200);
  ok(u.alive && rings('flame').some(row => row[4] === T.scuttle.radius), 'the second leg: a ring, it blows its furnace');
  ok(hold(T.scuttle.ms + 200, () => !u.alive) >= T.scuttle.ms - 300 && !u.alive, 'when the ring is full');
}
{
  reset();
  const u = spawn(17);
  breakPart(u, 'legL');
  breakPart(u, 'gun');
  hold(T.scuttle.ms + 300);
  ok(!u.alive, 'kneeling without a cannon it does not hold up the wave');
}

// --- walls, turrets, comrades ------------------------------------------------------------------------------------
{
  reset();
  place(p, 1.5, 1.5);
  const u = units.spawn('templar', 345.5, GROUND, 60.5, { force: true });
  const walls = [];
  for (let i = 0; i < 6; i++) walls.push(policy.structures.place('wall', { x: 335, y: GROUND, z: 50 + i * 4 }, 0, null, { free: true, instant: true }).structure);
  policy.structures.place('mgturret', { x: 322, y: GROUND, z: 60 }, 0, null, { free: true, instant: true });
  hold(45000, () => u.x < 330 || !u.alive);
  ok(u.alive && u.x < 330, `it shoves its way through a wall line (x ${u.x.toFixed(1)}, ${u.state})`);
}
{
  reset();
  const u = spawn(17), pal = units.spawn('acolyte', u.x + 2, GROUND, Z + 4, { force: true }), other = units.spawn('templar', u.x + 3, GROUND, Z - 5, { force: true });
  until(u, S.ATTACK, 5500);
  hold(300);
  eq([pal.data._speed?.templar?.factor, other.data._speed?.templar], [T.cover.speed, undefined], 'light units hurry under its fire');
}

// --- ascended ----------------------------------------------------------------------------------------------------
{
  reset();
  const u = spawn(17, { elite: true });
  ok(until(u, S.SPECIAL2, 9000), 'the ascended one vents too');
  hold(100);
  ok(rings('flame').some(row => row[4] === EXHAUST.radius), 'behind a ring');
  place(p, u.x - 3, Z);
  taken = 0;
  hold(EXHAUST.tellMs + 50);
  ok(taken >= EXHAUST.damage, 'that burns whoever rushed it');
  taken = 0;
  place(p, u.x - 3, Z);
  hold(600);
  ok(taken === 0 && u.state === S.SPECIAL2, 'and then the furnace is open for the rest of the vent');
}
ok(ARC <= 1.2, 'the cannon cannot shoot behind the shield arm');
console.log(`templar: ${checks} checks ok`);
process.exit(0);
