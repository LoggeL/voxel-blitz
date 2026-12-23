import { MOUSE_SENSITIVITY } from '../input-settings.js';
import { buyWindowOpen } from '../../../shared/modes.js';

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
}

/** Owns gameplay-input, settings, and S&D buy-menu arbitration. */
export class GameplayUiFlow {
  constructor({
    hud,
    input,
    audio,
    gameplay,
    lifecycle,
    settings,
    getNet,
    now,
    writeVolume,
    writeFov,
    unlockAudio,
    onInputEnabled = null,
    onInputDisabled = null,
  } = {}) {
    this._hud = hud;
    this._input = input;
    this._audio = audio;
    this._gameplay = gameplay;
    this._lifecycle = lifecycle;
    this._settings = settings;
    this._getNet = getNet;
    this._now = now;
    this._writeVolume = writeVolume;
    this._writeFov = writeFov;
    this._unlockAudio = unlockAudio;
    this._onInputEnabled = onInputEnabled;
    this._onInputDisabled = onInputDisabled;
    this._inputEnabled = false;
    this._lookEnabled = false;
    this._pendingPurchase = null;
    this._postRound = false;
    // Mode overlays that own the cursor (Titanfall loadout): gameplay input and look stay off while any is open.
    this._overlayBlocks = new Set();
    this._hud.setupMatchContinuation?.((roundId, map) => this._getNet()?.approveContinuation(roundId, map));
  }

  get inputEnabled() { return this._inputEnabled; }
  get overlayBlocked() { return this._overlayBlocks.size > 0; }

  /** A mode overlay takes (on) or hands back (off) the cursor; input resyncs either way. */
  setOverlayBlock(key, on) {
    const had = this._overlayBlocks.has(key);
    if (!!on === had) return;
    if (on) this._overlayBlocks.add(key); else this._overlayBlocks.delete(key);
    this.syncInput();
    if (on) this._input.exit();
  }

  /** Forget the match that ended: its result screen must not count as resumed in the next arena. */
  resetMatch() {
    this._pendingPurchase = null;
    this._postRound = false;
  }

  applySettings(nextSettings) {
    if (!nextSettings || typeof nextSettings !== 'object') return;
    const sensitivity = clampNumber(
      nextSettings.sensitivity,
      MOUSE_SENSITIVITY.min,
      MOUSE_SENSITIVITY.max,
      this._input.getSensitivity(),
    );
    const volume = clampNumber(nextSettings.volume, 0, 1, this._settings.masterVolume);
    const fov = clampNumber(nextSettings.fov, 65, 100, this._settings.baseFov);

    this._input.setSensitivity(sensitivity);
    if (typeof this._input.setOptions === 'function') this._input.setOptions(nextSettings);
    this._settings.masterVolume = volume;
    this._settings.baseFov = fov;
    this._writeVolume(String(volume));
    this._writeFov(String(fov));
    this._audio.setMasterVolume(volume);
  }

  resumeFromSettings() {
    this._hud.closeSettings();
    this.closeBuyMenu();
    this.syncInput();
    this._unlockAudio();
    if (this._lookEnabled) this._input.requestLock();
  }

  resumeFromBuyMenu() {
    if (this._lifecycle.tornDown) return;
    this.syncInput();
    this._unlockAudio();
    if (this._lookEnabled) this._input.requestLock();
  }

  /** Keyboard fallback for browsers that do not expose pointer lock (including headless QA). */
  pauseFromKeyboard() {
    const atResult = this._gameplay.matchState?.phase === 'post' && this._gameplay.running
      && this._lifecycle.liveActive && this._lifecycle.phase === 'live'
      && !this._lifecycle.disconnected && !this._lifecycle.tornDown && !this._hud.settingsOpen;
    if (!this.canUseLook() && !atResult) return false;
    this.setInputEnabled(false);
    this._hud.openSettings();
    return true;
  }

  onPointerLockChange(locked) {
    if (locked) {
      if (!this.canUseLook()) {
        this.setInputEnabled(false);
        this._input.exit();
        return;
      }
      this._hud.closeSettings();
      this.syncInput();
      this._unlockAudio();
      return;
    }

    this.setInputEnabled(false);
    if (
      this._gameplay.running &&
      this._lifecycle.phase === 'live' &&
      (this._gameplay.alive || this._gameplay.spectating) &&
      !this._lifecycle.disconnected &&
      this._gameplay.matchState?.phase !== 'post' &&
      !this._hud.isBuyMenuOpen() &&
      !this.overlayBlocked
    ) {
      this._hud.openSettings();
    }
  }

  canUseInput() {
    return !!this._gameplay.alive && this.canUseLook();
  }

