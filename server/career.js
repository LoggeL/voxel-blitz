import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { CAREER_REWARDS, BOT_MASTERY_CAP_PER_MATCH, careerLevel, careerView, equipCareerItem, reconcileCareerUnlocks, cosmeticLoadout,
  normalizeCosmeticLoadout, treeNode } from '../shared/career.js';
import { CareerClaims, DatabaseCareerClaims, GUEST_TOKEN, careerProfilePath, guestCookie } from './career-identity.js';
import { emptyProfile, validateProfile, normalizeCareerProgress, applyCareerProgress } from './persistence/career-profile.js';

import { WEAPON_IDS } from '../shared/combatmath.js';
import { setProfileAttachments, saveStoredAttachments, assertUnlockedAttachments } from './weapon-loadouts.js';
import { validateAttachments } from '../shared/weapon-attachments.js';
import { InvasionCareer, invasionOf, victoryBooked } from './career-invasion.js';

const COOKIE = 'vb-career';
/** Fun/FFA and chaos never enter 'post': their bot-mastery cap window is 10 minutes of match time. */
const ENDLESS_MODES = new Set(['fun', 'chaos']);
const ENDLESS_MATCH_MS = 10 * 60000;
/** `/purchase` is a legacy alias of `/equip` that a cached client bundle may still call. */
const CAREER_ROUTES = Object.freeze({ '/api/career': 'GET', '/api/career/equip': 'POST', '/api/career/purchase': 'POST', '/api/career/attachments': 'POST' });

/** Server-owned careers, with account profiles isolated from guest cookies. */
export class CareerService {
  static async create(options = {}) {
    const service = new CareerService(options);
    if (service.store) await service.claims.load();
    return service;
  }

  constructor({ directory = process.env.VB_DATA_DIR || './data', accounts = null, store = null } = {}) {
    this.directory = path.resolve(directory);
    this.accounts = accounts;
    this.store = store;
    this.claims = store ? new DatabaseCareerClaims(store) : new CareerClaims(this.directory);
    this.profiles = new Map();
    // Bounded in-memory read cache for Postgres mode (single-writer advisory lock
    // guarantees exclusivity; updated/invalidated on every write and error).
    this.profileCache = new Map();
    this.loadouts = new Map();
    this.decoratedSnapshots = new WeakMap();
    this.dirty = new Set();
    this.sessions = new WeakMap();
    // Bot-mastery caps belong to the match, not the connection: engine -> {post, since, counts: profileId -> {w: n}}.
    this.botMastery = new WeakMap();
    // Invasion matches pay their own rewards and keep their own record (career-invasion.js).
    this.invasion = new InvasionCareer();
    this.pendingRewards = new Set();
    this.rewardError = null;
    this.timer = store ? null : setInterval(() => {
      try { this.flush(); } catch (error) { console.error('[career] save failed:', error.message); }
    }, 1000);
    this.timer?.unref();
  }

  identity(req) {
    const user = this.accounts?.identity(req);
    if (user) return `account:${user.id}`;
    const guest = guestCookie(req);
    return guest && !this.claims.hasGuest(guest) ? guest : null;
  }

  /** The caller's identity; a browser without one gets its guest cookie with this response. */
  identityOrGuest(req, res) { return this.identity(req) ?? this._issueGuestCookie(req, res); }

  prepareGuest(req) {
    const guest = guestCookie(req);
    if (!guest || this.claims.hasGuest(guest)) return null;
    if (this.store) return this.readProfile(guest).then(profile => profile ? { guest, profile } : null);
    return { guest, profile: JSON.parse(JSON.stringify(this.profile(guest))) };
  }

  adoptGuest(req, user, context = this.prepareGuest(req)) {
    if (!context) return false;
    const { guest, profile } = context, account = `account:${user.id}`;
    if (this.store) return this.store.claimGuest(guest, account, profile).then(claim => {
      if (!claim) return false;
      this.claims.remember(claim);
      this._dropCachedProfile(guest);
      this._cacheProfile(account, claim.profile);
      return true;
    });
    if (!GUEST_TOKEN.test(guest || '') || !careerProfilePath(this.directory, account)
      || !profile || !['xp', 'kills', 'matches'].every(key => Number.isSafeInteger(profile[key]) && profile[key] >= 0)
      || !Array.isArray(profile.owned) || !profile.equipped) throw new Error('Invalid guest career transfer');
    // Retried logins use only the original registration snapshot, never the
    // current device's guest profile. The exclusive claim remains single-use.
    if (!this.claims.claim(guest, account, profile)) return false;
    this.profiles.delete(guest);
    this.loadouts.delete(guest);
    this.dirty.delete(guest);
    this.profile(account);
    this.dirty.add(account);
    this.flush([account]);
    return true;
  }

