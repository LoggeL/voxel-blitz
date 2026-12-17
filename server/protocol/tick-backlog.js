// Per-client backpressure for tick snapshots. Every tick is a complete state
// snapshot except three per-tick delta fields: `blocks` (voxel replacements),
// `blockDamage` (changed damage rows) and `events`. When a client's socket is
// behind (its earlier snapshots are still being compressed or written), the
// tick is not queued behind them; its deltas are held and merged into the next
// snapshot the client is sent, whose state fields are the newest. A lagging
// client thus receives fewer, fresher snapshots instead of a growing backlog
// that delays everything behind it (pongs, pings) until the hard queue limit
// drops the socket. The wire format is unchanged: a merged snapshot is an
// ordinary tick whose delta arrays cover several ticks. Invasion `units` and
// `match.conquest.invasion.structures` ride only some ticks, so the newest held
// rows go with a tick that has none.

/** Snapshots allowed in flight (sent, not yet handed to the OS) per client. */
export const MAX_TICKS_IN_FLIGHT = 3;

const damageKey = row => `${row.x},${row.y},${row.z}`;

// Only stalled peers need this accounting. Snapshot arrays and damage rows are
// immutable and shared across recipients, so size each at most once per tick.
// Count one comma per row. The array brackets in the eventual frame cover the
// final comma and sendFrame still checks the exact size of the whole snapshot.
const sizes = new WeakMap();
function deltaBytes(value) {
  let bytes = sizes.get(value);
  if (bytes === undefined) {
    bytes = Buffer.byteLength(JSON.stringify(value)) + (Array.isArray(value) ? -1 : 1);
    sizes.set(value, bytes);
  }
  return bytes;
}

/** Accumulate one skipped tick's deltas into `held` (null starts a new hold). */
export function holdTickDeltas(held, tick) {
  held ??= { blocks: [], blockDamage: new Map(), events: [], ticks: 0, bytes: 0, units: null, structures: null };
  appendDeltas(held, tick, true);
  if (tick.units) held.units = tick.units;
  const structures = tick.match?.conquest?.invasion?.structures;
  if (structures) held.structures = structures;
  held.ticks++;
  return held;
}

function appendDeltas(held, tick, account) {
  if (Array.isArray(tick.blocks) && tick.blocks.length) {
    if (account) held.bytes += deltaBytes(tick.blocks);
    for (const row of tick.blocks) held.blocks.push(row);
  }
  // Damage rows are absolute per voxel: a later row for the same voxel wins.
  if (Array.isArray(tick.blockDamage)) for (const row of tick.blockDamage) {
    const key = damageKey(row);
    if (account) {
      const previous = held.blockDamage.get(key);
      held.bytes += deltaBytes(row) - (previous ? deltaBytes(previous) : 0);
    }
    held.blockDamage.delete(key);
    held.blockDamage.set(key, row);
  }
  if (Array.isArray(tick.events) && tick.events.length) {
    if (account) held.bytes += deltaBytes(tick.events);
    for (const event of tick.events) held.events.push(event);
  }
}

/** The tick to send carrying the held deltas first, in order, then its own. */
export function mergeHeldDeltas(held, tick) {
  if (!held) return tick;
  appendDeltas(held, tick, false);
  const conquest = tick.match?.conquest, invasion = conquest?.invasion;
  return { ...tick, blocks: held.blocks, blockDamage: [...held.blockDamage.values()], events: held.events,
    ...(held.units && !tick.units ? { units: held.units } : {}),
    ...(held.structures && invasion && !invasion.structures
      ? { match: { ...tick.match, conquest: { ...conquest, invasion: { ...invasion, structures: held.structures } } } } : {}) };
}

/**
 * Decide for one client and one tick: returns the snapshot to send now (the
 * tick, possibly carrying held deltas) or null when the tick was held. The
 * caller reports completion of each sent tick through `tickSettled`.
 */
export function coalesceTick(client, tick) {
  if ((client.ticksInFlight ?? 0) >= MAX_TICKS_IN_FLIGHT) {
    client.heldTick = holdTickDeltas(client.heldTick ?? null, tick);
    client.skippedTicks = (client.skippedTicks ?? 0) + 1;
    return null;
  }
  const held = client.heldTick ?? null;
  // A send that carries held deltas (the diagnostics report the count).
  if (held) client.mergedSends = (client.mergedSends ?? 0) + 1;
  const out = mergeHeldDeltas(held, tick);
  client.heldTick = null;
  return out;
}

/** A tick send was handed to the socket (counts until tickSettled). */
export function tickSent(client) {
  client.ticksInFlight = (client.ticksInFlight ?? 0) + 1;
}

/** A tick send completed (written or failed). */
export function tickSettled(client) {
  client.ticksInFlight = Math.max(0, (client.ticksInFlight ?? 0) - 1);
}

/** Held deltas belong to the world they were made in: drop them on a map change. */
export function resetHeldTicks(client) {
  client.heldTick = null;
}
