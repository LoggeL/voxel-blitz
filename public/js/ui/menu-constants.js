// Lightweight menu-only constants and DOM/preference helpers.
// Zero imports from combatmath, conquest-contract, or map-events so the main
// menu never pulls in gameplay rules or arena generators.

export const MODE_LABELS = Object.freeze({
  bastion: 'BASTION · CO-OP PVE',
  conquest: 'CONQUEST',
  duel: '1V1 DUEL',
  ttt: 'TROUBLE IN TERRORIST TOWN',
  chaos: 'CHAOS LAB',
  fun: 'FUN · FREE FOR ALL',
  tdm: 'TEAM DEATHMATCH',
  snd: 'SEARCH & DESTROY',
  gungame: 'GUN GAME',
  training: 'TRAINING · RANGE & KILLHOUSE',
  titanfall: 'TITANFALL',
});

/** Invasion is a Conquest variant on its own map; the lobby presents it as a mode. */
export const INVASION_LABEL = 'INVASION · CO-OP PVE';
export const INVASION_LOBBY = Object.freeze({ gameMode: 'conquest', map: 'longwatch', conquestVariant: 'invasion' });
export const INVASION_DEFAULT_BOTS = 4;
export const INVASION_BOTS_PREF = 'vb-invasion-bots';
/** `variant` may be unknown (welcome, pause summary): the map decides then. */
export function isInvasionLobby(gameMode, map, variant = null) {
  return gameMode === INVASION_LOBBY.gameMode
    && (variant ? variant === INVASION_LOBBY.conquestVariant : map === INVASION_LOBBY.map);
}
export function modeLabelFor(gameMode, map, variant = null) {
  if (isInvasionLobby(gameMode, map, variant)) return INVASION_LABEL;
  return MODE_LABELS[gameMode] || (gameMode ? String(gameMode).toUpperCase() : '');
}

export const MAP_LABELS = Object.freeze({
  frontier: 'FRONTIER · 768 × 768',
  redrock: 'REDROCK CANYON · 768 × 768',
  fjord: 'IRONFJORD · 1024 × 1024',
  longwatch: 'THE LONG WATCH · 1024 × 320',
  harbor: 'HARBOR · LARGE',
  canyon: 'CANYON · LARGE',
  reactor: 'REACTOR 9',
  foundry: 'FOUNDRY',
  depot: 'DEPOT',
  citadel: 'CITADEL',
  solstice: 'SOLSTICE',
  caldera: 'CALDERA',
  nuketown: 'NUKETOWN',
  dust2: 'DUST 2',
  killhouse: 'KILLHOUSE',
  minecraft_b5: 'MINECRAFT B5',
  waterworld: 'WATERWORLD',
  causeway: 'CAUSEWAY · LINEAR',
  bikini_bottom: 'BIKINI BOTTOM',
  ashfall: 'ASHFALL · TITAN ARENA',
});

export const MAP_PREVIEWS = Object.freeze({
  frontier: './assets/maps/frontier.jpg',
  redrock: './assets/maps/redrock.jpg',
  fjord: './assets/maps/fjord.jpg',
  longwatch: './assets/maps/longwatch.jpg',
  harbor: './assets/maps/harbor.webp',
  canyon: './assets/maps/canyon.webp',
  reactor: './assets/maps/reactor-preview.webp',
  foundry: './assets/maps/foundry-concept.webp',
  depot: './assets/maps/depot-concept.webp',
  citadel: './assets/maps/citadel-concept.webp',
  solstice: './assets/maps/solstice-concept.webp',
  caldera: './assets/maps/caldera-concept.webp',
  nuketown: './assets/maps/nuketown.webp',
  dust2: './assets/maps/dust2.webp',
  killhouse: './assets/maps/killhouse-range.webp',
  minecraft_b5: './assets/maps/minecraft-b5.webp',
  waterworld: './assets/maps/waterworld.webp',
  causeway: './assets/maps/causeway.webp',
  bikini_bottom: './assets/maps/bikini-bottom.webp',
  ashfall: './assets/maps/ashfall.webp',
});

export function el(tag, cls, parent, id) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (id) node.id = id;
  if (parent) parent.appendChild(node);
  return node;
}

/** Writes only a change: the same value again would still wake whoever observes the node. */
export function setHidden(node, on) {
  if (node.hidden !== on) node.hidden = on;
}

export function clamp01(value) {
  return Math.min(1, Math.max(0, Number(value) || 0));
}

export function formatClock(seconds) {
  const total = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(total / 60);
  const remainingSeconds = String(total % 60).padStart(2, '0');
  return `${minutes}:${remainingSeconds}`;
}

export function resolveInviteBase() {
  try {
    const browserLocation =
      (typeof window !== 'undefined' && window.location)
      || (typeof globalThis !== 'undefined' && globalThis.location)
      || null;
    if (!browserLocation) return '';
    const { origin, pathname } = browserLocation;
    if (typeof origin !== 'string' || typeof pathname !== 'string') return '';
    return `${origin}${pathname}`;
  } catch (_) {
    return '';
  }
}

export function loadName() {
  try { return localStorage.getItem('vb-name') || ''; } catch (_) { return ''; }
}

export function saveName(value) {
  try { localStorage.setItem('vb-name', value); } catch (_) {}
}

export function loadPref(key, fallback) {
  try { return localStorage.getItem(key) || fallback; } catch (_) { return fallback; }
}

export function savePref(key, value) {
  try { localStorage.setItem(key, String(value)); } catch (_) {}
}

export function loadPrefNum(key, fallback, minValue, maxValue) {
  try {
    const value = parseFloat(localStorage.getItem(key));
    if (Number.isFinite(value)) {
      if (minValue != null && maxValue != null) {
        return Math.min(maxValue, Math.max(minValue, value));
      }
      return value;
    }
  } catch (_) {}
  return fallback;
}

export function cleanCode(raw) {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^ABCDEFGHJKMNPQRSTUVWXYZ23456789]/g, '').slice(0, 5);
}

export async function copyInviteLink(url) {
  let copied = false;
  if (
    typeof navigator !== 'undefined'
    && navigator.clipboard
    && typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(url);
      copied = true;
    } catch (_) {
      copied = false;
    }
  }

  if (!copied) {
    let textarea = null;
    try {
      textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '0';
      textarea.style.left = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, 99999);
      copied = document.execCommand('copy');
    } catch (_) {
      copied = false;
    } finally {
      if (textarea?.parentNode) textarea.parentNode.removeChild(textarea);
    }
  }

  return copied;
}

export class HudSupport {
  constructor() {
    this._roots = new Set();
    this._ownedRoots = new Set();
    this._deferredTimers = new Set();
  }

  root(id, { className = '', attributes = null } = {}) {
    let root = document.getElementById(id);
    if (!root) {
      root = el('div', className, document.body, id);
      if (attributes) {
        for (const [name, value] of Object.entries(attributes)) {
          root.setAttribute(name, value);
        }
      }
      this._ownedRoots.add(root);
    }
    this._roots.add(root);
    return root;
  }

  defer(callback) {
    const timer = setTimeout(() => {
      this._deferredTimers.delete(timer);
      callback();
    }, 0);
    this._deferredTimers.add(timer);
    return timer;
  }

  dispose() {
    for (const timer of this._deferredTimers) clearTimeout(timer);
    this._deferredTimers.clear();

    for (const root of this._roots) {
      if (this._ownedRoots.has(root)) root.remove();
      else root.innerHTML = '';
    }

    this._roots.clear();
    this._ownedRoots.clear();
  }
}
