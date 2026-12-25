/**
 * One voice. Whatever has to be put into words during a match shares a single line of text (radio/card.js): the callouts
 * of the HUD and the extras (`ctx.announce`) and the radio. Nobody else writes sentences on the screen.
 *
 *   say(item, now)        { key, title, detail, tone, ms, priority, target, wait }: queues it, or refreshes the one with its key.
 *                         `wait`: how long it stays worth saying while something else is being said (WAIT_MS)
 *   update(now, reading)  the callout on screen or null; `reading`: a radio line is up, only what is urgent cuts into it
 *   covers(key, now)      true for a radio line that says what a callout has just said (radio/index.js drops it)
 */
const URGENT = 4;
const WAIT_MS = 5000;
const QUEUE = 4;
const COVER_MS = 9000;

/** Radio lines (start of their key) that repeat a callout (start of its key). */
const SAME = Object.freeze([
  ['breach:', ['breach:']], ['lost:', ['lost:']], ['retaken:', ['retaken:']], ['clear:', ['clear:']],
  ['bestiary:thief', ['bestiary.rob', 'bestiary.away', 'bestiary.burst']],
  ['encore:doctrine', ['encore:doctrine']], ['encore:go', ['encore:go']], ['encore:scorch', ['encore:scorch']],
  ['strider:off', ['refectory.blow']], ['airship:', ['airship.inside', 'airship.mark']],
  ['bertha:ready', ['bertha.ready']],
]);
const sameAs = key => SAME.find(([callout]) => key.startsWith(callout))?.[1] ?? [];
/** A new wave or phase makes the callout of the one before stale. */
const ofPhase = key => key.startsWith('wave:') || key.startsWith('clear:');

export class Voice {
  constructor() { this.clear(); }

  clear() {
    this.queue = [];
    this.current = null;
    this.covered = new Map();   // start of a radio key -> until
  }

  say(item, now) {
    if (ofPhase(item.key)) {
      if (this.current && ofPhase(this.current.key) && this.current.key !== item.key) this.current = null;
      this.queue = this.queue.filter(q => !ofPhase(q.key) || q.key === item.key);
    }
    for (const start of sameAs(item.key)) this.covered.set(start, now + COVER_MS);
    if (this.current?.key === item.key) { Object.assign(this.current, item, { until: now + item.ms }); return; }
    const queued = this.queue.find(q => q.key === item.key);
    if (queued) { Object.assign(queued, item); return; }
    this.queue.push({ ...item, at: now });
    this.queue.sort((a, b) => b.priority - a.priority);
    this.queue.length = Math.min(this.queue.length, QUEUE);
  }

  update(now, reading = false) {
    if (this.current && now >= this.current.until) this.current = null;
    // What waited out its moment is not said any more.
    this.queue = this.queue.filter(q => now - q.at < (q.wait ?? WAIT_MS));
    const next = this.queue[0];
    if (next && (this.current ? next.priority > this.current.priority : !reading || next.priority >= URGENT)) {
      this.queue.shift();
      this.current = { ...next, until: now + next.ms };
    }
    return this.current;
  }

  covers(key, now) {
    for (const [start, until] of this.covered) if (now < until && key.startsWith(start)) return true;
    return false;
  }
}
