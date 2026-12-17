// ARK on a synthetic map: it flies over the wall, telegraphs, unloads its squad behind it
// and leaves; with both engines (or the hull) gone it crashes and the cargo is lost.
//   node tools/invasion/units/ark-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { UNIT_STATE } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };

const SX = 420, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'north', x: x + 100, z: 30, w: 16, d: 14 }, { side: 'center', x: x + 100, z: 52, w: 16, d: 14 }, { side: 'south', x: x + 100, z: 76, w: 16, d: 14 }],
  deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [],
});
const lines = [lineRow(1, 'E', 290), lineRow(2, 'D', 180), lineRow(3, 'C', 70)];
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines, forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 70), flagRow('D', 180), flagRow('E', 290)] },
};

function makeWorld() {
  const cells = new Uint8Array(SX * SY * SZ);
  const index = (x, y, z) => (y * SZ + z) * SX + x;
  for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 1;
  return {
    dimensions: { sx: SX, sy: SY, sz: SZ },
    getBlock(x, y, z) {
      if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0) return 1;
      return y >= SY ? 0 : cells[index(x, y, z)];
    },
    setBlock(x, y, z, id) {
      if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return false;
      cells[index(x, y, z)] = id;
      return true;
    },
    findSpawns: () => [spot(20, 20)],
  };
}

function fixture() {
  const events = [];
  const world = makeWorld();
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
    broadcast: snap => { events.push(...snap.events); } });
  const policy = game.mode.policy;
  const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
  const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  return { game, policy, units: policy.units, events, run, runUntil, fx };
}

const f = fixture();
const { game, policy, units } = f;
const squadOf = () => units.list().filter(u => u.type === 'acolyte' || u.type === 'scythe');
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); };
const hit = (u, zone, amount, cls = 'small') => units.damage(u, { amount, zone, cls, weapon: 'test', attacker: null, point: null });

// --- the whole run: over the wall, ring, bay open, squad on the ground, gone --------------
{
  const wall = policy.structures.place('wall', { x: 330, y: GROUND, z: 58 }, 1, null, { free: true, instant: true });
  ok(wall.ok, `a wall stands east of the post (${wall.reason})`);
  const ark = units.spawn('ark', 400.5, 26, 60.5);
  ok(ark, 'the ark spawns');

  f.runUntil(() => ark.state === UNIT_STATE.WINDUP, 30000);
  ok(ark.state === UNIT_STATE.WINDUP, 'it announces the drop with WINDUP');
  const drop = ark.data.drop, t0 = game.now;
  ok(drop.x < wall.structure.bounds.x0 - 5, `the drop point is behind the wall (x ${drop.x.toFixed(1)})`);
  f.run(200);
  ok(f.fx('telegraph').some(r => r[6] === 'drop' && r[5] >= 1800), 'a ring marks the landing zone for about two seconds');
  ok(squadOf().length === 0, 'nobody is dropped before the bay opens');

  f.runUntil(() => ark.state === UNIT_STATE.SPECIAL, 10000);
  ok(ark.state === UNIT_STATE.SPECIAL && game.now - t0 >= 2000, `the bay opens (SPECIAL) after ${Math.round(game.now - t0)} ms`);
  ok(Math.hypot(ark.x - drop.x, ark.z - drop.z) < 2.5, 'it hangs over the drop point');

  const first = f.runUntil(() => squadOf().length > 0, 5000);
  ok(first < 5000 && first >= 600, 'the first robot waits for the doors');
  const child = squadOf()[0];
  ok(child.state === UNIT_STATE.JUMP && child.y > GROUND + 4, `it falls out of the hull (y ${child.y.toFixed(1)})`);
  const seen = new Map();
  const took = f.runUntil(() => { for (const u of squadOf()) seen.set(u.id, u); return seen.size >= 8; }, 15000);
  ok(seen.size === 8, `the whole squad comes out (${seen.size})`);
  ok(took > 2500 && took < 8000, `one by one over a few seconds (${Math.round(took)} ms)`);
  const types = [...seen.values()].map(u => u.type);
  ok(types.filter(t => t === 'acolyte').length === 5 && types.filter(t => t === 'scythe').length === 3, 'five acolytes and three scythes');
  f.run(1200);
  ok([...seen.values()].every(u => u.y < GROUND + 2.5), 'they are on the ground');
  ok([...seen.values()].every(u => u.x < wall.structure.bounds.x0), 'and behind the wall');
  for (const u of seen.values()) units.kill(u, { silent: true });

  f.runUntil(() => !ark.alive, 40000);
  ok(!ark.alive, 'it pulls out and leaves the map, so the wave can end');
  ok(!f.fx('death').some(r => r[1] === ark.n), 'leaving is not a death');
  clear();
}

