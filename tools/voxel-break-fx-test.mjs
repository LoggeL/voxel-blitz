import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { ImpactFX, BLOCK_TINTS, blockSoundFor } from '../public/js/weapons/impacts.js';
import { CHIP_HALF } from '../public/js/fx/voxel-break.js';
import { BreakEdges } from '../public/js/engine/break-edges.js';
import { AIR, BRICK, STONE, GLASS, PLANK, METAL, DUST_ROCK, MEADOW, PINE_LEAVES, WHITE_PLASTER, SOOT_BRICK } from '../shared/world/blocks.js';
import { createShape, fullShapeCells, carveShape } from '../shared/world/voxel-shapes.js';

function setup(get = (_x, y) => y < 1 ? STONE : AIR, tier = 'high') {
  const calls = [];
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(1, 3, 5);
  const fx = new ImpactFX(new THREE.Scene(), camera, get);
  fx.setBreakField({ emit: (kind, pos, options) => calls.push({ kind, pos, ...options }) }, tier);
  return { fx, calls };
}

function advance(fx, frames) {
  for (let i = 0; i < frames; i++) fx.update(1 / 60);
}

function sample(type) {
  const { fx, calls } = setup();
  fx.explodeBlock(1, 2, 1, type);
  const chips = fx.parts.filter(p => p.active);
  assert.ok(chips.length >= 8 && chips.every(p => p.x > 1 && p.x < 2 && p.y > 2 && p.y < 3 && p.z > 1 && p.z < 2));
  assert.ok(chips.some(p => p.fragment.large) && chips.some(p => !p.fragment.large));
  const signature = chips.map(p => [p.x, p.y, p.z, p.vx, p.vy, p.vz, p.life, p.size, p.grain]);
  const { mat } = chips[0].fragment;
  advance(fx, 120);
  assert.ok(chips.some(p => p.active && p.resting), 'substantial pieces survive to rest on a floor');
  const landed = [];
  fx.addContactShadows({ add: (...args) => landed.push(args) });
  assert.ok(landed.length && landed.every(([x, y, z, r]) => Number.isFinite(x + y + z) && y >= 1 && r > 0));
  fx.update(10);
  assert.equal(fx.partMesh.count, 0);
  fx.dispose();
  assert.equal(fx.scene.children.length, 0);
  return { mat, signature, kind: calls[0].kind };
}

const stone = sample(BRICK), wood = sample(PLANK), glass = sample(GLASS), steel = sample(METAL);
assert.deepEqual(sample(BRICK).signature, stone.signature, 'the same cell emits the same pieces on replay');
assert.ok(wood.mat.stretch[0] > stone.mat.stretch[0] && wood.mat.stretch[2] < stone.mat.stretch[2]);
assert.ok(glass.mat.stretch[1] < steel.mat.stretch[1] && steel.mat.stretch[1] < stone.mat.stretch[1]);
assert.deepEqual([stone.kind, wood.kind, glass.kind, steel.kind], ['smoke', 'smoke', 'spark', 'spark']);

{
  // Deformed cells may contain an older opening and several materials.
  const cells = fullShapeCells(BRICK);
  cells[0] = 0;
  cells[2 + 4 * (1 + 4 * 3)] = GLASS;
  const before = createShape(4, cells);
  const after = carveShape(before, (_x, _y, _z, id) => id === GLASS).shape;
  const get = (x, y, z) => x === 1 && y === 2 && z === 1 ? BRICK : AIR;
  get.shapeAt = (x, y, z) => get(x, y, z) ? after : null;
  const { fx } = setup(get);
  const event = { x: 1, y: 2, z: 1, v: BRICK, from: GLASS, progress: 1 };
  fx.breaks.cellChanged(1, 2, 1, BRICK, before, BRICK, after);
  fx.chipBlock(event);
  const count = fx.particlesSpawned;
  assert.ok(count && fx.parts.slice(0, count).every(p => p.x === 1.625 && p.y === 2.375 && p.z === 1.875
    && p.fragment.mat === glass.mat), 'only matter lost since the previous shape emits chips');
  fx.chipBlock(event);
  assert.equal(fx.particlesSpawned, count, 'a repeated event cannot dislodge an old opening');
  fx.breaks.cellChanged(1, 2, 1, BRICK, before, BRICK, after);
  fx.mine({ ...event, nx: 0, ny: 0, nz: 1 });
  fx.chipBlock(event);
  assert.equal(fx.particlesSpawned, count * 2, 'mining and health feedback share one pane burst');
  for (let i = 0; i < 600; i++) fx.breaks.cellChanged(i % 25, 2 + Math.floor(i / 25), 1, BRICK, before, BRICK, after);
  assert.ok(fx.breaks.changes.size <= 512 && fx.breaks.changes.size > 96, 'local change buffer scales up to 512 for large local craters');
  fx.update(1);
  assert.equal(fx.breaks.changes.size, 0);
  fx.dispose();
}

