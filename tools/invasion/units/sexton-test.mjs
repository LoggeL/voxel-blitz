// SEXTON on a synthetic map: it leaves the open way for a wall and drills through it after a readable
// spin-up, losing an arm staggers it and halves the drilling, and its swat can be dodged.
//   node tools/invasion/units/sexton-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { rayPlayerHitboxes } from '../../../shared/player-hitboxes.js';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const near = (actual, expected, message, eps) => ok(Math.abs(actual - expected) <= eps, `${message}: ${actual} vs ${expected}`);

const SX = 420, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'center', x: x + 100, z: 52, w: 16, d: 14 }],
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
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world: makeWorld(),
    broadcast: snap => { events.push(...snap.events); } });
  const policy = game.mode.policy, units = policy.units;
  const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
  const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
  const soldier = (id, x, z) => {
    game.addClient(id, id);
    const p = game.entities.get(id);
    Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
    return p;
  };
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  const place = (kind, x, z) => {
    const placed = policy.structures.place(kind, { x, y: GROUND, z }, 0, null, { free: true, instant: true });
    ok(placed.ok, `${kind} placed: ${placed.reason}`);
    return placed.structure;
  };
  run(100);
  units.nav.configure(policy.lines.region(game.world.dimensions), policy.lines.objective());
  return { game, policy, units, api: units.api, run, runUntil, soldier, fx, place };
}
const clear = f => {
  for (const u of f.units.list()) f.units.kill(u, { silent: true });
  for (const s of f.policy.structures.list()) f.policy.structures.remove(s.id);
  for (const p of f.game.entities.values()) { p.state = 'dead'; p.respawnAt = Infinity; }
};

const f = fixture();
const { api } = f;

// --- it goes for the wall although the way beside it is open, spins up, then drills ------------------
{
  const wall = f.place('steelwall', 334, 44);
  const u = f.units.spawn('sexton', 346.5, GROUND, 45.5, { force: true });
  ok(f.runUntil(() => u.state === S.WINDUP, 12000) < 12000, `it walks up to the wall and spins up (x ${u.x.toFixed(1)} z ${u.z.toFixed(1)})`);
  ok(u.data.wall === wall && u.x > 335, 'at the wall in its way, on the enemy side');
  f.run(750);
  ok(u.state === S.WINDUP && wall.hp === wall.maxHp, 'the spin-up is readable and does no damage yet');
  ok(f.fx('telegraph').some(row => row[6] === 'core'), 'a ring marks the spot on the wall');
  ok(f.runUntil(() => u.state === S.ATTACK, 800) < 800, 'then the drills bite');
  f.run(500);
  let before = wall.hp;
  f.run(4000);
  const full = (before - wall.hp) / 4;
  near(full, u.def.wallDps, 'two drills do wallDps', 45);

  // the hit boxes follow the drills out in front
  const tipZone = () => {
    const from = api.localToWorld(u, [6, 1.2, -2.3]), to = api.localToWorld(u, [0, 1.2, -2.3]);
    return rayPlayerHitboxes(from, { x: (to[0] - from[0]) / 6, y: 0, z: (to[2] - from[2]) / 6 }, { unitDef: u.body.unitDef, x: u.x, y: u.y, z: u.z, yaw: u.yaw }, 12)?.zone;
  };
  assert.equal(u.state, S.ATTACK);
  assert.equal(tipZone(), 'armR', 'a drill bit can be shot while it drills');
  checks++;

  // --- an arm off: stagger, then half the drilling --------------------------------------------------
  u.body.markHit('armL', null, 'small').takeDamage(100, false, null, 'test');
  near(api.partHealth(u, 'armL'), 1 - 40 / 240, 'bullets bite into an arm harder than into the plating', 0.01);
  u.body.markHit('armL', null, 'explosive').takeDamage(230, false, null, 'rocket');
  ok(api.partLost(u, 'armL') && !api.partLost(u, 'armR') && u.state === S.STAGGER, 'the arm comes off and staggers it');
  ok(u.body.unitDef.zones.every(z => z.id !== 'armL') && u.body.unitDef.zones.some(z => z.id === 'armR'), 'and takes its hit box with it');
  before = wall.hp;
  f.run(1500);
  ok(u.state === S.STAGGER && wall.hp === before, 'nothing is drilled while it staggers');
  ok(f.runUntil(() => u.state === S.ATTACK, 4000) < 4000, 'it goes back to the wall');
  f.run(400);
  before = wall.hp;
  f.run(4000);
  near((before - wall.hp) / 4, u.def.wallDps / 2, 'one drill does half', 30);

  // --- a heavy explosion jolts it out of the drilling ----------------------------------------------
  u.body.markHit('body', null, 'explosive').takeDamage(160, false, null, 'rocket');
  ok(u.state === S.STAGGER, 'a heavy hit interrupts the drilling');
  ok(f.runUntil(() => u.state === S.ATTACK, 4000) < 4000, 'for a moment');

  // --- and it drills through ----------------------------------------------------------------------
  f.policy.structures.damage(wall.id, wall.hp - 120, null);
  ok(f.runUntil(() => wall.stage === 3, 3000) < 3000, 'the wall comes down under the drill');
  ok(f.runUntil(() => u.x < 332, 15000) < 15000, `and it walks on through (x ${u.x.toFixed(1)})`);
  clear(f);
}

