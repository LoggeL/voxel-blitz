#!/usr/bin/env node
// Build pipeline verification test:
// Validates dist/ outputs, asset manifest integrity, CSS URL rewriting,
// immutable vendor separation, standalone worker bundles, dist/index.html
// contract, incremental precompression (.br + .gz round-trip), and hash
// stability across a simulated 1-line edit to public/js/main.js.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import {
  buildClient,
  DIST_DIR,
  DIST_PRECOMPRESSED_DIR,
  PROJECT_ROOT,
  PUBLIC_DIR,
} from './build-client.mjs';

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

const run1 = await buildClient({ precompress: true, quiet: true });

// 1. Asset manifest integrity
assert.ok(existsSync(run1.assetManifest.manifestFilePath), 'asset-manifest.<hash>.js exists');
const manifestJson = JSON.parse(await readFile(path.join(DIST_DIR, 'asset-manifest.json'), 'utf8'));
const manifestJs = await readFile(run1.assetManifest.manifestFilePath, 'utf8');
assert.ok(manifestJs.startsWith('window.__VB_ASSET_MANIFEST__='), 'manifest JS assigns global');
assert.ok(manifestJs.endsWith(';'), 'manifest JS ends with semicolon');
const parsedFromJs = JSON.parse(manifestJs.slice('window.__VB_ASSET_MANIFEST__='.length, -1));
assert.deepEqual(parsedFromJs, manifestJson.assets, 'manifest JS matches dist/asset-manifest.json');
assert.ok(manifestJson.count >= 500, `expected >= 500 assets, got ${manifestJson.count}`);

// Spot-check SHA-256 prefixes against actual source bytes.
for (const urlPath of [
  '/assets/ui/armory/fonts/anton-latin.woff2',
  '/assets/ui/armory/menu-hero.webp',
  '/assets/brand/favicon-32.png',
  '/assets/blender/hands.gltf',
]) {
  const actual = sha256Hex(await readFile(path.join(PUBLIC_DIR, urlPath.slice(1)))).slice(0, 10);
  assert.equal(manifestJson.assets[urlPath], actual, `${urlPath} hash matches raw bytes`);
}