  _cacheProfile(id, profile) {
    if (!id || !profile) { this._dropCachedProfile(id); return; }
    if (this.store) {
      this.profileCache.delete(id);
      if (this.profileCache.size >= 2048) {
        const oldest = this.profileCache.keys().next().value;
        this.profileCache.delete(oldest);
      }
      this.profileCache.set(id, profile);
    }
    this.cacheLoadout(id, profile);
  }

  _dropCachedProfile(id) {
    if (!id) return;
    this.profileCache.delete(id);
    this.loadouts.delete(id);
  }

  profile(id, { readOnly = false } = {}) {
    if (this.store) throw new Error('PostgreSQL careers require awaited readProfile');
    const file = careerProfilePath(this.directory, id);
    if (!file || this.claims.hasGuest(id)) return null;
    if (id.startsWith('account:') && this.accounts?.registrationPending?.(id.slice(8)) && !this.claims.forAccount(id))
      throw new Error('Your guest career transfer is pending. Please try again shortly.');
    if (this.profiles.has(id)) {
      const profile = this.profiles.get(id);
      if (reconcileCareerUnlocks(profile).length) this.dirty.add(id);
      this.cacheLoadout(id, profile);
      return profile;
    }
    let profile;
    let missing = false;
    try {
      profile = validateProfile(JSON.parse(readFileSync(file, 'utf8')));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      missing = true;
      profile = validateProfile(this.claims.forAccount(id) || emptyProfile());
    }
    // Anonymous / read-only GETs must not persist empty guest files to disk;
    // profiles become durable on first reward, equip, or attachment change.
    if (readOnly && missing && !this.claims.forAccount(id)) {
      this.cacheLoadout(id, profile);
      return profile;
    }
    this.profiles.set(id, profile);
    this.dirty.add(id);
    this.cacheLoadout(id, profile);
    return profile;
  }

  readProfile(id, { readOnly = false } = {}) {
    if (!this.store) return this.profile(id, { readOnly });
    if (id.startsWith('account:') && this.accounts?.registrationPending?.(id.slice(8)) && !this.claims.forAccount(id))
      throw new Error('Your guest career transfer is pending. Please try again shortly.');
    return this.store.readProfile(id).then(profile => {
      this._cacheProfile(id, profile);
      return profile;
    }, error => { this._dropCachedProfile(id); throw error; });
  }

  cacheLoadout(id, profile) {
    if (id && profile) this.loadouts.set(id, cosmeticLoadout(profile));
    else this.loadouts.delete(id);
  }

  /** Career XP total and this match's gain for the Conquest result screen (results row `cxp`). */
  syncProgress(client, profile, gained) {
    if (!client || !profile || !Number.isFinite(profile.xp)) return;
    client.careerXp = Math.max(Number.isFinite(client.careerXp) ? client.careerXp : 0, profile.xp);
    try {
      const engine = client.room?.engine;
      const entity = engine?.entities?.get?.(client.id);
      if (entity && typeof engine.mode?.policy?.setCareerProgress === 'function') engine.mode.policy.setCareerProgress(entity, { xp: profile.xp, gained });
    } catch { /* a mode error must never break reward bookkeeping */ }
  }

  /**
   * Push a level gained in play to the live entity (Conquest re-checks kit
   * unlocks and announces new ones). Levels never decrease.
   */
  syncLevel(client, profile) {
    if (!client || !profile) return;
    const level = careerLevel(profile.xp);
    if (!(level > (client.careerLevel || 1))) return;
    client.careerLevel = level;
    try {
      const engine = client.room?.engine;
      const entity = engine?.entities?.get?.(client.id);
      if (entity && typeof engine.mode?.policy?.setCareerLevel === 'function') engine.mode.policy.setCareerLevel(entity, level, { announce: false });
      else if (entity) entity.careerLevel = level;
    } catch { /* a mode error must never break reward bookkeeping */ }
  }

  /** A revoked login or claimed guest token stops earning on a live socket. */
  refreshClientIdentity(client) {
    if (client.authRequest) {
      const current = this.identity(client.authRequest);
      client.profileId = current === client.admittedProfileId ? current : null;
    }
    return client.profileId;
  }

