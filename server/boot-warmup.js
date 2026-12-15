// Per-process caches a room would otherwise build inside its creation, its
// start or its first tick. Every room shares the one event loop, so such a
// build stalls all running matches (and every player's ping) at once: the
// server builds them at boot, or in short slices between room ticks.
//
// - The battlefields (Frontier synchronous, before listening; Redrock Canyon
//   and Ironfjord between rooms once listening): template, metadata, wire bytes,
//   surface graph, road graph, the bots' per-flag cover sets and the
//   structural template field.
// - Flat-floor maps (sliced, after listening): the bots' ground grid
//   (`navigationFloor` maps without a surface graph), so the first bot room on
//   one copies it (0.1 ms) instead of sweeping it in its first tick (20-60 ms).
// - The tick code itself (before listening): one throwaway Frontier Conquest
//   room with bots, stepped a second, so the first player's room does not
//   run its first tick cold (16-22 ms here, 55-75 ms on the production host).

import { createMapState, getMapMeta } from '../shared/worlddata.js';
import { MAP_IDS } from '../shared/modes.js';
import { prepareStructureTemplate, warmStructureTemplates } from './sim/structure.js';
import { groundNavigation, groundNavigationSteps, surfaceNavigation } from './bot-navigation.js';
import { roadGraph } from './bot-vehicle-driving.js';
import { CoverIndex } from './bot-cover.js';
import { isBattlefieldMap } from '../shared/world/battlefields.js';
import { GameEngine } from './game.js';
import { attachBots } from './bots.js';
import { mapEventsFor } from '../shared/conquest-map-events.js';
import { MAP_EVENT_CONTROLLERS } from './modes/conquest/map-events/registry.js';
import { TICK_MS } from './protocol/admission.js';

/**
 * Build a battlefield's (Frontier, Redrock Canyon) shared caches on a throwaway
 * pristine world. Returns the timings in ms: { total, cover, field } (field
 * null without structure).
 */
export function prepareBattlefield(id, { structural = true } = {}) {
  const started = performance.now();
  const mapMeta = getMapMeta(id);
  const world = createMapState(id);
  world.serializeWorld();
  world.mapFrame();
  // The template's smooth ground field (~150 ms), shared by every room of the map.
  world.groundField();
  surfaceNavigation(world);
  roadGraph({ mapMeta });
  // Cover, overwatch and armour sets of every flag (~10 ms per flag here, built
  // by the first Conquest room's bot commander otherwise); rooms clone them.
  const coverStarted = performance.now();
  new CoverIndex({ world, mapMeta }).ensure(mapMeta.conquest?.flags ?? []);
  const cover = performance.now() - coverStarted;
  // Its structural template field too (~110 ms here, ~400 ms on the production host):
  // built at the first Frontier room's creation it stalled every running room.
  const fieldStarted = performance.now();
  if (structural) prepareStructureTemplate(world);
  const field = structural ? performance.now() - fieldStarted : null;
  // Map event plans built from the pristine voxels (the Redrock Dam breach's ~50 ms flood timeline).
  for (const def of mapEventsFor(id)) MAP_EVENT_CONTROLLERS[def.id]?.prepare?.(world, def);
  return { total: performance.now() - started, cover, field };
}

/**
 * Asynchronous yielded variant of `prepareBattlefield` for post-listen
 * secondary battlefields (Redrock Canyon, Ironfjord). A single terrain build
 * or serialization can take longer than a second. Only begin these stages when
 * idle, checking again after each yield in case a player just opened a room.
 * The structure compiler already works in bounded slices between ticks.
 */
export async function prepareBattlefieldAsync(id, {
  structural = true,
  yieldStep = ms => new Promise(resolve => setTimeout(resolve, ms).unref()),
  schedule = (fn) => setImmediate(fn),
  isCancelled = () => false,
  isBusy = () => false,
} = {}) {
  // An idle wait can span an entire match. Keep it out of the boot timings.
  let pausedMs = 0;
  const workClock = () => performance.now() - pausedMs;
  const idleSlot = async () => {
    const before = performance.now();
    do {
      if (isCancelled()) return false;
      await yieldStep(isBusy() ? 500 : 20);
    } while (isBusy());
    pausedMs += performance.now() - before;
    return !isCancelled();
  };
  if (!await idleSlot()) return null;
  const started = workClock();
  const mapMeta = getMapMeta(id);
  if (!await idleSlot()) return null;

  const world = createMapState(id);
  if (!await idleSlot()) return null;

  world.serializeWorld();
  world.mapFrame();
  if (!await idleSlot()) return null;

  world.groundField();
  if (!await idleSlot()) return null;

  surfaceNavigation(world);
  if (!await idleSlot()) return null;

  roadGraph({ mapMeta });
  if (!await idleSlot()) return null;

  const coverStarted = workClock();
  const coverIndex = new CoverIndex({ world, mapMeta });
  for (const flag of mapMeta.conquest?.flags ?? []) {
    coverIndex.ensure([flag]);
    if (!await idleSlot()) return null;
  }
  const cover = workClock() - coverStarted;

  let field = null;
  if (structural) {
    const fieldStarted = performance.now();
    const slices = await warmStructureTemplates([() => world], { schedule, sliceMs: 2 });
    field = slices.reduce((ms, row) => ms + row.ms, 0);
    pausedMs += performance.now() - fieldStarted - field;
  }
  if (isCancelled()) return null;

  for (const def of mapEventsFor(id)) {
    if (!await idleSlot()) return null;
    MAP_EVENT_CONTROLLERS[def.id]?.prepare?.(world, def);
  }
  return { total: workClock() - started, cover, field };
}

