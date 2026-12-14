// Walking and shooting on the smooth ground (docs/smooth-ground.md): the
// steepest open ramp of each battlefield walked up and down by the authority and
// by client prediction (they must agree, grounded, no jumps, no hops), then a
// shot, a grenade, an AT mine and a squad spawn cell on the same slope.
import assert from 'node:assert/strict';
import { createMapState, deserializeWorld, setBlock as setClientBlock } from '../shared/worlddata.js';
import { AIR, isSolidBlock } from '../shared/world/blocks.js';
import { PHYSICS, boxCollides, findVault } from '../shared/player-movement.js';
import { PRONE } from '../shared/player-stance.js';
import { stepGrenade } from '../shared/grenade-rules.js';
import { placeAtMine, AT_MINE_RULES } from '../shared/at-mine-rules.js';
import { WEAPON_IDS } from '../shared/combatmath.js';
import { GameEngine } from '../server/game.js';
import { PlayerEntity } from '../server/sim/player.js';
import { fireOneShot } from '../server/sim/combat.js';
import { PlayerPhysics } from '../public/js/player-physics.js';

const LENGTH = 9;
const R = Math.SQRT1_2; // unit length: client prediction takes the direction as it is
const DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1], [R, R], [-R, R]];

/** The steepest straight stretch of smooth ground with open air over it. */
function findRamp(world) {
  const field = world.groundField();
  const open = (x, z) => {
    // Every column the body can touch is smooth with three free cells on it.
    for (const dx of [-0.8, 0, 0.8]) {
      for (const dz of [-0.8, 0, 0.8]) {
        const cx = Math.floor(x + dx), cz = Math.floor(z + dz), h = field.topY(cx, cz);
        if (h < 0) return false;
        for (let y = h + 1; y <= h + 4; y++) if (world.getBlock(cx, y, cz) !== AIR) return false;
      }
    }
    return true;
  };
  let best = null;
  for (let z = 60; z < field.sz - 60; z += 3) {
    for (let x = 60; x < field.sx - 60; x += 3) {
      for (const [dx, dz] of DIRECTIONS) {
        const from = field.surfaceY(x + 0.5, z + 0.5), to = field.surfaceY(x + 0.5 + dx * LENGTH, z + 0.5 + dz * LENGTH);
        if (from === null || to === null || !(to - from > (best?.rise ?? 2))) continue;
        let clear = true;
        for (let s = -1; clear && s <= LENGTH + 1; s += 0.5) clear = open(x + 0.5 + dx * s, z + 0.5 + dz * s);
        if (clear) best = { x: x + 0.5, z: z + 0.5, dx, dz, rise: to - from };
      }
    }
  }
  assert.ok(best, 'no open ramp found');
  return best;
}

/** The standing height of a body on the ground at (x, z). */
const standing = (field, x, z) => field.footprintY(x - PHYSICS.halfW + 1e-4, z - PHYSICS.halfW + 1e-4,
  x + PHYSICS.halfW - 1e-4, z + PHYSICS.halfW - 1e-4);

