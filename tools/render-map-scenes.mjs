import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAP_CAPTURE_SHOTS } from '../shared/map-capture-shots.js';
import { isBattlefieldMap } from '../shared/world/battlefields.js';
import { captureReadyBrowserPage } from './lib/browser-capture.mjs';
import { parseCaptureArgs, runCaptureFlow } from './lib/capture-flow.mjs';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT_DIR = path.join(PROJECT_ROOT, '.artifacts', 'map-renders');

// --quality low|medium|high|ultra forwards ?quality= to capture.html (default high);
// --avatars forwards ?avatars=1 (capture avatars placed in view);
// --vehicles forwards ?vehicles=1 (the authored Conquest fleet, staged hulls);
// --weather golden|mist|overcast|storm|desert|dusk|arctic forwards ?weather= (Frontier
// mood override; desert|dusk on Redrock; arctic|mist|overcast|storm on Ironfjord).
// --flash forwards ?flash=1 (a lightning strike frozen at its brightest, storm only).
// --gpu uses hardware GPU acceleration instead of SwiftShader (faster for large battlefields).
// --timeout <ms> overrides the per-shot ready timeout (default 90000 ms for battlefields, 30000 ms otherwise).
// Captures run in a muted headless browser (tools/lib/cdp-session.mjs).
const QUALITIES = new Set(['low', 'medium', 'high', 'ultra']);
const WEATHERS = new Set(['golden', 'mist', 'overcast', 'storm', 'desert', 'dusk', 'arctic']);
const DEFAULT_BATTLEFIELD_TIMEOUT_MS = 90_000;
const DEFAULT_ARENA_TIMEOUT_MS = 30_000;

export function parseArgs(argv) {
  let quality = null;
  let weather = null;
  let avatars = false;
  let vehicles = false;
  let flash = false;
  let gpu = false;
  let timeoutMs = null;
  const rest = [];
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--avatars') { avatars = true; continue; }
    if (arg === '--vehicles') { vehicles = true; continue; }
    if (arg === '--flash') { flash = true; continue; }
    if (arg === '--gpu') { gpu = true; continue; }
    if (arg === '--timeout') {
      const raw = argv[++index];
      timeoutMs = Number(raw);
      if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) throw new Error(`invalid --timeout: ${raw}`);
      continue;
    }
    if (arg === '--weather') {
      weather = argv[++index];
      if (!WEATHERS.has(weather)) throw new Error(`invalid --weather: ${weather}`);
      continue;
    }
    if (arg !== '--quality') { rest.push(arg); continue; }
    quality = argv[++index];
    if (!QUALITIES.has(quality)) throw new Error(`invalid --quality: ${quality}`);
  }
  return { ...parseCaptureArgsFor(rest), quality, avatars, vehicles, weather, flash, gpu, timeoutMs };
}

function parseCaptureArgsFor(argv) {
  return parseCaptureArgs(argv, {
    defaultOutDir: DEFAULT_OUT_DIR,
    selectors: { '--map': 'map', '--shot': 'shot' },
    validate: (options) => {
      if (options.shot && !options.map) throw new Error('--shot requires --map');
    },
  });
}

function selectedShots(options) {
  if (options.all || !options.map) return MAP_CAPTURE_SHOTS;
  const matches = MAP_CAPTURE_SHOTS.filter((entry) =>
    entry.map === options.map && (!options.shot || entry.id === options.shot));
  if (!matches.length) throw new Error(`unknown capture selection: ${options.map}/${options.shot || '*'}`);
  return matches;
}

export function captureUrl(baseUrl, shot, { quality = null, avatars = false, vehicles = false, weather = null, flash = false } = {}) {
  const url = new URL('/capture.html', baseUrl);
  url.searchParams.set('map', shot.map);
  url.searchParams.set('shot', shot.id);
  if (quality) url.searchParams.set('quality', quality);
  if (avatars) url.searchParams.set('avatars', '1');
  if (vehicles) url.searchParams.set('vehicles', '1');
  if (weather) url.searchParams.set('weather', weather);
  if (flash) url.searchParams.set('flash', '1');
  // Conquest shots always carry the battlefield ambience (chimney plumes, wreck columns, salvos).
  if (shot.mode === 'conquest') url.searchParams.set('ambience', '1');
  return url;
}

async function renderShot({ browser, baseUrl, outDir, dimensions, shot }, { quality, avatars, vehicles, weather, flash, gpu = false, timeoutMs = null }) {
  const suffix = `${avatars ? '-avatars' : ''}${weather ? `-${weather}` : ''}${flash ? '-flash' : ''}${quality ? `-${quality}` : ''}`;
  const output = path.join(outDir, `${shot.map}-${shot.id}${suffix}.png`);
  const url = captureUrl(baseUrl, shot, { quality, avatars, vehicles, weather, flash });
  const readyMarkers = [
    'data-capture-ready="true"',
    `data-capture-map="${shot.map}"`,
    `data-capture-shot="${shot.id}"`,
  ];
  const effectiveTimeoutMs = timeoutMs ?? (isBattlefieldMap(shot.map) || shot.mode === 'conquest'
    ? DEFAULT_BATTLEFIELD_TIMEOUT_MS
    : DEFAULT_ARENA_TIMEOUT_MS);
  const bytes = await captureReadyBrowserPage({
    browser,
    url: url.href,
    output,
    dimensions,
    readyMarkers,
    gpu,
    timeoutMs: effectiveTimeoutMs,
  });
  return { ...shot, output, bytes };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.list) {
    for (const entry of MAP_CAPTURE_SHOTS) console.log(`${entry.map}/${entry.id}`);
    return;
  }

  const shots = selectedShots(options);
  const rendered = await runCaptureFlow({
    options,
    projectRoot: PROJECT_ROOT,
    route: '/capture.html',
    failureContext: 'map capture',
    shots,
    captureShot: (context) => renderShot(context, options),
    formatShot: (entry) => `${entry.map}/${entry.id}`,
  });
  console.log(`rendered ${rendered.length} scene${rendered.length === 1 ? '' : 's'}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
