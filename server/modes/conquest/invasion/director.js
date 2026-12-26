// The wave director. A build phase, then an assault: the wave's plan
// (shared/invasion/rules.js WAVE_PLANS) is bought from its budget and released
// as pushes from changing sides, with a warned lull before each push.
import { UNIT_DEFS } from '../../../../shared/invasion/units/index.js';
import { INVASION_RULES, WAVE_PLANS, eliteChance, teamScale, threatLevel, waveBudget } from '../../../../shared/invasion/rules.js';
import { mulberry32 } from '../../../../shared/noise.js';
import { encorePace } from '../../../../shared/invasion/extras/encore.js';
import { OUTPOST_RULES } from './outposts.js';
import { Pacing } from './pacing.js';

/** A wave's last stragglers are removed once all of them stood this long: no move, no shot, no hit, no wall damage, nobody on the post. */
const STALL_MS = 45000;
/** Stragglers that keep walking or shelling from afar are removed after this long without a death or a hit. */
const STALL_MAX_MS = 180000;
/** Units that found no ground to enter on for this long, with nobody left on the field, are dropped. */
const UNPLACEABLE_MS = 60000;
/** A unit this far from the objective that still closes in on it is on the march: STALL_MAX_MS waits for it. */
const MARCH_BEYOND = 60;

/** Drop pods of a push: light ground units of its own strength that land close to the line instead of walking in. */
export const POD_RULES = Object.freeze({
  /** [from wave, pods per push]; the first push of a wave always walks. */
  waves: Object.freeze([[3, 1], [7, 2], [11, 3]].map(row => Object.freeze(row))),
  load: 5,
  cost: 6,
  /** ms after the push starts to enter, and between its pods. */
  afterMs: 7000, gapMs: 3500,
  /** Metres in front of the post, and how far off its middle by side. */
  ahead: Object.freeze([45, 75]), aside: 55, jitter: 16,
  /** No pod is called this close to a soldier. */
  clearance: 14,
});
/** The last wave leaves slightly less air between its pushes (pacing.js ENCORE_PACE, 0..1) without overcrowding the boss fights. */
const FINALE_PACE = 0.32;
/** Units of a shut side come in from the back centre: at most this far east of the front post. */
const BACK_REACH = 215;

const defOf = id => UNIT_DEFS.find(d => d.id === id) ?? null;
const MIRROR = { north: 'south', south: 'north' };
/** How many of a debuting type are shown at the head of its push. */
const showcaseCount = def => (def.cost <= 3 ? 6 : def.cost <= 8 ? 3 : 1);

/**
 * The plan of one wave: `{ wave, name, character, fresh, pushes: [{ sides, units }] }`.
 * `units` is in arrival order. The same `rand` seed gives the same sides. Extras may change it (onPlan) and
 * set `reserves`, a factor on the reinforcements of later pushes, and `pods: false` (everybody walks in).
 * opts: { allies, budget: the difficulty's factor on the points and on the heavy counts, spec: a plan to use
 * instead of WAVE_PLANS (the encore's waves) }.
 */
