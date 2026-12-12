import assert from 'node:assert/strict';
import { GameEngine } from '../server/game.js';
import { DepotController } from '../server/modes/conquest/map-events/depot.js';
import { TICK_MS, parseBuyFrame } from '../server/protocol/admission.js';
import { aimAngles } from '../server/sim/player.js';
import { bastionPurchaseId } from '../shared/bastion.js';
import { WEAPONS, WEAPON_IDS } from '../shared/combatmath.js';
import { IRON_BRIDGE } from '../shared/conquest-bridge.js';
import { DEPOT_EVENT } from '../shared/map-events/depot.js';
import { GUN_GAME_WEAPON_ORDER, WEAPON_PRICES } from '../shared/modes.js';
import { QUARRY_RULES, quarryProfile } from '../shared/quarry-rules.js';
import { AIR, BRICK, STONE, WOOD, getMapMeta } from '../shared/worlddata.js';
import { eventFixture } from './lib/map-event-fixtures.mjs';

const slot = WEAPON_IDS.indexOf('quarry');
const retired = ['mgl', 'selvedge'];
const advance = (game, ms) => {
  for (let i = 0; i < Math.ceil(ms / TICK_MS); i++) game.step();
};
function assertReleased(player) {
  assert.deepEqual([player.charging, player.chargeT, player.charge, player.quarryBlock], [false, 0, 0, AIR]);
  assert.equal(player.quarryReleaseAim, null);
}

// A raised platform keeps the shot clear of each map's geometry and any NPCs.
function grab(game, player, block) {
  const { sx, sy, sz } = game.world.dimensions;
  const x = Math.floor(sx / 2), z = Math.floor(sz / 2), y = sy - 8;
  game.world.setBlock(x, y - 1, z, STONE);
  game.world.setBlock(x, y + 1, z - 5, block);
  Object.assign(player, { x: x + 0.5, y, z: z + 0.5, grounded: true });
  const aim = aimAngles([player.eyeX, player.eyeY, player.eyeZ], [x + 0.5, y + 1.5, z - 4.5]);
  game.applyInput(player.id, { seq: 1, keys: {}, weapon: slot, ...aim, wantFire: false });
  advance(game, WEAPONS.quarry.deployTime * 1000 + TICK_MS);
  game.applyInput(player.id, { seq: 2, keys: {}, weapon: slot, ...aim, wantFire: true });
  advance(game, QUARRY_RULES.chargeMs + 50);
  assert.equal(player.quarryBlock, block);
  assert.equal(game.world.getBlock(x, y + 1, z - 5), AIR);
  assert.equal(player.mag[slot], WEAPONS.quarry.magSize - 1);
}

// A slow, arcing block can reach its target after the player has already
// harvested the next one. Promotion must not give the new weapon a free charge.
{
  assert.equal(GUN_GAME_WEAPON_ORDER.filter(id => id === 'quarry').length, 1);
  const cells = new Map([['22,2,50', STONE], ['10,2,50', WOOD]]);
  const world = {
    dimensions: { sx: 64, sy: 24, sz: 64 },
    getBlock: (x, y, z) => y === 0 ? STONE : cells.get([x, y, z].join(',')) ?? AIR,
    setBlock: (x, y, z, value) => cells.set([x, y, z].join(','), value),
  };
  const events = [];
  const game = new GameEngine({
    mode: 'gungame', world, structural: false,
    mapMeta: { id: 'foundry', dimensions: world.dimensions, spawns: { fun: [{ x: 16.5, y: 1, z: 50.5 }] } },
    broadcast: tick => events.push(...tick.events),
  });
  const policy = game.mode.policy;
  // Isolate this transition from the random ladder and shot spread.
  policy.weaponOrder = ['quarry', 'longarc', 'knife'];
  game.contexts.combat.computeConeDeg = () => 0;
  game.addClient('scorer', 'Scorer');
  game.addClient('target', 'Target');
  const player = game.entities.get('scorer'), victim = game.entities.get('target');
  Object.assign(player, { x: 16.5, y: 1, z: 50.5 });
  const { speed, gravity } = quarryProfile(STONE);
  const flight = 1.2;
  const drop = gravity * flight * flight / 2;
  const rise = drop + 1.1 + player.y - player.eyeY;
  const distance = Math.sqrt((speed * flight) ** 2 - rise ** 2);
  Object.assign(victim, { x: player.x, y: player.y, z: player.z - distance, hp: 20, spawnProtectedUntil: 0 });
  let seq = 0;
  const aim = (target, wantFire) => game.applyInput(player.id, {
    seq: ++seq, keys: {}, weapon: slot, wantAds: true, wantFire,
    ...aimAngles([player.eyeX, player.eyeY, player.eyeZ], target),
  });
  advance(game, 1000);
  assert.equal(player.weapon, slot);
  aim([22.5, 2.5, 50.5], true);
  advance(game, QUARRY_RULES.chargeMs + 50);
  assert.equal(player.quarryBlock, STONE);
  aim([victim.x, victim.y + 1.1 + drop, victim.z], false);
  advance(game, 450);
  assert.equal(game.projectiles.active.size, 1);
  aim([10.5, 2.5, 50.5], true);
  advance(game, QUARRY_RULES.chargeMs + 50);
  assert.equal(player.quarryBlock, WOOD);
  assert.equal(player.mag[slot], WEAPONS.quarry.magSize - 2);
  assert.equal(victim.state, 'alive');
  advance(game, 500);
  assert.equal(victim.state, 'dead');
  assert.equal(events.find(event => event.kind === 'kill')?.w, 'quarry');
  assert.equal(player.weapon, WEAPON_IDS.indexOf('longarc'));
  assert.equal(player.score, 1);
  assertReleased(player);
  game.stop();
}

