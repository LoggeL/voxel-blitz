// The style meter OVERKILL: ranks and drain, what is a trick and what is not, supply limits, ALL STOPS OUT, TUTTI,
// report, reset, and that the sounds are playable numbers. Run: node tools/invasion/x-overkill-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { createMapState, getMapMeta } from '../../shared/worlddata.js';
import { OVERKILL, RANKS, TOP_RANK, TRICKS, TRICK_INDEX, barAt, rankAt } from '../../shared/invasion/extras/overkill.js';
import { beginReload } from '../../shared/reload.js';
import { WEAPONS } from '../../shared/combatmath.js';
import { nearestCombatPoint } from '../../shared/player-hitboxes.js';
import { UNIT_STATE } from '../../shared/invasion/wire.js';
import { reportModel } from '../../public/js/invasion/report/model.js';
import { freeSlot } from '../../public/js/invasion/extras/overkill/meter.js';
import * as sounds from '../../public/js/invasion/audio/extras/overkill.js';

let checks = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); checks++; };
const ok = (value, label) => { assert.ok(value, label); checks++; };

RANKS.forEach((r, i) => { eq(rankAt(r.at), i, `rank ${r.letter}`); ok(barAt(r.at) === 0, `${r.letter} starts empty`); });
ok(TRICKS.every(t => /^[a-z]+$/.test(t.id)), 'trick ids survive the debug command');
const slow = beginReload(WEAPONS.rifle, { mag: 0, reserve: 90 }), quick = beginReload(WEAPONS.rifle, { mag: 0, reserve: 90 }, false, 0, 2);
ok(Math.abs(quick.seconds - slow.seconds / 2) < 1e-9, 'a reload rate of 2 halves the reload');

const engine = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta: getMapMeta('longwatch'), world: createMapState('longwatch'), broadcast() {} });
const policy = engine.mode.policy, x = policy.extras.module('overkill');
engine.addClient('h1', 'ADA');
engine.addClient('h2', 'BO');
engine.step(TICK_MS);
const [ada, bo] = ['h1', 'h2'].map(id => engine.entities.get(id));
const calm = p => Object.assign(p, { hp: 100, state: 'alive', grounded: true, vy: 0, chute: 0, vehicleId: null, vault: null });
calm(ada); calm(bo);
policy.waves.phase = 'assault';
policy.waves.wave = 1;

// Only this module runs from here on, on a clock of its own.
let fx = [], clock = policy.now;
Object.defineProperty(policy, 'now', { get: () => clock });
policy.fx.push = (...rows) => { fx.push(...rows); return fx.length; };
const wait = ms => { clock += ms; x.tick(ms / 1000); };
const tricks = () => { const out = fx.filter(e => e[0] === 'x_overkill_trick').map(e => TRICKS[e[2]].id); fx = []; return out; };
const row = id => x.snapshot()?.r.find(r => r[0] === id);
const spawn = type => policy.units.spawn(type, ada.x + 20, ada.y, ada.z, { force: true });
/** A kill as the damage pipeline reports it. */
const kill = (type, weapon, { by = ada, hit = {}, prepare = null, silent = false } = {}) => {
  const u = spawn(type);
  assert.ok(u, `spawn ${type}`);
  prepare?.(u);
  u.lastHit = { weapon, key: weapon, zone: null, state: UNIT_STATE.MOVE, cls: 'small', explosive: false, attacker: by, point: { x: u.x, y: u.y, z: u.z }, ...hit };
  x.onUnitDamage(u, u.lastHit, 1);
  x.onUnitDead(u, { silent, killer: by, weapon });
  policy.units.kill(u, { silent: true });
};
const fresh = () => { x.onWave(2, 'build'); wait(OVERKILL.forgetMs + 1); fx = []; calm(ada); calm(bo); };

