// Two sockets for one game (server/protocol/tick-lines.js, public/js/engine/second-line.js) on
// simulated lines that lose packets: every event, block edit and message arrives exactly once and
// in order, the state is exact, and a lost packet no longer holds up the game.
import assert from 'node:assert/strict';

import { LINES, STEP_MS, play, sampleRoom } from './lib/line-simulator.mjs';
import { NetClient } from '../public/js/engine/netclient.js';
import { OWNER_ONLY_FIELDS } from '../server/protocol/snapshot.js';
import * as snapshot from '../server/protocol/snapshot.js';
import * as backlog from '../server/protocol/tick-backlog.js';
import * as tickLines from '../server/protocol/tick-lines.js';

const code = { NetClient, snapshot, backlog, lines: tickLines };
const wanted = row => row.id === 'me' ? row : Object.fromEntries(Object.entries(row).filter(([key]) => !OWNER_ONLY_FIELDS.has(key)));

async function match(name, options) {
  const sent = { events: [], blocks: [], damage: new Map(), last: null }, got = { events: [], blocks: [], damage: new Map(), last: null, units: [], structures: null };
  const asked = [];
  const result = await play({ code, seconds: 40, ...options,
    room: function* (seconds) {
      for (const tick of sampleRoom(seconds, options.seed)) {
        for (const event of tick.events) sent.events.push(event.seq);
        for (const { i, v } of tick.blocks) sent.blocks.push([i, v]);
        for (const { x, y, z, progress } of tick.blockDamage) sent.damage.set(`${x},${y},${z}`, progress);
        sent.structures = tick.match.conquest.invasion.structures ?? sent.structures;
        sent.units = tick.units ?? sent.units;
        sent.last = tick;
        yield tick;
      }
    },
    onNet(net) {
      net.on('note', event => got.events.push(event.seq));
      // Something is asked for now and then; each must reach the server once, in order.
      let serial = 0;
      const ask = () => { asked.push(++serial); net._sendJson({ t: 'chat', text: String(serial) }); if (serial < 150) setTimeout(ask, 230); };
      setTimeout(ask, 1);
    },
    onTick(tick) {
      assert.ok(!got.last || tick.serverNow > got.last.serverNow, `${name}: room time only goes forward`);
      got.last = tick;
      for (const block of tick.blocks) got.blocks.push([block.i, block.v]);
      for (const { x, y, z, progress } of tick.blockDamage) got.damage.set(`${x},${y},${z}`, progress);
      got.structures = tick.match.conquest.invasion.structures ?? got.structures;
      got.units = tick.units ?? got.units;
    } });
  // What happened long before the first frame is not played afterwards (the snapshot ring).
  const unseen = options.firstFrame ? sent.events.length - got.events.length : 0;
  assert.ok(unseen < 200, `${name}: ${unseen} events unseen`);
  assert.deepEqual(got.events, sent.events.slice(unseen), `${name}: every event once, in order`);
  assert.deepEqual(got.blocks, sent.blocks, `${name}: every block edit once, in order`);
  assert.deepEqual(got.damage, sent.damage, `${name}: exact block damage`);
  assert.deepEqual(got.structures, sent.structures, `${name}: state that rides only some ticks is not lost`);
  assert.deepEqual(got.units, sent.units, `${name}: the newest units`);
  assert.deepEqual(got.last.players, sent.last.players.map(wanted), `${name}: exact player rows`);
  assert.deepEqual(got.last.match, { ...sent.last.match, conquest: got.last.match.conquest }, `${name}: exact match state`);
  assert.ok(got.last.serverNow > sent.last.now - 500, `${name}: the room is followed to its end`);
  assert.deepEqual(result.seen.messages.filter(m => m.t === 'chat').map(m => Number(m.text)), asked, `${name}: every message once, in order`);
  const inputs = result.seen.messages.filter(m => m.t === 'input').map(m => m.seq);
  assert.ok(inputs.every((seq, i) => seq === i + 1), `${name}: every input once, in order`);
  return result.report;
}

