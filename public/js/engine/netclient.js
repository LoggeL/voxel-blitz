import { isTttRequest } from '../../../shared/ttt.js';
import { parseBastionPurchase } from '../../../shared/bastion.js';
import { parseChaosPurchase } from '../../../shared/chaos.js';
import { parseInvasionAction } from '../../../shared/invasion/actions.js';
import { getMapDimensions } from '../../../shared/world/dimensions.js';
import {
  mapForMode,
  isWeaponId,
  normalizeModeId,
} from '../../../shared/modes.js';
import {
  clampGrenadeCharge,
  clampGrenadeCook,
  clampGrenadeType,
  grenadeTypeAt,
} from '../../../shared/grenade-rules.js';
import { CONQUEST_CONTRACT_VERSION } from '../../../shared/conquest-contract.js';
import { TITANFALL_CONTRACT_VERSION } from '../../../shared/titan-contract.js';
import { DEFAULT_QUICK_PLAY, isQuickPlayId } from '../../../shared/quick-play.js';
import { applyTickDiff } from '../../../shared/networking.js';
import { NetworkTiming, SnapshotRate } from './network-timing.js';
import { SecondLine } from './second-line.js';
import {
  findSnapshotWindow,
  sampleRemoteTransform,
} from './snapshot-smoothing.js';

// Voxel Blitz — WebSocket client + snapshot interpolation layer.
//
// Transport: JSON text frames; binary frames carry the serialized map
// pushed by the server immediately after {t:'welcome'} (paired by arrival
// order on this socket), or after a waiting-room lobbyConfig update.
//
// Snapshot interpolation lives in snapshot-smoothing.js. Event draining below
// tracks delivered sequence numbers across frames.

const INTERP_SPAN = 65536;        // events-per-snapshot domain for composite ids
const SEEN_SOFT_CAP = 8192;       // dedupe set size before pruning oldest half
const MAX_EVICTED_CONFIRMATIONS = 128;
const CONFIRMATION_MAX_AGE_MS = 10_000;
export const RING_LEN = 32;
export const CONNECTION_TIMEOUT_MS = 30_000;

/** JSON-wire copy with every retained object/array made immutable. */
const immutableWireCopy = (value) => {
  if (Array.isArray(value)) {
    return Object.freeze(value.map((item) => immutableWireCopy(item)));
  }
  if (value && typeof value === 'object') {
    return Object.freeze(Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, immutableWireCopy(item)]),
    ));
  }
  return value;
};

/**
 * Freeze a parsed message in place, all the way down: nobody else holds it, so a tick needs no
 * copy. What is frozen already (the unchanged parts of a tick diff) was frozen here before.
 */
function freezeWire(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const key in value) {
    const child = value[key];
    if (child !== null && typeof child === 'object') freezeWire(child);
  }
  return Object.freeze(value);
}

/** Without input frames to carry it, the count of ticks read goes out by itself this often at most. */
const ACK_GAP_MS = 40;

/** Timestamp seam: performance.now() when present, Date.now() otherwise. */
const now = () =>
  (typeof performance !== 'undefined' && performance.now)
    ? performance.now()
    : Date.now();

/** Damage rows keyed by "x,y,z", with a lazily rebuilt set of damaged x/z columns. */
class BlockDamageMap extends Map {
  set(key, value) { this._columns = null; return super.set(key, value); }
  delete(key) { const had = super.delete(key); if (had) this._columns = null; return had; }
  clear() { this._columns = null; super.clear(); }
  /** Damaged columns as `x * 65536 + z`. */
  columns() {
    if (!this._columns) {
      this._columns = new Set();
      for (const row of this.values()) this._columns.add(row.x * 65536 + row.z);
    }
    return this._columns;
  }
}

/** Conquest intent fields, one per `{t:'conquest'}` frame, and their minimum send gaps. */
const TEAM_PING_GAP_MS = 500;
const CONQUEST_INTENT_FIELDS = Object.freeze(['deploy', 'spot', 'support', 'redeploy', 'comm', 'order', 'mortar', 'fpv', 'crate']);
const CONQUEST_INTENT_GAP_MS = Object.freeze({ deploy: 250, spot: 500, support: 100, redeploy: 1000, comm: 500, order: 500, mortar: 1000, fpv: 1000, crate: 500 });
/** Titanfall intent fields, one per `{t:'titanfall'}` frame (docs/titanfall.md §3.7), and their minimum send gaps (server/lobby.js titanfall()). */
export const TITANFALL_INTENT_FIELDS = Object.freeze(['loadout', 'call', 'ability', 'eject', 'tac', 'rodeo', 'deploy']);
const TITANFALL_INTENT_GAP_MS = Object.freeze({ loadout: 250, call: 500, ability: 100, eject: 250, tac: 100, rodeo: 100, deploy: 250 });
/** Same limits as the server's parseVehicleAction (shared/conquest-contract.js VEHICLE_ACTION_TYPES). */
const VEHICLE_ID_MAX = 64;
const VEHICLE_SEAT_ID_MAX = 32;
const VEHICLE_WEAPON_SLOTS = 4;

const idString = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max;

/**
 * Whitelist one `input.vehicleAction` into the exact-key shape the server
 * accepts: enter {vehicleId, seatId?} | exit | seat {seatId} | cm | weapon {index}.
 * Anything else is dropped instead of being sent and refused.
 */
export function vehicleActionFrame(action) {
  switch (action?.type) {
    case 'exit': return { type: 'exit' };
    case 'cm': return { type: 'cm' };
    case 'enter': {
      if (!idString(action.vehicleId, VEHICLE_ID_MAX)) return null;
      const frame = { type: 'enter', vehicleId: action.vehicleId };
      if (idString(action.seatId, VEHICLE_SEAT_ID_MAX)) frame.seatId = action.seatId;
      return frame;
    }
    case 'seat': return idString(action.seatId, VEHICLE_SEAT_ID_MAX) ? { type: 'seat', seatId: action.seatId } : null;
    case 'weapon': return Number.isInteger(action.index) && action.index >= 0 && action.index < VEHICLE_WEAPON_SLOTS
      ? { type: 'weapon', index: action.index } : null;
    default: return null;
  }
}

/**
 * Drains every event living in snapshots whose `.now <= upTo`, in arrival
 * order, emitting each event EXACTLY ONCE across repeated calls thanks to
 * shared monotonic-id dedupe state.
 *
 * Event identity prefers the server-supplied `ev.seq` when finite ("per-event
 * monotonic seq counter"); otherwise it falls back to a deterministic
 * composite of owning snapshot identity (`snapSeq`, or integer `now` for bare
 * fake arrays) plus event index — stable across calls given identical arrays,
 * which is all repeated-frame rendering requires.
 *
 * Pure apart from mutating the optional `state` bag
 * ({ seen:Set, seq:number, snapSeq:number }).
 * @param {Array<{now:number,snapSeq?:number,events?:Array}>} snapshotList
 * @param {number} upTo inclusive gate compared against snap.now
 * @param {{seen?:Set<string>,seq?:number,snapSeq?:number}} [state] cross-call dedupe memory
 * @returns {Array<object>} newly-visible events in chronological order
 */
