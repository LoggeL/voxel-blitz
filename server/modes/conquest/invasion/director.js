// The wave director. A build phase, then an assault: the wave's plan
// (shared/invasion/rules.js WAVE_PLANS) is bought from its budget and released
// as pushes from changing sides, with a warned lull before each push.
import { UNIT_DEFS } from '../../../../shared/invasion/units/index.js';
import { INVASION_RULES, WAVE_PLANS, eliteChance, teamScale, threatLevel, waveBudget } from '../../../../shared/invasion/rules.js';
import { mulberry32 } from '../../../../shared/noise.js';
import { OUTPOST_RULES } from './outposts.js';

/** A wave's last stragglers are removed once all of them stood this long: no move, no shot, no hit, no wall damage, nobody on the post. */
const STALL_MS = 45000;
/** Stragglers that keep walking or shelling from afar are removed after this long without a death or a hit. */
const STALL_MAX_MS = 180000;
/** Units that found no ground to enter on for this long, with nobody left on the field, are dropped. */
const UNPLACEABLE_MS = 60000;
/** A unit this far from the objective that still closes in on it is on the march: STALL_MAX_MS waits for it. */
const MARCH_BEYOND = 60;

const defOf = id => UNIT_DEFS.find(d => d.id === id) ?? null;
const MIRROR = { north: 'south', south: 'north' };
/** How many of a debuting type are shown at the head of its push. */
const showcaseCount = def => (def.cost <= 3 ? 6 : def.cost <= 8 ? 3 : 1);

/**
 * The plan of one wave: `{ wave, name, character, fresh, pushes: [{ sides, units }] }`.
 * `units` is in arrival order. The same `rand` seed gives the same sides.
 * opts: { allies, budget: the difficulty's factor on the points and on the heavy counts }.
 */