  /** Authentication is checked in memory; snapshots never read persistence. */
  clientLoadout(client) {
    if (!client) return normalizeCosmeticLoadout(null);
    try {
      this.refreshClientIdentity(client);
      return normalizeCosmeticLoadout(client.profileId ? this.loadouts.get(client.profileId) : null);
    } catch {
      client.profileId = null;
      return normalizeCosmeticLoadout(null);
    }
  }

  /** Invasion rewards still waiting for their batched save: the client disconnected or left that match. */
  saveInvasion(client) {
    try {
      const delta = this.invasion.take(client);
      if (delta) this.applyProgress(client.profileId, delta)?.catch?.(() => {});
    } catch (error) { console.error('[career] Invasion reward save failed:', error.message); }
  }

  /** Preserve a kill's presentation if its owner disconnects before broadcasting. */
  detachClient(client) {
    const loadout = this.clientLoadout(client);
    this.saveInvasion(client);
    for (const event of client.room?.engine?.tickEvents || []) {
      if (event.kind === 'kill' && event.killer === client.id) event.cosmetics = loadout;
    }
  }

  decorateSnapshot(snapshot, clients) {
    if (snapshot.t !== 'tick') return snapshot;
    if (this.decoratedSnapshots.has(snapshot)) return this.decoratedSnapshots.get(snapshot);
    const loadouts = new Map((snapshot.players || []).map(player => [player.id, this.clientLoadout(clients.get(player.id))]));
    const decorated = { ...snapshot,
      players: (snapshot.players || []).map(player => ({ ...player, cosmetics: loadouts.get(player.id) })),
      events: (snapshot.events || []).map(event => event.kind !== 'kill' ? event : ({ ...event,
        cosmetics: normalizeCosmeticLoadout(loadouts.get(event.killer) || event.cosmetics || this.clientLoadout(clients.get(event.killer))) })),
    };
    this.decoratedSnapshots.set(snapshot, decorated);
    return decorated;
  }

  flush(ids = this.dirty) {
    if (this.store) return Promise.all([...this.pendingRewards]).then(() => {
      if (this.rewardError) throw this.rewardError;
      return this.store.pending;
    });
    if (!this.dirty.size) return;
    mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    for (const id of ids) {
      const file = careerProfilePath(this.directory, id);
      if (!file || this.claims.hasGuest(id)) { this.dirty.delete(id); continue; }
      mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(file + '.tmp', JSON.stringify(this.profiles.get(id)), { mode: 0o600 });
      renameSync(file + '.tmp', file);
      this.dirty.delete(id);
    }
  }

  dispose() { clearInterval(this.timer); return this.flush(); }

  applyProgress(id, delta) {
    const changes = normalizeCareerProgress(delta);
    if (this.store) {
      const saving = this.store.applyProgress(id, changes).then(profile => {
        this._cacheProfile(id, profile);
        return profile;
      }, error => { this._dropCachedProfile(id); throw error; });
      this.pendingRewards.add(saving);
      saving.then(() => this.pendingRewards.delete(saving), error => {
        this.pendingRewards.delete(saving);
        this.rewardError = error;
      });
      return saving;
    }
    const profile = this.profile(id);
    if (!profile) return;
    applyCareerProgress(profile, changes);
    this.dirty.add(id);
    this.cacheLoadout(id, profile);
    return profile;
  }

