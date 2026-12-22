// How a hit on an Iron Choir unit reads. The server tags the `hit` event with `uf` (units/system.js);
// combat/feedback.js, ui/damage-numbers.js and invasion/fx/weakpoints.js draw it, invasion/audio.js voices it.
//   weak   an open weak point took it
//   part   a breakable part (a zone with hp) took damage
//   armor  plating ate most of the shot
//   block  a closed weak point or a shield made it do next to nothing
// No tag: an ordinary hit.

export const UNIT_FX = Object.freeze({ WEAK: 'weak', PART: 'part', ARMOR: 'armor', BLOCK: 'block' });

/** Share of the shot that is left: below ARMOR_BELOW plating ate it, below BLOCK_BELOW nothing got through. */
export const ARMOR_BELOW = 0.35;
export const BLOCK_BELOW = 0.05;

/**
 * `uf` of one hit. `weak` an open weak zone, `part` a zone with hp, `bullet` a plain shot (blasts and fire
 * get no plating tags), `blocked` a closed weak zone or a shield zone that cut the shot to almost nothing,
 * `value` the damage dealt and `amount` the damage before zones and armour.
 */
export function unitHitFx({ weak = false, part = false, bullet = true, blocked = false, value, amount }) {
  if (weak && value > 0) return UNIT_FX.WEAK;
  if (part && value > 0) return UNIT_FX.PART;
  if (!bullet) return null;
  if (blocked || value < amount * BLOCK_BELOW) return UNIT_FX.BLOCK;
  return value < amount * ARMOR_BELOW ? UNIT_FX.ARMOR : null;
}

/** Hitmarker kind (ui/combat-hud.js ARMOR_MARKS) of a tagged hit, or null for an ordinary one. */
export const HIT_MARK = Object.freeze({ weak: 'armor', part: 'part', armor: 'spark', block: 'block' });

/** Weak points and breakable parts earn the bright confirmation; plating and blocks none. */
export const hitMarkBright = uf => uf === UNIT_FX.WEAK || uf === UNIT_FX.PART;

/**
 * Weapon keys of the defences a player builds (and the sentry pod). Their hits and kills are credited to the
 * builder for the score, but they are not the builder's shots: no hitmarker, no kill confirmation.
 */
const DEFENCE_WEAPONS = new Set(['mgturret', 'atturret', 'tesla', 'flameturret', 'mortarpit', 'railgun', 'mines', 'sentry', 'springplate', 'thresher', 'wreckarm', 'trebuchet']);
export const isDefenceWeapon = weapon => DEFENCE_WEAPONS.has(weapon);
