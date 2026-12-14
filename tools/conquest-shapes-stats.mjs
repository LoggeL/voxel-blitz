// Content and client cost of shaped cells and mesh pieces on the Conquest maps
// (docs/voxel-shapes.md, bldg-study plan section 5): shaped and distinct cells
// (per site), unchanged coarse data (V4 base hashes, distant shell, bot graph),
// the real chunk mesher on every flag's ring (triangles, draw-call proxy,
// geometry bytes, vertex hash, mesh times) and the client's shape memory, lane
// against a clean base checkout in the same session.
//
//   node tools/conquest-shapes-stats.mjs [--root <lane>] [--base <clean tree>] [--unshaped <tree|none>]
//     [--map frontier|redrock|both] [--sections shapes,coarse,client,mesh]
//     [--tiers high,low] [--reps 3] [--pieces auto|on|off] [--aa] [--aa-file <out of an --aa run>] [--out <file.json>]
//
// Roots, A/A and exit code as in conquest-shapes-bench.mjs: --base is the A/B
// base (default: a sibling `bldg-base`), --unshaped the main tree without
// Conquest shapes (default: a sibling `cqgrid-base`), against which the whole
// package (shapes + pieces) is budgeted: HIGH +220 k triangles and +30 %.
// Mesh pieces: the lane's pieces are built per tier like the game does
// (GRAPHICS_PROFILES[tier].meshPieces: 'full' on HIGH, 'planes' on LOW) and
// handed to the ChunkStore; --pieces off leaves them out, which must give the
// base's triangle counts and vertex hash on every ring when the shapes are the
// same ("same ... pieces off" rows). `auto` builds them when the lane has the
// module. The base and the unshaped tree never get pieces. Mesh rings are the
// streamed detail ring of the tier (HIGH radius 12 with edge shading, organic
// detail and shadow casting; LOW radius 8 plain) around each flag; "draw
// calls" are the non-empty chunk meshes of the ring. Mesh times are per-chunk
// medians over `reps` fresh processes per side. The unshaped tree also lacks
// the smooth ground and the foliage of the lane, so its rows include them.
// Join time and frame time are not node rows: conquest-join-profile.mjs and
// `pieces-bench.mjs frame`.
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  TOOL_ROOT, createTable, load, median, parseArgs, percentile, readAaRows, resolveSides, runWorker, serveWorker, usedBytes,
} from './conquest-shapes-bench.mjs';

import { SHAPE_CAPS } from '../shared/world/shape-pass.js';

const SELF = fileURLToPath(import.meta.url);
const MB = 1e6;

/** Authoring shape caps (sourced from shared/world/shape-pass.js SHAPE_CAPS). */
const CAPS = Object.freeze({
  frontier: SHAPE_CAPS.maps.frontier,
  redrock: SHAPE_CAPS.maps.redrock,
  fjord: SHAPE_CAPS.maps.fjord,
  site: SHAPE_CAPS.site,
  siteByMap: SHAPE_CAPS.siteByMap,
  distinct: SHAPE_CAPS.distinct,
  distinctByMap: SHAPE_CAPS.distinctByMap,
});
/** fnv1a of the unshaped V2 serialization (tools/atlastest.mjs). */
const COARSE_HASH = Object.freeze({ frontier: '2d3a3f6b', redrock: '7c47d30e', fjord: '386ffede' });
/**
 * `pieces`: the piece detail when the profile has no meshPieces knob. `piecesTris`/`piecesBytes`: what the pieces may add
 * to the base ring (plan G2); `shapeTris`/`shapeRatio`/`shapeBytes`: what shapes and pieces together may add to the unshaped tree.
 */
export const TIERS = Object.freeze({
  high: { profile: 'high', edgeShading: true, organic: true, castShadows: true, pieces: 'full',
    piecesTris: 100_000, piecesRatio: 1.09, piecesBytes: 12 * MB, shapeTris: 220_000, shapeRatio: 1.3, shapeBytes: 28 * MB },
  low: { profile: 'low', edgeShading: false, organic: false, castShadows: false, pieces: 'planes',
    piecesTris: 30_000, piecesRatio: null, piecesBytes: null, shapeTris: 90_000, shapeRatio: null, shapeBytes: null },
});
export const BATTLEFIELDS = Object.freeze(['frontier', 'redrock', 'fjord']);

export function fakeAtlas() {
  return { texture: () => null, faceTile: () => 0, tileRect: () => ({ u0: 0, u1: 1, v0: 0, v1: 1 }) };
}

