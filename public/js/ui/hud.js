// Coordinates the gameplay, menu, settings, and combat presentation owners.
import { BuyMenuController } from './buy-menu.js';
import { CombatHudController } from './combat-hud.js';
import { GameplayHud } from './gameplay-hud.js';
import { MenuLobbyController } from './menu-lobby.js';
import { MenuHistory } from './menu-history.js';
import { SettingsController } from './settings-panel.js';
import { SpectatorHud } from './spectator-hud.js';
import { WeaponWheelController } from './weapon-wheel.js';

export class HUD {
  constructor() {
    this._disposed = false;
    const bootHistory = typeof window !== 'undefined' ? window.__vbMenuBoot?.menuHistory : null;
    this.menuHistory = bootHistory && !bootHistory.disposed ? bootHistory : new MenuHistory();
    const readModel = {};
    Object.defineProperties(readModel, {
      dead: { enumerable: true, get: () => this.combat?.dead || false },
      painImpulse: { enumerable: true, get: () => this.combat?.painImpulse || 0 },
    });

    this.menu = new MenuLobbyController({
      closeSettings: () => this.closeSettings(),
      closeBuyMenuDirect: () => this.buy.closeBuyMenuDirect(),
      toggleBuyMenu: (force) => this.toggleBuyMenu(force),
      isBuyMenuOpen: () => this.isBuyMenuOpen(),
      isSettingsOpen: () => this.settingsOpen,
      getSensitivity: () => this.settings._settingsConfig.sensitivity,
      openMenuSettings: () => this.onMenuSettings?.(),
    }, this.menuHistory);

    this.settings = new SettingsController(
      {
        isLobbyOpen: () => this.menu.isLobbyOpen(),
        getMatchSummary: () => ({
          mode: this.gameplay?.match?._latestMatch?.mode || null,
          map: this.gameplay?.match?._latestMatch?.map || null,
          players: this.gameplay?.match?._latestPlayers?.length || 0,
        }),
      },
      () => this.buy.closeBuyMenuDirect(),
      this.menuHistory,
    );
    this.buy = new BuyMenuController(
      {
        mode: () => this.gameplay?.match?._latestMatch?.mode || null,
        isAlive: () => this.gameplay?.st?.alive !== false,
        settingsOpen: () => this.settings.isOpen,
        isLobbyOpen: () => this.menu.isLobbyOpen(),
      },
      () => this.closeSettings(),
      this.menuHistory,
    );

    this.gameplay = new GameplayHud({
      ensureSettings: () => this.settings.ensureSettings(),
      ensureBuyMenu: () => this.buy.ensureBuyMenu(),
      onBuyMenuState: (state) => this.buy.setBuyMenuState(state),
      onBeforeBuild: () => this.combat?.reset(),
      readModel,
    });
    // Match snapshots are also the authoritative source for combat names.
    this.gameplay.match.onPlayers = (players, match, selfRow) => {
      // Killfeed names need every row, including Bastion NPCs the roster filters out.
      this.combat.setNames(this.gameplay.match._allPlayers?.length ? this.gameplay.match._allPlayers : players);
      this.gameplay.setPlayers(players, match, selfRow);
    };

    this.combat = new CombatHudController({
      dom: this.gameplay.dom,
      matchDom: this.gameplay.matchDom,
      state: this.gameplay.st,
      isBuilt: () => this.gameplay.built,
      getHudRoot: () => (typeof document !== 'undefined' ? document.getElementById('hud') : null),
      closeBuyMenuDirect: () => this.buy.closeBuyMenuDirect(),
      resetScope: () => this.gameplay.resetScope(),
      setReloadProgress: (value) => this.gameplay.setReloadProgress(value),
      hideCrosshairForAds: (hidden) => this.gameplay.hideCrosshairForAds(hidden),
      updateCrosshairStress: (panic, pain, alive) => (
        this.gameplay.updateCrosshairStress(panic, pain, alive)
      ),
    });
    this.spectator = new SpectatorHud();
    this.wheel = new WeaponWheelController();
  }

  get settingsOpen() { return this.settings.isOpen; }

  setupMatchContinuation(onContinue) { this.gameplay.match.result.onContinue = onContinue; }
  setupMatchScene(hold) { this.gameplay.match.sceneHold = hold; }

  buildMenu(callback) { return this.menu.buildMenu(callback); }
  showJoinState(message, tone = '') { return this.menu.showJoinState(message, tone); }
  showLobby(state, callbacks = {}) { return this.menu.showLobby(state, callbacks); }
  updateLobby(state) { return this.menu.updateLobby(state); }
  hideLobby() { return this.menu.hideLobby(); }
  showLobbyStatus(message, tone = '') { return this.menu.showLobbyStatus(message, tone); }

  setupSettings(config = {}) { return this.settings.setupSettings(config); }
  openSettings() { return this.settings.openSettings(); }
  closeSettings() { return this.settings.closeSettings(); }
  setDeviceInfo(device = {}) {
    globalThis.document?.documentElement?.classList?.toggle('vb-pad-active', !!device.padActive);
    this.gameplay.setDeviceLabels(device);
    return this.settings.setDeviceInfo(device);
  }

