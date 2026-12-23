// One player on a simulated line: the real NetClient, serializer and snapshot pacing on a
// simulated clock, so results repeat exactly and do not depend on the computer. The line
// behaves the way TCP shows packet loss to a browser: a lost packet is sent again and
// everything behind it on the same connection waits for it.
import { mulberry32 } from '../../shared/noise.js';

export const STEP_MS = 1000 / 60;

/** half: one way in ms. jitter: mean extra delay. loss: share of packets. outage: [every s, from ms, to ms] with no packet at all. */
export const LINES = Object.freeze({
  cable: { half: 10, jitter: 0.3, loss: 0 },
  wifi: { half: 12, jitter: 3, loss: 0.01, outage: [5, 50, 120] },
  mobile: { half: 30, jitter: 7, loss: 0.02, outage: [8, 80, 200] },
  bad: { half: 25, jitter: 5, loss: 0.05 },
});

let clock = 0, order = 0;
let queue = [];
const timers = new Map();
/** Run `fn` at simulated time `t`. */
function at(t, fn) {
  const entry = { t: Math.max(clock, t), order: ++order, fn };
  let low = 0, high = queue.length;
  while (low < high) { const mid = (low + high) >> 1; if (queue[mid].t <= entry.t) low = mid + 1; else high = mid; }
  queue.splice(low, 0, entry);
  return entry;
}
Object.defineProperty(globalThis, 'performance', { value: { now: () => clock }, configurable: true });
const arm = (fn, ms, every) => {
  const id = ++order;
  const fire = () => { if (!timers.has(id)) return; if (every) timers.set(id, at(clock + ms, fire)); else timers.delete(id); fn(); };
  timers.set(id, at(clock + ms, fire));
  return id;
};
const disarm = (id) => { timers.delete(id); };
Object.assign(globalThis, { setTimeout: (fn, ms = 0) => arm(fn, ms, false), setInterval: (fn, ms) => arm(fn, ms, true), clearTimeout: disarm, clearInterval: disarm });

/** The moments without any packet, the same for every connection of the line. */
function outagesOf(line, seconds, rng) {
  const list = [];
  if (line.outage) for (let t = 3000; t < seconds * 1000;) {
    const [every, from, to] = line.outage;
    t += every * 1000 * (0.5 + rng());
    list.push([t, t + from + (to - from) * rng()]);
  }
  return list;
}

/** One direction of one connection: returns `send(bytes, deliver)`. */
function direction(line, outages, rng) {
  const rtt = line.half * 2 + line.jitter * 2;
  let delivered = 0, last = -Infinity, gap = 100;
  const outageAt = t => outages.find(([from, to]) => t >= from && t < to);
  const trip = () => line.half - Math.log(1 - rng()) * line.jitter;
  const arrival = (t) => {
    let hole = outageAt(t);
    if (!hole && rng() >= line.loss) return t + trip();
    // The sender notices when something sent later is acknowledged, or else by its timeout.
    let timeout = Math.max(200, rtt * 1.5) + rtt;
    let again = Math.min((hole ? hole[1] : t) + gap + rtt * 1.25, t + timeout);
    for (;;) {
      hole = outageAt(again);
      if (!hole && rng() >= line.loss) return again + trip();
      timeout *= 2;
      again += timeout;
    }
  };
  return (bytes, deliver) => {
    if (clock > last) { gap += (Math.min(200, clock - last) - gap) * 0.2; last = clock; }
    for (let left = bytes; left > 0; left -= 1400) delivered = Math.max(delivered, arrival(clock));
    at(delivered, deliver);
  };
}

/** What a text costs on the wire: consecutive frames compress to about a third (server/index.js COMPRESSION). */
const wireBytes = text => (text.length < 300 ? text.length : text.length * 0.35) + 46;

/**
 * Plays `room(seconds)`, a generator of ticks, for one player.
 * `code`: { NetClient, snapshot, backlog, lines }, the modules of the checkout to play; without `lines` there is one line.
 * `beat(n)`: when tick n is made. `urgent`: an input that changes is sent with the next frame, not in the next 60 Hz slot.
 * `firstFrame`: the page draws nothing before that time (ms), as while a map loads.
 * `cut`: times (ms) at which the second line is closed. `hitches`: [[ms, length], ...], times in which the page does nothing.
 */
