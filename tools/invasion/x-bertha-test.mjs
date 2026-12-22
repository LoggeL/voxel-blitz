// Extra 'bertha' on the server: charge, the fire control, one shot per wave, what the three shells do to machines, bosses,
// soldiers and the ground, the flow field around the hole, the cost of the worst tick, bots, reset.
// Run: node tools/invasion/x-bertha-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { createMapState, getMapMeta } from '../../shared/worlddata.js';
import { BERTHA, SHELLS, clampMark, pitAxis, stationOf } from '../../shared/invasion/extras/bertha.js';

let checks = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); checks++; };
const ok = (value, label) => { assert.ok(value, label); checks++; };

const meta = getMapMeta('longwatch');
let rows = [], snap = null, worst = 0;
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta: meta, world: createMapState('longwatch'),
  broadcast(s) { snap = s; for (const e of s.events) if (e.kind === 'inv_fx') rows.push(...e.list); } });
const { policy } = game.mode, { units } = policy, bertha = policy.extras.module('bertha');
// CPU time of this thread: other work on the machine does not count.
const cpu = () => { const { user, system } = (process.threadCpuUsage ?? process.cpuUsage)(); return (user + system) / 1000; };
const run = seconds => { for (let t = 0; t < seconds * 1000 - 1e-6; t += TICK_MS) { const at = cpu(); game.step(TICK_MS); worst = Math.max(worst, cpu() - at); } };
const seen = kind => rows.filter(r => r[0] === kind);
const wire = () => snap.match.conquest.invasion.x.bertha;
const act = (p, verb, ...args) => policy.invasionAction(p, { type: 'x', id: 'bertha', verb, args: args.map(String) });
const put = (p, x, z) => Object.assign(p, { x, z, y: units.api.groundY(x, z) + 0.02, hp: 100, state: 'alive', vx: 0, vy: 0, vz: 0, spawnProtected: false, spawnProtectedUntil: 0 });
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); };
/** A crowd around (cx, cz), nailed to the ground until the shell comes. */
function crowd(mix, cx, cz) {
  const out = []; let n = 0;
  for (const [type, count] of mix) for (let i = 0; i < count; i++, n++) {
    const a = n * 2.399, r = 2 + Math.sqrt(n) * 2.3, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    const u = units.spawn(type, x, units.api.groundY(x, z), z, { force: true });
    if (u) { u.data._speed = { hold: { factor: 0.02, until: 0 } }; out.push(u); }
  }
  return out;
}

game.addClient('h1', 'h1'); game.addClient('h2', 'h2');
policy.waves.step = () => null; policy.lines.step = () => {};
run(1);
const p = game.entities.get('h1'), q = game.entities.get('h2'), front = policy.lines.frontLine().def.post;

// ---- charge
eq([wire().c, wire().n], [0, 1], 'she starts empty, with HIGH EXPLOSIVE in stock');
eq(act(p, 'aim'), { ok: false, reason: 'charge' }, 'an empty gun is refused');
bertha.onWaveCleared(1, true); bertha.onWaveCleared(2, false); run(0.1);
eq(wire().c, BERTHA.charge.held + BERTHA.charge.lost, 'waves charge her, a held one twice as much');
const [heavy] = crowd([['plowshare', 1]], 930, 160), [small] = crowd([['acolyte', 1]], 930, 190);
units.damage?.(small, 50, { attacker: p, weapon: 'rifle' });
bertha.onUnitDamage(small, { attacker: p }, 500); run(0.1);
eq(wire().c, 24, 'infantry does not charge her');
bertha.onUnitDamage(heavy, { attacker: p }, 1e6); run(0.1);
ok(wire().c > 24 && wire().c < 40, `a heavy machine counts for what it had left (${wire().c} %)`);
bertha.onWaveCleared(3, true); run(0.1);
eq(wire().n & 2, 2, 'the SHOVEL comes with wave 3');
eq(seen('x_bertha_shell').length, 1, 'and is announced');
clear();

