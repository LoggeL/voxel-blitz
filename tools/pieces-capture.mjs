// Building pieces capture rig (package V0): muted headless captures of the map shots on the real GPU.
//
//   node tools/pieces-capture.mjs --list                                   catalog: sites, cameras, study cameras, V0 matrix
//   node tools/pieces-capture.mjs --out <dir> --label before --sites all    both head-height cameras of every site (V0 matrix)
//   node tools/pieces-capture.mjs --out <dir> --label after --sites village,mine --set all --query pieces=1 --stats
//   node tools/pieces-capture.mjs --out <dir> --label x --shots frontier/village-street,redrock/mine --matrix high@1440x900
//
// Selection
//   --shots map/id,...     explicit cameras (ids may be aliases such as church, roofs, headframe, see --list)
//   --sites a,b|all|frontier|redrock|pilots    site cameras; --set heads (default) | study | all picks which of the site's cameras
// Matrix (default = the V0 matrix, one browser per entry, shots in sequence)
//   --matrix high@1440x900,high@1280x720,low@844x390,low@390x844   quality@WxH entries (phone sizes get touch emulation)
//   or --sizes 1440x900 --quality high for a cross product like the study tool
// Other
//   --pieces 0|1|planes|full   shorthand for --query pieces=... (mesh pieces off / tier default / detail, read by capture page)
//   --query k=v&k2=v2   extra page query, --stats (renderer.info + chunk geometry + piece stats),
//   --eval-file f.js    expression evaluated in the page before the export (its result is printed), --skip-existing, --retries n
// Comparing (no browser needed for --diff)
//   node tools/pieces-capture.mjs --diff a.png b.png [sheet.png]          mean |delta|, share of pixels off by more than 24, identical?
//   ... --out <dir> --label after --compare-dir <beforeDir> [--compare-label before]
//                        every fresh capture is also diffed against its `before` twin; <out>/<label>-vs-<before>-... .png
//                        holds before | after | difference x4, the numbers go to the report. The rig is deterministic: the same
//                        tree gives pixel-identical frames, so "pieces off equals base" is checked as mean 0.000.
// Output: <out>/<label>-<map>-<shot>-<quality>-<WxH>.png, <out>/<label>-report.json (ms, bytes, errors), <out>/<label>-stats.json.
//
// Audio never plays: the browser is headless and muted (tools/lib/cdp-session.mjs). The run exits 1 when any capture failed
// or the page reported an error. Run it through _meta/gpu-run.mjs (slot lock), one job per map and matrix entry for long lists.
import { spawn } from 'node:child_process';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import { launchCdpSession } from './lib/cdp-session.mjs';
import { BLDG_CAPTURE_SITES, BLDG_CAPTURE_MATRIX, BLDG_SHOT_ALIASES, findMapCaptureShot } from '../shared/map-capture-shots.js';

