// Vehicles on shaped cells (docs/voxel-shapes.md): hull queries read whole
// cells, so shapes change nothing for a hull; bodies on foot (bumper push, pad
// nudge, dismount) stand in the carved part of a cell.
import assert from 'node:assert/strict';
import { GameEngine } from '../server/game.js';
import { VehicleSystem } from '../server/sim/vehicles.js';
import { playerHullContact, vehiclePlayerPush } from '../shared/player-vehicle-collision.js';
import { boxCollides } from '../shared/player-movement.js';
import { raycastVoxels } from '../shared/raycast.js';
import { STONE } from '../shared/world/blocks.js';
import { shapeFromBoxes } from '../shared/world/voxel-shapes.js';

// 0.25 m of a cell: a slab on its floor, or a wall along its low-z face.
const SLAB = shapeFromBoxes([[0, 0, 0, 4, 1, 4, STONE]]);
const WALL = shapeFromBoxes([[0, 0, 0, 4, 4, 1, STONE]]);

/** Cells [x, y, z] of an inclusive box. */
function box(x0, x1, y0, y1, z0, z1) {
  const cells = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) cells.push(`${x},${y},${z}`);
  return cells;
}
/** A stone floor at y = 0 plus `cells`, shaped as `shape` (null: the same cells whole, as before shapes). */
function worldWith(cells = [], shape = null) {
  const solid = new Set(cells);
  return { dimensions: { sx: 128, sy: 32, sz: 128 },
    getBlock: (x, y, z) => (y === 0 || solid.has(`${x},${y},${z}`) ? STONE : 0),
    shapeAt: (x, y, z) => (shape && solid.has(`${x},${y},${z}`) ? shape : null),
    get hasShapes() { return !!shape && solid.size > 0; },
    findSpawns: () => [{ x: 70, y: 1, z: 70 }], setBlock() {} };
}
function match(world, vehicle = { y: 1, z: 20 }) {
  const game = new GameEngine({ mode: 'conquest', world, mapMeta: {
    id: 'frontier', dimensions: world.dimensions,
    spawns: { conquest: { alpha: [{ x: 70, y: 1, z: 70 }], bravo: [{ x: 90, y: 1, z: 70 }] } },
    conquest: { flags: [], bases: {}, vehicleSpawns: [{ id: 'v', type: 'jeep', team: 'alpha', x: 20, yaw: 0, ...vehicle }] },
  }, broadcast() {} });
  for (const id of ['driver', 'enemy', 'friend']) game.addClient(id, id);
  const [driver, , friend] = ['driver', 'enemy', 'friend'].map(id => game.entities.get(id));
  assert.equal(driver.team, friend.team);
  for (const p of game.entities.values()) Object.assign(p, { input: { keys: {}, yaw: 0, pitch: 0 }, grounded: true, spawnProtected: false, spawnProtectedUntil: 0 });
  return { game, driver, friend, system: game.vehicles, v: game.vehicles.vehicles.get('v') };
}
const place = (p, x, y, z) => Object.assign(p, { x, y, z, vx: 0, vy: 0, vz: 0 });

// Hull queries (ground, placement, clearHull on the ground and in the air) are
// identical with and without shapes.
{
  const cells = [...box(18, 22, 1, 3, 17, 17), ...box(15, 17, 1, 1, 18, 22), ...box(23, 23, 2, 2, 20, 20)];
  const spawns = ['jeep', 'tank', 'helicopter'].map((type, i) => ({ id: type, type, team: 'alpha', x: 90 + i * 12, y: 1, z: 90, yaw: 0 }));
  const read = shape => {
    const system = new VehicleSystem({ entities: new Map(), world: worldWith(cells, shape),
      mapMeta: { conquest: { vehicleSpawns: spawns } }, mode: { canFire: () => true } });
    const out = [];
    for (let x = 14; x <= 26; x += 0.9) for (let z = 13; z <= 27; z += 0.9) {
      out.push(system.ground(x, z, 1, 1), system.ground(x, z, 3.5, 1.5));
      for (const { id } of spawns) for (const yaw of [0, 0.7, Math.PI / 2]) {
        const v = system.vehicles.get(id);
        Object.assign(v, { y: 1, yaw });
        out.push(system.clearHull(v, x, 1, z, yaw), system.clearHull(v, x, 2.4, z, yaw), system.placement(v, x, z));
      }
    }
    return out;
  };
  const whole = read(null);
  assert(whole.includes(false) && whole.includes(true) && whole.includes(2), 'the poses meet the authored cells');
  assert.deepEqual(read(SLAB), whole);
  assert.deepEqual(read(WALL), whole);
}