// Plain kills, boredom, drain.
kill('mite', 'rifle'); wait(16);
const first = row('h1');
eq([first[1], first[3], tricks()], [0, 1, []], 'a plain kill is a chain of one and no trick');
for (let i = 0; i < 12; i++) { kill('mite', 'rifle'); wait(100); }
ok(row('h1')[1] === 0, 'thirteen kills with one rifle stay DULL');
eq(row('h1')[3], 13, 'and count as a chain');
wait(60000);
eq(x.snapshot(), null, 'an idle meter drains to nothing');
kill('mite', 'mgturret'); kill('mite', 'sentry'); kill('mite', 'rifle', { silent: true }); wait(16);
eq(x.snapshot(), null, 'built guns and silent removals are nobody\'s style');

// Every trick from what the pipeline reports, and its near miss.
const cases = [
  ['sender', () => kill('mite', 'choir_shell', { hit: { cls: 'he', explosive: true } })],
  ['lightning', () => kill('mite', 'choir_arc')],
  ['skeet', () => kill('moth', 'tankHE', { hit: { cls: 'he', explosive: true } })],
  ['timber', () => kill('mite', 'collapse', { hit: { cls: 'he' } })],
  ['opener', () => kill('sexton', 'knife')],
  ['cutshort', () => kill('sexton', 'rocket', { hit: { cls: 'explosive', explosive: true, state: UNIT_STATE.WINDUP } })],
  ['shave', () => { ada.hp = 5; kill('mite', 'rifle'); }],
  ['highdive', () => { ada.grounded = false; ada.vy = -14; kill('mite', 'rifle'); }],
  ['gravedigger', () => { x.onSoldierDown(ada); ada.state = 'dead'; kill('mite', 'frag', { hit: { cls: 'explosive', explosive: true } }); }],
  ['bowling', () => { for (let i = 0; i < 3; i++) kill('mite', 'vehicle', { hit: { cls: 'collision' } }); }],
  ['congregation', () => { for (let i = 0; i < 5; i++) kill('mite', 'frag', { hit: { cls: 'explosive', explosive: true } }); }],
  ['needlework', () => { for (let i = 0; i < 3; i++) kill('mite', 'lance'); }],
  ['leftovers', () => kill('hound', 'rifle', { prepare: u => { u.parts = (1 << u.hpZones.length) - 1; } })],
  ['baptism', () => { const u = spawn('mite'); x.onUnitDamage(u, { attacker: ada, weapon: 'rifle' }, 1); x.onUnitDead(u, { silent: false, killer: null, weapon: 'flood' }); policy.units.kill(u, { silent: true }); }],
  ['distance', () => { const at = ada.x; ada.x -= OVERKILL.farM + 30; kill('mite', 'sniper', { prepare: unit => { unit.x = at; } }); ada.x = at; }],
];
for (const [id, act] of cases) { fresh(); act(); wait(16); const got = tricks(); ok(got.includes(id), `${id} is recognised, got ${got}`); }
fresh(); kill('moth', 'rifle'); kill('sexton', 'rifle'); kill('mite', 'knife'); wait(16);
eq(tricks(), [], 'a rifle on a flyer and a knife on a mite are no tricks');
fresh(); for (let i = 0; i < 2; i++) kill('mite', 'vehicle', { hit: { cls: 'collision' } }); wait(16);
eq(tricks(), [], 'two skittles are not a strike');
fresh(); { const u = spawn('mite'); x.onUnitDead(u, { silent: false, killer: null, weapon: 'flood' }); policy.units.kill(u, { silent: true }); } wait(16);
eq(tricks(), [], 'the river alone is no baptism');
fresh(); for (const at of [0, 400, 400]) { wait(at); kill('mite', 'choir_shell', { hit: { cls: 'he', explosive: true } }); } wait(16);
ok(tricks().includes('domino'), 'blast after blast is a domino');
fresh(); for (const w of ['rifle', 'knife', 'frag', 'rocket']) { kill('mite', w); wait(900); }
ok(tricks().includes('toolbox'), 'four weapons in one breath');