{
  // Conquest: 200+ distant cellChanged deltas must NOT evict local carved/broken cells before delayed events drain.
  const authoredCells = fullShapeCells(WHITE_PLASTER);
  for (let i = 0; i < 16; i++) authoredCells[i] = 0; // 48/64 authored shaped wall
  const authored = createShape(4, authoredCells);
  const carved = carveShape(authored, (x, y, z) => x === 2 && y >= 1 && y <= 2 && z >= 1 && z <= 2).shape;
  assert.ok(carved.count < authored.count);
  let destroyed = false;
  const get = (x, y, z) => {
    if (y < 1) return STONE;
    if (x === 12 && y === 5 && z === 12) return WHITE_PLASTER;
    if (x === 13 && y === 5 && z === 12) return destroyed ? AIR : WHITE_PLASTER;
    return AIR;
  };
  get.shapeAt = (x, y, z) => {
    if (x === 12 && y === 5 && z === 12) return carved;
    if (x === 13 && y === 5 && z === 12) return destroyed ? null : authored;
    return null;
  };
  const { fx, calls } = setup(get, 'high');
  fx.camera.position.set(10, 5, 10);
  // Local authored wall chipped + adjacent authored wall destroyed.
  fx.breaks.cellChanged(12, 5, 12, WHITE_PLASTER, authored, WHITE_PLASTER, carved);
  destroyed = true;
  fx.breaks.cellChanged(13, 5, 12, WHITE_PLASTER, authored, AIR, null);
  assert.equal(fx.breaks.changes.size, 2);
  // Flood 300 distant Conquest deltas across the 1024x1024 map.
  for (let i = 0; i < 300; i++) {
    fx.breaks.cellChanged(500 + i, 10, 600, WHITE_PLASTER, authored, WHITE_PLASTER, carved);
  }
  assert.equal(fx.breaks.changes.size, 2, 'distant cellChanged deltas are ignored outside local range');
  // Delayed blockDamage & block events arrive 150 ms later.
  fx.update(0.15);
  fx.chipBlock({ x: 12, y: 5, z: 12, v: WHITE_PLASTER, from: WHITE_PLASTER, progress: 0.4 });
  const afterChip = fx.particlesSpawned;
  const plumesAfterChip = calls.length;
  assert.ok(afterChip > 0, 'delayed chip() still spawns debris chips after distant delta flood');
  assert.ok(plumesAfterChip > 0 && calls[0].kind === 'smoke', 'delayed chip() still spawns dust plume');
  fx.explodeBlock(13, 5, 12, WHITE_PLASTER);
  assert.ok(fx.particlesSpawned > afterChip, 'delayed burst() still spawns chips from remaining authored sub-voxels');
  assert.ok(calls.length > plumesAfterChip, 'delayed burst() still spawns dust plume');
  // Distant wallDust and blastDebris do not thrash the local particle pool.
  const beforeFar = fx.particlesSpawned;
  fx.wallDust(WHITE_PLASTER, { x: 600, y: 5, z: 600, nx: 0, ny: 0, nz: 1 }, [600, 5, 600]);
  fx.blastDebris(600, 5, 600);
  assert.equal(fx.particlesSpawned, beforeFar, 'distant wallDust and blastDebris are culled');
  fx.dispose();
}

