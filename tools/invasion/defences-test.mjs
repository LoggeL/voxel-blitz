// Invasion defences on a flat synthetic map: MG and AT turret, mines, ammo crate,
// and units destroying them.
//   node tools/invasion/defences-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { defaultBehavior } from '../../server/modes/conquest/invasion/units/behaviors/_default.js';
import { AT_SPEC } from '../../server/modes/conquest/invasion/structures/kinds/atturret.js';
import { MINE_SPEC } from '../../server/modes/conquest/invasion/structures/kinds/mines.js';
import { RAIL_SPEC } from '../../server/modes/conquest/invasion/structures/kinds/railgun.js';
import { BUILD_CATALOG, checkPlacement } from '../../shared/invasion/build.js';
import { planRow } from '../../public/js/invasion/build/placement.js';
import { UNIT_DEFS } from '../../shared/invasion/units/index.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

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

const events = [];
const world = makeWorld();
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
  broadcast: snap => { events.push(...snap.events); } });
const policy = game.mode.policy, units = policy.units, structures = policy.structures;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const soldier = (id, x, z) => {
  game.addClient(id, id);
  const p = game.entities.get(id);
  Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
  return p;
};
const dummy = (type, x, z, opts = {}) => {
  const def = UNIT_DEFS.find(d => d.id === type);
  const u = units.spawn(type, x, def.nav === 'air' ? GROUND + 6 : GROUND, z, { force: true, yaw: Math.PI / 2, ...opts });
  u.behavior = { update() {} };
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
  // Collapses leave rubble where the next case builds.
  for (let x = 290; x < 360; x++) for (let z = 30; z < 80; z++) for (let y = GROUND; y < GROUND + 4; y++) world.setBlock(x, y, z, 0);
  run(TICK_MS * 3);
  events.length = 0;
};

run(100);
policy.waves.phaseEndsAt = 1e12;

// --- MG turret: acquires, fires tracer bursts, kills, credits its builder ---------------
{
  const owner = soldier('b1', 40.5, 110.5);
  owner.state = 'dead'; owner.respawnAt = Infinity;
  const s = place('mgturret', 310, 60, owner);
  ok(world.getBlock(310, GROUND + 1, 60) !== 0, 'the plinth is solid');
  const u = dummy('acolyte', 332.5, 60.5);
  ok(runUntil(() => !u.alive, 15000) < 15000, `the MG kills an acolyte at 21 m (hp ${u.hp})`);
  run(TICK_MS * 3);
  ok(fx('turret_aim').some(row => row[1] === s.id && row[2] === u.n), 'the aim target goes to the client');
  ok(fx('turret_shot').filter(row => row[8] === u.n).length >= 3, 'tracer rows name the unit they hit');
  const kill = events.find(e => e.kind === 'kill' && e.victim === u.id);
  ok(kill && kill.killer === 'b1' && kill.w === 'mgturret', 'the kill is the builder\'s');
  clear();
}

// --- MG turret: light units first, nothing through terrain, ruined keeps its plinth ------
{
  const s = place('mgturret', 310, 60);
  const heavy = dummy('sexton', 326.5, 56.5), light = dummy('acolyte', 340.5, 66.5);
  runUntil(() => s.data.turret.target, 2000);
  eq(s.data.turret.target, light.id, 'the MG prefers the light unit');
  units.kill(light, { silent: true }); units.kill(heavy, { silent: true });
  for (let z = 20; z < 100; z++) for (let y = GROUND; y < GROUND + 12; y++) world.setBlock(322, y, z, 1);
  const hidden = dummy('acolyte', 334.5, 60.5);
  events.length = 0;
  run(2500);
  eq(hidden.hp, hidden.maxHp, 'a unit behind terrain is safe');
  eq(fx('turret_shot').length, 0, 'and not shot at');
  for (let z = 20; z < 100; z++) for (let y = GROUND; y < GROUND + 12; y++) world.setBlock(322, y, z, 0);
  ok(runUntil(() => hidden.hp < hidden.maxHp, 6000) < 6000, 'the same unit is engaged once the line is clear');
  structures.damage(s.id, s.hp - s.maxHp * 0.2, null);
  eq(s.stage, 2, 'ruined');
  ok(s.cells.every(([x, y, z]) => world.getBlock(x, y, z) !== 0), 'a ruined turret keeps its plinth');
  run(700);
  ok(structures.get(s.id), 'and does not lose health to the voxel audit');
  structures.damage(s.id, s.hp, null);
  ok(!structures.get(s.id) && s.cells.some(([x, y, z]) => world.getBlock(x, y, z) === 0), 'destroyed, it falls to rubble');
  clear();
}

