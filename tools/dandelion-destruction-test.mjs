import assert from 'node:assert/strict';
import { GameEngine } from '../server/game.js';
import { AIR, BEDROCK, CONCRETE, LEAVES, METAL, STONE, WOOD } from '../shared/worlddata.js';
import { SEED_RULES } from '../shared/seed-rules.js';
import { PROJECTILE_RULES } from '../server/sim/projectiles.js';

// Only seedlets blast. The carrier pod bursts into them without destroying
// a single block itself.
assert.equal(SEED_RULES.seedletTerrainRadius, 1.6);
assert.equal(SEED_RULES.seedletTerrainPower, 150);
assert.equal(SEED_RULES.seedletMaxBlocks, 10);
assert.ok(SEED_RULES.seedletTerrainRadius < PROJECTILE_RULES.frag.terrainRadius);
assert.ok(SEED_RULES.seedletTerrainPower < PROJECTILE_RULES.frag.terrainPower);
assert.ok(SEED_RULES.seedletMaxBlocks < PROJECTILE_RULES.frag.maxDestroyedBlocks);
assert.equal(PROJECTILE_RULES.seed.damage, 0, 'the carrier profile itself never blasts');
assert.equal(PROJECTILE_RULES.seed.terrainRadius, 0, 'the carrier profile digs no crater');

// The blast profile every burst seedlet carries, built from the frozen
// SEED_RULES numbers (the server attaches this same shape to burst children;
// the carrier-burst scenario below pins that wiring).
const SEEDLET_BLAST = Object.freeze({
  damage: SEED_RULES.seedletDamage,
  damageRadius: SEED_RULES.seedletRadius,
  damageFalloffExponent: SEED_RULES.damageFalloffExponent,
  selfDamage: SEED_RULES.selfDamage,
  knockback: SEED_RULES.knockback,
  selfKnockback: SEED_RULES.knockback,
  knockbackRadius: SEED_RULES.knockbackRadius,
  knockbackFalloff: SEED_RULES.knockbackFalloff,
  terrainRadius: SEED_RULES.seedletTerrainRadius,
  terrainPower: SEED_RULES.seedletTerrainPower,
  maxDestroyedBlocks: SEED_RULES.seedletMaxBlocks,
  directDamage: 0,
});

function fixture() {
  const game = new GameEngine();
  const origin = [20.5, 30.5, 20.5];
  // Isolate the seedlet from generated terrain, then exercise the room's real
  // destroyBlock port, which produces both a voxel delta and a material event.
  for (let x = 17; x <= 24; x++) for (let y = 27; y <= 34; y++) {
    for (let z = 17; z <= 24; z++) game.world.setBlock(x, y, z, AIR);
  }
  game.contexts.projectiles.canAffectWorld = () => true;
  return { game, origin, ctx: game.contexts.projectiles };
}

const seedlet = (id, origin) => ({
  id, type: 'seed', child: true, blastRules: SEEDLET_BLAST,
  x: origin[0], y: origin[1], z: origin[2],
});

{
  const { game, origin, ctx } = fixture();
  const put = (x, y, z, type) => game.world.setBlock(x, y, z, type);
  // Terrain power falls off as 150·(1−d/1.6)^0.58 ≈ 85 at 1 m, 150 at the
  // centre. Against GRENADE_RESISTANCE that breaches stone (92) only within
  // ~0.9 m of the burst centre and concrete (112) only within ~0.6 m, while
  // wood (42) breaks out to ~1.4 m. The centre block pins the stone breach;
  // face neighbours at 1 m pin the survivals.
  put(20, 30, 20, STONE); // burst centre, d=0: power 150 ≥ 92
  put(21, 30, 20, WOOD);
  put(20, 30, 21, WOOD);
  put(20, 30, 19, CONCRETE); // d=1: ~85 < 112
  put(20, 29, 20, STONE); // d=1: ~85 < 92, past the ~0.9 m stone threshold
  put(19, 30, 20, METAL);
  put(18, 30, 20, WOOD); // beyond the 1.6 m seedlet crater (and shielded by the metal)
  put(20, 30, 22, BEDROCK);
  const projectile = seedlet('seedlet-terrain', origin);
  game.projectiles.active.set(projectile.id, projectile);
  assert.equal(game.projectiles.explode(projectile, ctx), true);
  assert.equal(game.world.getBlock(20, 30, 20), AIR, 'stone breaches at the burst centre');
  assert.equal(game.world.getBlock(21, 30, 20), AIR);
  assert.equal(game.world.getBlock(20, 30, 21), AIR);
  assert.equal(game.world.getBlock(20, 30, 19), CONCRETE, 'concrete survives 1 m out');
  assert.equal(game.world.getBlock(20, 29, 20), STONE, 'stone survives past its ~0.9 m threshold');
  assert.equal(game.world.getBlock(19, 30, 20), METAL);
  assert.equal(game.world.getBlock(18, 30, 20), WOOD);
  assert.equal(game.world.getBlock(20, 30, 22), BEDROCK);
  const removed = game.tickEvents.filter((event) => event.kind === 'block' && event.v === AIR);
  assert.deepEqual(new Set(removed.map((event) => event.from)), new Set([WOOD, STONE]));
  assert.equal(game.tickBlocks.length, removed.length, 'each visible break has one authoritative voxel delta');
  assert.equal(game.tickEvents.filter((event) => event.kind === 'projectileExplode').length, 1);
  assert.equal(game.projectiles.explode(projectile, ctx), false, 'one detonation cannot duplicate debris');
  assert.equal(game.tickBlocks.length, removed.length);
  game.stop();
}