/**
 * Step a throwaway Conquest room (one host and `bots` bots) on battlefield `id`
 * for `ticks` ticks, then dispose it: the engine's, the bots' and the vehicles'
 * code is compiled before a player's room runs it. Cold, a process's first
 * room's first tick took 16-22 ms here (55-75 ms on the production host); a
 * later room's 4-5 ms, on either battlefield. It never starts its clock, so
 * no room counts as ticking, and nothing it touches outlives it but the
 * per-process caches every room shares (as after any earlier match). Returns
 * { total, first } in ms (first: its first tick).
 */
export function warmConquestRoom(id, { ticks = 60, bots = 15 } = {}) {
  const started = performance.now();
  const engine = new GameEngine({ world: createMapState(id), mode: 'conquest', mapMeta: getMapMeta(id) });
  const host = 'boot-warmup';
  engine.addClient(host, 'Warm-up');
  engine.mode.policy.gateDeploy?.(host);
  const manager = attachBots(engine, bots);
  let first = 0;
  try {
    // As GameEngine.start: a bot room routes on the ground grid.
    groundNavigation(engine.world);
    for (let i = 0; i < ticks; i++) {
      const at = performance.now();
      engine.step(TICK_MS);
      if (i === 0) first = performance.now() - at;
    }
  } finally {
    engine.stop();
    manager.dispose();
    engine.removeClient(host);
  }
  return { total: performance.now() - started, first };
}

/** Frontier's shared caches (prepareBattlefield('frontier')). */
export function prepareFrontier(options = {}) {
  return prepareBattlefield('frontier', options);
}

/** Maps whose bots route on the flat ground grid (a navigation floor, no surface graph). */
export function groundGridMaps(ids = MAP_IDS) {
  return ids.filter(id => {
    const meta = getMapMeta(id);
    return meta?.navigation?.mode !== 'surface' && Number.isFinite(meta?.navigationFloor);
  });
}

/**
 * Run generator tasks in short time slices: each slice advances the current
 * task for at most `sliceMs`, then `schedule` decides when the next slice runs
 * (the server: right after a room tick, or at once while no room runs).
 * `tasks` are [label, () => generator]. Resolves with [{ label, ms, slices,
 * longest, built, error? }]; `built` is whether the generator returned a value
 * (a ground grid; null for a map without one).
 */
export function runSliced(tasks, { schedule = (fn) => setImmediate(fn), sliceMs = 2, now = () => performance.now() } = {}) {
  const queue = [...tasks];
  const timings = [];
  let current = null, resolved = false;
  return new Promise((resolve) => {
    const step = () => {
      const started = now();
      try {
        if (!current) {
          if (!queue.length) { resolved = true; resolve(timings); return; }
          const [label, start] = queue.shift();
          current = { row: { label, ms: 0, slices: 0, longest: 0, built: false }, steps: null, start };
          timings.push(current.row);
        }
        // The first slice also runs the task's setup (a map template build is not sliced).
        current.steps ??= current.start();
        let next;
        do next = current.steps.next(); while (!next.done && now() - started < sliceMs);
        if (next.done) { current.row.built = next.value != null; current = null; }
      } catch (error) {
        if (current) current.row.error = error?.message || String(error);
        current = null;
      } finally {
        // The slice belongs to the task it ran (the final, empty step resolves above and charges none).
        const row = timings[timings.length - 1], ms = now() - started;
        if (row && !resolved) { row.ms += ms; row.slices++; if (ms > row.longest) row.longest = ms; }
      }
      schedule(step);
    };
    schedule(step);
  });
}

/** A map's ground-grid warm-up as a generator: nothing for maps without a flat floor. */
function* groundGridSteps(id) {
  // Inside the first slice: reading the metadata builds the map's template.
  const meta = getMapMeta(id);
  if (meta?.navigation?.mode === 'surface' || !Number.isFinite(meta?.navigationFloor)) return null;
  return yield* groundNavigationSteps(createMapState(id));
}

/** Warm the ground grids of `maps` (default: all but the battlefields) in slices (see runSliced); maps without a flat floor finish at once. */
export function warmGroundGrids(maps = MAP_IDS.filter(id => !isBattlefieldMap(id)), options = {}) {
  return runSliced(maps.map(id => [id, () => groundGridSteps(id)]), options);
}
