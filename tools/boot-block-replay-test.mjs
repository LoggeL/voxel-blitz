import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NetClient } from '../public/js/engine/netclient.js';
import { applySnapshotBlocks } from '../public/js/combat/feedback.js';
import { makeSnapshot } from '../server/protocol/snapshot.js';
import {
  AIR, STONE, createMapState, deserializeWorld, getBlock, getMapDimensions, getMapMeta, setBlock, setCell, shapeAt, shapesIn,
  worldBlocks,
} from '../shared/worlddata.js';
import { isMapFrame, parseMapFrame } from '../shared/world/serialize.js';
import { isBattlefieldMap } from '../shared/world/battlefields.js';
import { MapCache } from '../public/js/engine/map-cache.js';
import { AdaptiveResolution } from '../public/js/engine/adaptive-resolution.js';
import { GRAPHICS_PROFILES, resolveGraphicsProfile } from '../public/js/engine/graphics-quality.js';
import { WorldView, meshPieceKeys, meshPieceTier } from '../public/js/engine/worldview.js';
import { buildMeshPieces } from '../public/js/engine/mesh-pieces/index.js';
import { KillcamTerrain } from '../public/js/player/killcam-terrain.js';

// Use the exact Game tick/boot methods without starting its browser constructor.
const mainSource = readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8');
const classStart = mainSource.indexOf('class Game {');
const classEnd = mainSource.indexOf('\nconst debugParams =', classStart);
assert(classStart >= 0 && classEnd > classStart, 'composition root class can be isolated from browser startup');

let decoded = false;
// Free identifiers of the boot path: the join timeline marks, the map cache
// (a V3 frame resolves its template through it) and the audio facade's world hook.
let audioWorld;
const Game = new Function('applySnapshotBlocks', 'deserializeWorld', 'getBlock', 'getMapMeta',
  'joinMark', 'mapCache', 'isMapFrame', 'parseMapFrame', 'worldBlocks', 'shapeAt', 'sfx', 'isBattlefieldMap',
  `return (${mainSource.slice(classStart, classEnd)});`)(
  applySnapshotBlocks,
  (bytes, options) => { decoded = true; deserializeWorld(bytes, options); },
  getBlock,
  getMapMeta,
  () => {},
  new MapCache({ storage: null }),
  isMapFrame,
  parseMapFrame,
  worldBlocks,
  shapeAt,
  { setWorld: (world) => { audioWorld = world; } },
  isBattlefieldMap,
);
globalThis.requestAnimationFrame ??= (callback) => setTimeout(callback, 0);

const MAP = 'foundry';
const { sx: SX, sz: SZ } = getMapDimensions(MAP);
const indexOf = (x, y, z) => x + SX * (z + SZ * y);

// Server world as it stands at welcome time; its bytes are the map frame.
const server = createMapState(MAP);
const mapBytes = server.serializeWorld();
const solid = [];
for (let y = 1; solid.length < 90; y++) {
  for (let z = 0; z < SZ && solid.length < 90; z++) {
    for (let x = 0; x < SX && solid.length < 90; x++) {
      if (server.getBlock(x, y, z) !== AIR) solid.push({ x, y, z });
    }
  }
}

