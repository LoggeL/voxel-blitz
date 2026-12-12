// Isolated local game test. IPC sets the starting positions and scenery only.
// The normal client sends every seat change, movement and braking input.
import assert from 'node:assert/strict';
import { DUST_CRATE } from '../../shared/worlddata.js';
import { humanPlayer, serveEngineCommands } from './engine-fixture.mjs';

const origin = { x: 172.5, y: 35.02, z: 384.5, yaw: -Math.PI / 2 };
const crate = [225, 31, 384];
let tank;

function state(engine) {
  const player = humanPlayer(engine);
  const { x, y, z, speed, yaw, yawRate, leftTrackSpeed, rightTrackSpeed } = tank;
  return { time: engine.now, phase: engine.mode.phase, id: tank.id, seat: player.vehicleSeatId,
    x, y, z, speed, yaw, yawRate, leftTrackSpeed, rightTrackSpeed,
    crate: engine.world.getBlock(...crate), revision: engine.blockRevision };
}

serveEngineCommands({
  stage(engine) {
    const player = humanPlayer(engine);
    assert.equal(engine.mode.mode, 'conquest');
    assert.equal(player.state, 'alive');
    const team = engine.mode.teamFor(player);
    tank = engine.vehicles.vehicles.get(team + '-tank');
    assert.ok(tank && !tank.occupantId, 'a friendly empty tank is required');
    // Place an empty production hull on the central Frontier road, facing
    // downhill, and its prospective driver alongside the open lane.
    Object.assign(tank, origin, { turretYaw: origin.yaw, turretPitch: 0 });
    for (const mount of tank.mounts) mount.yaw = origin.yaw;
    const floor = engine.vehicles.placement(tank, tank.x, tank.z);
    assert.ok(Number.isFinite(floor), 'Frontier road supports the vehicle');
    tank.y = floor;
    tank.sleepRevision = null;
    Object.assign(player, origin, { y: floor + 0.1, z: origin.z + 3.6,
      vx: 0, vy: 0, vz: 0, input: null, grounded: true });
    assert.equal(engine.world.getBlock(...crate), 0);
    engine.world.setBlock(...crate, DUST_CRATE);
    engine.pushBlockDelta(...crate, DUST_CRATE);
    return { ...state(engine), cratePos: crate };
  },
  state,
});

await import('../../server/index.js');
