// The preview and native offline audit call the live audio facade with the
// same sequence. World contacts move from the left-hand wall to the right.
import { WEAPONS } from '../../../shared/combatmath.js';
import { QUARRY_RULES, quarryProfile } from '../../../shared/quarry-rules.js';
import { STONE, GLASS, SAND, METAL, PLANK } from '../../../shared/world/blocks.js';
import { sfx } from '../audio/sfx.js';

export const QUARRY_DEMO = 'QUARRY six-cell cycle';
export const QUARRY_MATERIALS = Object.freeze({ Stone: STONE, Glass: GLASS, Wood: PLANK, Metal: METAL, Earth: SAND });

export function quarryShotEvents(block, start = 0) {
  const events = [];
  const captured = QUARRY_RULES.chargeMs / 1000;
  const fired = block ? captured + .5 : 0;
  const hit = [3, 0, -6];
  if (block) {
    for (let frame = 0; frame < Math.round(fired * 20); frame++) {
      const t = frame / 20;
      events.push([start + t, () => sfx.weaponCharge(Math.min(1, t / captured), true, 'quarry', t >= captured ? block : 0)]);
    }
    events.push([start + captured, () => sfx.quarryGrab(block, [-3, 0, -4])]);
  }
  events.push([start + fired, () => {
    sfx.weaponCharge(0, false);
    sfx.fire('quarry', { block, charge: block ? 1 : 0 });
  }]);
  events.push([start + fired + Math.hypot(...hit) / quarryProfile(block).speed, () => sfx.quarryImpact(block, hit)]);
  return events;
}

export function quarryReloadEvents(start = 0) {
  return [.17, .74, .875].map((fraction, i) =>
    [start + WEAPONS.quarry.reloadTime * fraction, () => sfx.reloadClick(i + 1, 'quarry')]);
}

export function quarryDemoEvents() {
  return [
    [0, () => sfx.draw('quarry')],
    ...quarryShotEvents(0, .6),
    ...Object.values(QUARRY_MATERIALS).flatMap((block, i) => quarryShotEvents(block, 1.4 + i * 1.8)),
    ...quarryReloadEvents(10.2),
  ];
}
