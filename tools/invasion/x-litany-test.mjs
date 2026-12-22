// The litanies (server/modes/conquest/invasion/extras/litany/): the book, the announcement, what each rule does to a wave,
// the bonus, and that nothing is left when it ends. Run: node tools/invasion/x-litany-test.mjs
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { LitanyDraw } from '../../server/modes/conquest/invasion/extras/litany/draw.js';
import { LITANIES, LITANY_RULES, litanyDef } from '../../shared/invasion/extras/litany.js';
import { WAVE_PLANS } from '../../shared/invasion/rules.js';
import { UNIT_FLAG, UNIT_STATE, decodeUnit, encodeUnit, isAscended } from '../../shared/invasion/wire.js';
import { createMapState, getMapMeta } from '../../shared/worlddata.js';
import { PlayerPhysics } from '../../public/js/player-physics.js';
import { PHYSICS } from '../../shared/player-movement.js';
import { PlayerEntity } from '../../server/sim/player.js';
import { stepMovement } from '../../server/sim/movement.js';

let checks = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); checks++; };
const ok = (value, label) => { assert.ok(value, label); checks++; };

// --- the book -----------------------------------------------------------------------------
let sungWaves = 0;
for (let seed = 1; seed <= 200; seed++) {
  const book = new LitanyDraw(), again = new LitanyDraw(), seen = [];
  book.reset(seed * 7717); again.reset(seed * 7717);
  again.of(12);
  for (let wave = 1; wave <= 12; wave++) {
    const id = book.of(wave);
    assert.equal(id, again.of(wave), 'the book does not depend on what was asked first');
    if (!id) continue;
    assert.ok(wave >= LITANY_RULES.from && !litanyDef(id).avoid.includes(WAVE_PLANS[wave - 1].character), `${id} suits wave ${wave}`);
    assert.ok(!seen.includes(id), 'none twice before all were sung');
    seen.push(id);
  }
  assert.ok(book.of(3), 'wave 3 is never silent');
  sungWaves += seen.length;
}
ok(sungWaves / 200 > 5.5 && sungWaves / 200 < 7.5, `about two of three waves are sung (${(sungWaves / 200).toFixed(1)} of 10)`);

// --- a match ------------------------------------------------------------------------------
const engine = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta: getMapMeta('longwatch'), world: createMapState('longwatch'), broadcast() {} });
const policy = engine.mode.policy, { units, waves } = policy, x = policy.extras.module('litany'), api = policy.extras.get('litany');
engine.addClient('h1', 'h1');
policy.debugEnabled = true;
const sent = [], push = policy._emit.bind(policy);
policy._emit = (kind, data) => { if (kind === 'inv_fx') sent.push(...data.list.filter(row => String(row[0]).startsWith('x_litany'))); return push(kind, data); };
const step = seconds => { for (let n = Math.round(seconds * 1000 / TICK_MS); n > 0; n--) { hero.hp = 100; engine.step(TICK_MS); } };
const hero = engine.entities.get('h1');
const fxOf = what => sent.filter(row => row[0] === `x_litany_${what}`);
step(1);
const post = policy.lines.objective(), away = () => { hero.x = post.x - 25; hero.z = post.z; hero.y = units.api.groundY(hero.x, hero.z); hero.vx = hero.vz = 0; };
/** Flat ground of Longwatch near line 1. */
const flat = { x: 796, z: 100 };
const place = (type, dx = 0, dz = 0, opts = {}) => units.spawn(type, flat.x + dx, units.api.groundY(flat.x + dx, flat.z + dz), flat.z + dz, { force: true, ...opts });
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); };
const hit = (u, amount, extra = {}) => { u.body.markHit(extra.zone ?? null, extra.point ?? [u.x, u.y + 0.2, u.z - 0.5], extra.cls ?? 'small'); return u.body.takeDamage(amount, false, hero, 'ar'); };

