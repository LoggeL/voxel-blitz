// Static delivery contract: compressed modules and geometry, content-hash ETag
// revalidation (stable across mtime bumps), ?h=<10-hex> immutability, immutable
// vendor and dist/assets bundles, dist/index.html build-meta injection, HEAD
// parity, prepared Brotli/gzip copies, traversal guard, and GET /api/bootstrap.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { gunzipSync, brotliDecompressSync } from 'node:zlib';
import zlib from 'node:zlib';
import { syncBuiltinESMExports } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildInfo } from '../server/version.js';
import { startServer, stopServer, waitForHttp } from './lib/server-process.mjs';

// A throwaway copy directory: a local precompressed/ must not change what is tested.
const copies = mkdtempSync(path.join(os.tmpdir(), 'vb-br-'));
const originalPrecompressedEnv = process.env.VB_PRECOMPRESSED_DIR;
const originalNoDistEnv = process.env.VB_NO_DIST;
process.env.VB_PRECOMPRESSED_DIR = copies;
process.env.VB_NO_DIST = '1';

// Count real zlib work while retaining its native callback/compression behavior.
const originalBrotli = zlib.brotliCompress;
let brotliJobs = 0;
zlib.brotliCompress = (...args) => { brotliJobs++; return originalBrotli(...args); };
syncBuiltinESMExports();
const { staticHandler } = await import('../server/static.js');
const { precompress } = await import('../server/precompressed.js');
zlib.brotliCompress = originalBrotli;
syncBuiltinESMExports();

const server = http.createServer(async (req, res) => {
  if (await staticHandler(req, res)) return;
  res.writeHead(404); res.end('nope');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
// Raw requests: fetch() would transparently decode gzip/br bodies.
const get = (path, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
    const chunks = [];
    res.on('data', (chunk) => chunks.push(chunk));
    res.on('end', () => resolve({
      status: res.statusCode,
      headers: { get: (name) => res.headers[name.toLowerCase()] ?? null },
      arrayBuffer: async () => Buffer.concat(chunks),
    }));
  });
  req.on('error', reject);
  req.end();
});

