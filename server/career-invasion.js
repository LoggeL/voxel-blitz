// Career rewards of an Invasion match (CAREER_REWARDS.invasion*): units destroyed by size, waves
// survived, structures built and the win. CareerService.observe feeds it the authoritative ticks.
import { CAREER_REWARDS, BOT_MASTERY_CAP_PER_MATCH, invasionUnitXp } from '../shared/career.js';
import { WEAPON_IDS } from '../shared/combatmath.js';
import { unitDef } from '../shared/invasion/units/index.js';
import { encoreOf, recordKey } from '../shared/invasion/extras/encore.js';
import { INVASION_COUNTERS } from './persistence/career-profile.js';

/** Units die many times a second, so what they earn is saved in batches this far apart. */
export const SAVE_EVERY_MS = 5000;
/** How often the standing structures are looked at. */
const STRUCTURE_SCAN_MS = 1000;

/** `match.conquest.invasion` of a tick's match state, or null in every other mode and variant. */
export const invasionOf = match => (match?.mode === 'conquest' && match.conquest?.invasion) || null;

/** The victory is booked although the match goes on: wave 12 is down and the team was asked for an encore. */
export const victoryBooked = inv => encoreOf(inv)?.won === true;

export class InvasionCareer {
  constructor() {
    // engine -> { post, careers: profileId -> tally }. Caps and paid waves belong to the match, so a rejoin keeps them.
    this.matches = new WeakMap();
    // client -> { profileId, xp, mastery, stats, since, due }: earned and not yet saved.
    this.pending = new WeakMap();
    /** (client, { difficulty, team, wave }) for every wave a client survived: the boards of the RECORDS page. */
    this.onWave = null;
  }

  /** This profile's tally of the running match. A decided post phase ends the match. */
  tally(client, match) {
    const engine = client.room.engine;
    let entry = this.matches.get(engine);
    if (!entry) this.matches.set(engine, entry = { post: false, careers: new Map() });
    if (match.phase === 'post') entry.post ||= match.winner != null;
    else if (entry.post) {
      entry.post = false;
      entry.careers.clear();
    }
    let tally = entry.careers.get(client.profileId);
    if (!tally) entry.careers.set(client.profileId, tally = { unitXp: 0, waveActive: 0, cleared: false, waves: new Set(),
      scannedAt: -Infinity, standing: new Map(), built: new Set() });
    return tally;
  }

  _batch(client, now) {
    let batch = this.pending.get(client);
    // A batch of another identity is dropped: a revoked login stops earning.
    if (!batch || batch.profileId !== client.profileId) {
      batch = { profileId: client.profileId, xp: 0, mastery: {}, since: now, due: false,
        stats: Object.fromEntries(INVASION_COUNTERS.map(key => [key, 0])) };
      this.pending.set(client, batch);
    }
    return batch;
  }

  /** A `kill` event with a unit victim (`vtype`) credited to this client, turrets and calls included. */
  unitKill(client, match, event, now, botMastery) {
    const def = unitDef(event.vtype);
    if (!def) return;
    const tally = this.tally(client, match), batch = this._batch(client, now);
    let xp = invasionUnitXp(def);
    // The bosses of the encore count toward the cap like everybody else: no endless wave pays more than a new match.
    const inv = invasionOf(match);
    if (!def.boss || inv.wave > inv.waves) {
      xp = Math.min(xp, CAREER_REWARDS.invasionUnit.capPerMatch - tally.unitXp);
      tally.unitXp += xp;
    }
    batch.xp += xp;
    batch.stats.units++;
    // Units share the bot weight and the per-weapon match cap of mastery; they are never `kills`.
    if (WEAPON_IDS.includes(event.w) && (botMastery[event.w] ||= 0) < BOT_MASTERY_CAP_PER_MATCH) {
      botMastery[event.w]++;
      batch.mastery[event.w] = (batch.mastery[event.w] || 0) + 1;
    }
  }

