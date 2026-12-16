// One support cut on the Juniper Post sign, via the real lobby and tick writer.
// Compare observers, an in-flight admission, a late map frame and a reset.
import assert from 'node:assert/strict';
import { CONQUEST_CONTRACT_VERSION } from '../shared/conquest-contract.js';
import { NetClient } from '../public/js/engine/netclient.js';
import { applySnapshotBlocks } from '../public/js/combat/feedback.js';
import { AIR, METAL } from '../shared/world/blocks.js';
import { createStateApi } from '../shared/world/state.js';
import { decodeMapFrame } from '../shared/world/serialize.js';
import { collapseMatrix, collapsePoint, STRUCTURE_EVENT_KINDS } from '../shared/structure.js';
import { startServer, stopServer } from './lib/server-process.mjs';
import { TIPPING_EVENT_KEYS } from './lib/protocol-contract.mjs';
import { Client, SocketTracker } from './lib/ws-client.mjs';

const server = startServer({
  entry: 'tools/lib/destruction-sync-fixture.mjs',
  ipc: true,
  portTimeout: 30000,
  env: { VOXEL_ROOM_WARM: '0', VOXEL_BATTLEFIELD_WARM: '0', VOXEL_STRUCTURE_WARM: '0', VOXEL_NAV_WARM: '0' },
});
const tracker = new SocketTracker();
function replay(peer) {
  const net = new NetClient();
  net._onText(JSON.stringify(peer.welcome));
  const decoded = decodeMapFrame(peer.map),
    { sx, sz } = decoded.dimensions;
  const world = createStateApi(
    decoded.blocks,
    new Int16Array(sx * sz),
    null,
    'redrock',
    null,
    decoded.dimensions,
    null,
    null,
    decoded.shapes
  );
  for (const tick of peer.ticks) {
    net._onTick(tick);
    applySnapshotBlocks(net.latestSnapshots.at(-1), world);
  }
  net.close();
  return world;
}
try {
  const port = await server.port;
  async function connect(name, message) {
    const peer = new Client(port, name, { tracker, frameTimeout: 30000, handshakeTimeout: 60000 });
    await peer.join({ firstFrame: { ...message, name, contract: CONQUEST_CONTRACT_VERSION, mapCache: [] } });
    assert.equal(peer.welcome.map, 'redrock');
    return peer;
  }
  const host = await connect('Host', { t: 'create', map: 'redrock', gameMode: 'conquest', bots: 0 });
  const admission = { t: 'join', lobby: host.welcome.lobby.code };
  const observer = await connect('Observer', admission);
  observer.send({ t: 'ready', value: true });
  await observer.waitForJson(
    (m) => m.t === 'lobbyState' && m.members?.some((p) => p.id === observer.id && p.ready),
    'second ready'
  );
  host.send({ t: 'ready', value: true });
  host.send({ t: 'start' });
  await host.waitForJson((m) => m.t === 'tick', 'live');
  await server.request('cutMast');
  const hasTip = (m) => m.t === 'tick' && m.events.some((e) => e.kind === 'collapse' && e.hinge);
  const frame = await host.waitForJson(hasTip, 'topple');
  const fall = frame.events.find((e) => e.hinge);
  const halfway = await connect('Halfway', admission);
  assert.deepEqual(
    halfway.welcome.falling?.find((e) => e.id === fall.id),
    fall,
    'resumes on original clock'
  );
  assert(!JSON.stringify(fall).includes('sapper'), 'no attribution leak');
  const when = fall.land * 0.6;
  const mat = collapseMatrix(fall, when),
    point = [571.5, 48.5, 404.5];
  const moved = collapsePoint(fall, point, when);
  for (let i = 0; i < 3; i++) {
    const at = i * 4;
    assert(
      Math.abs(moved[i] - (mat[at] * point[0] + mat[at + 1] * point[1] + mat[at + 2] * point[2] + mat[at + 3])) < 1e-8
    );
  }
  assert(moved[0] < point[0] - 4, 'sweeps towards the adjacent building');
  await host.waitForJson(
    (m) => m.t === 'tick' && m.events.some((e) => e.kind === 'collapseLand' && e.id === fall.id),
    'first landing'
  );
  const deadline = performance.now() + 12000;
  let state = await server.request('state');
  while (!state.idle && performance.now() < deadline) {
    await host.waitForJson((m) => m.t === 'tick' && m.now > state.now + 50, 'settling');
    state = await server.request('state');
  }
  assert(state.idle && state.sweptBreaks > 0);
  for (const peer of [host, observer, halfway])
    await peer.waitForJson((m) => m.t === 'tick' && m.now >= state.now - 0.1, 'settled');
  const structures = (peer) => peer.events.filter((e) => STRUCTURE_EVENT_KINDS.includes(e.kind));
  for (const peer of [host, observer]) {
    assert(peer.events.some(e => e.kind === 'projectileExplode' && e.vehicleWeapon === 'tankAP'));
    const cuts = peer.events.filter(e => e.kind === 'block' && e.x === 571 && e.y === 34 && e.z === 404
      && e.from === METAL && e.v === AIR);
    assert.equal(cuts.length, 1, 'one authoritative steel cut reaches each observer');
  }
  assert.deepEqual(structures(host), structures(observer));
  const lands = structures(host).filter((e) => e.kind === 'collapseLand');
  assert(lands.length > 1, 'secondary structural impacts');
  const contact = lands.find((e) => e.id === fall.id);
  assert.equal(Object.keys(fall).sort().join(','), TIPPING_EVENT_KEYS.collapse);
  assert.equal(Object.keys(contact).sort().join(','), TIPPING_EVENT_KEYS.collapseLand);
  assert(contact.stop > 0 && contact.stop < fall.land);
  const late = await connect('Late', admission);
  assert(!late.welcome.falling);
  for (const peer of [host, observer, halfway, late]) {
    const world = replay(peer);
    for (const { x, y, z, v, s } of state.cells) {
      assert.equal(world.getBlock(x, y, z), v);
      assert.equal(world.shapeAt(x, y, z)?.code ?? null, s);
    }
    assert.equal(world.shapeMap.size, state.shapes);
  }
  const reset = await server.request('reset');
  assert(reset.restored);
  console.log(
    'Conquest Redrock: identical fall events, ' +
      state.sweptBreaks +
      ' swept breaks, ' +
      lands.length +
      ' landings, ' +
      state.cells.length +
      ' matching edits across four clients incl. in-flight and late admission. Reset OK.'
  );
} finally {
  await tracker.dispose();
  await stopServer(server);
}
