// Where the Choir comes in and what a fabricator is worth, on the real Long Watch map:
// entries and fabricators far from the post, a downed fabricator that takes its push's
// share of the wave with it, VIGIL guards, allied bots and the HUD's view of the sides.
//   node tools/invasion/front-rules-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { OUTPOST_RULES } from '../../server/modes/conquest/invasion/outposts.js';
import { FlowField, NAV_CELL } from '../../server/modes/conquest/invasion/units/nav.js';
import { planWave } from '../../server/modes/conquest/invasion/director.js';
import { frontModel } from '../../public/js/invasion/hud/front.js';
import { bannersFor } from '../../public/js/invasion/hud/model.js';
import { INVASION_RULES, teamScale, waveBudget } from '../../shared/invasion/rules.js';
import { UNIT_DEFS } from '../../shared/invasion/units/index.js';
import { mulberry32 } from '../../shared/noise.js';
import { isSolidBlock } from '../../shared/world/blocks.js';
import { createMapState, getMapMeta } from '../../shared/worlddata.js';

let checks = 0;
const ok = (value, message) => { checks++; assert.ok(value, message); };
const eq = (actual, expected, message) => { checks++; assert.deepEqual(actual, expected, message); };

const world = createMapState('longwatch'), mapMeta = getMapMeta('longwatch');
const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: snap => events.push(...snap.events) });
const policy = game.mode.policy, units = policy.units, op = policy.outposts, waves = policy.waves;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
game.addClient('h1', 'h1');
Object.assign(game.entities.get('h1'), { x: 20.5, y: 40, z: 160.5, state: 'alive' });
// The test drives the waves itself.
waves.step = () => null;
Object.assign(waves, { started: true, phase: 'build', wave: 1, phaseEndsAt: Infinity });

const { lines } = mapMeta.invasion, area = mapMeta.conquest.combatArea;
const solid = (x, y, z) => isSolidBlock(world.getBlock(x, y, z));
const fieldFor = (post, cls) => {
  const field = new FlowField({ solid, blockAt: (x, y, z) => world.getBlock(x, y, z), structures: () => null }, cls,
    { x0: Math.max(0, post.x - 120), z0: 0, x1: 1024, z1: 320 }, post);
  while (!field.step(200000));
  return field;
};
/** Metres of walking from the post to (x, z); Infinity where nothing leads. */
const walk = (field, x, z) => {
  const i = field.index(x, z);
  return i < 0 || field.cost[i] >= 1e8 ? Infinity : field.cost[i] * NAV_CELL / 10;
};
const air = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const centre = r => ({ x: r.x + r.w / 2, z: r.z + r.d / 2 });

// --- entries, and fabricators behind them, far from the post -----------------------------
// One wave per line where the guards are concerned: none before wave 3, then 1, 2 and 3 per fabricator.
const guardWave = [1, 2, 4, 7, 7], guardsPer = [0, 1, 2, 3, 3];
const report = [];
let lastStanding = [];
for (const line of lines) {
  const post = line.post, infantry = fieldFor(post, 'infantry'), heavy = fieldFor(post, 'heavy');
  const entry = {};
  for (const rect of line.spawns) {
    let path = Infinity;
    for (const field of [infantry, heavy]) {
      for (let z = rect.z; z < rect.z + rect.d; z += 2) for (let x = rect.x; x < rect.x + rect.w; x += 2) path = Math.min(path, walk(field, x, z));
    }
    entry[rect.side] = Math.round(path);
    ok(path >= 150, `line ${line.n} ${rect.side} entry is ${Math.round(path)} m on foot from the post`);
    ok(air(post, centre(rect)) >= 130, `line ${line.n} ${rect.side} entry is not close in the air either`);
  }

  Object.assign(waves, { phase: 'build', wave: guardWave[line.n - 1] - 1, queue: [] });
  policy.lines.setFront(line.n);
  run(28000);
  const standing = op.list().filter(r => r.line === line.n && r.alive);
  eq(standing.map(r => r.side).sort(), ['center', 'north', 'south'], `line ${line.n}: a fabricator per entry`);
  const fab = {};
  for (const r of standing) {
    const rect = line.spawns.find(s => s.side === r.side), to = centre(rect), d = air(post, to);
    const along = ((r.x - post.x) * (to.x - post.x) + (r.z - post.z) * (to.z - post.z)) / d;
    fab[r.side] = Math.round(Math.min(walk(infantry, r.x, r.z), walk(heavy, r.x, r.z)));
    ok(air(post, r) >= OUTPOST_RULES.postClear, `line ${line.n} ${r.side}: ${Math.round(air(post, r))} m from the post in the air`);
    ok(along >= d, `line ${line.n} ${r.side}: behind its entry, seen from the post`);
    ok(Number.isFinite(walk(infantry, r.x, r.z)) && Number.isFinite(walk(heavy, r.x, r.z)), `line ${line.n} ${r.side}: a way leads there, on foot and by tank`);
    ok(fab[r.side] >= OUTPOST_RULES.postClear, `line ${line.n} ${r.side}: ${fab[r.side]} m on foot`);
    ok(r.x > area.minX && r.x < area.maxX && r.z > area.minZ && r.z < area.maxZ, `line ${line.n} ${r.side}: inside the combat area`);
    ok(lines.every(other => other.n === line.n || air(other.post, r) >= OUTPOST_RULES.postRing), `line ${line.n} ${r.side}: not on another post`);
    const guards = [...units.units.values()].filter(u => u.type === 'vigil' && u.data.guard === r.id);
    eq(guards.length, guardsPer[line.n - 1], `line ${line.n} ${r.side}: ${guards.length} guards at wave ${guardWave[line.n - 1]}`);
    ok(guards.every(u => air(u, r) < 16), `line ${line.n} ${r.side}: guards stand beside it`);
  }
  report.push(`line ${line.n}  entries ${['north', 'center', 'south'].map(s => entry[s]).join('/')} m  fabricators ${['north', 'center', 'south'].map(s => fab[s]).join('/')} m`);
  lastStanding = standing;
}
console.log(report.join('\n'));

