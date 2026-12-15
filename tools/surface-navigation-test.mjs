// 2.5D surface navigation (server/bot-surface-nav.js) on the authoritative
// Frontier v2 world. Every coordinate comes from mapMeta; nothing is hard-coded.
//
//  - the graph builds from real voxels in <= 400 ms for 768 x 768;
//  - every flag, every flag spawn cell and every HQ pad (base spawns and the
//    HQ vehicle pads) is reachable from both HQs, and the median route is at
//    most 1.35x the straight line;
//  - straight walks never shortcut through the river; bridges are surfaces;
//  - terrain changes are applied incrementally and reroute around a crater;
//  - pocket goals are proven unreachable cheaply; a crater replans only the
//    cached routes it touches;
//  - after every terrain change the component labels equal a full relabel,
//    whether the change kept them, relabelled the later ones or all of them;
//  - maps without navigation {mode:'surface'} keep the legacy navigation.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createMapState, getMapMeta } from '../shared/worlddata.js';
import { FLUID_BLOCKS, AIR, STONE } from '../shared/world/blocks.js';
import { mulberry32 } from '../shared/noise.js';
import { SurfaceNav, surfaceNavigation, TerrainWatch } from '../server/bot-surface-nav.js';
import { ChangedBlocks } from '../server/sim/changed-blocks.js';
import { groundNavigation, groundSegmentClear } from '../server/bot-navigation.js';
import { CoverIndex } from '../server/bot-cover.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const median = list => { const s = list.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

const meta = getMapMeta('frontier');
assert.equal(meta.navigation?.mode, 'surface', 'Frontier declares 2.5D surface navigation');
const world = createMapState('frontier');

// A large edit crosses both bitmap and insertion-order page boundaries.
// Two consumers can poll independently, including after a repeated change.
{
  const changedBlocks = new ChangedBlocks();
  const game = { world, changedBlocks, blockRevision: 0, blockJournal: [] };
  const early = new TerrainWatch(game);
  const indices = Array.from({ length: 16400 }, (_, i) => 16399 - i);
  for (const index of indices) {
    changedBlocks.add(index);
    game.blockRevision++;
  }
  assert.deepEqual([...changedBlocks], indices);
  assert.deepEqual([...early.poll()], indices);
  assert.deepEqual([...changedBlocks.valuesFrom(16383)], indices.slice(16383));
  for (const i of [0, 31, 32, 1023, 1024, 4095, 4096, 16384]) assert(changedBlocks.has(i));
  assert(!changedBlocks.has(16400));
  const late = new TerrainWatch(game);
  const edit = i => { changedBlocks.add(i); game.blockJournal.push(++game.blockRevision, i); };
  edit(16400);
  assert.deepEqual([...early.poll()], [16400]);
  edit(31);
  assert.deepEqual(early.poll(), new Set([31]));
  assert.deepEqual(late.poll(), new Set([31, 16400]));
  assert.equal(changedBlocks.size, indices.length + 1);
  changedBlocks.clear();
  assert(!changedBlocks.has(31));
  assert.deepEqual([...changedBlocks.add(31)], [31]);
}

// --- build budget ------------------------------------------------------------
{
  // A fresh SurfaceNav on the same world, timed on its own (no caching).
  const samples = [];
  for (let i = 0; i < 2; i++) {
    const nav = new SurfaceNav(world, meta.navigation);
    const t0 = performance.now();
    nav.build();
    samples.push(performance.now() - t0);
  }
  const best = Math.min(...samples);
  console.log(`surface graph build ${samples.map(ms => ms.toFixed(0)).join(' / ')} ms for ${meta.dimensions?.sx ?? world.dimensions.sx}^2`);
  assert(best <= 400, `surface graph builds in <= 400 ms (${best.toFixed(0)} ms)`);
}

