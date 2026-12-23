import { isTrapRequest } from './world/traps.js';
import { POWERUP_RULES } from './powerups.js';
export const DEFAULT_TRAITOR_PERCENT = 25;
export const TTT_TRAITOR_PERCENTS = Object.freeze([10, 15, 20, 25, 30, 35, 40, 45, 50]);
export function tttTraitorCount(players, percent = DEFAULT_TRAITOR_PERCENT) {
  if (players < 2) return 0;
  return Math.min(players - 1, Math.max(1, Math.floor(players * percent / 100)));
}
export const TTT_WEAPONS = Object.freeze(['rifle', 'smg', 'shotgun', 'sniper', 'revolver', 'lmg']);
export const TTT_GRENADES = Object.freeze(['frag', 'smoke', 'molotov']);
export const TTT_GRENADE_CAP = 2;
export const TTT_C4 = Object.freeze({ fuseMs:45000, damage:320, damageRadius:12, selfDamage:1,
  knockback:12, terrainRadius:3, terrainPower:240, maxDestroyedBlocks:96, concussMs:0, concussPanic:0 });
export const TTT_GADGET_RULES = Object.freeze({ radarMs: 30000, teleportCooldownMs: 20000, teleportUses: 3 });
const seconds = ms => ms / 1000;
export const TTT_SHOP = Object.freeze({
  radar: { name: 'Radar', category: 'Recon', detail: 'Life signs through walls',
    description: `Starts at once. Marks living players in view with their distance. New positions every ${seconds(TTT_GADGET_RULES.radarMs)} seconds; red contacts are your fellow traitors.`, price: 1, permanent: true },
  disguiser: { name: 'Disguiser', category: 'Deception', detail: 'Hide your identity',
    description: 'Hides your name and health above your character. You stay visible. Active once bought; switch it here at any time.', price: 1, permanent: true },
  fakebody: { name: 'Fake Body', category: 'Deception', detail: 'Your body, without dying',
    description: 'Drops a convincing body of yours. Identifying it shows you as innocent; the scoreboard still lists you as alive. One charge per round.', price: 1, permanent: true },
  teleporter: { name: 'Teleporter', category: 'Escape', detail: 'Your secret way back',
    description: `Mark a safe spot on the ground and jump back to it up to ${TTT_GADGET_RULES.teleportUses} times. ${seconds(TTT_GADGET_RULES.teleportCooldownMs)} seconds between jumps. A blocked or occupied spot costs no charge.`, price: 1, permanent: true },
  c4: { name:'C4', category:'Sabotage', detail:`One charge · ${seconds(TTT_C4.fuseMs)} seconds`,
    description:`Place a time bomb on the ground. Explodes after ${seconds(TTT_C4.fuseMs)} seconds with up to ${TTT_C4.damage} damage within ${TTT_C4.damageRadius} metres. Cover protects; traitors and you yourself can die too. One charge per round.`,price:1,permanent:true },
  armor: { name: 'Armor', category: 'Supplies', detail: `+${POWERUP_RULES.armorAmount} armor`,
    description: `Absorbs damage. At most ${POWERUP_RULES.maxArmor} armor; with full armor you keep your credit.`, price: 1 },
  health: { name: 'Health', category: 'Supplies', detail: `+${POWERUP_RULES.healthAmount} health`,
    description: `Heals at once, up to ${POWERUP_RULES.maxHealth} HP. Only available when you are hurt.`, price: 1 },
  ammo: { name: 'Ammo', category: 'Supplies', detail: 'Refill your reserve',
    description: 'Refills the reserve of the weapon you carry. Reload the magazine yourself.', price: 1 },
});
export const TTT_EQUIPMENT_ACTIONS = Object.freeze(['disguise-on', 'disguise-off', 'teleport-mark', 'teleport-return', 'c4-place', 'fakebody-place']);
export function isTttRequest(value) {
  return typeof value === 'string' && (/^ttt:(pickup|inspect):[0-9]+$/.test(value) || isTrapRequest(value)
    || value === 'ttt:drop' || (value.startsWith('ttt:')
      && (Object.hasOwn(TTT_SHOP, value.slice(4)) || TTT_EQUIPMENT_ACTIONS.includes(value.slice(4)))));
}
