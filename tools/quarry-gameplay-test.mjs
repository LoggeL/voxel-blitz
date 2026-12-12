import assert from 'node:assert/strict';
import { GameEngine } from '../server/game.js';
import { TICK_MS } from '../server/protocol/admission.js';
import { serializeTick, tickTextFor } from '../server/protocol/snapshot.js';
import { aimAngles } from '../server/sim/player.js';
import { WEAPON_IDS, WEAPONS } from '../shared/combatmath.js';
import { MEDKIT_SECONDS } from '../shared/medkit.js';
import { QUARRY_RULES, quarryProfile } from '../shared/quarry-rules.js';
import { AIR, BARRICADE, BEDROCK, BRICK, GLASS, MC_TNT, METAL, PLANK, STONE, WOOD } from '../shared/world/blocks.js';
import { createShapeFixture, SHAPE_FIXTURE as F } from './lib/shape-fixture.mjs';

const slot = WEAPON_IDS.indexOf('quarry');
const chargeTicks = Math.ceil(QUARRY_RULES.chargeMs / TICK_MS);
const atFace = [20.5, 2.5, 18.5];

function flatWorld() {
  const cells = new Map();
  return {
    dimensions: { sx: 64, sy: 16, sz: 64 },
    getBlock(x, y, z) { return y === 0 ? STONE : cells.get([x, y, z].join(',')) ?? AIR; },
    setBlock(x, y, z, value) { cells.set([x, y, z].join(','), value); },
  };
}

function fixture(world = flatWorld(), mode = 'fun') {
  const events = [], spawns = [{ x: 20.5, y: 1, z: 30.5 }];
  let latest, seq = 0;
  const game = new GameEngine({
    world, mode, structural: false,
    mapMeta: world.meta ?? { id: 'foundry', dimensions: world.dimensions, spawns: { fun: spawns } },
    broadcast(tick) { latest = tick; events.push(...tick.events); },
  });
  const add = (id, x, z, y = 1) => {
    game.addClient(id, id);
    const p = game.entities.get(id);
    return Object.assign(p, { x, y, z, grounded: true, spawnProtectedUntil: 0, spawnProtected: false });
  };
  const owner = add('operator', 20.5, 30.5);
  if (mode === 'conquest') {
    const enemy = add('enemy', 55, 55);
    game.mode.policy.setLobbyTeam(owner, 'alpha');
    game.mode.policy.setLobbyTeam(enemy, 'bravo');
    game.mode.policy.roles.applyLoadout(owner, 'grenadier', 0);
  }
  const input = (target, wantFire, extra = {}, actor = owner) => {
    const aim = aimAngles([actor.eyeX, actor.eyeY, actor.eyeZ], target);
    game.applyInput(actor.id, { seq: ++seq, keys: {}, weapon: slot, ...aim, wantFire, wantAds: true, ...extra });
  };
  const advance = (n = 1) => { for (let i = 0; i < n; i++) game.step(); };
  const ofKind = kind => events.filter(e => e.kind === kind);
  // Remove only random spread. Movement, charge clock, world writes, flight,
  // body hits, phase checks and serialization run on the live engine.
  game.contexts.combat.computeConeDeg = () => 0;
  input(atFace, false);
  advance();
  advance(Math.ceil(owner.deployT * 1000 / TICK_MS) + 1);
  assert.equal(owner.weapon, slot);
  assert.equal(owner.deployT, 0);
  return { game, owner, world, add, events, ofKind, input, advance, tick: () => latest };
}