// Through the real damage pipeline: a tank shell on the open core of a SEXTON, and the same shell on its plating.
{
  const probe = (u, weak) => {
    for (let i = 0; i < 4000; i++) {
      const a = i * 0.7, h = (i % 40) / 40 * u.def.height, d = 0.6 + (i % 17) / 8, p = [u.x + Math.cos(a) * d, u.y + h, u.z + Math.sin(a) * d];
      const c = nearestCombatPoint(p, u.body);
      if (c && c.distance > 0.05 && c.distance < 0.6 && !!u.def.zones.find(z => z.id === c.zone)?.weak === weak) return { p, zone: c.zone };
    }
    return assert.fail('no such point');
  };
  for (const weak of [true, false]) {
    fresh();
    const u = spawn('sexton'), { p, zone } = probe(u, weak);
    u.body.markHit(zone, p, 'explosive', null, 'tankHE');
    u.body.takeDamage(60, false, ada, 'rocket');
    eq([u.lastHit.weapon, u.lastHit.key], ['rocket', 'tankHE'], 'a blast remembers its weapon');
    wait(16);
    eq(tricks().includes('holeinone'), weak, weak ? 'a shell into the open core is a hole in one' : 'a shell on the plating is not');
    // A bullet on the same spot is only a good shot.
    fresh(); u.body.markHit(zone, p, 'small'); u.body.takeDamage(60, false, ada, 'rifle'); wait(16);
    eq(tricks(), [], 'a bullet is no hole in one');
    policy.units.kill(u, { silent: true });
  }
}
// A real death: the engine reports it to the policy, the policy to this module.
fresh();
for (let i = 0; i < 3; i++) {
  const u = spawn('mite');
  u.body.markHit(null, null, 'collision');
  if (u.body.takeDamage(4000, false, ada, 'vehicle')) engine.killPlayer(u.body, ada, 'vehicle', false);
  assert.ok(!u.alive, 'the unit is dead');
}
wait(16);
eq(tricks(), ['bowling'], 'three real skittles');
// A flyer shot down over its friends: their deaths come in the tick of its impact.
fresh();
{
  const wreck = spawn('moth');
  wreck.lastHit = { weapon: 'rifle', key: 'rifle', cls: 'small', state: UNIT_STATE.MOVE, attacker: ada, point: null };
  x.onUnitDamage(wreck, wreck.lastHit, 40);
  wait(1500);
  kill('mite', 'choir_shell', { hit: { cls: 'he', explosive: true, point: { x: wreck.x + 1, y: wreck.y, z: wreck.z } } });
  x.onUnitDead(wreck, { silent: false, killer: ada, weapon: 'rifle' });
  policy.units.kill(wreck, { silent: true });
  wait(16);
  eq(tricks(), ['delivery'], 'a wreck on its friends is one special delivery');
}

// Supply: worn by repetition, never above its share and the cap of a wave. No tricks for bots or outside an assault.
fresh();
for (let i = 0; i < 40; i++) policy.extras.get('overkill').trick('h1', 'homerun');
const paid = fx.reduce((sum, e) => sum + e[5], 0), points = fx.map(e => e[3]);
ok(paid > 0 && paid <= OVERKILL.supply.perWave * 1.6 + 1, `supply of a wave is capped, got ${paid}`);
ok(points[0] > points[1] && points[3] === points[39], 'the same trick wears out');
eq(policy.extras.get('overkill').trick('nobody', 'homerun'), false, 'nobody gets a trick');
eq(policy.extras.get('overkill').trick('h1', 'nothing'), false, 'unknown tricks are refused');
policy.waves.phase = 'build';
eq(policy.extras.get('overkill').trick('h1', 'homerun'), false, 'no style between waves');
policy.waves.phase = 'assault';

