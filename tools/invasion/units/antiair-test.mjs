// The Choir against a player's gunship (behaviors/_antiair.js): lock warning, the shared seeker budget,
// how the seekers fly, flares, the flak of CARILLON and VIGIL, and how long the gunship lasts over a mid-wave.
//   node tools/invasion/units/antiair-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { stepHelicopterFlight } from '../../../shared/vehicle-handling/helicopter.js';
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
  const heli = [...vehicles.vehicles.values()].find(v => v.type === 'gunship' && v.hp > 0 && !v.padInactive);
  assert.ok(heli, 'an active gunship stands on its rear pad');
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
  ok(f.seekers()[0].speed > 34 && f.seekers()[0].speed < 60, 'it is faster than any helicopter, and slow enough to be seen coming');
  f.step();
  eq(f.heli.lk, 3, 'a seeker in the air is a missile warning');
  ok(f.heli.msl?.tti > 0, 'with a time to impact and a bearing for the HUD');
  const hp = f.heli.hp;
  ok(f.until(() => f.heli.hp < hp, 6000) < 6000, 'and it hits a gunship that sits still');
  ok(u.alive);
  done(f);
}

// --- how it flies: a steady course does not shake it, a feint does ---------------------------------
{
  const { SEEKER, leadHeading, passBy, steerSeeker } = await import('../../../server/modes/conquest/invasion/units/api/seeker.js');
  const dt = 1 / 60, speed = 46;
  const fly = (h, input) => { stepHelicopterFlight(h, input, dt); h.x += h.vx * dt; h.y += h.vy * dt; h.z += h.vz * dt; };
  /** Share of launches from all round that go off beside a helicopter flown by `pilot(seconds to impact, h, memory)`. */
  const rate = pilot => {
    let hits = 0, shots = 0;
    for (const bearing of [-150, -90, -30, 30, 90, 150, 180]) for (const range of [50, 70, 90]) {
      const h = { x: 0, y: 22, z: 0, vx: 0, vy: 0, vz: -26, yaw: 0, pitch: -0.3, roll: 0, rotorSpeed: 1, yawRate: 0, grounded: false }, memory = {};
      for (let i = 0; i < 240; i++) fly(h, pilot(99, h, memory));
      const a = bearing * Math.PI / 180, from = [h.x + Math.sin(a) * range, 2.5, h.z - Math.cos(a) * range], [dx, dy, dz] = leadHeading(from, h, 1.4, speed);
      const o = { x: from[0], y: from[1], z: from[2], dx, dy, dz, speed, seek: SEEKER };
      shots++;
      for (let t = 0; t < 6; t += dt) {
        fly(h, pilot(Math.hypot(h.x - o.x, h.y - o.y, h.z - o.z) / speed, h, memory));
        steerSeeker(o, h, 1.4, dt);
        if (passBy(o, h, 1.4, speed * dt).d <= SEEKER.fuse) { hits++; break; }
        o.x += o.dx * speed * dt; o.y += o.dy * speed * dt; o.z += o.dz * speed * dt;
      }
    }
    return hits / shots;
  };
  const turn = (h, side) => ({ throttle: 1, steer: side, lift: 0, yaw: h.yaw - side * 0.9 });
  const straight = rate(() => ({ throttle: 1, steer: 0, lift: 0, yaw: 0 })), circle = rate((_, h) => turn(h, 1));
  const feint = rate((left, h, m) => { m.broke ||= left < 1.4; return m.broke ? { ...turn(h, -1), throttle: -0.3, lift: 1 } : turn(h, 1); });
  ok(straight >= 0.9, `it hits a helicopter that flies straight on (${straight.toFixed(2)})`);
  ok(circle >= 0.6, `and mostly one that keeps turning the same way (${circle.toFixed(2)})`);
  ok(feint <= circle - 0.1 && feint > 0.2, `turn one way and break the other way as it comes in: better odds (${feint.toFixed(2)})`);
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

// --- flak: the carillon, and the field guns of a fabricator ------------------------------------------
{
  const f = fixture(() => ({ x: 318.5, y: GROUND + 24, z: 70.5 })), u = still(f, 'carillon', 392.5, 70.5);
  ok(f.until(() => u.state === 3, 5000) < 5000, 'a carillon swings its pipes at a gunship 75 m away');
  const hp = f.heli.hp;
  f.until(() => u.data.lock?.phase === 'burst', 2000);
  f.until(() => !u.data.lock, 4000);
  const parked = hp - f.heli.hp;
  ok(parked > 120 && parked < 700, `a burst hurts a gunship that hovers (${Math.round(parked)} hp)`);
  eq(u.state, 9, 'then it vents');
  done(f);
  const weave = s => { const w = s * 1.9; return { x: 318.5, y: GROUND + 24 + Math.sin(w * 0.7) * 5, z: 70.5 + Math.sin(w) * 11, vz: Math.cos(w) * 20.9, vy: Math.cos(w * 0.7) * 6.6 }; };
  const g = fixture(weave), v = still(g, 'carillon', 392.5, 70.5), before = g.heli.hp;
  g.until(() => v.data.lock?.phase === 'burst', 7000);
  g.until(() => !v.data.lock, 4000);
  ok(before - g.heli.hp < parked * 0.6, `one that weaves gets away with much less (${Math.round(before - g.heli.hp)} hp)`);
  done(g);
}
{
  const f = fixture(() => ({ x: 318.5, y: GROUND + 24, z: 70.5 })), u = still(f, 'vigil', 392.5, 70.5), rings = [];
  const flush = f.policy._flushFx.bind(f.policy);
  f.policy._flushFx = () => { rings.push(...f.policy.fx.filter(row => row[0] === 'telegraph')); flush(); };
  const hp = f.heli.hp;
  f.until(() => f.heli.hp < hp, 9000);
  ok(f.heli.hp < hp, 'a field gun reaches a gunship 75 m away');
  eq(rings.length, 0, 'without a ring hanging in the sky');
  ok(u.alive);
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
  ok(t > 24, `kept moving, with flares, it has far longer (${t.toFixed(1)} s, ${Math.round(f.heli.hp)} hp)`);
  ok(t < 50, 'but nobody circles over a whole wave for good');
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
