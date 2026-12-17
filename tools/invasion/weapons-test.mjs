// Stock weapons against Iron Choir units: score, QUARRY zones, AA flak, STINGER
// lock-on, AT mines and the unit blast pass, on a flat synthetic map.
//   node tools/invasion/weapons-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { AIR } from '../../shared/world/blocks.js';
import { WEAPON_IDS } from '../../shared/combatmath.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 48, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { forge: null, lines: [{
    n: 1, name: 'LINE 1', flag: 'E', post: { ...spot(290, 60), radius: 12 },
    buildZone: { x0: 290, z0: 20, x1: 360, z1: 100 },
    spawns: [{ side: 'center', x: 390, z: 52, w: 16, d: 14 }],
    deploy: ring(265, 60), airEntry: [{ x: 400, y: 26, z: 60 }], vehiclePads: [],
  }] },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [{ id: 'E', name: 'Flag E', ...spot(290, 60), radius: 12, home: 'alpha', spawns: ring(265, 60) }] },
};
const cells = new Uint8Array(SX * SY * SZ);
cells.fill(1, 0, SX * SZ * GROUND);
const index = (x, y, z) => (y * SZ + z) * SX + x;
const world = {
  dimensions: { sx: SX, sy: SY, sz: SZ },
  getBlock: (x, y, z) => (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 ? 1 : y >= SY ? 0 : cells[index(x, y, z)]),
  setBlock(x, y, z, id) {
    if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return false;
    cells[index(x, y, z)] = id;
    return true;
  },
  findSpawns: () => [spot(20, 20)],
};

const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
  broadcast: snap => { events.push(...snap.events); } });
const policy = game.mode.policy, units = policy.units, shots = game.projectiles, ctx = game.contexts.projectiles;
game.step(TICK_MS);
game.addClient('h1', 'h1');
const p = game.entities.get('h1');
const ready = () => Object.assign(p, { x: 300.5, y: GROUND, z: 60.5, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
ready();
const still = (type, x, y, z) => {
  const u = units.spawn(type, x, y, z, { force: true, yaw: Math.PI / 2 });
  u.behavior = { update() {} };
  return u;
};
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); shots.active.clear(); };
/** Advance only the projectiles, so nothing else moves or shoots. */
const fly = (done, ms = 6000) => {
  for (let t = 0; t < ms && !done(); t += TICK_MS) { game.now += TICK_MS; shots.step(TICK_MS / 1000, ctx); }
  return done();
};
const marks = u => {
  const seen = [], mark = u.body.markHit.bind(u.body);
  u.body.markHit = (zone, point, cls) => { seen.push({ zone, cls }); return mark(zone, point, cls); };
  return seen;
};

// --- units are never paid -------------------------------------------------------------
{
  const u = still('acolyte', 360.5, GROUND, 100.5);
  for (const reason of ['assist', 'vehicle_damage', 'vehicle_destroyed']) {
    eq(policy.score.award(u.id, reason), 0, `a unit earns nothing for ${reason}`);
    eq(policy.score.award(u.body, reason), 0, `nor as a body for ${reason}`);
  }
  eq(u.body.score, 0, 'no score on the body');
  ok(!policy.score.stats.has(u.id) && !policy.score.categories.has(u.id), 'no ledger rows for a unit');
  ok(policy.score.award('h1', 'assist') > 0, 'a player is still paid');
  clear();
}

// --- QUARRY: the hit names its zone and keeps the weapon's class ----------------------
{
  const u = still('censer', 312.5, GROUND, 60.5);
  const seen = marks(u), before = u.hp;
  ready();
  const shot = shots.launchQuarry(p, ctx, { x: 1, y: 0, z: 0 }, AIR);
  ok(shot, 'a quarry shot launches');
  ok(fly(() => u.hp < before || !shots.active.has(shot.id), 3000) && u.hp < before, 'and hits the unit');
  const hit = seen.find(m => m.cls === 'hmg');
  ok(hit, 'the hit is marked with the quarry class, not explosive');
  ok(u.def.zones.some(zone => zone.id === hit.zone), `and carries a zone (${hit?.zone})`);
  clear();
}

// --- AA flak bursts on flying units, not on ground units ------------------------------
{
  const shell = (z, y) => shots.launchVehicleProjectile(p, { weapon: 'flak35', origin: [280.5, y, z], dir: [1, 0, 0] }, ctx);
  ready();
  const u = still('seraph', 360.5, 30, 60.5);
  const before = u.hp;
  const wide = u.def.zones.reduce((far, zone) => Math.max(far, Math.abs(zone.min[0]), Math.abs(zone.max[0]), Math.abs(zone.min[2]), Math.abs(zone.max[2])), 0);
  const s = shell(60.5 + wide + 1.5, 31.6);
  ok(s, 'a flak shell launches');
  ok(fly(() => !shots.active.has(s.id), 2000), 'and ends');
  eq(s.flakBurst?.unitId, u.id, 'the proximity fuse bursts on the flyer');
  ok(Math.abs(s.x - 360.5) < wide + 6, `beside it, not at the end of its life (x ${s.x.toFixed(1)})`);
  ok(u.hp < before, 'and the burst hurts it');
  clear();

  const g = still('censer', 360.5, GROUND, 60.5);
  const low = shell(60.5 + g.def.radius + 3.2, GROUND + 2);
  fly(() => !shots.active.has(low.id) || low.x > 375, 2000);
  eq(low.flakBurst, undefined, 'a ground unit does not trip the fuse');
  clear();
}

