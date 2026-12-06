// Idle prebuild of vehicle geometry (less-blocky vehicles, plan D4). Today the wreck and fragment
// variants of a hull are meshed in its destruction frame (a hitch at the kill); with round parts and
// the skin that grows. After the first spawn of a match this module meshes, when the page is idle,
// in slices of at most `sliceMs`:
//   1. intact geometry of the types on the map, every team (the live hulls' own team is skipped:
//      VehicleView already built it),
//   2. their wreck variants,
//   3. their fragment variants.
// One part and one variant is the unit of work; a slice stops before a unit whose last measured cost
// would overrun it. `prioritize(type, team)` (a hull below 30 % hp) moves that hull's wreck and
// fragment units to the front. Everything lands in assemble.js's geometry cache, so a destruction
// after the prebuild meshes nothing; one before it takes today's synchronous path (same cache, so the
// prebuild then finds those entries and skips them). The cache is never cleared here: titanfall's
// clearVehicleGeometryCache(isTitanKind) and page teardown keep owning that.
import { partGeometry, vehicleGeometryCacheSize } from './assemble.js';
import { createVehicleMaterial, createVehicleGlassMaterial, createRotorBlurMaterial } from './material.js';

export const PREWARM_DEFAULTS = Object.freeze({ sliceMs: 8, teams: Object.freeze(['alpha', 'bravo']),
  variants: Object.freeze(['intact', 'wreck', 'frag']), idleTimeoutMs: 120 });
const PHASES = Object.freeze(['front', 'discover', 'intact', 'wreck', 'frag']);
const now = () => (globalThis.performance?.now ? globalThis.performance.now() : Date.now());

/** Default yield: the next idle period in a browser (deadline passed on), a macrotask in Node. */
export function idleYield(timeout = PREWARM_DEFAULTS.idleTimeoutMs) {
  if (typeof globalThis.requestIdleCallback === 'function') {
    return new Promise(resolve => globalThis.requestIdleCallback(deadline => resolve(deadline), { timeout }));
  }
  return new Promise(resolve => setTimeout(() => resolve(null), 0));
}

let active = null;
let lastStats = null;

class PrewarmJob {
  constructor(options) {
    this.factories = options.factories || null;
    this.modelFor = typeof options.modelFor === 'function' ? options.modelFor : () => null;
    this.teams = [...new Set(options.teams?.length ? options.teams : PREWARM_DEFAULTS.teams)];
    this.variants = new Set(options.variants?.length ? options.variants : PREWARM_DEFAULTS.variants);
    this.sliceMs = Number.isFinite(options.sliceMs) && options.sliceMs > 0 ? options.sliceMs : PREWARM_DEFAULTS.sliceMs;
    this.yieldControl = typeof options.yieldControl === 'function' ? options.yieldControl : idleYield;
    this.isActive = typeof options.isActive === 'function' ? options.isActive : () => true;
    this.queues = Object.fromEntries(PHASES.map(phase => [phase, []]));
    this.types = new Map();       // type -> { parts, wreckParts, sources } once discovered, else null
    this.done = new Set();        // `${type}|${team}|${phase}` already queued
    this.priority = new Set();    // `${type}|${team}` asked for before its type was discovered
    this.costs = new Map();       // `${type}|${phase}` -> largest measured cost of a unit that meshed
    this.rates = new Map();       // phase -> largest ms per voxel cell of a sizeable unit that meshed
    this.seen = new Set();        // `${type}|${phase}` with at least one unit run
    this.materials = null;
    this.cancelled = false;
    this.stats = { types: [], teams: this.teams, units: 0, built: 0, slices: 0, maxSliceMs: 0, maxUnitMs: 0, maxUnit: null,
      workMs: 0, discoveryMs: 0, wallMs: 0, prioritized: 0, timedOut: 0, aborted: false, done: false };
    this.startedAt = now();
  }

  /** Queue `types` (unknown types without a factory are ignored). */
  add(types) {
    for (const type of types || []) {
      if (typeof type !== 'string' || this.types.has(type)) continue;
      const live = this.liveModel(type);
      if (!live && typeof this.factories?.[type] !== 'function') continue;
      this.types.set(type, null);
      this.stats.types.push(type);
      if (live) {
        for (const team of live.teams) this.done.add(`${type}|${team}|intact`);
        this.discover(type, live.model, live.team);
      }
      else this.queues.discover.push({ phase: 'discover', type, team: this.teams[0], run: () => this.discoverByBuild(type) });
    }
  }

