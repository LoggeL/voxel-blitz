// Smooth ground field (shared/world/ground-field.js, docs/smooth-ground.md):
// band invariant and pinned hash on both battlefields, point symmetry, deltas
// and restore, the client's derivation from a map frame, ray and box queries.
import assert from 'node:assert/strict';
import { createMapState, deserializeWorld, getBlock, groundField, MAP_IDS } from '../shared/worlddata.js';
import { AIR, STONE, LEAVES, isSolidBlock } from '../shared/world/blocks.js';
import { solidFrom } from '../shared/world/voxel-shapes.js';
import { raycastVoxels } from '../shared/raycast.js';
import { frontierTerrain, FRONTIER_CELL_KIND as KIND } from '../shared/world/frontier-terrain.js';
import { redrockTerrain } from '../shared/world/redrock-terrain.js';
import { fjordTerrain } from '../shared/world/fjord-terrain.js';
import {
  GroundField, deriveGroundField, groundFieldHash, groundRegions, solidPoint,
} from '../shared/world/ground-field.js';

// Changes with the map geometry or the derivation: re-pin together with atlastest.
// Updated after pinning relief in ground-field.js (wet: 0 gradual shorelines, tighter
// plant canopy reach=1, and self-demoting sloped bushes/trunks/standalone low fences)
// plus Track A ground-level shaped cells (Frontier: 165, Redrock: 12).
const PINNED = { frontier: '0a2eeb0b', redrock: '4646dde5', fjord: '51e476c8' };
const TERRAIN = { frontier: frontierTerrain, redrock: redrockTerrain, fjord: fjordTerrain };

let seed = 12345;
const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 0x100000000; };

// Only the Conquest battlefields are smooth.
assert.deepEqual(MAP_IDS.filter(id => groundRegions(id).length).sort(), ['fjord', 'frontier', 'longwatch', 'redrock']);
assert.equal(createMapState('foundry').groundField(), null);

function checkBands(id, world, template) {
  const { sx, sz, width, H, top, smooth } = template;
  const { heights, kind, water } = TERRAIN[id]();
  let columns = 0;
  for (let z = 0, i = 0; z < sz; z++) {
    for (let x = 0; x < sx; x++, i++) {
      if (!smooth[i]) continue;
      columns++;
      const h = top[i], k = z * width + x;
      for (const c of [k, k + 1, k + width, k + width + 1]) {
        if (H[c] < (h + 1) * 256 || H[c] > (h + 2) * 256) assert.fail(`${id}: corner of ${x},${z} leaves its band`);
      }
      if (water[i] || kind[i] === KIND.CLIFF || kind[i] === KIND.BRIDGE) assert.fail(`${id}: ${x},${z} must stay voxel`);
      if (!isSolidBlock(world.getBlock(x, h, z))) assert.fail(`${id}: ${x},${z} has no top voxel`);
      // Nothing that rests on a smooth column is buried: the surface under it stays on the block top.
      if (isSolidBlock(world.getBlock(x, h + 1, z)) && [k, k + 1, k + width, k + width + 1].some(c => H[c] !== (h + 1) * 256)) {
        assert.fail(`${id}: the ground buries what rests on ${x},${z}`);
      }
    }
  }
  assert.equal(columns, template.stats.smooth);
  // A 1 m gap (crawl space, bush underside) keeps its height: no ramp or raised corner reaches into it.
  const field = world.groundField(), solid = (x, y, z) => isSolidBlock(world.getBlock(x, y, z));
  let gaps = 0;
  for (let z = 0; z < sz; z++) {
    for (let x = 0; x < sx; x++) {
      const h = field.topY(x, z);
      if (h < 0 || solid(x, h + 1, z) || !solid(x, h + 2, z)) continue;
      gaps++;
      const raised = field.footprintY(x + 1e-3, z + 1e-3, x + 0.999, z + 0.999) - (h + 1);
      if (raised > 1e-9) assert.fail(`${id}: the ground rises ${raised} into the 1 m gap at ${x},${z}`);
    }
  }
  assert.ok(gaps > 100);
  // Pins: a corner shared with water stands on the block top, so banks stay as they were.
  let banks = 0;
  for (let z = 1; z < sz - 1; z++) {
    for (let x = 1; x < sx - 1; x++) {
      if (!water[z * sx + x]) continue;
      for (const [cx, cz] of [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]]) {
        let max = -1;
        for (const j of [(cz - 1) * sx + cx - 1, (cz - 1) * sx + cx, cz * sx + cx - 1, cz * sx + cx]) if (smooth[j]) max = Math.max(max, top[j]);
        if (max < 0) continue;
        banks++;
        if (H[cz * width + cx] !== (max + 1) * 256) assert.fail(`${id}: bank corner ${cx},${cz} is raised`);
      }
    }
  }
  assert.ok(banks > 100);
}

/** A column with a wedge of some height over its middle. */
function wedgeColumn(field) {
  for (let z = 100; z < field.sz; z++) {
    for (let x = 100; x < field.sx; x++) {
      const h = field.topY(x, z);
      if (h >= 0 && field.surfaceY(x + 0.5, z + 0.5) > h + 1.3) return { x, y: h, z };
    }
  }
  assert.fail('no raised column found');
}

