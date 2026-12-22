// A slow computer never builds up a backlog of snapshots (server/protocol/tick-backlog.js).
// The real pacing, serializer and NetClient on a simulated clock: a page that draws four
// frames a second and reads at most ten messages per frame. The line itself is fast, so
// nothing on the socket shows that the page is behind. The page must stay close to the
// room, and end with every event, every block edit and the exact state of the room.
import assert from 'node:assert/strict';
import { mulberry32 } from '../shared/noise.js';
import { NetClient } from '../public/js/engine/netclient.js';
import { OWNER_ONLY_FIELDS, serializeTick, tickTextFor } from '../server/protocol/snapshot.js';
import { coalesceTick, linkMeasured, tickSent, tickSettled, ticksRead } from '../server/protocol/tick-backlog.js';

const STEP = 1000 / 60;
let clock = 0;
Object.defineProperty(globalThis, 'performance', { value: { now: () => clock }, configurable: true });

/** A room whose rows, keys and lists come, change and go; some state rides only some ticks. */
function* room(seconds) {
  const rng = mulberry32(11), pick = n => Math.floor(rng() * n);
  const players = ['me', 'b', 'c'].map(id => ({ id, x: 0, hp: 100, medkit: { active: false }, mag: [30, 6], reserve: [90, 12], cosmetics: { body: 'plain', hat: null } }));
  const vehicles = [{ id: 'v1', x: 0, seats: [{ id: 'driver', by: null }] }, { id: 'v2', x: 5, seats: [] }];
  const conquest = { flags: [['A', 0]], invasion: { wave: 1, lines: [1, 2] } };
  let serial = 0;
  for (let n = 1; n <= seconds * 60; n++) {
    for (const row of players) {
      row.x = Math.round(Math.sin(n / 40) * 5000) / 100;
      if (pick(40) === 0) row.mag = [pick(30), 6];
      if (pick(90) === 0) row.reserve = [pick(90), 12];
      if (pick(60) === 0) { if (row.quarryBlock) delete row.quarryBlock; else row.quarryBlock = 3; }
    }
    if (pick(200) === 0) { if (players.length > 2) players.pop(); else players.push({ id: 'c', x: 1, hp: 50, mag: [1, 1] }); }
    if (pick(100) === 0) vehicles[0] = { ...vehicles[0], x: n, seats: [{ id: 'driver', by: pick(2) ? 'me' : null }] };
    if (pick(100) === 0) { conquest.invasion.wave++; if (conquest.invasion.vote) delete conquest.invasion.vote; else conquest.invasion.vote = { kind: 'a' }; }
    const structures = n % 97 === 0 ? { structures: [[n, 'wall']] } : {};
    yield structuredClone({ t: 'tick', vehicles, mines: [], now: Math.round(n * STEP), players,
      match: { mode: 'conquest', phase: 'live', conquest: { ...conquest, invasion: { ...conquest.invasion, ...structures } } },
      blocks: Array.from({ length: pick(2) }, () => ({ i: pick(4000), v: pick(5) })),
      blockDamage: pick(3) ? [] : [{ x: pick(9), y: 1, z: pick(9), v: 2, progress: pick(4) / 4 }],
      events: Array.from({ length: pick(3) }, () => ({ kind: 'note', seq: ++serial })),
      ...(n % 3 === 0 ? { units: { t: Math.round(n * STEP), rows: [[1, n]] } } : {}) });
  }
}

class Line {
  constructor() { Line.last = this; this.readyState = 1; }
  send(text) { this.up.push([clock + this.half, text]); }
  close() {}
}
globalThis.WebSocket = Line;

