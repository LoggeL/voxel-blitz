import { randomUUID } from 'node:crypto';
import { MAP_VOTE, SAME_MAP, leadingMap } from '../../shared/map-vote.js';

const APPROVAL_RATIO = 0.4;
const COUNTDOWN_MS = 5000;

/**
 * One vote per connected human, scoped to the current round result. By default the
 * result waits for the quorum, which starts COUNTDOWN_MS. While `auto()` returns
 * `{ ms, minMs }` the result runs its own countdown of `ms`, and the quorum skips
 * the rest of it, at the earliest `minMs` after the result began.
 *
 * `ballot()` may offer maps for the next match when the result begins. A vote for a map
 * (or for SAME_MAP) is an approval too and can be changed until the countdown ends.
 */
export class RoundContinuation {
  constructor(entities, now, auto = () => null, ballot = () => null) {
    this.entities = entities;
    this.now = now;
    this.auto = auto;
    this.ballot = ballot;
    this.clear();
  }

  clear() {
    this.id = null;
    this.approved = new Set();
    this.startedAt = null;
    this.skipAt = null;
    this.endsAt = null;
    this.results = [];
    this.maps = [];
    this.mapVotes = new Map();
  }

  begin() {
    this.clear();
    this.id = randomUUID();
    this.maps = this.ballot() ?? [];
    this.startedAt = this.now();
    this.results = [...this.entities.values()].filter(p => !p.npcRole).map(p => ({
      id: String(p.id), name: p.name, team: p.team, bot: !!p.bot,
      kills: p.kills, deaths: p.deaths, score: p.score, state: p.state,
      ping: p.ping,
    }));
  }

  sync() {
    const humans = [...this.entities.values()].filter(p => !p.bot && !p.npcRole);
    this.eligible = new Set(humans.map(p => String(p.id)));
    for (const id of this.approved) if (!this.eligible.has(id)) { this.approved.delete(id); this.mapVotes.delete(id); }
    this.required = Math.max(1, Math.ceil(this.eligible.size * APPROVAL_RATIO));
    const passed = this.approved.size >= this.required;
    const auto = this.auto();
    if (auto) {
      if (!passed) this.skipAt = null;
      else this.skipAt ??= Math.max(this.now(), this.startedAt + auto.minMs);
      this.endsAt = Math.min(this.startedAt + auto.ms, this.skipAt ?? Infinity);
    } else if (!passed) this.endsAt = null;
    else {
      this.endsAt ??= this.now() + this.countdownMs;
      // Nobody is left to wait for.
      if (this.maps.length && this.approved.size >= this.eligible.size) this.endsAt = Math.min(this.endsAt, this.now() + MAP_VOTE.allVotedMs);
    }
  }

  get countdownMs() { return this.maps.length ? MAP_VOTE.countdownMs : COUNTDOWN_MS; }

  approve(playerId, roundId, map = null) {
    if (!this.id || roundId !== this.id) return false;
    this.sync();
    if (!this.eligible.has(playerId)) return false;
    if (map !== null) {
      if (!this.maps.length || (map !== SAME_MAP && !this.maps.includes(map))) return false;
      this.mapVotes.set(playerId, map);
    }
    this.approved.add(playerId);
    this.sync();
    return true;
  }

  /** The map the vote moves to, or null to stay. */
  get nextMap() {
    const lead = this.maps.length ? leadingMap(this.maps, this.mapVotes.values()) : SAME_MAP;
    return lead === SAME_MAP ? null : lead;
  }

  snapshot() {
    return {
      id: this.id, approved: [...this.approved], eligible: this.eligible.size,
      required: this.required, ratio: APPROVAL_RATIO, countdownMs: this.countdownMs,
      autoMs: this.auto()?.ms ?? null,
      ...(this.maps.length ? { maps: this.maps, mapVotes: Object.fromEntries(this.mapVotes) } : {}),
    };
  }
}
