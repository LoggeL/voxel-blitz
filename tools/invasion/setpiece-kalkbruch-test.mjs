#!/usr/bin/env node
// Set piece of line 2 on the real Longwatch map: losing Kalkbruch warns for 3 s, then the rockslide
// crushes the Choir on the post and in the south narrows, hurts no soldier, stays under its voxel
// cap, and leaves every spawn a way to the post while the south lane has to detour. Seconds.
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { createMapState, getMapMeta } from '../../shared/world/templates.js';
import { FlowField } from '../../server/modes/conquest/invasion/units/nav.js';
import { longwatchTopY } from '../../shared/world/longwatch/terrain.js';
import { KALKBRUCH as R, planEdits } from '../../server/modes/conquest/invasion/setpieces/kalkbruch.js';

const world = createMapState('longwatch'), mapMeta = getMapMeta('longwatch');
const events = [], edits = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
  broadcast: snap => { events.push(...snap.events); } });
const policy = game.mode.policy, units = policy.units;
// Nothing but the set piece acts: no waves, no capture, no unit fire, no war damage, no field works, no shells.
for (const system of [policy.wardamage, policy.fieldworks, policy.barrage, policy.allies, policy.outposts, policy.pickups]) system.tick = () => {};
policy.waves.step = () => null;
policy.lines.step = () => {};
units.step = () => {};
const push = game.pushBlockDelta.bind(game);
game.pushBlockDelta = (x, y, z, id) => { edits.push([x, y, z, id]); push(x, y, z, id); };
// Writes of the slide itself; what the engine's collapse does with them afterwards is its own business.
const mine = new Set(planEdits(createMapState('longwatch')).map(c => c.join()));
let perTick = 0, written = 0;
const step = () => {
  const before = edits.length;
  game.step(TICK_MS);
  let n = 0;
  for (let i = before; i < edits.length; i++) if (mine.has(edits[i].join())) n++;
  perTick = Math.max(perTick, n);
  written += n;
};
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) step(); };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const banners = key => fx('banner').filter(row => row[1] === key);

// Pit floor, also under the conveyor gallery.
const groundY = (x, z) => longwatchTopY(Math.floor(x), Math.floor(z)) + 1.02;
const soldier = (id, x, z) => {
  game.addClient(id, id);
  const p = game.entities.get(id);
  Object.assign(p, { x, y: groundY(x, z), z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
  return p;
};
const spawn = (type, x, z) => {
  const u = units.spawn(type, x, groundY(x, z), z, { force: true });
  assert.ok(u, `${type} spawns at ${x}, ${z}`);
  return u;
};

run(200);
const onPost = soldier('h1', 641.5, 156.5), inNarrows = soldier('h2', 686.5, 214.5), west = soldier('h3', 500.5, 160.5);
const acolyte = spawn('acolyte', 650.5, 163.5), sexton = spawn('sexton', 640.5, 172.5);
const underDam = spawn('sexton', 686.5, 205.5), warden = spawn('warden', 675.5, 184.5);
const north = spawn('acolyte', 660.5, 72.5), moth = spawn('moth', 650.5, 160.5);
assert.ok(policy.lines.setFront(2));
events.length = 0; edits.length = 0;
assert.ok(policy.lines.forceLoss(), 'line 2 falls');

run(300);
assert.equal(banners('setpiece:2').length, 1, 'the charges are announced');
assert.match(banners('setpiece:2')[0][3], /ROCKSLIDE IN 3/);
assert.equal(fx('telegraph').filter(row => row[6] === 'stomp' && row[5] === R.fuseS * 1000).length, R.rings.length, 'the slide is telegraphed');
run(2300);
assert.ok([acolyte, sexton, underDam, warden].every(u => u.alive && u.hp === u.maxHp), 'nobody is hurt before the fuse is out');
assert.equal(edits.length, 0, 'no rock moves before the fuse is out');

run(900);
assert.ok(!acolyte.alive, 'light units on the post are crushed');
assert.ok(!warden.alive, 'units at the foot of the face are crushed');
assert.ok(!underDam.alive, 'even a heavy unit under the dam is crushed');
assert.ok(sexton.alive && sexton.hp < sexton.maxHp, 'a heavy unit in the run-out survives hurt');
assert.ok(north.alive && north.hp === north.maxHp, 'the north lane is untouched');
assert.ok(moth.alive && moth.hp === moth.maxHp, 'flyers are untouched');
assert.equal(banners('setpiece:2:slide').length, 1, 'the result is announced');
for (let t = 0; t < 15000 && policy.setpieces.busy; t += TICK_MS) step();
assert.equal(policy.setpieces.busy, 0, 'the slide finishes');
assert.ok(written > 500 && written <= R.maxEdits, `voxel edits are capped (${written})`);
if (process.env.VERBOSE) console.log('other edits', edits.filter(e => !mine.has(e.join())));
assert.ok(perTick <= R.editsPerTick, `voxel edits per tick are capped (${perTick})`);
for (const p of [onPost, inNarrows, west]) assert.equal(p.hp, 100, `${p.id} is unhurt`);
assert.ok(edits.every(([x, , z]) => (inNarrows.x - x - 0.5) ** 2 + (inNarrows.z - z - 0.5) ** 2 >= R.soldierGap ** 2), 'no rock next to a soldier');

// Routes on a fresh map with the whole slide applied (no body in the way).
const fresh = createMapState('longwatch'), plan = planEdits(fresh);
assert.ok(plan.length <= R.maxEdits, `the whole plan fits under the cap (${plan.length})`);
const field = (cls, goal, region) => {
  const f = new FlowField({ solid: (x, y, z) => fresh.isSolid ? fresh.isSolid(x, y, z) : fresh.getBlock(x, y, z) !== 0,
    blockAt: (x, y, z) => fresh.getBlock(x, y, z), structures: () => null }, cls, region, goal);
  while (!f.step(50000));
  return (x, z) => { const id = f.index(x, z); return id < 0 ? Infinity : f.cost[id]; };
};
const line = n => mapMeta.invasion.lines.find(l => l.n === n);
const quarry = { x0: 560, z0: 0, x1: 830, z1: 320 }, classes = ['infantry', 'heavy'];
const before = Object.fromEntries(classes.map(cls => [cls, field(cls, line(2).post, quarry)]));
for (const [x, y, z, id] of plan) fresh.setBlock(x, y, z, id);
const report = [];
for (const cls of classes) {
  const after = field(cls, line(2).post, quarry);
  for (const rect of line(2).spawns) {
    const x = rect.x + rect.w / 2, z = rect.z + rect.d / 2;
    assert.ok(after(x, z) < 1e8, `${cls}: the ${rect.side} spawn still reaches the post`);
    report.push(`${cls} ${rect.side} ${Math.round(before[cls](x, z) / 5)}m -> ${Math.round(after(x, z) / 5)}m`);
  }
  const b = before[cls](702, 218), a = after(702, 218);
  assert.ok(a < 1e8 && a > b * 1.6, `${cls}: the south narrows are shut, the lane detours (${Math.round(b / 5)}m -> ${Math.round(a / 5)}m)`);
  report.push(`${cls} narrows mouth ${Math.round(b / 5)}m -> ${Math.round(a / 5)}m`);
  assert.ok(field(cls, line(3).post, { x0: 410, z0: 0, x1: 700, z1: 320 })(646, 160) < 1e8, `${cls}: the horde can still march on line 3`);
}
console.log(report.join('\n'));
console.log(`setpiece-kalkbruch ok: ${plan.length} planned edits, ${written} written live, peak ${perTick}/tick`);
process.exit(0);