eq(api.list.length, 8, 'eight litanies');
eq(x.snapshot(), null, 'nothing rides the snapshot before wave 3');
ok(api.force('gravity'), 'a litany can be forced');
eq(x.snapshot(), { id: 'gravity', wave: 1, on: 0 }, 'announced in the build phase');
eq(policy.bodyRules, null, 'and not in force yet');
step(0.1);
eq(fxOf('next').length, 1, 'with an effect of its own');

/** Wave 4 (SHIELD WALL) under `id`, its queue emptied: the units come from the test. */
const sing = (id, wave = 4, keep = false) => {
  clear(); step(0.1); away();
  api.force(id);
  waves.jump(wave, engine.now);
  if (!keep) { waves.queue = []; waves.pods = []; waves.pushLeft = 0; waves.pushAt = waves.holdUntil = Infinity; waves.queue = ['acolyte']; }
  return waves.plan;
};

// LOW GRAVITY: the same fall on both sides, units bound and are tossed.
sing('gravity');
eq(policy.bodyRules.gravity, 0.3, 'soldiers fall slowly');
/** Client and authority side by side under `rules` (as tools/traversal-test.mjs): run, let go, jump. */
const pair = rules => {
  const solidAt = (_x, y) => y < 10, at = { x: 19.5, y: 10, z: 24.5 }, client = new PlayerPhysics(null), server = new PlayerEntity('p', 'P', at, false);
  client.solid = solidAt; Object.assign(client.pos, at); client.grounded = true; client.bodyRules = rules;
  Object.assign(server, { grounded: true, deployT: 0 });
  server.input = { yaw: -Math.PI / 2, pitch: 0, keys: {} };
  const ctx = { solidAt, fluidAt: null, mapMeta: null, now: 0, bodyRules: rules, onFall() {} };
  let top = 0, apart = 0, slid = 0;
  for (let t = 0; t < 360; t++) {
    const forward = t < 90, jumping = t >= 240 && t < 244, x0 = client.pos.x;
    Object.assign(server.input.keys, { f: forward, jump: jumping });
    client.step(1 / 60, { x: forward ? 1 : 0, z: 0 }, PHYSICS.walk, jumping, forward ? 1 : 0, -Math.PI / 2);
    ctx.now += 1000 / 60;
    stepMovement(server, 1 / 60, ctx);
    if (!forward && t < 240) slid += client.pos.x - x0;
    top = Math.max(top, client.pos.y - 10);
    apart = Math.max(apart, Math.hypot(client.pos.x - server.x, client.pos.y - server.y, client.pos.z - server.z));
  }
  return { top, apart, slid };
};
const usual = pair(null), light = pair(litanyDef('gravity').body), slick = pair(litanyDef('oil').body);
ok(usual.apart < 0.001 && light.apart < 0.001 && slick.apart < 0.001, 'prediction and authority agree under both rules');
ok(light.top > 3.5 && usual.top < 1.6, `a jump of ${light.top.toFixed(1)} m instead of ${usual.top.toFixed(1)} m`);
ok(slick.slid > usual.slid * 4, `a soldier slides ${slick.slid.toFixed(1)} m on instead of ${usual.slid.toFixed(1)} m`);
const walkers = [0, 2, 4, 6, 8].map(dz => place('acolyte', 0, dz));
let bounds = 0, top = 0;
for (let t = 0; t < 9 * 30; t++) { step(1 / 30); for (const u of walkers) if (u.motion?.kind === 'leap') { bounds++; top = Math.max(top, u.y - units.api.groundY(u.x, u.z)); } }
ok(bounds > 20 && top > 2.5, `acolytes bound along (${top.toFixed(1)} m high)`);
const thrown = place('warden', 20, 30);
hit(thrown, 60, { cls: 'explosive', point: [thrown.x - 1, thrown.y, thrown.z] });
ok(thrown.motion?.kind === 'loft' && thrown.marks & UNIT_FLAG.act, 'a blast tosses a warden');
const y0 = thrown.y; step(0.8);
ok(thrown.y > y0 + 2 && thrown.motion, `and it hangs ${(thrown.y - y0).toFixed(1)} m up`);
step(4);
ok(!thrown.motion && !(thrown.marks & UNIT_FLAG.act) && Math.abs(thrown.y - units.api.groundY(thrown.x, thrown.z)) < 0.6, 'until it comes down');

