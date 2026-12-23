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
  await until('the game goes on alone', () => lines() === 1 && net._tickNumber > count + 20);
  yaw = 2;
  await until('inputs still arrive', () => looks() === 2);
  await until('and on two lines again', () => lines() === 2 && net._other.read > 10);
  clearInterval(inputs);

  for (const frame of [{ t: 'line', key: 'nonsense' }, { t: 'line' }, { t: 'line', key: 1 }]) {
    const stranger = new WebSocket(url);
    await once(stranger, 'open');
    stranger.send(JSON.stringify(frame));
    const [code] = await once(stranger, 'close');
    assert.equal(code, 4011, 'no key, no line');
  }
  assert.equal(lines(), 2, 'strangers do not disturb it');
  net.close();
  const late = new WebSocket(url);
  await once(late, 'open');
  await new Promise(next => setTimeout(next, 200));
  late.send(JSON.stringify({ t: 'line', key }));
  assert.equal((await once(late, 'close'))[0], 4011, 'the key ends with the game');
  console.log('ok - second line on the real server: opens, follows a map change, takes turns, comes back after a cut, needs its key');
} finally {
  net.close();
  await stopServer(server);
}
process.exit(0);
