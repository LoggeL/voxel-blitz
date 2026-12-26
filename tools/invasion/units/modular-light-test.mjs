// Light and medium Choir units are modular, not stat bombs: what losing a part does (HOUND legs, SCYTHE blades,
// MASON torch arm, VIGIL gun head; the MOTH wings live in moth-test.mjs), a swarm of light units against a tank,
// and the flow field walking around shell craters.
//   node tools/invasion/units/modular-light-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { FlowField, PIT_COST } from '../../../server/modes/conquest/invasion/units/nav.js';
import { VIGIL as V } from '../../../server/modes/conquest/invasion/units/behaviors/vigil.js';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 48, SZ = 140, GROUND = 2, EAST = -Math.PI / 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const pad = (n, type, x, z) => ({ id: `line${n}-${type}`, type, x: x + 0.5, y: GROUND + 0.02, z: z + 0.5, yaw: EAST });
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 70), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 120 },
  spawns: [{ side: 'center', x: x + 100, z: 62, w: 16, d: 14 }],
  deploy: ring(x - 25, 70), airEntry: [{ x: x + 110, y: 30, z: 70 }],
  vehiclePads: [pad(n, 'tank', x - 20, 40), pad(n, 'jeep', x - 20, 100)],
});
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 70), radius: 12, home: 'alpha', spawns: ring(x - 25, 70) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 70), bravo: ring(400, 70) } },
  invasion: { lines: [lineRow(1, 'E', 300), lineRow(2, 'D', 190), lineRow(3, 'C', 80)], forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 80), flagRow('D', 190), flagRow('E', 300)] },
};

function makeWorld() {
  const cells = new Uint8Array(SX * SY * SZ);
  const index = (x, y, z) => (y * SZ + z) * SX + x;
  for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 1;
  return {
    dimensions: { sx: SX, sy: SY, sz: SZ },
    getBlock(x, y, z) { if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0) return 1; return y >= SY ? 0 : cells[index(x, y, z)]; },
    setBlock(x, y, z, id) { if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return false; cells[index(x, y, z)] = id; return true; },
    findSpawns: () => [spot(20, 20)],
  };
}

const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world: makeWorld(), broadcast: snap => events.push(...snap.events) });
const policy = game.mode.policy, units = policy.units, vehicles = game.vehicles, api = units.api;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
run(600);
policy.waves.phaseEndsAt = 1e15;
policy.waves.wave = 2;
policy.waves.phase = 'build';
run(1200);
game.addClient('h2', 'h2');
const soldier = game.entities.get('h2');
const place = (p, x, z) => Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); run(TICK_MS * 2); events.length = 0; };
const hit = (u, zone, amount, cls = 'small') => u.body.markHit(zone, null, cls).takeDamage(amount, false, soldier, 'test');
const spawn = (type, x, z, yaw = Math.PI / 2) => units.spawn(type, x, GROUND, z, { yaw, force: true });
const away = () => place(soldier, 20.5, 130.5);
const travelled = (u, ms) => { const x = u.x, z = u.z; run(ms); return Math.hypot(u.x - x, u.z - z); };

// --- HOUND: a lamed hound limps, cannot pounce, and chews the wall instead -----------------------
{
  away();
  const sound = spawn('hound', 339.5, 100.5), lame = spawn('hound', 339.5, 110.5);
  hit(lame, 'legsF', 60);
  ok(api.partLost(lame, 'legsF') && lame.alive, 'a front leg comes off');
  eq(lame.data._speed['part:legsF'].factor, 0.7, 'it limps at 70 % pace');
  const a = travelled(sound, 2500), b = travelled(lame, 2500);
  ok(b < a * 0.8, `and covers less ground (${b.toFixed(1)} vs ${a.toFixed(1)} m)`);
  clear();
  for (let z = 42; z <= 74; z += 4) ok(policy.structures.place('wall', { x: 334, y: GROUND, z }, 0, null, { free: true, instant: true }).ok, 'wall');
  const behindWall = () => place(soldier, 328.5, 60.5);
  behindWall();
  const probe = lamed => {
    clear(); behindWall();
    const u = spawn('hound', 339.5, 60.5);
    u.data.pounceAt = game.now;
    if (lamed) hit(u, 'legsR', 60);
    let pounced = false;
    runUntil(() => (pounced ||= u.state === S.WINDUP || u.state === S.JUMP || !!u.data.pounce), 4000);
    return pounced;
  };
  ok(probe(false), 'a sound hound gathers itself against the soldier behind the wall');
  ok(!probe(true), 'a lamed one never pounces');
  clear(); behindWall();
  const mid = spawn('hound', 339.5, 60.5);
  mid.data.pounceAt = game.now;
  ok(runUntil(() => mid.state === S.WINDUP, 2000) < 2000, 'a hound crouching for its pounce');
  hit(mid, 'legsF', 60);
  let jumped = false;
  runUntil(() => (jumped ||= mid.state === S.JUMP), 3000);
  ok(!jumped && mid.alive && !mid.data.pounce && mid.state !== S.WINDUP, 'loses the jump when a leg is shot away under it, and does not hang in the crouch');
}

