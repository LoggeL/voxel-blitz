// The four contraptions of Invasion on a flat synthetic map: spring plate, thresher, wrecking arm, junk trebuchet.
//   node tools/invasion/x-contraptions-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { MODE, SPRINGPLATE, THRESHER, TREBUCHET, WRECKARM, ballAt, jibTip, swingStep } from '../../shared/invasion/extras/contraptions.js';
import { BUILD_CATALOG, BUILD_KINDS, checkPlacement } from '../../shared/invasion/build.js';
import { MC_WATER } from '../../shared/world/blocks.js';
import { UNIT_DEFS } from '../../shared/invasion/units/index.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 48, SZ = 120, GROUND = 4;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({ n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 }, spawns: [{ side: 'center', x: x + 100, z: 52, w: 16, d: 14 }],
  deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [] });
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) });
const mapMeta = { id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ }, spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines: [lineRow(1, 'E', 290), lineRow(2, 'D', 180), lineRow(3, 'C', 70)], forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [], flags: [flagRow('C', 70), flagRow('D', 180), flagRow('E', 290)] } };
const cells = new Uint8Array(SX * SY * SZ), index = (x, y, z) => (y * SZ + z) * SX + x;
for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 1;
const world = { dimensions: { sx: SX, sy: SY, sz: SZ },
  getBlock: (x, y, z) => (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 ? 1 : y >= SY ? 0 : cells[index(x, y, z)]),
  setBlock(x, y, z, id) { if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return false; cells[index(x, y, z)] = id; return true; },
  findSpawns: () => [spot(20, 20)] };

const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: snap => events.push(...snap.events) });
const policy = game.mode.policy, units = policy.units, structures = policy.structures, extra = policy.extras.module('contraptions');
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const until = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t < ms; };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === `x_contraptions_${kind}`);
const soldier = (id, x, z) => {
  game.addClient(id, id);
  const p = game.entities.get(id);
  Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
  return p;
};
const dummy = (type, x, z, update = () => {}) => {
  const u = units.spawn(type, x, GROUND, z, { force: true, yaw: Math.PI / 2 });
  u.behavior = { update };
  return u;
};
const place = (kind, x, z, by = null) => {
  const placed = structures.place(kind, { x, y: GROUND, z }, 0, by, { free: true, instant: true });
  ok(placed.ok, `${kind} placed: ${placed.reason}`);
  return placed.structure;
};
const clear = () => {
  for (const u of units.list()) units.kill(u, { silent: true });
  for (const s of structures.list()) structures.remove(s.id);
  for (let x = 280; x < 400; x++) for (let z = 20; z < 100; z++) for (let y = GROUND; y < GROUND + 6; y++) cells[index(x, y, z)] = 0;
  run(TICK_MS * 3);
  events.length = 0;
};
/** Walk west toward the post, as a machine without a mind. */
const walk = speed => (u, api, dt) => { api.moveToward(u, dt, u.x - 10, u.z, { speed }); };

run(100);
policy.waves.phaseEndsAt = 1e12;
const tricks = [];
const get = policy.extras.get;
policy.extras.get = id => (id === 'overkill' ? { trick: (by, what) => tricks.push([by, what]) } : get(id));
const owner = soldier('b1', 40.5, 110.5);
eq(BUILD_KINDS.slice(14, 18), ['springplate', 'thresher', 'wreckarm', 'trebuchet'], 'the kinds are appended');

