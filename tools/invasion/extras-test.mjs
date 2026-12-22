// The extras frame (server/modes/conquest/invasion/extras/index.js): hooks, actions, debug, snapshot, and that every
// extra survives an empty match. Run: node tools/invasion/extras-test.mjs
import assert from 'node:assert/strict';
import { createExtras, EXTRA_IDS } from '../../server/modes/conquest/invasion/extras/index.js';
import { formatInvasionAction, parseInvasionAction } from '../../shared/invasion/actions.js';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { createMapState, getMapMeta } from '../../shared/worlddata.js';

let checks = 0;
const eq = (a, b, label) => { assert.deepEqual(a, b, label); checks++; };
const ok = (value, label) => { assert.ok(value, label); checks++; };

for (const raw of ['inv:x:bertha:fire:512:30:160', 'inv:x:encore:vote:yes', 'inv:x:relics:use']) eq(formatInvasionAction(parseInvasionAction(raw)), raw, raw);
for (const raw of ['inv:x:bertha', 'inv:x:Bertha:fire', 'inv:x:a:b:1:2:3:4:5:6', 'inv:x:a:b:', 'inv:x:a:b:x y']) eq(parseInvasionAction(raw), null, raw);

const engine = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta: getMapMeta('longwatch'), world: createMapState('longwatch'), broadcast() {} });
const policy = engine.mode.policy, step = ticks => { while (ticks-- > 0) engine.step(TICK_MS); };
engine.addClient('h1', 'h1');
ok(policy.extras && EXTRA_IDS.every(id => policy.extras.module(id)), 'every extra is created');
step(120);
eq(policy.extras.lastError, null, 'no hook throws in the first two seconds');
const player = engine.entities.get('h1');
eq(policy.invasionAction(player, { type: 'x', id: 'nobody', verb: 'go', args: [] }).ok, false, 'an unknown extra is refused');

const frame = createExtras(policy), first = frame.module(EXTRA_IDS[0]), last = frame.module(EXTRA_IDS.at(-1));
for (const id of EXTRA_IDS) for (const key of Object.keys(frame.module(id))) if (key !== 'api') delete frame.module(id)[key];
Object.assign(first, { onUnitDamage: (u, info, value) => value * 2, snapshot: () => ({ a: 1 }), tick() { throw new Error('expected by the test'); } });
Object.assign(last, { onUnitDamage: (u, info, value) => value + 1, onVictory: () => true });
eq(frame.fold('onUnitDamage', 10, {}, {}), 21, 'damage passes through every extra');
eq(frame.any('onVictory', 12), true, 'one extra can keep the match going');
const mute = console.error; console.error = () => {};
frame.call('tick', 0.016);
console.error = mute;
eq(frame.lastError.message, 'expected by the test', 'a hook that throws is contained');
eq(frame.snapshot(), { x: { [EXTRA_IDS[0]]: { a: 1 } } }, 'only extras with state ride the snapshot');
console.log(`invasion extras frame: ${checks} checks passed`);
process.exit(0);
