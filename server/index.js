// voxel-blitz entrypoint: one HTTP port serving /public statically and hosting
// the authoritative game WebSocket. `node server/index.js` (PORT env, default 8070).
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { CareerService } from './career.js';
import { RecordService } from './records.js';
import { careerLevel } from '../shared/career.js';
import { allowedWeaponLoadout } from './weapon-loadouts.js';
import { masteryView } from './persistence/career-profile.js';
import { AccountService } from './accounts.js';
import { PostgresStore } from './persistence/postgres.js';
import { WebSocketServer, WebSocket } from 'ws';
import { staticHandler, setBuildInfo } from './static.js';
import { buildInfo } from './version.js';
import { LobbyManager } from './lobby.js';
import { updateGate } from './update-gate.js';
import { ServerDiagnostics } from './diagnostics.js';
import { createMapState, getMapDimensions } from '../shared/worlddata.js';
import { MAP_IDS } from '../shared/modes.js';
import { isBattlefieldMap, BATTLEFIELD_INFO, BATTLEFIELD_MAP_IDS } from '../shared/world/battlefields.js';
import { warmStructureTemplates } from './sim/structure.js';
import { afterRoomTick } from './game.js';
import { prepareBattlefield, prepareBattlefieldAsync, warmConquestRoom, warmGroundGrids } from './boot-warmup.js';
import { coalesceTick, linkMeasured, resetHeldTicks, tickSent, tickSettled, ticksRead } from './protocol/tick-backlog.js';
import { offerTick, openSide, sideWaits, takeCopies, tickNumber } from './protocol/tick-lines.js';
import { serializeTick, tickTextFor } from './protocol/snapshot.js';
import { SNAPSHOT_RATES } from '../shared/networking.js';
import { QUICK_PLAY } from '../shared/quick-play.js';
import { TICK_MS, parseAdmissionFrame, parseBuyFrame, parseConquestIntent, parsePing, parseTitanfallIntent, sanitizeName } from './protocol/admission.js';

const MAX_CONNECTIONS = 256;
// Each player may hold a second socket (protocol/tick-lines.js).
const MAX_SOCKETS = MAX_CONNECTIONS * 2;
const MAX_MESSAGE_BYTES = 64 * 1024;
const MAX_MESSAGES_PER_SECOND = 180;
// What a stalled line brings at once when it recovers: the game went on for a while on the other one.
const MESSAGE_BURST = 900;
// Allow two complete mega-battlefield replacements plus snapshots during host edits.
const MAX_QUEUED_BYTES = 12 * 1024 * 1024;
// Server-initiated closes that a rejoin would only repeat (bad join, ban, stale page).
const KICK_CLOSE_CODES = new Set([4002, 4003, 4010]);
// Battlefields prepared when a lobby first asks for them instead of at boot.
const ON_DEMAND_BATTLEFIELDS = Object.freeze(['longwatch']);
// Consecutive snapshots repeat almost every byte, so a per-connection deflate
// context (window >= one full 20 kB snapshot) shrinks them 20-40x. Less data on
// the wire keeps home and mobile uplinks free of queueing delay, which is what
// players see as ping. Diffs between ticks (snapshot.js) are often under 1 kB and
// still shrink to a third. Small frames (pings) skip zlib entirely.
const COMPRESSION = {
  threshold: 300,
  serverNoContextTakeover: false,
  clientNoContextTakeover: false,
  serverMaxWindowBits: 15,
  zlibDeflateOptions: { level: 1, memLevel: 8 },
  zlibInflateOptions: { chunkSize: 16 * 1024 },
  concurrencyLimit: 16,
};

// One flaky socket must never take the arena down: log and keep serving.
process.on('uncaughtException', (err) => {
  console.error('[voxel-blitz] uncaught:', err && err.stack || err);
});
process.on('unhandledRejection', (err) => {
  console.error('[voxel-blitz] unhandled rejection:', err && err.stack || err);
});

function resolvePort() {
  const v = Number.parseInt(process.env.PORT, 10);
  return Number.isInteger(v) && v >= 0 && v <= 65535 ? v : 8070;
}