const nav = surfaceNavigation(world);
assert(nav instanceof SurfaceNav, 'surfaceNavigation caches one graph per world');
assert.equal(surfaceNavigation(world), nav, 'the cached graph is reused');
assert.equal(groundNavigation(world), nav, 'the navigation facade dispatches to the surface graph');
let walk = 0, water = 0;
for (let i = 0; i < nav.nodes; i++) { if (nav.flags[i] & 1) walk++; else if (nav.flags[i] & 2) water++; }
assert(walk > nav.gw * nav.gd * 0.6, `most cells carry a walkable layer (${walk})`);
assert(water > 0, 'the river is swimmable (water nodes exist)');

// --- reachability from both HQs ----------------------------------------------
const bases = meta.conquest.bases;
const targets = [];
for (const flag of meta.conquest.flags) {
  targets.push({ name: `flag ${flag.id}`, ...flag });
  flag.spawns.forEach((s, i) => targets.push({ name: `flag ${flag.id} spawn ${i}`, ...s }));
}
for (const team of ['alpha', 'bravo']) bases[team].spawns.forEach((s, i) => targets.push({ name: `${team} HQ spawn ${i}`, ...s }));
for (const pad of meta.conquest.vehicleSpawns) {
  const hq = Object.values(bases).find(b => flat(b, pad) <= b.radius + 60);
  if (hq && !pad.flag) targets.push({ name: `HQ pad ${pad.id}`, x: pad.x, y: pad.y, z: pad.z, pad: true });
}
const ratios = [];
for (const team of ['alpha', 'bravo']) {
  const from = bases[team].spawns[0];
  const reach = nav.reachableFrom(from);
  for (const target of targets) {
    // Hull pads are occupied by the hull: walk to its side, within enter reach.
    const node = nav.nodeAt(target, target.pad ? 2 : 1);
    assert(node >= 0, `${target.name} sits on the navigation graph`);
    assert(reach[node], `${target.name} is reachable from the ${team} HQ`);
    const route = nav.route(from, target);
    assert(route.reached, `${target.name}: A* reaches it from the ${team} HQ`);
    const straight = flat(from, target);
    if (straight > 60) ratios.push(route.length / straight);
  }
}
const ratio = median(ratios);
console.log(`reachability: ${targets.length} targets x 2 HQs, median route/straight ${ratio.toFixed(3)} (max ${Math.max(...ratios).toFixed(2)})`);
assert(ratio <= 1.35, `median route length <= 1.35x the straight line (${ratio.toFixed(3)})`);

// --- bridges are surfaces, the river is not a shortcut -------------------------
{
  for (const crossing of meta.conquest.crossings.filter(c => c.kind === 'bridge')) {
    const node = nav.nodeAt({ x: crossing.x, y: crossing.y, z: crossing.z }, 1);
    assert(node >= 0 && (nav.flags[node] & 1), `${crossing.id}: the deck is a walkable surface`);
    assert(Math.abs(nav.height[node] - Math.round(crossing.y - 0.02)) <= 2, `${crossing.id}: the deck layer sits at deck height`);
  }
  // A straight line from one dry bank to the other across open water is refused.
  const ford = meta.conquest.crossings.find(c => c.id === 'iron-bridge');
  let refused = 0, tried = 0;
  for (const dz of [-40, -30, 30, 40]) {
    const a = nav.snap({ x: ford.x - 14, y: 26, z: ford.z + dz }, 2), b = nav.snap({ x: ford.x + 14, y: 26, z: ford.z + dz }, 2);
    if (!a || !b) continue;
    let wet = false;
    for (let t = 0; t <= 1; t += 0.02) if (FLUID_BLOCKS.has(world.getBlock(Math.floor(a.x + (b.x - a.x) * t), 21, Math.floor(a.z + (b.z - a.z) * t)))) wet = true;
    if (!wet) continue;
    tried++;
    if (!groundSegmentClear(world, a, b)) refused++;
  }
  assert(tried > 0 && refused === tried, `straight walks across open water are refused (${refused}/${tried})`);
  // Beside the bridge (steep banks) the dry route over the deck wins over a swim.
  const across = nav.route(nav.snap({ x: ford.x - 26, y: 26, z: ford.z + 12 }, 2), nav.snap({ x: ford.x + 26, y: 26, z: ford.z + 12 }, 2));
  assert(across.reached, 'a route crosses the river beside the iron bridge');
  const swims = across.points.filter(p => FLUID_BLOCKS.has(world.getBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)))).length;
  assert.equal(swims, 0, 'the crossing uses the bridge deck, not a swim');
  // A swimmer under the deck is on the graph (a water layer below the deck layer) and can get out.
  const under = { x: ford.x + 0.5, y: 21, z: ford.z + 0.5 };
  const swimNode = nav.nodeAt(under, 0);
  assert(swimNode >= 0 && (nav.flags[swimNode] & 2) && nav.height[swimNode] <= 22, 'the water under the bridge deck is a swim layer');
  const deckNode = nav.nodeAt({ x: ford.x + 0.5, y: ford.y, z: ford.z + 0.5 }, 0);
  assert(deckNode >= 0 && (nav.flags[deckNode] & 1) && deckNode !== swimNode, 'the deck above it is a separate walk layer');
  const out = nav.route(under, nav.snap({ x: ford.x - 30, y: 26, z: ford.z + 30 }, 2));
  assert(out.reached, 'a swimmer under the bridge has a route out of the river');
}

