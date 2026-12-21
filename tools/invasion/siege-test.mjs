// The siege around the front line on the real Long Watch map: standard issue and the parties that wreck it, stray fire
// and flak that frighten without hurting, and the batteries of the Choir.
//   node tools/invasion/siege-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { BARRAGE } from '../../server/modes/conquest/invasion/barrage.js';
import { FIELDWORKS, laneFrom } from '../../server/modes/conquest/invasion/fieldworks.js';
import { STRAY } from '../../server/modes/conquest/invasion/strayfire.js';
import { STRAY_SPEED, closestPass } from '../../public/js/invasion/fx/incoming.js';
import { createMapState, getMapMeta } from '../../shared/worlddata.js';
import { INVASION_RULES } from '../../shared/invasion/rules.js';
import { SUPPRESSION_RULES } from '../../shared/suppression-rules.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const world = createMapState('longwatch'), mapMeta = getMapMeta('longwatch'), events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: snap => events.push(...snap.events) });
const policy = game.mode.policy, { units, structures, fieldworks, strayfire, barrage } = policy;
const step = () => game.step(TICK_MS), run = seconds => { for (let t = 0; t < seconds * 1000 - 1e-6; t += TICK_MS) step(); };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);

game.addClient('h1', 'h1');
const soldier = game.entities.get('h1');
const stand = (x, z, more = {}) => Object.assign(soldier, { x, y: units.api.groundY(x, z) + 0.02, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', panic: 0,
  suppressionBudget: undefined, suppressionAt: null, suppressionGainAt: null, spawnProtected: false, spawnProtectedUntil: 0, ...more });
// Waves, director fire and the other set dressing stay out of the way: whatever happens here is the siege's doing.
policy.waves.step = () => null;
policy.lines.step = () => {};
for (const system of [policy.wardamage, policy.emplacements, policy.outposts]) system.tick = () => {};
const off = { stray: strayfire.tick, barrage: barrage.tick };
strayfire.tick = barrage.tick = () => {};

// --- the belt -------------------------------------------------------------------------------------------------------
{
  const lane = laneFrom([[40, 0], [10, 0], [-20, 0]], { x: 0, z: 0 });
  eq([lane.at(25).x, lane.at(25).dx], [25, 1], 'a lane is walked from the post toward the enemy');
  run(4);
  const belt = fieldworks.belt(1);
  ok(belt.length >= 18 && ['sandbags', 'wire', 'traps'].every(kind => belt.some(p => p.kind === kind)), `line 1 comes with a belt (${belt.length} pieces)`);
  const pieces = belt.map(p => structures.get(p.id));
  ok(pieces.every(s => s && s.standard && s.by === null && s.hp === s.maxHp && s.maxHp < s.def.hp), 'free, nobody\'s, and lighter than the real thing');
  eq(policy.economy.supply >= 0 && pieces.map(s => structures.refundFor(s)).filter(Boolean).length, 0, 'standard issue sells for nothing');
  eq(structures.countOn('wire', 1), 0, 'and does not use up a cap');
  const def = policy.lines.get(1).def, near = (p, list, r) => list.some(q => Math.hypot(q.x - p.x, q.z - p.z) < r);
  ok(pieces.every(s => !near(s, def.deploy, FIELDWORKS.clear.deploy) && !near(s, [def.post], FIELDWORKS.clear.post)), 'deploy points and the post stay clear');
  // Hulls drive through the middle: no steel and no bags on the lane itself.
  for (const l of def.lanes) for (let s = 14, path = laneFrom(l.points, def.post); s < 56; s += 1) {
    const p = path.at(s), hit = p && structures.blockingAt(p.x, p.z);
    assert.ok(!hit, `lane ${l.id} is open at ${s} m`);
  }
  // Sold: it stays away. Shot: the engineers put it back before the next assault.
  const [sold, shot] = belt;
  policy.economy.set(500);
  stand(structures.get(sold.id).x + 2.5, structures.get(sold.id).z + 0.5);
  policy.waves.phase = 'build';
  const verdict = policy.invasionAction(soldier, { type: 'sell', id: sold.id }, game.now);
  ok(verdict.ok, `a soldier may clear it away (${verdict.reason})`);
  eq(policy.economy.supply, 500, 'for nothing');
  structures.damage(shot.id, 1e6, null);
  policy.waves.phase = 'assault'; run(1);
  ok(!structures.get(shot.id), 'gone for the assault');
  policy.waves.phase = 'build'; run(4);
  ok(structures.get(shot.id)?.standard && !structures.get(sold.id), 'the engineers replace what was shot, not what was cleared away');
}

