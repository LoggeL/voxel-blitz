// The defence lines: units take the front post by outweighing the soldiers on it, a
// giant on it can only be slowed down, the front falls back one line west, and soldiers push it east again by holding the
// lost post behind it: quickly in the build phase, slowly while a wave runs.
import { INVASION_RULES } from '../../../../shared/invasion/rules.js';
import { UNIT_STATE } from '../../../../shared/invasion/wire.js';

/** What stands on the post counts by its bulk against the soldiers who hold it. */
export const PRESS = Object.freeze({
  weight: Object.freeze({ light: 1, medium: 1.5, heavy: 4, siege: 8 }),
  /** One soldier on the post holds that much; the bar only moves with what is left over. */
  soldier: 5,
  /** A boss or the ABBOT on its feet takes the post at this share of the pace however many soldiers stand there. */
  giant: 0.4,
  /** A line a giant took is no breather: the next one is locked for this share of capture.relockMs. */
  relock: 0.55,
  /** The word about it, at most this often. */
  sayMs: 45000,
});

const HELD = 'held', CONTESTED = 'contested', LOST = 'lost';

/** Retaking a lost post while a wave is running. The build phase uses INVASION_RULES.capture.reclaim*. */
export const RETAKE = Object.freeze({
  /** One soldier alone on the post; every further one adds `perExtra`, up to `maxRate`. */
  ms: 28000, perExtra: 0.2, maxRate: 1.6,
  /** Nobody on the post: the progress drains this slowly. With the Choir on it, at capture.reclaimDecayMs. */
  idleDecayMs: 20000,
  /** A post that just fell stays the Choir's for this long. */
  settleMs: 35000,
  /** After any retake, before a wave allows the next one. */
  cooldownMs: 75000,
  /** A front taken back during a wave cannot fall past capture.lockCap for this long. */
  holdMs: 40000,
  /** Supply for a retake during a wave, once per line and wave. */
  reward: 500,
});

export class Lines {
  constructor(policy) {
    this.policy = policy;
    this.layout = null;
    this.lines = [];
    this.front = 1;
    this.fallback = null;
    this.reclaiming = false;
    this.reclaimUsed = false;
    this.hold = null;
    this.retakeLockUntil = -Infinity;
    this.retakeBlocked = false;
    /** The boss on the front post in the last step, and when the radio may name one again. */
    this.giant = null;
    this.warnAt = -Infinity;
  }