function checkDeltas(world) {
  const field = world.groundField();
  const { x, y, z } = wedgeColumn(field);
  const before = field.surfaceY(x + 0.5, z + 0.5);
  assert.ok(field.inGround(x + 0.5, y + 1.1, z + 0.5));
  assert.equal(field.groundY(x + 0.5, z + 0.5, y + 1), before);
  assert.equal(field.groundY(x + 0.5, z + 0.5, y - 4), y - 4, 'a tunnel floor stays');
  assert.equal(field.groundY(x + 0.5, z + 0.5, null), null);
  // A block on top changes nothing (the surface is additive) ...
  world.setBlock(x, y + 1, z, STONE);
  assert.equal(field.surfaceY(x + 0.5, z + 0.5), before);
  world.restoreCell(x, y + 1, z);
  // ... a missing top voxel turns the column back into voxels until it is restored.
  world.setBlock(x, y, z, AIR);
  assert.equal(field.surfaceY(x + 0.5, z + 0.5), null);
  assert.equal(field.inGround(x + 0.5, y + 1.1, z + 0.5), false);
  assert.equal(field.groundY(x + 0.5, z + 0.5, y + 1), y + 1);
  world.restoreCell(x, y, z);
  assert.equal(field.surfaceY(x + 0.5, z + 0.5), before);
  return { x, y, z };
}

function checkClient(id, world, cell) {
  const follows = (label) => {
    const field = groundField();
    assert.equal(groundFieldHash(field.template), PINNED[id], `${id}: ${label} derives the server's field`);
    assert.equal(getBlock.groundField(), field);
    assert.equal(solidFrom(getBlock).groundField(), field, 'carried by solidity getters');
    return field;
  };
  const { x, y, z } = cell;
  deserializeWorld(world.mapFrame(), { mapId: id });
  assert.ok(follows('a clean frame').isSmooth(x, z));
  // A frame with a patch: the field is still the template's, the view reads the patched voxels.
  world.setBlock(x, y, z, AIR);
  deserializeWorld(world.mapFrame(), { mapId: id });
  assert.equal(follows('a patched frame').surfaceY(x + 0.5, z + 0.5), null);
  world.restoreCell(x, y, z);
}

function checkRays(id, world, rays = 300) {
  const field = world.groundField();
  const solidAt = solidFrom(world.getBlock);
  let ground = 0, voxel = 0, missed = 0;
  for (let n = 0; n < rays; n++) {
    let ox, oz, s = null;
    do { ox = 40 + random() * (field.sx - 80); oz = 40 + random() * (field.sz - 80); s = field.surfaceY(ox, oz); }
    while (s === null);
    const oy = s + 0.05 + random() * (n % 2 ? 4 : 0.7);
    if (solidPoint(solidAt, ox, oy, oz)) continue;
    const angle = random() * Math.PI * 2, dy = n % 7 === 0 ? -1.5 : -0.6 + random() * 0.8;
    const length = Math.hypot(1, dy), d = [Math.cos(angle) / length, dy / length, Math.sin(angle) / length];
    const a = raycastVoxels(solidAt, ox, oy, oz, ...d, 12);
    const b = field.raycast(ox, oy, oz, ...d, 12);
    const hit = a && (!b || a.t <= b.t) ? a : b;
    const end = hit ? hit.t : 12;
    const at = (t) => [ox + d[0] * t, oy + d[1] * t, oz + d[2] * t];
    // Nothing solid before the hit ...
    for (let t = 0; t < end - 0.003; t += 0.005) {
      if (solidPoint(solidAt, ...at(t))) assert.fail(`${id}: ray ${n} passes solid at ${t.toFixed(3)} (hit ${end})`);
    }
    // ... and something solid right there.
    if (!hit) { missed++; continue; }
    if (hit.ground) {
      ground++;
      const [px, py, pz] = at(hit.t);
      const surface = field._y(hit.x, hit.z, px - hit.x, pz - hit.z);
      assert.ok(py <= surface + 1e-6 && py >= hit.y + 1 - 1e-5, `${id}: ray ${n} ground hit off the surface`);
      assert.ok(Math.abs(Math.hypot(hit.nx, hit.ny, hit.nz) - 1) < 1e-9);
    } else {
      voxel++;
      assert.ok(solidPoint(solidAt, ...at(hit.t + 1e-5)), `${id}: ray ${n} voxel hit is empty`);
    }
  }
  assert.ok(ground > rays / 5 && voxel + missed > 0, `${id}: rays ${ground}/${voxel}/${missed}`);
}