{
  const { owner, game, world, input, advance, ofKind, tick, add } = fixture();
  const target = add('target', 29, 30.5);
  world.setBlock(20, 2, 18, BRICK);
  world.setBlock(20, 2, 17, METAL);
  game.blockMining.set('20,2,18', 1);
  game.blockHp.set('20,2,18', 42);
  owner.spawnProtectedUntil = game.now + 2000;
  input(atFace, true, { quarryBlock: METAL, block: METAL, charge: 1 });
  advance(chargeTicks);
  assert.equal(owner.quarryBlock, AIR, 'neither client claims nor an incomplete hold can grab');
  assert.equal(world.getBlock(20, 2, 18), BRICK);
  assert.ok(!('quarryBlock' in tick().players[0]));
  assert.ok(!('quarryInputSeq' in tick().players[0]));
  advance();
  assert.equal(owner.quarryBlock, BRICK, 'the first actual face wins');
  assert.equal(world.getBlock(20, 2, 18), AIR);
  assert.equal(game.blockMining.size, 0);
  assert.equal(game.blockHp.size, 0);
  assert.equal(owner.spawnProtectedUntil, 0);
  assert.equal(owner.mag[slot], WEAPONS.quarry.magSize - 1);
  assert.deepEqual(tick().blocks, [{ i: (2 * 64 + 18) * 64 + 20, v: AIR }]);
  assert.equal(ofKind('block')[0].quarry, true, 'the lifted block uses grab FX once');
  assert.deepEqual(ofKind('quarryGrab'), [{ t: 'ev', kind: 'quarryGrab', id: owner.id, o: atFace, block: BRICK }]);
  advance(40);
  assert.equal(world.getBlock(20, 2, 17), METAL, 'no second harvest for a held input');
  assert.equal(ofKind('shoot').length, 0);
  assert.equal(ofKind('quarryGrab').length, 1);
  assert.equal(tick().events.length, 0);
  // A late join has never seen the initial animation and still draws the core.
  const text = serializeTick(tick());
  const own = JSON.parse(tickTextFor(text, owner.id)).players.find(row => row.id === owner.id);
  assert.ok(own.quarryInputSeq > 0);
  assert.equal(own.quarryInputSeq, owner.input.seq);
  const remote = JSON.parse(tickTextFor(text, target.id)).players.find(row => row.id === owner.id);
  assert.ok(!('quarryInputSeq' in remote), 'only the owner needs the input acknowledgment');
  assert.equal(remote.quarryBlock, BRICK);
  assert.equal(remote.charge, 1);
  assert.equal(remote.mag[slot], owner.mag[slot]);

  input([target.x, target.y + 1.45, target.z], false);
  input(atFace, false);
  advance();
  const launch = ofKind('projectileLaunch')[0];
  assert.equal(launch.block, BRICK);
  assert.equal(launch.type, 'quarry');
  assert.equal(launch.chaos, 0);
  assert.ok(launch.v[0] > quarryProfile(BRICK).speed * 0.99, 'launch follows the release aim even if the player already turned');
  assert.equal(ofKind('shoot')[0].block, BRICK);
  assert.equal(owner.mag[slot], WEAPONS.quarry.magSize - 1);
  assert.equal(owner.quarryBlock, AIR);
  assert.ok(!('quarryBlock' in tick().players[0]));
  assert.ok(!('quarryInputSeq' in tick().players[0]));
  assert.equal(target.hp, 100, 'a carried block takes time to arrive');
  advance(30);
  assert.equal(ofKind('hit').length, 1);
  assert.equal(ofKind('hit')[0].w, 'quarry');
  assert.ok(target.hp < 100);
  assert.equal(ofKind('projectileExplode')[0].block, BRICK);
  assert.equal(ofKind('projectileExplode')[0].pid, launch.pid);
}

{
  const { input, advance, owner, world, ofKind } = fixture();
  world.setBlock(20, 2, 18, WOOD);
  input(atFace, true);
  input([32, 2.5, 30.5], false);
  advance();
  const launch = ofKind('projectileLaunch')[0];
  assert.equal(launch.block, AIR, 'a tap entirely between ticks fires a pressure ring');
  assert.ok(launch.v[2] < -60, 'later look packets cannot redirect a tap');
  assert.equal(owner.mag[slot], WEAPONS.quarry.magSize - 1);
  advance(20);
  assert.equal(world.getBlock(20, 2, 18), WOOD);
  assert.equal(ofKind('quarryGrab').length, 0);
  assert.equal(ofKind('projectileLaunch').length, 1);
}

{
  const { input, advance, world, owner, ofKind } = fixture();
  input(atFace, true);
  advance(chargeTicks + 8);
  assert.equal(owner.charge, 1);
  assert.equal(owner.quarryBlock, AIR);
  assert.equal(owner.mag[slot], WEAPONS.quarry.magSize, 'seeking in air is free');
  world.setBlock(24, 2, 18, PLANK);
  input([24.5, 2.5, 18.5], true);
  advance();
  assert.equal(owner.quarryBlock, PLANK, 'aim can find cover after the field is ready');
  advance(Math.ceil(QUARRY_RULES.holdMaxMs / TICK_MS) + 50);
  assert.deepEqual(ofKind('projectileLaunch').map(e => e.block), [PLANK], 'the forced release is one shot until trigger-up');
  assert.equal(owner.quarryBlock, AIR);
  assert.equal(owner.mag[slot], WEAPONS.quarry.magSize - 1);
}

{
  const { owner, world, advance, input, game, ofKind, add } = fixture();
  world.setBlock(20, 2, 18, METAL);
  const blocker = add('protected', 20.5, 25);
  blocker.spawnProtectedUntil = game.now + 2000;
  input(atFace, true);
  advance(chargeTicks + 3);
  assert.equal(owner.quarryBlock, AIR, 'even an immune player obscures the wall');
  blocker.x += 8;
  const ray = game.vehicles.rayHit;
  game.vehicles.rayHit = () => ({ distance: 4, id: 'truck' });
  advance();
  assert.equal(owner.quarryBlock, AIR, 'the hull blocks the grab');
  game.vehicles.rayHit = ray;
  for (const port of ['nearestClaymore', 'nearestGadget']) {
    const query = game.contexts.combat[port];
    game.contexts.combat[port] = () => ({ t: 4 });
    advance();
    assert.equal(owner.quarryBlock, AIR, port + ' occludes the cell');
    game.contexts.combat[port] = query;
  }
  assert.equal(ofKind('quarryGrab').length, 0);
  advance();
  assert.equal(owner.quarryBlock, METAL, 'the open sightline admits one grab');
}