const cable = await match('cable', { line: LINES.cable, seed: 1 });
assert.equal(cable.sockets, 2);
assert.ok(cable.lag[1] <= 32, `on a clean line the screen is ${cable.lag[1]} ms behind the room (line 10, step 17)`);

for (const [name, seed] of [['wifi', 2], ['mobile', 3], ['bad', 4]]) {
  const one = await match(`${name}, one line`, { line: LINES[name], seed, twoLines: false });
  const two = await match(name, { line: LINES[name], seed });
  assert.ok(two.react[2] < one.react[2] && two.lag[1] < one.lag[1] && two.stalled < one.stalled,
    `${name}: two lines beat one (${JSON.stringify(two)} against ${JSON.stringify(one)})`);
}

// The second line dies again and again, and comes back while the first one is behind.
let opened = 0;
for (const [name, seed] of [['mobile', 1], ['mobile', 2], ['bad', 3], ['bad', 4]]) {
  const cuts = await match(`${name}, second line cut`, { line: LINES[name], seed, cut: [3000, 6000, 9500, 14000, 20000, 27000, 33000] });
  assert.ok(cuts.sockets >= 4, 'it is opened again');
  opened += cuts.sockets - 2;
}
// The page itself stands still now and then: that is not the line's fault, and the buffer stays.
const hitched = await match('hitches', { line: LINES.cable, seed: 1, hitches: [[8000, 200], [15000, 300], [22000, 700]] });
assert.ok(hitched.buffer[1] <= cable.buffer[1] + 6, `a hitch leaves the buffer at ${hitched.buffer.join('/')} ms (${cable.buffer.join('/')} without)`);
// A map loads for three seconds, then the first frames stutter and the room stands still for a moment: the match still starts with a small buffer.
const loaded = await match('loading', { line: LINES.cable, seed: 1, firstFrame: 3000, hitches: [[600, 900], [1700, 1200], [3050, 400], [3500, 300], [3850, 250], [4150, 300]] , beat: n => n * STEP_MS + (n > 190 ? 1200 : 0) });
assert.ok(loaded.buffer[1] <= 45, `the buffer after loading: ${loaded.buffer.join('/')} ms`);
// A page that draws 20 frames a second asks for fewer snapshots; both lines still take turns.
const slow = await match('slow page', { line: LINES.wifi, seed: 6, frameMs: 50 });
assert.ok(slow.downKBs < cable.downKBs * 0.75, 'fewer snapshots, less traffic');

// What the server takes from two lines.
const client = { id: 'me', ticksSent: 0, ws: { readyState: 1 } };
const take = (line, u) => tickLines.takeCopies(client, line, u, u);
assert.deepEqual(take(client, undefined), [undefined], 'a client without a second line counts nothing');
assert.deepEqual([take(client, 1), take(client, 2)], [[1], [2]]);
const side = tickLines.openSide(client, { readyState: 1 });
assert.deepEqual([take(side, 4), take(side, 5)], [[], []], 'message 3 is still on its way on the first line');
assert.deepEqual(take(client, 3), [3, 4, 5], 'then all go in order');
assert.deepEqual([take(side, 6), take(client, 4), take(client, 5), take(client, 6), take(client, 7), take(side, 7)], [[6], [], [], [], [7], []], 'the first copy counts');
assert.deepEqual([take(side, undefined), take(side, '8')], [[], []]);
for (let u = 9; u < 700; u++) assert.deepEqual(take(side, u), []);
assert.ok(side.early.length <= 256, 'what waits is bounded');
const late = [];
for (let u = 8; u < 700; u++) late.push(...take(client, u));
assert.deepEqual(late, Array.from({ length: 692 }, (_, i) => i + 8), 'and nothing is lost by that');

console.log(`ok - second line: clean line ${cable.lag.join('/')} ms behind, every event, edit and message exactly once on wifi, mobile and bad lines and through ${opened} reopenings; buffer after hitches ${hitched.buffer.join('/')} ms`);
process.exit(0);
