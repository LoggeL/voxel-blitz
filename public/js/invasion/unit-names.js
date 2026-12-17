// Display names of Iron Choir units by wire id ('choir:12' -> 'STILT') for the kill feed, the death
// card and the killer card. The unit view fills it from snapshot rows and inv_fx events; an id it has
// never seen reads as the faction name. Also the units' silhouette icons for those places and the codex.
import { isUnitId } from '../../../shared/invasion/wire.js';
import { assetUrl } from '../boot/asset-url.js';

const names = new Map();

export function rememberUnitName(id, name) {
  if (!isUnitId(id) || !name) return;
  names.delete(id);
  names.set(id, String(name));
  if (names.size > 2048) names.delete(names.keys().next().value);
}

/** Name of a unit id, or null when `id` is not a unit id at all. */
export function unitDisplayName(id) {
  return isUnitId(id) ? names.get(id) ?? 'IRON CHOIR' : null;
}

export function clearUnitNames() {
  names.clear();
}

const ICON_TYPE = /^[a-z][a-z0-9_-]*$/;
const ICON_RETRY_MS = 5000;
const iconLoads = new Map();
const iconReady = new Set();

function loadIcon(type, url) {
  let load = iconLoads.get(type);
  if (!load) {
    load = new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve(true);
      image.onerror = () => resolve(false);
      image.src = url;
    }).then((ok) => {
      if (ok) iconReady.add(type);
      else setTimeout(() => iconLoads.delete(type), ICON_RETRY_MS);
      return ok;
    });
    iconLoads.set(type, load);
  }
  return load;
}

/**
 * Silhouette of a unit type (`/assets/invasion/icons/<type>.svg`) as an inline element in the
 * surrounding text color, or null without a type or a browser. It takes no space until the file
 * has loaded, so a missing icon leaves the text as it was.
 */
export function unitIcon(type, size = '1.5em', doc = globalThis.document) {
  if (typeof type !== 'string' || !ICON_TYPE.test(type) || !doc?.createElement || typeof Image !== 'function') return null;
  const url = assetUrl(`/assets/invasion/icons/${type}.svg`);
  const node = doc.createElement('i');
  node.className = 'vb-unit-icon';
  node.dataset.unit = type;
  node.setAttribute('aria-hidden', 'true');
  const mask = `url("${url}") center / contain no-repeat`;
  node.style.cssText = `display:none;flex:none;width:${size};height:${size};margin:0 .35em 0 0;vertical-align:-.32em;`
    + `background-color:currentColor;-webkit-mask:${mask};mask:${mask}`;
  const show = () => { node.style.display = 'inline-block'; };
  if (iconReady.has(type)) show();
  else void loadIcon(type, url).then((ok) => { if (ok) show(); });
  return node;
}
