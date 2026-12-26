import { GRENADE_TYPE_IDS } from '../../../shared/grenade-rules.js';
import { NetClient } from '../engine/netclient.js';
import { GameplayUiFlow } from './gameplay-ui.js';
import { PregameFlow } from './pregame.js';
import { musicVolume } from '../audio/music-volume.js';
import { DEFAULT_MASTER_VOLUME } from '../audio/volume-curve.js';
import { CONQUEST_EVENT_KINDS } from '../../../shared/conquest-contract.js';
import { TITANFALL_EVENT_KINDS } from '../../../shared/titan-contract.js';

const DEFAULT_PERSIST = Object.freeze({
  name: 'vb-name',
  volume: 'vb-volume',
  fov: 'vb-fov',
});

const GAMEPLAY_EVENT_KINDS = Object.freeze([
  'shoot',
  // Invasion: batched unit and match effects (docs/pve-invasion-contract.md).
  'inv_fx',
  'quarryGrab',
  // A flying (ballistic) round settled: streak cut, continuation legs, flyby crack.
  'bullet',
  'hit',
  'kill',
  'block',
  'blockDamage',
  'mine',
  'projectileLaunch',
  'projectileUpdate',
  'projectileStick',
  'projectileExplode',
  'vehicle_destroyed',
  // Conquest v2: flag_*, ticket_low, score, deploy_refused, revive, spot, vehicle_*, countermeasure.
  ...CONQUEST_EVENT_KINDS,
  'explosion',
  'glaiveStock',
  // Titanfall THUNDERBOLT orb zap arcs {pid, o, to} (docs/titanfall.md §6, WP4; titanfall only).
  'arcZap',
  // Titanfall (docs/titanfall.md §3.8; emitted only in titanfall rooms): drop, embark, doom/eject, rodeo, batteries, core, OOB, abilities.
  ...TITANFALL_EVENT_KINDS,
  'respawn',
  'die',
  'body_identified',
  'trap',
  'powerup',
  'bomb_assigned', 'bomb_pickup', 'bomb_drop', 'bomb_plant', 'bomb_defuse', 'bomb_explode', 'interaction_start',
  'bastion_clear', 'bastion_wave', 'bastion_supply', 'bastion_alarm', 'bastion_charge', 'bastion_lane', 'bastion_buy', 'bastion_pickup',
  'bastion_stage', 'bastion_regroup', 'bastion_extract', 'bastion_build', 'bastion_structure', 'bastion_breach', 'bastion_vehicle', 'bastion_tier',
  // The server refused a placement for want of structural support (docs/structural-physics.md).
  'bastion_build_refused',
  // Structure events (creak, collapse, collapseLand, crumble) are not forwarded here: the Game
  // reads them from each snapshot on arrival and presents them on the server clock (structure-fx.js).
]);

/** Training run course events emitted by the server's training policy. */
const RUN_EVENT_KINDS = Object.freeze(['run_start', 'run_split', 'run_finish', 'run_reset']);

/** Close codes the server uses to reject or kick (bad join, password, karma ban, stale page code). */
const KICK_CLOSE_CODES = new Set([4002, 4003, 4010]);

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function readStoredNumber(storage, key, fallback, min, max) {
  if (!storage) return fallback;
  try {
    const number = parseFloat(storage.getItem(key));
    return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
  } catch (_) {
    return fallback;
  }
}

function requireFunction(value, name) {
  if (typeof value !== 'function') {
    throw new TypeError(`Session live boot requires ${name}()`);
  }
  return value;
}

