// RELICS (server/modes/conquest/invasion/extras/relics/): what a wreck leaves, picking up and putting down, all four
// relics against real units on the real map, flights that end on ground, and the numbers both sides share.
// Run: node tools/invasion/x-relics-test.mjs
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { createMapState, getMapMeta } from '../../shared/worlddata.js';
import { WEAPON_IDS } from '../../shared/combatmath.js';
import { RELICS, RELIC_IDS, RELIC_KILL_NAMES, RELIC_RULES, notesFor } from '../../shared/invasion/extras/relics.js';
import { parseInvasionAction } from '../../shared/invasion/actions.js';
import { UNIT_STATE } from '../../shared/invasion/wire.js';
import { findFloor } from '../../server/modes/conquest/invasion/units/nav.js';

let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const eq = (a, b, label) => { assert.deepEqual(a, b, label); checks++; };

const engine = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta: getMapMeta('longwatch'), world: createMapState('longwatch'), broadcast() {} });
const policy = engine.mode.policy;
engine.addClient('h1', 'h1');
for (let i = 0; i < 80; i++) engine.step(TICK_MS);
const relics = policy.extras.module('relics'), units = policy.units, me = engine.entities.get('h1');
policy.debugEnabled = true;
// Every fx entry of this extra, whatever becomes of the batch.
const seen = [];
const watch = () => { const list = policy.fx; if (list.watched) return; const own = list.push.bind(list); list.push = (...rows) => { for (const row of rows) if (String(row[0]).startsWith('x_relics_')) seen.push(row); return own(...rows); }; list.watched = true; };
const run = (ms, each = null) => { for (let t = 0; t < ms; t += TICK_MS) { watch(); each?.(); engine.step(TICK_MS); } };
const did = kind => seen.filter(row => row[0] === `x_relics_${kind}`);
const act = (verb, ...args) => policy.invasionAction(me, { type: 'x', id: 'relics', verb, args });
const debug = arg => policy.invasionAction(me, parseInvasionAction(`inv:debug:x:${arg}`));
const X = 797, Z = 100, ground = units.api.groundY(X, Z);
/** On the open ground east of the first line, looking east. */
const stand = () => {
  me.state = 'alive'; me.hp = 100; me.invasionGod = true;
  Object.assign(me, { x: X, y: ground, z: Z, vx: 0, vy: 0, vz: 0, yaw: -Math.PI / 2, pitch: 0, grounded: true });
};
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); seen.length = 0; };
const put = (type, dx, dz = 0) => { const y = units.api.groundY(X + dx, Z + dz); return units.spawn(type, X + dx, y, Z + dz, { force: true, yaw: Math.PI / 2 }); };
const grounded = u => findFloor(engine.solidAt, Math.floor(u.x), Math.floor(u.z), Math.floor(u.y + 0.01), 1, 1, 1) >= 0;

policy.invasionAction(me, parseInvasionAction('inv:debug:god'));
stand();

// The shared table.
eq(RELIC_IDS.map(id => RELICS[id].code), [0, 1, 2, 3], 'codes follow the order');
ok(Object.keys(RELIC_KILL_NAMES).every(key => !WEAPON_IDS.includes(key)), 'no relic is a weapon of the career');
eq([notesFor(0), notesFor(RELICS.organ.noteMs * 5), notesFor(1e6)], [1, 6, 6], 'a chord has six notes');

// Hands: nothing without one, no gun with one, put down and picked up again with its charge.
eq(act('use', 'a').ok, false, 'an empty hand cannot swing');
ok(debug('relics_clapper').ok, 'debug hands one over');
eq(policy.extras.snapshot().x.relics.c, [['h1', 0, 100, 0]], 'it rides the snapshot');
eq(policy.canFire(me), false, 'the gun is away');
ok(policy.enemyDamageScale({ team: 'bravo', unitBody: true }, me) < policy.enemyDamageScale({ team: 'bravo', unitBody: true }), 'the Choir holds back a little');
run(2000, stand);
ok(act('drop').ok && policy.canFire(me), 'put down: the gun is back');
run(1500, stand);
eq(relics.carried.size, 0, 'nobody picks up at once what they just put down');
run(RELIC_RULES.dropperMs, stand);
eq(relics.carried.size, 1, 'walking over it takes it');
ok(relics.carried.get('h1').charge < 98, 'with the charge it had');

// THE CLAPPER: small ones fly, land on real ground, and the far one is counted.
clear();
const crowd = [put('acolyte', 2.4), put('mite', 2, 1.3), put('warden', 2.6, -1.2), put('acolyte', 9, 0.4)], from = crowd.map(u => [u.x, u.z]);
const heavy = put('sexton', 3.4, 2.4), hp = heavy.hp;
stand();
run(120, stand);
ok(act('use', 'a').ok, 'a swing');
eq(act('use', 'a').reason, 'cooldown', 'one at a time');
run(200, stand);
ok(crowd[0].motion?.kind === 'relictoss' || !crowd[0].alive, 'a small machine leaves the ground');
ok(heavy.hp < hp, 'a big one is hurt where it stands');
run(3500, stand);
ok(did('toss').length >= 3 && did('land').length >= 2, 'flights and landings are told');
const flown = did('land').map(row => Math.hypot(row[2] - X, row[4] - Z));
ok(Math.max(...flown) > 12, `the best of them flew ${Math.max(...flown).toFixed(1)} m`);
for (const u of crowd) if (u.alive) ok(grounded(u), `${u.type} stands on ground after it`);

