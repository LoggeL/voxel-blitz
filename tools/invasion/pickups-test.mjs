// Invasion choir cores: drops by tier, landing, pickup (ammo + team supply), bot grace, expiry,
// late-join keyframes, and the client module against the same inv_fx entries.
//   node tools/invasion/pickups-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { CORE_RULES as R, coreTier } from '../../server/modes/conquest/invasion/pickups.js';
import { kitLoadout } from '../../shared/conquest-kits.js';
import { UNIT_DEFS } from '../../shared/invasion/units/index.js';
import * as THREE from '../../public/js/vendor/three.module.js';
import { create as createClient, coreLabel } from '../../public/js/invasion/fx/pickups.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

// --- which units drop what --------------------------------------------------------------------
for (const def of UNIT_DEFS) {
  const want = def.boss ? 3 : { light: 0, medium: 0, heavy: 1, siege: 2 }[def.armor];
  eq(coreTier(def), want, `${def.id}: core tier`);
}

// --- server, on a flat synthetic map ------------------------------------------------------------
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
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: snap => { events.push(...snap.events); } });
const policy = game.mode.policy, units = policy.units, pickups = policy.pickups;
const run = ms => {
  for (let t = 0; t < ms - 1e-6; t += TICK_MS) {
    policy.waves.phaseEndsAt = 1e12; // stay in the build phase: no wave walks into the test
    game.step(TICK_MS);
  }
};
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const soldier = (id, x, z) => {
  game.addClient(id, id);
  const p = game.entities.get(id);
  Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
  Object.assign(policy.roles._state(p), { kit: 'assault', variant: 0, gadget: 0 });
  return p;
};
const place = (p, x, z) => Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, state: 'alive', hp: 100 });
const destroy = (type, x, y, z, killer) => {
  const u = units.spawn(type, x, y, z, { force: true });
  ok(u, `${type} spawns`);
  u.x = x; u.y = y; u.z = z;
  u.body.markHit(null, null, 'explosive').takeDamage(1e7, false, killer, 'rocket');
  game.killPlayer(u.body, killer, 'rocket', false);
  ok(!u.alive, `${type} is destroyed`);
  return u;
};
const wipe = () => {
  for (const u of units.list()) units.kill(u, { silent: true });
  units.dying = [];
  pickups.reset();
  run(TICK_MS * 2);
  events.length = 0;
};

run(TICK_MS * 3);
const human = soldier('h1', 30.5, 110.5);
const slot = kitLoadout('assault', 0, 0).weapon;
run(TICK_MS * 2);
wipe();

// Light units drop nothing.
destroy('acolyte', 200.5, GROUND, 40.5, human);
run(TICK_MS * 3);
eq(pickups.size, 0, 'a light unit drops no core');
eq(fx('core').length, 0, 'and nothing is replicated');
wipe();

// A heavy unit drops a tier 1 core under its wreck; a second report of the same kill adds nothing.
const stilt = destroy('stilt', 220.5, GROUND, 40.5, human);
pickups.onUnitKilled(stilt, human);
run(TICK_MS * 3);
eq(pickups.size, 1, 'a heavy unit drops one core');
let core = pickups.list()[0];
eq([core.tier, core.x, core.y, core.z], [1, 220.5, GROUND, 40.5], 'it lies on the ground under the wreck');
const spawned = fx('core');
eq(spawned.length, 1, 'one core entry');
eq(spawned[0].slice(1, 3), [core.id, 1], 'with id and tier');
ok(spawned[0][4] > GROUND + 2, 'it starts at the centre of the unit');
ok(fx('cores').some(row => row[1].length === 1 && row[1][0][0] === core.id), 'a keyframe lists it');

// Nobody in reach: it stays. Walking over it pays ammo to the soldier and supply to the team.
run(R.armMs + 200);
eq(pickups.size, 1, 'it waits for a soldier');
human.reserve[slot] = 0;
let supply = policy.economy.supply;
place(human, core.x + 0.6, core.z);
run(TICK_MS * 3);
eq(pickups.size, 0, 'walking over it takes it');
ok(human.reserve[slot] > 0, 'the soldier got magazines');
eq(policy.economy.supply, supply + R.tiers[1].supply, 'the team got supply');
let take = fx('core_take');
eq(take.length, 1, 'one take entry');
eq(take[0].slice(1, 4), [core.id, 'h1', 1], 'with core, taker and tier');
ok(take[0][4] >= 1 && take[0][4] <= R.tiers[1].mags, 'and the magazines actually given');
eq(take[0][7], R.tiers[1].supply, 'and the supply paid');
place(human, 30.5, 110.5);
wipe();

