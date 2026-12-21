// The pacing of an assault: stress, the overlap and lull of pushes, the bounded reserve, drop pod loads.
//   node tools/invasion/pacing-test.mjs
import assert from 'node:assert/strict';
import { PACING_RULES as P, Pacing } from '../../server/modes/conquest/invasion/pacing.js';
import { Director, POD_RULES } from '../../server/modes/conquest/invasion/director.js';
import { INVASION_RULES, waveBudget } from '../../shared/invasion/rules.js';
import { unitDef } from '../../shared/invasion/units/index.js';

const p = new Pacing();
p.startWave(5, 200);
assert.equal(p.stress(0), 0);
p.soldierLost(0, 4);
assert.ok(Math.abs(p.stress(0) - P.perDeath / 2) < 1e-9);
assert.ok(Math.abs(p.stress(P.halfLifeS * 1000) - P.perDeath / 4) < 1e-9, 'losses fade');
assert.equal(p.stress(P.halfLifeS * 1000, 1), 1, 'a full capture bar is the limit');
assert.ok(p.clearShare(0) > p.clearShare(1) && p.lullMs(0) < p.lullMs(1), 'calm: sooner and closer together');
assert.equal(p.draw(0.9), 0, 'no reserves for a team in trouble');
let sum = 0;
for (let i = 0; i < 20; i++) sum += p.draw(0);
assert.ok(Math.abs(sum - 200 * P.reserveShare) < 1e-6, 'the reserve is bounded');
p.startWave(1, 76);
assert.equal(p.draw(0), 0, 'the first wave has none');

// A director on a bare policy: reserves join their push, pods take their load out of it.
let seed = 7;
const calls = [], fx = [];
const line = { n: 1, spawns: [{ side: 'north', x: 900, z: 40, w: 10, d: 10 }, { side: 'center', x: 954, z: 152, w: 12, d: 18 }], post: { x: 800, z: 160, radius: 12 } };
const policy = {
  engine: { entities: new Map(), world: { dimensions: { sx: 1024 } } }, fx, matchSeed: 4, humanCount: () => 1, allyCount: () => 4, humanIds: () => [],
  layout: { bossEntry: { x: 954, z: 153, w: 16, d: 14 } }, lines: { front: 1, frontLine: () => ({ n: 1, state: 'held', capture: 0, def: line }) },
  units: { rand: () => (seed = (seed * 16807) % 2147483647) / 2147483647, mobileCount: 0, list: () => [], units: new Map(), nav: null },
  droppods: { pending: 0, call: o => { calls.push(o); return true; } },
};
const d = new Director(policy);
d.jump(7, 1000);
const planned = d.plan.pushes[0].units.length;
assert.equal(d.pushLeft, planned, 'the first push comes as planned');
assert.equal(d.pods.length, 0, 'and walks');
d.queue.splice(0, d.pushLeft); d.pushLeft = 0;
const own = d.plan.pushes[1].units.length, total = d.total;
d._startPush(1, 2000);
const loads = d.pods.reduce((n, pod) => n + pod.units.length, 0), extra = d.total - total;
assert.ok(extra > 0 && fx.some(row => row[0] === 'reserves' && row[1] === extra), 'an easy push earns reserves');
assert.equal(d.pushLeft + loads, own + extra, 'nobody is lost between queue and pods');
assert.equal(d.pods.length, 2, 'two pods from wave 7 on');
assert.ok(d.pods.every(pod => pod.units.length <= POD_RULES.load && pod.units.every(id => unitDef(id).nav !== 'air' && unitDef(id).cost <= POD_RULES.cost)));
d._stepPods(d.pods[0].at - 1);
assert.equal(calls.length, 0);
d._stepPods(d.pods[0].at);
assert.equal(calls.length, 1);
assert.ok(calls[0].x - line.post.x >= POD_RULES.ahead[0] && calls[0].x - line.post.x <= POD_RULES.ahead[1], 'in front of the post');
// A landing spot that never works out: they walk.
policy.droppods.call = () => false;
const left = d.pushLeft, load = d.pods[0].units.length;
for (let t = d.pods[0].at, i = 0; d.pods.length && i < 20; i++, t += 1000) d._stepPods(t + 5000);
assert.equal(d.pushLeft, left + load);
// Reserves over a whole wave stay inside their share.
const budget = waveBudget(7, 1, 4, INVASION_RULES, 1);
assert.ok(d.pacing.reserve >= budget * (P.reserveShare - P.portion) - 1e-6);
assert.equal(d.backEntry(line).side, 'back');
console.log('ok pacing');
