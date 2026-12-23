import { MAP_LABELS, MAP_PREVIEWS, modeLabelFor } from '../ui/menu-constants.js';
import { MAX_BOTS } from '../../../shared/lobby-limits.js';
import { mapCache } from '../engine/map-cache.js';
import { loadCssChunk } from '../boot/asset-url.js';
import { DEFAULT_QUICK_PLAY, isQuickPlayId } from '../../../shared/quick-play.js';

let cachedGetMapMeta = null;
const loadGetMapMeta = () => cachedGetMapMeta
  ? Promise.resolve(cachedGetMapMeta)
  : import('../../../shared/worlddata.js').then((m) => (cachedGetMapMeta = m.getMapMeta));

/** Join timeline marks (see tools/conquest-join-profile.mjs). */
const joinMark = (stage) => { try { performance.mark(`vb:join:${stage}`); } catch { /* no User Timing */ } };

/** Close codes that end a rejoin for good (bad join, refused, lobby gone, lobby full, stale page). */
const REJOIN_REFUSED = Object.freeze({
  4002: () => 'Could not reconnect: the server refused the request.',
  4003: () => 'Could not reconnect: the lobby refused this player.',
  4004: (code) => `Lobby ${code} has closed. Start or join a new match.`,
  4005: (code) => `Could not reconnect: lobby ${code} is full.`,
  // The lobby switched to Conquest while this tab was away and its code is too old for it.
  4010: (code) => `Voxel Blitz was updated. Reload the page to rejoin lobby ${code}.`,
});

/**
 * Owns admission attempts, their NetClient, and lobby presentation.
 * The Session facade supplies the small set of lifecycle transitions that cross
 * into live play; no gameplay resource is owned here.
 */
export class PregameFlow {
  constructor({
    hud,
    loading = null,
    makeNet,
    getPhase,
    setPhase,
    isTornDown,
    unlockAudio,
    connectUrl,
    closeNet,
    writeName,
    enterMenu,
    detachGameplay,
    enterLive,
    cancelBoot = () => {},
    location = null,
    history = null,
  } = {}) {
    this._loading = loading;
    this._hud = hud;
    this._makeNet = makeNet;
    this._getPhase = getPhase;
    this._setPhase = setPhase;
    this._isTornDown = isTornDown;
    this._unlockAudio = unlockAudio;
    this._connectUrl = connectUrl;
    this._closeNet = closeNet;
    this._writeName = writeName;
    this._enterMenu = enterMenu;
    this._detachGameplay = detachGameplay;
    this._enterLive = enterLive;
    this._cancelBoot = cancelBoot;
    this._location = location;
    this._history = history;

    this._recoveryGeneration = 0;
    this._recoveryStatus = '';
    this._rejoin = null;
    this._generation = 0;
    this._attempt = null;
    this._net = null;
    this._unsubs = [];
  }

  get net() { return this._net; }
  get attempt() { return this._attempt; }

  resetAttempt() {
    this._attempt = null;
  }

  /** Stop any pending reconnect loop and forget the room it would rejoin. */
  abandonRecovery() {
    this._recoveryGeneration++;
    this._rejoin = null;
  }

  invalidate() {
    this._recoveryGeneration++;
    this._generation++;
    this._attempt = null;
    this.detachListeners();
  }

  replaceNet() {
    this._generation++;
    this.detachListeners();
    this._detachGameplay();

    const previous = this._net;
    if (previous) this._closeNet(previous);

    const net = this._makeNet();
    if (!net || typeof net.on !== 'function' || typeof net.close !== 'function') {
      throw new TypeError('Session makeNet must return a NetClient-compatible object');
    }
    this._net = net;
    this._listen(net);
    return net;
  }

  _listen(net) {
    this._unsubs = [
      // The arena's metadata (Frontier: ~0.2 s of terrain work) is derived
      // while its map frame is still on the wire.
      net.on('welcome', (welcome) => this._prewarmMapMeta(welcome?.map)),
      net.on('lobby', (state) => this._handleLobbyState(net, state)),
      net.on('serverError', (error) => this._handleServerError(net, error)),
      net.on('close', () => this._handleClose(net)),
    ];
  }

