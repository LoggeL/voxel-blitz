// Server-side and join cost of shaped cells on the Conquest maps
// (docs/voxel-shapes.md, bldg-study plan section 5): join payload, map cache,
// room memory, creation time, largest rematch message, a paired movement/ray
// microbenchmark and the 16-bot server tick, lane against a clean base
// checkout in the same session. Mesh pieces are render-only, so nothing here
// changes with them (by construction); the rows catch the twin shapes.
//
//   node tools/conquest-shapes-bench.mjs [--root <lane>] [--base <clean tree>] [--unshaped <tree|none>]
//     [--map frontier|redrock|both] [--sections payload,rematch,memory,create,micro,tick]
//     [--pairs 3] [--seconds 60] [--aa] [--aa-file <out of an --aa run>] [--out <file.json>]
//
// --root defaults to this checkout, --base (the A/B base for every row) to a
// sibling `bldg-base`, else `cqgrid-base`. --unshaped is the main tree without
// any Conquest shapes (default: a sibling `cqgrid-base`): the join payload
// rows are budgeted against it (the cqgrid rows: Frontier +150 / +60 KB raw /
// deflate, Redrock +90 / +35 KB) and the plan-content projection rows use it.
// --aa runs base against base (noise): save it with --out and pass it as
// --aa-file to the A/B run, which then marks a row `inconclusive` when the A/A
// difference is more than half its budget. Every measurement runs in its own
// child process; A and B alternate. Exit code 1 when a row is FAIL. One map
// with all sections takes a few minutes. Mesh, shape-count and client rows:
// conquest-shapes-stats.mjs; mesh piece rows: pieces-bench.mjs.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const SELF = fileURLToPath(import.meta.url);
export const TOOL_ROOT = path.resolve(path.dirname(SELF), '..');
export const MAPS = Object.freeze(['frontier', 'redrock']);
const MARK = '@@RESULT ';

export const load = (root, file) => import(pathToFileURL(path.join(root, file)).href);

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b), mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
export const percentile = (values, share) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
};

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `--name value` and bare `--flag` pairs. */
export function parseArgs(argv, flags = []) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].replace(/^--/, '');
    if (!argv[i].startsWith('--')) throw new Error(`unknown argument ${argv[i]}`);
    if (flags.includes(name)) args[name] = true;
    else {
      if (argv[i + 1] === undefined) throw new Error(`--${name} needs a value`);
      args[name] = argv[++i];
    }
  }
  return args;
}

/**
 * Lane, base, unshaped reference and map choice shared by the shaped-cell and
 * mesh piece tools. `base` is the A/B base (same tree without the change),
 * `unshaped` the main tree without any Conquest shapes (null when absent, or
 * in A/A mode, where only the noise of the base is measured).
 */
export function resolveSides(args) {
  const lane = path.resolve(args.root ?? TOOL_ROOT);
  const sibling = (name) => path.resolve(TOOL_ROOT, '..', name);
  const base = args.base ? path.resolve(args.base) : ['bldg-base', 'cqgrid-base'].map(sibling).find((dir) => existsSync(dir)) ?? null;
  if (!base) throw new Error('no clean base tree: pass --base <dir>');
  const unshapedDir = args.unshaped === 'none' ? null : args.unshaped ? path.resolve(args.unshaped)
    : existsSync(sibling('cqgrid-base')) ? sibling('cqgrid-base') : null;
  const unshaped = unshapedDir && unshapedDir !== base && !args.aa ? unshapedDir : null;
  for (const root of [lane, base, unshaped].filter(Boolean)) {
    if (!existsSync(path.join(root, 'shared/world/templates.js'))) throw new Error(`not a game tree: ${root}`);
  }
  const map = args.map ?? 'both';
  if (map !== 'both' && !MAPS.includes(map)) throw new Error(`unknown map ${map}`);
  // A/A: both sides are the base.
  return { base, lane: args.aa ? base : lane, unshaped, maps: map === 'both' ? MAPS : [map] };
}

