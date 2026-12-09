import { GRENADE_TYPES } from '../../shared/grenade-rules.js';
import { WEAPONS } from '../../shared/combatmath.js';
import { PROJECTILE_RULES, ProjectileSystem } from '../../server/sim/projectiles.js';
import { SEED_RULES } from '../../shared/seed-rules.js';

export function runGunGameRulesContracts(ok) {
  const order = Object.keys(WEAPONS);
  const a = shuffledGunGameOrder(order, () => 0);
  const b = shuffledGunGameOrder(order, () => 0.99);
  ok(a.at(-1) === 'knife' && b.at(-1) === 'knife' && new Set(a).size === order.length
    && a.join(',') !== b.join(','), 'Gun Game shuffle varies the full ladder while keeping knife last');
  const grenadeSystem = new ProjectileSystem();
  const victim = { id: 'self', state: 'alive', x: 0, y: 0, z: 0, hp: 100, vx: 0, vy: 0, vz: 0, panic: 0,
    takeDamage() { throw new Error('Gun Game grenade dealt player damage'); } };
  for (const type of ['frag', 'limpet', 'pulse']) {
    grenadeSystem._damagePlayers(victim, [0, 1, 0], GRENADE_TYPES[type], { type }, {
      now: 0, getBlock: () => 0, grenadeDamage: false, entities: new Map([['self', victim]]),
    });
  }
  ok(victim.hp === 100 && victim.vy > 30, 'Gun Game grenades cannot damage even their owner');

  const launcherVictim = { id: 'seed-target', state: 'alive', x: 0, y: 0, z: 0, hp: 100,
    armor: 0, vx: 0, vy: 0, vz: 0, panic: 0,
    takeDamage(amount) { this.hp -= amount; return this.hp <= 0; } };
  // The seedlet blast profile every burst child carries (the carrier profile
  // in PROJECTILE_RULES.seed is deliberately harmless).
  const seedletRules = { ...PROJECTILE_RULES.seed,
    damage: SEED_RULES.seedletDamage, damageRadius: SEED_RULES.seedletRadius,
    knockback: SEED_RULES.knockback, selfKnockback: SEED_RULES.knockback,
    knockbackRadius: SEED_RULES.knockbackRadius,
    terrainRadius: SEED_RULES.seedletTerrainRadius, terrainPower: SEED_RULES.seedletTerrainPower,
    maxDestroyedBlocks: SEED_RULES.seedletMaxBlocks };
  grenadeSystem._damagePlayers({ id: 'seed-owner' }, [0, 1.05, 0], seedletRules,
    { type: 'seed', directVictim: launcherVictim }, {
      now: 0, grenadeDamage: false, entities: new Map([[launcherVictim.id, launcherVictim]]),
      canDamage: () => true, pushEvent() {}, killPlayer() {},
    });
  ok(Math.abs(launcherVictim.hp - (100 - SEED_RULES.seedletDamage * 0.8)) < 1e-9,
    'Gun Game DANDELION seedlet damage remains enabled');