// A survivor keeps the partially spent pack but loses the block at the round boundary.
{
  const game = new GameEngine({ mode: 'snd', structural: false });
  game.addClient('buyer', 'Buyer');
  game.addClient('enemy', 'Enemy');
  const policy = game.mode.policy, player = game.entities.get('buyer');
  const state = policy._state(player);
  const price = WEAPON_PRICES.quarry;
  assert.ok(price > 0);
  state.credits = price;
  for (const weapon of retired) {
    assert.equal(parseBuyFrame({ t: 'buy', weapon }), null);
    assert.equal(game.mode.purchase(player, weapon), false);
  }
  assert.equal(game.mode.purchase(player, parseBuyFrame({ t: 'buy', weapon: 'quarry' })), true);
  assert.equal(state.credits, 0);
  assert.equal(player.weapon, slot);
  assert.equal(player.mag[slot], WEAPONS.quarry.magSize);
  assert.equal(player.reserve[slot], WEAPONS.quarry.spareMags);
  policy._startLive();
  grab(game, player, BRICK);
  policy._finishRound(state.team, 'elimination');
  assert.equal(state.survived, true);
  policy._startNextRound(false);
  assert.equal(player.weapon, slot);
  assert.equal(player.mag[slot], WEAPONS.quarry.magSize - 1);
  assertReleased(player);
  game.stop();
}

// Bastion clears active charges at match end even without a respawn.
{
  const game = new GameEngine({ mode: 'bastion', mapMeta: getMapMeta('reactor'), structural: false });
  game.addClient('defender', 'Defender');
  const policy = game.mode.policy, player = game.entities.get('defender');
  const state = policy.players.get(player.id);
  const choose = id => game.mode.purchase(player, bastionPurchaseId(policy, state.request + 1, 'loadout', id));
  for (const id of retired) assert.equal(choose(id), false);
  assert.equal(choose('quarry'), true);
  assert.equal(player.weapon, slot);
  assert.equal(game.mode.canFire(player), false);
  policy.startWave();
  assert.equal(game.mode.canFire(player), true);
  grab(game, player, WOOD);
  policy.finish(false, 'objective');
  assertReleased(player);
  assert.equal(player.mag[slot], WEAPONS.quarry.magSize - 1);
  game.stop();
}

// The TTT spawn pool is unchanged. Inject a pickup to exercise its generic
// drop path, including stale items that no longer have an inventory slot.
{
  const game = new GameEngine({ mode: 'ttt', structural: false });
  game.addClient('holder', 'Holder');
  game.addClient('other', 'Other');
  const policy = game.mode.policy, player = game.entities.get('holder');
  assert.ok([...policy.pickups.values()].every(item => !retired.includes(item.weapon)));
  const pickup = weapon => {
    const id = String(++policy.serial);
    policy.pickups.set(id, { id, x: player.x, y: player.y, z: player.z, weapon,
      mag: WEAPONS.quarry.magSize, reserve: WEAPONS.quarry.spareMags });
    return policy.buy(player, `ttt:pickup:${id}`);
  };
  for (const id of retired) assert.equal(pickup(id), false);
  assert.equal(pickup('quarry'), true);
  game.now = policy.phaseEndsAt;
  game.mode.tick();
  grab(game, player, WOOD);
  assert.equal(policy.buy(player, 'ttt:drop'), true);
  assertReleased(player);
  assert.equal(player.weapon, WEAPON_IDS.indexOf('knife'));
  const dropped = policy.pickups.get(String(policy.serial));
  assert.equal(dropped.mag, WEAPONS.quarry.magSize - 1);
  assert.equal(policy.buy(player, `ttt:pickup:${dropped.id}`), true);
  assert.equal(player.mag[slot], dropped.mag);
  assertReleased(player);
  game.stop();
}

// A support takes the full hit only when a solid core strikes its own voxel.
// The visible hit is on the outer face, which is also the next voxel's boundary.
{
  const f = eventFixture({ defs: [DEPOT_EVENT], controllers: { depot: DepotController } });
  const { game, world, policy } = f;
  const shooter = f.player('thrower', 'alpha');
  const depot = f.system.instance('depot').controller.pool;
  for (const [box, target, damage] of [[IRON_BRIDGE.supports[1], policy.bridge, 10], [depot.boxes[0], depot, 12]]) {
    const y = Math.floor((box.y0 + box.y1) / 2), z = Math.floor((box.z0 + box.z1) / 2);
    for (const [offset, block] of [[0, AIR], [1, STONE], [0, STONE]]) {
      const x = box.x1 + offset;
      for (let i = 1; i <= 5; i++) world.setBlock(x + i, y, z, AIR);
      world.setBlock(x, y, z, STONE);
      f.place(shooter, x + 4.5, z + 0.5, y - 1);
      shooter.y += y + 0.5 - shooter.eyeY;
      const shot = game.projectiles.launchQuarry(shooter, game.contexts.projectiles, { x: -1, y: 0, z: 0 }, block);
      f.run(175);
      const hit = f.kinds('projectileExplode').find(e => e.pid === shot.id);
      assert.equal(hit.x, x + 1);
      assert.equal(hit.radius, 0);
      assert.equal(target.damage, block && !offset ? damage : 0);
    }
  }
  game.stop();
}

console.log('QUARRY modes passed: delayed promotion, purchase, survivor pack, Bastion cleanup, TTT drop and Conquest direct hits.');
