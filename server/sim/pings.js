// Team pings (docs/pings.md): Team Deathmatch, Search and Destroy and Bastion.
// The server resolves what the crosshair is on from the player's own
// authoritative aim: an enemy it can see (voxels and smoke block), the bomb, a
// bomb site, or the spot the view ray hits. An enemy ping marks the place
// where the enemy was seen and never follows it. Rows leave the server only
// for the sender's own team (frameFor), and only the living can ping.

import { PING_ANSWERS, PING_ROSES, PING_RULES, pingLife, pingRow } from '../../shared/pings.js';
import { raycastVoxels } from '../../shared/raycast.js';

const DEFAULT_EYE = 1.6;
const CHEST = 1.15;
/** Rays end this short of the target so its own cell never hides it. */
const LOS_MARGIN = 0.35;
/** Outline radius of a body, a Bastion vehicle and the bomb (m). */
const BODY_RADIUS = 0.6, HULL_RADIUS = 2, BOMB_RADIUS = 0.5;
/** A mark on a bomb site counts this far above or below its floor. */
const SITE_HEIGHT = 4;
/** Bot goals a call may interrupt; the bomb always comes first. */
const INTERRUPTIBLE = new Set(['fight', 'defendSite', 'escortCarrier']);

const finite = (...values) => values.every(Number.isFinite);

function eyeOf(p) {
  return [Number.isFinite(p.eyeX) ? p.eyeX : p.x, Number.isFinite(p.eyeY) ? p.eyeY : p.y + DEFAULT_EYE, Number.isFinite(p.eyeZ) ? p.eyeZ : p.z];
}

/** Yaw 0 faces -Z, pitch > 0 looks up (server/sim/player.js). */
function viewOf(p) {
  const yaw = Number(p.yaw) || 0, pitch = Number(p.pitch) || 0, flat = Math.cos(pitch);
  return [-Math.sin(yaw) * flat, Math.sin(pitch), -Math.cos(yaw) * flat];
}

export class TeamPings {
  /** `policy` answers phase, teamFor, isEnemy and, in Search and Destroy, `bomb` and `mapMeta.sites`. */
  constructor({ engine, policy, mode }) {
    this.engine = engine;
    this.policy = policy;
    this.kinds = PING_ROSES[mode] ?? [];
    this.sites = mode === 'snd' && Array.isArray(policy.mapMeta?.sites) ? policy.mapMeta.sites : [];
    this.seq = 0;
    /** playerId -> the player's one live mark, and their last answer. */
    this.marks = new Map();
    this.answers = new Map();
    /** playerId -> times of the recent pings. */
    this.recent = new Map();
    /** team -> revision, memberId -> the last `team:revision` sent. */
    this.revisions = new Map();
    this.sent = new Map();
  }

  get now() { return this.engine.now; }

  /** One parsed intent `{call: null | kind}` (admission.js parsePing). True when the team gets a ping. */
  request(player, intent) {
    const call = intent?.call ?? null;
    if (!player || player.state !== 'alive' || this.policy.phase === 'post' || (call !== null && !this.kinds.includes(call))) return false;
    const by = String(player.id), team = this.policy.teamFor(player), now = this.now;
    if (!team) return false;
    const recent = (this.recent.get(by) ?? []).filter(at => now - at < PING_RULES.burstMs);
    if (recent.length >= PING_RULES.burst || now - (recent.at(-1) ?? -Infinity) < PING_RULES.cooldownMs) return false;
    const found = this._resolve(player, team, call);
    if (!found) return false;
    recent.push(now);
    this.recent.set(by, recent);
    const ping = { seq: ++this.seq, by, team, until: now + pingLife(found.kind), at: null, note: '', helpers: null, ...found };
    if (ping.kind === 'help' || ping.kind === 'defend') ping.helpers = this._helpers(ping);
    (PING_ANSWERS.includes(ping.kind) ? this.answers : this.marks).set(by, ping);
    this._changed(team);
    return true;
  }

  /** Expired pings, calls for help of the fallen, and everything once the round is decided. */
  tick() {
    if (this.policy.phase === 'post') {
      this.clear();
      return;
    }
    for (const map of [this.marks, this.answers]) for (const [id, ping] of map) {
      const caller = this.engine.entities.get(id);
      if (this.now < ping.until && caller && (ping.kind !== 'help' || caller.state === 'alive')) continue;
      map.delete(id);
      this._changed(ping.team);
    }
  }

  clear() {
    for (const map of [this.marks, this.answers]) {
      for (const ping of map.values()) this._changed(ping.team);
      map.clear();
    }
  }

  forget(player) {
    const id = String(player?.id ?? player ?? '');
    for (const map of [this.marks, this.answers]) {
      const ping = map.get(id);
      if (ping && map.delete(id)) this._changed(ping.team);
    }
    this.recent.delete(id);
    this.sent.delete(id);
  }

  /** `{t:'pings', l:[...]}` for one room member when their team's list changed since their last frame, else null. */
  frameFor(memberId) {
    const id = String(memberId), member = this.engine.entities.get(id);
    const team = member ? this.policy.teamFor(member) : null;
    if (!team) return null;
    const key = `${team}:${this.revisions.get(team) ?? 0}`, before = this.sent.get(id);
    if (key === before) return null;
    this.sent.set(id, key);
    const rows = [];
    for (const map of [this.marks, this.answers]) for (const ping of map.values()) if (ping.team === team) rows.push(pingRow(ping, this.now));
    // Nothing to say to someone who has never been sent a ping.
    if (!rows.length && before === undefined) return null;
    return { t: 'pings', l: rows.sort((a, b) => a[0] - b[0]) };
  }