  /**
   * A finished match moves to another map on the same socket. The room is `waiting` only while it sends
   * the new arena; no lobby opens. The map frame and then the live state boot it like any other.
   */
  follow(state) {
    const net = this._net;
    this.detachListeners();
    this._listen(net);
    const { mode, name, bots, sensitivity, code } = this._rejoin ?? {};
    const attempt = {
      recoveryToken: null, generation: this._generation, net, mode: mode ?? 'join', following: true, directStart: false,
      name, bots, sensitivity, code, welcome: null, mapBytes: null, lobbyState: state,
      lobbyShown: false, liveStarted: false, bootCompleted: false,
    };
    this._attempt = attempt;
    this._setPhase('connecting');
    this._loading?.show('connect', {
      title: 'NEXT ARENA', status: 'Receiving arena data…',
      onCancel: () => {
        if (!this.isActive(attempt)) return;
        this.abandonRecovery();
        this._enterMenu();
      },
    });
    net.onMap = (bytes) => {
      if (!this.isActive(attempt)) return;
      mapCache.remember(bytes);
      attempt.mapBytes = bytes;
      attempt.welcome = net.welcome;
      this._prewarmMapMeta(net.welcome?.map);
      this.maybeEnterLive(attempt);
    };
  }

  closeCurrentNet() {
    const net = this._net;
    this._net = null;
    if (net) this._closeNet(net);
  }

  detachListeners() {
    for (const unsubscribe of this._unsubs) unsubscribe();
    this._unsubs = [];
  }

  async begin(action, recoveryToken = null) {
    if (this._isTornDown() || this._getPhase() !== 'menu' || !action) return;
    joinMark('start');
    if (recoveryToken === null) {
      this._recoveryGeneration++;
      this._rejoin = null;
    }
    const audioReady = this._unlockAudio();
    // Usually loaded at menu idle already; a cold read takes a few ms.
    const cacheReady = mapCache.load();
    const mode = action.mode === 'create' || action.mode === 'join' ? action.mode : 'quick';
    void loadCssChunk(mode === 'create' && action.directStart !== true ? 'lobby' : 'match');
    const name = String(action.name || '').trim().slice(0, 16) || 'Rookie';
    const requestedBots = Number(action.bots);
    const fallbackBots = mode === 'quick' ? 5 : 3;
    const normalizedBots = Number.isFinite(requestedBots)
      ? Math.max(0, Math.min(MAX_BOTS, Math.round(requestedBots)))
      : fallbackBots;
    const quick = isQuickPlayId(action.quick) ? action.quick : DEFAULT_QUICK_PLAY;
    // The other Quick Play modes start as full as shared/quick-play.js says.
    const bots = mode !== 'quick' ? normalizedBots : quick === DEFAULT_QUICK_PLAY ? Math.max(5, normalizedBots) : 0;
    const sensitivity = Number(action.sensitivity);
    const code = String(action.code || '').trim().toUpperCase();
    const net = this._net;
    const attempt = {
      recoveryToken,
      generation: this._generation,
      net,
      mode,
      directStart: mode === 'create' && action.directStart === true
        && action.gameMode === 'training' && action.map === 'killhouse',
      name,
      bots,
      sensitivity,
      code,
      welcome: null,
      mapBytes: null,
      lobbyState: null,
      lobbyShown: false,
      liveStarted: false,
      bootCompleted: false,
    };

    this._attempt = attempt;
    this.clearInviteQuery();
    this._setPhase('connecting');
    this._writeName(name);
    const recovering = recoveryToken !== null;
    this._hud.showJoinState(recovering ? this._recoveryStatus : 'connecting…');
    this._loading?.show('connect', {
      title: recovering ? 'RECONNECTING' : 'FINDING YOUR ARENA',
      status: recovering ? this._recoveryStatus : 'Connecting to the server…',
      onCancel: () => {
        // The reconnect overlay stays up between retries; cancelling it ends the loop.
        const retrying = recovering && attempt.recoveryToken === this._recoveryGeneration;
        if (!retrying && !this.isActive(attempt)) return;
        this._recoveryGeneration++;
        this._rejoin = null;
        this._enterMenu();
      },
    });

    net.onMap = (bytes) => {
      if (!this.isActive(attempt)) return;
      joinMark('map');
      // A V3 frame that carries its template fills the map cache for rejoins.
      mapCache.remember(bytes);
      attempt.mapBytes = bytes;
      if (attempt.welcome && net.welcome) attempt.welcome = net.welcome;
      this.maybeEnterLive(attempt);
    };

    await audioReady;
    if (!mapCache.ready) await cacheReady;
    if (!this.isActive(attempt)) return;

    const password = typeof action.password === 'string' ? action.password : '';
    const opts = { mode, mapCache: mapCache.fingerprints() };
    if (mode !== 'quick') opts.password = password;
    if (mode === 'quick' || mode === 'create') opts.bots = bots;
    if (mode === 'quick') opts.quick = quick;
    if (mode === 'create') {
      opts.gameMode = action.gameMode;
      opts.map = action.map;
      if (attempt.directStart) opts.directStart = true;
    }
    if (mode === 'join') opts.lobby = code;

    try {
      const welcome = await net.connect(this._connectUrl(), name, opts);
      if (!this.isActive(attempt)) {
        this._closeNet(net);
        return;
      }
      attempt.welcome = welcome;
      this._loading?.update('Receiving arena data…');
      attempt.recoveryToken = null;
      this._rejoin = { mode: mode === 'quick' ? 'quick' : 'join', code: welcome.lobby?.code, name, sensitivity, bots, password,
        ...(mode === 'quick' ? { quick } : {}) };
      if (net.latestLobbyState) attempt.lobbyState = net.latestLobbyState;
      if (this.maybeEnterLive(attempt)) return true;
      if (attempt.lobbyState?.phase === 'waiting') {
        this._presentLobby(attempt, attempt.lobbyState);
      } else if (mode !== 'quick') {
        this._hud.showJoinState('waiting for lobby…');
      }
      return true;
    } catch (error) {
      if (!this.isActive(attempt)) return;
      const detail = error && error.message ? error.message : 'try again';
      if (recoveryToken === null) this._enterMenu(`connection failed — ${detail}`);
      else if (REJOIN_REFUSED[error?.code]) {
        // The lobby is gone, full or refuses us: further retries would only loop.
        this._recoveryGeneration++;
        this._rejoin = null;
        this._enterMenu(REJOIN_REFUSED[error.code](code));
      }
      return false;
    }
  }

