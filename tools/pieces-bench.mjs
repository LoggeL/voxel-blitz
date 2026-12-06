// Cost of the mesh pieces (public/js/engine/mesh-pieces/, bldg-study plan G2) in
// node, and the recipe for the frame-time rows. Study ancestor: bldg-mesh-bench.mjs.
//
//   node tools/pieces-bench.mjs [--root <lane>] [--base <bldg-base>] [--map frontier|redrock|both]
//     [--sections gen,remesh,parity] [--tiers full,planes] [--procs 3] [--reps 6]
//     [--aa] [--aa-file <out of an --aa run>] [--out <file.json>]
//   node tools/pieces-bench.mjs frame plan  [--root] [--base] [--map] [--shots a,b] [--sizes high:1440x900,low:844x390] [--pairs 3] [--out-dir <dir>]
//   node tools/pieces-bench.mjs frame run   --map M --shot S --quality high --size 1440x900 [--root] [--base] [--same-root] [--order ab|ba] [--out <file.json>]
//   node tools/pieces-bench.mjs frame judge --dir <jobs> [--aa-dir <A/A jobs>] [--out <file.json>]
//
// Node rows (every measurement in a fresh process, alternating where it is a comparison):
//   gen      generation of the piece store of a map and tier: synchronous cold and warm, retained bytes of the
//            store (its typed arrays, as in the study), cells / triangles / groups, the sliced build's longest slice between yields, same pieces from the
//            sync and the sliced build.
//   remesh   the chunks that hold pieces rebuilt with and without the pieces, interleaved in one process (a
//            ChunkStore each): remesh total and single-chunk p95 ratio, triangles and geometry bytes of those chunks.
//   parity   the same chunks on the lane without pieces against the base tree: triangles and vertex hash equal.
// Roots as in conquest-shapes-bench.mjs. --aa measures the noise of `remesh` (the "with" store gets no pieces too);
// pass its --out as --aa-file and a row whose A/A difference exceeds half its budget becomes `inconclusive`.
// Whole-ring triangles, draw calls, geometry bytes and vertex hashes per flag: conquest-shapes-stats.mjs.
//
// Frame time (plan G2: HIGH 1440x900 <= +0.6 ms and <= +8 %, LOW 844x390 <= +0.3 ms, paired medians, 3 pairs per row,
// A/A first) needs the real GPU, so it is a recipe, one shot x size x quality per job through the slot lock:
//   1. `frame plan` prints the jobs (A = the base tree, B = the lane; `--same-root` compares `?pieces=0` with the lane's default).
//   2. `frame run` is one job: two muted headless pages (tools/lib/cdp-session.mjs, Metal GPU flags) rendering back to back, 24
//      alternating batches of 20 frames, like _meta/ab.mjs, plus renderer.info triangles and draw calls of one frame and the mesh
//      pieces the B page reports (a B page without pieces is not a measurement of them: the judge refuses it). Run the plan once with `--aa` for A/A (A and B both the base tree).
//   3. `frame judge --dir <jobs> [--aa-dir <A/A jobs>]` takes the median of the three pairs per row and prints the table.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  MAPS, TOOL_ROOT, createTable, load, median, parseArgs, percentile, readAaRows, resolveSides, runWorker, serveWorker,
} from './conquest-shapes-bench.mjs';
import { BATTLEFIELDS, TIERS, geometryTotals, ringStore } from './conquest-shapes-stats.mjs';

const SELF = fileURLToPath(import.meta.url);
const MB = 1e6;

/** Piece detail -> the tier whose streamed ring it is measured in (HIGH draws 'full', LOW 'planes'). */
const DETAIL = Object.freeze({ full: 'high', planes: 'low' });
/** Plan G2: generation <= 150 ms per map, sliced at 16 ms (a slice may overshoot by one piece), retained store <= 8 / 4 MB. */
const BUDGET = Object.freeze({
  generateMs: 150, sliceMs: 20, retained: { frontier: 8 * MB, redrock: 4 * MB }, remeshTotal: 1.15, remeshP95: 1.2,
});
const FRAME = Object.freeze({
  high: { ms: 0.6, ratio: 1.08, size: '1440x900', tris: 100_000, trisRatio: 1.09 },
  low: { ms: 0.3, ratio: null, size: '844x390', tris: 30_000, trisRatio: null },
});