export function drainEventsWithDedupe(snapshotList, upTo, state) {
  const out = [];
  if (!Array.isArray(snapshotList)) return out;
  const ownState = state || {};
  const seen = ownState.seen instanceof Set ? ownState.seen : new Set();
  let watermark = Number.isFinite(ownState.seq) ? ownState.seq : -1;
  let snapWatermark = Number.isFinite(ownState.snapSeq) ? ownState.snapSeq : -1;
  for (let si = 0; si < snapshotList.length; si++) {
    const snap = snapshotList[si];
    if (!snap || typeof snap.now !== 'number' || snap.now > upTo) continue;
    const ownedSnapSeq = Number.isFinite(snap.snapSeq) ? snap.snapSeq : null;
    if (ownedSnapSeq !== null && ownedSnapSeq <= snapWatermark) continue;
    const events = Array.isArray(snap.events) ? snap.events : [];
    const baseId = ownedSnapSeq !== null
      ? ownedSnapSeq * INTERP_SPAN
      : Math.floor(Math.abs(snap.now)) * INTERP_SPAN;
    for (let ei = 0; ei < events.length; ei++) {
      const ev = events[ei];
      if (!ev || typeof ev !== 'object') continue;
      const hasEventSeq = Number.isFinite(ev.seq);
      const mono = hasEventSeq ? ev.seq : baseId + ei;
      const key = eventKey(ev, baseId, ei);
      if (seen.has(key)) continue;
      seen.add(key);
      if (mono > watermark) watermark = mono;
      out.push(ev);
    }
    if (ownedSnapSeq !== null && ownedSnapSeq > snapWatermark) {
      snapWatermark = ownedSnapSeq;
    }
  }
  if (state) {
    state.seen = seen;
    state.seq = watermark;
    state.snapSeq = snapWatermark;
    // Bound memory: live frames never need more than the freshest window.
    if (seen.size > SEEN_SOFT_CAP) {
      let n = SEEN_SOFT_CAP >> 1;
      for (const k of seen) {
        seen.delete(k);
        if (--n === 0) break;
      }
    }
  }
  return out;
}

function isOwnShotConfirmation(ev, selfId) {
  if (ev.id !== selfId || ev.vehicleId != null || ev.chaosArc || ev.chaosFlame) return false;
  if (ev.kind === 'bullet') return Array.isArray(ev.paths);
  return ev.kind === 'shoot' && (Array.isArray(ev.paths) || ev.roundId != null);
}

/** Feedback the local player caused: it never has to wait for remote presentation. */
export function isOwnFeedbackEvent(ev, selfId) {
  if (!ev || selfId == null) return false;
  if (ev.kind === 'hit') return ev.attacker === selfId && ev.victim !== selfId;
  if (ev.kind === 'kill') return ev.killer === selfId && ev.victim !== selfId;
  // The held voxel is current on the local row. Its retrieval and the
  // predicted flight should reconcile on that same clock, once per event.
  if (ev.kind === 'quarryGrab' || (ev.kind === 'shoot' && ev.w === 'quarry') || (ev.type === 'quarry' &&
      (ev.kind === 'projectileLaunch' || ev.kind === 'projectileExplode'))) return ev.id === selfId;
  return isOwnShotConfirmation(ev, selfId);
}

function eventKey(ev, baseId, index) {
  return Number.isFinite(ev.seq) ? 's' + ev.seq : 'f' + (baseId + index);
}

/**
 * Drain the local player's shot confirmations, hit and kill feedback from every received
 * snapshot immediately, ahead of the presentation delay the world view uses.
 * Shares the dedupe set with drainEventsWithDedupe (so each event is still
 * emitted exactly once) without touching its snapshot watermark, which keeps
 * the delayed pass free to deliver the remaining events of the same snapshots.
 */
export function drainOwnEventsEarly(snapshotList, selfId, state, out = []) {
  if (!Array.isArray(snapshotList) || !state || selfId == null) return out;
  const seen = state.seen instanceof Set ? state.seen : (state.seen = new Set());
  const snapWatermark = Number.isFinite(state.snapSeq) ? state.snapSeq : -1;
  for (let si = 0; si < snapshotList.length; si++) {
    const snap = snapshotList[si];
    if (!snap || typeof snap.now !== 'number') continue;
    const ownedSnapSeq = Number.isFinite(snap.snapSeq) ? snap.snapSeq : null;
    if (ownedSnapSeq !== null && ownedSnapSeq <= snapWatermark) continue;
    const events = Array.isArray(snap.events) ? snap.events : [];
    const baseId = ownedSnapSeq !== null
      ? ownedSnapSeq * INTERP_SPAN
      : Math.floor(Math.abs(snap.now)) * INTERP_SPAN;
    for (let ei = 0; ei < events.length; ei++) {
      const ev = events[ei];
      if (!isOwnFeedbackEvent(ev, selfId)) continue;
      const key = eventKey(ev, baseId, ei);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(ev);
    }
  }
  return out;
}

/** Newest-row fields retained alongside interpolated transforms. */
const PASSTHROUGH_FIELDS = [
  'name', 'hp', 'armor', 'team', 'weapon', 'score', 'kills', 'deaths', 'ping',
  'state', 'firing', 'ads', 'crouch', 'grounded', 'vaulting', 'swimming', 'proneT', 'leanT', 'moveSpeed', 'mag', 'reserve', 'reloading', 'reloadAck', 'reloadState',
  'burning', 'panic', 'exhaustion', 'pain', 'spawnProtected', 'respawnAt', 'cosmetics', 'attachments',
  'breathReserve', 'breathExhausted', 'breathReleasedFor',
  'credits', 'owned', 'bomb', 'interaction', 'chaosUpgrades',
  'grenades', 'charge', 'quarryBlock', 'minigun', 'impulse', 'disguised',
  'vehicleId', 'vehicleSeatId', 'npcRole', 'npcAttack', 'npcScale', 'npcVehicle', 'bastion', 'bastionUpgrades',
];