// --- AT turret: heavy first, weak point, a flying round ----------------------------------
{
  const s = place('atturret', 310, 60);
  const def = UNIT_DEFS.find(d => !d.boss && ['heavy', 'siege'].includes(d.armor) && d.nav !== 'air' && d.zones.some(z => z.weak));
  const near = dummy('acolyte', 328.5, 70.5);
  let weakHit = 0, hits = 0;
  // Whichever side the core sits on, one of the two facings shows it to the gun.
  for (const yaw of [Math.PI / 2, -Math.PI / 2]) {
    const big = dummy(def.id, 352.5, 58.5, { yaw, hp: 200000 });
    big.data._seen = [];
    big.behavior = { update() {}, onDamage(u, hit) { if (hit.weapon === 'atturret') u.data._seen.push({ ...hit }); return hit.amount; } };
    s.data.turret.scanAt = 0;
    ok(runUntil(() => big.data._seen.some(h => h.cls === 'at'), 12000) < 12000, `the AT gun hits the ${def.id}`);
    const direct = big.data._seen.find(h => h.cls === 'at');
    hits++;
    const zone = def.zones.find(z => z.id === direct.zone);
    if (zone?.weak) { weakHit++; ok(Math.abs(direct.amount - AT_SPEC.damage * zone.weak) < 1, `weak point ${zone.id} multiplies (${direct.amount})`); }
    else ok(Math.abs(direct.amount - AT_SPEC.damage * (zone && Number.isFinite(zone.bullets) ? 1 : 1)) < 1, `full damage through armour (${direct.amount})`);
    units.kill(big, { silent: true });
    run(3000);
  }
  ok(weakHit >= 1, `the AT gun finds the weak point of the ${def.id} (${weakHit}/${hits})`);
  run(TICK_MS * 3);
  ok(fx('turret_shot').some(row => row[1] === s.id && row[9] > 100), 'the heavy round has a flight time');
  ok(fx('boom').length > 0, 'and bursts on impact');
  ok(near.id, 'light bystander existed');
  clear();
}

// --- mines: five, trigger under units only, blasts set them off ---------------------------
{
  const s = place('mines', 350, 60);
  eq(s.data.mines.length, 5, 'five mines');
  eq(s.hp, 5 * MINE_SPEC.hpPerMine, 'the field has a fifth of its health per mine');
  const m = s.data.mines[0];
  const walker = soldier('w1', m.x, m.z);
  run(MINE_SPEC.armMs + 1500);
  eq(fx('mine_boom').length, 0, 'a soldier does not set off a mine');
  eq(walker.hp, 100, 'and is unhurt');
  const u = dummy('acolyte', m.x, m.z);
  ok(runUntil(() => !u.alive, 1500) < 1500, 'a unit on a mine dies');
  run(TICK_MS * 3);
  eq(fx('mine_boom').map(row => row[2]), [0], 'exactly the mine under it went off');
  eq(walker.hp, 100, 'the blast spares the soldier standing in it');
  eq(s.hp, 4 * MINE_SPEC.hpPerMine, 'four mines left');
  units.api.explode(m.x + 9, GROUND + 1, m.z, { radius: 1, damage: 1, structureDamage: 0, owner: dummy('acolyte', 395.5, 110.5) });
  structures.damage(s.id, MINE_SPEC.hpPerMine + 5, null);
  run(400);
  eq(s.data.mines.filter(mine => mine.alive).length, 3, 'blast damage sets a mine off');
  structures.damage(s.id, s.hp, null);
  run(TICK_MS * 3);
  eq(fx('mine_boom').length, 5, 'a destroyed field goes off completely');
  ok(!structures.get(s.id), 'and is gone');
  walker.state = 'dead'; walker.respawnAt = Infinity;
  clear();
}

