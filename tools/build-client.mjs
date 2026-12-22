#!/usr/bin/env node
// Production client build pipeline for Voxel Blitz:
//   1. Content-hashed static asset manifest (dist/assets/asset-manifest.<hash>.js)
//   2. Split & minified CSS bundles with ?h=<10-hex> asset URL rewriting
//   3. Immutable vendor chunks (Three.js, GLTFLoader, BufferGeometryUtils, qrcode)
//   4. Standalone bundled Web Workers (frontier-meta-worker, voxel-light-worker, link-worker)
//   5. Code-split ESM app bundle from public/js/boot.js
//   6. Production dist/index.html with minimal critical preloads & bootstrap fetch
//   7. Brotli quality 11 + gzip level 9 precompression + index.json (incremental)
//
// Usage: node tools/build-client.mjs [--no-precompress] [--quiet]
import crypto from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants as zlibConstants, gzip as zlibGzip } from 'node:zlib';
import * as esbuild from 'esbuild';

const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(zlibGzip);

export const PROJECT_ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
export const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');
export const SHARED_DIR = path.join(PROJECT_ROOT, 'shared');
export const DIST_DIR = path.join(PROJECT_ROOT, 'dist');
export const DIST_ASSETS_DIR = path.join(DIST_DIR, 'assets');
export const DIST_PRECOMPRESSED_DIR = path.join(DIST_DIR, 'precompressed');

const RUNTIME_ASSET_EXTS = new Set([
  '.ogg', '.wav', '.mp3',
  '.webp', '.png', '.jpg', '.jpeg', '.svg', '.ico',
  '.woff2', '.woff', '.ttf', '.otf',
  '.gltf', '.bin', '.glb', '.wasm', '.json',
]);

const COMPRESSIBLE_EXTS = new Set([
  '.html', '.css', '.js', '.mjs', '.gltf', '.bin', '.json', '.map', '.svg', '.wasm',
]);
const COMPRESS_MIN_BYTES = 1024;
const COMPRESS_MAX_BYTES = 24 * 1024 * 1024;

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function shortHash(buf) {
  return sha256Hex(buf).slice(0, 10);
}

function toPosix(filePath) {
  return filePath.split(path.sep).join('/');
}

function isAuthoringJson(relPosix) {
  const base = path.posix.basename(relPosix).toLowerCase();
  return base === 'sources.json' || base.endsWith('-sources.json') || base.endsWith('-prompts.json');
}

async function walkFiles(dir, predicate = null) {
  const out = [];
  const visit = async (current) => {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await visit(full);
      } else if (entry.isFile()) {
        if (!predicate || predicate(full)) out.push(full);
      }
    }
  };
  await visit(dir);
  out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return out;
}