// --- SCYTHE: no blades, no cut; it still pushes on to the post --------------------------------------
{
  clear();
  place(soldier, 340.5, 102.2);
  const armed = spawn('scythe', 340.5, 100.5, 0);
  armed.data.leapAt = Infinity;
  ok(runUntil(() => armed.state === S.WINDUP, 2500) < 2500, 'a scythe in reach of a soldier winds up the slash');
  clear();
  place(soldier, 340.5, 102.2);
  const bare = spawn('scythe', 340.5, 100.5, 0);
  bare.data.leapAt = 0;
  hit(bare, 'core', 5);
  bare.parts = 3;
  const post = policy.lines.objective(), before = Math.hypot(bare.x - post.x, bare.z - post.z);
  let cut = false;
  runUntil(() => (cut ||= bare.state === S.WINDUP || bare.state === S.JUMP || soldier.hp < 100), 4000);
  ok(!cut && soldier.hp === 100, 'without blades it neither cuts nor leaps');
  ok(before - Math.hypot(bare.x - post.x, bare.z - post.z) > 8, 'and does not stall: it keeps marching on the post');
}

// --- MASON: without the torch arm it neither works nor burns ---------------------------------------
{
  const probe = armless => {
    clear();
    place(soldier, 330.5, 101.9);
    soldier.godMode = true;
    const u = spawn('mason', 330.5, 100.5, 0);
    u.data.gunAt = 0;
    api.masonry.findJob = () => null;
    if (armless) hit(u, 'armR', 200);
    let torched = false;
    runUntil(() => (torched ||= u.state === S.WINDUP || u.state === S.ATTACK), 3000);
    return { u, torched };
  };
  ok(probe(false).torched, 'a mason burns a soldier next to it');
  const { u, torched } = probe(true);
  ok(api.partLost(u, 'armR') && u.alive, 'its torch arm can be shot off');
  ok(!torched && !u.data.gun && !u.data.job, 'and then it has no torch, no job and no gun to build');
  run(9000);
  eq(units.countOf('vigil'), 0, 'not even a field gun goes up');
  soldier.godMode = false;
}

// --- VIGIL: shoot the gun head off and the gun is dead, but it stays up as cover ---------------------
{
  clear();
  const gun = spawn('vigil', 250.5, 100.5);
  run(V.deployMs + 200);
  const shots = () => fx('shot').filter(row => row[1] === gun.n).length;
  place(soldier, gun.x - 30, 100.5);
  ok(runUntil(() => gun.state === S.WINDUP, 8000) < 8000, 'an intact gun locks onto a soldier in the open');
  ok(runUntil(() => shots() > 0, 4000) < 4000, 'and fires');
  clear();
  const dead = spawn('vigil', 250.5, 100.5);
  run(V.deployMs + 200);
  for (let i = 0; i < 10 && !api.partLost(dead, 'head'); i++) hit(dead, 'head', 60);
  ok(api.partLost(dead, 'head') && dead.alive, 'the head breaks off');
  place(soldier, dead.x - 30, 100.5);
  const fired = () => fx('shot').filter(row => row[1] === dead.n).length;
  let locked = false;
  runUntil(() => (locked ||= dead.state === S.WINDUP || dead.state === S.ATTACK), 8000);
  ok(!locked && fired() === 0 && soldier.hp === 100, 'a gun without its head never locks or fires');
  ok(dead.alive && policy.units.list().includes(dead), 'but the wreck still stands in the way');
}