// Bumper into a body that stands in the carved part of a wall's cell: the hull
// gets exactly as far as with nobody there, and the body ends up unharmed.
{
  const drive = (shape, body) => {
    const m = match(worldWith(box(18, 22, 1, 3, 17, 17), shape));
    place(m.driver, m.v.x, m.v.y, m.v.z);
    assert(m.system.enter(m.driver, 'v'));
    m.driver.input = { keys: {}, vehicleThrottle: 1, vehicleBrake: 0, yaw: 0, pitch: 0 };
    Object.assign(m.v, { z: 20.78, speed: 2 });
    place(m.friend, body ? 20 : 60, 1, body ? 18.321 : 60);
    for (let i = 0; i < 120; i++) m.system.step(1 / 60);
    return m;
  };
  const alone = drive(WALL, false), pushed = drive(WALL, true), whole = drive(null, true);
  assert(Math.abs(pushed.v.z - alone.v.z) < 0.02, `the body in the carved part does not hold the hull: ${pushed.v.z} vs ${alone.v.z}`);
  assert(pushed.friend.z < 17.75 && pushed.friend.z >= 17.57, `pushed into the cell: ${pushed.friend.z}`);
  assert.equal(playerHullContact(pushed.friend, pushed.v), null);
  assert.equal(boxCollides(pushed.game.solidAt, pushed.friend.x, pushed.friend.y, pushed.friend.z), false);
  assert.equal(pushed.friend.hp, 100);
  assert(whole.v.z > alone.v.z + 0.5, 'control: with whole cells the same body is pinned and stops the hull early');
}

// A body on a quarter slab is pushed and nudged off a pad exactly like one on
// open ground.
{
  const field = box(14, 26, 1, 1, 12, 26);
  const open = match(worldWith()), slab = match(worldWith(field, SLAB), { y: 1.25, z: 20 }), whole = match(worldWith(field), { y: 1.25, z: 20 });
  const push = (m, y) => {
    Object.assign(m.v, { y, z: 20 });
    place(m.friend, 20.1, y, 17.7);
    return vehiclePlayerPush(m.friend, m.v, m.system.bodySolidAt, [m.v]);
  };
  const a = push(open, 1), b = push(slab, 1.25);
  assert.equal(a.blocked, false);
  assert.equal(b.blocked, false);
  assert.deepEqual([b.position.x, b.position.z], [a.position.x, a.position.z]);
  assert.equal(push(whole, 1.25).blocked, true, 'control: whole cells block the same push');
  for (const m of [slab, whole]) {
    place(m.friend, 20.1, 1.25, 18.2);
    m.system.nudgeFromPad(m.v, m.v.spawn);
  }
  assert.equal(playerHullContact(slab.friend, { ...slab.v, ...slab.v.spawn }), null, 'nudged off the pad');
  assert.deepEqual([whole.friend.x, whole.friend.z], [20.1, 18.2], 'control: no nudge out of whole cells');
}

// Dismounting: a body fits the carved part of a cell and lands on the real top.
{
  const m = match(worldWith(box(18, 22, 1, 3, 17, 17), WALL));
  assert.equal(m.system.bodyClear(20.5, 1, 17.65), true);
  assert.equal(m.system.bodyClear(20.5, 1, 17.5), false, 'the wall itself is still in the way');
  const field = box(12, 28, 1, 1, 12, 28);
  const exitY = shape => {
    const f = match(worldWith(field, shape), { y: 2, z: 20 });
    place(f.driver, f.v.x, f.v.y, f.v.z);
    assert(f.system.enter(f.driver, 'v'));
    assert(f.system.exit(f.driver));
    assert.equal(f.driver.ghostVehicleId ?? null, null, 'a free spot, not the forced eject');
    assert.equal(boxCollides(f.game.solidAt, f.driver.x, f.driver.y, f.driver.z), false);
    return f.driver.y;
  };
  assert.equal(exitY(SLAB), 1.25);
  assert.equal(exitY(null), 2);
}

// The fallback combat context (no engine contexts) carries the shapes too.
{
  const system = new VehicleSystem({ entities: new Map(), world: worldWith(box(20, 20, 1, 1, 17, 17), WALL),
    mapMeta: { conquest: { vehicleSpawns: [] } }, mode: { canFire: () => true } });
  const ctx = system.combatContext();
  assert.equal(ctx.getBlock.shapeAt(20, 1, 17), WALL);
  assert.equal(ctx.getBlock.hasShapes(), true);
  assert.equal(raycastVoxels(ctx.solidAt, 19, 1.5, 17.7, 1, 0, 0, 3), null, 'a ray passes the carved part');
  assert(raycastVoxels(ctx.solidAt, 19, 1.5, 17.1, 1, 0, 0, 3), 'and hits the wall');
}

console.log('Vehicles on shaped cells: whole-cell hulls, bumper push, pad nudge, dismount and fallback context passed');
