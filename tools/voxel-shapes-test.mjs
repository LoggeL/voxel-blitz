// Shaped cells (shared/world/voxel-shapes.js), the core contract: storage and
// wire, rays, collision, ledge steps with prediction parity, live deltas and the
// killcam. Worlds without shapes keep their old bytes. A shaped cell may keep any
// block id its shape holds, and `shapesIn` lists the shaped cells of a column.
import assert from 'node:assert/strict';
import { createShapeFixture, SHAPE_FIXTURE as F } from './lib/shape-fixture.mjs';
import {
  AIR, GLASS, METAL, PLANK, STONE, createMapState, deserializeWorld, getBlock, getMapDimensions, setBlock, setCell,
  shapeAt, worldBlocks,
} from '../shared/worlddata.js';
import {
  MAP_FRAME_SHAPES, MAP_HEADER_BYTES, MAP_SHAPED_HEADER_BYTES, MAP_SHAPED_VERSION, decodeMapFrame, deserializeBlocks,
  rebuildHeights, serializeBlocks,
} from '../shared/world/serialize.js';
import { createStateApi } from '../shared/world/state.js';
import { shapeFromBoxes, solidFrom } from '../shared/world/voxel-shapes.js';
import { raycastVoxels } from '../shared/raycast.js';
import { PHYSICS, slidePlayerAxis, solidBelow } from '../shared/player-movement.js';
import { canStepTo, settleStepDown, slideTerrainAxis } from '../shared/terrain-steps.js';
import { GameEngine } from '../server/game.js';
import { PlayerEntity } from '../server/sim/player.js';
import { stepMovement, updateTimers } from '../server/sim/movement.js';
import { makeSnapshot } from '../server/protocol/snapshot.js';
import { PlayerPhysics } from '../public/js/player-physics.js';
import { applySnapshotBlocks } from '../public/js/combat/feedback.js';
import { KillcamTerrain } from '../public/js/player/killcam-terrain.js';
import { MapCache } from '../public/js/engine/map-cache.js';

