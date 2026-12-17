// Invasion vehicles on a synthetic map: the motor pool grows with the waves and
// follows the lines, hull weapons hurt units through the unit damage pipeline,
// small units are run over, big ones are rammed, units hurt hulls.
//   node tools/invasion/vehicles-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { fireMountedRay } from '../../server/sim/combat.js';
import { stepUnitContacts } from '../../server/sim/vehicles-invasion.js';
import { MOTOR_POOL, padServes } from '../../server/modes/conquest/invasion/vehicles.js';
import { VEHICLE_WEAPONS } from '../../shared/vehicle-defs.js';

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
  vehiclePads: [pad(n, 'tank', x - 20, 40), pad(n, 'jeep', x - 20, 100), pad(n, 'jeep_at', x - 30, 114), pad(n, 'helicopter', x - 44, 20)],
});
const lines = [lineRow(1, 'E', 300), lineRow(2, 'D', 190), lineRow(3, 'C', 80)];
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 70), radius: 12, home: 'alpha', spawns: ring(x - 25, 70) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 70), bravo: ring(400, 70) } },
  invasion: { lines, forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 80), flagRow('D', 190), flagRow('E', 300)] },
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
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world: makeWorld(),
  broadcast: snap => { events.push(...snap.events); } });
const policy = game.mode.policy, units = policy.units, vehicles = game.vehicles;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const live = id => { const v = vehicles.vehicles.get(id); return !!v && v.hp > 0 && !v.padInactive; };
const build = wave => { policy.waves.wave = wave - 1; policy.waves.phase = 'build'; policy.waves.phaseEndsAt = 1e15; run(1200); };

