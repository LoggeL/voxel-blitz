import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { ImpactFX } from '../public/js/weapons/impacts.js';
import { CHIP_HALF } from '../public/js/fx/voxel-break.js';
import { BreakEdges } from '../public/js/engine/break-edges.js';
import { AIR, BRICK, STONE, GLASS, PLANK, METAL } from '../shared/world/blocks.js';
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
  for (let i = 0; i < 500; i++) fx.breaks.cellChanged(i, 2, 1, BRICK, before, BRICK, after);
  assert.ok(fx.breaks.changes.size <= 96);
  fx.update(1);
  assert.equal(fx.breaks.changes.size, 0);
  fx.dispose();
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

for (const [tier, chipCap, spriteCap] of [['low', 54, 6], ['medium', 108, 10], ['high', 160, 16], ['ultra', 160, 16]]) {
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
  for (let n = 0; n < 3000; n++) cuts.change(n % 96, 1, Math.floor(n / 96), BRICK, null, AIR, null);
  assert.ok(cuts.cells.size <= 2048);
  assert.equal([...cuts.chunks.values()].reduce((sum, set) => sum + set.size, 0), cuts.cells.size);
  cuts.clear();
  assert.equal(cuts.chunks.size, 0);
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