function walk(engine, meta, field, ramp, { uphill, keys = {}, speed }) {
  const dir = uphill ? [ramp.dx, ramp.dz] : [-ramp.dx, -ramp.dz];
  const x = ramp.x + (uphill ? 0 : ramp.dx * LENGTH), z = ramp.z + (uphill ? 0 : ramp.dz * LENGTH);
  const body = engine.entities.get('walker');
  const prone = keys.prone ? 1 : 0;
  Object.assign(body, { x, y: standing(field, x, z), z, vx: 0, vy: 0, vz: 0, grounded: true, vault: null,
    crouch: !!keys.crouch, proneT: prone, deployT: 0 });
  const client = new PlayerPhysics(meta);
  client.pos = { x: body.x, y: body.y, z: body.z };
  client.vel = { x: 0, y: 0, z: 0 };
  client.grounded = true;
  client.proneT = prone;
  client.wantProne = !!keys.prone;
  client._crouching = !!keys.crouch;
  const yaw = Math.atan2(-dir[0], -dir[1]);
  let travelled = 0, previous = { x: body.x, y: body.y, z: body.z };
  for (let tick = 0; travelled < LENGTH - 1 && tick < 60 * 20; tick++) {
    engine.applyInput('walker', { keys: { f: true, ...keys }, yaw, pitch: 0, viewYaw: yaw });
    engine.step(engine.intervalMs);
    if (speed) {
      client.step(engine.intervalMs / 1000, { x: dir[0], z: dir[1] }, speed, false, 0, yaw);
      for (const axis of ['x', 'y', 'z']) {
        assert.ok(Math.abs(client.pos[axis] - body[axis]) < 1e-6,
          `prediction differs on ${axis} at tick ${tick}: ${client.pos[axis]} vs ${body[axis]}`);
      }
      assert.ok(client.grounded, `client airborne at tick ${tick}`);
      assert.equal(client.stepOffset, 0, 'the camera follows a slope without lag');
    }
    assert.ok(body.grounded, `airborne at tick ${tick} (${uphill ? 'up' : 'down'}, ${body.x.toFixed(2)} ${body.y.toFixed(2)})`);
    assert.ok(Math.abs(body.y - standing(field, body.x, body.z)) < 2e-3,
      `feet off the ground by ${(body.y - standing(field, body.x, body.z)).toFixed(4)} at tick ${tick}`);
    const flat = Math.hypot(body.x - previous.x, body.z - previous.z);
    assert.ok(Math.abs(body.y - previous.y) <= flat * 1.5 + 2e-3, `vertical jerk at tick ${tick}`);
    assert.ok((body.y - previous.y) * (uphill ? 1 : -1) >= -2e-3, `bobbing at tick ${tick}`);
    travelled += flat;
    previous = { x: body.x, y: body.y, z: body.z };
  }
  assert.ok(travelled >= LENGTH - 1, `stuck after ${travelled.toFixed(2)} m (${uphill ? 'up' : 'down'})`);
}

/** A crater on the ramp: walk in, jump or vault out, authority and prediction together. */
function crater(engine, meta, world, ramp) {
  const field = world.groundField();
  const cx = Math.floor(ramp.x + ramp.dx * 4.5), cz = Math.floor(ramp.z + ramp.dz * 4.5), dug = [];
  for (let x = cx - 1; x <= cx + 1; x++) {
    for (let z = cz - 1; z <= cz + 1; z++) {
      const y = field.topY(x, z);
      world.setBlock(x, y, z, AIR);
      setClientBlock(x, y, z, AIR);
      dug.push([x, y, z]);
    }
  }
  const body = engine.entities.get('walker');
  Object.assign(body, { x: ramp.x, y: standing(field, ramp.x, ramp.z), z: ramp.z, vx: 0, vy: 0, vz: 0,
    grounded: true, vault: null, crouch: false, proneT: 0, jumpGroundY: undefined });
  const client = new PlayerPhysics(meta);
  client.pos = { x: body.x, y: body.y, z: body.z };
  client.vel = { x: 0, y: 0, z: 0 };
  client.grounded = true;
  const yaw = Math.atan2(-ramp.dx, -ramp.dz), goal = LENGTH - 0.5;
  let along = 0, stalled = 0, jumps = 0;
  for (let tick = 0; along < goal && tick < 60 * 12; tick++) {
    const jump = stalled > 10 && stalled % 20 < 10;
    if (jump && stalled % 20 === 0) jumps++;
    const before = along;
    engine.applyInput('walker', { keys: { f: true, jump }, yaw, pitch: 0, viewYaw: yaw });
    engine.step(engine.intervalMs);
    client.step(engine.intervalMs / 1000, { x: ramp.dx, z: ramp.dz }, PHYSICS.walk, jump, 1, yaw);
    for (const axis of ['x', 'y', 'z']) {
      assert.ok(Math.abs(client.pos[axis] - body[axis]) < 1e-6,
        `crater: prediction differs on ${axis} at tick ${tick}: ${client.pos[axis]} vs ${body[axis]}`);
    }
    assert.ok(!boxCollides(engine.solidAt, body.x, body.y, body.z), `crater: inside matter at tick ${tick}`);
    along = (body.x - ramp.x) * ramp.dx + (body.z - ramp.z) * ramp.dz;
    stalled = along - before < 0.01 ? stalled + 1 : 0;
  }
  assert.ok(along >= goal, `crater: stuck ${along.toFixed(2)} m along (${jumps} jumps)`);
  for (const [x, y, z] of dug) {
    world.restoreCell(x, y, z);
    setClientBlock(x, y, z, world.getBlock(x, y, z));
  }
}

