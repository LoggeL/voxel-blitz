// What keeps a team from sitting on the first line for twelve waves, on the real rules and the real map: the tide that
// rises with every wave a line holds, the heavy assault and its pay, guns that wait on the lines further back, bosses
// that take a post from under its defenders, and an army that learns what kills it.
//   node tools/invasion/tide-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { LESSONS, lobPoint } from '../../server/modes/conquest/invasion/lessons.js';
import { PRESS } from '../../server/modes/conquest/invasion/lines.js';
import { TIDE } from '../../server/modes/conquest/invasion/tide.js';
import { INVASION_RULES } from '../../shared/invasion/rules.js';
import { unitDef } from '../../shared/invasion/units/index.js';
import { createMapState, getMapMeta } from '../../shared/worlddata.js';

let checks = 0;
const ok = (value, message) => { checks++; assert.ok(value, message); };
const eq = (a, b, message) => { checks++; assert.deepEqual(a, b, message); };

const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta: getMapMeta('longwatch'), world: createMapState('longwatch'),
  broadcast: snap => events.push(...snap.events) });
const policy = game.mode.policy, { tide, lessons, lines, waves, units } = policy;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const banner = key => fx('banner').filter(row => row[1].startsWith(key));
policy.matchSeed = 77;
game.addClient('h1', 'h1');
const me = game.entities.get('h1');
const place = (p, x, z) => Object.assign(p, { x, y: units.api.groundY(x, z), z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtectedUntil: 0 });
const stand = (x, z) => place(me, x, z);
const cost = plan => plan.pushes.flatMap(p => p.units).reduce((n, id) => n + unitDef(id).cost, 0);
run(300);
policy.extras.debug('encore_doctrine_none', me);

// --- the tide rises while the line holds --------------------------------------------------------
{
  const step = waves.step;
  waves.step = () => null;
  const plans = [], levels = [];
  for (let wave = 1; wave <= 9; wave++) {
    waves.wave = wave - 1;
    levels.push(tide.level);
    plans.push(waves._plan(wave));
    tide.waveOver(true);
  }
  eq(levels, [0, 0, 1, 2, 2, 3, 3, 4, 4], 'calm for two waves, then more with every step');
  ok(plans.slice(0, 2).every(p => !p.pushes.some(push => push.heavy)), 'the first waves are as written');
  for (const p of plans.slice(2)) {
    const heavy = p.pushes.filter(push => push.heavy);
    eq(heavy.length, 1, `wave ${p.wave}: one heavy assault`);
    eq(heavy[0].sides, [heavy[0].heavy], 'down one lane');
    ok(p.pushes.indexOf(heavy[0]) > 0 && !heavy[0].units.some(id => id === 'abbot' || unitDef(id).boss), 'not the first push, and not a boss of its own');
    ok(p.pushes.flatMap(push => push.units).length <= INVASION_RULES.director.maxUnits, 'inside the limits of a wave');
  }
  waves.wave = 7;
  eq(JSON.stringify(waves._plan(8)), JSON.stringify(waves._plan(8)), 'the forecast is what comes');
  const high = cost(waves._plan(8));
  policy.lines.setFront(2);
  eq([tide.level, tide.held], [0, 0], 'a new front starts calm');
  const low = cost(waves._plan(8));
  ok(high > low * 1.3 && high < low * 2.1, `four levels are worth ${(high / low).toFixed(2)} times the wave`);
  // The lines further back wait with guns, laid once.
  waves.phase = 'build';
  run(8000);
  const guns = () => policy.structures.list().filter(s => s.standard && /turret/.test(s.kind));
  eq(guns().map(s => s.kind), ['mgturret', 'mgturret', 'mgturret'], 'line 2 comes with three guns');
  const [first] = guns();
  policy.structures.damage(first.id, 1e6, null, { x: first.x + 2, z: first.z });
  run(500);
  waves.phase = 'assault'; run(100); waves.phase = 'build'; run(8000);
  eq(guns().length, 2, 'a gun that was lost is not given twice');
  policy.lines.setFront(3); run(8000);
  ok(guns().some(s => s.kind === 'atturret' && s.line === 3), 'line 3 has one against armour');
  ok(!guns().some(s => s.line === 2), 'and the guns of the lost line are blown up');
  policy.lines.setFront(1);
  waves.step = step;
}