clear();
debug('relics_clapper');
const ring = ['acolyte', 'hound', 'mite', 'zealot'].map((type, i) => put(type, 3 + i * 1.4, i - 1.5)), abbey = put('plowshare', 7, -3);
run(400, stand);
ok(act('use', 'b').ok, 'the toll');
run(750, stand);
ok(ring.filter(u => !u.alive || u.motion?.kind === 'relictoss' || u.state === UNIT_STATE.STAGGER).length >= 3, 'everybody around is off their feet');
eq(abbey.state, UNIT_STATE.STAGGER, 'and a siege machine reels: its weak point is open');
eq(did('toll').length, 1, 'one toll, one wave');

// THE PIPE ORGAN: a chord is six rockets and a seventh blast.
clear();
debug('relics_organ');
const choir = [put('warden', 15, -5), put('acolyte', 17, 2), put('acolyte', 14, 6), put('templar', 18, -1)];
run(450, stand);
ok(act('use', 'a').ok, 'the first note');
run(RELICS.organ.noteMs * 5.6, stand);
ok(act('use', 'r').ok, 'played');
const volley = did('volley')[0];
eq(volley[8], 6, 'six rockets');
ok(new Set(volley.slice(9)).size >= 3, 'spread over what is there');
run(4200, stand);
eq([did('pop').length, did('chord').length], [6, 1], 'every rocket comes down, then the chord');
ok(choir.some(u => !u.alive) || choir.some(u => u.hp < u.maxHp), 'on somebody');
eq(act('use', 'r').ok, false, 'nothing to let go of');

// THE HALO SAW: goes out, meets machines, comes back; caught clean it is faster.
clear();
debug('relics_saw');
put('acolyte', 9); const wall = put('sexton', 16, 1), parts = { ...wall.partHp };
run(450, stand);
ok(act('use', 'a').ok, 'thrown');
let clean = false;
run(5200, () => {
  stand();
  const s = relics.carried.get('h1')?.data.saw;
  if (s?.back && !clean && Math.hypot(s.x - me.x, s.z - me.z) < 7) clean = act('use', 'a').ok;
});
ok(did('ping').some(row => row[8] === 2) && did('ping').some(row => row[8] === 1), 'through a small one, off a big one');
ok(wall.hp < wall.maxHp && (!wall.alive || Object.keys(parts).some(id => wall.partHp[id] < parts[id])), 'and the big one loses part of a part');
eq(did('catch').map(row => row.slice(2)), [[1, 1]], 'a clean catch is one level up');
ok(act('use', 'a').ok, 'and the next throw goes at once');

// THE COLLECTION: gathers, holds, lets go.
clear();
debug('relics_censer');
const flock = [[9, -3], [11, 2], [13, -1], [8, 4], [15, 3]].map(([dx, dz], i) => put(i % 2 ? 'warden' : 'acolyte', dx, dz));
me.pitch = 0;
run(450, stand);
ok(act('use', 'a').ok, 'thrown');
run(2100, stand);
const held = flock.filter(u => u.motion?.kind === 'relicwell');
ok(held.length >= 3, `it holds ${held.length}`);
ok(held.every(u => u.y > ground + 0.4), 'off the ground');
ok(act('use', 'b').ok, 'let go');
run(3000, stand);
eq(did('crush').length, 1, 'once');
for (const u of flock) if (u.alive) ok(!u.motion && grounded(u), 'whoever is left stands on ground');

// Death drops it; a used up one is gone.
debug('relics_organ');
me.state = 'dead';
run(60);
eq([relics.carried.size, relics.lying.size], [0, 1], 'the dead let go');
me.state = 'alive';
relics.lying.clear();
debug('relics_clapper');
debug('relics_charge_1');
run(1500, stand);
eq(relics.carried.size, 0, 'and an empty one falls apart');
eq(policy.extras.snapshot().x?.relics, undefined, 'without a relic there is no state');

// What the wreck leaves: at most one for a soldier alone, never two of a kind.
clear();
relics.onWave(5, 'assault');
stand();
for (let i = 0; i < 12; i++) { const u = put('sexton', 30 + i); units.kill(u, { killer: me.body }); }
eq(relics.lying.size, 1, 'one a wave for one or two people');
policy.humanCount = () => 4;
for (let wave = 6; wave < 9; wave++) { relics.onWave(wave, 'assault'); for (let i = 0; i < 12; i++) units.kill(put('stilt', 30 + i), {}); }
delete policy.humanCount;
const kindsLying = [...relics.lying.values()].map(row => row.relic.id);
eq(new Set(kindsLying).size, kindsLying.length, `no kind twice: ${kindsLying}`);
for (const row of relics.lying.values()) ok(engine.solidAt(Math.floor(row.x), row.y - 1, Math.floor(row.z)), 'on the ground');
const clock = performance.now;
let spent = 0; const ticks = 600;
for (let i = 0; i < ticks; i++) { const t = clock.call(performance); relics.tick(TICK_MS / 1000); spent += clock.call(performance) - t; }
ok(spent / ticks < 0.15, `tick ${(spent / ticks).toFixed(4)} ms`);
relics.reset();
eq(relics.snapshot(), null, 'nothing survives a reset');
eq(policy.extras.lastError, null, 'and no hook threw');
eq(units.lastError, null, 'nor a unit');
console.log(`invasion relics: ${checks} checks passed`);
process.exit(0);