export function planWave(wave, humans, rand, { allies = 0, budget: factor = 1 } = {}) {
  const rules = INVASION_RULES.director;
  const plan = WAVE_PLANS[Math.max(1, Math.min(WAVE_PLANS.length, wave)) - 1];
  const budget = waveBudget(wave, humans, allies, INVASION_RULES, factor);
  const mirror = rand() < 0.5;
  // Emplacements are not the director's to buy.
  const unlocked = def => !!def && !def.boss && !def.static && def.unlockWave <= wave;
  const counts = new Map(), pushes = [], fresh = [];
  const count = id => { counts.set(id, (counts.get(id) ?? 0) + 1); return id; };
  const debuts = UNIT_DEFS.filter(def => !def.boss && !def.static && def.unlockWave === wave
    && !(def.id === rules.miniboss && wave === rules.minibossWave)).map(def => def.id);
  const home = id => {
    const at = plan.pushes.findIndex(p => p.mix[id] > 0 || p.must?.[id] > 0);
    return at < 0 ? 0 : at;
  };
  plan.pushes.forEach((spec, index) => {
    let left = budget * spec.share;
    const room = Math.max(8, Math.round(rules.maxUnits * spec.share));
    const head = [], heavy = [], light = [], lead = [];
    for (const id of debuts) {
      if (home(id) !== index) continue;
      const def = defOf(id);
      for (let i = 0; i < showcaseCount(def); i++) { head.push(count(id)); left -= def.cost; }
      fresh.push(id);
    }
    for (const [id, base] of Object.entries(spec.must ?? {})) {
      const def = defOf(id);
      if (!def || !(def.boss || id === rules.miniboss || unlocked(def))) continue;
      for (let i = 0; i < base; i++) lead.push(count(id));
      if ((def.boss || def.unlockWave === wave) && !fresh.includes(id)) fresh.push(id);
    }
    // Heavies first: the mix says how many a solo push brings, the humans scale it. Allied bots
    // carry little anti-armour, so they grow the budget (the screen) but not the heavy count.
    let heavyLeft = Math.max(0, budget * spec.share) * rules.heavyShare;
    const fillers = [];
    for (const [id, weight] of Object.entries(spec.mix)) {
      const def = defOf(id);
      if (!unlocked(def) || id === rules.miniboss) continue;
      if (def.cost < rules.heavyCost) { fillers.push({ def, weight }); continue; }
      const most = Math.max(1, Math.round(weight * teamScale(humans) * factor)) - head.filter(h => h === id).length;
      for (let i = 0; i < most && def.cost <= heavyLeft && def.cost <= left; i++) {
        heavy.push(count(id));
        heavyLeft -= def.cost;
        left -= def.cost;
      }
    }
    if (!fillers.length) for (const id of ['acolyte', 'mite']) { const def = defOf(id); if (def) fillers.push({ def, weight: 1 }); }
    const size = () => head.length + heavy.length + light.length + lead.length;
    while (size() < room) {
      const options = fillers.filter(o => o.def.cost <= left);
      if (!options.length) break;
      let total = 0;
      for (const o of options) total += o.weight;
      let pick = rand() * total, chosen = options[options.length - 1];
      for (const o of options) { pick -= o.weight; if (pick <= 0) { chosen = o; break; } }
      light.push(count(chosen.def.id));
      left -= chosen.def.cost;
      // A swarm type (`def.swarm`: [min, max]) comes as a bunch, not one by one.
      const bunch = chosen.def.swarm ? chosen.def.swarm[0] + Math.floor(rand() * (chosen.def.swarm[1] - chosen.def.swarm[0] + 1)) : 1;
      for (let i = 1; i < bunch && size() < room && chosen.def.cost <= left; i++) { light.push(count(chosen.def.id)); left -= chosen.def.cost; }
    }
    while (size() < 3 && fillers.length) light.push(count(fillers[0].def.id));
    // Arrival order: debuts, a screen, the big ones spread through the middle, the rest.
    const body = light.slice();
    heavy.forEach((id, i) => body.splice(Math.min(body.length, Math.round(light.length * (0.3 + 0.5 * i / Math.max(1, heavy.length))) + i), 0, id));
    body.splice(Math.min(body.length, Math.round(body.length * 0.2)), 0, ...lead);
    pushes.push({ sides: spec.sides.map(side => (mirror ? MIRROR[side] ?? side : side)), units: [...head, ...body] });
  });
  return { wave, name: plan.name, character: plan.character, fresh, pushes };
}

/** The unit list of one wave in arrival order, all pushes. */
export function composeWave(wave, humans, rand, opts) {
  return planWave(wave, humans, rand, opts).pushes.flatMap(push => push.units);
}

export class Director {
  constructor(policy) {
    this.policy = policy;
    this.reset();
  }

  reset() {
    this.wave = 0;
    this.phase = 'build';
    this.phaseEndsAt = null;
    /** Unit types of the wave that have not entered yet, in arrival order. */
    this.queue = [];
    this.plan = null;
    this.total = 0;
    this.pushIndex = 0;
    /** How many entries at the head of the queue belong to the running push. */
    this.pushLeft = 0;
    this.pushSize = 0;
    /** Share of the running push that shut sides have taken away (see _trim). */
    this.pushCut = 0;
    this.pushAt = 0;
    this.nextGroupAt = 0;
    this.blockedSince = null;
    this.holdUntil = 0;
    this.turn = 0;
    this.introduced = new Set();
    this.lineLost = false;
    /** False when the wave that was cleared last cost a line. */
    this.lastWaveHeld = true;
    this.holdUsed = 0;
    this.seed = 1;
    this.ready = new Set();
    this.phaseStartedAt = 0;
    this.started = false;
    /** True once a human stood in the world: the first build clock waits for it. */
    this.deployed = false;
    this.lastAlive = -1;
    this.activeAt = 0;
    this.hitAt = 0;
    this.stallAt = 0;
    this.stallWalls = 0;
  }

  start(now) {
    this.reset();
    this.started = true;
    this.seed = this.policy.matchSeed ?? ((Math.random() * 0x7fffffff) | 0);
    this._build(now, INVASION_RULES.firstBuildMs);
  }