// --- guards ---------------------------------------------------------------------------
const vigils = () => [...units.units.values()].filter(u => u.type === 'vigil');
const guards = () => vigils().filter(u => u.data.guard);
ok(guards().length > 0 && guards().length <= OUTPOST_RULES.guards.cap, `at most ${OUTPOST_RULES.guards.cap} guards stand (${guards().length})`);
eq(units.mobileCount, 0, 'guard guns do not count toward the wave');
eq(policy.emplacements.count, 0, 'and not toward the field guns of lost posts');
{
  const fab = lastStanding[0], mine = guards().filter(u => u.data.guard === fab.id);
  ok(mine.length === 3, 'a fabricator of wave 8 has three');
  op.damage(fab.id, 1e6);
  run(1500);
  ok(!op.list().find(r => r.id === fab.id).alive, 'it falls');
  ok(mine.every(u => u.alive), 'its guards stay');
  ok(guards().length <= OUTPOST_RULES.guards.cap, 'still under the cap');
}

// --- a shut side takes its push's share of the wave with it --------------------------------
const assault = W => {
  Object.assign(waves, { phase: 'build', wave: W - 1, queue: [], pushLeft: 0, pushCut: 0, introduced: new Set() });
  policy.extras.get('litany').force(null); // a litany changes the numbers of its wave
  waves._assault(game.now);
};
const whole = W => {
  assault(W);
  for (let i = 1; i < waves.plan.pushes.length; i++) waves._startPush(i, game.now);
  return { total: waves.total, bosses: waves.queue.filter(id => UNIT_DEFS.find(d => d.id === id)?.boss || id === INVASION_RULES.director.miniboss).length };
};
const standing = () => op.list().filter(r => r.line === policy.lines.front && r.alive);
const at = side => standing().find(r => r.side === side);
// Line 5 is the front; one forge fell above, the sides are rebuilt for this part.
policy.lines.setFront(5);
Object.assign(waves, { phase: 'build', wave: 8 });
op.reset();
policy.lines.setFront(4);
policy.lines.setFront(5);
run(28000);
eq(standing().map(r => r.side).sort(), ['center', 'north', 'south'], 'line 5 stands again');

// The cut is measured without the pacing's reserves (pacing-test.mjs).
waves.pacing.draw = () => 0;
const base = { 5: whole(5), 6: whole(6), 8: whole(8) };
ok(base[6].bosses >= 1, 'wave 6 brings its miniboss');
// Mid-push: the center push is out when its forge goes.
assault(5);
waves._startPush(1, game.now);
const before = { queue: waves.queue.length, total: waves.total, left: waves.pushLeft };
Object.assign(waves, { phase: 'assault', wave: 5 });
op.damage(at('center').id, 1e6);
run(100);
ok(waves.queue.length < before.queue && waves.queue.length >= before.queue - 14, `the rest of a running push shrinks (${before.queue} to ${waves.queue.length})`);
eq([before.total - waves.total, before.left - waves.pushLeft], [before.queue - waves.queue.length, before.queue - waves.queue.length], 'and the counters follow');
eq(op.closedSnapshot(5), [{ side: 'center', through: 5 + OUTPOST_RULES.closeWaves }], 'the side is shut for this wave and two more');
ok(fx('closure').some(row => row[1] === 5 && row[2] === 'center' && row[3] === 2 && row[4] === 7), 'announced to the clients');

