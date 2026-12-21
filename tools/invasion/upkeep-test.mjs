// Upkeep of the defences on the real Longwatch map: repairs in an assault take time, stop under fire and need
// somebody near; what fell is remembered and one order puts it back; nothing is built at the Choir's entries;
// masonry wears in finer steps than its stages.
//   node tools/invasion/upkeep-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { createMapState, getMapMeta } from '../../shared/world/templates.js';
import { BUILD_CATALOG, checkPlacement } from '../../shared/invasion/build.js';
import { formatInvasionAction, parseInvasionAction } from '../../shared/invasion/actions.js';
import { MEND_REACH, extendDrag, planDrag, planRow, startDrag } from '../../public/js/invasion/build/placement.js';
import { UPKEEP } from '../../server/modes/conquest/invasion/structures/upkeep.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (a, b, message) => { assert.deepEqual(a, b, message); checks++; };

const mapMeta = getMapMeta('longwatch'), world = createMapState('longwatch');
let last = null;
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: s => { const r = s.match?.conquest?.invasion?.rebuild; if (r) last = r; } });
const policy = game.mode.policy, S = policy.structures;
for (const system of [policy.wardamage, policy.allies, policy.outposts, policy.pickups]) system.tick = () => {};
policy.waves.step = () => null;
policy.lines.step = () => {};
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const ground = (x, z) => policy.units.api.groundY(x + 0.5, z + 0.5);
game.addClient('h1', 'h1');
const me = game.entities.get('h1');
const stand = (x, z) => Object.assign(me, { x: x + 0.5, y: ground(x, z), z: z + 0.5, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtectedUntil: 0 });
const act = text => policy.invasionAction(me, parseInvasionAction(text));
const put = (kind, x, z) => { const r = S.place(kind, { x, y: ground(x, z), z }, 0, 'h1', { instant: true }); assert.ok(r.ok, `${kind} at ${x},${z}: ${r.reason}`); return r.structure; };
run(200);
policy.economy.set(20000);
eq(parseInvasionAction(formatInvasionAction({ type: 'rebuild' })), { type: 'rebuild' }, 'the action survives the wire');

// --- repair ----------------------------------------------------------------------------------
stand(786, 100);
const wall = put('wall', 790, 100);
S.damage(wall.id, 1200, null);
ok(act(`inv:repair:${wall.id}`).ok && wall.hp === wall.maxHp, 'between waves a repair is instant');
policy.waves.phase = 'assault';
S.damage(wall.id, 1200, null);
run(UPKEEP.pauseMs + 100);
let supply = policy.economy.supply;
ok(act(`inv:repair:${wall.id}`).ok && wall.hp < wall.maxHp * 0.55, 'in an assault it only starts');
run(1500);
const partly = wall.hp;
ok(partly > 1200 + 250 && partly < 1200 + 700, `and mends over time (${Math.round(partly)})`);
eq(S.snapshot().find(r => r[0] === wall.id)[12], 1, 'the row says so');
S.damage(wall.id, 50, null);
run(900);
ok(wall.hp <= partly + 60, 'a hit stops the work');
eq(S.snapshot().find(r => r[0] === wall.id)[12], 2, 'and the row says why');
run(7000);
eq(wall.hp, wall.maxHp, 'it goes on once the fire stops');
ok(Math.abs(supply - policy.economy.supply - 0.5 * 0.5 * BUILD_CATALOG.wall.cost) <= 4, `paid as it went (${supply - policy.economy.supply})`);
S.damage(wall.id, 1200, null);
run(UPKEEP.pauseMs + 100);
act(`inv:repair:${wall.id}`);
stand(770, 130);
run(2000);
ok(wall.hp < 1300, 'walking off ends it');

// --- wear -------------------------------------------------------------------------------------
{
  const s = put('wall', 790, 112), looks = new Set(), ids = () => s.cells.map(c => world.getBlock(...c)).join();
  looks.add(ids());
  while (s.hp > s.maxHp * 0.1) { S.damage(s.id, s.maxHp * 0.06, null, { x: s.x + 3, z: s.z - 2 }); looks.add(ids()); }
  ok(looks.size >= 6, `a wall shows its damage in ${looks.size} steps`);
  ok(world.getBlock(s.x, s.y + 1, s.z - 2) === 0 || world.getBlock(s.x, s.y + 1, s.z - 1) === 0, 'and opens where it was hit');
  S.remove(s.id);
}

