// Content and client cost of shaped cells on the Conquest maps
// (docs/voxel-shapes.md): shaped and distinct cells (per site), unchanged coarse
// data (V4 base hashes, distant shell, bot graph), the real chunk mesher on
// every flag's ring (triangles, geometry bytes, mesh times) and the client's
// shape memory, lane against a clean base checkout in the same session.
//
//   node tools/conquest-shapes-stats.mjs [--root <lane>] [--base <clean tree>]
//     [--map frontier|redrock|both] [--sections shapes,coarse,client,mesh]
//     [--tiers high,low] [--reps 3] [--aa] [--aa-file <out of an --aa run>] [--out <file.json>]
//
// Roots, A/A and exit code as in conquest-shapes-bench.mjs. Mesh rings are the
// streamed detail ring of the tier (HIGH radius 12 with edge shading, organic
// detail and shadow casting; LOW radius 8 plain) around each flag. Mesh times
// are per-chunk medians over `reps` fresh processes per side.
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  TOOL_ROOT, createTable, load, median, parseArgs, percentile, readAaRows, resolveSides, runWorker, serveWorker, usedBytes,
} from './conquest-shapes-bench.mjs';

const SELF = fileURLToPath(import.meta.url);

const CAPS = Object.freeze({ frontier: 14_000, redrock: 8_500, site: 3_200, distinct: 600 });
/** fnv1a of the unshaped V2 serialization (tools/atlastest.mjs). */
const COARSE_HASH = Object.freeze({ frontier: '2d3a3f6b', redrock: '7c47d30e' });
const TIERS = Object.freeze({
  high: { profile: 'high', edgeShading: true, organic: true, castShadows: true, triangles: 220_000 },
  low: { profile: 'low', edgeShading: false, organic: false, castShadows: false, triangles: 90_000 },
});
const MB = 1e6;

function fakeAtlas() {
  return { texture: () => null, faceTile: () => 0, tileRect: () => ({ u0: 0, u1: 1, v0: 0, v1: 1 }) };
}

function geometryTotals(group) {
  let triangles = 0, bytes = 0;
  const seen = new Set();
  group.traverse((object) => {
    const geometry = object.geometry;
    if (!geometry || seen.has(geometry)) return;
    seen.add(geometry);
    const count = geometry.index?.count ?? geometry.attributes.position?.count ?? 0;
    triangles += Math.min(count, geometry.drawRange.count) / 3;
    bytes += geometry.index?.array.byteLength ?? 0;
    for (const attribute of Object.values(geometry.attributes)) bytes += (attribute.data?.array ?? attribute.array).byteLength;
  });
  return { triangles, bytes };
}