  /** A live hull of `type` ({ model, team, teams: every team with a live hull }) or null. */
  liveModel(type) {
    let found = null;
    const teams = [];
    for (const team of new Set([...this.teams, 'neutral'])) {
      const model = this.modelFor(type, team);
      if (!model?.kit) continue;
      teams.push(team);
      found ??= { model, team };
    }
    return found && { ...found, teams };
  }

  /** Read the part list off a built model; its own team's intact geometry is already cached. */
  discover(type, model, builtTeam) {
    const kit = model.kit, parts = new Map(), wreckParts = [];
    for (const entry of kit.parts) {
      parts.set(entry.part.name, entry.part);
      // setWreck swaps only meshed parts that own break-away tags.
      if (entry.mesh && entry.fragmentTags.length) wreckParts.push(entry.part);
    }
    for (const entry of kit.instanced) parts.set(entry.part.name, entry.part);
    const sources = kit.fragmentSources().map(source => ({ part: source.part, tag: source.tag }));
    this.types.set(type, { parts: [...parts.values()], wreckParts, sources });
    this.done.add(`${type}|${builtTeam}|intact`);
    for (const team of this.teams) this.enqueue(type, team);
    for (const key of [...this.priority]) {
      const [ptype, pteam] = key.split('|');
      if (ptype !== type) continue;
      this.priority.delete(key);
      this.promote(type, pteam);
    }
  }

  /** No live hull of this type: build one model (one unit; its team's intact parts mesh here). */
  discoverByBuild(type) {
    this.materials ??= { material: createVehicleMaterial({ name: 'vehicle-prewarm' }), glass: createVehicleGlassMaterial(), blur: createRotorBlurMaterial() };
    const started = now();
    const model = this.factories[type]({ team: this.teams[0], ...this.materials });
    for (const mesh of model.kit.extraMeshes || []) if (mesh.userData.ownedGeometry) mesh.geometry.dispose();
    this.stats.discoveryMs += now() - started;
    this.discover(type, model, this.teams[0]);
  }

  enqueue(type, team, phases = ['intact', 'wreck', 'frag']) {
    const info = this.types.get(type);
    if (!info) return;
    for (const phase of phases) {
      const key = `${type}|${team}|${phase}`;
      if (!this.variants.has(phase) || this.done.has(key)) continue;
      this.done.add(key);
      const queue = this.queues[phase];
      const unit = (part, name, variant) => ({ phase, type, team, part: name, size: part.size || 0, run: () => partGeometry(type, team, part, variant) });
      if (phase === 'intact') for (const part of info.parts) queue.push(unit(part, part.name, 'intact'));
      if (phase === 'wreck') for (const part of info.wreckParts) queue.push(unit(part, part.name, 'wreck'));
      if (phase === 'frag') for (const { part, tag } of info.sources) queue.push(unit(part, `${part.name}:${tag}`, `frag:${tag}`));
    }
  }

  /** Move (type, team)'s wreck and fragment units to the front (queueing them when missing). */
  promote(type, team) {
    if (!this.types.has(type)) return false;
    if (!this.types.get(type)) { this.priority.add(`${type}|${team}`); return true; }
    this.enqueue(type, team, ['wreck', 'frag']);
    const moved = [];
    for (const phase of ['wreck', 'frag']) {
      const queue = this.queues[phase], keep = [];
      for (const unit of queue) (unit.type === type && unit.team === team ? moved : keep).push(unit);
      this.queues[phase] = keep;
    }
    if (moved.length) { this.queues.front.unshift(...moved); this.stats.prioritized++; }
    return moved.length > 0;
  }

  next() {
    for (const phase of PHASES) if (this.queues[phase].length) return this.queues[phase][0];
    return null;
  }

  shift(unit) {
    for (const phase of PHASES) if (this.queues[phase][0] === unit) { this.queues[phase].shift(); return; }
  }

  pending() { return PHASES.reduce((sum, phase) => sum + this.queues[phase].length, 0); }

  /**
   * Expected cost of a unit: the largest seen for its type and phase, or its cell count at the phase's
   * worst rate. The first unit of a type and phase is unknown: it opens a slice of its own.
   */
  estimate(unit) {
    if (!this.seen.has(`${unit.type}|${unit.phase}`)) return Infinity;
    const seen = this.costs.get(`${unit.type}|${unit.phase}`) ?? this.costs.get(unit.phase) ?? 1;
    return Math.max(seen, (this.rates.get(unit.phase) ?? 0) * (unit.size || 0));
  }