  /** A bot one of the calls picked walks there first; null keeps the policy's own goal. */
  botGoal(player, goal) {
    if (!this.marks.size || !INTERRUPTIBLE.has(goal?.kind)) return null;
    const id = String(player?.id ?? player ?? ''), bot = this.engine.entities.get(id);
    for (const ping of this.marks.values()) {
      if (!bot || !ping.helpers?.includes(id)) continue;
      const caller = ping.kind === 'help' ? this.engine.entities.get(ping.by) : null;
      const target = caller ? { x: caller.x, y: caller.y, z: caller.z } : ping.at;
      if (Math.hypot(target.x - bot.x, target.z - bot.z) > PING_RULES.helpArrive) return { kind: 'answerPing', target, interact: false };
    }
    return null;
  }

  _changed(team) { this.revisions.set(team, (this.revisions.get(team) ?? 0) + 1); }

  /** `{kind, at, note}` for a call, or for a tap (`call` null) whatever the crosshair is on. */
  _resolve(player, team, call) {
    if (PING_ANSWERS.includes(call)) return { kind: call };
    if (call === 'help') return { kind: call, at: { x: player.x, y: player.y, z: player.z } };
    const eye = eyeOf(player), view = viewOf(player);
    if (!finite(...eye, ...view)) return null;
    if (call === null || call === 'enemy') {
      const seen = this._enemyInSight(player, eye, view);
      if (seen) return { kind: 'enemy', at: seen };
    }
    if (call === null) {
      const bomb = this.policy.bomb;
      if (bomb && bomb.state !== 'carried' && finite(bomb.x, bomb.y, bomb.z)) {
        const point = [bomb.x, bomb.y + 0.2, bomb.z];
        if (this._offAxis(eye, view, point, BOMB_RADIUS) <= PING_RULES.aimRad && this._visible(eye, point)) {
          return { kind: 'bomb', at: { x: bomb.x, y: bomb.y, z: bomb.z } };
        }
      }
    }
    const hit = raycastVoxels(this.engine.solidAt, ...eye, ...view, PING_RULES.range);
    // Past the edge of the map everything reads as solid: the open sky is no place.
    const { sx, sz } = this.engine.world.dimensions;
    if (!hit || hit.x < 0 || hit.z < 0 || hit.x >= sx || hit.z >= sz) return null;
    const at = { x: eye[0] + view[0] * hit.t, y: eye[1] + view[1] * hit.t, z: eye[2] + view[2] * hit.t };
    const site = call === null && this.sites.find(s => at.x >= s.minX && at.x <= s.maxX && at.z >= s.minZ && at.z <= s.maxZ
      && Math.abs(at.y - s.y) <= SITE_HEIGHT);
    return site ? { kind: 'site', at, note: String(site.id) } : { kind: call ?? 'place', at };
  }

  /** Where the enemy nearest to the crosshair stands, if any part of it is in plain sight. */
  _enemyInSight(player, eye, view) {
    const found = [];
    for (const other of this.engine.combatants.values()) {
      if (other === player || other.state !== 'alive' || !finite(other.x, other.y, other.z) || !this.policy.isEnemy(player, other)) continue;
      const chest = [other.x, other.y + CHEST, other.z];
      const off = this._offAxis(eye, view, chest, other.npcVehicle ? HULL_RADIUS : BODY_RADIUS);
      if (off <= PING_RULES.aimRad) found.push({ off, other, chest, distance: Math.hypot(chest[0] - eye[0], chest[1] - eye[1], chest[2] - eye[2]) });
    }
    found.sort((a, b) => a.off - b.off || a.distance - b.distance);
    const hit = found.find(({ other, chest }) => this._visible(eye, chest) || this._visible(eye, eyeOf(other)));
    return hit ? { x: hit.other.x, y: hit.other.y, z: hit.other.z } : null;
  }

  /** Angle (rad) between the view and the outline of a target; Infinity past the range. */
  _offAxis(eye, view, point, radius) {
    const d = [point[0] - eye[0], point[1] - eye[1], point[2] - eye[2]], distance = Math.hypot(...d);
    if (!(distance <= PING_RULES.range)) return Infinity;
    if (distance < 0.01) return 0;
    const cos = (d[0] * view[0] + d[1] * view[1] + d[2] * view[2]) / distance;
    return Math.max(0, Math.acos(Math.max(-1, Math.min(1, cos))) - Math.atan2(radius, distance));
  }

  _visible(from, to) {
    if (this.engine.projectiles?.smoke?.blocksSight(from, to, this.now)) return false;
    const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]], reach = Math.hypot(...d) - LOS_MARGIN;
    return !(reach > 0 && raycastVoxels(this.engine.solidAt, ...from, ...d, reach));
  }

  /** The nearest living bots of the team, picked once when the call is made. */
  _helpers(ping) {
    return [...this.engine.entities.values()]
      .filter(p => p.bot && p.state === 'alive' && String(p.id) !== ping.by && this.policy.teamFor(p) === ping.team)
      .map(p => ({ id: String(p.id), d: Math.hypot(p.x - ping.at.x, p.y - ping.at.y, p.z - ping.at.z) }))
      .filter(p => p.d <= PING_RULES.helpRange)
      .sort((a, b) => a.d - b.d || a.id.localeCompare(b.id))
      .slice(0, PING_RULES.helpers).map(p => p.id);
  }
}