// ------------------------------------------------------------ node workers

const piecesModule = (root) => load(root, 'public/js/engine/mesh-pieces/index.js');

/** [cx, cz] of every chunk that holds a piece, sorted. */
function chunksOf(pieces) {
  const keys = pieces.chunks instanceof Set ? [...pieces.chunks]
    : [...new Set([...(pieces.cells?.values?.() ?? [])].map((cell) => (cell.x >> 4) + 65536 * (cell.z >> 4)))];
  return keys.sort((a, b) => a - b).map((key) => [key % 65536, Math.floor(key / 65536)]);
}

/** What a store holds, in a form that is equal for equal pieces. */
function summary(pieces) {
  const stats = pieces.stats ?? {};
  let hash = 0x811c9dc5 | 0, typed = 0;
  const mix = (array) => {
    typed += array.byteLength;
    const view = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    for (let i = 0; i < view.length; i++) hash = Math.imul(hash ^ view[i], 16777619);
  };
  const cells = [...(pieces.cells?.entries?.() ?? [])].sort((a, b) => a[0] - b[0]);
  let triangles = 0, vertices = 0;
  for (const [key, cell] of cells) {
    hash = Math.imul(hash ^ key, 16777619);
    if (cell.v) { mix(cell.v); vertices += cell.count ?? cell.v.length / 10; }
    if (cell.i) { mix(cell.i); triangles += cell.i.length / 3; }
  }
  return {
    cells: cells.length, tris: triangles, verts: vertices, typedBytes: typed, digest: (hash >>> 0).toString(16).padStart(8, '0'),
    groups: Object.fromEntries(Object.entries(stats.groups ?? {}).map(([name, g]) => [name, { tris: g.tris, cells: g.cellCount ?? g.cells?.size ?? null }])),
    orphans: stats.orphans ?? null, emptyCells: stats.emptyCells ?? null,
  };
}

const workers = {
  async gen({ root, map, tier }) {
    const [module, { createMapState }] = await Promise.all([piecesModule(root), load(root, 'shared/worlddata.js')]);
    const world = createMapState(map);
    const start = performance.now();
    const first = module.buildMeshPieces(world, map, { tier });
    const coldMs = performance.now() - start;
    const startWarm = performance.now();
    const second = module.buildMeshPieces(world, map, { tier });
    const warmMs = performance.now() - startWarm;
    // The sliced build, the way boot runs it: a yield between slices, `isActive` always true.
    const slices = [];
    let last = performance.now();
    const yieldControl = async () => {
      slices.push(performance.now() - last);
      await new Promise((resolve) => setImmediate(resolve));
      last = performance.now();
    };
    const startSliced = performance.now();
    last = startSliced;
    const sliced = await module.buildMeshPiecesAsync(world, map, { tier, yieldControl, isActive: () => true });
    const slicedMs = performance.now() - startSliced;
    slices.push(performance.now() - last);
    const one = summary(first);
    return {
      coldMs, warmMs, slicedMs, slices: slices.length, longestSlice: Math.max(...slices),
      ...one, chunks: chunksOf(first), reportedMs: first.stats?.ms ?? null,
      sameWarm: summary(second).digest === one.digest, sameSliced: !!sliced && summary(sliced).digest === one.digest,
    };
  },

  async remesh({ root, map, tier, reps, aa, chunks }) {
    const [module, { createMapState, getMapMeta }, THREE, { ChunkStore }, { renderDistanceProfile }, { boundaryRim }] = await Promise.all([
      piecesModule(root), load(root, 'shared/worlddata.js'), load(root, 'public/js/vendor/three.module.js'), load(root, 'public/js/engine/chunks.js'),
      load(root, 'public/js/engine/render-distance.js'), load(root, 'shared/world/boundary-rim.js')]);
    const settings = TIERS[DETAIL[tier]];
    const world = createMapState(map), meta = getMapMeta(map);
    const pieces = module.buildMeshPieces(world, map, { tier });
    const detail = renderDistanceProfile(map, settings.profile).detail;
    const make = (meshPieces) => ringStore({ THREE, ChunkStore, boundaryRim }, world, meta, map, settings, detail, meshPieces);
    const plain = make(null), meshed = make(aa ? null : pieces);
    const rebuild = (store, [cx, cz]) => {
      store.setViewPosition({ x: cx * 16 + 8, y: meta.conquest.flags[0].y + 1.6, z: cz * 16 + 8 }, { ensureNear: false });
      const start = performance.now();
      store.rebuildChunk(cx, cz);
      return performance.now() - start;
    };
    // Two untimed passes (code and caches), then `reps` timed ones; each pass alternates which store goes first.
    const times = [chunks.map(() => []), chunks.map(() => [])];
    for (let pass = -2; pass < reps; pass++) {
      for (const side of pass & 1 ? [1, 0] : [0, 1]) {
        const store = side ? meshed : plain;
        chunks.forEach((chunk, i) => { const ms = rebuild(store, chunk); if (pass >= 0) times[side][i].push(ms); });
      }
    }
    return {
      chunks: chunks.length, plain: geometryTotals(plain.group), meshed: geometryTotals(meshed.group),
      plainMs: times[0].map(median), meshedMs: times[1].map(median),
    };
  },

  /** The chunks rebuilt without pieces on this tree: what the base draws there. */
  async parity({ root, map, tier, chunks }) {
    const [{ createMapState, getMapMeta }, THREE, { ChunkStore }, { renderDistanceProfile }, { boundaryRim }] = await Promise.all([
      load(root, 'shared/worlddata.js'), load(root, 'public/js/vendor/three.module.js'), load(root, 'public/js/engine/chunks.js'),
      load(root, 'public/js/engine/render-distance.js'), load(root, 'shared/world/boundary-rim.js')]);
    const settings = TIERS[DETAIL[tier]];
    const world = createMapState(map), meta = getMapMeta(map);
    const store = ringStore({ THREE, ChunkStore, boundaryRim }, world, meta, map, settings, renderDistanceProfile(map, settings.profile).detail, null);
    for (const [cx, cz] of chunks) {
      store.setViewPosition({ x: cx * 16 + 8, y: meta.conquest.flags[0].y + 1.6, z: cz * 16 + 8 }, { ensureNear: false });
      store.rebuildChunk(cx, cz);
    }
    return geometryTotals(store.group);
  },
};