// Whole waves: the closed side's push is gone, at most a quarter of the wave, bosses stay.
const share = W => 1 - whole(W).total / base[W].total;
const cut = { 5: share(5), 6: share(6), 8: share(8) };
ok(cut[5] > 0.1 && cut[5] <= 0.27, `wave 5 loses the center push (${(cut[5] * 100).toFixed(0)} %)`);
ok(cut[6] > 0.15 && cut[6] <= 0.27, `wave 6 is capped at a quarter (${(cut[6] * 100).toFixed(0)} %)`);
eq(whole(6).bosses, base[6].bosses, 'the miniboss still comes');
eq(whole(8).total, base[8].total, 'wave 8 is whole again');
Object.assign(waves, { phase: 'build', wave: 4 });
op.damage(at('north').id, 1e6);
eq(op.closedSnapshot(5).map(c => c.side).sort(), ['center', 'north'], 'a second side is shut');
// The cap is on budget; swarm units (cheap) make the head count drift a little past a quarter.
ok(1 - whole(5).total / base[5].total <= 0.3 && whole(5).total <= Math.round(base[5].total * (1 - cut[5])), 'two shut sides stay under the cap');
Object.assign(waves, { phase: 'build', wave: 4 });
op.damage(at('south').id, 1e6);
run(100);
eq(op.closedSnapshot(5).map(c => c.side).sort(), ['center', 'north', 'south'], 'every side of a line can be shut');
ok(fx('closure').some(row => row[1] === 5 && row[2] === 'south' && row[3] === OUTPOST_RULES.closeWaves), 'and it is announced like the others');
// Open again once the second wave after is over.
Object.assign(waves, { phase: 'build', wave: 6 });
ok(!op.sideOpen(5, 'center'), 'the build phase before wave 7 is still shut');
Object.assign(waves, { phase: 'build', wave: 7 });
ok(op.sideOpen(5, 'center') && op.sideOpen(5, 'north'), 'and the one after it is not');

// --- allied bots ------------------------------------------------------------------------
{
  const D = INVASION_RULES.director, human = teamScale(2) - teamScale(1), bot = teamScale(1, 1) - teamScale(1);
  ok(bot * 4 <= human + 1e-9, 'a bot adds at most a quarter of what a human does');
  ok(waveBudget(8, 1, 5) < waveBudget(8, 2, 0), 'five bots call for less than a second human');
  ok(teamScale(1, 99) === teamScale(1, D.maxAllies), 'and only the first twelve count');
  const heavy = plan => plan.pushes.flatMap(p => p.units).filter(id => UNIT_DEFS.find(d => d.id === id)?.cost >= D.heavyCost).length;
  const solo = planWave(8, 1, mulberry32(3), {}), escorted = planWave(8, 1, mulberry32(3), { allies: 12 });
  eq(heavy(escorted), heavy(solo), 'the heavies are counted by humans only');
  ok(escorted.pushes.flatMap(p => p.units).length > solo.pushes.flatMap(p => p.units).length, 'bots grow only the screen');
  const stub = policy.allyCount;
  const hp = () => units.spawn('abbot', 500.5, units.api.groundY(500.5, 160.5), 160.5, { force: true });
  policy.allyCount = () => 0;
  const plain = hp();
  policy.allyCount = () => 12;
  const flanked = hp();
  policy.allyCount = stub;
  ok(plain && flanked && plain.maxHp === flanked.maxHp, 'boss hp follows the humans, not the bots');
  ok(waves.scale > 0, 'the director scale is read from the same function');
}

// --- the HUD's view (pure models of the snapshot) -------------------------------------------
{
  const state = { phase: 'assault', wave: 5, waves: 12, front: 5, push: { n: 1, of: 3, sides: ['north', 'south'] }, closed: [{ side: 'center', through: 7 }] };
  const model = frontModel(state);
  eq(model.rows.map(r => `${r.letter}:${r.state}`), ['N:push', 'E:closed', 'S:push'], 'north and south push, east is shut');
  eq([model.text, model.closed], ['FROM NORTH + SOUTH', 'EAST CLOSED THROUGH WAVE 7'], 'worded for the lines panel');
  eq(frontModel({ ...state, phase: 'build', push: null, next: { sides: ['center'] } }).rows.map(r => r.state), ['push', 'closed', 'push'], 'a planned push on a shut side moves to the open ones');
  eq(frontModel({ ...state, phase: 'victory' }), null, 'nothing after the match');
  eq(frontModel({ phase: 'build', next: { sides: [] }, closed: [] }), null, 'and nothing to say without sides');
  const [push] = bannersFor(['push', 1, 3, ['north', 'south'], 9000], state, mapMeta);
  eq([push.title, push.detail], [`WAVE ${state.wave}`, 'FROM NORTH + SOUTH'], 'the first push is the callout of the wave');
  const [single] = bannersFor(['push', 2, 3, ['south'], 9000], state, mapMeta);
  eq([single.title, single.detail], ['NEXT PUSH', 'FROM SOUTH'], 'then every push names its side');
  ok(single.target && single.target.x > 0 && single.target.z > 200, 'and points the arrow at its entry');
  const [down] = bannersFor(['closure', 5, 'north', 2, 7], state, mapMeta);
  eq([down.title, down.detail], ['FABRICATOR DOWN', 'NORTH ENTRY CLOSED FOR 2 WAVES'], 'the closure banner');
  const [last] = bannersFor(['closure', 5, 'south', 0, 5], state, mapMeta);
  eq(last.detail, 'THE LAST ENTRY STAYS OPEN', 'or that it did not close');
}

console.log(`invasion front rules: ${checks} checks passed`);
process.exit(0);
