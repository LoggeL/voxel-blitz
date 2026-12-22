// Upkeep of the defences: repairs that take time while the Choir attacks, and the plans of what fell, so one
// order puts the whole line back up once the wave is over.
//
// Repair: between waves a structure is whole at once. In an assault the soldier has to stay near while it mends
// (UPKEEP.mendMs for a full repair, paid as it goes); every hit on it stops the work for `pauseMs`, so a wall
// under fire cannot be out-healed. Walking off, dying or starting on another structure ends it.
//
// Plans: a structure the Choir (or anything else) brought down is remembered on its line. Selling forgets it, so
// does building something else there and losing the line. `rebuild` first repairs what still stands, then puts
// the plans up again, walls first, as far as the supply reaches.
import { AIR } from '../../../../../shared/world/blocks.js';
import { buildFootprint, buildPrice } from '../../../../../shared/invasion/build.js';
import { towerMod } from '../../../../../shared/invasion/tower-mods.js';
import { INVASION_RULES } from '../../../../../shared/invasion/rules.js';

export const UPKEEP = Object.freeze({
  mendMs: 9000, reach: 12, pauseMs: 1800, giveUpMs: 6000,
  plans: 80, rebuildEveryMs: 70, rebuildPerStep: 1,
  wireMs: 1000,
});
/** What goes up first when the supply does not cover everything. */
const ORDER = Object.freeze(['gate', 'steelwall', 'wall', 'mgturret', 'atturret', 'flame', 'tesla', 'railgun', 'mortar', 'thresher', 'wreckarm', 'trebuchet', 'springplate', 'sandbags', 'traps', 'wire', 'ammo', 'mines']);
const rank = kind => { const i = ORDER.indexOf(kind); return i < 0 ? ORDER.length : i; };
const planKey = (kind, x, y, z, facing) => `${kind}|${x}|${y}|${z}|${facing}`;

/** Supply a repair of `s` to full costs as its health stands (StructureSystem.repairCost settles lost voxels first). */
const patchCost = s => Math.max(s.gone.size ? 1 : 0, Math.ceil(s.def.cost * s.rate * INVASION_RULES.repairCostScale * (1 - s.hp / s.maxHp)));

export class Upkeep {
  constructor(system) {
    this.system = system;
    this.policy = system.policy;
    this.engine = system.engine;
    this.reset();
  }

  reset() {
    this.plans = new Map();   // key -> { kind, x, y, z, facing, line, by, mod, cells }
    this.mending = new Map(); // structure id -> { by, owed, pausedAt }
    this.queue = [];
    this.nextAt = 0;
    this.revision = (this.revision ?? 0) + 1;
    this.sentAt = -Infinity;
    this.sent = -1;
  }

  // --- repair ------------------------------------------------------------------

  /** Start mending `s` for `player`. */
  begin(s, player) {
    const by = String(player.id);
    for (const [id, job] of this.mending) if (job.by === by && id !== s.id) this._end(id);
    if (!this.mending.has(s.id)) this.mending.set(s.id, { by, owed: 0, pausedAt: null, sentAt: 0 });
    this.system.revision++;
  }

  _end(id) { if (this.mending.delete(id)) this.system.revision++; }

  /** 0: nobody works on it, 1: being mended, 2: the work is stopped by enemy fire. */
  stateOf(s) {
    const job = this.mending.get(s.id);
    return !job ? 0 : job.pausedAt === null ? 1 : 2;
  }

  _mend(dt) {
    const now = this.engine.now, { economy } = this.policy;
    for (const [id, job] of this.mending) {
      const s = this.system.get(id), p = this.engine.entities.get(job.by);
      if (!s || s.building || p?.state !== 'alive' || !this.near(p, s)) { this._end(id); continue; }
      if (now - (s.hurtAt ?? -Infinity) < UPKEEP.pauseMs) {
        if (job.pausedAt === null) { job.pausedAt = now; this.system.revision++; }
        else if (now - job.pausedAt > UPKEEP.giveUpMs) this._end(id);
        continue;
      }
      if (job.pausedAt !== null) { job.pausedAt = null; this.system.revision++; }
      const step = Math.min(s.maxHp - s.hp, s.maxHp * dt * 1000 / UPKEEP.mendMs);
      job.owed += s.def.cost * s.rate * INVASION_RULES.repairCostScale * step / s.maxHp;
      if (job.owed >= 1) {
        const due = Math.floor(job.owed);
        if (!economy.spend(due)) {
          this.policy.fx.push(['refused', job.by, 'repair', 'supply']);
          this._end(id);
          continue;
        }
        job.owed -= due;
      }
      this.system.repair(id, Math.max(step, 0.01));
      if (now - job.sentAt > 350) { job.sentAt = now; this.system.revision++; }
      if (s.hp >= s.maxHp && !s.gone.size) this._end(id);
    }
  }