// ------------------------------------------------------------ node report

const SECTIONS = Object.freeze(['gen', 'remesh', 'parity']);

async function main() {
  const args = parseArgs(process.argv.slice(2), ['aa']);
  const sides = resolveSides({ ...args, aa: false });
  const lane = sides.lane, base = sides.base;
  if (!existsSync(path.join(lane, 'public/js/engine/mesh-pieces/index.js'))) throw new Error(`no mesh-pieces module on ${lane}`);
  const sections = (args.sections ? args.sections.split(',') : SECTIONS).filter((name) => !args.aa || name === 'remesh');
  for (const name of sections) if (!SECTIONS.includes(name)) throw new Error(`unknown section ${name}`);
  const tiers = args.tiers ? args.tiers.split(',') : Object.keys(DETAIL);
  for (const name of tiers) if (!DETAIL[name]) throw new Error(`unknown tier ${name}`);
  const procs = Number(args.procs ?? 3), reps = Number(args.reps ?? 6);
  const table = createTable({ aa: !!args.aa, aaRows: readAaRows(args['aa-file']) });
  const raw = {};
  console.log(`base ${base}\nlane ${lane}${args.aa ? ' (A/A: the "with pieces" store gets none)' : ''}`);
  const worker = (name, params) => runWorker(SELF, name, params);

  for (const map of sides.maps.filter((name) => BATTLEFIELDS.includes(name))) {
    for (const tier of tiers) {
      const label = tier, result = (raw[`${map}/${tier}`] = {});
      // Generation: fresh processes, the cold first build is what a client pays (the other sections need one for the chunk list).
      const gens = [];
      for (let i = 0; i < (sections.includes('gen') ? procs : 1); i++) gens.push(await worker('gen', { root: lane, map, tier }));
      const gen = gens[0], med = (key) => median(gens.map((run) => run[key]));
      result.gen = gens;
      if (sections.includes('gen')) {
        table.row(map, `${label} generation, sync cold`, { unit: 'ms', lane: med('coldMs'), limit: BUDGET.generateMs, on: 'lane',
          note: `median of ${gens.length} fresh processes (first build of the process: the client's case); plan <= 150 ms, study 80 / 11 ms` });
        table.row(map, `${label} generation, sync warm`, { unit: 'ms', lane: med('warmMs'), note: 'information: second build in the same process' });
        table.row(map, `${label} generation, sliced total`, { unit: 'ms', lane: med('slicedMs'), note: `${gen.slices} slices` });
        table.row(map, `${label} generation, longest slice`, { unit: 'ms', lane: med('longestSlice'), limit: BUDGET.sliceMs, on: 'lane',
          note: `${gen.slices} slice(s) between yields; plan: sliced at 16 ms (+ one piece of overshoot)` });
        // The study's definition (5.35 MB Frontier / 0.83 MB Redrock): the typed arrays the store keeps. A heap delta around
        // the build was tried and drifts by +-5 MB with the collector, so the per-cell objects are counted, not measured.
        table.row(map, `${label} retained piece store`, { unit: 'B', lane: gen.typedBytes, limit: BUDGET.retained[map], on: 'lane',
          note: `typed arrays of ${gen.cells} covered cells (vertices + indices); study ${map === 'frontier' ? '5.35' : '0.83'} MB; the ${gen.cells} cell records and typed array headers are not counted (a heap delta around the build was tried, see above)` });
        table.row(map, `${label} pieces: cells, triangles`, { unit: 'tris', lane: gen.tris,
          note: `${gen.cells} covered cells, ${gen.verts} vertices, ${gen.chunks.length} chunks, ${gen.orphans} orphan triangles, ${gen.emptyCells} empty cells dropped` });
        for (const [name, group] of Object.entries(gen.groups)) {
          table.row(map, `${label} group ${name}`, { unit: 'tris', lane: group.tris, note: `${group.cells} cells` });
        }
        const same = gens.every((run) => run.digest === gen.digest && run.sameWarm && run.sameSliced);
        table.row(map, `${label} same pieces, sync / warm / sliced / processes`, { ok: same, lane: gen.digest,
          note: `digest ${gens.map((run) => run.digest).join(' ')}` });
      }
      if (sections.includes('remesh')) {
        // The two arms alternate inside each process; `procs` fresh processes give the median per chunk.
        const runs = [];
        for (let i = 0; i < procs; i++) runs.push(await worker('remesh', { root: lane, map, tier, reps, aa: !!args.aa, chunks: gen.chunks }));
        result.remesh = runs;
        const per = (key) => gen.chunks.map((_, i) => median(runs.map((run) => run[key][i])));
        const plain = per('plainMs'), meshed = per('meshedMs');
        const total = (list) => list.reduce((sum, ms) => sum + ms, 0);
        const ratios = plain.map((ms, i) => meshed[i] / ms);
        const worst = ratios.indexOf(Math.max(...ratios));
        table.row(map, `${label} remesh total, chunks with pieces`, { unit: 'ms', base: total(plain), lane: total(meshed), limit: BUDGET.remeshTotal, on: 'ratio',
          note: `${gen.chunks.length} chunks, ${procs} processes x ${reps} passes, medians per chunk` });
        table.row(map, `${label} remesh single chunk p95`, { unit: 'ms', base: percentile(plain, 0.95), lane: percentile(meshed, 0.95), limit: BUDGET.remeshP95, on: 'ratio' });
        table.row(map, `${label} remesh worst single chunk`, { unit: 'ms', base: plain[worst], lane: meshed[worst],
          note: `information: chunk ${gen.chunks[worst].join(',')}, x${ratios[worst].toFixed(2)}` });
        const [a, b] = [runs[0].plain, runs[0].meshed];
        table.row(map, `${label} chunks with pieces: triangles`, { unit: 'tris', base: a.triangles, lane: b.triangles, note: `information: ${b.triangles - a.triangles >= 0 ? '+' : ''}${b.triangles - a.triangles} triangles against the voxel bodies the pieces replace` });
        table.row(map, `${label} chunks with pieces: geometry bytes`, { unit: 'B', base: a.bytes, lane: b.bytes, note: 'information' });
        table.row(map, `${label} chunks with pieces: draw calls`, { unit: 'meshes', base: a.meshes, lane: b.meshes, limit: 0, note: 'non-empty chunk meshes' });
      }
      if (sections.includes('parity')) {
        const [one, two] = [await worker('parity', { root: base, map, tier, chunks: gen.chunks }), await worker('parity', { root: lane, map, tier, chunks: gen.chunks })];
        result.parity = { base: one, lane: two };
        table.row(map, `${label} same triangles, pieces off`, { unit: 'tris', base: one.triangles, lane: two.triangles, ok: one.triangles === two.triangles,
          note: `${gen.chunks.length} chunks that hold pieces, rebuilt without them on both trees` });
        table.row(map, `${label} same vertex hash, pieces off`, { base: one.hash, lane: two.hash, ok: one.hash === two.hash });
      }
    }
  }
  table.finish(args, { tool: 'pieces-bench', base, lane, raw });
}