/**
 * Frontier ledges where one sub-step length passed and another did not: the 1 m
 * underwater gravel step of the north ford (x = 381) and a bank block 0.54 m over
 * the ramp. The authority at 60 Hz and a 100 fps prediction must end up together.
 */
function ledges(engine, meta) {
  engine.vehicles.vehicles.clear(); // parked boats: this prediction has no hull colliders
  const body = engine.entities.get('walker');
  for (const [name, x, y, z, dir, keys, speed] of [
    ['ford', 374.5, null, 270.5, [1, 0], {}, PHYSICS.walk],
    ['bank', 387.5, 23, 313, [0, -1], { sprint: true }, PHYSICS.sprint]]) {
    for (const phase of [0, 0.13, 0.27, 0.4]) {
      const at = { x: x + dir[0] * phase, z: z + dir[1] * phase };
      at.y = y ?? standing(engine.world.groundField(), at.x, at.z);
      Object.assign(body, { ...at, vx: 0, vy: 0, vz: 0, grounded: true, vault: null, crouch: false, proneT: 0,
        coyote: 0, jumpGroundY: undefined, jumpWasHeld: false, state: 'alive', hp: 100 });
      const client = new PlayerPhysics(meta);
      client.pos = { ...at };
      client.vel = { x: 0, y: 0, z: 0 };
      client.grounded = true;
      const yaw = Math.atan2(-dir[0], -dir[1]);
      for (let tick = 1, frame = 0; tick <= 150; tick++) {
        for (; (frame + 1) / 100 <= tick / 60 + 1e-9; frame++) client.step(1 / 100, { x: dir[0], z: dir[1] }, speed, false, 1, yaw);
        engine.applyInput('walker', { keys: { f: true, ...keys }, yaw, pitch: 0, viewYaw: yaw });
        engine.integrate(body, 1 / 60);
      }
      const apart = Math.hypot(client.pos.x - body.x, client.pos.z - body.z);
      assert.ok(apart < 0.35, `${name} (+${phase}): prediction ${client.pos.x.toFixed(2)},${client.pos.z.toFixed(2)} `
        + `and authority ${body.x.toFixed(2)},${body.z.toFixed(2)} part`);
    }
  }
}

function shoot(world, solidAt, ramp) {
  const field = world.groundField();
  const x = ramp.x + ramp.dx, z = ramp.z + ramp.dz;
  const shooter = new PlayerEntity('s', 'Shooter', { x, y: standing(field, x, z), z }, false, world.dimensions);
  shooter.weapon = WEAPON_IDS.indexOf('rifle');
  const aim = { x: ramp.x + ramp.dx * 5.3, z: ramp.z + ramp.dz * 5.3 };
  aim.y = field.surfaceY(aim.x, aim.z);
  const flat = Math.hypot(aim.x - x, aim.z - z);
  shooter.yaw = Math.atan2(-(aim.x - x), -(aim.z - z));
  shooter.pitch = Math.atan2(aim.y - shooter.eyeY, flat);
  const events = [], damaged = [];
  fireOneShot(shooter, { now: 1000, entities: new Map([['s', shooter]]), blockHp: new Map(), solidAt,
    getBlock: world.getBlock, setBlock: world.setBlock, pushBlockDelta() {},
    pushBlockDamage: (...args) => damaged.push(args), computeConeDeg: () => 0, canDamage: () => true,
    pushEvent: (event) => events.push(event), killPlayer() {} });
  const segment = events.find((event) => event.kind === 'shoot').paths[0][0];
  const hit = segment.hit;
  assert.ok(hit, 'the shot hit the slope');
  assert.equal(hit.y, field.topY(hit.x, hit.z), 'the hit names the top voxel of its column');
  assert.equal(hit.type, world.getBlock(hit.x, hit.y, hit.z), 'with its material');
  assert.ok(hit.ny > 0.5 && Math.abs(Math.hypot(hit.nx, hit.ny, hit.nz) - 1) < 1e-6, 'and the slope normal');
  assert.ok(Math.abs(segment.end[1] - field.surfaceY(segment.end[0], segment.end[2])) < 0.03, 'it ends on the surface');
  assert.ok(damaged.length > 0, 'the struck block takes damage');

  // A frag dropped on the same spot stays on the surface and settles there.
  const solid = (a, b, c) => isSolidBlock(world.getBlock(Math.floor(a), Math.floor(b), Math.floor(c)));
  solid.groundField = () => field;
  const grenade = { type: 'frag', x: aim.x, y: aim.y + 1.5, z: aim.z, vx: ramp.dx, vy: 0, vz: ramp.dz };
  let bounced = false;
  for (let i = 0; i < 60 * 6; i++) {
    stepGrenade(grenade, 1 / 60, solid);
    bounced ||= grenade.hitFloor;
    const surface = field.surfaceY(grenade.x, grenade.z);
    if (surface !== null) assert.ok(grenade.y > surface + 0.12, `grenade sank into the slope at step ${i}`);
  }
  assert.ok(bounced && Math.hypot(grenade.vx, grenade.vy, grenade.vz) < 1.5, 'the grenade bounces and comes to rest');

  // An AT mine lies on the surface, not in the wedge under it. Mines take smooth ground up
  // to about 45 degrees, so aim at such a spot beside the ramp (a diagonal ramp can be steeper).
  const spot = gentleSlope(world, ramp);
  const mine = placeAtMine({ x: spot.x, eyeY: field.surfaceY(spot.x, spot.z) + 1.6, z: spot.z,
    dir: { x: 0.01, y: -1, z: 0.01 } }, solidAt);
  assert.ok(mine && Math.abs(mine.y - AT_MINE_RULES.surfaceOffset - field.surfaceY(mine.x, mine.z)) < 1e-6,
    'a mine can be laid on the slope');
}