// --- spring plate -------------------------------------------------------------------
{
  const s = place('springplate', 310, 60, owner), x = s.data.plate.x, z = s.data.plate.z;
  const small = dummy('acolyte', x, z), medium = dummy('warden', x + 0.6, z + 0.8);
  ok(until(() => small.motion?.kind === 'fling' && medium.motion?.kind === 'fling', 600), 'what stands on the plate is thrown');
  eq(s.data.row[0], MODE.winding, 'and the plate winds down again');
  run(600);
  ok(small.y > GROUND + 3 && small.x > x + 4, 'it flies the way the plate faces');
  ok(until(() => !small.motion && !medium.motion, 3000), 'both come down');
  ok(small.x > x + 15 && medium.x > x + 9 && small.x > medium.x, `the light one further (${(small.x - x).toFixed(1)}, ${(medium.x - x).toFixed(1)} m)`);
  ok(small.y === GROUND && small.hp < small.maxHp && medium.hp < medium.maxHp, 'on the ground, and it hurt');
  const again = dummy('acolyte', x, z);
  run(300);
  ok(!again.motion, 'nothing while it is wound down');
  ok(until(() => again.motion, SPRINGPLATE.windMs), 'then it throws again');
  clear();
  // A wall in the way: slammed, in front of it. A roof overhead: never inside it.
  place('springplate', 310, 60);
  for (let wz = 50; wz < 72; wz++) for (let y = GROUND; y < GROUND + 14; y++) cells[index(320, y, wz)] = 1;
  const flat = dummy('acolyte', 310.5 + 1, 60.5);
  ok(until(() => fx('fall').length, 3000), 'it hits the wall');
  run(100);
  ok(fx('fall')[0][2] === GROUND && fx('fall')[0][4] === 1 && fx('fall')[0][1] < 320, `and drops at its foot (${fx('fall')[0].join(' ')})`);
  ok(flat.hp <= flat.maxHp - 100 || !flat.alive, 'which costs more');
  for (let wz = 50; wz < 72; wz++) for (let y = GROUND; y < GROUND + 14; y++) cells[index(320, y, wz)] = 0;
  clear();
  // A river: they do not swim.
  place('springplate', 310, 60, owner);
  for (let wx = 324; wx < 340; wx++) for (let wz = 40; wz < 80; wz++) for (let y = 1; y < GROUND; y++) cells[index(wx, y, wz)] = MC_WATER;
  const wet = dummy('warden', 311.5, 60.5), wetter = dummy('acolyte', 311, 61);
  wet.def = { ...wet.def, armor: 'light' };
  until(() => fx('fall').length === 2, 4000);
  run(100);
  ok(!wetter.alive && fx('fall').some(row => row[4] === 2), 'what lands in the river is gone');
  ok(tricks.some(([by, what]) => by === 'b1' && what === 'homerun'), 'and it is a trick for the builder');
  for (let wx = 324; wx < 340; wx++) for (let wz = 40; wz < 80; wz++) for (let y = 1; y < GROUND; y++) cells[index(wx, y, wz)] = 1;
  clear();
  const jam = place('springplate', 310, 60), hull = dummy('sexton', 311.5, 60.5), rider = dummy('acolyte', 311, 61.6);
  run(1000);
  ok(!hull.motion && !rider.motion && jam.data.row[0] === MODE.jammed && jam.hp < jam.maxHp, 'a heavy one jams it and hurts it');
  clear();
  place('springplate', 310, 60);
  const jumper = soldier('j1', 311.5, 60.5);
  run(300);
  ok(Math.abs(jumper.x - 311.5) < 0.2, 'a soldier who stands on it stays');
  jumper.vy = 8; jumper.y += 0.1; jumper.grounded = false;
  run(500);
  ok(jumper.x > 316 && jumper.y > GROUND + 4, `one who jumps clears a wall (${jumper.x.toFixed(1)}, ${jumper.y.toFixed(1)})`);
  run(1500);
  ok(jumper.hp === 100, 'without breaking a leg');
  jumper.state = 'dead'; jumper.respawnAt = Infinity;
  clear();
}