{
  // Conquest block tints (96..110) never fall back to grey 0x999999 and respect map surface.sides.
  for (let id = MEADOW; id <= SOOT_BRICK; id++) {
    assert.ok(BLOCK_TINTS[id] && BLOCK_TINTS[id] !== 0x999999, `BLOCK_TINTS[${id}] is defined`);
  }
  assert.equal(blockSoundFor(PINE_LEAVES), 'wood', 'Conquest pine foliage snaps like wood');
  for (const mapId of ['frontier', 'redrock', 'fjord']) {
    const fx = new ImpactFX(new THREE.Scene(), new THREE.PerspectiveCamera(), () => AIR, mapId);
    for (let id = MEADOW; id <= SOOT_BRICK; id++) {
      assert.notEqual(fx.tintAt(id, 0, 512, 30, 512), 0x999999, `${mapId} tintAt(${id}) avoids fallback`);
    }
    if (mapId === 'redrock') {
      assert.notEqual(fx.tintAt(DUST_ROCK, 0, 512, 30, 512), fx.tintAt(DUST_ROCK, 2, 512, 30, 512),
        'redrock cliff side tint follows surface.sides');
    }
    fx.dispose();
  }
}

{
  const cells = new Uint8Array(8 ** 3);
  for (let i = 0; i < cells.length; i += 8) cells[i] = STONE;
  const wall = createShape(8, cells);
  const get = (x, y, z) => x === 1 && y === 2 && z === 0 ? STONE : AIR;
  get.shapeAt = (x, y, z) => get(x, y, z) ? wall : null;
  const { fx } = setup(get);
  fx.spawnParticles(.75, 2.45, .5, 1, 0xffffff, { speed: 0, gravity: 0, size: 1, life: 3,
    velocity: [12, 0, 0], debris: true, fragment: fx.breaks.fragment(STONE) });
  fx.update(.1);
  assert.ok(fx.parts[0].x < 1 && fx.parts[0].vx < 0 && fx.parts[0].y === 2.45, 'a long frame cannot skip the thin wall or lift a chip onto it');
  fx.dispose();

  const { fx: remains } = setup();
  remains.breaks.cellChanged(1, 2, 0, STONE, wall, AIR, null);
  remains.explodeBlock(1, 2, 0, STONE);
  assert.ok(remains.particlesSpawned > 0 && remains.particlesSpawned < stone.signature.length);
  assert.ok(remains.parts.filter(p => p.active).every(p => p.x === 1.0625), 'the last fragments come from the remaining strip');
  remains.dispose();
}

{
  const get = (x, y, z) => x === 1 && y === 2 && z === 1 ? BRICK : AIR;
  const { fx } = setup(get);
  fx.chipBlock({ x: 1, y: 2, z: 1, v: BRICK, progress: .4 });
  advance(fx, 4);
  assert.ok(fx.partMesh.count > 0, 'cosmetic cavities do not kill their own chips on the first frame');
  assert.equal(get(1, 2, 1), BRICK);
  assert.equal(get.shapeAt, undefined, 'the collider is untouched');
  fx.dispose();
}

{
  // A slab catches a descending piece. Taking away its support releases it.
  let supported = true;
  const slab = createShape(2, [STONE, STONE, AIR, AIR, STONE, STONE, AIR, AIR]);
  const get = (_x, y) => y < 1 || (y === 1 && supported) ? STONE : AIR;
  get.shapeAt = (_x, y) => y === 1 && supported ? slab : null;
  const { fx } = setup(get);
  const opt = { speed: 0, size: 2, gravity: 16, life: 9, debris: true, random: () => .5 };
  fx.spawnParticles(.5, 2, .5, 1, 0xffffff, { ...opt, fragment: fx.breaks.fragment(STONE, true) });
  const piece = fx.parts[0];
  const base = () => piece.y - piece.sy * CHIP_HALF * piece.size;
  advance(fx, 75);
  assert.ok(piece.resting && Math.abs(base() - 1.5) < 1e-6);
  supported = false;
  advance(fx, 75);
  assert.ok(piece.resting && Math.abs(base() - 1) < 1e-6);
  fx.update(10);
  fx.spawnParticles(0, 3, 0, 1, 0xffffff, { ...opt, stretch: [3, 2, .5], velocity: [1, 2, 3] });
  const next = fx.parts[0];
  assert.ok(!next.resting && !next.landed && !next.fragment, 'reused slots forget contacts and materials');
  assert.deepEqual([next.vx, next.vy, next.vz], [1, 2, 3]);
  assert.equal(next.sx / next.sz, 6);
  fx.dispose();
}

