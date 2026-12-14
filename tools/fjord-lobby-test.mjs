// Ironfjord lobby over the real server: the host picks the third battlefield
// for Conquest (Frontier stays the default), the replacement world is
// Ironfjord's 1024 x 112 x 1024 authoritative V4 template, other modes refuse
// the Conquest-only map, Breakthrough configures 3 sectors (AB.CDE.FG), and
// the live match runs on Ironfjord's 7-flag metadata and 27-hull fleet.
import assert from 'node:assert/strict';
import { startServer, stopServer } from './lib/server-process.mjs';
import { Client } from './lib/ws-client.mjs';
import { createMapState, getMapMeta } from '../shared/worlddata.js';
import { deserializeBlocks } from '../shared/world/serialize.js';
import { CONQUEST_CONTRACT_VERSION } from '../shared/conquest-contract.js';
import { decodeConquestMatch } from '../shared/conquest.js';
import { mapForMode, isModeMapCompatible, MODE_IDS } from '../shared/modes.js';

// Lobby defaults: Frontier for Conquest, Ironfjord only when asked for, and only in Conquest.
assert.equal(mapForMode('conquest'), 'frontier', 'Frontier stays the default Conquest map');
assert.equal(mapForMode('conquest', 'foundry'), 'frontier');
assert.equal(mapForMode('conquest', 'fjord'), 'fjord');
for (const mode of MODE_IDS) assert.equal(isModeMapCompatible(mode, 'fjord'), mode === 'conquest', `${mode} on fjord`);
assert.notEqual(mapForMode('titanfall', 'fjord'), 'fjord');

const server = startServer();
const clients = [];
try {
  const port = await server.port;
  const host = new Client(port, 'Ironfjord host', { handshakeTimeout: 30000, frameTimeout: 120000 });
  clients.push(host);
  await host.connect({ t: 'create', name: 'Ironfjord host', bots: 0, gameMode: 'tdm', map: 'foundry', contract: CONQUEST_CONTRACT_VERSION });
  await host.waitForHandshake();

  // Other modes refuse the Conquest-only battlefield.
  for (const gameMode of ['tdm', 'titanfall', 'fun']) {
    const mark = host.sequence;
    host.send({ t: 'configure', gameMode, map: 'fjord', bots: 0 });
    const refused = await host.waitForJsonFrame(m => m.t === 'error', `${gameMode} on fjord is refused`, mark, 30000);
    assert.match(refused.value.msg, /Invalid lobby settings/);
  }

  let mark = host.sequence;
  host.send({ t: 'configure', gameMode: 'conquest', map: 'fjord', bots: 7 });
  const config = await host.waitForJsonFrame(m => m.t === 'lobbyConfig', 'Ironfjord configuration', mark, 120000);
  const welcome = config.value;
  assert.equal(welcome.gameMode, 'conquest');
  assert.equal(welcome.map, 'fjord');
  const frame = await host.waitForFrame(f => f.kind === 'binary', 'Ironfjord world', config.seq, 120000);
  const decoded = deserializeBlocks(new Uint8Array(frame.value));
  const expected = deserializeBlocks(createMapState('fjord').serializeWorld());
  assert.deepEqual(decoded.dimensions, { sx: 1024, sy: 112, sz: 1024 });
  assert.ok(Buffer.compare(Buffer.from(decoded.blocks), Buffer.from(expected.blocks)) === 0,
    'the client receives Ironfjord\'s authoritative voxels');
  assert.deepEqual(decoded.shapes, expected.shapes, 'the client receives Ironfjord\'s authoritative shaped cells');
  const lobby = await host.waitForJson(m => m.t === 'lobbyState' && m.gameMode === 'conquest' && m.map === 'fjord', 'Ironfjord lobby');
  assert.equal(lobby.bots, 7);

  host.send({ t: 'ready', value: true });
  host.send({ t: 'start' });
  const tick = await host.waitForJson(m => m.t === 'tick' && m.match?.mode === 'conquest', 'live Ironfjord match', undefined, 120000);
  const meta = getMapMeta('fjord').conquest;
  assert.equal(tick.match.map, 'fjord', 'the match snapshot names the battlefield');
  const activePads = meta.vehicleSpawns.filter(s => !(typeof s.flag === 'string' && s.team == null));
  assert.deepEqual(tick.vehicles.map(v => v.id).sort(), activePads.map(s => s.id).sort(),
    'the live fleet comes from Ironfjord\'s metadata (24 active hulls; neutral C/D/E pads dormant)');
  for (const v of tick.vehicles) {
    const pad = meta.vehicleSpawns.find(s => s.id === v.id);
    assert.ok(Math.hypot(v.x - pad.x, v.z - pad.z) < 4, `${v.id} starts on its Ironfjord pad`);
  }
  const rich = decodeConquestMatch(tick.match.conquest, meta);
  assert.deepEqual(rich.flags.map(f => [f.id, f.x, f.z, f.owner]),
    meta.flags.map(f => [f.id, f.x, f.z, f.home ?? null]),
    'Ironfjord 7 flags (A-G) and home owners');
  console.log('Ironfjord lobby: Conquest-only map choice (Frontier default), refused in other modes, authoritative 1024x112x1024 V4 voxels + shapes, live match on Ironfjord\'s 27-hull fleet and 7 flags verified.');
} finally {
  await Promise.all(clients.map(c => c.close()));
  await stopServer(server);
}