{
  const { input, advance, owner, world, ofKind } = fixture();
  input([20.5, 0.5, 24.5], true);
  advance(chargeTicks + 3);
  assert.equal(owner.quarryBlock, AIR, 'the bottom layer is never dug out');
  for (const protectedBlock of [BEDROCK, BARRICADE, MC_TNT]) {
    world.setBlock(20, 2, 18, protectedBlock);
    world.setBlock(20, 2, 17, WOOD);
    input(atFace, true);
    advance();
    assert.equal(world.getBlock(20, 2, 18), protectedBlock);
    assert.equal(world.getBlock(20, 2, 17), WOOD, 'a protected foreground stops the scan');
  }
  world.setBlock(20, 2, 18, BRICK);
  world.setBlock = () => false;
  advance();
  assert.equal(owner.quarryBlock, AIR, 'a rejected write cannot create a carried block');
  world.setBlock = () => {};
  advance();
  assert.equal(owner.quarryBlock, AIR, 'a silent no-op cannot duplicate material');
  assert.equal(owner.mag[slot], WEAPONS.quarry.magSize);
  assert.equal(ofKind('block').length, 0);
  input(atFace, false);
  advance();
  assert.equal(ofKind('projectileLaunch')[0].block, AIR);
  assert.equal(owner.mag[slot], WEAPONS.quarry.magSize - 1);
}

{
  const { owner, world, input, advance, ofKind } = fixture(flatWorld(), 'chaos');
  world.setBlock(20, 2, 8, BRICK);
  input([20.5, 2.5, 8.5], true);
  advance(chargeTicks + 3);
  assert.equal(owner.quarryBlock, AIR, 'ordinary reach stops before 21 m');
  owner.chaosUpgrades.quarry = 1;
  advance();
  assert.equal(owner.quarryBlock, BRICK);
  input(atFace, false);
  advance();
  assert.equal(ofKind('projectileLaunch')[0].chaos, 1);
}

{
  const { owner, world, advance, input, add, ofKind } = fixture();
  const second = add('second', 24.5, 30.5);
  second.weapon = slot;
  second.deployT = 0;
  world.setBlock(20, 2, 18, BRICK);
  for (const actor of [owner, second]) input(atFace, true, {}, actor);
  advance(chargeTicks + 3);
  assert.equal(ofKind('quarryGrab').length, 1, 'contended cells cannot be duplicated');
  assert.equal(owner.mag[slot] + second.mag[slot], 2 * WEAPONS.quarry.magSize - 1);
  for (const actor of [owner, second]) input(atFace, false, {}, actor);
  advance();
  assert.deepEqual(ofKind('projectileLaunch').map(e => e.block), [BRICK, AIR]);
}

{
  const { owner, world, advance, input, ofKind } = fixture();
  world.setBlock(20, 2, 18, WOOD);
  input(atFace, true);
  input(atFace, false, { cancelCharge: true });
  advance(2);
  assert.equal(ofKind('shoot').length, 0, 'opening the wheel also cancels a queued tap');
  assert.equal(owner.mag[slot], WEAPONS.quarry.magSize);
  input(atFace, true);
  advance(chargeTicks + 1);
  assert.equal(owner.quarryBlock, WOOD);
  input(atFace, false, { cancelCharge: true });
  input(atFace, false);
  advance();
  assert.equal(ofKind('shoot').length, 0, 'a canceled hold never launches');
  assert.equal(owner.mag[slot], WEAPONS.quarry.magSize - 1);
  assert.equal(owner.quarryBlock, AIR);
  input(atFace, true);
  advance();
  input(atFace, false);
  advance();
  assert.deepEqual(ofKind('projectileLaunch').map(e => e.block), [AIR], 'the next tap works normally');
}

{
  const { game, owner, world, advance, input, ofKind } = fixture();
  world.setBlock(20, 2, 18, WOOD);
  input(atFace, true);
  advance(chargeTicks + 1);
  assert.equal(owner.quarryBlock, WOOD);
  input(atFace, false, { vehicleControlId: 'stale', vehicleControlSeatId: 'passenger' });
  advance();
  assert.equal(owner.quarryBlock, AIR, 'stale vehicle controls drop the field');
  assert.equal(owner.mag[slot], WEAPONS.quarry.magSize - 1);
  input(atFace, true);
  input(atFace, false);
  game.restoreWorld();
  advance();
  assert.equal(ofKind('shoot').length, 0, 'a pending tap never crosses the world reset');
}