// HELIUM CHOIR and GIANTS' MASS: the plan, the size on the wire, hit zones and pay.
api.force(null); waves.jump(4, engine.now);
const plain = waves.plan.pushes.reduce((n, p) => n + p.units.length, 0);
const little = sing('helium').pushes.reduce((n, p) => n + p.units.length, 0);
ok(little > plain * 1.35, `helium: ${little} units instead of ${plain}`);
const mini = place('acolyte'), row = decodeUnit(encodeUnit(Object.assign(mini, { flags: mini.marks })));
eq([mini.scale, row.scale, isAscended(row), mini.def.name, mini.maxHp], [0.55, 0.55, false, 'ACOLYTE', Math.round(110 * 0.45 * (policy.difficultyRules.hp ?? 1))], 'half an acolyte, not an ascended one');
const large = sing('giants').pushes.reduce((n, p) => n + p.units.length, 0);
ok(large < plain * 0.5, `giants: ${large} units instead of ${plain}`);
const giant = place('acolyte'), base = 1.9;
ok(Math.abs(giant.def.height - base * 2.3) < 0.01 && giant.body.unitDef.zones[0].max[1] > 1, 'hit zones grow with the picture');
ok(isAscended(decodeUnit(encodeUnit(Object.assign(place('acolyte', 6, 0, { elite: true }), { flags: 0 })))), 'an ascended one still reads as ascended');

// MARTYRDOM: one death goes down the line.
sing('martyrdom');
const line = Array.from({ length: 8 }, (_, i) => place('acolyte', i * 1.1, 0));
for (const u of line) u.api.speedMul(u, 'test', 0.001);
step(0.1);
engine.killPlayer(line[0].body, hero, 'ar', false);
units.kill(line[0], { killer: hero });
step(4);
ok(line.filter(u => !u.alive).length >= 6, `a chain takes ${line.filter(u => !u.alive).length} of 8`);

// VIGIL: they see who fires.
sing('vigil');
const guard = place('acolyte', 0, 0, { yaw: 0 });
hero.x = guard.x; hero.z = guard.z - 24; hero.y = units.api.groundY(hero.x, hero.z);
const target = { kind: 'soldier', ref: hero, id: 'h1' };
x.rules.vigil.tick(0.03);
eq(x.rules.vigil.notices(guard, target, 24), false, 'a silent soldier 24 m off stays unseen');
hero.shotSeq = (hero.shotSeq | 0) + 1;
x.rules.vigil.tick(0.03);
eq(x.rules.vigil.notices(guard, target, 24), true, 'until he fires');
eq(x.rules.vigil.notices(guard, target, 8), true, 'or is close');
x.debug(['toll']);
step(0.1);
eq(fxOf('flare').length, 1, 'a flare goes up');

// THE HOUR: they kneel with open weak points, bosses do not.
sing('hour');
const kneeler = place('acolyte'), boss = place('basilica', 60, 0);
x.debug(['toll']);
step(litanyDef('hour').swingMs / 1000 + 0.6);
ok(kneeler.motion?.kind === 'kneel' && kneeler.exposed && kneeler.y < units.api.groundY(kneeler.x, kneeler.z) - 0.3, 'the bell brings it to its knees');
ok(boss.motion?.kind !== 'kneel', 'a boss stays up');
eq([fxOf('swing').length, fxOf('toll').length], [1, 1], 'swing and stroke are sent');
step(3.2);
ok(!kneeler.exposed && units.api.speedOf(kneeler) > kneeler.def.speed * 1.3, 'then it comes on faster');

