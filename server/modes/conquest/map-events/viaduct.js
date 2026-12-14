// Valkyrie Viaduct collapse, the server half (data in shared/map-events/viaduct.js).
// Extends LevolutionController so structural blasts on the twin granite piers
// wear the supports pool (damaged at 50 %, failing at 0 %, collapse through
// StructureSystem.bringDown, crossing closure, crush under kill key `viaduct`,
// bot structureView for demolish / hold / bridge-avoidance), and adds a twin-
// pier demolition charge path (plant / defuse on both piers, 30 s single fuse,
// 12 s dual fuse, Breakthrough C-sector lock) plus dry bank-side abutment
// rubble cover that never touches the navigable fjord waterway.
import { FLUID_BLOCKS, isSolidBlock } from '../../../../shared/world/blocks.js';
import { LEVOLUTION_STAGE } from '../../../../shared/map-events/levolution.js';
import { viaductChargeIndex } from '../../../../shared/map-events/viaduct.js';
import { crossingDenialValue } from '../../../bot-map-events.js';
import { LevolutionController } from './levolution.js';

const TEAMS = ['alpha', 'bravo'];

/**
 * Deterministic bank-side abutment rubble cells over dry shore approaches
 * only: never places a single cell in or over fjord water so the central
 * navigable `boat-lane` remains 100 % unobstructed after collapse.
 */
export function planViaductRubble(world, def) {
  const { rubble, levolution } = def.tuning;
  if (!world || !rubble?.zones?.length || !rubble.materials?.length) return null;
  const spans = levolution.structure.span ?? [];
  const deckY = levolution.structure.deckY;
  const inSpan = (x, z) => spans.some(s => x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1);
  const cells = [];
  let n = 0;
  for (const zone of rubble.zones) {
    const rise = Math.max(1, zone.rise | 0);
    for (let z = zone.z0; z <= zone.z1; z++) {
      for (let x = zone.x0; x <= zone.x1; x++) {
        // Never place rubble over the fallen central span / deep boat channel.
        if (inSpan(x, z)) continue;
        // Leave outer side margins lower so infantry can scramble around cover on the broken pier lip.
        const edge = Math.min(x - zone.x0, zone.x1 - x, z - zone.z0, zone.z1 - z);
        const h = (x * 7 + z * 13) % 5;
        const add = edge === 0 ? (h === 0 ? 1 : 0) : (h <= 1 ? rise : h <= 3 ? 1 : 0);
        if (add <= 0) continue;
        // Require a solid dry pier deck block right under the rubble lip.
        if (!isSolidBlock(world.getBlock(x, deckY, z))) continue;
        if (FLUID_BLOCKS.has(world.getBlock(x, deckY + 1, z))) continue;
        for (let dy = 1; dy <= add; dy++) {
          const y = deckY + dy;
          if (isSolidBlock(world.getBlock(x, y, z))) break;
          const mat = rubble.materials[(x * 3 + y * 5 + z * 11 + n++) % rubble.materials.length];
          cells.push(x, y, z, mat);
        }
      }
    }
  }
  return cells.length ? Int32Array.from(cells) : null;
}

export class ViaductController extends LevolutionController {
  get tuning() { return this.def.tuning; }

  onReset() {
    super.onReset();
    this.charges = this.tuning.charges.map(() => null); // { by, team } per planted pier
    this.cause = null; // 'charges' | 'supports'
    this.spanZone = null;
    this.rubble = this.levolution?.active ? planViaductRubble(this.system.engine?.world, this.def) : null;
    this.rubbleJob = null;
    this.plantRule = null;
    this.denial = { alpha: { at: -Infinity, value: 0 }, bravo: { at: -Infinity, value: 0 } };
    this._syncPoints();
  }

  hasCharges() { return this.charges.some(Boolean); }

  /** Who may plant or damage supports now: 'any' (Conquest), attackers while flag C's sector is active (Breakthrough), else 'none'. */
  _plantTeams() {
    if (!this.levolution?.active) return 'none';
    const policy = this.system.policy;
    if (this.system.variant !== 'breakthrough') return 'any';
    const flag = (policy?.flags ?? []).find(f => f.id === this.tuning.breakthrough.flag);
    if (flag && policy?.capture?.locked?.(flag)) return 'none';
    return policy?.attackerTeam ?? 'alpha';
  }