/** One measurement in a fresh process of `tool`: its `--worker` branch prints the result. */
export function runWorker(tool, name, params, nodeArgs = ['--expose-gc']) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...nodeArgs, tool, '--worker', name, JSON.stringify(params)],
      { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    child.stdout.on('data', (data) => { out += data; });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      const line = out.split('\n').find((entry) => entry.startsWith(MARK));
      if (code !== 0 || !line) reject(new Error(`worker ${name} failed (${signal ?? code}) ${JSON.stringify(params)}`));
      else resolve(JSON.parse(line.slice(MARK.length)));
    });
  });
}

export async function serveWorker(workers) {
  const [, name, json] = process.argv.slice(2);
  const result = await workers[name](JSON.parse(json));
  process.stdout.write(`${MARK}${JSON.stringify(result)}\n`, () => process.exit(0));
}

/** Heap plus array buffers after full collections (needs --expose-gc). */
export async function usedBytes() {
  for (let i = 0; i < 4; i++) { globalThis.gc(); await new Promise((resolve) => setImmediate(resolve)); }
  const usage = process.memoryUsage();
  return usage.heapUsed + usage.arrayBuffers;
}

// ------------------------------------------------------------ result rows

const round = (value) => (!Number.isFinite(value) ? value
  : Math.abs(value) >= 1000 ? Math.round(value) : +value.toFixed(3));

/**
 * A budget table. `row(map, name, {unit, base, lane, limit, on, ok, note})`
 * judges against `limit` by `on`: 'diff' (lane - base, the default), 'ratio'
 * (lane / base) or 'lane' (the lane value itself). `ok` decides a yes/no row;
 * a row with neither is information. `aaRows` are the rows of an A/A run.
 */
export function createTable({ aa = false, aaRows = [] } = {}) {
  const rows = [];
  const noise = new Map(aaRows.map((entry) => [`${entry.map}|${entry.name}`, entry]));
  return {
    rows,
    row(map, name, { unit = '', base = null, lane = null, limit = null, on = 'diff', diff, strict = false, ok, note = '' } = {}) {
      const numbers = typeof base === 'number' && typeof lane === 'number';
      const delta = diff ?? (numbers ? (on === 'ratio' ? lane / base : lane - base) : null);
      const judged = on === 'lane' ? lane : delta;
      // How far a comparison may move on noise alone: half of what it allows.
      const noisy = (value) => Math.abs(on === 'ratio' ? value - 1 : value) > (on === 'ratio' ? limit - 1 : limit) / 2;
      let verdict = 'info';
      if (ok !== undefined) verdict = ok ? 'pass' : 'FAIL';
      else if (limit !== null) {
        verdict = !Number.isFinite(judged) ? 'inconclusive' : (strict ? judged < limit : judged <= limit) ? 'pass' : 'FAIL';
        const same = noise.get(`${map}|${name}`);
        if (on !== 'lane' && same && noisy(same.diff)) verdict = 'inconclusive';
        // An A/A run judges only the noise floor.
        if (aa && on !== 'lane') verdict = noisy(delta) ? 'noisy' : 'quiet';
      }
      const entry = { map, name, unit, base, lane, diff: delta, limit, on, verdict, note };
      rows.push(entry);
      return entry;
    },
    print() {
      const text = (value) => (value === null || value === undefined ? '-' : typeof value === 'number' ? String(round(value)) : String(value));
      const table = [['map', 'row', 'unit', 'base', aa ? 'base again' : 'lane', 'diff', 'budget', 'verdict'],
        ...rows.map((r) => [r.map, r.name, r.unit, text(r.base), text(r.lane), text(r.diff),
          r.limit === null ? '-' : `${{ lane: 'lane ', ratio: 'x', diff: '+' }[r.on]}<= ${text(r.limit)}`, r.verdict])];
      const widths = table[0].map((_, i) => Math.max(...table.map((line) => line[i].length)));
      for (const line of table) console.log(line.map((cell, i) => cell.padEnd(widths[i])).join('  ').trimEnd());
      for (const r of rows) if (r.note) console.log(`note ${r.map} ${r.name}: ${r.note}`);
      const count = (verdict) => rows.filter((r) => r.verdict === verdict).length;
      console.log(`${rows.length} rows: ${count('pass')} pass, ${count('FAIL')} FAIL, ${count('inconclusive')} inconclusive, ${count('info')} info${
        aa ? `, ${count('quiet')} quiet, ${count('noisy')} noisy` : ''}`);
    },
    finish(args, extra) {
      this.print();
      if (args.out) writeFileSync(path.resolve(args.out), `${JSON.stringify({ ...extra, aa, rows }, null, 2)}\n`);
      if (rows.some((r) => r.verdict === 'FAIL')) process.exitCode = 1;
    },
  };
}

