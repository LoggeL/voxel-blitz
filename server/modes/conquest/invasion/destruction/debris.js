// Loose rubble: what fallen chunks, shelled walls and collapsed defences leave lying about (the engine's own
// rubble cells plus the heaps of player structures). It slows light units, never soldiers, who use it as cover;
// big hulls grind it down (trample.js) and any explosion throws it clear (craters.js sweep).
import { pack } from '../../../../sim/structure-field.js';
import { solid } from './materials.js';

export const DEBRIS_RULES = Object.freeze({
  /** Speed on rubble by nav class; the effect lasts `holdMs` past the last step on it. */
  slow: Object.freeze({ small: 0.5, climber: 0.7, infantry: 0.58, leaper: 0.7, jetpack: 0.58, heavy: 0.8 }),
  holdMs: 450, everyTicks: 14, max: 6000,
});

export function createDebris(site) {
  const { policy, engine, block } = site;
  let heaps = new Set(), cursor = 0;

  /** Is (x, y, z) a block of loose rubble? */
  function loose(x, y, z) {
    if (x < 0 || y < 1 || z < 0) return false;
    const key = pack(x, y, z);
    if (!heaps.has(key) && !engine.structure?.rubbleCells?.has(key)) return false;
    if (solid(block(x, y, z))) return true;
    heaps.delete(key);
    return false;
  }

  return {
    loose,
    /** Register blocks a collapsed structure left as rubble. */
    note(x, y, z) { if (heaps.size < DEBRIS_RULES.max) heaps.add(pack(x, y, z)); },
    reset() { heaps = new Set(); cursor = 0; },
    tick() {
      const units = policy.units?.list?.() ?? [];
      if (!units.length || !policy.units.api) return;
      for (let n = Math.ceil(units.length / DEBRIS_RULES.everyTicks); n > 0; n--) {
        const u = units[cursor = (cursor + 1) % units.length], factor = DEBRIS_RULES.slow[u.def.nav];
        if (!factor || u.motion) continue;
        const x = Math.floor(u.x), y = Math.floor(u.y - 0.2), z = Math.floor(u.z);
        if (loose(x, y, z) || loose(x, y + 1, z)) policy.units.api.speedMul(u, 'rubble', factor, DEBRIS_RULES.holdMs);
      }
    },
  };
}
