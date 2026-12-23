// The second socket against the real server: it opens with the game, survives a change of the
// lobby map, takes turns with the first one, may die at any time, and opens only with the key.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket from 'ws';

import { startServer, stopServer } from './lib/server-process.mjs';
import { NetClient } from '../public/js/engine/netclient.js';

globalThis.WebSocket = WebSocket;
const until = async (what, done, ms = 15_000) => {
  for (const end = performance.now() + ms; performance.now() < end; await new Promise(next => setTimeout(next, 20))) if (done()) return;
  assert.fail(`timed out: ${what}`);
};

const server = startServer({ failureContext: 'second line' });
const net = new NetClient();
try {
  const url = `ws://127.0.0.1:${await server.port}`;
  let maps = 0, last = 0;
  net.onMap = () => { maps++; };
  net.on('tick', (tick) => { assert.ok(tick.serverNow > last, 'room time only goes forward'); last = tick.serverNow; });
  await net.connect(url, 'Two', { mode: 'create', gameMode: 'tdm', map: 'depot', bots: 2 });
  const lines = () => net.networkStats.lines;
  await until('the second line opens', () => lines() === 2);

  const key = net._lineKey, first = net._second;
  net.configureLobby({ gameMode: 'tdm', map: 'foundry', bots: 2 });
  await until('the new map arrives', () => maps === 2 && net.welcome.map === 'foundry');
  await until('the second line opens again', () => net._second !== first && lines() === 2);

  net.setReady(true);
  net.requestStart();
  const both = () => net._first.read > 20 && net._other.read > 20;
  let yaw = 1;
  const inputs = setInterval(() => { net.interpolate(performance.now()); net.sendInput({ yaw, pitch: 0 }); }, 16);
  await until('snapshots come on both lines', both);
  const looks = () => net.latestSnapshots.at(-1).players.find(row => row.id === net.id)?.yaw;
  await until('inputs are used', () => looks() === 1);

  const count = net._tickNumber;
  net._second.ws.close();
  // It comes back after a second; how many ticks fit into that depends on the machine.
  let alone = 0;
  await until('the game goes on alone', () => { if (lines() === 1) alone = net._tickNumber; return alone > count && net._tickNumber > count + 20; });
  yaw = 2;
  await until('inputs still arrive', () => looks() === 2);
  await until('and on two lines again', () => lines() === 2 && net._other.read > 10);
  clearInterval(inputs);

  // Whoever has no key is thrown out and never hears that the line is open.
  const knock = async (frame) => {
    const stranger = new WebSocket(url), heard = [];
    stranger.on('message', data => heard.push(String(data)));
    await once(stranger, 'open');
    stranger.send(JSON.stringify(frame));
    const [code] = await once(stranger, 'close');
    return { code, heard };
  };
  for (const frame of [{ t: 'line', key: 'nonsense' }, { t: 'line' }, { t: 'line', key: 1 }]) assert.deepEqual(await knock(frame), { code: 4011, heard: [] }, 'no key, no line');
  assert.equal(lines(), 2, 'strangers do not disturb it');
  net.close();
  // A busy server hears of the end a little later; until then the key is still good.
  let answer;
  for (const end = performance.now() + 15_000; performance.now() < end && answer?.code !== 4011;) answer = await knock({ t: 'line', key });
  assert.deepEqual(answer, { code: 4011, heard: [] }, 'the key ends with the game');
  console.log('ok - second line on the real server: opens, follows a map change, takes turns, comes back after a cut, needs its key');
} finally {
  net.close();
  await stopServer(server);
}
process.exit(0);
