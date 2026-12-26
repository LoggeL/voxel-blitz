import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { WebSocket } from 'ws';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { startServer, stopServer } from './lib/server-process.mjs';
import { updateGate } from '../server/update-gate.js';
const tmp = await mkdtemp('/tmp/vb-update-');
const socketPath = tmp + '/control';
const check = (method = 'POST') => new Promise((resolve, reject) => {
  http.request({ socketPath, path: '/idle', method }, res => {
    res.resume();
    resolve(res.statusCode);
  }).on('error', reject).end();
});
const server = startServer({ env: { VB_UPDATE_SOCKET: socketPath } });
try {
  const port = await server.port;
  const url = 'ws://127.0.0.1:' + port;
  assert.equal((await fetch('http://127.0.0.1:' + port + '/idle', { method: 'POST' })).status, 404);
  assert.equal(await check('GET'), 200);
  const player = new WebSocket(url);
  await once(player, 'open');
  assert.equal(await check(), 409, 'pending admission');
  player.send(JSON.stringify({ t: 'create', name: 'Test', bots: 0 }));
  const [welcome] = await once(player, 'message');
  assert.equal(JSON.parse(welcome).t, 'welcome');
  assert.equal(await check(), 409, 'occupied lobby');
  player.terminate();
  await once(player, 'close');
  await sleep(200);
  assert.equal(await check(), 409, 'reserved reconnect window');
  const rejoin = new WebSocket(url);
  await once(rejoin, 'open');
  rejoin.send(JSON.stringify({ t: 'join', name: 'Test', lobby: JSON.parse(welcome).lobby.code }));
  assert.equal(JSON.parse((await once(rejoin, 'message'))[0]).t, 'welcome');
  rejoin.close(1000);
  await once(rejoin, 'close');
  await sleep(200);
  assert.equal(await check(), 200, 'empty server acquired');
  assert.equal(await check(), 409, 'exclusive gate');
  const late = new WebSocket(url);
  const [error] = await once(late, 'error');
  assert.match(error.message, /503/);
} finally {
  await stopServer(server);
}
const gate = updateGate(tmp + '/control', () => false, 100);
try {
  assert.equal(await check(), 200);
  assert.ok(gate.draining());
  await sleep(140);
  assert.ok(!gate.draining(), 'failed updater cannot strand the server');
} finally { gate.close(); await rm(tmp, { recursive: true, force: true }); }
console.log('Idle update gate passed: private control, pending join, lobby, reconnect, exclusivity, late join, expiry.');
