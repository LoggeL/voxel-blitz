#!/usr/bin/env node
// The spillway set piece of line 4 on the real longwatch map: the line falls, the flood is
// telegraphed, takes the light and medium machines on the low ground, stuns the heavy ones,
// spares soldiers and dry ground, drains again and stays inside its voxel caps. Seconds.
//   node tools/invasion/setpiece-staustufe-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { STAUSTUFE_RULES as RULES } from '../../server/modes/conquest/invasion/setpieces/staustufe.js';
import { MC_WATER } from '../../shared/world/blocks.js';
import { UNIT_STATE } from '../../shared/invasion/wire.js';
import { loadLongwatch } from './map-preview.mjs';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const { world, meta } = loadLongwatch();
const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta: meta, world,
  broadcast: snap => { events.push(...snap.events); } });
const policy = game.mode.policy, units = policy.units, api = units.api;
policy.debugEnabled = true;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const titles = () => fx('banner').filter(row => String(row[1]).startsWith('setpiece:4')).map(row => row[2]);

game.addClient('p1', 'p1');
const human = game.entities.get('p1');
// Already clear: on the plateau west of the water, outside every unit's business.
const place = () => Object.assign(human, { x: 236.5, y: api.groundY(236.5, 100.5), z: 100.5, vx: 0, vy: 0, vz: 0,
  hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
place();
policy.beginLive?.();
run(400);
eq(policy.phase, 'live', 'the match is live');
ok(policy.lines.setFront(4), 'front at line 4');
run(200);
for (const u of units.list()) units.kill(u, { silent: true });
// Freeze the machines' own brains: this test is about what the water does to them.
const real = units._call.bind(units);
units._call = (u, hook, ...args) => (hook === 'update' ? (api.staggered(u, args[2]), undefined) : real(u, hook, ...args));
place();

const at = (type, x, z, y = null) => {
  let feet = y;
  if (feet === null) { feet = 52; while (feet > 1 && !api.solid(x, feet - 1, z)) feet--; }
  const u = units.spawn(type, x, feet, z, { force: true });
  assert.ok(u, `spawned ${type}`);
  return u;
};
const light = [at('acolyte', 304.5, 160.5), at('scythe', 298.5, 150.5), at('acolyte', 345.5, 160.5), at('hound', 383.5, 138.5)];
const medium = [at('warden', 312.5, 168.5), at('cantor', 380.5, 186.5)];
const heavy = [at('sexton', 306.5, 146.5), at('plowshare', 384.5, 158.5)];
const dry = at('acolyte', 244.5, 250.5);
const onCrest = at('acolyte', 337.5, 160.5, 55);
const flyer = at('moth', 310.5, 160.5, 62);
const heavyHp = heavy.map(u => u.hp);

// A soldier who is not clear yet, in the middle of the apron.
game.addClient('p2', 'p2');
const slow = game.entities.get('p2');
Object.assign(slow, { x: 290.5, y: api.groundY(290.5, 176.5), z: 176.5, vx: 0, vy: 0, vz: 0,
  hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
let wetNear = 0, eastmost = 0;
const push = game.pushBlockDelta.bind(game);
game.pushBlockDelta = (x, y, z, id) => {
  if (id === MC_WATER) {
    eastmost = Math.max(eastmost, x);
    if ((x + 0.5 - slow.x) ** 2 + (z + 0.5 - slow.z) ** 2 < 16) wetNear++;
  }
  return push(x, y, z, id);
};
// The director stands still; only its hold is read.
policy.waves.phase = 'assault';
policy.waves.step = () => null;
events.length = 0;
human.hp = 100;
game.tickEvents.length = 0;
ok(policy.lines.forceLoss(), 'line 4 falls');
run(TICK_MS * 3);
eq(policy.lines.front, 5, 'the front is line 5');
eq(titles(), ['SPILLWAY CHARGE ARMED'], 'the charge announces itself');
ok(fx('telegraph').length >= 6, 'warning rings along the path');
ok(policy.waves.holdUntil - game.now > 24000 && policy.waves.nextGroupAt >= policy.waves.holdUntil, 'reinforcements wait for the water');

run(RULES.warnS * 1000 - 500);
ok([...light, ...medium].every(u => u.alive), 'nothing happens before the three seconds are up');
ok(!policy.staustufeStats.edits, 'no voxel moves during the warning');

let maxEditsPerTick = 0, last = 0, stunnedSeen = false, t = 0;
const stats = policy.staustufeStats;
for (; t < 14000 && !stats.done; t += TICK_MS) {
  game.step(TICK_MS);
  maxEditsPerTick = Math.max(maxEditsPerTick, stats.edits - last);
  last = stats.edits;
  if (heavy.every(u => u.alive && u.state === UNIT_STATE.STAGGER && u.motion?.kind === 'flood')) stunnedSeen = true;
}
ok(stats.done, 'the surge finishes');
ok(t < 8500, `it is over in ${Math.round(t)} ms`);
eq(titles(), ['SPILLWAY CHARGE ARMED', 'SPILLWAY SWEPT'], 'banners in order');
ok(light.every(u => !u.alive), 'light machines on the low ground are destroyed');
ok(medium.every(u => !u.alive), 'medium machines on the low ground are destroyed');
ok(heavy.every(u => u.alive), 'heavy and siege machines survive');
ok(stunnedSeen, 'and are stunned');
ok(heavy.every((u, i) => u.hp < heavyHp[i] && u.hp >= 1), 'and battered');
ok(dry.alive && onCrest.alive && flyer.alive, 'dry ground, the crest and the air are untouched');
eq(stats.swept, light.length + medium.length, 'swept count');
eq(stats.stunned, heavy.length, 'stunned count');
eq(human.hp, 100, 'the soldier who was clear is unhurt');
eq(slow.hp, 100, 'and so is one who was not');
eq(wetNear, 0, 'no water is poured onto a soldier');
ok(eastmost >= 385, `the water reaches the basin (x ${eastmost})`);
ok(stats.water > 300 && stats.water <= RULES.water.maxBlocks, `water voxels capped: ${stats.water}`);
ok(stats.mud <= RULES.mud.maxBlocks, `mud voxels capped: ${stats.mud}`);
ok(stats.edits <= 2 * RULES.water.maxBlocks + RULES.mud.maxBlocks + 120, `all edits capped: ${stats.edits}`);
let left = 0;
for (const zone of RULES.zones) for (let x = zone.x0; x <= zone.x1; x++) for (let z = zone.z0; z <= zone.z1; z++) {
  for (let y = 25; y <= zone.maxY + 3; y++) {
    if (world.getBlock(x, y, z) === MC_WATER && !(x >= 288 && x < 342 && z >= 96 && z <= 143 && y <= 45)) left++;
  }
}
eq(left, 0, 'no surge water is left behind (the reservoir aside)');
eq(units.errors, 0, 'no behavior or motion errors');

// Every lane of the next fight and of the lost sector is still walkable ground (mud replaces, never stacks).
for (const line of [meta.invasion.lines[3]]) for (const lane of line.lanes) {
  for (const [x, z] of lane.points) {
    let y = x > 330 && x < 343 ? 52 : 60;
    while (y > 1 && !api.solid(x + 0.5, y - 1, z + 0.5)) y--;
    ok(!api.solid(x + 0.5, y, z + 0.5) && world.getBlock(x, y, z) !== MC_WATER, `lane ${lane.id} open at ${x},${z}`);
  }
}

run(RULES.stun.heavy.ms + 500);
ok(heavy.every(u => !u.alive || u.motion?.kind !== 'flood'), 'the stun ends');

// Once per match: a retaken line that falls again fires nothing.
events.length = 0;
ok(policy.lines.setFront(4), 'line 4 retaken');
ok(policy.lines.forceLoss(), 'and lost again');
run(600);
eq(titles(), [], 'the charge is spent');

console.log(`setpiece-staustufe-test: ${checks} checks ok (surge ${(t / 1000).toFixed(1)} s, ${stats.water} water, ${stats.mud} mud, ${stats.edits} edits, max ${maxEditsPerTick}/tick)`);