// --- the core is on the back ------------------------------------------------------------------------
{
  const u = f.units.spawn('sexton', 360.5, GROUND, 90.5, { force: true, yaw: Math.PI / 2 });
  const pose = { unitDef: u.def, x: u.x, y: u.y, z: u.z, yaw: u.yaw };
  const zone = (from, dir) => rayPlayerHitboxes(from, { x: dir, y: 0, z: 0 }, pose, 20)?.zone;
  assert.equal(zone([u.x + 5, GROUND + 1.9, u.z], -1), 'core', 'a shot from behind finds the core');
  assert.equal(zone([u.x - 5, GROUND + 1.9, u.z], 1), 'body', 'a shot from the front hits plating');
  checks += 2;
  clear(f);
}

// --- the swat: a windup, a ring, then the blow ----------------------------------------------------------
{
  const u = f.units.spawn('sexton', 360.5, GROUND, 90.5, { force: true, yaw: Math.PI / 2 });
  const p = f.soldier('near', 357.9, 90.5);
  ok(f.runUntil(() => u.state === S.WINDUP, 3000) < 3000, 'a soldier in front starts a swat');
  ok(u.data.act === 'swatWindup', 'as a windup');
  let t = f.runUntil(() => p.hp < 100, 3000);
  ok(t >= 1100 && t < 1700, `the blow lands after more than a second (${Math.round(t)} ms)`);
  ok(u.state === S.SPECIAL || u.state === S.SPECIAL2, 'in the swat animation');
  ok(f.fx('telegraph').some(row => row[6] === 'stomp'), 'with a ring where it lands');
  clear(f);
}
for (const [name, x, z] of [['behind it', 363.1, 90.5], ['out of the ring at its side', 359.27, 87.12]]) {
  const u = f.units.spawn('sexton', 360.5, GROUND, 90.5, { force: true, yaw: Math.PI / 2 });
  const p = f.soldier(`dodger ${name}`, 357.9, 90.5);
  ok(f.runUntil(() => u.data.act === 'swatWindup', 3000) < 3000, 'another swat winds up');
  f.run(500);
  Object.assign(p, { x, z });
  ok(f.runUntil(() => u.data.act === null, 4000) < 4000 && p.hp === 100, `stepping ${name} dodges the blow`);
  clear(f);
}

// --- standing at its back works for a while, then it turns round ------------------------------------------
{
  const wall = f.place('steelwall', 334, 44);
  const u = f.units.spawn('sexton', 337.0, GROUND, 45.5, { force: true, yaw: Math.PI / 2 });
  ok(f.runUntil(() => u.state === S.ATTACK, 5000) < 5000, 'it is drilling');
  const p = f.soldier('flank', u.x + 2.6, u.z);
  p.takeDamage = () => false;
  f.run(1800);
  ok(u.data.act === 'drill', 'a soldier behind it is ignored at first');
  ok(f.runUntil(() => u.data.act === 'swatWindup', 6000) < 6000, 'then it whirls round and swats');
  ok(wall.stage < 3, 'off the wall');
  clear(f);
}

// --- a turret that shot it gets drilled, although it is not in the way -------------------------------
{
  const s = f.place('mgturret', 344, 56);
  const u = f.units.spawn('sexton', 344.5, GROUND, 46.5, { force: true });
  u.body.takeDamage = () => false;
  u.data._enemy = { until: Infinity, range: 36, prefer: null, target: { kind: 'structure', id: String(s.id), x: s.x + 0.5, y: s.y, z: s.z + 0.5, ref: s } };
  ok(f.runUntil(() => s.hp < s.maxHp, 15000) < 15000, `it drills the turret (x ${u.x.toFixed(1)} z ${u.z.toFixed(1)}, state ${u.state})`);
  clear(f);
}

assert.equal(f.units.errors, 0, `no behavior threw: ${f.units.lastError?.stack ?? ''}`);
console.log(`sexton: ${checks} checks passed`);