  get threat() { return threatLevel(Math.max(1, this.wave + (this.phase === 'build' ? 1 : 0))); }
  get scale() { return teamScale(this.policy.humanCount(), this.policy.allyCount?.() ?? 0); }

  _plan(wave) {
    // Seeded per wave: the forecast of the build phase names the sides the assault will use.
    return planWave(wave, this.policy.humanCount(), mulberry32(this.seed + wave * 7919), {
      allies: this.policy.allyCount?.() ?? 0, budget: this.policy.difficultyRules?.budget ?? 1,
    });
  }

  _build(now, ms) {
    this.phase = 'build';
    this.phaseStartedAt = now;
    this.phaseEndsAt = now + ms;
    this.queue = [];
    this.pushLeft = 0;
    this.total = 0;
    this.holdUsed = 0;
    this.plan = this.wave < INVASION_RULES.waves ? this._plan(this.wave + 1) : null;
    this.ready.clear();
    this.policy.lines?.onBuildStart?.();
    this.policy.fx.push(['wave', this.wave + 1, 'build']);
  }

  _assault(now) {
    this.wave++;
    this.phase = 'assault';
    this.phaseStartedAt = now;
    this.phaseEndsAt = null;
    this.ready.clear();
    this.plan = this._plan(this.wave);
    this.queue = this.plan.pushes.flatMap(push => push.units);
    this.total = this.queue.length;
    // Ahead of time, so the way from the back is mapped when the big one steps out.
    const back = this.policy.layout?.bossEntry;
    if (back && this.queue.some(type => this._fromTheBack(defOf(type)))) this._coverNav(back);
    this.introduced.clear();
    this.lineLost = false;
    this.lastAlive = -1;
    this.activeAt = this.hitAt = now;
    this.policy.fx.push(['wave', this.wave, 'assault']);
    this.pushLeft = 0;
    this._startPush(0, now);
  }

  /** Call push `index`: it starts to enter after the warning (first push) or the lull. */
  _startPush(index, now) {
    const rules = INVASION_RULES.director, push = this.plan.pushes[index];
    this.pushIndex = index;
    // Units the last push could not place yet come in with this one.
    this.pushLeft += push.units.length;
    this.pushCut = 0;
    this._trim(push, this.pushLeft - push.units.length, this.pushLeft);
    this.pushSize = this.pushLeft;
    this.pushAt = Math.max(this.holdUntil, now + (index === 0 ? rules.firstSpawnMs : rules.lullMs));
    this.nextGroupAt = this.pushAt;
    this.blockedSince = null;
    this.policy.fx.push(['push', index + 1, this.plan.pushes.length, push.sides, Math.round(this.pushAt - now)]);
  }

  /** Closed sides of the front line (a fabricator went down, outposts.js). */
  _closedSides() {
    const n = this.policy.lines?.frontLine()?.n;
    return n === undefined ? [] : this.policy.outposts?.closedSides(n) ?? [];
  }

  /**
   * The share of `push` that shut sides take away: the forge that fed them is gone. The wave as a whole
   * gives up at most OUTPOST_RULES.maxCut of what the director bought (bosses are not part of it), so
   * every push's share is scaled to fit.
   */
  _cutShare(push) {
    const closed = this._closedSides(), rules = INVASION_RULES.director;
    if (!closed.length || !this.plan) return 0;
    const cost = p => p.units.reduce((n, id) => n + (id === rules.miniboss || defOf(id)?.boss ? 0 : defOf(id)?.cost ?? 0), 0);
    const part = p => p.sides.filter(side => closed.includes(side)).length / p.sides.length;
    let total = 0, cut = 0;
    for (const p of this.plan.pushes) { const c = cost(p); total += c; cut += c * part(p); }
    return part(push) * (cut > total * OUTPOST_RULES.maxCut ? total * OUTPOST_RULES.maxCut / cut : 1);
  }

