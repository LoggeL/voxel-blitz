// Real room -> wire -> client terrain and replay, on a map without authored
// detail and a Conquest map whose cached template already contains shapes.
import assert from 'node:assert/strict';
import { applySnapshotBlocks } from '../public/js/combat/feedback.js';
import { NetClient } from '../public/js/engine/netclient.js';
import { KillcamHistory } from '../public/js/player/killcam-history.js';
import { KillcamTerrain } from '../public/js/player/killcam-terrain.js';
import { CONQUEST_CONTRACT_VERSION } from '../shared/conquest-contract.js';
import { raycastVoxels } from '../shared/raycast.js';
import { AIR, PLANK } from '../shared/world/blocks.js';
import { decodeMapFrame, isMapFrame, parseMapFrame } from '../shared/world/serialize.js';
import { createStateApi } from '../shared/world/state.js';
import { solidFrom } from '../shared/world/voxel-shapes.js';
import { startServer, stopServer } from './lib/server-process.mjs';
import { Client, SocketTracker } from './lib/ws-client.mjs';

// Two fragments can share a warning id. A burst of chips in their snapshot
// consumes the cosmetic budget but must leave both fragments and landings.
{
  const history = new KillcamHistory();
  const events = [{ kind: 'creak', id: 'a' }, { kind: 'collapse', k: 'a', id: 'b' },
    { kind: 'collapse', k: 'a', id: 'c' }, { kind: 'collapseLand', id: 'c' }, { kind: 'collapseLand', id: 'b' }];
  history.record({ serverNow: 1, events: [...Array(512).fill({ kind: 'blockDamage' }), ...events] });
  assert.equal(history.frames[0].events.length, 256 + events.length);
  assert.deepEqual(history.frames[0].events.slice(256), events);
}

// A large round reset can fit in one wire frame but exceed the number of
// arguments a JS call can take. The rewind must still dirty every changed cell.
{
  const dimensions = { sx: 128, sy: 8, sz: 128 };
  const blocks = new Uint8Array(dimensions.sx * dimensions.sy * dimensions.sz);
  const terrain = new KillcamTerrain({ dimensions, blocks, shapes: new Map() });
  const changes = Array.from({ length: blocks.length }, (_, i) => ({ i, before: PLANK, v: AIR }));
  const clip = terrain.clip([{ time: 0, terrain: [] }, { time: 1, terrain: changes }]);
  assert.equal(clip.changed.length, changes.length);
  assert.equal(clip.getBlock(127, 7, 127), PLANK);
  clip.apply(changes);
  assert.equal(clip.getBlock(127, 7, 127), AIR);
  clip.release();
}

function assertCell(world, { x, y, z, i, v, s }) {
  assert.equal(world.getBlock(x, y, z), v, `material at ${i}`);
  assert.equal(world.shapeAt(x, y, z)?.code ?? null, s, `shape at ${i}`);
  // Prime the sparse mesh index before repair and ensure it is evicted too.
  let column = null;
  world.shapesIn(x >> 4, z >> 4, (a, b, c, shape) => {
    if (x === a && y === b && z === c) column = shape.code;
  });
  assert.equal(column, s, `column index at ${i}`);
}

function blocked(world, { x, y, z }) {
  return !!raycastVoxels(solidFrom(world.getBlock), x - 0.25, y + 0.375, z + 0.375, 1, 0, 0, 1.5);
}

function assertMap(decoded, state) {
  assert.equal(decoded.shapes.size, state.shapes);
  for (const { i, v, s } of state.cells) {
    assert.equal(decoded.blocks[i], v, `late block at ${i}`);
    assert.equal(decoded.shapes.get(i)?.code ?? null, s, `late shape at ${i}`);
  }
}