// Late join into a busy arena: far more than the 32-tick ring of destruction
// arrives while the runtime loads, so the ring alone cannot restore it.
{
  const net = new NetClient();
  net.welcome = { map: MAP };
  net.isOpen = () => !decoded;
  const game = Object.create(Game.prototype);
  let disconnects = 0;
  let queued = 0;
  Object.assign(game, {
    mapMeta: null,
    _pendingAuthoritativeSnapshots: [],
    _bootBlockDeltas: null,
    session: { phase: 'booting', baseFov: 75, handleDisconnect: () => { disconnects++; } },
    camera: { far: 400, updateProjectionMatrix() {} },
    player: { setMapMeta() {}, setBaseFov() {}, respawn() {} },
    hud: { setMapMeta() {} },
    queueAuthoritativeSnapshot() { queued++; },
  });
  game._world = Object.freeze({
    get meta() { return game.mapMeta; },
    getBlock,
    setBlock,
    applyDeltas() {},
  });
  let releaseRuntime;
  game.ensureRuntime = () => new Promise((resolve) => { releaseRuntime = resolve; });
  net.on('tick', (snapshot) => game.handleTick(snapshot, 'booting'));

  const boot = game.bootLive({
    net, welcome: { map: MAP, spawn: { x: 0, y: 0, z: 0 } }, mapBytes, mapMeta: getMapMeta(MAP),
    isActive: () => true, showStatus() {}, showProgress() {}, complete() {},
  });
  let tick = 0;
  const send = (deltas) => net._onTick(JSON.parse(JSON.stringify(
    makeSnapshot([], deltas, [], 1000 + tick++ * 16))));
  for (const { x, y, z } of solid) {
    server.setBlock(x, y, z, AIR);
    send([{ i: indexOf(x, y, z), v: AIR }]);
  }
  // A block rebuilt later must end rebuilt: buffered deltas replay in order.
  const rebuilt = solid[0];
  server.setBlock(rebuilt.x, rebuilt.y, rebuilt.z, STONE);
  send([{ i: indexOf(rebuilt.x, rebuilt.y, rebuilt.z), v: STONE }]);
  for (let i = 0; i < 40; i++) send([]);
  assert.equal(net.latestSnapshots.length, 32, 'the net ring keeps only the newest ticks');

  releaseRuntime(game);
  await boot;
  assert(decoded, 'bootLive decoded the welcome map bytes');
  assert.equal(disconnects, 1, 'fixture stops the boot right after the terrain replay');
  assert.equal(game._bootBlockDeltas, null, 'the boot buffer is released after replay');
  assert.equal(queued, 131 + net.latestSnapshots.length, 'booting ticks and the ring are still queued for authority');
  for (const { x, y, z } of solid) {
    assert.equal(getBlock(x, y, z), server.getBlock(x, y, z), `block ${x},${y},${z} matches the server`);
  }
  assert.equal(getBlock(rebuilt.x, rebuilt.y, rebuilt.z), STONE);

  // Once decoded, deltas apply straight into the world again.
  const next = solid[1];
  game.handleTick({ blocks: [{ i: indexOf(next.x, next.y, next.z), v: STONE }] }, 'live');
  assert.equal(getBlock(next.x, next.y, next.z), STONE, 'live deltas are not buffered');
  net.close();
}

