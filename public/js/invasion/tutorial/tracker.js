// Detects the coaching steps from match state, gameplay events and the actions this client sends.
// No DOM, no clock of its own: every entry point takes `now` in milliseconds.
import { parseInvasionAction } from '../../../../shared/invasion/actions.js';
import { BUILD_KINDS } from '../../../../shared/invasion/build.js';
import { UNIT_STATE, isUnitId } from '../../../../shared/invasion/wire.js';
import { TOWER_MODS } from '../../../../shared/invasion/tower-mods.js';
import { STEP_IDS } from './steps.js';

const WALL_KINDS = new Set(['sandbags', 'wall', 'steelwall', 'gate']);
/** How long a sent action may wait for the state change that proves it went through. */
const CONFIRM_MS = 8000;
const BUILD_MODE_MEMORY_MS = 6000;
const FALLBACK_RADIUS = 70;
const KILL_MATCH_MS = 1500;
/** Command post x per line 1..5, for maps without `mapMeta.invasion` (docs/pve-invasion-contract.md). */
const POST_X = [800, 645, 480, 310, 135];

/** Id of the weak zone of `unit` that holds the world point, or null. Destroyed parts do not count. */
export function weakZoneAt(unit, x, y, z) {
  const zones = unit?.def?.zones;
  if (!zones || ![x, y, z, unit.x, unit.y, unit.z].every(Number.isFinite)) return null;
  const c = Math.cos(unit.yaw || 0), s = Math.sin(unit.yaw || 0);
  const dx = x - unit.x, dz = z - unit.z;
  const local = [dx * c - dz * s, y - unit.y, dx * s + dz * c];
  // Impact points lie on the zone surface and units are drawn interpolated.
  const pad = 0.2 + Math.min(0.5, (unit.def.height || 2) * 0.06);
  for (const zone of zones) {
    if (!zone.weak || (zone.hp && unit.lost?.(zone.id)) || !openIn(zone, unit.state, zones)) continue;
    if (local.every((v, i) => v >= zone.min[i] - pad && v <= zone.max[i] + pad)) return zone.id;
  }
  return null;
}

/** A weak zone with `states` counts only in those states; a unit already dying counts as moving, if any zone does. */
function openIn(zone, state, zones) {
  if (!zone.states || !Number.isFinite(state)) return true;
  if (state !== UNIT_STATE.DYING) return zone.states.includes(state);
  return zone.states.includes(UNIT_STATE.MOVE) || !zones.some(z => z.weak && (!z.states || z.states.includes(UNIT_STATE.MOVE)));
}

const kindName = kind => (typeof kind === 'number' ? BUILD_KINDS[kind] : kind);
const near = (a, b, range) => !!a && Math.hypot(a.x - b.x, a.z - b.z) <= range;
/** Index of the sent build action that a new structure row answers, or -1. */
const pendingBuild = (list, kind, x, z, now) =>
  list.findIndex(b => b.kind === kind && now - b.at < CONFIRM_MS && Math.abs(b.x - x) <= 6 && Math.abs(b.z - z) <= 6);

export class TutorialTracker {
  /** selfId() -> own player id; unitAt(id) -> presented unit record or null; onDone(stepId). */
  constructor({ done = [], selfId = () => null, unitAt = () => null, onDone = () => {} } = {}) {
    this.done = new Set(done.filter(id => STEP_IDS.includes(id)));
    this.selfId = selfId;
    this.unitAt = unitAt;
    this.onDone = onDone;
    this.phase = null;
    this.front = null;
    this.lostLine = null;          // line number whose loss the player has not answered yet
    this.playedWave = false;
    this.damaged = false;          // a repairable structure is damaged right now
    this.bare = false;             // a finished gun without a module stands
    this.self = null;
    this.buildModeAt = -Infinity;
    this.sawAct = false;           // own actions are observed directly; otherwise state is the only clue
    this.pending = { ready: -Infinity, build: [], repair: new Map(), call: new Map(), mod: new Map() };
    this.rows = null;              // structure id -> { hp, stage }, once a snapshot carried rows
    this.hits = new Map();         // unit id -> { at, weak } of the own last hit on it
  }

  complete(id) {
    if (this.done.has(id)) return;
    this.done.add(id);
    this.onDone(id);
  }

  get ended() { return this.phase === 'victory' || this.phase === 'defeat'; }
  _isSelf(id) {
    const self = this.selfId();
    return self != null && id != null && String(id) === String(self);
  }
  _buildModeRecent(now) { return now - this.buildModeAt < BUILD_MODE_MEMORY_MS; }

  /** One action string this client put on the wire. */
  noteAction(raw, now) {
    const action = parseInvasionAction(raw);
    if (!action || action.type === 'debug') return;
    this.sawAct = true;
    const p = this.pending;
    switch (action.type) {
      case 'ready': p.ready = now; break;
      case 'build':
        this.complete('build');
        p.build = p.build.filter(b => now - b.at < CONFIRM_MS);
        if (WALL_KINDS.has(action.kind) && p.build.length < 16) p.build.push({ kind: action.kind, x: action.x, z: action.z, at: now });
        break;
      case 'repair': p.repair.set(String(action.id), now); break;
      case 'call': p.call.set(action.id, now); break;
      case 'mod': p.mod.set(String(action.id), now); break;
    }
  }