async function writeAtomic(target, body) {
  const tmp = `${target}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await writeFile(tmp, body);
  await rename(tmp, target);
}

/**
 * Step 1: Scan public/assets/** (plus any public/favicon*) and emit
 * dist/assets/asset-manifest.<hash>.js and dist/asset-manifest.json.
 */
async function buildAssetManifest() {
  const assetsRoot = path.join(PUBLIC_DIR, 'assets');
  const assetFiles = await walkFiles(assetsRoot, (full) => {
    const ext = path.extname(full).toLowerCase();
    if (!RUNTIME_ASSET_EXTS.has(ext)) return false;
    const rel = toPosix(path.relative(PUBLIC_DIR, full));
    if (ext === '.json' && isAuthoringJson(rel)) return false;
    return true;
  });

  // Also include any root-level public/favicon* files if present.
  try {
    for (const entry of await readdir(PUBLIC_DIR, { withFileTypes: true })) {
      if (entry.isFile() && /^favicon/i.test(entry.name)) {
        assetFiles.push(path.join(PUBLIC_DIR, entry.name));
      }
    }
  } catch { /* ignore */ }

  assetFiles.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const manifestEntries = [];
  const fullShaByUrl = new Map();
  const sizeByUrl = new Map();

  for (const filePath of assetFiles) {
    const raw = await readFile(filePath);
    const digest = sha256Hex(raw);
    const urlPath = '/' + toPosix(path.relative(PUBLIC_DIR, filePath));
    manifestEntries.push([urlPath, digest.slice(0, 10)]);
    fullShaByUrl.set(urlPath, digest);
    sizeByUrl.set(urlPath, raw.length);
  }

  manifestEntries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const assets = Object.fromEntries(manifestEntries);

  const jsBody = `window.__VB_ASSET_MANIFEST__=${JSON.stringify(assets)};`;
  const jsBuf = Buffer.from(jsBody, 'utf8');
  const manifestHash = shortHash(jsBuf);
  const manifestFilename = `asset-manifest.${manifestHash}.js`;
  const manifestHref = `/dist/assets/${manifestFilename}`;

  await writeFile(path.join(DIST_ASSETS_DIR, manifestFilename), jsBuf);
  await writeFile(
    path.join(DIST_DIR, 'asset-manifest.json'),
    JSON.stringify({
      file: manifestHref,
      hash: manifestHash,
      count: manifestEntries.length,
      assets,
    }, null, 2) + '\n',
    'utf8',
  );

  return {
    assets,
    fullShaByUrl,
    sizeByUrl,
    manifestHash,
    manifestHref,
    manifestBytes: jsBuf.length,
    manifestFilePath: path.join(DIST_ASSETS_DIR, manifestFilename),
  };
}

/**
 * Derive a sensible CSS split from public/index.html when public/styles/css-bundles.json
 * has not been written yet (parallel development fallback).
 */
function fallbackCssBundlesFromHtml(rawHtml) {
  const hrefs = [];
  for (const match of rawHtml.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi)) {
    const hrefMatch = match[0].match(/\bhref=["']([^"']+)["']/i);
    if (!hrefMatch) continue;
    const rel = hrefMatch[1].replace(/^\.\//, '').replace(/^\//, '');
    if (rel && !hrefs.includes(rel)) hrefs.push(rel);
  }
  const critical = [];
  const lobby = [];
  const armory = [];
  const match = [];
  const CRITICAL_NAMES = new Set([
    'style.css',
    'styles/menu-base.css',
    'styles/loading-screen.css',
    'styles/menu-shell.css',
    'styles/main-menu.css',
    'styles/accounts.css',
    'styles/music-controls.css',
  ]);
  for (const rel of hrefs) {
    if (CRITICAL_NAMES.has(rel)) critical.push(rel);
    else if (/^styles\/(lobby-|session-menu)/.test(rel)) lobby.push(rel);
    else if (/^styles\/(armory|cosmetics|model-viewer)/.test(rel)) armory.push(rel);
    else match.push(rel);
  }
  return {
    usedFallback: true,
    critical,
    chunks: { lobby, armory, match },
  };
}

async function loadCssBundleSpec(rawHtml) {
  const specPath = path.join(PUBLIC_DIR, 'styles', 'css-bundles.json');
  if (!existsSync(specPath)) {
    return fallbackCssBundlesFromHtml(rawHtml);
  }
  const parsed = JSON.parse(await readFile(specPath, 'utf8'));
  if (!parsed || !Array.isArray(parsed.critical) || !parsed.chunks || typeof parsed.chunks !== 'object') {
    throw new Error(`Invalid public/styles/css-bundles.json shape`);
  }
  return {
    usedFallback: false,
    critical: parsed.critical.map((p) => String(p).replace(/^\.\//, '').replace(/^\//, '')),
    chunks: Object.fromEntries(
      Object.entries(parsed.chunks).map(([name, files]) => [
        name,
        Array.isArray(files) ? files.map((p) => String(p).replace(/^\.\//, '').replace(/^\//, '')) : [],
      ]),
    ),
  };
}

/**
 * Step 2: Bundle & minify critical + lazy CSS bundles, rewriting every CSS url()
 * under /assets/ (both relative and root-relative) to /assets/...?h=<10-hex>.
 */
async function buildCssBundles(cssSpec, assetManifest) {
  const unresolvedUrls = [];
  const cssUrlRewritePlugin = {
    name: 'vb-css-asset-urls',
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind !== 'url-token') return null;
        const raw = args.path.trim();
        if (!raw || raw.startsWith('data:') || raw.startsWith('#')
          || raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('//')) {
          return { external: true };
        }
        // Split off any existing query/fragment.
        const suffixIdx = raw.search(/[?#]/);
        const rawPath = suffixIdx >= 0 ? raw.slice(0, suffixIdx) : raw;
        const suffix = suffixIdx >= 0 ? raw.slice(suffixIdx) : '';

        let urlPath;
        if (rawPath.startsWith('/')) {
          urlPath = path.posix.normalize(rawPath);
        } else {
          const abs = path.resolve(args.resolveDir || PUBLIC_DIR, rawPath);
          const rel = toPosix(path.relative(PUBLIC_DIR, abs));
          if (rel.startsWith('..')) return { external: true };
          urlPath = '/' + rel;
        }

        const hash = assetManifest[urlPath];
        if (hash && !/[?&]h=/.test(suffix)) {
          const sep = suffix.startsWith('?') ? '&' : '?';
          const rewritten = suffix.startsWith('#')
            ? `${urlPath}?h=${hash}${suffix}`
            : `${urlPath}${suffix}${sep}h=${hash}`;
          return { path: rewritten, external: true };
        }
        if (!existsSync(path.join(PUBLIC_DIR, urlPath.replace(/^\/+/, '')))) {
          unresolvedUrls.push(`${args.importer ? toPosix(path.relative(PROJECT_ROOT, args.importer)) : 'css'}: ${raw} -> ${urlPath}`);
        }
        return { path: `${urlPath}${suffix}`, external: true };
      });
    },
  };

  const bundleOne = async (bundleName, relFiles) => {
    const existing = relFiles.filter((rel) => existsSync(path.join(PUBLIC_DIR, rel)));
    const missing = relFiles.filter((rel) => !existsSync(path.join(PUBLIC_DIR, rel)));
    if (missing.length) {
      throw new Error(`CSS bundle "${bundleName}" references missing files: ${missing.join(', ')}`);
    }
    const stdinContents = existing
      .map((rel) => `@import "./${rel.replace(/^\/+/, '')}";`)
      .join('\n');

    let cssBuf;
    if (!existing.length) {
      cssBuf = Buffer.alloc(0);
    } else {
      const res = await esbuild.build({
        stdin: {
          contents: stdinContents,
          resolveDir: PUBLIC_DIR,
          loader: 'css',
          sourcefile: `${bundleName}.entry.css`,
        },
        bundle: true,
        minify: true,
        write: false,
        plugins: [cssUrlRewritePlugin],
      });
      cssBuf = Buffer.from(res.outputFiles[0].contents);
    }

    const hash = shortHash(cssBuf);
    const filename = `${bundleName}.${hash}.css`;
    const filePath = path.join(DIST_ASSETS_DIR, filename);
    await writeFile(filePath, cssBuf);
    return {
      name: bundleName,
      href: `/dist/assets/${filename}`,
      filePath,
      hash,
      bytes: cssBuf.length,
      sources: existing,
    };
  };

  const menu = await bundleOne('menu', cssSpec.critical);
  const chunkEntries = await Promise.all(
    Object.entries(cssSpec.chunks).map(([name, files]) => bundleOne(name, files)),
  );
  const chunks = Object.fromEntries(chunkEntries.map((c) => [c.name, c]));

  return { menu, chunks, usedFallback: cssSpec.usedFallback, unresolvedUrls };
}

/**
 * Step 3a: Pre-bundle immutable vendor chunks so app edits never invalidate
 * Three.js, GLTFLoader, BufferGeometryUtils, or qrcode-generator.
 */
async function buildVendorChunks() {
  const threeSrc = path.join(PUBLIC_DIR, 'js', 'vendor', 'three.module.js');
  const gltfSrc = path.join(PUBLIC_DIR, 'js', 'vendor', 'loaders', 'GLTFLoader.js');
  const geomUtilsSrc = path.join(PUBLIC_DIR, 'js', 'vendor', 'utils', 'BufferGeometryUtils.js');
  const qrcodeSrc = path.join(PUBLIC_DIR, 'js', 'vendor', 'qrcode-generator-2.0.4.mjs');

  const emitSingle = async (name, entryFile, plugins = []) => {
    const res = await esbuild.build({
      entryPoints: [entryFile],
      bundle: true,
      splitting: false,
      format: 'esm',
      minify: true,
      target: 'es2022',
      write: false,
      plugins,
    });
    const buf = Buffer.from(res.outputFiles[0].contents);
    const hash = shortHash(buf);
    const filename = `${name}.${hash}.js`;
    const filePath = path.join(DIST_ASSETS_DIR, filename);
    await writeFile(filePath, buf);
    return {
      name,
      sourcePath: entryFile,
      href: `/dist/assets/${filename}`,
      filePath,
      hash,
      bytes: buf.length,
    };
  };

  const [three, qrcode] = await Promise.all([
    emitSingle('vendor-three', threeSrc),
    emitSingle('vendor-qrcode', qrcodeSrc),
  ]);

  const threeExternalPlugin = {
    name: 'vb-external-three',
    setup(build) {
      build.onResolve({ filter: /three\.module\.js$/ }, (args) => {
        if (!args.resolveDir) return null;
        const resolved = path.resolve(args.resolveDir, args.path);
        if (resolved === threeSrc) {
          return { path: three.href, external: true };
        }
        return null;
      });
    },
  };

  const [gltf, geomUtils] = await Promise.all([
    emitSingle('vendor-gltf', gltfSrc, [threeExternalPlugin]),
    emitSingle('vendor-geom-utils', geomUtilsSrc, [threeExternalPlugin]),
  ]);

  const list = [three, gltf, geomUtils, qrcode];
  const bySourcePath = new Map(list.map((v) => [v.sourcePath, v.href]));
  return { list, bySourcePath, three, gltf, geomUtils, qrcode };
}

/**
 * Shared alias plugin: resolves `/shared/...` or `<public>/shared/...` to `<root>/shared/...`.
 */
function createSharedAliasPlugin() {
  return {
    name: 'vb-shared-alias',
    setup(build) {
      build.onResolve({ filter: /^\/shared\// }, (args) => ({
        path: path.join(SHARED_DIR, args.path.slice('/shared/'.length)),
      }));
      build.onResolve({ filter: /^\.\.?\/.*shared\// }, (args) => {
        if (!args.resolveDir) return null;
        const candidate = path.resolve(args.resolveDir, args.path);
        if (existsSync(candidate)) return null;
        const relFromPublic = toPosix(path.relative(PUBLIC_DIR, candidate));
        if (relFromPublic.startsWith('shared/')) {
          const alt = path.join(SHARED_DIR, relFromPublic.slice('shared/'.length));
          if (existsSync(alt)) return { path: alt };
        }
        return null;
      });
    },
  };
}

/**
 * Step 3b: Standalone bundled Web Workers (frontier-meta-worker, voxel-light-worker, link-worker).
 */
async function buildWorkers() {
  const sharedPlugin = createSharedAliasPlugin();
  const specs = [
    { key: 'frontierMeta', name: 'frontier-meta-worker', entry: path.join(PUBLIC_DIR, 'js', 'engine', 'frontier-meta-worker.js') },
    { key: 'voxelLight', name: 'voxel-light-worker', entry: path.join(PUBLIC_DIR, 'js', 'engine', 'voxel-light-worker.js') },
    { key: 'linkProbe', name: 'link-worker', entry: path.join(PUBLIC_DIR, 'js', 'diagnostics', 'link-worker.js') },
  ];

  const built = await Promise.all(specs.map(async (spec) => {
    const res = await esbuild.build({
      entryPoints: [spec.entry],
      bundle: true,
      splitting: false,
      format: 'esm',
      minify: true,
      target: 'es2022',
      write: false,
      plugins: [sharedPlugin],
    });
    const buf = Buffer.from(res.outputFiles[0].contents);
    const hash = shortHash(buf);
    const filename = `${spec.name}.${hash}.js`;
    const filePath = path.join(DIST_ASSETS_DIR, filename);
    await writeFile(filePath, buf);
    return {
      key: spec.key,
      name: spec.name,
      href: `/dist/assets/${filename}`,
      filePath,
      hash,
      bytes: buf.length,
    };
  }));

  return {
    list: built,
    map: Object.fromEntries(built.map((w) => [w.key, w.href])),
  };
}

/**
 * Rewrite `new URL('./...' | '../...', import.meta.url)` inside public/js/** modules
 * so bundled chunks placed under /dist/assets/ or /dist/assets/chunks/ resolve
 * assets, styles, and workers to their canonical root-relative paths.
 */
function createImportMetaUrlPlugin() {
  const WORKER_REWRITES = new Map([
    ['/js/engine/frontier-meta-worker.js', "(typeof globalThis!=='undefined'&&globalThis.__VB_WORKERS__&&globalThis.__VB_WORKERS__.frontierMeta)||'/js/engine/frontier-meta-worker.js'"],
    ['/js/engine/voxel-light-worker.js', "(typeof globalThis!=='undefined'&&globalThis.__VB_WORKERS__&&globalThis.__VB_WORKERS__.voxelLight)||'/js/engine/voxel-light-worker.js'"],
    ['/js/diagnostics/link-worker.js', "(typeof globalThis!=='undefined'&&globalThis.__VB_WORKERS__&&globalThis.__VB_WORKERS__.linkProbe)||'/js/diagnostics/link-worker.js'"],
  ]);

  const NEW_URL_RE = /new\s+URL\(\s*(?:'(\.\.?\/[^']*)'|"(\.\.?\/[^"]*)"|`(\.\.?\/[^`]*)`)\s*,\s*import\.meta\.url\s*\)/g;

  return {
    name: 'vb-import-meta-url',
    setup(build) {
      build.onLoad({ filter: /\.m?js$/ }, async (args) => {
        const rel = toPosix(path.relative(PUBLIC_DIR, args.path));
        if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
        const source = await readFile(args.path, 'utf8');
        if (!source.includes('import.meta.url')) return null;

        const origDir = path.posix.dirname('/' + rel);
        let changed = false;
        const rewritten = source.replace(NEW_URL_RE, (full, sq, dq, bq) => {
          const quote = sq !== undefined ? "'" : dq !== undefined ? '"' : '`';
          const rawTarget = sq ?? dq ?? bq;
          const exprIdx = quote === '`' ? rawTarget.indexOf('${') : -1;
          const staticHead = exprIdx >= 0 ? rawTarget.slice(0, exprIdx) : rawTarget;
          const dynamicTail = exprIdx >= 0 ? rawTarget.slice(exprIdx) : '';
          const normalizedHead = path.posix.normalize(path.posix.join(origDir, staticHead));
          if (!normalizedHead.startsWith('/')) return full;
          changed = true;
          const normalized = `${normalizedHead}${dynamicTail}`;
          const workerExpr = WORKER_REWRITES.get(normalized);
          if (workerExpr && exprIdx < 0) {
            return `new URL(${workerExpr}, import.meta.url)`;
          }
          return `new URL(${quote}${normalized}${quote}, import.meta.url)`;
        });

        if (!changed) return null;
        return { contents: rewritten, loader: 'js' };
      });
    },
  };
}

