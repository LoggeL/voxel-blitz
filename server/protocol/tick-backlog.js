// Per-client pacing of tick snapshots. Every tick is a complete state snapshot
// except three per-tick delta fields: `blocks` (voxel replacements), `blockDamage`
// (changed damage rows) and `events`. A client is not sent a tick
//   - while its earlier snapshots are still being compressed or written,
//   - while its game code is behind: it acknowledges the ticks it has read (`ack`,
//     a count, on its input or a `{t:'net'}` frame), and the oldest unread one is
//     older than its line explains. A browser reads the socket long before the page
//     gets to the messages, so nothing else shows that a slow computer falls behind,
//   - faster than the rate it asked for (`{t:'net', hz}`).
// The deltas of a skipped tick are held and merged into the next snapshot the
// client is sent, whose state fields are the newest. A lagging client thus
// receives fewer, fresher snapshots instead of a growing backlog that delays
// everything behind it (pongs, pings) until the hard queue limit drops the
// socket. A merged snapshot is an ordinary tick whose delta arrays cover several
// ticks; state that rides only some ticks is carried over (shared/networking.js).
import { SNAPSHOT_RATES, noteSparse, withSparse } from '../../shared/networking.js';

/** Snapshots allowed in flight (sent, not yet handed to the OS) per client. */
export const MAX_TICKS_IN_FLIGHT = 3;
/** Unread snapshots: the oldest may be as old as the line's round trip plus this (a few frames, wifi jitter). */
export const UNREAD_SLACK_MS = 100;
/** The round trip assumed before the first ping came back, and the most any line is granted. */
const UNKNOWN_LINK_MS = 300, MAX_UNREAD_MS = 1000;
/** A client that reads nothing still gets one snapshot this often. */
const SILENCE_MS = 1000;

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
  held ??= { blocks: [], blockDamage: new Map(), events: [], ticks: 0, bytes: 0, sparse: null };
  appendDeltas(held, tick, true);
  held.sparse = noteSparse(held.sparse, tick);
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
  return withSparse({ ...tick, blocks: held.blocks, blockDamage: [...held.blockDamage.values()], events: held.events }, held.sparse);
}

/** The oldest snapshot this client has not read is older than its line explains. */
export function isBehind(client, at, slackMs = UNREAD_SLACK_MS) {
  const unread = client.unreadTicks;
  if (!unread?.length || at - unread[unread.length - 1] >= SILENCE_MS) return false;
  return at - unread[0] > Math.min(MAX_UNREAD_MS, (client.linkMs ?? UNKNOWN_LINK_MS) + slackMs);
}

/**
 * Decide for one client and one tick: returns the snapshot to send now (the
 * tick, possibly carrying held deltas) or null when the tick was held. The
 * caller reports completion of each sent tick through `tickSettled`.
 */
export function coalesceTick(client, tick, at = performance.now()) {
  const every = SNAPSHOT_RATES[0] / (client.snapshotHz ?? SNAPSHOT_RATES[0]);
  if ((client.heldTick?.ticks ?? 0) + 1 < every || (client.ticksInFlight ?? 0) >= MAX_TICKS_IN_FLIGHT || isBehind(client, at)) {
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
export function tickSent(client, at = performance.now()) {
  client.ticksInFlight = (client.ticksInFlight ?? 0) + 1;
  client.ticksSent = (client.ticksSent ?? 0) + 1;
  client.unreadTicks?.push(at);
}

/** A tick send completed (written or failed). */
export function tickSettled(client) {
  client.ticksInFlight = Math.max(0, (client.ticksInFlight ?? 0) - 1);
}

/** The client's game code has read `count` ticks on this socket. The first report turns the accounting on. */
export function ticksRead(client, count, at = performance.now()) {
  const sent = client.ticksSent ?? 0;
  if (!Number.isSafeInteger(count) || count < 0 || count > sent) return;
  client.unreadTicks ??= new Array(sent - count).fill(at);
  const read = client.unreadTicks.length - (sent - count);
  if (read > 0) client.unreadTicks.splice(0, read);
}

/** A round trip answered by the client's network stack, whatever its game is doing. */
export function linkMeasured(client, ms) {
  const recent = client.linkSamples ??= [];
  recent.push(ms);
  if (recent.length > 4) recent.shift();
  client.linkMs = Math.min(...recent);
}

/** Held deltas belong to the world they were made in: drop them on a map change. */
export function resetHeldTicks(client) {
  client.heldTick = null;
}