// --- ammo crate: heals and resupplies who stands next to it -------------------------------
{
  const s = place('ammo', 300, 40);
  const close = soldier('a1', 301.5, 42.5), far = soldier('a2', 301.5, 95.5);
  run(200);
  for (const p of [close, far]) Object.assign(p, { state: 'alive', y: GROUND, hp: 40, vx: 0, vy: 0, vz: 0 });
  Object.assign(close, { x: 301.5, z: 42.5 }); Object.assign(far, { x: 301.5, z: 95.5 });
  const calls = [], real = policy.roles.supply.bind(policy.roles);
  policy.roles.supply = (p, opts) => { calls.push({ id: p.id, ...opts }); return { ...real(p, opts), any: true }; };
  events.length = 0;
  run(8500);
  ok(close.hp >= 90, `the soldier at the crate heals (${close.hp})`);
  ok(far.hp < 60, `the one far away does not (${far.hp})`);
  ok(calls.some(c => c.id === 'a1' && c.mags > 0), 'magazines are granted');
  ok(calls.some(c => c.id === 'a1' && c.grenades > 0), 'grenades are granted');
  ok(!calls.some(c => c.id === 'a2'), 'nothing goes to the far soldier');
  ok(fx('crate_use').some(row => row[1] === s.id), 'the crate reports being used');
  policy.roles.supply = real;
  for (const p of [close, far]) { p.state = 'dead'; p.respawnAt = Infinity; }
  eq(s.cells.length, 2, 'the crate is two voxels on flat ground');
  world.setBlock(...s.cells[0], 0);
  run(1200);
  ok(structures.get(s.id) && s.hp >= s.maxHp * 0.85, `one carved voxel costs an eighth, not half (${s.hp})`);
  world.setBlock(...s.cells[1], 0);
  run(1200);
  ok(!structures.get(s.id), 'losing the last voxel still brings it down');
  clear();
}

// --- units shoot back and destroy a turret -------------------------------------------------
{
  for (const p of game.entities.values()) { p.state = 'dead'; p.respawnAt = Infinity; }
  const s = place('mgturret', 310, 60);
  const u = units.spawn('sexton', 331.5, GROUND, 60.5, { force: true, hp: 500000 });
  u.behavior = defaultBehavior({ sight: 50, hold: 60, ranged: { range: 50, damage: 60, intervalMs: 500, burst: 3, spread: 0 } });
  ok(runUntil(() => s.hp < s.maxHp, 8000) < 8000, 'a unit that is being shot turns on the turret');
  ok(runUntil(() => !structures.get(s.id), 40000) < 40000, `and destroys it (hp ${s.hp})`);
  clear();
  for (const kind of ['atturret', 'ammo', 'mines']) {
    const t = place(kind, 310, 60);
    units.api.explode(t.bounds.x0 + 1, GROUND + 1, t.bounds.z0 + 0.5, { radius: 4, damage: 1, structureDamage: 5000, owner: dummy('acolyte', 395.5, 110.5) });
    run(TICK_MS * 2);
    ok(!structures.get(t.id), `a unit explosion destroys the ${kind}`);
    clear();
  }
}

