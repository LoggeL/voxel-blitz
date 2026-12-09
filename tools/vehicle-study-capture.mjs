// Capture rig for the less-blocky vehicle build (plan _meta/veh-study, V0): renders
// public/vehicle-capture.html shots on the REAL GPU (Metal ANGLE), headless and muted, one browser per
// size, and writes <out>/<WxH>/<name>.png, captures.json (every data-* marker of the page per shot) and,
// with --sheet, a contact sheet per size. No live match, no audio, no network.
//
//   node tools/vehicle-study-capture.mjs --out <dir> [options] [shot ...]
//   shot   = type/angle/state/team[/k=v&k=v][@name][#x,y,w,h]   (#clip crops the PNG, CSS pixels)
//   --size 1440x900[,1280x720,...]   one browser per size (default 1440x900)
//   --preset v1|ortho|destroy|orbit  add the preset's shots (see PRESETS below); several presets: v1,destroy
//   --types jeep,tank               limit the preset shots to these types (default: all eleven)
//   --q "vehgeo=0"                  extra query for every shot (A/B: vehgeo=0 is today's mesh)
//   --tier auto|low|high|...        auto (default): phone sizes (short side < 500) get tier=low&touch=1 plus
//                                   CDP touch emulation, desktop sizes tier=high; `none` sends no tier
//   --root <tree>                   render another tree (e.g. ../veh-base) through this tree's capture page
//   --frames 60                     orbit frames (2 s at 30 fps); orbit shots write <name>/frame-NNN.jpg
//   --frame-format jpeg|png         orbit frame format (default jpeg q92: 60 frames x 9 shots stay small)
//   --sheet                         contact sheet per size (<out>/<WxH>/sheet.png), rendered by the same browser
//   --list                          print the shots and exit
// Every node/browser run on the shared Mac goes through the slot lock (_meta/gpu-run.mjs).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchCdpSession } from './lib/cdp-session.mjs';

const TOOL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VEHICLE_STUDY_TYPES = Object.freeze(['jeep', 'jeep_at', 'tank', 'aa', 'artillery', 'helicopter', 'transport', 'plane', 'boat', 'mortar', 'fpv']);
// Seats with a first-person or chase view per type (plan V4).
const SEAT_VIEWS = Object.freeze({
  jeep: [['driver', 'cockpit'], ['driver', 'chase']], jeep_at: [['driver', 'cockpit']], tank: [['driver', 'chase'], ['driver', 'driver'], ['commander', 'chase']],
  helicopter: [['driver', 'cockpit'], ['driver', 'chase']], transport: [['driver', 'cockpit']], plane: [['driver', 'cockpit'], ['driver', 'chase']],
  boat: [['driver', 'cockpit']], artillery: [['driver', 'cockpit']],
});

/** Preset shot lists per type (plan section 5): V1 looks, orthographic masks, V3 destruction, V8 orbits. */
export const PRESETS = Object.freeze({
  v1: type => [
    `${type}/hero/intact/alpha/crew=1@${type}-hero-alpha`,
    `${type}/hero/intact/bravo/crew=1@${type}-hero-bravo`,
    `${type}/side/intact/alpha@${type}-side`,
    `${type}/low/intact/bravo@${type}-low-bravo`,
    `${type}/top/intact/alpha@${type}-top`,
    `${type}/rear/intact/bravo@${type}-rear-bravo`,
    ...[30, 60, 150].map(dist => `${type}/range/intact/pair/dist=${dist}@${type}-range${dist}`),
  ],
  ortho: type => ['top', 'side', 'front'].flatMap(view => [
    `${type}/ortho-${view}/intact/alpha/field=0@${type}-ortho-${view}-alpha`,
    `${type}/ortho-${view}/intact/bravo/field=0@${type}-ortho-${view}-bravo`,
    `${type}/ortho-${view}/intact/alpha/mask=hull@${type}-ortho-${view}-mask`,
  ]),
  destroy: type => [
    `${type}/hero/damaged/alpha@${type}-damaged`,
    `${type}/hero/burning/bravo@${type}-burning`,
    `${type}/hero/wreck/alpha@${type}-wreck`,
    `${type}/wide/destroy/alpha/t=0.3&blast=0@${type}-destroy-0.3s`,
    `${type}/wide/destroy/alpha/t=0.3@${type}-destroy-0.3s-blast`,
  ],
  seats: type => (SEAT_VIEWS[type] || []).map(([seat, view]) => `${type}/hero/intact/alpha/seat=${seat}&view=${view}&crew=1@${type}-${seat}-${view}`),
  orbit: type => [30, 60, 150].map(dist => `${type}/orbit/intact/alpha/dist=${dist}@${type}-orbit${dist}`),
});

