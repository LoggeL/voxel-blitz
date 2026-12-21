// Masonry as a weapon, for both sides, on a synthetic map: a tower falls toward the side that was shot out and
// crushes the Choir there with credit, player walls fall on whoever is under them, heavies drive through houses,
// the flow field uses that, rubble slows light units and explosives clear it, mazes are broken open.
//   node tools/invasion/masonry-test.mjs
import assert from 'node:assert/strict';
import { createMapState, getMapMeta } from '../../shared/world/templates.js';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { FlowField } from '../../server/modes/conquest/invasion/units/nav.js';
import { createStateApi } from '../../shared/world/state.js';
import { AIR, BRICK, COBBLE_WALL, CONCRETE, GRASS } from '../../shared/world/blocks.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const SX = 300, SY = 48, SZ = 160, GROUND = 9;
const dims = { sx: SX, sy: SY, sz: SZ };
const idx = (x, y, z) => (y * SZ + z) * SX + x;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });

function fixture(paint = () => {}) {
  const pristine = new Uint8Array(SX * SY * SZ);
  const box = (x0, y0, z0, x1, y1, z1, id) => { for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) pristine[idx(x, y, z)] = id; };
  box(0, 0, 0, SX - 1, GROUND - 1, SZ - 1, GRASS);
  paint(box);
  const lines = [{ n: 1, name: 'LINE 1', flag: 'E', post: { ...spot(20, 80), radius: 12 }, buildZone: { x0: 10, z0: 2, x1: 240, z1: 158 },
    spawns: [{ side: 'center', x: 280, z: 72, w: 14, d: 16 }], deploy: [{ ...spot(8, 80), yaw: 0 }], airEntry: [{ x: 290, y: 30, z: 80 }], vehiclePads: [] }];
  const mapMeta = { id: 'longwatch', dimensions: dims, spawns: { conquest: { alpha: [{ ...spot(8, 80), yaw: 0 }], bravo: [{ ...spot(290, 80), yaw: 0 }] } },
    invasion: { lines, forge: null },
    conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
      flags: [{ id: 'E', name: 'Flag E', ...spot(20, 80), radius: 12, home: 'alpha', spawns: [{ ...spot(8, 80), yaw: 0 }] }] } };
  const world = createStateApi(pristine.slice(), new Int16Array(SX * SZ).fill(GROUND - 1), [spot(8, 80)], 'longwatch', mapMeta, dims, pristine);
  const events = [];
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: s => { events.push(...s.events); } });
  const policy = game.mode.policy, units = policy.units;
  policy.debugEnabled = true;
  policy.waves.step = () => null;
  policy.lines.step = () => {};
  policy.allies.tick = () => {};
  const f = { game, policy, units, world, events, S: policy.structures,
    run: ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); },
    soldier(id, x, z) {
      if (!game.entities.get(id)) game.addClient(id, id);
      const p = game.entities.get(id);
      Object.assign(p, { ...spot(x, z), vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
      return p;
    },
    unit(type, x, z, still = true) {
      const u = units.spawn(type, x + 0.5, GROUND, z + 0.5, { force: true });
      assert.ok(u, type);
      if (still) u.behavior = {};
      return u;
    },
    /** A HAVOC rocket of `owner`, flying from `from` to `to` ([x, y, z]). */
    rocket(owner, from, to) {
      const d = to.map((v, i) => v - from[i]), l = Math.hypot(...d);
      game.projectiles.launchRocket(owner, game.contexts.projectiles, { x: d[0] / l, y: d[1] / l, z: d[2] / l }, { origin: from });
    },
    fx: kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind),
    solid: (x, y, z) => world.getBlock(x, y, z) !== AIR };
  f.run(200);
  return f;
}

// --- a tower goes over toward the side that was cut -------------------------------------------
const tower = box => {
  box(148, GROUND, 78, 152, GROUND + 17, 82, COBBLE_WALL);
  box(149, GROUND, 79, 151, GROUND + 16, 81, AIR);
};
for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
  const f = fixture(tower);
  const me = f.soldier('h1', 100, 20), mate = f.soldier('h2', 150 + dx * 9, 80 + dz * 9);
  // One rocket at the feet of that side.
  f.rocket(me, [150.5 + dx * 30, GROUND + 5, 80.5 + dz * 30], [150.5 + dx * 2.4, GROUND + 1.2, 80.5 + dz * 2.4]);
  f.run(900);
  const under = [6, 9, 12, 15].map(k => f.unit('acolyte', 150 + dx * k, 80 + dz * k));
  const heavy = f.unit('sexton', 150 + dx * 11, 80 + dz * 11), away = [6, 10, 14].map(k => f.unit('acolyte', 150 - dx * k, 80 - dz * k));
  let staggered = false;
  for (let t = 0; t < 7000; t += TICK_MS) { f.game.step(TICK_MS); staggered ||= heavy.state === 5; }
  const dead = under.filter(u => !u.alive).length;
  ok(!f.solid(148, GROUND + 16, 78) && !f.solid(152, GROUND + 16, 82), `the tower came down (${dx}, ${dz})`);
  ok(dead >= 3, `it crushes the acolytes on the side that was cut (${dead} of 4, ${dx}, ${dz})`);
  ok(away.every(u => u.alive), 'and leaves the other side alone');
  ok(heavy.hp < heavy.maxHp * 0.7 && staggered, `a SEXTON under it is battered and staggered (${Math.round(heavy.hp)} of ${heavy.maxHp})`);
  ok(me.kills >= dead, 'the soldier who cut it gets the kills');
  ok(mate.state === 'alive' && mate.hp === 100, 'a team-mate in the way is spared');
}