// Siege units drop a bigger core; a full soldier still collects it for the team.
destroy('abbot', 240.5, GROUND, 40.5, human);
run(R.armMs + 200);
core = pickups.list()[0];
eq(core.tier, 2, 'a siege unit drops a great core');
Object.assign(policy.roles._state(human), { kit: null });
supply = policy.economy.supply;
place(human, core.x, core.z);
run(TICK_MS * 3);
eq(pickups.size, 0, 'no room for ammo: it is taken anyway');
eq(fx('core_take')[0].slice(4), [0, 0, 0, R.tiers[2].supply], 'for the supply alone');
eq(policy.economy.supply, supply + R.tiers[2].supply, 'paid to the team');
Object.assign(policy.roles._state(human), { kit: 'assault' });
place(human, 30.5, 110.5);
wipe();

// Armed only after the flight, and never from a seat.
destroy('stilt', 260.5, GROUND, 40.5, human);
core = pickups.list()[0];
place(human, core.x, core.z);
run(R.armMs - 200);
eq(pickups.size, 1, 'a core in flight cannot be taken');
place(human, 30.5, 110.5);
run(400);
place(human, core.x, core.z);
human.vehicleId = 'tank-1';
pickups.tick(0);
eq(pickups.size, 1, 'a soldier in a vehicle does not take it');
human.vehicleId = null;
run(TICK_MS * 3);
eq(pickups.size, 0, 'on foot he does');
place(human, 30.5, 110.5);
wipe();

// A flyer's core comes down to the ground, also when it died without a killer (a crash through api.kill).
const seraph = units.spawn('seraph', 280.5, 22, 40.5, { force: true });
units.api.kill(seraph);
run(TICK_MS * 3);
eq(pickups.size, 1, 'a crash drops a core too');
eq(pickups.list()[0].y, GROUND, 'on the ground');
run(TICK_MS * 6);
eq(pickups.size, 1, 'exactly once, although the wreck stays in the dying list');
wipe();

// A crater under a lying core lets it fall.
for (let x = 299; x <= 302; x++) for (let z = 39; z <= 42; z++) for (let y = GROUND; y < GROUND + 2; y++) world.setBlock(x, y, z, 1);
destroy('stilt', 300.5, GROUND + 2, 40.5, human);
run(TICK_MS * 3);
core = pickups.list()[0];
eq(core.y, GROUND + 2, 'the core lies on the mound');
for (let x = 299; x <= 302; x++) for (let z = 39; z <= 42; z++) for (let y = GROUND; y < GROUND + 2; y++) world.setBlock(x, y, z, 0);
events.length = 0;
run(R.settleMs + 200);
eq(core.y, GROUND, 'and falls when the mound is gone');
ok(fx('core').some(row => row[1] === core.id && row[7] === GROUND), 'the move is replicated');
wipe();

// Allied bots leave a fresh core to the humans, then take it.
destroy('stilt', 200.5, GROUND, 90.5, human);
core = pickups.list()[0];
const bot = soldier('b1', core.x, core.z);
bot.bot = true;
bot.beforeDamage = () => 0;
const hold = ms => { for (let t = 0; t < ms; t += 500) { place(bot, core.x, core.z); run(500); } };
hold(R.botGraceMs - 1500);
eq(pickups.size, 1, 'a bot waits out the grace time');
hold(2500);
eq(pickups.size, 0, 'and takes it afterwards');
eq(fx('core_take')[0][2], 'b1', 'as the collector');
game.entities.delete('b1');
wipe();

// Late joiners: keyframes while cores lie, one at once when a human arrives, expiry after 30 s.
destroy('cathedral', 340.5, GROUND, 20.5, human);
run(TICK_MS * 3);
core = pickups.list()[0];
eq(core.tier, 3, 'the boss drops a heart core');
events.length = 0;
run(R.keyframeMs + 300);
ok(fx('cores').length >= 1, 'a keyframe every couple of seconds');
events.length = 0;
soldier('h2', 30.5, 100.5);
run(TICK_MS * 3);
const joined = fx('cores');
ok(joined.length >= 1 && joined[0][1][0][0] === core.id && joined[0][1][0][5] > 0, 'a joining human gets one at once, with the time left');
run(R.lifeMs - R.keyframeMs - 2500);
eq(pickups.size, 1, 'it lies for 30 s');
run(2500);
eq(pickups.size, 0, 'then it expires');
ok(fx('core_gone').some(row => row[1] === core.id), 'and says so');

