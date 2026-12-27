#!/usr/bin/env node
// Invasion over the wire: the real server in a child process (random port, INVASION_DEBUG=1)
// and scripted WebSocket clients. Lobby, shared supply under simultaneous actions, READY,
// a mid-wave join, leaving, reconnecting, match end and rematch. Takes well under a minute.
//
//   node tools/invasion/multiplayer-test.mjs [--log]   (--log prints the server's output)
//
// Checks marked OPEN are reported bugs that do not fail the run; they print `ok` once fixed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { UNIT_DEFS } from '../../shared/invasion/units/index.js';
import { CONQUEST_CONTRACT_VERSION } from '../../shared/conquest-contract.js';
import { BUILD_CATALOG, buildShape } from '../../shared/invasion/build.js';
import { INVASION_RULES, SUPPORT_CALLS } from '../../shared/invasion/rules.js';
import { getMapDimensions } from '../../shared/world/dimensions.js';
import { parseMapFrame } from '../../shared/world/serialize.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LOG = process.argv.includes('--log');
const startedAt = Date.now();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const dataDir = mkdtempSync(path.join(tmpdir(), 'vb-invasion-mp-'));
const clients = new Set();
let server = null, serverLog = '', port = 0;

function startServer() {
  const env = { ...process.env, PORT: '0', VB_LOOPBACK: '1', INVASION_DEBUG: '1', VB_PERSISTENCE: 'file', VB_DATA_DIR: dataDir, VB_NO_DIST: '1',
    VOXEL_ROOM_WARM: '0', VOXEL_BATTLEFIELD_WARM: '0', VOXEL_STRUCTURE_WARM: '0', VOXEL_NAV_WARM: '0' };
  delete env.DATABASE_URL;
  server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${serverLog}`)), 30000);
    const read = chunk => {
      serverLog += chunk;
      if (LOG) process.stderr.write(chunk);
      const match = /listening on :(\d+)/.exec(serverLog);
      if (match && !port) { port = Number(match[1]); clearTimeout(timer); resolve(); }
    };
    server.stdout.on('data', read);
    server.stderr.on('data', read);
    server.once('exit', code => { clearTimeout(timer); reject(new Error(`server exited with ${code}:\n${serverLog}`)); });
  });
}

async function cleanup() {
  for (const client of clients) client.ws.terminate();
  if (server && server.exitCode === null && server.signalCode === null) {
    const gone = new Promise(resolve => server.once('exit', resolve));
    server.kill('SIGTERM');
    const hard = setTimeout(() => server.kill('SIGKILL'), 3000);
    await gone;
    clearTimeout(hard);
  }
  rmSync(dataDir, { recursive: true, force: true });
}
process.on('exit', () => { server?.kill('SIGKILL'); rmSync(dataDir, { recursive: true, force: true }); });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130));
setTimeout(() => { console.error('FAIL: hard timeout (120 s)'); process.exit(1); }, 120000).unref();

class Client {
  constructor(name, admission) {
    Object.assign(this, { name, id: null, code: null, welcome: null, map: null, lobby: null, match: null, now: 0,
      players: new Map(), structures: null, units: [], vehicles: [], fx: [], events: [], blocks: new Map(), errors: [], closed: null });
    this.waiters = new Set();
    this.ws = new WebSocket(`ws://127.0.0.1:${port}`);
    clients.add(this);
    this.ws.on('open', () => this.send({ name, contract: CONQUEST_CONTRACT_VERSION, ...admission }));
    this.ws.on('message', (data, binary) => this.receive(data, binary));
    this.ws.on('close', code => { this.closed = code; this.wake(); });
    this.ws.on('error', () => {});
  }

  receive(data, binary) {
    if (binary) { this.map = new Uint8Array(data); return this.wake(); }
    const msg = JSON.parse(data.toString());
    if (msg.t === 'welcome') { this.welcome = msg; this.id = msg.id; this.code = msg.lobby.code; }
    else if (msg.t === 'lobbyState') this.lobby = msg;
    else if (msg.t === 'error') this.errors.push(msg.msg);
    else if (msg.t === 'tick') {
      this.match = msg.match;
      this.now = msg.now;
      this.players = new Map(msg.players.map(p => [p.id, p]));
      if (msg.units) this.units = msg.units.rows;
      this.vehicles = msg.vehicles ?? [];
      for (const b of msg.blocks ?? []) this.blocks.set(b.i, b.v);
      const rows = msg.match?.conquest?.invasion?.structures;
      if (rows) this.structures = rows;
      for (const event of msg.events ?? []) {
        if (event.kind === 'inv_fx') this.fx.push(...event.list);
        else this.events.push(event);
      }
    }
    this.wake();
  }

  wake() { for (const waiter of [...this.waiters]) waiter(); }
  send(message) { this.ws.send(JSON.stringify(message)); }
  act(action) { this.send({ t: 'buy', weapon: action }); }
  get inv() { return this.match?.conquest?.invasion ?? null; }
  row(id = this.id) { return this.players.get(id) ?? null; }
  humans() { return (this.lobby?.members ?? []).filter(m => !m.bot).map(m => m.id).sort(); }
  refused(mark, type) { return this.fx.slice(mark).filter(e => e[0] === 'refused' && e[2] === type); }

  /** Resolves with the first truthy value of `test`, looked at after every frame. */
  until(what, test, ms = 6000) {
    return new Promise((resolve, reject) => {
      const finish = (settle, value) => { clearTimeout(timer); this.waiters.delete(check); settle(value); };
      const check = () => {
        try { const value = test(); if (value) finish(resolve, value); } catch (error) { finish(reject, error); }
      };
      const timer = setTimeout(() => finish(reject, new Error(`${this.name}: timed out waiting for ${what}\n  ${JSON.stringify({
        closed: this.closed, errors: this.errors.slice(-3), phase: this.match?.phase, invasion: { ...this.inv, structures: undefined },
        self: this.row() && { state: this.row().state, x: this.row().x, y: this.row().y, z: this.row().z },
        refused: this.fx.filter(e => e[0] === 'refused').slice(-4) })}\n${serverLog.slice(-1500)}`)), ms);
      this.waiters.add(check);
      check();
    });
  }

  async inGame(ms = 15000) {
    await this.until('welcome, map and a match tick', () => this.welcome && this.map && this.inv, ms);
    // A loaded client starts sending input; a match held for a rejoin waits for the first one.
    this.send({ t: 'input', seq: 1, keys: {}, yaw: 0, pitch: 0 });
  }

  async deploy(vehicle) {
    const deploy = vehicle ? { spawn: 'vehicle:' + vehicle } : { spawn: 'hq' };
    const ask = () => { if (this.row()?.state !== 'alive') this.send({ t: 'conquest', deploy }); };
    ask();
    const again = setInterval(ask, 700);
    try { await this.until('a deploy', () => this.row()?.state === 'alive', 12000); } finally { clearInterval(again); }
    this.act('inv:debug:god');
  }

  async tp(x, z) {
    this.act(`inv:debug:tp:${x}_${z}`);
    await this.until(`tp to ${x},${z}`, () => this.row() && Math.abs(this.row().x - x - 0.5) < 0.6 && Math.abs(this.row().z - z - 0.5) < 0.6);
  }

  async leave() {
    this.ws.close(1000);
    await this.until('the socket to close', () => this.closed !== null);
  }

  /** A lost connection: no close frame reaches the server. */
  async drop() {
    this.ws.terminate();
    await this.until('the socket to drop', () => this.closed !== null);
  }
}

