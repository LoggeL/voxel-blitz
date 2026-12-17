// The Choir against a player's gunship (behaviors/_antiair.js): lock warning, the shared seeker budget,
// flares, and how long the gunship lasts over a mid-wave, parked, flying and at the edge of the fight.
//   node tools/invasion/units/antiair-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { ANTI_AIR as A } from '../../../server/modes/conquest/invasion/units/behaviors/_antiair.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 460, SY = 48, SZ = 140, GROUND = 2, EAST = -Math.PI / 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 70), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 120 },
  spawns: [{ side: 'center', x: x + 100, z: 62, w: 16, d: 14 }],
  deploy: ring(x - 25, 70), airEntry: [{ x: x + 110, y: 30, z: 70 }],
  vehiclePads: [{ id: `line${n}-helicopter`, type: 'helicopter', x: x - 43.5, y: GROUND + 0.02, z: 20.5, yaw: EAST }],
});
const lines = [lineRow(1, 'E', 300), lineRow(2, 'D', 190), lineRow(3, 'C', 80)];
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 70), radius: 12, home: 'alpha', spawns: ring(x - 25, 70) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 70), bravo: ring(400, 70) } },
  invasion: { lines, forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 80), flagRow('D', 190), flagRow('E', 300)] },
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

/** A crewed gunship held at `pose(seconds)`. */
function fixture(pose = () => ({ x: 318.5, y: GROUND + 18, z: 70.5 })) {
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world: makeWorld(), broadcast() {} });
  const policy = game.mode.policy, units = policy.units, vehicles = game.vehicles;
  units.seed = 7; units.reset();
  policy.lines.step = () => {};
  const run = ms => { for (let t = 0; t < ms; t += TICK_MS) game.step(TICK_MS); };
  run(600);
  game.addClient('h1', 'h1');
  const pilot = game.entities.get('h1');
  policy.waves.wave = 8; policy.waves.phase = 'build'; policy.waves.phaseEndsAt = 1e15;
  Object.assign(pilot, { x: 20, y: GROUND, z: 130, hp: 100, state: 'alive' });
  run(1500);
  const heli = vehicles.vehicles.get('line1-helicopter');
  Object.assign(pilot, { x: heli.x, y: GROUND, z: heli.z + 2.2, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
  assert.ok(vehicles.enter(pilot, heli.id), 'the pilot boards the gunship');
  const t0 = game.now;
  const step = () => {
    Object.assign(heli, { yaw: EAST, pitch: 0, roll: 0, grounded: false, vx: 0, vy: 0, vz: 0 }, pose((game.now - t0) / 1000));
    pilot.input = { seq: 1, keys: {}, yaw: EAST, pitch: 0, viewYaw: EAST, vehicleControlId: heli.id, vehicleControlSeatId: 'driver' };
    game.step(TICK_MS);
  };
  const until = (test, ms) => { let t = 0; while (t < ms && !test()) { step(); t += TICK_MS; } return t; };
  const seekers = () => units.ordnance.filter(o => o.kind === 'missile' && o.tracked?.kind === 'vehicle' && o.tracked.id === heli.id);
  return { game, policy, units, vehicles, heli, step, until, seekers, t0 };
}
const still = (f, type, x, z) => {
  const u = f.units.spawn(type, x, GROUND, z, { force: true, yaw: -EAST });
  u.hp = u.maxHp = 1e6;
  return u;
};
const done = f => eq(f.units.errors, 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);

// --- a cantor warns first, then sends slow seekers ------------------------------------------------
{
  const f = fixture(), u = still(f, 'cantor', 352.5, 70.5);
  ok(f.until(() => f.heli.lk > 0, 8000) < 8000, 'a cantor locks the gunship and the pilot is warned');
  const warned = f.game.now;
  eq(f.seekers().length, 0, 'the warning comes before anything is in the air');
  ok(f.until(() => f.seekers().length > 0, 4000) < 4000, 'then a seeker leaves');
  ok(f.game.now - warned >= 1200, `after more than a second of warning (${Math.round(f.game.now - warned)} ms)`);
  ok(f.seekers()[0].speed <= 30, 'it is slow');
  f.step();
  eq(f.heli.lk, 3, 'a seeker in the air is a missile warning');
  ok(f.heli.msl?.tti > 0, 'with a time to impact and a bearing for the HUD');
  const hp = f.heli.hp;
  ok(f.until(() => f.heli.hp < hp, 6000) < 6000, 'and it hits a gunship that sits still');
  ok(u.alive);
  done(f);
}

// --- the budget: few in the air at once, and a window after a burst --------------------------------
{
  const f = fixture();
  for (let i = 0; i < 8; i++) still(f, 'cantor', 345.5 + (i % 2) * 8, 42.5 + i * 8);
  f.heli.hp = 1e6;
  const seen = new Set(), times = [];
  let most = 0;
  f.until(() => {
    const air = f.seekers();
    most = Math.max(most, air.length);
    for (const o of air) if (!seen.has(o.id)) { seen.add(o.id); times.push(f.game.now - f.t0); }
    f.heli.hp = 1400;
    return false;
  }, 32000);
  ok(most > 0 && most <= A.inFlight, `eight cantors keep at most ${A.inFlight} seekers on one gunship (${most})`);
  ok(times.length >= A.burst + 1, `they keep at it (${times.length} seekers)`);
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  ok(Math.max(...gaps.slice(0, A.burst + 1)) >= A.windowMs, `and leave a window to attack in (${Math.round(Math.max(...gaps))} ms)`);
  done(f);
}

// --- flares ---------------------------------------------------------------------------------------
{
  const f = fixture();
  for (let i = 0; i < 3; i++) still(f, 'cantor', 356.5, 58.5 + i * 12);
  ok(f.until(() => f.seekers().length >= 2, 12000) < 12000, 'seekers are on their way');
  const chasing = f.seekers();
  const hp = f.heli.hp = 1400;
  ok(f.vehicles.locks.countermeasure(f.heli) === 'flares', 'the pilot throws flares');
  f.step();
  ok(chasing.every(o => !f.seekers().includes(o) || o.tracked.ref.decoyed), 'every seeker takes the flares');
  f.until(() => !f.seekers().some(o => chasing.includes(o)), 9000);
  ok(f.heli.hp >= hp, `and none of them reaches the gunship (${Math.round(hp - f.heli.hp)} damage)`);
  done(f);
}
{
  const f = fixture();
  still(f, 'cantor', 352.5, 70.5);
  ok(f.until(() => f.heli.lk > 0, 8000) < 8000, 'locked again');
  f.vehicles.locks.countermeasure(f.heli);
  f.until(() => false, 2500);
  eq(f.seekers().length, 0, 'flares during the warning break the lock before anything is fired');
  done(f);
}

// --- a seraph answers too -------------------------------------------------------------------------
{
  const f = fixture(() => ({ x: 330.5, y: GROUND + 20, z: 70.5 }));
  const u = f.units.spawn('seraph', 350.5, GROUND + 17, 70.5, { force: true });
  ok(f.until(() => u.data.mode === 'intercept', 12000) < 12000, 'a circling seraph turns on the gunship');
  eq(f.seekers().length, 0, 'it locks first');
  ok(f.until(() => f.seekers().length > 0, 4000) < 4000, 'then fires from its boxes');
  ok(f.until(() => u.data.mode === 'orbit', 5000) < 5000, 'and goes back to circling');
  done(f);
}

// --- how long a gunship lasts over a mid-wave -----------------------------------------------------
const wave = f => {
  const mix = { cantor: 5, acolyte: 10, warden: 8, scythe: 6, deacon: 4, hound: 3 };
  let k = 0;
  for (const [type, n] of Object.entries(mix)) for (let i = 0; i < n; i++, k++) still(f, type, 332.5 + (k % 7) * 6, 40.5 + Math.floor(k / 7) * 11);
};
{
  const f = fixture();
  wave(f);
  const t = f.until(() => !(f.heli.hp > 0), 60000) / 1000;
  ok(t > 10 && t < 30, `parked over the fight it is shot down in about 15-25 s (${t.toFixed(1)} s)`);
  done(f);
}
{
  const fly = s => { const w = 24 / 42, a = s * w; return { x: 335 + Math.cos(a) * 42, y: GROUND + 20, z: 70 + Math.sin(a) * 42, vx: -Math.sin(a) * 24, vz: Math.cos(a) * 24 }; };
  const f = fixture(fly);
  wave(f);
  const t = f.until(() => {
    if (f.seekers().some(o => Math.hypot(o.x - f.heli.x, o.y - f.heli.y, o.z - f.heli.z) < 32)) f.vehicles.locks.countermeasure(f.heli);
    return !(f.heli.hp > 0);
  }, 50000) / 1000;
  ok(t >= 50, `kept moving, with flares, it is still flying after 50 s (${Math.round(f.heli.hp)} hp)`);
  done(f);
}
{
  const f = fixture(() => ({ x: 180.5, y: GROUND + 26, z: 70.5 }));
  wave(f);
  f.until(() => false, 15000);
  ok(f.heli.hp >= 1300 && f.seekers().length === 0, `at the edge of the fight it is left alone (${Math.round(f.heli.hp)} hp)`);
  done(f);
}

console.log(`invasion anti-air: ${checks} checks passed`);