// ---- the glass
bertha.debug(['ready'], p); run(0.1);
eq(seen('x_bertha_ready').length, 1, 'ready is said once');
put(p, 812, 160); put(q, 812, 170);
eq(act(p, 'aim').ok, true, 'the first soldier takes the glass'); run(0.1);
eq(wire().a[0], 'h1', 'everybody sees who and where');
eq(act(q, 'aim').reason, 'taken', 'the second one waits');
eq(act(q, 'mark', 850, 160).reason, 'taken', 'and cannot push the mark');
eq(act(p, 'mark', 5, 5, 'he').ok, true, 'a mark outside her field of fire is brought back'); run(0.1);
const clamped = clampMark(front, 5, 5, game.world.dimensions);
eq(wire().a.slice(1), [0, clamped.x, clamped.z], 'to the edge of it');
put(q, 812, 170); eq(act(p, 'leave').ok, true, 'leaving frees the glass');
eq(act(q, 'aim').ok, true, 'for the next one'); q.state = 'dead'; run(0.1);
eq(wire().a, undefined, 'a dead gunner does not hold it'); put(q, 700, 20);

// ---- HIGH EXPLOSIVE into a full field
policy.waves.wave = 6;
const mix = [['acolyte', 40], ['mite', 28], ['scythe', 12], ['warden', 8], ['sexton', 3], ['plowshare', 2]];
const field = [874, 152], crowd1 = crowd(mix, ...field), [abbot] = crowd([['abbot', 1]], field[0] + 6, field[1]);
const parts = abbot.parts, before = units.api.groundY(...field);
put(p, field[0] - 13, field[1]);
rows = [];
let trick = null;
const overkill = policy.extras.module('overkill'), real = overkill.api;
policy.extras.get = (get => id => (id === 'overkill' ? { trick: (...args) => { trick = args; } } : get(id)))(policy.extras.get.bind(policy.extras));
q.state = 'dead'; eq(act(q, 'fire', field[0], field[1], 'he').reason, 'dead', 'a dead soldier fires nothing'); put(q, 700, 20);
eq(act(p, 'fire', field[0], field[1], 'he').ok, true, 'one press fires, without the glass, too'); run(0.1);
eq(wire().s.slice(1, 3).concat(wire().c), [0, field[0], 0], 'the shot is on the wire and the charge is spent');
eq(act(p, 'fire', field[0], field[1], 'he').reason, 'busy', 'not twice');
run((BERTHA.countMs + BERTHA.flightMs) / 1000 - 0.4);
ok(crowd1.filter(u => u.alive).length >= crowd1.length - 2, 'nothing happens before the impact');
put(p, field[0] - 13, field[1]);
worst = 0; run(3);
const alive = crowd1.filter(u => u.alive).length;
ok(alive < crowd1.length * 0.3, `the field is swept (${crowd1.length - alive} of ${crowd1.length})`);
ok(worst < 25, `the worst tick of the impact is under 25 ms (${worst.toFixed(1)})`);
const shotCost = worst;
ok(abbot.alive && abbot.hp > abbot.maxHp * 0.7, 'a boss is not simply deleted');
ok(abbot.parts !== parts, 'but loses a part');
ok(p.state === 'alive' && p.hp < 100 && p.hp >= 9, `a soldier beside it is hurt, not killed (${p.hp.toFixed(0)})`);
ok(Math.hypot(p.x - field[0], p.z - field[1]) > 15, `and thrown (${Math.hypot(p.x - field[0], p.z - field[1]).toFixed(1)} m off, was 13)`);
eq(trick, ['h1', 'bigone'], 'ten machines or more are a trick');
ok(seen('x_bertha_toll')[0][1] > 60 && seen('x_bertha_hit').length === 1, 'the toll goes out once');
ok(before - units.api.groundY(...field) >= 3, `a crater stays (${before - units.api.groundY(...field)} m)`);
bertha.api.charge(100); run(0.1);
eq([act(p, 'aim').reason, wire().w], ['wave', 1], 'loaded again, she waits for the next wave');
policy.waves.wave = 7; run(0.1);
eq(act(p, 'aim').ok, true, 'and then she may speak again'); act(p, 'leave');
clear();