// --- engines: one limps, two crash it with the cargo still aboard ------------------------------
{
  const ark = units.spawn('ark', 310.5, 24, 60.5);
  f.runUntil(() => ark.state === UNIT_STATE.SPECIAL && ark.data.dropped >= 2, 30000);
  ok(ark.data.dropped >= 2 && ark.data.cargo.length > 0, 'a second ark is half way through unloading');

  ok(!hit(ark, 'engineL', 460), 'one engine is not the hull');
  ok(units.api.partLost(ark, 'engineL') && ark.alive && !ark.motion, 'one engine gone: still flying');
  ok(ark.state === UNIT_STATE.STAGGER, 'it staggers');
  ok(units.api.speedOf(ark) < ark.def.speed * 0.7, 'and is slower');
  const before = ark.data.dropped;
  f.run(1000);
  ok(ark.data.dropped === before, 'nothing drops while it staggers');
  f.runUntil(() => ark.state === UNIT_STATE.SPECIAL, 4000);
  ok(ark.state === UNIT_STATE.SPECIAL, 'it goes back to unloading');

  for (const u of squadOf()) units.kill(u, { silent: true });
  const left = ark.data.cargo.length, dropped = ark.data.dropped, booms = f.fx('boom').length;
  ok(left > 0, 'there is still cargo aboard');
  hit(ark, 'engineR', 460);
  ok(ark.motion?.kind === 'crash' && ark.state === UNIT_STATE.DYING, 'both engines gone: it crashes');
  f.run(150);
  ok(f.fx('telegraph').some(r => r[6] === 'crash'), 'the impact point is marked');
  ok(ark.alive, 'it falls before it explodes');
  const fall = f.runUntil(() => !ark.alive, 8000);
  ok(!ark.alive && fall > 300, `it hits the ground and is destroyed (${Math.round(fall)} ms)`);
  f.run(900);
  ok(f.fx('boom').length >= booms + 2, 'impact and cook-off both explode');
  ok(ark.data.dropped === dropped && squadOf().length === 0, 'the rest of the squad never arrives');
  clear();
}

// --- the hull: a killing blow also brings it down instead of popping it, onto its own side ----
{
  const ark = units.spawn('ark', 345.5, 14, 30.5);
  f.run(100);
  const below = units.spawn('acolyte', ark.x, GROUND, ark.z, { force: true });
  below.behavior = { update() {} };
  ark.data.phase = 'unload';
  ark.data.cargo = [];
  ark.data.dropAt = game.now + 1e6;
  ark.data.drop = { x: ark.x, y: GROUND, z: ark.z };
  ark.vx = ark.vz = 0;
  hit(ark, 'hull', 9000, 'at');
  ok(ark.alive && ark.hp === 1 && ark.motion?.kind === 'crash', 'a killing blow to the hull starts the crash');
  f.runUntil(() => !ark.alive, 8000);
  f.run(300);
  ok(!ark.alive && !below.alive, 'the crash kills the Choir under it');
}

// --- chin gun: barrels flare first, bolts leave the drawn muzzle; only the furnaces are weak --
{
  const ark = units.spawn('ark', 200.5, 11, 90.5);
  Object.assign(ark.data, { phase: 'unload', phaseAt: game.now, cargo: [], dropAt: game.now + 12000, drop: { x: ark.x, y: GROUND, z: ark.z } });
  game.addClient('s1', 's1');
  const p = game.entities.get('s1'), shots = f.fx('shot').length;
  const stand = () => Object.assign(p, { x: ark.x + 17, y: GROUND, z: 90.5, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
  f.runUntil(() => { stand(); return f.fx('custom').some(r => r[1] === ark.n && r[3] === 'charge'); }, 8000);
  const t0 = game.now;
  ok(f.fx('shot').length === shots, 'the barrels flare before the first bolt');
  f.runUntil(() => { stand(); return f.fx('shot').length > shots; }, 4000);
  ok(f.fx('shot').length > shots && game.now - t0 >= 300, `it fires at a soldier beside it, ${Math.round(game.now - t0)} ms after the flare`);
  const shot = f.fx('shot').at(-1), pivot = units.api.localToWorld(ark, [0, 1.25, -3.92]);
  const to = [p.x - pivot[0], p.z - pivot[2]], barrel = [shot[2] - pivot[0], shot[4] - pivot[2]];
  ok(Math.abs(Math.hypot(shot[2] - pivot[0], shot[3] - pivot[1], shot[4] - pivot[2]) - 1.385) < 0.25
    && (to[0] * barrel[0] + to[1] * barrel[1]) / Math.hypot(...to) / Math.hypot(...barrel) > 0.95, 'the bolt starts at the muzzle of the turned gun');
  const at = (x, y, z) => ark.def.zones.find(q => [x, y, z].every((v, i) => v >= q.min[i] && v <= q.max[i]));
  for (const x of [-3.07, 3.07]) {
    ok(at(x, 2.1, 2.41)?.weak && at(x, 2.1, 3.76)?.weak, 'furnace core and nozzle are weak');
    ok(at(x, 2.1, 1.4) && !at(x, 2.1, 1.4).weak, 'the intake cowl is plating');
  }
  clear();
}

assert.equal(units.errors, 0, String(units.lastError?.stack ?? units.lastError));
console.log(`ark-test: ${checks} checks ok`);