function checkBoxes(id, world) {
  const field = world.groundField();
  let hits = 0;
  for (let n = 0; n < 400; n++) {
    let x, z, s = null;
    do { x = 40 + random() * (field.sx - 80); z = 40 + random() * (field.sz - 80); s = field.surfaceY(x, z); }
    while (s === null);
    const w = 0.1 + random() * 1.5, y = s - 0.4 + random() * 0.8;
    let sampled = -Infinity, inside = false;
    for (let i = 0; i <= 40; i++) {
      for (let j = 0; j <= 40; j++) {
        // Just inside the box: its far faces belong to the next column.
        const px = x + 1e-7 + (w - 2e-7) * i / 40, pz = z + 1e-7 + (w - 2e-7) * j / 40;
        const sy = field.surfaceY(px, pz), h = field.topY(Math.floor(px), Math.floor(pz));
        if (sy === null || h + 1 >= y + 1.8) continue;
        sampled = Math.max(sampled, sy);
        if (sy > y) inside = true;
      }
    }
    const top = field.footprintY(x, z, x + w, z + w, y + 1.8);
    assert.ok(sampled <= top + 1e-9 && top - sampled < 0.08, `${id}: footprint ${top} vs sampled ${sampled}`);
    if (inside) assert.ok(field.boxHits(x, y, z, x + w, y + 1.8, z + w), `${id}: box misses the ground`);
    if (field.boxHits(x, y, z, x + w, y + 1.8, z + w)) hits++;
  }
  assert.ok(hits > 50 && hits < 380, `${id}: ${hits} boxes hit`);
}

for (const id of ['frontier', 'redrock', 'fjord']) {
  const world = createMapState(id);
  const started = performance.now();
  const field = world.groundField();
  const first = performance.now() - started;
  assert.ok(field instanceof GroundField);
  assert.equal(createMapState(id).groundField().template, field.template, 'rooms share the template field');
  const { stats } = field.template;
  assert.equal(groundFieldHash(field.template), PINNED[id], `${id}: field hash ${groundFieldHash(field.template)}`);
  checkBands(id, world, field.template);
  const cell = checkDeltas(world);
  checkRays(id, world);
  checkBoxes(id, world);
  checkClient(id, world, cell);
  console.log(`ground field ${id}: derived in ${stats.ms} ms (first use ${first.toFixed(0)} ms), `
    + `${stats.smooth} smooth columns, ${stats.free}/${stats.corners} free corners`);
}

// Point symmetry: a mirrored map gives a mirrored field (two-buffer sweeps, synchronous step rule).
{
  const sx = 40, sy = 16, sz = 40, N = sx * sz;
  const heights = new Uint8Array(N), ground = new Uint8Array(N), kind = new Uint8Array(N), water = new Uint8Array(N);
  const blocks = new Uint8Array(N * sy);
  for (let i = 0; i < N / 2; i++) {
    const x = i % sx, z = (i / sx) | 0, j = N - 1 - i, roll = random();
    const h = 4 + Math.round(Math.sin(x / 5) + Math.cos(z / 4)) + (roll < 0.02 ? 2 : 0);
    for (const c of [i, j]) {
      heights[c] = ground[c] = h;
      for (let y = 0; y <= h; y++) blocks[y * N + c] = STONE;
      if (roll > 0.97) blocks[(h + 1) * N + c] = STONE;
      else if (roll > 0.94) blocks[(h + 2) * N + c] = LEAVES;
      else if (roll > 0.93) water[c] = 1;
      else if (roll > 0.92) blocks[h * N + c] = AIR;
    }
  }
  const options = { terrain: { heights, ground, kind, water }, regions: [{ minX: 0, minZ: 0, maxX: sx, maxZ: sz }] };
  const field = deriveGroundField('synthetic', blocks, { sx, sy, sz }, options);
  const { H, smooth, width, stats } = field;
  for (let i = 0; i < N; i++) assert.equal(smooth[i], smooth[N - 1 - i], 'mirrored flags');
  for (let k = 0; k < H.length; k++) assert.equal(H[k], H[H.length - 1 - k], `mirrored corner ${k % width},${(k / width) | 0}`);
  assert.ok(stats.smooth > N / 2 && stats.step > 0 && stats.free > 100 && stats.wet > 0 && stats.carved > 0);
  const view = new GroundField(field, (x, y, z) => blocks[y * N + z * sx + x]);
  for (let n = 0; n < 500; n++) {
    const x = random() * sx, z = random() * sz, a = view.surfaceY(x, z), b = view.surfaceY(sx - x, sz - z);
    assert.ok((a === null) === (b === null) && Math.abs((a ?? 0) - (b ?? 0)) < 1e-9, 'mirrored surface');
  }
  // A region ends flush with the blocks beyond it.
  const half = deriveGroundField('synthetic', blocks, { sx, sy, sz },
    { ...options, regions: [{ minX: 0, minZ: 0, maxX: 19, maxZ: sz }] });
  for (let z = 1; z < sz; z++) {
    assert.equal(half.smooth[z * sx + 20], 0);
    const tops = [(z - 1) * sx + 19, z * sx + 19].filter(i => half.smooth[i]).map(i => half.top[i]);
    if (tops.length) assert.equal(half.H[z * width + 20], (Math.max(...tops) + 1) * 256, 'region rim on the block top');
  }
}

console.log('ground field tests passed');