async function main() {
  const port = resolvePort();

  const clients = new Map();   // id -> connection metadata
  const lineKeys = new Map();  // key from the welcome -> the client that may open a second line
  const diagnostics = new ServerDiagnostics();
  const persistence = process.env.VB_PERSISTENCE || (process.env.DATABASE_URL ? 'postgres' : 'file');
  if (!['postgres', 'file'].includes(persistence)) throw new Error('VB_PERSISTENCE must be postgres or file');
  if (persistence === 'file') console.warn('[persistence] legacy JSON storage active; configure PostgreSQL and run db:import-json to migrate existing progress');
  const store = persistence === 'postgres' ? await PostgresStore.open({ onLost() {
    console.error('[persistence] database connection and writer lease lost; restart required');
    process.exit(1);
  } }) : null;
  const accounts = await AccountService.create({ store,
    onRegistering(req) { return career.prepareGuest(req); },
    async onRegistered(req, user, context) {
      const adopted = await career.adoptGuest(req, user, context);
      if (adopted && context?.guest) records.adopt(context.guest, `account:${user.id}`);
      return adopted;
    },
  });
  const career = await CareerService.create({ accounts, store });
  const records = await RecordService.create({ store });
  career.invasion.onWave = (client, wave) => records.wave(client, wave);
  /** The careers in the caller's lobby or match, or null outside one. */
  const lobbyOf = profileId => {
    const room = profileId && [...clients.values()].find(c => c.room && c.profileId === profileId)?.room;
    return room ? [...clients.values()].filter(c => c.room === room && c.profileId).map(c => c.profileId) : null;
  };
  const recordAccess = {
    identify: (req, res) => (res ? career.identityOrGuest(req, res) : career.identity(req)),
    accountName: req => accounts.identity(req)?.username,
    lobbyOf,
  };
  let connCounter = 0;

  // Server-side drops name their cause once, so a reconnect loop can be traced.
  function terminateClient(c, reason = 'terminated') {
    // Losing the second line costs nothing: the first one carries everything it held.
    if (c.owner) { closeSide(c.owner); return; }
    if (!c.dropReason) {
      c.dropReason = reason;
      console.warn(`[voxel-blitz] dropping ${c.id} (${c.room?.code || 'no room'}): ${reason}, queued ${c.ws.bufferedAmount} B`);
    }
    try { c.ws.terminate(); } catch { /* already down */ }
  }

  function closeSide(c) {
    const side = c.side;
    if (!side) return;
    c.side = null;
    try { side.ws.terminate(); } catch { /* already down */ }
  }

  function closeClient(c, code, reason) {
    try { c.ws.close(code, reason); } catch { /* already down */ }
  }

  function sendFrame(c, payload, settled = null) {
    const ws = c.ws;
    if (ws.readyState !== WebSocket.OPEN) return false;
    // A binary frame is a map: deltas held for the previous world are void.
    if (typeof payload !== 'string') resetHeldTicks(c);
    const frameBytes = typeof payload === 'string'
      ? Buffer.byteLength(payload)
      : payload.byteLength;
    if (!Number.isFinite(frameBytes) ||
        ws.bufferedAmount + frameBytes > MAX_QUEUED_BYTES) {
      terminateClient(c, Number.isFinite(frameBytes) ? 'send queue full' : 'unsendable frame');
      return false;
    }
    try {
      ws.send(payload, (err) => {
        settled?.(c);
        // A peer that closed mid-compression is a normal disconnect, not a drop.
        if (err && ws.readyState === WebSocket.OPEN) terminateClient(c, `send failed: ${err.message}`);
      });
      return true;
    } catch (err) {
      terminateClient(c, `send threw: ${err?.message}`);
      return false;
    }
  }

  // One tick snapshot reaches every member of a room; serialize it once per
  // snapshot its recipients were sent before (null: in full). Each recipient's
  // text differs only in its own row, which keeps the owner-only fields
  // stripped from everyone else's (snapshot.js OWNER_ONLY_FIELDS).
  const payloadCache = new WeakMap();
  // The scene of the match is one large message for the whole room.
  const sceneTexts = new WeakMap();
  const IN_FULL = {};

  function tickText(c, tick) {
    const before = c.tickDiffs ? c.lastTick ?? null : null;
    let variants = payloadCache.get(tick);
    // Weak here too, or every tick would keep the one before it alive.
    if (!variants) payloadCache.set(tick, variants = new WeakMap());
    let serialized = variants.get(before ?? IN_FULL);
    if (!serialized) variants.set(before ?? IN_FULL, serialized = serializeTick(tick, before));
    const text = tickTextFor(serialized, c.id);
    if (c.tickDiffs) c.lastTick = tick;
    return text;
  }

  function sendTick(c, tick, source) {
    // A client with a second line: from its next clean tick on, both lines are numbered.
    if (c.side && !c.numbered && !c.heldTick) c.numbered = true;
    // A client that is behind skips this one; its deltas ride along with the
    // next snapshot sent.
    let line = c, out = tick;
    if (c.numbered) {
      const offer = offerTick(c, tick, tickNumber(c.room, source));
      line = offer?.line ?? null;
      out = offer?.tick ?? null;
    } else if (c.ws.readyState === WebSocket.OPEN) out = coalesceTick(c, tick);
    c.lastLine = out && line;
    if (c.side?.heldTick?.bytes > MAX_QUEUED_BYTES) closeSide(c);
    // Held edits have not reached ws.bufferedAmount yet. If even the
    // deltas exceed a sendable frame, reconnect for a fresh map rather
    // than growing the queue or silently discarding part of the world.
    if (c.heldTick?.bytes > MAX_QUEUED_BYTES) {
      const heldBytes = c.heldTick.bytes;
      resetHeldTicks(c);
      terminateClient(c, `send queue full (${heldBytes} B held)`);
      return false;
    }
    if (out === null) return true;
    let text;
    try { text = tickText(line, out); } catch { return false; }
    tickSent(line);
    if (sendFrame(line, text, tickSettled)) return true;
    tickSettled(line);
    return false;
  }

  // `source` is the authoritative tick behind a per-recipient view (TTT hides
  // kill events from players); rewards are always observed on the full tick.
  function sendJson(c, obj, source = obj) {
    try {
      // Session revocation affects existing sockets immediately. A guest can
      // keep playing, but an old login or claimed guest token earns no XP.
      career.refreshClientIdentity(c);
      obj = career.decorateSnapshot(obj, clients);
      const saving = career.observe(c, source);
      records.observe(c, source);
      // File persistence returns the updated profile; PostgreSQL returns a promise.
      saving?.catch?.(error => {
        if (!c.careerErrorLogged) console.error('[career] reward save failed:', error.message);
        c.careerErrorLogged = true;
      });
    } catch (error) {
      // Storage trouble must never interrupt the simulation's outgoing frames.
      if (!c.careerErrorLogged) console.error('[career] reward failed:', error.message);
      c.careerErrorLogged = true;
    }
    if (obj.t === 'welcome' || obj.t === 'lobbyConfig') {
      // Another world: nothing held back counts any more, its first snapshot is sent in full,
      // and the client opens its second line again once it has the map.
      resetHeldTicks(c);
      c.lastTick = null;
      closeSide(c);
      if (obj.t === 'welcome') lineKeys.set(obj.line = c.lineKey = randomBytes(12).toString('hex'), c);
    }
    if (obj.t === 'tick') return sendTick(c, obj, source);
    // Titanfall's self frame belongs to the tick before it: it follows on the same line, or is skipped along with it.
    if (obj.t === 'tfs') {
      if (c.lastLine === null) return true;
      if (c.lastLine) c = c.lastLine;
    }
    // The match begins or ends with this frame; no snapshot may overtake it on the other line.
    if (obj.t === 'lobbyState' && obj.phase !== c.phaseSent) { c.phaseSent = obj.phase; sideWaits(c); }
    if (obj.t === 'scene' && !sceneTexts.has(obj)) sceneTexts.set(obj, JSON.stringify(obj));
    try { return sendFrame(c, sceneTexts.get(obj) ?? JSON.stringify(obj)); } catch { return false; }
  }

  const manager = new LobbyManager({
    sendJson,
    sendFrame,
    closeClient,
    tickMs: TICK_MS,
    prepareMap: id => mapPreparation(id),
  });

  const build = buildInfo();
  setBuildInfo(build);
  console.log(`[voxel-blitz] build ${build.label}`);
  const server = http.createServer(async (req, res) => {
    try {
      try {
        if (decodeURIComponent(req.url || '/').includes('\0')) throw new URIError('NUL');
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ t: 'error', msg: 'bad request' }));
        return;
      }
      const route = (req.url || '').split('?')[0];
      if (route === '/api/ping' && req.method === 'GET') {
        diagnostics.answerPing(res);
        return;
      }
      if (route === '/api/bootstrap') {
        if (req.method !== 'GET') {
          res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }
        let account = null;
        let keybindings = null;
        let careerPayload = null;
        try {
          account = await accounts.readAccountView(req);
          keybindings = accounts.readKeybindingsView(req);
        } catch {
          account = null;
          keybindings = null;
        }
        try {
          careerPayload = await career.readCareerView(req, res, { useCache: true });
        } catch {
          careerPayload = null;
        }
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(JSON.stringify({ version: build, account, career: careerPayload, keybindings }));
        return;
      }
      if (await accounts.handleHttp(req, res)) return;
      if (await career.handleHttp(req, res)) return;
      if (await records.handleHttp(req, res, recordAccess)) return;
      if (route === '/healthz' && req.method === 'GET') {
        // `healthy` already covers a lost writer and a failed reward save.
        const healthy = !store || store.healthy;
        const status = healthy ? 'ok' : store.rewardError ? 'saving failed' : store.active ? 'saving delayed' : 'unavailable';
        res.writeHead(healthy ? 200 : 503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ status, persistence, version: build.version, build: build.build }));
        return;
      }
      if (route === '/api/version' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(build));
        return;
      }
      if (route === '/api/lobbies' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ lobbies: manager.list(), quick: manager.quickPlayers() }));
        return;
      }
      // Pass the original target through: staticHandler owns decoding and root
      // validation. Decoding it here as well can turn encoded filenames into paths.
      if (await staticHandler(req, res)) return;
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ t: 'error', msg: 'not found' }));
    } catch (err) {
      console.error('[voxel-blitz] http error:', err.message);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
      if (!res.writableEnded) res.end(JSON.stringify({ t: 'error', msg: 'internal error' }));
    }
  });
  // Keep upstream HTTP/1.1 sockets alive longer than typical 60 s reverse-proxy pools.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  const updates = updateGate(process.env.VB_UPDATE_SOCKET,
    () => shuttingDown || manager.rooms.size > 0 || wss.clients.size > 0);
  const wss = new WebSocketServer({
    server,
    maxPayload: MAX_MESSAGE_BYTES,
    perMessageDeflate: COMPRESSION,
    verifyClient: (info, accept) => {
      if (updates.draining()) {
        accept(false, 503, 'Server updating, retry shortly');
        return;
      }
      // Browser sockets share account cookies, so only our own page may open
      // them. Headless protocol clients without an Origin remain supported.
      const origin = info.req.headers.origin;
      if (origin) {
        try {
          const source = new URL(origin);
          if (!['http:', 'https:'].includes(source.protocol) || source.host !== info.req.headers.host) {
            accept(false, 403, 'Origin not allowed'); return;
          }
        } catch { accept(false, 403, 'Origin not allowed'); return; }
      }
      if (wss.clients.size >= MAX_SOCKETS) {
        accept(false, 503, 'Arena full');
        return;
      }
      accept(true);
    },
  });
  wss.on('connection', (ws, req) => {
    // Defense in depth for custom WebSocketServer implementations that skip
    // verifyClient; reject before allocating arena metadata or a player id.
    if (clients.size >= MAX_CONNECTIONS) {
      try { ws.close(1013, 'arena full'); } catch { /* already down */ }
      return;
    }

    const n = ++connCounter;
    const id = 'p' + n + '_' + Math.random().toString(36).slice(2, 8);
    let admittedProfileId = null;
    try { admittedProfileId = career.identity(req); }
    catch (error) { console.error('[career] player profile unavailable:', error.message); }
    const meta = {
      id,
      ws,
      joined: false,
      authRequest: { headers: { cookie: req.headers.cookie } },
      remoteAddress: req.socket?.remoteAddress || 'unknown',
      admittedProfileId,
      profileId: admittedProfileId,
      alive: true,
      messageTokens: MESSAGE_BURST,
      messageRefillAt: Date.now(),
      rateLimited: false,
    };
    clients.set(id, meta);
    // Load once on admission; HTTP equipment changes and accepted rewards keep
    // the server-owned cosmetic cache fresh without database reads in ticks.
    if (admittedProfileId) Promise.resolve().then(() => career.readProfile(admittedProfileId)).catch(error => {
      career.loadouts.delete(admittedProfileId);
      console.error('[career] cosmetic profile unavailable:', error.message);
    });

    // `owner` is this client; `line` is it, or its second line once this socket turned out to be one.
    let owner = meta, line = meta;
    ws.on('pong', (payload) => {
      line.alive = true;
      if (line.pingSentAt != null && payload.toString() === line.pingPayload) {
        const at = performance.now(), player = owner.room?.engine?.entities.get(owner.id);
        line.roundTrip = Math.max(0, Math.round(at - line.pingSentAt));
        linkMeasured(line, line.roundTrip);
        line.pingSentAt = null;
        // What a player waits is the faster line.
        owner.ping = Math.min(owner.roundTrip ?? Infinity, owner.side?.roundTrip ?? Infinity);
        owner.pingMeasuredAt = at;
        owner.pingSequence = (owner.pingSequence || 0) + 1;
        if (player) player.ping = owner.ping;
        manager.updatePing(owner);
      }
    });
    ws.on('error', () => { /* 'close' always follows */ });

    const joinTimer = setTimeout(() => {
      if (!meta.joined) {
        try { ws.close(4008, 'join timeout'); } catch { /* already down */ }
      }
    }, 10000);
    ws.on('message', async (data, isBinary) => {
      if (meta.rateLimited || ws.readyState !== WebSocket.OPEN) return;
      const now = Date.now();
      const elapsed = now - meta.messageRefillAt;
      meta.messageTokens = elapsed < 0
        ? MESSAGE_BURST
        : Math.min(
          MESSAGE_BURST,
          meta.messageTokens + elapsed * MAX_MESSAGES_PER_SECOND / 1000,
        );
      meta.messageRefillAt = now;
      if (meta.messageTokens < 1) {
        meta.rateLimited = true;
        try { ws.close(4009, 'message rate exceeded'); } catch { /* already down */ }
        return;
      }
      meta.messageTokens--;

      if (!meta.joined) {
        if (meta.admitting) return;
        if (isBinary) return;                       // binaries from clients are ignored
        let msg;
        try { msg = JSON.parse(data.toString('utf8')); } catch { msg = null; }
        if (msg?.t === 'line') { becomeSecondLine(msg); return; }

        const admission = parseAdmissionFrame(msg);
        if (!admission) {
          let error = 'invalid join';
          if (msg && typeof msg === 'object') {
            if (msg.t === 'create') {
              error = 'Malformed lobby creation request';
            } else if (msg.t === 'join') {
              error = Object.prototype.hasOwnProperty.call(msg, 'lobby')
                ? 'Malformed lobby join request'
                : 'Malformed quick-play request';
            }
          }
          sendJson(meta, { t: 'error', msg: error });
          closeClient(meta, 4002, 'bad join');
          return;
        }

        const name = accounts.identity(req)?.username || sanitizeName(admission.name, n);
        let admitted = false;
        meta.admitting = true;
        try {
          // Career outages must not prevent gameplay; both peers receive factory gear.
          let profile = null;
          try {
            const profileId = career.identity(req);
            if (profileId) profile = await career.readProfile(profileId);
            if (career.identity(req) !== profileId) profile = null;
          } catch { profile = null; }
          meta.weaponLoadout = allowedWeaponLoadout(profile);
          // V3 map frames for clients with a map cache (lobby.js mapFrameFor).
          meta.mapCache = admission.mapCache ? [...admission.mapCache] : null;
          // Conquest wire contract of the tab's code (0 = a tab from before the check).
          meta.clientContract = admission.contract ?? 0;
          // Titanfall wire contract of the tab's code (0 = a tab from before titanfall).
          meta.clientTitanfall = admission.titanfall ?? 0;
          meta.mapVote = admission.mapVote === true;
          meta.mastery = masteryView(profile?.mastery);
          // Authoritative level for the Conquest kit unlocks (guests without a career are level 1).
          meta.careerLevel = profile ? careerLevel(profile.xp) : 1;
          // Career XP for the Conquest result screen's level bar (null: a guest without a career).
          meta.careerXp = profile && Number.isFinite(profile.xp) ? profile.xp : null;
          if (admission.kind === 'quick') {
            const preparing = QUICK_PLAY[admission.quick].maps.map(mapPreparation).find(Boolean);
            if (preparing) {
              clearTimeout(joinTimer);
              await preparing;
            }
            admitted = manager.quickPlay(meta, name, admission.bots, admission.quick);
          } else if (admission.kind === 'create') {
            const preparing = mapPreparation(admission.map);
            if (preparing) {
              clearTimeout(joinTimer); // create() admits or closes the socket itself
              await preparing;
            }
            admitted = await manager.create(
              meta,
              name,
              admission.bots,
              admission.gameMode,
              admission.map,
              admission.password,
              admission.directStart,
            );
          } else {
            admitted = await manager.join(meta, name, admission.lobby, admission.password);
          }
        } catch (err) {
          console.error('[voxel-blitz] join failed for', id, err.message);
          try { manager.leave(meta); } catch { /* retain original failure */ }
          closeClient(meta, 1011, 'internal error');
          return;
        } finally {
          meta.admitting = false;
        }

        if (admitted) clearTimeout(joinTimer);
        return;
      }

      if (isBinary) return;                         // binaries from clients are ignored
      let msg;
      try { msg = JSON.parse(data.toString('utf8')); } catch { return; }
      if (!msg || typeof msg.t !== 'string') return;

      // Snapshots read so far, on the first line and on the second.
      if (msg.ack !== undefined) ticksRead(owner, msg.ack);
      if (msg.ack2 !== undefined && owner.side) ticksRead(owner.side, msg.ack2);
      // How this client takes its snapshots: as diffs, at a rate.
      if (msg.t === 'net') {
        if (msg.diff === true) owner.tickDiffs = true;
        if (SNAPSHOT_RATES.includes(msg.hz)) owner.snapshotHz = msg.hz;
        return;
      }
      if (msg.t === 'ping') { answerPing(msg); return; }
      const { u, ...message } = msg;
      for (const copy of takeCopies(owner, line, u, message)) owner.take(copy);
    });

    // The key came with the welcome of a client that is in a room: this socket is its second line.
    function becomeSecondLine(msg) {
      clearTimeout(joinTimer);
      clients.delete(id);
      const target = typeof msg.key === 'string' ? lineKeys.get(msg.key) : null;
      if (!target || target.closed || !target.joined) {
        closeClient(meta, 4011, 'no such game');
        return;
      }
      meta.joined = true;
      closeSide(target);
      owner = target;
      line = Object.assign(openSide(target, ws), { owner: target });
      sendFrame(line, '{"t":"line"}');
    }

    function answerPing(msg) {
      if (!Number.isSafeInteger(msg.nonce)) return;
      // `link`: the round trip the browser's network stack answers by itself.
      const pong = { t: 'pong', nonce: msg.nonce, ...(line.roundTrip != null ? { link: line.roundTrip } : {}) };
      const at = performance.now();
      if (msg.diagnostics === true && (owner.lastDiagnosticsAt == null || at - owner.lastDiagnosticsAt >= 1000)) {
        owner.lastDiagnostics = { nonce: msg.nonce, read: diagnostics.read(owner, at) };
        owner.lastDiagnosticsAt = at;
      }
      // A ping comes on both lines, and either answer may be the first.
      if (msg.diagnostics === true && owner.lastDiagnostics.nonce === msg.nonce) pong.diagnostics = owner.lastDiagnostics.read;
      sendFrame(line, JSON.stringify(pong));
      if (line.pingSentAt == null) {
        line.pingSentAt = performance.now();
        line.pingPayload = String(msg.nonce);
        ws.ping(line.pingPayload);
      }
    }

    /** A gameplay message of this client, whichever line brought it. */
    meta.take = (msg) => {
      // A host switching the lobby to a map that is not prepared yet waits for it,
      // and this client's later messages (a START) keep their place behind it.
      const preparing = meta.mapWait
        ?? (msg.t === 'configure' && meta.room?.phase === 'waiting' && meta.room.host === id ? mapPreparation(msg.map) : null);
      if (preparing) {
        const held = meta.mapWait = preparing.then(() => {
          if (meta.mapWait === held) meta.mapWait = null;
          if (!meta.closed) handleMessage(msg);
        });
        return;
      }
      handleMessage(msg);
    };

    function handleMessage(msg) {
      try {
        if (msg.t === 'configure') {
          manager.configure(meta, msg);
          return;
        }
        if (msg.t === 'botDifficulty') {
          manager.setBotDifficulty(meta, msg.id, msg.difficulty);
          return;
        }
        if (msg.t === 'team') {
          manager.setTeam(meta, msg.id, msg.team);
          return;
        }
        if (msg.t === 'ready') {
          manager.ready(meta, msg.value);
          return;
        }
        if (msg.t === 'start') {
          manager.start(meta);
          return;
        }
        if (msg.t === 'continue') {
          manager.approveContinuation(meta, msg.roundId, msg.map);
          return;
        }
        if (msg.t === 'input') {
          manager.input(meta, msg);
          return;
        }
        if (msg.t === 'buy') {
          manager.buy(meta, parseBuyFrame(msg));
          return;
        }
        if (msg.t === 'conquest') {
          manager.conquest(meta, parseConquestIntent(msg));
          return;
        }
        if (msg.t === 'teamPing') {
          manager.teamPing(meta, parsePing(msg));
          return;
        }
        if (msg.t === 'titanfall') {
          manager.titanfall(meta, parseTitanfallIntent(msg));
          return;
        }
        if (msg.t === 'chat') manager.chat(meta, msg.text);
      } catch { /* malformed game traffic must not kill sockets */ }
    }

    ws.on('close', (code, reason) => {
      if (owner !== meta) {
        if (owner.side === line) owner.side = null;
        return;
      }
      meta.closed = true;
      lineKeys.delete(meta.lineKey);
      closeSide(meta);
      clearTimeout(joinTimer);
      const room = meta.room?.code;
      // 1000/1001 are a normal goodbye or a closed tab; anything else is worth tracing.
      if (room && meta.joined && !meta.dropReason && code !== 1000 && code !== 1001) {
        console.warn(`[voxel-blitz] ${id} (${room}) disconnected: code ${code}${reason?.length ? ` ${reason}` : ''}`);
      }
      try {
        career.detachClient(meta);
        // Only a deliberate client goodbye (1000) or a kick closes the room for good;
        // every other drop leaves the 30 s window in which the player can rejoin.
        manager.leave(meta, { reconnectable: code !== 1000 && !KICK_CLOSE_CODES.has(code) });
      } catch (err) {
        console.error('[voxel-blitz] lobby leave:', err.message);
      }
      clients.delete(id);
    });
  });

  // Terminate silently-dead sockets every 30 s.
  const heartbeat = setInterval(() => {
    for (const c of clients.values()) {
      if (!c.alive) { terminateClient(c, 'heartbeat timeout (no pong in 30 s)'); continue; }
      c.alive = false;
      try { c.ws.ping(); } catch { terminateClient(c, 'heartbeat ping failed'); }
      if (!c.side) continue;
      if (!c.side.alive) { closeSide(c); continue; }
      c.side.alive = false;
      try { c.side.ws.ping(); } catch { closeSide(c); }
    }
  }, 30000);
  heartbeat.unref();

  // Frontier's template, metadata, wire bytes, surface graph, road graph and
  // cover sets are built on first use (~0.8 s of synchronous work). Build them
  // before accepting players, so the first Conquest room does not stall every
  // match (server/boot-warmup.js).
  const structural = process.env.VOXEL_STRUCTURAL !== '0';
  const logPrepared = (id, { total, cover, field }) => {
    console.log(`[voxel-blitz] ${BATTLEFIELD_INFO[id]?.name ?? id} prepared in ${Math.round(total)} ms (cover sets ${Math.round(cover)} ms`
      + (structural ? `, structure field ${Math.round(field)} ms)` : ')'));
  };
  const prepareBattlefieldLogged = (id) => logPrepared(id, prepareBattlefield(id, { structural }));
  prepareBattlefieldLogged('frontier');
  // Then one throwaway Frontier room with bots, stepped a second (~0.1 s here),
  // so the first player's room does not run its first tick cold: 16-22 ms,
  // about 4x a later room's (VOXEL_ROOM_WARM=0 skips it). It warms Redrock's too.
  if (process.env.VOXEL_ROOM_WARM !== '0') {
    try {
      const { total, first } = warmConquestRoom('frontier');
      console.log(`[voxel-blitz] Conquest tick warmed in ${Math.round(total)} ms (cold first tick ${first.toFixed(1)} ms)`);
    } catch (err) { console.error('[voxel-blitz] Conquest tick warm-up failed:', err); }
  }

  let shuttingDown = false;
  let secondaryWarmTimer = null;
  let postListenWarmTimer = null;
  // The Invasion map's template and caches hold ~45 MB for the life of the process,
  // so they are built for the first lobby that asks for the map: in stages, so
  // running matches keep ticking instead of waiting ~1 s (4 s on the production host).
  const onDemand = new Map();  // id -> its running preparation, null once done
  /** The preparation to wait for before a room is built on `id`, or null. */
  function mapPreparation(id) {
    if (!ON_DEMAND_BATTLEFIELDS.includes(id)) return null;
    if (!onDemand.has(id)) {
      onDemand.set(id, prepareBattlefieldAsync(id, { structural, isCancelled: () => shuttingDown })
        .then((timings) => { if (timings) logPrepared(id, timings); })
        // After a failure the room builds what is missing itself.
        .catch((err) => console.error(`[voxel-blitz] ${BATTLEFIELD_INFO[id]?.name ?? id} prepare failed:`, err))
        .then(() => { onDemand.set(id, null); }));
    }
    return onDemand.get(id);
  }
  // Opt-in local play and isolated captures must not expose a debug room on the LAN.
  server.listen(port, process.env.VB_LOOPBACK === '1' ? '127.0.0.1' : undefined, () => {
    const address = server.address();
    const boundPort = address && typeof address === 'object' ? address.port : port;
    console.log(`voxel-blitz listening on :${boundPort}`);
    // Defer unsliced work on secondary battlefields until there are no rooms.
    // Explicit map selection still builds a cold map on demand.
    if (process.env.VOXEL_BATTLEFIELD_WARM !== '0') {
      const secondary = BATTLEFIELD_MAP_IDS.filter(id => id !== 'frontier' && !ON_DEMAND_BATTLEFIELDS.includes(id));
      secondaryWarmTimer = setTimeout(async () => {
        secondaryWarmTimer = null;
        for (const id of secondary) {
          if (shuttingDown) break;
          try {
            const timings = await prepareBattlefieldAsync(id, {
              structural,
              isBusy: () => manager.rooms.size > 0,
              schedule: afterRoomTick,
              isCancelled: () => shuttingDown,
            });
            if (timings) logPrepared(id, timings);
          } catch (err) {
            console.error(`[voxel-blitz] ${BATTLEFIELD_INFO[id]?.name ?? id} prepare failed:`, err);
          }
        }
      }, 1500);
      secondaryWarmTimer.unref();
    }
    // Defer lazy-map structure template & nav grid warming past the initial listen
    // grace window so the first cold HTTP requests right after startup never stall
    // behind synchronous template generation.
    const startedAfterListen = performance.now();
    postListenWarmTimer = setTimeout(() => {
      postListenWarmTimer = null;
      if (shuttingDown) return;
      // The other maps' structural template fields (2-50 ms each), smallest first,
      // in slices of at most 2 ms run right after a room tick (or at once while no
      // room ticks), so no running room waits for one and no first room on a map
      // builds its field inside its creation.
      if (structural && process.env.VOXEL_STRUCTURE_WARM !== '0') {
        const volume = (id) => { const d = getMapDimensions(id); return d.sx * d.sy * d.sz; };
        const maps = MAP_IDS.filter(id => !isBattlefieldMap(id)).sort((a, b) => volume(a) - volume(b));
        void warmStructureTemplates(maps.map(id => () => createMapState(id)), {
          schedule: afterRoomTick, sliceMs: 2,
        }).then((timings) => {
          const failed = timings.filter(row => row.error);
          console.log(`[voxel-blitz] structure templates warmed: ${timings.length - failed.length} maps by ${Math.round(performance.now() - startedAfterListen)} ms`
            + ` after listening (work ${Math.round(timings.reduce((sum, row) => sum + row.ms, 0))} ms in ${timings.reduce((sum, row) => sum + row.slices, 0)}`
            + ` slices, longest slice ${(Math.max(0, ...timings.map(row => row.longest))).toFixed(1)} ms)`);
          for (const row of failed) console.error('[voxel-blitz] structure template warm failed:', row.error);
        });
      }
      // The bots' ground grids of the flat-floor maps, the same way: the first bot
      // room on Harbor, Canyon, Depot, Ashfall or Waterworld copies its grid instead
      // of sweeping it (20-60 ms) inside its first tick.
      if (process.env.VOXEL_NAV_WARM !== '0') {
        void warmGroundGrids(undefined, { schedule: afterRoomTick, sliceMs: 2 }).then((timings) => {
          const built = timings.filter(row => row.built && !row.error), failed = timings.filter(row => row.error);
          console.log(`[voxel-blitz] ground grids warmed: ${built.length} maps by ${Math.round(performance.now() - startedAfterListen)} ms`
            + ` after listening (work ${Math.round(timings.reduce((sum, row) => sum + row.ms, 0))} ms,`
            + ` longest slice ${(Math.max(0, ...timings.map(row => row.longest))).toFixed(1)} ms)`);
          for (const row of failed) console.error(`[voxel-blitz] ground grid warm failed (${row.label}):`, row.error);
        });
      }
    }, 1500);
    postListenWarmTimer.unref();
  });
  server.on('error', (err) => {
    console.error('[voxel-blitz] server error:', err.message);
    process.exit(1);
  });

  const shutdown = async (sig) => {
    if (shuttingDown) return;
    shuttingDown = true;
    updates.close();
    clearTimeout(secondaryWarmTimer);
    clearTimeout(postListenWarmTimer);
    console.log(`\n[voxel-blitz] ${sig} received, shutting down`);
    clearInterval(heartbeat);
    diagnostics.dispose();
    try { manager.stop(); } catch (err) { console.error('[voxel-blitz] lobby stop:', err.message); }
    for (const c of clients.values()) {
      try { c.ws.close(1001, 'server shutdown'); } catch { /* gone */ }
    }
    wss.close(() => {});
    const stopped = new Promise(resolve => server.close(resolve));
    const deadline = setTimeout(() => { console.error('[persistence] shutdown timed out'); process.exit(1); }, 10000);
    deadline.unref();
    try {
      await accounts.dispose();
      await career.dispose();
      await records.dispose();
      await store?.close();
      await stopped;
      clearTimeout(deadline);
      process.exit(0);
    } catch { console.error('[persistence] shutdown save failed'); process.exit(1); }
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[voxel-blitz] fatal:', err && err.stack ? err.stack : err);
  process.exit(1);
});