export function planWave(wave, humans, rand, { allies = 0, budget: factor = 1, spec: written = null } = {}) {
  const rules = INVASION_RULES.director;
  const plan = written ?? WAVE_PLANS[Math.max(1, Math.min(WAVE_PLANS.length, wave)) - 1];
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
    this.pacing = new Pacing();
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
    this.pods = [];
    /** The wave after which the match is over, and who writes the waves past the twelfth (extras/encore). */
    this.last = INVASION_RULES.waves;
    this.source = null;
    /** A build phase that waits for a decision of the team: no READY and no clock ends it. */
    this.held = false;
    this.pacing.reset();
  }

  start(now) {
    this.reset();
    this.started = true;
    this.seed = this.policy.matchSeed ?? ((Math.random() * 0x7fffffff) | 0);
    this._build(now, INVASION_RULES.firstBuildMs);
  }

  get threat() { return threatLevel(Math.max(1, this.wave + (this.phase === 'build' ? 1 : 0))); }
  get scale() { return teamScale(this.policy.humanCount(), this.policy.allyCount?.() ?? 0); }

  /** The written plan of `wave`. */
  _spec(wave) { return this.source?.(wave) ?? WAVE_PLANS[Math.max(1, Math.min(WAVE_PLANS.length, wave)) - 1]; }

  _plan(wave) {
    // Seeded per wave: the forecast of the build phase names the sides the assault will use.
    const plan = planWave(wave, this.policy.humanCount(), mulberry32(this.seed + wave * 7919), {
      allies: this.policy.allyCount?.() ?? 0, budget: this.policy.difficultyRules?.budget ?? 1, spec: this._spec(wave),
    });
    this.policy.extras?.call('onPlan', plan);
    // Last: what the Choir has learned, then how hard it leans on this line (lessons.js, tide.js).
    this.policy.lessons?.shape(plan);
    this.policy.tide?.shape(plan);
    return plan;
  }

  /** The field is quiet and nothing is planned until somebody calls resume() or finish(): the vote after the last wave. */
  intermission(now, ms) {
    this.phase = 'build';
    this.phaseStartedAt = now;
    this.phaseEndsAt = now + ms;
    this.queue = [];
    this.pods = [];
    this.pushLeft = 0;
    this.total = 0;
    this.plan = null;
    this.ready.clear();
    this.held = true;
  }

  /** On with it: an ordinary build phase for the wave after this one. */
  resume(now) {
    this.held = false;
    this._build(now, this._buildMs);
  }

  get _buildMs() { return Math.round(INVASION_RULES.buildMs * (this.policy.terms?.breaks ?? 1)); }

  _build(now, ms) {
    this.phase = 'build';
    this.phaseStartedAt = now;
    this.phaseEndsAt = now + ms;
    this.queue = [];
    this.pods = [];
    this.pushLeft = 0;
    this.total = 0;
    this.holdUsed = 0;
    this.plan = this.wave < this.last ? this._plan(this.wave + 1) : null;
    this.ready.clear();
    this.policy.lines?.onBuildStart?.();
    this.policy.fx.push(['wave', this.wave + 1, 'build']);
    this.policy.tide?.onBuild(this.plan);
    this.policy.lessons?.onBuild(this.plan);
    this.policy.extras?.call('onWave', this.wave + 1, 'build');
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
    this.pods = [];
    this.pacing.startWave(this.wave, waveBudget(this.wave, this.policy.humanCount(), this.policy.allyCount?.() ?? 0,
      INVASION_RULES, this.policy.difficultyRules?.budget ?? 1),
      Math.max(encorePace(this.wave), this.policy.tide?.pace ?? 0, this.wave === INVASION_RULES.waves ? FINALE_PACE : 0));
    // Ahead of time, so the way from the back is mapped when the big one steps out.
    const back = this.policy.layout?.bossEntry;
    if (this.policy.units?.nav) { this.policy.units.nav.entry = null; this.policy.units.nav.entryAll = false; }
    if (back && this.queue.some(type => this._fromTheBack(defOf(type)))) this._coverNav(back);
    this.introduced.clear();
    this.lineLost = false;
    this.lastAlive = -1;
    this.activeAt = this.hitAt = now;
    this.policy.fx.push(['wave', this.wave, 'assault']);
    this.policy.extras?.call('onWave', this.wave, 'assault');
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
    const stress = this.stress(now);
    if (index > 0) this._reinforce(push, this.pacing.draw(stress) * (this.plan.reserves ?? 1));
    this.pushSize = this.pushLeft;
    const lull = index === 0 ? rules.firstSpawnMs : this.pacing.lullMs(stress);
    this.pushAt = Math.max(this.holdUntil, now + lull);
    if (index > 0) this._planPods(push);
    this.nextGroupAt = this.pushAt;
    this.blockedSince = null;
    this.policy.tide?.called(push, this.pushAt);
    this.policy.roadcrew?.called(push, this.pushAt);
    this.policy.fx.push(['push', index + 1, this.plan.pushes.length, push.sides, Math.round(this.pushAt - now)]);
  }

  /** 0 calm .. 1 breaking: how hard the wave presses on the team (pacing.js). */
  stress(now) {
    const front = this.policy.lines?.frontLine();
    return this.pacing.stress(now, front && front.state !== 'lost' ? front.capture : 0);
  }

  onSoldierLost(now) { this.pacing.soldierLost(now, this.policy.humanCount() + (this.policy.allyCount?.() ?? 0)); }

  /** Units of the wave that have not set foot on the ground: queued, waiting for a pod or inside one. */
  get waiting() { return this.queue.length + this.pods.reduce((n, pod) => n + pod.units.length, 0) + this.podUnits; }

  /** Units still on their way down in drop pods. */
  get podUnits() { return this.policy.droppods?.pending ?? 0; }

  /** Reserves worth `points` for a push the team has earned by holding too easily: more of what the push is made of. */
  _reinforce(push, points) {
    const spec = this._spec(this.wave)?.pushes[this.pushIndex];
    if (!(points > 0) || !spec) return;
    const units = this.policy.units, rand = () => units.rand();
    const mix = Object.entries(spec.mix).map(([id, weight]) => ({ def: defOf(id), weight }))
      .filter(o => o.def && !o.def.boss && !o.def.static && o.def.unlockWave <= this.wave && o.def.id !== INVASION_RULES.director.miniboss);
    const extra = [];
    let left = points;
    // One heavy at most, when the portion pays for it: the surprise the lull was for.
    const heavies = mix.filter(o => o.def.cost >= INVASION_RULES.director.heavyCost && o.def.cost <= left);
    if (heavies.length) { const { def } = heavies[Math.floor(rand() * heavies.length)]; extra.push(def.id); left -= def.cost; }
    const light = mix.filter(o => o.def.cost < INVASION_RULES.director.heavyCost);
    while (light.length && extra.length < 40) {
      const options = light.filter(o => o.def.cost <= left);
      if (!options.length) break;
      let pick = rand() * options.reduce((n, o) => n + o.weight, 0), chosen = options[options.length - 1];
      for (const o of options) { pick -= o.weight; if (pick <= 0) { chosen = o; break; } }
      extra.push(chosen.def.id);
      left -= chosen.def.cost;
    }
    if (!extra.length) return;
    this.queue.splice(this.pushLeft, 0, ...extra);
    this.pushLeft += extra.length;
    this.total += extra.length;
    this.policy.fx.push(['reserves', extra.length]);
  }

  /** Take the loads of this push's drop pods out of its queue; _stepPods calls them down. */
  _planPods(push) {
    if (!this.policy.droppods || this.plan.pods === false) return;
    let count = 0;
    for (const [from, n] of POD_RULES.waves) if (this.wave >= from) count = n;
    for (let i = 0; i < count; i++) {
      const load = [];
      for (let k = this.pushLeft - 1; k >= 0 && load.length < POD_RULES.load; k--) {
        const def = defOf(this.queue[k]);
        // Newcomers are shown walking in.
        if (!def || def.cost > POD_RULES.cost || def.nav === 'air' || (this.plan.fresh.includes(def.id) && !this.introduced.has(def.id))) continue;
        load.push(def.id);
        this.queue.splice(k, 1);
        this.pushLeft--;
      }
      if (load.length < 3) { this.queue.splice(this.pushLeft, 0, ...load); this.pushLeft += load.length; return; }
      this.pods.push({ at: this.pushAt + POD_RULES.afterMs + i * POD_RULES.gapMs, side: push.sides[i % push.sides.length], units: load, tries: 0 });
    }
  }

  _stepPods(now) {
    const pod = this.pods[0];
    if (!pod || now < Math.max(pod.at, this.holdUntil)) return;
    const units = this.policy.units, line = this.policy.lines.frontLine()?.def;
    if (!line || units.mobileCount + this.podUnits + pod.units.length > this.aliveCap) { pod.at = now + 1500; return; }
    const r = POD_RULES, [near, far] = r.ahead;
    const x = line.post.x + near + units.rand() * (far - near);
    const z = line.post.z + (pod.side === 'north' ? -r.aside : pod.side === 'south' ? r.aside : 0) + (units.rand() * 2 - 1) * r.jitter;
    if (this._clearOfSoldiers(x, z, r.clearance) && this.policy.droppods.call({ x, z, units: pod.units })) { this.pods.shift(); return; }
    pod.at = now + 700;
    if (++pod.tries < 8) return;
    // Nowhere to land: they walk after all.
    this.pods.shift();
    this.queue.unshift(...pod.units);
    this.pushLeft += pod.units.length;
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
    this.pacing.lineLost(now);
    this.activeAt = this.hitAt = now;
    this.holdUntil = now + INVASION_RULES.capture.fallbackMs;
    if (this.phase === 'assault') {
      // A push that is still walking in waits; one that is in keeps its clock.
      if (this.pushLeft > 0) this.pushAt = Math.max(this.pushAt, this.holdUntil);
      this.nextGroupAt = Math.max(this.nextGroupAt, this.holdUntil);
    } else if (this.phase === 'build' && this.phaseEndsAt !== null) {
      this.phaseEndsAt = Math.max(this.phaseEndsAt, now + INVASION_RULES.build.fallbackWindowMs);
      this._replan();
    }
  }

  /** The front moved during a build phase: the forecast has to be the one of the new front. */
  _replan() { if (this.plan) this.plan = this._plan(this.wave + 1); }

  /** A lost line was retaken: leave time to build on it, and ask for READY again. */
  onReclaim(now) {
    if (this.phase !== 'build') return;
    this.phaseEndsAt = Math.max(this.phaseEndsAt, now + INVASION_RULES.build.reclaimWindowMs);
    this.ready.clear();
    this._replan();
  }

  markReady(id) {
    if (this.phase !== 'build' || this.held) return false;
    this.ready.add(String(id));
    return true;
  }

  /** Debug: end the current phase now. */
  skip(now) {
    if (this.held) return false;
    if (this.phase === 'build') { this._assault(now); return true; }
    if (this.phase === 'assault') {
      this.queue = [];
      this.pods = [];
      this.pushLeft = 0;
      for (const u of this.policy.units.list()) this.policy.units.kill(u, { silent: true });
      return true;
    }
    return false;
  }

  /** Debug: clear the field and start wave `n` at once. */
  jump(n, now) {
    if (!(n >= 1 && n <= this.last) || this.phase === 'victory' || this.phase === 'defeat') return false;
    for (const u of this.policy.units.list()) this.policy.units.kill(u, { silent: true });
    this.started = true;
    this.holdUntil = 0;
    this.held = false;
    this.wave = n - 1;
    this._assault(now);
    return true;
  }

  finish(phase) {
    this.phase = phase;
    this.held = false;
    this.phaseEndsAt = null;
    this.queue = [];
    this.pods = [];
    this.pushLeft = 0;
  }

  /** One step while the match is live. Returns 'cleared' on the tick a wave is beaten. */
  step(now) {
    if (!this.started) { this.start(now); return null; }
    if (this.phase === 'build') {
      if (this.held) return null;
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
    if (this.pods.length) this._stepPods(now);
    if (this.queue.length) {
      this._stepPushes(now);
      return null;
    }
    if (this.pods.length || this.podUnits > 0) { this.activeAt = this.hitAt = now; return null; }
    if (units.mobileCount > 0) { this._unstall(now); return null; }
    // Something that is no unit of the wave may still have to come down (extras/flagship).
    if (this.policy.extras?.any('onHold')) return null;
    this.lastWaveHeld = !this.lineLost;
    this.policy.lessons?.waveOver(this.wave);
    this.policy.tide?.waveOver(this.lastWaveHeld);
    if (this.wave >= this.last) return 'cleared';
    this._build(now, this._buildMs + (this.lineLost ? INVASION_RULES.build.lossMs : 0));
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
    const overdue = now - this.pushAt >= rules.pushMaxMs * this.pacing.patience;
    if (this.pushLeft > 0) {
      if (now >= this.nextGroupAt) this._releaseGroup(now);
      if (overdue && this.pushLeft > 0 && this.pushIndex < last && this.policy.units.mobileCount < this.aliveCap) this._startPush(this.pushIndex + 1, now);
      return;
    }
    if (this.pushIndex >= last) { this.pushLeft = this.queue.length; return; }
    const alive = this.policy.units.mobileCount + this.podUnits;
    if (overdue || alive <= Math.max(3, Math.ceil(this.pushSize * this.pacing.clearShare(this.stress(now))))) this._startPush(this.pushIndex + 1, now);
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
    // A side whose fabricator was blown up (outposts.js) feeds nobody: its units walk in from the back centre.
    const open = s => this.policy.outposts?.sideOpen(line.n, s) !== false;
    const planned = this.plan?.pushes[this.pushIndex]?.sides ?? [], rects = line.spawns ?? [];
    let side = planned.length ? planned[this.turn++ % planned.length] : null;
    let rect = rects.find(r => r.side === side) ?? (rects.length ? rects[Math.floor(units.rand() * rects.length)] : null);
    if (rect && !open(rect.side)) { rect = this.backEntry(line); side = 'center'; }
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
      if (this.plan?.pushes[this.pushIndex]?.heavy) u.data.heavy = true;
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

  /** Where units of a shut side enter `line`: open ground in the middle, further back than its own entries. */
  backEntry(line) {
    const back = this.policy.layout?.bossEntry, centre = line.spawns?.find(r => r.side === 'center') ?? line.spawns?.[0] ?? null;
    if (!back) return centre && { ...centre, side: 'back' };
    const x = Math.min(back.x, line.post.x + BACK_REACH);
    const rect = x >= back.x ? { ...back, side: 'back' } : { side: 'back', x: Math.max(x, centre?.x ?? x), z: centre?.z ?? line.post.z - 10, w: 16, d: 20 };
    this._coverNav(rect, { all: true });
    return rect;
  }

  /** Bosses and the miniboss start at the map's boss entry, not at the front's entries. */
  _fromTheBack(def) {
    return !!def && (def.boss || def.id === INVASION_RULES.director.miniboss) && def.nav !== 'air';
  }

  /** The flow fields only span the front and its entries: widen them to `rect`. The old fields serve until the wider ones are done. */
  _coverNav(rect, { all = false } = {}) {
    const nav = this.policy.units.nav, region = nav?.region;
    if (!region || !nav.goal) return;
    const x1 = Math.min(rect.x + (rect.w ?? 0) + 16, this.policy.engine?.world?.dimensions?.sx ?? Infinity);
    const same = region.x1 >= x1 && nav.entry === rect && (!all || nav.entryAll);
    nav.entry = rect;
    if (all) nav.entryAll = true;
    if (nav.nextGoal && nav.nextRegion && nav.nextRegion.x1 < x1) {
      nav.prepare({ ...nav.nextRegion, x1: Math.max(nav.nextRegion.x1, x1) }, nav.nextGoal);
    }
    if (same) return;
    nav.region = { ...region, x1: Math.max(region.x1, x1) };
    nav.markDirty();
    // Prioritize rebuilding the classes that enter at `rect` so bosses/backEntry units don't wait 15+ s behind other refreshes.
    const cx = rect.x + (rect.w ?? 0) / 2, cz = rect.z + (rect.d ?? 0) / 2;
    for (const cls of all ? nav.fields.keys() : ['giant', 'heavy']) {
      if (nav.fields.has(cls)) nav.ensureCovers(cx, cz, cls);
    }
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
        ?? (ids.includes(INVASION_RULES.director.miniboss) ? INVASION_RULES.director.miniboss : null);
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