const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} vs ${expected}`);
const { sx, sz } = getMapDimensions('foundry');
const indexOf = (x, y, z) => (y * sz + z) * sx + x;
const FEET = F.feet;
const halfWall = shapeFromBoxes([[1, 0, 0, 2, 2, 4, STONE]]);
const wallCell = [F.wall.x, F.wall.y[0], F.wall.z[0]];

// Worlds without shapes: the old formats and the old delta rows.
{
  const world = createMapState('foundry');
  assert.equal(world.hasShapes, false);
  assert.ok(world.serializeWorld()[2] < MAP_SHAPED_VERSION);
  world.setBlock(30, 20, 30, STONE);
  assert.equal(world.mapFrame()[3] & MAP_FRAME_SHAPES, 0);
  const engine = new GameEngine({ world });
  engine.pushBlockDelta(30, 20, 30, STONE);
  assert.deepEqual(makeSnapshot([], engine.tickBlocks, [], 0).blocks, [{ i: indexOf(30, 20, 30), v: STONE }]);
}

// Storage, wire frames and divergence from the template.
{
  const world = createShapeFixture();
  const sameShapes = (shapes, label) => assert.deepEqual(
    [...shapes].map(([i, s]) => [i, s.code]).sort((a, b) => a[0] - b[0]),
    [...world.shapeEntries()].map(([i, s]) => [i, s.code]).sort((a, b) => a[0] - b[0]), label);
  const full = world.serializeWorld();
  assert.equal(full[2], MAP_SHAPED_VERSION);
  sameShapes(deserializeBlocks(full).shapes, 'V4 roundtrip');
  sameShapes(decodeMapFrame(world.mapFrame()).shapes, 'the untouched-room join frame carries the template shapes');
  assert.equal(new MapCache({ storage: null }).remember(world.mapFrame()), world.templateFingerprint,
    'the client map cache keeps a shaped template');

  const template = world.shapeAt(...wallCell);
  assert.equal(world.setBlock(...wallCell, STONE), true);
  assert.equal(world.shapeAt(...wallCell), null, 'setBlock yields a full cell, also for the same id');
  assert.equal(world.matchesTemplate(), false);
  assert.equal(world.restoreCell(...wallCell), true);
  assert.equal(world.shapeAt(...wallCell), template);
  assert.equal(world.matchesTemplate(), true);

  world.setShape(...wallCell, halfWall);
  world.setShape(60, FEET, 60, halfWall);
  world.setBlock(F.curb.x, F.curb.y, F.curb.z[0], AIR);
  const patched = world.mapFrame({ cached: true });
  assert.ok(patched[3] & MAP_FRAME_SHAPES);
  sameShapes(decodeMapFrame(patched, { resolveTemplate: () => createShapeFixture().serializeWorld() }).shapes,
    'V3 patch with shapes');
  sameShapes(deserializeBlocks(world.serializeWorld()).shapes, 'V4 of a changed world');
}

// Rays pass holes and stop at thin parts; collision rests on fine faces.
{
  const world = createShapeFixture();
  const solid = solidFrom(world.getBlock);
  const ray = (dy) => raycastVoxels(solid, 37.5, F.hole.y + dy, F.hole.z + 0.5, 1, 0, 0, 20);
  const thin = ray(0.1);
  assert.deepEqual([thin.x, thin.mat, thin.nx], [F.wall.x, STONE, -1]);
  near(thin.t, 2.75, 1e-6, 'thin wall face');
  near(thin.exit, 3, 1e-6, 'thin wall exit');
  const through = ray(0.5);
  assert.deepEqual([through.x, through.mat], [F.window.x, GLASS], 'the peep hole lets the ray reach the window');
  near(through.t, 8.75, 1e-6, 'glass pane face');

  for (const [from, amount, face] of [[38.5, 3, 40.25 - PHYSICS.halfW], [42.5, -3, 40.5 + PHYSICS.halfW]]) {
    const body = { x: from, y: FEET, z: 22.5 };
    assert.equal(slidePlayerAxis(body, 'x', amount, solid), true);
    near(body.x, face, 2e-3, 'rest against the sub-voxel face');
  }
  assert.equal(solidBelow(solid, 40.375, F.wall.y[1], 22.5), true, 'a thin top between the corners carries');
  // A body left inside a full block (rubble, a restore) is still pushed out in a shaped world.
  const sunk = { x: F.block.x + 0.5, y: FEET + 0.8, z: F.block.z[0] + 4.5 };
  slidePlayerAxis(sunk, 'y', -0.1, solid);
  near(sunk.y, FEET + 1, 1e-6, 'pushed up out of the block it sank into');

  const walk = (z, distance, from = 18.5) => {
    const body = { x: from, y: FEET, z };
    for (let i = 0; i < Math.round(distance / 0.1); i++) {
      slideTerrainAxis(body, 'x', 0.1, solid, world.meta, true);
      settleStepDown(body, solid);
    }
    return body;
  };
  near(walk(F.curb.z[0] + 2.5, 2).y, FEET + 0.25, 1e-6, 'walk up the curb');
  near(walk(F.curb.z[0] + 2.5, 4).y, FEET, 1e-6, 'and down again');
  near(walk(F.stair.z[0] + 4.5, 5, 28.5).y, FEET + 1, 1e-6, 'walk up the stair onto the ledge');
  const blocked = walk(F.block.z[0] + 4.5, 3);
  assert.equal(blocked.y, FEET, 'a 1 m block is no step');
  near(blocked.x, F.block.x - PHYSICS.halfW, 2e-3, 'stopped at the block');
  assert.equal(canStepTo(solid, { x: 18.5, y: FEET, z: F.curb.z[0] + 2.5 }, 3, 0), true);
  assert.equal(canStepTo(solid, { x: 18.5, y: FEET, z: F.block.z[0] + 4.5 }, 3, 0), false);
}

// Authority and prediction take the same path up and down the stair.
{
  const world = createShapeFixture();
  deserializeWorld(world.serializeWorld());
  const engine = new GameEngine({ world, mapMeta: world.meta });
  const start = { x: 28.5, y: FEET, z: F.stair.z[0] + 4.5 };
  const client = new PlayerPhysics(world.meta);
  Object.assign(client.pos, start);
  client.grounded = true;
  const server = new PlayerEntity('shapes', 'Shapes', start, false);
  Object.assign(server, { grounded: true, deployT: 0 });
  server.input = { yaw: -Math.PI / 2, pitch: 0, keys: { f: true } };
  const ctx = { solidAt: engine.solidAt, fluidAt: null, mapMeta: world.meta, now: 0, onFall: () => assert.fail('fell') };
  const walk = (direction, done) => {
    server.input.yaw = -direction * Math.PI / 2;
    for (let i = 0; i < 240 && !done(server.x); i++) {
      client.step(1 / 60, { x: direction, z: 0 }, PHYSICS.walk, false, 1, server.input.yaw);
      ctx.now += 1000 / 60;
      stepMovement(server, 1 / 60, ctx);
      const gap = Math.hypot(client.pos.x - server.x, client.pos.y - server.y, client.pos.z - server.z);
      assert.ok(gap < 0.02, `prediction parity: ${gap} at x ${server.x}`);
      assert.equal(client.grounded, true, `client stays grounded at x ${client.pos.x}`);
      assert.equal(server.grounded, true, `authority stays grounded at x ${server.x}`);
    }
    assert.ok(done(server.x), `walk ended at x ${server.x}, y ${server.y}`);
  };
  walk(1, (x) => x > 33);
  near(server.y, FEET + 1, 0.01, 'authority on the ledge');
  assert.ok(client.stepOffset < 0, 'the camera is told about the steps up');
  walk(-1, (x) => x < 29);
  near(server.y, FEET, 0.01, 'authority back on the floor');

  // Prone with jump held: neither side takes ledge steps (the client drops the jump itself).
  const onCurb = { x: F.curb.x + 0.5, y: FEET + 0.25, z: F.curb.z[0] + 2.5 };
  Object.assign(client.pos, onCurb);
  Object.assign(client.vel, { x: 0, y: 0, z: 0 });
  Object.assign(client, { proneT: 1, grounded: true, wantProne: true, jumpWasHeld: false, coyote: 0 });
  Object.assign(server, onCurb, { vx: 0, vy: 0, vz: 0, proneT: 1, grounded: true, jumpWasHeld: false, coyote: 0 });
  server.input = { yaw: -Math.PI / 2, pitch: 0, keys: { f: true, jump: true, prone: true } };
  for (let i = 0; i < 90; i++) {
    client.step(1 / 60, { x: 1, z: 0 }, PHYSICS.walk, true, 1, -Math.PI / 2);
    ctx.now += 1000 / 60;
    updateTimers(server, 1 / 60);
    stepMovement(server, 1 / 60, ctx);
    near(client.pos.y, server.y, 0.02, `prone jump parity at x ${server.x}`);
  }
  assert.ok(server.x > F.curb.x + 1.3, 'the crawl left the curb');

  // A partial correction that would leave the body inside a tread takes the authoritative spot.
  Object.assign(client.pos, { x: F.stair.x + 0.9, y: FEET + 0.8, z: start.z });
  client.proneT = 0;
  assert.ok(client.unembed({ x: F.stair.x + 0.9, y: FEET + 1, z: start.z }), 'embedded body is freed');
  near(client.pos.y, FEET + 1, 1e-9, 'onto the authoritative height');
  assert.equal(client.unembed(client.pos), null, 'a free body stays put');
}

// Live deltas reach a second world; the killcam records and rewinds them.
{
  const authority = createShapeFixture();
  const join = authority.serializeWorld();
  deserializeWorld(join);
  const engine = new GameEngine({ world: authority, mapMeta: authority.meta });
  const killcam = new KillcamTerrain(join);
  const carved = [F.wall.x, F.wall.y[0], F.wall.z[0]];
  const gone = [F.curb.x, F.curb.y, F.curb.z[0]];
  const before = authority.shapeAt(...carved);
  authority.setShape(...carved, halfWall);
  engine.pushShapeDelta(...carved);
  authority.setBlock(...gone, AIR);
  engine.pushBlockDelta(...gone, AIR);
  const snapshot = makeSnapshot([], engine.tickBlocks, [], 1000);
  assert.deepEqual(snapshot.blocks, [{ i: indexOf(...carved), v: STONE, s: halfWall.code }, { i: indexOf(...gone), v: AIR }]);

  let touched = [];
  const client = { dimensions: authority.dimensions, getBlock, shapeAt, setBlock, setCell, applyDeltas: (d) => { touched = d; } };
  applySnapshotBlocks(snapshot, client);
  assert.equal(touched.length, 2);
  assert.equal(shapeAt(...carved), halfWall);
  assert.equal(getBlock(...gone), AIR);
  touched = [];
  applySnapshotBlocks(snapshot, client);
  assert.equal(touched.length, 0, 'an already applied delta is skipped');
  applySnapshotBlocks({ blocks: [{ i: indexOf(...carved), v: STONE, s: '!!' }] }, client);
  assert.equal(shapeAt(...carved), null, 'a malformed shape reads as a full block');

  const changes = killcam.record(snapshot);
  assert.equal(changes.length, 2, 'a shape-only change is recorded');
  const clip = killcam.clip([{ time: 0, terrain: [] }, { time: 1000, terrain: changes }]);
  assert.equal(clip.shapeAt(...carved), before);
  assert.equal(clip.getBlock.shapeAt(...gone), authority.templateShape(...gone));
  assert.equal(killcam.getBlock.shapeAt(...carved), halfWall);
  clip.apply(changes);
  assert.equal(clip.shapeAt(...carved), halfWall);
  assert.equal(clip.getBlock(...gone), AIR);
}

// A shaped cell keeps any block id its shape holds (a framed window keeps GLASS),
// through storage, wire, restore and client apply; `shapesIn` equals a scan.
{
  const dims = getMapDimensions('foundry');
  const pane = [F.window.x, F.window.y, F.window.z], spare = [60, FEET, 60];
  const framed = shapeFromBoxes([[1, 0, 0, 2, 4, 4, PLANK], [1, 1, 0, 2, 3, 4, GLASS]]);
  assert.equal(framed.material, PLANK);
  // The fixture with its window cell kept as GLASS in the template.
  const framedWorld = () => {
    const base = createShapeFixture();
    const blocks = base.templateBlocks.slice();
    blocks[indexOf(...pane)] = GLASS;
    const heights = new Int16Array(dims.sx * dims.sz);
    rebuildHeights(blocks, heights, dims);
    return createStateApi(blocks.slice(), heights, base.findSpawns(6), 'foundry', base.meta, dims,
      blocks, new Map(base.shapeEntries()));
  };
  const cellsOf = (shapes) => [...shapes].map(([i, s]) => `${i}:${s.code}`).sort();
  const sameWorld = (decoded, world, label) => {
    const truth = deserializeBlocks(world.serializeWorld());
    assert.ok(Buffer.from(decoded.blocks).equals(Buffer.from(truth.blocks)), `${label}: blocks`);
    assert.deepEqual(cellsOf(decoded.shapes), cellsOf(truth.shapes), `${label}: shapes`);
  };
  const column = (list) => (x, y, z, shape) => list.push(`${x},${y},${z},${shape.code}`);
  const checkColumns = (source, label) => {
    let total = 0;
    for (let cz = 0; cz < dims.sz / 16; cz++) {
      for (let cx = 0; cx < dims.sx / 16; cx++) {
        const listed = [], scanned = [];
        source.shapesIn(cx, cz, column(listed));
        for (let y = 0; y < dims.sy; y++) {
          for (let z = cz * 16; z < cz * 16 + 16; z++) {
            for (let x = cx * 16; x < cx * 16 + 16; x++) {
              const shape = source.shapeAt(x, y, z);
              if (shape) column(scanned)(x, y, z, shape);
            }
          }
        }
        assert.deepEqual(listed.sort(), scanned.sort(), `${label}: column ${cx},${cz}`);
        total += listed.length;
      }
    }
    return total;
  };

  const authority = framedWorld();
  const authored = authority.shapeAt(...pane);
  assert.equal(authority.getBlock(...pane), GLASS);
  assert.equal(authored.material, PLANK, 'the primary material is not the coarse id');
  assert.ok(checkColumns(authority, 'template load') > 0);
  assert.equal(authority.setShape(...spare, framed, { id: GLASS }), true);
  const revision = authority.mutationCount;
  for (const id of [METAL, AIR]) assert.equal(authority.setShape(...spare, framed, { id }), false, `no ${id} in the shape`);
  assert.equal(authority.setShape(...spare, null, { id: STONE }), false);
  assert.deepEqual([authority.getBlock(...spare), authority.shapeAt(...spare), authority.mutationCount],
    [GLASS, framed, revision], 'a refused shape changes nothing');
  authority.setCell(...spare, METAL, framed);
  assert.deepEqual([authority.getBlock(...spare), authority.shapeAt(...spare)], [METAL, null], 'a foreign shape is ignored');

  // V4 and the V3 patch.
  const join = framedWorld().serializeWorld();
  sameWorld(deserializeBlocks(join), framedWorld(), 'V4 template');
  const foreign = join.slice();
  foreign[MAP_SHAPED_HEADER_BYTES + MAP_HEADER_BYTES + indexOf(...pane)] = METAL;
  assert.throws(() => deserializeBlocks(foreign), /invalid shape record/);

  // A client joins, then follows live deltas.
  deserializeWorld(join);
  const client = { dimensions: dims, getBlock, shapeAt, setBlock, setCell, applyDeltas() {} };
  const singleton = { shapeAt, shapesIn: getBlock.shapesIn };
  checkColumns(singleton, 'decoded join');
  const engine = new GameEngine({ world: authority, mapMeta: authority.meta });
  const killcam = new KillcamTerrain(worldBlocks());
  checkColumns(killcam, 'killcam copy');
  const frames = [{ time: 0, terrain: [] }];
  const send = () => {
    const snapshot = makeSnapshot([], engine.tickBlocks, [], frames.length * 1000);
    engine.tickBlocks.length = 0;
    applySnapshotBlocks(snapshot, client);
    frames.push({ time: frames.length * 1000, terrain: killcam.record(snapshot) });
    return snapshot.blocks;
  };

  authority.setBlock(...pane, AIR);
  engine.pushBlockDelta(...pane, AIR);
  authority.setShape(...spare, framed, { id: GLASS });
  engine.pushShapeDelta(...spare);
  assert.deepEqual(send(), [{ i: indexOf(...pane), v: AIR }, { i: indexOf(...spare), v: GLASS, s: framed.code }]);
  sameWorld(worldBlocks(), authority, 'after the destruction');
  for (const [label, source] of [['authority', authority], ['client', singleton], ['killcam', killcam]]) {
    checkColumns(source, `${label} after edits`);
  }
  sameWorld(decodeMapFrame(authority.mapFrame({ cached: true }), { resolveTemplate: () => framedWorld().serializeWorld() }),
    authority, 'V3 patch with a framed cell');

  // The view of a replay: its own rewound cells over the live copy.
  const clip = killcam.clip(frames);
  assert.deepEqual([clip.getBlock(...pane), clip.shapeAt(...pane), clip.shapeAt(...spare)], [GLASS, authored, null]);
  checkColumns(clip, 'replay view');

  engine.restoreWorld();
  assert.ok(send().some((row) => row.i === indexOf(...pane) && row.v === GLASS && row.s === authored.code),
    'the restore delta carries the framed shape');
  assert.deepEqual([getBlock(...pane), shapeAt(...pane)], [GLASS, authored], 'the client has the framed window again');
  assert.equal(authority.matchesTemplate(), true);
  sameWorld(worldBlocks(), authority, 'after the restore');
  assert.deepEqual([killcam.getBlock(...pane), killcam.shapeAt(...pane)], [GLASS, authored]);
  for (const [label, source] of [['authority', authority], ['client', singleton], ['killcam', killcam], ['replay view', clip]]) {
    checkColumns(source, `${label} after the restore`);
  }
  assert.equal(clip.getBlock.shapesIn instanceof Function && killcam.getBlock.shapesIn instanceof Function, true);
  clip.apply(frames[1].terrain);
  assert.deepEqual([clip.getBlock(...pane), clip.getBlock(...spare), clip.shapeAt(...spare)], [AIR, GLASS, framed]);
  checkColumns(clip, 'replay view after stepping forward');

  // Battlefield size: V4 around the RLE V2 bytes of the unshaped voxels.
  const large = getMapDimensions('frontier');
  const blocks = new Uint8Array(large.sx * large.sy * large.sz);
  blocks.fill(STONE, 0, large.sx * large.sz * 3);
  const field = createStateApi(blocks, new Int16Array(large.sx * large.sz), null, 'frontier', null, large);
  const cells = [[5, 3, 7], [400, 20, 600], [767, 79, 767]];
  field.setBlock(...cells[0], STONE);
  field.setBlock(...cells[1], GLASS);
  field.setBlock(...cells[2], PLANK);
  const unshaped = serializeBlocks(blocks, large);
  assert.deepEqual([unshaped[2], unshaped[3]], [2, 1], 'V2, run length coded');
  assert.equal(field.setShape(...cells[0], halfWall), true);
  assert.equal(field.setShape(...cells[1], framed, { id: GLASS }), true);
  assert.equal(field.setShape(...cells[2], framed, { id: PLANK }), true);
  const wrapped = field.serializeWorld();
  assert.equal(wrapped[2], MAP_SHAPED_VERSION);
  assert.ok(Buffer.from(wrapped.subarray(MAP_SHAPED_HEADER_BYTES, MAP_SHAPED_HEADER_BYTES + unshaped.length))
    .equals(Buffer.from(unshaped)), 'the base bytes are the unshaped serialization');
  const back = deserializeBlocks(wrapped, large);
  assert.ok(Buffer.from(back.blocks).equals(Buffer.from(blocks)), 'battlefield blocks');
  assert.deepEqual(cellsOf(back.shapes), cellsOf(field.shapeEntries()), 'battlefield shapes');
  const seen = [];
  field.getBlock.shapesIn(47, 47, column(seen));
  field.shapesIn(25, 37, column(seen));
  assert.deepEqual(seen, [`767,79,767,${framed.code}`, `400,20,600,${framed.code}`], 'far columns');
}

console.log('Voxel shapes: legacy bytes, wire frames, rays, collision, steps, prediction parity, deltas, killcam, kept block ids and column index passed.');