/** Triangles, bytes, non-empty meshes (the draw calls) and a vertex hash of everything a ring draws. */
export function geometryTotals(group) {
  let triangles = 0, bytes = 0, meshes = 0, hash = 0x811c9dc5 | 0;
  const seen = new Set();
  const mix = (array) => {
    const aligned = array.byteOffset % 4 === 0;
    const words = aligned ? new Uint32Array(array.buffer, array.byteOffset, array.byteLength >> 2) : null;
    let from = 0;
    if (words) {
      for (let i = 0; i < words.length; i++) hash = Math.imul(hash ^ words[i], 16777619);
      from = words.length * 4;
    }
    const raw = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    for (let i = from; i < raw.length; i++) hash = Math.imul(hash ^ raw[i], 16777619);
  };
  group.traverse((object) => {
    const geometry = object.geometry;
    if (!geometry || seen.has(geometry)) return;
    seen.add(geometry);
    const count = Math.min(geometry.index?.count ?? geometry.attributes.position?.count ?? 0, geometry.drawRange.count);
    triangles += count / 3;
    if (object.isMesh && count > 0) meshes++;
    if (geometry.index) { bytes += geometry.index.array.byteLength; mix(geometry.index.array); }
    for (const name of Object.keys(geometry.attributes).sort()) {
      const array = geometry.attributes[name].data?.array ?? geometry.attributes[name].array;
      bytes += array.byteLength;
      mix(array);
    }
  });
  return { triangles, bytes, meshes, hash: (hash >>> 0).toString(16).padStart(8, '0') };
}

/** A ChunkStore with the options of a tier's streamed detail ring (the mesh worker's and pieces-bench's). */
export function ringStore({ THREE, ChunkStore, boundaryRim }, state, meta, map, settings, detail, meshPieces = null) {
  return new ChunkStore(new THREE.Scene(), fakeAtlas(), state.getBlock, () => 0, meta.dimensions, {
    edgeShading: settings.edgeShading, mapId: map, streamRange: detail, rim: boundaryRim(map),
    castShadows: settings.castShadows, organic: settings.organic, shapeRadius: 2,
    shapeAt: state.getBlock.shapeAt ?? null, shapesIn: state.getBlock.shapesIn ?? null, meshPieces,
  });
}

/** The piece detail the game draws on this tier ('full' | 'planes' | false): the profile's knob, else the tool's default. */
async function pieceDetail(root, settings) {
  try {
    const { GRAPHICS_PROFILES } = await load(root, 'public/js/engine/graphics-quality.js');
    const knob = GRAPHICS_PROFILES?.[settings.profile]?.meshPieces;
    if (knob !== undefined) return knob === 'full' || knob === 'planes' ? knob : false;
  } catch { /* no profile: the tool's default */ }
  return settings.pieces;
}

/** Builds the lane's pieces for a map and tier; null when the module, the map or the tier has none. */
export async function buildPieces(root, state, map, settings) {
  if (!BATTLEFIELDS.includes(map)) return null;
  const tier = await pieceDetail(root, settings);
  if (!tier) return null;
  let module;
  try { module = await load(root, 'public/js/engine/mesh-pieces/index.js'); } catch { return null; }
  if (typeof module.buildMeshPieces !== 'function') return null;
  const start = performance.now();
  const pieces = module.buildMeshPieces(state, map, { tier });
  return { pieces, tier, ms: performance.now() - start };
}