// Mesh pieces (engine/mesh-pieces, plan package B2): a late join into a damaged Frontier builds them once, in slices
// while ticks keep arriving, before the WorldView (and so the chunk mesher) exists, from the map frame's pristine
// template: the same pieces as an undamaged join, hidden over destroyed cells and back after a restore.
// Boot stops right after the WorldView is made.
{
  const FRONTIER = 'frontier';
  const { sx, sz } = getMapDimensions(FRONTIER);
  const at = (x, y, z) => x + sx * (z + sz * y);
  const server = createMapState(FRONTIER);
  // Cells under the village roofs: shaped cells that carry a piece in the pristine build.
  const pristine = buildMeshPieces(server, FRONTIER, { tier: 'full' });
  assert(pristine.stats.cells > 0, 'the pristine Frontier has pieces');
  const covered = [];
  for (let cz = 0; cz < sz >> 4; cz++) {
    for (let cx = 0; cx < sx >> 4; cx++) {
      if (!pristine.chunkHas(cx, cz)) continue;
      server.shapesIn(cx, cz, (x, y, z, shape) => {
        if (pristine.pieceAt(x, y, z)) covered.push({ x, y, z, id: server.getBlock(x, y, z), code: shape.code });
      });
    }
  }
  assert(covered.length >= 24, `shaped cells carry pieces (${covered.length})`);
  const pick = (n) => covered[Math.floor(n * covered.length / 16)];
  const beforeJoin = [pick(1), pick(2)], whileLoading = [pick(5), pick(6)], midBuild = pick(9), live = pick(12);
  const survivor = pick(14);
  for (const c of beforeJoin) server.setBlock(c.x, c.y, c.z, AIR);
  const mapBytes = server.mapFrame();      // what the welcome carries: the template plus the cells that differ
  assert(isMapFrame(mapBytes) && parseMapFrame(mapBytes).patchCount >= beforeJoin.length, 'a V3 frame with the damage as its patch');

  const net = new NetClient();
  net.welcome = { map: FRONTIER };
  let stop = false;
  net.isOpen = () => !stop;
  const game = Object.create(Game.prototype);
  let disconnects = 0, builds = 0, yields = 0, built = null, ctorArgs = null, injected = false;
  const send = (deltas) => net._onTick(JSON.parse(JSON.stringify(makeSnapshot([], deltas, [], 5000 + tick++ * 16))));
  let tick = 0;
  class FakeWorldView {
    static buildMeshPieces(world, mapId, graphics, options) {
      builds++;
      assert.equal(typeof world.shapesIn, 'function', 'the builder reads the world object with shapesIn');
      assert.deepEqual(world.dimensions, getMapDimensions(FRONTIER), 'and its dimensions');
      assert(isMapFrame(options.mapBytes) && typeof options.resolveTemplate === 'function', 'and the frame for the pristine template');
      // A tick arrives between two slices: the world changes under the running build.
      return WorldView.buildMeshPieces(world, mapId, graphics, { ...options, yieldControl: async () => {
        yields++;
        if (!injected) { injected = true; send([{ i: at(midBuild.x, midBuild.y, midBuild.z), v: AIR }]); }
        await options.yieldControl();
      } });
    }
    constructor(store, meta, options) {
      ctorArgs = { store, meta, options };
      built = options.meshPieces;
      stop = true;                       // end the boot right after the WorldView exists
      this.renderDistanceProfile = { cameraFar: 400 };
      this.scene = { fog: { density: 0.01 } };
      this.palette = { grade: {} };
    }
    setViewPosition() {}
    async ready() {}
  }
  Object.assign(game, {
    mapMeta: null,
    rt: { WorldView: FakeWorldView },
    _pendingAuthoritativeSnapshots: [],
    _bootBlockDeltas: null,
    session: { phase: 'booting', baseFov: 75, handleDisconnect: () => { disconnects++; } },
    camera: { far: 400, updateProjectionMatrix() {} },
    post: { setGrade() {} },
    player: { setMapMeta() {}, setBaseFov() {}, respawn() {} },
    hud: { setMapMeta() {} },
    queueAuthoritativeSnapshot() {},
    ensureGraphicsProfile: () => GRAPHICS_PROFILES.high,
  });
  game._world = Object.freeze({
    get meta() { return game.mapMeta; },
    get dimensions() { return getMapDimensions(game.mapMeta?.id); },
    getBlock, shapeAt, shapesIn, setBlock, setCell,
    applyDeltas() {},
  });
  let releaseRuntime;
  game.ensureRuntime = () => new Promise((resolve) => { releaseRuntime = resolve; });
  net.on('tick', (snapshot) => game.handleTick(snapshot, 'booting'));
  const boot = game.bootLive({
    net, welcome: { map: FRONTIER, spawn: { x: 0, y: 0, z: 0 } }, mapBytes, mapMeta: getMapMeta(FRONTIER),
    isActive: () => true, showStatus() {}, showProgress() {}, complete() {},
  });
  for (const c of whileLoading) {
    server.setBlock(c.x, c.y, c.z, AIR);
    send([{ i: at(c.x, c.y, c.z), v: AIR }]);
  }
  releaseRuntime(game);
  await boot;

  assert.equal(builds, 1, 'the pieces are built once per join');
  assert(yields >= 1 && injected, 'the build runs in slices (a tick landed between two of them)');
  assert.equal(disconnects, 1, 'fixture stops the boot right after the WorldView');
  assert.equal(audioWorld, game._world, 'the boot reached the WorldView');
  assert(built && ctorArgs.options.meshPieces === built, 'the WorldView gets the finished store');
  assert.equal(ctorArgs.options.graphics, GRAPHICS_PROFILES.high);
  // The pristine pieces, whatever the damage: the same cells as the undamaged server world and, built from the same
  // template again, the same triangles (the builder visits a column's shaped cells in (y, z, x) order, so the server's
  // own state and a decoded template build identical pieces).
  const reference = buildMeshPieces(WorldView.templateWorld(mapBytes, null), FRONTIER, { tier: 'full' });
  assert.equal(built.stats.cells, pristine.stats.cells, 'a damaged join builds the pristine pieces');
  assert.equal(built.stats.cells, reference.stats.cells);
  assert.equal(built.stats.tris, reference.stats.tris, 'whatever the damage the join carried');
  assert.equal(built.stats.tris, pristine.stats.tris, 'a join builds what the server world builds');

  // Destroyed before the join (frame patch), while the runtime loaded (boot buffer) or mid-build: the cell is gone
  // on the client and its piece does not stand over it (the voxel body shows).
  for (const c of [...beforeJoin, ...whileLoading, midBuild]) {
    assert.equal(getBlock(c.x, c.y, c.z), AIR, `cell ${c.x},${c.y},${c.z} is destroyed on the client`);
    const piece = built.pieceAt(c.x, c.y, c.z);
    assert(piece, `the piece of the destroyed cell ${c.x},${c.y},${c.z} exists (a restore needs it)`);
    assert(!built.intact(piece, shapeAt(c.x, c.y, c.z), false), `and does not stand over the destroyed cell ${c.x},${c.y},${c.z}`);
  }
  // A restore (rematch) of a cell that was already destroyed at join brings its piece back.
  const gone = beforeJoin[0];
  game.handleTick({ blocks: [{ i: at(gone.x, gone.y, gone.z), v: gone.id, s: gone.code }] }, 'live');
  assert(built.intact(built.pieceAt(gone.x, gone.y, gone.z), shapeAt(gone.x, gone.y, gone.z), false),
    'a cell destroyed at join and restored later shows its piece again');
  // Cells that were never touched keep their piece, as the shaped cell they were generated over.
  const standing = built.pieceAt(survivor.x, survivor.y, survivor.z);
  assert(standing && built.intact(standing, shapeAt(survivor.x, survivor.y, survivor.z), false), 'an untouched covered cell keeps its piece');
  assert(!built.intact(standing, shapeAt(survivor.x, survivor.y, survivor.z), true), 'a wounded cell shows its voxel body');

  // Destroy under the finished store and restore it with the delta a server restore sends: gone, then back.
  const piece = built.pieceAt(live.x, live.y, live.z);
  assert(piece && built.intact(piece, shapeAt(live.x, live.y, live.z), false), 'the live cell starts under its piece');
  game.handleTick({ blocks: [{ i: at(live.x, live.y, live.z), v: AIR }] }, 'live');
  assert.equal(getBlock(live.x, live.y, live.z), AIR);
  assert(!built.intact(piece, shapeAt(live.x, live.y, live.z), false), 'a destroyed cell hides its piece');
  game.handleTick({ blocks: [{ i: at(live.x, live.y, live.z), v: live.id, s: live.code }] }, 'live');
  assert.equal(getBlock(live.x, live.y, live.z), live.id);
  assert(built.intact(piece, shapeAt(live.x, live.y, live.z), false), 'a restored cell brings its piece back');

  // The killcam's terrain copy (worldview.replayTerrain) answers the same intact test: pieces stand where the replayed
  // cells are as generated and give way to the voxel body where the recorded state destroyed or wounded them.
  const replay = new KillcamTerrain(worldBlocks(), [], 0);
  const replayed = built.pieceAt(survivor.x, survivor.y, survivor.z);
  const replayIntact = () => built.intact(replayed, replay.shapeAt(survivor.x, survivor.y, survivor.z),
    replay.getBlockDamage(survivor.x, survivor.y, survivor.z) > 0);
  assert(replayIntact(), 'the replay copy equals the live cells');
  const changes = replay.record({ blocks: [{ i: at(survivor.x, survivor.y, survivor.z), v: AIR }], serverNow: 1 });
  assert(!replayIntact(), 'a cell destroyed in the replayed state hides its piece');
  assert(built.intact(replayed, shapeAt(survivor.x, survivor.y, survivor.z), false), 'while the live cell keeps it');
  replay.apply(changes, true);
  assert(replayIntact(), 'and rewinding the replay brings it back');
  net.close();

  // Which maps and tiers get pieces; the debug switch; touch stays on planes; other maps keep today's mesh.
  assert.equal(meshPieceTier(GRAPHICS_PROFILES.high, FRONTIER), 'full');
  assert.equal(meshPieceTier(GRAPHICS_PROFILES.ultra, 'redrock'), 'full');
  assert.equal(meshPieceTier(GRAPHICS_PROFILES.low, FRONTIER), 'planes');
  assert.equal(meshPieceTier(GRAPHICS_PROFILES.medium, FRONTIER), 'planes');
  assert.equal(meshPieceTier(GRAPHICS_PROFILES.high, 'foundry'), false, 'only the Conquest battlefields have piece sites');
  assert.equal(meshPieceTier(GRAPHICS_PROFILES.high, FRONTIER, '0'), false, '?pieces=0 is the plain mesh');
  assert.equal(meshPieceTier(GRAPHICS_PROFILES.low, FRONTIER, 'full'), 'full');
  assert.equal(meshPieceTier(GRAPHICS_PROFILES.low, FRONTIER, '1'), 'planes', '?pieces=1 keeps the tier knob');
  assert.equal(meshPieceTier({}, FRONTIER, '1'), 'full', '?pieces=1 forces pieces on a tier without the knob');
  assert.equal(meshPieceTier({}, FRONTIER), false);
  assert.deepEqual(meshPieceKeys('roof, arch'), ['roof', 'arch']);
  assert.equal(meshPieceKeys('full'), null);
  const touch = { maxSamples: 4, halfFloat: true, maxAnisotropy: 16, touch: true };
  for (const tier of ['low', 'medium', 'high', 'ultra']) {
    assert.equal(resolveGraphicsProfile(tier, touch).meshPieces, 'planes', `${tier} on touch keeps smooth planes without courses`);
  }
  assert.equal(resolveGraphicsProfile('high', { maxSamples: 4 }).meshPieces, 'full');
  assert.equal(await WorldView.buildMeshPieces(game._world, 'foundry', GRAPHICS_PROFILES.high), null, 'no store on other maps');
  assert.equal(await WorldView.buildMeshPieces(game._world, FRONTIER, GRAPHICS_PROFILES.high, { param: '0' }), null, '?pieces=0 builds nothing');
  const failing = { ...game._world, getBlock: () => { throw new Error('probe'); } };
  const warn = console.warn; let warned = 0; console.warn = () => { warned++; };
  try {
    assert.equal(await WorldView.buildMeshPieces(failing, FRONTIER, GRAPHICS_PROFILES.high), null, 'a failing build leaves the plain mesh');
    await assert.rejects(WorldView.buildMeshPieces(failing, FRONTIER, GRAPHICS_PROFILES.high, { strict: true }), /probe/);
  } finally { console.warn = warn; }
  assert.equal(warned, 1, 'and says so once');
}