/**
 * Stable facade for admission, live-session transitions, gameplay listeners,
 * and terminal resource ownership. PregameFlow owns admission/lobby state and
 * GameplayUiFlow owns settings, buy-menu, and pointer-lock arbitration.
 *
 * Ownership is deliberate: Session owns every NetClient returned by makeNet,
 * and teardown owns the terminal disposal of hud, input, and audio. The
 * gameplay state provider and callbacks are borrowed. They are narrow seams,
 * not a Game instance: gameplay exposes running, alive, spectating, matchState,
 * and selfRow.
 *
 * onEnterLive receives a one-shot payload. Its implementation builds live
 * resources and calls payload.complete exactly once with four callbacks:
 * activateLive, flushQueuedSnapshots, consumeLatestAuthoritativeState, and
 * startLoop. Session invokes them in that order after hud.menuDone(); the flush
 * therefore happens after the menu handoff and before the loop starts. The
 * queue remains caller-owned and flushQueuedSnapshots must preserve arrival
 * order. An asynchronous handoff must return its promise so stale/failing boot
 * continuations remain guarded by the attempt generation.
 *
 * onDisconnect is the synchronous release hook for caller-owned live
 * resources. It runs at most once for a handed-off boot/live generation,
 * before a disconnect returns to the menu and before terminal teardown
 * disposes hud/input/audio. onGameplayInputDisabled owns the corresponding
 * LocalPlayer/WeaponState reset; it runs only on an enabled-to-disabled edge.
 * teardown is terminal and idempotent: its first call returns true, later
 * calls are no-ops returning false.
 */