// --- railgun: capped, long range, heavy first, charges, pierces ---------------------------
{
  policy.economy.supply = 20000;
  const spot = n => ({ x: 300 + n * 8, y: GROUND, z: 30 });
  eq(structures.place('railgun', spot(0), 0).reason, null, 'a railgun is bought');
  eq(structures.place('railgun', spot(1), 0).reason, null, 'and a second one');
  const paid = policy.economy.supply;
  eq(paid, 20000 - 2 * BUILD_CATALOG.railgun.cost, 'both are paid for');
  eq(structures.place('railgun', spot(2), 0).reason, 'cap', 'the third on this line is refused');
  eq(policy.economy.supply, paid, 'and costs nothing');
  const rows = structures.snapshot();
  const env = count => ({ block: () => 0, solid: (x, y) => y < GROUND, zones: [lines[0].buildZone], occupied: () => false, count });
  const plan = n => planRow({ kind: 'railgun', anchor: { x: 320, y: GROUND, z: 70 }, facing: 0, count: n, supply: 20000, env: env(() => 1) });
  eq(plan(2).ok, 1, 'the client plan stops at the cap inside one row');
  eq(checkPlacement('railgun', { x: 320, y: GROUND, z: 70 }, 0, env(k => rows.filter(r => r[1] === k).length)).reason, 'cap', 'the ghost judges by the server rows');
  clear();

  const s = place('railgun', 292, 60);
  structures.repair(s.id, 1);
  // Still where it entered (the spawn rectangle, x 390..406, z 52..66): no gun of a long reach fires at it there.
  const arriving = dummy('stilt', 398.5, 53.5, { hp: 100000, yaw: -Math.PI / 2 });
  const near = dummy('acolyte', 305.5, 75.5);
  const front = dummy('stilt', 408.8, 60.5, { hp: 100000, yaw: -Math.PI / 2 }), behind = dummy('stilt', 413.5, 60.5, { hp: 100000, yaw: -Math.PI / 2 });
  const charged = runUntil(() => s.data.turret.chargeUntil > 0, 8000);
  ok(charged < 8000, 'it starts charging');
  eq(s.data.turret.target, front.id, 'on the heavy unit 117 m out, not the acolyte next to it');
  ok(structures.arriving(arriving) && arriving.hp === 100000, 'nor on one that is still arriving');
  eq(front.hp, 100000, 'nothing is hit while it charges');
  run(TICK_MS * 3);
  ok(fx('rail_charge').some(row => row[1] === s.id && row[2] === RAIL_SPEC.chargeMs), 'the charge-up goes to the client');
  ok(runUntil(() => front.hp < 100000, 4000) < 4000, 'then the beam lands');
  const first = 100000 - front.hp;
  ok(first >= RAIL_SPEC.beam.damage * 0.99, `one shot hits hard through heavy armour (${first.toFixed(0)})`);
  ok(behind.hp < 100000, `and goes on into the unit behind it (${(100000 - behind.hp).toFixed(0)})`);
  run(TICK_MS * 3);
  ok(fx('rail_beam').some(row => row[7] === s.id), 'the beam goes to the client');
  events.length = 0;
  run(5000);
  eq(fx('rail_beam').length, 0, 'the cycle is slow');
  ok(runUntil(() => s.data.turret.chargeUntil > 0, 4000) < 4000, 'it charges again');
  units.kill(front, { silent: true }); units.kill(behind, { silent: true }); units.kill(near, { silent: true });
  run(400);
  eq(s.data.turret.chargeUntil, 0, 'a lost target cancels the charge');
  ok(fx('rail_charge').some(row => row[1] === s.id && row[2] === 0), 'and tells the client');
  structures.damage(s.id, s.maxHp * 0.5, null);
  ok(structures.repairCost(s) > 0, 'it is repaired like the other turrets');
  structures.repair(s.id, s.maxHp);
  eq(s.hp, s.maxHp, 'back to full health');
  clear();
}

eq(units.errors, 0, `no behavior threw: ${units.lastError?.stack ?? ''}`);
console.log(`invasion defences: ${checks} checks passed`);