run(600);
policy.waves.phaseEndsAt = 1e15;
game.addClient('h1', 'h1');
const driver = game.entities.get('h1');
const stand = (x, z) => Object.assign(driver, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
stand(20, 130);

// --- the pool grows with the waves ----------------------------------------------------
{
  run(1200);
  for (const n of [1, 2, 3]) {
    for (const type of Object.keys(MOTOR_POOL)) ok(vehicles.vehicles.has(`line${n}-${type}`), `line ${n} has a ${type} pad`);
    ok(live(`line${n}-jeep`) && live(`line${n}-jeep_at`), `line ${n} serves jeeps from the start`);
    for (const type of ['tank', 'helicopter', 'aa', 'artillery']) ok(!live(`line${n}-${type}`), `line ${n}: no ${type} before its wave`);
  }
  build(2);
  ok(!live('line1-tank'), 'no tank before wave 2');
  build(3);
  ok(live('line1-tank'), 'the tank arrives for wave 3');
  ok(fx('motor').some(row => row[1] === 'tank'), 'the arrival is announced');
  ok(!live('line2-tank') && !live('line1-helicopter'), 'front line only, and no helicopter yet');
  build(5);
  ok(live('line1-helicopter') && !live('line1-aa'), 'helicopter for wave 5');
  build(MOTOR_POOL.aa.wave);
  ok(live('line1-aa') && !live('line1-artillery'), 'anti-air with the first heavy flyers');
  build(9);
  ok(live('line1-artillery'), 'rocket truck for wave 9');
  eq(padServes('tank', { n: 2, state: 'lost' }, 2, 12), false, 'a lost line serves nothing');
}

// --- pads follow their line -----------------------------------------------------------
{
  const jeep = vehicles.vehicles.get('line1-jeep');
  stand(jeep.x, jeep.z + 2.2);
  ok(vehicles.enter(driver, jeep.id), 'a defender boards the line 1 jeep');
  policy.lines.setFront(2);
  run(2000);
  ok(live('line1-tank'), 'a lost line leaves a moment to drive its hulls out');
  ok(live('line2-tank'), 'the heavy hulls move to the new front');
  run(17000);
  for (const type of ['tank', 'jeep_at', 'aa', 'artillery']) ok(!live(`line1-${type}`), `line 1 lost: the ${type} pad went quiet`);
  ok(live(jeep.id), 'a crewed hull stays');
  vehicles.damage(jeep.id, 99999, null, { cls: 'collision' });
  run(20000);
  ok(!live(jeep.id), 'a lost pad does not respawn its hull');
  stand(20, 130);
  policy.lines.setFront(1);
  run(2500);
  for (const type of ['tank', 'jeep', 'jeep_at']) ok(live(`line1-${type}`), `line 1 reclaimed: the ${type} is back`);
  run(17000);
  ok(!live('line2-tank'), 'the tank left line 2 when the front moved back east');
}

// --- hull weapons against units -------------------------------------------------------
const frozen = (type, x, z, opts = {}) => {
  const u = units.spawn(type, x, opts.y ?? GROUND, z, { yaw: Math.PI / 2, force: true });
  u.behavior = {};
  return u;
};
const clearUnits = () => { for (const u of units.list()) units.kill(u, { silent: true }); };
const shoot = (weapon, u, y = 1.4) => {
  const before = u.hp;
  const shot = game.projectiles.launchVehicleProjectile(driver, { weapon, origin: [u.x - 14, u.y + y, u.z], dir: [1, 0, 0], vehicleId: 'line1-tank' }, game.contexts.projectiles);
  ok(shot, `${weapon} launches`);
  shot.beam = null;
  for (let i = 0; i < 240 && game.projectiles.active.has(shot.id); i++) game.step(TICK_MS);
  return before - u.hp;
};
{
  const u = frozen('abbot', 360.5, 70.5);
  run(200);
  const ap = shoot('tankAP', u);
  ok(ap > 250, `tank AP ignores siege armour (${ap.toFixed(0)})`);
  const tow = shoot('towMissile', u);
  ok(tow > 180, `a TOW ignores siege armour (${tow.toFixed(0)})`);
  const before = u.hp;
  fireMountedRay(driver, [u.x - 14, u.y + 1.4, u.z], [1, 0, 0], VEHICLE_WEAPONS.coaxMG, game.contexts.combat, { vehicleId: 'line1-tank' });
  const mg = before - u.hp;
  ok(mg > 0 && mg < VEHICLE_WEAPONS.coaxMG.damage * 0.2, `the coax is cut by armour (${mg.toFixed(2)})`);
  clearUnits();
}

// --- AA shells burst next to flyers ---------------------------------------------------
{
  const u = frozen('seraph', 330.5, 70.5, { y: 30 });
  run(200);
  const before = u.hp;
  const origin = [u.x - 50, u.y + u.def.height / 2 + u.def.radius + 2, u.z];
  const shell = game.projectiles.launchVehicleProjectile(driver, { weapon: 'flak35', origin, dir: [1, 0, 0], vehicleId: 'line1-tank' }, game.contexts.projectiles);
  ok(shell, 'flak35 launches');
  run(900);
  ok(u.hp < before, `a near miss bursts on a flyer (${(before - u.hp).toFixed(0)})`);
  clearUnits();
}

// --- running over and ramming ---------------------------------------------------------
{
  const jeep = vehicles.vehicles.get('line1-jeep');
  stand(jeep.x, jeep.z + 2.2);
  ok(vehicles.enter(driver, jeep.id), 'the defender drives');
  Object.assign(jeep, { x: 340.5, z: 100.5, yaw: EAST, speed: 14 });
  const mite = frozen('mite', jeep.x + 2.3, jeep.z);
  units.grid.clear(); units.grid.insert(mite);
  let hp = jeep.hp;
  stepUnitContacts(vehicles);
  ok(!mite.alive, 'a mite is run over');
  eq(jeep.hp, hp, 'a mite does not dent the jeep');
  ok(jeep.speed > 10, 'the jeep keeps driving');
  clearUnits();

  const abbot = frozen('abbot', jeep.x + 3.6, jeep.z);
  units.grid.clear(); units.grid.insert(abbot);
  Object.assign(jeep, { speed: 14 });
  hp = jeep.hp;
  const unitHp = abbot.hp;
  stepUnitContacts(vehicles);
  ok(jeep.hp < hp - 60, `ramming an ABBOT hurts the jeep (${(hp - jeep.hp).toFixed(0)})`);
  ok(abbot.alive && abbot.hp < unitHp && abbot.hp > unitHp * 0.7, 'the ABBOT takes a dent');
  ok(jeep.speed < 0, 'the jeep bounces off');
  hp = jeep.hp;
  Object.assign(jeep, { speed: 14 });
  stepUnitContacts(vehicles);
  eq(jeep.hp, hp, 'one blow per contact, not one per tick');
  ok(jeep.speed <= 0, 'it cannot drive through');
  clearUnits();
}

// --- units against hulls --------------------------------------------------------------
{
  const jeep = vehicles.vehicles.get('line1-jeep');
  Object.assign(jeep, { x: 340.5, z: 100.5, speed: 0, hp: 320 });
  const u = frozen('acolyte', jeep.x + 12, jeep.z);
  vehicles.exit(driver);
  stand(20, 130);
  units.api.hitscan(u, { from: [u.x, jeep.y + 0.7, u.z], to: [jeep.x, jeep.y + 0.7, jeep.z], damage: 40 });
  ok(jeep.hp < 320, 'rifle bolts hurt a jeep');
  const tank = vehicles.vehicles.get('line1-tank'), full = tank.hp;
  units.api.explode(tank.x, tank.y + 1, tank.z + 2.6, { radius: 5, damage: 120, owner: u });
  ok(tank.hp < full, 'a unit rocket hurts the tank');
  clearUnits();
}

// --- own walls stop a tank ------------------------------------------------------------
{
  const tank = vehicles.vehicles.get('line1-tank');
  const placed = policy.structures.place('wall', { x: 352, y: GROUND, z: 30 }, 1, null, { free: true, instant: true });
  ok(placed.ok, `a wall stands (${placed.reason ?? ''})`);
  run(300);
  const cells = placed.structure.cells.map(([x, y, z]) => [x, y, z, game.world.getBlock(x, y, z)]);
  ok(cells.some(cell => cell[3]), 'the wall has voxels');
  const [x, , z] = cells[0];
  Object.assign(tank, { x: x - 2, z: z + 0.5, yaw: EAST, speed: 12, ramBudget: 40 });
  vehicles.ramVoxels(tank, x - 0.5, z + 0.5, { classes: { brush: 0, wood: 0, thin: 0, masonry: 0 }, armor: 999, perTick: 99, burst: 99, refill: 99 });
  ok(cells.every(([cx, cy, cz, id]) => game.world.getBlock(cx, cy, cz) === id), 'ramming leaves structure voxels alone');
}

eq(units.errors, 0, 'no behavior errors');
console.log(`invasion vehicles: ${checks} checks passed`);
