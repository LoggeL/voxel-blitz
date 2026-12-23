/** Shared bounds for presentation buffering and authoritative hit rewind. */
// The buffer must cover at least one 60 Hz step (16.7 ms) plus arrival jitter
// so remote players interpolate between two real snapshots instead of
// extrapolating; 18 ms is the floor, noisy links adapt up to 180 ms
// (public/js/engine/network-timing.js).
export const NETWORK_PRESENTATION = Object.freeze({
  minBufferMs: 18,
  maxBufferMs: 180,
  defaultBufferMs: 40,
  maxExtrapolationMs: 75,
  minViewAgeMs: 25,
  maxViewAgeMs: 450,
  defaultViewAgeMs: 60,
});

/** Snapshot rates a client may ask for (`{t:'net', hz}`), in Hz. The room steps at the first. */
export const SNAPSHOT_RATES = Object.freeze([60, 30, 20]);

// --- merged ticks ----------------------------------------------------------
// A tick is a complete state apart from three delta lists. The server merges the
// ticks a slow client skips (server/protocol/tick-backlog.js), the client those
// that arrived within one frame.

export const TICK_DELTAS = Object.freeze(['blocks', 'blockDamage', 'events']);

// State that rides only some ticks: its absence means "nothing new", so a merge keeps the newest value.
const SPARSE_FIELDS = Object.freeze([
  ['units'],
  ['match', 'conquest', 'pch'],
  ['match', 'conquest', 'invasion', 'structures'],
  ['match', 'conquest', 'invasion', 'rebuild'],
  ['match', 'conquest', 'invasion', 'x', 'contraptions'],
]);
const read = (tick, path) => { let node = tick; for (const key of path) node = node?.[key]; return node ?? null; };
function write(node, path, value, depth = 0) {
  if (depth === path.length) return value;
  const key = path[depth];
  // The mode is gone (a rematch, another map): so is its state. `x` itself comes and goes.
  if (node === null || typeof node !== 'object') { if (path[depth - 1] !== 'x') return node; node = {}; }
  const child = write(node[key], path, value, depth + 1);
  return child === node[key] ? node : { ...node, [key]: child };
}

/** Remember the sparse values of a tick that is merged into a later one. */
export function noteSparse(kept, tick) {
  for (let i = 0; i < SPARSE_FIELDS.length; i++) {
    const value = read(tick, SPARSE_FIELDS[i]);
    if (value !== null) (kept ??= [])[i] = value;
  }
  return kept;
}

/** `tick` with the remembered sparse values it does not carry itself. */
export function withSparse(tick, kept) {
  if (kept) for (let i = 0; i < SPARSE_FIELDS.length; i++) {
    if (kept[i] !== undefined && read(tick, SPARSE_FIELDS[i]) === null) tick = write(tick, SPARSE_FIELDS[i], kept[i]);
  }
  return tick;
}

/** One snapshot for several, oldest first: the newest state and every delta in order. */
export function mergeTicks(ticks) {
  const last = ticks[ticks.length - 1];
  if (ticks.length < 2) return last;
  const merged = { ...last };
  for (const key of TICK_DELTAS) merged[key] = ticks.flatMap(tick => tick[key] ?? []);
  let kept = null;
  for (const tick of ticks) kept = noteSparse(kept, tick);
  return withSparse(merged, kept);
}

// --- tick diffs ------------------------------------------------------------
// A client that asked for them (`{t:'net', diff:true}`) gets only what differs from the
// tick it was sent before, marked `d:1`. Objects on TICK_NESTED and rows of TICK_ROWS (by
// id) are diffed key by key, with the vanished keys in '-'; anything else is sent whole.
// The result equals the full tick exactly (server/protocol/snapshot.js writes the diffs).

export const TICK_NESTED = Object.freeze({ match: { conquest: { invasion: {} } } });
export const TICK_ROWS = Object.freeze(['players', 'vehicles']);
export const isPlainRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const NONE = Object.freeze([]);

function joinObject(before, change, nested) {
  const gone = change['-'], out = {};
  // The old key order first: rows keep one shape for as long as they live.
  for (const key in before) {
    if (gone?.includes(key)) continue;
    const next = change[key];
    out[key] = next === undefined ? before[key]
      : nested?.[key] && isPlainRecord(next) && isPlainRecord(before[key]) ? joinObject(before[key], next, nested[key]) : next;
  }
  for (const key in change) if (key !== '-' && out[key] === undefined) out[key] = change[key];
  return out;
}

function joinRows(before, change) {
  if (!Array.isArray(change)) return before;
  const known = new Map();
  if (Array.isArray(before)) for (const row of before) known.set(row?.id, row);
  return change.map((row) => {
    const old = known.get(row?.id);
    if (!old) return row;
    for (const key in row) if (key !== 'id') return joinObject(old, row);
    return old;
  });
}

/** The full tick behind a diff; what did not change is the same object as in `before`. */
export function applyTickDiff(before, diff) {
  const { d, ...change } = diff; // eslint-disable-line no-unused-vars
  for (const key of TICK_ROWS) if (change[key]) change[key] = joinRows(before[key], change[key]);
  for (const key of TICK_DELTAS) change[key] ??= NONE;
  return joinObject(before, change, TICK_NESTED);
}