// ------------------------------------------------------------ frame time

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const BATCH = (n) => `(() => {
  const gl = document.getElementById('capture').getContext('webgl2');
  const px = new Uint8Array(4);
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  window.__vbProbe.frame(); sync();
  const t0 = performance.now();
  for (let i = 0; i < ${n}; i++) window.__vbProbe.frame();
  sync();
  return (performance.now() - t0) / ${n};
})()`;
// renderer.info of one frame, as the study read it (the last render of the post chain): triangles and draw calls.
const RENDER = `(() => { const p = window.__vbProbe; p.frame(); const i = p.renderer.info.render; return { triangles: i.triangles, calls: i.calls }; })()`;
const INFO = `(() => {
  const gl = document.getElementById('capture').getContext('webgl2');
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const c = window.__vbCapture;
  return { gpu: gl.getParameter(ext.UNMASKED_RENDERER_WEBGL), buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight], tier: c.graphics?.tier ?? null,
    pieces: c.pieces ? { tier: c.pieces.tier ?? null, cells: c.pieces.cells ?? null, tris: c.pieces.tris ?? null } : null };
})()`;

/** The shot ids of the flags (and their close cameras) the lane defines for a map; V0's head-height cameras follow by suffix. */
async function flagShots(root, map) {
  const { MAP_CAPTURE_SHOTS } = await load(root, 'shared/map-capture-shots.js');
  const sites = map === 'frontier' ? ['farm', 'village', 'bridge', 'trenches', 'works'] : ['oasis', 'mine', 'dam', 'radar', 'railhead'];
  const core = map === 'frontier' ? ['farm', 'village-street', 'bridge', 'trenches', 'works'] : ['oasis', 'mine', 'dam', 'radar', 'railhead'];
  const ids = MAP_CAPTURE_SHOTS.filter((entry) => entry.map === map).map((entry) => entry.id);
  return ids.filter((id) => core.includes(id) || sites.some((site) => new RegExp(`^${site}(-street)?-(close|\\d+m)$`).test(id)));
}