// --- a dozen light units wear a tank down; one alone barely scratches it ----------------------------
{
  clear();
  away();
  policy.waves.wave = 2; policy.waves.phase = 'build'; run(1200);
  const driver = (game.addClient('h1', 'h1'), game.entities.get('h1'));
  const tank = [...vehicles.vehicles.values()].find(v => v.type === 'tank' && v.hp > 0 && !v.padInactive);
  ok(tank, 'an active rear tank exists');
  Object.assign(tank, { x: 250.5, z: 70.5, yaw: EAST, speed: 0, hp: 1000 });
  place(driver, tank.x, tank.z + 2.6);
  ok(vehicles.enter(driver, tank.id), 'a soldier drives the tank');
  run(400);
  const swarm = (type, count, dist, secs) => {
    clear();
    tank.hp = 1000;
    tank.subsystems = {};
    for (let i = 0; i < count; i++) {
      const a = i / count * Math.PI * 2;
      spawn(type, tank.x + 8 + Math.cos(a) * dist, tank.z + Math.sin(a) * dist);
    }
    const lost = [];
    for (let s = 0; s < secs; s++) { run(1000); lost.push(1000 - tank.hp); }
    return lost;
  };
  const mites = swarm('mite', 12, 6, 8);
  ok(mites[0] < 150, `a first second of 12 mites is no one-hit (${mites[0].toFixed(0)} hp)`);
  ok(mites[7] > 150 && mites[7] < 600, `but 8 s of them cost a quarter of the tank (${mites[7].toFixed(0)} hp)`);
  ok((tank.subsystems.tracks?.pool ?? 0) > 20 || tank.subsystems.tracks?.until > 0, 'and they chew on its tracks');
  const rifles = swarm('acolyte', 12, 25, 8);
  ok(rifles[7] > 60 && rifles[7] < 600, `twelve acolytes shooting no longer bounce off (${rifles[7].toFixed(0)} hp)`);
  const lone = swarm('acolyte', 1, 25, 8);
  ok(lone[7] < 40, `one acolyte hardly counts (${lone[7].toFixed(0)} hp)`);
  clear();
}

// --- craters: the flow field walks around an open-air pit, but still crosses a forced one ---------------
{
  const NX = 160, NY = 40, NZ = 80, TOP = 9;
  const build = ({ crater = false, gaps = [[36, 46]] }) => {
    const cells = new Uint8Array(NX * NY * NZ);
    const idx = (x, y, z) => (y * NZ + z) * NX + x;
    for (let x = 0; x < NX; x++) for (let z = 0; z < NZ; z++) for (let y = 0; y < TOP; y++) cells[idx(x, y, z)] = 1;
    for (let x = 78; x < 80; x++) for (let z = 0; z < NZ; z++) if (!gaps.some(([a, b]) => z >= a && z < b)) for (let y = TOP; y < TOP + 6; y++) cells[idx(x, y, z)] = 1;
    // A bowl three blocks deep, as a shell leaves it: radius 6.5, 5.5, 4.5 from the rim down.
    if (crater) for (let x = 73; x <= 87; x++) for (let z = 34; z <= 48; z++) [6.5, 5.5, 4.5].forEach((r, k) => {
      if ((x - 80) ** 2 + (z - 41) ** 2 <= r * r) cells[idx(x, TOP - 1 - k, z)] = 0;
    });
    const solid = (x, y, z) => (x < 0 || z < 0 || x >= NX || z >= NZ || y < 0 ? true : y >= NY ? false : cells[idx(x, y, z)] !== 0);
    const field = new FlowField({ solid, blockAt: () => 0, structures: () => null }, 'infantry', { x0: 0, z0: 0, x1: NX, z1: NZ }, { x: 20, y: TOP, z: 40, radius: 12 });
    while (!field.step(1e9));
    return field;
  };
  const walk = field => {
    let x = 130.5, z = 40.5, y = TOP, low = TOP, steps = 0;
    for (; steps < 200; steps++) {
      const n = field.next(x, y, z);
      if (!n || n.arrived) break;
      x = n.x; z = n.z; y = field.height[field.index(x, z)];
      low = Math.min(low, y);
    }
    return { low, steps };
  };
  ok(PIT_COST > 0, 'pits cost extra');
  const field = build({ crater: true, gaps: [[36, 46], [52, 62]] });
  ok(field.pits[field.index(80.5, 41.5)] - 1 >= 2, 'the bowl floor counts as a pit');
  eq(field.pits[field.index(130.5, 20.5)] - 1, 0, 'open ground does not');
  const around = walk(field);
  ok(around.steps < 200 && around.low === TOP, 'with a clean gap in the wall the route avoids the crater');
  const forced = walk(build({ crater: true }));
  ok(forced.steps < 200 && forced.low < TOP, 'but a crater that fills the only gap is still crossed');
}

ok(units.errors === 0, `no behavior threw: ${units.lastError?.stack ?? ''}`);
console.log(`invasion modular light units: ${checks} checks passed`);