export async function play({ code, line, room, seconds, seed = 1, frameMs = 1000 / 60, beat = n => n * STEP_MS, urgent = false, twoLines = true, cut = [], hitches = [], firstFrame = 0, onTick = null, onNet = null }) {
  clock = 0; order = 0; queue = []; timers.clear();
  const rng = mulberry32(seed * 7919), outages = outagesOf(line, seconds, rng);
  const { serializeTick, tickTextFor } = code.snapshot, { coalesceTick, linkMeasured, tickSent, tickSettled, ticksRead } = code.backlog;
  const lines = twoLines ? code.lines : null;
  const server = { id: 'me', ws: { readyState: 1 }, tickDiffs: false }, theRoom = {}, traffic = { down: 0, up: 0, sockets: 0 };
  const marks = { taken: new Set(), pending: [] };

  /** Page code runs now, or when the page moves again. */
  const page = (fn) => {
    const hitch = hitches.find(([from, length]) => clock >= from && clock < from + length);
    if (hitch) at(hitch[0] + hitch[1], fn); else fn();
  };

  class Socket {
    constructor() {
      this.readyState = 0; this.bufferedAmount = 0; this.state = null;
      const calm = traffic.sockets++ === 0;
      this.up = direction(line, outages, rng); this.down = direction(line, outages, rng);
      this.end = { readyState: 1, socket: this };
      at(clock + line.half * (calm ? 0 : 4), () => { this.readyState = 1; this.onopen?.(); });
    }
    send(text) {
      if (this.readyState !== 1) return;
      const bytes = wireBytes(text);
      traffic.up += bytes;
      this.up(bytes, () => { if (this.readyState === 1) receive(this, JSON.parse(text)); });
    }
    reply(text) {
      const bytes = typeof text === 'string' ? wireBytes(text) : text.byteLength;
      traffic.down += bytes;
      this.down(bytes, () => page(() => { if (this.readyState === 1) this.onmessage?.({ data: text }); }));
    }
    close(code = 1000) {
      if (this.readyState === 3) return;
      this.readyState = this.end.readyState = 3;
      if (server.side?.ws === this.end) server.side = null;
      at(clock, () => this.onclose?.({ code }));
    }
  }
  globalThis.WebSocket = Socket;

  /** What server/index.js does with a frame. */
  function receive(socket, message) {
    if (message.t === 'join') {
      socket.state = server; server.ws = socket.end;
      socket.reply(JSON.stringify({ t: 'welcome', id: 'me', mapBytes: 1, tickRate: 60, map: 'longwatch', ...(lines ? { line: 'key' } : {}) }));
      socket.reply(new Uint8Array(1).buffer);
      return;
    }
    if (message.t === 'line') { socket.state = lines.openSide(server, socket.end); return; }
    if (message.ack !== undefined) ticksRead(server, message.ack, clock);
    if (message.ack2 !== undefined && server.side) ticksRead(server.side, message.ack2, clock);
    if (message.t === 'net') { if (message.diff) server.tickDiffs = true; if (message.hz) server.snapshotHz = message.hz; return; }
    if (message.t === 'ping') {
      linkMeasured(socket.state, line.half * 2 + line.jitter);
      socket.reply(JSON.stringify({ t: 'pong', nonce: message.nonce }));
      return;
    }
    for (const copy of lines ? lines.takeCopies(server, socket.state, message.u, message) : [message]) {
      onMessage?.(copy);
      if (copy.t === 'input') while (marks.pending.length && marks.pending[0].seq <= copy.seq) marks.taken.add(marks.pending.shift());
    }
  }
  let onMessage = null;

  function send(target, tick) {
    const text = tickTextFor(serializeTick(tick, target.tickDiffs ? target.lastTick ?? null : null), 'me');
    if (target.tickDiffs) target.lastTick = tick;
    tickSent(target, clock);
    tickSettled(target);
    target.ws.socket.reply(text);
  }

  const net = new code.NetClient();
  const seen = { messages: [] };
  onMessage = message => seen.messages.push(message);
  const connected = net.connect('ws://room', 'me');
  while (!net.id || net._connectAbort) { const next = queue.shift(); clock = next.t; next.fn(); await null; }
  await connected;
  onNet?.(net, seen);

  const start = clock, over = start + beat(seconds * 60), made = [], stats = { lag: [], age: [], act: [], react: [], ping: [], buffer: [], frames: 0, dry: 0, stale: 0 };
  let n = 0;
  const waiting = [], ticks = room(seconds);
  const step = () => {
    const { value: tick, done } = ticks.next();
    if (done) return;
    made[++n] = clock;
    made.t0 ??= tick.now;
    // An input counts from the tick that uses it.
    for (const mark of marks.taken) { stats.act.push(clock - mark.at); mark.tick = n; waiting.push(mark); }
    marks.taken.clear();
    if (server.side && !server.numbered && !server.heldTick) server.numbered = true;
    if (server.numbered) {
      const offer = lines.offerTick(server, tick, lines.tickNumber(theRoom, tick), clock);
      if (offer) send(offer.line, offer.tick);
    } else {
      const out = coalesceTick(server, tick, clock);
      if (out) send(server, out);
    }
    at(start + beat(n + 1), step);
  };
  at(start + beat(1), step);

  let newest = 0;
  net.on('tick', (tick) => { newest = Math.round((tick.serverNow - made.t0) / STEP_MS) + 1; onTick?.(tick); });
  /** When the server was at this room time. */
  const madeAt = (roomTime) => {
    const at = (roomTime - made.t0) / STEP_MS + 1, whole = Math.floor(at);
    return whole >= 1 && made[whole + 1] ? made[whole] + (made[whole + 1] - made[whole]) * (at - whole) : made[n] + (at - n) * STEP_MS;
  };
  let seq = 0, slot = 0, edge = null, nextEdge = 3000;
  const frame = () => {
    net.interpolate(clock);
    if (clock > start + 3000 && clock < over && newest) {
      stats.frames++;
      const age = clock - made[newest], shown = net.presentedServerTime(clock);
      stats.age.push(age);
      stats.lag.push(clock - madeAt(shown));
      if (shown > net.latestSnapshots.at(-1).serverNow) stats.dry++;
      if (age > line.half + 100) stats.stale++;
      stats.ping.push(net.networkStats.pingMs);
      stats.buffer.push(net.networkStats.bufferMs);
      while (waiting.length && waiting[0].tick <= newest) stats.react.push(clock - waiting.shift().at);
    }
    // The player presses something a few times a second; the sender has 60 slots a second (local-player.js).
    if (clock >= nextEdge) { edge ??= { at: nextEdge }; nextEdge += 60 + rng() * 200; }
    slot += frameMs;
    if (slot >= STEP_MS - 1e-6 || (urgent && edge)) {
      slot = slot >= STEP_MS - 1e-6 ? slot % STEP_MS : 0;
      net.sendInput({ yaw: 0, pitch: 0 });
      seq++;
      if (edge) { marks.pending.push({ ...edge, seq }); edge = null; }
    }
    at(clock + frameMs, () => page(frame));
  };
  at(Math.max(clock + 5, firstFrame), frame);
  for (const ms of cut) at(ms, () => server.side?.ws.socket.close(1006));

  const end = over + 5000;
  while (queue.length && queue[0].t <= end) {
    const next = queue.shift();
    clock = next.t;
    next.fn();
  }
  const pick = (values, ...ps) => { const s = [...values].sort((a, b) => a - b); return ps.map(p => s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]) : null); };
  const span = (over - start) / 1000;
  const report = {
    ping: pick(stats.ping, 0.5, 0.95, 1), lag: pick(stats.lag, 0.5, 0.95, 0.99), age: pick(stats.age, 0.5, 0.95, 0.99),
    act: pick(stats.act, 0.5, 0.95, 0.99), react: pick(stats.react, 0.5, 0.95, 0.99), buffer: pick(stats.buffer, 0.5, 0.95),
    dry: +(stats.dry / stats.frames * 100).toFixed(1), stalled: +(stats.stale * frameMs / 1000 / span * 60).toFixed(2),
    downKBs: +(traffic.down / 1024 / span).toFixed(1), upKBs: +(traffic.up / 1024 / span).toFixed(1), sockets: traffic.sockets,
  };
  stats.start = start;
  net.close();
  return { report, seen, net, server, stats };
}

