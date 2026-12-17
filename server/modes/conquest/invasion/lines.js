// The defence lines: units take the front post by standing on it, the front
// falls back one line west, and soldiers retake a lost post in the build phase.
import { INVASION_RULES } from '../../../../shared/invasion/rules.js';
import { UNIT_STATE } from '../../../../shared/invasion/wire.js';

const HELD = 'held', CONTESTED = 'contested', LOST = 'lost';

export class Lines {
  constructor(policy) {
    this.policy = policy;
    this.layout = null;
    this.lines = [];
    this.front = 1;
    this.fallback = null;
    this.reclaiming = false;
    this.reclaimUsed = false;
  }

  reset(layout) {
    this.layout = layout;
    this.lines = (layout?.lines ?? []).map(line => ({ n: line.n, name: line.name, flag: line.flag, def: line,
      state: HELD, capture: 0 }));
    this.front = this.lines[0]?.n ?? 1;
    /** The last loss: `{ from, to, until, safeUntil }` in server ms, until the new front may fall again. */
    this.fallback = null;
    this.reclaiming = false;
    this.reclaimUsed = false;
    this._apply();
  }

  get now() { return this.policy.engine?.now ?? 0; }
  get(n) { return this.lines.find(line => line.n === n) ?? null; }
  frontLine() { return this.get(this.front); }
  /** Every line has fallen. */
  get overrun() { return this.lines.length > 0 && this.lines.every(line => line.state === LOST); }

  _postOf(n) {
    const post = this.get(n)?.def.post ?? { x: 0, y: 0, z: 0, radius: 12 };
    return { x: post.x, y: post.y, z: post.z, radius: post.radius ?? 12, line: n };
  }

  /** The command post the defenders hold: `{ x, y, z, radius, line }`. */
  objective() { return this._postOf(this.front); }

  /** The post the Choir marches on: the front one, except right after a loss, when it first occupies the fallen post. */
  choirObjective() {
    const fall = this.fallback;
    return this._postOf(fall && this.now < fall.until ? fall.from : this.front);
  }

  /** A new build phase: one lost line may be retaken in it. */
  onBuildStart() {
    this.reclaimUsed = false;
    this.reclaiming = false;
  }

  /** Navigation region: the front post, its spawns and everything the Choir can stand on in between. */
  region(dimensions) {
    const line = this.frontLine()?.def;
    if (!line) return { x0: 0, z0: 0, x1: dimensions.sx, z1: dimensions.sz };
    let x0 = line.post.x - 60, x1 = line.post.x + 60;
    for (const rect of line.spawns ?? []) { x0 = Math.min(x0, rect.x - 16); x1 = Math.max(x1, rect.x + (rect.w ?? 0) + 16); }
    // Stragglers of the line that just fell stand further east.
    const prior = this.get(this.front - 1)?.def;
    if (prior) for (const rect of prior.spawns ?? []) x1 = Math.max(x1, rect.x + (rect.w ?? 0) + 16);
    // A slow unit (CATHEDRAL, ORGANIST) can be two lines behind the front: outside the field it would stick on the terrain.
    for (const u of this.policy.units?.units?.values() ?? []) if (u.alive) x1 = Math.max(x1, u.x + 16);
    return { x0: Math.max(0, x0), z0: 0, x1: Math.min(dimensions.sx, x1), z1: dimensions.sz };
  }

  /** Force the front to line `n` (debug): lines east of it are lost, the rest held. */
  setFront(n) {
    const target = this.get(n);
    if (!target) return false;
    for (const line of this.lines) { line.state = line.n < n ? LOST : HELD; line.capture = line.n < n ? 1 : 0; }
    this.front = n;
    this.fallback = null;
    this._apply();
    return true;
  }

  /** Debug: the front post falls now, lock or not. */
  forceLoss() {
    const front = this.frontLine();
    if (!front || front.state === LOST) return false;
    front.state = LOST;
    this._changed(front);
    this._fallBack(front);
    return true;
  }