export class NetClient {
  constructor() {
    this.ws = null;
    this._sessionGeneration = 0;
    this._connectAbort = null;
    this._pendingLobbyConfig = null;
    this.welcome = null;         // frozen welcome payload (also connect()'s resolve value)
    this.id = null;
    this.mapBytes = 0;
    this.tickRate = 60;
    this.spawn = null;
    this.dirty = false;          // true once the connection died post-welcome
    this._timing = new NetworkTiming({ tickRate: this.tickRate });
    this._rate = new SnapshotRate();
    /** The tick read last (a diff builds on it), how many were read on this socket, and when the server was told. */
    this._resetLines();
    this._playerIndexes = new WeakMap();
    this._snapshotWindow = [null, null];
    this._pingNonce = 0;

    /** Newest-last ring buffer (max RING_LEN) of raw tick snapshots. */
    this.latestSnapshots = [];
    this._evictedConfirmations = new Map();
    /** Immutable events returned by the most recent interpolate() call. */
    this.latestEvents = Object.freeze([]);
    /** Newest full waiting/live lobby replacement, or null outside a lobby. */
    this.latestLobbyState = null;
    /** Newest immutable authoritative match snapshot. */
    this.latestMatch = null;
    /** Newest Invasion unit frame `{t, rows}` (shared/invasion/wire.js); also emitted as 'units'. */
    this.latestUnits = null;
    /** Authoritative persistent damage, keyed by "x,y,z". */
    this.blockDamage = new BlockDamageMap();

    /** Called with map bytes right before connect()'s promise resolves. */
    this.onMap = null;
    /** Titanfall self-only frames `{t:'tfs', s, d}` (§3.2): newest, a short ring, and a callback. */
    this.latestTitanfallSelf = null;
    this.titanfallSelfFrames = [];
    this.onTitanfallSelf = null;

    this._listeners = new Map();
    this._seq = 0;               // outgoing input sequence
    this._snapSeq = 1;           // monotonic id for received snapshots
    this._drainState = { seen: new Set(), seq: -1, snapSeq: -1 };
    this._pingTimer = null;
    this._diagnosticsEnabled = false;
  }

  /** Backward-compatible measured round-trip time in milliseconds. */
  get ping() { return this._timing.rttMs; }
  /** `{ pingMs, linkMs, queueMs, jitterMs, bufferMs, snapshotHz, requestedHz, pingHistory }` (network-timing.js). */
  get networkStats() { return this._timing.readModel; }

  setDiagnosticsEnabled(enabled) { this._diagnosticsEnabled = enabled === true; }

  getBlockDamage(x, y, z) {
    // The mesher asks once per voxel it touches (millions while a large map
    // loads): answer undamaged columns without building the string key.
    const damage = this.blockDamage;
    if (damage.size === 0) return 0;
    if (!damage.columns().has(x * 65536 + z)) return 0;
    return damage.get(`${x},${y},${z}`)?.progress || 0;
  }

  _applyBlockDamage(rows, replace = false) {
    const { sx: SX, sy: SY, sz: SZ } = getMapDimensions(this.welcome?.map);
    if (replace) this.blockDamage.clear();
    if (!Array.isArray(rows)) return;
    for (const row of rows) {
      if (!row || !Number.isInteger(row.x) || row.x < 0 || row.x >= SX ||
          !Number.isInteger(row.y) || row.y < 0 || row.y >= SY ||
          !Number.isInteger(row.z) || row.z < 0 || row.z >= SZ ||
          !Number.isInteger(row.v) || row.v < 0 || !Number.isFinite(row.progress)) continue;
      const key = `${row.x},${row.y},${row.z}`;
      if (row.progress <= 0 || row.v === 0) this.blockDamage.delete(key);
      else this.blockDamage.set(key, Object.freeze({ x: row.x, y: row.y, z: row.z,
        v: row.v, progress: Math.min(1, row.progress) }));
    }
  }

  /**
   * Register a callback. Types: 'open', 'close', 'welcome', 'tick', 'chat',
   * plus server event kinds ('shoot','hit','kill','block','respawn','die').
   * @param {string} type @param {(payload:any)=>void} fn
   * @returns {()=>void} unregister function
   */
  on(type, fn) {
    let set = this._listeners.get(type);
    if (!set) {
      set = new Set();
      this._listeners.set(type, set);
    }
    set.add(fn);
    return () => this.off(type, fn);
  }

  off(type, fn) {
    const set = this._listeners.get(type);
    if (set) {
      set.delete(fn);
      if (set.size === 0) this._listeners.delete(type);
    }
  }

  _emit(type, payload) {
    const set = this._listeners.get(type);
    if (!set) return;
    const generation = this._sessionGeneration;
    for (const fn of set) {
      // Leaving from one listener invalidates the remaining gameplay callbacks.
      // Close listeners still all receive the old session's release notification.
      if (type !== 'close' && generation !== this._sessionGeneration) break;
      try {
        fn(payload);
      } catch (err) {
        // A listener bug must never take down the net loop.
        if (typeof console !== 'undefined') console.error(err);
      }
    }
  }

  /** True while a socket exists and is open (readyState 1). */
  isOpen() {
    return !!this.ws && this.ws.readyState === 1;
  }

  /** Clear all socket-owned state without touching caller-owned listeners. */
  _resetSessionState(dirty) {
    this._stopPing();
    this._diagnosticsEnabled = false;
    this._pendingLobbyConfig = null;
    this.welcome = null;
    this.id = null;
    this.mapBytes = 0;
    this.tickRate = 60;
    this.spawn = null;
    this.latestLobbyState = null;
    this._rate.reset();
    this._resetLines();
    this._resetArenaState();
    this._pingNonce = 0;
    this._seq = 0;
    this._snapSeq = 1;
    this.dirty = !!dirty;
  }

  /** Everything that belongs to one arena. The socket, its counters and the identity stay. */
  _resetArenaState() {
    this.latestMatch = null;
    this.latestUnits = null;
    this.blockDamage.clear();
    this.latestEvents = Object.freeze([]);
    this.latestSnapshots.length = 0;
    this._evictedConfirmations.clear();
    this.latestTitanfallSelf = null;
    this.titanfallSelfFrames.length = 0;
    this._drainState.seen.clear();
    this._drainState.seq = -1;
    this._drainState.snapSeq = -1;
    this._timing.reset(this.tickRate);
    this._timing.requestedHz = this._rate.hz; // asked of the socket, not of the arena
    // The server closes the second line with the arena; what was sent, read and counted goes on.
    this._second?.close();
    this._second = null;
    this._first.base = null;
    this._tickNumber = null;
    this._tickAt = NaN;
    this._playerIndexes = new WeakMap();
  }

  _resetLines() {
    this._second?.close();
    this._second = null;
    this._lineKey = this._url = null;
    /** Each line: the tick its next diff builds on, the ticks read, and when the server was last told. */
    this._first = { base: null, read: 0, ackAt: -Infinity };
    this._other = { base: null, read: 0, ackAt: -Infinity };
    this._tickNumber = null;     // the newest tick taken from either line
    this._tickAt = NaN;          // and its room time
    this._messageNumber = null;  // counts what is sent once the server offers a second line
  }

  _detachSocket(ws) {
    if (!ws) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
  }

