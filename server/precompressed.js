// Brotli quality 11 (and gzip level 9) copies of the compressible static files.
// The Docker / client build writes them (`node server/precompressed.js <dir|file>…`
// or `tools/build-client.mjs`) and server/static.js serves a copy when one exists;
// without one it compresses on the fly at a cheap quality, so `npm start` needs
// no build step. Copies are named by the SHA-256 of the source bytes: a changed
// file can never be answered with an old copy, whatever a checkout or an image
// layer did to its timestamps, and a later run only compresses what is new.
// Node core only: the cached build stage copies this file on its own.
import { webcrypto } from 'node:crypto';
import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants as zlibConstants, gzip as zlibGzip } from 'node:zlib';

const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(zlibGzip);

const PROJECT_ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const SHA256_RE = /^[0-9a-f]{64}$/;

// Text, module and geometry payloads shrink three to five times; images and
// audio are already compressed.
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.mjs', '.gltf', '.bin', '.json', '.map', '.svg', '.wasm']);
const COMPRESS_MIN_BYTES = 1024;
const COMPRESS_MAX_BYTES = 24 * 1024 * 1024;

// Half the cores: the production host also runs the live game while it builds.
// Four is the size of libuv's default thread pool, which runs the jobs.
const JOBS = Math.max(1, Math.min(4, Math.floor(os.availableParallelism() / 2)));

/** Candidate directories for precompressed `.br`/`.gz` copies and `index.json`. */
export function precompressedDirs(env = process.env) {
  // VB_PRECOMPRESSED_DIR isolates test fixtures from repo/image artifacts.
  if (env.VB_PRECOMPRESSED_DIR) return [path.resolve(env.VB_PRECOMPRESSED_DIR)];
  const candidates = [];
  if (env.PRECOMPRESSED_DIR) candidates.push(path.resolve(env.PRECOMPRESSED_DIR));
  candidates.push(
    path.resolve(PROJECT_ROOT, 'dist', 'precompressed'),
    path.resolve(PROJECT_ROOT, 'precompressed'),
    '/app/precompressed',
  );
  return [...new Set(candidates)];
}

function defaultOutDir(env = process.env) {
  return path.resolve(env.VB_PRECOMPRESSED_DIR || env.PRECOMPRESSED_DIR
    || path.resolve(PROJECT_ROOT, 'precompressed'));
}

export function isCompressible(filePath, size) {
  return COMPRESSIBLE.has(path.extname(filePath).toLowerCase()) &&
    size >= COMPRESS_MIN_BYTES && size <= COMPRESS_MAX_BYTES;
}

// WebCrypto hashes off the main thread, which also runs the game ticks.
export async function sha256Hex(raw) {
  const digest = await webcrypto.subtle.digest('SHA-256', raw);
  return Buffer.from(digest).toString('hex');
}

function extForEncoding(encoding) {
  return encoding === 'gzip' || encoding === 'gz' ? '.gz' : '.br';
}

/**
 * Read a prepared `.br` or `.gz` body for either raw source bytes or an
 * already-computed 64-hex SHA-256 digest, or null when no copy exists.
 */
export async function readPrecompressed(rawOrHash, encoding = 'br', preferredDir = null) {
  const hash = typeof rawOrHash === 'string' && SHA256_RE.test(rawOrHash)
    ? rawOrHash
    : await sha256Hex(rawOrHash);
  const name = `${hash}${extForEncoding(encoding)}`;
  const dirs = preferredDir
    ? [preferredDir, ...precompressedDirs().filter(dir => dir !== preferredDir)]
    : precompressedDirs();
  for (const dir of dirs) {
    try { return await readFile(path.join(dir, name)); } catch { /* try next dir */ }
  }
  return null;
}

/**
 * Load and merge `index.json` manifests from candidate precompressed directories.
 * Earlier directories win on duplicate keys; each entry is indexed by its
 * normalized URL path (leading `/`) as well as repo-relative path.
 */