const workers = {
  async shapes({ root, map }) {
    const [{ createStateApi }, { getMapDimensions }, generator] = await Promise.all([
      load(root, 'shared/world/state.js'), load(root, 'shared/world/dimensions.js'), load(root, `shared/world/${map}-sites/generate.js`)]);
    const generate = map === 'frontier' ? generator.generateFrontierV2Into : generator.generateRedrockInto;
    const { sx, sy, sz } = getMapDimensions(map);
    const blocks = new Uint8Array(sx * sy * sz), heights = new Int16Array(sx * sz);
    const state = createStateApi(blocks, heights, null, map);
    // The kit carries the shape pass report (shape-pass.js runShapeSites): cells per site module.
    const kit = generate(state, blocks, heights);
    const codes = new Set();
    let cells = 0;
    for (const [, shape] of state.shapeEntries?.() ?? []) { codes.add(shape.code); cells++; }
    const sites = Object.entries(kit?.shapes?.sites ?? {})
      .map(([name, site]) => ({ name, enabled: site.enabled, cells: site.cells.length, refused: site.refused }));
    return { cells, distinct: codes.size, sites, refused: kit?.shapes?.refused ?? 0 };
  },

  async coarse({ root, map }) {
    const [{ createMapState, getMapMeta }, serialize, THREE, { FarTerrain }, { renderDistanceProfile }, { SurfaceNav }, { fnv1a }] = await Promise.all([
      load(root, 'shared/worlddata.js'), load(root, 'shared/world/serialize.js'), load(root, 'public/js/vendor/three.module.js'),
      load(root, 'public/js/engine/far-terrain.js'), load(root, 'public/js/engine/render-distance.js'),
      load(root, 'server/bot-surface-nav.js'), load(TOOL_ROOT, 'tools/lib/assert.mjs')]);
    const state = createMapState(map), meta = getMapMeta(map);
    const { blocks, dimensions } = serialize.deserializeBlocks(state.serializeWorld());
    const profile = renderDistanceProfile(map, 'medium');
    const far = new FarTerrain(new THREE.Scene(), state.getBlock, dimensions,
      { step: profile.terrainStep, silhouetteStep: profile.silhouetteStep, groundHeight: meta.groundLevel });
    const nav = new SurfaceNav(state, state.meta.navigation).build();
    const view = (array) => fnv1a(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
    return {
      hash: fnv1a(serialize.serializeBlocks(blocks, dimensions)),
      quads: far.silhouette.stats.quads,
      nav: [nav.height, nav.flags, nav.edges, nav.component].map(view).join(' '),
    };
  },

  async client({ root, map }) {
    const [data, { KillcamTerrain }] = await Promise.all([
      load(root, 'shared/worlddata.js'), load(root, 'public/js/player/killcam-terrain.js')]);
    const state = data.createMapState(map);
    const frame = Uint8Array.from(state.mapFrame?.() ?? state.serializeWorld());
    const { sx, sz } = data.getMapMeta(map).dimensions;
    const before = await usedBytes();
    // The client's own steps (main.js): install the join frame, copy it for the killcam.
    data.deserializeWorld(frame, { mapId: map });
    const killcam = new KillcamTerrain(data.worldBlocks());
    // Touch every column, as streaming does, so per-column caches are counted.
    for (let cz = 0; cz < sz / 16; cz++) {
      for (let cx = 0; cx < sx / 16; cx++) {
        data.getBlock.shapesIn?.(cx, cz, () => {});
        killcam.getBlock.shapesIn?.(cx, cz, () => {});
      }
    }
    const bytes = await usedBytes() - before;
    return { bytes, held: killcam.blocks.length + frame.length };
  },

  async mesh({ root, map, tier }) {
    const settings = TIERS[tier];
    const [{ createMapState, getMapMeta }, THREE, { ChunkStore }, { renderDistanceProfile }, { boundaryRim }] = await Promise.all([
      load(root, 'shared/worlddata.js'), load(root, 'public/js/vendor/three.module.js'), load(root, 'public/js/engine/chunks.js'),
      load(root, 'public/js/engine/render-distance.js'), load(root, 'shared/world/boundary-rim.js')]);
    const state = createMapState(map), meta = getMapMeta(map);
    const detail = renderDistanceProfile(map, settings.profile).detail;
    const ring = (flag) => {
      const store = new ChunkStore(new THREE.Scene(), fakeAtlas(), state.getBlock, () => 0, meta.dimensions, {
        edgeShading: settings.edgeShading, mapId: map, streamRange: detail, rim: boundaryRim(map),
        castShadows: settings.castShadows, organic: settings.organic, shapeRadius: 2,
        shapeAt: state.getBlock.shapeAt ?? null, shapesIn: state.getBlock.shapesIn ?? null,
      });
      store.setViewPosition({ x: flag.x, y: flag.y + 1.6, z: flag.z }, { ensureNear: false });
      const times = [];
      for (const [cx, cz] of store.initialChunks()) {
        const start = performance.now();
        store.rebuildChunk(cx, cz);
        times.push(performance.now() - start);
      }
      const totals = geometryTotals(store.group);
      store.dispose();
      return { flag: flag.id, chunks: times.length, times, ...totals };
    };
    ring(meta.conquest.flags[0]); // warm-up, not counted
    return { radius: detail.initialRadius, rings: meta.conquest.flags.map(ring) };
  },
};

const SECTIONS = Object.freeze(['shapes', 'coarse', 'client', 'mesh']);

async function main() {
  const args = parseArgs(process.argv.slice(2), ['aa']);
  const sides = resolveSides(args);
  const sections = args.sections ? args.sections.split(',') : SECTIONS;
  const tiers = args.tiers ? args.tiers.split(',') : Object.keys(TIERS);
  for (const name of sections) if (!SECTIONS.includes(name)) throw new Error(`unknown section ${name}`);
  for (const name of tiers) if (!TIERS[name]) throw new Error(`unknown tier ${name}`);
  const reps = Number(args.reps ?? 3);
  const table = createTable({ aa: !!args.aa, aaRows: readAaRows(args['aa-file']) });
  const raw = {};
  console.log(`base ${sides.base}\nlane ${sides.lane}${args.aa ? ' (A/A)' : ''}`);
  const worker = (name, params) => runWorker(SELF, name, params);
  const both = async (name, params) => [await worker(name, { ...params, root: sides.base }), await worker(name, { ...params, root: sides.lane })];
  const paired = async (name, params, count) => {
    const out = [[], []];
    for (let i = 0; i < count; i++) {
      for (const side of i & 1 ? [1, 0] : [0, 1]) out[side].push(await worker(name, { ...params, root: side ? sides.lane : sides.base }));
    }
    return out;
  };

  for (const map of sides.maps) {
    const result = (raw[map] = {});
    const counts = await both('shapes', { map });
    result.shapes = counts;
    const [baseCount, laneCount] = counts;
    const shapes = laneCount.cells;
    console.log(`[${map}] ${shapes} shaped cells on the lane, ${laneCount.sites.length} shape site modules, ${laneCount.refused} refused writes`);
    if (sections.includes('shapes')) {
      table.row(map, 'shaped cells', { unit: 'cells', base: baseCount.cells, lane: shapes, limit: CAPS[map], on: 'lane' });
      table.row(map, 'distinct shapes', { unit: 'codes', base: baseCount.distinct, lane: laneCount.distinct, limit: CAPS.distinct, on: 'lane' });
      for (const site of laneCount.sites) {
        table.row(map, `site ${site.name}${site.enabled ? '' : ' (off)'}`, { unit: 'cells', lane: site.cells, limit: CAPS.site, on: 'lane' });
      }
      if (!laneCount.sites.length) {
        // The whole map bounds every one of its sites.
        table.row(map, 'one site', { unit: 'cells', lane: shapes, ok: shapes <= CAPS.site ? true : undefined,
          note: 'no shape pass report on the lane; the map total bounds each site' });
      }
    }
    if (sections.includes('coarse')) {
      const [base, lane] = await both('coarse', { map });
      result.coarse = { base, lane };
      table.row(map, 'coarse V2 hash', { base: base.hash, lane: lane.hash, ok: lane.hash === base.hash && lane.hash === COARSE_HASH[map],
        note: `pinned ${COARSE_HASH[map]}` });
      table.row(map, 'distant shell quads', { unit: 'quads', base: base.quads, lane: lane.quads, ok: lane.quads === base.quads });
      table.row(map, 'bot surface graph', { base: base.nav.split(' ')[0], lane: lane.nav.split(' ')[0], ok: lane.nav === base.nav,
        note: 'height, flags, edges and component arrays compared' });
    }
    if (sections.includes('client')) {
      const [base, lane] = await paired('client', { map }, 3);
      result.client = { base, lane };
      table.row(map, 'client decoded world + killcam', { unit: 'B', base: median(base.map((run) => run.bytes)),
        lane: median(lane.map((run) => run.bytes)), limit: 3 * MB, note: 'budget: the added bytes are the client shape data' });
    }
    if (!sections.includes('mesh')) continue;
    result.mesh = {};
    for (const tier of tiers) {
      const [base, lane] = await paired('mesh', { map, tier }, reps);
      const label = tier.toUpperCase();
      const flags = base[0].rings.map((ring, i) => {
        const pick = (runs) => ({
          ...runs[0].rings[i], times: runs[0].rings[i].times.map((_, c) => median(runs.map((run) => run.rings[i].times[c]))),
          stable: runs.every((run) => run.rings[i].triangles === runs[0].rings[i].triangles),
        });
        return { flag: ring.flag, base: pick(base), lane: pick(lane) };
      });
      result.mesh[tier] = flags.map(({ flag, base: a, lane: b }) => ({
        flag, chunks: a.chunks, triangles: [a.triangles, b.triangles], bytes: [a.bytes, b.bytes],
        ms: [a.times, b.times].map((times) => times.reduce((sum, ms) => sum + ms, 0)), stable: a.stable && b.stable,
      }));
      console.log(`[${map} ${label}] radius ${base[0].radius}; ${result.mesh[tier].map((ring) =>
        `${ring.flag} ${ring.chunks} chunks ${ring.triangles[0]}/${ring.triangles[1]} tris ${ring.ms[0].toFixed(0)}/${ring.ms[1].toFixed(0)} ms`).join(' | ')}`);
      const worst = (value) => flags.reduce((best, entry) => (value(entry) > value(best) ? entry : best));
      const more = worst((entry) => entry.lane.triangles - entry.base.triangles);
      table.row(map, `${label} ring triangles, worst flag`, { unit: 'tris', base: more.base.triangles, lane: more.lane.triangles,
        limit: TIERS[tier].triangles, note: `flag ${more.flag}; deterministic across reps: ${flags.every((entry) => entry.base.stable && entry.lane.stable)}` });
      if (tier === 'high') {
        const share = worst((entry) => entry.lane.triangles / entry.base.triangles);
        table.row(map, `${label} ring triangles, worst ratio`, { unit: 'tris', base: share.base.triangles, lane: share.lane.triangles,
          limit: 1.3, on: 'ratio', note: `flag ${share.flag}` });
        const bigger = worst((entry) => entry.lane.bytes - entry.base.bytes);
        table.row(map, `${label} ring geometry bytes, worst flag`, { unit: 'B', base: bigger.base.bytes, lane: bigger.lane.bytes,
          limit: 28 * MB, note: `flag ${bigger.flag}` });
      }
      if (!shapes) {
        const same = flags.every((entry) => entry.lane.triangles === entry.base.triangles);
        table.row(map, `${label} same triangles without shapes`, { unit: 'tris', ok: same,
          base: flags.reduce((sum, entry) => sum + entry.base.triangles, 0), lane: flags.reduce((sum, entry) => sum + entry.lane.triangles, 0),
          note: 'all five rings compared one by one' });
      }
      const times = (side) => flags.flatMap((entry) => entry[side].times);
      const total = (side) => times(side).reduce((sum, ms) => sum + ms, 0);
      table.row(map, `${label} mesh time, five rings`, { unit: 'ms', base: total('base'), lane: total('lane'), limit: 1.15, on: 'ratio' });
      table.row(map, `${label} mesh single chunk p95`, { unit: 'ms', base: percentile(times('base'), 0.95), lane: percentile(times('lane'), 0.95),
        limit: 1.2, on: 'ratio' });
    }
  }
  table.finish(args, { tool: 'conquest-shapes-stats', base: sides.base, lane: sides.lane, raw });
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  if (process.argv[2] === '--worker') await serveWorker(workers);
  else await main();
}
