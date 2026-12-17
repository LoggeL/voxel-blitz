// Ultra-lean main menu boot shell. Renders an interactive, playable main menu
// immediately from ~10 tiny modules without blocking on /api/account,
// /api/career, main.js, Three.js, Blender assets, or audio decoding.
// Heavy systems (main.js, match-runtime, Blender models, audio samples, Armory,
// LobbyBrowser) load concurrently in the background or on demand on click.

import { loadingScreen, formatBytes } from '../ui/loading-screen.js';
import { AssetScheduler } from './asset-scheduler.js';
import { assetUrl, loadCssChunk } from './asset-url.js';
import { getBootstrap } from './bootstrap.js';
import { buildMenuShell, setMenuBackdrop } from '../ui/menu-chrome.js';
import { MenuHistory } from '../ui/menu-history.js';
import { addMenuIcon } from '../ui/menu-icons.js';
import { musicVolume } from '../audio/music-volume.js';
import {
  INVASION_BOTS_PREF,
  INVASION_DEFAULT_BOTS,
  INVASION_LOBBY,
  cleanCode,
  el,
  loadName,
  loadPref,
  loadPrefNum,
  saveName,
} from '../ui/menu-constants.js';
import {
  clampMouseSensitivity,
  MOUSE_SENSITIVITY,
  SENSITIVITY_PREF_KEY,
} from '../input-settings.js';

const QUICK_PLAY_BOTS = 5;
const MAX_BOTS = 31;

function readSensitivity() {
  return clampMouseSensitivity(loadPrefNum(
    SENSITIVITY_PREF_KEY,
    MOUSE_SENSITIVITY.default,
    MOUSE_SENSITIVITY.min,
    MOUSE_SENSITIVITY.max,
  ));
}

/** Count matching resource responses while `run` is pending; detail is files and bytes. */
export function observeResources(pattern, report, run) {
  let files = 0, bytes = 0, observer = null;
  const note = (entries) => {
    for (const entry of entries) {
      if (!pattern.test(entry.name)) continue;
      files++;
      bytes += entry.transferSize || entry.encodedBodySize || 0;
    }
    const size = formatBytes(bytes);
    report({ detail: `${files} FILES${size ? ` · ${size}` : ''}` });
  };
  try {
    observer = new PerformanceObserver((list) => note(list.getEntries()));
    observer.observe({ type: 'resource', buffered: false });
  } catch { /* the detail line is optional */ }
  return Promise.resolve().then(run).finally(() => observer?.disconnect());
}

