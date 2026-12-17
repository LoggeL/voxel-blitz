// The heavy units are modular: every part that is shot off has a consequence the server enforces.
// PLOWSHARE (tracks, blade, eye), STILT (gun), CENSER (legs), ABBOT (sponsons), ORGANIST (cannons),
// plus one ascended spawn per type that must not throw.
//   node tools/invasion/units/modular-heavy-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { ARMOR_FACTOR, UNIT_STATE as S } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const near = (actual, expected, message, eps = 0.5) => ok(Math.abs(actual - expected) <= eps, `${message}: ${actual} vs ${expected}`);

const SX = 420, SY = 40, SZ = 120, GROUND = 2, Z = 60.5, WEST = Math.PI / 2;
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

/** A fresh game; soldiers take damage but never die, `taken` sums it up. */
function fixture() {
  const events = [];
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world: makeWorld(),
    broadcast: snap => { events.push(...snap.events); } });
  const policy = game.mode.policy;
  const run = (ms, each = () => {}) => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) { each(); game.step(TICK_MS); } };
  const runUntil = (test, ms, each = () => {}) => { let t = 0; while (t < ms && !test()) { each(); game.step(TICK_MS); t += TICK_MS; } return t; };
  const soldier = (id, x, z) => {
    game.addClient(id, id);
    const p = game.entities.get(id);
    Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null, taken: 0 });
    p.takeDamage = amount => { p.taken += amount; return false; };
    return p;
  };
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  const place = (kind, x, z) => {
    const placed = policy.structures.place(kind, { x, y: GROUND, z }, 0, null, { free: true, instant: true });
    ok(placed.ok, `${kind} placed: ${placed.reason}`);
    return placed.structure;
  };
  run(100);
  return { game, policy, units: policy.units, api: policy.units.api, events, run, runUntil, soldier, fx, place };
}
const spawn = (f, type, x, opts = {}) => f.units.spawn(type, x, GROUND, Z, { force: true, yaw: WEST, ...opts });
const hit = (u, zone, amount, cls = 'explosive') => { const before = u.hp; u.body.markHit(zone, null, cls).takeDamage(amount, false, null, 'test'); return before - u.hp; };
/** Shoot a part off and check that it is gone. */
const shootOff = (f, u, zone, amount, cls) => { hit(u, zone, amount, cls); ok(f.api.partLost(u, zone), `${zone} is shot off`); };
const clean = f => ok(f.units.errors === 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
const idle = (f, u) => f.runUntil(() => u.state !== S.STAGGER, 6000);
/**
 * Which side of the hull (+1 right, -1 left) the muzzles of matching fx rows were on. Sampled every tick,
 * because the hull drifts and a later look would measure against the wrong centre line.
 */
function sideLog(f, u, kind, match) {
  const seen = [];
  let cursor = 0;
  return {
    seen,
    sample() {
      const rows = f.fx(kind), [rx, , rz] = f.api.localToWorld(u, [1, 0, 0]);
      for (; cursor < rows.length; cursor++) {
        const row = rows[cursor];
        if (row[1] === u.n && match(row)) seen.push(Math.sign((row[2] - u.x) * (rx - u.x) + (row[4] - u.z) * (rz - u.z)));
      }
    },
  };
}

// --- PLOWSHARE: tracks ----------------------------------------------------------------------------
{
  const f = fixture();
  const u = spawn(f, 'plowshare', 362.5);
  near(hit(u, 'trackL', 100, 'small'), 100 * 3 * ARMOR_FACTOR.siege, 'bullets do thirty per cent to a track', 0.5);
  shootOff(f, u, 'trackL', 800);
  ok(u.state === S.STAGGER, 'a lost track staggers it');
  near(f.api.speedOf(u), u.def.speed * 0.6, 'and slows it to 60 %', 0.01);
  const x = u.x;
  idle(f, u);
  f.run(3000);
  ok(Math.abs(u.x - x) > 3, 'one track left: it still drives');

  shootOff(f, u, 'trackR', 800);
  const [x1, z1] = [u.x, u.z];
  f.soldier('far', 300.5, Z);
  ok(f.runUntil(() => u.state === S.SPECIAL2, 4000) < 4000, 'both tracks gone: the engine strains and vents');
  near(hit(u, 'radiator', 100, 'small'), 300, 'and the radiator is open to bullets', 1);
  f.run(6000);
  ok(Math.hypot(u.x - x1, u.z - z1) < 0.5, `it sits where it is (moved ${Math.hypot(u.x - x1, u.z - z1).toFixed(2)} m)`);
  ok(u.state !== S.STAGGER && !u.motion, 'no permanent stagger, no charge');
  ok(!f.fx('telegraph').some(row => row[6] === 'stomp'), 'and no ram lane is ever lit');
  const close = f.soldier('near', u.x - 3.6, u.z);
  ok(f.runUntil(() => close.taken > 0, 6000) < 6000, 'it can still heave at whoever comes into reach');
  clean(f);
}

// --- PLOWSHARE: blade and eye ------------------------------------------------------------------------
const breach = (shoot, wallsAt = 334) => {
  const f = fixture();
  const walls = [54, 58, 62].map(z => f.place('wall', wallsAt, z));
  const u = spawn(f, 'plowshare', 362.5);
  u.data.readyAt = 0;
  if (shoot) {
    shoot(f, u);
    // Losing a part cancels what it was doing and costs it a cooldown: it picks the charge up again from here.
    idle(f, u);
    u.data.readyAt = 0;
  }
  return { f, u, walls };
};
{
  const whole = breach();
  ok(whole.f.runUntil(() => whole.u.state === S.STAGGER, 20000) < 20000, 'a ram with its blade charges the wall');
  ok(whole.walls.every(s => whole.f.policy.structures.get(s.id) !== s), 'and tears it out');

  const bare = breach((f, u) => {
    ok(hit(u, 'blade', 100, 'small') < 0.3, 'bullets ring off the blade');
    hit(u, 'blade', 3200);
    ok(f.api.partLost(u, 'blade'), 'the blade is shot off by rockets');
    near(hit(u, 'blade', 100, 'small'), 100 * ARMOR_FACTOR.siege, 'and bullets no longer bounce', 0.05);
  });
  ok(bare.f.runUntil(() => bare.u.motion?.plowshare, 20000) < 20000, 'a bladeless ram still charges');
  ok(bare.f.runUntil(() => bare.u.state === S.STAGGER, 9000) < 9000, 'to the end of the lane');
  ok(bare.walls.some(s => bare.f.policy.structures.get(s.id) === s), 'but only dents the wall');
  clean(bare.f);

  const blind = breach((f, u) => shootOff(f, u, 'eye', 300));
  ok(blind.f.runUntil(() => blind.u.motion?.plowshare, 25000) < 25000, 'a blind ram revs');
  near(blind.u.motion.rev, 3, 'longer than the two seconds', 0.01);
  const off = Math.abs(Math.atan2(blind.u.motion.dz, blind.u.motion.dx) - Math.PI);
  ok(off > 0.08 && off < 0.4, `and its lane is off the wall (${off.toFixed(2)} rad)`);
  clean(blind.f);
}

// --- STILT: the gun ----------------------------------------------------------------------------------------
{
  const f = fixture();
  const p = f.soldier('h1', 338.5, Z);
  const pin = () => Object.assign(p, { x: 338.5, z: Z, hp: 100, state: 'alive', spawnProtectedUntil: 0 });
  const u = spawn(f, 'stilt', 365.5);
  u.data.fireAt = 0;
  ok(f.runUntil(() => u.state === S.WINDUP, 5000, pin) < 5000, 'a stilt with its gun settles to fire');
  shootOff(f, u, 'gun', 600);
  ok(u.state === S.STAGGER, 'losing the gun staggers it and cancels the shot');
  f.events.length = 0;
  p.taken = 0;
  ok(f.runUntil(() => p.taken > 0, 25000, pin) < 25000, 'gunless it walks in and kicks');
  ok(!f.fx('shot').some(row => row[1] === u.n) && !f.fx('lob').some(row => row[1] === u.n), 'it never fires again');
  clean(f);
}

// --- CENSER: legs -------------------------------------------------------------------------------------------
const walked = (f, u, ms) => { idle(f, u); const [x, z] = [u.x, u.z]; f.run(ms); return Math.hypot(u.x - x, u.z - z); };
for (const [lost, grounded] of [[['legFL'], false], [['legFL', 'legRR'], false], [['legFL', 'legFR'], false],
  [['legFR', 'legRR'], true], [['legFL', 'legFR', 'legRL'], true]]) {
  const f = fixture();
  const u = spawn(f, 'censer', 338.5);
  if (lost.length === 1) near(u.maxHp, 620, 'the censer has 620 health', 0.1);
  for (const leg of lost) shootOff(f, u, leg, 200);
  near(f.api.speedOf(u), u.def.speed * 0.75 ** lost.length, `${lost.join('+')} slows it`, 0.01);
  const moved = walked(f, u, 4000);
  ok(grounded ? moved < 0.4 : moved > 1.5, `${lost.join('+')}: ${grounded ? 'it stands' : 'it still walks'} (${moved.toFixed(1)} m)`);
  if (grounded) {
    f.soldier('h1', 260.5, Z);
    ok(f.runUntil(() => f.fx('lob').length > 0, 15000) < 15000, 'grounded, it still shells');
    ok(Math.hypot(u.x - 338.5, u.z - Z) < 1, 'and keeps standing');
  }
  clean(f);
}

// --- ABBOT: sponsons ------------------------------------------------------------------------------------------
{
  const f = fixture();
  const u = spawn(f, 'abbot', 360.5);
  const p = f.soldier('h1', u.x - 12, Z);
  // The soldier stays twelve metres ahead of the hull as it rolls on.
  const keep = () => Object.assign(p, { x: u.x - 12, z: Z, hp: 100, state: 'alive', spawnProtectedUntil: 0 });
  // The sponson pipes are the only guns of this unit at 1.98 m above its feet (the coax sits on the turret).
  const log = () => sideLog(f, u, 'shot', row => Math.abs(row[3] - u.y - 1.98) < 0.1);
  const both = log();
  f.run(4500, () => { keep(); both.sample(); });
  ok(both.seen.includes(1) && both.seen.includes(-1), 'both sponsons open up on a soldier close in front');
  shootOff(f, u, 'sponsonR', 600);
  ok(u.state === S.STAGGER, 'a shot-off sponson staggers it');
  idle(f, u);
  f.events.length = 0;
  const one = log();
  f.run(6000, () => { keep(); one.sample(); });
  ok(one.seen.length > 0 && one.seen.every(side => side === -1), 'the other one keeps firing, the lost one is silent');
  clean(f);
}

// --- ORGANIST: cannons ----------------------------------------------------------------------------------------
{
  const f = fixture();
  const u = spawn(f, 'organist', 330.5);
  const p = f.soldier('h1', u.x - 18, Z);
  const keep = () => Object.assign(p, { x: u.x - 18, z: Z, hp: 100, state: 'alive', spawnProtectedUntil: 0 });
  const log = () => sideLog(f, u, 'lob', row => row[8] === 1000);
  const both = log();
  f.run(6500, () => { keep(); both.sample(); });
  ok(both.seen.includes(1) && both.seen.includes(-1), 'both cheek cannons lob at a defender in front');
  ok(p.taken > 0, 'and the shells hurt');
  shootOff(f, u, 'cannonL', 700);
  ok(u.state === S.STAGGER, 'shooting a cannon off staggers it');
  idle(f, u);
  f.events.length = 0;
  const one = log();
  f.run(9000, () => { keep(); one.sample(); });
  ok(one.seen.length > 0 && one.seen.every(side => side === 1), 'the remaining cannon keeps firing, the lost one is silent');
  shootOff(f, u, 'cannonR', 700);
  idle(f, u);
  f.events.length = 0;
  const none = log();
  f.run(9000, () => { keep(); none.sample(); });
  ok(none.seen.length === 0, 'with both gone the cheeks are silent');
  clean(f);
}

// --- ascended spawns ------------------------------------------------------------------------------------------
for (const type of ['plowshare', 'stilt', 'censer', 'abbot', 'organist']) {
  const f = fixture();
  const u = spawn(f, type, 345.5, { elite: true });
  ok(u.elite, `${type} spawns ascended`);
  const p = f.soldier('h1', 322.5, Z);
  f.run(1500);
  if (type === 'stilt') hit(u, 'gun', 5000);
  if (type === 'plowshare') hit(u, 'trackL', 5000);
  if (type === 'censer') hit(u, 'legRL', 5000);
  f.run(7000, () => Object.assign(p, { hp: 100, state: 'alive', spawnProtectedUntil: 0 }));
  ok(u.alive, `${type} lives on`);
  clean(f);
}

console.log(`modular heavy: ${checks} checks passed`);