  reset(layout) {
    this.layout = layout;
    this.lines = (layout?.lines ?? []).map(line => ({ n: line.n, name: line.name, flag: line.flag, def: line,
      state: HELD, capture: 0, lostAt: -Infinity }));
    this.front = this.lines[0]?.n ?? 1;
    /** The last loss: `{ from, to, until, safeUntil }` in server ms, until the new front may fall again. */
    this.fallback = null;
    this.reclaiming = false;
    this.reclaimUsed = false;
    /** The front that was last taken back during a wave, while it cannot fall: `{ n, until }`. */
    this.hold = null;
    this.retakeLockUntil = -Infinity;
    /** Choir units or field guns stand on the post that is next to be retaken. */
    this.retakeBlocked = false;
    this.giant = null;
    this.warnAt = -Infinity;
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

  /** Navigation region: the goal line's post, its spawns, any active back/boss entry, and live units. */
  region(dimensions, lineN = this.front) {
    const line = (this.get(lineN) ?? this.frontLine())?.def;
    if (!line) return { x0: 0, z0: 0, x1: dimensions.sx, z1: dimensions.sz };
    let x0 = line.post.x - 60, x1 = line.post.x + 60;
    for (const rect of line.spawns ?? []) { x0 = Math.min(x0, rect.x - 16); x1 = Math.max(x1, rect.x + (rect.w ?? 0) + 16); }
    // Stragglers of the line that just fell stand further east.
    const prior = this.get(line.n - 1)?.def;
    if (prior) for (const rect of prior.spawns ?? []) x1 = Math.max(x1, rect.x + (rect.w ?? 0) + 16);
    // Keep any active boss/back entry covered across mid-wave front transitions.
    const back = this.policy.units?.nav?.entry;
    if (back) { x0 = Math.min(x0, back.x - 16); x1 = Math.max(x1, back.x + (back.w ?? 0) + 16); }
    // A slow unit (CATHEDRAL, ORGANIST) can be two lines behind the front: outside the field it would stick on the terrain.
    // Field guns never ask the way.
    for (const u of this.policy.units?.units?.values() ?? []) {
      if (u.alive && !u.def.static) { x0 = Math.min(x0, u.x - 16); x1 = Math.max(x1, u.x + 16); }
    }
    return { x0: Math.max(0, x0), z0: 0, x1: Math.min(dimensions.sx, x1), z1: dimensions.sz };
  }

  /** Force the front to line `n` (debug): lines east of it are lost, the rest held. */
  setFront(n) {
    const target = this.get(n);
    if (!target) return false;
    for (const line of this.lines) {
      line.state = line.n < n ? LOST : HELD;
      line.capture = line.n < n ? 1 : 0;
      line.lostAt = -Infinity;
    }
    this.front = n;
    this.fallback = null;
    this.hold = null;
    this.retakeLockUntil = -Infinity;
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
    if (this.hold && now >= this.hold.until) this.hold = null;
    const front = this.frontLine();
    if (front && front.state !== LOST) {
      const { units, emplaced, soldiers, weight, giant } = this._presence(front.def.post);
      const before = front.state;
      // Field guns hold ground but take none: only units that march count toward a capture.
      const share = !units ? 0 : soldiers ? Math.max(giant ? PRESS.giant : 0, 1 - soldiers * PRESS.soldier / weight) : 1;
      this.giant = giant;
      if (share > 0) {
        const rate = share * Math.min(rules.maxRate, 1 + (units - 1) * rules.perExtraUnit);
        if (giant && soldiers) this._warn(giant, front, now);
        // A front that just took over, or was just taken back, cannot fall straight away.
        const locked = this.fallback?.to === front.n || this.hold?.n === front.n;
        const cap = locked ? Math.max(front.capture, rules.lockCap) : 1;
        front.capture = Math.min(cap, front.capture + rate * dtMs / rules.fullMs);
      } else if (units + emplaced === 0) {
        front.capture = Math.max(0, front.capture - dtMs / rules.decayMs);
      }
      front.state = front.capture >= 1 ? LOST : (units + emplaced > 0 || front.capture > 0 ? CONTESTED : HELD);
      if (front.state !== before) this._changed(front);
      if (front.state === LOST) this._fallBack(front);
    }
    this.reclaiming = false;
    this.retakeBlocked = false;
    const assault = phase === 'assault';
    if ((!assault && phase !== 'build') || this.policy.terms?.noRetake) return;
    // Only the nearest lost line can be retaken: once per build phase, and during a wave
    // once the post has settled and the last retake is some time ago.
    const lost = this.get(this.front - 1);
    if (!lost || lost.state !== LOST) return;
    const { units, emplaced, soldiers } = this._presence(lost.def.post);
    this.retakeBlocked = units + emplaced > 0;
    const open = assault ? this._lockedUntil(lost) <= now : !this.reclaimUsed;
    if (open && soldiers > 0 && !this.retakeBlocked) {
      this.reclaiming = true;
      const span = assault ? RETAKE.ms / Math.min(RETAKE.maxRate, 1 + (soldiers - 1) * RETAKE.perExtra) : rules.reclaimMs;
      lost.capture = Math.max(0, lost.capture - dtMs / span);
    } else {
      const decay = assault && !this.retakeBlocked ? RETAKE.idleDecayMs : rules.reclaimDecayMs;
      lost.capture = Math.min(1, lost.capture + dtMs / decay);
    }
    if (lost.capture <= 0) this._retaken(lost, assault);
  }

  /** Soldiers stand on the post and the bar runs all the same: they have to know why. */
  _warn(u, front, now) {
    if (now < this.warnAt) return;
    this.warnAt = now + PRESS.sayMs;
    this.policy.fx.push(['banner', `press:${front.n}:${u.n}`, `${u.def.name} IS TAKING LINE ${front.n}`, 'HOLDING THE POST ONLY SLOWS IT · BRING IT DOWN', 'danger', 4600, u.x, u.z, 0, 6]);
  }

  _lockedUntil(lost) { return Math.max(lost.lostAt + RETAKE.settleMs, this.retakeLockUntil); }

  _retaken(lost, assault) {
    const now = this.now;
    // Only the front decays: the line that stops being the front must not stay contested behind it.
    const old = this.frontLine();
    if (old && old.state !== LOST) { old.capture = 0; old.state = HELD; }
    lost.state = HELD;
    lost.capture = 0;
    this.front = lost.n;
    this.fallback = null;
    this.reclaiming = false;
    if (!assault) this.reclaimUsed = true;
    this.retakeLockUntil = now + RETAKE.cooldownMs;
    this.hold = assault ? { n: lost.n, until: now + RETAKE.holdMs } : null;
    this._apply();
    this._changed(lost);
    this.policy.onLineReclaimed?.(lost, { assault });
  }

  _fallBack(line) {
    const rules = INVASION_RULES.capture, now = this.now, relockMs = rules.relockMs * (this.giant ? PRESS.relock : 1);
    this.giant = null;
    line.capture = 1;
    line.lostAt = now;
    this.hold = null;
    const next = this.lines.find(other => other.n > line.n && other.state !== LOST);
    if (next) {
      this.front = next.n;
      next.capture = 0;
      next.state = HELD;
      this.fallback = { from: line.n, to: next.n, until: now + rules.fallbackMs, safeUntil: now + relockMs };
    } else this.fallback = null;
    this._apply();
    this.policy.onLineLost?.(line, next ?? null);
  }

  _changed(line) {
    this.policy.fx.push(['line', line.n, line.state]);
    this._apply();
  }

  _apply() { this.policy.onLinesChanged?.(); }

  /** Who is on a post: marching Choir units with their weight and the giant among them, Choir field guns, and soldiers on their feet. */
  _presence(post) {
    const rules = INVASION_RULES.capture, r = post.radius ?? 12, r2 = r * r;
    let units = 0, emplaced = 0, soldiers = 0, weight = 0, giant = null;
    for (const u of this.policy.units.units.values()) {
      // A unit that is collapsing or crashing is still alive until its last blast, but takes nothing.
      if (!u.alive || u.state === UNIT_STATE.DYING || u.data?.mode === 'dying' || u.motion?.kind === 'crash') continue;
      const dx = u.x - post.x, dz = u.z - post.z, reach = r + u.def.radius;
      if (dx * dx + dz * dz > reach * reach) continue;
      const ground = u.def.nav === 'air' ? u.y - u.def.flyHeight : u.y;
      if (u.def.nav === 'air' || Math.abs(ground - post.y) > rules.presenceDy) continue;
      if (u.def.static) { emplaced++; continue; }
      units++;
      weight += PRESS.weight[u.def.armor] ?? 1;
      // On its knees, reeling or thrown it holds nothing down: that is the way to stop it.
      if ((u.def.boss || u.type === INVASION_RULES.director.miniboss) && u.state !== UNIT_STATE.STAGGER && u.data.mode !== 'kneel' && u.data.mode !== 'down' && !u.motion) giant ??= u;
    }
    for (const p of this.policy.engine.entities.values()) {
      if (p.state !== 'alive' || this.policy.roles?.isDown?.(p) === true) continue;
      if ((p.x - post.x) ** 2 + (p.z - post.z) ** 2 > r2 || Math.abs(p.y - post.y) > rules.presenceDy) continue;
      soldiers++;
    }
    return { units, emplaced, soldiers, weight, giant };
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

  /**
   * `match.conquest.invasion.reclaim`: the lost line behind the front, or null when this phase allows no retake.
   * `{ n, name, progress, holding }`, plus `blocked` while the Choir is on the post and, during a wave,
   * `assault` and `lockedUntil` (server ms) while the retake is not open yet.
   */
  reclaimSnapshot(phase) {
    if ((phase === 'build' ? this.reclaimUsed : phase !== 'assault') || this.policy.terms?.noRetake) return null;
    const lost = this.get(this.front - 1);
    if (!lost || lost.state !== LOST) return null;
    const out = { n: lost.n, name: lost.name, progress: Math.round((1 - lost.capture) * 100) / 100, holding: this.reclaiming };
    if (this.retakeBlocked) out.blocked = true;
    if (phase === 'assault') {
      out.assault = true;
      const until = this._lockedUntil(lost);
      if (until > this.now) out.lockedUntil = Math.round(until);
    }
    return out;
  }
}