const ROOT = new URL('..', import.meta.url).pathname;
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const flag = (name) => args.includes(`--${name}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// --- PNG decode/encode and frame comparison (8-bit RGB or RGBA, non-interlaced: what canvas.toDataURL writes) ---------------
function decodePng(buffer) {
  if (buffer.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let offset = 8, width = 0, height = 0, depth = 0, colorType = 0;
  const parts = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset), type = buffer.toString('latin1', offset + 4, offset + 8), data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4); depth = data[8]; colorType = data[9];
      if (data[12] !== 0) throw new Error('interlaced PNG is not supported');
    } else if (type === 'IDAT') parts.push(data);
    else if (type === 'IEND') break;
    offset += 12 + length;
  }
  if (depth !== 8 || (colorType !== 2 && colorType !== 6)) throw new Error(`unsupported PNG (depth ${depth}, colour type ${colorType})`);
  const channels = colorType === 6 ? 4 : 3, stride = width * channels;
  const raw = inflateSync(Buffer.concat(parts)), pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = pixels.subarray(y * stride, (y + 1) * stride), above = y ? pixels.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? row[i - channels] : 0, b = above ? above[i] : 0, c = above && i >= channels ? above[i - channels] : 0;
      let value = line[i];
      if (filter === 1) value += a;
      else if (filter === 2) value += b;
      else if (filter === 3) value += (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); value += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      row[i] = value & 255;
    }
  }
  return { width, height, channels, pixels };
}

function encodePng(width, height, rgb) {
  const stride = width * 3, raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) rgb.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  const chunk = (type, data) => {
    const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, 'latin1');
    const tail = Buffer.alloc(4); tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
    return Buffer.concat([head, data, tail]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Compare two frames: mean |delta| per channel (0-255), share of pixels with any channel off by more than 24, and an optional sheet. */
function compareFrames(beforeFile, afterFile, sheetFile = null) {
  const a = decodePng(readFileSync(beforeFile)), b = decodePng(readFileSync(afterFile));
  if (a.width !== b.width || a.height !== b.height) return { identical: false, sizeMismatch: `${a.width}x${a.height} vs ${b.width}x${b.height}` };
  const { width, height } = a, count = width * height;
  let sum = 0, over = 0, same = true;
  const diff = Buffer.alloc(count * 3);
  for (let i = 0; i < count; i++) {
    let worst = 0;
    for (let c = 0; c < 3; c++) {
      const delta = Math.abs(a.pixels[i * a.channels + c] - b.pixels[i * b.channels + c]);
      sum += delta; if (delta > worst) worst = delta;
      diff[i * 3 + c] = Math.min(255, delta * 4);
    }
    if (worst > 0) same = false;
    if (worst > 24) over++;
  }
  const result = { identical: same, mean: sum / (count * 3), over24: over / count };
  if (sheetFile) {
    const gap = 8, total = width * 3 + gap * 2, sheet = Buffer.alloc(total * height * 3, 24);
    const put = (source, channels, x0) => { for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) sheet[(y * total + x0 + x) * 3 + c] = source[(y * width + x) * channels + c]; };
    put(a.pixels, a.channels, 0); put(b.pixels, b.channels, width + gap); put(diff, 3, 2 * (width + gap));
    writeFileSync(sheetFile, encodePng(total, height, sheet));
  }
  return result;
}

/** Resolve one `map/id` (or a bare `id`, searched on Frontier and Redrock) through the alias table. */
function resolveShot(entry) {
  const [first, second] = entry.split('/');
  const [map, raw] = second === undefined ? [null, first] : [first, second];
  const found = [];
  for (const candidate of map ? [map] : ['frontier', 'redrock', 'fjord']) {
    const shot = findMapCaptureShot(candidate, BLDG_SHOT_ALIASES[`${candidate}/${raw}`] ?? raw);
    if (shot) found.push(shot);
  }
  if (found.length !== 1) throw new Error(found.length ? `ambiguous capture shot ${entry}: write map/id` : `unknown capture shot: ${entry}`);
  return `${found[0].map}/${found[0].id}`;
}

function selectSites(spec) {
  const all = BLDG_CAPTURE_SITES;
  const wanted = spec.split(',').filter(Boolean);
  const out = [];
  for (const word of wanted) {
    const rows = word === 'all' ? all
      : word === 'frontier' || word === 'redrock' || word === 'fjord' ? all.filter((site) => site.map === word)
        : word === 'pilots' ? all.filter((site) => site.pilot)
          : all.filter((site) => site.id === word || `${site.map}/${site.id}` === word);
    if (!rows.length) throw new Error(`unknown site: ${word}`);
    for (const row of rows) if (!out.includes(row)) out.push(row);
  }
  return out;
}

function listCatalog() {
  console.log('V0 matrix:', BLDG_CAPTURE_MATRIX.map((m) => `${m.quality}@${m.size}${m.touch ? ' (touch)' : ''}`).join('  '));
  for (const site of BLDG_CAPTURE_SITES) {
    console.log(`${site.map}/${site.id}  ${site.name}  [${site.package}${site.pilot ? ', pilot' : ''}]`);
    console.log(`    head cameras: ${site.heads.join(', ')}`);
    if (site.study.length) console.log(`    study cameras: ${site.study.join(', ')}`);
  }
  console.log('aliases:', Object.entries(BLDG_SHOT_ALIASES).map(([from, to]) => `${from} -> ${to}`).join(', '));
}

function parseMatrix() {
  const matrix = opt('matrix', null);
  if (matrix) {
    return matrix.split(',').filter(Boolean).map((entry) => {
      const [quality, size] = entry.split('@');
      if (!quality || !/^\d+x\d+$/.test(size || '')) throw new Error(`bad --matrix entry ${entry} (quality@WxH)`);
      return { quality, size, touch: Math.min(...size.split('x').map(Number)) <= 500 };
    });
  }
  if (opt('sizes', null) || opt('quality', null)) {
    const quality = opt('quality', 'high');
    return opt('sizes', '1440x900').split(',').map((size) => ({ quality, size, touch: Math.min(...size.split('x').map(Number)) <= 500 }));
  }
  return BLDG_CAPTURE_MATRIX;
}

if (flag('list')) { listCatalog(); process.exit(0); }
if (flag('diff')) {
  const [a, b, sheet] = args.slice(args.indexOf('--diff') + 1);
  if (!a || !b) throw new Error('usage: --diff before.png after.png [sheet.png]');
  const result = compareFrames(a, b, sheet || null);
  console.log(result.sizeMismatch ? `size mismatch ${result.sizeMismatch}` : `${result.identical ? 'IDENTICAL' : 'differs'}  mean |delta| ${result.mean.toFixed(3)}  pixels off by >24: ${(result.over24 * 100).toFixed(3)} %`);
  process.exit(result.identical ? 0 : 1);
}

const OUT = opt('out');
const LABEL = opt('label', 'shot');
const QUERY = [opt('query', ''), opt('pieces', null) === null ? '' : `pieces=${opt('pieces')}`].filter(Boolean).join('&');
const STATS = flag('stats');
const EVAL = opt('eval-file', '');
const RETRIES = Number(opt('retries', '1'));
const SKIP = flag('skip-existing');
const COMPARE_DIR = opt('compare-dir', '');
const COMPARE_LABEL = opt('compare-label', 'before');
if (!OUT) throw new Error('usage: --out <dir> --label <name> (--sites ... | --shots map/id,...) [--matrix ...]; --list prints the catalog');

let shots = (opt('shots', '') || '').split(',').filter(Boolean).map(resolveShot);
if (opt('sites', null)) {
  const set = opt('set', 'heads');
  for (const site of selectSites(opt('sites'))) {
    const ids = set === 'heads' ? site.heads : set === 'study' ? site.study : [...site.heads, ...site.study];
    for (const id of ids) {
      const entry = `${site.map}/${id}`;
      if (!shots.includes(entry)) shots.push(entry);
    }
  }
}
if (!shots.length) throw new Error('nothing selected: pass --shots or --sites');
for (const entry of shots) {
  const [map, id] = entry.split('/');
  if (!findMapCaptureShot(map, id)) throw new Error(`unknown capture shot: ${entry}`);
}
const matrix = parseMatrix();
mkdirSync(OUT, { recursive: true });

const server = spawn('node', ['tools/capture-server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
const port = await new Promise((resolve, reject) => {
  server.stdout.on('data', (chunk) => { const found = /listening on :(\d+)/.exec(String(chunk)); if (found) resolve(found[1]); });
  server.on('exit', () => reject(new Error('capture server exited')));
});
const base = `http://127.0.0.1:${port}`;

async function evaluate(page, expression, timeout = 300_000) {
  const result = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, timeout);
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}