/**
 * Step 3c: Bundle & code-split public/js/boot.js.
 */
async function buildAppBundle(vendorBySourcePath, { extraAppPlugins = [], quiet = false } = {}) {
  const vendorExternalPlugin = {
    name: 'vb-external-vendors',
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        if (!args.resolveDir) return null;
        if (!args.path.startsWith('.') && !args.path.startsWith('/')) return null;
        const resolved = args.path.startsWith('/')
          ? path.join(PUBLIC_DIR, args.path.slice(1))
          : path.resolve(args.resolveDir, args.path);
        const href = vendorBySourcePath.get(resolved);
        if (href) return { path: href, external: true };
        return null;
      });
    },
  };

  const result = await esbuild.build({
    entryPoints: { boot: path.join(PUBLIC_DIR, 'js', 'boot.js') },
    bundle: true,
    splitting: true,
    format: 'esm',
    minify: true,
    target: 'es2022',
    outdir: DIST_ASSETS_DIR,
    entryNames: '[name].[hash]',
    chunkNames: 'chunks/[name].[hash]',
    metafile: true,
    logLevel: quiet ? 'error' : 'warning',
    plugins: [
      ...extraAppPlugins,
      vendorExternalPlugin,
      createSharedAliasPlugin(),
      createImportMetaUrlPlugin(),
    ],
  });

  const outputs = result.metafile.outputs;
  const bootEntryRel = toPosix(path.relative(PROJECT_ROOT, path.join(PUBLIC_DIR, 'js', 'boot.js')));

  let bootOutputKey = null;
  for (const [outKey, info] of Object.entries(outputs)) {
    if (info.entryPoint && toPosix(info.entryPoint) === bootEntryRel) {
      bootOutputKey = outKey;
      break;
    }
  }
  if (!bootOutputKey) {
    throw new Error('Could not locate boot entry output in esbuild metafile');
  }

  const outKeyToHref = (outKey) => '/' + toPosix(outKey).replace(/^\/+/, '');

  // Collect modulepreload list: ONLY boot.<hash>.js and its static non-vendor imports.
  const preloadKeys = [];
  const visitedStatic = new Set();
  const collectStatic = (key) => {
    if (visitedStatic.has(key)) return;
    visitedStatic.add(key);
    const info = outputs[key];
    if (!info) return;
    preloadKeys.push(key);
    for (const imp of info.imports || []) {
      if (imp.kind !== 'import-statement' && imp.kind !== 're-export') continue;
      if (imp.external) continue;
      if (outputs[imp.path]) collectStatic(imp.path);
    }
  };

  collectStatic(bootOutputKey);

  const chunks = Object.entries(outputs).map(([outKey, info]) => ({
    key: outKey,
    href: outKeyToHref(outKey),
    filePath: path.resolve(PROJECT_ROOT, outKey),
    bytes: info.bytes,
    entryPoint: info.entryPoint || null,
  }));

  return {
    bootHref: outKeyToHref(bootOutputKey),
    bootKey: bootOutputKey,
    preloadHrefs: preloadKeys.map(outKeyToHref),
    chunks,
    metafile: result.metafile,
  };
}