  runUnit(unit) {
    const before = vehicleGeometryCacheSize(), started = now();
    unit.run();
    const ms = now() - started, built = vehicleGeometryCacheSize() - before;
    this.stats.units++;
    this.seen.add(`${unit.type}|${unit.phase}`);
    if (built > 0) {
      this.stats.built += built;
      for (const key of [`${unit.type}|${unit.phase}`, unit.phase]) this.costs.set(key, Math.max(this.costs.get(key) ?? 0, ms));
      // Small parts are mostly fixed overhead: only sizeable ones set the per-cell rate.
      if (unit.size >= 64) this.rates.set(unit.phase, Math.max(this.rates.get(unit.phase) ?? 0, ms / unit.size));
    }
    if (ms > this.stats.maxUnitMs) { this.stats.maxUnitMs = ms; this.stats.maxUnit = `${unit.type}|${unit.team}|${unit.phase}|${unit.part ?? ''}`; }
  }

  alive() { return !this.cancelled && this.isActive() !== false; }

  async run() {
    try {
      while (this.pending()) {
        if (!this.alive()) { this.stats.aborted = true; break; }
        const deadline = await this.yieldControl();
        if (!this.alive()) { this.stats.aborted = true; break; }
        // An idle deadline shortens the slice. A page that renders every frame rarely idles: the
        // callback then times out and the slice runs on half the budget inside a busy frame.
        const timedOut = !!deadline?.didTimeout;
        const idle = deadline && typeof deadline.timeRemaining === 'function' && !timedOut ? deadline.timeRemaining() : Infinity;
        const budget = Math.min(timedOut ? this.sliceMs / 2 : this.sliceMs, Math.max(1, idle));
        if (timedOut) this.stats.timedOut++;
        const started = now();
        let ran = 0;
        while (this.pending()) {
          const unit = this.next();
          if (ran > 0 && now() - started + this.estimate(unit) > budget) break;
          this.shift(unit);
          this.runUnit(unit);
          ran++;
        }
        const slice = now() - started;
        this.stats.slices++;
        this.stats.workMs += slice;
        this.stats.maxSliceMs = Math.max(this.stats.maxSliceMs, slice);
      }
      this.stats.done = !this.stats.aborted;
    } finally {
      this.stats.wallMs = now() - this.startedAt;
      if (this.materials) for (const material of Object.values(this.materials)) material.dispose();
      this.materials = null;
      if (active === this) active = null;
      lastStats = this.snapshot();
    }
    return lastStats;
  }

  snapshot() {
    const round = value => Math.round(value * 100) / 100;
    const stats = this.stats;
    const next = this.next();
    return Object.freeze({ ...stats, types: [...stats.types], teams: [...stats.teams], pending: this.pending(),
      next: next ? `${next.type}|${next.team}|${next.phase}` : null,
      maxSliceMs: round(stats.maxSliceMs), maxUnitMs: round(stats.maxUnitMs), workMs: round(stats.workMs),
      discoveryMs: round(stats.discoveryMs), wallMs: round(stats.wallMs) });
  }
}

/**
 * Prebuild the geometry of `types` when idle. Options: `teams` (default alpha and bravo),
 * `variants` (subset of intact, wreck, frag), `yieldControl()` (resolves per slice, optionally with
 * an IdleDeadline), `sliceMs` (8), `isActive()` (false stops the job), `factories` (type -> model
 * factory, for types without a live hull) and `modelFor(type, team)` (a live model to read the
 * part list from). One job runs at a time: a call while one runs adds its types to it and returns
 * the running job's promise.
 * @returns {Promise<{ built, units, slices, maxSliceMs, maxUnitMs, workMs, wallMs, aborted, done, ... }>}
 */
export function prewarmVehicleGeometry(types = [], options = {}) {
  if (active?.alive()) {
    if (options.factories && !active.factories) active.factories = options.factories;
    active.add(types);
    return active.promise;
  }
  const job = new PrewarmJob(options);
  active = job;
  job.add(types);
  job.promise = job.run();
  return job.promise;
}

/** Move one type/team's wreck and fragment variants to the front of the queue (false: nothing queued). */
export function prioritize(type, team) {
  return active?.alive() ? active.promote(type, team) : false;
}

/** Stop the running job after its current unit (leaving the match). */
export function cancelVehiclePrewarm() {
  if (!active) return false;
  active.cancelled = true;
  return true;
}

/** The running job's live stats, else the last finished job's (null before any). */
export function vehiclePrewarmStats() {
  return active ? active.snapshot() : lastStats;
}