export const readAaRows = (file) => (file ? JSON.parse(readFileSync(path.resolve(file), 'utf8')).rows : []);

// ------------------------------------------------------------ workers

/** A Conquest room on a fresh state of `map` from the tree at `root`. */
async function rooms(root) {
  const [world, game, admission] = await Promise.all([
    load(root, 'shared/worlddata.js'), load(root, 'server/game.js'), load(root, 'server/protocol/admission.js')]);
  const create = (map, broadcast = () => {}) => {
    const state = world.createMapState(map);
    const meta = world.getMapMeta(map);
    return { state, meta, game: new game.GameEngine({ mode: 'conquest', world: state, mapMeta: meta, broadcast }) };
  };
  return { ...world, TICK_MS: admission.TICK_MS, create };
}

/** The same match for both sides: bot dice, weather seed and the engine clock. */
function clockSeed(seed) {
  const random = mulberry32(seed);
  Math.random = random;
  // server/modes/conquest/weather.js draws its seed from here.
  globalThis.crypto.getRandomValues = (cells) => {
    for (let i = 0; i < cells.length; i++) cells[i] = Math.floor(random() * 2 ** (8 * cells.BYTES_PER_ELEMENT));
    return cells;
  };
  Date.now = () => 1_800_000_000_000;
}