  /**
   * Connects, sends the selected admission frame, waits for {t:'welcome'},
   * then for the single following binary map frame — handed to this.onMap
   * first — and resolves with the welcome object. Rejects on error/close
   * before pairing completes. A previous session's buffers are cleared so
   * reconnects start clean. Omitting opts.mode preserves quick play.
   * @param {string} url ws(s)://… endpoint @param {string} name display name
   * @param {{mode?:'quick'|'create'|'join',quick?:string,bots?:number,lobby?:string,password?:string,
   *          gameMode?:string,map?:string,directStart?:boolean,mapCache?:string[]}} [opts]
   * @returns {Promise<object>} welcome payload
   */
  connect(url, name, opts = null) {
    const options = opts && typeof opts === 'object' ? opts : {};
    const bots = (Number(options.bots) | 0) || 0;
    let initialFrame;
    if (options.mode === 'create') {
      const gameMode = normalizeModeId(options.gameMode);
      const map = mapForMode(gameMode, options.map);
      initialFrame = { t: 'create', name, bots, gameMode, map };
      if (options.password) initialFrame.password = options.password;
      if (options.directStart === true && gameMode === 'training' && map === 'killhouse') {
        initialFrame.directStart = true;
      }
    } else if (options.mode === 'join') {
      initialFrame = { t: 'join', name, lobby: options.lobby };
      if (options.password) initialFrame.password = options.password;
    } else {
      initialFrame = { t: 'join', name, bots };
      if (isQuickPlayId(options.quick) && options.quick !== DEFAULT_QUICK_PLAY) initialFrame.quick = options.quick;
    }
    // The Conquest wire contract this page was built against; the server keeps
    // a tab running older code out of Conquest rooms (reload to update).
    initialFrame.contract = CONQUEST_CONTRACT_VERSION;
    // Same for Titanfall rooms (server/lobby.js staleTitanfallClient).
    initialFrame.titanfall = TITANFALL_CONTRACT_VERSION;
    // This client follows a finished match to another map (Session._followToNextArena).
    initialFrame.mapVote = true;
    // Template fingerprints this client holds; the field (even empty) opts in
    // to V3 map frames (shared/world/serialize.js), which a rejoin turns into
    // a reference plus the changed cells.
    if (Array.isArray(options.mapCache)) initialFrame.mapCache = options.mapCache.slice(0, 8);
    if (this.ws !== null || this._connectAbort !== null) {
      return Promise.reject(new Error('already connected'));
    }

    const generation = ++this._sessionGeneration;
    this._resetSessionState(false);
    const WSCtor = typeof WebSocket !== 'undefined'
      ? WebSocket
      : (typeof globalThis !== 'undefined' ? globalThis.WebSocket : null);
    if (!WSCtor) return Promise.reject(new Error('WebSocket unavailable'));

    return new Promise((resolve, reject) => {
      let settled = false;
      let deadline = null;
      let pairedWelcome = null;
      const pendingBinaries = [];
      const ws = new WSCtor(url);
      this.ws = ws;
      this._url = url;
      const isCurrent = () =>
        this.ws === ws && this._sessionGeneration === generation;
      const detach = () => this._detachSocket(ws);
      const rejectConnect = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline);
        deadline = null;
        pendingBinaries.length = 0;
        const wasCurrent = isCurrent();
        detach();
        if (this._connectAbort === rejectConnect) this._connectAbort = null;
        if (wasCurrent) {
          this.ws = null;
          ++this._sessionGeneration;
          this._resetSessionState(true);
        }
        if (ws && (ws.readyState === 0 || ws.readyState === 1)) {
          try {
            ws.close(1000, 'connection failed');
          } catch { /* socket already failed */ }
        }
        reject(err instanceof Error ? err : new Error(String(err)));
      };
      const finishPairing = () => {
        if (settled || !isCurrent() || pairedWelcome === null ||
            pendingBinaries.length === 0) {
          return;
        }
        const mapBytes = pendingBinaries.shift();
        pendingBinaries.length = 0;
        const expectedBytes = Number(pairedWelcome.mapBytes);
        if (Number.isFinite(expectedBytes) && expectedBytes >= 0 &&
            mapBytes.byteLength !== expectedBytes) {
          rejectConnect(new Error('map frame length does not match welcome'));
          return;
        }
        try {
          if (this.onMap) this.onMap(mapBytes);
        } catch (err) {
          rejectConnect(err);
          return;
        }
        // onMap is caller code and may have synchronously closed this session.
        if (settled || !isCurrent()) return;
        settled = true;
        clearTimeout(deadline);
        deadline = null;
        if (this._connectAbort === rejectConnect) this._connectAbort = null;
        this._reattach(ws, generation);
        this.dirty = false;
        this._openSecondLine();
        resolve(pairedWelcome);
      };

      this._connectAbort = rejectConnect;
      deadline = setTimeout(() => {
        if (isCurrent() && !settled) rejectConnect(new Error('connection timed out before welcome/map'));
      }, CONNECTION_TIMEOUT_MS);
      deadline?.unref?.();
      try {
        ws.binaryType = 'arraybuffer';
      } catch {
        /* exotic shims: data still arrives as ArrayBuffer-or-String */
      }
      ws.onclose = (event) => {
        if (!isCurrent()) return;
        // The close code lets a rejoin tell a vanished lobby from a dropped link.
        const error = new Error('closed before welcome/map');
        error.code = Number(event?.code) || 0;
        rejectConnect(error);
      };
      ws.onerror = () => {
        if (isCurrent()) rejectConnect(new Error('connection failed before welcome/map'));
      };
      ws.onopen = () => {
        if (!isCurrent() || settled) return;
        this._emit('open');
        if (!isCurrent() || settled) return;
        try {
          ws.send(JSON.stringify(initialFrame));
        } catch (err) {
          rejectConnect(err);
        }
      };
      ws.onmessage = (m) => {
        if (!isCurrent() || settled) return;
        if (typeof m.data === 'string') {
          const type = this._onText(m.data);
          if (!isCurrent() || settled) return;
          if (type === 'error') {
            rejectConnect(new Error('server rejected connection'));
            return;
          }
          if (type === 'welcome') {
            if (pairedWelcome !== null) {
              rejectConnect(new Error('duplicate welcome before map'));
              return;
            }
            pairedWelcome = this.welcome;
            finishPairing();
          }
          return;
        }
        try {
          const bytes = m.data instanceof ArrayBuffer
            ? new Uint8Array(m.data)
            : Uint8Array.from(m.data);
          pendingBinaries.push(bytes);
          finishPairing();
        } catch {
          rejectConnect(new Error('invalid map frame'));
        }
      };
    });
  }

  _reattach(ws, generation) {
    const isCurrent = () =>
      this.ws === ws && this._sessionGeneration === generation;
    ws.onmessage = (m) => {
      if (!isCurrent()) return;
      if (typeof m.data === 'string') this._onText(m.data, false);
      else this._onTickData(m.data);
    };
    ws.onerror = () => {
      if (isCurrent()) this.dirty = true;
    };
    ws.onclose = (event) => {
      if (!isCurrent()) return;
      this.ws = null;
      ++this._sessionGeneration;
      this._detachSocket(ws);
      this._resetSessionState(true);
      // The server's close code tells a kick (4002/4003) from a dropped link.
      this._emit('close', { code: Number(event?.code) || 0, reason: String(event?.reason || '') });
    };
  }

  get nextInputSeq() { return this._seq + 1; }

  /**
   * Send one input sample at the caller's cadence (~60/s per contract).
   * Movement keys use the verbose caller names ({forward,back,left,right})
   * and are renamed onto the wire contract's short {f,b,l,r}.
   * Interaction is always the fixed nested keys.interact boolean; switchTo is
   * only wired when integer.
   * @param {{keys?:{forward?:boolean,back?:boolean,left?:boolean,right?:boolean,
   *          jump?:boolean,sprint?:boolean,crouch?:boolean,interact?:boolean},
   *          yaw:number,pitch:number,weapon:number,wantFire:boolean,
   *          wantAds:boolean,reload:boolean,throwGrenade?:boolean,grenadeCharge?:number,
   *          grenadeType?:number,grenadeCook?:number,grenadeAim?:{yaw:number,pitch:number},switchTo?:number}} input
   * @returns {boolean} true only when the frame was handed to the socket
   */
  sendInput(input) {
    if (!this.isOpen()) return false;
    const k = input.keys || {};
    const msg = {
      t: 'input',
      seq: ++this._seq,
      keys: {
        f: !!k.forward,
        b: !!k.back,
        l: !!k.left,
        r: !!k.right,
        jump: !!k.jump,
        sprint: !!k.sprint,
        crouch: !!k.crouch,
        prone: !!k.prone,
        leanL: !!k.leanLeft,
        leanR: !!k.leanRight,
        interact: !!k.interact,
      },
      yaw: input.yaw,
      pitch: input.pitch,
      weapon: input.weapon | 0,
      wantFire: !!input.wantFire,
      wantAds: !!input.wantAds,
      scopeZoom: Number.isFinite(input.scopeZoom) ? input.scopeZoom : 0,
      reload: !!input.reload,
      reloadId: input.reloadId || 0,
      medkitId: input.medkitId || 0,
      cancelMedkit: !!input.cancelMedkit,
      viewAge: Math.round(this._timing.interpolationDelayMs + this._timing.rttMs),
      // Ticks read so far: the server sends no more than this page keeps up with.
      ack: this._first.read,
      ...(this._second?.up ? { ack2: this._other.read } : {}),
    };
    this._first.ackAt = this._other.ackAt = now();
    for (const field of ['vehicleThrottle', 'vehicleSteer', 'vehicleLift', 'vehicleRudder']) {
      if (Number.isFinite(input[field])) msg[field] = Math.max(-1, Math.min(1, input[field]));
    }
    for (const field of ['vehiclePitchControl', 'vehicleRollControl', 'vehicleYawControl']) {
      if (Object.hasOwn(input, field)) msg[field] = Number.isFinite(input[field])
        ? Math.max(-1, Math.min(1, input[field])) : 0;
    }
    if (Number.isFinite(input.vehicleBrake)) msg.vehicleBrake = Math.max(0, Math.min(1, input.vehicleBrake));
    // Jet afterburner boost (Shift / pad L3 or RB): optional boolean, omitted at false.
    if (input.vehicleBoost === true) msg.vehicleBoost = true;
    // Mouse-flown helicopters ask the server to hold attitude on a centred stick.
    if (input.vehicleAttitudeHold === true) msg.vehicleAttitudeHold = true;
    for (const [field, limit] of [['vehicleControlId', 64], ['vehicleControlSeatId', 32]]) {
      if (Object.hasOwn(input, field)) msg[field] = typeof input[field] === 'string'
        && input[field].length > 0 && input[field].length <= limit ? input[field] : null;
    }
    const vehicleAction = vehicleActionFrame(input.vehicleAction);
    if (vehicleAction) msg.vehicleAction = vehicleAction;
    if (input.quickMelee) {
      msg.quickMelee = true;
      if (Number.isFinite(input.meleeAim?.yaw) && Number.isFinite(input.meleeAim?.pitch)) {
        msg.meleeAim = { yaw: input.meleeAim.yaw, pitch: input.meleeAim.pitch };
      }
    }
    if (input.cancelCharge) msg.cancelCharge = true;
    if (input.grenadeHandling) msg.grenadeHandling = true;
    if (input.throwGrenade) {
      msg.throwGrenade = true;
      msg.grenadeCharge = Math.round(clampGrenadeCharge(input.grenadeCharge) * 1000) / 1000;
      msg.grenadeType = clampGrenadeType(input.grenadeType);
      msg.grenadeCook = clampGrenadeCook(input.grenadeCook, grenadeTypeAt(msg.grenadeType));
      if (Number.isFinite(input.grenadeAim?.yaw) && Number.isFinite(input.grenadeAim?.pitch)) {
        msg.grenadeAim = { yaw: input.grenadeAim.yaw, pitch: input.grenadeAim.pitch };
      }
    }
    if (Number.isInteger(input.switchTo)) msg.switchTo = input.switchTo;
    if (Number.isFinite(input.viewYaw)) msg.viewYaw = input.viewYaw;
    // Titanfall only (§3.6): sent only when the caller defines them, so every other frame is unchanged.
    if (Number.isFinite(input.jumpSeq)) msg.jumpSeq = input.jumpSeq & 255;
    if (Number.isFinite(input.titanHold)) msg.titanHold = input.titanHold & 63;
    // Titan crosshair ray [x, y, z, yaw, pitch] (camera eye in cm, look in mrad); the mount converges on it.
    if (Array.isArray(input.titanSight) && input.titanSight.length === 5 && input.titanSight.every(Number.isFinite)) {
      msg.titanSight = input.titanSight.map((n, i) => Math.round(n * (i < 3 ? 100 : 1000)) / (i < 3 ? 100 : 1000));
    }
    return this._sendJson(msg);
  }

  /**
   * Titanfall intent frame `{t:'titanfall', loadout | call | ability | eject | tac | rodeo}`
   * (docs/titanfall.md §3.7). Exactly one intent per frame (the first field in
   * TITANFALL_INTENT_FIELDS order); the server's parseTitanfallIntent rejects the
   * rest. Per-intent gaps match server/lobby.js titanfall().
   */
  sendTitanfall(fields) {
    if (!fields || typeof fields !== 'object') return false;
    const key = TITANFALL_INTENT_FIELDS.find(field => Object.hasOwn(fields, field));
    if (!key) return false;
    const at = now();
    this._titanfallSentAt ??= {};
    if (at - (this._titanfallSentAt[key] ?? -Infinity) < TITANFALL_INTENT_GAP_MS[key]) return false;
    if (!this._sendJson({ t: 'titanfall', [key]: fields[key] })) return false;
    this._titanfallSentAt[key] = at;
    return true;
  }

  /** The `tfs` self frame (§3.2) whose `s` equals a snapshot's serverNow, or null. */
  titanfallSelfFor(serverNow) {
    if (!Number.isFinite(serverNow)) return null;
    for (let i = this.titanfallSelfFrames.length - 1; i >= 0; i--) {
      if (this.titanfallSelfFrames[i].s === serverNow) return this.titanfallSelfFrames[i];
    }
    return null;
  }

  _onTitanfallSelf(msg) {
    if (!Array.isArray(msg.d) || !Number.isFinite(msg.s) || msg.s <= this.latestTitanfallSelf?.s) return;
    const frame = immutableWireCopy({ t: 'tfs', s: msg.s, d: msg.d });
    this.latestTitanfallSelf = frame;
    this.titanfallSelfFrames.push(frame);
    if (this.titanfallSelfFrames.length > RING_LEN) this.titanfallSelfFrames.shift();
    if (this.onTitanfallSelf) this.onTitanfallSelf(frame);
    this._emit('tfs', frame);
  }

  /**
   * Conquest intent frame `{t:'conquest', deploy | spot | support | redeploy | comm | order | mortar | fpv}`
   * (spec 3.4). Exactly one intent per frame; the server's parseConquestIntent
   * rejects the rest. Rate limits per intent: deploy 4/s, spot, comm and order
   * 2/s, support 10/s, redeploy, mortar and fpv 1/s (the lobby enforces the same gaps).
   */
  sendConquest(fields) {
    if (!fields || typeof fields !== 'object') return false;
    const key = CONQUEST_INTENT_FIELDS.find(field => Object.hasOwn(fields, field));
    if (!key) return false;
    const at = now();
    this._conquestSentAt ??= {};
    if (at - (this._conquestSentAt[key] ?? -Infinity) < CONQUEST_INTENT_GAP_MS[key]) return false;
    if (!this._sendJson({ t: 'conquest', [key]: fields[key] })) return false;
    this._conquestSentAt[key] = at;
    return true;
  }

  /** Team ping (shared/pings.js): without `call` whatever the crosshair is on, else a pick from the rose. At most 2/s. */
  sendPing(call = null) {
    const at = now();
    if (at - (this._pingCallAt ?? -Infinity) < TEAM_PING_GAP_MS || !this._sendJson({ t: 'teamPing', ...(call ? { call } : {}) })) return false;
    this._pingCallAt = at;
    return true;
  }

  /** Send one JSON frame; true only when the open socket accepted it. */
  _sendJson(msg) {
    if (!this.isOpen()) return false;
    const u = this._messageNumber === null ? undefined : this._messageNumber + 1;
    try {
      const text = JSON.stringify(u === undefined ? msg : { ...msg, u });
      this.ws.send(text);
      if (u !== undefined) this._messageNumber = u;
      // The copy that arrives first counts.
      this._second?.send(text);
      return true;
    } catch {
      return false;
    }
  }

  /** `{t:'net'}`: what concerns one line, or may arrive twice. */
  _sendNet(fields, line = this._first) {
    const ws = line === this._first ? this.ws : this._second?.up ? this._second.ws : null;
    if (ws?.readyState !== 1) return false;
    try { ws.send(JSON.stringify({ t: 'net', ...fields })); return true; } catch { return false; }
  }

  /** A second socket for the same game, so that one lost packet does not hold up everything (second-line.js). */
  _openSecondLine() {
    if (!this._lineKey || this._second) return;
    this._second = new SecondLine({ url: this._url, key: this._lineKey,
      onChange: (up) => {
        this._timing.lines = up ? 2 : 1;
        if (up) this._other = { base: null, read: 0, ackAt: -Infinity };
      },
      onText: text => this._onText(text, false, this._other) });
  }

  /** Set this human's waiting-lobby readiness. */
  setReady(value) {
    return this._sendJson({ t: 'ready', value: !!value });
  }

  /** Approve the next round or match; `map` votes for where it is played (shared/map-vote.js). */
  approveContinuation(roundId, map = null) {
    if (typeof roundId !== 'string') return false;
    return this._sendJson({ t: 'continue', roundId, ...(typeof map === 'string' ? { map } : {}) });
  }

  configureLobby({ gameMode, map, bots, duelKillLimit, traitorPercent, conquestVariant, invasionDifficulty }) {
    return this._sendJson({ t: 'configure', gameMode, map, bots, duelKillLimit, traitorPercent, conquestVariant, invasionDifficulty });
  }

  setBotDifficulty(id, difficulty) {
    return this._sendJson({ t: 'botDifficulty', id: String(id), difficulty });
  }

  setLobbyTeam(id, team) {
    return this._sendJson({ t: 'team', id: String(id), team });
  }

  /** Buy one exact shared-contract weapon id. */
  buyWeapon(id) {
    if (!isTttRequest(id) && !isWeaponId(id) && !parseChaosPurchase(id) && !parseBastionPurchase(id) && !parseInvasionAction(id)) return false;
    return this._sendJson({ t: 'buy', weapon: id });
  }

  /** Ask the server to start this waiting lobby as its host. */
  requestStart() {
    return this._sendJson({ t: 'start' });
  }

  /** Politely disconnects. Idempotent; no auto-reconnect follows. */
  close() {
    const abort = this._connectAbort;
    if (abort) {
      abort(new Error('closed before welcome/map'));
      this._emit('close');
      return;
    }

    const ws = this.ws;
    if (!ws) return;
    this.ws = null;
    ++this._sessionGeneration;
    this._detachSocket(ws);
    this._resetSessionState(true);
    if (typeof ws.close === 'function' &&
        (ws.readyState === 0 || ws.readyState === 1)) {
      try {
        ws.close(1000, 'bye');
      } catch { /* already closing */ }
    }
    this._emit('close');
  }

  /**
   * The server time (ms) the view presents at `renderNowMs`: the clock events
   * are drained on (`renderNowMs - delayMs` on the page clock), mapped back
   * through the newest snapshot. Structure collapses animate on it. Null
   * before the first snapshot.
   */
  presentedServerTime(renderNowMs, delayMs = this._timing.interpolationDelayMs) {
    const latest = this.latestSnapshots[this.latestSnapshots.length - 1];
    if (!latest || !Number.isFinite(latest.serverNow) || !Number.isFinite(latest.now) || !Number.isFinite(renderNowMs)) return null;
    return renderNowMs - delayMs - (latest.now - latest.serverNow);
  }

  /**
   * Advance the view clock. Interpolates remote players between the two
   * snapshots surrounding `renderNowMs - delayMs` on the server-time-mapped
   * local clock
   * and drains every newly-visible event exactly once — returned
   * AND dispatched through on(kind,…). Rows exclude the local player id.
   * @param {number} renderNowMs performance.now()-based frame time
   * @param {number} [delayMs] optional interpolation buffer override
   * @returns {{players:Map<string,object>,events:Array<object>,match:object|null}}
   */
  interpolate(renderNowMs, delayMs = this._timing.interpolationDelayMs) {
    const snaps = this.latestSnapshots;
    this._timing.frame(renderNowMs, this._rate.frameMs);
    if (this._rate.frame(renderNowMs)) this._sendNet({ hz: this._timing.requestedHz = this._rate.hz });
    // All snapshots now live on the local performance clock (see _onTick).
    const target = renderNowMs - delayMs;
    const players = new Map();
    let match = this.latestMatch;

    findSnapshotWindow(snaps, target, this._snapshotWindow);
    const a = this._snapshotWindow[0];
    const b = this._snapshotWindow[1];

    if (a !== null && b !== null) {
      const oldRows = a !== b ? this._playerIndexes.get(a) : null;
      match = b.match || match;
      const rows = Array.isArray(b.players) ? b.players : [];
      for (let i = 0; i < rows.length; i++) {
        const incoming = rows[i];
        if (!incoming || incoming.id === this.id) continue;
        const prev = oldRows ? oldRows.get(incoming.id) : null;
        // Death/respawn must become visible with their events. Starting a death
        // from the future bracket consumes its one gore burst before the hit's
        // overkill arrives; a future respawn also moves the old corpse too soon.
        if (!prev && incoming.state === 'dead' && target < b.now) continue;
        const cur = prev && prev.state !== incoming.state && target < b.now ? prev : incoming;
        const row = { id: cur.id };
        for (let f = 0; f < PASSTHROUGH_FIELDS.length; f++) {
          const field = PASSTHROUGH_FIELDS[f];
          // Snapshot rows are already recursively frozen. Reusing nested
          // references here avoids cloning loadouts and mode metadata at FPS.
          row[field] = cur[field];
        }
        if (prev) {
          sampleRemoteTransform(prev, cur, target, a.now, b.now, row);
          const stanceT = Math.max(0, Math.min(1, (target - a.now) / Math.max(1, b.now - a.now)));
          row.proneT = (prev.proneT || 0) + ((cur.proneT || 0) - (prev.proneT || 0)) * stanceT;
          row.leanT = (prev.leanT || 0) + ((cur.leanT || 0) - (prev.leanT || 0)) * stanceT;
        } else {
          row.x = cur.x;
          row.y = cur.y;
          row.z = cur.z;
          row.yaw = cur.yaw;
          row.pitch = cur.pitch;
        }
        players.set(cur.id, Object.freeze(row));
      }
    }

    // Effect events have one authoritative source: their owning tick snapshot.
    // A stalled render can miss a whole ring. Deliver recent local confirmations
    // preserved at eviction before draining newer shots and delayed world events.
    const own = [];
    if (this._evictedConfirmations.size) {
      for (const [key, { event, at }] of this._evictedConfirmations) {
        if (renderNowMs - at <= CONFIRMATION_MAX_AGE_MS && !this._drainState.seen.has(key)) {
          this._drainState.seen.add(key);
          own.push(event);
        }
      }
      this._evictedConfirmations.clear();
    }
    drainOwnEventsEarly(snaps, this.id, this._drainState, own);
    const delayed = drainEventsWithDedupe(this.latestSnapshots, target, this._drainState);
    const events = Object.freeze(own.length ? own.concat(delayed) : delayed);
    this.latestEvents = events;
    const generation = this._sessionGeneration;
    for (let i = 0; i < events.length; i++) {
      if (generation !== this._sessionGeneration) break;
      const ev = events[i];
      if (ev && ev.kind) this._emit(ev.kind, ev);
    }
    return { players, events, match };
  }

  // ----- internal message plumbing -----

  _onText(text, acceptWelcome = true, line = this._first) {
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return null; // malformed frame: ignore, keep the socket alive
    }
    if (!msg || typeof msg !== 'object') return null;
    if (line !== this._first && !['tick', 'tfs', 'pong'].includes(msg.t)) return msg.t;
    switch (msg.t) {
      case 'welcome': {
        if (!acceptWelcome) return null;
        const w = immutableWireCopy({
          id: msg.id,
          name: msg.name,
          mapBytes: msg.mapBytes,
          weaponLoadout: msg.weaponLoadout || {},
          mastery: msg.mastery && typeof msg.mastery === 'object' ? msg.mastery : {},
          tickRate: msg.tickRate,
          spawn: msg.spawn && typeof msg.spawn === 'object' ? msg.spawn : null,
          lobby: msg.lobby && typeof msg.lobby === 'object' ? msg.lobby : null,
          gameMode: msg.gameMode,
          map: msg.map,
          phase: msg.phase,
          blockDamage: Array.isArray(msg.blockDamage) ? msg.blockDamage : [],
          ...(Array.isArray(msg.falling) ? { falling: msg.falling } : {}),
        });
        this._lineKey = typeof msg.line === 'string' ? msg.line : null;
        if (this._lineKey) this._messageNumber = 0;
        this.welcome = w;
        this.id = w.id;
        this.mapBytes = w.mapBytes || 0;
        this.tickRate = w.tickRate || 60;
        this._timing.reset(this.tickRate);
        this.spawn = w.spawn;
        this._applyBlockDamage(w.blockDamage, true);
        this._sendNet({ diff: true, ack: this._first.read });
        this._startPing(this.ws, this._sessionGeneration);
        this._emit('welcome', w);
        break;
      }
      case 'lobbyConfig': {
        if (this.latestLobbyState?.phase !== 'waiting' || msg.id !== this.id) break;
        // Replaces the admission welcome, so keep its per-connection career data.
        this._pendingLobbyConfig = immutableWireCopy({ ...msg,
          weaponLoadout: msg.weaponLoadout || this.welcome?.weaponLoadout || {},
          mastery: msg.mastery && typeof msg.mastery === 'object' ? msg.mastery : this.welcome?.mastery || {} });
        // Another world: the ticks before this are void.
        this._resetArenaState();
        break;
      }
      case 'lobbyState': {
        const members = Array.isArray(msg.members)
          ? msg.members.filter((member) => member && typeof member === 'object')
          : [];
        const state = immutableWireCopy({
          code: msg.code,
          host: msg.host,
          phase: msg.phase,
          bots: msg.bots,
          duelKillLimit: msg.duelKillLimit,
          traitorPercent: msg.traitorPercent,
          traitorCount: msg.traitorCount,
          conquestVariant: msg.conquestVariant,
          invasionDifficulty: msg.invasionDifficulty,
          gameMode: msg.gameMode,
          map: msg.map,
          members,
          selfId: this.id,
        });
        this.latestLobbyState = state;
        this._emit('lobby', state);
        break;
      }
      case 'error':
        this._emit('serverError', immutableWireCopy({ msg: msg.msg }));
        break;
      case 'tick':
        this._onTick(msg, line);
        break;
      case 'tfs':
        this._onTitanfallSelf(msg);
        break;
      case 'pings':
        this._emit('pings', immutableWireCopy({ l: msg.l }));
        break;
      case 'scene':
        this._emit('scene', msg);
        break;
      case 'pong': {
        const atMs = now();
        const rttMs = this._timing.resolvePong(msg.nonce, atMs, msg.link);
        // The slower line's answer to the same ping says nothing new.
        if (rttMs !== null || (this._diagnosticsEnabled && !this._second?.up)) this._emit('latency', {
          nonce: msg.nonce, atMs, rttMs,
          server: msg.diagnostics ? immutableWireCopy(msg.diagnostics) : null,
        });
        break;
      }
      case 'chat':
        this._emit('chat', immutableWireCopy({
          id: msg.id,
          name: msg.name,
          text: msg.text,
        }));
        break;
      default:
        break; // unknown types tolerated forward-compatibly
    }
    return msg.t;
  }

  _onTickData(data) {
    const config = this._pendingLobbyConfig;
    if (!config) return;
    this._pendingLobbyConfig = null;
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : Uint8Array.from(data);
    if (bytes.byteLength !== config.mapBytes) {
      this._emit('serverError', { msg: 'Lobby map transfer failed. Please rejoin.' });
      this.close();
      return;
    }
    this.welcome = config;
    this.mapBytes = config.mapBytes;
    this.spawn = config.spawn;
    this._applyBlockDamage(config.blockDamage, true);
    if (this.onMap) this.onMap(bytes);
    this._openSecondLine();
  }

  /**
   * With two lines a snapshot may repeat what the other one brought, come late, or come before
   * something it needs. Returns it without what is known already; null when it brings nothing,
   * or when an earlier tick is still on its way on the first line (which carries all of them).
   */
  _freshTick(msg, line) {
    const covered = Array.isArray(msg.k) ? msg.k.length / 2 : 0, before = msg.n - covered - 1, known = this._tickNumber;
    if (known !== null && msg.n <= known) return null;
    if (line !== this._first && (known === null || before > known)) return null;
    this._tickNumber = msg.n;
    let events = 0, blocks = 0;
    if (known !== null) for (let i = 0; i < Math.min(covered, known - before); i++) { events += msg.k[2 * i]; blocks += msg.k[2 * i + 1]; }
    return events || blocks ? { ...msg, events: msg.events.slice(events), blocks: msg.blocks.slice(blocks) } : msg;
  }

  _onTick(msg, line = this._first) {
    const recvLocal = now();
    line.read++;
    if (recvLocal - line.ackAt >= ACK_GAP_MS && this._sendNet({ [line === this._first ? 'ack' : 'ack2']: line.read }, line)) line.ackAt = recvLocal;
    if (msg.d) {
      if (!line.base) return;
      msg = applyTickDiff(line.base, msg);
    }
    line.base = msg;
    if (Number.isSafeInteger(msg.n)) {
      msg = this._freshTick(msg, line);
      if (!msg) return;
    }
    const step = msg.now - this._tickAt;
    this._tickAt = msg.now;
    // Single-timeline rule: bracket search, blending and event draining live
    // on the local performance clock. The room's fixed-step `msg.now` is
    // mapped into that clock without inheriting packet-arrival compression.
    this._timing.recordArrival(recvLocal, step);

    const rows = Array.isArray(msg.players) ? msg.players : [];
    const serverNow = Number(msg.now);
    const mappedNow = this._timing.mapServerTime(serverNow, recvLocal);
    const snapshot = freezeWire({
      ...msg,
      serverNow: Number.isFinite(serverNow) ? serverNow : null,
      now: mappedNow,
      players: rows.every((row) => row && typeof row === 'object') ? rows : rows.filter((row) => row && typeof row === 'object'),
      match: msg.match && typeof msg.match === 'object' ? msg.match : null,
      recvLocalMs: recvLocal,
      snapSeq: this._snapSeq++,
    });
    this.latestMatch = snapshot.match;
    const { sx: SX, sy: SY, sz: SZ } = getMapDimensions(this.welcome?.map);
    // Terrain replacements invalidate old damage even when a peer omits the
    // corresponding zero row. Apply newer damage after replacements.
    for (const delta of Array.isArray(snapshot.blocks) ? snapshot.blocks : []) {
      const i = delta?.i;
      if (!Number.isInteger(i) || i < 0 || i >= SX * SY * SZ) continue;
      this.blockDamage.delete(`${i % SX},${Math.floor(i / (SX * SZ))},${Math.floor(i / SX) % SZ}`);
    }
    this._applyBlockDamage(snapshot.blockDamage);
    this._playerIndexes.set(snapshot, indexById(snapshot.players));
    this.latestSnapshots.push(snapshot);
    if (this.latestSnapshots.length > RING_LEN) this._retainConfirmations(this.latestSnapshots.shift());
    if (snapshot.units) {
      this.latestUnits = snapshot.units;
      this._emit('units', snapshot.units);
    }
    this._emit('tick', snapshot);
  }

  _retainConfirmations(snapshot) {
    if (snapshot.snapSeq <= this._drainState.snapSeq || this.id == null || !Array.isArray(snapshot.events)) return;
    const baseId = snapshot.snapSeq * INTERP_SPAN;
    for (let i = 0; i < snapshot.events.length; i++) {
      const event = snapshot.events[i];
      if (!event || !isOwnShotConfirmation(event, this.id)) continue;
      const key = eventKey(event, baseId, i);
      if (this._drainState.seen.has(key)) continue;
      this._evictedConfirmations.set(key, { event, at: snapshot.now });
      if (this._evictedConfirmations.size > MAX_EVICTED_CONFIRMATIONS) {
        this._evictedConfirmations.delete(this._evictedConfirmations.keys().next().value);
      }
    }
  }

  _startPing(ws = this.ws, generation = this._sessionGeneration) {
    this._stopPing();
    const sendPing = () => {
      // A queued callback from an old interval must never target its successor.
      if (!ws || this.ws !== ws || this._sessionGeneration !== generation ||
          ws.readyState !== 1) {
        return;
      }
      try {
        const nonce = ++this._pingNonce;
        const sentAt = now();
        this._timing.beginPing(nonce, sentAt);
        const text = JSON.stringify({ t: 'ping', nonce, ...(this._diagnosticsEnabled ? { diagnostics: true } : {}) });
        ws.send(text);
        // The first answer counts, as it does for everything else.
        if (this._second?.up) this._second.ws.send(text);
        if (this._diagnosticsEnabled) this._emit('diagnosticProbe', { nonce, atMs: sentAt });
      } catch { /* socket raced shut; next session re-arms */ }
    };
    sendPing();
    this._pingTimer = setInterval(sendPing, 1500);
    if (typeof this._pingTimer.unref === 'function') this._pingTimer.unref();
  }

  _stopPing() {
    if (this._pingTimer !== null) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
  }
}


/** Player-row lookup by id for the interpolation source snapshot. */
const indexById = (rows) => {
  const map = new Map();
  if (!Array.isArray(rows)) return map;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row && row.id !== undefined) map.set(row.id, row);
  }
  return map;
};
