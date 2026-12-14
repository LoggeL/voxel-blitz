// Content-hashed asset URL helper and on-demand CSS chunk loader.
// In production (`dist/index.html`), `asset-manifest.<hash>.js` defines
// `window.__VB_ASSET_MANIFEST__` ({ "/assets/...": "<10-hex>" }) and an inline
// script defines `window.__VB_CSS_CHUNKS__` ({ lobby, armory, match }).
// In raw dev mode or Node tests, both globals are absent and these helpers are
// safe no-ops.

/**
 * Append `?h=<10-hex>` to any same-origin asset URL present in the manifest.
 * Idempotent: URLs that already carry `?h=` or are external/data/blob are
 * returned unchanged. Accepts relative (`./assets/...`, `assets/...`),
 * root-relative (`/assets/...`), or absolute same-origin URLs.
 */
export function assetUrl(url) {
  if (typeof url !== 'string' || !url) return url;
  if (url.startsWith('data:') || url.startsWith('blob:')) return url;
  const manifest = typeof globalThis !== 'undefined' ? globalThis.__VB_ASSET_MANIFEST__ : null;
  if (!manifest || typeof manifest !== 'object') return url;
  if (/[?&]h=[0-9a-f]{10}(?:&|$)/.test(url)) return url;

  let pathname = null;
  let absolute = false;
  let parsed = null;
  if (/^https?:\/\//i.test(url)) {
    try {
      parsed = new URL(url);
      const origin = globalThis.location?.origin;
      if (origin && parsed.origin !== origin) return url;
      pathname = parsed.pathname;
      absolute = true;
    } catch { return url; }
  } else {
    const base = globalThis.location?.href || 'http://local.invalid/';
    try {
      parsed = new URL(url, base);
      pathname = parsed.pathname;
    } catch {
      const q = url.indexOf('?');
      const clean = (q >= 0 ? url.slice(0, q) : url).replace(/^\.\//, '/');
      pathname = clean.startsWith('/') ? clean : `/${clean}`;
    }
  }

  const hash = manifest[pathname];
  if (!hash) return url;
  if (parsed && absolute) {
    parsed.searchParams.set('h', hash);
    return parsed.href;
  }
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}h=${hash}`;
}

const cssLoads = new Map();

/**
 * Idempotently load a deferred CSS chunk (`lobby`, `armory`, `match`) emitted
 * by `tools/build-client.mjs` into `window.__VB_CSS_CHUNKS__`. Resolves
 * immediately in raw dev mode (where all stylesheets are linked in index.html)
 * or when already loaded. Never rejects on missing manifest/DOM.
 */
export function loadCssChunk(name) {
  if (typeof document === 'undefined' || !name) return Promise.resolve();
  const chunks = globalThis.__VB_CSS_CHUNKS__;
  const href = chunks && typeof chunks === 'object' ? chunks[name] : null;
  if (!href) return Promise.resolve();
  if (cssLoads.has(name)) return cssLoads.get(name);
  const existing = document.querySelector(`link[rel="stylesheet"][data-vb-css="${name}"]`)
    || document.querySelector(`link[rel="stylesheet"][href="${href}"]`);
  if (existing) {
    const done = Promise.resolve();
    cssLoads.set(name, done);
    return done;
  }
  const promise = new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.vbCss = name;
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => {
      cssLoads.delete(name);
      resolve();
    }, { once: true });
    (document.head || document.documentElement).appendChild(link);
  });
  cssLoads.set(name, promise);
  return promise;
}