/** The nearest sloped smooth spot, no steeper than a mine takes, with open air over it. */
function gentleSlope(world, ramp) {
  const field = world.groundField();
  for (let r = 0; r < 40; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        const x = Math.floor(ramp.x) + dx + 0.5, z = Math.floor(ramp.z) + dz + 0.5;
        const h = field.topY(Math.floor(x), Math.floor(z)), normal = field.normalAt(x, z);
        if (h < 0 || normal.y < 0.75 || normal.y > 0.97) continue;
        if (world.getBlock(Math.floor(x), h + 1, Math.floor(z)) === AIR
          && world.getBlock(Math.floor(x), h + 2, Math.floor(z)) === AIR) return { x, z };
      }
    }
  }
  assert.fail('no gentle slope beside the ramp');
}

for (const id of ['frontier', 'redrock', 'fjord']) {
  const world = createMapState(id);
  const engine = new GameEngine({ mode: 'conquest', world, mapMeta: world.meta });
  engine.addClient('walker', 'Walker');
  const field = world.groundField();
  const ramp = findRamp(world);
  deserializeWorld(world.mapFrame(), { mapId: id });
  for (const [keys, speed] of [[{}, PHYSICS.walk], [{ sprint: true }, PHYSICS.sprint],
    [{ crouch: true }, PHYSICS.crouch], [{ prone: true }, PRONE.speed]]) {
    walk(engine, world.meta, field, ramp, { uphill: true, keys, speed });
    walk(engine, world.meta, field, ramp, { uphill: false, keys, speed });
  }
  crater(engine, world.meta, world, ramp);
  if (id === 'frontier') ledges(engine, world.meta);
  // A jump pressed on the slope stays a jump: there is no ledge to vault.
  const at = { x: ramp.x + ramp.dx * 3, z: ramp.z + ramp.dz * 3 };
  at.y = standing(field, at.x, at.z);
  assert.equal(findVault(engine.solidAt, at, { x: ramp.dx, z: ramp.dz }), null, 'a slope is no vault ledge');
  shoot(world, engine.solidAt, ramp);
  // A squad mate on the slope can be spawned on: the cell beside rests on the ground.
  const cell = engine.spawnSelector.probeSquadCell({ ...at, yaw: Math.atan2(-ramp.dx, -ramp.dz) }, {});
  assert.ok(cell && !boxCollides(engine.solidAt, cell.x, cell.y, cell.z), 'a squad spawn cell on the slope');
  console.log(`smooth movement ${id}: ramp at ${ramp.x},${ramp.z} rises ${ramp.rise.toFixed(2)} m over ${LENGTH} m, passed`);
}