// PROCESSION: one lane, in ranks, a halt when the banner falls, broken ranks near the post.
const parade = sing('procession', 4, true);
eq(new Set(parade.pushes.flatMap(p => p.sides)).size, 1, 'one lane for the whole wave');
for (let t = 0; t < 40 && !(x.rules.procession.columns[0]?.phase === 'march' && x.rules.procession.columns[0].s > 34); t++) step(0.5);
const column = x.rules.procession.columns[0];
ok(column?.phase === 'march' && column.units.length >= 12, `a column of ${column?.units.length} is on the march`);
const dressed = column.units.filter(u => u.alive && u.data._place.off === 0).length / column.units.length;
ok(dressed > 0.75, `${Math.round(dressed * 100)} % of it in their places`);
const bearer = column.bearer, before = column.s;
eq(x.snapshot().b, [bearer.n], 'the bearer is on the wire');
units.kill(bearer, { killer: hero });
step(2);
ok(column.s - before < 1 && fxOf('halt').length === 1, 'without a banner it stands');
step(2.5);
ok(column.bearer && column.bearer !== bearer && column.s > before + 1, 'the next one takes it up');
for (let t = 0; t < 120 && column.phase === 'march'; t++) step(0.5);
ok(column.phase === 'broken' && fxOf('break').length >= 1, 'near the post they break ranks');
ok(units.list().filter(u => u.data._left).every(u => u.motion?.kind !== 'march'), 'and fight as ever');

// HOLY OIL: no grip, units go down in heaps, blasts leave fire.
sing('oil');
eq(policy.bodyRules.grip, 0.11, 'soldiers skate');
const crowd = Array.from({ length: 10 }, (_, i) => place('acolyte', (i % 5) * 1.2, Math.floor(i / 5) * 1.2));
let slips = 0;
for (let t = 0; t < 12 * 15; t++) { step(1 / 15); slips = Math.max(slips, crowd.filter(u => u.motion?.kind === 'slip').length); }
ok(slips >= 2, `up to ${slips} of ten are on their backs at once`);
const fires = engine.projectiles.fire.active.size, wet = crowd.find(u => u.alive);
hit(wet, 20, { cls: 'explosive', point: [wet.x, wet.y + 0.3, wet.z] });
ok(engine.projectiles.fire.active.size > fires, 'an explosion lights the ground');

// The end of a wave: paid once, and no trace left.
const supply = () => policy.economy.supply;
clear(); waves.queue = []; waves.pushLeft = 0;
const had = supply();
step(0.2);
eq(waves.phase, 'build', 'the wave is over');
const paid = fxOf('done').at(-1);
eq([paid[1], paid[2] > 100 && paid[2] < 400], [LITANIES.findIndex(d => d.id === 'oil'), true], 'the bonus is paid');
ok(supply() >= had + paid[2], 'and booked');
eq([policy.bodyRules, units.gravityScale, units.notices, api.current()], [null, 1, null, null], 'nothing is left of it');
eq(api.next(), api.draw(5), 'the next one comes from the book again');

// Cost with a full field. Reported, and only wildly wrong numbers fail.
for (const id of api.list) {
  sing(id);
  for (let i = 0; i < 120; i++) place(['acolyte', 'zealot', 'warden', 'mite', 'scythe'][i % 5], (i % 12) * 1.4 - 8, Math.floor(i / 12) * 1.4 - 6);
  const at = performance.now(), ticks = 90;
  let spent = 0;
  const tick = x.tick;
  x.tick = seconds => { const t = performance.now(); tick(seconds); spent += performance.now() - t; };
  step(ticks * TICK_MS / 1000);
  x.tick = tick;
  const own = spent / ticks;
  console.log(`  ${id.padEnd(11)} own tick ${own.toFixed(3)} ms, whole engine step ${((performance.now() - at) / ticks).toFixed(2)} ms, ${units.list().length} units`);
  ok(own < 1, `${id} stays cheap`);
}
policy.extras.call('reset');
eq(x.snapshot(), null, 'reset clears it');
eq([units.errors, policy.extras.lastError], [0, null], 'no behavior and no hook threw');
console.log(`invasion litany: ${checks} checks passed`);
process.exit(0);
