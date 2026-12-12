import { GRENADE_TYPES } from '../../shared/grenade-rules.js';
import { GUN_GAME_WEAPON_ORDER } from '../../shared/modes.js';
import { shuffledGunGameOrder } from '../../server/modes/gungame.js';
import { ProjectileSystem } from '../../server/sim/projectiles.js';
import { combatDamage } from '../../shared/combat-balance.js';
import { quarryProfile } from '../../shared/quarry-rules.js';
import { PlayerEntity } from '../../server/sim/player.js';

export function runGunGameRulesContracts(ok) {
  const order = GUN_GAME_WEAPON_ORDER;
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

  const target = new PlayerEntity('target', 'Target', { x: 10, y: 1, z: 8 });
  const owner = new PlayerEntity('owner', 'Owner', { x: 10, y: 1, z: 10 });
  const ctx = { now: 1000, grenadeDamage: false, entities: new Map([[target.id, target]]),
    getBlock: () => 0, solidAt: () => false, canDamage: () => true, pushEvent() {}, killPlayer() {} };
  grenadeSystem.launchQuarry(owner, ctx, [0, -0.2, -1]);
  grenadeSystem.step(0.05, ctx);
  ok(target.hp === 100 - combatDamage(quarryProfile().damage),
    'Gun Game pressure rings still work without cover when grenade damage is disabled');
}
