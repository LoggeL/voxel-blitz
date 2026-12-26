import {
  HudSupport,
  INVASION_BOTS_PREF,
  INVASION_DEFAULT_BOTS,
  INVASION_LOBBY,
  MAP_LABELS,
  MAP_PREVIEWS,
  modeLabelFor,
  cleanCode,
  copyInviteLink as copyInviteText,
  el,
  loadName,
  loadPref,
  loadPrefNum,
  resolveInviteBase,
  saveName,
} from './menu-constants.js';
import { loadCssChunk } from '../boot/asset-url.js';
import { LobbyInviteQr } from './lobby-invite-qr.js';
import { addMenuIcon } from './menu-icons.js';
import { buildQuickModes } from './quick-modes.js';
import { LobbyBrowser } from './lobby-browser.js';
import { LobbySettings } from './lobby-settings.js';
import { isBattlefieldMap } from '../../../shared/world/battlefields.js';
import { normalizeModeId, mapForMode } from '../../../shared/modes.js';
import { MAX_BOTS, modeAllowsBots } from '../../../shared/lobby-limits.js';
import { recordRows } from '../../../shared/invasion/extras/encore.js';
import { LobbyRoster } from './lobby-roster.js';
import { CrossfadeImage } from './crossfade-image.js';
import {
  clampMouseSensitivity,
  MOUSE_SENSITIVITY,
  SENSITIVITY_PREF_KEY,
} from '../input-settings.js';
import { buildRecordsEntry, buildSettingsEntry, buildSystemCheckEntry, buildTrainingCard, buildMenuShell, setMenuBackdrop, disposeMenuBackdrop } from './menu-chrome.js';

const LEAVE_CONFIRM_MS = 4000;
const LEAVE_PROMPT = 'PRESS ESC AGAIN TO LEAVE';

const NOOP = () => {};
const QUICK_PLAY_BOTS = 5;

export class MenuLobbyController {
  constructor(host, navigation = null) {
    this.host = host;
    this.navigation = navigation;
    this.support = new HudSupport();

    this.onMenuAction = null;
    this._lobbyCallbacks = null;
    this.lobbyDom = {};
    this.joinStatus = null;
    this._onLobbyKeyDown = null;
  }

  _sensitivity() {
    const configured = this.host.getSensitivity();
    if (Number.isFinite(+configured)) {
      return clampMouseSensitivity(configured);
    }
    return loadPrefNum(
      SENSITIVITY_PREF_KEY,
      MOUSE_SENSITIVITY.default,
      MOUSE_SENSITIVITY.min,
      MOUSE_SENSITIVITY.max,
    );
  }

