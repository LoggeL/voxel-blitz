// Static file handler for /public, /shared, and /dist. Zero dependencies outside node core.
// Exports an async callback(req, res) -> Promise<boolean> (handled).
// When it resolves false the caller owns the response (index.js answers 404 JSON);
// when true the response has been fully written and must not be touched again.
//
// Single source of truth for shared sim modules: the client imports
// '/shared/…' (resolved from public/js/* relative paths). Those requests are
// served from the repo-root shared/ directory — public/shared duplicates are
// gone, so server and browser always run byte-identical code.
//
// Production bundles (dist/index.html + dist/assets/*) are served automatically
// when dist/index.html exists (unless VB_NO_DIST=1). ETags are content SHA-256
// based (surviving fresh git checkouts / Docker builds without busting unchanged
// files), and ?h=<10-hex> validated assets receive 1-year immutable caching.
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { brotliCompress, constants as zlibConstants, gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { isCompressible, loadPrecompressedIndex, readPrecompressed, sha256Hex } from './precompressed.js';
import { buildInfo as computeBuildInfo } from './version.js';

const gzipAsync = promisify(gzip);
const brotliAsync = promisify(brotliCompress);

/** Absolute filesystem root every served public path must stay inside. */
export const PUBLIC_ROOT = fileURLToPath(new URL('../public/', import.meta.url));
/** Repo root — hosts the canonical shared/ modules and built dist/. */
const PROJECT_ROOT = fileURLToPath(new URL('../', import.meta.url));
const SHARED_ROOT = path.join(PROJECT_ROOT, 'shared');
export const DIST_ROOT = path.join(PROJECT_ROOT, 'dist');
const DIST_ASSETS_ROOT = path.join(DIST_ROOT, 'assets');
const DIST_INDEX = path.join(DIST_ROOT, 'index.html');
const DIST_PRECOMPRESSED_ROOT = path.join(DIST_ROOT, 'precompressed');

const BUILD_META_PLACEHOLDER = '<!--__VB_BUILD_META__-->';
const HASH_PARAM_RE = /^[0-9a-f]{10}$/;
const INLINE_READ_LIMIT = 2 * 1024 * 1024;
const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable';

// Audio credits are linked from the sound check. Keep internal production
// notes, prompts and other text files outside the static file types.
const AUDIO_CREDITS = new Set([
  'assets/audio/LICENSES.md',
  'assets/audio/conquest/CREDITS.txt',
  'assets/audio/titan/CREDITS.txt',
  'assets/audio/invasion/CREDITS.txt',
].map(file => path.join(PUBLIC_ROOT, file)));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

const INDEX_HTML = 'index.html';

// Build info shared with server/index.js so <meta name="vb-build">, /api/version,
// and /api/bootstrap always report identical metadata.
let currentBuildInfo = null;
export function setBuildInfo(info) {
  currentBuildInfo = info;
  injectedHtmlCache.clear();
}
function getBuildInfo() {
  return currentBuildInfo ??= computeBuildInfo();
}

function escapeHtmlAttr(value) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildMetaTag() {
  return `<meta name="vb-build" content="${escapeHtmlAttr(JSON.stringify(getBuildInfo()))}">`;
}

// Content metadata cache: filePath -> { size, mtimeMs, sha256, etag, precompressedDir }.
// In production, metadata is cached after first resolution; in dev/test, async stat()
// verifies size + mtimeMs before recomputing SHA-256.
const fileMetaCache = new Map();
const pendingMeta = new Map();

// Injected HTML cache: filePath -> { size, mtimeMs, buildLabel, raw, sha256, etag }.
const injectedHtmlCache = new Map();

// Lazy-loaded index.json from precompressed directories (avoids raw-file reads &
// hashing on cold hits when a build/Docker precompress pass wrote index.json).
let precompressedIndexPromise = null;
function getPrecompressedIndex() {
  return precompressedIndexPromise ??= loadPrecompressedIndex();
}

// Compressed bodies are cached in memory by content digest (`encoding:sha256`)
// so reloads never re-encode unchanged bytes. Precompressed .br/.gz copies from
// the build/Docker stage are served directly when available.
const encodedBodies = new Map();
const pendingEncodings = new Map();
let encodedBytes = 0;
const ENCODED_CACHE_LIMIT = 64 * 1024 * 1024;

function etagForHash(sha256) {
  return `W/"${sha256.slice(0, 16)}"`;
}

function isProduction() {
  return process.env.NODE_ENV === 'production';
}

function isWithin(root, candidate) {
  const rel = path.relative(root, candidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

async function statFile(filePath) {
  try {
    const stats = await stat(filePath);
    return stats.isFile() ? stats : null;
  } catch {
    return null;
  }
}

function pickEncoding(req, canCompress) {
  const qualities = new Map();
  for (const entry of String(req.headers?.['accept-encoding'] || '').toLowerCase().split(',')) {
    const [coding, ...parameters] = entry.split(';').map(part => part.trim());
    if (!coding) continue;
    const parameter = parameters.find(part => /^q\s*=/.test(part));
    const quality = parameter === undefined ? 1 : Number(parameter.slice(parameter.indexOf('=') + 1));
    qualities.set(coding, Number.isFinite(quality) && quality >= 0 && quality <= 1 ? quality : 0);
  }
  let encoding = null;
  let quality = 0;
  if (canCompress) for (const candidate of ['br', 'gzip']) {
    const accepted = qualities.get(candidate) ?? qualities.get('*') ?? 0;
    if (accepted > quality) { encoding = candidate; quality = accepted; }
  }
  // Identity is the ordinary fallback. An explicit preference can beat
  // compression, and explicit identity/wildcard refusal must be respected.
  const identity = qualities.get('identity') ?? (qualities.get('*') === 0 ? 0 : 1);
  if (encoding && !(qualities.has('identity') && identity > quality)) return encoding;
  return identity > 0 ? 'identity' : null;
}

function cacheEncodedBody(key, body) {
  if (encodedBodies.has(key)) return;
  while (encodedBytes + body.length > ENCODED_CACHE_LIMIT && encodedBodies.size) {
    const oldest = encodedBodies.keys().next().value;
    encodedBytes -= encodedBodies.get(oldest).length;
    encodedBodies.delete(oldest);
  }
  encodedBodies.set(key, body);
  encodedBytes += body.length;
}

async function encodedBodyFor(sha256, encoding, { filePath = null, raw = null, precompressedDir = null, usePrecompressed = true } = {}) {
  const key = `${encoding}:${sha256}`;
  const hit = encodedBodies.get(key);
  if (hit) return hit;
  const pending = pendingEncodings.get(key);
  if (pending) return pending;
  // Browser preloads and simultaneous players share the same cold job;
  // failures release it so the next request can retry.
  const work = (async () => {
    let body = usePrecompressed ? await readPrecompressed(sha256, encoding, precompressedDir) : null;
    if (!body) {
      const source = raw ?? await readFile(filePath);
      body = encoding === 'br'
        ? await brotliAsync(source, { params: {
          [zlibConstants.BROTLI_PARAM_QUALITY]: 5,
          [zlibConstants.BROTLI_PARAM_SIZE_HINT]: source.length,
        } })
        : await gzipAsync(source, { level: 6 });
    }
    cacheEncodedBody(key, body);
    return body;
  })();
  pendingEncodings.set(key, work);
  try { return await work; }
  finally { pendingEncodings.delete(key); }
}

function matchesEtag(req, etag) {
  const header = req.headers?.['if-none-match'];
  if (!header) return false;
  return String(header).split(',').some((candidate) => {
    const value = candidate.trim();
    return value === etag || value === '*' || value.replace(/^W\//, '') === etag.replace(/^W\//, '');
  });
}

function parseQueryHash(rawUrl) {
  const q = rawUrl.indexOf('?');
  if (q < 0) return null;
  const query = rawUrl.slice(q + 1);
  if (!query) return null;
  const params = new URLSearchParams(query);
  const h = params.get('h');
  return h && HASH_PARAM_RE.test(h) ? h : null;
}

/**
 * Resolve a file's content metadata (size, sha256, etag) with zero re-hashing
 * on warm hits and zero raw-file reads when a matching `index.json` entry exists.
 * Returns `{ meta, raw }` where `raw` is non-null only if the file was just read.
 */
async function resolveFileMeta(filePath, urlPath, stats) {
  const mtimeMs = Math.trunc(stats.mtimeMs);
  const cached = fileMetaCache.get(filePath);
  if (cached && cached.size === stats.size && (isProduction() || cached.mtimeMs === mtimeMs)) {
    return { meta: cached, raw: null };
  }

  // Check precompressed index.json first so cold production hits never read or
  // hash raw files that were already hashed at build time.
  const index = await getPrecompressedIndex();
  const relProject = path.relative(PROJECT_ROOT, filePath).split(path.sep).join('/');
  const indexed = index.get(urlPath) || index.get(relProject) || index.get(`/${relProject}`);
  if (indexed && indexed.size === stats.size) {
    const meta = {
      size: stats.size,
      mtimeMs,
      sha256: indexed.sha256,
      etag: etagForHash(indexed.sha256),
      precompressedDir: indexed.dir,
    };
    fileMetaCache.set(filePath, meta);
    return { meta, raw: null };
  }

  const pendingKey = `${filePath}:${stats.size}:${mtimeMs}`;
  const inflight = pendingMeta.get(pendingKey);
  if (inflight) return { meta: await inflight, raw: null };

  let readRaw = null;
  const work = (async () => {
    const buf = await readFile(filePath);
    const sha256 = await sha256Hex(buf);
    const meta = {
      size: stats.size,
      mtimeMs,
      sha256,
      etag: etagForHash(sha256),
      precompressedDir: null,
    };
    fileMetaCache.set(filePath, meta);
    if (buf.length <= INLINE_READ_LIMIT) readRaw = buf;
    return meta;
  })();
  pendingMeta.set(pendingKey, work);
  try {
    const meta = await work;
    return { meta, raw: readRaw };
  } finally {
    pendingMeta.delete(pendingKey);
  }
}

/**
 * Load an HTML entry file, replacing `<!--__VB_BUILD_META__-->` with the live
 * build metadata tag when present, and cache the injected bytes + content ETag.
 */
async function resolveInjectedHtml(filePath, stats) {
  const mtimeMs = Math.trunc(stats.mtimeMs);
  const buildLabel = getBuildInfo().label;
  const cached = injectedHtmlCache.get(filePath);
  if (cached && cached.size === stats.size && cached.buildLabel === buildLabel
      && (isProduction() || cached.mtimeMs === mtimeMs)) {
    return cached;
  }
  const source = await readFile(filePath);
  let raw = source;
  let injected = false;
  if (source.includes(BUILD_META_PLACEHOLDER)) {
    raw = Buffer.from(source.toString('utf8').replace(BUILD_META_PLACEHOLDER, () => buildMetaTag()), 'utf8');
    injected = true;
  }
  const sha256 = await sha256Hex(raw);
  const entry = {
    size: stats.size,
    mtimeMs,
    buildLabel,
    raw,
    injected,
    sha256,
    etag: etagForHash(sha256),
  };
  injectedHtmlCache.set(filePath, entry);
  return entry;
}

/**
 * Cache policy:
 *  - `/dist/assets/*` (content-hashed build bundles): immutable for 1 year.
 *  - `public/js/vendor/*` (legacy raw-mode vendored bundles): immutable for 1 year.
 *  - Any `public/` or `shared/` asset with `?h=<10-hex>` matching its content SHA-256:
 *    immutable for 1 year.
 *  - Everything else (`index.html`, unhashed files, mismatched `?h=`): `no-cache`
 *    with content SHA-256 ETag so unchanged files revalidate cleanly across deploys.
 */
function cacheControlFor(filePath, rootKind, queryHash, sha256) {
  if (rootKind === 'dist-asset') return IMMUTABLE_CACHE;
  if (rootKind === 'public') {
    const rel = path.relative(PUBLIC_ROOT, filePath).split(path.sep).join('/');
    if (rel.split('/').includes('vendor')) return IMMUTABLE_CACHE;
  }
  if ((rootKind === 'public' || rootKind === 'shared') && queryHash && sha256 && queryHash === sha256.slice(0, 10)) {
    return IMMUTABLE_CACHE;
  }
  return 'no-cache';
}

/**
 * Async path resolver for static requests. Never uses synchronous fs calls.
 * Maps:
 *  - `/` and `/index.html` -> `dist/index.html` (when built and VB_NO_DIST !== '1'),
 *    otherwise `public/index.html`.
 *  - `/dist/*` -> `PROJECT_ROOT/dist/*` (blocking `/dist/precompressed/*`).
 *  - `/*` -> `PUBLIC_ROOT/*` (with directory index `index.html`).
 *  - `/shared/*` fallback -> `PROJECT_ROOT/shared/*`.
 */
async function resolveStaticTarget(rawTarget) {
  let target = rawTarget;
  const q = target.indexOf('?');
  if (q >= 0) target = target.slice(0, q);
  let pathname;
  try {
    pathname = decodeURIComponent(target);
  } catch {
    return null;
  }
  if (!pathname.startsWith('/') || pathname.includes('\0')) return null;
  pathname = pathname.replace(/\\/g, '/');
  if (pathname.split('/').includes('..')) return null;

  // Root entry: prefer built dist/index.html unless VB_NO_DIST=1.
  if (pathname === '/' || pathname === '/index.html') {
    if (process.env.VB_NO_DIST !== '1') {
      const distStats = await statFile(DIST_INDEX);
      if (distStats) {
        return { filePath: DIST_INDEX, stats: distStats, rootKind: 'dist-index', urlPath: '/dist/index.html', htmlEntry: true };
      }
    }
    const pubIndex = path.join(PUBLIC_ROOT, INDEX_HTML);
    const pubStats = await statFile(pubIndex);
    if (pubStats) {
      return { filePath: pubIndex, stats: pubStats, rootKind: 'public', urlPath: '/index.html', htmlEntry: true };
    }
    return null;
  }

  // Built production assets under /dist/* (excluding internal precompressed copies).
  if (pathname === '/dist' || pathname.startsWith('/dist/')) {
    const sub = pathname.slice('/dist/'.length);
    if (!sub || pathname.endsWith('/')) return null;
    if (sub.replace(/^\/+/, '').split('/')[0].toLowerCase() === 'precompressed') return null;
    const resolved = path.resolve(DIST_ROOT, sub);
    if (!isWithin(DIST_ROOT, resolved) || isWithin(DIST_PRECOMPRESSED_ROOT, resolved)) return null;
    const stats = await statFile(resolved);
    if (!stats) return null;
    const rootKind = isWithin(DIST_ASSETS_ROOT, resolved) ? 'dist-asset' : 'dist';
    const htmlEntry = resolved === DIST_INDEX;
    return { filePath: resolved, stats, rootKind, urlPath: pathname, htmlEntry };
  }

  // Primary root: public/
  const resolved = path.resolve(PUBLIC_ROOT, '.' + pathname);
  if (!isWithin(PUBLIC_ROOT, resolved)) return null;
  if (pathname.endsWith('/')) {
    const idx = path.join(resolved, INDEX_HTML);
    const idxStats = await statFile(idx);
    return idxStats ? { filePath: idx, stats: idxStats, rootKind: 'public', urlPath: `${pathname}${INDEX_HTML}`, htmlEntry: false } : null;
  }
  const pubStats = await statFile(resolved);
  if (pubStats) {
    return { filePath: resolved, stats: pubStats, rootKind: 'public', urlPath: pathname, htmlEntry: false };
  }

  // Fallback: '/shared/<rest>' maps onto the canonical repo-root shared/.
  const rel = path.relative(PUBLIC_ROOT, resolved);
  const parts = rel.split(path.sep);
  if (parts[0] === 'shared' && parts.length > 1) {
    const alt = path.join(SHARED_ROOT, ...parts.slice(1));
    if (isWithin(SHARED_ROOT, alt)) {
      const altStats = await statFile(alt);
      if (altStats) {
        return { filePath: alt, stats: altStats, rootKind: 'shared', urlPath: pathname, htmlEntry: false };
      }
    }
  }
  return null;
}

/**
 * Serve a GET/HEAD request from dist/, public/, or shared/, or resolve false
 * when this handler declines the request (wrong method, traversal attempt,
 * unknown extension, missing file). Nothing is ever written to `res` on false.
 */
export async function staticHandler(req, res) {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return false;

  const rawUrl = req.url || '/';
  const resolved = await resolveStaticTarget(rawUrl);
  if (!resolved) return false;

  const { filePath, stats, rootKind, urlPath, htmlEntry } = resolved;
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME[ext] || (AUDIO_CREDITS.has(filePath) ? 'text/plain; charset=utf-8' : null);
  if (!contentType) return false;

  const queryHash = parseQueryHash(rawUrl);

  // Entry HTML (dist/index.html or public/index.html) supports live build-meta injection.
  if (htmlEntry) {
    let entry;
    try { entry = await resolveInjectedHtml(filePath, stats); }
    catch { return false; }

    const baseHeaders = {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
      'ETag': entry.etag,
      'Vary': 'Accept-Encoding',
    };
    const encoding = pickEncoding(req, isCompressible(filePath, entry.raw.length));
    if (!encoding) {
      if (typeof res.writeHead === 'function') res.writeHead(406, { 'Cache-Control': 'no-store', 'Vary': 'Accept-Encoding', 'Content-Length': 0 });
      if (typeof res.end === 'function') res.end();
      return true;
    }
    if (matchesEtag(req, entry.etag)) {
      if (typeof res.writeHead === 'function') res.writeHead(304, baseHeaders);
      if (typeof res.end === 'function') res.end();
      return true;
    }
    if (encoding !== 'identity') {
      let body;
      try {
        body = await encodedBodyFor(entry.sha256, encoding, {
          raw: entry.raw,
          usePrecompressed: !entry.injected,
        });
      } catch {
        return false;
      }
      if (req.aborted || res.destroyed) return true;
      if (typeof res.writeHead === 'function') {
        res.writeHead(200, { ...baseHeaders, 'Content-Encoding': encoding, 'Content-Length': body.length });
      }
      if (typeof res.end === 'function') res.end(method === 'HEAD' ? undefined : body);
      return true;
    }
    if (req.aborted || res.destroyed) return true;
    if (typeof res.writeHead === 'function') {
      res.writeHead(200, { ...baseHeaders, 'Content-Length': entry.raw.length });
    }
    if (typeof res.end === 'function') res.end(method === 'HEAD' ? undefined : entry.raw);
    return true;
  }

  let meta, raw;
  try { ({ meta, raw } = await resolveFileMeta(filePath, urlPath, stats)); }
  catch { return false; }

  const baseHeaders = {
    'Content-Type': contentType,
    'Cache-Control': cacheControlFor(filePath, rootKind, queryHash, meta.sha256),
    'ETag': meta.etag,
    'Vary': 'Accept-Encoding',
  };
  const encoding = pickEncoding(req, isCompressible(filePath, stats.size));
  if (!encoding) {
    if (typeof res.writeHead === 'function') res.writeHead(406, { 'Cache-Control': 'no-store', 'Vary': 'Accept-Encoding', 'Content-Length': 0 });
    if (typeof res.end === 'function') res.end();
    return true;
  }
  if (matchesEtag(req, meta.etag)) {
    if (typeof res.writeHead === 'function') res.writeHead(304, baseHeaders);
    if (typeof res.end === 'function') res.end();
    return true;
  }

  if (encoding !== 'identity') {
    let body;
    try {
      body = await encodedBodyFor(meta.sha256, encoding, {
        filePath,
        raw,
        precompressedDir: meta.precompressedDir,
      });
    } catch {
      return false;
    }
    if (req.aborted || res.destroyed) return true;
    if (typeof res.writeHead === 'function') {
      res.writeHead(200, { ...baseHeaders, 'Content-Encoding': encoding, 'Content-Length': body.length });
    }
    if (typeof res.end === 'function') res.end(method === 'HEAD' ? undefined : body);
    return true;
  }

  if (method === 'HEAD') {
    if (typeof res.writeHead === 'function') {
      res.writeHead(200, { ...baseHeaders, 'Content-Length': stats.size });
    }
    if (typeof res.end === 'function') res.end();
    return true;
  }

  // If the file was just read for cold hashing and fits within INLINE_READ_LIMIT,
  // send it directly rather than opening a second file descriptor.
  if (raw) {
    if (req.aborted || res.destroyed) return true;
    if (typeof res.writeHead === 'function') {
      res.writeHead(200, { ...baseHeaders, 'Content-Length': raw.length });
    }
    if (typeof res.end === 'function') res.end(raw);
    return true;
  }

  const body = createReadStream(filePath);
  try {
    await new Promise((resolve, reject) => {
      const onOpen = () => {
        body.off('error', onError);
        resolve();
      };
      const onError = (err) => {
        body.off('open', onOpen);
        reject(err);
      };
      body.once('open', onOpen);
      body.once('error', onError);
    });
  } catch {
    body.destroy();
    return false;
  }

  if (req.aborted || res.destroyed) {
    body.destroy();
    return true;
  }
  if (typeof res.writeHead === 'function') {
    res.writeHead(200, { ...baseHeaders, 'Content-Length': stats.size });
  }
  try {
    await pipeline(body, res);
  } catch (err) {
    if (isClientAbort(req, err)) return true;
    throw err;
  }
  return true;
}

function isClientAbort(req, err) {
  return req.aborted ||
    err?.code === 'ECONNRESET' ||
    err?.code === 'EPIPE' ||
    err?.code === 'ERR_STREAM_PREMATURE_CLOSE';
}