  /** Called only with authoritative snapshots, once per connection and tick. */
  observe(client, snapshot) {
    if (!client.room) { this.saveInvasion(client); return; }
    if (!client.profileId || snapshot.t !== 'tick') return;
    const match = snapshot.match;
    if (!match || match.mode === 'training') return;
    const self = snapshot.players?.find(p => p.id === client.id);
    if (!self) return;
    let state = this.sessions.get(client);
    if (!state || state.engine !== client.room.engine) {
      if (state) this.saveInvasion(client);
      state = { engine: client.room.engine, now: -1, active: 0, participated: 0, post: false, objectiveAt: -Infinity, objectiveXp: 0, matchXp: 0, matchSeq: 0, pushedXp: 0, wave: {} };
      this.sessions.set(client, state);
    }
    if (snapshot.now <= state.now) return;
    const delta = state.now < 0 ? 0 : Math.min(1000, snapshot.now - state.now);
    state.now = snapshot.now;
    const invasion = invasionOf(match);
    const botMastery = this.botMasteryCounts(client, match, snapshot.now);
    const reward = { xp: 0, kills: 0, matches: 0, pvpKills: 0, wins: 0, mastery: {} };
    const addReward = delta => { reward.xp += delta.xp; };
    // TTT has no teams: the secret role is the side for friendly fire and victory.
    const roles = match.mode === 'ttt' ? client.room.engine.mode?.policy?.roles : null;
    const sideOf = (id, team) => roles ? roles.get(String(id)) ?? null : team;
    const side = sideOf(client.id, self.team);
    for (const event of snapshot.events || []) {
      if (event.kind === 'kill' && event.killer === client.id && event.victim !== client.id) {
        if (invasion && event.vtype) { this.invasion.unitKill(client, match, event, snapshot.now, botMastery); continue; }
        const victim = client.room.engine.entities.get(event.victim) || client.room.engine.combatants?.get(event.victim);
        if (!victim || (side && sideOf(event.victim, victim.team) === side)) continue;
        // Titanfall minions (grunts, spectres) are tracked apart from kills (docs/titanfall.md §10).
        if (victim.tfNpc) continue;
        addReward(victim.bot ? CAREER_REWARDS.botKill : CAREER_REWARDS.kill);
        reward.kills++;
        if (victim.bot) {
          // Bots and Bastion NPCs advance mastery at a quarter weight, capped per
          // weapon per match so a bot lobby cannot be farmed. `kills` stays human-only.
          if (WEAPON_IDS.includes(event.w) && (botMastery[event.w] ||= 0) < BOT_MASTERY_CAP_PER_MATCH) {
            botMastery[event.w]++;
            const mastery = reward.mastery[event.w] ||= { kills: 0, headshots: 0 };
            mastery.botKills = (mastery.botKills || 0) + 1;
          }
        } else {
          reward.pvpKills++;
          // The accepted kill weapon matters in Gun Game: self.weapon already
          // points at the next weapon after a successful stage transition.
          if (WEAPON_IDS.includes(event.w)) {
            const mastery = reward.mastery[event.w] ||= { kills: 0, headshots: 0 };
            mastery.kills++;
            if (event.hs === true) mastery.headshots++;
          }
        }
      }
      if (['bomb_plant', 'bomb_defuse'].includes(event.kind) && event.id === client.id)
        addReward(CAREER_REWARDS.objective);
      // Conquest teamplay earns career XP so Medics and Engineers level like fraggers.
      if (match.mode === 'conquest' && event.kind === 'score' && event.id === client.id) {
        const objective = CAREER_REWARDS.conquestObjective;
        if (objective.major.includes(event.reason)) addReward({ xp: objective.majorXp });
        else if (objective.bonus.includes(event.reason)) addReward({ xp: objective.bonusXp });
        else if (objective.minor.includes(event.reason)) {
          if (snapshot.now - state.objectiveAt >= 60000) { state.objectiveAt = snapshot.now; state.objectiveXp = 0; }
          const xp = Math.min(objective.minorXp, objective.minorCapPerMinute - state.objectiveXp);
          if (xp > 0) { state.objectiveXp += xp; addReward({ xp }); }
        } else if (event.reason === 'ribbon' && !invasion) addReward(CAREER_REWARDS.conquestRibbon);
      }
      // Conquest medals are decided at match end from the match's ribbons.
      if (match.mode === 'conquest' && !invasion && event.kind === 'medal' && event.id === client.id) addReward(CAREER_REWARDS.conquestMedal);
    }
    const player = client.room.engine.entities.get(client.id);
    const input = player?.input;
    const active = match.phase === 'live' && self.state === 'alive' && input &&
      (input.keys?.f || input.keys?.b || input.keys?.l || input.keys?.r ||
        input.wantFire || input.keys?.interact || input.reload);
    if (active) {
      state.active += delta;
      state.participated += delta;
      if (state.active >= 60000) {
        state.active -= 60000;
        addReward(CAREER_REWARDS.activeMinute);
      }
    }
    if (invasion) this.invasion.step(client, snapshot, state.wave, { active, delta });
    // An Invasion that goes on after its last wave is won already: it is paid now, and not again at its end.
    const booked = victoryBooked(invasion);
    if ((booked || (match.phase === 'post' && match.winner != null)) && !state.post) {
      if (state.participated >= 10000) {
        addReward(CAREER_REWARDS.match);
        const won = booked || match.winner === self.id || !!(side && match.winner === side);
        // An Invasion is an operation against the Choir: it counts in the Invasion record, not as a match or a win.
        if (invasion) this.invasion.finish(client, snapshot, won);
        else {
          reward.matches++;
          if (won) {
            addReward(CAREER_REWARDS.victory);
            reward.wins++;
          }
        }
      }
      state.post = true;
      state.participated = 0;
    } else if (match.phase !== 'post' && !booked) {
      // A rematch on the same engine starts a new match tally for the result screen.
      if (state.post) { state.matchXp = 0; state.matchSeq++; state.pushedXp = 0; }
      state.post = false;
    }
    const batch = invasion ? this.invasion.due(client, snapshot) : null;
    if (batch) {
      reward.xp += batch.xp;
      reward.invasion = batch.invasion;
      for (const [weapon, row] of Object.entries(batch.mastery)) {
        const mastery = reward.mastery[weapon] ||= { kills: 0, headshots: 0 };
        mastery.botKills = (mastery.botKills || 0) + row.botKills;
      }
    }
    state.matchXp += reward.xp;
    // The 20 Hz observation path is synchronous and makes no database calls
    // until an authoritative event actually earns a nonzero reward.
    if (reward.invasion || ['xp', 'kills', 'matches', 'pvpKills', 'wins'].some(key => reward[key] > 0)) {
      const saved = this.applyProgress(client.profileId, reward);
      const gained = state.matchXp, seq = state.matchSeq;
      const sync = profile => {
        this.syncLevel(client, profile);
        // A PostgreSQL save can resolve after a newer one, after the rematch reset
        // the tally or after a room change: such a late save updates the total,
        // never the match gain.
        const fresh = state.matchSeq === seq && gained >= state.pushedXp && client.room?.engine === state.engine;
        if (fresh) state.pushedXp = gained;
        this.syncProgress(client, profile, fresh ? gained : undefined);
      };
      if (saved && typeof saved.then === 'function') saved.then(sync, () => {});
      else sync(saved);
      return saved;
    }
  }