// 2. CSS bundles & URL rewriting
assert.ok(existsSync(run1.cssBundles.menu.filePath), 'menu.<hash>.css exists');
for (const name of ['lobby', 'armory', 'match']) {
  assert.ok(run1.cssBundles.chunks[name], `CSS chunk "${name}" emitted`);
  assert.ok(existsSync(run1.cssBundles.chunks[name].filePath), `${name}.<hash>.css exists`);
}
for (const cssInfo of [run1.cssBundles.menu, ...Object.values(run1.cssBundles.chunks)]) {
  const css = await readFile(cssInfo.filePath, 'utf8');
  assert.ok(!/url\(\s*['"]?\.\.?\//.test(css), `${cssInfo.name} CSS has no relative url()`);
  for (const match of css.matchAll(/url\(\s*(['"]?)(\/assets\/[^)'"]+)\1\s*\)/g)) {
    const target = match[2];
    const [pathname, query = ''] = target.split('?');
    const hMatch = query.match(/(?:^|&)h=([0-9a-f]{10})(?:&|$)/);
    assert.ok(hMatch, `${cssInfo.name} CSS rewrote ${pathname} with ?h=<10-hex> (got ${target})`);
    assert.equal(hMatch[1], manifestJson.assets[pathname], `${cssInfo.name} CSS hash matches manifest for ${pathname}`);
  }
}

// 3. Immutable vendor separation
assert.equal(run1.vendors.list.length, 4, '4 vendor chunks emitted');
const threeHref = run1.vendors.three.href;
for (const addon of [run1.vendors.gltf, run1.vendors.geomUtils]) {
  const code = await readFile(addon.filePath, 'utf8');
  assert.ok(code.includes(threeHref), `${addon.name} imports ${threeHref}`);
}
for (const [outKey, info] of Object.entries(run1.appBundle.metafile.outputs)) {
  const inputs = Object.keys(info.inputs || {});
  assert.ok(!inputs.some((p) => p.endsWith('three.core.js') || p.endsWith('three.module.js')),
    `${outKey} must not inline Three.js`);
  assert.ok(!inputs.some((p) => p.endsWith('GLTFLoader.js') || p.endsWith('qrcode-generator-2.0.4.mjs')),
    `${outKey} must not inline GLTFLoader or qrcode-generator`);
}

// 4. Standalone worker bundles
for (const w of run1.workers.list) {
  assert.ok(existsSync(w.filePath), `${w.name} exists`);
  const code = await readFile(w.filePath, 'utf8');
  assert.ok(!/\bfrom\s*['"]\.\.?\//.test(code), `${w.name} has no relative external imports`);
}
assert.ok(run1.workers.map.frontierMeta?.startsWith('/dist/assets/frontier-meta-worker.'), 'frontierMeta worker registered');
assert.ok(run1.workers.map.voxelLight?.startsWith('/dist/assets/voxel-light-worker.'), 'voxelLight worker registered');

// 5. dist/index.html contract
const html = await readFile(run1.indexHtml.filePath, 'utf8');
assert.ok(html.includes('<!--__VB_BUILD_META__-->'), 'dist/index.html contains build meta placeholder');
const stylesheets = [...html.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi)];
assert.equal(stylesheets.length, 1, 'exactly 1 stylesheet link in dist/index.html');
assert.ok(stylesheets[0][0].includes(run1.cssBundles.menu.href), 'stylesheet link points to menu.<hash>.css');
assert.ok(html.includes('as="font" type="font/woff2" crossorigin'), 'font preload present');
assert.ok(html.includes('as="image" fetchpriority="high"'), 'hero image preload present');
assert.ok(!html.includes('./js/boot.js'), 'raw ./js/boot.js stripped');
assert.ok(!html.includes('./style.css'), 'raw ./style.css stripped');
for (const iconMatch of html.matchAll(/<link\b[^>]*rel=["'](?:icon|apple-touch-icon)["'][^>]*>/gi)) {
  assert.match(iconMatch[0], /\?h=[0-9a-f]{10}/, `icon link stamped with ?h=: ${iconMatch[0]}`);
}
const preloads = [...html.matchAll(/<link\b[^>]*rel=["']modulepreload["'][^>]*href=["']([^"']+)["']/gi)].map((m) => m[1]);
assert.ok(preloads.length >= 1 && preloads.length <= 10, `modulepreload count should be small (got ${preloads.length})`);
assert.equal(preloads[0], run1.appBundle.bootHref, 'first modulepreload is boot.<hash>.js');
assert.ok(!preloads.some((h) => h.includes('vendor-three')), 'vendor-three must not be modulepreloaded');
assert.ok(html.includes('window.__VB_CSS_CHUNKS__='), 'inline script sets __VB_CSS_CHUNKS__');
assert.ok(html.includes('window.__VB_WORKERS__='), 'inline script sets __VB_WORKERS__');
assert.ok(html.includes("fetch('/api/bootstrap'"), 'inline script starts /api/bootstrap fetch');
const manifestScriptIdx = html.indexOf(`<script src="${run1.assetManifest.manifestHref}" defer></script>`);
const bootScriptIdx = html.indexOf(`<script type="module" src="${run1.appBundle.bootHref}"></script>`);
assert.ok(manifestScriptIdx > 0 && bootScriptIdx > manifestScriptIdx, 'asset-manifest defer script precedes boot module script');

// 6. Precompressed outputs & incremental cache hit
const preIndex = JSON.parse(await readFile(path.join(DIST_PRECOMPRESSED_DIR, 'index.json'), 'utf8'));
for (const urlPath of [
  '/dist/index.html',
  run1.cssBundles.menu.href,
  run1.vendors.three.href,
  run1.assetManifest.manifestHref,
  '/assets/blender/hands.gltf',
]) {
  const entry = preIndex[urlPath];
  assert.ok(entry, `precompressed index includes ${urlPath}`);
  assert.equal(entry.br, true, `${urlPath} has .br`);
  assert.equal(entry.gz, true, `${urlPath} has .gz`);
  const sourcePath = urlPath.startsWith('/dist/')
    ? path.join(PROJECT_ROOT, urlPath.slice(1))
    : path.join(PUBLIC_DIR, urlPath.slice(1));
  const raw = await readFile(sourcePath);
  assert.equal(entry.size, raw.length, `${urlPath} size matches`);
  assert.equal(entry.sha256, sha256Hex(raw), `${urlPath} sha256 matches`);
  const brBuf = await readFile(path.join(DIST_PRECOMPRESSED_DIR, `${entry.sha256}.br`));
  const gzBuf = await readFile(path.join(DIST_PRECOMPRESSED_DIR, `${entry.sha256}.gz`));
  assert.deepEqual(brotliDecompressSync(brBuf), raw, `${urlPath} .br round-trips`);
  assert.deepEqual(gunzipSync(gzBuf), raw, `${urlPath} .gz round-trips`);
  assert.ok(brBuf.length < raw.length, `${urlPath} .br shrinks file`);
  assert.ok(gzBuf.length < raw.length, `${urlPath} .gz shrinks file`);
}

// 7. Incremental rebuild skips all unchanged precompressed files
const run2 = await buildClient({ precompress: true, quiet: true });
assert.equal(run2.precompressResult.stats.writtenBr, 0, 'incremental rebuild writes 0 new .br files');
assert.equal(run2.precompressResult.stats.writtenGz, 0, 'incremental rebuild writes 0 new .gz files');
assert.equal(run2.appBundle.bootHref, run1.appBundle.bootHref, 'deterministic boot hash across identical builds');
assert.equal(run2.vendors.three.href, run1.vendors.three.href, 'deterministic vendor-three hash');
assert.equal(run2.assetManifest.manifestHref, run1.assetManifest.manifestHref, 'deterministic asset-manifest hash');
assert.equal(run2.cssBundles.menu.href, run1.cssBundles.menu.href, 'deterministic menu CSS hash');

// 8. Hash stability under a simulated 1-line edit to public/js/main.js (non-mutating overlay)
const mainAbsPath = path.join(PUBLIC_DIR, 'js', 'main.js');
const mutateMainPlugin = {
  name: 'test-mutate-main-js',
  setup(build) {
    build.onLoad({ filter: /main\.js$/ }, async (args) => {
      if (path.resolve(args.path) !== mainAbsPath) return null;
      const src = await readFile(args.path, 'utf8');
      return { contents: `${src}\nwindow.__vbHashStabilityProbe = "v2";\n`, loader: 'js' };
    });
  },
};
const mutated = await buildClient({ precompress: false, quiet: true, extraAppPlugins: [mutateMainPlugin] });
assert.equal(mutated.vendors.three.href, run1.vendors.three.href, 'vendor-three hash unchanged after main.js edit');
assert.equal(mutated.vendors.gltf.href, run1.vendors.gltf.href, 'vendor-gltf hash unchanged after main.js edit');
assert.equal(mutated.vendors.geomUtils.href, run1.vendors.geomUtils.href, 'vendor-geom-utils hash unchanged after main.js edit');
assert.equal(mutated.vendors.qrcode.href, run1.vendors.qrcode.href, 'vendor-qrcode hash unchanged after main.js edit');
assert.equal(mutated.assetManifest.manifestHref, run1.assetManifest.manifestHref, 'asset-manifest hash unchanged after main.js edit');
assert.equal(mutated.cssBundles.menu.href, run1.cssBundles.menu.href, 'menu.css hash unchanged after main.js edit');
for (const name of ['lobby', 'armory', 'match']) {
  assert.equal(mutated.cssBundles.chunks[name].href, run1.cssBundles.chunks[name].href, `${name}.css hash unchanged after main.js edit`);
}
assert.deepEqual(mutated.workers.map, run1.workers.map, 'worker hashes unchanged after main.js edit');

const origHrefs = new Set(run1.appBundle.chunks.map((c) => c.href));
const mutatedHrefs = new Set(mutated.appBundle.chunks.map((c) => c.href));
const unchangedChunks = [...origHrefs].filter((h) => mutatedHrefs.has(h));
const changedChunks = [...mutatedHrefs].filter((h) => !origHrefs.has(h));
assert.ok(changedChunks.length >= 1, 'at least one app chunk changed after main.js edit');
assert.ok(unchangedChunks.length >= 1, `unchanged lazy app chunks kept identical hashes (${unchangedChunks.length} unchanged, ${changedChunks.length} changed)`);

// Restore clean unmutated dist/ build at the end of the test.
await buildClient({ precompress: true, quiet: true });

console.log(`build-client-test passed: ${manifestJson.count} assets, ${preloads.length} boot preloads, ` +
  `${run1.appBundle.chunks.length} app chunks (${unchangedChunks.length} unchanged / ${changedChunks.length} changed on main.js edit), ` +
  `incremental rebuild ${run2.totalMs.toFixed(0)} ms (0 new br/gz written)`);