export function startMenuBoot() {
  const boot = window.__vbBoot || { startedAt: performance.now(), phases: {} };
  const assets = new AssetScheduler({ onChange: () => renderAssetStatus() });
  const menuHistory = new MenuHistory();
  const state = {
    assets,
    menuHistory,
    bootstrap: null,
    bootstrapPromise: null,
    mainModule: null,
    mainPromise: null,
    accounts: null,
    accountsPromise: null,
    career: null,
    careerPromise: null,
    browser: null,
    browserPromise: null,
    pendingAction: null,
    musicGestureArmed: false,
    menuMusicRequested: false,
    user: null,
    guestName: null,
    disposed: false,
  };
  try { state.guestName = localStorage.getItem('vb-guest-name'); } catch { state.guestName = null; }
  window.__vbMenuBoot = state;

  // Configure music volume early so the rail slider reflects saved prefs before AudioContext exists.
  musicVolume.configure(typeof localStorage !== 'undefined' ? localStorage : null);

  // Build #menu immediately so first paint has the full interactive menu shell.
  const root = document.getElementById('menu') || el('div', '', document.body, 'menu');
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

  const careerOpen = el('button', 'vb-main-nav-button', navigation, 'career-open');
  careerOpen.type = 'button';
  careerOpen.setAttribute('aria-haspopup', 'dialog');
  el('span', 'vb-nav-label', careerOpen).textContent = 'ARMORY';
  const careerBadge = el('span', 'vb-nav-badge', careerOpen);
  careerBadge.setAttribute('aria-hidden', 'true');
  careerBadge.textContent = '0';
  careerBadge.hidden = true;

  const codexLink = el('a', 'vb-main-nav-button vb-main-nav-codex', navigation, 'codex-open');
  codexLink.href = '/invasion-codex.html';
  codexLink.setAttribute('aria-label', 'Enemy codex');
  el('span', 'vb-nav-wide', codexLink).textContent = 'ENEMY';
  el('span', '', codexLink).textContent = 'CODEX';

  rail.insertBefore(navigation, rail.querySelector('.vb-music-control'));
  const accountNav = el('div', 'vb-main-account-nav', rail);
  const accountNavOpen = el('button', 'vb-main-nav-button', accountNav, 'account-nav-open');
  accountNavOpen.type = 'button';
  accountNavOpen.setAttribute('aria-haspopup', 'dialog');
  accountNavOpen.textContent = 'LOG IN';
  accountNavOpen.setAttribute('aria-label', 'LOG IN');
  accountNavOpen.title = 'LOG IN';

  const panel = el('div', 'vb-panel vb-main-menu-panel', stage);
  const primary = el('section', 'vb-menu-primary', panel, 'menu-primary-step');
  primary.setAttribute('aria-labelledby', 'menu-title');
  const deployment = el('div', 'vb-menu-deployment', primary);
  const primaryBody = el('div', 'vb-menu-primary-body', deployment);
  const title = el('h1', 'vb-title vb-deployment-title', primaryBody, 'menu-title');
  title.textContent = 'PLAY';

  const mobilePrompt = el('div', 'vb-account-mobile-prompt', primaryBody, 'account-mobile-prompt');
  el('span', '', mobilePrompt).textContent = 'SAVE YOUR XP';
  const mobileRegister = el('button', 'vb-account-button', mobilePrompt, 'account-mobile-open');
  mobileRegister.type = 'button';
  mobileRegister.textContent = 'CREATE ACCOUNT';
  mobileRegister.setAttribute('aria-haspopup', 'dialog');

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
  nameInput.addEventListener('input', () => {
    if (!state.user && !nameInput.readOnly) {
      state.guestName = nameInput.value;
      try { localStorage.setItem('vb-guest-name', state.guestName); } catch {}
    }
  });

  const actionsBox = el('div', 'vb-menu-actions', primaryBody);
  const quickBox = el('div', 'vb-quick-box', actionsBox);
  const quickPlayButton = el('button', 'vb-btn vb-quick-play-btn', quickBox, 'play-btn');
  quickPlayButton.type = 'button';
  quickPlayButton.textContent = 'QUICK PLAY';
  const quickHint = el('div', 'vb-action-hint', quickBox);
  quickHint.textContent = `${QUICK_PLAY_BOTS}+ BOTS · AUTO ARENA`;

  const invasionBox = el('div', 'vb-invasion-box', actionsBox);
  const invasionButton = el('button', 'vb-btn vb-invasion-btn', invasionBox, 'invasion-btn');
  invasionButton.type = 'button';
  invasionButton.textContent = 'INVASION';
  el('div', 'vb-action-hint', invasionBox).textContent = 'CO-OP PVE · BUILD WALLS AND HOLD THE LINE AGAINST THE IRON CHOIR';

  const browseBox = el('div', 'vb-browse-box', actionsBox);
  const browseButton = el('button', 'vb-btn vb-browse-btn', browseBox, 'browse-lobbies-btn');
  browseButton.type = 'button';
  browseButton.textContent = 'FIND A LOBBY';
  browseButton.setAttribute('aria-haspopup', 'dialog');
  el('div', 'vb-action-hint', browseBox).textContent = 'BROWSE ROOMS OR ENTER A CODE';

  const createBox = el('div', 'vb-create-box', actionsBox);
  const createLobbyButton = el('button', 'vb-btn vb-create-lobby-btn', createBox, 'create-lobby-btn');
  createLobbyButton.type = 'button';
  createLobbyButton.textContent = 'CREATE LOBBY';

  const duelBox = el('div', 'vb-duel-box', actionsBox);
  const duelButton = el('button', 'vb-btn', duelBox, 'create-duel-btn');
  duelButton.type = 'button';
  duelButton.textContent = 'INVITE TO 1V1';
  el('div', 'vb-action-hint', duelBox).textContent = 'A PRIVATE DUEL WITH A FRIEND';

  for (const button of [quickPlayButton, invasionButton, browseButton, createLobbyButton, duelButton]) {
    const text = button.textContent;
    button.textContent = '';
    el('span', 'vb-action-title', button).textContent = text;
  }
  for (const [box, icon] of [[quickBox, 'arrows'], [invasionBox, 'shield'], [browseBox, 'globe'], [createBox, 'squad'], [duelBox, 'duel']]) {
    addMenuIcon(box, icon);
  }

  // Keep #menu-load-bar in DOM (hidden because play actions are immediately enabled).
  const loadBar = el('div', 'vb-load-bar', actionsBox, 'menu-load-bar');
  loadBar.hidden = true;
  const loadProgress = el('progress', '', loadBar);
  loadProgress.max = 1;
  loadProgress.value = 1;
  loadProgress.setAttribute('aria-label', 'Match asset loading progress');
  el('span', 'vb-load-label', loadBar).textContent = 'LOADING MATCH ASSETS…';

  const passwordDetails = el('details', 'vb-password-option', actionsBox);
  el('summary', '', passwordDetails).textContent = 'Set a lobby password';
  const passwordLabel = el('label', '', passwordDetails);
  el('span', '', passwordLabel).textContent = 'PASSWORD (OPTIONAL)';
  const createPassword = el('input', '', passwordLabel, 'create-password-input');
  createPassword.type = 'password';
  createPassword.maxLength = 64;
  createPassword.autocomplete = 'off';
  createPassword.placeholder = 'Leave empty for an open lobby';

  const joinStatus = el('div', 'vb-status', primaryBody, 'join-status');
  joinStatus.setAttribute('role', 'status');
  joinStatus.setAttribute('aria-live', 'polite');

  const training = el('section', 'vb-training-card', deployment);
  const trainingImage = el('img', 'vb-training-image', training);
  trainingImage.src = assetUrl('/assets/maps/killhouse-range.webp');
  trainingImage.decoding = 'async';
  trainingImage.alt = 'Covered firing bays in the Killhouse training facility';
  trainingImage.width = 1280;
  trainingImage.height = 720;
  const trainingInfo = el('div', 'vb-training-info', training);
  el('span', 'vb-step-kicker', trainingInfo).textContent = 'WARM UP';
  el('h2', '', trainingInfo).textContent = 'KILLHOUSE';
  const trainingButton = el('button', 'vb-btn vb-training-btn', trainingInfo, 'training-btn');
  trainingButton.type = 'button';
  trainingButton.textContent = 'PLAY SOLO';

  // Showcase column: account callout + career preview placeholder (hydrated non-blocking).
  const showcase = el('aside', 'vb-menu-showcase', primary);
  showcase.setAttribute('aria-label', 'Your account and career');

  const accountStrip = el('section', 'vb-account-strip', showcase, 'account-strip');
  accountStrip.setAttribute('aria-label', 'Optional player account');
  el('span', 'vb-account-callout-kicker', accountStrip).textContent = 'YOUR NEXT CHAPTER';
  const accountIdentity = el('div', '', accountStrip);
  el('strong', '', accountIdentity, 'account-status').textContent = 'MAKE EVERY MATCH COUNT';
  el('p', '', accountIdentity, 'account-summary').textContent = 'Save your XP. Unlock your style. Keep your career across devices.';
  const accountOpen = el('button', 'vb-account-button', accountStrip, 'account-open');
  accountOpen.type = 'button';
  accountOpen.textContent = 'CREATE ACCOUNT';
  accountOpen.setAttribute('aria-haspopup', 'dialog');
  const guestLink = el('button', 'vb-account-guest-link', accountStrip, 'menu-continue-guest');
  guestLink.type = 'button';
  guestLink.textContent = 'CONTINUE AS GUEST  ›';

  const careerPreview = el('button', 'vb-career-menu-preview', showcase, 'career-menu-preview');
  careerPreview.type = 'button';
  careerPreview.setAttribute('aria-haspopup', 'dialog');
  el('span', 'vb-career-menu-meta', careerPreview).textContent = 'Loading your career...';

  // Lightweight closed placeholders so DOM queries for #career-shop and
  // #lobby-browser succeed before those dialogs are opened.
  if (!document.getElementById('career-shop')) {
    const placeholder = el('dialog', 'vb-career vb-armory', document.body, 'career-shop');
    placeholder.dataset.placeholder = 'true';
  }
  if (!document.getElementById('lobby-browser')) {
    const browserPlaceholder = el('dialog', 'vb-lobby-browser', root, 'lobby-browser');
    browserPlaceholder.dataset.placeholder = 'true';
    const joinInput = el('input', '', browserPlaceholder, 'join-code-input');
    joinInput.maxLength = 5;
    const joinBtn = el('button', 'vb-btn vb-browser-code-join', browserPlaceholder, 'join-lobby-btn');
    joinBtn.type = 'submit';
    joinBtn.textContent = 'JOIN';
  }

  // Asset status strip (bottom-left; hidden once background tasks finish or in match).
  const assetStatusDom = {
    root: document.getElementById('asset-status'),
    count: document.getElementById('asset-status-count'),
    label: document.getElementById('asset-status-label'),
    detail: document.getElementById('asset-status-detail'),
  };
  function renderAssetStatus() {
    const { root: statusRoot, count, label, detail } = assetStatusDom;
    if (!statusRoot) return;
    const status = assets.status;
    const inMatch = document.getElementById('hud')?.classList.contains('hidden') === false;
    statusRoot.hidden = status.idle || inMatch;
    const countText = `${status.done} / ${status.total}`;
    if (count.textContent !== countText) count.textContent = countText;
    const labelText = status.active?.label || '';
    if (label.textContent !== labelText) label.textContent = labelText;
    const detailText = status.active?.detail || '';
    if (detail.textContent !== detailText) detail.textContent = detailText;
  }
  state.renderAssetStatus = renderAssetStatus;

  // Expose window.__vbAssets immediately for tests and diagnostics.
  window.__vbAssets = Object.freeze({
    get status() { return assets.status; },
    get idle() { return assets.status.idle; },
    require: (ids, opts) => assets.require(ids, opts),
  });

  // ---- Lazy loaders for dialogs & main game app ----
  const ensureAccounts = () => {
    if (state.accounts) return Promise.resolve(state.accounts);
    return state.accountsPromise ??= Promise.all([
      import('../ui/account-menu.js'),
      state.bootstrap ? Promise.resolve(state.bootstrap) : (state.bootstrapPromise ?? Promise.resolve(null)),
    ]).then(async ([{ AccountMenu }, payload]) => {
      if (state.accounts) return state.accounts;
      const accounts = new AccountMenu({ onOpen: () => { if (state.career?.dialog?.open) state.career.close(); } });
      state.accounts = accounts;
      await accounts.start({ bootstrap: (state.bootstrap ?? payload)?.account ?? null });
      return accounts;
    });
  };

  const ensureCareer = () => {
    if (state.career) return Promise.resolve(state.career);
    return state.careerPromise ??= Promise.all([
      loadCssChunk('armory'),
      ensureAccounts(),
      import('../ui/progression.js'),
      state.bootstrap ? Promise.resolve(state.bootstrap) : (state.bootstrapPromise ?? Promise.resolve(null)),
    ]).then(async ([, accounts, { ProgressionTree }, payload]) => {
      if (state.career) return state.career;
      const career = new ProgressionTree({ accounts });
      state.career = career;
      await career.start({ bootstrap: (state.bootstrap ?? payload)?.career ?? null });
      return career;
    });
  };

  const ensureMain = () => {
    if (state.mainModule) return Promise.resolve(state.mainModule);
    return state.mainPromise ??= import('../main.js').then(async (mod) => {
      state.mainModule = mod;
      if (typeof mod.adoptMenuBoot === 'function') await mod.adoptMenuBoot(state);
      return mod;
    });
  };

  const ensureBrowser = () => {
    if (state.browser) return Promise.resolve(state.browser);
    return state.browserPromise ??= import('../ui/lobby-browser.js').then(({ LobbyBrowser }) => {
      if (state.browser) return state.browser;
      const placeholder = document.getElementById('lobby-browser');
      if (placeholder?.dataset?.placeholder === 'true') placeholder.remove();
      const browser = new LobbyBrowser(
        root,
        (code, password) => void handleMenuAction({ mode: 'join', code, password, ...getIdentity() }),
        () => triggerCreate(),
        menuHistory,
      );
      browser.setPlayReady(true);
      state.browser = browser;
      state.mainModule?.attachLobbyBrowser?.(browser);
      return browser;
    });
  };

  state.ensureAccounts = ensureAccounts;
  state.ensureCareer = ensureCareer;
  state.ensureMain = ensureMain;
  state.ensureBrowser = ensureBrowser;

  const getIdentity = () => {
    const input = document.getElementById('name-input') || nameInput;
    const name = input.value.trim().slice(0, 16) || 'PLAYER';
    saveName(name);
    return { name, sensitivity: readSensitivity() };
  };

  const handleMenuAction = async (action) => {
    if (!action) return;
    const isLobby = action.mode === 'create' && action.directStart !== true;
    void loadCssChunk(isLobby ? 'lobby' : 'match');
    if (!state.mainModule) {
      loadingScreen?.show('connect', {
        title: 'FINDING YOUR ARENA',
        status: 'Connecting to the server…',
      });
    }
    const mod = await ensureMain();
    mod.beginMenuAction(action);
  };

  const triggerQuick = () => {
    void handleMenuAction({ mode: 'quick', bots: QUICK_PLAY_BOTS, code: '', ...getIdentity() });
  };
  const triggerCreate = () => {
    const gameMode = loadPref('vb-mode', 'fun') || 'fun';
    const map = loadPref('vb-map', 'foundry') || 'foundry';
    const bots = Math.round(loadPrefNum('vb-bots', 3, 0, MAX_BOTS));
    void handleMenuAction({
      mode: 'create',
      gameMode,
      map,
      bots,
      code: '',
      password: createPassword.value,
      ...getIdentity(),
    });
  };

  quickPlayButton.addEventListener('click', triggerQuick);
  createLobbyButton.addEventListener('click', triggerCreate);
  duelButton.addEventListener('click', () => {
    void handleMenuAction({
      mode: 'create', gameMode: 'duel', map: 'depot', bots: 0,
      code: '', password: createPassword.value, ...getIdentity(),
    });
  });
  invasionButton.addEventListener('click', () => {
    void handleMenuAction({
      mode: 'create', gameMode: INVASION_LOBBY.gameMode, map: INVASION_LOBBY.map,
      bots: Math.round(loadPrefNum(INVASION_BOTS_PREF, INVASION_DEFAULT_BOTS, 0, MAX_BOTS)),
      code: '', password: createPassword.value, ...getIdentity(),
    });
  });
  trainingButton.addEventListener('click', () => {
    void handleMenuAction({
      mode: 'create', gameMode: 'training', map: 'killhouse', bots: 0,
      directStart: true, code: '', ...getIdentity(),
    });
  });
  guestLink.addEventListener('click', () => quickPlayButton.click());
  browseButton.addEventListener('click', () => {
    if (state.browser) { state.browser.show({}, browseButton); return; }
    void ensureBrowser().then((browser) => browser.show({}, browseButton));
  });
  createPassword.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); triggerCreate(); }
  });
  nameInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); triggerQuick(); }
  });

  const openAccount = (mode) => {
    if (state.accounts) { state.accounts.open(mode); return; }
    void ensureAccounts().then((accounts) => accounts.open(mode));
  };
  accountNavOpen.addEventListener('click', () => openAccount());
  accountOpen.addEventListener('click', () => openAccount(state.user ? 'account' : 'register'));
  mobileRegister.addEventListener('click', () => openAccount('register'));

  const openArmory = (opener) => {
    if (state.career) { void state.career.open({ tab: 'career' }, opener); return; }
    void ensureCareer().then((career) => career.open({ tab: 'career' }, opener));
  };
  careerOpen.addEventListener('click', () => openArmory(careerOpen));
  careerPreview.addEventListener('click', () => openArmory(careerPreview));

  // If the menu DOM is later rebuilt by HUD.buildMenu() (e.g., returning from a
  // match or lobby) before full ProgressionTree was opened, re-mount ARMORY nav
  // and career showcase triggers cleanly.
  state.remountMenuControls = () => {
    state.accounts?.mount?.();
    if (state.career) { state.career.mountButton(); return; }
    const nav = document.querySelector('#menu .vb-main-nav');
    if (nav && !document.getElementById('career-open')) {
      const btn = el('button', 'vb-main-nav-button', nav, 'career-open');
      btn.type = 'button';
      btn.setAttribute('aria-haspopup', 'dialog');
      el('span', 'vb-nav-label', btn).textContent = 'ARMORY';
      btn.addEventListener('click', () => openArmory(btn));
    }
    const sc = document.querySelector('#menu .vb-menu-showcase');
    if (sc && !document.getElementById('career-menu-preview')) {
      const card = el('button', 'vb-career-menu-preview', sc, 'career-menu-preview');
      card.type = 'button';
      card.setAttribute('aria-haspopup', 'dialog');
      card.addEventListener('click', () => openArmory(card));
      if (state.bootstrap?.career) {
        void import('./career-menu-hydrate.js').then(({ hydrateMenuCareer }) => {
          if (!state.career) hydrateMenuCareer(state.bootstrap.career, { user: state.user });
        }).catch(() => {});
      } else {
        el('span', 'vb-career-menu-meta', card).textContent = 'Loading your career...';
      }
    }
  };

  // Keep lightweight menu career & theme presentation in sync on login/logout
  // even when the full Armory ProgressionTree has not been opened yet.
  window.addEventListener('vb-account-change', async (event) => {
    state.user = event.detail?.user || null;
    if (state.bootstrap) state.bootstrap = { ...state.bootstrap, account: event.detail, career: null };
    if (state.career) return;
    try {
      const res = await fetch('/api/career', { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) return;
      const profile = await res.json();
      if (state.bootstrap) state.bootstrap.career = profile;
      else state.bootstrap = { version: null, account: event.detail, career: profile, keybindings: null };
      if (!state.career) {
        const { hydrateMenuCareer } = await import('./career-menu-hydrate.js');
        if (!state.career) hydrateMenuCareer(profile, { user: state.user });
      }
    } catch {}
  });

  // Deferred gesture-only menu music startup (zero AudioContext or 1.1 MB OGG before first gesture).
  const startMenuMusicOnGesture = async () => {
    if (state.disposed || state.menuMusicRequested || musicVolume.value <= 0) return;
    if (document.getElementById('menu')?.getAttribute('aria-hidden') === 'true') return;
    state.menuMusicRequested = true;
    try {
      const mod = await ensureMain();
      mod.startMenuMusicFromGesture?.();
    } catch {}
  };
  const onGesture = () => {
    for (const ev of ['pointerdown', 'keydown', 'touchend']) {
      document.removeEventListener(ev, onGesture, { capture: true });
    }
    state.musicGestureArmed = false;
    void startMenuMusicOnGesture();
  };
  state.armMusicGesture = () => {
    if (state.musicGestureArmed || state.menuMusicRequested || musicVolume.value <= 0) return;
    state.musicGestureArmed = true;
    for (const ev of ['pointerdown', 'keydown', 'touchend']) {
      document.addEventListener(ev, onGesture, { capture: true, passive: true });
    }
  };
  musicVolume.subscribe((value, { gesture }) => {
    if (gesture && value > 0) void startMenuMusicOnGesture();
  });
  state.armMusicGesture();

  // Check ?lobby= invite code without blocking initial paint.
  let prefillCode = '';
  try {
    const paramCode = new URLSearchParams(window.location.search).get('lobby');
    if (paramCode) prefillCode = cleanCode(paramCode);
  } catch {}
  if (prefillCode) {
    void ensureBrowser().then((browser) => {
      browser.codeInput.value = prefillCode;
      browser.show({ code: prefillCode }, browseButton);
      joinStatus.textContent = `INVITE CODE DETECTED: ${prefillCode}`;
      joinStatus.classList.add('ok');
    });
  } else {
    setTimeout(() => {
      try {
        if (document.getElementById('name-input') === nameInput && !document.querySelector('dialog[open]')) {
          nameInput.focus();
          if (nameInput.value) nameInput.select();
        }
      } catch {}
    }, 0);
  }

  // Record menu-ready timestamp & reveal menu immediately!
  boot.phases.menu = Math.round(performance.now() - boot.startedAt);
  boot.readyMs = boot.menuReadyMs = boot.phases.menu;
  loadingScreen?.hide();

  // ---- Non-blocking bootstrap hydration (runs immediately in parallel with paint) ----
  const applyBootstrapAccount = (accountPayload) => {
    if (!accountPayload || typeof accountPayload !== 'object' || !Object.hasOwn(accountPayload, 'user')) return;
    const user = accountPayload.user ? { id: String(accountPayload.user.id), username: String(accountPayload.user.username) } : null;
    state.user = user;
    if (state.accounts) {
      state.accounts.applyPayload(accountPayload);
      return;
    }
    accountStrip.hidden = Boolean(user);
    mobilePrompt.hidden = Boolean(user);
    guestLink.hidden = Boolean(user);
    accountNavOpen.textContent = user ? user.username : 'LOG IN';
    accountNavOpen.classList.toggle('is-signed-in', Boolean(user));
    accountNavOpen.setAttribute('aria-label', user ? `${user.username}, manage account` : 'LOG IN');
    accountNavOpen.title = user ? user.username : 'LOG IN';
    if (user) {
      if (state.guestName == null && !nameInput.readOnly) {
        state.guestName = nameInput.value;
        try { localStorage.setItem('vb-guest-name', state.guestName); } catch {}
      }
      nameInput.value = user.username;
      nameInput.readOnly = true;
      nameInput.dataset.accountIdentity = 'true';
      nameInput.title = 'Your account username is your player name.';
    }
  };

  state.bootstrapPromise = getBootstrap().then(async (payload) => {
    state.bootstrap = payload;
    boot.phases.account = Math.round(performance.now() - boot.startedAt);
    boot.phases.career = boot.phases.account;
    if (payload?.account) applyBootstrapAccount(payload.account);
    if (payload?.career) {
      if (state.career) {
        state.career.applyProfile(payload.career);
      } else {
        try {
          const { hydrateMenuCareer } = await import('./career-menu-hydrate.js');
          if (!state.career) hydrateMenuCareer(payload.career, { user: state.user });
        } catch {}
      }
    }
    // Check email recovery / verify link in URL hash.
    if (/^#account-(reset|verify)=/.test(window.location.hash)) {
      void ensureAccounts().then((accounts) => accounts.consumeEmailLink());
    }
    return payload;
  }).catch(() => null);

  // ---- Define concurrent background asset tasks (match-ready warming) ----
  assets.define('runtime', {
    label: 'ARENA & COMBAT SYSTEMS',
    weight: 25,
    load: (report) => observeResources(/\.js(\?|$)/, report, async () => {
      const [mod, rt] = await Promise.all([
        ensureMain(),
        import('./match-runtime.js'),
      ]);
      mod.installMatchRuntime?.(rt);
      return rt;
    }),
  });
  assets.define('models', {
    label: 'WEAPON & OPERATOR MODELS',
    weight: 45,
    load: (report) => observeResources(/\/assets\/blender\//, report, () => import('../engine/blender-assets.js')),
  });
  assets.define('audio', {
    label: 'SOUND SAMPLES',
    weight: 10,
    load: (report) => observeResources(/\/assets\/audio\//, report, async () => {
      const mod = await ensureMain();
      return mod.preloadAudioSamples();
    }),
  });
  assets.define('models-extra', {
    label: 'TITANFALL MODELS',
    weight: 10,
    load: (report) => observeResources(/\/assets\/blender\//, report, async () => {
      const mod = await import('../engine/blender-assets.js');
      await mod.loadExtraBlenderAssets();
      return mod;
    }),
  });
  assets.define('armory', {
    label: 'ARMORY',
    weight: 5,
    load: () => Promise.all([import('../ui/armory/weapon-bench.js'), import('../ui/model-viewer.js')]),
  });
  assets.define('art', {
    label: 'SKYBOXES & HUD ART',
    weight: 5,
    load: async (report) => {
      const mod = await ensureMain();
      return mod.prefetchArt(report);
    },
  });

  // Start background loads after first menu paint: concurrency 3 runs runtime +
  // core models + audio in parallel instead of serially!
  let bgStarted = false;
  const startBackgroundLoads = () => {
    if (bgStarted || state.disposed) return;
    bgStarted = true;
    void assets.startAll({ concurrency: 3 });
    // Pre-instantiate lightweight AccountMenu & LobbyBrowser in background so clicks are synchronous.
    void ensureAccounts().catch(() => {});
    void ensureBrowser().catch(() => {});
  };
  requestAnimationFrame(() => setTimeout(startBackgroundLoads, 0));
  setTimeout(startBackgroundLoads, 1000);

  // Battlefield metadata prewarm off the main thread once menu is idle.
  setTimeout(() => {
    void import('../engine/map-meta-prewarm.js').then((m) => m.prewarmFrontierMetadata()).catch(() => {});
  }, 1500);

  return state;
}
