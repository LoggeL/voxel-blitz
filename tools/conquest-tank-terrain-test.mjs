// Real vehicle, block delta and structure systems on a small flat Conquest map.
import assert from 'node:assert/strict';
import { GameEngine } from '../server/game.js';
import { SMOOTH_HULL_RULES } from '../server/sim/vehicle-ground.js';
import { VEHICLE_RAM, vehicleDef } from '../shared/vehicle-defs.js';
import { GroundField, GROUND_UNIT } from '../shared/world/ground-field.js';
import { AIR, BRICK, CONCRETE, CORRUGATED_STEEL, DUST_CRATE, GLASS, PLANK, STONE, TIMBER } from '../shared/world/blocks.js';

function scene({ x = 48, z = 48, speed = 0, flags = [], bases = {}, build, structural = false, broadcast = () => {} } = {}) {
  const dimensions = { sx: 96, sy: 24, sz: 96 };
  const { sx, sy, sz } = dimensions;
  const blocks = new Uint16Array(sx * sy * sz);
  blocks.fill(STONE, 0, sx * sz);
  const index = (x, y, z) => (y * sz + z) * sx + x;
  const get = (x, y, z) => x >= 0 && x < sx && y >= 0 && y < sy && z >= 0 && z < sz ? blocks[index(x, y, z)] : AIR;
  const set = (x, y, z, value) => {
    const i = index(x, y, z), before = blocks[i];
    blocks[i] = value;
    if (value !== before) world.onBlockChange?.(x, y, z, before, value);
  };
  const home = { x: 70, y: 1, z: 70 };
  const world = { dimensions, onBlockChange: null, findSpawns: () => [home], getBlock: get, setBlock: set };
  build?.(set);
  const game = new GameEngine({ mode: 'conquest', world, structural, broadcast, mapMeta: {
    id: 'frontier', dimensions, spawns: { conquest: { alpha: [home], bravo: [{ x: 20, y: 1, z: 20 }] } },
    conquest: { bases, flags, vehicleSpawns: [{ id: 'tank', type: 'tank', team: 'alpha', x, y: 1, z, yaw: 0 }] },
  } });
  game.addClient('driver', 'driver');
  const driver = game.entities.get('driver'), vs = game.vehicles, tank = vs.vehicles.get('tank');
  Object.assign(driver, { x, y: 1, z, hp: 100, spawnProtectedUntil: 0, input: { keys: {}, yaw: 0, pitch: 0 } });
  assert(vs.enter(driver, 'tank'));
  tank.speed = speed;
  const drive = (throttle = 1, brake = 0, steer = 0) => {
    Object.assign(driver.input, { vehicleThrottle: throttle, vehicleBrake: brake, vehicleSteer: steer });
  };
  drive();
  const run = (ticks, hz = 60) => {
    for (let i = 0; i < ticks; i++) {
      game.now += 1000 / hz;
      const before = game.blockRevision;
      vs.step(1 / hz);
      assert(game.blockRevision - before <= VEHICLE_RAM.tank.perTick, 'all contacts share one server tick cap');
      assert(Math.abs((tank.leftTrackSpeed + tank.rightTrackSpeed) * 0.5 - tank.speed) < 1e-6,
        'the last substep reports the post-contact speed on both tracks');
      if (structural) game.structure.step();
    }
  };
  return { game, driver, vs, tank, get, set, index, drive, run };
}

// On a level lattice, the low end of a pitched hull is exactly half its
// length times sin(pitch) below the centre, even at oblique headings.
{
  const { game, vs, tank, get, set } = scene({ x: 48.4, z: 48.5 });
  const { sx, sz } = game.world.dimensions, width = sx + 1;
  const field = new GroundField({ sx, sz, width, top: new Uint8Array(sx * sz),
    smooth: new Uint8Array(sx * sz).fill(1), H: new Uint16Array(width * (sz + 1)).fill(GROUND_UNIT) }, get);
  game.world.groundField = () => field;
  const { halfLength } = vehicleDef(tank).collider;
  const clear = () => vs.clearHull(tank, tank.x, tank.y, tank.z);
  for (const yaw of [0, 0.19, Math.PI / 4, Math.PI / 2]) for (const pitch of [-0.27, 0.01, 0.27]) {
    const rest = 1 + halfLength * Math.abs(Math.sin(pitch)), contact = rest - SMOOTH_HULL_RULES.overlap;
    Object.assign(tank, { yaw, pitch, y: contact - 1e-10 });
    assert(!clear(), 'a small penetration beyond the tolerance blocks the turn');
    tank.y = contact + 1e-10;
    assert(clear(), 'the clipped footprint clears the floor just inside the tolerance');
    assert(Math.abs(vs.placement(tank, tank.x, tank.z) - rest) < 1e-10);
    set(48, 2, 48, STONE);
    assert(!clear(), 'a new obstruction is visible at an unchanged pose');
    set(48, 2, 48, AIR);
    assert(clear(), 'removing the obstruction restores clearance immediately');
  }
}