{
  const world = flatWorld();
  const alpha = [{ x: 20, y: 1, z: 30 }], bravo = [{ x: 55, y: 1, z: 55 }];
  const jeep = { id: 'v', type: 'jeep', team: 'alpha', ...alpha[0], yaw: 0 };
  world.meta = {
    id: 'frontier', dimensions: world.dimensions, spawns: { fun: alpha, conquest: { alpha, bravo } },
    conquest: { flags: [], bases: {}, vehicleSpawns: [jeep] },
  };
  const { owner, advance, input, ofKind } = fixture(world, 'conquest');
  const seat = { vehicleControlId: jeep.id, vehicleControlSeatId: 'front-passenger' };
  input(atFace, false, { vehicleAction: { type: 'enter', vehicleId: jeep.id, seatId: seat.vehicleControlSeatId } });
  advance();
  assert.equal(owner.vehicleSeatId, seat.vehicleControlSeatId);
  for (const [action, extra] of [['pause', { cancelCharge: true }], ['outside arc', { yaw: Math.PI }], ['release', {}]]) {
    world.setBlock(20, 2, 18, WOOD);
    input(atFace, true, seat);
    advance(chargeTicks + 1);
    assert.equal(owner.quarryBlock, WOOD, 'the passenger can pull cover in the permitted arc');
    input(atFace, false, { ...seat, ...extra });
    advance();
    assert.equal(owner.quarryBlock, AIR);
    assert.equal(ofKind('projectileLaunch').length, action === 'release' ? 1 : 0, action);
  }
  assert.equal(owner.mag[slot], WEAPONS.quarry.magSize - 3);
}

{
  const { owner, world, advance, input, ofKind } = fixture();
  owner.hp = 42;
  world.setBlock(20, 2, 18, WOOD);
  input(atFace, true);
  advance(chargeTicks + 1);
  assert.equal(owner.quarryBlock, WOOD);
  input(atFace, false, { medkitId: 1, wantAds: false });
  advance();
  assert.equal(owner.medkit.active, true, 'the medkit starts before a release can fire');
  assert.equal(owner.quarryBlock, AIR);
  assert.equal(owner.mag[slot], WEAPONS.quarry.magSize - 1);
  assert.equal(ofKind('shoot').length, 0);
  advance(Math.ceil(MEDKIT_SECONDS * 1000 / TICK_MS));
  assert.equal(owner.hp, 100);
  assert.equal(owner.medkit.remaining, 0);
  input(atFace, true);
  advance();
  input(atFace, false, { medkitId: 1, wantAds: false });
  advance();
  assert.deepEqual(ofKind('projectileLaunch').map(e => e.block), [AIR], 'stale kit requests never cancel a new shot');
}

{
  const { game, owner, world, advance, input, ofKind } = fixture();
  world.setBlock(20, 2, 18, WOOD);
  input(atFace, true);
  advance(chargeTicks + 1);
  assert.equal(owner.quarryBlock, WOOD);
  input(atFace, false);
  game.killPlayer(owner, null, 'world', false);
  assert.equal(owner.quarryBlock, AIR, 'a death drops the held block');
  assert.equal(owner.quarryReleaseAim, null);
  game.respawnPlayer(owner);
  advance();
  assert.equal(owner.mag[slot], WEAPONS.quarry.magSize);
  assert.equal(ofKind('projectileLaunch').length, 0, 'a pending release never crosses lives');
}

{
  const { game, world, owner, input, advance, tick, ofKind } = fixture(createShapeFixture());
  const { x, y, z } = F.window;
  Object.assign(owner, { x: F.hole.x - 3.5, y: F.feet, z: z + 0.5, grounded: true });
  const cell = [x, y, z];
  assert.equal(world.getBlock(...cell), PLANK);
  input([x + 0.25, y + 0.5, z + 0.5], true);
  advance(chargeTicks + 1);
  assert.equal(owner.quarryBlock, GLASS, 'the scan through a shaped hole finds the actual pane');
  assert.equal(world.getBlock(...cell), PLANK, 'its frame remains');
  assert.equal(world.shapeAt(...cell).count, 12);
  assert.equal(tick().blocks[0].s, world.shapeAt(...cell).code);
  assert.equal(ofKind('quarryGrab').length, 1);
  game.restoreWorld();
  assert.equal(owner.quarryBlock, AIR);
  assert.equal(world.shapeAt(...cell).count, 16, 'reset restores the original window');
}

console.log('QUARRY gameplay passed. Live acquisition, remote snapshots, occlusion, shaped cells, Chaos, release and contact verified.');