  /** This profile's bot-mastery counts for the current match on this engine. A rejoin
   * keeps them; they reset when a post phase ends, or every ENDLESS_MATCH_MS in endless modes. */
  botMasteryCounts(client, match, now) {
    const engine = client.room.engine;
    let entry = this.botMastery.get(engine);
    if (!entry) this.botMastery.set(engine, entry = { post: false, since: now, counts: new Map() });
    // Like the match reward, only a decided post phase ends a match (S&D round breaks do not).
    if (match.phase === 'post') entry.post ||= match.winner != null;
    else if (entry.post || (ENDLESS_MODES.has(match.mode) && now - entry.since >= ENDLESS_MATCH_MS)) {
      entry.post = false;
      entry.since = now;
      entry.counts.clear();
    }
    let counts = entry.counts.get(client.profileId);
    if (!counts) entry.counts.set(client.profileId, counts = {});
    return counts;
  }

  /** Equip only. Unlocks are granted by progression, never bought. */
  equip(id, itemId, authorized = () => true, selection = {}) {
    if (this.store) return this.store.equip(id, itemId, authorized, selection).then(view => {
      this.profileCache.delete(id);
      this.cacheLoadout(id, view);
      return view;
    }, error => { this.profileCache.delete(id); throw error; });
    if (!authorized()) throw new Error('Your session changed. Reopen your career before equipping.');
    const profile = this.profile(id);
    const item = itemId === 'standard' ? { id: 'standard', kind: selection.slot, weapon: selection.weapon } : treeNode(itemId);
    if (!profile || !item) throw new Error('Unknown item');
    const previous = validateProfile(profile);
    const wasDirty = this.dirty.has(id);
    // equipCareerItem rejects anything the tree has not unlocked for this profile.
    equipCareerItem(profile, item);
    this.dirty.add(id);
    try { this.flush([id]); }
    catch (error) {
      // A failed equip must leave the saved loadout unchanged, while preserving
      // play rewards that were already waiting to be saved.
      Object.assign(profile, previous);
      if (wasDirty) this.dirty.add(id);
      else this.dirty.delete(id);
      throw error;
    }
    this.cacheLoadout(id, profile);
    return careerView(profile);
  }