const statsPath = `${OUT}/${LABEL}-stats.json`;
const reportPath = `${OUT}/${LABEL}-report.json`;
const stats = existsSync(statsPath) ? JSON.parse(readFileSync(statsPath, 'utf8')) : {};
const report = existsSync(reportPath) ? JSON.parse(readFileSync(reportPath, 'utf8')) : [];
const failures = [];

async function openSession({ width, height, touch }) {
  // One browser per matrix entry; about:blank first so the capture page loads exactly once per shot.
  const session = await launchCdpSession('about:blank', { width, height, softwareRendering: false, extraArgs: ['--use-angle=metal', '--enable-gpu'] });
  await session.page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: touch });
  if (touch) await session.page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  return session;
}

async function captureOne(session, { map, shot, quality, size }) {
  const url = `${base}/capture.html?map=${map}&shot=${shot}&quality=${quality}&probe=1${QUERY ? `&${QUERY}` : ''}`;
  const started = Date.now();
  session.page.errors.length = 0;
  await session.page.send('Page.navigate', { url: 'about:blank' });
  await session.page.send('Page.navigate', { url });
  await sleep(500);
  for (let i = 0; ; i++) {
    const ready = await evaluate(session.page, `(() => { const d = document.documentElement?.dataset; return d?.captureReady === 'true' && d.captureMap === '${map}' && d.captureShot === '${shot}'; })()`).catch(() => false);
    if (ready) break;
    if (session.page.errors.length) throw new Error(`page error before ready: ${session.page.errors[0]}`);
    if (i > 600) throw new Error(`not ready after 120 s: ${url}`);
    await sleep(200);
  }
  await sleep(1500);
  let evalResult;
  if (EVAL) { evalResult = await evaluate(session.page, readFileSync(EVAL, 'utf8')); console.log('eval', `${map}/${shot}`, JSON.stringify(evalResult)); }
  await sleep(500);
  const data = await evaluate(session.page, 'window.__vbCapture.exportPng()');
  const png = Buffer.from(data.split(',')[1], 'base64');
  const file = `${OUT}/${LABEL}-${map}-${shot}-${quality}-${size}.png`;
  writeFileSync(file, png);
  const [width, height] = size.split('x').map(Number);
  const warnings = [];
  // A uniform frame (failed render, black canvas) compresses to a few KB; a real scene is far above this floor.
  if (png.length < width * height * 0.02) warnings.push(`suspiciously small PNG (${png.length} bytes)`);
  if (STATS) {
    stats[`${map}/${shot}/${quality}/${size}`] = await evaluate(session.page, `(() => {
      const p = window.__vbProbe; p.frame();
      const info = p.renderer.info.render;
      let tris = 0, bytes = 0, meshes = 0, chunks = 0;
      for (const rec of p.worldview.chunkStore.chunks.values()) {
        chunks++;
        for (const m of rec.meshes) {
          const g = m.geometry; meshes++;
          tris += g.index.count / 3;
          for (const a of Object.values(g.attributes)) bytes += a.array.byteLength;
          bytes += g.index.array.byteLength;
        }
      }
      return { triangles: info.triangles, calls: info.calls, chunkRecords: chunks, chunkMeshes: meshes, chunkTris: tris, chunkBytes: bytes,
        pieces: p.worldview.chunkStore.meshPieces?.stats ?? null };
    })()`);
  }
  let comparison = null;
  if (COMPARE_DIR) {
    const twin = `${COMPARE_DIR}/${COMPARE_LABEL}-${map}-${shot}-${quality}-${size}.png`;
    if (existsSync(twin)) {
      comparison = compareFrames(twin, file, `${OUT}/${LABEL}-vs-${COMPARE_LABEL}-${map}-${shot}-${quality}-${size}.png`);
      console.log(`  vs ${COMPARE_LABEL}: ${comparison.sizeMismatch ? `size mismatch ${comparison.sizeMismatch}` : `${comparison.identical ? 'IDENTICAL' : `mean |delta| ${comparison.mean.toFixed(3)}, ${(comparison.over24 * 100).toFixed(2)} % of pixels off by >24`}`}`);
    } else warnings.push(`no ${COMPARE_LABEL} twin at ${twin}`);
  }
  const errors = [...session.page.errors];
  return { file, ms: Date.now() - started, bytes: png.length, errors, warnings, evalResult, comparison };
}