export class Session {
  constructor({
    hud,
    input,
    audio,
    gameplay,
    loading = null,
    makeNet = () => new NetClient(),
    persist = null,
    platform = null,
    callbacks = null,
  } = {}) {
    if (!hud || !input || !audio) {
      throw new TypeError('Session requires hud, input, and audio');
    }
    if (!gameplay || typeof gameplay !== 'object') {
      throw new TypeError('Session requires a narrow gameplay state provider');
    }
    if (typeof makeNet !== 'function') {
      throw new TypeError('Session makeNet must be a function');
    }

    this.loading = loading;
    this.hud = hud;
    this.input = input;
    this.audio = audio;
    this._gameplay = gameplay;
    this._makeNet = makeNet;

    const persistence = persist && typeof persist === 'object' ? persist : {};
    this._persist = {
      name: persistence.name || DEFAULT_PERSIST.name,
      volume: persistence.volume || DEFAULT_PERSIST.volume,
      fov: persistence.fov || DEFAULT_PERSIST.fov,
    };

    const browser = platform && typeof platform === 'object' ? platform : {};
    this._window = Object.hasOwn(browser, 'window')
      ? browser.window
      : (typeof window !== 'undefined' ? window : null);
    this._document = Object.hasOwn(browser, 'document')
      ? browser.document
      : (typeof document !== 'undefined' ? document : null);
    this._location = Object.hasOwn(browser, 'location')
      ? browser.location
      : (typeof location !== 'undefined' ? location : null);
    this._history = Object.hasOwn(browser, 'history')
      ? browser.history
      : (typeof history !== 'undefined' ? history : null);
    this._storage = Object.hasOwn(browser, 'storage')
      ? browser.storage
      : (typeof localStorage !== 'undefined' ? localStorage : null);
    this._menuMusicActive = false;
    this._menuMusicGestureArmed = false;
    this._onMenuMusicGesture = () => {
      this._disarmMenuMusicGesture();
      if (this._tornDown || !this._menuMusicActive || musicVolume.value <= 0) return;
      try {
        this.audio.setMenuMusicVolume?.(musicVolume.value / 100);
        Promise.resolve(this.audio.startMenuMusic?.()).catch(() => {});
      } catch (_) {}
    };
    musicVolume.configure(this._storage);
    this._unsubscribeMusicVolume = musicVolume.subscribe((value, { gesture }) => {
      this.audio.setMenuMusicVolume?.(value / 100);
      if (gesture) void this.unlockAudioFromGesture();
      if (this._menuMusicActive && value > 0) {
        Promise.resolve(this.audio.startMenuMusic?.()).catch(() => {});
      }
    });
    this.audio.setMenuMusicVolume?.(musicVolume.value / 100);
    this._now = typeof browser.now === 'function' ? browser.now : nowMs;

    const hooks = callbacks && typeof callbacks === 'object' ? callbacks : {};
    this.onEnterLive = typeof hooks.onEnterLive === 'function' ? hooks.onEnterLive : null;
    this.onDisconnect = typeof hooks.onDisconnect === 'function' ? hooks.onDisconnect : null;
    this.onGameplayEvent = typeof hooks.onGameplayEvent === 'function'
      ? hooks.onGameplayEvent
      : null;
    this.onRunEvent = typeof hooks.onRunEvent === 'function' ? hooks.onRunEvent : null;
    this.onTick = typeof hooks.onTick === 'function' ? hooks.onTick : null;
    this.onScene = typeof hooks.onScene === 'function' ? hooks.onScene : null;
    this.onGameplayInputDisabled = typeof hooks.onGameplayInputDisabled === 'function'
      ? hooks.onGameplayInputDisabled
      : null;
    this.onGameplayInputEnabled = typeof hooks.onGameplayInputEnabled === 'function'
      ? hooks.onGameplayInputEnabled
      : null;
    this.onMenuBuilt = typeof hooks.onMenuBuilt === 'function' ? hooks.onMenuBuilt : null;
    this.onResize = typeof hooks.onResize === 'function' ? hooks.onResize : null;
    this.onTeardown = typeof hooks.onTeardown === 'function' ? hooks.onTeardown : null;
    // In-game menu RESPAWN: {available(): bool, run(): bool} from the game (Conquest redeploy).
    this._respawnAction = hooks.respawn && typeof hooks.respawn.run === 'function' ? hooks.respawn : null;

    this._phase = 'idle';
    this._gameplayUnsubs = [];
    this._gameplayEventsWired = false;
    this._liveActive = false;
    this._liveResourcesOwned = false;
    this._tornDown = false;
    this._disconnected = false;
    this._lastServerError = null;
    this._bootFailures = 0;

    this._welcome = null;
    this._myId = null;
    this._mapMeta = null;
    this._masterVolume = readStoredNumber(
      this._storage,
      this._persist.volume,
      DEFAULT_MASTER_VOLUME,
      0,
      1,
    );
    this._baseFov = readStoredNumber(
      this._storage,
      this._persist.fov,
      75,
      65,
      100,
    );

    this._pregame = new PregameFlow({
      loading,
      hud: this.hud,
      makeNet: this._makeNet,
      getPhase: () => this._phase,
      setPhase: (phase) => { this._phase = phase; },
      isTornDown: () => this._tornDown,
      unlockAudio: () => this.unlockAudioFromGesture(),
      connectUrl: () => this._connectUrl(),
      closeNet: (net) => this._closeNet(net),
      writeName: (name) => this._writePreference(this._persist.name, name),
      enterMenu: (message) => this.enterMenu(message),
      detachGameplay: () => this._detachGameplayListeners(),
      enterLive: (attempt) => this._beginLiveBoot(attempt),
      cancelBoot: () => this.leaveMatch(),
      location: this._location,
      history: this._history,
    });
    const session = this;
    this._gameplayUi = new GameplayUiFlow({
      hud: this.hud,
      input: this.input,
      audio: this.audio,
      gameplay: this._gameplay,
      lifecycle: {
        get phase() { return session._phase; },
        get liveActive() { return session._liveActive; },
        get disconnected() { return session._disconnected; },
        get tornDown() { return session._tornDown; },
      },
      settings: {
        get masterVolume() { return session._masterVolume; },
        set masterVolume(value) { session._masterVolume = value; },
        get baseFov() { return session._baseFov; },
        set baseFov(value) { session._baseFov = value; },
      },
      getNet: () => this.net,
      now: this._now,
      writeVolume: (value) => this._writePreference(this._persist.volume, value),
      writeFov: (value) => this._writePreference(this._persist.fov, value),
      unlockAudio: () => this._unlockAudioQuietly(),
      onInputEnabled: () => {
        if (typeof this.onGameplayInputEnabled === 'function') this.onGameplayInputEnabled();
      },
      onInputDisabled: () => {
        if (typeof this.onGameplayInputDisabled === 'function') this.onGameplayInputDisabled();
      },
    });
    this.input.setPauseHandler?.(() => this._gameplayUi.pauseFromKeyboard());
    this.input.setTouchTapHandler?.((x, y) => this.hud.touchTap?.(x, y));

    this.input.setGameplayEnabled(false);

    this._onResize = () => {
      if (this._tornDown || typeof this.onResize !== 'function') return;
      this.onResize();
    };
    this._onPageHide = () => this.teardown();
    this._onVisibilityChange = () => {
      if (
        this._tornDown ||
        !this._document ||
        this._document.visibilityState !== 'visible'
      ) {
        return;
      }
      this._unlockAudioQuietly();
    };
    this._onEscape = (event) => {
      if (event?.code !== 'Escape' || event.repeat || this._tornDown) return;
      // Input owns the gesture from keydown, a frame before the HUD appears.
      if (this.input.isWeaponWheelPending?.()) {
        event.preventDefault();
        this.input.cancelWeaponWheel();
        return;
      }
      if (this.hud?.isWeaponWheelOpen?.()) {
        event.preventDefault();
        if (!this.input.isWeaponWheelClosing?.()) this.hud.requestWheelCancel();
        return;
      }

      if (
        this._phase !== 'live' ||
        !this._gameplay.running ||
        (!this._gameplay.alive && !this._gameplay.spectating && this._gameplay.matchState?.phase !== 'post') ||
        this.hud.settingsOpen ||
        this.hud.isBuyMenuOpen() ||
        this._gameplayUi.overlayBlocked
      ) {
        return;
      }
      event.preventDefault();
      if (this._document?.pointerLockElement === this.input.canvas) this.input.exit();
      else this._gameplayUi.pauseFromKeyboard();
    };

    this._window?.addEventListener?.('resize', this._onResize);
    this._window?.addEventListener?.('keydown', this._onEscape);
    this._window?.addEventListener?.('pagehide', this._onPageHide, { once: true });
    // pagehide teardown is terminal; a Back/Forward cache restore reloads
    // instead of showing a menu whose session is already disposed.
    this._window?.addEventListener?.('pageshow', (event) => {
      if (event?.persisted && this._tornDown) this._location?.reload?.();
    });
    this._document?.addEventListener?.('visibilitychange', this._onVisibilityChange);
  }