const workers = {
  async shapes({ root, map }) {
    const [{ createStateApi }, { getMapDimensions }, generator, { fnv1a }] = await Promise.all([
      load(root, 'shared/world/state.js'), load(root, 'shared/world/dimensions.js'), load(root, `shared/world/${map}-sites/generate.js`),
      load(TOOL_ROOT, 'tools/lib/assert.mjs')]);
    const generate = map === 'frontier' ? generator.generateFrontierV2Into
      : map === 'redrock' ? generator.generateRedrockInto : generator.generateFjordInto;
    const { sx, sy, sz } = getMapDimensions(map);
    const blocks = new Uint8Array(sx * sy * sz), heights = new Int16Array(sx * sz);
    const state = createStateApi(blocks, heights, null, map);
    // The kit carries the shape pass report (shape-pass.js runShapeSites): cells per site module.
    const kit = generate(state, blocks, heights);
    const codes = new Set(), pairs = [];
    let cells = 0;
    for (const [index, shape] of state.shapeEntries?.() ?? []) { codes.add(shape.code); pairs.push(`${index}:${shape.code}`); cells++; }
    // Same digest = same shaped cells and shapes: what makes "pieces off" comparable to the base.
    const digest = fnv1a(Buffer.from(pairs.sort().join(',')));
    const sites = Object.entries(kit?.shapes?.sites ?? {})
      .map(([name, site]) => ({ name, enabled: site.enabled, cells: site.cells.length, refused: site.refused }));
    return { cells, distinct: codes.size, sites, refused: kit?.shapes?.refused ?? 0, digest };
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
    const start = performance.now();
    data.deserializeWorld(frame, { mapId: map });
    const decodeMs = performance.now() - start;
    const killcam = new KillcamTerrain(data.worldBlocks());
    // Touch every column, as streaming does, so per-column caches are counted.
    for (let cz = 0; cz < sz / 16; cz++) {
      for (let cx = 0; cx < sx / 16; cx++) {
        data.getBlock.shapesIn?.(cx, cz, () => {});
        killcam.getBlock.shapesIn?.(cx, cz, () => {});
      }
    }
    const bytes = await usedBytes() - before;
    return { bytes, held: killcam.blocks.length + frame.length, decodeMs };
  },

  async mesh({ root, map, tier, pieces: mode }) {
    const settings = TIERS[tier];
    const [{ createMapState, getMapMeta }, THREE, { ChunkStore }, { renderDistanceProfile }, { boundaryRim }] = await Promise.all([
      load(root, 'shared/worlddata.js'), load(root, 'public/js/vendor/three.module.js'), load(root, 'public/js/engine/chunks.js'),
      load(root, 'public/js/engine/render-distance.js'), load(root, 'shared/world/boundary-rim.js')]);
    const state = createMapState(map), meta = getMapMeta(map);
    const detail = renderDistanceProfile(map, settings.profile).detail;
    const built = mode === 'on' ? await buildPieces(root, state, map, settings) : null;
    const meshPieces = built?.pieces ?? null;
    const ring = (flag) => {
      const store = ringStore({ THREE, ChunkStore, boundaryRim }, state, meta, map, settings, detail, meshPieces);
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
    const stats = meshPieces?.stats;
    return {
      radius: detail.initialRadius,
      pieces: built ? { tier: built.tier, ms: built.ms, cells: stats?.cells ?? null, tris: stats?.tris ?? null } : null,
      rings: meta.conquest.flags.map(ring),
    };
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
  const piecesArg = args.pieces ?? 'auto';
  if (!['auto', 'on', 'off'].includes(piecesArg)) throw new Error(`--pieces auto|on|off, not ${piecesArg}`);
  // A/A: both sides are the base, which never builds pieces.
  const piecesOn = piecesArg !== 'off' && !args.aa;
  const reps = Number(args.reps ?? 3);
  const table = createTable({ aa: !!args.aa, aaRows: readAaRows(args['aa-file']) });
  const raw = {};
  console.log(`base ${sides.base}\nlane ${sides.lane}${args.aa ? ' (A/A)' : ''}${sides.unshaped ? `\nunshaped ${sides.unshaped}` : ''}\nmesh pieces on the lane: ${
    args.aa ? 'none (A/A)' : piecesArg}`);
  const worker = (name, params) => runWorker(SELF, name, params);
  const both = async (name, params) => [await worker(name, { ...params, root: sides.base }), await worker(name, { ...params, root: sides.lane })];
  /** `count` alternating base/lane runs; `params` may depend on the side (0 base, 1 lane). */
  const paired = async (name, params, count) => {
    const out = [[], []];
    for (let i = 0; i < count; i++) {
      for (const side of i & 1 ? [1, 0] : [0, 1]) {
        const own = typeof params === 'function' ? params(side) : params;
        out[side].push(await worker(name, { ...own, root: side ? sides.lane : sides.base }));
      }
    }
    return out;
  };

  for (const map of sides.maps) {
    const result = (raw[map] = {});
    const counts = await both('shapes', { map });
    result.shapes = counts;
    const [baseCount, laneCount] = counts;
    const shapes = laneCount.cells;
    // Equal shaped cells and shapes: without pieces the lane must draw what the base draws.
    const sameShapes = laneCount.digest === baseCount.digest;
    console.log(`[${map}] ${shapes} shaped cells on the lane (base ${baseCount.cells}), ${laneCount.sites.length} shape site modules, ${laneCount.refused} refused writes`);
    if (sections.includes('shapes')) {
      table.row(map, 'shaped cells', { unit: 'cells', base: baseCount.cells, lane: shapes, limit: CAPS[map], on: 'lane',
        note: `plan cap ${CAPS[map]} (decision 3; cqgrid's was ${map === 'frontier' ? '14,000' : '8,500'})` });
      const distinctCap = CAPS.distinctByMap?.[map] ?? CAPS.distinct;
      const siteCap = CAPS.siteByMap?.[map] ?? CAPS.site;
      table.row(map, 'distinct shapes', { unit: 'codes', base: baseCount.distinct, lane: laneCount.distinct, limit: distinctCap, on: 'lane' });
      for (const site of laneCount.sites) {
        table.row(map, `site ${site.name}${site.enabled ? '' : ' (off)'}`, { unit: 'cells', lane: site.cells, limit: siteCap, on: 'lane' });
      }
      if (!laneCount.sites.length) {
        // The whole map bounds every one of its sites.
        table.row(map, 'one site', { unit: 'cells', lane: shapes, ok: shapes <= siteCap ? true : undefined,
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
      table.row(map, 'client frame decode', { unit: 'ms', base: median(base.map((run) => run.decodeMs)), lane: median(lane.map((run) => run.decodeMs)),
        note: 'information: deserializeWorld of the join frame (the join time budget is conquest-join-profile.mjs)' });
    }
    if (!sections.includes('mesh')) continue;
    result.mesh = {};
    for (const tier of tiers) {
      const settings = TIERS[tier];
      const [base, lane] = await paired('mesh', (side) => ({ map, tier, pieces: side && piecesOn ? 'on' : 'off' }), reps);
      // The same ring of the unshaped tree: deterministic, so one run.
      const unshaped = sides.unshaped && sections.includes('mesh') ? await worker('mesh', { root: sides.unshaped, map, tier, pieces: 'off' }) : null;
      const label = tier.toUpperCase();
      const flags = base[0].rings.map((ring, i) => {
        const pick = (runs) => ({
          ...runs[0].rings[i], times: runs[0].rings[i].times.map((_, c) => median(runs.map((run) => run.rings[i].times[c]))),
          stable: runs.every((run) => run.rings[i].triangles === runs[0].rings[i].triangles && run.rings[i].hash === runs[0].rings[i].hash),
        });
        return { flag: ring.flag, base: pick(base), lane: pick(lane), unshaped: unshaped?.rings[i] ?? null };
      });
      const piecesBuilt = lane[0].pieces;
      result.mesh[tier] = {
        pieces: piecesBuilt,
        rings: flags.map(({ flag, base: a, lane: b, unshaped: u }) => ({
          flag, chunks: a.chunks, triangles: [a.triangles, b.triangles, u?.triangles ?? null], bytes: [a.bytes, b.bytes, u?.bytes ?? null],
          meshes: [a.meshes, b.meshes, u?.meshes ?? null], hash: [a.hash, b.hash, u?.hash ?? null],
          ms: [a.times, b.times].map((times) => times.reduce((sum, ms) => sum + ms, 0)), stable: a.stable && b.stable,
        })),
      };
      console.log(`[${map} ${label}] radius ${base[0].radius}; pieces ${piecesBuilt ? `${piecesBuilt.tier} (${piecesBuilt.cells} cells, ${piecesBuilt.tris} tris, built in ${piecesBuilt.ms.toFixed(0)} ms)` : 'none'}; ${
        result.mesh[tier].rings.map((ring) =>
          `${ring.flag} ${ring.chunks} chunks ${ring.triangles[0]}/${ring.triangles[1]} tris ${ring.ms[0].toFixed(0)}/${ring.ms[1].toFixed(0)} ms`).join(' | ')}`);
      const worst = (value) => flags.reduce((best, entry) => (value(entry) > value(best) ? entry : best));
      const stable = flags.every((entry) => entry.base.stable && entry.lane.stable);
      const more = worst((entry) => entry.lane.triangles - entry.base.triangles);
      table.row(map, `${label} ring triangles, worst flag`, { unit: 'tris', base: more.base.triangles, lane: more.lane.triangles,
        limit: settings.piecesTris, note: `flag ${more.flag}; deterministic across reps: ${stable}; plan: pieces <= +${settings.piecesTris / 1000} k${settings.piecesRatio ? ` and <= +${Math.round((settings.piecesRatio - 1) * 100)} %` : ''}` });
      if (settings.piecesRatio) {
        const share = worst((entry) => entry.lane.triangles / entry.base.triangles);
        table.row(map, `${label} ring triangles, worst ratio`, { unit: 'tris', base: share.base.triangles, lane: share.lane.triangles,
          limit: settings.piecesRatio, on: 'ratio', note: `flag ${share.flag}` });
      }
      const calls = worst((entry) => entry.lane.meshes - entry.base.meshes);
      table.row(map, `${label} ring draw calls, worst flag`, { unit: 'meshes', base: calls.base.meshes, lane: calls.lane.meshes, limit: 0,
        note: `flag ${calls.flag}; non-empty chunk meshes of the ring, pieces add none by design` });
      const bigger = worst((entry) => entry.lane.bytes - entry.base.bytes);
      table.row(map, `${label} ring geometry bytes, worst flag`, { unit: 'B', base: bigger.base.bytes, lane: bigger.lane.bytes,
        limit: settings.piecesBytes, note: `flag ${bigger.flag}${settings.piecesBytes ? '' : '; no LOW budget in the plan'}` });
      if (unshaped) {
        // The unshaped tree is release 23ff517b: shapes, pieces, smooth ground and foliage together.
        const total = worst((entry) => entry.lane.triangles - entry.unshaped.triangles);
        table.row(map, `${label} ring triangles vs unshaped, worst flag`, { unit: 'tris', base: total.unshaped.triangles, lane: total.lane.triangles,
          limit: settings.shapeTris, note: `flag ${total.flag}; shapes, pieces, smooth ground and foliage against the unshaped main tree` });
        if (settings.shapeRatio) {
          const ratio = worst((entry) => entry.lane.triangles / entry.unshaped.triangles);
          table.row(map, `${label} ring triangles vs unshaped, worst ratio`, { unit: 'tris', base: ratio.unshaped.triangles, lane: ratio.lane.triangles,
            limit: settings.shapeRatio, on: 'ratio', note: `flag ${ratio.flag}` });
          const heavy = worst((entry) => entry.lane.bytes - entry.unshaped.bytes);
          table.row(map, `${label} ring geometry bytes vs unshaped, worst flag`, { unit: 'B', base: heavy.unshaped.bytes, lane: heavy.lane.bytes,
            limit: settings.shapeBytes, note: `flag ${heavy.flag}` });
        }
      }
      // Without pieces (and with the base's shapes) the ring must come out vertex for vertex as the base's.
      const hashes = flags.filter((entry) => entry.lane.hash !== entry.base.hash).map((entry) => entry.flag);
      const same = flags.every((entry) => entry.lane.triangles === entry.base.triangles);
      if (!piecesBuilt && sameShapes) {
        table.row(map, `${label} same triangles, pieces off`, { unit: 'tris', ok: same,
          base: flags.reduce((sum, entry) => sum + entry.base.triangles, 0), lane: flags.reduce((sum, entry) => sum + entry.lane.triangles, 0),
          note: 'all five rings compared one by one' });
        table.row(map, `${label} same vertex hash, pieces off`, { ok: !hashes.length && stable, base: flags[0].base.hash, lane: flags[0].lane.hash,
          note: `${hashes.length ? `rings that differ: ${hashes.join(', ')}` : 'all five rings hashed (positions, normals, uvs, layers, index)'}; stable across reps: ${stable}` });
      } else {
        table.row(map, `${label} rings changed by the lane`, { unit: 'rings', base: 0, lane: hashes.length,
          note: `${hashes.length ? hashes.join(', ') : 'none'}; ${piecesBuilt ? 'pieces on' : 'pieces off but the shaped cells differ from the base'}` });
      }
      const times = (side) => flags.flatMap((entry) => entry[side].times);
      const total = (side) => times(side).reduce((sum, ms) => sum + ms, 0);
      table.row(map, `${label} mesh time, five rings`, { unit: 'ms', base: total('base'), lane: total('lane'), limit: 1.15, on: 'ratio' });
      table.row(map, `${label} mesh single chunk p95`, { unit: 'ms', base: percentile(times('base'), 0.95), lane: percentile(times('lane'), 0.95),
        limit: 1.2, on: 'ratio' });
    }
  }
  table.finish(args, { tool: 'conquest-shapes-stats', base: sides.base, lane: sides.lane, unshaped: sides.unshaped, pieces: piecesOn, raw });
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  if (process.argv[2] === '--worker') await serveWorker(workers);
  else await main();
}
