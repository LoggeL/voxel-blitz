/**
 * Which tip is on screen: one at a time, each once, none in a fight. No DOM and no clock of
 * its own, `now` is in milliseconds.
 */
import { TIPS, TIP_IDS } from './catalog.js';

export const TIP_RULES = Object.freeze({
  showMs: 11000,      // a tip leaves after this long, done or not
  readMs: 4000,       // on screen for less than this it does not count as shown
  gapMs: 12000,       // quiet between two tips
  settleMs: 3000,     // after a spawn
  calmMs: 6000,       // since the player last hit somebody or was hit
  lingerMs: 1500,     // the reason may drop out for this long (a mate stepping behind a wall)
});

export class TipTracker {
  /** onDone(id): the tip never comes back. */
  constructor({ done = [], onDone = () => {} } = {}) {
    this.done = new Set(done.filter(id => TIP_IDS.includes(id)));
    this.onDone = onDone;
    this.current = null;       // { tip, subject, seen, lostAt }
    this.fightAt = -Infinity;
    this.aliveAt = null;
    this.nextAt = 0;
    this.at = null;
  }

  /** The player did it, or has read it. */
  finish(id) {
    if (!TIP_IDS.includes(id) || this.done.has(id)) return;
    this.done.add(id);
    if (this.current?.tip.id === id) this.current = null;
    this.onDone(id);
  }

  fight(now) { this.fightAt = now; }

  _open(tip, s, now) {
    if (!s.ready) return false;
    if (tip.deploy) return s.deploying;
    return s.alive && now - this.aliveAt >= TIP_RULES.settleMs && now - this.fightAt >= TIP_RULES.calmMs;
  }

  _drop(now) {
    const { tip, seen } = this.current;
    this.current = null;
    if (seen >= TIP_RULES.readMs) this.finish(tip.id);
    if (seen > 0) this.nextAt = now + TIP_RULES.gapMs;
  }

  /** The tip to show for situation `s`, `{ id, tip, subject }`, or null. */
  update(now, s) {
    const dt = this.at === null ? 0 : Math.max(0, Math.min(500, now - this.at));
    this.at = now;
    if (!s.alive) this.aliveAt = null;
    else this.aliveAt ??= now;
    const held = this.current;
    if (s.alive || s.deploying) for (const tip of TIPS) if (!this.done.has(tip.id) && tip.done(s)) this.finish(tip.id);
    if (held) {
      if (this.current === held) {
        held.seen += dt;
        if (held.tip.when(s)) held.lostAt = null;
        else held.lostAt ??= now;
        if (!this._open(held.tip, s, now) || held.seen >= TIP_RULES.showMs
          || (held.lostAt !== null && now - held.lostAt >= TIP_RULES.lingerMs)) this._drop(now);
      } else this.nextAt = now + TIP_RULES.gapMs;
    }
    if (!this.current) {
      for (const tip of TIPS) {
        if (this.done.has(tip.id) || (!tip.deploy && now < this.nextAt) || !this._open(tip, s, now)) continue;
        const subject = tip.when(s);
        if (!subject) continue;
        this.current = { id: tip.id, tip, subject, seen: 0, lostAt: null };
        break;
      }
    }
    return this.current;
  }
}
