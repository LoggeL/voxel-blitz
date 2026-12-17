// Invasion support calls on a synthetic map: airstrike, orbital lance, resupply
// crate and sentry pod through the real engine (damage, credit, fx, snapshot).
//   node tools/invasion/support-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { AIRSTRIKE, bombPattern } from '../../server/modes/conquest/invasion/support/calls/airstrike.js';
import { LANCE } from '../../server/modes/conquest/invasion/support/calls/lance.js';
import { RESUPPLY } from '../../server/modes/conquest/invasion/support/calls/resupply.js';
import { SENTRY } from '../../server/modes/conquest/invasion/support/calls/sentry.js';
import { SUPPORT_CALLS } from '../../shared/invasion/rules.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + i, z), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'center', x: x + 100, z: 52, w: 16, d: 14 }],
  deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [],
});
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines: [lineRow(1, 'E', 290), lineRow(2, 'D', 180)], forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('D', 180), flagRow('E', 290)] },
};

const cells = new Uint8Array(SX * SY * SZ);
const index = (x, y, z) => (y * SZ + z) * SX + x;
for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 1;
const world = {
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

const events = [];
let last = null;
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
  broadcast: snap => { events.push(...snap.events); last = snap; } });
const policy = game.mode.policy, units = policy.units;
policy.waves.step = () => null; // no waves of its own
policy.lines.step = () => {};
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const soldier = (id, x, z) => {
  game.addClient(id, id);
  const p = game.entities.get(id);
  Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
  return p;
};
const frozen = (type, x, z) => {
  const u = units.spawn(type, x, GROUND, z, { force: true });
  u.behavior = { update() {} };
  return u;
};
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); };
const call = (id, x, z, yaw = 0) => policy.invasionAction(caller, { type: 'call', id, x, y: GROUND, z, yaw });

run(100);
const caller = soldier('c1', 200.5, 60.5);
policy.economy.set(20000);

// --- validation: nothing is paid for a refused call ---------------------------------------
{
  eq(call('lance', 9999, 60).reason, 'bounds', 'outside the map');
  Object.assign(caller, { x: 20.5 });
  eq(call('lance', 400, 60).reason, 'range', 'too far away');
  eq(policy.economy.supply, 20000, 'refusals are free');
  Object.assign(caller, { x: 200.5 });
}

// --- airstrike ------------------------------------------------------------------------------
{
  // yaw256 192 faces +X: the carpet walks east, away from the caller.
  const pattern = bombPattern(300.5, 60.5, 192 / 256 * Math.PI * 2);
  eq(pattern.length, AIRSTRIKE.rows * 2, 'two bombs per row');
  ok(pattern.at(-1).x - pattern[0].x > 45, 'the carpet walks along the facing');
  ok(pattern.every(b => Math.abs(b.z - 60.5) < 7), 'and stays a narrow strip');
  const inside = [276, 292, 308, 324].map(x => frozen('acolyte', x + 0.5, 60.5));
  const outside = frozen('acolyte', 300.5, 100.5);
  const friend = soldier('f1', 300.5, 61.5);
  const wall = policy.structures.place('wall', { x: 296, y: GROUND, z: 58 }, 0, null, { free: true, instant: true });
  ok(wall.ok, `wall placed: ${wall.reason}`);
  events.length = 0;
  const kills = caller.kills;
  ok(call('airstrike', 300, 60, 192).ok, 'airstrike accepted');
  eq(policy.economy.supply, 20000 - SUPPORT_CALLS.airstrike.cost, 'and paid');
  eq(call('airstrike', 300, 60, 192).reason, 'cooldown', 'cooldown holds');
  run(TICK_MS * 2);
  const announced = fx('sup_air')[0];
  ok(announced && announced[7].length === AIRSTRIKE.rows * 2, 'the bomb run is announced for the jets');
  ok(inside.every(u => u.alive), 'nothing happens before the delay');
  run(SUPPORT_CALLS.airstrike.delayMs + 2500);
  eq(fx('boom').filter(row => row[5] === 'airstrike').length, AIRSTRIKE.rows * 2, 'every bomb lands once');
  ok(inside.every(u => !u.alive), 'units in the carpet die');
  ok(outside.alive && outside.hp === outside.maxHp, 'units beside it are untouched');
  eq(caller.kills - kills, inside.length, 'the caller is credited');
  ok(events.some(e => e.kind === 'kill' && e.killer === 'c1' && e.weapon === 'airstrike' || (e.kind === 'kill' && e.killer === 'c1' && e.vtype === 'acolyte')), 'kill events name the caller');
  eq(friend.hp, 100, 'no friendly fire');
  eq(policy.structures.get(wall.structure.id)?.hp, wall.structure.maxHp, 'defender walls keep their voxels and health');
  policy.structures.remove(wall.structure.id);
  friend.state = 'dead';
  friend.respawnAt = Infinity;
  clear();
}

