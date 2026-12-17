// ASCENDED CANTOR on a synthetic map: DA CAPO, its counters and its client tell.
//   node tools/invasion/units/elite-cantor-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { CANTOR as C } from '../../../server/modes/conquest/invasion/units/behaviors/cantor.js';
import { DA_CAPO as D } from '../../../server/modes/conquest/invasion/units/elite/cantor.js';
import clientFx from '../../../public/js/invasion/units/elite/cantor.js';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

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

function setup(opts = { elite: true }) {
  const events = [];
  const world = makeWorld();
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
    broadcast: snap => { events.push(...snap.events); } });
  const units = game.mode.policy.units;
  const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
  const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
  run(100);
  game.addClient('h1', 'h1');
  const p = game.entities.get('h1');
  Object.assign(p, { x: 315.5, y: GROUND, z: 60.5, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
  p.takeDamage = () => false;
  const u = units.spawn('cantor', 370.5, GROUND, 60.5, opts);
  run(TICK_MS * 2);
  events.length = 0;
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  const rockets = () => fx('missile').filter(row => row.at(-1) === 'rocket').length;
  return { game, world, units, api: units.api, events, run, runUntil, fx, rockets, p, u };
}
const firing = f => ok(f.runUntil(() => f.u.state === S.ATTACK, 14000) < 14000, 'he fires his first volley');
const relighting = f => {
  firing(f);
  ok(f.runUntil(() => f.u.state !== S.ATTACK, 3000) < 3000, 'the volley ends');
  ok(f.u.state === S.WINDUP && f.u.data.salvo?.encore, 'and he braces again instead of pumping down');
};
const done = f => eq(f.units.errors, 0, `nothing threw: ${f.units.lastError?.stack ?? ''}`);
const reload = u => Math.round(u.stateUntil - u.stateSince);

// --- the encore: a second ring where the soldier went, five more rockets, then the long reload
{
  const f = setup(), { u, p } = f;
  ok(u.elite, 'he is ascended');
  firing(f);
  p.z += 14;
  ok(f.runUntil(() => u.state !== S.ATTACK, 3000) < 3000, 'the volley ends');
  ok(u.state === S.WINDUP && u.data.salvo?.encore, 'straight into a second brace');
  ok(Math.abs(reload(u) - D.relightMs) < 2, 'with a tell of the full relight');
  f.run(300);
  eq(f.rockets(), 5, 'nothing leaves while the pipes relight');
  f.events.length = 0;
  ok(f.runUntil(() => f.fx('telegraph').length > 0, 2500) < 2500, 'a second ring goes up');
  const [, tx, , tz] = f.fx('telegraph')[0];
  ok(Math.hypot(tx - p.x, tz - p.z) < 3, `on the place the soldier dodged to (${tx}, ${tz})`);
  eq(f.rockets(), 0, 'before the first rocket of the encore');
  ok(f.runUntil(() => u.state === S.SPECIAL2, 4000) < 4000, 'after the encore he reloads');
  f.run(200);
  eq(f.rockets(), 5, 'five more rockets');
  eq(reload(u), D.overheatMs, 'and it is the long reload');
  f.run(D.overheatMs - 700);
  ok(u.state === S.SPECIAL2 && !u.data.salvo, 'only one encore');
  done(f);
}

// --- counter: cover while the pipes relight
{
  const f = setup(), { u } = f;
  relighting(f);
  for (let z = 20; z < 100; z++) for (let y = GROUND; y < GROUND + 16; y++) f.world.setBlock(340, y, z, 1);
  f.events.length = 0;
  ok(f.runUntil(() => u.state === S.SPECIAL2, D.relightMs - C.lockMs) < D.relightMs - C.lockMs, 'breaking his sight calls it off before the ring');
  eq(reload(u), D.overheatMs, 'and still overheats him');
  f.run(3500);
  eq(f.rockets(), 0, 'no second volley');
  eq(f.fx('telegraph').length, 0, 'and no second ring');
  done(f);
}

// --- counter: the rack is loaded again
{
  const f = setup(), { u, p } = f;
  relighting(f);
  f.run(400);
  f.events.length = 0;
  const rack = u.def.zones.find(z => z.id === 'rack');
  u.body.markHit('rack', null, 'small').takeDamage(u.partHp.rack / rack.weak + 2, false, p, 'test');
  ok(f.api.partLost(u, 'rack') && u.state === S.STAGGER, 'breaking it staggers him out of the encore');
  f.run(900);
  ok(f.fx('boom').some(row => row.at(-1) === 'shell'), 'and it cooks off');
  f.run(4000);
  eq(f.fx('missile').filter(row => row.at(-1) === 'rocket').length, 0, 'no encore rockets');
  done(f);
}

// --- counter: inside his minimum range when the volley ends
{
  const f = setup(), { u, p } = f;
  firing(f);
  Object.assign(p, { x: u.x - 11, z: u.z });
  ok(f.runUntil(() => { Object.assign(p, { x: u.x - 11, z: u.z, vx: 0, vz: 0 }); return u.state !== S.ATTACK; }, 3000) < 3000, 'the volley ends');
  ok(u.state === S.SPECIAL2 && !u.data.salvo, 'no encore at point blank');
  eq(reload(u), C.reloadMs, 'just the ordinary reload');
  done(f);
}

// --- an ordinary cantor sings once
{
  const f = setup({}), { u } = f;
  ok(!u.elite, 'ordinary');
  firing(f);
  ok(f.runUntil(() => u.state !== S.ATTACK, 3000) < 3000, 'the volley ends');
  ok(u.state === S.SPECIAL2 && !u.data.salvo, 'an ordinary cantor pumps down');
  eq(reload(u), C.reloadMs);
  done(f);
}

// --- client: the pipes burn only in the relight
{
  let fires = 0;
  const ctx = { partPoint: (_part, p) => p, fx: { emit: kind => { if (kind === 'fire') fires++; }, sparks() {} } };
  const u = { state: S.SPECIAL2, stateTime: 0, dist: 30, data: {}, lost: () => false };
  const see = state => { u.state = state; clientFx.frame(u, 0.2, ctx); clientFx.frame(u, 0.2, ctx); };
  see(S.SPECIAL2); see(S.WINDUP);
  eq(fires, 0, 'an ordinary brace shows nothing extra');
  see(S.ATTACK);
  eq(fires, 0);
  see(S.WINDUP);
  ok(fires > 0, 'a brace straight out of a volley burns');
  fires = 0;
  see(S.ATTACK); see(S.SPECIAL2);
  eq(fires, 0, 'and it stops afterwards');
}

console.log(`invasion elite cantor: ${checks} checks passed`);
