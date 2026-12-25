// REQUIEM, the battleship of the last wave (server/modes/conquest/invasion/extras/flagship/): when it comes, its guns,
// eye, flak and pods, how it is brought down, and that the match is only won once both giants lie on the ground.
//   node tools/invasion/x-flagship-test.mjs
import assert from 'node:assert/strict';
import { FLAGSHIP, PARTS, PHASE } from '../../shared/invasion/extras/flagship.js';
import { INVASION_RULES } from '../../shared/invasion/rules.js';
import { unitDef } from '../../shared/invasion/units/index.js';
import { UNIT_STATE } from '../../shared/invasion/wire.js';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { createMapState, getMapMeta } from '../../shared/worlddata.js';

let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const eq = (a, b, label) => { assert.deepEqual(a, b, label); checks++; };

const rows = [];
const engine = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta: getMapMeta('longwatch'), world: createMapState('longwatch'), rules: { invasionSeed: 7 },
  broadcast(snap) { rows.push(...snap.events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list)); } });
const policy = engine.mode.policy, { units, waves } = policy, api = units.api, mod = policy.extras.module('flagship'), ext = policy.extras.get('flagship');
policy.debugEnabled = true;
engine.addClient('h1', 'h1');
const step = ticks => { while (ticks-- > 0) engine.step(TICK_MS); };
step(5);
const p = engine.entities.get('h1');
for (const e of engine.entities.values()) if (e !== p) e.takeDamage = () => false;
const stand = (x, z) => Object.assign(p, { x, z, y: api.topY(x, z), vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
const debug = arg => policy._debug({ command: 'x', arg: `flagship_${arg}` }, p);
const fx = kind => [...rows, ...policy.fx].filter(row => row[0] === `x_flagship_${kind}`);
const until = (test, seconds, each = null) => { let n = seconds * 60; while (n-- > 0 && !test()) { each?.(); engine.step(TICK_MS); } return test(); };
const hit = (u, zone, amount, cls = 'he', weapon = 'rocket') => {
  u.body.markHit(zone, null, cls);
  if (u.body.takeDamage(amount, false, p, weapon)) engine.killPlayer(u.body, p, weapon, false);
};
for (const system of [policy.barrage, policy.strayfire, policy.outposts, policy.fieldworks]) system.tick = () => {};
const post = policy.lines.frontLine().def.post;

// --- over the field --------------------------------------------------------------------------------------
{
  const step_ = waves.step;
  waves.step = () => null;
  waves.phase = 'assault'; waves.wave = 11;
  stand(post.x - 4, post.z);
  ok(debug('go').ok && !debug('go').ok, 'one at a time');
  const { ship } = mod, { u } = ship;
  ok(u.y > post.y + 90 && u.x > post.x + 190 && unitDef('requiem').static && units.mobileCount === 0, 'it starts high over the Forge and is no unit of the wave');
  let calm = true;
  ok(until(() => ship.phase === PHASE.FIGHT, FLAGSHIP.course.arriveS + 1, () => { calm &&= !fx('gun').length; }) && calm, 'it comes down first and shoots then');
  ok(Math.abs(u.x - post.x - FLAGSHIP.course.ahead) < 1.5 && Math.abs(u.y - post.y - FLAGSHIP.course.height) < 1.5 && Math.abs(Math.sin(u.yaw)) < 0.05, 'broadside in front of the post');
  eq(units.bossSnapshot().parts.map(part => [part.id, part.alive]), [['gunA', true], ['gunB', true], ['gunC', true], ['flak', true]], 'the panel shows its guns');

  // Three guns, two shells each, with rings that leave time to run; mortar pits first.
  const pit = policy.structures.place('mortar', { x: Math.floor(post.x) - 24, y: Math.round(api.groundY(post.x - 24, post.z + 20)), z: Math.floor(post.z) + 20 }, 1, null, { free: true, instant: true });
  ok(pit.ok, 'a mortar pit behind the post');
  ship.eye; p.invulnerable = true;
  p.takeDamage = () => false;
  ok(until(() => fx('gun').length >= 6, 10), 'the first salvo');
  const salvo = fx('gun').slice(0, 6);
  eq([...new Set(salvo.map(row => row[1]))].sort(), [0, 1, 2], 'all three guns fire');
  ok(rows.filter(row => row[0] === 'telegraph' && row[6] === 'requiem').every(row => row[5] === FLAGSHIP.gun.flightMs), 'every shell shows its ring as long as it flies');
  let aimed = 0;
  for (let i = 0; i < 12; i++) { ship.salvo(); step(170); }
  for (const row of fx('gun')) if (Math.hypot(row[2] - pit.structure.x, row[4] - pit.structure.z) < 12) aimed++;
  ok(aimed >= 6, `${aimed} shells at the mortar pit`);
  ok(!policy.structures.get(pit.structure.id), 'which does not stand that');

  // The eye: a line across the trench, that can be stopped.
  until(() => !ship.eye, 20);
  rows.length = 0;
  ok(ship.openEye() && u.state === UNIT_STATE.SPECIAL, 'the eye opens');
  const rings = policy.fx.concat(rows).filter(row => row[6] === 'requiem_eye');
  ok(rings.length > 10 && rings[0][5] >= FLAGSHIP.eye.chargeMs - 20 && rings.at(-1)[5] > rings[0][5] + 3000, 'the line is on the ground before it burns, end after end');
  ok(until(() => rows.some(row => row[0] === 'boom' && row[5] === 'requiem_eye'), 8), 'and then it burns');
  ok(until(() => !ship.eye, 6) && u.state === UNIT_STATE.IDLE, 'and closes');
  rows.length = 0;
  ship.openEye();
  const hp = u.hp;
  for (let i = 0; i < 40 && ship.eye; i++) hit(u, 'eye', 100);
  ok(!ship.eye && ship.blind && u.state === UNIT_STATE.STAGGER && fx('blind').length === 1, 'hit hard into the open eye it goes blind');
  ok(policy.fx.concat(rows).some(row => row[0] === 'tend' && row[1] === 'flagship:eye') && u.hp < hp - u.maxHp * FLAGSHIP.eye.share, 'the line goes out, and that hurts');
  const quiet = fx('gun').length;
  step(60 * 6);
  eq(fx('gun').length, quiet, 'a blind ship does not shoot');
  eq(units.bossSnapshot().phase.id, 'blind', 'the panel says so');

  // Pods keep the ground busy, not full.
  ok(until(() => policy.droppods.pending > 0 || units.mobileCount > 0, 40), 'it sends infantry');
  for (const x of units.list()) if (x !== u) units.kill(x, { silent: true });

  // The front falls back: it follows. Left alone it comes closer.
  policy.lines.setFront(2);
  const next = policy.lines.frontLine().def.post;
  ok(until(() => Math.abs(u.x - next.x - FLAGSHIP.course.ahead) < 14, 40), 'it follows the front');
  for (let i = 0; i < 9; i++) ship.closer();
  eq(ship.step, FLAGSHIP.course.steps, 'and comes closer only so far');
  policy.lines.setFront(1);

  // The guns are the ship.
  rows.length = 0;
  for (const gun of PARTS.guns) { ok(ship.flying, `${gun.id} is still on`); for (let i = 0; i < 80 && !api.partLost(u, gun.id); i++) hit(u, gun.id, 200); }
  ok(!ship.flying && u.state === UNIT_STATE.SPECIAL2, 'without its three guns it falls');
  eq(fx('lost').map(row => row[2]), [2, 1], 'and every gun counts');
  ok(u.hp > 0 && u.alive, 'in its own time');
  const supply = policy.economy.supply;
  ok(until(() => !u.alive, 10) && fx('crash').length === 1, 'and hits the ground');
  step(5);
  ok(policy.economy.supply > supply, 'paid for');
  eq([mod.ship, policy.extras.any('onHold')], [null, false], 'and is gone');
  waves.step = step_;
}

// --- the last wave -----------------------------------------------------------------------------------------
{
  for (const x of units.list()) units.kill(x, { silent: true });
  Object.assign(waves, { wave: 11, deployed: true, started: true, lineLost: false });
  waves._build(engine.now, INVASION_RULES.buildMs);
  waves.skip(engine.now);
  step(2);
  eq([waves.phase, waves.wave, mod.due, ext.pending], ['assault', 12, 'waiting', true], 'the last wave owes it');
  policy.lines.step = () => {};
  ok(waves.plan.pushes.length > FLAGSHIP.push, 'there is a push for it to come with');
  const boss = units.spawn('cathedral', post.x + 90, api.groundY(post.x + 90, post.z), post.z, { force: true });
  boss.hp = boss.maxHp * 0.4;
  ok(until(() => !!mod.ship, 5), 'it comes when the CATHEDRAL is in trouble');
  const { ship } = mod;
  units.kill(boss, { killer: p });
  step(3);
  ok(policy.finale.felled && !policy.finale.active && !policy.finale.locked, 'the CATHEDRAL alone is not the end');
  waves.queue = []; waves.pushLeft = 0; waves.pods = [];
  for (const x of units.list()) if (x !== ship.u) units.kill(x, { silent: true });
  waves.pushIndex = waves.plan.pushes.length - 1;
  step(60);
  eq(waves.phase, 'assault', 'an empty field does not end the wave while it flies');
  hit(ship.u, 'hull', 1);
  ship.bringDown();
  ok(policy.finale.locked, 'no line falls while it goes down');
  ok(until(() => policy.finale.active, 12), 'its crash is the win moment');
  ok(until(() => policy.phase !== 'live' || waves.phase !== 'assault', 12), 'and the wave is over');
}

// --- out of the encore ------------------------------------------------------------------------------------
{
  const waves_ = [];
  for (let n = 1; n <= 30; n++) { mod.reset(); mod.onWave(n, 'assault'); if (mod.due !== null) waves_.push(n); }
  eq(waves_, [12, 17, 23, 29], 'its waves');
  mod.reset();
}
eq([units.errors, policy.extras.lastError], [0, null], 'nothing threw');
console.log(`x-flagship-test: ${checks} checks passed`);
process.exit(0);