// --- orbital lance --------------------------------------------------------------------------
{
  const core = frozen('acolyte', 340.5, 40.5), rim = frozen('acolyte', 349.5, 40.5), far = frozen('acolyte', 362.5, 40.5);
  const flyer = units.spawn('moth', 342.5, GROUND + 14, 42.5, { force: true });
  flyer.behavior = { update() {} };
  const giant = frozen('cathedral', 340.5, 33.5);
  events.length = 0;
  ok(call('lance', 340, 40).ok, 'lance accepted');
  run(TICK_MS * 2);
  eq(fx('sup_lance')[0]?.[6], LANCE.radius, 'the warning ring is announced');
  run(SUPPORT_CALLS.lance.delayMs - 400);
  ok(core.alive && !fx('sup_beam').length, 'no damage during the warning');
  run(800);
  eq(fx('sup_beam').length, 1, 'the beam fires');
  ok(!core.alive && !rim.alive, 'units in the ring die');
  ok(!flyer.alive, 'so do flyers over it');
  ok(far.alive, 'units outside the ring live');
  ok(giant.alive && giant.hp < giant.maxHp && giant.hp > giant.maxHp * 0.8, `a boss is hurt, not deleted (${giant.hp})`);
  clear();
}

// --- resupply -------------------------------------------------------------------------------
{
  const granted = [];
  policy.roles.supply = (p, opts) => { granted.push([String(p.id), opts]); return { any: true }; };
  caller.hp = 100;
  events.length = 0;
  ok(call('resupply', 220, 60).ok, 'resupply accepted');
  run(TICK_MS * 2);
  ok(fx('sup_drop').length === 1, 'the drop is announced');
  const hurt = soldier('w1', 221.5, 60.5);
  hurt.hp = 25;
  run(SUPPORT_CALLS.resupply.delayMs + RESUPPLY.descentMs - 800);
  eq(hurt.hp, 25, 'nothing while the crate is in the air');
  run(1500);
  eq(fx('sup_land').length, 1, 'the crate lands');
  eq(hurt.hp, 100, 'the soldier at the crate is healed');
  ok(granted.some(([id, opts]) => id === 'w1' && opts.mags > 0 && opts.bandages > 0), 'and resupplied');
  const row = last.match.conquest.invasion.calls.resupply.active?.[0];
  ok(row && row.length === 7 && row[6] < RESUPPLY.uses, 'the crate rides the snapshot with its uses');
  eq(fx('sup_take').filter(r => r[5] === 'w1').length, 1, 'once per cooldown');
  run(RESUPPLY.lifeMs);
  eq(fx('sup_gone').length, 1, 'the crate expires');
  ok(!last.match.conquest.invasion.calls.resupply.active, 'and leaves the snapshot');
  hurt.state = 'dead';
  hurt.respawnAt = Infinity;
}

// --- sentry pod -----------------------------------------------------------------------------
{
  events.length = 0;
  Object.assign(caller, { state: 'alive', hp: 100 });
  ok(call('sentry', 240, 90).ok, 'sentry accepted');
  const crushed = frozen('acolyte', 241.5, 90.5);
  run(SUPPORT_CALLS.sentry.delayMs + 300);
  eq(fx('sup_pod').length, 1, 'the pod is announced');
  eq(fx('sup_slam').length, 1, 'it slams down');
  ok(!crushed.alive, 'and crushes what stood there');
  const kills = caller.kills, targets = [270, 273, 276].map(x => frozen('acolyte', x + 0.5, 90.5));
  const far = frozen('acolyte', 240.5 + SENTRY.range + 25, 10.5);
  ok(last.match.conquest.invasion.calls.sentry.active?.[0]?.length === 7, 'the gun rides the snapshot');
  run(16000);
  ok(targets.every(u => !u.alive), 'the gun kills what it can see');
  eq(caller.kills - kills, targets.length, 'for the caller');
  ok(fx('sup_shot').length > 5, 'its shots go out as fx');
  ok(far.alive, 'units out of range live');
  run(SENTRY.lifeMs);
  eq(fx('sup_gone').length, 1, 'after 90 s the gun is gone');
  ok(!last.match.conquest.invasion.calls.sentry.active, 'and leaves the snapshot');
  clear();
}

eq(units.errors, 0, `no behavior threw: ${units.lastError?.stack ?? ''}`);
console.log(`invasion support: ${checks} checks passed`);