  /** Take the closed sides' share out of queue[from, to), the units of `push` that have not entered yet. */
  _trim(push, from, to) {
    const share = this._cutShare(push);
    if (!(share > this.pushCut) || !(this.pushCut < 1)) return;
    const more = (share - this.pushCut) / (1 - this.pushCut), rules = INVASION_RULES.director;
    // Bosses stay, and so does the first of every type still to be introduced.
    const keep = new Set((this.plan?.fresh ?? []).filter(id => !this.introduced.has(id)));
    const gone = [];
    let credit = 0;
    for (let i = from; i < to; i++) {
      const id = this.queue[i], def = defOf(id);
      if (!def || def.boss || id === rules.miniboss || keep.delete(id)) continue;
      credit += more * def.cost;
      if (credit >= def.cost / 2) { credit -= def.cost; gone.push(i); }
    }
    for (let k = gone.length - 1; k >= 0; k--) this.queue.splice(gone[k], 1);
    this.pushLeft -= gone.length;
    this.total -= gone.length;
    this.pushCut = share;
  }

  /** A fabricator shut a side of `line` while its push is walking in: the rest of that push shrinks too. */
  onSideClosed(line) {
    if (this.phase !== 'assault' || !this.plan || !(this.pushLeft > 0) || line !== this.policy.lines.front) return;
    const push = this.plan.pushes[this.pushIndex];
    // Leftovers of earlier pushes sit at the head of the queue; this push's own units behind them.
    this._trim(push, this.pushLeft - Math.min(this.pushLeft, push.units.length), this.pushLeft);
  }

  /** Debug: call the next push now, or let the running one enter at once. */
  forcePush(now) {
    if (this.phase !== 'assault') return false;
    this.holdUntil = 0;
    if (this.pushAt <= now) {
      if (!this.plan || this.pushIndex + 1 >= this.plan.pushes.length) return false;
      this._startPush(this.pushIndex + 1, now);
    }
    this.pushAt = this.nextGroupAt = now;
    return true;
  }

  /** A command post fell: the Choir regroups first, and a build phase leaves time to dig in. */
  onLineLost(now) {
    this.lineLost = true;
    this.activeAt = this.hitAt = now;
    this.holdUntil = now + INVASION_RULES.capture.fallbackMs;
    if (this.phase === 'assault') {
      // A push that is still walking in waits; one that is in keeps its clock.
      if (this.pushLeft > 0) this.pushAt = Math.max(this.pushAt, this.holdUntil);
      this.nextGroupAt = Math.max(this.nextGroupAt, this.holdUntil);
    } else if (this.phase === 'build' && this.phaseEndsAt !== null) {
      this.phaseEndsAt = Math.max(this.phaseEndsAt, now + INVASION_RULES.build.fallbackWindowMs);
    }
  }

  /** A lost line was retaken: leave time to build on it, and ask for READY again. */
  onReclaim(now) {
    if (this.phase !== 'build') return;
    this.phaseEndsAt = Math.max(this.phaseEndsAt, now + INVASION_RULES.build.reclaimWindowMs);
    this.ready.clear();
  }

  markReady(id) {
    if (this.phase !== 'build') return false;
    this.ready.add(String(id));
    return true;
  }

  /** Debug: end the current phase now. */
  skip(now) {
    if (this.phase === 'build') { this._assault(now); return true; }
    if (this.phase === 'assault') {
      this.queue = [];
      this.pushLeft = 0;
      for (const u of this.policy.units.list()) this.policy.units.kill(u, { silent: true });
      return true;
    }
    return false;
  }

  /** Debug: clear the field and start wave `n` at once. */
  jump(n, now) {
    if (!(n >= 1 && n <= INVASION_RULES.waves) || this.phase === 'victory' || this.phase === 'defeat') return false;
    for (const u of this.policy.units.list()) this.policy.units.kill(u, { silent: true });
    this.started = true;
    this.holdUntil = 0;
    this.wave = n - 1;
    this._assault(now);
    return true;
  }