// The top: stops, then the spent meter; two soldiers make a tutti of two.
fresh();
const debug = (word, who = ada) => eq(x.debug(word.split('_'), who).ok, true, `debug ${word}`);
debug('ss'); x.debug(['go'], ada); wait(16);
ok(fx.some(e => e[0] === 'x_overkill_stops' && e[1] === 'h1'), 'the top rank pulls all stops out');
eq([ada.reloadRate, bo.reloadRate ?? 1], [2, 1], 'for that soldier alone');
eq(row('h1')[1], TOP_RANK);
debug('s', bo); x.debug(['go'], ada); wait(16);
ok(fx.some(e => e[0] === 'x_overkill_tutti'), 'everybody near the top is a tutti');
eq([ada.reloadRate, bo.reloadRate], [2, 2], 'with fast hands for all');
wait(OVERKILL.tutti.ms); wait(OVERKILL.stops.ms);
ok(row('h1')[1] < TOP_RANK && ada.reloadRate === 1 && bo.reloadRate === 1, 'and then it is over');
x.debug(['s'], ada); x.onSoldierDown(ada); wait(16);
ok(row('h1')[1] < 4, 'death costs most of it');
eq(x.debug(['nonsense'], ada).ok, false, 'an unknown debug word is refused');

// Trick of the wave, report, reset.
policy.extras.get('overkill').trick('h2', 'bigone'); fx = []; x.onWaveCleared(3);
eq(fx.filter(e => e[0] === 'x_overkill_wave').length, 1, 'a wave names its trick');
const style = reportModel({ waves: 12, survived: 3, overkill: JSON.parse(JSON.stringify(policy.extras.get('overkill').report())) }).style;
eq(style.map(s => s.id), ['trick', 'rank'], 'the report shows the best trick and rank');
ok(style.every(s => ['ADA', 'BO'].includes(s.name)), 'with the names');
x.reset();
eq([x.snapshot(), policy.extras.get('overkill').report()], [null, null], 'nothing survives a reset');
eq(policy.extras.lastError, null);

// Cost: 120 deaths in one tick and a line of meters.
const t0 = performance.now();
for (let i = 0; i < 2000; i++) x.tick(0.016);
ok((performance.now() - t0) / 2000 < 0.15, 'a tick is cheap');

// Phones: under the build bar upright, between ammo card and JUMP sideways, without the trick's name beside the field manual.
const box = (left, top, right, bottom) => ({ left, top, right, bottom });
const upright = [box(246, 64, 378, 116), box(257, 124, 378, 148), box(274, 150, 382, 409), box(79, 447, 311, 540), box(330, 703, 378, 751)];
eq(freeSlot({ left: 312, right: 378, vh: 844, rects: upright }), { top: 425, tight: false });
const sideways = [box(700, 64, 832, 117), box(708, 186, 757, 235), box(784, 246, 832, 294)];
eq(freeSlot({ left: 766, right: 832, vh: 390, rects: sideways }), { top: 133, tight: false });
eq(freeSlot({ left: 766, right: 832, vh: 390, rects: [...sideways, box(620, 126, 834, 176)] }), { top: 192, tight: true });
eq(freeSlot({ left: 0, right: 66, vh: 390, rects: [box(0, 0, 400, 390)] }), null);

// Every recipe draws finite numbers.
const finite = o => Object.values(o).every(v => typeof v !== 'number' || Number.isFinite(v));
const param = {}, node = { frequency: param, gain: param, Q: param };
for (const [name, recipe] of Object.entries(sounds)) {
  ok(name.startsWith('overkill'), name);
  for (let a = 0; a < 6; a++) {
    let voices = 0;
    const voice = o => { voices++; assert.ok(finite(o) && o.peak > 0 && o.peak <= 1 && (o.f ?? 1) > 0, name); return { filter: node, osc: node, gain: node }; };
    recipe(a, 1)({ tone: voice, noise: voice, filter: () => node, lfo() {}, rnd: (lo, hi) => (lo + hi) / 2 });
    ok(voices > 0 && voices <= 24, `${name} uses ${voices} voices`);
  }
}
ok(TRICK_INDEX.bigone === TRICKS.length - 1);
console.log(`invasion extra overkill: ${checks} checks passed`);
process.exit(0);