// --- the heavy assault, played ------------------------------------------------------------------
{
  for (const u of units.list()) units.kill(u, { silent: true });
  // Two waves held, then the build phase of the third.
  Object.assign(waves, { wave: 2, deployed: true, started: true, lineLost: false });
  stand(60.5, 160.5);
  tide.waveOver(true); tide.waveOver(true);
  waves._build(game.now, INVASION_RULES.buildMs);
  me.invasionGod = true;
  run(TIDE.sayMs + 300);
  const push = waves.plan.pushes.find(p => p.heavy);
  ok(push && banner('tide:3').length === 1 && banner('tide:3')[0][2].startsWith('HEAVY ASSAULT FROM THE'), 'the build phase names the lane');
  const at = waves.plan.pushes.indexOf(push);
  waves.skip(game.now);
  policy.structures.reset();
  policy.lines.step = () => {};
  for (let i = waves.pushIndex; i < at; i++) { waves.queue.splice(0, waves.pushLeft); waves.pushLeft = 0; waves.pods = []; waves._startPush(i + 1, game.now); }
  // The plan was made again for the assault, and is the same.
  const now = waves.plan.pushes[waves.pushIndex];
  eq([now.heavy, now.units.length], [push.heavy, push.units.length], 'the assault that was announced');
  eq(tide.heavy?.state, 'coming', 'it is called');
  waves.pushAt = waves.nextGroupAt = game.now;
  run(12000);
  const marked = [...units.units.values()].filter(u => u.data.heavy);
  ok(marked.length > 5 && marked.every(u => u.z < 110) === (push.heavy === 'north'), `${marked.length} machines come from the ${push.heavy}`);
  run(22000);
  ok(fx('barrage').some(row => row[1] === 'creep' && row[2] === push.heavy), 'a barrage walks ahead of it');
  const had = policy.economy.supply;
  for (let i = 0; i < 60 && tide.heavy; i++) { for (const u of units.list()) if (!u.def.static) units.kill(u, { silent: true }); waves.pods = []; run(1000); if (waves.pushIndex !== waves.plan.pushes.findIndex(p => p.heavy)) break; }
  run(200);
  ok(banner('broken:3').length === 1 && policy.economy.supply >= had + TIDE.heavy.pay.base, 'stopping it is announced and paid');
  delete policy.lines.step;
  for (const u of units.list()) units.kill(u, { silent: true });
}

// --- weight on the post ---------------------------------------------------------------------------
{
  waves.step = () => null;
  waves.phase = 'assault'; waves.queue = [];
  policy.lines.setFront(1);
  for (const system of [policy.barrage, policy.strayfire, policy.outposts, policy.fieldworks]) system.tick = () => {};
  const post = lines.frontLine().def.post, line = () => lines.frontLine();
  const hold = (types, soldiers, ms = 4000) => {
    for (const u of units.list()) units.kill(u, { silent: true });
    policy.lines.setFront(1);
    if (soldiers) stand(post.x, post.z); else stand(60.5, 160.5);
    const list = types.map((id, i) => { const x = post.x - 6 + (i % 5) * 3, z = post.z - 5 + Math.floor(i / 5) * 3; return units.spawn(id, x, units.api.groundY(x, z), z, { force: true }); });
    const spots = list.map(u => { u.behavior = {}; return [u.x, u.y, u.z]; });
    for (let t = 0; t < ms; t += TICK_MS) {
      if (soldiers) stand(post.x, post.z);
      list.forEach((u, i) => { [u.x, u.y, u.z] = spots[i]; });
      game.step(TICK_MS);
    }
    return line().capture;
  };
  const acolytes = n => Array.from({ length: n }, () => 'acolyte');
  ok(hold(acolytes(4), false) > 0.15, 'an empty post falls');
  eq(hold(acolytes(4), true), 0, 'one soldier holds it against four');
  const pressed = hold(acolytes(15), true);
  ok(pressed > 0.05 && pressed < hold(acolytes(15), false), `fifteen push him off slowly (${pressed.toFixed(2)})`);
  const boss = hold(['abbot'], true);
  ok(boss > 0.05, `the ABBOT takes it under his feet (${boss.toFixed(2)} in four seconds)`);
  ok(Math.abs(boss - hold(['abbot'], false) * Math.max(PRESS.giant, 1 - PRESS.soldier / PRESS.weight.siege)) < 0.02, 'slower than an empty one');
  eq(banner('press:1').length, 1, 'and the team is told why the bar runs');
  // Reeling it holds nothing down.
  const u = [...units.units.values()].find(x => x.type === 'abbot') ?? units.spawn('abbot', post.x, post.y, post.z, { force: true });
  u.behavior = {};
  policy.lines.setFront(1);
  units.api.stagger(u, 60000); stand(post.x, post.z);
  const before = line().capture;
  lines.giant = null; lines.step(TICK_MS, 'assault');
  eq(lines.giant, null, 'a staggered boss is no boss for the post');
  ok(line().capture >= before, 'its bulk still counts');
  // Blow after blow it finds its feet sooner.
  u.state = 0;
  const reel = [];
  for (let i = 0; i < 5; i++) { u.state = 0; u.stateUntil = 0; units.api.jolt(u, 2000); reel.push(u.state === 5 ? Math.round(u.stateUntil - game.now) : 0); }
  eq(reel, [2000, 1000, 500, 0, 0], 'a giant cannot be kept reeling');
  for (const x of units.list()) units.kill(x, { silent: true });
}