// ---- SHOVEL: an obstacle with a way around
const mouth = [900, 160], axis = pitAxis(meta.invasion.lines, ...mouth);
rows = []; worst = 0;
eq(act(p, 'fire', ...mouth, 'shovel').ok, true, 'SHOVEL away'); run(10.5);
const [, , , , , , , , lo, hi] = seen('x_bertha_hit')[0], level = units.api.groundY(mouth[0] - axis.z * 8, mouth[1] + axis.x * 8);
ok(hi - lo >= 9, `the pit is ${hi - lo} m long`);
ok(level - units.api.groundY(...mouth) >= 5, `and ${level - units.api.groundY(...mouth)} m deep`);
ok(worst < 25, `worst tick ${worst.toFixed(1)}`);
run(1);
for (const cls of ['infantry', 'heavy']) {
  const flow = units.nav.field(cls);
  for (const lane of policy.lines.frontLine().def.lanes) {
    const [x, z] = lane.points[0];
    ok(flow.next(x, units.api.groundY(x, z), z), `${cls} still finds the post along the lane ${lane.id}`);
  }
}
const walker = units.spawn('acolyte', mouth[0] + 24, units.api.groundY(mouth[0] + 24, mouth[1]), mouth[1], { force: true }), from = walker.x;
const fallen = units.spawn('acolyte', mouth[0], units.api.groundY(...mouth), mouth[1], { force: true });
put(p, 300, 160); run(16);
ok(walker.alive && walker.x < from - 26, `a machine gets around it (${(from - walker.x).toFixed(0)} m)`);
ok(units.api.groundY(fallen.x, fallen.z) > units.api.groundY(...mouth) + 3, 'one that fell in climbs out of the end');
clear();

// ---- CHOIRMASTER'S OWN: they turn on each other and come back to their senses
bertha.debug(['ready'], p); policy.waves.wave = 8; put(p, 300, 160);
const parish = [880, 205], choir = crowd([['acolyte', 24], ['warden', 5]], ...parish);
rows = []; worst = 0;
eq(act(p, 'fire', ...parish, 'bell').ok, true, 'the bell shell flies'); run(8.2);
ok(seen('x_bertha_turn').length === 1 && seen('x_bertha_turn')[0][2].length > 8, `${seen('x_bertha_turn')[0]?.[2].length} machines are turned`);
const living = choir.filter(u => u.alive).length; run(9.5);
ok(choir.filter(u => u.alive).length < living, `they kill each other (${living} -> ${choir.filter(u => u.alive).length})`);
ok(choir.every(u => !u.alive || !u.data._emp?.bell), 'and stop when the bell is out');
ok(worst < 25, `worst tick ${worst.toFixed(1)}`);
clear();

// ---- bots, reset
bertha.debug(['ready'], p); policy.waves.wave = 9; policy.waves.phase = 'assault';
crowd([['acolyte', 30]], 890, 200);
bertha.debug(['bots'], p); run(1.2);
eq(wire().s, undefined, 'with a soldier on his feet the bots leave her alone');
p.state = q.state = 'dead'; bertha.debug(['bots'], p); bertha.tick(0);
ok(bertha.snapshot().s || ![...game.entities.values()].some(e => e.bot && e.state === 'alive'), 'without one they fire');
bertha.reset();
eq(bertha.snapshot(), { c: 0, n: 1 }, 'a new match starts from nothing');
ok(stationOf(meta.invasion.lines.find(l => l.n === 5).post).x > -60 && SHELLS.length === 3, 'she has a place behind every line');
eq(policy.extras.lastError, null, 'no hook threw');
overkill.api = real;
console.log(`x-bertha: ${checks} checks passed, worst tick of the HIGH EXPLOSIVE impact ${shotCost.toFixed(1)} ms`);
process.exit(0);