  get phase() { return this._phase; }
  get net() { return this._pregame.net; }
  get welcome() { return this._welcome; }
  get myId() { return this._myId; }
  get mapMeta() { return this._mapMeta; }
  get masterVolume() { return this._masterVolume; }
  get baseFov() { return this._baseFov; }
  get disconnected() { return this._disconnected; }
  get tornDown() { return this._tornDown; }
  get gameplayInputEnabled() { return this._gameplayUi.inputEnabled; }

  start() {
    this.enterMenu();
  }

  enterMenu(message = '') {
    if (this._tornDown) return false;

    this.loading?.hide();
    this._phase = 'menu';
    this._disconnected = false;
    this._liveActive = false;
    this._gameplayUi.resetMatch();
    this._pregame.resetAttempt();
    this._welcome = null;
    this._myId = null;
    this._mapMeta = null;

    this.setGameplayInputEnabled(false);
    this.closeBuyMenu();
    this.hud.closeSettings();
    this.hud.hideLobby();
    this._resetHud();

    this._pregame.replaceNet();
    this.hud.buildMenu((action) => {
      void this.begin(action);
    });
    if (typeof this.onMenuBuilt === 'function') {
      try { this.onMenuBuilt(); } catch (error) { console.error('[vb] menu hook failed:', error); }
    }
    this._menuMusicActive = true;
    this._startMenuMusicAfterPaint();
    if (message) this.hud.showJoinState(message, 'err');
    return true;
  }

  /** Nothing of the match that just ended may show in the menu or in the next arena. */
  _resetHud() {
    this.hud.setDead(false, '');
    this.hud.setState({
      alive: true,
      hp: 100,
      armor: 0,
      crosshairConeDeg: 0,
      panic: 0,
      pain: 0,
      crouching: false,
      spawnProtected: false,
      reloading01: null,
      adsT01: 0,
      grenades: GRENADE_TYPE_IDS.map(() => 0),
      grenadeType: 0,
      grenadeReady: -1,
      grenadeCharge: 0,
      grenadeCharging: false,
      grenadePouchOpen: false,
      charge01: null,
    });
    this.hud.setPainImpulse(0);
    this.hud.setDeathBrutality(0);
    this.hud.hideDeathNote();
    this.hud.clearDamage();
    this.hud.clearPowerups?.();
    this.hud.setScope(false);
    this.hud.setMatchState(null, null, [], null);
    this.hud.setBuyMenuState({
      open: false,
      phase: 'idle',
      credits: 0,
      owned: [],
      chaosUpgrades: {},
    });
  }

