// Metres relative to the feet, front is -Z. The first zone of each
// destructible component owns the hit points and its bit in the wire mask.
export const box = (id, min, max, extra) =>
  Object.freeze({ id, min: Object.freeze(min), max: Object.freeze(max), ...extra });
export const part = (id, min, max, hp, weak = 1.65) =>
  box(id, min, max, { hp, weak, dropOnBreak: true });
export function sortieUnit(id, stats, zones) {
  return Object.freeze({ id, name: id.toUpperCase(), flyHeight: 0, speed: 0, boss: false, noElite: true,
    wallDps: 0, maxAlive: 1, unlockWave: 99, ...stats, zones: Object.freeze(zones) });
}