// A runtime constructor that throws must leave nothing half-built, so the
// session's "Try again" boot rebuilds the renderer and player from scratch.
{
  let rendererAttempts = 0;
  const disposed = [];
  const fakeRuntime = {
    THREE: {
      WebGLRenderer: class {
        constructor() {
          if (++rendererAttempts === 1) throw new Error('Error creating WebGL context');
          this.debug = {};
          this.shadowMap = {};
        }
        setPixelRatio() {}
        setSize() {}
        dispose() { disposed.push('renderer'); }
      },
      NeutralToneMapping: 7,
      PerspectiveCamera: class { updateProjectionMatrix() {} },
      Clock: class {},
    },
    CombatPostProcess: class { setSize() {} dispose() { disposed.push('post'); } },
    ShaderErrorMonitor: class { constructor() { this.errors = []; } install() { return this; } },
    recommendedPostProcessPixelRatio: () => 1,
    POST_PROCESS_PROFILE: { maxPixelRatio: 2 },
    graphicsQuality: () => 'auto',
    rendererCapabilities: () => ({}),
    isTouchDevice: () => false,
    resolveGraphicsProfile: () => ({ shadowMapSize: 0, msaa: 0, hdr: false, bloomLevels: 0, ssao: false, renderScale: 1 }),
    LocalPlayer: class { setGameplayInputEnabled() {} dispose() { disposed.push('player'); } },
  };
  const RuntimeGame = new Function('assets', 'loadingScreen', 'MATCH_ASSETS', 'runtime', 'shaderDisabled',
    'displaySettings', `return (${mainSource.slice(classStart, classEnd)});`)(
    { require: async () => {} }, null, [], fakeRuntime, false, () => ({ reducedMotion: false }),
  );
  Object.assign(globalThis, { devicePixelRatio: 1, innerWidth: 800, innerHeight: 600 });
  const game = Object.create(RuntimeGame.prototype);
  Object.assign(game, {
    rt: null, renderer: null, post: null, camera: null, clock: null, player: null, _disposed: false,
    // Constructor state that resize() reads while the runtime is built.
    resolution: new AdaptiveResolution(),
    input: { canvas: {} },
    session: { baseFov: 75, gameplayInputEnabled: false },
  });
  await assert.rejects(game.ensureRuntime(), /WebGL context/);
  assert.equal(game.rt, null, 'a failed runtime build is not published');
  assert.equal(game.renderer, null);
  assert.equal(game.player, null);
  const rt = await game.ensureRuntime();
  assert.equal(rt, fakeRuntime, 'the retry builds the runtime from scratch');
  assert.equal(rendererAttempts, 2, 'the retry constructs a fresh renderer');
  assert(game.renderer && game.post && game.camera && game.clock && game.player, 'the retry builds every runtime part');
  assert.deepEqual(disposed, []);
}

console.log('boot block replay test passed');
