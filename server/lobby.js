import { karmaBanRemaining } from './modes/ttt-karma.js';
import { DEFAULT_TRAITOR_PERCENT, TTT_TRAITOR_PERCENTS } from '../shared/ttt.js';
import { DEFAULT_BOT_DIFFICULTY, isBotDifficulty } from '../shared/bot-difficulty.js';
import { randomInt, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

import { promisify } from 'node:util';

import { GameEngine } from './game.js';
import { attachBots } from './bots.js';
import {
  LOBBY_CODE_ALPHABET,
  LOBBY_CODE_LENGTH,
  TICK_MS,
  normalizeLobbyCode,
  sanitizeChatText,
  validLobbyPassword,
  validBotCount,
} from './protocol/admission.js';
import { makeLobbyState, makeWelcome } from './protocol/welcome.js';
import { CONQUEST_CONTRACT_VERSION, CONQUEST_VARIANTS, DEFAULT_CONQUEST_VARIANT } from '../shared/conquest-contract.js';
import { DEFAULT_INVASION_DIFFICULTY, INVASION_MAP_ID, INVASION_VARIANT, isInvasionDifficulty } from '../shared/invasion/rules.js';
import { hasInvasionLayout } from './modes/conquest/invasion/layout.js';
import { TITANFALL_CONTRACT_VERSION } from '../shared/titan-contract.js';
import {
  DUEL_KILL_LIMITS,
  DEFAULT_DUEL_KILL_LIMIT,
  mapForMode,
  DEFAULT_MODE_ID,
  isMapId,
  isModeId,
  isModeMapCompatible,
  isTeamId,
} from '../shared/modes.js';
import { createMapState, getMapMeta } from '../shared/worlddata.js';
import { MAX_BOTS, MAX_TEAM_PLAYERS, lobbyCapacity, hasLobbyTeams, modeAllowsBots } from '../shared/lobby-limits.js';
import { DEFAULT_QUICK_PLAY, QUICK_PLAY, QUICK_PLAY_IDS } from '../shared/quick-play.js';
import { MAP_VOTE, mapBallot } from '../shared/map-vote.js';

const scryptAsync = promisify(scrypt);
const capacity = (room) => lobbyCapacity(room.gameMode, room.map);
const invasionAllowed = (map) => hasInvasionLayout(getMapMeta(map)) || process.env.INVASION_DEBUG === '1';
const MAX_ROOMS = 16;
const QUICK_MIN_BOTS = 5;

const CLOSE_MALFORMED = 4002;
const CLOSE_UNKNOWN = 4004;
const CLOSE_FULL = 4005;
const CLOSE_STALE_CLIENT = 4010;
const STALE_CONQUEST_MESSAGE = 'Voxel Blitz was updated. Reload the page to play Conquest.';
const STALE_CONQUEST_GUEST_MESSAGE = 'The host wants to play Conquest, but Voxel Blitz was updated. Reload the page and rejoin.';
const STALE_TITANFALL_MESSAGE = 'Voxel Blitz was updated. Reload the page to play Titanfall.';
const STALE_TITANFALL_GUEST_MESSAGE = 'The host wants to play Titanfall, but Voxel Blitz was updated. Reload the page and rejoin.';

// Lobby passwords share libuv's small thread pool with account hashing and
// static compression, so only a few derivations run or wait at once.
const PASSWORD_JOB_LIMIT = 2;
const PASSWORD_QUEUE_LIMIT = 16;
const passwordJobs = { active: 0, queue: [] };
// Each requester tolerates a few typos per room, then its guesses are refused
// for the rest of the window; expired entries are pruned once the map grows.
export const PASSWORD_FAILURE_LIMIT = 8;
const PASSWORD_FAILURE_WINDOW_MS = 60_000;
const PASSWORD_FAILURE_ENTRIES = 256;
// Room chat: a burst of three lines, then one line per second per member.
const CHAT_BURST = 3;
const CHAT_REFILL_MS = 1000;
// Ping-only roster refreshes are coalesced; real lobby changes broadcast at once.
const PING_BROADCAST_MS = 2000;

class LobbyBusyError extends Error {}

async function derivePassword(password, salt) {
  if (passwordJobs.active < PASSWORD_JOB_LIMIT) passwordJobs.active++;
  else if (passwordJobs.queue.length < PASSWORD_QUEUE_LIMIT) await new Promise(resolve => passwordJobs.queue.push(resolve));
  else throw new LobbyBusyError('lobby password queue full');
  try {
    return await scryptAsync(password, salt, 32);
  } finally {
    // A queued job inherits the finished job's slot.
    const next = passwordJobs.queue.shift();
    if (next) next();
    else passwordJobs.active--;
  }
}

/** Distinct template fingerprints a connection may claim to hold (admission plus sent this session). */
const MAX_CACHED_MAPS = 16;

/**
 * The binary map frame for one client. A client that announced a map cache
 * (admission `mapCache`, even empty) gets a V3 frame: only a reference when it
 * already holds this map's template, else the template; both carry every
 * changed cell. Other clients get the legacy serialization. A template sent on
 * this connection counts as held from then on (the client keeps it in memory).
 */
function mapFrameFor(meta, world) {
  const cache = meta?.mapCache;
  const fingerprint = Array.isArray(cache) ? world.templateFingerprint : null;
  if (!fingerprint || typeof world.mapFrame !== 'function') return world.serializeWorld();
  const cached = cache.includes(fingerprint);
  const frame = world.mapFrame({ cached });
  if (!cached && cache.length < MAX_CACHED_MAPS) cache.push(fingerprint);
  return frame;
}

function memberId(meta) {
  if (!meta || (typeof meta.id !== 'string' && !Number.isFinite(meta.id))) return null;
  const id = String(meta.id);
  return id.length > 0 ? id : null;
}

/** Fixed-length base-N lobby code for an integer in [0, codeSpace). */
function encodeCode(value) {
  let code = '';
  for (let i = 0; i < LOBBY_CODE_LENGTH; i++) {
    code = LOBBY_CODE_ALPHABET[value % LOBBY_CODE_ALPHABET.length] + code;
    value = Math.floor(value / LOBBY_CODE_ALPHABET.length);
  }
  return code;
}

/**
 * Stamp the server-held career level on a human's entity (Conquest kit
 * unlocks; guests without a profile are level 1). Conquest also announces
 * the unlocked kits to that player (`kit_unlocks`).
 */
export function stampCareerLevel(engine, id, meta) {
  const entity = engine?.entities?.get?.(id);
  if (!entity) return;
  const level = Number.isFinite(meta?.careerLevel) && meta.careerLevel >= 1 ? Math.trunc(meta.careerLevel) : 1;
  const policy = engine.mode?.policy;
  if (typeof policy?.setCareerLevel === 'function') policy.setCareerLevel(entity, level);
  else entity.careerLevel = Math.max(level, Number.isFinite(entity.careerLevel) ? entity.careerLevel : 1);
  // Conquest result screen: the career XP behind the level bar (guests have none).
  if (Number.isFinite(meta?.careerXp)) policy?.setCareerProgress?.(entity, { xp: meta.careerXp });
}

/**
 * A socket whose page code predates the current Conquest wire contract (kit
 * table, role abilities). Such a tab would decode new kits as null and offer
 * actions the server refuses, so it is kept out of Conquest rooms. Only
 * transport-admitted sockets carry `clientContract` (server/index.js; 0 when
 * the admission frame had none); in-process callers without it are trusted.
 */
export function staleConquestClient(meta) {
  return !!meta && Object.prototype.hasOwnProperty.call(meta, 'clientContract')
    && meta.clientContract !== CONQUEST_CONTRACT_VERSION;
}

/**
 * The Titanfall equivalent: transport-admitted sockets carry `clientTitanfall`
 * (server/index.js; 0 when the admission frame had no `titanfall`). A tab
 * older than TITANFALL_CONTRACT_VERSION is kept out of Titanfall rooms.
 */
export function staleTitanfallClient(meta) {
  return !!meta && Object.prototype.hasOwnProperty.call(meta, 'clientTitanfall')
    && !(meta.clientTitanfall >= TITANFALL_CONTRACT_VERSION);
}

/** Owns authoritative rooms and keeps every transport fan-out room-scoped. */
export class LobbyManager {
  /** `prepareMap(id)`: a promise to wait for before a room is built on that map, or null. */
  constructor({ sendJson, sendFrame, closeClient, tickMs = TICK_MS, prepareMap = () => null } = {}) {
    if (typeof sendJson !== 'function' ||
        typeof sendFrame !== 'function' ||
        typeof closeClient !== 'function') {
      throw new TypeError('LobbyManager requires sendJson, sendFrame and closeClient callbacks');
    }

    this.sendJson = sendJson;
    this.sendFrame = sendFrame;
    this.closeClient = closeClient;
    this.prepareMap = prepareMap;
    this.tickMs = Number.isFinite(tickMs) && tickMs > 0 ? tickMs : TICK_MS;
    this.rooms = new Map();
    this.stopped = false;

    const space = LOBBY_CODE_ALPHABET.length ** LOBBY_CODE_LENGTH;
    this.codeSpace = space;
    this.codeCursor = 0;
    this.quickMapCursor = Object.fromEntries(QUICK_PLAY_IDS.map(id => [id, 0]));
  }

  quickPlay(meta, name, bots, quick = DEFAULT_QUICK_PLAY) {
    const count = bots === undefined ? 0 : bots;
    const choice = Object.hasOwn(QUICK_PLAY, quick) ? QUICK_PLAY[quick] : null;
    if (!choice || !this._validAdmission(meta, name) || !validBotCount(count)) {
      return this._reject(meta, 'Malformed quick-play request', CLOSE_MALFORMED, 'bad join');
    }
    if (this.stopped) return this._reject(meta, 'Server is shutting down', 1013, 'server shutdown');

    // The fullest room with a free place: people meet instead of spreading over bot rooms.
    let room = null;
    for (const candidate of this.rooms.values()) {
      if (!candidate.destroyed && candidate.quick === quick && candidate.phase === 'live' && !candidate.moving
        && candidate.members.size < capacity(candidate)
        && (!room || candidate.members.size > room.members.size)) room = candidate;
    }

    let created = false;
    try {
      if (!room) {
        if (this.rooms.size >= MAX_ROOMS) {
          return this._reject(meta, 'Server room capacity reached', CLOSE_FULL, 'rooms full');
        }
        const cursor = this.quickMapCursor[quick];
        room = this._createRoom(quick, Math.max(choice.population - 1, count), choice.gameMode, choice.maps[cursor]);
        this.quickMapCursor[quick] = (cursor + 1) % choice.maps.length;
        created = true;
      }
      const admitted = this._admit(room, meta, name, created);
      if (!admitted && created) this._destroyRoom(room); // refused: nobody is in it
      return admitted;
    } catch {
      if (created && room) this._destroyRoom(room);
      return this._reject(meta, 'Unable to join quick play', 1011, 'room admission failed');
    }
  }

  async create(meta, name, bots, gameMode = DEFAULT_MODE_ID, map = mapForMode(gameMode), password = '', directStart = false) {
    if (!this._validAdmission(meta, name) || !validLobbyPassword(password) ||
        !validBotCount(bots) ||
        !this._validModeMap(gameMode, map) ||
        (directStart && (gameMode !== 'training' || map !== 'killhouse' || bots !== 0 || password))) {
      return this._reject(meta, 'Malformed lobby creation request', CLOSE_MALFORMED, 'bad create');
    }
    if (this.stopped) return this._reject(meta, 'Server is shutting down', 1013, 'server shutdown');
    if (this.rooms.size >= MAX_ROOMS) {
      return this._reject(meta, 'Server room capacity reached', CLOSE_FULL, 'rooms full');
    }

    let room = null;
    try {
      const passwordSalt = password ? randomBytes(16) : null;
      const passwordHash = password ? await derivePassword(password, passwordSalt) : null;
      // Password work runs off the simulation thread. Recheck admission after it.
      if (!this._validAdmission(meta, name) || this.stopped) return false;
      if (this.rooms.size >= MAX_ROOMS) {
        return this._reject(meta, 'Server room capacity reached', CLOSE_FULL, 'rooms full');
      }
      room = this._createRoom(false, bots, gameMode, map);
      room.passwordSalt = passwordSalt;
      room.passwordHash = passwordHash;
      return this._admit(room, meta, name, directStart);
    } catch (error) {
      if (room) this._destroyRoom(room);
      if (error instanceof LobbyBusyError) return this._reject(meta, 'Server busy. Try again shortly.', 1013, 'server busy');
      return this._reject(meta, 'Unable to create lobby', 1011, 'room creation failed');
    }
  }

  async join(meta, name, rawCode, password = '') {
    if (!this._validAdmission(meta, name) || !validLobbyPassword(password)) {
      return this._reject(meta, 'Malformed lobby join request', CLOSE_MALFORMED, 'bad join');
    }
    if (this.stopped) return this._reject(meta, 'Server is shutting down', 1013, 'server shutdown');

    const code = normalizeLobbyCode(rawCode);
    if (!code) return this._reject(meta, 'Malformed lobby code', CLOSE_MALFORMED, 'bad lobby code');

    const room = this.rooms.get(code);
    if (!room || room.destroyed || room.quick) {
      return this._reject(meta, `Unknown lobby ${code}`, CLOSE_UNKNOWN, 'unknown lobby');
    }
    if (room.passwordHash) {
      // Wrong guesses are counted per requester so a stranger cannot lock friends out.
      const guesser = meta.remoteAddress || meta.id;
      const now = performance.now();
      const attempts = room.passwordFailures ??= new Map();
      if (attempts.get(guesser)?.until <= now) attempts.delete(guesser);
      if (attempts.get(guesser)?.count >= PASSWORD_FAILURE_LIMIT) {
        return this._reject(meta, 'Too many incorrect lobby passwords. Try again in a minute.', 4003, 'password attempts');
      }
      let accepted = false;
      try {
        accepted = !!password && timingSafeEqual(await derivePassword(password, room.passwordSalt), room.passwordHash);
      } catch (error) {
        if (error instanceof LobbyBusyError) return this._reject(meta, 'Server busy. Try again shortly.', 1013, 'server busy');
        return this._reject(meta, 'Unable to join lobby', 1011, 'password check failed');
      }
      if (!accepted) {
        if (attempts.size >= PASSWORD_FAILURE_ENTRIES) {
          for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
        }
        let failures = attempts.get(guesser);
        if (!failures) attempts.set(guesser, failures = { count: 0, until: now + PASSWORD_FAILURE_WINDOW_MS });
        failures.count++;
        return this._reject(meta, 'Incorrect lobby password', 4003, 'incorrect password');
      }
    }
    if (!this._validAdmission(meta, name) || this.stopped) return false;
    if (room.members.size >= capacity(room)) {
      return this._reject(meta, `Lobby ${code} is full`, CLOSE_FULL, 'lobby full');
    }

    try {
      return this._admit(room, meta, name, false);
    } catch {
      return this._reject(meta, 'Unable to join lobby', 1011, 'room admission failed');
    }
  }

  /** Humans playing per Quick Play mode, for the menu. */
  quickPlayers() {
    const players = {};
    for (const room of this.rooms.values()) {
      if (room.quick && !room.destroyed) players[room.quick] = (players[room.quick] ?? 0) + room.members.size;
    }
    return players;
  }

  list() {
    if (this.stopped) return [];
    return [...this.rooms.values()]
      .filter((room) => !room.destroyed && !room.quick && room.gameMode !== 'training' && room.members.size > 0)
      .map((room) => ({
        code: room.code,
        host: room.members.get(room.host)?.name || 'PLAYER',
        gameMode: room.gameMode,
        ...(room.gameMode === 'conquest' ? { conquestVariant: room.conquestVariant } : {}),
        map: room.map,
        phase: room.phase,
        players: room.members.size,
        capacity: capacity(room),
        passwordRequired: !!room.passwordHash,
      }));
  }

  ready(meta, value) {
    const found = this._memberFor(meta);
    if (!found) return this._error(meta, 'Not in a lobby');
    if (typeof value !== 'boolean') return this._error(meta, 'Ready value must be a boolean');

    const { room, member } = found;
    if (room.phase !== 'waiting') return this._error(meta, 'Lobby has already started');
    if (member.ready === value) return true;
    const now = performance.now();
    if (now < (meta.readyChangeAllowedAt ?? 0)) {
      const seconds = Math.ceil((meta.readyChangeAllowedAt - now) / 1000);
      return this._error(meta, `Please wait ${seconds} second${seconds === 1 ? '' : 's'} before changing ready status`);
    }
    meta.readyChangeAllowedAt = now + 2000;
    member.ready = value;
    this._broadcastLobbyState(room);
    return true;
  }

  setTeam(meta, id, team) {
    const found = this._memberFor(meta);
    if (!found) return this._error(meta, 'Not in a lobby');
    const { room, member } = found;
    if (room.phase !== 'waiting') return this._error(meta, 'Lobby has already started');
    if (!hasLobbyTeams(room.gameMode)) return this._error(meta, 'This mode has no team selection');
    if (typeof id !== 'string' || (!room.members.has(id) && !room.botTeams.has(id)) || !isTeamId(team)) {
      return this._error(meta, 'Invalid team selection');
    }
    if (room.gameMode === 'conquest' && room.conquestVariant === INVASION_VARIANT && team !== 'alpha') {
      return this._error(meta, 'Invasion is co-op: everyone defends');
    }
    if (room.host !== member.id) {
      return this._error(meta, 'Only the host can assign teams');
    }
    const isBot = room.botTeams.has(id);
    if ((isBot ? room.botTeams.get(id) : room.engine.mode.teamFor(id)) === team) return true;
    if (this._teamCounts(room)[team] >= MAX_TEAM_PLAYERS) {
      return this._error(meta, `Each team allows up to ${MAX_TEAM_PLAYERS} players`);
    }
    if (isBot) room.botTeams.set(id, team);
    else if (!room.engine.mode.setLobbyTeam(id, team)) return this._error(meta, 'Unable to change team');
    for (const human of room.members.values()) human.ready = false;
    this._broadcastLobbyState(room);
    return true;
  }

  setBotDifficulty(meta, id, difficulty) {
    const found = this._memberFor(meta);
    if (!found) return this._error(meta, 'Not in a lobby');
    const { room, member } = found;
    if (room.phase !== 'waiting') return this._error(meta, 'Lobby has already started');
    if (room.host !== member.id) return this._error(meta, 'Only the host can set bot difficulty');
    if (!room.botDifficulties.has(id) || !isBotDifficulty(difficulty))
      return this._error(meta, 'Invalid bot difficulty');
    if (room.botDifficulties.get(id) === difficulty) return true;
    room.botDifficulties.set(id, difficulty);
    for (const human of room.members.values()) human.ready = false;
    this._broadcastLobbyState(room);
    return true;
  }

  start(meta) {
    const found = this._memberFor(meta);
    if (!found) return this._error(meta, 'Not in a lobby');

    const { room, member } = found;
    if (room.phase !== 'waiting') return this._error(meta, 'Lobby has already started');
    if (room.host !== member.id) return this._error(meta, 'Only the host can start the lobby');
    if (room.gameMode === 'duel' && room.members.size !== 2) return this._error(meta, '1v1 needs two players');
    for (const human of room.members.values()) {
      if (!human.ready) return this._error(meta, 'Every player must be ready before starting');
    }

    try {
      this._startRoom(room);
    } catch {
      return this._error(meta, 'Unable to start lobby');
    }
    this._broadcastLobbyState(room);
    return true;
  }

  configure(meta, { gameMode, map, bots, duelKillLimit, traitorPercent, conquestVariant, invasionDifficulty } = {}) {
    const found = this._memberFor(meta);
    if (!found) return this._error(meta, 'Not in a lobby');
    const { room, member } = found;
    if (room.phase !== 'waiting') return this._error(meta, 'Lobby has already started');
    if (room.host !== member.id) return this._error(meta, 'Only the host can configure the lobby');
    if (!this._validModeMap(gameMode, map) || !validBotCount(bots)) {
      return this._error(meta, 'Invalid lobby settings');
    }
    if (gameMode === 'duel' && room.members.size > 2) return this._error(meta, '1v1 allows only two players');
    if (gameMode === 'bastion' && room.members.size > 4) return this._error(meta, 'Bastion allows up to four players');
    if (gameMode === 'conquest' && room.gameMode !== 'conquest') {
      const stale = [...room.members.values()].filter(human => staleConquestClient(human.meta));
      if (stale.length) {
        // Tell the old tabs themselves too: only they can fix it, by reloading.
        for (const human of stale) this._error(human.meta, STALE_CONQUEST_GUEST_MESSAGE);
        return this._error(meta, `Conquest needs a page reload first (game updated): ${stale.map(human => human.name).join(', ')}`);
      }
    }
    if (gameMode === 'titanfall' && room.gameMode !== 'titanfall') {
      const stale = [...room.members.values()].filter(human => staleTitanfallClient(human.meta));
      if (stale.length) {
        for (const human of stale) this._error(human.meta, STALE_TITANFALL_GUEST_MESSAGE);
        return this._error(meta, `Titanfall needs a page reload first (game updated): ${stale.map(human => human.name).join(', ')}`);
      }
    }
    traitorPercent ??= room.traitorPercent;
    if (!TTT_TRAITOR_PERCENTS.includes(traitorPercent)) return this._error(meta, 'Invalid traitor percentage');
    duelKillLimit ??= room.duelKillLimit;
    if (!DUEL_KILL_LIMITS.includes(duelKillLimit)) return this._error(meta, 'Invalid 1v1 kill target');
    invasionDifficulty ??= room.invasionDifficulty ?? DEFAULT_INVASION_DIFFICULTY;
    if (!isInvasionDifficulty(invasionDifficulty)) return this._error(meta, 'Invalid Invasion difficulty');
    // Conquest rule variant (Conquest, Breakthrough or Invasion): the policy is built with the engine.
    // Rooms made by _createRoom always carry one; fall back to the default for any other room shape.
    // Longwatch opens as Invasion; Invasion leaves with its map.
    if (conquestVariant == null) {
      conquestVariant = gameMode === 'conquest' && map !== room.map && map === INVASION_MAP_ID ? INVASION_VARIANT
        : room.conquestVariant ?? DEFAULT_CONQUEST_VARIANT;
      if (conquestVariant === INVASION_VARIANT && !invasionAllowed(map)) conquestVariant = DEFAULT_CONQUEST_VARIANT;
    }
    if (!CONQUEST_VARIANTS.includes(conquestVariant)) return this._error(meta, 'Invalid Conquest variant');
    if (gameMode === 'conquest' && conquestVariant === INVASION_VARIANT && !invasionAllowed(map)) {
      return this._error(meta, 'Invasion needs the Longwatch map');
    }
    bots = modeAllowsBots(gameMode) ? bots : 0;
    const limit = lobbyCapacity(gameMode, map);
    if (room.members.size > limit) {
      return this._error(meta, `This map allows up to ${limit} players. There are ${room.members.size} human players in the lobby.`);
    }
    // Smaller arenas keep all humans and trim only planned bots. A bot-only
    // configuration above the current arena's limit remains an invalid request.
    if (map !== room.map || gameMode !== room.gameMode) {
      bots = Math.min(bots, limit - room.members.size);
    } else if (bots + room.members.size > limit) {
      return this._error(meta, `This lobby allows up to ${limit} players and bots in total`);
    }
    const arenaChanged = gameMode !== room.gameMode || map !== room.map
      || (gameMode === 'conquest' && conquestVariant !== room.conquestVariant);
    if (!arenaChanged && bots === room.bots && duelKillLimit === room.duelKillLimit && traitorPercent === room.traitorPercent
      && conquestVariant === room.conquestVariant
      && invasionDifficulty === (room.invasionDifficulty ?? DEFAULT_INVASION_DIFFICULTY)) return true;
    if (arenaChanged) this._installArena(room, this._buildArena(room, { gameMode, map, conquestVariant }));
    room.traitorPercent = traitorPercent;
    if (gameMode === 'ttt') room.engine.mode.rules.traitorPercent = traitorPercent;
    room.invasionDifficulty = invasionDifficulty;
    room.engine.mode?.policy?.setDifficulty?.(invasionDifficulty);
    room.duelKillLimit = duelKillLimit;
    if (gameMode === 'duel') room.engine.mode.rules.killLimit = duelKillLimit;
    // Leaving co-op rebalances the planned bots over both teams.
    if (room.conquestVariant === INVASION_VARIANT && conquestVariant !== INVASION_VARIANT) room.botTeams.clear();
    room.conquestVariant = conquestVariant;
    room.bots = bots;
    this._syncWaitingBots(room);
    for (const human of room.members.values()) human.ready = false;
    this._broadcastLobbyState(room);
    return true;
  }

  /**
   * Build the replacement before changing the shared room. Sockets, ids, teams and
   * the invite code stay attached to the same room.
   */
  _buildArena(room, { gameMode, map, conquestVariant }) {
    const engine = new GameEngine({
      broadcast: (obj) => this._broadcastJson(room, obj),
      world: createMapState(map), mode: gameMode, mapMeta: getMapMeta(map), conquestVariant,
    });
    const spawns = new Map();
    try {
      for (const human of room.members.values()) {
        spawns.set(human.id, engine.addClient(human.id, human.name));
        engine.entities.get(human.id).weaponLoadout = human.meta.weaponLoadout;
        stampCareerLevel(engine, human.id, human.meta);
        // Conquest: humans wait on the deploy screen before their first spawn (ConquestPolicy.gateDeploy).
        engine.mode.policy.gateDeploy?.(human.id);
        this._bindKarma(engine, human.meta, human.id);
      }
      const preserveTeams = ['tdm', 'snd', 'conquest', 'titanfall'].includes(room.gameMode) && ['tdm', 'snd', 'conquest', 'titanfall'].includes(gameMode);
      for (const human of room.members.values()) {
        const team = room.engine.mode.teamFor(human.id);
        if (preserveTeams && isTeamId(team)) engine.mode.setLobbyTeam(human.id, team);
        spawns.set(human.id, engine.spawnInfoFor(engine.entities.get(human.id)));
      }
    } catch (error) { engine.stop(); throw error; }
    return { engine, spawns, gameMode, map };
  }

  /** Swap a waiting room to a built arena and send every member its map. */
  _installArena(room, { engine, spawns, gameMode, map }) {
    room.engine.stop();
    room.engine = engine;
    room.gameMode = gameMode;
    room.map = map;
    for (const human of room.members.values()) {
      const spawn = spawns.get(human.id);
      const bytes = mapFrameFor(human.meta, engine.world);
      this.sendJson(human.meta, {
        ...makeWelcome({ id: human.id, mapBytes: bytes.byteLength,
          tickRate: Math.round(1000 / this.tickMs), spawn: spawn.spawn || spawn,
          lobby: { code: room.code, role: room.host === human.id ? 'host' : 'member' },
          phase: 'waiting', gameMode, map, weaponLoadout: human.meta.weaponLoadout,
          mastery: human.meta.mastery,
          blockDamage: Array.from(engine.blockDamage.values()) }),
        t: 'lobbyConfig',
      });
      this.sendFrame(human.meta, bytes);
    }
  }

  /** The maps a finished match offers for the next one (shared/map-vote.js), or null. */
  _mapBallot(room) {
    if (room.destroyed || ![...room.members.values()].every(human => human.meta.mapVote === true)) return null;
    const maps = mapBallot({ gameMode: room.gameMode, map: room.map, humans: room.members.size,
      recent: room.recentMaps, random: randomInt });
    return maps.length ? maps : null;
  }

  /** Called inside the old engine's tick once the vote has moved the match: true when the room takes over. */
  _voteNextArena(room, map) {
    if (room.moving) return true;
    if (room.destroyed || !room.members.size) return false;
    room.moving = true;
    setImmediate(() => { void this._nextArena(room, map); });
    return true;
  }

  /**
   * The next match on another map, on the same sockets: the room goes back to `waiting` for a
   * moment, so the members get their map the way a lobby change sends it, then it starts again.
   */
  async _nextArena(room, map) {
    const { gameMode, conquestVariant } = room;
    try {
      await this.prepareMap(map);
      if (room.destroyed || this.stopped) return;
      // Somebody may have joined with an older page while the map was prepared.
      if (![...room.members.values()].every(human => human.meta.mapVote === true)) throw new Error('a client cannot change maps');
      const arena = this._buildArena(room, { gameMode, map, conquestVariant });
      room.phase = 'waiting';
      room.botManager?.dispose();
      room.botManager = null;
      this._broadcastLobbyState(room);
      room.recentMaps = [...(room.recentMaps ?? []), room.map].slice(-MAP_VOTE.remember);
      this._installArena(room, arena);
      if (gameMode === 'duel') room.engine.mode.rules.killLimit = room.duelKillLimit;
      if (room.quick) room.bots = Math.max(0, room.quickPopulation - room.members.size);
      // Humans who came during the match took over bots, so the planned bot teams no longer add up.
      const joined = [...room.members.values()].filter(human => human.tookBot);
      if (room.quick || joined.length) room.botTeams.clear();
      for (const human of joined) human.tookBot = false;
      this._startRoom(room);
      this._broadcastLobbyState(room);
    } catch (error) {
      if (room.destroyed) return;
      console.error(`[voxel-blitz] ${room.code}: no move to ${map}:`, error.message);
      // Still on the old arena: the match goes on there. Half way through, the room cannot be saved.
      if (room.phase === 'live') room.engine.mode.mapBallot = room.engine.mode.onNextMap = null;
      else {
        for (const human of [...room.members.values()]) this.closeClient(human.meta, 1011, 'map change failed');
        this._destroyRoom(room);
      }
    } finally { room.moving = false; }
  }

  input(meta, msg) {
    const found = this._memberFor(meta);
    if (!found || found.room.phase !== 'live') return false;
    try {
      found.room.engine.applyInput(found.member.id, msg);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Conquest intent frame (deploy, spot, support, redeploy, comm, order; spec 3.4),
   * already parsed by parseConquestIntent. Rate limits per intent type mirror the
   * client's sendConquest (deploy 4/s, spot, comm and order 2/s, support 10/s, redeploy 1/s;
   * the policy adds its own redeploy cooldown) with 25% slack: gaps are
   * measured on arrival, so network jitter must not drop frames the client
   * paced correctly (a dropped deploy would leave the server on a stale kit).
   */
  conquest(meta, intent) {
    const found = this._memberFor(meta);
    if (!found || found.room.phase !== 'live' || !intent || typeof intent.type !== 'string') return false;
    const member = found.member;
    const now = performance.now();
    const minGap = (intent.type === 'deploy' ? 250 : intent.type === 'spot' || intent.type === 'comm' || intent.type === 'order' ? 500
      : intent.type === 'redeploy' || intent.type === 'mortar' || intent.type === 'fpv' ? 1000 : 100) * 0.75;
    member.conquestIntentAt ??= {};
    if (now - (member.conquestIntentAt[intent.type] ?? -Infinity) < minGap) return false;
    member.conquestIntentAt[intent.type] = now;
    try {
      return found.room.engine.conquestIntent(member.id, intent) === true;
    } catch {
      return false;
    }
  }

  /** Team ping (parsePing). The arrival gap keeps a flood away from the rays; the rules sit in server/sim/pings.js. */
  teamPing(meta, intent) {
    const found = this._memberFor(meta);
    if (!found || found.room.phase !== 'live' || !intent) return false;
    const now = performance.now();
    if (now - (found.member.pingAt ?? -Infinity) < 300) return false;
    found.member.pingAt = now;
    try {
      return found.room.engine.teamPing(found.member.id, intent) === true;
    } catch {
      return false;
    }
  }

  /**
   * Titanfall intent (parseTitanfallIntent) with the same per-type rate gaps as
   * conquest(). A loadout choice is also taken outside the live phase.
   */
  titanfall(meta, intent) {
    const found = this._memberFor(meta);
    if (!found || !intent || typeof intent.type !== 'string') return false;
    if (found.room.phase !== 'live' && intent.type !== 'loadout') return false;
    const member = found.member;
    const now = performance.now();
    const minGap = (intent.type === 'loadout' || intent.type === 'deploy' ? 250 : intent.type === 'call' ? 500 : intent.type === 'eject' ? 250 : 100) * 0.75;
    member.titanfallIntentAt ??= {};
    if (now - (member.titanfallIntentAt[intent.type] ?? -Infinity) < minGap) return false;
    member.titanfallIntentAt[intent.type] = now;
    try {
      return found.room.engine?.titanfallIntent?.(member.id, intent) === true;
    } catch {
      return false;
    }
  }

  approveContinuation(meta, roundId, map = null) {
    const found = this._memberFor(meta);
    if (!found || found.room.phase !== 'live' || typeof roundId !== 'string') return false;
    return found.room.engine.mode.approveContinuation(found.member.id, roundId, typeof map === 'string' ? map : null);
  }

  buy(meta, weapon) {
    const found = this._memberFor(meta);
    if (!found || found.room.phase !== 'live') {
      return this._error(meta, 'Purchase unavailable');
    }
    try {
      if (found.room.engine.mode.purchase(found.member.id, weapon)) return true;
    } catch { /* rejection uses the behavior error below */ }
    return this._error(meta, 'Purchase unavailable');
  }

  chat(meta, text) {
    const found = this._memberFor(meta);
    const clean = sanitizeChatText(text);
    if (!found || !clean) return false;
    const { member } = found;
    const now = performance.now();
    const tokens = Math.min(CHAT_BURST, (member.chatTokens ?? CHAT_BURST) + (now - (member.chatRefillAt ?? now)) / CHAT_REFILL_MS);
    member.chatRefillAt = now;
    member.chatTokens = tokens >= 1 ? tokens - 1 : tokens;
    if (tokens < 1) return false;

    this._broadcastJson(found.room, {
      t: 'chat',
      id: found.member.id,
      name: found.member.name,
      text: clean,
    });
    return true;
  }

  leave(meta, { reconnectable = false } = {}) {
    const found = this._memberFor(meta);
    if (!found) {
      this._clearMeta(meta, meta && meta.room);
      return false;
    }

    const { room, member } = found;
    room.members.delete(member.id);
    try { room.engine.removeClient(member.id); } catch { /* cleanup continues */ }
    if (room.phase === 'waiting') room.engine.discardPendingEventsFor(member.id);
    this._clearMeta(meta, room);

    // A joiner who took over a bot gets it back from _syncBots while others play on; every other slot waits for them.
    if (reconnectable && room.phase === 'live' && room.conquestVariant === INVASION_VARIANT && (!member.tookBot || room.members.size === 0)) {
      (room.reservedSlots ??= new Map()).set(meta.admittedProfileId || member.name, { tookBot: !!member.tookBot });
    }

    if (room.members.size === 0) {
      if (reconnectable) {
        room.host = '';
        room.expiryTimer = setTimeout(() => this._destroyRoom(room), 30_000);
        room.expiryTimer.unref?.();
        return true;
      }
      this._destroyRoom(room);
      return true;
    }

    if (room.host === member.id) room.host = room.members.keys().next().value;
    this._syncBots(room);
    this._broadcastLobbyState(room);
    return true;
  }

  stop() {
    if (this.stopped && this.rooms.size === 0) return;
    this.stopped = true;
    for (const room of Array.from(this.rooms.values())) this._destroyRoom(room);
    this.rooms.clear();
  }

  _validAdmission(meta, name) {
    return memberId(meta) !== null && typeof name === 'string' && name.length > 0 &&
      !meta.joined && !meta.room && !meta.closed;
  }

  _validModeMap(gameMode, map) {
    return isModeId(gameMode) && isMapId(map) && isModeMapCompatible(gameMode, map);
  }

  _createRoom(quick, bots, gameMode, map) {
    if (!this._validModeMap(gameMode, map)) {
      throw new RangeError('invalid or incompatible game mode and map');
    }
    const code = this._generateCode();
    const world = createMapState(map);
    const mapMeta = getMapMeta(map);
    const room = {
      code,
      quick,
      gameMode,
      map,
      phase: 'waiting',
      duelKillLimit: DEFAULT_DUEL_KILL_LIMIT,
      traitorPercent: DEFAULT_TRAITOR_PERCENT,
      invasionDifficulty: DEFAULT_INVASION_DIFFICULTY,
      conquestVariant: gameMode === 'conquest' && map === INVASION_MAP_ID ? INVASION_VARIANT : DEFAULT_CONQUEST_VARIANT,
      bots: !modeAllowsBots(gameMode) ? 0 : Math.min(bots, lobbyCapacity(gameMode, map) - 1),
      botTeams: new Map(),
      botDifficulties: new Map(),
      quickPopulation: quick ? Math.min(bots + 1, lobbyCapacity(gameMode, map)) : null,
      host: '',
      members: new Map(),
      engine: null,
      botManager: null,
      destroyed: false,
    };

    room.engine = new GameEngine({
      broadcast: (obj) => this._broadcastJson(room, obj),
      world,
      mode: gameMode,
      mapMeta,
      conquestVariant: room.conquestVariant,
    });
    this.rooms.set(code, room);
    return room;
  }

  _bindKarma(engine, meta, id) {
    engine.mode.policy.karma?.bind(engine.entities.get(id), meta.admittedProfileId || meta.id, () => {
      this.sendJson(meta, {t:'error', msg:'Karma too low (450 or below). Banned for 60 minutes.'});
      this.closeClient(meta, 4003, 'Karma too low: 60 minute ban');
    });
  }

  _admit(room, meta, name, startRoom) {
    if (karmaBanRemaining(meta.admittedProfileId || meta.id) > 0) {
      return this._reject(meta, 'Karma ban active. Try again after 60 minutes.', 4003, 'karma ban');
    }
    if (room.gameMode === 'conquest' && staleConquestClient(meta)) {
      return this._reject(meta, STALE_CONQUEST_MESSAGE, CLOSE_STALE_CLIENT, 'stale client');
    }
    if (room.gameMode === 'titanfall' && staleTitanfallClient(meta)) {
      return this._reject(meta, STALE_TITANFALL_MESSAGE, CLOSE_STALE_CLIENT, 'stale client');
    }
    const id = memberId(meta);
    if (!id || room.destroyed || room.members.has(id) || room.members.size >= capacity(room)) {
      return this._reject(meta, 'Lobby is full or unavailable', CLOSE_FULL, 'lobby full');
    }

    clearTimeout(room.expiryTimer);
    room.expiryTimer = null;
    const member = { id, name, ready: false, meta };
    let added = false;
    try {
      // Co-op: a player back from a reload keeps the slot they had and takes no further ally.
      const slotKey = meta.admittedProfileId || name, reserved = room.reservedSlots?.get(slotKey) ?? null;
      if (reserved) room.reservedSlots.delete(slotKey);
      const takeover = room.phase === 'live' && room.botManager && !reserved ? room.botManager.takeover(id, name) : null;
      member.tookBot = reserved ? reserved.tookBot : !!takeover;
      let spawnInfo = takeover || room.engine.addClient(id, name);
      added = true;
      room.engine.entities.get(id).weaponLoadout = meta.weaponLoadout;
      stampCareerLevel(room.engine, id, meta);
      // Conquest: a join (also mid-match, also a bot takeover) deploys from the deploy screen (ConquestPolicy.gateDeploy).
      room.engine.mode.policy.gateDeploy?.(id);
      this._bindKarma(room.engine, meta, id);
      room.members.set(id, member);
      if (!room.host) room.host = id;

      if (room.phase === 'waiting') {
        this._syncWaitingBots(room, id);
        spawnInfo = room.engine.spawnInfoFor(room.engine.entities.get(id));
      }

      meta.room = room;
      meta.joined = true;

      if (startRoom) this._startRoom(room);
      else this._syncBots(room);

      const worldBytes = mapFrameFor(meta, room.engine.world);
      const spawn = spawnInfo && spawnInfo.spawn ? spawnInfo.spawn : (spawnInfo || {});
      const welcome = makeWelcome({
        id,
        mapBytes: worldBytes.byteLength,
        tickRate: Math.round(1000 / this.tickMs),
        spawn,
        lobby: { code: room.code, role: room.host === id ? 'host' : 'member' },
        phase: room.phase,
        gameMode: room.gameMode,
        map: room.map,
        blockDamage: Array.from(room.engine.blockDamage.values()),
        weaponLoadout: meta.weaponLoadout,
        mastery: meta.mastery,
      });

      // A late join's map already has the holes. Send any moving panels
      // once, with their original clocks, so a warm client sees them fall.
      if (room.gameMode === 'conquest' && room.engine.structure?.chunks?.length)
        welcome.falling = room.engine.structure.chunks.map(c => c.motion);
      if (this.sendJson(meta, welcome) === false) throw new Error('welcome send failed');
      if (this.sendFrame(meta, worldBytes) === false) throw new Error('world send failed');
      this._broadcastLobbyState(room);
      return true;
    } catch (err) {
      if (room.members.get(id) === member) room.members.delete(id);
      if (added) {
        try { room.engine.removeClient(id); } catch { /* retain admission failure */ }
      }
      if (room.phase === 'waiting') room.engine.discardPendingEventsFor(id);
      if (room.host === id) room.host = room.members.keys().next().value || '';
      this._syncBots(room);
      this._clearMeta(meta, room);
      if (room.members.size === 0) this._destroyRoom(room);
      throw err;
    }
  }

  _startRoom(room) {
    if (room.destroyed) throw new Error('room destroyed');
    if (room.phase === 'live') return;

    let manager = null;
    try {
      if (['training','bastion'].includes(room.gameMode)) {
        // Training is self-populating: dummy targets are engine bots, so the
        // lobby never attaches a combat-bot manager.
        room.botManager = null;
        room.bots = 0;
      } else {
        this._syncWaitingBots(room);
        room.bots = Math.min(room.bots, capacity(room) - room.members.size);
        room.allies = room.bots;
        manager = attachBots(room.engine, room.bots, {
          difficulties: room.botDifficulties, personalitySeed: randomInt(2 ** 32),
        });
        room.botManager = manager;
        if (hasLobbyTeams(room.gameMode)) {
          for (const [id, team] of room.botTeams) room.engine.mode.setLobbyTeam(id, team);
        }
      }
      // Conquest kit unlocks ride the first gameplay tick for every member.
      for (const member of room.members.values()) stampCareerLevel(room.engine, member.id, member.meta);
      // Only final lobby assignments may reach the first gameplay tick.
      const assignments = new Set();
      for (let i = room.engine.tickEvents.length - 1; i >= 0; i--) {
        const event = room.engine.tickEvents[i];
        if (event.kind !== 'team_assigned' && event.kind !== 'bomb_assigned') continue;
        const key = event.kind === 'team_assigned' ? `team:${event.id}` : 'bomb';
        const current = event.kind === 'team_assigned'
          ? room.engine.mode.teamFor(event.id) === event.team
          : room.engine.mode.bomb?.carrierId === event.id;
        if (!current || assignments.has(key)) room.engine.tickEvents.splice(i, 1);
        else assignments.add(key);
      }
      room.engine.mode.mapBallot = () => this._mapBallot(room);
      room.engine.mode.onNextMap = map => this._voteNextArena(room, map);
      room.engine.start(this.tickMs);
      room.phase = 'live';
    } catch (err) {
      try { room.engine.stop(); } catch { /* retain start failure */ }
      if (manager) {
        try { manager.dispose(); } catch { /* retain start failure */ }
      }
      room.botManager = null;
      throw err;
    }
  }

  _syncBots(room) {
    if (!room) return;
    if (room.phase === 'waiting') return this._syncWaitingBots(room);
    if (!room.botManager) return;
    if (!room.quick) {
      let wanted = room.botManager.brains.length;
      if (room.gameMode === 'conquest' && room.conquestVariant === INVASION_VARIANT) {
        // Co-op keeps its configured allies: a slot a mid-match joiner took goes back to a bot when they leave.
        wanted = room.allies ?? wanted;
        for (const human of room.members.values()) if (human.tookBot) wanted--;
      }
      room.bots = Math.max(0, Math.min(wanted, capacity(room) - room.members.size));
      room.botManager.setCount(room.bots);
      return;
    }
    const targetPopulation = Number.isFinite(room.quickPopulation)
      ? room.quickPopulation
      : QUICK_MIN_BOTS + 1;
    const desired = Math.max(0, Math.min(MAX_BOTS, capacity(room) - room.members.size, targetPopulation - room.members.size));
    room.botManager.setCount(desired);
    room.bots = desired;
  }

  _teamCounts(room, excludeId = null) {
    const counts = { alpha: 0, bravo: 0 };
    for (const human of room.members.values()) {
      const team = room.engine.mode.teamFor(human.id);
      if (human.id !== excludeId && isTeamId(team)) counts[team]++;
    }
    for (const [id, team] of room.botTeams) {
      if (id !== excludeId && isTeamId(team)) counts[team]++;
    }
    return counts;
  }

  /** Planned bot ids match the live manager, so host assignments survive launch. */
  _syncWaitingBots(room, joiningId = null) {
    room.bots = Math.min(room.bots, capacity(room) - room.members.size);
    const ids = new Set(Array.from({ length: room.bots }, (_, i) => `bot-${i}`));
    for (const id of room.botDifficulties.keys()) if (!ids.has(id)) room.botDifficulties.delete(id);
    for (const id of ids) if (!room.botDifficulties.has(id)) room.botDifficulties.set(id, DEFAULT_BOT_DIFFICULTY);
    for (const id of room.botTeams.keys()) {
      if (!ids.has(id) || !hasLobbyTeams(room.gameMode)) room.botTeams.delete(id);
    }
    if (!hasLobbyTeams(room.gameMode)) return;
    if (room.gameMode === 'conquest' && room.conquestVariant === INVASION_VARIANT) {
      // Co-op: every planned bot defends beside the humans.
      for (const id of ids) room.botTeams.set(id, 'alpha');
      return;
    }
    if (joiningId && room.botTeams.size) {
      const counts = this._teamCounts(room, joiningId);
      const team = counts.alpha <= counts.bravo ? 'alpha' : 'bravo';
      room.engine.mode.setLobbyTeam(joiningId, team);
    }
    const counts = this._teamCounts(room);
    for (const id of ids) {
      if (room.botTeams.has(id)) continue;
      const team = counts.alpha <= counts.bravo ? 'alpha' : 'bravo';
      room.botTeams.set(id, team);
      counts[team]++;
    }
  }

  _memberFor(meta) {
    if (!meta || !meta.room || !meta.joined) return null;
    const room = meta.room;
    if (room.destroyed || this.rooms.get(room.code) !== room) return null;
    const id = memberId(meta);
    if (!id) return null;
    const member = room.members.get(id);
    return member && member.meta === meta ? { room, member } : null;
  }

  updatePing(meta) {
    const room = this._memberFor(meta)?.room;
    if (room?.phase !== 'waiting' || room.pingBroadcastTimer) return;
    // Every member pings every 1.5 s; one roster refresh carries all of them.
    room.pingBroadcastTimer = setTimeout(() => {
      room.pingBroadcastTimer = null;
      if (room.phase === 'waiting') this._broadcastLobbyState(room);
    }, PING_BROADCAST_MS);
    room.pingBroadcastTimer.unref?.();
  }

  _stateFor(room) {
    const members = [];
    for (const member of room.members.values()) {
      members.push({ id: member.id, name: member.name, ready: member.ready, bot: false, ping: member.meta.ping,
        team: room.engine.mode.teamFor(member.id) });
    }
    if (room.phase === 'live') {
      for (const entity of room.engine.entities.values()) {
        if (entity.bot) members.push({ id: entity.id, name: entity.name, ready: false, bot: true,
          difficulty: room.botDifficulties.get(entity.id) || DEFAULT_BOT_DIFFICULTY,
          team: room.engine.mode.teamFor(entity) });
      }
    } else {
      for (let i = 0; i < room.bots; i++) {
        const id = `bot-${i}`;
        members.push({ id, name: `TACTICAL BOT ${i + 1}`, ready: true, bot: true,
          difficulty: room.botDifficulties.get(id) || DEFAULT_BOT_DIFFICULTY,
          team: room.botTeams.get(id) || null });
      }
    }
    return makeLobbyState({
      code: room.code,
      host: room.host,
      phase: room.phase,
      bots: room.bots,
      members,
      duelKillLimit: room.duelKillLimit,
      traitorPercent: room.traitorPercent,
      conquestVariant: room.conquestVariant,
      invasionDifficulty: room.invasionDifficulty,
      gameMode: room.gameMode,
      map: room.map,
    });
  }

  _broadcastLobbyState(room) {
    if (!room.destroyed) this._broadcastJson(room, this._stateFor(room));
  }

  _broadcastJson(room, obj) {
    if (room.destroyed) return;
    for (const member of Array.from(room.members.values())) {
      if (room.destroyed || room.members.get(member.id) !== member) continue;
      try {
        // Modes with secrets (TTT) build each recipient's view; rewards still
        // observe the authoritative tick passed alongside it.
        const view = obj.t === 'tick' ? room.engine?.mode.policy.viewFor?.(member.id, obj) : null;
        this.sendJson(member.meta, view ?? obj, obj);
        // Titanfall: a small self-only frame after each tick (§3.2); other modes return nothing.
        const self = obj.t === 'tick' ? room.engine?.mode.policy.selfFrame?.(member.id, obj) : null;
        if (self) this.sendJson(member.meta, self);
        // Team pings: each member gets their own team's list, only when it changed.
        const pings = obj.t === 'tick' ? room.engine?.mode.pings?.frameFor(member.id) : null;
        if (pings) this.sendJson(member.meta, pings);
      } catch { /* socket cleanup owns failures */ }
    }
  }

  _error(meta, message) {
    try { this.sendJson(meta, { t: 'error', msg: message }); } catch { /* best effort */ }
    return false;
  }

  _reject(meta, message, code, reason) {
    this._error(meta, message);
    try { this.closeClient(meta, code, reason); } catch { /* best effort */ }
    return false;
  }

  _clearMeta(meta, room) {
    if (!meta || typeof meta !== 'object') return;
    if (!room || meta.room === room) delete meta.room;
    meta.joined = false;
  }

  _destroyRoom(room) {
    if (!room || room.destroyed) return;
    room.destroyed = true;
    clearTimeout(room.expiryTimer);
    clearTimeout(room.pingBroadcastTimer);

    try { room.engine.stop(); } catch { /* cleanup continues */ }
    if (room.botManager) {
      try { room.botManager.dispose(); } catch { /* cleanup continues */ }
      room.botManager = null;
    }

    for (const member of room.members.values()) {
      try { room.engine.removeClient(member.id); } catch { /* cleanup continues */ }
      this._clearMeta(member.meta, room);
    }
    room.members.clear();
    room.host = '';
    if (this.rooms.get(room.code) === room) this.rooms.delete(room.code);
  }

  _generateCode() {
    for (let attempt = 0; attempt < 32; attempt++) {
      const code = encodeCode(randomInt(this.codeSpace));
      if (!this.rooms.has(code)) return code;
    }

    for (let attempt = 0; attempt <= MAX_ROOMS; attempt++) {
      const code = encodeCode(this.codeCursor);
      this.codeCursor = (this.codeCursor + 1) % this.codeSpace;
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('lobby code space exhausted');
  }
}