const workers = {
  async payload({ root, map }) {
    const { createMapState } = await load(root, 'shared/worlddata.js');
    const state = createMapState(map);
    const template = state.serializeWorld();
    // What a first join downloads (lobby.js mapFrameFor, nothing cached).
    const frame = state.mapFrame?.() ?? template;
    const out = {
      template: template.byteLength, raw: frame.byteLength,
      deflate: deflateRawSync(frame, { level: 1, memLevel: 8, windowBits: 15 }).length,
      shapes: state.shapeCount ?? 0,
    };
    // The shape section alone (serialize.js): 2 + table (2 + bytes per distinct shape) + 4 + 6 per cell.
    if (out.shapes) {
      const { encodeShapeSection } = await load(root, 'shared/world/serialize.js');
      const section = encodeShapeSection(state.shapeEntries());
      const distinct = new Set([...state.shapeEntries()].map(([, shape]) => shape.code)).size;
      out.section = { bytes: section.byteLength, distinct, tableBytes: section.byteLength - 6 - 6 * out.shapes,
        deflate: deflateRawSync(section, { level: 1, memLevel: 8, windowBits: 15 }).length };
    }
    return out;
  },

  async rematch({ root, map }) {
    clockSeed(7);
    const api = await rooms(root);
    const [{ serializeTick }, blocks] = await Promise.all([load(root, 'server/protocol/snapshot.js'), load(root, 'shared/world/blocks.js')]);
    let tick = null;
    const { state, meta, game } = api.create(map, (next) => { tick = next; });
    const { sx, sz } = meta.dimensions;
    game.step(api.TICK_MS);
    // Every shaped cell, then a heavy match's worth of built and ground cells:
    // from 2 m under each flag's floor upward, out to twice its radius.
    const cells = new Set();
    for (const [index] of state.shapeEntries?.() ?? []) cells.add(index);
    const shaped = cells.size;
    for (const flag of meta.conquest.flags) {
      const reach = flag.radius * 2;
      for (let z = Math.floor(flag.z - reach); z <= flag.z + reach; z++) {
        for (let x = Math.floor(flag.x - reach); x <= flag.x + reach; x++) {
          if (Math.hypot(x + 0.5 - flag.x, z + 0.5 - flag.z) > reach) continue;
          for (let y = Math.floor(flag.y) - 2; y < meta.dimensions.sy; y++) {
            const id = state.getBlock(x, y, z);
            if (id !== blocks.AIR && id !== blocks.BEDROCK) cells.add((y * sz + z) * sx + x);
          }
        }
      }
    }
    for (const i of cells) {
      const x = i % sx, z = Math.floor(i / sx) % sz, y = Math.floor(i / (sx * sz));
      state.setBlock(x, y, z, blocks.AIR);
      game.pushBlockDelta(x, y, z, blocks.AIR);
    }
    const bytes = () => Buffer.byteLength(serializeTick(tick).text);
    game.step(api.TICK_MS);
    const destroyBytes = bytes();
    game.restoreWorld();
    game.step(api.TICK_MS);
    const restoreRows = tick.blocks?.length ?? 0;
    return { cells: cells.size, shaped, destroyBytes, restoreBytes: bytes(), restoreRows,
      restored: state.serializeWorld().byteLength };
  },

  async memory({ root, map }) {
    clockSeed(11);
    const api = await rooms(root);
    const { attachBots } = await load(root, 'server/bots.js');
    const before = await usedBytes();
    api.createMapState(map);
    const withTemplate = await usedBytes();
    const add = () => {
      const room = api.create(map);
      const bots = attachBots(room.game, 15);
      room.game.step(api.TICK_MS);
      return { ...room, bots };
    };
    // The first room also builds the shared caches (nav graph template, ...).
    const held = [add()];
    const first = await usedBytes();
    for (let i = 0; i < 8; i++) held.push(add());
    const after = await usedBytes();
    return { template: withTemplate - before, firstRoom: first - withTemplate, perRoom: (after - first) / 8, rooms: held.length };
  },

  async create({ root, map, rooms: count }) {
    const api = await rooms(root);
    let start = performance.now();
    api.createMapState(map);
    const templateMs = performance.now() - start;
    const times = [];
    for (let i = 0; i < count; i++) {
      start = performance.now();
      api.create(map);
      times.push(performance.now() - start);
    }
    return { templateMs, roomMs: median(times) };
  },

  async tick({ root, map, seed, seconds, warmup = 300 }) {
    clockSeed(seed);
    const api = await rooms(root);
    const [{ attachBots }, { fnv1a }] = await Promise.all([load(root, 'server/bots.js'), load(TOOL_ROOT, 'tools/lib/assert.mjs')]);
    const { state, game } = api.create(map);
    attachBots(game, 16);
    const next = () => new Promise((resolve) => setImmediate(resolve));
    for (let i = 0; i < warmup; i++) { game.step(api.TICK_MS); await next(); }
    const times = [], ticks = Math.round(seconds * 1000 / api.TICK_MS);
    // The engine's own phase clock (game.js TICK_PHASES): where a difference sits.
    const { TICK_PHASES = [] } = await load(root, 'server/game.js');
    const phaseSums = TICK_PHASES.map(() => 0);
    for (let i = 0; i < ticks; i++) {
      const start = performance.now();
      game.step(api.TICK_MS);
      times.push(performance.now() - start);
      for (let k = 0; k < TICK_PHASES.length; k++) phaseSums[k] += game.tickPhases?.[k] ?? 0;
      await next();
    }
    const trace = [...game.entities.values()].map((p) => `${p.id}:${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`).join(';');
    return {
      mean: times.reduce((sum, ms) => sum + ms, 0) / times.length,
      p50: percentile(times, 0.5), p95: percentile(times, 0.95), p99: percentile(times, 0.99), max: percentile(times, 1),
      ticks, bots: game.entities.size, shapes: state.shapeCount ?? 0, digest: fnv1a(Buffer.from(trace)),
      phases: Object.fromEntries(TICK_PHASES.map((name, k) => [name, phaseSums[k] / ticks])),
    };
  },

  // Where 16 bots walk in 20 s, plus standable spots around every flag (base tree).
  async record({ root, map }) {
    clockSeed(23);
    const api = await rooms(root);
    const { attachBots } = await load(root, 'server/bots.js');
    const { meta, game } = api.create(map);
    const spots = [];
    for (const flag of meta.conquest.flags) {
      for (let dz = -24; dz <= 24; dz += 6) {
        for (let dx = -24; dx <= 24; dx += 6) {
          const x = Math.floor(flag.x + dx), z = Math.floor(flag.z + dz);
          for (let y = Math.floor(flag.y) + 8; y > flag.y - 8; y--) {
            if (game.solidAt(x, y - 1, z) && !game.solidAt(x, y, z) && !game.solidAt(x, y + 1, z)) {
              spots.push([x + 0.5, y + 0.02, z + 0.5]);
              break;
            }
          }
        }
      }
    }
    const standing = spots.length;
    attachBots(game, 16);
    for (let i = 1; i <= 1200; i++) {
      game.step(api.TICK_MS);
      if (i % 60 === 0) {
        for (const p of game.entities.values()) if (p.state === 'alive' && !p.vehicleId) spots.push([+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)]);
      }
    }
    if (spots.length === standing) throw new Error('no recorded positions');
    return { spots };
  },

  // The recorded positions and the same rays through stepMovement and
  // raycastVoxels of both trees in one process, alternating, so drift hits both
  // alike. Recording happens elsewhere so neither tree's code is warmed more.
  async micro({ base, lane, map, spots, batches = 16 }) {
    const { fnv1a } = await load(TOOL_ROOT, 'tools/lib/assert.mjs');
    const sides = [];
    for (const root of [base, lane]) {
      clockSeed(23);
      const api = await rooms(root);
      const [{ stepMovement }, { PlayerEntity }, { raycastVoxels }] = await Promise.all([
        load(root, 'server/sim/movement.js'), load(root, 'server/sim/player.js'), load(root, 'shared/raycast.js')]);
      sides.push({ api, stepMovement, PlayerEntity, raycastVoxels, ...api.create(map) });
    }
    const random = mulberry32(99);
    const inputs = spots.map(() => ({
      yaw: random() * Math.PI * 2, pitch: 0, wantAds: false,
      keys: { f: random() < 0.8, b: false, l: random() < 0.2, r: random() < 0.2, jump: random() < 0.15, sprint: random() < 0.4, crouch: random() < 0.1 },
    }));
    const rays = spots.flatMap(([x, y, z]) => Array.from({ length: 8 }, () => {
      const yaw = random() * Math.PI * 2, pitch = (random() - 0.6) * 0.8;
      return [x, y + 1.6, z, Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch)];
    }));
    const STEPS = 30, DT = 1 / 60;

    const moveBatch = ({ api, stepMovement, PlayerEntity, game, meta }) => {
      const ctx = {
        solidAt: game.solidAt, fluidAt: game.fluidAt, mapMeta: meta, now: 1_800_000_000_000, movementLocked: false,
        vehicles: [], airRules: false, pilotRules: false, chuteDrift: null, onLand() {}, onFall() {},
      };
      const players = spots.map(([x, y, z], i) => {
        const p = new PlayerEntity(`m${i}`, 'm', { x, y, z, index: 0 }, true, meta.dimensions);
        p.input = inputs[i];
        return p;
      });
      const start = performance.now();
      for (const p of players) for (let k = 0; k < STEPS; k++) { ctx.now += api.TICK_MS; stepMovement(p, DT, ctx); }
      const ms = performance.now() - start;
      return { us: ms * 1000 / (players.length * STEPS), players };
    };
    const rayBatch = ({ raycastVoxels, game }) => {
      const hits = new Array(rays.length);
      const start = performance.now();
      for (let i = 0; i < rays.length; i++) {
        const r = rays[i];
        hits[i] = raycastVoxels(game.solidAt, r[0], r[1], r[2], r[3], r[4], r[5], 90);
      }
      return { us: (performance.now() - start) * 1000 / rays.length, hits };
    };

    const out = [{ move: [], ray: [] }, { move: [], ray: [] }];
    for (let batch = -3; batch < batches; batch++) {
      for (const side of batch & 1 ? [1, 0] : [0, 1]) {
        const move = moveBatch(sides[side]), ray = rayBatch(sides[side]);
        if (batch >= 0) { out[side].move.push(move.us); out[side].ray.push(ray.us); }
        if (batch === 0) {
          out[side].moveDigest = fnv1a(Buffer.from(move.players.map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`).join(';')));
          out[side].rayDigest = fnv1a(Buffer.from(ray.hits.map((h) => (h ? `${h.x},${h.y},${h.z},${h.t.toFixed(4)}` : '-')).join(';')));
        }
      }
    }
    // Per batch pairs: the median ratio is steadier than the two medians.
    const ratio = (key) => median(out[1][key].map((value, i) => value / out[0][key][i]));
    return {
      spots: spots.length, stepsPerBatch: spots.length * STEPS, raysPerBatch: rays.length,
      sides: out.map((side) => ({ moveUs: median(side.move), rayUs: median(side.ray), moveDigest: side.moveDigest, rayDigest: side.rayDigest })),
      moveRatio: ratio('move'), rayRatio: ratio('ray'),
    };
  },
};

// ------------------------------------------------------------ report

const SECTIONS = Object.freeze(['payload', 'rematch', 'memory', 'create', 'micro', 'tick']);
const MB = 1e6;
const PAYLOAD_LIMITS = Object.freeze({ frontier: { raw: 150_000, deflate: 60_000 }, redrock: { raw: 90_000, deflate: 35_000 } });
/** Shaped cells of the whole plan (bldg-study plan section 6, an estimate): the projection rows extrapolate to these. */
export const PLAN_CELLS = Object.freeze({ frontier: 16_700, redrock: 5_900 });
/** Distinct shapes per map the plan allows (the cqgrid budget). */
export const DISTINCT_CAP = 600;

async function main() {
  const args = parseArgs(process.argv.slice(2), ['aa']);
  const sides = resolveSides(args);
  const sections = args.sections ? args.sections.split(',') : SECTIONS;
  for (const name of sections) if (!SECTIONS.includes(name)) throw new Error(`unknown section ${name}`);
  const pairs = Number(args.pairs ?? 3), seconds = Number(args.seconds ?? 60);
  const table = createTable({ aa: !!args.aa, aaRows: readAaRows(args['aa-file']) });
  const raw = {};
  console.log(`base ${sides.base}\nlane ${sides.lane}${args.aa ? ' (A/A)' : ''}`);
  const worker = (name, params) => runWorker(SELF, name, params);
  /** `reps` alternating base/lane runs; returns [base results, lane results]. */
  const paired = async (name, params, reps) => {
    const out = [[], []];
    for (let i = 0; i < reps; i++) {
      for (const side of i & 1 ? [1, 0] : [0, 1]) {
        out[side].push(await worker(name, { ...params, root: side ? sides.lane : sides.base, seed: 1000 + i }));
      }
    }
    return out;
  };
  const med = (runs, key) => median(runs.map((run) => run[key]));

  // The client's map cache holds both templates at once.
  const payloads = {};
  for (const map of MAPS) {
    const [[base], [lane]] = await paired('payload', { map }, 1);
    const unshaped = sides.unshaped ? await worker('payload', { root: sides.unshaped, map }) : null;
    payloads[map] = { base, lane, unshaped };
  }
  raw.payload = payloads;

  for (const map of sides.maps) {
    const shapes = payloads[map].lane.shapes;
    const result = (raw[map] = { shapes });
    console.log(`[${map}] ${shapes} shaped cells on the lane`);
    if (sections.includes('payload')) {
      const { base, lane, unshaped } = payloads[map];
      // The cqgrid join rows are budgeted against the main tree without shapes.
      const ref = unshaped ?? base;
      const against = unshaped ? 'against the unshaped main tree (cqgrid rows)' : 'against the base tree (no unshaped tree given)';
      table.row(map, 'join payload raw', { unit: 'B', base: ref.raw, lane: lane.raw, limit: PAYLOAD_LIMITS[map].raw, note: against });
      table.row(map, 'join payload deflate-1', { unit: 'B', base: ref.deflate, lane: lane.deflate, limit: PAYLOAD_LIMITS[map].deflate });
      if (unshaped) {
        table.row(map, 'join payload raw, vs base tree', { unit: 'B', base: base.raw, lane: lane.raw,
          note: 'information: what the lane adds to the A/B base (mesh pieces add nothing, twin shapes do)' });
        table.row(map, 'join payload deflate-1, vs base tree', { unit: 'B', base: base.deflate, lane: lane.deflate });
      }
      const added = lane.shapes - ref.shapes;
      if (lane.section) {
        const { bytes, distinct, tableBytes } = lane.section;
        table.row(map, 'shape section raw', { unit: 'B', lane: bytes,
          note: `${lane.shapes} cells x 6 B = ${lane.shapes * 6} B, ${distinct} distinct shapes = ${tableBytes} B table (${(tableBytes / distinct).toFixed(1)} B each); deflate-1 ${lane.section.deflate} B` });
      }
      // The section is 6 B per cell plus ~40 B per distinct shape: the plan's content at the distinct cap, same compression.
      if (lane.section && added > 0 && PLAN_CELLS[map]) {
        const { bytes, distinct, tableBytes } = lane.section;
        const section = 8 + 6 * PLAN_CELLS[map] + (tableBytes / distinct) * DISTINCT_CAP;
        for (const [key, name] of [['raw', 'raw'], ['deflate', 'deflate-1']]) {
          const own = key === 'raw' ? bytes : lane.section.deflate, projected = own * section / bytes - own;
          table.row(map, `join payload ${name}, plan content (split model)`, { unit: 'B', base: ref[key], lane: lane[key] + projected,
            note: `information: ${PLAN_CELLS[map]} cells x 6 B + ${DISTINCT_CAP} distinct x ${(tableBytes / distinct).toFixed(1)} B = ${Math.round(section)} B section, +${
              Math.round(lane[key] + projected - ref[key])} B over ${unshaped ? 'the unshaped tree' : 'the base'} against +${PAYLOAD_LIMITS[map][key]}` });
        }
      }
      // Crude linear extrapolation from this lane's cells to the plan's full content; information, not a gate.
      if (added > 0 && PLAN_CELLS[map]) {
        for (const [key, name] of [['raw', 'raw'], ['deflate', 'deflate-1']]) {
          const perCell = (lane[key] - ref[key]) / added, projected = perCell * PLAN_CELLS[map], limit = PAYLOAD_LIMITS[map][key];
          table.row(map, `join payload ${name}, plan content (projected)`, { unit: 'B', base: ref[key], lane: ref[key] + projected,
            note: `linear extrapolation, ${perCell.toFixed(2)} B per shaped cell x ${PLAN_CELLS[map]} cells = +${Math.round(projected)} B against +${limit}: ${
              Math.abs(projected / limit - 1) < 0.005 ? 'at' : `${Math.abs((projected / limit - 1) * 100).toFixed(0)} % ${projected > limit ? 'over' : 'under'}`} the row` });
        }
      }
    }
    if (sections.includes('rematch')) {
      const [[base], [lane]] = await paired('rematch', { map }, 1);
      result.rematch = { base, lane };
      table.row(map, 'rematch tick message', { unit: 'B', base: base.restoreBytes, lane: lane.restoreBytes, limit: 4 * 1024 * 1024, on: 'lane', strict: true,
        note: `lane restored ${lane.restoreRows} cells (${lane.shaped} shaped); the destroying tick was ${lane.destroyBytes} B` });
    }
    if (sections.includes('memory')) {
      const [base, lane] = await paired('memory', { map }, 3);
      result.memory = { base, lane };
      table.row(map, 'server memory per room', { unit: 'B', base: med(base, 'perRoom'), lane: med(lane, 'perRoom'), limit: 1.5 * MB });
      table.row(map, 'shared template memory', { unit: 'B', base: med(base, 'template'), lane: med(lane, 'template'), limit: 4 * MB,
        note: 'budget: the added bytes are the shared template shapes' });
      table.row(map, 'first room (shared caches)', { unit: 'B', base: med(base, 'firstRoom'), lane: med(lane, 'firstRoom') });
    }
    if (sections.includes('create')) {
      const [base, lane] = await paired('create', { map, rooms: 24 }, 5);
      result.create = { base, lane };
      table.row(map, 'room creation', { unit: 'ms', base: med(base, 'roomMs'), lane: med(lane, 'roomMs'), limit: 4 });
      table.row(map, 'template build', { unit: 'ms', base: med(base, 'templateMs'), lane: med(lane, 'templateMs'), limit: 200 });
    }
    if (sections.includes('micro')) {
      const { spots } = await worker('record', { root: sides.base, map });
      const micro = await worker('micro', { base: sides.base, lane: sides.lane, map, spots });
      result.micro = micro;
      const [a, b] = micro.sides;
      table.row(map, 'paired stepMovement', { unit: 'us/step', base: a.moveUs, lane: b.moveUs,
        note: `paired ratio ${micro.moveRatio.toFixed(3)}, ${micro.stepsPerBatch} steps/batch, same end positions: ${a.moveDigest === b.moveDigest}` });
      table.row(map, 'paired raycastVoxels', { unit: 'us/ray', base: a.rayUs, lane: b.rayUs,
        note: `paired ratio ${micro.rayRatio.toFixed(3)}, ${micro.raysPerBatch} rays/batch, same hits: ${a.rayDigest === b.rayDigest}` });
    }
    if (sections.includes('tick')) {
      const [base, lane] = await paired('tick', { map, seconds }, pairs);
      result.tick = { base, lane };
      const same = base.every((run, i) => run.digest === lane[i].digest);
      const meanLimit = shapes ? 0.2 : 0.1;
      table.row(map, 'tick mean', { unit: 'ms', base: med(base, 'mean'), lane: med(lane, 'mean'), limit: meanLimit,
        note: `${pairs} pairs of ${seconds} s, ${base[0].bots} entities, ${shapes ? 'shaped' : 'no shapes (+0.1 ms budget)'}; same bot trajectories: ${same}` });
      table.row(map, 'tick p99', { unit: 'ms', base: med(base, 'p99'), lane: med(lane, 'p99'), limit: 0.5 });
      table.row(map, 'tick p95', { unit: 'ms', base: med(base, 'p95'), lane: med(lane, 'p95'), limit: 10, on: 'lane' });
      const phase = (runs, name) => median(runs.map((run) => run.phases[name])).toFixed(3);
      console.log(`[${map}] tick phases, median mean ms base/lane: ${Object.keys(base[0].phases)
        .map((name) => `${name} ${phase(base, name)}/${phase(lane, name)}`).join(', ')}`);
    }
  }
  if (sections.includes('payload')) {
    const sum = (side) => MAPS.reduce((total, map) => total + payloads[map][side].template, 0);
    table.row('both', 'map cache (two templates)', { unit: 'B', base: sum('base'), lane: sum('lane'), limit: 3_850_000, on: 'lane' });
  }
  table.finish(args, { tool: 'conquest-shapes-bench', base: sides.base, lane: sides.lane, raw });
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  if (process.argv[2] === '--worker') await serveWorker(workers);
  else await main();
}