// --- STINGER: lock on a flyer, home, hit ----------------------------------------------
{
  ready();
  policy.canUseWeapon = () => true; // the STINGER belongs to the Engineer kit
  p.weapon = WEAPON_IDS.indexOf('stinger');
  eq(p.def.projectile, 'stinger', 'the soldier holds the stinger');
  const u = still('seraph', 370.5, 26, 60.5);
  const locks = game.vehicles.locks;
  const eye = [p.eyeX ?? p.x, p.eyeY ?? p.y + 1.6, p.eyeZ ?? p.z];
  p.ads = true;
  p.yaw = -Math.PI / 2;
  p.pitch = Math.atan2(u.y + u.def.height / 2 - eye[1], u.x - eye[0]);
  for (let i = 0; i < 25; i++) { game.now += 100; locks.step(0.1); }
  eq(locks.lockedTarget(p, 'stinger'), u.id, 'the stinger locks the flyer');
  eq(locks.lockedTarget(p, 'aaMissile'), null, 'only for the stinger');
  const before = u.hp;
  const length = Math.hypot(Math.cos(p.pitch), Math.sin(p.pitch));
  const missile = shots.launchStinger(p, ctx, [Math.cos(p.pitch) / length, Math.sin(p.pitch) / length, 0], u.id);
  ok(missile, 'the locked missile launches');
  ok(fly(() => !shots.active.has(missile.id)), 'and goes off');
  ok(before - u.hp >= 300, `with its warhead on the unit (${before - u.hp} damage)`);
  clear();

  const g = still('censer', 340.5, GROUND, 60.5);
  p.pitch = Math.atan2(g.y + g.def.height / 2 - eye[1], g.x - eye[0]);
  for (let i = 0; i < 25; i++) { game.now += 100; locks.step(0.1); }
  eq(locks.lockedTarget(p, 'stinger'), null, 'a ground unit cannot be locked');
  eq(shots.launchStinger(p, ctx, [1, 0, 0], g.id), null, 'nor fired at');
  p.ads = false;
  locks.reset();
  clear();
}

// --- AT mines: heavy and siege ground units set them off ------------------------------
{
  let serial = 0;
  const lay = (x, z) => {
    const mine = { type: 'atmine', id: `test-mine-${++serial}`, x, y: GROUND + 0.06, z, vx: 0, vy: 0, vz: 0, n: [0, 1, 0],
      mount: [Math.floor(x), GROUND - 1, Math.floor(z)], ownerId: 'h1', owner: p, team: 'alpha', stuck: true,
      launchedAt: game.now, armedAt: game.now, explodeAt: Infinity, chaosLevel: 0 };
    shots.active.set(mine.id, mine);
    return mine;
  };
  Object.assign(p, { x: 200.5, z: 20.5 });
  for (const [type, y, trips] of [['acolyte', GROUND, false], ['bellringer', GROUND, false], ['seraph', 16, false], ['censer', GROUND, true], ['plowshare', GROUND, true]]) {
    for (let x = 334; x < 347; x++) for (let z = 54; z < 67; z++) world.setBlock(x, GROUND - 1, z, 1);
    const u = still(type, 340.5, y, 60.5);
    const seen = marks(u), mine = lay(340.5, 60.5);
    fly(() => !shots.active.has(mine.id), 500);
    eq(!shots.active.has(mine.id), trips, `${type} ${trips ? 'sets off' : 'walks over'} an AT mine`);
    if (trips) ok(seen.some(m => m.cls === 'at'), `${type} takes the belly charge`);
    clear();
  }
}

// --- a soldier's blast hits units once, not again through the unit pass ----------------
{
  ready();
  const loss = opts => {
    const u = still('censer', 320.5, GROUND, 60.5);
    const before = u.hp;
    units.api.explode(320.5, GROUND + 1.2, 60.5 + u.def.radius + 1.5, { radius: 8, owner: p, weapon: 'frag', ...opts });
    const lost = before - u.hp;
    clear();
    return lost;
  };
  const plain = loss({ damage: 40 });
  ok(plain > 0, 'the blast reaches the unit');
  eq(loss({ damage: 40, units: 500 }), plain, '`units` adds nothing to a soldier blast that already hit it');
  ok(loss({ damage: 0, units: 200 }) > 0, 'a blast without damage of its own still uses `units`');
}

eq(typeof units._roadkill, 'undefined', 'hull contacts are vehicles-invasion.js alone');
eq(units.errors, 0, `no behavior threw: ${units.lastError?.stack ?? ''}`);
console.log(`invasion weapons: ${checks} checks passed`);