// --- lessons --------------------------------------------------------------------------------------------
{
  waves.wave = 5; waves.phase = 'assault';
  const fell = (type, weapon, killer = me) => { const u = units.spawn(type, 900, units.api.groundY(900, 160), 160, { force: true }); policy.onUnitDead(u, { killer, weapon }); units.kill(u, { silent: true }); };
  for (let i = 0; i < 8; i++) fell('sexton', 'mortarpit');
  for (let i = 0; i < 5; i++) fell('sexton', 'mgturret');
  lessons.waveOver(5);
  eq(lessons.current, { id: 'mortars', depth: 1 }, 'mortar pits did the work: that is what they learn from');
  const plain = (lessons.learn(null), waves._plan(6)), count = (plan, id) => plan.pushes.flatMap(p => p.units).filter(x => x === id).length;
  lessons.learn('mortars', 1);
  const one = waves._plan(6);
  lessons.learn('mortars', 3);
  const three = waves._plan(6);
  ok(count(one, 'carillon') > count(plain, 'carillon') && count(three, 'carillon') > count(one, 'carillon'), `more flak each time (${[plain, one, three].map(p => count(p, 'carillon'))})`);
  ok(Math.abs(cost(three) - cost(plain)) < cost(plain) * 0.12, 'at the same price');
  eq([count(three, 'abbot'), JSON.stringify(waves._plan(6)) === JSON.stringify(three)], [1, true], 'bosses stay, and the forecast is what comes');
  eq(three.lesson, 'mortars', 'the plan names it');
  for (let i = 0; i < 9; i++) fell('sexton', 'rifle');
  lessons.waveOver(6);
  eq(lessons.current, { id: 'rifles', depth: 1 }, 'a team that changes its ways is met by the wrong army');
  lessons.waveOver(7);
  eq(lessons.current, null, 'nothing to learn from nothing');

  // A CARILLON stops shells of a mortar pit, but only an army that has learned to.
  const shells = learned => {
    lessons.learn(learned ? 'mortars' : null);
    for (const u of units.list()) units.kill(u, { silent: true });
    units.ordnance.length = 0;
    const gun = units.spawn('carillon', 880, units.api.groundY(880, 160), 160, { force: true });
    gun.behavior = {};
    const before = fx('mortar_down').length, from = [810, 40, 160], to = [890, units.api.groundY(890, 162), 162];
    for (let i = 0; i < 20; i++) { units.api.explode(...to, { radius: 1, damage: 0, style: 'mortarpit', weapon: 'mortarpit', delayMs: 1500, lob: { from, ms: 1500 } }); Object.assign(gun, { x: 880, z: 160 }); run(500); }
    run(1700);
    return fx('mortar_down').length - before;
  };
  eq(shells(false), 0, 'without the lesson it looks for aircraft');
  const down = shells(true);
  ok(down >= 6 && down <= 17, `with it ${down} of 20 shells burst in the air`);
  const at = lobPoint([0, 10, 0], [100, 10, 0], 0.5);
  eq(at, [50, 48, 0], 'the arc is the one the client draws');
  ok(fx('mortar_down').every(row => row.length === 7 && row[5] > row[2]), 'above the ground');
  ok(Object.keys(LESSONS.kinds).every(id => LESSONS.kinds[id][1].every(unit => unitDef(unit))), 'every answer exists');
}
eq(units.errors, 0, 'no unit threw');
eq(policy.extras.lastError, null, 'no extra threw');
console.log(`tide-test: ${checks} checks passed`);
process.exit(0);
