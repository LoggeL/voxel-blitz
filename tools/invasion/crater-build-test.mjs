// Building in a cratered line on the real Longwatch map: pieces stand as high as the rim, a row keeps its level across
// the hole, the height can be set by hand, and the shovel brings the ground back without burying anybody.
//   node tools/invasion/crater-build-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { createMapState, getMapMeta } from '../../shared/world/templates.js';
import { HOLLOW, checkPlacement, gapColumns, inHollow } from '../../shared/invasion/build.js';
import { formatInvasionAction, parseInvasionAction } from '../../shared/invasion/actions.js';
import { groundCell, planDrag, planRow, snapAnchor, startDrag } from '../../public/js/invasion/build/placement.js';
import { EARTHWORKS } from '../../server/modes/conquest/invasion/earthworks.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (a, b, message) => { assert.deepEqual(a, b, message); checks++; };

const mapMeta = getMapMeta('longwatch'), world = createMapState('longwatch'), events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: s => events.push(...s.events) });
const policy = game.mode.policy, S = policy.structures;
for (const system of [policy.wardamage, policy.allies, policy.outposts, policy.pickups]) system.tick = () => {};
policy.waves.step = () => null;
policy.lines.step = () => {};
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const ground = (x, z) => policy.units.api.groundY(x + 0.5, z + 0.5);
const air = (x, y, z) => world.getBlock(x, y, z) === 0;
game.addClient('h1', 'h1');
const me = game.entities.get('h1');
const stand = (x, z) => Object.assign(me, { x: x + 0.5, y: ground(x, z), z: z + 0.5, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtectedUntil: 0 });
const act = action => policy.invasionAction(me, parseInvasionAction(formatInvasionAction(action)));
const line = policy.lines.frontLine(), zone = line.def.buildZone;
run(200);
policy.economy.set(20000);

/** A bowl `depth` deep in the ground around (x, z). */
function dig(x, z, r, depth) {
  const top = ground(x, z);
  for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    const d = Math.hypot(dx, dz) / r;
    if (d > 1) continue;
    const bottom = ground(x, z, 0) && top - Math.round(depth * (1 - d * d));
    for (let y = top + 6; y >= bottom; y--) if (world.getBlock(x + dx, y, z + dz)) game.world.setBlock(x + dx, y, z + dz, 0);
  }
  return top;
}

const CX = 790, CZ = 104, rim = dig(CX, CZ, 6, 6);
const env = { block: (x, y, z) => world.getBlock(x, y, z), solid: (x, y, z) => game.solidAt(x, y, z), zones: [zone], occupied: (x, y, z) => !!S.atCell(x, y, z), entries: line.def.spawns };
const check = (kind, x, y, z) => checkPlacement(kind, { x, y, z }, 0, env);
ok(ground(CX, CZ) <= rim - 5, `the hole is ${rim - ground(CX, CZ)} deep`);

// --- foundations ---------------------------------------------------------------------------------
{
  ok(inHollow(CX, rim, CZ, env) && !inHollow(CX, rim + 2, CZ, env), 'the rim is the limit, not above it');
  const wall = check('wall', CX, rim, CZ);
  ok(wall.ok && Math.min(...wall.parts.map(p => p.level)) <= -5, 'a wall stands level with the rim on a deep foundation');
  eq(check('wall', CX, rim + 3, CZ).reason, 'support', 'and no higher');
  ok(check('gate', CX, rim, CZ).ok && check('mgturret', CX, rim, CZ).ok, 'so do a gate and a gun');
  const frame = check('thresher', CX, rim, CZ);
  ok(frame.ok && frame.parts.some(p => p.floor), `the thresher gets a floor under its way in (${frame.reason})`);
  const s = S.place('thresher', { x: CX, y: rim, z: CZ }, 0, 'h1', { instant: true }).structure;
  ok(gapColumns('thresher', s, 0).every(([x, z]) => !air(x, rim - 1, z) && !S.blockingAt(x + 0.5, z + 0.5)), 'which one walks over');
  S.remove(s.id);
  for (const [x, y, z] of s.cells) game.world.setBlock(x, y, z, 0);
  // A ledge is no crater: ground on one side only.
  const ledge = { ...env, block: (x, y) => (x < 100 && y < 20 ? 3 : 0), solid: (x, y) => (x < 100 ? y < 20 : y < 12) };
  ok(!inHollow(102, 20, 50, ledge), 'a cliff does not count');
}