  /**
   * Menu music starts only after a user gesture (browsers block autoplay
   * before activation anyway, and creating an AudioContext eagerly burns
   * ~90 ms of main-thread CPU + fetches a 1.1 MB OGG during initial menu boot).
   * Once the page has already been activated (e.g., returning from a match),
   * music starts on the next frame after paint.
   */
  _armMenuMusicGesture() {
    if (this._menuMusicGestureArmed || !this._document?.addEventListener) return;
    this._menuMusicGestureArmed = true;
    for (const type of ['pointerdown', 'keydown', 'touchend']) {
      this._document.addEventListener(type, this._onMenuMusicGesture, { capture: true, passive: true });
    }
  }

  _disarmMenuMusicGesture() {
    if (!this._menuMusicGestureArmed || !this._document?.removeEventListener) return;
    this._menuMusicGestureArmed = false;
    for (const type of ['pointerdown', 'keydown', 'touchend']) {
      this._document.removeEventListener(type, this._onMenuMusicGesture, { capture: true });
    }
  }

  _startMenuMusicAfterPaint() {
    const start = () => {
      if (this._tornDown || !this._menuMusicActive) return;
      if (musicVolume.value <= 0) return;
      const activation = typeof navigator !== 'undefined' ? navigator.userActivation : null;
      if (activation && activation.hasBeenActive === false) {
        this._armMenuMusicGesture();
        return;
      }
      try {
        this.audio.setMenuMusicVolume?.(musicVolume.value / 100);
        Promise.resolve(this.audio.startMenuMusic?.()).catch(() => {});
      } catch (_) {}
    };
    const raf = this._window?.requestAnimationFrame;
    if (typeof raf === 'function') raf.call(this._window, () => setTimeout(start, 0));
    else start();
  }

  async begin(action) {
    return this._pregame.begin(action);
  }

  unlockAudioFromGesture() {
    try {
      // init() also decodes the sample bank; the gesture only waits for the
      // context to resume so admission is never gated on sample decoding.
      // The asset scheduler guarantees the bank before a match starts.
      Promise.resolve(this.audio.init()).catch((error) => {
        console.warn('[vb] audio unavailable:', error);
      });
      this.audio.setMasterVolume(this._masterVolume);
      const unlocking = this.audio.unlock();
      return Promise.resolve(unlocking).then(
        () => undefined,
        (error) => {
          console.warn('[vb] audio unavailable:', error);
        },
      );
    } catch (error) {
      console.warn('[vb] audio unavailable:', error);
      return Promise.resolve();
    }
  }

  async setLobbyReady(attempt, value) {
    return this._pregame.setLobbyReady(attempt, value);
  }

  async startLobby(attempt) {
    return this._pregame.startLobby(attempt);
  }

  leaveLobby(attempt = this._pregame.attempt) {
    return this._pregame.leaveLobby(attempt);
  }

  leaveMatch() {
    if (this._tornDown || (this._phase !== 'live' && this._phase !== 'booting')) return false;
    this._phase = 'leaving';
    this.closeBuyMenu();
    this.hud.closeSettings();
    this._releaseLiveResources();
    this._pregame.closeCurrentNet();
    this._pregame.clearInviteQuery();
    return this.enterMenu();
  }

  applySettings(settings) {
    return this._gameplayUi.applySettings(settings);
  }

  resumeFromSettings() {
    return this._gameplayUi.resumeFromSettings();
  }

  resumeFromBuyMenu() {
    return this._gameplayUi.resumeFromBuyMenu();
  }

  onPointerLockChange(locked) {
    return this._gameplayUi.onPointerLockChange(locked);
  }

  setGameplayInputEnabled(enabled) {
    return this._gameplayUi.setInputEnabled(enabled);
  }

  syncGameplayInput() {
    return this._gameplayUi.syncInput();
  }

  restoreGameplayFocus() {
    return this._gameplayUi.restoreFocus();
  }

  /** Mode overlays (Titanfall loadout) that need the cursor block gameplay input while open. */
  setOverlayBlock(key, on) {
    return this._gameplayUi.setOverlayBlock(key, on);
  }

  canOpenBuyMenu() {
    return this._gameplayUi.canOpenBuyMenu();
  }

  toggleBuyMenuFromInput() {
    return this._gameplayUi.toggleBuyMenuFromInput();
  }

  closeBuyMenu() {
    return this._gameplayUi.closeBuyMenu();
  }

  syncBuyMenuState() {
    return this._gameplayUi.syncBuyMenuState();
  }