  async recover() {
    const action = this._rejoin;
    if (!action?.code || this._isTornDown()) {
      this._enterMenu('connection lost. Please join again.');
      return;
    }
    const token = ++this._recoveryGeneration;
    for (let retry = 0; retry < 6; retry++) {
      if (this._isTornDown() || token !== this._recoveryGeneration) return;
      this._recoveryStatus = `Connection lost. Reconnecting (${retry + 1}/6)…`;
      // Build the menu once; later retries keep it (and what the player typed)
      // and only swap in a fresh socket under the reconnect overlay.
      if (retry === 0) this._enterMenu(this._recoveryStatus);
      else this._prepareRetry(this._recoveryStatus);
      await new Promise((resolve) => setTimeout(resolve, Math.min(4000, 500 * 2 ** retry)));
      if (this._isTornDown() || token !== this._recoveryGeneration || this._getPhase() !== 'menu') return;
      const connected = await this.begin(action, token);
      if (connected || token !== this._recoveryGeneration) return;
    }
    if (!this._isTornDown() && token === this._recoveryGeneration) {
      this._enterMenu(action.mode === 'quick'
        ? 'Could not reconnect. Please try Quick Play again.'
        : `Could not reconnect. Join again with room code ${action.code}.`);
    }
  }

  _prepareRetry(status) {
    this._attempt = null;
    this.replaceNet();
    this._setPhase('menu');
    this._hud.showJoinState(status, 'err');
    this._loading?.update(status);
  }

  isActive(attempt) {
    return !this._isTornDown() &&
      attempt === this._attempt &&
      attempt?.net === this._net &&
      attempt.generation === this._generation;
  }

  async setLobbyReady(attempt, value) {
    await this._unlockAudio();
    if (!this.isActive(attempt) || this._getPhase() !== 'lobby') return;
    attempt.net.setReady(!!value);
  }

  async startLobby(attempt) {
    await this._unlockAudio();
    if (!this.isActive(attempt) || this._getPhase() !== 'lobby') return;
    joinMark('start');
    attempt.net.requestStart();
  }

  leaveLobby(attempt = this._attempt) {
    if (!this.isActive(attempt) || this._getPhase() !== 'lobby') return false;
    this._recoveryGeneration++;
    this._rejoin = null;
    this._setPhase('disconnecting');
    this._attempt = null;
    this.detachListeners();
    this._closeNet(attempt.net);
    this.clearInviteQuery();
    this._enterMenu();
    return true;
  }

  /** Build a map's metadata (memoised by getMapMeta) on the next task, once per map. */
  _prewarmMapMeta(map) {
    if (typeof map !== 'string' || this._prewarmedMap === map) return;
    this._prewarmedMap = map;
    setTimeout(() => {
      void loadGetMapMeta().then((getMapMeta) => { try { getMapMeta(map); } catch {} }).catch(() => {});
    }, 0);
  }

  clearInviteQuery() {
    try {
      if (!this._location?.href || !this._history?.replaceState) return;
      const url = new URL(this._location.href);
      if (!url.searchParams.has('lobby')) return;
      url.searchParams.delete('lobby');
      this._history.replaceState(this._history.state, '', `${url.pathname}${url.search}${url.hash}`);
    } catch (_) {}
  }