async function framePlan(args) {
  const lane = path.resolve(args.root ?? TOOL_ROOT);
  const base = resolveSides({ ...args, aa: false }).base;
  const sizes = (args.sizes ?? 'high:1440x900,low:844x390').split(',').map((entry) => entry.split(':'));
  const pairs = Number(args.pairs ?? 3);
  const dir = path.resolve(args['out-dir'] ?? path.join(lane, '..', `_meta/shots/bldg-bench/frame${args.aa ? '-aa' : ''}`));
  const maps = args.map && args.map !== 'both' ? [args.map] : MAPS;
  const jobs = [];
  for (const map of maps) {
    const shots = args.shots ? args.shots.split(',') : await flagShots(lane, map);
    for (const [quality, size] of sizes) {
      for (const shot of shots) {
        for (let pair = 0; pair < pairs; pair++) {
          const out = path.join(dir, `${map}-${shot}-${quality}-${size}-${pair}.json`);
          const flags = [`--map ${map}`, `--shot ${shot}`, `--quality ${quality}`, `--size ${size}`, `--root ${lane}`, `--base ${base}`,
            `--order ${pair & 1 ? 'ba' : 'ab'}`, `--out ${out}`, ...(args.aa ? ['--aa'] : []), ...(args['same-root'] ? ['--same-root'] : [])];
          jobs.push(`node ${path.join(lane, '..', '_meta/gpu-run.mjs')} -- bash -c 'cd ${lane} && node tools/pieces-bench.mjs frame run ${flags.join(' ')}'`);
        }
      }
    }
  }
  console.log(`# ${jobs.length} jobs, each takes one gpu-run slot (3 machine-wide, 8 minute cap per job); judge: node tools/pieces-bench.mjs frame judge --dir ${dir}${args.aa ? '' : ' --aa-dir <A/A dir>'}`);
  console.log(jobs.join('\n'));
}