  purchaseWeapon(weapon) {
    return this._gameplayUi.purchaseWeapon(weapon);
  }

  /** Returns the confirmed weapon id once, otherwise null. */
  confirmPurchase(self = this._gameplay.selfRow) {
    return this._gameplayUi.confirmPurchase(self);
  }

  handleDisconnect(info = null) {
    if (this._disconnected || this._tornDown) return false;

    this._disconnected = true;
    this._phase = 'disconnecting';
    this._liveActive = false;
    this.closeBuyMenu();
    this.hud.closeSettings();
    this.hud.hideLobby();
    this._document?.getElementById?.('hud')?.classList.add('hidden');
    this._releaseLiveResources();

    if (!this._tornDown && this._phase === 'disconnecting') {
      // A kicked player (e.g. a TTT karma ban) would only be refused again.
      if (KICK_CLOSE_CODES.has(info?.code)) {
        this._pregame.abandonRecovery();
        this.enterMenu(this._lastServerError || 'Disconnected by the server.');
      } else void this._pregame.recover();
    }
    return true;
  }

  /** The vote moved the match to another map: same socket and room, a fresh arena (server/lobby.js _nextArena). */
  _followToNextArena(state) {
    if (this._tornDown || this._disconnected || (this._phase !== 'live' && this._phase !== 'booting')) return;
    this._phase = 'leaving';
    this._gameplayUi.resetMatch();
    this.closeBuyMenu();
    this.hud.closeSettings();
    this._releaseLiveResources();
    this._resetHud();
    this._pregame.follow(state);
  }

  teardown() {
    if (this._tornDown) return false;

    this.loading?.hide();
    this._tornDown = true;
    this._menuMusicActive = false;
    this._disarmMenuMusicGesture();
    this._unsubscribeMusicVolume?.();
    this._phase = 'torn-down';
    this._pregame.invalidate();
    this._disconnected = true;
    this._liveActive = false;
    this._gameplayUi.resetMatch();
    this._welcome = null;
    this._myId = null;
    this._mapMeta = null;

    this.closeBuyMenu();
    this.hud.closeSettings();
    this._releaseLiveResources();
    this.hud.setPainImpulse(0);
    this.hud.setDeathBrutality(0);

    this._pregame.closeCurrentNet();

    this._window?.removeEventListener?.('resize', this._onResize);
    this._window?.removeEventListener?.('keydown', this._onEscape);
    this._window?.removeEventListener?.('pagehide', this._onPageHide);
    this._document?.removeEventListener?.('visibilitychange', this._onVisibilityChange);

    this._disposeOwned(this.input, 'input');
    this._disposeOwned(this.hud, 'hud');
    if (typeof this.onTeardown === 'function') {
      try {
        this.onTeardown();
      } catch (error) {
        console.error('[vb] session teardown callback failed:', error);
      }
    }
    this._disposeOwned(this.audio, 'audio');

    this.onEnterLive = null;
    this.onDisconnect = null;
    this.onRunEvent = null;
    this.onGameplayEvent = null;
    this.onTick = this.onScene = null;
    this.onGameplayInputDisabled = null;
    this.onGameplayInputEnabled = null;
    this.onMenuBuilt = null;
    this.onResize = null;
    this.onTeardown = null;
    return true;
  }

  _attachGameplayListeners(net) {
    if (this._gameplayEventsWired) return;
    this._gameplayEventsWired = true;

    for (const kind of GAMEPLAY_EVENT_KINDS) {
      this._gameplayUnsubs.push(net.on(kind, (event) => {
        if (this._tornDown || net !== this.net || !this._liveResourcesOwned) return;
        if (typeof this.onGameplayEvent === 'function') this.onGameplayEvent(event);
      }));
    }
    for (const kind of RUN_EVENT_KINDS) {
      this._gameplayUnsubs.push(net.on(kind, (event) => {
        if (this._tornDown || net !== this.net || !this._liveResourcesOwned) return;
        if (typeof this.onRunEvent === 'function') this.onRunEvent(event);
      }));
    }
    this._gameplayUnsubs.push(
      net.on('tick', (snapshot) => {
        if (
          this._tornDown ||
          net !== this.net ||
          (this._phase !== 'booting' && this._phase !== 'live')
        ) {
          return;
        }
        if (typeof this.onTick === 'function') this.onTick(snapshot, this._phase);
      }),
      net.on('scene', (scene) => {
        if (!this._tornDown && net === this.net && this._phase === 'live') this.onScene?.(scene);
      }),
      net.on('serverError', (error) => {
        if (net === this.net) this._lastServerError = typeof error?.msg === 'string' ? error.msg : null;
      }),
      net.on('close', (info) => {
        if (net === this.net) this.handleDisconnect(info);
      }),
      net.on('lobby', (state) => {
        if (net === this.net && state?.phase === 'waiting') this._followToNextArena(state);
      }),
    );
  }