  buildMenu(onAction) {
    const previousMenu = document.getElementById('menu');
    const isInitialMenu = !this.browser;
    const retry = previousMenu?.getAttribute('aria-hidden') === 'false' ? this.browser?.retry : null;
    this.browser?.dispose();
    this.onMenuAction = typeof onAction === 'function' ? onAction : NOOP;
    this.hideLobby();
    this.host.closeSettings();
    this.host.closeBuyMenuDirect();

    const root = this.support.root('menu');
    root.innerHTML = '';
    root.classList.remove('hidden');
    root.style.display = 'flex';
    root.setAttribute('aria-hidden', 'false');
    setMenuBackdrop(root, 'foundry');

    const { stage, rail } = buildMenuShell(root, { context: 'MAIN MENU' });
    const navigation = el('nav', 'vb-main-nav', rail);
    navigation.setAttribute('aria-label', 'Main menu');
    const playTab = el('span', 'vb-main-nav-current', navigation);
    playTab.textContent = 'PLAY';
    playTab.setAttribute('aria-current', 'page');
    // ARMORY is mounted into this nav later; the stylesheet keeps the codex link behind it.
    const codexLink = el('a', 'vb-main-nav-button vb-main-nav-codex', navigation, 'codex-open');
    codexLink.href = '/invasion-codex.html';
    codexLink.setAttribute('aria-label', 'Enemy codex');
    el('span', 'vb-nav-wide', codexLink).textContent = 'ENEMY';
    el('span', '', codexLink).textContent = 'CODEX';
    buildRecordsEntry(navigation, this.navigation);
    buildSystemCheckEntry(navigation, this.navigation);
    rail.insertBefore(navigation, rail.querySelector('.vb-music-control'));
    buildSettingsEntry(el('div', 'vb-main-account-nav', rail), () => this.host.openMenuSettings?.());
    const panel = el('div', 'vb-panel vb-main-menu-panel', stage);

    const primary = el('section', 'vb-menu-primary', panel, 'menu-primary-step');
    primary.setAttribute('aria-labelledby', 'menu-title');
    const deployment = el('div', 'vb-menu-deployment', primary);
    const primaryBody = el('div', 'vb-menu-primary-body', deployment);
    const title = el('h1', 'vb-title vb-deployment-title', primaryBody, 'menu-title');
    title.textContent = 'PLAY';

    const playerIdentity = el('div', 'vb-player-identity', primaryBody);
    const callsignLabel = el('label', 'vb-label', playerIdentity);
    callsignLabel.textContent = 'PLAYER NAME';
    callsignLabel.htmlFor = 'name-input';
    const nameInput = el('input', '', playerIdentity, 'name-input');
    nameInput.maxLength = 16;
    nameInput.autocomplete = 'off';
    nameInput.spellcheck = false;
    nameInput.placeholder = 'PLAYER';
    nameInput.value = loadName();

    const actionsBox = el('div', 'vb-menu-actions', primaryBody);

    const quickBox = el('div', 'vb-quick-box', actionsBox);
    const quickPlayButton = el('button', 'vb-btn vb-quick-play-btn', quickBox, 'play-btn');
    quickPlayButton.type = 'button';
    quickPlayButton.textContent = 'QUICK PLAY';
    const quickHint = el('div', 'vb-action-hint', quickBox);
    const quickModes = buildQuickModes(quickBox, quickHint);
    void quickModes.refresh();

    const invasionBox = el('div', 'vb-invasion-box', actionsBox);
    const invasionButton = el('button', 'vb-btn vb-invasion-btn', invasionBox, 'invasion-btn');
    invasionButton.type = 'button';
    invasionButton.textContent = 'INVASION';
    const invasionHint = el('div', 'vb-action-hint', invasionBox);
    invasionHint.textContent = 'CO-OP PVE · BUILD WALLS AND HOLD THE LINE AGAINST THE IRON CHOIR';
    // The furthest wave of this career, as soon as the profile is here (ui/career-store.js announceCareer).
    window.removeEventListener('vb-career-change', this._onCareerChange);
    this._onCareerChange = event => {
      const [best] = recordRows(event.detail?.invasion?.best);
      if (best) invasionHint.textContent = `CO-OP PVE AGAINST THE IRON CHOIR · YOUR BEST: WAVE ${best.wave}, ${best.text}`;
    };
    window.addEventListener('vb-career-change', this._onCareerChange);

    const createBox = el('div', 'vb-create-box', actionsBox);
    const createLobbyButton = el(
      'button',
      'vb-btn vb-create-lobby-btn',
      createBox,
      'create-lobby-btn',
    );
    createLobbyButton.type = 'button';
    createLobbyButton.textContent = 'CREATE LOBBY';
    const duelBox = el('div', 'vb-duel-box', actionsBox);
    const duelButton = el('button', 'vb-btn', duelBox, 'create-duel-btn');
    duelButton.type = 'button';
    duelButton.textContent = 'INVITE TO 1V1';
    el('div', 'vb-action-hint', duelBox).textContent = 'A PRIVATE DUEL WITH A FRIEND';
    duelButton.addEventListener('click', () => {
      if (duelButton.disabled) return;
      this.onMenuAction({ mode: 'create', gameMode: 'duel', map: 'depot', bots: 0,
        code: '', password: createPassword.value, ...getIdentity() });
    });

    const passwordOption = (parent, id, title) => {
      const details = el('details', 'vb-password-option', parent);
      el('summary', '', details).textContent = title;
      const label = el('label', '', details);
      el('span', '', label).textContent = 'PASSWORD (OPTIONAL)';
      const input = el('input', '', label, id);
      input.type = 'password';
      input.maxLength = 64;
      input.autocomplete = 'off';
      input.placeholder = 'Leave empty for an open lobby';
      return input;
    };
    const browseBox = el('div', 'vb-browse-box', actionsBox);
    const browseButton = el('button', 'vb-btn vb-browse-btn', browseBox, 'browse-lobbies-btn');
    browseButton.type = 'button';
    browseButton.textContent = 'FIND A LOBBY';
    browseButton.setAttribute('aria-haspopup', 'dialog');
    el('div', 'vb-action-hint', browseBox).textContent = 'BROWSE ROOMS OR ENTER A CODE';
    actionsBox.insertBefore(browseBox, createBox);
    for (const button of [quickPlayButton, invasionButton, browseButton, createLobbyButton, duelButton]) {
      const text = button.textContent;
      button.textContent = '';
      el('span', 'vb-action-title', button).textContent = text;
    }
    for (const [box, icon] of [[quickBox, 'arrows'], [invasionBox, 'shield'], [browseBox, 'globe'], [createBox, 'squad'], [duelBox, 'duel']]) addMenuIcon(box, icon);
    // Match-asset load bar: frosted rail with real scheduler progress. Play
    // actions stay disabled until the match asset set is ready (see setPlayReady).
    const loadBar = el('div', 'vb-load-bar', actionsBox, 'menu-load-bar');
    loadBar.hidden = true;
    const loadProgress = el('progress', '', loadBar);
    loadProgress.max = 1;
    loadProgress.value = 0;
    loadProgress.setAttribute('aria-label', 'Match asset loading progress');
    const loadLabel = el('span', 'vb-load-label', loadBar);
    loadLabel.textContent = 'LOADING MATCH ASSETS…';
    this._loadBar = loadBar;
    this._loadProgress = loadProgress;
    this._loadLabel = loadLabel;
    const createPassword = passwordOption(actionsBox, 'create-password-input', 'Set a lobby password');

    this.joinStatus = el('div', 'vb-status', primaryBody, 'join-status');
    this.joinStatus.setAttribute('role', 'status');
    this.joinStatus.setAttribute('aria-live', 'polite');

    const trainingButton = buildTrainingCard(deployment);
    this._playButtons = [quickPlayButton, invasionButton, createLobbyButton, duelButton, trainingButton];

    el('aside', 'vb-menu-showcase', primary).setAttribute('aria-label', 'Your account and career');


    const getIdentity = () => {
      const name = nameInput.value.trim().slice(0, 16) || 'PLAYER';
      saveName(name);
      return { name, sensitivity: this._sensitivity() };
    };

    const triggerQuick = () => {
      if (quickPlayButton.disabled) return;
      this.onMenuAction({
        mode: 'quick',
        quick: quickModes.id,
        bots: QUICK_PLAY_BOTS,
        code: '',
        ...getIdentity(),
      });
    };

    const triggerCreate = () => {
      if (createLobbyButton.disabled) return;
      const gameMode = normalizeModeId(loadPref('vb-mode', 'fun'), 'fun');
      this.onMenuAction({ mode: 'create', gameMode,
        map: mapForMode(gameMode, loadPref('vb-map', 'foundry')),
        bots: !modeAllowsBots(gameMode) ? 0 : Math.round(loadPrefNum('vb-bots', 3, 0, MAX_BOTS)),
        code: '', password: createPassword.value, ...getIdentity() });
    };

    this.browser = new LobbyBrowser(root, (code, password) => {
      this.onMenuAction({ mode: 'join', code, password, ...getIdentity() });
    }, triggerCreate, this.navigation);
    browseButton.addEventListener('click', () => {
      if (browseButton.disabled) return;
      this.browser.show({}, browseButton);
    });
    createPassword.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); triggerCreate(); }
    });

    invasionButton.addEventListener('click', () => {
      if (invasionButton.disabled) return;
      this.onMenuAction({ mode: 'create', gameMode: INVASION_LOBBY.gameMode, map: INVASION_LOBBY.map,
        bots: Math.round(loadPrefNum(INVASION_BOTS_PREF, INVASION_DEFAULT_BOTS, 0, MAX_BOTS)),
        code: '', password: createPassword.value, ...getIdentity() });
    });
    trainingButton.addEventListener('click', () => {
      if (trainingButton.disabled) return;
      this.onMenuAction({ mode: 'create', gameMode: 'training', map: 'killhouse', bots: 0,
        directStart: true,
        code: '', ...getIdentity() });
    });
    quickPlayButton.addEventListener('click', triggerQuick);
    createLobbyButton.addEventListener('click', triggerCreate);

    nameInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        triggerQuick();
      }
    });

    let prefillCode = '';
    try {
      const params = new URLSearchParams(window.location.search);
      const paramCode = params.get('lobby');
      if (paramCode) prefillCode = cleanCode(paramCode);
    } catch (_) {}

    if (prefillCode) this.browser.codeInput.value = prefillCode;
    if (retry || (isInitialMenu && prefillCode)) {
      this.browser.show(retry || { code: prefillCode }, browseButton);
      if (!retry) this.showJoinState(`INVITE CODE DETECTED: ${prefillCode}`, 'ok');
    } else {
      this.support.defer(() => {
        try {
          if (document.getElementById('name-input') === nameInput) {
            nameInput.focus();
            if (nameInput.value) nameInput.select();
          }
        } catch (_) {}
      });
    }
    // Re-apply the latched asset gate; a rebuilt menu keeps the last state pushed by main.js.
    this.setPlayReady(this._playReady === true, this._playProgress);
  }

  /** Gate every match entry on the background asset set. Progress is only ever
   * real scheduler fractions; a rebuild re-applies the last pushed state. */
  setPlayReady(ready, { fraction = 0, label = '' } = {}) {
    this._playReady = ready === true;
    this._playProgress = { fraction, label };
    for (const button of this._playButtons || []) button.disabled = !this._playReady;
    this.browser?.setPlayReady(this._playReady);
    if (!this._loadBar) return;
    this._loadBar.hidden = this._playReady;
    if (!this._playReady) {
      this._loadProgress.value = Math.max(0, Math.min(1, Number(fraction) || 0));
      if (label) this._loadLabel.textContent = label;
    }
  }

  showJoinState(message, tone = '') {
    if (this.browser?.dialog.open) {
      this.browser.showJoinState(message, tone);
      return;
    }
    const status = document.getElementById('join-status') || this.joinStatus;
    if (status) {
      status.textContent = message || '';
      status.classList.toggle('ok', tone === 'ok');
      status.classList.toggle('err', tone === 'err');
    }
  }

  ensureLobbyDom() {
    if (this.lobbyDom.root) return this.lobbyDom.root;

    const root = this.support.root('lobby', {
      className: 'hidden',
      attributes: {
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'lobby-title',
        'aria-hidden': 'true',
      },
    });

    root.innerHTML = '';
    void loadCssChunk('lobby');
    setMenuBackdrop(root, 'foundry');
    const { stage } = buildMenuShell(root, { context: 'LOBBY' });
    const panel = el('div', 'vb-lobby-panel', stage);

    const title = el('h2', 'vb-title', panel, 'lobby-title');
    title.textContent = 'SQUAD BRIEFING';
    const sub = el('div', 'vb-sub', panel);
    sub.textContent = 'Choose your arena. Get your squad ready.';

    // Header row: the invite sits beside the title so the code is on screen before any scrolling.
    const inviteCard = el('div', 'vb-lobby-card vb-lobby-invite-card', panel);
    el('h3', 'vb-lobby-section-title', inviteCard).textContent = 'INVITE YOUR SQUAD';
    const codeHeader = el('div', 'vb-lobby-code-row', inviteCard);
    el('span', 'vb-label', codeHeader).textContent = 'ROOM CODE';
    const codeValue = el('span', 'vb-lobby-code-val', codeHeader, 'lobby-code-val');
    codeValue.textContent = '-----';

    const inviteRow = el('div', 'vb-invite-row', inviteCard);
    const inviteInput = el('input', 'vb-invite-input', inviteRow, 'lobby-invite-input');
    inviteInput.type = 'text';
    inviteInput.readOnly = true;
    inviteInput.setAttribute('aria-label', 'Lobby Invite Link');
    inviteInput.spellcheck = false;
    inviteInput.autocomplete = 'off';
    inviteInput.addEventListener('click', () => {
      try { inviteInput.select(); } catch (_) {}
    });

    const copyButton = el('button', 'vb-btn-copy', inviteRow, 'lobby-copy-btn');
    copyButton.type = 'button';
    copyButton.textContent = 'COPY LINK';
    copyButton.setAttribute('aria-label', 'Copy Invite Link');
    copyButton.addEventListener('click', () => {
      void this.copyInviteLink(inviteInput.value);
    });

    const qr = new LobbyInviteQr(root, this.navigation);
    const qrButton = el('button', 'vb-btn-copy', inviteRow, 'lobby-qr-btn');
    qrButton.type = 'button';
    qrButton.textContent = 'QR CODE';
    qrButton.setAttribute('aria-haspopup', 'dialog');
    qrButton.setAttribute('aria-label', 'Show lobby invitation QR code');
    qrButton.addEventListener('click', () => {
      void qr.show(inviteInput.value, codeValue.textContent, qrButton).catch(() => {
        this.showLobbyStatus('Could not display the QR code. Please use the invite link.', 'err');
      });
    });

    const metaCard = el('div', 'vb-lobby-card vb-lobby-meta-card', panel);
    const metaHeader = el('div', 'vb-lobby-meta-header', metaCard);
    el('span', 'vb-label', metaHeader).textContent = 'MISSION SETUP';
    const missionStatus = el('div', 'vb-lobby-mission-status', metaHeader);
    el('span', 'vb-online-dot', missionStatus).setAttribute('aria-hidden', 'true');
    el('span', '', missionStatus).textContent = 'WAITING FOR OPERATORS';

    const missionFrame = el('div', 'vb-lobby-mission-frame', metaCard);
    const missionPreview = el('img', 'vb-lobby-mission-image', missionFrame, 'lobby-map-preview');
    const missionFade = new CrossfadeImage(missionFrame, missionPreview);
    missionPreview.width = 720;
    missionPreview.height = 360;

    const settings = new LobbySettings(metaCard, (value) => this._lobbyCallbacks?.onConfigure?.(value));

    // Name plate over the map preview, filled from the authoritative lobby state.
    const chipsRow = el('div', 'vb-lobby-chips-row', missionFrame);

    const modeChip = el('div', 'vb-lobby-chip vb-lobby-mode-chip', chipsRow);
    el('span', 'vb-chip-label', modeChip).textContent = 'MODE';
    const modeValue = el('span', 'vb-chip-val', modeChip, 'lobby-mode-val');
    modeValue.textContent = 'SEARCH & DESTROY';

    const mapChip = el('div', 'vb-lobby-chip vb-lobby-map-chip', chipsRow);
    el('span', 'vb-chip-label', mapChip).textContent = 'MAP';
    const mapValue = el('span', 'vb-chip-val', mapChip, 'lobby-map-val');
    mapValue.textContent = 'CITADEL';

    const rosterCard = el('div', 'vb-lobby-card vb-roster-card', panel);
    const roster = new LobbyRoster(rosterCard, {
      onTeam: (id, team) => this._lobbyCallbacks?.onTeam?.(id, team),
      onBotDifficulty: (id, difficulty) => this._lobbyCallbacks?.onBotDifficulty?.(id, difficulty),
      onRecords: (opener, state) => void import('./records-page.js')
        .then(({ openRecords }) => openRecords({ navigation: this.navigation, opener, lobby: { difficulty: state?.invasionDifficulty } })),
    });

    const actionsRow = el('div', 'vb-lobby-actions', panel);

    const leaveButton = el('button', 'vb-btn vb-btn-leave', actionsRow, 'lobby-leave-btn');
    leaveButton.type = 'button';
    leaveButton.textContent = 'LEAVE';
    leaveButton.addEventListener('click', () => {
      if (this._lobbyCallbacks && typeof this._lobbyCallbacks.onLeave === 'function') {
        this._lobbyCallbacks.onLeave();
      }
    });

    const readyButton = el('button', 'vb-btn vb-btn-ready', actionsRow, 'lobby-ready-btn');
    readyButton.type = 'button';
    readyButton.textContent = 'MARK READY';
    readyButton.setAttribute('aria-pressed', 'false');
    readyButton.addEventListener('click', () => {
      if (this._lobbyCallbacks && typeof this._lobbyCallbacks.onReady === 'function') {
        const currentReady = readyButton.getAttribute('aria-pressed') === 'true';
        this._lobbyCallbacks.onReady(!currentReady);
      }
    });

    const startButton = el('button', 'vb-btn vb-btn-start', actionsRow, 'lobby-start-btn');
    startButton.type = 'button';
    startButton.textContent = 'START MATCH';
    startButton.disabled = true;
    startButton.setAttribute('aria-disabled', 'true');
    startButton.addEventListener('click', () => {
      if (startButton.disabled) return;
      if (this._lobbyCallbacks && typeof this._lobbyCallbacks.onStart === 'function') {
        this._lobbyCallbacks.onStart();
      }
    });

    const waitingHint = el(
      'div',
      'vb-lobby-waiting-hint',
      actionsRow,
      'lobby-waiting-hint',
    );
    waitingHint.setAttribute('role', 'status');
    waitingHint.setAttribute('aria-atomic', 'true');
    waitingHint.style.display = 'none';

    // Copy and launch messages live in the always-visible action bar.
    const status = el('div', 'vb-status', actionsRow, 'lobby-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');

    this.lobbyDom = {
      root,
      panel,
      modeVal: modeValue,
      mapVal: mapValue,
      missionPreview,
      missionFade,
      settings,
      codeVal: codeValue,
      inviteInput,
      copyBtn: copyButton,
      qr,
      roster,
      leaveBtn: leaveButton,
      readyBtn: readyButton,
      startBtn: startButton,
      waitingHint,
      status,
      scrollers: [metaCard, settings.root, rosterCard, roster.list],
    };

    if (!this._onLobbyKeyDown) {
      this._onLobbyKeyDown = (event) => {
        if (root.classList.contains('hidden') || root.style.display === 'none') return;
        if (this.lobbyDom.qr?.isOpen) return;
        if (this.host.isSettingsOpen()) return;
        if (this.host.isBuyMenuOpen()) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          // A held key must not count as the confirming second press.
          if (event.repeat) return;
          if (!this._leaveTimer) {
            this._armLeave();
            return;
          }
          this._disarmLeave();
          if (this._lobbyCallbacks && typeof this._lobbyCallbacks.onLeave === 'function') {
            this._lobbyCallbacks.onLeave();
          }
        }
      };
      document.addEventListener('keydown', this._onLobbyKeyDown);
    }

    return root;
  }

  showLobby(state, { onReady, onStart, onLeave, onConfigure, onTeam, onBotDifficulty } = {}) {
    this.host.closeSettings();
    if (this.host.isBuyMenuOpen()) this.host.toggleBuyMenu(false);
    else this.host.closeBuyMenuDirect();

    this._disarmLeave();
    this._lobbyCallbacks = { onReady, onStart, onLeave, onConfigure, onTeam, onBotDifficulty };
    this.navigation?.open(this, () => this._lobbyCallbacks?.onLeave?.());
    const menu = document.getElementById('menu');
    if (menu) {
      menu.classList.add('hidden');
      menu.style.display = 'none';
      menu.setAttribute('aria-hidden', 'true');
    }

    const root = this.ensureLobbyDom();
    root.classList.remove('hidden');
    root.style.display = 'flex';
    root.setAttribute('aria-hidden', 'false');

    this.updateLobby(state);
    // A reused lobby keeps old scroll offsets; every visit starts at the top.
    for (const scroller of [root, ...(this.lobbyDom.scrollers || [])]) scroller.scrollTop = 0;

    this.support.defer(() => {
      try {
        if (
          this.lobbyDom.root?.getAttribute('aria-hidden') === 'false'
          && this.lobbyDom.readyBtn
        ) {
          // Focusing must never scroll the briefing away from its title and invite code.
          this.lobbyDom.readyBtn.focus({ preventScroll: true });
        }
      } catch (_) {}
    });
  }

  updateLobby(state) {
    if (!state) return;
    this.ensureLobbyDom();
    const dom = this.lobbyDom;
    if (!dom || !dom.root) return;

    const gameMode = state.gameMode || 'fun';
    const map = state.map || 'foundry';
    setMenuBackdrop(dom.root, map);
    if (dom.modeVal) dom.modeVal.textContent = modeLabelFor(gameMode, map, state.conquestVariant);
    if (dom.mapVal) dom.mapVal.textContent = MAP_LABELS[map] || map.toUpperCase();
    dom.missionFade.set(MAP_PREVIEWS[map] || MAP_PREVIEWS.foundry, `${MAP_LABELS[map] || map} arena preview`);

    const code = cleanCode(state.code) || state.code || '-----';
    if (dom.codeVal) dom.codeVal.textContent = code;

    const inviteUrl = `${resolveInviteBase()}?lobby=${code}`;
    if (dom.inviteInput && dom.inviteInput.value !== inviteUrl) {
      dom.inviteInput.value = inviteUrl;
    }

    const members = Array.isArray(state.members) ? [...state.members] : [];
    const humans = members.filter((member) => !member.bot);
    const readyHumans = humans.filter((member) => !!member.ready).length;
    const totalHumans = humans.length;
    const allHumansReady = totalHumans > 0 && readyHumans === totalHumans
      && (gameMode !== 'duel' || totalHumans === 2);

    dom.roster.update(state);
    const self = humans.find(member => String(member.id) === String(state.selfId));
    const selfReady = !!self?.ready;
    const needsReady = !!self && !selfReady && state.phase !== 'live';
    const last = needsReady && totalHumans > 1 && readyHumans === totalHumans - 1;
    dom.readyBtn.classList.toggle('needs-ready', needsReady);
    dom.readyBtn.classList.toggle('last-to-ready', last);
    dom.readyBtn.classList.toggle('is-ready', selfReady);
    dom.readyBtn.setAttribute('aria-pressed', String(selfReady));
    dom.readyBtn.textContent = selfReady ? 'CANCEL READY' : 'MARK READY';

    const isHost =
      state.selfId != null
      && state.host != null
      && String(state.selfId) === String(state.host);
    dom.settings.update(state, isHost);
    // Non-default battlefields derive their metadata in a worker while the lobby fills (Frontier's at menu boot).
    if (isBattlefieldMap(state.map) && state.map !== 'frontier') {
      void import('../engine/map-meta-prewarm.js').then((m) => m.prewarmBattlefieldMetadata(state.map)).catch(() => {});
    }
    if (isHost) {
      if (dom.startBtn) {
        dom.startBtn.style.display = 'block';
        dom.startBtn.disabled = !allHumansReady;
        dom.startBtn.setAttribute('aria-disabled', allHumansReady ? 'false' : 'true');
        dom.startBtn.title = allHumansReady ? 'Launch Match' : 'All human players must be ready';
      }
    } else {
      if (dom.startBtn) dom.startBtn.style.display = 'none';
    }
    // Keep the reminder separate from copy, launch and connection feedback.
    const hint = needsReady ? (last ? 'WAITING ON YOU' : 'YOU’RE NOT READY')
      : isHost ? '' : allHumansReady ? 'WAITING FOR HOST' : `${readyHumans}/${totalHumans} READY`;
    dom.waitingHint.classList.toggle('needs-ready', needsReady);
    dom.waitingHint.classList.toggle('last-to-ready', last);
    dom.waitingHint.style.display = hint ? 'block' : 'none';
    if (dom.waitingHint.textContent !== hint) dom.waitingHint.textContent = hint;
  }

  /** Esc is easy to hit by accident, so the first press only asks. */
  _armLeave() {
    const button = this.lobbyDom.leaveBtn;
    if (!button) return;
    button.textContent = 'LEAVE?';
    button.classList.add('is-armed');
    this.showLobbyStatus(LEAVE_PROMPT, 'err');
    this._leaveTimer = setTimeout(() => this._disarmLeave(), LEAVE_CONFIRM_MS);
  }

  _disarmLeave() {
    if (!this._leaveTimer) return;
    clearTimeout(this._leaveTimer);
    this._leaveTimer = null;
    const button = this.lobbyDom.leaveBtn;
    if (button) {
      button.textContent = 'LEAVE';
      button.classList.remove('is-armed');
    }
    // A newer copy or launch message stays.
    if (this.lobbyDom.status?.textContent === LEAVE_PROMPT) this.showLobbyStatus('');
  }

  hideLobby() {
    this._disarmLeave();
    this.lobbyDom.qr?.close();
    this.navigation?.close(this);
    const root = document.getElementById('lobby');
    if (root) {
      root.classList.add('hidden');
      root.style.display = 'none';
      root.setAttribute('aria-hidden', 'true');
    }
    this._lobbyCallbacks = null;
  }

  isLobbyOpen() {
    return this.lobbyDom.root?.getAttribute('aria-hidden') === 'false';
  }

  showLobbyStatus(message, tone = '') {
    const status = document.getElementById('lobby-status') || this.lobbyDom.status;
    if (!status) return;
    status.textContent = message || '';
    status.classList.toggle('ok', tone === 'ok');
    status.classList.toggle('err', tone === 'err');
  }

  async copyInviteLink(url) {
    const copied = await copyInviteText(url);
    if (copied) {
      this.showLobbyStatus('INVITE LINK COPIED TO CLIPBOARD', 'ok');
    } else {
      this.showLobbyStatus('CLIPBOARD DENIED — SELECT & COPY LINK ABOVE', 'err');
    }
    return copied;
  }

  dispose() {
    this.browser?.dispose();
    if (this._onCareerChange) window.removeEventListener('vb-career-change', this._onCareerChange);
    this._onCareerChange = null;
    this.browser = null;
    const doc = typeof document !== 'undefined' ? document : null;
    if (this._onLobbyKeyDown) {
      if (doc) doc.removeEventListener('keydown', this._onLobbyKeyDown);
      this._onLobbyKeyDown = null;
    }

    if (doc) this.hideLobby();
    else this._lobbyCallbacks = null;

    this.lobbyDom.missionFade?.dispose();
    if (this.lobbyDom.root) disposeMenuBackdrop(this.lobbyDom.root);
    this.support.dispose();
    this.onMenuAction = null;
    this._lobbyCallbacks = null;
    this.joinStatus = null;
    this.lobbyDom = {};
  }
}