  near(p, s) {
    const b = s.bounds;
    return Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.z0 - p.z, 0, p.z - b.z1)) <= UPKEEP.reach;
  }

  /** What `plan` costs today, without its module. */
  _price(plan) { return buildPrice(plan.kind, this.policy.terms, plan.z, this.policy.lines.get(plan.line)?.def.post?.z ?? null); }

  // --- plans ---------------------------------------------------------------------

  /** `s` fell: keep its plan. */
  remember(s) {
    // Spent mines and map presets are not worth a plan.
    if (s.by === null || s.kind === 'mines' || this.plans.size >= UPKEEP.plans) return;
    this.plans.set(planKey(s.kind, s.x, s.y, s.z, s.facing), { kind: s.kind, x: s.x, y: s.y, z: s.z, facing: s.facing, line: s.line, by: s.by,
      // A module the doctrine gave comes with the next tower as well: nobody pays for it.
      mod: s.data.modGift ? 0 : s.data.mod ?? 0,
      cells: buildFootprint(s.kind, s, s.facing) });
    this.revision++;
  }

  /** Something new stands at `cells`: plans it covers are void. */
  onPlaced(cells) {
    if (!this.plans.size) return;
    const taken = new Set(cells.map(([x, y, z]) => `${x},${y},${z}`));
    for (const [key, plan] of this.plans) if (plan.cells.some(([x, y, z]) => taken.has(`${x},${y},${z}`))) { this.plans.delete(key); this.revision++; }
  }

  onLineLost() {
    this.queue = [];
    this.plans.clear();
    this.revision++;
  }

  /** What "rebuild all" would do now on the front line: { cost, patches, plans }. */
  estimate() {
    const line = this.policy.lines.frontLine()?.n;
    const patches = [], plans = [];
    let cost = 0;
    for (const s of this.system.items.values()) {
      // The engineers mend standard issue themselves (fieldworks.js).
      if (s.line !== line || s.building || s.standard || (s.hp >= s.maxHp && !s.gone.size)) continue;
      patches.push(s);
      cost += patchCost(s);
    }
    for (const plan of this.plans.values()) {
      if (plan.line !== line) continue;
      plans.push(plan);
      cost += this._price(plan) + (towerMod(plan.kind, plan.mod)?.cost ?? 0);
    }
    return { cost, patches, plans };
  }

  /** Repair and rebuild the front line, piece by piece, as far as the supply goes. */
  rebuild() {
    if (this.policy.waves.phase !== 'build') return { ok: false, reason: 'assault' };
    if (this.queue.length) return { ok: true, reason: null };
    const { patches, plans } = this.estimate();
    if (!patches.length && !plans.length) return { ok: false, reason: 'whole' };
    plans.sort((a, b) => rank(a.kind) - rank(b.kind) || a.z - b.z || a.x - b.x);
    const cheapest = Math.min(...patches.map(patchCost), ...plans.map(p => this._price(p)));
    if (cheapest > this.policy.economy.supply) return { ok: false, reason: 'supply' };
    this.queue = [...patches.map(s => ({ patch: s.id })), ...plans.map(plan => ({ plan }))];
    this.nextAt = 0;
    return { ok: true, reason: null };
  }

  _step(job) {
    const { system, policy } = this;
    if (job.patch) {
      const s = system.get(job.patch);
      if (!s) return;
      const cost = system.repairCost(s);
      if (system.get(s.id) && cost > 0 && policy.economy.spend(cost)) system.repair(s.id, s.maxHp);
      return;
    }
    const { plan } = job, cost = this._price(plan);
    if (!this.plans.has(planKey(plan.kind, plan.x, plan.y, plan.z, plan.facing)) || policy.economy.supply < cost) return;
    // The rubble it left is cleared away first.
    const debris = policy.destruction?.debris;
    for (const [x, y, z] of plan.cells) if (debris?.loose(x, y, z) && !system.atCell(x, y, z)) system.setBlock(x, y, z, AIR);
    const placed = system.place(plan.kind, plan, plan.facing, plan.by);
    // Its module goes back on if there is supply left for it.
    if (placed.ok && plan.mod) system.mount(placed.structure, plan.mod);
  }

  tick(dt) {
    if (this.mending.size) this._mend(dt);
    const now = this.engine.now;
    if (!this.queue.length || now < this.nextAt) return;
    this.nextAt = now + UPKEEP.rebuildEveryMs;
    if (this.policy.waves.phase !== 'build') { this.queue = []; return; }
    for (let n = 0; n < UPKEEP.rebuildPerStep && this.queue.length; n++) this._step(this.queue.shift());
  }

  /** `{ cost, patches, rows: [[kind, x, y, z, facing]] }` for the wire, or null while nothing changed since the last keyframe. */
  wire(now, changed) {
    const every = this.revision !== this.sent || changed ? 200 : UPKEEP.wireMs;
    if (now - this.sentAt < every) return null;
    this.sentAt = now;
    this.sent = this.revision;
    const { cost, patches, plans } = this.estimate();
    return { cost, patches: patches.length, rows: plans.map(p => [p.kind, p.x, p.y, p.z, p.facing]) };
  }
}