  finish(phase) {
    this.phase = phase;
    this.phaseEndsAt = null;
    this.queue = [];
    this.pushLeft = 0;
  }

  /** One step while the match is live. Returns 'cleared' on the tick a wave is beaten. */
  step(now) {
    if (!this.started) { this.start(now); return null; }
    if (this.phase === 'build') {
      if (this.wave === 0 && !this.deployed) {
        // Loading and the deploy screen do not eat into the first build phase.
        this.deployed = this.policy.humanIds().some(id => this.policy.engine.entities.get(id)?.state === 'alive');
        this.phaseStartedAt = now;
        this.phaseEndsAt = Math.max(this.phaseEndsAt, now + INVASION_RULES.firstBuildMs);
        if (!this.deployed) return null;
      }
      this._holdForReclaim(now);
      const humans = this.policy.humanIds();
      const allReady = humans.length > 0 && humans.every(id => this.ready.has(id))
        && now - this.phaseStartedAt >= INVASION_RULES.readyMinMs;
      if (now >= this.phaseEndsAt || allReady) this._assault(now);
      return null;
    }
    if (this.phase !== 'assault') return null;
    const units = this.policy.units;
    if (this.queue.length) {
      this._stepPushes(now);
      return null;
    }
    if (units.mobileCount > 0) { this._unstall(now); return null; }
    this.lastWaveHeld = !this.lineLost;
    if (this.wave >= INVASION_RULES.waves) return 'cleared';
    this._build(now, INVASION_RULES.buildMs + (this.lineLost ? INVASION_RULES.build.lossMs : 0));
    return 'cleared';
  }

  _holdForReclaim(now) {
    if (!this.policy.lines?.reclaiming || this.phaseEndsAt - now >= 4000) return;
    const add = Math.min(now + 4000 - this.phaseEndsAt, INVASION_RULES.build.reclaimHoldMs - this.holdUsed);
    if (add <= 0) return;
    this.phaseEndsAt += add;
    this.holdUsed += add;
  }

  _stepPushes(now) {
    const rules = INVASION_RULES.director, last = (this.plan?.pushes.length ?? 1) - 1;
    this.pushLeft = Math.min(this.pushLeft, this.queue.length);
    if (now < this.holdUntil || now < this.pushAt) return;
    const overdue = now - this.pushAt >= rules.pushMaxMs;
    if (this.pushLeft > 0) {
      if (now >= this.nextGroupAt) this._releaseGroup(now);
      if (overdue && this.pushLeft > 0 && this.pushIndex < last && this.policy.units.mobileCount < this.aliveCap) this._startPush(this.pushIndex + 1, now);
      return;
    }
    if (this.pushIndex >= last) { this.pushLeft = this.queue.length; return; }
    const alive = this.policy.units.mobileCount;
    if (overdue || alive <= Math.max(3, Math.ceil(this.pushSize * rules.pushClearShare))) this._startPush(this.pushIndex + 1, now);
  }

  get aliveCap() {
    const a = INVASION_RULES.director.alive;
    return Math.min(INVASION_RULES.maxAlive, Math.round(a.base + a.perWave * this.wave + a.perScale * this.scale));
  }

