// A client may open a second socket for the same game (`{t:'line', key}`, the key comes
// with its welcome). TCP delivers in order: one lost packet holds back everything sent
// after it for a round trip or more, and the game stands still. Two sockets do not wait
// for each other, so snapshots take turns on them. Each line is a chain of its own: its
// diffs build on the tick it carried last, and it carries the deltas of every tick since
// then. When a packet is lost, the snapshot after it arrives on the other line, on time
// and complete. A line whose snapshots stay unread is left alone until it recovers.
//
// Ticks for such clients carry `n`, the number of the room's tick, and `k`, how many
// events and block edits each earlier tick covered by this snapshot put into it, as
// [events, blocks, events, blocks, ...]. The client skips what the other line already
// brought (public/js/engine/netclient.js _freshTick).
//
// What the client sends goes out on both lines with a counter `u`; the first copy counts.
import { SNAPSHOT_RATES } from '../../shared/networking.js';
import { MAX_TICKS_IN_FLIGHT, UNREAD_SLACK_MS, holdTickDeltas, isBehind, mergeHeldDeltas } from './tick-backlog.js';

/** With another line to turn to, a snapshot counts as stuck this much later than the round trip explains. */
export const STUCK_SLACK_MS = 35;

const serials = new WeakMap();
/** The room's number for a tick. `source` is one object per tick, the same for every member. */
export function tickNumber(room, source) {
  let serial = serials.get(room);
  if (!serial) serials.set(room, serial = { n: 0, source: null });
  if (serial.source !== source) { serial.source = source; serial.n++; }
  return serial.n;
}

const counts = tick => [tick.events?.length ?? 0, tick.blocks?.length ?? 0];

function hold(line, tick) {
  let held = line.heldTick;
  // Taking turns, a line holds one tick at a time: keep it as it is, the merge is shared (`pairs`).
  if (!held) { line.heldTick = { first: tick, ticks: 1, bytes: 0 }; return; }
  if (held.first) {
    const { first } = held;
    held = line.heldTick = holdTickDeltas(null, first);
    held.counts = counts(first);
  }
  holdTickDeltas(held, tick);
  held.counts.push(...counts(tick));
}

const singles = new WeakMap(), pairs = new WeakMap();
/** What a line sends now: this tick and all it held. Equal for all clients at the same point, so it is serialized once. */
function take(line, tick, n) {
  const held = line.heldTick;
  line.heldTick = null;
  if (!held) {
    let single = singles.get(tick);
    if (!single) singles.set(tick, single = { ...tick, n, k: [] });
    return single;
  }
  if (!held.first) return { ...mergeHeldDeltas(held, tick), n, k: held.counts };
  let pair = pairs.get(tick);
  if (!pair) pairs.set(tick, pair = new WeakMap());
  let merged = pair.get(held.first);
  if (!merged) pair.set(held.first, merged = { ...mergeHeldDeltas(holdTickDeltas(null, held.first), tick), n, k: counts(held.first) });
  return merged;
}

const readCount = line => (line.ticksSent ?? 0) - (line.unreadTicks?.length ?? Infinity);

/**
 * Choose the line for tick `n`, or none (the tick is held). The client's own fields are
 * its first line; `client.side` is the second. Returns `{ line, tick }` or null.
 */
export function offerTick(client, tick, n, at = performance.now()) {
  const every = SNAPSHOT_RATES[0] / (client.snapshotHz ?? SNAPSHOT_RATES[0]);
  // The second line waits until the first one has delivered what must come before (sideWaits).
  const side = client.side?.ws.readyState === 1 && readCount(client) >= client.side.after ? client.side : null;
  const ready = (line, slack) => (line.ticksInFlight ?? 0) < MAX_TICKS_IN_FLIGHT && !isBehind(line, at, slack);
  let line = null;
  if (n % every === 0 || n - (client.sentNumber ?? -Infinity) >= every) {
    const [turn, other] = side && Math.floor(n / every) % 2 ? [side, client] : [client, side];
    if (!other) line = ready(turn, UNREAD_SLACK_MS) ? turn : null;
    else line = ready(turn, STUCK_SLACK_MS) ? turn : ready(other, STUCK_SLACK_MS) ? other
      : ready(turn, UNREAD_SLACK_MS) ? turn : ready(other, UNREAD_SLACK_MS) ? other : null;
  }
  if (line !== client) hold(client, tick);
  if (client.side && line !== client.side) hold(client.side, tick);
  if (!line) {
    client.skippedTicks = (client.skippedTicks ?? 0) + 1;
    client.skipping = true;
    return null;
  }
  if (client.skipping) { client.skipping = false; client.mergedSends = (client.mergedSends ?? 0) + 1; }
  client.sentNumber = n;
  return { line, tick: take(line, tick, n) };
}

/** What was just sent on the first line must be read before a snapshot on the second one is. */
export function sideWaits(client) {
  if (client.side) client.side.after = (client.ticksSent ?? 0) + 1;
}

export function openSide(client, ws) {
  client.side = { ws, id: client.id, tickDiffs: true, alive: true, after: 0, early: [] };
  sideWaits(client);
  return client.side;
}

/** Messages the second line may be ahead of the first (about four seconds of play). */
const MAX_EARLY = 256;

/**
 * The messages to act on now that `message` with counter `u` came on `line`: none for a second
 * copy, several when it was the one others were waiting for. Without a counter only the first line counts.
 */
export function takeCopies(client, line, u, message) {
  if (u === undefined) return line === client ? [message] : [];
  const taken = client.messagesTaken ?? 0;
  if (!Number.isSafeInteger(u) || u <= taken) return [];
  // The second line does not carry what was sent before it opened. What comes after a gap waits
  // for the first line to fill it; if too much waits, the first line brings that as well.
  if (line !== client && u !== taken + 1) {
    if (line.early.length >= MAX_EARLY) line.early.length = 0;
    line.early.push([u, message]);
    return [];
  }
  client.messagesTaken = u;
  const now = [message], early = client.side?.early;
  while (early?.length && early[0][0] <= client.messagesTaken + 1) {
    const [next, waiting] = early.shift();
    if (next === client.messagesTaken + 1) { client.messagesTaken = next; now.push(waiting); }
  }
  return now;
}
