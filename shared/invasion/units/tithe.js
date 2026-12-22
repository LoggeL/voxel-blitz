/**
 * TITHE stats and hit volumes. Local space: metres, origin at ground contact, +Y up, forward = -Z.
 * A collection box on short legs. The coin drawer at the back is the weak spot: whoever chases it sees it.
 *   pipe  its whistle: without it, it neither squeals nor jumps aside
 *   lid   without it, the coins fly out at every step
 *   legs  without them it hobbles
 */
const zone = (id, min, max, extra = {}) => Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });

export default Object.freeze({
  id: 'tithe',
  name: 'TITHE',
  armor: 'light',
  hp: 620,
  speed: 5.4,
  radius: 0.65,
  height: 1.9,
  nav: 'infantry',
  flyHeight: 0,
  cost: 10,
  unlockWave: 3,
  /** It has no ascended form. */
  noElite: true,
  maxAlive: 2,
  supply: 60,
  boss: false,
  wallDps: 25,
  zones: Object.freeze([
    zone('drawer', [-0.38, 0.66, 0.46], [0.38, 1.16, 0.72], { weak: 2.2 }),
    zone('pipe', [0.24, 1.66, -0.06], [0.54, 2.42, 0.28], { hp: 45, dropOnBreak: true }),
    zone('lid', [-0.62, 1.46, -0.52], [0.62, 1.9, 0.52], { hp: 120, stagger: 500, dropOnBreak: true }),
    zone('body', [-0.64, 0.52, -0.56], [0.64, 1.46, 0.48]),
    zone('legs', [-0.52, 0, -0.44], [0.52, 0.52, 0.44], { hp: 100, stagger: 900, slow: 0.62 }),
  ]),
});