  _unstall(now) {
    const units = this.policy.units;
    if (units.mobileCount !== this.lastAlive) { this.lastAlive = units.mobileCount; this.activeAt = this.hitAt = now; return; }
    if (now < this.stallAt) return;
    this.stallAt = now + 500;
    const post = this.policy.lines.objective();
    let walls = 0;
    for (const s of this.policy.structures?.list?.() ?? []) walls += s.hp;
    if (walls < this.stallWalls) this.activeAt = now;
    this.stallWalls = walls;
    for (const u of units.units.values()) {
      if (u.def.static) continue;
      const seen = u.data._stall ??= { x: u.x, z: u.z, shots: u.body.shotSeq };
      if ((u.x - seen.x) ** 2 + (u.z - seen.z) ** 2 > 16 || u.body.shotSeq !== seen.shots) {
        seen.x = u.x; seen.z = u.z; seen.shots = u.body.shotSeq;
        this.activeAt = now;
      }
      if (u.body.lastDamagedAt > this.hitAt) this.hitAt = u.body.lastDamagedAt;
      if (u.def.boss) { this.activeAt = this.hitAt = now; return; }
      const away = Math.hypot(u.x - post.x, u.z - post.z);
      // Entries are a long walk out, and the Forge longer still: closing in counts as part of the fight.
      if (seen.goal !== post.line || seen.best === undefined) { seen.goal = post.line; seen.best = away; }
      else if (away < seen.best - 4) { seen.best = away; if (away > MARCH_BEYOND) this.activeAt = this.hitAt = now; }
      // On the post it is capturing or contested; one nobody can hit there still ends with STALL_MAX_MS.
      if (away < post.radius) this.activeAt = now;
    }
    if (this.hitAt > this.activeAt) this.activeAt = this.hitAt;
    if (now - this.activeAt < STALL_MS && now - this.hitAt < STALL_MAX_MS) return;
    for (const u of units.list()) if (!u.def.static) units.kill(u, { silent: true });
  }

  _releaseGroup(now) {
    const rules = INVASION_RULES.director, units = this.policy.units;
    const line = this.policy.lines.frontLine()?.def;
    if (!line) return;
    this.nextGroupAt = now + rules.groupEveryMs;
    // A side whose fabricator was blown up sends nobody for the rest of the wave (outposts.js).
    const open = s => this.policy.outposts?.sideOpen(line.n, s) !== false;
    const planned = this.plan?.pushes[this.pushIndex]?.sides ?? [];
    const rects = (line.spawns ?? []).filter(r => open(r.side));
    let sides = planned.filter(open);
    if (planned.length && !sides.length) sides = rects.map(r => r.side);
    const side = sides.length ? sides[this.turn++ % sides.length] : null;
    const rect = rects.find(r => r.side === side) ?? (rects.length ? rects[Math.floor(units.rand() * rects.length)] : null);
    const size = Math.round(rules.groupSize + rules.groupPerScale * this.scale), cap = this.aliveCap;
    const safe = this.blockedSince === null || now - this.blockedSince < rules.spawnPatienceMs;
    let released = 0, taken = 0;
    const kept = [], failed = new Set();
    for (; taken < this.pushLeft && taken < this.queue.length && released < size; taken++) {
      const type = this.queue[taken];
      const big = type === rules.miniboss || !!defOf(type)?.boss;
      if (failed.has(type) || (!big && units.mobileCount >= cap)) { kept.push(type); continue; }
      const u = this.spawnOne(type, line, rect, { side, safe });
      if (!u) { kept.push(type); failed.add(type); continue; }
      released++;
      if (this.plan?.fresh.includes(type) && !this.introduced.has(type)) {
        this.introduced.add(type);
        this.policy.fx.push(['intro', type, u.n]);
      }
    }
    if (released) {
      this.queue.splice(0, taken, ...kept);
      this.pushLeft -= released;
      this.blockedSince = null;
    } else {
      // A group that could not place anyone (caps, soldiers on the entry) tries again soon.
      this.nextGroupAt = now + 1500;
      const waiting = [...failed].every(type => units.countOf(type) >= (defOf(type)?.maxAlive ?? Infinity));
      if (units.mobileCount < cap && !waiting) this.blockedSince ??= now;
      if (units.mobileCount === 0 && this.blockedSince !== null && now - this.blockedSince > UNPLACEABLE_MS) {
        this.queue.splice(0, this.pushLeft);
        this.pushLeft = 0;
        this.blockedSince = null;
      }
    }
  }

  /** Bosses and the miniboss start at the map's boss entry, not at the front's entries. */
  _fromTheBack(def) {
    return !!def && (def.boss || def.id === INVASION_RULES.director.miniboss) && def.nav !== 'air';
  }