for (const [tier, chipCap, spriteCap] of [['low', 54, 8], ['medium', 120, 14], ['high', 192, 22], ['ultra', 240, 28]]) {
  const { fx, calls } = setup(undefined, tier);
  fx.explodeBlock(800, 1, 900, STONE);
  assert.equal(fx.particlesSpawned, 0);
  for (let n = 0; n < 800; n++) fx.explodeBlock(n % 12, 1 + n % 6, 2, STONE);
  assert.equal(fx.particlesSpawned, chipCap);
  assert.ok(calls.reduce((sum, e) => sum + e.count, 0) <= spriteCap);
  advance(fx, 61);
  fx.explodeBlock(2, 2, 2, METAL);
  assert.ok(fx.particlesSpawned > chipCap, 'the burst budget replenishes');
  fx.dispose();
}

{
  const cuts = new BreakEdges({ sx: 96, sy: 16, sz: 96 });
  cuts.change(16, 5, 2, BRICK, null, AIR, null);
  const at = (x, y, z) => x + (z + y * 16) * 16;
  const left = cuts.begin(0, 0, () => AIR);
  assert.equal(left[at(15, 5, 2)], 1, 'a real breach marks the opposing edge across a chunk seam');
  assert.equal(left.reduce((n, m) => n + !!m, 0), 1);
  const right = cuts.begin(1, 0, () => AIR);
  assert.equal(right[at(1, 5, 2)], 2);
  assert.equal(right.reduce((n, m) => n + !!m, 0), 5);
  assert.ok(cuts.begin(1, 0, () => BRICK).every(m => m === 0), 'an earlier replay cannot reveal a future break');
  cuts.change(16, 5, 2, AIR, null, BRICK, null);
  assert.equal(cuts.begin(0, 0, () => AIR), null, 'repair clears the adjacent chunk too');
  for (let n = 0; n < 5000; n++) cuts.change(n % 96, 1, Math.floor(n / 96), BRICK, null, AIR, null);
  assert.ok(cuts.cells.size <= 4096);
  assert.equal([...cuts.chunks.values()].reduce((sum, set) => sum + set.size, 0), cuts.cells.size);
  cuts.clear();
  assert.equal(cuts.chunks.size, 0);

  // Authored shaped cells: chipping and destruction record fracture edges; restoring clears them.
  const wallCells = fullShapeCells(WHITE_PLASTER);
  for (let i = 0; i < 16; i++) wallCells[i] = 0; // 48/64 authored shaped wall
  const authored = createShape(4, wallCells);
  const chipped = carveShape(authored, (x, y, z) => x === 3 && y >= 1 && y <= 2 && z >= 1 && z <= 2).shape;
  const deeper = carveShape(chipped, (x, y, z) => x === 2 && y === 1 && z === 1).shape;
  assert.ok(deeper.count < chipped.count && chipped.count < authored.count);

  // 1) Authored shaped cell chipped -> interior fracture bit 64; earlier replay stays clean; restore clears.
  cuts.change(5, 3, 5, WHITE_PLASTER, authored, WHITE_PLASTER, chipped);
  const chippedMask = cuts.begin(0, 0, () => WHITE_PLASTER, () => chipped);
  assert.equal(chippedMask[at(5, 3, 5)], 64, 'chipped authored shaped cell gets interior fracture mask');
  const replayAuthoredMask = cuts.begin(0, 0, () => WHITE_PLASTER, () => authored);
  assert.equal(replayAuthoredMask[at(5, 3, 5)], 0, 'replay before authored chip stays clean');
  cuts.change(5, 3, 5, WHITE_PLASTER, chipped, WHITE_PLASTER, deeper);
  assert.equal(cuts.begin(0, 0, () => WHITE_PLASTER, () => deeper)[at(5, 3, 5)], 64, 'further chipping preserves fracture');
  cuts.change(5, 3, 5, WHITE_PLASTER, deeper, WHITE_PLASTER, authored);
  assert.equal(cuts.begin(0, 0, () => WHITE_PLASTER, () => authored), null, 'restoring authored shape clears fracture');

  // 2) Authored shaped cell destroyed to air -> marks neighboring faces; restoring full block clears.
  cuts.change(16, 5, 2, WHITE_PLASTER, authored, AIR, null);
  assert.equal(cuts.begin(0, 0, () => AIR)[at(15, 5, 2)], 1, 'destroyed authored shaped cell marks neighbor across seam');
  assert.equal(cuts.begin(1, 0, () => WHITE_PLASTER, () => authored)[at(0, 5, 2)], 0, 'replay before authored break stays clean');
  cuts.change(16, 5, 2, AIR, null, WHITE_PLASTER, null);
  assert.equal(cuts.begin(0, 0, () => AIR), null, 'rebuilding clears destroyed authored cell');

  // 3) Same-count authored swap is not treated as damage.
  const altCells = fullShapeCells(WHITE_PLASTER);
  for (let i = 48; i < 64; i++) altCells[i] = 0; // also 48/64
  const sameCount = createShape(4, altCells);
  cuts.change(6, 3, 5, WHITE_PLASTER, authored, WHITE_PLASTER, sameCount);
  assert.equal(cuts.begin(0, 0, () => WHITE_PLASTER, () => sameCount), null, 'equal-count authored swap stays clean');
}