try {
  for (const entry of matrix) {
    const [width, height] = entry.size.split('x').map(Number);
    let session = null;
    let sinceOpen = 0;
    try {
      for (const id of shots) {
        const [map, shot] = id.split('/');
        const file = `${OUT}/${LABEL}-${map}-${shot}-${entry.quality}-${entry.size}.png`;
        if (SKIP && existsSync(file) && statSync(file).size > 0) { console.log('skip', file); continue; }
        let done = null, lastError = null;
        for (let attempt = 0; attempt <= RETRIES && !done; attempt++) {
          try {
            // A fresh browser every few shots and after any failure keeps long lists flat in memory.
            if (!session || sinceOpen >= 8) { await session?.close().catch(() => {}); session = await openSession({ width, height, touch: entry.touch }); sinceOpen = 0; }
            sinceOpen++;
            done = await captureOne(session, { map, shot, quality: entry.quality, size: entry.size });
          } catch (error) {
            lastError = error;
            console.log(`retry ${map}/${shot} ${entry.quality}@${entry.size}: ${error.message.split('\n')[0]}`);
            await session?.close().catch(() => {}); session = null;
          }
        }
        if (!done) { failures.push(`${map}/${shot} ${entry.quality}@${entry.size}: ${lastError?.message.split('\n')[0]}`); continue; }
        console.log(`wrote ${done.file} (${(done.ms / 1000).toFixed(1)} s, ${Math.round(done.bytes / 1024)} KB)`);
        for (const warning of done.warnings) console.log('  warning:', warning);
        if (done.errors.length) { console.log('  page errors:', done.errors.slice(0, 3)); failures.push(`${map}/${shot} ${entry.quality}@${entry.size}: page errors`); }
        report.push({ label: LABEL, map, shot, quality: entry.quality, size: entry.size, file: done.file, ms: done.ms, bytes: done.bytes,
          errors: done.errors, warnings: done.warnings, query: QUERY, comparison: done.comparison });
      }
    } finally { await session?.close().catch(() => {}); }
  }
} finally {
  if (STATS) writeFileSync(statsPath, JSON.stringify(stats, null, 1));
  writeFileSync(reportPath, JSON.stringify(report, null, 1));
  server.kill();
}
if (failures.length) { console.log(`FAILED ${failures.length}:\n  ${failures.join('\n  ')}`); process.exit(1); }
console.log(`done: ${shots.length} cameras x ${matrix.length} matrix entries`);