// --- wrecking parties -----------------------------------------------------------------------------------------------
{
  policy.waves.phase = 'assault'; policy.waves.wave = 3;
  stand(700.5, 160.5);
  const before = fieldworks.belt(1).filter(p => structures.get(p.id)).length;
  // The two rows of the center lane that they come past first.
  for (let i = 0; i < 6; i++) units.spawn(i % 2 ? 'zealot' : 'acolyte', 846.5 + (i % 3) * 2, units.api.groundY(848, 160), 152.5 + (i >> 1) * 8, { force: true });
  let sent = 0;
  for (let t = 0; t < 26; t++) { run(1); sent = Math.max(sent, [...units.units.values()].filter(u => u.data.wreck).length); }
  const left = fieldworks.belt(1).filter(p => structures.get(p.id)).length;
  ok(sent >= 2, `a few leave the column (${sent})`);
  ok(left < before, `and tear the belt down (${before} -> ${left})`);
  for (const u of units.list()) units.kill(u, { silent: true });
}

// --- stray fire -----------------------------------------------------------------------------------------------------
{
  eq(STRAY.speed, STRAY_SPEED, 'client and server agree on the speed of a round');
  strayfire.tick = off.stray;
  stand(813.5, 159.5);
  events.length = 0;
  let peak = 0;
  for (const kind of ['snap', 'burst', 'rake', 'flak']) {
    stand(813.5, 159.5);
    ok(strayfire.at('h1', kind), `${kind} finds a line to the soldier`);
    for (let t = 0; t < 2.5 * 1000; t += TICK_MS) { step(); peak = Math.max(peak, soldier.panic); }
  }
  const rounds = fx('stray'), eye = { x: soldier.x, y: soldier.y + 1.6, z: soldier.z };
  const gaps = rounds.map(r => closestPass(r.slice(1, 4), r.slice(4, 7), eye).distance);
  ok(rounds.length >= 16 && Math.min(...gaps) < 1.5 && gaps.filter(g => g < 9).length > rounds.length * 0.6, `rounds pass the ears (closest ${Math.min(...gaps).toFixed(1)} m)`);
  ok(fx('flak').length >= 4 && fx('flak').every(r => r[2] > eye.y + 8), 'flak opens overhead');
  ok(peak > 0.05 && peak <= SUPPRESSION_RULES.panicCap + 1e-9, `it frightens within the suppression cap (${peak.toFixed(2)})`);
  eq(soldier.hp, 100, 'and never hurts');
  // Behind a wall the same burst frightens nobody.
  const y = Math.floor(soldier.y);
  for (let z = 150; z <= 169; z++) for (let up = 0; up < 9; up++) for (const x of [816, 817]) world.setBlock(x, y + up, z, 1);
  stand(813.5, 159.5);
  for (let i = 0; i < 4; i++) if (strayfire.at('h1', 'burst')) run(1.5);
  ok(soldier.panic < 0.05, `cover works (${soldier.panic.toFixed(2)})`);
  strayfire.tick = () => {};
}

// --- batteries ------------------------------------------------------------------------------------------------------
{
  barrage.tick = off.barrage;
  policy.waves.wave = BARRAGE.fromWave - 1; // Nothing but the missions called here.
  const missions = {};
  for (const pattern of Object.keys(BARRAGE.patterns)) {
    if (pattern === 'guns') structures.place('mgturret', { x: 806, y: units.api.groundY(806.5, 172.5), z: 172 }, 0, soldier, { free: true, instant: true });
    stand(820.5, 176.5);
    events.length = 0;
    eq(barrage.fire(pattern), pattern, `${pattern} is fired`);
    for (let t = 0; t < 13; t += TICK_MS / 1000) { if (soldier.state === 'alive') Object.assign(soldier, { hp: 100 }); step(); }
    const rings = fx('telegraph').filter(r => r[6] === 'howitzer'), booms = fx('boom').filter(r => r[5] === 'howitzer');
    missions[pattern] = { rings, booms };
    ok(rings.length >= 4 && booms.length === rings.length && rings.every(r => r[5] >= 2000), `${pattern}: every shell shows its ring first (${rings.length})`);
  }
  const { rings } = missions.box, c = [820.5, 176.5], angles = rings.filter(r => Math.hypot(r[1] - c[0], r[3] - c[1]) > 9).map(r => Math.atan2(r[3] - c[1], r[1] - c[0])).sort((a, b) => a - b);
  const widest = Math.max(...angles.map((a, i) => (i ? a - angles[i - 1] : a + Math.PI * 2 - angles.at(-1))));
  ok(widest > 1.6, 'the box leaves one gap to run through');
  // Every fabricator down: no artillery.
  const closed = policy.outposts.closedSides;
  policy.outposts.closedSides = () => ['north', 'center', 'south'];
  eq(barrage.fire('creep'), null, 'no side open, no battery');
  policy.outposts.closedSides = closed;
  // On its own clock, and only from its wave on.
  const quiet = wave => { barrage.reset(); policy.waves.wave = wave; events.length = 0; stand(820.5, 176.5); for (let t = 0; t < 22; t += TICK_MS / 1000) { soldier.hp = 100; step(); } return fx('barrage').length; };
  eq(quiet(BARRAGE.fromWave - 1), 0, 'the first wave has no artillery');
  ok(quiet(INVASION_RULES.waves) >= 1, 'the last one does, soon');
}
console.log(`invasion siege: ${checks} checks passed`);