// --- thresher -----------------------------------------------------------------------
{
  const s = place('thresher', 310, 60, owner), t = s.data.gun;
  eq(s.cells.length, 12, 'two posts');
  ok(!structures.blockingAt(t.x, t.z) && structures.blockingAt(s.x, 57), 'the gap is open, the posts are not');
  const crowd = [0, 1, 2, 3].map(i => dummy('acolyte', t.x + 5 + i * 1.6, t.z + (i % 2) * 1.6 - 0.8, walk(3)));
  const chewed = dummy('warden', t.x + 5, t.z - 1.2, walk(3));
  ok(until(() => crowd.every(u => !u.alive), 7000), 'the drum eats what walks in');
  ok(until(() => !chewed.alive || chewed.hp < chewed.maxHp * 0.5, 4000) && chewed.x > t.x, 'and holds a medium one in front of it');
  ok(fx('eat').length > 0 && events.some(e => e.kind === 'kill' && e.killer === 'b1' && e.w === 'thresher'), 'told, and credited');
  clear();
  const c = place('thresher', 310, 60), big = dummy('sexton', c.data.gun.x + 4, c.data.gun.z, walk(2));
  ok(until(() => c.data.row[0] === MODE.choked, 5000), 'a big one chokes it');
  ok(big.alive && big.hp < big.maxHp && c.hp < c.maxHp, 'at a price for both');
  const follower = dummy('acolyte', c.data.gun.x + 3, c.data.gun.z + 1, walk(4));
  run(3000);
  ok(follower.alive && follower.x < c.data.gun.x - 2, 'and lets the rest through');
  ok(until(() => c.data.row[0] === MODE.ready, THRESHER.chokedMs + THRESHER.clearingMs), 'until it has cleared itself');
  clear();
  const b = place('thresher', 310, 60), guard = soldier('g1', b.data.gun.x, b.data.gun.z), lucky = dummy('acolyte', b.data.gun.x + 1, b.data.gun.z + 1);
  run(800);
  ok(guard.hp === 100 && lucky.alive && b.data.row[0] === MODE.barred, 'a soldier in the gap stops the drum');
  guard.state = 'dead'; guard.respawnAt = Infinity;
  ok(until(() => !lucky.alive, 3000), 'and it goes on without him');
  clear();
  const verdict = (x, y, z, id) => { cells[index(x, y, z)] = id; const r = checkPlacement('thresher', { x: 310, y: GROUND, z: 60 }, 0, { solid: game.solidAt, zones: [{ x0: 0, z0: 0, x1: 999, z1: 999 }] }).reason; cells[index(x, y, z)] = 0; return r; };
  eq([verdict(310, GROUND, 60, 0), verdict(310, GROUND + 1, 60, 1)], [null, 'blocked'], 'the gap has to be free');
}