// --- incremental terrain changes ------------------------------------------------
{
  const fresh = createMapState('frontier');
  const graph = surfaceNavigation(fresh);
  const flag = meta.conquest.flags.find(f => f.id === 'A');
  const from = graph.snap({ x: flag.x - 40, y: flag.y, z: flag.z }, 3), to = graph.snap({ x: flag.x + 30, y: flag.y, z: flag.z }, 3);
  assert(from && to, 'test endpoints near flag A are on the graph');
  const before = graph.route(from, to);
  assert(before.reached, 'route near flag A before the crater');
  // A 9 x 9 x 6 crater on the straight line, logged the way the engine logs it.
  const engine = { world: fresh, changedBlocks: new Set(), blockRevision: 0 };
  const watch = new TerrainWatch(engine);
  const { sx, sz } = fresh.dimensions;
  // Centre the crater on a node of the old route, so the old route crosses it.
  const mid = before.points[Math.floor(before.points.length / 2)];
  const cx = Math.floor(mid.x), cz = Math.floor(mid.z), top = Math.round(mid.y);
  for (let x = cx - 4; x <= cx + 4; x++) for (let z = cz - 4; z <= cz + 4; z++) for (let y = top - 6; y <= top + 2; y++) {
    if (fresh.getBlock(x, y, z) === AIR) continue;
    fresh.setBlock(x, y, z, AIR);
    engine.changedBlocks.add((y * sz + z) * sx + x);
    engine.blockRevision++;
  }
  const columns = watch.poll();
  assert(columns && columns.size > 0, 'TerrainWatch reports the changed columns');
  const revision = graph.revision;
  const t0 = performance.now();
  graph.applyChanges(columns);
  const ms = performance.now() - t0;
  assert(graph.revision > revision, 'the graph revision advances');
  assert(ms < 120, `incremental update stays local (${ms.toFixed(1)} ms)`);
  const pit = graph.nodeAt({ x: cx + 0.5, y: top - 6, z: cz + 0.5 }, 0);
  assert(pit < 0 || graph.height[pit] < top - 3, 'the crater floor replaces the old surface');
  const after = graph.route(from, to);
  assert(after.reached, 'a route still exists around the crater');
  const inside = after.points.filter(pt => Math.abs(pt.x - cx - 0.5) < 3 && Math.abs(pt.z - cz - 0.5) < 3 && pt.y > top - 4);
  assert.equal(inside.length, 0, 'no route point floats over the removed surface');
  const crossesPit = before.points.some(pt => Math.abs(pt.x - cx - 0.5) < 4 && Math.abs(pt.z - cz - 0.5) < 4);
  assert(crossesPit, 'the crater sits on the old route');
  if (crossesPit) assert(after.length > before.length + 1 || after.points.every(pt => !(Math.abs(pt.x - cx - 0.5) < 4 && Math.abs(pt.z - cz - 0.5) < 4 && pt.y > top - 4)),
    'the old straight route through the crater is replaced');
  assert.equal(watch.poll().size, 0, 'no further changes are reported');
  console.log(`crater update ${ms.toFixed(1)} ms, route ${before.length.toFixed(0)} m -> ${after.length.toFixed(0)} m (old route crossed the pit: ${crossesPit})`);
}