{
  const { game, ctx } = fixture();
  const lowOrigin = [20.5, 1.5, 20.5];
  for (let x = 18; x <= 23; x++) for (let y = 1; y <= 4; y++) {
    for (let z = 18; z <= 23; z++) game.world.setBlock(x, y, z, AIR);
  }
  game.world.setBlock(20, 0, 20, WOOD);
  game.world.setBlock(21, 1, 20, WOOD);
  const projectile = seedlet('seedlet-floor', lowOrigin);
  game.projectiles.active.set(projectile.id, projectile);
  game.projectiles.explode(projectile, ctx);
  assert.equal(game.world.getBlock(21, 1, 20), AIR);
  assert.equal(game.world.getBlock(20, 0, 20), WOOD, 'the protected y=0 floor survives a nearby blast');
  game.stop();
}

{
  const { game, origin, ctx } = fixture();
  // Leaves (resistance 8) stay breakable out to ~1.59 m, so enough candidates
  // exist inside the crater for the 10-block cap to be the binding limit.
  for (let x = 18; x <= 23; x++) for (let y = 28; y <= 33; y++) {
    for (let z = 18; z <= 23; z++) game.world.setBlock(x, y, z, LEAVES);
  }
  // Explosion starts in air. A dense test shell exercises the cap and bounds.
  game.world.setBlock(20, 30, 20, AIR);
  ctx.solidAt = () => false;
  const projectile = seedlet('seedlet-cap', origin);
  game.projectiles.active.set(projectile.id, projectile);
  game.projectiles.explode(projectile, ctx);
  const removed = game.tickEvents.filter((event) => event.kind === 'block' && event.v === AIR);
  assert.equal(removed.length, SEED_RULES.seedletMaxBlocks,
    `a seedlet removed ${removed.length} blocks with a ${SEED_RULES.seedletMaxBlocks}-block cap`);
  assert.ok(removed.every((event) => Math.hypot(event.x + 0.5 - origin[0],
    event.y + 0.5 - origin[1], event.z + 0.5 - origin[2]) <= SEED_RULES.seedletTerrainRadius));
  assert.equal(game.tickBlocks.length, removed.length);
  game.stop();
}

{
  // The carrier bursts into seedlets and destroys nothing by itself: a wood
  // floor under the burst point is intact on the burst tick, then the
  // seedlets that come down on it do the breaching.
  const { game, ctx } = fixture();
  for (let x = 17; x <= 24; x++) for (let z = 17; z <= 24; z++) {
    game.world.setBlock(x, 29, z, WOOD);
  }
  const owner = { id: 'seed-owner', x: 20.5, y: 34, z: 20.5, eyeX: 20.5, eyeY: 35.6, eyeZ: 20.5 };
  assert.equal(typeof game.projectiles.launchSeed, 'function', 'ProjectileSystem exposes the seed launch');
  const carrier = game.projectiles.launchSeed(owner, ctx, { x: 0, y: 0.3, z: -1 });
  assert.ok(carrier, 'the carrier launches');
  Object.assign(carrier, { x: 20.5, y: 31.5, z: 20.5, vx: 0, vy: -3, vz: -4 });
  const burstsAt = carrier.explodeAt;
  game.now = burstsAt;
  game.projectiles.step(1 / 60, ctx);
  assert.ok(!game.projectiles.active.has(carrier.id), 'the carrier bursts at its fuse');
  const children = [...game.projectiles.active.values()]
    .filter((p) => p.type === 'seed' && p.child === true);
  assert.equal(children.length, SEED_RULES.seedletCount, 'the burst spawns the seedlet ring');
  for (const child of children) {
    assert.equal(child.blastRules.terrainRadius, SEED_RULES.seedletTerrainRadius);
    assert.equal(child.blastRules.terrainPower, SEED_RULES.seedletTerrainPower);
    assert.equal(child.blastRules.maxDestroyedBlocks, SEED_RULES.seedletMaxBlocks);
  }
  for (let x = 17; x <= 24; x++) for (let z = 17; z <= 24; z++) {
    assert.equal(game.world.getBlock(x, 29, z), WOOD, 'the carrier burst destroys no blocks');
  }
  assert.equal(game.tickEvents.filter((event) => event.kind === 'block').length, 0,
    'no block events fire on the burst tick');

  // The seedlets arc down onto the floor and breach it within their fuses.
  for (let i = 0; i < 240 && game.projectiles.active.size; i++) {
    game.now += 1000 / 60;
    game.projectiles.step(1 / 60, ctx);
  }
  const removed = game.tickEvents.filter((event) => event.kind === 'block' && event.v === AIR);
  assert.ok(removed.length > 0, 'seedlets breach the floor the carrier burst spared');
  assert.ok(removed.length <= SEED_RULES.seedletMaxBlocks * SEED_RULES.seedletCount,
    'each seedlet keeps its own block cap');
  game.stop();
}

console.log('DANDELION destruction: seedlet material resistance, cover, protected blocks, per-seedlet cap, and a block-free carrier burst passed.');
