// The room's beat. setInterval counts in whole milliseconds: 16.667 ms became 16.2 ms on
// the production host (rooms ran 2.7 % too fast) and 17.3 ms elsewhere, and a client's clock
// never settles on such a room. Here every tick is due at a fixed time of its own.

/** Ticks a room may be behind and still catch up; what is older is dropped (the room runs late, it does not race). */
const MAX_DEBT_TICKS = 2;

/** Calls `tick` every `intervalMs`, on average exactly. Returns the function that stops it. */
export function startTicker(intervalMs, tick) {
  let due = performance.now() + intervalMs, timer = null, immediate = null, stopped = false;
  const wait = () => {
    if (stopped) return;
    const left = due - performance.now();
    if (left >= 1) timer = setTimeout(wait, Math.floor(left));
    // The last fraction of a millisecond, and every catch-up tick: sockets are served in between.
    else if (left > 0) immediate = setImmediate(wait);
    else run();
  };
  const run = () => {
    due = Math.max(due, performance.now() - MAX_DEBT_TICKS * intervalMs) + intervalMs;
    try { tick(); } finally { if (!stopped) immediate = setImmediate(wait); }
  };
  timer = setTimeout(wait, Math.max(1, Math.floor(intervalMs)));
  return () => {
    stopped = true;
    clearTimeout(timer);
    clearImmediate(immediate);
  };
}