  /** One inv_fx entry. */
  onFx(entry, now) {
    const kind = entry[0];
    if (kind === 'refused') {
      if (!this._isSelf(entry[1])) return;
      const p = this.pending;
      if (entry[2] === 'ready') p.ready = -Infinity;
      else if (entry[2] === 'build') p.build.shift();
      else if (entry[2] === 'repair' || entry[2] === 'call') {
        const map = p[entry[2]];
        if (map.size) map.delete(map.keys().next().value);
      }
    } else if (kind === 'call') {
      const at = this.pending.call.get(entry[1]);
      if (at !== undefined && now - at < CONFIRM_MS) {
        this.pending.call.delete(entry[1]);
        this.complete('support');
      } else if (!this.sawAct && this.self?.alive && near(this.self, { x: entry[2], z: entry[4] }, 150)) {
        this.complete('support');
      }
    } else if (kind === 'line') {
      if (entry[2] === 'lost' && entry[1] < 5) this.lostLine = entry[1];
    }
  }

  /** Any other gameplay event (hit, kill, ...). */
  onGameEvent(event, now) {
    if (this.done.has('core')) return;
    const victim = event.victim;
    if (!isUnitId(victim) || event.sf) return;
    if (event.kind === 'hit') {
      if (!this._isSelf(event.attacker)) return;
      const weak = !!weakZoneAt(this.unitAt(victim), event.vx, event.vy, event.vz);
      if (weak && event.lethal) { this.complete('core'); return; }
      if (this.hits.size > 256) this.hits.clear();
      this.hits.set(victim, { at: now, weak });
    } else if (event.kind === 'kill') {
      const hit = this.hits.get(victim);
      this.hits.delete(victim);
      if (hit?.weak && this._isSelf(event.killer) && now - hit.at < KILL_MATCH_MS) this.complete('core');
    }
  }

  /** match.conquest.invasion of a snapshot, or null. */
  onState(state, now) {
    if (!state) return;
    const before = this.phase;
    this.phase = state.phase ?? null;
    if (this.phase === 'assault') this.playedWave = true;

    const p = this.pending;
    if (Array.isArray(state.ready) && state.ready.some(id => this._isSelf(id))) this.complete('ready');
    // The last ready can start the wave in the same tick, which clears the list.
    else if (before === 'build' && this.phase === 'assault' && now - p.ready < CONFIRM_MS) this.complete('ready');

    if (Number.isFinite(state.front)) {
      if (this.front != null && state.front > this.front && state.front <= 5) this.lostLine = state.front - 1;
      // A counterattack took the line back: nothing left to fall back from.
      else if (this.lostLine != null && state.front <= this.lostLine) this.lostLine = null;
      this.front = state.front;
    }
    if (Array.isArray(state.structures)) this._onStructures(state.structures, now);
  }

  _onStructures(list, now) {
    const known = this.rows, rows = new Map();
    let damaged = false, bare = false;
    for (const row of list) {
      if (!Array.isArray(row)) continue;
      const id = String(row[0]), kind = kindName(row[1]);
      const x = row[3], z = row[5], hp = row[7], maxHp = row[8], stage = row[9];
      rows.set(id, { hp, stage });
      if (WALL_KINDS.has(kind) && stage > 0 && stage < 3) damaged = true;
      if (Object.hasOwn(TOWER_MODS, kind) && stage < 3) {
        const sent = this.pending.mod.get(id);
        if (row[13] && sent !== undefined && now - sent < CONFIRM_MS) this.complete('module');
        else if (!row[13] && !(row[10] > 0)) bare = true;
      }
      const prev = known?.get(id);
      if (!prev) {
        const i = pendingBuild(this.pending.build, kind, x, z, now);
        if (i >= 0) {
          this.pending.build.splice(i, 1);
          this.complete('wall');
        } else if (!this.sawAct && known && WALL_KINDS.has(kind) && this._buildModeRecent(now) && near(this.self, { x, z }, 34)) {
          this.complete('wall');
        }
      } else if (hp > prev.hp) {
        const at = this.pending.repair.get(id);
        if (at !== undefined && now - at < CONFIRM_MS) {
          this.pending.repair.delete(id);
          this.complete('repair');
        } else if (!this.sawAct && prev.stage > 0 && hp >= maxHp && this._buildModeRecent(now) && near(this.self, { x, z }, 26)) {
          this.complete('repair');
        }
      }
    }
    this.rows = rows;
    this.damaged = damaged;
    this.bare = bare;
  }

  /** Once per frame. self: { x, z, alive } | null; posts: [{ x, z }] by line - 1, or null. */
  update(now, { buildMode = false, self = null, posts = null } = {}) {
    this.self = self;
    if (buildMode && !this.ended) {
      this.buildModeAt = now;
      this.complete('build');
    }
    if (this.lostLine != null && this.front > this.lostLine && self?.alive && !this.ended) {
      const post = posts?.[this.front - 1];
      const there = post ? near(self, post, FALLBACK_RADIUS) : self.x <= POST_X[this.front - 1] + FALLBACK_RADIUS;
      if (there) {
        this.complete('fallback');
        this.lostLine = null;
      }
    }
  }

  /** The step to coach right now: what the match offers at this moment, else the first open one. */
  current() {
    const open = id => !this.done.has(id);
    if (this.lostLine != null && open('fallback')) return 'fallback';
    let order;
    if (this.phase === 'assault') order = this.damaged ? ['repair', 'core', 'support'] : ['core', 'support'];
    else order = ['build', 'wall', this.damaged && 'repair', this.bare && 'module', 'ready'];
    return order.find(id => id && open(id))
      ?? STEP_IDS.find(id => open(id) && id !== 'fallback' && (id !== 'module' || this.bare) && (id !== 'ready' || this.phase !== 'assault'))
      ?? STEP_IDS.find(open) ?? null;
  }
}