/**
 * A room whose rows, keys and lists come, change and go; some state rides only some ticks.
 * It stands still for the last two seconds, so that everything can arrive.
 */
export function* sampleRoom(seconds, seed = 11, bodies = 3) {
  const rng = mulberry32(seed), pick = n => Math.floor(rng() * n);
  const players = Array.from({ length: bodies }, (_, i) => ({ id: i ? `b${i}` : 'me', x: 0, z: 0, yaw: 0, hp: 100, state: 'alive', mag: [30, 6], reserve: [90, 12] }));
  const invasion = { wave: 1 };
  let serial = 0, last = null;
  for (let n = 1; n <= seconds * 60 + 120; n++) {
    if (n > seconds * 60) {
      const { units, ...rest } = last;
      yield structuredClone({ ...rest, now: Math.round((100_000 + n * STEP_MS) * 10) / 10, blocks: [], blockDamage: [], events: [] });
      continue;
    }
    for (const [i, row] of players.entries()) {
      row.x = Math.round(Math.sin((n + i * 9) / 40) * 5000) / 100;
      row.z = Math.round(Math.cos((n + i * 7) / 50) * 5000) / 100;
      row.yaw = Math.round(Math.sin(n / 30 + i) * 3000) / 1000;
      if (pick(40) === 0) row.mag = [pick(30), 6];
    }
    if (pick(100) === 0) invasion.wave++;
    const structures = n % 97 === 0 ? { structures: [[n, 'wall']] } : {};
    yield last = structuredClone({ t: 'tick', vehicles: [], now: Math.round((100_000 + n * STEP_MS) * 10) / 10, players,
      match: { mode: 'conquest', phase: 'live', conquest: { flags: [['A', 0]], invasion: { ...invasion, ...structures } } },
      blocks: Array.from({ length: pick(2) }, () => ({ i: pick(4000), v: pick(5) })),
      blockDamage: pick(3) ? [] : [{ x: pick(9), y: 1, z: pick(9), v: 2, progress: pick(4) / 4 }],
      events: Array.from({ length: pick(3) }, () => ({ kind: 'note', seq: ++serial })),
      ...(n % 3 === 0 ? { units: { t: Math.round(n * STEP_MS), rows: [[1, n]] } } : {}) });
  }
}