// Loose low pieces no longer jack the entire chassis up by a metre.
for (const material of [DUST_CRATE, TIMBER, GLASS, BRICK]) {
  const s = scene({ speed: 9 });
  s.set(48, 1, 43, material);
  const before = s.game.blockRevision;
  s.run(18);
  assert.equal(s.tank.y, 1);
  assert(s.tank.z < 46, 'the hull rolls over the tile');
  assert.equal(s.get(48, 1, 43), AIR);
  assert.equal(s.game.blockRevision, before + 1);
  assert.deepEqual(s.game.tickBlocks, [{ i: s.index(48, 1, 43), v: AIR }]);
  assert(s.game.changedBlocks.has(s.index(48, 1, 43)), 'navigation sees the edit');
  assert.equal(s.game.tickEvents.filter(e => e.kind === 'block' && e.from === material).length, 1);
}

// Verify the actual engine broadcast too, after each tick's buffers clear.
{
  const deltas = [], effects = [];
  const s = scene({ speed: 9, broadcast(snapshot) {
    deltas.push(...snapshot.blocks);
    effects.push(...snapshot.events.filter(e => e.kind === 'block'));
  } });
  s.set(48, 1, 43, DUST_CRATE);
  for (let i = 0; i < 24; i++) s.game.step(1000 / 60);
  assert.deepEqual(deltas, [{ i: s.index(48, 1, 43), v: AIR }]);
  assert.deepEqual(effects.map(e => [e.x, e.y, e.z, e.from, e.v]), [[48, 1, 43, DUST_CRATE, AIR]]);
  assert.equal(s.game.tickBlocks.length, 0);
}

// Steps, continuous decks and unsupported bridge planks are still driveable.
for (const [material, depth] of [[STONE, 1], [PLANK, 3], [TIMBER, 1]]) {
  const s = scene({ speed: 9 });
  for (let x = 43; x <= 52; x++) for (let z = 44 - depth; z <= 43; z++) {
    if (material === TIMBER) s.set(x, 0, z, AIR);
    s.set(x, 1, z, material);
  }
  s.run(16);
  assert.equal(s.tank.y, 2, 'the chassis rides on the step');
  assert.equal(s.game.tickBlocks.length, 0, 'floor intact');
}

// A rolling turn can climb a low kerb. A taller wall still vetoes the turn.
{
  const s = scene({ x: 48.04, speed: 3 });
  s.set(50, 1, 45, DUST_CRATE);
  s.drive(1, 0, 1);
  s.run(12);
  assert.equal(s.tank.y, 1, 'a crate swept by the turning corner does not lift the hull');
  assert.equal(s.get(50, 1, 45), AIR);
  assert.equal(s.game.tickBlocks.length, 1, 'turn and forward sweeps share the removal');
}
for (const height of [1, 2]) {
  const s = scene({ x: 48.04, speed: 2 });
  for (let z = 39; z <= 53; z++) for (let y = 1; y <= height; y++) s.set(50, y, z, CONCRETE);
  s.drive(1, 0, 1);
  s.run(16);
  assert.equal(s.tank.y, height === 1 ? 2 : 1);
  assert.equal(Math.abs(s.tank.yaw) > 0.05, height === 1);
  assert(s.vs.clearHull(s.tank, s.tank.x, s.tank.y, s.tank.z));
}

// A hard pillar no longer prevents shattering the adjacent window.
{
  const s = scene({ speed: 8 });
  for (let y = 1; y <= 3; y++) {
    s.set(46, y, 43, CONCRETE);
    s.set(47, y, 43, GLASS);
    s.set(47, y, 42, GLASS);
  }
  s.run(70);
  assert.equal(s.game.tickBlocks.length, 3);
  assert.equal(s.get(46, 2, 43), CONCRETE);
  assert.equal(s.get(47, 2, 43), AIR);
  assert.equal(s.get(47, 2, 42), GLASS, 'no clearing through the obstruction');
  assert(s.tank.z >= 46.6 - 1e-6 && s.tank.speed <= 0.1);
}
{
  const s = scene({ speed: 10 });
  for (let x = 47; x <= 52; x++) for (let z = 40; z <= 43; z++) s.set(x, 1, z, PLANK);
  for (let y = 1; y <= 3; y++) s.set(46, y, 43, CONCRETE);
  s.run(75);
  assert.equal(s.game.tickBlocks.length, 0, 'a solid post does not turn its neighbouring deck into debris');
}