  async saveAttachments(id, weapon, selection, authorized = () => true) {
    validateAttachments(weapon, selection);
    if (this.store) {
      try {
        const profile = await saveStoredAttachments(this.store, id, weapon, selection, authorized);
        this._cacheProfile(id, profile);
        return careerView(profile);
      } catch (error) {
        this.profileCache.delete(id);
        throw error;
      }
    }
    if (!authorized()) throw new Error('Your session changed. Reopen the armory.');
    const profile = this.profile(id);
    if (!profile) throw new Error('Career unavailable.');
    assertUnlockedAttachments(profile, weapon, selection);
    const previous = profile.equipped, wasDirty = this.dirty.has(id);
    setProfileAttachments(profile, weapon, selection);
    this.dirty.add(id);
    try { this.flush([id]); }
    catch (error) {
      profile.equipped = previous;
      if (!wasDirty) this.dirty.delete(id);
      throw error;
    }
    return careerView(profile);
  }

  _issueGuestCookie(req, res) {
    const id = randomBytes(32).toString('hex');
    const secure = req.socket?.encrypted || req.headers?.['x-forwarded-proto'] === 'https';
    const cookie = `${COOKIE}=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000${secure ? '; Secure' : ''}`;
    const existing = res.getHeader?.('Set-Cookie');
    res.setHeader?.('Set-Cookie', existing ? [...(Array.isArray(existing) ? existing : [existing]), cookie] : cookie);
    return id;
  }

  /**
   * Read-only career view for GET /api/career and GET /api/bootstrap.
   * For anonymous visitors without a career cookie, issues the HttpOnly guest
   * cookie and returns the default empty view immediately without inserting
   * an empty row into PostgreSQL or writing a file to disk.
   */
  async readCareerView(req, res, { useCache = false } = {}) {
    let id = this.identity(req);
    if (this.store) this.store.assertAvailable?.();
    if (!id) {
      this._issueGuestCookie(req, res);
      return careerView(emptyProfile());
    }
    if (id.startsWith('account:') && this.accounts?.registrationPending?.(id.slice(8)) && !this.claims.forAccount(id)) {
      throw new Error('Your guest career transfer is pending. Please try again shortly.');
    }
    if (useCache && this.store && this.profileCache.has(id)) {
      return careerView(this.profileCache.get(id));
    }
    const profile = await this.readProfile(id, { readOnly: true });
    if (!profile) {
      this._issueGuestCookie(req, res);
      return careerView(emptyProfile());
    }
    return careerView(profile);
  }

  async handleHttp(req, res) {
    const route = (req.url || '').split('?')[0];
    if (!Object.hasOwn(CAREER_ROUTES, route)) return false;
    const reply = (status, payload) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(payload));
      return true;
    };
    if (req.method !== CAREER_ROUTES[route]) return reply(405, { error: 'Method not allowed' });
    const isRead = req.method === 'GET';
    // A custom header plus same-origin requests prevents ambient-cookie purchases.
    if (!isRead && (req.headers['x-vb-career'] !== '1' || req.headers['sec-fetch-site'] === 'cross-site'))
      return reply(403, { error: 'Open your career from the game' });
    if (isRead) {
      try { return reply(200, await this.readCareerView(req, res, { useCache: false })); }
      catch { return reply(503, { error: 'Your career is temporarily unavailable. Please try again shortly.' }); }
    }
    let id;
    try {
      id = this.identity(req);
      if (!id) return reply(401, { error: 'Open your career first' });
      await this.readProfile(id);
    } catch { return reply(503, { error: 'Your career is temporarily unavailable. Please try again shortly.' }); }
    let body = '';
    try {
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 2048) return reply(413, { error: 'Request too large' });
      }
      const data = JSON.parse(body);
      if (route === '/api/career/attachments') {
        if (this.identity(req) !== id) return reply(401, { error: 'Your session changed. Reopen the armory.' });
        return reply(200, await this.saveAttachments(id, data?.weapon, data?.attachments, () => this.identity(req) === id));
      }
      if (!data || typeof data.item !== 'string') return reply(400, { error: 'Choose an item' });
      if (this.identity(req) !== id) return reply(401, { error: 'Your session changed. Reopen your career before equipping.' });
      // `equipOnly` is accepted and ignored: an older cached bundle still sends it.
      return reply(200, await this.equip(id, data.item, () => this.identity(req) === id, { slot: data.slot, weapon: data.weapon }));
    } catch (error) { return reply(400, { error: error.message }); }
  }
}