// --- unreachable pockets are cheap; routes survive unrelated terrain changes -------
{
  const fresh = createMapState('frontier');
  const graph = surfaceNavigation(fresh);
  const from = bases.alpha.spawns[0], start = graph.nodeAt(from);
  // A pocket node (roof, sealed ledge) no route reaches from the HQ.
  const reach = graph.reachableFrom(from);
  let pocket = -1;
  for (let i = 0; i < graph.nodes && pocket < 0; i++) {
    if ((graph.flags[i] & 1) && !reach[i] && graph.component[i] !== graph.component[start] && graph.provablyUnreachable(start, i)) pocket = i;
  }
  assert(pocket >= 0, 'Frontier has pockets outside the HQ component');
  const target = graph.nodePoint(pocket);
  const route = graph.route(from, target);
  assert(!route.reached, 'a pocket goal is not reached');
  let expanded = 0;
  for (let i = 0; i < graph.nodes; i++) if (graph.closed[i] === graph.search) expanded++;
  assert(expanded <= 4100, `the partial search toward a pocket is budgeted (${expanded} nodes expanded)`);
  assert(route.points.length >= 1, 'a partial route still leads toward the pocket');
  const near = graph.nodeAt(graph.snap({ x: target.x + 30, y: target.y, z: target.z }, 4) ?? target);
  assert(!graph.provablyUnreachable(start, start), 'the start itself is never provably unreachable');
  if (near >= 0 && reach[near]) assert(!graph.provablyUnreachable(start, near), 'a reachable goal is never proven unreachable');
  // A strafing target in the pocket does not force a full replan every 3 m.
  const brain = { index: 0 };
  graph.waypoint(from, target, brain, 0);
  const planned = brain.surfaceRoute;
  graph.waypoint(from, { x: target.x + 4, y: target.y, z: target.z }, brain, 100);
  assert.equal(brain.surfaceRoute, planned, 'an unreachable route keeps its plan while the target shifts a few metres');

  // Two cached routes: a crater on one replans only that one.
  const flagA = meta.conquest.flags.find(f => f.id === 'A'), flagE = meta.conquest.flags.find(f => f.id === 'E');
  const aFrom = graph.snap({ x: flagA.x - 40, y: flagA.y, z: flagA.z }, 3), aTo = graph.snap({ x: flagA.x + 30, y: flagA.y, z: flagA.z }, 3);
  const eFrom = graph.snap({ x: flagE.x - 40, y: flagE.y, z: flagE.z }, 3), eTo = graph.snap({ x: flagE.x + 30, y: flagE.y, z: flagE.z }, 3);
  const near1 = { index: 1 }, far1 = { index: 2 };
  graph.waypoint(aFrom, aTo, near1, 0);
  graph.waypoint(eFrom, eTo, far1, 0);
  const nearRoute = near1.surfaceRoute, farRoute = far1.surfaceRoute;
  assert(nearRoute.reached && farRoute.reached, 'both routes reach their goals');
  const engine = { world: fresh, changedBlocks: new Set(), blockRevision: 0 };
  const watch = new TerrainWatch(engine);
  const { sx, sz } = fresh.dimensions;
  const mid = nearRoute.points[Math.floor(nearRoute.points.length / 2)];
  const cx = Math.floor(mid.x), cz = Math.floor(mid.z), top = Math.round(mid.y);
  for (let x = cx - 3; x <= cx + 3; x++) for (let z = cz - 3; z <= cz + 3; z++) for (let y = top - 4; y <= top + 2; y++) {
    if (fresh.getBlock(x, y, z) === AIR) continue;
    fresh.setBlock(x, y, z, AIR);
    engine.changedBlocks.add((y * sz + z) * sx + x);
    engine.blockRevision++;
  }
  graph.applyChanges(watch.poll());
  graph.waypoint(eFrom, eTo, far1, 50);
  assert.equal(far1.surfaceRoute, farRoute, 'a crater far from a route leaves it cached');
  assert.equal(farRoute.revision, graph.revision, 'the untouched route adopts the new revision');
  graph.waypoint(aFrom, aTo, near1, 50);
  assert.notEqual(near1.surfaceRoute, nearRoute, 'the route crossing the crater replans');
  // A full rebuild leaves no change log to check against: every route replans.
  graph.revision++;
  graph.waypoint(eFrom, eTo, far1, 60);
  assert.notEqual(far1.surfaceRoute, farRoute, 'a revision without a logged change replans');
  console.log(`pocket route: ${expanded} nodes expanded (component ${graph.component[pocket]})`);
}