// Deliberate pressure at rest is time-based and restricted to soft material.
const fence = material => set => { for (let y = 1; y <= 3; y++) set(48, y, 43, material); };
for (const hz of [30, 60, 120]) {
  const s = scene({ z: 46.6, build: fence(TIMBER) });
  s.run(hz / 2, hz);
  assert.equal(s.game.tickBlocks.length, 0);
  s.run(hz / 5, hz);
  assert.equal(s.game.tickBlocks.length, 3, 'steady push clears a timber post');
  assert(s.tank.z < 46.6 && s.tank.speed < 1, 'no stored launch speed');
}
for (const material of [CORRUGATED_STEEL, BRICK, CONCRETE]) {
  const s = scene({ z: 46.6, build: fence(material) });
  s.run(100);
  assert.equal(s.game.tickBlocks.length, 0);
}
{
  const s = scene({ z: 46.4 });
  s.set(48, 1, 49, GLASS);
  s.set(48, 2, 49, GLASS);
  s.drive(0);
  s.run(45);
  s.drive(-0.2);
  s.run(45);
  assert.equal(s.game.tickBlocks.length, 0, 'idle and a light touch do not clear a fence');
  s.drive(-1);
  s.run(25);
  assert.equal(s.game.tickBlocks.length, 2, 'deliberate reverse works as well');
}
for (const interrupt of ['brake', 'release', 'seat']) {
  const s = scene({ z: 46.6, build: fence(TIMBER) });
  s.run(26);
  if (interrupt === 'seat') {
    assert(s.vs.switchSeat(s.driver, 'commander'));
    assert(s.vs.switchSeat(s.driver, 'driver'));
  } else {
    s.drive(interrupt === 'release' ? 0 : 1, interrupt === 'brake' ? 1 : 0);
    s.run(3);
  }
  s.drive();
  s.run(20);
  assert.equal(s.game.tickBlocks.length, 0, 'interrupted pressure resets on ' + interrupt);
}

for (const guarded of [
  { flags: [{ id: 'A', x: 48, y: 1, z: 43, radius: 10 }] },
  { bases: { alpha: { x: 48, y: 1, z: 43, radius: 10 } } },
]) {
  const s = scene({ ...guarded, speed: 9, build: fence(TIMBER) });
  s.run(100);
  assert.equal(s.game.tickBlocks.length, 0);
  assert.equal(s.get(48, 2, 43), TIMBER);
}
{
  const s = scene({ speed: 9, build: fence(TIMBER) });
  s.game.mode.policy.phase = 'post';
  s.run(70);
  assert.equal(s.game.tickBlocks.length, 0, 'world edits are gated by live play');
}
{
  const s = scene({ speed: 10 });
  for (let x = 46; x <= 49; x++) for (let y = 1; y <= 3; y++) s.set(x, y, 43, PLANK);
  s.run(1, 4);
  assert.equal(s.game.tickBlocks.length, VEHICLE_RAM.tank.perTick);
  assert(s.tank.z >= 46.6 - 1e-6, 'a capped break waits for the remaining cells');
  s.run(1);
  assert.equal(s.game.tickBlocks.length, 12);
  assert.equal(new Set(s.game.tickBlocks.map(b => b.i)).size, 12, 'no repeat deltas across server ticks');
}

// The ordinary support pass, not the vehicle, removes the unsupported beam.
{
  const s = scene({ speed: 8, structural: true, build(set) {
    for (let y = 1; y <= 4; y++) set(48, y, 43, TIMBER);
    for (let x = 46; x <= 50; x++) set(x, 5, 43, PLANK);
  } });
  assert(s.game.structure.idle);
  s.run(18);
  assert.equal(s.get(48, 2, 43), AIR);
  assert.equal(s.get(48, 5, 43), PLANK, 'warning precedes the fall');
  s.run(140);
  assert.equal(s.get(48, 5, 43), AIR);
  const events = s.game.tickEvents.map(e => e.kind);
  for (const kind of ['creak', 'collapse', 'collapseLand']) assert(events.includes(kind), kind);
  assert(s.game.structure.idle);
}

console.log('Tank terrain: loose debris, raised decks, rolling turn, mixed contacts, pressure, guard zones and structural collapse passed');
