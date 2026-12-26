// AT TURRET: a slow, heavy gun that prefers siege and heavy units and aims for
// their weak points. The round flies (the hit lands when it arrives) and bursts on impact.
import { turretKind } from './mgturret.js';

export const AT_SPEC = Object.freeze({
  weapon: 'atturret', cls: 'at', range: 72, minRange: 3.5, pivotY: 3.5, muzzle: 2.6,
  pitch: Object.freeze([-0.82, 0.75]), turn: 1.9, aligned: 0.07,
  damage: 520, spread: 0, burst: 1, burstGapMs: 0, intervalMs: 2700, speed: 150,
  weakFirst: true, splash: Object.freeze({ radius: 2.6, damage: 70, style: 'shell' }), bossWeight: 0.3,
  weight: Object.freeze({ light: 5, medium: 2, heavy: 0.5, siege: 0.35 }),
});

const turret = turretKind('atturret', AT_SPEC);

export default {
  ...turret,
  look(s, i, stage) {
    // The foundation on a slope outlives the collapse, or the rubble on it would hang in the air.
    return s.parts[i].level < 0 ? s.def.block : turret.look(s, i, stage);
  },
};