// A new match clears the clients.
destroy('stilt', 220.5, GROUND, 20.5, human);
pickups.reset();
events.length = 0;
run(TICK_MS * 3);
ok(fx('cores').some(row => row[1].length === 0), 'reset sends an empty keyframe');

// --- client ----------------------------------------------------------------------------------------
{
  const toasts = [], camera = new THREE.PerspectiveCamera();
  camera.position.set(10, 3.6, 10);
  const ctx = { THREE, root: new THREE.Group(), camera, selfId: 'me', players: [{ id: 'mate', x: 4, y: 2, z: 4 }],
    fx: { sparks() {}, emit() {} }, hud: { powerup: event => toasts.push(event) } };
  const client = createClient(ctx);
  const tick = seconds => { for (let t = 0; t < seconds - 1e-9; t += 1 / 30) client.update(1 / 30); };

  client.onEvent(['core', 1, 1, 20, 6, 20, 21, 2, 20, 30000]);
  let c = client.cores.get(1);
  ok(c && c.mode === 'drop', 'client: a core flies out of the wreck');
  tick(1);
  eq([c.mode, c.holder.position.x, c.holder.position.y, c.holder.position.z], ['rest', 21, 2, 20], 'client: and lands on its spot');
  eq(c.lit, 1, 'client: steady while fresh');
  client.onEvent(['cores', [[1, 1, 21, 2, 20, 5000], [2, 2, 30, 2, 30, 20000]]]);
  ok(client.cores.get(2)?.mode === 'rest', 'client: a keyframe adds cores a late joiner missed');
  const seen = new Set();
  for (let i = 0; i < 90; i++) { client.update(1 / 30); seen.add(c.lit); }
  eq([...seen].sort(), [0, 1], 'client: it blinks in its last seconds');
  eq(client.cores.get(2).lit, 1, 'client: the other one does not');

  client.onEvent(['core', 1, 1, 21, 2, 20, 21, 0, 20, 2000]);
  tick(0.8);
  eq(c.holder.position.y, 0, 'client: a settled core moves to its new floor');

  client.onEvent(['core_take', 1, 'me', 1, 2, 1, 0, 75]);
  eq(toasts, [{ type: 'ammo', label: 'CHOIR CORE · +2 MAG · +1 GRENADE · +75 SUPPLY' }], 'client: the taker reads what he got');
  tick(0.5);
  ok(!client.cores.has(1), 'client: the taken core is gone');
  client.onEvent(['core_take', 2, 'mate', 2, 4, 2, 1, 200]);
  eq(toasts.length, 1, 'client: no toast for a mate\'s pickup');
  tick(0.5);
  eq(client.cores.size, 0, 'client: nothing left');

  client.onEvent(['core', 3, 3, 5, 12, 5, 6, 2, 5, 30000]);
  client.onEvent(['core_gone', 3]);
  tick(0.7);
  ok(!client.cores.has(3), 'client: an expired core fizzles out');
  client.onEvent(['cores', [[4, 1, 8, 2, 8, 9000]]]);
  client.onEvent(['cores', []]);
  tick(0.7);
  eq(client.cores.size, 0, 'client: an empty keyframe clears the field');
  client.onEvent(['core', 5, 1, 1, 4, 1, 1, 2, 1, 500]);
  tick(5);
  eq(client.cores.size, 0, 'client: a core whose removal never arrived does not stay forever');

  eq(coreLabel(3, 0, 0, 1, 600), 'HEART CORE · +1 ROCKET · +600 SUPPLY', 'client: label leaves out what was not given');
  client.onEvent(['core', 6, 1, 1, 4, 1, 1, 2, 1, 30000]);
  client.dispose();
  eq([ctx.root.children.length, client.cores.size], [0, 0], 'client: dispose removes everything');
}

console.log(`invasion pickups-test: ${checks} checks ok`);
