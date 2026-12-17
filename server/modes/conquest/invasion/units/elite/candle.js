// ASCENDED CANDLE: SPLIT CHARGE. The warhead that goes off on its target leaves three smaller charges
// around the crater; they blow after `delayMs`.
//   Tell:     a ring on the ground under each charge for the whole delay.
//   Counters: survive the first blast and step out of the rings; a candle shot down on the way drops no charges.
// Hooks: ./README.md
export const SPLIT = Object.freeze({
  count: 3,
  reach: Object.freeze([3.2, 4.8]),
  delayMs: 800,
  radius: 2.2,
  damage: 50,
  structureDamage: 140,
});

const TAU = Math.PI * 2;

export default {
  scale: 1.3,

  // Nothing to do while it lives: the trick is its death. The hook table wants a step.
  step() {},

  death(u, api) {
    if (u.data.phase !== 'spent') return;
    const a0 = api.rand() * TAU;
    for (let i = 0; i < SPLIT.count; i++) {
      const a = a0 + i / SPLIT.count * TAU, r = SPLIT.reach[0] + (SPLIT.reach[1] - SPLIT.reach[0]) * api.rand();
      const x = u.x + Math.cos(a) * r, z = u.z + Math.sin(a) * r, y = api.groundY(x, z) + 0.3;
      api.telegraph(x, y, z, SPLIT.radius, SPLIT.delayMs);
      api.explode(x, y, z, { radius: SPLIT.radius, damage: SPLIT.damage, structureDamage: SPLIT.structureDamage,
        style: 'shell', owner: u, delayMs: SPLIT.delayMs });
    }
  },
};