// --- rows, snapping and the height set by hand -----------------------------------------------------------
{
  const rest = { supply: 9999, env, player: { x: CX - 5, y: rim, z: CZ } };
  const anchor = { x: CX, y: ground(CX, CZ - 8), z: CZ - 8 };
  const first = planRow({ kind: 'wall', anchor, facing: 0, count: 1, ...rest });
  ok(first.ok === 1, `a wall on the rim (${first.reason})`);
  const drag = startDrag(first, anchor), row = planDrag(drag, { x: CX, y: 0, z: CZ + 8 }, rest);
  eq(row.ok, 4, 'dragged across the hole');
  const heights = row.segs.map(s => s.cell.y);
  ok(Math.max(...heights) - Math.min(...heights) <= 1 && Math.min(...heights) >= rim - 1, `it keeps its level: ${heights}`);
  const low = { x: CX, y: groundCell(env.solid, CX, rim, CZ - 4), z: CZ - 4 };
  const rows = [['s1', 'wall', 1, CX, anchor.y, CZ - 8, 0]];
  eq(snapAnchor('wall', low, 0, rows, env).y, anchor.y, 'a single piece takes the height of its neighbour');
  const at = height => planRow({ kind: 'wall', anchor: { x: CX, y: ground(CX, CZ), z: CZ }, facing: 0, count: 1, height, ...rest }).segs[0];
  eq([at(null).cell.y, at(rim - 2).cell.y, at(rim).cell.y], [ground(CX, CZ), rim - 2, rim], 'by hand from the floor of the hole up to the rim');
  ok(at(rim + 2).ok && at(rim + 2).cell.y <= rim + 1, 'and not beyond');
  const flat = { x: CX - 16, y: ground(CX - 16, CZ), z: CZ };
  const up = planRow({ kind: 'wall', anchor: flat, facing: 0, count: 1, height: flat.y + 7, ...rest }).segs[0];
  ok(up.ok && up.cell.y - flat.y <= 3, `on open ground a pedestal ends at ${up.cell.y - flat.y}`);
}

// --- the shovel --------------------------------------------------------------------------------------
{
  eq(parseInvasionAction('inv:level:1:2:-3'), null, 'nonsense is refused');
  const u = policy.units.spawn('stilt', CX + 0.5, ground(CX, CZ), CZ + 0.5, { force: true });
  policy.units.kill(u);
  run(5000);
  const rubble = () => {
    let n = 0;
    for (let z = CZ - 4; z <= CZ + 4; z++) for (let x = CX - 4; x <= CX + 4; x++) for (let y = rim; y < rim + 14; y++) if (policy.destruction.isRubble(x, y, z)) n++;
    return n;
  };
  const wreck = rubble();
  stand(CX - 14, CZ);
  const level = () => act({ type: 'level', x: CX, y: rim, z: CZ });
  ok(level().ok, 'an order');
  eq(level().reason, 'digging', 'one at a time');
  run(3000);
  const holes = () => {
    let n = 0;
    for (let z = CZ - 4; z <= CZ + 4; z++) for (let x = CX - 4; x <= CX + 4; x++) {
      if (Math.hypot(x - CX, z - CZ) > EARTHWORKS.radius) continue;
      for (let y = rim - 7; y < rim + 3; y++) if (air(x, y, z) && world.templateBlock(x, y, z) !== 0) n++;
    }
    return n;
  };
  eq(holes(), 0, 'the ground is back');
  ok(rubble() < Math.max(1, wreck * 0.4), `and the wreck off it (${wreck} -> ${rubble()})`);
  eq(act({ type: 'level', x: CX, y: rim, z: CZ }).reason, 'level', 'nothing left to do there');
  ok(events.some(e => e.kind === 'inv_fx' && e.list.some(row => row[0] === 'earth')), 'everybody sees it');
  ok(check('wall', CX, rim, CZ).ok, 'and a wall fits');
  eq(policy.earthworks.order(me, { x: zone.x0 - 3, y: rim, z: CZ }).reason, 'zone', 'outside the zone it is refused');

  // Somebody in the hole gets stairs, not a grave.
  const HX = CX, HZ = CZ + 20 <= zone.z1 - 6 ? CZ + 20 : CZ - 20, top = dig(HX, HZ, 5, 6);
  stand(HX, HZ);
  const feet = me.y;
  run(300);
  ok(act({ type: 'level', x: HX, y: top, z: HZ }).ok);
  run(2500);
  const h = d => { let y = top + 2; while (air(HX + d, y - 1, HZ)) y--; return y; };
  ok(Math.abs(me.y - feet) < 0.6 && h(1) - h(0) <= 1 && h(2) - h(1) <= 1 && h(3) - h(2) <= 1, `one step at a time: ${[0, 1, 2, 3, 4].map(h)}`);
  stand(HX - 14, HZ);
  run(9000);
  act({ type: 'level', x: HX, y: top, z: HZ });
  run(3000);
  eq(h(0), top, 'and it closes behind him');
  // Player walls are nobody's rubble.
  const w = S.place('wall', { x: CX, y: rim, z: CZ }, 0, 'h1', { instant: true }).structure, before = w.cells.map(c => world.getBlock(...c)).join();
  act({ type: 'level', x: CX, y: rim, z: CZ });
  run(1500);
  eq(w.cells.map(c => world.getBlock(...c)).join(), before, 'a wall stays');
}
ok(HOLLOW.fill >= 6);
eq(policy.units.errors, 0, `no behavior threw: ${policy.units.lastError?.stack ?? ''}`);
console.log(`crater building: ${checks} checks passed`);
process.exit(0);