/** Runs a room for one page; `reports` false plays a client that never says what it has read. */
async function play({ seconds, frameMs, perFrame, rttMs, reports = true }) {
  clock = 0;
  const net = new NetClient(), server = { id: 'me', snapshotHz: 60 }, down = [], up = [];
  const seen = { events: [], blocks: [], damage: new Map(), delay: 0, late: 0, ticks: 0, structures: null, rates: new Set() };
  const sent = { events: [], blocks: [], damage: new Map(), structures: null, bytes: 0, full: 0 };
  net.on('note', event => seen.events.push(event.seq));
  net.on('tick', (tick) => {
    seen.ticks++; seen.last = tick;
    seen.delay = Math.max(seen.delay, clock - tick.serverNow);
    for (const block of tick.blocks) seen.blocks.push([block.i, block.v]);
    seen.structures = tick.match.conquest.invasion.structures ?? seen.structures;
  });
  const connected = net.connect('ws://room', 'me');
  const line = Object.assign(Line.last, { up, half: rttMs / 2 });
  line.onopen();
  const deliver = (data) => { line.onmessage({ data }); };
  deliver(JSON.stringify({ t: 'welcome', id: 'me', mapBytes: 1, tickRate: 60, map: 'longwatch' }));
  deliver(new Uint8Array(1).buffer);
  await connected;
  let nextFrame = 0, last = null, seq = 0;
  const serverReads = () => {
    while (up.length && up[0][0] <= clock) {
      const message = JSON.parse(up.shift()[1]);
      if (!reports) continue;
      if (message.ack !== undefined) ticksRead(server, message.ack, clock);
      if (message.t === 'net' && message.diff) server.diffs = true;
      if (message.t === 'net' && message.hz) { server.snapshotHz = message.hz; seen.rates.add(message.hz); }
      if (message.t === 'ping') { linkMeasured(server, rttMs); down.push([clock + line.half, JSON.stringify({ t: 'pong', nonce: message.nonce, link: rttMs })]); }
    }
  };
  const page = () => {
    if (clock < nextFrame) return;
    nextFrame = clock + frameMs;
    for (let n = 0; n < perFrame && down.length && down[0][0] <= clock; n++) deliver(down.shift()[1]);
    net.interpolate(clock);
    net.sendInput({ yaw: 0, pitch: 0, seq: ++seq });
  };
  const send = (tick) => {
    const out = coalesceTick(server, tick, clock);
    if (!out) return;
    const text = tickTextFor(serializeTick(out, server.diffs ? server.before ?? null : null), 'me');
    if (server.diffs) server.before = out;
    sent.bytes += text.length; sent.full += JSON.stringify(out).length;
    tickSent(server, clock); tickSettled(server);
    down.push([clock + line.half, text]);
  };
  for (const tick of room(seconds)) {
    clock += STEP;
    serverReads();
    for (const event of tick.events) sent.events.push(event.seq);
    for (const { i, v } of tick.blocks) sent.blocks.push([i, v]);
    for (const { x, y, z, progress } of tick.blockDamage) sent.damage.set(`${x},${y},${z}`, progress);
    sent.structures = tick.match.conquest.invasion.structures ?? sent.structures;
    send(last = tick);
    page();
  }
  // The room stands still until the page has read everything.
  if (reports) for (let n = 0; n < 240; n++) {
    clock += STEP; serverReads();
    const { units: _units, ...rest } = last;
    send(last = structuredClone({ ...rest, now: last.now + 17, blocks: [], blockDamage: [], events: [] }));
    page();
  }
  const { bufferMs, linkMs, queueMs, snapshotHz } = net.networkStats;
  return { seen, sent, last, net, server, stats: { bufferMs, linkMs, queueMs, snapshotHz } };
}

const wanted = row => row.id === 'me' ? row : Object.fromEntries(Object.entries(row).filter(([key]) => !OWNER_ONLY_FIELDS.has(key)));
function complete({ seen, sent, last }, name) {
  assert.deepEqual(seen.events, sent.events, `${name}: every event once, in order`);
  assert.deepEqual(seen.blocks, sent.blocks, `${name}: every block edit, in order`);
  assert.deepEqual(seen.structures, sent.structures, `${name}: state that rides only some ticks is not lost`);
  assert.deepEqual(seen.last.players, last.players.map(wanted), `${name}: exact player rows`);
  assert.deepEqual(seen.last.vehicles, last.vehicles, `${name}: exact vehicle rows`);
  assert.deepEqual(seen.last.match, last.match, `${name}: exact match state`);
}

const slowPage = { seconds: 40, frameMs: 250, perFrame: 10, rttMs: 40 };
const before = await play({ ...slowPage, reports: false });
assert.ok(before.seen.delay > 5000, `without reports the page falls behind for good (${Math.round(before.seen.delay)} ms)`);
const slow = await play(slowPage);
complete(slow, 'slow page');
assert.ok(slow.seen.delay < 800, `the slow page stays close to the room (${Math.round(slow.seen.delay)} ms)`);
assert.deepEqual([...slow.seen.rates], [30, 20], 'it asks for fewer snapshots');
assert.ok(slow.stats.linkMs === 40 && slow.stats.queueMs > 50, 'its lag is told apart from the line');

// A good computer on a long line gets every tick, as a fraction of the bytes.
const far = await play({ seconds: 15, frameMs: STEP, perFrame: 99, rttMs: 250 });
complete(far, 'far page');
assert.equal(far.server.skippedTicks ?? 0, 0, 'a long line alone holds nothing back');
assert.ok(far.sent.bytes < far.sent.full * 0.7, `diffs are smaller than full ticks (${far.sent.bytes} of ${far.sent.full})`);
console.log(`ok - slow client: ${Math.round(slow.seen.delay)} ms behind at most (was ${Math.round(before.seen.delay)} ms and growing), `
  + `${slow.seen.events.length} events and ${slow.seen.blocks.length} block edits complete`, slow.stats, far.stats);
process.exit(0);