  _detachGameplayListeners() {
    for (const unsubscribe of this._gameplayUnsubs) unsubscribe();
    this._gameplayUnsubs = [];
    this._gameplayEventsWired = false;
  }

  _beginLiveBoot(attempt) {
    this._lastServerError = null;
    this._attachGameplayListeners(attempt.net);
    this._liveResourcesOwned = true;

    try {
      this._welcome = attempt.welcome;
      this._myId = attempt.welcome.id;
      this._mapMeta = null;
      const handoff = requireFunction(this.onEnterLive, 'onEnterLive');
      const payload = Object.freeze({
        net: attempt.net,
        welcome: attempt.welcome,
        mapBytes: attempt.mapBytes,
        mapMeta: this._mapMeta,
        sensitivity: attempt.sensitivity,
        mode: attempt.mode,
        isActive: () => this._isActiveBootAttempt(attempt),
        showStatus: (message, tone = '') => {
          if (!this._isActiveBootAttempt(attempt)) return false;
          this._pregame.showBootStatus(attempt, message, tone);
          return true;
        },
        showProgress: (done, total) => {
          if (!this._isActiveBootAttempt(attempt) || !this.loading) return;
          // With outstanding asset stages on the arena screen the sectors are
          // its final stage; otherwise the rail shows the sectors directly.
          if (this.loading.plan?.length && Number.isFinite(done) && Number.isFinite(total) && total > 0) {
            this.loading.step('world', { status: 'active', done, total,
              detail: `${Math.min(total, Math.max(0, done))} / ${total} SECTORS` });
          } else this.loading.advance(done, total);
        },
        complete: (ordering) => this._completeLiveBoot(attempt, ordering),
      });
      const result = handoff(payload);
      Promise.resolve(result).then(
        () => {
          if (this._isActiveBootAttempt(attempt) && !attempt.bootCompleted) {
            this._handleBootFailure(
              attempt,
              new Error('onEnterLive resolved without completing the live boot'),
            );
          }
        },
        (error) => this._handleBootFailure(attempt, error),
      );
    } catch (error) {
      this._handleBootFailure(attempt, error);
    }
  }

  _isActiveBootAttempt(attempt) {
    return this._pregame.isActive(attempt) &&
      attempt.liveStarted &&
      !attempt.bootCompleted &&
      this._phase === 'booting';
  }

