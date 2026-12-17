// ASCENDED ZEALOT: MARTYR. A zealot that goes down leaves its ammunition pack burning: a ring marks the spot
// and the pack blows `delayMs` later.
//   Tell:     the ring under the body for the whole delay.
//   Counters: do not stand on the body, kill it at range, or shoot off the pack first: a pack that burst
//             on its own is gone and leaves nothing to blow.
// Hooks: ./README.md
export const MARTYR = Object.freeze({
  delayMs: 900,
  radius: 2.8,
  damage: 45,
  structureDamage: 120,
});

export default {
  scale: 1.25,

  // Nothing to do while it lives: the trick is its death. The hook table wants a step.
  step() {},

  death(u, api) {
    if (api.partLost(u, 'pack')) return;
    api.telegraph(u.x, u.y, u.z, MARTYR.radius, MARTYR.delayMs);
    api.explode(u.x, u.y + 0.4, u.z, { radius: MARTYR.radius, damage: MARTYR.damage, structureDamage: MARTYR.structureDamage,
      style: 'shell', owner: u, delayMs: MARTYR.delayMs });
  },
};