// --- incremental component labels equal a full relabel ---------------------
function checkLabels(graph, reference, context) {
  // Keep the live tree across consecutive edits. Relabelling it to obtain the
  // reference would hide damage to a link that still has a detour this tick.
  reference.flags.set(graph.flags);
  reference.edges.set(graph.edges);
  reference.labelComponents();
  assert.equal(graph.labels, reference.labels, `${context}: label count`);
  assert.deepEqual(graph.component, reference.component, `${context}: every node's label`);
  for (const key of ['seeds', 'sizes']) {
    assert.deepEqual(graph[key].subarray(0, graph.labels), reference[key].subarray(0, reference.labels), `${context}: ${key}`);
  }
  for (let i = 0; i < graph.nodes; i++) {
    if (graph.component[i] === 0 && (graph.floodTree[i] & ~graph.edges[i])) assert.fail(`${context}: stale link at node ${i}`);
  }
}

{
  const fresh = createMapState('frontier');
  const graph = surfaceNavigation(fresh);
  const reference = new SurfaceNav(fresh, meta.navigation);
  const engine = { world: fresh, changedBlocks: new Set(), blockRevision: 0 };
  const watch = new TerrainWatch(engine);
  const { sx, sy, sz } = fresh.dimensions;
  const rng = mulberry32(7);
  const firsts = [];
  graph.labelComponents = function (first) { firsts.push(first); return SurfaceNav.prototype.labelComponents.call(this, first); };
  const set = (x, y, z, block) => {
    if (x < 0 || z < 0 || y < 1 || x >= sx || z >= sz || y >= sy || fresh.getBlock(x, y, z) === block) return;
    fresh.setBlock(x, y, z, block);
    engine.changedBlocks.add((y * sz + z) * sx + x);
    engine.blockRevision++;
  };
  const counts = { kept: 0, later: 0, full: 0 };
  for (let i = 0; i < 48; i++) {
    // Mostly shell craters, some deep pits, now and then a wall or a pillar, anywhere on the map.
    const x0 = 8 + Math.floor(rng() * (sx - 16)), z0 = 8 + Math.floor(rng() * (sz - 16));
    const top = fresh.heightAt?.(x0, z0) ?? Math.floor(sy / 2), kind = rng();
    if (kind < 0.75) {
      const big = kind < 0.15, r = big ? 3 + Math.floor(rng() * 4) : 1 + Math.floor(rng() * 2);
      const depth = big ? 4 + Math.floor(rng() * 5) : 1 + Math.floor(rng() * 3);
      for (let x = x0 - r; x <= x0 + r; x++) for (let z = z0 - r; z <= z0 + r; z++) for (let y = top - depth; y <= top + 3; y++) set(x, y, z, AIR);
    } else if (kind < 0.85) {
      const along = rng() < 0.5, length = 6 + Math.floor(rng() * 20), height = 2 + Math.floor(rng() * 4);
      for (let k = 0; k < length; k++) for (let y = top + 1; y <= top + height; y++) set(along ? x0 + k : x0, y, along ? z0 : z0 + k, STONE);
    } else {
      const r = Math.floor(rng() * 3), height = 3 + Math.floor(rng() * 6);
      for (let x = x0 - r; x <= x0 + r; x++) for (let z = z0 - r; z <= z0 + r; z++) for (let y = top + 1; y <= top + height; y++) set(x, y, z, STONE);
    }
    const columns = watch.poll();
    if (!columns?.size) continue;
    firsts.length = 0;
    graph.applyChanges(columns);
    counts[!firsts.length ? 'kept' : firsts[0] > 0 ? 'later' : 'full']++;
    checkLabels(graph, reference, `change ${i}`);
  }
  const summary = `${counts.kept} kept, ${counts.later} relabelled from a later label, ${counts.full} in full`;
  assert(counts.kept && counts.later && counts.full, `the changes exercise every relabel path (${summary})`);
  delete graph.labelComponents;
  console.log(`incremental labels equal a full relabel after every change: ${summary}`);
}

