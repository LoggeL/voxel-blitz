import { el, MAP_PREVIEWS } from './menu-constants.js';
import { mountMusicControl } from './music-control.js';
import { CrossfadeImage } from './crossfade-image.js';
import { assetUrl, loadCssChunk } from '../boot/asset-url.js';
import { addMenuIcon } from './menu-icons.js';
import { getBootstrap, readInlineBuildInfo } from '../boot/bootstrap.js';

const MENU_BACKDROPS = Object.freeze({
  harbor: '/assets/maps/harbor.webp',
  canyon: '/assets/maps/canyon.webp',
  foundry: '/assets/ui/menu-foundry-dusk.webp',
  depot: '/assets/maps/depot-concept.webp',
  citadel: '/assets/maps/citadel-concept.webp',
  solstice: '/assets/maps/solstice-concept.webp',
  caldera: '/assets/maps/caldera-concept.webp',
  nuketown: '/assets/maps/nuketown.webp',
  dust2: '/assets/maps/dust2.webp',
  killhouse: '/assets/maps/killhouse-range.webp',
  reactor: MAP_PREVIEWS.reactor,
  causeway: MAP_PREVIEWS.causeway,
  bikini_bottom: MAP_PREVIEWS.bikini_bottom,
  ashfall: MAP_PREVIEWS.ashfall,
});

const backdrops = new WeakMap();

export function setMenuBackdrop(root, map = 'foundry') {
  if (!root) return;
  const normalized = MENU_BACKDROPS[map] ? map : 'foundry';
  root.dataset.map = normalized;
  // #menu paints menu-hero.webp via main-menu.css and hides ::before, so setting
  // --vb-menu-backdrop there would only trigger an unused image reference.
  if (root.id === 'menu') return;
  const resolved = assetUrl(MENU_BACKDROPS[normalized]);
  if (root.id === 'lobby') {
    let backdrop = backdrops.get(root);
    if (!backdrop || backdrop.root.parentNode !== root) {
      backdrop?.dispose();
      const layer = el('div', 'vb-lobby-backdrop', root);
      layer.setAttribute('aria-hidden', 'true');
      backdrop = new CrossfadeImage(layer);
      backdrops.set(root, backdrop);
    }
    backdrop.set(resolved);
    return;
  }
  root.style.setProperty('--vb-menu-backdrop', `url("${resolved}")`);
}

export function disposeMenuBackdrop(root) {
  backdrops.get(root)?.dispose();
  backdrops.delete(root);
}

// The lightweight boot shell and the full lobby use the same solo entry points.
export function buildTrainingCard(deployment) {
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
  const yard = el('a', 'vb-demolition-link', training, 'demolition-link');
  yard.href = './demolition.html';
  yard.textContent = 'DEMOLITION';
  yard.setAttribute('aria-label', 'Play solo demolition at West Quay');
  return trainingButton;
}

/** RECORDS in the main navigation. The page loads on the first click, like the system check. */
export function buildRecordsEntry(navigation, menuHistory) {
  const button = el('button', 'vb-main-nav-button vb-main-nav-records', navigation, 'records-open');
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'dialog');
  button.textContent = 'RECORDS';
  button.addEventListener('click', () => {
    void import('./records-page.js').then(({ openRecords }) => openRecords({ navigation: menuHistory, opener: button }));
  });
}

/** SYSTEM CHECK in the main navigation, for the boot shell and the rebuilt menu. The panel loads on the first click. */
export function buildSystemCheckEntry(navigation, menuHistory) {
  const button = el('button', 'vb-main-nav-button vb-main-nav-check', navigation, 'system-check-open');
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-label', 'System check');
  el('span', 'vb-nav-wide', button).textContent = 'SYSTEM';
  el('span', '', button).textContent = 'CHECK';
  button.addEventListener('click', () => {
    void import('./system-check.js').then(({ openSystemCheck }) => openSystemCheck({ navigation: menuHistory, opener: button }));
  });
}

/** SETTINGS beside the account, for the boot shell and the rebuilt menu. `open` may load the client first. */
export function buildSettingsEntry(parent, open) {
  const button = el('button', 'vb-main-nav-button vb-main-nav-settings', parent, 'settings-open');
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-label', 'Settings');
  addMenuIcon(button, 'gear');
  el('span', '', button).textContent = 'SETTINGS';
  button.addEventListener('click', async () => {
    if (button.getAttribute('aria-busy') === 'true') return;
    button.setAttribute('aria-busy', 'true');
    try {
      await loadCssChunk('match');
      await open();
    } finally { button.removeAttribute('aria-busy'); }
  });
}

function buildBrandRail(parent, { context = 'DEPLOYMENT', titleId = '' } = {}) {
  const rail = el('aside', 'vb-brand-rail', parent);
  rail.setAttribute('aria-label', 'Voxel Blitz');

  const lockup = el('div', 'vb-brand-lockup', rail, titleId || undefined);
  el('span', 'vb-brand-voxel', lockup).textContent = 'VOXEL';
  el('span', 'vb-brand-blitz', lockup).textContent = 'BLITZ';

  el('span', 'vb-brand-context', rail).textContent = context;
  return rail;
}

// Prefer inline <meta name="vb-build">, then bootstrap payload, then /api/version.
let buildLabel = null;
export function fetchBuildLabel() {
  if (buildLabel) return buildLabel;
  const inline = readInlineBuildInfo();
  if (typeof inline?.label === 'string') {
    buildLabel = Promise.resolve(inline.label);
    return buildLabel;
  }
  buildLabel = (async () => {
    try {
      const boot = typeof globalThis !== 'undefined' && globalThis.__VB_BOOTSTRAP__
        ? await getBootstrap() : null;
      if (typeof boot?.version?.label === 'string') return boot.version.label;
    } catch { /* fall through */ }
    try {
      const res = await fetch('/api/version', { cache: 'no-store' });
      const info = res.ok ? await res.json() : null;
      return typeof info?.label === 'string' ? info.label : '';
    } catch {
      return '';
    }
  })();
  return buildLabel;
}

function mountBuildVersion(shell) {
  const tag = el('span', 'vb-build-version', shell);
  tag.setAttribute('aria-label', 'Game version');
  const inline = readInlineBuildInfo();
  if (typeof inline?.label === 'string') {
    tag.textContent = inline.label;
    return;
  }
  fetchBuildLabel().then(label => { tag.textContent = label; });
}

export function buildMenuShell(root, options = {}) {
  const shell = el('div', 'vb-menu-shell', root);
  const rail = buildBrandRail(shell, options);
  mountMusicControl(rail);
  const stage = el('main', 'vb-menu-stage', shell);
  mountBuildVersion(shell);
  return { shell, rail, stage };
}