try {
  for (const [name, mime, magic] of [
    ['frontier.jpg', 'image/jpeg', Buffer.from([0xff, 0xd8, 0xff])],
    ['frontier-overview.png', 'image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  ]) {
    const original = readFileSync(new URL(`../public/assets/maps/${name}`, import.meta.url));
    assert.deepEqual(original.subarray(0, magic.length), magic, `${name} is a raster map capture`);
    const response = await get(`/assets/maps/${name}`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), mime);
    assert.deepEqual(await response.arrayBuffer(), original, `${name} serves the saved capture bytes`);
  }
  assert.equal((await get('/assets/maps/frontier-overview.svg')).status, 404, 'removed placeholder is not served');
  for (const name of ['LICENSES.md', 'conquest/CREDITS.txt', 'titan/CREDITS.txt']) {
    const response = await get(`/assets/audio/${name}`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.deepEqual(await response.arrayBuffer(), readFileSync(new URL(`../public/assets/audio/${name}`, import.meta.url)));
  }
  for (const name of ['music/menu-foundry-assault.prompt.txt', 'weapons/infantry/README.md']) {
    assert.equal((await get(`/assets/audio/${name}`)).status, 404, 'audio production notes stay private');
  }
  // Conquest v2: the static capture pages and the lazily loaded match-runtime modules
  // (main.js reaches them through boot/match-runtime.js, so they sit outside the preload list).
  for (const page of ['vehicle-capture.html', 'conquest-hud-capture.html']) {
    const response = await get(`/${page}`);
    assert.equal(response.status, 200, `${page} is served`);
    assert.match(String(response.headers.get('content-type')), /^text\/html/, `${page} is HTML`);
  }
  for (const module of ['js/fx/particle-field.js', 'js/fx/presets.js', 'js/vehicles/vehicle-fx.js', 'js/engine/camera-shake.js',
    'js/session/vehicle-camera.js', 'js/engine/conquest-ambience.js', 'js/engine/voxel-light-worker.js', 'js/audio/objective-cues.js',
    'js/vehicles/voxel-model/mesher.js', 'js/capture/vehicle-capture.js', 'js/capture/conquest-hud-capture.js',
    'js/audio/conquest-bank.js', 'js/audio/conquest-soundscape.js']) {
    const response = await get(`/${module}`);
    assert.equal(response.status, 200, `${module} is served`);
    assert.equal(response.headers.get('content-type'), 'text/javascript; charset=utf-8', `${module} is a module`);
  }
  {
    const runtime = readFileSync(new URL('../public/js/boot/match-runtime.js', import.meta.url), 'utf8');
    for (const name of ['VehicleFx', 'ParticleField', 'particleCapacityForTier', 'CameraShake', 'ConquestAmbience',
      'createObjectiveCues', 'ConquestSoundscape', 'CONQUEST_SAMPLE_MANIFEST', 'VEHICLE_WARMUP_MATERIALS', 'WORLD_WARMUP_MATERIALS']) {
      assert.match(runtime, new RegExp(`\\b${name}\\b`), `match runtime exports ${name}`);
    }
  }
  const beforeBurst = brotliJobs;
  const concurrent = await Promise.all(Array.from({ length: 12 }, () => get('/js/vendor/three.core.js', { 'accept-encoding': 'br' })));
  assert.equal(brotliJobs - beforeBurst, 1, 'simultaneous cold requests share one Brotli compression job');
  const originalCore = readFileSync(new URL('../public/js/vendor/three.core.js', import.meta.url));
  for (const response of concurrent) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-encoding'), 'br');
    assert.deepEqual(brotliDecompressSync(Buffer.from(await response.arrayBuffer())), originalCore);
  }
  await get('/js/vendor/three.core.js', { 'accept-encoding': 'br' });
  assert.equal(brotliJobs - beforeBurst, 1, 'completed compression remains cached after the burst');
  // Module bodies arrive gzip- or brotli-encoded and decode to the exact file.
  const original = readFileSync(new URL('../public/js/main.js', import.meta.url));
  for (const [encoding, decode] of [['gzip', gunzipSync], ['br', brotliDecompressSync]]) {
    const res = await get('/js/main.js', { 'accept-encoding': encoding });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-encoding'), encoding);
    assert.equal(res.headers.get('vary'), 'Accept-Encoding');
    assert.equal(res.headers.get('cache-control'), 'no-cache');
    assert.ok(res.headers.get('etag')?.startsWith('W/"'), 'weak validator present');
    assert.equal(res.headers.get('content-type'), 'text/javascript; charset=utf-8');
    const body = Buffer.from(await res.arrayBuffer());
    assert.ok(body.length < original.length / 2, `${encoding} shrinks the module (${body.length} < ${original.length / 2})`);
    assert.deepEqual(decode(body), original, `${encoding} round-trips`);
  }
  // Geometry compresses too; images and audio are passed through untouched.
  const bin = await get('/assets/blender/hands.gltf', { 'accept-encoding': 'gzip' });
  assert.equal(bin.headers.get('content-encoding'), 'gzip');
  const image = await get('/assets/ui/armory/menu-hero.webp', { 'accept-encoding': 'gzip, br' });
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('content-encoding'), null, 'webp is not re-encoded');
  assert.equal(image.headers.get('content-length'), String(readFileSync(new URL('../public/assets/ui/armory/menu-hero.webp', import.meta.url)).length));

  // The original announcer WAVs must reach the browser's decoder unchanged.
  for (const cue of ['doublekill', 'triplekill', 'multikill', 'ultrakill', 'monsterkill', 'rampage', 'godlike']) {
    const path = `/assets/audio/announcer/quake/${cue}.wav`;
    const audio = await get(path, { 'accept-encoding': 'gzip, br' });
    assert.equal(audio.status, 200, `${cue} is served`);
    assert.equal(audio.headers.get('content-type'), 'audio/wav');
    assert.equal(audio.headers.get('content-encoding'), null);
    assert.deepEqual(Buffer.from(await audio.arrayBuffer()), readFileSync(new URL(`../public${path}`, import.meta.url)));
  }

  // The lazily loaded Conquest Opus banks pass through untouched as audio/ogg.
  for (const path of ['/assets/audio/conquest/vehicles/tank-engine-idle.ogg', '/assets/audio/conquest/atmosphere/battle-bed-low.ogg']) {
    const audio = await get(path, { 'accept-encoding': 'gzip, br' });
    assert.equal(audio.status, 200, `${path} is served`);
    assert.equal(audio.headers.get('content-type'), 'audio/ogg');
    assert.equal(audio.headers.get('content-encoding'), null);
    assert.deepEqual(Buffer.from(await audio.arrayBuffer()), readFileSync(new URL(`../public${path}`, import.meta.url)));
  }

  // Clients without compression support get the identity body with its length.
  const plain = await get('/js/main.js', { 'accept-encoding': 'identity' });
  assert.equal(plain.headers.get('content-encoding'), null);
  assert.equal(plain.headers.get('content-length'), String(original.length));
  assert.deepEqual(Buffer.from(await plain.arrayBuffer()), original);

  for (const [accepted, expected] of [
    ['br;q=0, gzip;q=1', 'gzip'],
    ['br;q=0.2, gzip;q=0.8', 'gzip'],
    ['gzip;q=0.2, br;q=0.8', 'br'],
    ['br;q=0, gzip;q=0', null],
    ['identity;q=1, gzip;q=0.5', null],
    ['*;q=1, br;q=0', 'gzip'],
    ['BR;Q=0, GZIP;Q=1', 'gzip'],
  ]) {
    const negotiated = await get('/js/main.js', { 'accept-encoding': accepted });
    assert.equal(negotiated.status, 200, `an acceptable representation exists for ${accepted}`);
    assert.equal(negotiated.headers.get('content-encoding'), expected, `honors encoding quality: ${accepted}`);
    const encoded = Buffer.from(await negotiated.arrayBuffer());
    const decoded = expected === 'br' ? brotliDecompressSync(encoded) : expected === 'gzip' ? gunzipSync(encoded) : encoded;
    assert.deepEqual(decoded, original);
  }
  for (const file of ['/js/main.js', '/assets/ui/armory/menu-hero.webp']) {
    const refused = await get(file, { 'accept-encoding': '*;q=0, identity;q=0' });
    assert.equal(refused.status, 406, 'refusing all available encodings never receives an unacceptable body');
    assert.equal((await refused.arrayBuffer()).byteLength, 0);
  }

  // A matching validator costs one 304 and no body, with or without compression.
  const etag = plain.headers.get('etag');
  for (const encoding of ['identity', 'gzip']) {
    const revalidated = await get('/js/main.js', { 'if-none-match': etag, 'accept-encoding': encoding });
    assert.equal(revalidated.status, 304, `304 on a fresh validator (${encoding})`);
    assert.equal(revalidated.headers.get('etag'), etag);
    assert.equal((await revalidated.arrayBuffer()).byteLength, 0);
  }
  const stale = await get('/js/main.js', { 'if-none-match': 'W/"deadbeef"' });
  assert.equal(stale.status, 200, 'a stale validator gets the new body');

  // Shared simulation modules are served from the repo root with the same contract.
  const shared = await get('/shared/modes.js', { 'accept-encoding': 'gzip' });
  assert.equal(shared.status, 200);
  assert.equal(shared.headers.get('content-encoding'), 'gzip');
  assert.equal(shared.headers.get('cache-control'), 'no-cache');

  // A prepared copy replaces request-time Brotli for exactly the bytes it was made from.
  {
    const file = new URL('../shared/worlddata.js', import.meta.url);
    const source = readFileSync(file);
    assert.equal((await precompress([fileURLToPath(file)])).written, 1);
    assert.equal((await precompress([fileURLToPath(file)])).written, 0, 'a second run keeps the copy');
    const [name] = readdirSync(copies);
    const copy = readFileSync(path.join(copies, name));
    assert.ok(copy.length < zlib.brotliCompressSync(source, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }).length,
      'the copy is smaller than the request-time encoding');
    const jobs = brotliJobs;
    const prepared = await get('/shared/worlddata.js', { 'accept-encoding': 'br' });
    assert.equal(prepared.status, 200);
    assert.equal(prepared.headers.get('content-encoding'), 'br');
    assert.equal(prepared.headers.get('content-length'), String(copy.length));
    assert.deepEqual(Buffer.from(await prepared.arrayBuffer()), copy, 'the prepared copy is served');
    assert.deepEqual(brotliDecompressSync(copy), source);
    assert.equal(brotliJobs, jobs, 'nothing is compressed at request time');
    const identity = await get('/shared/worlddata.js', { 'accept-encoding': 'identity' });
    assert.equal(prepared.headers.get('etag'), identity.headers.get('etag'), 'the validator still describes the source');
  }

  // Vendored bundles stay immutable; HEAD mirrors GET headers without a body.
  const vendor = await get('/js/vendor/three.module.js', { 'accept-encoding': 'gzip' }, 'HEAD');
  assert.equal(vendor.status, 200);
  assert.equal(vendor.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal(vendor.headers.get('content-encoding'), 'gzip');
  assert.equal((await vendor.arrayBuffer()).byteLength, 0);

  // The raw page itself and its generated preload block are served fresh under VB_NO_DIST=1.
  const index = await get('/', { 'accept-encoding': 'br' });
  assert.equal(index.status, 200);
  assert.equal(index.headers.get('content-encoding'), 'br');
  assert.equal(index.headers.get('cache-control'), 'no-cache');
  const html = brotliDecompressSync(Buffer.from(await index.arrayBuffer())).toString();
  assert.match(html, /<link rel="modulepreload" href="\.\/js\/boot\.js">/);
  assert.match(html, /<meta name="vb-module-count" content="\d+">/);

  // Content-hash ?h=<10-hex> grants 1-year immutability only when the hash matches the file bytes.
  for (const [urlPath, relPath] of [
    ['/assets/ui/armory/menu-hero.webp', '../public/assets/ui/armory/menu-hero.webp'],
    ['/shared/modes.js', '../shared/modes.js'],
  ]) {
    const sha256 = createHash('sha256').update(readFileSync(new URL(relPath, import.meta.url))).digest('hex');
    const expectedEtag = `W/"${sha256.slice(0, 16)}"`;
    const matched = await get(`${urlPath}?h=${sha256.slice(0, 10)}`, { 'accept-encoding': 'gzip' });
    assert.equal(matched.status, 200);
    assert.equal(matched.headers.get('cache-control'), 'public, max-age=31536000, immutable', `${urlPath} matching ?h= is immutable`);
    assert.equal(matched.headers.get('etag'), expectedEtag, `${urlPath} uses content SHA-256 ETag`);
    for (const bad of ['0000000000', 'not-a-hash', sha256.slice(0, 9)]) {
      const mismatched = await get(`${urlPath}?h=${bad}`, { 'accept-encoding': 'identity' });
      assert.equal(mismatched.status, 200);
      assert.equal(mismatched.headers.get('cache-control'), 'no-cache', `${urlPath}?h=${bad} stays no-cache`);
    }
  }

  // Content-hash ETags stay identical across mtime bumps (fresh git checkout / Docker COPY).
  {
    const targetPath = fileURLToPath(new URL('../public/assets/maps/frontier.jpg', import.meta.url));
    const originalTimes = statSync(targetPath);
    try {
      const before = await get('/assets/maps/frontier.jpg');
      const etagBefore = before.headers.get('etag');
      assert.ok(etagBefore?.startsWith('W/"'));
      utimesSync(targetPath, originalTimes.atime, new Date(originalTimes.mtimeMs + 10_000));
      const after = await get('/assets/maps/frontier.jpg');
      assert.equal(after.headers.get('etag'), etagBefore, 'ETag survives file mtime bump unchanged');
      const revalidated = await get('/assets/maps/frontier.jpg', { 'if-none-match': etagBefore });
      assert.equal(revalidated.status, 304, 'bumped mtime still revalidates with 304');
    } finally {
      utimesSync(targetPath, originalTimes.atime, originalTimes.mtime);
    }
  }

  // Prepared gzip copies work alongside Brotli copies.
  {
    const file = new URL('../shared/modes.js', import.meta.url);
    const source = readFileSync(file);
    const gzDone = await precompress([fileURLToPath(file)], { gzip: true, writeIndex: true });
    assert.equal(gzDone.writtenGz, 1);
    const gzHash = createHash('sha256').update(source).digest('hex');
    const gzCopy = readFileSync(path.join(copies, `${gzHash}.gz`));
    const served = await get('/shared/modes.js', { 'accept-encoding': 'gzip' });
    assert.equal(served.status, 200);
    assert.equal(served.headers.get('content-encoding'), 'gzip');
    assert.deepEqual(gunzipSync(Buffer.from(await served.arrayBuffer())), source);
    assert.ok(gzCopy.length > 0);
  }

  // Built dist/ delivery: dist/index.html with live vb-build meta injection and immutable /dist/assets/*.
  const distIndexPath = fileURLToPath(new URL('../dist/index.html', import.meta.url));
  if (existsSync(distIndexPath)) {
    delete process.env.VB_NO_DIST;
    try {
      const distRes = await get('/', { 'accept-encoding': 'br' });
      assert.equal(distRes.status, 200);
      assert.equal(distRes.headers.get('cache-control'), 'no-cache');
      assert.equal(distRes.headers.get('content-encoding'), 'br');
      const distHtml = brotliDecompressSync(Buffer.from(await distRes.arrayBuffer())).toString('utf8');
      assert.ok(!distHtml.includes('<!--__VB_BUILD_META__-->'), 'dist/index.html placeholder is replaced');
      const expectedMeta = JSON.stringify(buildInfo())
        .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      assert.ok(distHtml.includes(`<meta name="vb-build" content="${expectedMeta}">`), 'vb-build meta is injected');
      const dist304 = await get('/', { 'if-none-match': distRes.headers.get('etag'), 'accept-encoding': 'br' });
      assert.equal(dist304.status, 304, 'injected dist/index.html supports 304 revalidation');

      const distAssetMatches = [...distHtml.matchAll(/\/dist\/assets\/[^"']+\.(?:js|css)/g)].map(m => m[0]);
      assert.ok(distAssetMatches.length > 0, 'dist/index.html references hashed /dist/assets/* files');
      for (const assetHref of distAssetMatches.slice(0, 3)) {
        const assetRes = await get(assetHref, { 'accept-encoding': 'br' });
        assert.equal(assetRes.status, 200, `${assetHref} is served`);
        assert.equal(assetRes.headers.get('cache-control'), 'public, max-age=31536000, immutable', `${assetHref} is immutable`);
      }
    } finally {
      process.env.VB_NO_DIST = '1';
    }
  }

  // Traversal, internal precompressed copies, and unknown types fall through to 404.
  for (const target of [
    '/../package.json',
    '/%2e%2e/package.json',
    '/shared/../server/index.js',
    '/dist/../package.json',
    '/dist/precompressed/index.json',
    '/dist/Precompressed/index.json',
    '/dist/precompressed/anything.br',
    '/js/',
    '/README.md',
  ]) {
    const res = await get(target, { 'accept-encoding': 'gzip' });
    assert.equal(res.status, 404, `${target} is refused`);
  }

  // Unified GET /api/bootstrap contract: 1-RTT version + account + career + keybindings,
  // HttpOnly guest cookie, no-store, and zero empty guest files written on anonymous read.
  {
    const bootDataDir = mkdtempSync(path.join(os.tmpdir(), 'vb-boot-api-'));
    const appServer = startServer({
      env: {
        VB_DATA_DIR: bootDataDir,
        VOXEL_ROOM_WARM: '0',
        VOXEL_BATTLEFIELD_WARM: '0',
        VOXEL_STRUCTURE_WARM: '0',
        VOXEL_NAV_WARM: '0',
      },
      failureContext: 'static-server-test /api/bootstrap',
    });
    try {
      const appPort = await appServer.port;
      await waitForHttp(appPort);
      const base = `http://127.0.0.1:${appPort}`;
      const [bootRes, verRes] = await Promise.all([
        fetch(`${base}/api/bootstrap`),
        fetch(`${base}/api/version`),
      ]);
      assert.equal(bootRes.status, 200);
      assert.equal(bootRes.headers.get('cache-control'), 'no-store');
      assert.match(bootRes.headers.get('set-cookie') || '', /vb-career=[0-9a-f]{64}; HttpOnly; SameSite=Strict/);
      const bootBody = await bootRes.json();
      const verBody = await verRes.json();
      assert.deepEqual(bootBody.version, verBody, '/api/bootstrap version matches /api/version');
      assert.deepEqual(bootBody.account, { user: null });
      assert.equal(bootBody.career.xp, 0);
      assert.equal(bootBody.keybindings, null);
      assert.deepEqual(readdirSync(bootDataDir).filter(name => name.endsWith('.json')), [],
        'anonymous GET /api/bootstrap writes no empty guest career files');
      assert.equal((await fetch(`${base}/api/bootstrap`, { method: 'POST' })).status, 405);
    } finally {
      await stopServer(appServer);
      rmSync(bootDataDir, { recursive: true, force: true });
    }
  }

  console.log('static server: shared cold compression, encoding quality/refusal, content-hash ETag/mtime stability, ?h= immutability, dist/ serving, prepared br/gz copies, immutable vendor, HEAD parity, traversal guard, and /api/bootstrap passed');
} finally {
  if (originalPrecompressedEnv === undefined) delete process.env.VB_PRECOMPRESSED_DIR;
  else process.env.VB_PRECOMPRESSED_DIR = originalPrecompressedEnv;
  if (originalNoDistEnv === undefined) delete process.env.VB_NO_DIST;
  else process.env.VB_NO_DIST = originalNoDistEnv;
  server.close();
  rmSync(copies, { recursive: true, force: true });
}
