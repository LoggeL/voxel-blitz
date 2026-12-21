// Drop pods on a synthetic map: where they may land, the fall, the load, what shooting one down does, the
// empty shells, and the caps.   node tools/invasion/droppods-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { POD_RULES } from '../../server/modes/conquest/invasion/droppods.js';
import { INVASION_RULES } from '../../shared/invasion/rules.js';
import { UNIT_STATE } from '../../shared/invasion/wire.js';
import { createStateApi } from '../../shared/world/state.js';
import { AIR, CORRUGATED_STEEL, GRASS, MC_WATER } from '../../shared/world/blocks.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 260, SY = 48, SZ = 200, GROUND = 9, dims = { sx: SX, sy: SY, sz: SZ };
const pristine = new Uint8Array(SX * SY * SZ);
const at = (x, y, z) => (y * SZ + z) * SX + x;
for (let y = 0; y < GROUND; y++) for (let z = 0; z < SZ; z++) for (let x = 0; x < SX; x++) pristine[at(x, y, z)] = GRASS;
// A lake of 40 x 40 and a big roof.
for (let z = 20; z < 60; z++) for (let x = 100; x < 140; x++) pristine[at(x, GROUND - 1, z)] = MC_WATER;
for (let z = 140; z < 180; z++) for (let x = 100; x < 140; x++) pristine[at(x, GROUND + 5, z)] = CORRUGATED_STEEL;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const lines = [{
  n: 1, name: 'LINE 1', flag: 'E', post: { ...spot(40, 100), radius: 12 }, buildZone: { x0: 40, z0: 40, x1: 100, z1: 160 },
  spawns: [['north', 30], ['center', 92], ['south', 154]].map(([side, z]) => ({ side, x: 210, z, w: 16, d: 16 })),
  lanes: [{ id: 'mid', points: [[256, 100], [40, 100]] }], deploy: [{ ...spot(12, 100), yaw: 0 }], airEntry: [{ x: 240, y: 30, z: 100 }],
  vehiclePads: [{ id: 'p', type: 'jeep', ...spot(80, 60), yaw: 0 }],
}];
const mapMeta = {
  id: 'longwatch', dimensions: dims, invasion: { lines, forge: null },
  spawns: { conquest: { alpha: [{ ...spot(12, 100), yaw: 0 }], bravo: [{ ...spot(240, 100), yaw: 0 }] } },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [{ id: 'E', name: 'Flag E', ...spot(40, 100), radius: 12, home: 'alpha', spawns: [{ ...spot(12, 100), yaw: 0 }] }] },
};
const world = createStateApi(pristine.slice(), new Int16Array(SX * SZ).fill(GROUND - 1), [spot(12, 100)], 'longwatch', mapMeta, dims, pristine);
const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: snap => { events.push(...snap.events); } });
const policy = game.mode.policy, units = policy.units, pods = policy.droppods, waves = policy.waves;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
game.addClient('h1', 'h1');
const soldier = game.entities.get('h1');
const park = (x = 20.5, z = 180.5) => Object.assign(soldier, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
park();
waves.step = () => null;
Object.assign(waves, { started: true, phase: 'assault', wave: 5, phaseEndsAt: Infinity });
run(3000);
const mobile = () => units.list().filter(u => !u.def.static && u.alive);
const near = (p, x, z) => Math.hypot(p.x - x, p.z - z);

// --- where -------------------------------------------------------------------------
ok(near(pods.spot(90.5, 110.5), 90.5, 110.5) < 0.1, 'open ground is taken as it is');
for (const [x, z, r, what] of [[45, 100, 16, 'post'], [80, 61, 9, 'vehicle pad']]) {
  const p = pods.spot(x, z);
  ok(p === null || near(p, x === 45 ? 40.5 : 80.5, x === 45 ? 100.5 : 60.5) >= r, `off the ${what}`);
  ok(p === null || near(p, x, z) <= POD_RULES.shift + 1, 'and never moved further than allowed');
}
eq(pods.spot(120, 40), null, 'not into water');
eq(pods.spot(120, 160), null, 'not onto a roof');
eq(pods.call({ x: 120, z: 40, units: ['acolyte'] }), false, 'a call without a place is refused');
eq(pods.call({ x: 90, z: 110, units: [] }), false, 'and so is an empty pod');
eq(pods.call({ x: 90, z: 110, units: ['acolyte', 'moth'] }), false, 'or one with a flyer in it');

// --- the fall and the load -----------------------------------------------------------
events.length = 0;
const load = ['acolyte', 'acolyte', 'scythe', 'warden'];
ok(pods.call({ x: 90, z: 110, units: load, delayMs: 500 }), 'a pod is called');
eq(pods.pending, 4, 'its load is pending at once');
run(400);
eq(units.countOf('pod'), 0, 'not in the air before its time');
run(200);
const pod = units.list().find(u => u.type === 'pod');
ok(pod.y > GROUND + 120 && pod.motion, 'then it falls from high up');
ok(fx('telegraph').some(row => row[6] === 'pod' && row[5] === POD_RULES.fallMs && Math.abs(row[1] - 90.5) < 1), 'with a ring where it will land');
eq([units.mobileCount, mobile().length], [0, 0], 'and is no unit of the wave itself');
park(92.5, 110.5);
run(POD_RULES.fallMs);
ok(fx('boom').some(row => row[5] === 'pod'), 'it hits the ground');
ok(soldier.hp < 100 || soldier.state !== 'alive', 'and hurts whoever stood in the ring');
park();
ok(world.getBlock(90, pod.y, 110) === CORRUGATED_STEEL, 'the hull is solid');
eq(pods.pending, 4, 'the doors are still shut');
run(POD_RULES.openMs + 4 * POD_RULES.stepMs + 200);
eq(mobile().map(u => u.type).sort(), [...load].sort(), 'the load steps out');
eq(pods.pending, 0, 'nothing is pending any more');
ok(mobile().every(u => near(u, 90.5, 110.5) < 12), 'beside it');
run(1200);
eq([units.countOf('pod'), pods.shells.length], [0, 1], 'an empty shell stays, no target any more');
ok(fx('pod_shell').some(row => row.length === 6), 'and is announced');
ok(pods.spot(90.5, 110.5) === null || near(pods.spot(90.5, 110.5), 90.5, 110.5) >= 6, 'the next one lands beside it');
{
  // Shot to pieces it is gone.
  const shell = pods.shells[0];
  for (const [x, y, z] of shell.cells.slice(0, 10)) world.setBlock(x, y, z, AIR);
  run(600);
  eq(pods.shells.length, 0, 'a shell shot to pieces falls apart');
  ok(fx('pod_gone').some(row => row[1] === shell.id) && shell.cells.every(([x, y, z]) => world.getBlock(x, y, z) === AIR), 'with nothing left in the air');
}
for (const u of units.list()) units.kill(u, { silent: true });

// --- shooting one down -----------------------------------------------------------------
ok(pods.call({ x: 90, z: 130, units: load }), 'another one');
run(1000);
let target = units.list().find(u => u.type === 'pod');
events.length = 0;
while (target.hp > target.maxHp * 0.5) { target.body.markHit('hull', null, 'small'); target.body.takeDamage(25, false, soldier, 'rifle'); }
run(100);
eq([pods.pending, fx('death').length], [2, 2], 'half its health is half the load');
{
  target.body.markHit('hull', null, 'small');
  if (target.body.takeDamage(target.maxHp * 4, false, soldier, 'rifle')) game.killPlayer(target.body, soldier, 'rifle', false);
  const supply = policy.economy.supply;
  run(100);
  eq(pods.pending, 0, 'shot down, it takes the rest with it');
  ok(policy.economy.supply > supply, 'and pays for them');
  run(6000);
  eq([mobile().length, pods.shells.length, units.countOf('pod')], [0, 0, 0], 'nothing arrives');
}

// --- caps ----------------------------------------------------------------------------------
let called = 0;
for (let i = 0; i < 10; i++) if (pods.call({ x: 70 + (i % 5) * 16, z: 90 + (i > 4 ? 30 : 0), units: ['acolyte', 'acolyte'] })) called++;
eq(called, POD_RULES.cap, 'at most six pods at once');
const cap = INVASION_RULES.maxAlive;
const filler = [];
while (units.mobileCount < cap - 3) filler.push(units.spawn('acolyte', 150 + filler.length % 40, GROUND, 70 + Math.floor(filler.length / 40), { force: true }));
run(9000);
ok(units.mobileCount <= cap && pods.pending >= 12 - 3 - 1, `a full field keeps the rest inside (${units.mobileCount} of ${cap}, ${pods.pending} waiting)`);
for (const u of filler) units.kill(u, { silent: true });
run(4000);
eq([pods.pending, pods.shells.length], [0, POD_RULES.cap], 'and lets them out when there is room');
eq(units.errors, 0, 'no unit behavior failed');
pods.call({ x: 90, z: 60, units: ['acolyte'] });
pods.reset();
eq([pods.pending, pods.shells.length], [0, 0], 'reset clears everything');

// The debug step.
policy.debugEnabled = true;
ok(policy.invasionAction(soldier, { type: 'debug', command: 'pod', arg: '90_60' }).ok, 'inv:debug:pod calls one');
console.log(`droppods-test: ${checks} checks passed`);
process.exit(0);