// --- rebuild all --------------------------------------------------------------------------------
policy.waves.phase = 'build';
stand(780, 104);
const row = [0, 1, 2].map(i => put('wall', 800, 92 + i * 4)), gun = put('mgturret', 796, 96), sold = put('wall', 800, 108);
policy.waves.phase = 'assault';
for (const s of [...row, gun]) S.damage(s.id, s.hp + 1, null);
S.damage(sold.id, 10, null);
ok(!act('inv:rebuild').ok, 'not while the Choir attacks');
policy.waves.phase = 'build';
run(1500);
const price = 3 * BUILD_CATALOG.wall.cost + BUILD_CATALOG.mgturret.cost;
eq(last.rows.length, 4, 'four plans are on the wire');
ok(last.cost >= price && last.cost <= price + 130, `with their price (${last.cost})`);
supply = policy.economy.supply;
const quote = last.cost;
stand(700, 160);
ok(act('inv:rebuild').ok, 'one order, from anywhere');
run(1500);
eq(S.list().filter(s => s.x === 800 && s.kind === 'wall').length, 4, 'the walls stand again');
eq(S.countOn('mgturret', 1), 1, 'and the gun');
ok(S.list().every(s => s.hp === s.maxHp), 'and everything is whole');
eq(supply - policy.economy.supply, quote, 'at exactly the price shown');
run(1200);
eq([last.cost, last.rows.length], [0, 0], 'nothing is left to do');
eq(act('inv:rebuild').reason, 'whole');
S.damage(S.list().find(s => s.kind === 'mgturret').id, 5000, null);
policy.economy.set(10);
eq(act('inv:rebuild').reason, 'supply', 'no supply, no order');
policy.structures.upkeep.onLineLost();
run(1200);
eq(last.rows.length, 0, 'plans go with their line');

// --- entries --------------------------------------------------------------------------------------
{
  const free = { solid: (x, y) => y < 10, block: (x, y) => (y < 10 ? 3 : 0), zones: [{ x0: 0, z0: 0, x1: 500, z1: 500 }], entries: [{ x: 200, z: 100, w: 12, d: 20 }] };
  const why = (kind, x) => checkPlacement(kind, { x, y: 10, z: 110 }, 0, free).reason;
  eq([why('sandbags', 180), why('wall', 170), why('mgturret', 170), why('railgun', 150)], ['entry', null, 'entry', null], 'nothing is built at the entries, guns keep further off');
}
// --- dragging a row on the client ---------------------------------------------------------------------
{
  eq(MEND_REACH, UPKEEP.reach, 'the card knows how close one has to stay');
  const env = { block: (x, y) => (y < 10 ? 3 : 0), solid: (x, y) => y < 10, zones: [{ x0: 0, z0: 0, x1: 500, z1: 500 }], occupied: () => false, entries: [] };
  const anchor = { x: 100, y: 10, z: 100 }, rest = { supply: 9999, env, player: { x: 95, y: 10, z: 100 } };
  const first = planRow({ kind: 'wall', anchor, facing: 0, count: 1, ...rest });
  const drag = startDrag(first, anchor);
  eq(planDrag(drag, { x: 103, y: 10, z: 101 }, rest).segs.length, 0, 'nothing to add under the first one');
  const out = [];
  // The view swings wide off the row and turns past the diagonal; the row does not care.
  for (const aim of [{ x: 104, z: 106 }, { x: 112, z: 113 }, { x: 118, z: 109 }, { x: 97, z: 91 }]) {
    const plan = planDrag(drag, { y: 10, ...aim }, rest);
    out.push(...plan.segs.map(s => s.cell));
    extendDrag(drag, plan);
  }
  eq(out.map(c => c.x), [100, 100, 100, 100, 100], 'a dragged row stays on its line');
  eq(out.map(c => c.z).sort((a, b) => a - b), [92, 96, 104, 108, 112], 'without holes or doubles');
}
console.log(`invasion upkeep: ${checks} checks passed`);
process.exit(0);