export async function loadPrecompressedIndex(env = process.env) {
  const index = new Map();
  for (const dir of precompressedDirs(env)) {
    let parsed;
    try { parsed = JSON.parse(await readFile(path.join(dir, 'index.json'), 'utf8')); }
    catch { continue; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
    for (const [rawKey, value] of Object.entries(parsed)) {
      if (!value || typeof value !== 'object' || !SHA256_RE.test(value.sha256 || '') || !Number.isInteger(value.size)) continue;
      const entry = {
        sha256: value.sha256,
        size: value.size,
        br: value.br !== false,
        gz: Boolean(value.gz),
        dir,
      };
      const normalized = rawKey.replace(/\\/g, '/').replace(/^\/+/, '');
      const keys = new Set([rawKey, `/${normalized}`, normalized]);
      if (normalized.startsWith('public/')) keys.add(`/${normalized.slice('public/'.length)}`);
      for (const key of keys) if (!index.has(key)) index.set(key, entry);
    }
  }
  return index;
}

function urlKeyForFile(filePath) {
  const rel = path.relative(PROJECT_ROOT, path.resolve(filePath)).split(path.sep).join('/');
  if (rel.startsWith('public/')) return `/${rel.slice('public/'.length)}`;
  if (rel.startsWith('shared/') || rel.startsWith('dist/')) return `/${rel}`;
  return rel;
}

async function writeAtomic(target, body) {
  const tmp = `${target}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await writeFile(tmp, body);
  await rename(tmp, target);
}

/**
 * Write the missing copies for every compressible file at or below `targets`.
 * By default writes Brotli quality 11 only (backward-compatible API); pass
 * `{ gzip: true, writeIndex: true }` (used by CLI mode) to also emit gzip
 * level 9 copies and `index.json`.
 */
export async function precompress(targets, { gzip = false, writeIndex = false, outDir = null } = {}) {
  const targetDir = outDir ? path.resolve(outDir) : defaultOutDir();
  const files = [];
  const collect = async (target) => {
    let stats;
    try { stats = await stat(target); } catch { return; }
    if (stats.isDirectory()) {
      if (path.resolve(target) === targetDir || path.basename(target) === 'precompressed') return;
      for (const name of await readdir(target)) await collect(path.join(target, name));
    } else if (isCompressible(target, stats.size)) {
      files.push({ path: path.resolve(target), size: stats.size });
    }
  };
  for (const target of targets) await collect(target);
  await mkdir(targetDir, { recursive: true });
  // Largest first, so the parallel jobs finish close together.
  files.sort((a, b) => b.size - a.size);

  const result = {
    files: files.length,
    written: 0,
    writtenGz: 0,
    writtenRawBytes: 0,
    rawBytes: 0,
    brBytes: 0,
    gzBytes: 0,
    jobs: JOBS,
  };
  const indexEntries = {};
  const claimedBr = new Set();
  const claimedGz = new Set();
  let next = 0;
  await Promise.all(Array.from({ length: JOBS }, async () => {
    while (next < files.length) {
      const file = files[next++];
      const raw = await readFile(file.path);
      const hash = await sha256Hex(raw);
      const brOut = path.join(targetDir, `${hash}.br`);
      const gzOut = path.join(targetDir, `${hash}.gz`);

      if (!claimedBr.has(brOut)) {
        claimedBr.add(brOut);
        let brSize = (await stat(brOut).catch(() => null))?.size;
        if (brSize === undefined) {
          const body = await brotliAsync(raw, { params: {
            [zlibConstants.BROTLI_PARAM_QUALITY]: zlibConstants.BROTLI_MAX_QUALITY,
            [zlibConstants.BROTLI_PARAM_SIZE_HINT]: raw.length,
          } });
          await writeAtomic(brOut, body);
          brSize = body.length;
          result.written++;
          result.writtenRawBytes += raw.length;
        }
        result.rawBytes += raw.length;
        result.brBytes += brSize;
      }

      if (gzip && !claimedGz.has(gzOut)) {
        claimedGz.add(gzOut);
        let gzSize = (await stat(gzOut).catch(() => null))?.size;
        if (gzSize === undefined) {
          const gzBody = await gzipAsync(raw, { level: 9 });
          await writeAtomic(gzOut, gzBody);
          gzSize = gzBody.length;
          result.writtenGz++;
        }
        result.gzBytes += gzSize;
      }

      if (writeIndex) {
        indexEntries[urlKeyForFile(file.path)] = {
          sha256: hash,
          size: raw.length,
          br: true,
          gz: Boolean(gzip),
        };
      }
    }
  }));

  if (writeIndex) {
    const indexPath = path.join(targetDir, 'index.json');
    let existing = {};
    try {
      const parsed = JSON.parse(await readFile(indexPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) existing = parsed;
    } catch { /* fresh index */ }
    await writeAtomic(indexPath, JSON.stringify({ ...existing, ...indexEntries }));
  }

  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const argv = process.argv.slice(2);
  let gzip = true;
  let outDir = null;
  const targets = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--br-only') gzip = false;
    else if (arg === '--out' && argv[i + 1]) outDir = argv[++i];
    else targets.push(arg);
  }
  if (!targets.length) {
    console.error('usage: node server/precompressed.js [--br-only] [--out <dir>] <dir|file>…');
    process.exit(1);
  }
  // Include dist/ automatically when present and not already listed.
  const distDir = path.resolve(PROJECT_ROOT, 'dist');
  const distListed = targets.some(t => path.resolve(t) === distDir);
  if (!distListed && (await stat(distDir).catch(() => null))?.isDirectory()) {
    targets.push(distDir);
  }
  const started = performance.now();
  const done = await precompress(targets, { gzip, writeIndex: true, outDir });
  const mb = (bytes) => (bytes / 1e6).toFixed(2);
  // The build log is the record of what this step costs on the build host.
  console.log(`precompressed ${done.written} new br${gzip ? ` + ${done.writtenGz} new gz` : ''} of ${done.files} files (${mb(done.writtenRawBytes)} MB compressed now); ` +
    `all ${mb(done.rawBytes)} MB -> ${mb(done.brBytes)} MB brotli 11${gzip ? ` / ${mb(done.gzBytes)} MB gzip 9` : ''}; ` +
    `${((performance.now() - started) / 1000).toFixed(1)} s, ${done.jobs} jobs, ` +
    `peak RSS ${Math.round(process.resourceUsage().maxRSS / 1024)} MB`);
}