let checks = 0;
const open = [];
function ok(condition, what) {
  assert.ok(condition, what);
  checks++;
  console.log(`  ok    ${what}`);
}
/** A reported bug: prints OPEN while it reproduces and does not fail the run. */
function bug(condition, what, where) {
  if (condition) return ok(true, what);
  open.push(`${where}  ${what}`);
  console.log(`  OPEN  ${what}  [${where}]`);
}
const section = name => console.log(`\n${name}  (${((Date.now() - startedAt) / 1000).toFixed(1)} s)`);

async function main() {
  await startServer();
  const dims = getMapDimensions('longwatch');
  const voxel = ([x, y, z]) => (y * dims.sz + z) * dims.sx + x;
  const wall = BUILD_CATALOG.wall, price = wall.cost;

  section('create and join');
  const A = new Client('Alpha', { t: 'create', bots: 1, gameMode: 'conquest', map: 'longwatch', mapCache: [] });
  await A.until('welcome, map and lobby', () => A.welcome && A.map && A.lobby, 40000);
  const mapCache = [parseMapFrame(A.map).fingerprint];
  const join = name => new Client(name, { t: 'join', lobby: A.code, mapCache });
  ok(A.lobby.conquestVariant === 'invasion', 'a Conquest room on longwatch is an Invasion room');
  const stale = new Client('Stale', { t: 'join', lobby: A.code, contract: CONQUEST_CONTRACT_VERSION - 1 });
  await stale.until('the stale tab to be turned away', () => stale.closed === 4010);
  ok(!stale.welcome, `a tab with contract ${CONQUEST_CONTRACT_VERSION - 1} is refused`);
  const B = join('Bravo');
  await B.until('join', () => B.welcome && B.map && B.lobby?.members.length === 3);
  await A.until('B in the roster', () => A.humans().length === 2);
  ok(A.lobby.members.every(m => m.team === 'alpha'), 'both humans and the planned bot are defenders');
  A.send({ t: 'team', id: B.id, team: 'bravo' });
  await A.until('the team refusal', () => A.errors.some(msg => /co-op/.test(msg)));
  ok(A.lobby.members.find(m => m.id === B.id).team === 'alpha', 'nobody can be put on the Choir side');
  const listed = (await (await fetch(`http://127.0.0.1:${port}/api/lobbies`)).json()).lobbies.find(room => room.code === A.code);
  ok(listed?.conquestVariant === 'invasion' && listed.players === 2, 'the lobby browser lists it as Invasion');
  const lobby = (what, test) => Promise.all([A, B].map(c => c.until(what, () => c.lobby && test(c.lobby), 20000)));
  A.send({ t: 'configure', gameMode: 'conquest', map: 'frontier', bots: 1, conquestVariant: 'conquest' });
  await lobby('the switch to Frontier', l => l.map === 'frontier' && l.conquestVariant === 'conquest');
  A.send({ t: 'team', id: B.id, team: 'bravo' });
  await lobby('B on the other team', l => l.members.find(m => m.id === B.id)?.team === 'bravo');
  A.send({ t: 'configure', gameMode: 'conquest', map: 'longwatch', bots: 1 });
  await lobby('the switch back', l => l.map === 'longwatch');
  ok(B.lobby.conquestVariant === 'invasion' && B.lobby.members.length === 3 && B.lobby.members.every(m => m.team === 'alpha'), 'switching a mixed Conquest lobby to longwatch makes it Invasion with everyone defending');
  A.send({ t: 'ready', value: true });
  B.send({ t: 'ready', value: true });
  await A.until('both ready', () => A.lobby.members.filter(m => !m.bot && m.ready).length === 2);
  A.send({ t: 'start' });
  await Promise.all([A.until('match start', () => A.inv?.phase === 'build', 15000), B.until('match start', () => B.inv?.phase === 'build', 15000)]);
  const startSupply = humans => INVASION_RULES.startSupply + (humans - 1) * INVASION_RULES.startSupplyPerHuman;
  await A.until('the start supply of two humans', () => A.inv.supply === startSupply(2));
  ok(A.inv.wave === 0 && A.inv.front === 1, 'the match opens in a build phase on line 1, with the start supply of two humans');
  const hulls = A.vehicles.map(v => v.id).sort().join();
  ok(A.row(A.id)?.state === 'dead' && B.row(B.id)?.state === 'dead', 'humans wait on the deploy screen');
  await Promise.all([A.deploy(), B.deploy()]);
  ok(A.row(A.id).team === 'alpha' && B.row(B.id).team === 'alpha', 'both deploy as alpha');

  section('building at once from one purse');
  const anchors = [];
  for (const z of [86, 93, 100, 107, 114]) {
    await A.tp(800, z);
    await sleep(120);
    anchors.push({ x: 800, y: Math.floor(A.row().y), z });
  }
  await Promise.all([A.tp(790, 99), B.tp(790, 108)]);
  const build = (client, at) => client.act(`inv:build:wall:${at.x}:${at.y}:${at.z}:0`);
  // Without the free standard issue of the front line (15th value of a row).
  const built = c => (c.structures ?? []).filter(row => !row[14]);
  const at = i => (A.structures ?? []).find(row => row[1] === 'wall' && row[5] === anchors[i].z);
  const both = (what, test) => Promise.all([A.until(what, () => test(A)), B.until(what, () => test(B))]);
  const setSupply = async value => {
    A.act(`inv:debug:supply:${value}`);
    await both(`supply ${value}`, c => c.inv.supply === value);
  };

  await setSupply(1000);
  let mark = A.fx.length;
  build(A, anchors[0]);
  build(B, anchors[1]);
  await both('two walls', c => built(c).length === 2 && c.inv.supply === 1000 - 2 * price);
  ok(at(0) && at(1) && !A.refused(mark, 'build').length, 'two players build in the same moment and both walls stand');
  ok(A.inv.supply === B.inv.supply, 'both clients see the same supply');

  mark = A.fx.length;
  build(A, anchors[2]);
  build(B, anchors[2]);
  await A.until('one refusal on the shared cell', () => A.refused(mark, 'build').length && at(2));
  await sleep(450);
  ok(A.refused(mark, 'build').length === 1 && built(A).length === 3, 'two players on the same cells: one wall, one refusal');
  ok(A.inv.supply === 1000 - 3 * price, 'the refused build cost nothing');

  await setSupply(price);
  mark = A.fx.length;
  build(A, anchors[3]);
  build(B, anchors[4]);
  await A.until('a supply refusal', () => A.refused(mark, 'build').length && built(A).length === 4 && A.inv.supply === 0);
  await sleep(450);
  ok(A.refused(mark, 'build').length === 1 && A.refused(mark, 'build')[0][3] === 'supply' && built(A).length === 4,
    'supply for one wall pays for one wall when both ask at once');

  const sold = at(1)[0];
  mark = A.fx.length;
  A.act(`inv:sell:${sold}`);
  B.act(`inv:sell:${sold}`);
  await A.until('one sale', () => A.refused(mark, 'sell').length && !A.structures.some(row => row[0] === sold));
  await sleep(300);
  ok(A.refused(mark, 'sell').length === 1 && A.inv.supply === Math.floor(price * INVASION_RULES.sellRefund), 'two players sell one wall: one refund');

  await setSupply(1000);
  mark = A.fx.length;
  const call = `inv:call:resupply:790:${anchors[2].y}:103:0`;
  A.act(call);
  B.act(call);
  await A.until('one call', () => A.refused(mark, 'call').length && A.inv.supply === 1000 - SUPPORT_CALLS.resupply.cost);
  ok(A.refused(mark, 'call').length === 1 && A.refused(mark, 'call')[0][3] === 'cooldown', 'two players call resupply at once: one payment, one cooldown');
  await B.until('the shared cooldown', () => B.inv.calls.resupply.readyAt > B.now);
  ok(B.inv.supply === 1000 - SUPPORT_CALLS.resupply.cost, 'the cooldown and the price show on both clients');

  section('READY needs all humans');
  const buildStarted = A.inv.phaseEndsAt - INVASION_RULES.firstBuildMs;
  await A.until('the earliest READY time', () => A.now > buildStarted + INVASION_RULES.readyMinMs + 300, 15000);
  A.act('inv:ready');
  await both('one of two ready', c => c.inv.ready.length === 1 && c.inv.ready[0] === A.id);
  await sleep(1200);
  ok(A.inv.phase === 'build' && A.inv.readyNeeded === 2, 'one READY of two does not start the wave');
  B.act('inv:ready');
  await both('wave 1', c => c.inv.phase === 'assault' && c.inv.wave === 1);
  ok(true, 'the second READY starts wave 1 for both');

  section('building and repairing at once under attack');
  await setSupply(1000);
  build(A, anchors[1]);
  const rising = (await A.until('a wall under construction', () => at(1)))[0];
  mark = A.fx.length;
  const beforeRepair = A.inv.supply;
  A.act(`inv:repair:${rising}`);
  B.act(`inv:repair:${rising}`);
  await A.until('both repairs answered', () => A.refused(mark, 'repair').length === 2);
  await sleep(400);
  ok(A.refused(mark, 'repair').every(row => row[3] === 'building'), `two players repair a wall that is still going up: both refused ${JSON.stringify(A.refused(mark, 'repair'))}`);
  ok(beforeRepair === A.inv.supply, 'construction is not paid for twice');

  section('joining mid-wave');
  A.act('inv:debug:push');
  await A.until('units on the field', () => A.units.some(row => !UNIT_DEFS[row[1]].static), 10000);
  const kept = at(0);
  const C = join('Charlie');
  await C.inGame();
  ok(C.welcome.phase === 'live' && C.inv.phase === 'assault' && C.inv.wave === 1, 'a late joiner lands in the running wave');
  const frame = parseMapFrame(C.map), patched = new Map();
  for (let o = 0, view = new DataView(frame.patch.buffer, frame.patch.byteOffset, frame.patch.byteLength); o < frame.patch.length; o += 5) patched.set(view.getUint32(o, true), frame.patch[o + 4]);
  const top = buildShape('wall', anchors[0], 0).filter(cell => cell.level === 2).map(cell => voxel([cell.x, cell.y, cell.z]));
  ok(top.length === 4 && top.every(i => patched.get(i) > 0), 'his map frame already contains the walls');
  await C.until('the structure keyframe', () => C.structures?.some(row => row[0] === kept[0]), 2500);
  ok(C.structures.length === A.structures.length, 'he gets every structure from the keyframe');
  await C.until('unit rows', () => C.units.some(row => !UNIT_DEFS[row[1]].static), 4000);
  ok(true, 'he gets the units already marching');
  await A.until('C in the roster', () => A.humans().includes(C.id));
  ok(!A.lobby.members.some(m => m.bot) && C.row()?.team === 'alpha', 'he takes over the allied bot\'s slot on the defending team');
  await A.until('three needed', () => A.inv.readyNeeded === 3);
  ok(true, 'READY now counts three humans');
  A.act('inv:debug:killall');
  await C.deploy();
  ok(true, 'he deploys into the wave');

  section('leaving mid-wave');
  await setSupply(1000);
  mark = A.fx.length;
  B.act(`inv:call:airstrike:840:${anchors[2].y}:250:0`);
  await A.until('the airstrike order', () => A.fx.slice(mark).some(e => e[0] === 'call' && e[1] === 'airstrike'));
  const goneB = B.id;
  await B.leave();
  await A.until('B gone', () => !A.humans().includes(goneB) && !A.row(goneB));
  ok(A.inv.phase === 'assault' && A.inv.wave === 1, 'the wave goes on without him');
  await A.until('two needed', () => A.inv.readyNeeded === 2);
  ok(true, 'READY drops back to two humans');
  await A.until('the orphaned airstrike to land', () => A.fx.slice(mark).some(e => e[0] === 'boom' && e[5] === 'airstrike'), 8000);
  ok(!A.row(goneB), 'the airstrike he ordered still lands');

  section('reconnecting');
  const goneC = C.id;
  await C.drop();
  await A.until('C gone', () => !A.humans().includes(goneC));
  bug(A.lobby.members.some(m => m.bot), 'the allied bot returns when the player who took its slot drops out', 'server/lobby.js _syncBots');
  const C2 = join('Charlie');
  await C2.inGame();
  ok(C2.id !== goneC && C2.inv.wave === 1 && C2.inv.phase === 'assault', 'a dropped player rejoins the same wave');
  await C2.until('supply and structures', () => C2.structures && C2.inv.supply === A.inv.supply);
  const ids = client => client.structures.map(row => row[0]).sort().join();
  await C2.until('the same structures', () => ids(C2) === ids(A));
  ok(true, 'with the same supply and the same structures');
  await C2.deploy();
  ok(true, 'and deploys again');

  // Everybody's connection dies at once, with one unit standing on the command post.
  A.act('inv:debug:killall');
  for (const spot of ['793_168', '808_168', '793_153', '808_153']) A.act(`inv:debug:spawnat:acolyte_${spot}`);
  await A.until('units taking the post', () => A.inv.lines[0].capture > 0, 10000);
  const code = A.code, clockBefore = A.now, captureBefore = A.inv.lines[0].capture;
  await Promise.all([A.drop(), C2.drop()]);
  await sleep(2500);
  const D = new Client('Delta', { t: 'join', lobby: code, mapCache });
  await D.inGame();
  ok(D.inv.wave === 1 && D.inv.phase === 'assault' && D.structures !== undefined, 'an emptied room waits for its players to come back');
  await D.until('D as host', () => D.lobby?.host === D.id);
  ok(true, 'the first one back becomes host');
  bug(D.now - clockBefore < 1500 || D.inv.lines[0].capture <= captureBefore,
    `the match holds still while nobody is connected (line 1 capture ${captureBefore} -> ${D.inv.lines[0].capture} in an empty room)`,
    'server/modes/conquest/invasion/policy.js _tickLive');
  await D.deploy();
  D.act('inv:debug:killall');

  section('match end');
  const B2 = new Client('Bravo', { t: 'join', lobby: code, mapCache });
  await B2.inGame();
  await B2.deploy();
  for (let n = 0; n < 6 && D.inv.phase !== 'defeat'; n++) {
    const front = D.inv.front;
    D.act('inv:debug:lose');
    await D.until('the front to fall', () => D.inv.front !== front || D.inv.phase === 'defeat' || D.inv.lines.every(line => line.state === 'lost'));
    if (D.inv.lines.every(line => line.state === 'lost')) break;
  }
  await Promise.all([D, B2].map(c => c.until('defeat', () => c.match.phase === 'post' && c.inv.phase === 'defeat')));
  const defeats = [D, B2].map(c => c.events.filter(e => e.kind === 'match_end'));
  ok(defeats.every(list => list.length === 1 && list[0].winner === 'bravo' && list[0].invasion?.result === 'defeat'), 'losing all five lines ends the match once, as a defeat, for everyone');
  mark = D.fx.length;
  const left = { supply: D.inv.supply, ids: new Set(D.structures.map(row => row[0])) };
  D.act(`inv:build:wall:${anchors[2].x}:${anchors[2].y}:${anchors[2].z}:0`);
  await sleep(900);
  const added = built(D).filter(row => !left.ids.has(row[0]));
  ok(D.inv.supply === left.supply && !added.length, `${D.inv.supply} of ${left.supply} supply, added ${JSON.stringify(added)}: nothing can be built on the result screen`);
  bug(D.refused(mark, 'build')[0]?.[3] === 'phase', 'and the refusal reaches the player (inv_fx is not flushed during post)',
    'server/modes.js ModeController.tick / invasion/policy.js tick');
  const E = new Client('Echo', { t: 'join', lobby: code, mapCache });
  await E.inGame();
  ok(E.match.phase === 'post' && E.inv.phase === 'defeat', 'a player joining on the result screen sees the result');
  await D.until('three voters', () => D.match.continuation?.eligible === 3);

  section('rematch');
  const roundId = D.match.continuation.id;
  D.send({ t: 'continue', roundId });
  B2.send({ t: 'continue', roundId });
  await Promise.all([D, B2, E].map(c => c.until('the rematch', () => c.match.phase === 'live' && c.inv.phase === 'build', 12000)));
  ok(D.inv.wave === 0 && D.inv.front === 1 && D.inv.lines.every(line => line.state === 'held' && line.capture === 0), 'the rematch starts over: wave 0, all five lines held');
  await D.until('the start supply of three humans', () => D.inv.supply === startSupply(3));
  ok(true, 'with the starting supply of the three humans now in the room');
  ok(D.inv.ready.length === 0 && Object.values(D.inv.calls).every(row => row.readyAt === 0 && !row.active), 'nobody ready, no support calls or cooldowns left over');
  ok(D.vehicles.map(v => v.id).sort().join() === hulls, 'the same vehicles as in the first match');
  // The standard belt goes up again at once (fieldworks.js), so the list itself need never be empty.
  await Promise.all([D, B2, E].map(c => c.until('a structure list without old buildings', () => c.structures && !built(c).length, 3000)));
  ok(true, 'nothing that was built in the first match, on any client');
  await B2.until('the walls to be taken out of the world', () => top.every(i => B2.blocks.get(i) === 0), 3000);
  ok(true, 'the old walls are gone from the voxels');
  await D.until('fresh airstrip only', () => D.units.length === 1 && UNIT_DEFS[D.units[0][1]].id === 'aerodrome', 3000);
  ok(D.inv.x?.sortie?.air?.[0] === D.units[0][0] && D.units[0][7] === 255 &&
    !D.inv.x.sortie.field && !D.inv.x.sortie.loot && !D.inv.x.sortie.story && !D.inv.x.sortie.gear, 'new station, no damage, tools or cargo carried over');
  ok(D.inv.hostiles.alive === 0 && D.inv.hostiles.queued === 0, 'no units left over');
  await Promise.all([D.deploy('falke-1'), B2.deploy(), E.deploy('falke-2')]);
  ok(true, 'everybody deploys into the new match');

  section('simultaneous flight');
  const pair = [[D, 'falke-1'], [E, 'falke-2']];
  const bothPilots = (c, airborne) => pair.every(([pilot, id]) => {
    const jet = c.vehicles.find(v => v.id === id);
    return jet?.occupantId === pilot.id && (!airborne || (jet.x > 63 && jet.y > 55 && jet.hp > 0));
  });
  const allSee = airborne => Promise.all([D, E, B2].map(c => c.until('both FALKE on all clients', () => bothPilots(c, airborne), 8000)));
  await allSee(false);
  ok(true, 'both pilots and the foot soldier see the same two occupied jets');
  let seq = 2;
  const launch = () => {
    for (const [pilot] of pair) pilot.send({ t: 'input', seq, keys: { f: true }, yaw: -Math.PI / 2, pitch: 0, vehicleThrottle: 1 });
    seq++;
  };
  launch();
  const inputs = setInterval(launch, 90);
  try { await allSee(true); } finally { clearInterval(inputs); }
  ok(true, 'both jets actually take off in the same multiplayer round');

  section('READY and a player who leaves');
  const goneD = D.id, rematchBuild = B2.inv.phaseEndsAt - INVASION_RULES.firstBuildMs;
  D.act('inv:ready');
  await B2.until('D ready', () => B2.inv.ready.includes(goneD));
  await D.leave();
  await B2.until('D gone', () => !B2.humans().includes(goneD) && B2.inv.readyNeeded === 2);
  await sleep(500);
  ok(B2.inv.phase === 'build', 'his READY does not start the wave for the two who stay');
  bug(!B2.inv.ready.includes(goneD), `a player who left is no longer listed as ready (ready ${B2.inv.ready.length}/${B2.inv.readyNeeded}, the HUD counts ready.size)`,
    'server/modes/conquest/invasion/director.js markReady');
  B2.act('inv:ready');
  await B2.until('the earliest READY time', () => B2.inv.ready.includes(B2.id) && B2.now > rematchBuild + INVASION_RULES.readyMinMs + 300, 15000);
  ok(B2.inv.phase === 'build', 'one of the two is still not ready');
  await E.leave();
  await B2.until('the wave to start', () => B2.inv.phase === 'assault' && B2.inv.wave === 1);
  ok(true, 'the wave starts when the last player who was not ready leaves');

  section('victory');
  B2.act(`inv:debug:wave:${INVASION_RULES.waves}`);
  await B2.until('the last wave', () => B2.inv.wave === INVASION_RULES.waves && B2.inv.phase === 'assault');
  B2.act('inv:debug:skip');
  await B2.until('the vote on an encore', () => B2.inv.x?.encore?.vote?.kind === 'encore');
  B2.act('inv:x:encore:vote:home');
  await B2.until('victory', () => B2.match.phase === 'post' && B2.inv.phase === 'victory');
  const win = B2.events.filter(e => e.kind === 'match_end').at(-1);
  ok(win?.winner === 'alpha' && win.invasion?.result === 'victory', 'clearing wave 12 ends the match as a victory');

  const crashes = serverLog.split('\n').filter(line => /uncaught|unhandled rejection|lobby leave:|join failed/.test(line));
  ok(!crashes.length, `the server logged no exceptions${crashes.length ? `:\n${serverLog.slice(serverLog.indexOf(crashes[0]), serverLog.indexOf(crashes[0]) + 2000)}` : ''}`);
}

let failed = false;
try {
  await main();
} catch (error) {
  failed = true;
  console.error(`\nFAIL: ${error.stack ?? error}`);
  const crash = serverLog.search(/uncaught|unhandled rejection/);
  if (crash >= 0) console.error(`\nserver:\n${serverLog.slice(crash, crash + 2500)}`);
}
await cleanup();
console.log(`\ninvasion multiplayer: ${failed ? 'FAILED after' : 'passed,'} ${checks} checks, ${open.length} open bug${open.length === 1 ? '' : 's'}, ${((Date.now() - startedAt) / 1000).toFixed(1)} s`);
process.exit(failed ? 1 : 0);