{
  // Conquest 1024x1024 view-aware eviction: distant battles never evict nearby BreakEdges.
  const large = new BreakEdges({ sx: 1024, sy: 96, sz: 1024 });
  large.setView(2, 2);
  // Local breaks in chunk (2, 2).
  large.change(35, 10, 35, WHITE_PLASTER, null, AIR, null);
  large.change(36, 10, 35, WHITE_PLASTER, null, AIR, null);
  // Flood 5000 distant breaks at chunks (50, 50)..(53, 53) (> 12 chunks away).
  for (let n = 0; n < 5000; n++) {
    const x = 800 + (n % 64);
    const z = 800 + Math.floor(n / 64) % 64;
    const y = 5 + Math.floor(n / 4096);
    large.change(x, y, z, BRICK, null, AIR, null);
  }
  // Flood 5000 mid-range breaks at chunks (8, 8)..(10, 10) (within 12 chunks, still farther than (2, 2)).
  for (let n = 0; n < 5000; n++) {
    const x = 128 + (n % 48);
    const z = 128 + Math.floor(n / 48) % 48;
    const y = 5 + Math.floor(n / 2304);
    large.change(x, y, z, BRICK, null, AIR, null);
  }
  assert.ok(large.cells.size <= 4096);
  assert.equal([...large.chunks.values()].reduce((sum, set) => sum + set.size, 0), large.cells.size);
  const at = (x, y, z) => x + (z + y * 16) * 16;
  const nearMask = large.begin(2, 2, () => AIR);
  assert.ok(nearMask && nearMask[at(2, 10, 3)] === 1, 'local BreakEdges survive 10,000 distant and mid-range breaks');

  // Moving view across the map lets breaks at the new location evict stale far entries.
  large.setView(50, 50);
  large.change(805, 12, 805, WHITE_PLASTER, null, AIR, null);
  const newViewMask = large.begin(50, 50, () => AIR);
  assert.ok(newViewMask && newViewMask[at(4, 12, 5)] === 1, 'breaks at updated view chunk evict farthest old entries');
  large.clear();
}