// --- wrecking arm -------------------------------------------------------------------
{
  const s = place('wreckarm', 300, 60, owner), t = s.data.gun, tip = jibTip(0, t.x, s.y, t.z);
  ok(until(() => s.data.row[0] === MODE.ready, 4000), 'the winch pulls the ball up');
  const low = ballAt(0, tip, 0, t.length)[1] - WRECKARM.radius - GROUND;
  ok(low > 0.2 && low < 1, `the ball clears the ground by ${low.toFixed(2)} m`);
  run(1500);
  eq(s.data.row[0], MODE.ready, 'it hangs there while nothing comes');
  dummy('acolyte', tip[0], tip[2]);
  run(800);
  eq(s.data.row[0], MODE.ready, 'and does not bother for one small one');
  const wide = dummy('sexton', tip[0], tip[2] + 7);
  run(800);
  eq(s.data.row[0], MODE.ready, 'nor for a heavy one the ball would pass over');
  units.kill(wide, { silent: true });
  const heavy = dummy('sexton', tip[0], tip[2]), parts = heavy.parts;
  ok(until(() => s.data.row[0] === MODE.swinging, 600), 'a heavy one in its arc: it lets go');
  // The client runs the same steps from the row: it must be where the server says.
  const [, from, theta, omega, length] = s.data.row, ghost = { theta, omega };
  run(500);
  for (let n = Math.floor((game.now - from) / WRECKARM.stepMs); n > 0; n--) swingStep(ghost, length);
  ok(Math.abs(ghost.theta - t.ball.theta) < 1e-9, 'client and server agree on the ball');
  ok(until(() => fx('hit').some(row => row[6] === 1), 4000), 'it hits');
  ok((heavy.parts !== parts || !heavy.alive) && (heavy.hp < heavy.maxHp * 0.75), 'and knocks a part off');
  ok(until(() => s.data.row[0] === MODE.winching, WRECKARM.mostMs + 2000), 'it swings out and is winched up');
  ok(until(() => s.data.row[0] === MODE.ready, 9000), 'ready again');
  for (const u of units.list()) units.kill(u, { silent: true });
  run(200); events.length = 0;
  const crowd = Array.from({ length: 7 }, (_, i) => dummy('acolyte', tip[0] + (i % 2) * 0.8, tip[2] - 4.5 + i * 1.5));
  ok(until(() => crowd.filter(u => !u.alive || u.hp < u.maxHp).length >= 5, 9000), 'it bowls through a crowd');
  clear();
  const w = place('wreckarm', 300, 60), wall = place('wall', 311, 64);
  until(() => w.data.row[0] === MODE.ready, 4000);
  for (let i = 0; i < 5; i++) dummy('acolyte', tip[0], tip[2] - 4 + i * 0.7);
  ok(until(() => fx('hit').some(row => row[6] === 2) || !wall.def, 12000) || wall.hp < wall.maxHp, 'masonry in its way stops the ball and pays for it');
  for (const u of units.list()) units.kill(u, { silent: true });
  run(100);
  const under = dummy('sexton', w.data.gun.x + 18, w.data.gun.z), beside = dummy('sexton', w.data.gun.x + 18, w.data.gun.z + 9);
  structures.damage(w.id, 1e9);
  run(600);
  eq(under.hp, under.maxHp, 'shot down it takes its time to fall');
  run(WRECKARM.topple.ms);
  ok(under.hp < under.maxHp && beside.hp === beside.maxHp, 'and comes down on what is in front of it');
  clear();
}

// --- junk trebuchet -----------------------------------------------------------------
{
  const s = place('trebuchet', 300, 60, owner), t = s.data.gun;
  eq(t.pile.length, TREBUCHET.first.length, 'it starts with what the engineers brought');
  const crowd = (n, x) => Array.from({ length: n }, (_, i) => dummy('acolyte', x + (i % 2) * 1.4, 58 + (i >> 1) * 1.4));
  let mob = crowd(6, 362);
  ok(until(() => fx('throw').length, 4000), 'a crowd draws a throw');
  ok(mob.every(u => u.hp === u.maxHp), 'nothing is hurt while it flies');
  ok(until(() => fx('land').length, 6000), 'it lands');
  ok(mob.filter(u => !u.alive || u.hp < u.maxHp).length >= 2, 'on the crowd');
  mob.push(...crowd(6, 366));
  ok(until(() => fx('throw').length === 2, 12000), 'and again');
  run(1000);
  for (const u of mob) if (u.alive) units.kill(u, { silent: true });
  eq(t.pile.length, 0, 'the pile is used up');
  mob = crowd(6, 364);
  run(8000);
  eq(fx('throw').length, 2, 'no scrap, no throw');
  for (let i = 0; i < 3; i++) game.killPlayer(dummy('acolyte', 308 + i, 66).body, null, 'rifle', false);
  run(200);
  eq(t.pile.concat(t.sling >= 0 ? t.sling : []).length, 1, 'three small wrecks make one load');
  ok(until(() => fx('throw').length === 3, 12000), 'which it throws');
  cells[index(306, GROUND, 63)] = 1;
  policy.destruction.debris.note(306, GROUND, 63);
  ok(until(() => cells[index(306, GROUND, 63)] === 0, 16000) && fx('pick').some(row => row[5] === 0), 'loose rubble is raked in');
  for (const u of units.list()) units.kill(u, { silent: true });
  game.killPlayer(dummy('sexton', 310, 60).body, null, 'rifle', false);
  run(100);
  ok(t.pile.includes(2), 'a heavy wreck is a load of its own');
  run(9000); events.length = 0;
  t.pile = [2];
  crowd(6, 360);
  ok(until(() => fx('land').length === 3, 16000), 'and bounces on twice');
  clear();
  place('trebuchet', 300, 60);
  const caller = dummy('zealot', 303.5, 62.5);
  ok(until(() => fx('sender').length, 1500) && caller.motion?.kind === 'fling', 'a small visitor is sent back');
  ok(until(() => !caller.motion || !caller.alive, 6000) && (!caller.alive || caller.x > 330), 'a long way');
  clear();
}