// A hole in the far corner removes a short branch. The first cell controls
// the seed order, so removing or restoring that one must restart the flood.
{
  const holes = new Set();
  const map = { dimensions: { sx: 64, sy: 12, sz: 64 }, meta: { navigation: { mode: 'surface', cell: 4 } },
    getBlock: (x, y, z) => y === 3 && !holes.has(x + 64 * z) ? STONE : AIR };
  const graph = surfaceNavigation(map), reference = new SurfaceNav(map, map.meta.navigation);
  const firsts = [];
  graph.labelComponents = function (first) { firsts.push(first); return SurfaceNav.prototype.labelComponents.call(this, first); };
  function change(cell, remove, expected) {
    const columns = new Set();
    for (let x = cell * 4; x < cell * 4 + 4; x++) for (let z = cell * 4; z < cell * 4 + 4; z++) {
      const key = x + 64 * z;
      if (remove) holes.add(key);
      else holes.delete(key);
      columns.add(key);
    }
    firsts.length = 0;
    graph.applyChanges(columns);
    checkLabels(graph, reference, `cell ${cell} removed=${remove}`);
    assert.deepEqual(firsts, [expected]);
  }
  for (const cell of [14, 13, 14, 1]) {
    change(cell, true, cell === 1 ? 0 : 1);
    change(cell, false, cell === 1 ? 0 : 1);
  }
}

// --- directed floods, stacked floors and a change between the two HQs --------
{
  const map = { dimensions: { sx: 24, sy: 16, sz: 24 }, meta: { navigation: { mode: 'surface', cell: 4 } },
    getBlock: (_x, y) => y === 3 || y === 7 ? STONE : AIR };
  const graph = surfaceNavigation(map);
  assert.equal(graph.floorNear(10, 10, 6, 3, 3), 8, 'equally close floors still prefer the higher one');
  assert.equal(graph.floorNear(10, 10, 4), 4, 'a level floor wins outright');
  graph.edges.fill(0);
  const c = (2 * graph.gw + 2) * 2, west = c - 2, east = c + 2, south = c + graph.gw * 2;
  graph.flags.fill(0);
  for (const node of [west, c, east, east + 1, south + 1]) graph.flags[node] = 1;
  graph.edges[west] = 1;               // east to the lower floor
  graph.edges[c] = 3;                  // east to both floors
  graph.edges[east + 1] = 1 << 15;     // south-west to the upper floor
  graph.labelComponents();
  const a = graph.nodePoint(c), b = graph.nodePoint(west);
  const seen = graph.reachableFrom(a);
  assert.deepEqual([...seen.keys()].filter(i => seen[i]), [c, east, east + 1, south + 1]);
  assert.deepEqual(graph.reachableFrom(b, seen), graph.reachableFrom(b), 'second HQ extends the directed flood');
  assert.deepEqual(graph.reachableFrom(a, seen), graph.reachableFrom(b), 'a visited HQ keeps the whole union');
  const index = new CoverIndex({ world: map, mapMeta: { conquest: { bases: { a, b } } } });
  const steps = index.reachableSteps();
  assert(!steps.next().done, 'the second HQ still waits a tick');
  graph.edges[c] = 0;
  graph.revision++;
  assert(!steps.next().done, 'a terrain change restarts the two floods');
  assert.deepEqual(steps.next().value, graph.reachableFrom(b), 'no stale nodes cross a graph revision');
  graph.flags[c] = 2;
  assert.equal(graph.nodeAt(a), west, 'a closer water node can lose to a dry neighbour');
}

