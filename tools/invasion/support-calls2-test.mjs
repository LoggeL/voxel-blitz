// NAPALM RUN and EMP STRIKE on a synthetic map, through the real engine
// (catalog, wire action, damage over time, freezing, falling flyers, snapshot).
//   node tools/invasion/support-calls2-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { EMP } from '../../server/modes/conquest/invasion/support/calls/emp.js';
import { NAPALM, firePatches } from '../../server/modes/conquest/invasion/support/calls/napalm.js';
import { formatInvasionAction, parseInvasionAction } from '../../shared/invasion/actions.js';
import { SUPPORT_CALLS } from '../../shared/invasion/rules.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 48, SZ = 120, GROUND = 2;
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
policy.callsOf = () => Object.keys(SUPPORT_CALLS); // every call on one belt
policy.waves.step = () => null;
policy.lines.step = () => {};
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const soldier = (id, x, z) => {
  game.addClient(id, id);
  const p = game.entities.get(id);
  Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
  return p;
};
// A unit whose behavior only counts how often it was allowed to think.
const dummy = (type, x, z, y = GROUND) => {
  const u = units.spawn(type, x, y, z, { force: true });
  u.behavior = { thought: 0, update() { this.data.thought++; }, data: u.data };
  u.data.thought = 0;
  return u;
};
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); };
const call = (id, x, z, yaw = 0) => policy.invasionAction(caller, { type: 'call', id, x, y: GROUND, z, yaw });
const rowsOf = id => last.match.conquest.invasion.calls[id].active;

run(100);
const caller = soldier('c1', 200.5, 60.5);
policy.economy.set(20000);

// --- catalog and wire ------------------------------------------------------------------------
{
  eq(Object.keys(SUPPORT_CALLS).slice(0, 6), ['airstrike', 'lance', 'resupply', 'sentry', 'napalm', 'emp'], 'the standard calls, in order');
  for (const id of ['napalm', 'emp']) {
    const action = { type: 'call', id, x: 300, y: 2, z: 60, yaw: 192 };
    eq(parseInvasionAction(formatInvasionAction(action)), action, `${id} travels over the wire`);
  }
}

// --- napalm run ------------------------------------------------------------------------------
{
  // yaw256 192 faces +X: the strip runs east-west, x about 276..324, z 56..65.
  const patches = firePatches(300.5, 60.5, 192 / 256 * Math.PI * 2);
  eq(patches.length, NAPALM.patches, 'twelve patches');
  ok(patches.at(-1).x - patches[0].x > 40 && patches.every(p => Math.abs(p.z - 60.5) < 0.1), 'along the facing');
  const near = dummy('acolyte', 281.5, 61.5), farEnd = dummy('acolyte', 320.5, 59.5);
  const heavy = dummy('stilt', 300.5, 60.5);
  const beside = dummy('acolyte', 300.5, 78.5), flyer = dummy('moth', 300.5, 60.5, GROUND + 12);
  const friend = soldier('f1', 296.5, 61.5);
  const wall = policy.structures.place('wall', { x: 306, y: GROUND, z: 58 }, 0, null, { free: true, instant: true });
  ok(wall.ok, `wall placed: ${wall.reason}`);
  events.length = 0;
  const kills = caller.kills;
  ok(call('napalm', 300, 60, 192).ok, 'napalm accepted');
  eq(policy.economy.supply, 20000 - SUPPORT_CALLS.napalm.cost, 'and paid');
  eq(call('napalm', 300, 60, 192).reason, 'cooldown', 'cooldown holds');
  run(TICK_MS * 2);
  eq(fx('sup_napalm')[0]?.[8]?.length, NAPALM.patches, 'the run is announced with its patches');
  run(SUPPORT_CALLS.napalm.delayMs - 400);
  ok(near.alive && near.hp === near.maxHp, 'nothing burns before the jet arrived');
  run(4500);
  ok(!near.alive && !farEnd.alive, 'light units in the strip burn down, at both ends');
  eq(caller.kills - kills, 2, 'for the caller');
  ok(heavy.alive && heavy.hp < heavy.maxHp && heavy.hp > heavy.maxHp * 0.8, `armour slows the fire down (${heavy.hp}/${heavy.maxHp})`);
  ok(beside.alive && beside.hp === beside.maxHp, 'units beside the strip are safe');
  ok(flyer.alive && flyer.hp === flyer.maxHp, 'flyers above it are safe');
  eq(friend.hp, 100, 'no friendly fire');
  eq(policy.structures.get(wall.structure.id)?.hp, wall.structure.maxHp, 'defender walls do not burn');
  ok(rowsOf('napalm')?.[0]?.[7]?.length === NAPALM.patches, 'the fire rides the snapshot');
  run(3500);
  const late = dummy('acolyte', 290.5, 60.5);
  run(2000);
  ok(!late.alive || late.hp < late.maxHp, 'it still burns after eight seconds');
  run(3500);
  ok(!rowsOf('napalm'), 'and is out after ten');
  const after = dummy('acolyte', 290.5, 60.5);
  run(1500);
  ok(after.alive && after.hp === after.maxHp, 'cold ground hurts nobody');
  policy.structures.remove(wall.structure.id);
  friend.state = 'dead';
  friend.respawnAt = Infinity;
  clear();
}