async function exercise(map, gameMode) {
  const server = startServer({ entry: 'tools/lib/destruction-sync-fixture.mjs', ipc: true, portTimeout: 30000,
    env: { VOXEL_ROOM_WARM: '0', VOXEL_BATTLEFIELD_WARM: '0', VOXEL_STRUCTURE_WARM: '0', VOXEL_NAV_WARM: '0' } });
  const tracker = new SocketTracker();
  const net = new NetClient();
  try {
    const port = await server.port;
    async function join(name, frame) {
      const peer = new Client(port, name, { tracker, frameTimeout: 15000, handshakeTimeout: 30000 });
      await peer.join({ firstFrame: { ...frame, name, contract: CONQUEST_CONTRACT_VERSION } });
      assert.equal(peer.welcome.map, map);
      return peer;
    }
    const host = await join('Host', { t: 'create', map, gameMode, bots: 0, mapCache: [] });
    const admission = { t: 'join', lobby: host.welcome.lobby.code };
    const { template, fingerprint } = parseMapFrame(host.map);
    const decoded = decodeMapFrame(host.map);
    const initialShapes = decoded.shapes.size;
    const { sx, sz } = decoded.dimensions;
    const world = createStateApi(decoded.blocks, new Int16Array(sx * sz), null, map, null, decoded.dimensions, null, null, decoded.shapes);
    const terrain = new KillcamTerrain(decoded);
    const frames = [];
    net._onText(JSON.stringify(host.welcome));
    function drain() {
      for (const raw of host.ticks.slice(frames.length)) {
        net._onTick(raw);
        const snapshot = net.latestSnapshots.at(-1);
        applySnapshotBlocks(snapshot, world);
        frames.push({ time: snapshot.serverNow, terrain: terrain.record(snapshot) });
      }
    }
    async function act(command, check) {
      const mark = host.mark();
      const result = await server.request(command);
      await host.waitForJson(m => m.t === 'tick' && check(m, result), command, mark);
      drain();
      return result;
    }
    host.send({ t: 'ready', value: true });
    host.send({ t: 'start' });
    await host.waitForJson(m => m.t === 'tick', 'running room');
    const start = await act('stage', (m, r) => m.blocks.some(row => row.i === r.probe.i));
    const { probe, authored } = start;
    assert.equal(!!authored, map === 'frontier');
    assertCell(world, probe);
    assert.equal(start.blocked, true);
    assert.equal(blocked(world, probe), true);
    const first = frames.length - 1;
    const key = `${probe.x},${probe.y},${probe.z}`;
    assert.equal(await act('scratch', m => m.blockDamage.some(row => row.x === probe.x && row.progress > 0)), true);
    assert(net.blockDamage.has(key));
    const carved = await act('carve', m => m.blocks.some(row => row.i === probe.i && row.s));
    assert.equal(carved.probe.v, PLANK);
    if (authored) {
      assert.equal(carved.authored.v, authored.v);
      assert(carved.authored.s && carved.authored.s !== authored.s);
    }
    assert.equal(carved.blocked, false);
    assert.equal(net.blockDamage.has(key), false);
    for (const target of [world, terrain]) {
      assertCell(target, carved.probe);
      assert.equal(blocked(target, probe), false);
    }
    await act('cut', m => m.events.some(e => e.kind === 'collapseLand'));
    let state = await server.request('state');
    const deadline = performance.now() + 10000;
    while (!state.idle) {
      assert(performance.now() < deadline, 'structure settled');
      await host.waitForJson(m => m.t === 'tick' && m.now > state.now + 50, 'settling');
      state = await server.request('state');
    }
    await host.waitForJson(m => m.t === 'tick' && m.now >= state.now - 0.1, 'settled terrain');
    drain();
    const piles = state.cells.filter(c => c.s && c.v === PLANK && c.i !== probe.i && c.i !== authored?.i);
    assert(state.rubble > 0 && piles.length > 0, 'structural landing produced shaped rubble');
    for (const { x, y, z } of piles) assert(world.shapeAt(x, y, z).fill <= 0.5);
    const falls = host.events.filter(e => e.kind === 'collapse');
    const lands = host.events.filter(e => e.kind === 'collapseLand');
    assert(new Set(falls.map(e => e.k)).size < falls.length, 'the column and roof split under a shared warning');
    assert.equal(new Set(falls.map(e => e.id)).size, falls.length);
    assert.deepEqual(lands.map(e => e.id).sort(), falls.map(e => e.id).sort());
    assert.equal(lands.reduce((n, e) => n + e.r, 0), state.rubble);
    for (const fall of falls) assert(host.events.some(e => e.kind === 'creak' && e.id === fall.k));
    for (const c of state.cells) {
      assertCell(world, c);
      assertCell(terrain, c);
    }
    const clip = terrain.clip(frames.slice(first));
    assertCell(clip, probe);
    assert.equal(blocked(clip, probe), true);
    if (authored) assertCell(clip, authored);
    for (const f of frames.slice(first + 1)) clip.apply(f.terrain);
    assert.equal(blocked(clip, probe), false);
    for (const c of state.cells) assertCell(clip, c);

    const late = await join('Late', { ...admission, mapCache: [] });
    assert(parseMapFrame(late.map).template);
    assertMap(decodeMapFrame(late.map), state);
    late.ws.terminate();
    await late.waitForClose();
    const reconnected = await join('Late', { ...admission, mapCache: [fingerprint] });
    const reference = parseMapFrame(reconnected.map);
    assert(!reference.template && reference.fingerprint === fingerprint && reference.shapeSection);
    assertMap(decodeMapFrame(reconnected.map, { resolveTemplate: () => template }), state);
    const whole = await join('Whole', admission);
    assert(!isMapFrame(whole.map));
    assertMap(decodeMapFrame(whole.map), state);

    assert.equal(await act('repair', m => m.blocks.some(row => row.i === probe.i && row.v === PLANK && !row.s)), true);
    assertCell(world, probe);
    assertCell(terrain, probe);
    assert.equal(blocked(world, probe), true);
    if (authored) {
      for (const target of [world, terrain]) assertCell(target, { ...authored, s: null });
      // The template still carries a shape at this index. A replacement with
      // the same coarse id and no s must evict it on a cached connection too.
      const fixed = await join('Fixed', { ...admission, mapCache: [fingerprint] });
      const repaired = decodeMapFrame(fixed.map, { resolveTemplate: () => template });
      assert.equal(repaired.blocks[authored.i], authored.v);
      assert(!repaired.shapes.has(authored.i));
    }
    const reset = await act('reset', m => m.blocks.some(row => row.i === probe.i && row.v === AIR));
    assert(reset.restored);
    assert.equal(reset.shapes, initialShapes);
    assert.equal(world.shapeMap.size, initialShapes);
    assert.equal(net.blockDamage.size, 0);
    for (const target of [world, terrain]) {
      assertCell(target, { ...probe, v: AIR });
      if (authored) assertCell(target, authored);
    }
    // The pinned view is independent of the live round reset.
    for (const c of state.cells) assertCell(clip, c);
    terrain.release(clip);
    const fresh = await join('Fresh', { ...admission, mapCache: [fingerprint] });
    assert.equal(parseMapFrame(fresh.map).patchCount, 0);
    assert.equal(parseMapFrame(fresh.map).shapeSection, null);
    console.log(`${map}: ${initialShapes} authored shapes, ${falls.length} fragments, ${piles.length} rubble piles, ${state.cells.length} edits, cached reconnect ${reconnected.mapBytes} B, replay and reset passed`);
  } catch (error) {
    if (server.stderr) console.error(server.stderr);
    throw error;
  } finally {
    net.close();
    await tracker.dispose();
    await stopServer(server);
  }
}

await exercise('foundry', 'fun');
await exercise('frontier', 'conquest');