// --- a new wall between rings invalidates its sight lines --------------------
{
  const flag = { id: 'C', x: 128.5, y: 6, z: 128.5 }, sx = 256;
  const map = { dimensions: { sx, sy: 16, sz: sx }, mutationCount: 0,
    getBlock: (x, y, z) => y === 5 || (map.mutationCount && x === 160 && y === 7 && z === 128) ? STONE : AIR };
  const game = { world: map, changedBlocks: new Set(), blockRevision: 0 };
  const index = new CoverIndex(game), ray = index.ray.bind(index);
  let rays = 0;
  index.ray = (...args) => { rays++; return ray(...args); };
  const original = index.build(flag), fullCount = rays;
  rays = 0;
  const steps = index.buildSteps(flag);
  steps.next();
  steps.next(); // The first cover ring is complete, the overwatch rings still ahead.
  map.mutationCount++;
  game.changedBlocks.add((7 * sx + 128) * sx + 160);
  game.blockRevision++;
  let step;
  do { step = steps.next(); } while (!step.done);
  const fresh = new CoverIndex(game).build(flag);
  assert(fresh.overwatch.length < original.overwatch.length, 'the wall obscures previously open positions');
  for (const kind of ['cover', 'overwatch', 'armor']) assert.deepEqual(step.value[kind], fresh[kind]);
  assert(rays > 0 && rays < fullCount, 'affected rays were checked and unrelated ones reused');
}

// --- only fixed per-flag geometry is reusable across cover queries ------------
{
  const index = new CoverIndex({ world });
  const flag = { id: 'test', x: 0, z: 0 };
  const spot = (key, x, z) => ({ key, x, z, height: 0, dist: Math.abs(z) });
  const near = spot('near', 0, -40), mid = spot('mid', 0, -60), far = spot('far', 0, -80);
  const south = spot('south', 0, 60), east = spot('east', 1, -80);
  index.sets.set(flag.id, { flag, armor: [near, far, mid, south], overwatch: [mid, east] });
  const picks = index.armorSpots(flag.id, 0, 2);
  assert.deepEqual(picks, [mid, near], 'equal bearing and distance preserve the original order');
  picks.reverse();
  assert.deepEqual(index.armorSpots(flag.id, 0), [mid, near, far], 'each caller gets its own slice');
  assert.deepEqual(index.armorSpots(flag.id, Math.PI), [south]);
  assert.deepEqual(index.armorSpots(flag.id, NaN), [mid, south, near, far], 'unknown direction accepts either side');
  assert.equal(index.overwatch(flag.id, mid, 0, 'a', 0), mid);
  assert.equal(index.overwatch(flag.id, east, 0, 'a', 0), east, 'a moving bot can prefer another node');
  index.claim(mid, 'a', 0, 10);
  assert.equal(index.overwatch(flag.id, mid, 0, 'a', 1), mid);
  assert.equal(index.overwatch(flag.id, mid, 0, 'b', 1), east);
  assert.equal(index.overwatch(flag.id, mid, 0, 'b', 10), mid);
  index.sets.set(flag.id, { flag, armor: [east], overwatch: [east] });
  assert.deepEqual(index.armorSpots(flag.id, 0), [east], 'a rebuilt flag replaces its previous choices');
  assert.equal(index.overwatch(flag.id, mid, 0, 'a', 11), east);
}

// --- other maps keep their navigation ----------------------------------------
{
  for (const id of ['foundry', 'dust2']) {
    const other = createMapState(id);
    assert.equal(surfaceNavigation(other), null, `${id} has no surface graph`);
  }
}

console.log('surface navigation tests passed');