  setupSpectator(config = {}) { return this.spectator.setup(config); }
  setSpectatorState(state = {}) { return this.spectator.setState(state); }

  setupBuyMenu(config = {}) { return this.buy.setupBuyMenu(config); }
  setBuyMenuState(state = {}) { return this.buy.setBuyMenuState(state); }
  /** Bastion build: armory cards hand a blueprint to the game's build controller. */
  setStructureCallback(onSelectStructure) { return this.buy.setStructureCallback(onSelectStructure); }
  setSelectedStructure(kind) { return this.buy.setSelectedStructure(kind); }
  purchaseBastion(action, item = null, cell = null, facing = 0) { return this.buy.purchaseBastion(action, item, cell, facing); }
  setMapMeta(meta) { return this.gameplay.match.setMapMeta(meta); }
  bastionBanner(text, holdMs) { return this.gameplay.match.pushBastionBanner(text, holdMs); }
  setBuildState(state) { return this.gameplay.match.setBuildState(state); }
  toggleBuyMenu(force) { return this.buy.toggleBuyMenu(force); }
  isBuyMenuOpen() { return this.buy.isBuyMenuOpen(); }

  setupWeaponWheel(config = {}) { return this.wheel.setup(config); }
  setWeaponWheelState(state = {}) { return this.wheel.setState(state); }
  isWeaponWheelOpen() { return this.wheel.isOpen(); }
  requestWheelCancel() {
    if (!this.wheel.isOpen()) return false;
    return this.wheel.requestCancel();
  }
  weaponWheelHighlight() { return this.wheel.highlightedSlot(); }
  weaponWheelRadius() { return this.wheel.radius(); }

  /** Grenade pouch radial; normally painted from setState's grenadePouch* fields. */
  setupGrenadePouch(config = {}) { return this.gameplay.pouch.setup(config); }
  setGrenadePouchState(state = {}) { return this.gameplay.pouch.setState(state); }
  isGrenadePouchOpen() { return this.gameplay.pouch.isOpen(); }
  grenadePouchRadius() { return this.gameplay.pouch.radius(); }

  buildHUD() {
    this.gameplay.buildHUD();
    this.spectator.build(document.getElementById('hud'));
  }

  menuDone() { return this.gameplay.menuDone(); }
  setMatchState(match, selfRow, players, serverNow) {
    if (match?.mode === 'ttt' && !this._tttKillfeedHidden) this.combat.clearKillfeed();
    this._tttKillfeedHidden = match?.mode === 'ttt';
    const feed = this.combat.dom.kf;
    if (feed) {
      if (feed.hidden) feed.hidden = false;
      const ttt = String(this._tttKillfeedHidden);
      if (feed.dataset.ttt !== ttt) feed.dataset.ttt = ttt;
    }
    return this.gameplay.match.setMatchState(match, selfRow, players, serverNow);
  }
  setState(state) { return this.gameplay.setState(state); }
  setScoreboard(visible) { return this.gameplay.setScoreboard(visible); }
  /** Touch tap on the world: opens the scoreboard from the match header, or closes it again. */
  touchTap(x, y) { return this.gameplay.touchTap(x, y); }
  closeTouchScoreboard() { return this.gameplay.setTouchScoreboard(false); }
  get touchScoreboardOpen() { return this.gameplay.touchScoreboardOpen; }
  setTelemetry(frameDt, stats, atMs, frameStats = null) {
    this.settings.connection.frame(atMs, this.settingsOpen);
    if (this.settingsOpen) this.settings.frameRate.update(frameStats);
    return this.gameplay.setTelemetry(frameDt, stats, atMs, frameStats);
  }
  setScope(visible) { return this.gameplay.setScope(visible); }

  bodyIdentified(event) { if (this._tttKillfeedHidden) return this.combat.bodyIdentified(event); }
  killfeed(event) { if (!this._tttKillfeedHidden) return this.combat.killfeed(event, this.gameplay.scoreboardSelfId); }
  hitmark(headshot) { return this.combat.hitmark(headshot); }
  powerup(event) { return this.gameplay.powerups.collected(event); }
  clearPowerups() { return this.gameplay.powerups.reset(); }
  setPainImpulse(value) { return this.combat.setPainImpulse(value); }
  showDamageDirection(source, getPose) { return this.combat.showDamageDirection(source, getPose); }
  /** A SUDSBLASTER pop soaked the local player for `ms` (server `evHit.soak`). */
  soak(ms) { return this.gameplay.bubble.soak(ms); }
  clearDamage() { return this.combat.clearDamage(); }
  hideDeathNote() { return this.combat.hideDeathNote(); }
  setDeathBrutality(value) { return this.combat.setDeathBrutality(value); }
  setDead(dead, killer = '', recap = '', cosmetics = null, unitType = null) { return this.combat.setDead(dead, killer, recap, cosmetics, unitType); }
  spawnDamage(amount, x, y, visible = true, headshot = false, stackKey = null) {
    return this.combat.spawnDamage(amount, x, y, visible, headshot, stackKey);
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.menuHistory.dispose();
    this.combat.dispose();
    this.gameplay.dispose();
    this.buy.dispose();
    this.settings.dispose();
    this.spectator.dispose();
    this.wheel.dispose();
    this.menu.dispose();
  }
}