async function serveCapture(root) {
  const child = spawn(process.execPath, ['tools/capture-server.mjs'], { cwd: root, env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
  const port = await new Promise((resolve, reject) => {
    child.stdout.on('data', (data) => { const match = /listening on :(\d+)/.exec(data); if (match) resolve(match[1]); });
    child.on('exit', () => reject(new Error(`capture server exited (${root})`)));
  });
  return { child, origin: `http://127.0.0.1:${port}` };
}

async function frameRun(args) {
  for (const name of ['map', 'shot', 'quality', 'size']) if (!args[name]) throw new Error(`frame run needs --${name}`);
  const lane = path.resolve(args.root ?? TOOL_ROOT), base = resolveSides({ ...args, aa: false }).base;
  const [width, height] = args.size.split('x').map(Number);
  // A: the base tree (or, --same-root, the lane with ?pieces=0). B: the lane. --aa: B is the base tree too.
  const rootA = args['same-root'] ? lane : base, rootB = args.aa ? base : lane;
  const queryA = args['same-root'] ? '&pieces=0' : '', queryB = '';
  const { launchCdpSession } = await import(new URL(`file://${path.join(lane, 'tools/lib/cdp-session.mjs')}`).href);
  const servers = [], sessions = [];
  const evaluate = async (page, expression) => {
    const result = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, 300_000);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  const open = async (origin, query) => {
    const url = `${origin}/capture.html?map=${args.map}&shot=${args.shot}&quality=${args.quality}&probe=1${query}`;
    const session = await launchCdpSession(url, { width, height, softwareRendering: false, extraArgs: ['--use-angle=metal', '--enable-gpu'] });
    sessions.push(session);
    await session.page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await session.page.send('Page.navigate', { url });
    await sleep(500);
    for (let i = 0; ; i++) {
      if (await evaluate(session.page, `document.documentElement?.dataset.captureReady === 'true'`).catch(() => false)) break;
      if (i > 900) throw new Error(`not ready: ${url}`);
      await sleep(200);
    }
    await sleep(1500);
    return session;
  };
  try {
    const serverA = await serveCapture(rootA);
    servers.push(serverA);
    const serverB = rootB === rootA ? serverA : await serveCapture(rootB);
    if (serverB !== serverA) servers.push(serverB);
    const A = await open(serverA.origin, queryA), B = await open(serverB.origin, queryB);
    const [infoA, infoB] = [await evaluate(A.page, INFO), await evaluate(B.page, INFO)];
    for (let round = 0; round < 3; round++) { await evaluate(A.page, BATCH(30)); await evaluate(B.page, BATCH(30)); }
    const [renderA, renderB] = [await evaluate(A.page, RENDER), await evaluate(B.page, RENDER)];
    const times = { A: [], B: [] };
    for (let round = 0; round < 24; round++) {
      const swap = (round % 2 === 1) !== (args.order === 'ba');
      for (const [name, page] of swap ? [['B', B], ['A', A]] : [['A', A], ['B', B]]) times[name].push(await evaluate(page.page, BATCH(20)));
    }
    const diffs = times.A.map((value, i) => times.B[i] - value).sort((x, y) => x - y);
    const row = {
      map: args.map, shot: args.shot, quality: args.quality, size: args.size, aa: !!args.aa, sameRoot: !!args['same-root'], order: args.order ?? 'ab',
      gpu: infoA.gpu.replace(/^ANGLE \(Apple, ANGLE Metal Renderer: /, '').split(',')[0], buffer: infoA.buffer.join('x'),
      A: median(times.A), B: median(times.B), diff: median(diffs), diffQ: [diffs[6], diffs[18]], minA: Math.min(...times.A), minB: Math.min(...times.B),
      piecesA: infoA.pieces, piecesB: infoB.pieces, trianglesA: renderA.triangles, trianglesB: renderB.triangles, callsA: renderA.calls, callsB: renderB.calls,
    };
    console.log(JSON.stringify(row));
    if (args.out) { mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true }); writeFileSync(path.resolve(args.out), `${JSON.stringify(row)}\n`); }
  } finally {
    for (const session of sessions) await session.close().catch(() => {});
    for (const server of servers) server.child.kill();
  }
}

function frameJudge(args) {
  if (!args.dir) throw new Error('frame judge needs --dir <jobs>');
  const read = (dir) => readdirSync(path.resolve(dir)).filter((name) => name.endsWith('.json')).map((name) => JSON.parse(readFileSync(path.join(path.resolve(dir), name), 'utf8')));
  const group = (rows) => {
    const out = new Map();
    for (const row of rows) {
      const key = `${row.map}|${row.shot} ${row.quality} ${row.size}`;
      if (!out.has(key)) out.set(key, []);
      out.get(key).push(row);
    }
    return out;
  };
  const jobs = group(read(args.dir)), quiet = args['aa-dir'] ? group(read(args['aa-dir'])) : new Map();
  const aaRows = [];
  for (const [key, rows] of quiet) {
    const [map, name] = key.split('|');
    // The same names the A/B rows below carry: the table matches them on map and name.
    aaRows.push({ map, name: `${name} frame ms`, diff: median(rows.map((row) => row.diff)) });
    aaRows.push({ map, name: `${name} frame ratio`, diff: median(rows.map((row) => row.B / row.A)) });
  }
  const table = createTable({ aaRows });
  const refused = [];
  for (const [key, rows] of jobs) {
    const [map, name] = key.split('|');
    const budget = FRAME[rows[0].quality] ?? FRAME.high;
    const A = median(rows.map((row) => row.A)), B = median(rows.map((row) => row.B)), diff = median(rows.map((row) => row.diff));
    // A B page without pieces measures nothing of them (unless this is an A/A or a pieces-off job).
    const live = rows.every((row) => row.aa || row.piecesB?.cells > 0);
    if (!live) refused.push(name);
    const note = `${rows.length} pair(s), diffs ${rows.map((row) => row.diff.toFixed(2)).join(' ')}, pieces on the B page: ${
      rows[0].piecesB ? `${rows[0].piecesB.tier} ${rows[0].piecesB.cells} cells ${rows[0].piecesB.tris} tris` : 'none'}`;
    table.row(map, `${name} frame ms`, { unit: 'ms', base: A, lane: B, diff, limit: budget.ms, note, ok: live ? undefined : false });
    // info.render of one frame (identical in every job of the row): the triangle and draw call rows of plan G2.
    const first = rows[0];
    if (Number.isFinite(first.trianglesA)) {
      table.row(map, `${name} frame triangles`, { unit: 'tris', base: first.trianglesA, lane: first.trianglesB, limit: budget.tris,
        note: `plan: pieces <= +${budget.tris / 1000} k${budget.trisRatio ? ` and <= +${Math.round((budget.trisRatio - 1) * 100)} %` : ''}` });
      if (budget.trisRatio) table.row(map, `${name} frame triangles ratio`, { unit: 'tris', base: first.trianglesA, lane: first.trianglesB, limit: budget.trisRatio, on: 'ratio' });
      table.row(map, `${name} draw calls`, { unit: 'calls', base: first.callsA, lane: first.callsB, limit: 0, note: 'plan: +0' });
    }
    if (budget.ratio) table.row(map, `${name} frame ratio`, { unit: 'ms', base: A, lane: B, limit: budget.ratio, on: 'ratio', note: `plan: <= +${Math.round((budget.ratio - 1) * 100)} %` });
  }
  if (refused.length) console.log(`refused (the B page reported no mesh pieces): ${refused.join(', ')}`);
  table.finish(args, { tool: 'pieces-bench frame', dir: args.dir, jobs: [...jobs.values()].flat() });
}

async function frameMain(argv) {
  const [verb, ...rest] = argv;
  const args = parseArgs(rest, ['aa', 'same-root']);
  if (verb === 'plan') await framePlan(args);
  else if (verb === 'run') await frameRun(args);
  else if (verb === 'judge') frameJudge(args);
  else throw new Error('frame plan | run | judge');
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  if (process.argv[2] === '--worker') await serveWorker(workers);
  else if (process.argv[2] === 'frame') await frameMain(process.argv.slice(3));
  else await main();
}