  _completeLiveBoot(attempt, ordering) {
    if (!this._isActiveBootAttempt(attempt)) return false;
    if (!ordering || typeof ordering !== 'object') {
      throw new TypeError('Session live boot completion requires ordering callbacks');
    }

    const activateLive = requireFunction(ordering.activateLive, 'activateLive');
    const flushQueuedSnapshots = requireFunction(
      ordering.flushQueuedSnapshots,
      'flushQueuedSnapshots',
    );
    const consumeLatestAuthoritativeState = requireFunction(
      ordering.consumeLatestAuthoritativeState,
      'consumeLatestAuthoritativeState',
    );
    const startLoop = requireFunction(ordering.startLoop, 'startLoop');

    attempt.bootCompleted = true;
    this._bootFailures = 0;
    this.input.bind((locked) => this.onPointerLockChange(locked));
    if (Number.isFinite(attempt.sensitivity)) this.input.setSensitivity(attempt.sensitivity);

    this.hud.buildHUD();
    this.hud.setupSettings({
      sensitivity: this.input.getSensitivity(),
      volume: this._masterVolume,
      fov: this._baseFov,
      options: this.input.getOptions?.(),
      device: this.input.deviceInfo?.(),
      onChange: (settings) => this.applySettings(settings),
      onResume: () => this.resumeFromSettings(),
      onLeave: () => this.leaveMatch(),
      respawn: this._respawnAction,
      connection: {
        getNet: () => this.net,
        getContext: () => ({
          host: this._location?.host || null,
          room: this.net?.welcome?.lobby?.code || null,
          mode: this._gameplay.matchState?.mode || this.net?.welcome?.gameMode || null,
          map: this._gameplay.matchState?.map || this.net?.welcome?.map || null,
          browser: this._window?.navigator?.userAgent || null,
        }),
      },
    });
    this.hud.setupBuyMenu({
      onBuy: (weapon) => this.purchaseWeapon(weapon),
      onClose: () => this.resumeFromBuyMenu(),
    });
    this.hud.setBuyMenuState({
      open: false,
      phase: 'live',
      credits: 0,
      owned: [],
      chaosUpgrades: {},
    });
    this.hud.hideLobby();
    this._menuMusicActive = false;
    this._disarmMenuMusicGesture();
    this.audio.stopMenuMusic?.();
    this.hud.menuDone();

    this._phase = 'live';
    this._pregame.clearCompletedAttempt(attempt);
    this._liveActive = true;
    activateLive();
    if (!this._isCurrentLiveNet(attempt.net)) return false;

    flushQueuedSnapshots();
    if (!this._isCurrentLiveNet(attempt.net)) return false;

    consumeLatestAuthoritativeState();
    if (!this._isCurrentLiveNet(attempt.net)) return false;

    this.loading?.hide();
    this.syncGameplayInput();
    if (this.gameplayInputEnabled) this.input.requestLock();
    if (!this._isCurrentLiveNet(attempt.net)) return false;

    startLoop();
    return true;
  }

  _isCurrentLiveNet(net) {
    return !this._tornDown &&
      !this._disconnected &&
      this._liveActive &&
      this._phase === 'live' &&
      net === this.net;
  }

  _handleBootFailure(attempt, error) {
    if (
      this._tornDown ||
      attempt.net !== this.net ||
      (this._phase !== 'booting' && this._phase !== 'live')
    ) {
      return;
    }
    console.error('[vb] boot failed:', error);
    const message = 'boot failed: ' + (error && error.message || error);
    try {
      this._pregame.showBootStatus(attempt, message, 'err');
    } catch (_) {}
    // A failed asset task or arena build can succeed on the next join, so
    // release the partial live world and return to the menu. A repeat
    // failure (e.g. no WebGL context) stays terminal.
    if (++this._bootFailures < 2) {
      try {
        this._phase = 'leaving';
        this.closeBuyMenu();
        this.hud.closeSettings();
        this._releaseLiveResources();
        this._pregame.closeCurrentNet();
        const reason = String(error && error.message || error || 'unknown error');
        if (this.enterMenu(`Could not prepare the arena: ${reason}. Try again.`)) return;
      } catch (menuError) {
        console.error('[vb] boot failure recovery failed:', menuError);
      }
    }
    this.teardown();
    this.loading?.fail('The arena could not be prepared. Reload the game to try again.');
  }

  _releaseLiveResources() {
    this._detachGameplayListeners();
    this._liveActive = false;
    this.setGameplayInputEnabled(false);
    this.input.exit();

    if (!this._liveResourcesOwned) return;
    this._liveResourcesOwned = false;
    if (typeof this.onDisconnect === 'function') {
      try {
        this.onDisconnect();
      } catch (error) {
        console.error('[vb] live disposal callback failed:', error);
      }
    }
  }

  _connectUrl() {
    if (!this._location) throw new Error('browser location unavailable');
    const wsProtocol = this._location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProtocol}//${this._location.host}`;
  }

  _writePreference(key, value) {
    if (!this._storage) return;
    try {
      this._storage.setItem(key, value);
    } catch (_) {}
  }

  _unlockAudioQuietly() {
    try {
      Promise.resolve(this.audio.unlock()).catch(() => {});
    } catch (_) {}
  }

  _closeNet(net) {
    net.onMap = null;
    net.close();
  }

  _disposeOwned(value, label) {
    if (!value || typeof value.dispose !== 'function') return;
    try {
      void value.dispose();
    } catch (error) {
      console.error(`[vb] ${label} disposal failed:`, error);
    }
  }
}