function parseArgs(argv) {
  const options = { out: null, root: TOOL_ROOT, query: '', sizes: [[1440, 900]], presets: [], types: null, tier: 'auto',
    frames: 60, frameFormat: 'jpeg', sheet: false, list: false, shots: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out') options.out = path.resolve(argv[++i]);
    else if (arg === '--root') options.root = path.resolve(argv[++i]);
    else if (arg === '--q') options.query = argv[++i];
    else if (arg === '--size') options.sizes = argv[++i].split(',').map(size => size.split('x').map(Number));
    else if (arg === '--preset') options.presets.push(...argv[++i].split(','));
    else if (arg === '--types') options.types = argv[++i].split(',');
    else if (arg === '--tier') options.tier = argv[++i];
    else if (arg === '--frames') options.frames = Math.max(1, Number(argv[++i]) || 60);
    else if (arg === '--frame-format') options.frameFormat = argv[++i] === 'png' ? 'png' : 'jpeg';
    else if (arg === '--sheet') options.sheet = true;
    else if (arg === '--list') options.list = true;
    else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`);
    else options.shots.push(arg);
  }
  for (const preset of options.presets) {
    if (!PRESETS[preset]) throw new Error(`unknown preset ${preset} (${Object.keys(PRESETS).join(', ')})`);
    for (const type of options.types || VEHICLE_STUDY_TYPES) options.shots.push(...PRESETS[preset](type));
  }
  if (options.sizes.some(size => size.length !== 2 || !size.every(n => Number.isInteger(n) && n > 0))) throw new Error('bad --size');
  if (!options.shots.length || (!options.out && !options.list)) {
    throw new Error('usage: vehicle-study-capture.mjs --out <dir> [--preset v1] [--size WxH,...] [--q query] shot...');
  }
  return options;
}

/** type/angle/state/team[/query][@name][#clip] -> { name, params, clip }. */
export function parseShot(spec) {
  let rest = spec, clip = null, name = null;
  const hash = rest.indexOf('#'); if (hash >= 0) { clip = rest.slice(hash + 1).split(',').map(Number); rest = rest.slice(0, hash); }
  const at = rest.indexOf('@'); if (at >= 0) { name = rest.slice(at + 1); rest = rest.slice(0, at); }
  const [type, angle = 'hero', state = 'intact', team = '', ...extra] = rest.split('/');
  const params = new URLSearchParams(extra.join('/'));
  params.set('type', type); params.set('angle', angle); params.set('state', state);
  if (team && team !== 'pair') params.set('team', team);
  return { spec, name: name || `${type}-${angle}-${state}-${team || 'pair'}`, params, clip, orbit: angle === 'orbit' };
}

const phone = ([width, height]) => Math.min(width, height) < 500;

/**
 * In-process capture server on a random free port: `root`'s own static handler (server/static.js),
 * except the capture page itself, which always comes from this tree. So `--root ../veh-base` renders
 * the base models through the same rig (ortho, destroy, orbit, range distances) as the build tree.
 */
async function startCaptureServer(root) {
  const { staticHandler } = await import(pathToFileURL(path.join(root, 'server', 'static.js')).href);
  const rig = path.join(TOOL_ROOT, 'public', 'js', 'capture', 'vehicle-capture.js');
  const server = http.createServer(async (request, response) => {
    try {
      if (root !== TOOL_ROOT && new URL(request.url, 'http://capture').pathname === '/js/capture/vehicle-capture.js') {
        response.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
        response.end(readFileSync(rig));
        return;
      }
      if (await staticHandler(request, response)) return;
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('not found');
    } catch (error) {
      if (!response.headersSent) response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      if (!response.writableEnded) response.end(error?.message || 'capture server error');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { port: server.address().port, close: () => new Promise(resolve => { server.closeAllConnections?.(); server.close(resolve); }) };
}

async function emulate(page, [width, height], touch) {
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: touch });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: touch, maxTouchPoints: touch ? 5 : 1 });
}

async function screenshot(page, file, clip = null, format = 'png') {
  const shot = await page.send('Page.captureScreenshot', { format, ...(format === 'jpeg' ? { quality: 92 } : {}), ...(clip ? { clip: { x: clip[0], y: clip[1], width: clip[2], height: clip[3], scale: 1 } } : {}) });
  writeFileSync(file, Buffer.from(shot.data, 'base64'));
}

function sheetHtml(entries, [width, height], dir) {
  const cell = Math.min(480, width);
  const tiles = entries.filter(entry => entry.file && !entry.error).map(entry => {
    const d = entry.data || {};
    const facts = [d.captureTriangles && `${d.captureTriangles} tris`, d.captureDraws && `${d.captureDraws} draws`, d.captureGeoKey && `geo ${d.captureGeoKey}`,
      d.hueWest && `hue W${d.hueWest} E${d.hueEast}`, d.captureDestroyMs && `destroy ${d.captureDestroyMs} ms`].filter(Boolean).join(' · ');
    return `<figure><img src="${path.relative(dir, entry.file).split(path.sep).join('/')}"><figcaption><b>${entry.name}</b> ${facts}</figcaption></figure>`;
  }).join('\n');
  return `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#1a1c1e;color:#e8e8e0;font:12px/1.3 system-ui,sans-serif;display:flex;flex-wrap:wrap;gap:6px;padding:6px}
figure{margin:0;width:${cell}px}img{width:${cell}px;height:${Math.round(cell * height / width)}px;object-fit:cover;display:block}
figcaption{padding:2px 0 4px}</style>${tiles}`;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const shots = options.shots.map(parseShot);
  if (options.list) { for (const shot of shots) console.log(`${shot.name}  ${shot.params}`); return; }
  mkdirSync(options.out, { recursive: true });
  const extra = new URLSearchParams(options.query);
  const server = await startCaptureServer(options.root);
  const results = [];
  let failures = 0;
  try {
    for (const size of options.sizes) {
      const [width, height] = size;
      const touch = options.tier === 'auto' && phone(size);
      const dir = path.join(options.out, `${width}x${height}`);
      mkdirSync(dir, { recursive: true });
      const session = await launchCdpSession('about:blank', { width, height, softwareRendering: false, extraArgs: ['--use-angle=metal', '--enable-gpu'] });
      const entries = [];
      try {
        await emulate(session.page, size, touch);
        for (const [n, shot] of shots.entries()) {
          const url = new URL(`http://127.0.0.1:${server.port}/vehicle-capture.html`);
          for (const [key, value] of shot.params) url.searchParams.set(key, value);
          if (options.tier === 'auto') { url.searchParams.set('tier', touch ? 'low' : 'high'); if (touch) url.searchParams.set('touch', '1'); }
          else if (options.tier !== 'none') url.searchParams.set('tier', options.tier);
          for (const [key, value] of extra) url.searchParams.set(key, value);
          url.searchParams.set('_shot', String(n));
          const entry = { name: shot.name, spec: shot.spec, size: `${width}x${height}`, url: url.pathname + url.search };
          const errorsBefore = session.page.errors.length;
          const started = Date.now();
          try {
            await session.page.send('Page.navigate', { url: url.href });
            await session.page.waitFor(`location.search.includes('_shot=${n}') && document.documentElement.dataset.captureReady === "true"`,
              { timeoutMs: 90_000, label: `ready ${shot.spec}` });
            await new Promise(resolve => setTimeout(resolve, 250));
            if (shot.orbit) {
              const frameDir = path.join(dir, shot.name);
              mkdirSync(frameDir, { recursive: true });
              for (let i = 0; i < options.frames; i++) {
                await session.page.evaluate(`window.__vehicleOrbit(${i}, ${options.frames})`);
                const ext = options.frameFormat === 'png' ? 'png' : 'jpg';
                await screenshot(session.page, path.join(frameDir, `frame-${String(i).padStart(3, '0')}.${ext}`), shot.clip, options.frameFormat);
              }
              entry.file = path.join(frameDir, `frame-000.${options.frameFormat === 'png' ? 'png' : 'jpg'}`);
              entry.frames = options.frames;
            } else {
              entry.file = path.join(dir, `${shot.name}.png`);
              await screenshot(session.page, entry.file, shot.clip);
            }
            entry.data = await session.page.evaluate('({ ...document.documentElement.dataset })');
          } catch (error) {
            entry.error = error.message;
            failures++;
          }
          entry.ms = Date.now() - started;
          const errors = session.page.errors.slice(errorsBefore);
          if (errors.length) entry.pageErrors = errors;
          entries.push(entry);
          const d = entry.data || {};
          console.log(`${entry.size} ${shot.name} ${entry.error ? `FAILED ${entry.error}` : `tris=${d.captureTriangles} draws=${d.captureDraws} geo=${d.captureGeoKey ?? '-'}${d.hueWest ? ` hue W${d.hueWest} E${d.hueEast} sep=${d.hueSeparated}` : ''}${d.captureDestroyMs ? ` destroy=${d.captureDestroyMs}ms frags=${d.captureFragments}` : ''}`}${errors.length ? ` [${errors.length} page errors]` : ''} ${entry.ms}ms`);
        }
        if (options.sheet && entries.some(entry => entry.file && !entry.error)) {
          const html = path.join(dir, 'sheet.html');
          writeFileSync(html, sheetHtml(entries, size, dir));
          await emulate(session.page, [1960, 1200], false);
          await session.page.send('Page.navigate', { url: pathToFileURL(html).href });
          await session.page.waitFor('document.readyState === "complete" && [...document.images].every(image => image.complete)', { timeoutMs: 30_000, label: 'sheet' });
          const { contentSize } = await session.page.send('Page.getLayoutMetrics');
          const shot = await session.page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
            clip: { x: 0, y: 0, width: 1960, height: Math.ceil(contentSize.height), scale: 0.75 } });
          writeFileSync(path.join(dir, 'sheet.png'), Buffer.from(shot.data, 'base64'));
        }
      } finally { await session.close(); }
      results.push(...entries);
    }
  } finally { await server.close(); }
  writeFileSync(path.join(options.out, 'captures.json'), JSON.stringify({ root: options.root, query: options.query, tier: options.tier, results }, null, 1));
  console.log(`${results.length - failures}/${results.length} captures in ${options.out}`);
  if (failures) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message || error); process.exitCode = 1; });
}