  /** One step while the match is live. dtMs in milliseconds; phase 'build' or 'assault'. */
  step(dtMs, phase) {
    const rules = INVASION_RULES.capture, now = this.now;
    if (this.fallback && now >= this.fallback.safeUntil) this.fallback = null;
    const front = this.frontLine();
    if (front && front.state !== LOST) {
      const { units, soldiers } = this._presence(front.def.post);
      const before = front.state;
      if (units > 0 && soldiers === 0) {
        const rate = Math.min(rules.maxRate, 1 + (units - 1) * rules.perExtraUnit);
        // A front that just took over cannot fall straight away.
        const cap = this.fallback?.to === front.n ? Math.max(front.capture, rules.lockCap) : 1;
        front.capture = Math.min(cap, front.capture + rate * dtMs / rules.fullMs);
      } else if (units === 0) {
        front.capture = Math.max(0, front.capture - dtMs / rules.decayMs);
      }
      front.state = front.capture >= 1 ? LOST : (units > 0 || front.capture > 0 ? CONTESTED : HELD);
      if (front.state !== before) this._changed(front);
      if (front.state === LOST) this._fallBack(front);
    }
    this.reclaiming = false;
    if (phase !== 'build') return;
    // Reclaim: the nearest lost line can be retaken while no wave runs, once per build phase.
    const lost = this.get(this.front - 1);
    if (!lost || lost.state !== LOST) return;
    const { units, soldiers } = this._presence(lost.def.post);
    if (soldiers > 0 && units === 0 && !this.reclaimUsed) {
      this.reclaiming = true;
      lost.capture = Math.max(0, lost.capture - dtMs / rules.reclaimMs);
    } else lost.capture = Math.min(1, lost.capture + dtMs / rules.reclaimDecayMs);
    if (lost.capture <= 0) {
      // Only the front decays: the line that stops being the front must not stay contested behind it.
      const old = this.frontLine();
      if (old && old.state !== LOST) { old.capture = 0; old.state = HELD; }
      lost.state = HELD;
      this.front = lost.n;
      this.fallback = null;
      this.reclaiming = false;
      this.reclaimUsed = true;
      this._apply();
      this._changed(lost);
      this.policy.onLineReclaimed?.(lost);
    }
  }

  _fallBack(line) {
    const rules = INVASION_RULES.capture, now = this.now;
    line.capture = 1;
    const next = this.lines.find(other => other.n > line.n && other.state !== LOST);
    if (next) {
      this.front = next.n;
      next.capture = 0;
      next.state = HELD;
      this.fallback = { from: line.n, to: next.n, until: now + rules.fallbackMs, safeUntil: now + rules.relockMs };
    } else this.fallback = null;
    this._apply();
    this.policy.onLineLost?.(line, next ?? null);
  }

  _changed(line) {
    this.policy.fx.push(['line', line.n, line.state]);
    this._apply();
  }

  _apply() { this.policy.onLinesChanged?.(); }

  _presence(post) {
    const rules = INVASION_RULES.capture, r = post.radius ?? 12, r2 = r * r;
    let units = 0, soldiers = 0;
    for (const u of this.policy.units.units.values()) {
      // A unit that is collapsing or crashing is still alive until its last blast, but takes nothing.
      if (!u.alive || u.state === UNIT_STATE.DYING || u.data?.mode === 'dying' || u.motion?.kind === 'crash') continue;
      const dx = u.x - post.x, dz = u.z - post.z, reach = r + u.def.radius;
      if (dx * dx + dz * dz > reach * reach) continue;
      const ground = u.def.nav === 'air' ? u.y - u.def.flyHeight : u.y;
      if (u.def.nav === 'air' || Math.abs(ground - post.y) > rules.presenceDy) continue;
      units++;
    }
    for (const p of this.policy.engine.entities.values()) {
      if (p.state !== 'alive' || this.policy.roles?.isDown?.(p) === true) continue;
      if ((p.x - post.x) ** 2 + (p.z - post.z) ** 2 > r2 || Math.abs(p.y - post.y) > rules.presenceDy) continue;
      soldiers++;
    }
    return { units, soldiers };
  }

  snapshot() {
    return this.lines.map(line => ({ n: line.n, name: line.name, flag: line.flag, state: line.state,
      capture: Math.round(line.capture * 100) / 100 }));
  }

  /** `match.conquest.invasion.fallback`: the running retreat window, or null. */
  fallbackSnapshot() {
    const fall = this.fallback;
    if (!fall || this.now >= fall.safeUntil) return null;
    return { from: fall.from, to: fall.to, until: Math.round(fall.until), safeUntil: Math.round(fall.safeUntil) };
  }

  /** `match.conquest.invasion.reclaim`: the line that can be retaken now, or null. */
  reclaimSnapshot(phase) {
    if (phase !== 'build' || this.reclaimUsed) return null;
    const lost = this.get(this.front - 1);
    if (!lost || lost.state !== LOST) return null;
    return { n: lost.n, name: lost.name, progress: Math.round((1 - lost.capture) * 100) / 100, holding: this.reclaiming };
  }
}