console.log('ok - voxel breakup materials, deterministic replay, ground and slab support, bounded effects and exposed edges');

if (process.argv.includes('--browser')) {
  const { launchCdpSession } = await import('./lib/cdp-session.mjs');
  const { startServer, stopServer, waitForHttp } = await import('./lib/server-process.mjs');
  const server = startServer({ entry: 'tools/capture-server.mjs' });
  let browser;
  try {
    const port = await server.port;
    await waitForHttp(port);
    browser = await launchCdpSession('http://127.0.0.1:' + port + '/js/vendor/three.module.js');
    await browser.page.waitFor("location.protocol === 'http:' && document.readyState === 'complete'");
    const result = await browser.page.evaluate(`(async () => {
      const THREE = await import('/js/vendor/three.module.js');
      const { ChunkStore } = await import('/js/engine/chunks.js');
      const { buildAtlas } = await import('/js/engine/atlas.js');
      const { ImpactFX } = await import('/js/weapons/impacts.js');
      const { BRICK } = await import('/shared/world/blocks.js');
      const renderer = new THREE.WebGLRenderer();
      renderer.debug.onShaderError = (gl, program, v, f) => {
        throw new Error(gl.getShaderInfoLog(v) + gl.getShaderInfoLog(f) + gl.getProgramInfoLog(program));
      };
      renderer.setSize(384, 384);
      renderer.setClearColor(0x64b5ec);
      const gl = renderer.getContext();
      const scene = new THREE.Scene();
      scene.add(new THREE.AmbientLight(0xffffff, 1.8), new THREE.DirectionalLight(0xffffff, 1));
      const camera = new THREE.OrthographicCamera(-1.5, 1.5, 1.5, -1.5, .01, 20);
      camera.position.set(8.5, 5.5, 13);
      const get = (x, y, z) => z === 7 && x >= 7 && x <= 9 && y >= 4 && y <= 6 && (x !== 8 || y !== 5) ? BRICK : 0;
      const atlas = buildAtlas();
      const chunks = new ChunkStore(scene, atlas, get);
      const draw = () => {
        chunks.rebuildChunk(0, 0);
        renderer.render(scene, camera);
        const pixels = new Uint8Array(384 * 384 * 4);
        gl.readPixels(0, 0, 384, 384, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return { pixels, triangles: renderer.info.render.triangles, calls: renderer.info.render.calls };
      };
      const a = draw();
      chunks.recordBreak(8, 5, 7, BRICK, null, 0, null);
      const b = draw();
      let changed = 0, inside = 0, distant = 0;
      for (let i = 0; i < a.pixels.length; i += 4) {
        if (a.pixels[i] === b.pixels[i] && a.pixels[i+1] === b.pixels[i+1] && a.pixels[i+2] === b.pixels[i+2]) continue;
        const x = (i >> 2) % 384, y = Math.floor((i >> 2) / 384);
        if (x >= 128 && x < 256 && y >= 128 && y < 256) inside++;
        if (x < 84 || y < 84 || x >= 300 || y >= 300) distant++;
        changed++;
      }
      const fx = new ImpactFX(scene, camera, get);
      fx.explodeBlock(8, 5, 7, BRICK);
      fx.update(1/60);
      renderer.render(scene, camera);
      const error = gl.getError();
      fx.dispose(); chunks.dispose(); atlas.dispose(); renderer.dispose();
      return { changed, inside, distant, error, calls: [a.calls, b.calls], triangles: [a.triangles, b.triangles] };
    })()`);
    assert.equal(result.error, 0);
    assert.equal(result.calls[0], result.calls[1]);
    assert.equal(result.triangles[0], result.triangles[1]);
    assert.equal(result.inside, 0, 'the entire opening remains unobstructed');
    assert.equal(result.distant, 0, 'wear is confined to the actual lip');
    assert.ok(result.changed > 100, 'the broken rim is visible');
    assert.deepEqual(browser.page.errors, []);
    console.log('Voxel break WebGL', JSON.stringify(result));
  } finally {
    await browser?.close();
    await stopServer(server);
  }
}
