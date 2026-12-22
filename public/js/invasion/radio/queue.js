/**
 * The radio channel: a priority queue that plays one line at a time. Pure logic, time comes in as `now` (ms).
 *
 *   push(id, now, { vars, key, cooldown, priority, ttl, onDrop, exclusive }) -> accepted
 *   update(now, hold) -> the line on air { serial, id, key, text, tone, duration, startedAt, until } | null; `hold`: a callout
 *     has the one line of text (voice.js), so the line on air ends and no other starts
 *   drop(predicate) removes waiting lines that went stale; reset() forgets everything (new match).
 *
 * `ally` lines (the soldiers around the player) never spend that budget; `call` is the callsign on the card.
 * Lines below `urgent` are rate limited (a calm gap and a budget per window). A much more important line
 * cuts into the one on air once that has been readable for a moment; an `exclusive` line cuts in at once.
 */
import { LINES, usableVariants, fillLine } from './lines.js';

export const TIMING = Object.freeze({
  gapMs: 450,
  calmGapMs: 1500,
  windowMs: 40000,
  windowMax: 4,
  urgent: 70,
  cutPriority: 84,
  cutLead: 10,
  cutAfterMs: 1400,
  minMs: 3600,
  maxMs: 7500,
  baseMs: 2300,
  charMs: 42,
  queueMax: 10,
});

export class RadioQueue {
  constructor({ rand = Math.random, lines = LINES, timing = TIMING } = {}) {
    this.rand = rand;
    this.lines = lines;
    this.timing = timing;
    this.reset();
  }

  reset() {
    this.waiting = [];
    this.current = null;
    this.accepted = new Map();   // key -> time it was last accepted
    this.bags = new Map();       // line id -> variant indices not used yet this round
    this.lastVariant = new Map();
    this.calmStarts = [];        // start times of non-urgent lines inside the window
    this.lastEnd = -Infinity;
    this.order = 0;
    this.serial = this.serial ?? 0;
  }

  clear() { this.reset(); }

  push(id, now, { vars = {}, key = id, cooldown = 0, priority, ttl, onDrop = null, exclusive = false, call = null } = {}) {
    const def = this.lines[id];
    if (!def || !usableVariants(def, vars).length) return false;
    const last = this.accepted.get(key);
    if (cooldown > 0 && last !== undefined && now - last < cooldown) return false;
    if (this.current?.key === key) return false;
    const queued = this.waiting.find(entry => entry.key === key);
    if (queued) {
      queued.vars = vars;
      queued.id = id;
      queued.call = call;
      queued.tone = def.tone;
      return true;
    }
    const entry = { id, key, vars, onDrop, exclusive, call, ally: def.ally === true, tone: def.tone, priority: priority ?? def.priority,
      expires: now + (ttl ?? def.ttl), order: ++this.order };
    if (exclusive) {
      this._dropAll();
      this.current = null;
      this.lastEnd = -Infinity;
    } else if (this.waiting.some(other => other.exclusive) || this.current?.exclusive) {
      return false;
    }
    this.waiting.push(entry);
    this.accepted.set(key, now);
    if (this.waiting.length > this.timing.queueMax) {
      let worst = 0;
      for (let i = 1; i < this.waiting.length; i++) if (this.waiting[i].priority < this.waiting[worst].priority) worst = i;
      const [out] = this.waiting.splice(worst, 1);
      this._dropped(out);
      if (out === entry) return false;
    }
    return true;
  }

  drop(predicate) {
    this.waiting = this.waiting.filter(entry => {
      if (!predicate(entry)) return true;
      this._dropped(entry);
      return false;
    });
  }

  _dropAll() { this.drop(() => true); }

  _dropped(entry) {
    this.accepted.delete(entry.key);
    entry.onDrop?.();
  }

  _variant(id, vars) {
    const def = this.lines[id], usable = usableVariants(def, vars);
    let bag = (this.bags.get(id) ?? []).filter(i => usable.includes(i));
    if (!bag.length) bag = usable.slice();
    const last = this.lastVariant.get(id);
    const choices = bag.length > 1 ? bag.filter(i => i !== last) : bag;
    const pick = choices[Math.min(choices.length - 1, Math.floor(this.rand() * choices.length))];
    this.bags.set(id, bag.filter(i => i !== pick));
    this.lastVariant.set(id, pick);
    return fillLine(def.lines[pick], vars);
  }

  update(now, hold = false) {
    const t = this.timing;
    this.drop(entry => now > entry.expires);
    if (hold) {
      this.current = null;
      this.lastEnd = now;
      return null;
    }
    let best = null;
    for (const entry of this.waiting) {
      if (!best || entry.priority > best.priority || (entry.priority === best.priority && entry.order < best.order)) best = entry;
    }
    const on = this.current;
    if (on) {
      if (now >= on.until) {
        this.current = null;
        this.lastEnd = on.until;
      } else if (best && best.priority >= t.cutPriority && best.priority - on.priority >= t.cutLead && now - on.startedAt >= t.cutAfterMs) {
        this.current = null;
        this.lastEnd = -Infinity;
      } else return on;
    }
    if (!best) return null;
    const urgent = best.priority >= t.urgent;
    if (now - this.lastEnd < (urgent ? t.gapMs : t.calmGapMs)) return null;
    if (!urgent && !best.ally) {
      while (this.calmStarts.length && now - this.calmStarts[0] >= t.windowMs) this.calmStarts.shift();
      if (this.calmStarts.length >= t.windowMax) return null;
      this.calmStarts.push(now);
    }
    this.waiting.splice(this.waiting.indexOf(best), 1);
    const text = this._variant(best.id, best.vars);
    const duration = Math.min(t.maxMs, Math.max(t.minMs, t.baseMs + text.length * t.charMs));
    this.current = { serial: ++this.serial, id: best.id, key: best.key, text, tone: best.tone,
      call: best.call, priority: best.priority, exclusive: best.exclusive, duration, startedAt: now, until: now + duration };
    return this.current;
  }
}