  _syncPoints() {
    const ev = this.event;
    const phase = ev.phase;
    const active = !!this.levolution?.active;
    const hasCharges = this.hasCharges();
    const open = active && !ev.queued && (phase === 'idle' || phase === 'armed');
    const rule = !open ? 'none' : (phase === 'armed' && hasCharges ? 'trigger' : this._plantTeams());
    this.plantRule = rule;
    this.tuning.charges.forEach((c, i) => {
      const planted = !!this.charges[i];
      this.system.points.enable(ev, `plant-${c.id}`, open && !planted && rule !== 'none', { teams: rule === 'none' ? 'any' : rule });
      this.system.points.enable(ev, `defuse-${c.id}`, open && planted && phase === 'armed', { teams: 'rival' });
    });
    const supports = this.target('supports');
    if (supports) supports.enabled = open && this._plantTeams() !== 'none';
  }

  onUse(point, entity, team) {
    const i = viaductChargeIndex(point.id);
    if (i < 0 || !team || !this.levolution?.active) return;
    const ev = this.event, f = this.tuning.fuse;
    if (point.id.startsWith('plant-')) {
      if (this.charges[i] || ev.queued || (ev.phase !== 'idle' && ev.phase !== 'armed')) return;
      if (this.hasCharges() && ev.team !== team) return;
      const hadCharges = this.hasCharges();
      this.charges[i] = { by: String(entity?.id ?? ''), team };
      const both = this.charges.every(Boolean);
      if (!hadCharges) {
        ev.arm({ team, by: entity?.id ?? null, ms: both ? f.bothMs : f.oneMs, reason: both ? 'fuse' : 'one', data: { charge: i } });
      } else {
        ev.setPhase('armed', { ms: both ? Math.min(ev.leftMs ?? f.oneMs, f.bothMs) : ev.leftMs ?? f.oneMs, reason: both ? 'fuse' : 'one', data: { charge: i } });
      }
    } else {
      if (!this.charges[i] || ev.phase !== 'armed' || ev.queued || team === ev.team) return;
      this.charges[i] = null;
      this.system.payDefuse(entity?.id);
      if (this.hasCharges()) {
        ev.setPhase('armed', { ms: ev.leftMs ?? f.oneMs, reason: 'defused', data: { charge: i } });
      } else {
        ev.cancel({ reason: 'defused', by: entity?.id ?? null, team });
      }
    }
    this._syncPoints();
  }

  onTarget(target, hit) {
    if (target.id !== 'supports' || !this.levolution?.active) return;
    if (this.event.phase !== 'idle' && this.event.phase !== 'armed') return;
    super.onTarget(target, hit);
  }

  _stage(stage, extra) {
    const event = this.event, lev = this.levolution;
    const team = this.target('supports')?.team ?? this.system.teamOf(lev.by), by = lev.by;
    const data = { integrity: Math.round(lev.integrity * 100) };
    if (stage === LEVOLUTION_STAGE.damaged) {
      // Never stomp an active pier charge fuse when rockets also drop supports below 50 %.
      if (event.phase === 'idle') event.arm({ ms: null, team, by, reason: 'damaged', data });
    } else if (stage === LEVOLUTION_STAGE.failing) {
      this.cause = 'supports';
      this.charges = this.charges.map(() => null);
      event.trigger({ team, by, reason: 'supports', data });
    } else if (stage === LEVOLUTION_STAGE.down) {
      if (this.cause === 'charges') this.system.payDetonation(this.charges.map(c => c?.by), event.by);
      else this.system.payDestroyed(this.target('supports'), by);
      event.announce('fallen', { blocks: extra.blocks | 0, cause: this.cause ?? 'supports' });
    }
  }

  onTimer(phase) {
    if (phase === 'armed' && !this.event.queued && this.hasCharges()) {
      this.cause = 'charges';
      this.event.trigger({ team: this.event.team, by: this.event.by, reason: 'charges' });
      return true;
    }
    return false;
  }

  onPhase(phase, prev) {
    const now = this.system.now;
    if (phase === 'idle' || phase === 'armed') {
      this._syncPoints();
      return;
    }
    if (phase === 'warning') {
      this.cause ??= this.hasCharges() ? 'charges' : 'supports';
      if (this.levolution && this.levolution.stage < LEVOLUTION_STAGE.failing) {
        this.levolution.stage = LEVOLUTION_STAGE.failing;
        if (this.event.by) this.levolution.by = this.event.by;
      }
      this._openSpanAvoid(now);
      this._syncPoints();
      return;
    }
    if (phase === 'active') {
      if (this.levolution && this.cause === 'charges' && this.event.by) this.levolution.by = this.event.by;
      this._syncPoints();
      super.onPhase(phase, prev);
      return;
    }
    if (phase === 'done') {
      if (this.spanZone) { this.system.hazards.remove(this.spanZone); this.spanZone = null; }
      this._syncPoints();
    }
  }