  canUseLook() {
    return !!(
      this._gameplay.running &&
      this._lifecycle.liveActive &&
      this._lifecycle.phase === 'live' &&
      (this._gameplay.alive || this._gameplay.spectating) &&
      !this._lifecycle.disconnected &&
      !this._lifecycle.tornDown &&
      this._gameplay.matchState?.phase !== 'post' &&
      !this._hud.settingsOpen &&
      !this._hud.isBuyMenuOpen() &&
      !this.overlayBlocked
    );
  }

  setInputEnabled(enabled, spectating = false) {
    const next = !!enabled && !this._lifecycle.tornDown;
    const spectator = !!spectating && !next && !this._lifecycle.tornDown;
    this._input.setGameplayEnabled(next);
    this._input.setSpectatorEnabled?.(spectator);
    this._lookEnabled = next || spectator;
    if (next === this._inputEnabled) return;

    this._inputEnabled = next;
    if (next) {
      this._input.consumeBuyMenuRequest();
      if (typeof this._onInputEnabled === 'function') this._onInputEnabled();
      return;
    }
    if (typeof this._onInputDisabled === 'function') this._onInputDisabled();
  }

  syncInput() {
    this.setInputEnabled(this.canUseInput(), this.canUseLook() && this._gameplay.spectating);
  }

  restoreFocus() {
    this.syncInput();
    this._unlockAudio();
    if (this._lookEnabled) this._input.requestLock();
  }

  _isBuyPhase() {
    const match = this._gameplay.matchState;
    return buyWindowOpen(match?.mode, match?.phase, this._gameplay.selfRow?.ttt?.role);
  }

  canOpenBuyMenu() {
    return !!(
      this.canUseInput() &&
      this._isBuyPhase() &&
      this._gameplay.selfRow?.state === 'alive'
    );
  }

  toggleBuyMenuFromInput() {
    if (this._hud.isBuyMenuOpen()) {
      this._hud.toggleBuyMenu(false);
      return;
    }
    if (!this.canOpenBuyMenu()) return;

    this._hud.closeSettings();
    if (!this._hud.toggleBuyMenu(true)) return;
    this.syncBuyMenuState();
    this.setInputEnabled(false);
    this._input.exit();
  }

  closeBuyMenu() {
    if (this._hud.isBuyMenuOpen()) this._hud.toggleBuyMenu(false);
  }

  // MatchHud supplies the authoritative economy; this flow only arbitrates
  // dialog admission and the corresponding input transition.
  syncBuyMenuState() {
    const postRound = this._gameplay.matchState?.phase === 'post';
    if (postRound && !this._postRound) {
      this._hud.closeSettings();
      this.closeBuyMenu();
      this.setInputEnabled(false);
      this._input.exit();
    }
    const resumed = this._postRound && !postRound;
    this._postRound = postRound;
    const self = this._gameplay.selfRow;
    const admitted = !!(
      this._gameplay.running &&
      this._lifecycle.liveActive &&
      this._lifecycle.phase === 'live' &&
      this._gameplay.alive &&
      !this._lifecycle.disconnected &&
      this._isBuyPhase() &&
      self?.state === 'alive'
    );

    let open = this._hud.isBuyMenuOpen();
    if (open && !admitted) {
      this._hud.toggleBuyMenu(false);
      open = false;
    }
    if (!open) this.syncInput();
    if (resumed && this._lookEnabled) this._input.requestLock();
  }

  purchaseWeapon(weapon) {
    // Bastion build placements arrive from the build controller with the dialog closed.
    const build = typeof weapon === 'string' && /^bastion:[^:]+:\d+:\d+:build:/.test(weapon);
    if (
      typeof weapon !== 'string' ||
      (!build && !this._hud.isBuyMenuOpen()) ||
      !this._gameplay.matchState ||
      !this._isBuyPhase() ||
      this._gameplay.selfRow?.state !== 'alive' ||
      !this._gameplay.running ||
      this._lifecycle.disconnected
    ) {
      return false;
    }
    if (!this._getNet()?.buyWeapon(weapon)) return false;

    if (['ttt','chaos','bastion'].includes(this._gameplay.matchState.mode)) return true;
    this._pendingPurchase = { weapon, until: this._now() + 1500 };
    return true;
  }

  confirmPurchase(self = this._gameplay.selfRow) {
    const pending = this._pendingPurchase;
    if (!pending) return null;
    if (Array.isArray(self?.owned) && self.owned.includes(pending.weapon)) {
      this._pendingPurchase = null;
      return pending.weapon;
    }
    if (this._now() >= pending.until || this._gameplay.matchState?.phase !== 'prep') {
      this._pendingPurchase = null;
    }
    return null;
  }
}