  /**
   * Waves and structures of one tick. `seen` is the session's own slot for the last wave and phase:
   * a wave is survived when its assault turns into the next build phase or into the victory.
   */
  step(client, snapshot, seen, { active, delta }) {
    const match = snapshot.match, inv = invasionOf(match), now = snapshot.now;
    const tally = this.tally(client, match);
    if (active) tally.waveActive += delta;
    const cleared = seen.phase === 'assault' && seen.wave === inv.wave && (inv.phase === 'build'
      // An encore ends as a victory too, but the wave it ended in was not survived.
      || (inv.phase === 'victory' && !(inv.wave > inv.waves)));
    seen.wave = inv.wave;
    seen.phase = inv.phase;
    if (cleared) {
      tally.cleared = true;
      const rule = CAREER_REWARDS.invasionWave;
      if (tally.waveActive >= rule.minActiveMs && !tally.waves.has(inv.wave)) {
        tally.waves.add(inv.wave);
        const batch = this._batch(client, now);
        batch.xp += rule.xp;
        batch.stats.waves++;
        batch.stats.bestWave = Math.max(batch.stats.bestWave, inv.wave);
        const key = recordKey(inv.difficulty, encoreOf(inv)?.team);
        if (key) {
          batch.stats.best = { ...batch.stats.best, [key]: Math.max(batch.stats.best?.[key] ?? 0, inv.wave) };
          this.onWave?.(client, { difficulty: inv.difficulty, team: encoreOf(inv).team, wave: inv.wave });
        }
        batch.due = true;
      }
      tally.waveActive = 0;
    }
    // No build XP before the first cleared wave: the start supply alone would buy it, without any combat.
    if (match.phase !== 'live' || !tally.cleared || now - tally.scannedAt < STRUCTURE_SCAN_MS) return;
    tally.scannedAt = now;
    const rule = CAREER_REWARDS.invasionStructure;
    if (tally.built.size >= rule.capPerMatch) return;
    const id = String(client.id);
    for (const s of client.room.engine.mode?.policy?.structures?.list?.() ?? []) {
      if (s.by !== id || s.building || tally.built.has(s.id)) continue;
      const since = tally.standing.get(s.id);
      if (since === undefined) { tally.standing.set(s.id, now); continue; }
      if (now - since < rule.standMs) continue;
      tally.standing.delete(s.id);
      tally.built.add(s.id);
      const batch = this._batch(client, now);
      batch.xp += rule.xp;
      batch.stats.structures++;
      if (tally.built.size >= rule.capPerMatch) break;
    }
  }

  /** The operation is decided for a client that took part in it. Call after step(): the last wave counts. */
  finish(client, snapshot, won) {
    const match = snapshot.match, inv = invasionOf(match);
    const tally = this.tally(client, match), batch = this._batch(client, snapshot.now);
    batch.stats.matches++;
    if (won) {
      batch.stats.wins++;
      const share = Math.min(1, tally.waves.size / Math.max(1, inv.waves));
      batch.xp += Math.max(CAREER_REWARDS.victory.xp, Math.round(CAREER_REWARDS.invasionVictory.xp * share));
    }
  }

  /** The progress to save with this tick, or null: at once for a wave or a finished match, else in batches. */
  due(client, snapshot) {
    const batch = this.pending.get(client);
    if (!batch || !(batch.due || snapshot.match.phase === 'post' || snapshot.now - batch.since >= SAVE_EVERY_MS)) return null;
    return this.take(client);
  }

  /** Whatever is waiting for this client, as an applyProgress delta (disconnects, room changes). */
  take(client) {
    const batch = this.pending.get(client);
    if (!batch) return null;
    this.pending.delete(client);
    if (batch.profileId !== client.profileId) return null;
    return { xp: batch.xp, invasion: batch.stats,
      mastery: Object.fromEntries(Object.entries(batch.mastery).map(([weapon, botKills]) => [weapon, { kills: 0, headshots: 0, botKills }])) };
  }
}