  _openSpanAvoid(now) {
    if (this.spanZone) return;
    const s = this.structure?.span?.[0];
    if (!s) return;
    this.spanZone = this.system.hazards.add(this.event, {
      id: 'viaduct-span', kind: 'push', shape: 'box',
      x0: s.x0, x1: s.x1 + 1, z0: s.z0, z1: s.z1 + 1, y0: this.structure.deckY - 1,
      from: Infinity, warnFrom: now, by: this.event.by,
    });
  }

  onTick(now) {
    const ev = this.event;
    if (ev.phase === 'idle' || (ev.phase === 'armed' && !this.hasCharges() && !ev.queued)) {
      if (this._plantTeams() !== this.plantRule) this._syncPoints();
    }
    super.onTick(now);
    const lev = this.levolution;
    if (!this.rubble || this.rubbleJob || lev?.downAt == null || now < lev.downAt + this.tuning.rubble.delayMs) return;
    const structure = this.system.engine?.structure;
    const cells = [];
    for (let i = 0; i < this.rubble.length; i += 4) {
      if (structure?.occupied?.(this.rubble[i], this.rubble[i + 1], this.rubble[i + 2])) continue;
      cells.push(this.rubble[i], this.rubble[i + 1], this.rubble[i + 2], this.rubble[i + 3]);
    }
    if (cells.length) {
      this.rubbleJob = this.system.edits.enqueue({ id: 'viaduct-rubble', instance: this.event, cells, by: lev.by, authored: true });
    } else {
      this.rubbleJob = { done: true, applied: 0 };
    }
  }

  progress() {
    const ev = this.event;
    if (ev.phase === 'armed' && this.hasCharges() && Number.isFinite(ev.endsAt)) {
      return Math.max(0, Math.min(1, 1 - ev.leftMs / this.tuning.fuse.oneMs));
    }
    return super.progress();
  }

  wireExtra() {
    const mask = this.charges.reduce((m, c, i) => m | (c ? 1 << i : 0), 0);
    if (!mask) return null;
    if (this.event.phase === 'armed' || this.event.phase === 'warning') return [mask];
    return null;
  }

  /** Crossing denial value of closing valkyrie-viaduct for `team`, cached. */
  denialValue(team) {
    const cache = this.denial[team], now = this.system.now, v = this.tuning.bots.value;
    if (!cache) return 0;
    if (now - cache.at < v.cacheMs) return cache.value;
    cache.at = now;
    const crossing = this.structure?.crossing;
    cache.value = crossing ? crossingDenialValue(this.system.engine, team, { close: crossing }) : 0;
    return cache.value;
  }

  /**
   * Pier charge bot tasks (structural rocket/tank/mine demolish & bridgehead
   * hold tasks are posted automatically from `structureView()` by
   * `server/bot-map-events.js planStructureTasks`).
   */
  botTasks(team) {
    const ev = this.event, b = this.tuning.bots, out = [];
    if (!this.levolution?.active || !TEAMS.includes(team)) return out;
    const anchor = this.def.anchor;
    if (ev.phase === 'idle' || (ev.phase === 'armed' && !this.hasCharges() && !ev.queued)) {
      if (this.denialValue(team) < b.value.plant) return out;
      const c = this.tuning.charges[team === 'alpha' ? 0 : 1];
      const task = this.useTask(`plant-${c.id}`, team, { priority: b.plantPriority, squad: b.plantSquad, range: b.range });
      if (task) {
        out.push(task, this.areaTask('escort', c, {
          kind: 'hold', radius: b.guardRadius, priority: b.plantPriority - 1, squad: b.escortSquad,
          range: b.range, join: b.escortAlertM, alert: b.escortAlertM,
        }));
      }
      return out;
    }
    if (ev.phase !== 'armed' || ev.queued || !this.hasCharges()) return out;
    if (team === ev.team) {
      for (const c of this.tuning.charges) {
        const task = this.useTask(`plant-${c.id}`, team, { priority: b.plantPriority + 1, squad: b.plantSquad, range: b.range });
        if (task) { out.push(task); break; }
      }
      if (anchor) out.push(this.areaTask('guard', anchor, { kind: 'hold', radius: b.guardRadius, priority: b.plantPriority, squad: b.escortSquad, range: b.range }));
      return out;
    }
    if (this.denialValue(team) > b.value.defuse) return out;
    for (const c of this.tuning.charges) {
      const task = this.useTask(`defuse-${c.id}`, team, { priority: b.defusePriority, squad: b.defuseSquad, range: b.range });
      if (task) { out.push(task); break; }
    }
    if (out.length && anchor) {
      out.push(this.areaTask('escort', anchor, { kind: 'attack', radius: b.guardRadius, priority: b.defusePriority - 1, squad: b.escortSquad, range: b.range }));
    }
    return out;
  }
}