  /** The flow fields only span the front and its entries: widen them to `rect`. The old fields serve until the wider ones are done. */
  _coverNav(rect) {
    const nav = this.policy.units.nav, region = nav?.region;
    if (!region || !nav.goal) return;
    const x1 = Math.min(rect.x + (rect.w ?? 0) + 16, this.policy.engine?.world?.dimensions?.sx ?? Infinity);
    if (region.x1 >= x1) return;
    nav.region = { ...region, x1 };
    nav.markDirty();
  }

  _clearOfSoldiers(x, z, r) {
    for (const p of this.policy.engine.entities.values()) {
      if (p.state === 'alive' && (p.x - x) ** 2 + (p.z - z) ** 2 < r * r) return false;
    }
    return true;
  }

  /**
   * Place one unit of `type` at an entry of `line`; bosses and the miniboss ignore the caps and
   * come from the back of the map. opts: { side } picks the air entry, { safe } keeps ground units
   * away from soldiers.
   */
  spawnOne(type, line, rect = null, { side = null, safe = false } = {}) {
    const units = this.policy.units, api = units.api, rules = INVASION_RULES.director;
    const def = defOf(type);
    if (!def) return null;
    const force = def.boss || type === rules.miniboss;
    const post = line.post;
    let x, y, z;
    if (def.nav === 'air') {
      const entries = (line.airEntry?.length ? line.airEntry : [{ x: post.x + 120, y: post.y + 30, z: post.z }]).slice().sort((a, b) => a.z - b.z);
      const index = side === 'north' ? 0 : side === 'south' ? entries.length - 1 : side === 'center' ? entries.length >> 1 : Math.floor(units.rand() * entries.length);
      const at = entries[index];
      x = at.x + (units.rand() * 2 - 1) * 12; z = at.z + (units.rand() * 2 - 1) * 12; y = at.y;
    } else {
      const back = this._fromTheBack(def) ? this.policy.layout?.bossEntry : null;
      if (back) this._coverNav(back);
      const area = back ?? rect ?? line.spawns?.[0] ?? { x: post.x + 110, z: post.z - 10, w: 20, d: 20 };
      let found = false;
      for (let tries = 0; tries < 10 && !found; tries++) {
        x = area.x + units.rand() * (area.w ?? 20); z = area.z + units.rand() * (area.d ?? 20);
        y = api.groundY(x, z);
        if (!(y > 0) || (safe && !this._clearOfSoldiers(x, z, rules.spawnClearance))) continue;
        found = tries >= 6 || !units.grid.query(x, z, def.radius).length;
      }
      if (!found) return null;
    }
    const yaw = Math.atan2(-(post.x - x), -(post.z - z));
    // Only what the director sends in can arrive ascended. No draw from the seeded stream before wave 7.
    const chance = eliteChance(this.wave, def, this.policy.difficultyRules);
    return units.spawn(type, x, y, z, { yaw, force, elite: chance > 0 && units.rand() < chance });
  }

  /** The director's part of `match.conquest.invasion`. */
  snapshot(now) {
    const plan = this.plan, assault = this.phase === 'assault';
    const push = assault && plan ? plan.pushes[this.pushIndex] : null;
    const boss = () => {
      const ids = plan.pushes.flatMap(p => p.units);
      return ids.find(id => defOf(id)?.boss)
        ?? (plan.wave === INVASION_RULES.director.minibossWave ? INVASION_RULES.director.miniboss : null);
    };
    return {
      waveName: plan?.name ?? null,
      character: plan?.character ?? null,
      total: this.total,
      fresh: assault && plan ? plan.fresh : [],
      stragglers: this.policy.units?.stragglers?.left ?? 0,
      push: push ? { n: this.pushIndex + 1, of: plan.pushes.length, sides: push.sides,
        at: this.pushAt > now ? Math.round(this.pushAt) : null } : null,
      next: this.phase === 'build' && plan ? { wave: plan.wave, name: plan.name, character: plan.character,
        pushes: plan.pushes.length, sides: plan.pushes[0]?.sides ?? [], fresh: plan.fresh,
        boss: boss() } : null,
    };
  }
}
