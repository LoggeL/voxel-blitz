// Invasion set piece of line 5 on the real Longwatch map: the Keep's salvo fires once, when the post is
// half taken, after 3 s of warning; it clears machines on the post and the approach, spares soldiers
// and most of a boss, throws the capture bar back, stays under its voxel cap and closes no lane. Seconds.
//   node tools/invasion/setpiece-keep-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { KEEP_SALVO, salvoPlan } from '../../server/modes/conquest/invasion/setpieces/keep.js';
import { loadLongwatch, walkabilityReport } from './map-preview.mjs';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };

const map = loadLongwatch();
const { world, meta } = map;
const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta: meta, world,
  broadcast: snap => { events.push(...snap.events); } });
const policy = game.mode.policy, units = policy.units, api = units.api;
let dug = 0;
const setBlock = world.setBlock.bind(world);
world.setBlock = (x, y, z, id, ...rest) => {
  const done = setBlock(x, y, z, id, ...rest);
  if (done !== false && id === 0) dug++;
  return done;
};
const run = (ms, each = () => {}) => {
  for (let t = 0; t < ms - 1e-6; t += TICK_MS) {
    policy.waves.phaseEndsAt = 1e12; // stay in the build phase: no wave walks into the test
    game.step(TICK_MS);
    each();
  }
};
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const banners = key => fx('banner').filter(row => row[1] === key);

game.addClient('h1', 'h1');
run(300);
ok(policy.phase === 'live', 'the match is live');
// Only the salvo's own voxel edits are counted here.
policy.wardamage.tick = () => {};
policy.outposts.tick = () => {};
policy.fieldworks.tick = () => {}; // the guns of the line itself shoot sooner than those of the keep
ok(policy.lines.setFront(5), 'line 5 is the front');
const front = policy.lines.frontLine(), def = front.def, post = def.post;
const plan = salvoPlan(def);
ok(plan.length >= 16 && plan.length <= 26, `a salvo of ${plan.length} shells`);
ok(new Set(plan.filter(s => s.row > 0).map(s => s.gun)).size === 3, 'all three lanes are shelled');

// A soldier who has fallen back stands on the center lane, right under an impact point.
const human = game.entities.get('h1');
const stand = plan.find(s => s.row === 1 && s.gun === 1);
const park = () => Object.assign(human, { x: stand.x, y: api.groundY(stand.x, stand.z), z: stand.z, vx: 0, vy: 0, vz: 0, state: 'alive',
  spawnProtected: false, spawnProtectedUntil: 0 });
human.hp = 100;
park();
let hurt = 0;
const takeDamage = human.takeDamage.bind(human);
human.takeDamage = (amount, ...rest) => { hurt += amount; return takeDamage(amount, ...rest); };

const spawn = (type, x, z) => {
  const u = units.spawn(type, x, api.groundY(x, z), z, { force: true });
  ok(u, `${type} spawns`);
  u.behavior = {};
  return u;
};
const horde = [];
for (let i = 0; i < 6; i++) horde.push(spawn('acolyte', post.x + 3 + (i % 3), post.z - 3 + (i >> 1) * 2));
for (const s of plan.filter(s => s.row >= 2 && s.row <= 3)) horde.push(spawn('acolyte', s.x + 1, s.z + 1));
const lanePoint = plan.find(s => s.row === 2 && s.gun === 2);
const boss = spawn('abbot', lanePoint.x, lanePoint.z);
const far = spawn('acolyte', 275.5, 160.5);
const tick = () => park();

front.capture = 0.2;
front.state = 'contested';
run(600, tick);
ok(!banners('keep:salvo').length, `nothing fires below half (capture ${front.capture.toFixed(2)})`);
front.capture = KEEP_SALVO.capture - 0.005;
dug = 0;
let waited = 0;
while (!banners('keep:salvo').length && waited < 4000) { run(TICK_MS * 3, tick); waited += TICK_MS * 3; }
ok(banners('keep:salvo').length === 1, 'half captured: the guns are announced');
ok(front.state !== 'lost', 'the line still stands');
ok(fx('telegraph').filter(row => row[6] === 'mortar').length === plan.length, 'every impact point has a ring');

const hp = new Map(horde.map(u => [u, u.hp]));
run(KEEP_SALVO.warnMs - 350, tick);
ok(horde.every(u => u.alive && u.hp === hp.get(u)), 'nothing lands during the warning');
ok(dug === 0, 'no voxel changes during the warning');
const before = front.capture;
run(4200, tick);
const down = horde.filter(u => !u.alive).length;
ok(down === horde.length, `the salvo clears the post and the approach (${down} / ${horde.length})`);
ok(far.alive && far.hp === far.maxHp, 'a machine outside the approach is untouched');
ok(boss.alive && boss.hp < boss.maxHp && boss.hp >= boss.maxHp * (1 - KEEP_SALVO.bossShare) - 1,
  `the ABBOT is hit but stands (${Math.round(boss.hp)} / ${boss.maxHp})`);
ok(hurt === 0 && human.hp === 100, 'the soldier under the shells is unhurt');
ok(front.capture <= Math.max(0, before - KEEP_SALVO.pushBack + 0.02), `the bar is thrown back (${before.toFixed(2)} -> ${front.capture.toFixed(2)})`);
ok(banners('keep:done').length === 1, 'the end of the salvo is announced');
ok(fx('lob').filter(row => row[1] === 0).length === plan.length, 'every shell is seen in flight');
const salvoDug = dug;
ok(salvoDug > 0 && salvoDug <= KEEP_SALVO.maxBlocks, `${salvoDug} voxels dug, cap ${KEEP_SALVO.maxBlocks}`);

// While the smoke stands, machines back on the post cannot push the bar up.
const ceiling = before - KEEP_SALVO.pushBack + 0.04;
for (let i = 0; i < 4; i++) spawn('acolyte', post.x + 2 + i, post.z + 4);
let peak = 0;
run(2500, () => { park(); peak = Math.max(peak, front.capture); });
ok(peak <= ceiling, `the bar stays down while the smoke stands (${peak.toFixed(2)})`);
run(KEEP_SALVO.holdS * 1000, tick);
ok(front.capture > ceiling, 'and rises again afterwards');

// Once per match.
front.capture = 0.8;
run(5000, () => { park(); front.capture = Math.min(front.capture, 0.9); });
ok(banners('keep:salvo').length === 1, 'the guns fire once per match');

const report = walkabilityReport(map);
const spawns = report.spawns.filter(s => s.line === 5), lanes = report.lanes.filter(l => l.sector === 'keep');
ok(spawns.length === 3 && spawns.every(s => s.infantry && s.heavy), 'infantry and heavy units still walk from all three spawns to the post');
ok(lanes.every(l => l.ok), `the lanes of the keep are open (${lanes.length})`);

console.log(`setpiece-keep-test: ${checks} checks ok (${plan.length} shells, ${down} machines down, ${salvoDug} voxels, ABBOT ${Math.round(100 * boss.hp / boss.maxHp)}%)`);