// --- shellfire of the Choir fells it too, and that hurts soldiers, within bounds ---------------
{
  const f = fixture(tower), gun = f.unit('abbot', 260, 20), mate = f.soldier('h2', 141, 80);
  for (let i = 0; i < 6 && !f.fx('topple').length; i++) {
    f.units.api.explode(147, GROUND + 1.2, 80.5 + (i % 3 - 1) * 1.6, { radius: 6, damage: 0.01, terrain: 2.2, style: 'shell', owner: gun });
    f.run(1500);
  }
  f.run(5000);
  const row = f.fx('topple')[0];
  ok(row && row[4] === -1, 'ABBOT shells open the foot of a tower and it falls toward them');
  ok(mate.state === 'alive' && mate.hp < 100 && mate.hp >= 40, `a soldier under it is hurt, not deleted (${mate.hp})`);
}

// --- mortar shells bring roofs down ------------------------------------------------------------
const house = box => {
  box(140, GROUND, 74, 153, GROUND + 6, 86, BRICK);
  box(141, GROUND, 75, 152, GROUND + 5, 85, AIR);
};
{
  const f = fixture(house), organist = f.unit('organist', 260, 20);
  const roof = () => { let n = 0; for (let x = 143; x < 151; x++) for (let z = 77; z < 84; z++) if (f.solid(x, GROUND + 6, z)) n++; return n; };
  const before = roof();
  f.units.api.explode(147, GROUND + 7.2, 80.5, { radius: 6, damage: 0.01, terrain: 2, style: 'mortar', owner: organist });
  f.run(2500);
  ok(before - roof() >= 20 && f.policy.destruction.stats.roofs === 1, `a mortar shell brings the roof in (${before - roof()} of ${before} blocks)`);
}

// --- heavies drive through a house that bars the way, nobody tunnels through a rampart -----------
const barred = box => {
  for (const x of [140, 153]) box(x, GROUND, 0, x, GROUND + 5, SZ - 1, BRICK);
  box(200, GROUND, 0, 212, GROUND + 5, SZ - 1, CONCRETE);
};
{
  const f = fixture(barred), nav = f.units.nav;
  const field = (cls, x) => {
    const g = new FlowField(nav.deps, cls, nav.region ?? { x0: 0, z0: 0, x1: SX, z1: SZ }, f.policy.lines.objective());
    while (!g.step(4000)) { /* expand */ }
    return g.cost[g.index(x, 80)] < 1e9;
  };
  ok(field('heavy', 180) && !field('infantry', 180), 'thin walls bar infantry, not a heavy hull');
  ok(!field('heavy', 230), 'a rampart bars everybody');
  nav.configure({ x0: 0, z0: 0, x1: SX, z1: SZ }, f.policy.lines.objective());
  const u = f.unit('sexton', 160, 80, false);
  for (let t = 0; t < 40000 && u.x > 134; t += 500) f.run(500);
  ok(u.x <= 134, `a SEXTON breaks through both walls (x ${u.x.toFixed(1)})`);
  ok(f.fx('ram').length > 0, 'and it shows');
  f.run(6000);
  ok(field('infantry', 180), 'infantry uses the holes it left');
}

// --- a player wall falls over, away from what broke it -------------------------------------------
const wallAt = (f, x, z, by = null) => { const r = f.S.place('wall', { x, y: GROUND, z }, 0, by, { free: true, instant: true }); assert.ok(r.ok, r.reason); return r.structure; };
{
  const f = fixture(), me = f.soldier('h1', 90, 80), wall = wallAt(f, 100, 80, 'h1');
  const under = f.unit('acolyte', 102, 80), clear = f.unit('acolyte', 107, 80);
  wall.hp = 5;
  f.rocket(me, [92, GROUND + 1.4, 80.5], [99.8, GROUND + 1.2, 80.5]);
  f.run(1200);
  ok(!f.S.get(wall.id) && f.fx('wallfall')[0]?.[5] === 1, 'blown from inside it falls outward');
  ok(!under.alive && me.kills >= 1, 'onto the attacker under it, with credit');
  ok(clear.alive, 'and no further than it is high');
}
{
  const f = fixture(), mate = f.soldier('h1', 98, 80), wall = wallAt(f, 100, 80, 'h1'), ram = f.unit('sexton', 103, 80), foot = f.unit('acolyte', 101, 81);
  f.S.damage(wall.id, wall.hp, ram);
  f.run(100);
  ok(f.fx('wallfall')[0][5] === -1, 'broken from outside it falls inward');
  ok(mate.state === 'alive' && mate.hp >= 85 && mate.concussedUntil > f.game.now, 'the soldier behind it is dazed');
  ok(foot.hp < foot.maxHp, 'the coping comes down on the attackers at its foot');
}

