// How hard the running wave presses on the team, and what the director makes of it.
//
// `stress` (0 calm .. 1 breaking) rises with soldiers lost, with the capture bar of the front
// and with a lost line, and fades over time. A calm team gets the next push sooner, and part of
// the wave's reserve on top of it; a team that is being overrun gets a longer lull and no
// reserves. The reserve is bounded, so a wave is never more than `reserveShare` over its budget.
export const PACING_RULES = Object.freeze({
  /** Stress of one soldier lost, divided by the square root of the squad. */
  perDeath: 0.5,
  lineLost: 0.7,
  /** The capture bar of the front counts in full. */
  capture: 1,
  /** Seconds after which half of the stress from losses is gone. */
  halfLifeS: 35,
  /** The next push is called at this share of the last one: [calm, stressed]. */
  clearShare: Object.freeze([0.72, 0.15]),
  /** The lull before it, ms: [calm, stressed]. */
  lullMs: Object.freeze([3000, 14000]),
  /** Reserves come only below this stress, for the first time in this wave, and in these portions of the wave's budget. */
  calmBelow: 0.3,
  reserveFrom: 2,
  reserveShare: 0.45,
  portion: 0.18,
});

/** What the encore makes of it at full pace (`pace` 1): shorter lulls, pushes that overlap more, less patience with a slow one. */
export const ENCORE_PACE = Object.freeze({ lull: 0.5, clearShare: 0.15, patience: 0.65 });

const clamp01 = v => Math.max(0, Math.min(1, v));

export class Pacing {
  constructor(rules = PACING_RULES) { this.rules = rules; this.reset(); }

  reset() { this.loss = 0; this.at = null; this.startWave(0, 0); }

  /** `budget` is what the director may spend on the wave, in points; `pace` 0..1 only in the encore. */
  startWave(wave, budget, pace = 0) {
    this.wave = wave;
    this.pace = pace;
    this.portion = budget * this.rules.portion;
    this.reserve = wave >= this.rules.reserveFrom ? budget * this.rules.reserveShare : 0;
  }

  _fade(now) {
    if (this.at !== null && now > this.at) this.loss *= Math.pow(0.5, (now - this.at) / 1000 / this.rules.halfLifeS);
    this.at = now;
  }

  soldierLost(now, squad) { this._fade(now); this.loss = Math.min(1, this.loss + this.rules.perDeath / Math.sqrt(Math.max(1, squad))); }
  lineLost(now) { this._fade(now); this.loss = Math.min(1, this.loss + this.rules.lineLost); }

  stress(now, capture = 0) {
    this._fade(now);
    return clamp01(this.loss + capture * this.rules.capture);
  }

  _between([calm, hard], stress) { return calm + (hard - calm) * clamp01(stress); }
  clearShare(stress) { return this._between(this.rules.clearShare, stress) + ENCORE_PACE.clearShare * this.pace; }
  lullMs(stress) { return Math.round(this._between(this.rules.lullMs, stress) * (1 - (1 - ENCORE_PACE.lull) * this.pace)); }
  /** Factor on the time a push has to walk in before the next one is called. */
  get patience() { return 1 - (1 - ENCORE_PACE.patience) * this.pace; }

  /** Points of reserves for the push that is about to start; they are taken out of the reserve. */
  draw(stress) {
    if (!(stress < this.rules.calmBelow)) return 0;
    const points = Math.min(this.reserve, this.portion * (1 - stress));
    this.reserve -= points;
    return points;
  }
}