  maybeEnterLive(attempt) {
    if (!this.isActive(attempt) || attempt.liveStarted) return false;
    const lobbyPhase = attempt.lobbyState?.phase;
    const welcomePhase = attempt.welcome?.phase;
    const isLive = attempt.mode === 'quick' || lobbyPhase === 'live' || welcomePhase === 'live';
    if (!isLive || !attempt.welcome || attempt.mapBytes == null) return false;

    attempt.liveStarted = true;
    this.clearInviteQuery();
    this._setPhase('booting');
    const map = attempt.welcome.map;
    this._loading?.show('arena', {
      title: MAP_LABELS[map] || 'PREPARING ARENA',
      context: `${modeLabelFor(attempt.welcome.gameMode, map) || 'DEPLOYMENT'} / ARENA PREPARATION`,
      status: 'Preparing the battlefield…', image: MAP_PREVIEWS[map],
      onCancel: () => {
        if (!this.isActive(attempt)) return;
        this._recoveryGeneration++;
        this._rejoin = null;
        // The session owns any partially built world and releases it here.
        this._cancelBoot();
      },
    });
    this.showBootStatus(attempt, 'streaming arena…', 'ok');
    this.detachListeners();
    attempt.net.onMap = null;
    this._enterLive(attempt);
    return true;
  }

  clearCompletedAttempt(attempt) {
    if (this._attempt === attempt) this._attempt = null;
  }

  showBootStatus(attempt, message, tone = '') {
    this._loading?.update(message);
    if (attempt.lobbyShown) this._hud.showLobbyStatus(message, tone);
    else this._hud.showJoinState(message, tone);
  }

  _handleLobbyState(net, state) {
    const attempt = this._attempt;
    if (!attempt || attempt.net !== net || !this.isActive(attempt) || !state) return;
    attempt.lobbyState = state;
    if (state.phase === 'waiting') this._prewarmMapMeta(state.map);
    if (state.phase === 'live') {
      this.maybeEnterLive(attempt);
      return;
    }
    if (state.phase === 'waiting' && !attempt.liveStarted) {
      this._presentLobby(attempt, state);
    }
  }

  _presentLobby(attempt, state) {
    if (!this.isActive(attempt) || attempt.liveStarted || attempt.following) return;
    this._loading?.hide();
    this._setPhase('lobby');
    try {
      if (attempt.mode === 'create' && this._location?.href && this._history?.replaceState) {
        const url = new URL(this._location.href);
        url.searchParams.set('lobby', state.code);
        this._history.replaceState(this._history.state, '', `${url.pathname}${url.search}${url.hash}`);
      }
    } catch (_) {}
    if (attempt.lobbyShown) {
      this._hud.updateLobby(state);
      return;
    }

    attempt.lobbyShown = true;
    this._hud.showLobbyStatus('', '');
    this._hud.showLobby(state, {
      onBotDifficulty: (id, difficulty) => {
        if (this.isActive(attempt) && this._getPhase() === 'lobby') attempt.net.setBotDifficulty(id, difficulty);
      },
      onTeam: (id, team) => {
        if (this.isActive(attempt) && this._getPhase() === 'lobby') attempt.net.setLobbyTeam(id, team);
      },
      onConfigure: (settings) => {
        if (this.isActive(attempt) && this._getPhase() === 'lobby') attempt.net.configureLobby(settings);
      },
      onReady: (value) => { void this.setLobbyReady(attempt, value); },
      onStart: () => { void this.startLobby(attempt); },
      onLeave: () => this.leaveLobby(attempt),
    });
  }

  _handleServerError(net, error) {
    const attempt = this._attempt;
    if (!attempt || attempt.net !== net || !this.isActive(attempt)) return;
    if (attempt.recoveryToken !== null && attempt.recoveryToken !== undefined) return;
    const message = error && typeof error.msg === 'string'
      ? error.msg
      : (typeof error === 'string' ? error : 'server rejected request');
    if (this._getPhase() === 'lobby') {
      this._hud.showLobbyStatus(message, 'err');
      return;
    }
    this._enterMenu(message);
  }

  _handleClose(net) {
    const attempt = this._attempt;
    if (!attempt || attempt.net !== net || !this.isActive(attempt)) return;
    const phase = this._getPhase();
    if (phase === 'lobby' || (attempt.following && phase === 'connecting')) {
      void this.recover();
    } else if (phase === 'connecting' && attempt.recoveryToken == null) {
      this._enterMenu('connection lost. Please try again.');
    }
  }
}