// --- rubble: slows light units, explosives clear it ------------------------------------------------
{
  const f = fixture(), me = f.soldier('h1', 80, 40);
  const walk = z => { const u = f.unit('acolyte', 110, z), x0 = u.x; u.behavior = { update(b, api, dt) { api.moveToward(b, dt, 60.5, z + 0.5); } }; f.run(1800); f.units.kill(u, { silent: true }); return x0 - u.x; };
  const free = walk(120);
  for (let x = 98; x <= 109; x++) for (let z = 78; z <= 83; z++) { f.world.setBlock(x, GROUND, z, BRICK); f.game.pushBlockDelta(x, GROUND, z, BRICK); f.policy.destruction.debris.note(x, GROUND, z); }
  const slow = walk(80);
  ok(slow > 1 && slow < free * 0.8, `rubble slows an acolyte (${slow.toFixed(1)} m instead of ${free.toFixed(1)} m)`);
  const count = () => { let n = 0; for (let x = 98; x <= 109; x++) for (let z = 78; z <= 83; z++) if (f.solid(x, GROUND, z)) n++; return n; };
  const before = count();
  f.rocket(me, [104, GROUND + 12, 80.5], [104, GROUND + 1, 80.5]);
  f.run(800);
  ok(count() <= before - 20, `a rocket throws it clear (${before} -> ${count()})`);
}

// --- a maze is broken open, not walked ---------------------------------------------------------------
{
  const f = fixture();
  for (let z = 2; z + 2 < 150; z += 4) assert.ok(f.S.place('steelwall', { x: 120, y: GROUND, z: z }, 0, null, { free: true, instant: true }).ok);
  for (let z = 10; z + 2 < SZ; z += 4) assert.ok(f.S.place('steelwall', { x: 110, y: GROUND, z: z }, 0, null, { free: true, instant: true }).ok);
  const g = new FlowField(f.units.nav.deps, 'infantry', { x0: 0, z0: 0, x1: SX, z1: SZ }, f.policy.lines.objective());
  while (!g.step(4000)) { /* expand */ }
  const walked = z => { let x = 140.5, at = z, n = 0, crossed = false; for (; n < 400 && x > 100; n++) { const p = g.next(x, GROUND, at); if (!p || p.arrived) break; if (x > 120.5 && p.x <= 121 && f.S.blockingAt(120.5, p.z)) crossed = true; x = p.x; at = p.z; } return crossed; };
  ok(walked(20.5), 'infantry far from the gap goes through the steel');
  ok(!walked(152.5), 'infantry next to the gap uses it');
}

// --- the real map: the Dornfeld silo is felled toward the cut, a PLOWSHARE opens the farmhouse --------------
{
  const world = createMapState('longwatch');
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta: getMapMeta('longwatch'), world, broadcast: () => {} });
  const policy = game.mode.policy, ground = (x, z) => policy.units.api.groundY(x + 0.5, z + 0.5);
  for (const system of [policy.allies, policy.outposts, policy.wardamage]) system.tick = () => {};
  policy.waves.step = () => null;
  policy.lines.step = () => {};
  const run = ms => { for (let t = 0; t < ms; t += TICK_MS) game.step(TICK_MS); };
  game.addClient('h', 'h');
  const me = game.entities.get('h');
  Object.assign(me, { x: 700, y: ground(700, 160), z: 160, state: 'alive', hp: 100 });
  run(200);
  game.projectiles.launchRocket(me, game.contexts.projectiles, { x: -1, y: 0, z: 0 }, { origin: [796.5, ground(796, 240) + 1.6, 240.5] });
  run(500);
  const crowd = [798, 804, 810].map(x => policy.units.spawn('acolyte', x, ground(x, 240), 240.5, { force: true }));
  run(2500);
  ok(crowd.every(u => !u.alive), 'one rocket at its foot lays the 31 m silo onto the squad in front of it');
  const count = () => { let n = 0; for (let x = 745; x <= 761; x++) for (let z = 255; z <= 276; z++) for (let y = 38; y <= 56; y++) if (world.getBlock(x, y, z)) n++; return n; };
  const before = count(), ram = policy.units.spawn('plowshare', 752.5, ground(752, 284), 284.5, { force: true });
  run(12000);
  ok(ram.alive && ram.z < 255, `a PLOWSHARE drives through the farmhouse (z ${ram.z.toFixed(0)})`);
  ok(count() < before - 100, `and takes the wall above its hole along (${before} -> ${count()} blocks)`);
}

console.log(`invasion masonry: ${checks} checks passed`);
process.exit(0);