// --- wire, limits, end of a match -----------------------------------------------------
{
  for (const kind of BUILD_KINDS.slice(14)) ok(BUILD_CATALOG[kind].cap > 0, `${kind} is limited per line`);
  const all = [place('springplate', 300, 40), place('thresher', 306, 50), place('wreckarm', 300, 60), place('trebuchet', 300, 72)];
  run(100);
  extra.api.changed();
  const rows = extra.snapshot();
  eq(rows.map(r => r[0]), all.map(s => s.id), 'every contraption has its row');
  ok(JSON.stringify(rows).length < 260, `and they are small (${JSON.stringify(rows).length} bytes)`);
  eq(extra.snapshot(), null, 'sent once');
  for (let i = 0; i < 120; i++) dummy(i % 3 ? 'acolyte' : 'warden', 304 + (i % 15) * 2, 42 + Math.floor(i / 15) * 4, walk(1));
  let spent = 0;
  const { ctx } = structures, t0 = 200;
  const timed = all.map(s => [s, s.module.tick]);
  for (const [s, tick] of timed) s.module = Object.assign(Object.create(s.module), { tick(...args) { const a = performance.now(); tick.apply(s.module, args); spent += performance.now() - a; } });
  for (let i = 0; i < t0; i++) game.step(TICK_MS);
  ok(spent / t0 < 0.3, `${(spent / t0).toFixed(3)} ms a tick with 120 machines in the middle of it`);
  console.log(`contraptions: ${(spent / t0).toFixed(3)} ms per tick, 120 units, all four at work`);
  for (const s of all) if (structures.get(s.id)) structures.damage(s.id, 1e9);
  run(500);
  eq(units.errors, 0, `no behavior threw (${units.lastError?.stack ?? ''})`);
  eq(policy.extras.lastError, null, 'nor the extra');
  void ctx;
}
// --- the client module, without a browser ------------------------------------------------
{
  const THREE = await import('../../public/js/vendor/three.module.js');
  const { create } = await import('../../public/js/invasion/extras/contraptions/index.js');
  const { EXTRA_SOUNDS } = await import('../../public/js/invasion/audio/extras/index.js');
  const root = new THREE.Group(), heard = new Set(), unit = { x: 0, y: 6, z: 0, vx: 8, vz: 0, def: { height: 2 }, tilt: null };
  let clock = 10000;
  const nothing = () => {};
  const ctx = { root, camera: new THREE.PerspectiveCamera(), serverTime: () => clock, groundAt: () => 0, units: { get: n => (n === 5 ? unit : null) },
    sound: name => heard.add(name), fx: { explosion: nothing, sparks: nothing, shards: nothing, plates: nothing, emit: nothing, shakeAt: nothing } };
  const client = create(ctx), kinds = BUILD_KINDS.slice(14, 18);
  const rowsAt = (hp, stage) => kinds.map((kind, i) => [`s${i}`, kind, 1, i * 14, 0, 0, i, hp, 1000, stage, 0]);
  const frames = seconds => { for (let t = 0; t < seconds; t += 1 / 60) { clock += 1000 / 60; client.update(1 / 60); } };
  const draws = () => { let n = 0; root.traverseVisible(o => { if (o.isMesh && !(o.isInstancedMesh && !o.count)) n++; }); return n; };
  client.onState({ structures: [] });
  eq(draws(), 0, 'nothing is drawn without a contraption');
  client.onState({ structures: rowsAt(1000, 0), x: { contraptions: [['s0', 0, clock], ['s1', 0, clock], ['s2', 0, clock, 1.12, 0, 12], ['s3', 0, clock, 100, 42, -1, 0, 1, 2]] } });
  ok(client.stats().jobs === 3, 'builder drones put up the three big ones');
  frames(6);
  eq(client.stats().jobs, 0, 'and finish');
  ok(draws() <= 18, `${draws()} draw calls for one of each, idle`);
  console.log(`contraptions: ${draws()} draw calls idle, one of each`);
  client.onEvent(['x_contraptions_snap', 's0', 0]); client.onEvent(['x_contraptions_fly', 5, 1200]);
  frames(0.3);
  ok(unit.tilt?.h > 0 && unit.tilt.z < 0, 'a thrown machine tumbles the way it flies');
  frames(1.2);
  eq(unit.tilt, null, 'and lands on its feet');
  for (const [what, ...args] of [['fall', 1, 0, 1, 0, 0.4], ['fall', 1, 0, 1, 2, 0.4], ['jam', 's0'], ['choke', 's1'], ['eat', 's1', 2], ['hit', 's2', 1, 2, 3, 11, 1], ['hit', 's2', 1, 2, 3, 9, 2], ['pick', 's3', 40, 0, 12, 1],
    ['throw', 's3', 2, 100, 0, 42, 2600], ['land', 100, 0, 42, 2, 1, 0, 1], ['empty', 's3'], ['sender', 's3', 5]]) client.onEvent([`x_contraptions_${what}`, ...args]);
  client.onState({ x: { contraptions: [['s0', 1, clock], ['s1', 2, clock], ['s2', 1, clock, 1.12, 0, 12], ['s3', 2, clock, 100, 42, -1]] } });
  frames(4);
  client.onState({ x: { contraptions: [['s1', 3, clock], ['s2', 2, clock, 0.2, -1.12, 12, 5200]] } });
  frames(3);
  // It goes over: whatever the angle, the jib's tip never digs into the ground, and it ends up lying flat.
  let lowest = Infinity, tip = null;
  const crane = root.getObjectByName('invasion-wreckarm-s2'), foot = crane.position.clone(), jib = crane.children[0].children[1];
  for (const id of ['s0', 's1', 's2', 's3']) client.onEvent(['wall', id, 3]);
  client.onState({ structures: [] });
  for (let i = 0; i < 180; i++) { frames(1 / 60); root.updateMatrixWorld(true); tip = jib.localToWorld(new THREE.Vector3(0, 0, -WRECKARM.reach)); lowest = Math.min(lowest, tip.y); }
  ok(lowest > -1.2 && tip.y < 1.5, `the crane's jib ends on the ground (lowest ${lowest.toFixed(2)}, at rest ${tip.y.toFixed(2)})`);
  ok(Math.abs(Math.hypot(tip.x - foot.x, tip.z - foot.z) - WRECKARM.topple.length) < 4, `about as far out as the server says it hits (${Math.hypot(tip.x - foot.x, tip.z - foot.z).toFixed(1)} m)`);
  frames(14);
  eq([client.stats().views, client.stats().loose, draws()], [0, 0, 0], 'nothing of them is left behind');
  for (const name of heard) if (name.startsWith('contraptions')) ok(typeof EXTRA_SOUNDS[name] === 'function', `${name} has a recipe`);
  client.dispose();
  eq(root.children.length, 0, 'and dispose takes the rest');
}
console.log(`x-contraptions-test: ${checks} checks passed`);
process.exit(0);