// --- emp strike ------------------------------------------------------------------------------
{
  const inside = dummy('acolyte', 352.5, 60.5), outside = dummy('acolyte', 340.5 + EMP.radius + 6, 60.5);
  const flyer = dummy('seraph', 336.5, 64.5, GROUND + 16);
  const leaper = dummy('hound', 334.5, 56.5);
  const walker = units.spawn('acolyte', 344.5, GROUND, 54.5, { force: true });
  const realBehavior = walker.behavior, innerBehavior = inside.behavior;
  events.length = 0;
  Object.assign(caller, { state: 'alive', hp: 100, x: 200.5 });
  ok(call('emp', 340, 60).ok, 'emp accepted');
  run(TICK_MS * 2);
  eq(fx('sup_empw')[0]?.[6], EMP.radius, 'the ring is announced');
  run(SUPPORT_CALLS.emp.delayMs - 500);
  ok(!inside.data._emp && inside.data.thought > 0, 'units think until it goes off');
  leaper.y = GROUND + 7;
  leaper.motion = { kind: 'leap', step: () => false };
  run(700);
  const strike = fx('sup_emp')[0];
  ok(strike, 'the pulse fires');
  eq([...strike[7]].sort((a, b) => a - b), [inside.n, flyer.n, leaper.n, walker.n].sort((a, b) => a - b), 'it catches what stands or flies within 18 m');
  ok(!outside.data._emp, 'and nothing beyond');
  ok(!leaper.motion, 'a leap breaks off');
  const thought = inside.data.thought, far = outside.data.thought, at = [walker.x, walker.z];
  ok(rowsOf('emp')?.[0]?.[2]?.length === 4, 'frozen units ride the snapshot');
  run(2500);
  eq(inside.data.thought, thought, 'a frozen unit does not think');
  ok(outside.data.thought > far, 'the others do');
  eq([walker.x, walker.z], at, 'a real unit stays where it was');
  ok(Math.abs(flyer.y - GROUND) < 0.2, `the gunship is on the ground (${flyer.y})`);
  ok(flyer.alive && flyer.hp < flyer.maxHp * 0.75 && flyer.hp > flyer.maxHp * 0.5, `and the fall hurt it (${flyer.hp}/${flyer.maxHp})`);
  ok(Math.abs(leaper.y - GROUND) < 0.2, 'so is the hound that was in mid-air');
  run(EMP.freezeMs);
  ok(!inside.data._emp && inside.behavior === innerBehavior, 'after 5 s the behavior is back');
  ok(walker.behavior === realBehavior, 'for real units too');
  ok(inside.data.thought > thought, 'and it thinks again');
  ok(!rowsOf('emp'), 'the call has left the snapshot');
  clear();
}

eq(units.errors, 0, `no behavior threw: ${units.lastError?.stack ?? ''}`);
console.log(`invasion napalm + emp: ${checks} checks passed`);
