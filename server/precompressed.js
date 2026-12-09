// Brotli quality 11 copies of the compressible static files. The Docker build
// writes them (node server/precompressed.js <dir|file>…) and server/static.js
// serves a copy when one exists; without one it compresses on the fly at a
// cheap quality, so `npm start` needs no build step. Copies are named by the
// SHA-256 of the source bytes: a changed file can never be answered with an old
// copy, whatever a checkout or an image layer did to its timestamps, and a
// later run only compresses what is new.
// Node core only: the cached build stage copies this file on its own.
import { webcrypto } from 'node:crypto';
import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants as zlibConstants } from 'node:zlib';

const brotliAsync = promisify(brotliCompress);

// Text, module and geometry payloads shrink three to five times; images and
// audio are already compressed.
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.mjs', '.gltf', '.bin', '.json', '.map', '.svg', '.wasm']);
const COMPRESS_MIN_BYTES = 1024;
const COMPRESS_MAX_BYTES = 24 * 1024 * 1024;

/** Outside public/ and shared/, so no request can name a copy directly. */
const PRECOMPRESSED_DIR = path.resolve(process.env.VB_PRECOMPRESSED_DIR ||
  fileURLToPath(new URL('../precompressed/', import.meta.url)));

// Half the cores: the production host also runs the live game while it builds.
// Four is the size of libuv's default thread pool, which runs the jobs.
const JOBS = Math.max(1, Math.min(4, Math.floor(os.availableParallelism() / 2)));

export function isCompressible(filePath, size) {
  return COMPRESSIBLE.has(path.extname(filePath).toLowerCase()) &&
    size >= COMPRESS_MIN_BYTES && size <= COMPRESS_MAX_BYTES;
}

// WebCrypto hashes off the main thread, which also runs the game ticks.
async function copyPath(raw) {
  const digest = await webcrypto.subtle.digest('SHA-256', raw);
  return path.join(PRECOMPRESSED_DIR, `${Buffer.from(digest).toString('hex')}.br`);
}

/** The prepared Brotli body for exactly these bytes, or null. */
export async function readPrecompressed(raw) {
  try { return await readFile(await copyPath(raw)); } catch { return null; }
}

/** Write the missing copies for every compressible file at or below `targets`. */
export async function precompress(targets) {
  const files = [];
  const collect = async (target) => {
    const stats = await stat(target);
    if (stats.isDirectory()) {
      for (const name of await readdir(target)) await collect(path.join(target, name));
    } else if (isCompressible(target, stats.size)) files.push({ path: target, size: stats.size });
  };
  for (const target of targets) await collect(target);
  await mkdir(PRECOMPRESSED_DIR, { recursive: true });
  // Largest first, so the parallel jobs finish close together.
  files.sort((a, b) => b.size - a.size);

  const result = { files: files.length, written: 0, writtenRawBytes: 0, rawBytes: 0, brBytes: 0, jobs: JOBS };
  const claimed = new Set();
  let next = 0;
  await Promise.all(Array.from({ length: JOBS }, async () => {
    while (next < files.length) {
      const raw = await readFile(files[next++].path);
      const out = await copyPath(raw);
      if (claimed.has(out)) continue;
      claimed.add(out);
      let size = (await stat(out).catch(() => null))?.size;
      if (size === undefined) {
        const body = await brotliAsync(raw, { params: {
          [zlibConstants.BROTLI_PARAM_QUALITY]: zlibConstants.BROTLI_MAX_QUALITY,
          [zlibConstants.BROTLI_PARAM_SIZE_HINT]: raw.length,
        } });
        // Rename into place: an interrupted run must not leave half a copy.
        await writeFile(`${out}.tmp`, body);
        await rename(`${out}.tmp`, out);
        size = body.length;
        result.written++;
        result.writtenRawBytes += raw.length;
      }
      result.rawBytes += raw.length;
      result.brBytes += size;
    }
  }));
  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const targets = process.argv.slice(2);
  if (!targets.length) {
    console.error('usage: node server/precompressed.js <dir|file>…');
    process.exit(1);
  }
  const started = performance.now();
  const done = await precompress(targets);
  const mb = (bytes) => (bytes / 1e6).toFixed(2);
  // The build log is the record of what this step costs on the build host.
  console.log(`precompressed ${done.written} new of ${done.files} files (${mb(done.writtenRawBytes)} MB compressed now); ` +
    `all ${mb(done.rawBytes)} MB -> ${mb(done.brBytes)} MB brotli 11; ` +
    `${((performance.now() - started) / 1000).toFixed(1)} s, ${done.jobs} jobs, ` +
    `peak RSS ${Math.round(process.resourceUsage().maxRSS / 1024)} MB`);
}