function escapeInlineJson(obj) {
  return JSON.stringify(obj).replace(/<\//g, '<\\/');
}

function findAssetByCandidates(assets, candidates) {
  for (const candidate of candidates) {
    if (assets[candidate]) return `${candidate}?h=${assets[candidate]}`;
  }
  return null;
}

/**
 * Step 4: Transform public/index.html -> dist/index.html.
 */
async function buildIndexHtml(rawHtml, { assetManifest, cssBundles, workers, appBundle }) {
  let html = rawHtml;

  // Stamp ?h=<10-hex> on favicon and apple-touch-icon links.
  html = html.replace(
    /<link\b([^>]*\brel=["'](?:icon|shortcut icon|apple-touch-icon)["'][^>]*)>/gi,
    (full, attrs) => {
      return full.replace(/\bhref=["']([^"']+)["']/i, (attrMatch, rawHref) => {
        const clean = rawHref.split(/[?#]/)[0];
        const urlPath = '/' + clean.replace(/^\.\//, '').replace(/^\/+/, '');
        const h = assetManifest.assets[urlPath];
        return h ? `href="${urlPath}?h=${h}"` : attrMatch;
      });
    },
  );

  // Strip raw stylesheets, modulepreload block/links, old module-count meta, build meta placeholder, and raw boot script.
  html = html.replace(/<!--\s*modulepreload:start[\s\S]*?<!--\s*modulepreload:end\s*-->\s*/gi, '');
  html = html.replace(/^[ \t]*<link\b[^>]*\brel=["'](?:stylesheet|modulepreload)["'][^>]*>\r?\n?/gim, '');
  html = html.replace(/^[ \t]*<meta\b[^>]*\bname=["']vb-module-count["'][^>]*>\r?\n?/gim, '');
  html = html.replace(/^[ \t]*<!--__VB_BUILD_META__-->\r?\n?/gim, '');
  html = html.replace(/^[ \t]*<script\b[^>]*\bsrc=["'](?:\.?\/)?js\/boot\.js["'][^>]*>\s*<\/script>\r?\n?/gim, '');

  const fontHref = findAssetByCandidates(assetManifest.assets, [
    '/assets/ui/armory/fonts/anton-latin.woff2',
    '/assets/fonts/anton-latin.woff2',
  ]);
  const heroHref = findAssetByCandidates(assetManifest.assets, [
    '/assets/ui/armory/menu-hero.webp',
    '/assets/ui/menu-hero.webp',
  ]);

  const cssChunkMap = Object.fromEntries(
    Object.entries(cssBundles.chunks).map(([name, info]) => [name, info.href]),
  );

  const inlineBootstrap = [
    `window.__VB_CSS_CHUNKS__=${escapeInlineJson(cssChunkMap)};`,
    `window.__VB_WORKERS__=${escapeInlineJson(workers.map)};`,
    `window.__VB_BOOTSTRAP__=fetch('/api/bootstrap',{credentials:'same-origin',cache:'no-store'}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});`,
  ].join('');

  const headInjections = [
    '<!--__VB_BUILD_META__-->',
    `<meta name="vb-module-count" content="${appBundle.preloadHrefs.length}">`,
  ];
  if (fontHref) {
    headInjections.push(`<link rel="preload" href="${fontHref}" as="font" type="font/woff2" crossorigin>`);
  }
  if (heroHref) {
    headInjections.push(`<link rel="preload" href="${heroHref}" as="image" fetchpriority="high">`);
  }
  headInjections.push(`<link rel="stylesheet" href="${cssBundles.menu.href}">`);
  for (const href of appBundle.preloadHrefs) {
    headInjections.push(`<link rel="modulepreload" href="${href}">`);
  }
  headInjections.push(`<script>${inlineBootstrap}</script>`);
  headInjections.push(`<script src="${assetManifest.manifestHref}" defer></script>`);

  if (!/<\/head>/i.test(html)) {
    throw new Error('public/index.html is missing </head>');
  }
  html = html.replace(/<\/head>/i, `${headInjections.join('\n')}\n</head>`);

  const bootScriptTag = `<script type="module" src="${appBundle.bootHref}"></script>`;
  if (!/<\/body>/i.test(html)) {
    throw new Error('public/index.html is missing </body>');
  }
  html = html.replace(/<\/body>/i, `${bootScriptTag}\n</body>`);

  const outPath = path.join(DIST_DIR, 'index.html');
  await writeFile(outPath, html, 'utf8');
  return {
    filePath: outPath,
    bytes: Buffer.byteLength(html, 'utf8'),
    fontHref,
    heroHref,
  };
}

/**
 * Step 5: Precompress compressible files in dist/ and public/assets/ into
 * dist/precompressed/<sha256>.br (Brotli q11) and <sha256>.gz (gzip level 9),
 * plus dist/precompressed/index.json. Reuses already-written <sha256>.br/.gz files.
 */
async function precompressOutputs(outDir = DIST_PRECOMPRESSED_DIR) {
  await mkdir(outDir, { recursive: true });

  // Read previous index so we can clean up stale hashed bundles replaced on rebuild
  // without touching copies seeded externally (e.g. from a Docker cache stage).
  const indexPath = path.join(outDir, 'index.json');
  let previousIndex = {};
  try {
    const parsed = JSON.parse(await readFile(indexPath, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) previousIndex = parsed;
  } catch { /* fresh */ }

  const targets = [];

  // 1. Compressible dist/ files (dist/assets/** + dist/index.html).
  const distCandidates = [
    path.join(DIST_DIR, 'index.html'),
    ...(await walkFiles(DIST_ASSETS_DIR)),
  ];
  for (const filePath of distCandidates) {
    let st;
    try { st = await stat(filePath); } catch { continue; }
    const ext = path.extname(filePath).toLowerCase();
    if (!COMPRESSIBLE_EXTS.has(ext) || st.size < COMPRESS_MIN_BYTES || st.size > COMPRESS_MAX_BYTES) continue;
    const urlPath = '/' + toPosix(path.relative(PROJECT_ROOT, filePath));
    targets.push({ filePath, urlPath, size: st.size });
  }

  // 2. Compressible static assets under public/assets/ (.gltf, .bin, .svg, .json, .wasm).
  const staticAssetFiles = await walkFiles(path.join(PUBLIC_DIR, 'assets'), (full) => {
    const ext = path.extname(full).toLowerCase();
    if (!COMPRESSIBLE_EXTS.has(ext)) return false;
    const rel = toPosix(path.relative(PUBLIC_DIR, full));
    if (ext === '.json' && isAuthoringJson(rel)) return false;
    return true;
  });
  for (const filePath of staticAssetFiles) {
    let st;
    try { st = await stat(filePath); } catch { continue; }
    if (st.size < COMPRESS_MIN_BYTES || st.size > COMPRESS_MAX_BYTES) continue;
    const urlPath = '/' + toPosix(path.relative(PUBLIC_DIR, filePath));
    targets.push({ filePath, urlPath, size: st.size });
  }

  // Largest first so worker slots finish together.
  targets.sort((a, b) => b.size - a.size);

  const envJobs = Number(process.env.VB_BUILD_JOBS);
  const jobs = Number.isInteger(envJobs) && envJobs > 0
    ? envJobs
    : Math.max(1, Math.min(6, Math.floor(os.availableParallelism() / 2) || 1));

  const indexEntries = {};
  const brSizeByUrl = new Map();
  const gzSizeByUrl = new Map();
  const liveHashes = new Set();
  const inflightBr = new Map();
  const inflightGz = new Map();

  const stats = {
    files: targets.length,
    writtenBr: 0,
    writtenGz: 0,
    skippedBr: 0,
    skippedGz: 0,
    rawBytes: 0,
    brBytes: 0,
    gzBytes: 0,
    jobs,
  };

  let cursor = 0;
  await Promise.all(Array.from({ length: jobs }, async () => {
    while (cursor < targets.length) {
      const target = targets[cursor++];
      const raw = await readFile(target.filePath);
      const hash = sha256Hex(raw);
      liveHashes.add(hash);

      const brOut = path.join(outDir, `${hash}.br`);
      const gzOut = path.join(outDir, `${hash}.gz`);

      let brSize = (await stat(brOut).catch(() => null))?.size;
      if (brSize === undefined) {
        let pending = inflightBr.get(brOut);
        if (!pending) {
          pending = (async () => {
            const body = await brotliAsync(raw, {
              params: {
                [zlibConstants.BROTLI_PARAM_QUALITY]: zlibConstants.BROTLI_MAX_QUALITY,
                [zlibConstants.BROTLI_PARAM_SIZE_HINT]: raw.length,
              },
            });
            await writeAtomic(brOut, body);
            stats.writtenBr++;
            return body.length;
          })();
          inflightBr.set(brOut, pending);
        }
        brSize = await pending;
      } else {
        stats.skippedBr++;
      }

      let gzSize = (await stat(gzOut).catch(() => null))?.size;
      if (gzSize === undefined) {
        let pending = inflightGz.get(gzOut);
        if (!pending) {
          pending = (async () => {
            const body = await gzipAsync(raw, { level: 9 });
            await writeAtomic(gzOut, body);
            stats.writtenGz++;
            return body.length;
          })();
          inflightGz.set(gzOut, pending);
        }
        gzSize = await pending;
      } else {
        stats.skippedGz++;
      }

      stats.rawBytes += raw.length;
      stats.brBytes += brSize;
      stats.gzBytes += gzSize;
      brSizeByUrl.set(target.urlPath, brSize);
      gzSizeByUrl.set(target.urlPath, gzSize);

      indexEntries[target.urlPath] = {
        sha256: hash,
        size: raw.length,
        br: true,
        gz: true,
      };
    }
  }));

  // Deterministic sorted index.json.
  const sortedIndex = Object.fromEntries(
    Object.entries(indexEntries).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
  );
  await writeAtomic(indexPath, JSON.stringify(sortedIndex, null, 2) + '\n');

  // Remove orphaned copies belonging exclusively to replaced dist/ entries from previous builds.
  for (const [prevUrl, prevEntry] of Object.entries(previousIndex)) {
    if (!prevUrl.startsWith('/dist/')) continue;
    const prevHash = prevEntry?.sha256;
    if (!prevHash || liveHashes.has(prevHash)) continue;
    await unlink(path.join(outDir, `${prevHash}.br`)).catch(() => {});
    await unlink(path.join(outDir, `${prevHash}.gz`)).catch(() => {});
  }

  return { stats, brSizeByUrl, gzSizeByUrl, indexPath };
}

export async function buildClient({
  precompress = true,
  quiet = false,
  precompressDir = DIST_PRECOMPRESSED_DIR,
  extraAppPlugins = [],
} = {}) {
  const startedAt = performance.now();

  // Clean dist/assets/, dist/index.html, dist/asset-manifest.json while preserving dist/precompressed/.
  await rm(DIST_ASSETS_DIR, { recursive: true, force: true });
  await rm(path.join(DIST_DIR, 'index.html'), { force: true });
  await rm(path.join(DIST_DIR, 'asset-manifest.json'), { force: true });
  await mkdir(DIST_ASSETS_DIR, { recursive: true });

  const rawHtml = await readFile(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
  const cssSpec = await loadCssBundleSpec(rawHtml);

  // Step 1: Asset manifest
  const tManifest = performance.now();
  const assetManifest = await buildAssetManifest();
  const manifestMs = performance.now() - tManifest;

  // Steps 2, 3a, 3b can run concurrently (CSS needs assetManifest; vendor & workers are independent).
  const tBundle = performance.now();
  const [cssBundles, vendors, workers] = await Promise.all([
    buildCssBundles(cssSpec, assetManifest.assets),
    buildVendorChunks(),
    buildWorkers(),
  ]);

  // Step 3c: App JS bundle (depends on vendor hrefs).
  const appBundle = await buildAppBundle(vendors.bySourcePath, { extraAppPlugins, quiet });
  const bundleMs = performance.now() - tBundle;

  // Step 4: Emit dist/index.html
  const indexHtml = await buildIndexHtml(rawHtml, {
    assetManifest,
    cssBundles,
    workers,
    appBundle,
  });

  // Step 5: Precompress (optional via --no-precompress)
  let precompressResult = null;
  let precompressMs = 0;
  if (precompress) {
    const tPre = performance.now();
    precompressResult = await precompressOutputs(precompressDir);
    precompressMs = performance.now() - tPre;
  } else {
    // Strip stale /dist/* entries from any pre-existing index.json so --no-precompress
    // builds never serve outdated precompressed dist/index.html or dist/assets/* bytes.
    const indexPath = path.join(precompressDir, 'index.json');
    if (existsSync(indexPath)) {
      try {
        const parsed = JSON.parse(await readFile(indexPath, 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const pruned = Object.fromEntries(
            Object.entries(parsed).filter(([k]) => !k.startsWith('/dist/')),
          );
          await writeAtomic(indexPath, JSON.stringify(pruned, null, 2) + '\n');
        }
      } catch { /* ignore */ }
    }
  }

  const totalMs = performance.now() - startedAt;

  if (!quiet) {
    const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;
    const brSuffix = (urlPath) => {
      const br = precompressResult?.brSizeByUrl.get(urlPath);
      return br !== undefined ? ` (${kb(br)} br)` : '';
    };
    console.log(`[build-client] built dist/ in ${totalMs.toFixed(0)} ms ` +
      `(manifest ${manifestMs.toFixed(0)} ms, bundle ${bundleMs.toFixed(0)} ms` +
      `${precompress ? `, precompress ${precompressMs.toFixed(0)} ms` : ', precompress skipped'})`);
    if (cssBundles.usedFallback) {
      console.log('  note: public/styles/css-bundles.json not found; used fallback split derived from public/index.html');
    }
    if (cssBundles.unresolvedUrls.length) {
      console.warn(`  warn: ${cssBundles.unresolvedUrls.length} unresolved CSS url() target(s):`);
      for (const u of cssBundles.unresolvedUrls) console.warn(`        ${u}`);
    }
    console.log(`  html: ${indexHtml.filePath.replace(PROJECT_ROOT + path.sep, '')} ${kb(indexHtml.bytes)}${brSuffix('/dist/index.html')}`);
    console.log(`  manifest: ${assetManifest.manifestHref} (${Object.keys(assetManifest.assets).length} assets, ${kb(assetManifest.manifestBytes)}${brSuffix(assetManifest.manifestHref)})`);
    console.log(`  css: menu=${cssBundles.menu.href} ${kb(cssBundles.menu.bytes)}${brSuffix(cssBundles.menu.href)}`);
    for (const chunk of Object.values(cssBundles.chunks)) {
      console.log(`       ${chunk.name}=${chunk.href} ${kb(chunk.bytes)}${brSuffix(chunk.href)}`);
    }
    for (const v of vendors.list) {
      console.log(`  vendor: ${v.href} ${kb(v.bytes)}${brSuffix(v.href)}`);
    }
    for (const w of workers.list) {
      console.log(`  worker: ${w.href} ${kb(w.bytes)}${brSuffix(w.href)}`);
    }
    console.log(`  boot: ${appBundle.bootHref} (modulepreload: ${appBundle.preloadHrefs.length} link${appBundle.preloadHrefs.length === 1 ? '' : 's'}, ${appBundle.chunks.length} total app chunks)`);
    for (const c of [...appBundle.chunks].sort((a, b) => b.bytes - a.bytes).slice(0, 10)) {
      console.log(`        ${c.href} ${kb(c.bytes)}${brSuffix(c.href)}`);
    }
    if (precompressResult) {
      const s = precompressResult.stats;
      console.log(`  precompress: ${s.writtenBr} new br (${s.skippedBr} cached), ${s.writtenGz} new gz (${s.skippedGz} cached) of ${s.files} files ` +
        `[${(s.rawBytes / 1e6).toFixed(2)} MB -> ${(s.brBytes / 1e6).toFixed(2)} MB br / ${(s.gzBytes / 1e6).toFixed(2)} MB gz]`);
    }
  }

  return {
    totalMs,
    manifestMs,
    bundleMs,
    precompressMs,
    assetManifest,
    cssBundles,
    vendors,
    workers,
    appBundle,
    indexHtml,
    precompressResult,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = new Set(process.argv.slice(2));
  const precompress = !args.has('--no-precompress');
  const quiet = args.has('--quiet');
  try {
    await buildClient({ precompress, quiet });
  } catch (err) {
    console.error('[build-client] failed:', err);
    process.exit(1);
  }
}
