// Client geometry of shaped cells (docs/graphics.md "Shaped cells"): the fine
// path matches the whole-block mesher, fixture shapes show the right faces, and
// light class and surface heights follow the sub-voxels. Organic ground
// (High/Ultra) closes against shaped cells. A shaped cell may keep any of its
// materials as block id and erodes with damage; rebuilds ask `shapesIn` and
// skip buried layers.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { GameEngine } from '../server/game.js';
import { damageBlock } from '../server/sim/combat.js';
import * as THREE from '../public/js/vendor/three.module.js';
import { ChunkStore } from '../public/js/engine/chunks.js';
import { damageCells, damageStage } from '../public/js/engine/block-damage-geometry.js';
import { erodedShape, flatTop, surfaceAbove } from '../public/js/engine/shape-mesh.js';
import { CLEAR, OPAQUE, classifyLightCell } from '../public/js/engine/voxel-light-worker.js';
import { AIR, STONE, GRASS, DIRT, CONCRETE, PLANK, LEAVES, GLASS, MC_WATER, createMapState } from '../shared/worlddata.js';
import { BLOCK_HP } from '../shared/world/blocks.js';
import { fullShape, shapeFromBoxes, withShapes } from '../shared/world/voxel-shapes.js';
import { slopeShape } from '../shared/world/shape-brushes.js';
import { createShapeFixture, SHAPE_FIXTURE } from './lib/shape-fixture.mjs';

const atlas = {
  texture: () => null,
  faceTile: (id, face) => id * 6 + face,
  tileRect: () => ({ u0: 0.1, u1: 0.2, v0: 0.8, v1: 0.7 }),
};

// ------------------------------------- the fine path equals the whole-block one
const dimensions = { sx: 32, sy: 12, sz: 32 };
const index = (x, y, z) => x + dimensions.sx * (z + dimensions.sz * y);
const blocks = new Uint8Array(dimensions.sx * dimensions.sy * dimensions.sz);
for (let z = 0; z < 24; z++) {
  for (let x = 0; x < 24; x++) {
    blocks[index(x, 2, z)] = (x + z) % 7 ? GRASS : STONE;
    if (x % 3 === 0 && z % 3 === 0) blocks[index(x, 3, z)] = [STONE, LEAVES, GLASS, MC_WATER][(x + z) % 4];
    if (x % 5 === 0) blocks[index(x, 5, z)] = STONE;
  }
}
const inRange = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < dimensions.sx && y < dimensions.sy && z < dimensions.sz;
const getBlock = (x, y, z) => (inRange(x, y, z) ? blocks[index(x, y, z)] : AIR);

function fingerprint(group) {
  const hash = createHash('sha256');
  for (const mesh of group.children) {
    hash.update(mesh.name);
    for (const name of Object.keys(mesh.geometry.attributes).sort()) {
      hash.update(Buffer.from(mesh.geometry.attributes[name].array.buffer));
    }
    hash.update(Buffer.from(mesh.geometry.index.array.buffer));
  }
  return hash.digest('hex');
}
const build = (get, options) => {
  const store = new ChunkStore(new THREE.Scene(), atlas, get, () => 0, dimensions, options);
  store.rebuildChunk(0, 0);
  return store;
};

const plain = fingerprint(build(getBlock).group);
assert.equal(fingerprint(build(getBlock, { shapeAt: () => null }).group), plain, 'a lookup without shapes changes nothing');
// Completely full "shapes" send cells and their neighbours down the fine path
// without changing any geometry: culling, AO, grime, lips, UVs and split agree.
const asShapes = (x, y, z) => {
  const id = getBlock(x, y, z);
  return id !== AIR && id !== MC_WATER && (x * 7 + y * 3 + z * 5) % 4 === 0 ? fullShape(id) : null;
};
assert.equal(fingerprint(build(getBlock, { shapeAt: asShapes }).group), plain, 'full shapes mesh like whole blocks');

// ------------------------------------------------------------- fixture shapes
const world = createShapeFixture();
const scene = new THREE.Scene();
const store = new ChunkStore(scene, atlas, world.getBlock, () => 0, world.dimensions);
store.buildAll();

/** Every quad as { n, lo, hi, name } (world space, axis aligned). */
function quads(meshes) {
  const out = [];
  for (const mesh of meshes) {
    const p = mesh.geometry.attributes.position, normal = mesh.geometry.attributes.normal;
    for (let i = 0; i < p.count; i += 4) {
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let c = 0; c < 4; c++) {
        [p.getX(i + c), p.getY(i + c), p.getZ(i + c)].forEach((v, a) => {
          lo[a] = Math.min(lo[a], v);
          hi[a] = Math.max(hi[a], v);
        });
      }
      out.push({ n: [normal.getX(i), normal.getY(i), normal.getZ(i)], lo, hi, name: mesh.name });
    }
  }
  return out;
}
const all = quads(store.group.children);
const within = (lo, hi) => all.filter((q) => q.lo.every((v, a) => v >= lo[a] - 1e-6) && q.hi.every((v, a) => v <= hi[a] + 1e-6));
const facing = (list, x, y, z) => list.filter((q) => q.n[0] === x && q.n[1] === y && q.n[2] === z);
/** Quads of direction n lying on `plane` that cover the point. */
const covering = (n, point) => facing(all, ...n).filter((q) => {
  const axis = n.findIndex(Boolean);
  return Math.abs(q.lo[axis] - point[axis]) < 1e-6
    && [0, 1, 2].every((a) => a === axis || (q.lo[a] < point[a] && q.hi[a] > point[a]));
});

const { curb, stair, wall, hole, feet } = SHAPE_FIXTURE;
const curbCells = curb.z[1] - curb.z[0];
const curbBox = within([curb.x, feet, curb.z[0]], [curb.x + 1, feet + 0.25, curb.z[1]])
  .filter((q) => q.hi[1] > feet);
assert.equal(facing(curbBox, 0, 1, 0).length, curbCells, 'one top per curb cell');
assert.equal(facing(curbBox, -1, 0, 0).length, curbCells, 'one side per curb cell');
assert.equal(facing(curbBox, 0, 0, 1).length, 1, 'only the end cap of the row');
assert.equal(covering([0, 1, 0], [curb.x + 0.5, feet, curb.z[0] + 0.5]).length, 0, 'the floor under a curb is culled');
assert.equal(covering([0, 1, 0], [curb.x - 0.5, feet, curb.z[0] + 0.5]).length, 1, 'the floor beside it shows');

for (let step = 0; step < 4; step++) {
  const y = feet + (step + 1) / 4, x = stair.x + step / 4;
  assert.equal(covering([0, 1, 0], [x + 0.125, y, stair.z[0] + 0.5]).length, 1, `tread ${step} shows once`);
  assert.equal(covering([-1, 0, 0], [x, y - 0.125, stair.z[0] + 0.5]).length, 1, `riser ${step} shows once`);
}

const front = wall.x + 0.25, back = wall.x + 0.5;
const centre = [front, hole.y + 0.5, hole.z + 0.5];
assert.equal(covering([-1, 0, 0], centre).length, 0, 'the hole is open in the near face');
assert.equal(covering([1, 0, 0], [back, centre[1], centre[2]]).length, 0, 'and in the far face');
assert.equal(covering([-1, 0, 0], [front, hole.y + 0.1, centre[2]]).length, 1, 'the sill below it shows');
const inside = within([front, hole.y + 0.25, hole.z + 0.25], [back, hole.y + 0.75, hole.z + 0.75]);
assert.deepEqual([[0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map((n) => facing(inside, ...n).length), [1, 1, 1, 1],
  'the four reveals of the hole show, one merged quad each');
assert.ok(all.some((q) => q.name === 'glass' && q.lo[0] >= SHAPE_FIXTURE.window.x && q.hi[0] <= SHAPE_FIXTURE.window.x + 1),
  'a framed pane goes to the glass bucket');

// Structure proxies keep the shape.
const proxy = store.meshCells([curb.x, feet, curb.z[0], STONE], (x, y, z) => (
  x === curb.x && y === feet && z === curb.z[0] ? STONE : AIR), { shapeAt: world.shapeAt });
const top = Math.max(...quads(proxy).map((q) => q.hi[1]));
assert.equal(top, feet + 0.25, 'a meshed cell keeps its shape');

// Treads and downhill risers of a stepped cell carry its pitch in the high bits
// of aux.x for the far shading (TERRAIN_PITCH); every other face keeps them clear.
{
  const roof = slopeShape(PLANK, '+x');
  const at = (x, y, z) => x === 5 && y === 5 && z === 5;
  const marks = new Map();
  for (const mesh of store.meshCells([5, 5, 5, PLANK], (x, y, z) => (at(x, y, z) ? PLANK : AIR),
    { shapeAt: (x, y, z) => (at(x, y, z) ? roof : null) })) {
    const { normal, terrainAux } = mesh.geometry.attributes;
    for (let i = 0; i < normal.count; i++) {
      const n = [normal.getX(i), normal.getY(i), normal.getZ(i)].join();
      marks.set(n, (marks.get(n) ?? new Set()).add(terrainAux.array[i * 4] >> 4));
    }
  }
  assert.deepEqual(Object.fromEntries([...marks].map(([n, set]) => [n, [...set]])), {
    '0,1,0': [5], '-1,0,0': [5], '1,0,0': [0], '0,-1,0': [0], '0,0,1': [0], '0,0,-1': [0],
  });
}

// ------------------------------------------------------- light and surfaces
const ctx = { cell: 1, getBlock: world.getBlock, shapeAt: world.shapeAt, dims: world.dimensions,
  W: world.dimensions.sx, H: world.dimensions.sy };
const lightClass = ({ x, y, z }) => classifyLightCell(ctx, x, y, z, null);
const thin = lightClass({ x: wall.x, y: feet, z: wall.z[0] });
assert.equal(thin & 3, OPAQUE, 'a thin wall blocks light');
assert.equal(thin >> 2, 1, 'and takes the light of the side its air leans to (+x)');
for (const cell of [{ x: curb.x, y: feet, z: curb.z[0] }, { x: stair.x, y: feet, z: stair.z[0] },
  SHAPE_FIXTURE.window, SHAPE_FIXTURE.hole, { x: SHAPE_FIXTURE.fence.x, y: feet, z: SHAPE_FIXTURE.fence.z[0] }]) {
  assert.equal(lightClass(cell), CLEAR);
}
assert.equal(surfaceAbove(world.shapeAt, curb.x + 0.5, feet + 0.1, curb.z[0] + 0.5), feet + 0.25);
assert.equal(surfaceAbove(world.shapeAt, 5.5, feet - 0.5, 5.5), feet);
assert.equal(flatTop(world.shapeAt(curb.x, feet, curb.z[0])), 0.25);
assert.equal(flatTop(world.shapeAt(stair.x, feet, stair.z[0])), 0);
assert.ok(withShapes(() => true, world.getBlock).hasShapes());

// ------------------------------------------- organic ground beside shaped cells
{
  const dims = { sx: 32, sy: 12, sz: 32 };
  const cell = (x, y, z) => x + dims.sx * (z + dims.sz * y);
  const ground = new Uint8Array(dims.sx * dims.sy * dims.sz);
  const shapes = new Map();
  // Lumpy natural ground (grass on the west half, dirt on the east).
  for (let z = 6; z < 26; z++) {
    for (let x = 6; x < 26; x++) {
      const top = 4 + ((x * 7 + z * 13) % 11 < 3 ? 1 : 0);
      for (let y = 2; y < top; y++) ground[cell(x, y, z)] = x < 18 ? GRASS : DIRT;
    }
  }
  const put = (x, y, z, boxes) => {
    const shape = shapeFromBoxes(boxes);
    ground[cell(x, y, z)] = shape.material;
    shapes.set(cell(x, y, z), shape);
  };
  // A kerb, a thin wall across the chunk border and a notch cut into the turf.
  for (let z = 9; z < 13; z++) put(10, 4, z, [[0, 0, 0, 4, 1, 4, STONE]]);
  for (let x = 13; x < 19; x++) put(x, 4, 16, [[0, 0, 1, 4, 4, 2, PLANK]]);
  put(21, 3, 20, [[0, 0, 0, 4, 4, 4, GRASS], [2, 2, 0, 4, 4, 4, 0]]);
  put(15, 4, 22, [[1, 0, 1, 3, 4, 3, CONCRETE]]);
  // A lone post one cell past a chunk border from a turf bump.
  ground[cell(15, 4, 9)] = GRASS;
  ground[cell(16, 4, 9)] = AIR;
  put(17, 4, 9, [[1, 0, 1, 3, 4, 3, PLANK]]);
  const get = (x, y, z) => (x >= 0 && y >= 0 && z >= 0 && x < dims.sx && y < dims.sy && z < dims.sz
    ? ground[cell(x, y, z)] : AIR);
  const shapeAt = (x, y, z) => (get(x, y, z) === AIR ? null : shapes.get(cell(x, y, z)) ?? null);
  shapeAt.hasShapes = () => shapes.size > 0;
  // No map id: nothing on the shape table reads past one cell, so edits only
  // reach further because of the shapes.
  const make = (options = { organic: true }) => new ChunkStore(new THREE.Scene(), atlas, get, () => 0, dims,
    { shapeAt, ...options }).buildAll();

  const trianglesOf = (meshes) => meshes.flatMap((mesh) => {
    const p = mesh.geometry.attributes.position.array, i = mesh.geometry.index.array;
    return Array.from({ length: i.length / 3 }, (_, t) => [0, 1, 2].map((c) => Array.from(p.subarray(i[t * 3 + c] * 3, i[t * 3 + c] * 3 + 3))));
  });
  const triangles = (s) => trianglesOf([...s.chunks.values()].flatMap((rec) => rec.meshes));
  const keys = (list) => list.map((tri) => tri.flat().map((v) => v.toFixed(4)).join(' '));
  /** Directed edges must cancel, after splitting each at the vertices lying on it. */
  const openEdges = (list) => {
    const key = (p) => p.map((v) => Math.round(v * 4096)).join(',');
    const grid = new Map();
    for (const p of new Map(list.flat().map((q) => [key(q), q])).values()) {
      const at = p.map(Math.floor).join(',');
      if (!grid.has(at)) grid.set(at, []);
      grid.get(at).push(p);
    }
    const balance = new Map();
    const add = (a, b) => {
      const id = a < b ? `${a}|${b}` : `${b}|${a}`;
      balance.set(id, (balance.get(id) || 0) + (a < b ? 1 : -1));
    };
    for (const tri of list) {
      for (let e = 0; e < 3; e++) {
        const a = tri[e], b = tri[(e + 1) % 3];
        const d = b.map((v, n) => v - a[n]), lengthSq = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
        const lo = a.map((v, n) => Math.floor(Math.min(v, b[n]) - 0.2));
        const hi = a.map((v, n) => Math.floor(Math.max(v, b[n]) + 0.2));
        const on = [];
        for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
          for (const p of grid.get(`${x},${y},${z}`) || []) {
            const t = ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / lengthSq;
            if (t > 1e-4 && t < 1 - 1e-4 && Math.hypot(...p.map((v, n) => v - a[n] - d[n] * t)) < 5e-4) on.push([t, key(p)]);
          }
        }
        let previous = key(a);
        for (const [, k] of on.sort((m, n) => m[0] - n[0])) { add(previous, k); previous = k; }
        add(previous, key(b));
      }
    }
    return [...balance.values()].filter(Boolean).length;
  };

  const organic = make();
  const drawn = triangles(organic);
  assert.equal(openEdges(drawn), 0, 'no gap between organic ground and shaped cells');
  const displaced = drawn.flat().filter((p) => p.some((v) => Math.abs(v * 4 - Math.round(v * 4)) > 1e-3));
  assert.ok(displaced.length > 100, 'the ground away from the shapes is still organic');
  // A solid block within one cell of a shape never moves.
  const besideShape = (x, y, z) => get(x, y, z) !== AIR && [...shapes.keys()].some((i) => Math.max(
    Math.abs(x - (i % dims.sx)), Math.abs(y - Math.floor(i / (dims.sx * dims.sz))), Math.abs(z - (Math.floor(i / dims.sx) % dims.sz))) <= 1);
  const pinnedMoved = displaced.filter((p) => {
    // The lattice point it came from, and the blocks that point touches.
    const cells = p.map((v) => Math.round(v * 4) / 4).map((q) => (Number.isInteger(q) ? [q - 1, q] : [Math.floor(q)]));
    return cells[0].some((x) => cells[1].some((y) => cells[2].some((z) => besideShape(x, y, z))));
  });
  assert.equal(pinnedMoved.length, 0, 'and flat one cell around them');

  // Natural ground beside a shape keeps what it had: creeping grass, no ruled lip.
  /** terrainAux of the triangles that make up the flat top face of cell (x, y - 1, z). */
  const aux = (s, x, y, z) => [...s.chunks.values()].flatMap((rec) => rec.meshes).flatMap((mesh) => {
    const p = mesh.geometry.attributes.position.array, i = mesh.geometry.index.array;
    const a = mesh.geometry.attributes.terrainAux.array, out = [];
    for (let t = 0; t < i.length; t += 3) {
      const on = [0, 1, 2].every((c) => {
        const [px, py, pz] = p.subarray(i[t + c] * 3, i[t + c] * 3 + 3);
        return py === y && px >= x && px <= x + 1 && pz >= z && pz <= z + 1;
      });
      if (on) out.push(Array.from(a.subarray(i[t] * 4, i[t] * 4 + 4)));
    }
    return out;
  });
  // A dirt top next to grass and to a drop (a convex edge), one cell from the wall.
  for (let y = 4; y < 6; y++) for (let x = 17; x < 20; x++) ground[cell(x, y, 15)] = AIR;
  ground[cell(19, 3, 15)] = AIR;
  ground[cell(18, 3, 15)] = DIRT;
  ground[cell(17, 3, 15)] = GRASS;
  const beside = aux(make(), 18, 4, 15);
  assert.equal(beside.length, 2);
  assert.equal(beside[0][0], 0, 'no ruled lip on natural ground');
  assert.ok(beside[0][3] > 0, 'grass still creeps onto it');

  // Shapes that go or return near a chunk border remesh to the fresh result.
  const live = make();
  assert.equal(live.editReach, 2);
  for (const [x, y, z] of [[17, 4, 9], [17, 4, 16], [14, 4, 16], [15, 4, 22]]) {
    const index = cell(x, y, z), shape = shapes.get(index), id = ground[index];
    for (const present of [false, true]) {
      if (present) { ground[index] = id; shapes.set(index, shape); } else { ground[index] = AIR; shapes.delete(index); }
      live.applyBlockDelta(x, y, z);
      live.update(Infinity);
      assert.equal(keys(triangles(live)).sort().join('\n'), keys(triangles(make())).sort().join('\n'),
        `no stale ground after ${present ? 'restoring' : 'removing'} ${x},${y},${z}`);
    }
  }

  // A structure proxy over hidden cells draws the terrain's own faces.
  const held = [];
  for (let x = 12; x < 20; x++) for (let z = 14; z < 19; z++) for (let y = 3; y < 6; y++) {
    if (ground[cell(x, y, z)]) held.push(x, y, z, ground[cell(x, y, z)]);
  }
  organic.buildAll();
  const debris = [...organic.chunks.values()].flatMap((rec) => (rec.debris || []).map((lod) => lod.levels[0].object));
  const whole = new Set(keys([...triangles(organic), ...trianglesOf(debris)]));
  const section = keys(trianglesOf(organic.meshCells(held, get, { shapeAt })));
  assert.ok(section.length > 100);
  assert.deepEqual(section.filter((tri) => !whole.has(tri)), [], 'a proxy draws exactly the shaped terrain');
}

// ------------------------- any block id, damage, shapesIn and buried layers
const cellStore = (dims) => {
  const blocks = new Uint8Array(dims.sx * dims.sy * dims.sz), shapes = new Map(), damage = new Map();
  const inside = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < dims.sx && y < dims.sy && z < dims.sz;
  const at = (x, y, z) => x + dims.sx * (z + dims.sz * y);
  let probes = 0;
  const get = (x, y, z) => (inside(x, y, z) ? blocks[at(x, y, z)] : AIR);
  const shapeAt = (x, y, z) => {
    probes++;
    return inside(x, y, z) ? shapes.get(at(x, y, z)) ?? null : null;
  };
  shapeAt.hasShapes = () => shapes.size > 0;
  const shapesIn = (cx, cz, visit) => {
    for (const [i, shape] of shapes) {
      const x = i % dims.sx, z = Math.floor(i / dims.sx) % dims.sz;
      if (x >> 4 === cx && z >> 4 === cz) visit(x, Math.floor(i / (dims.sx * dims.sz)), z, shape);
    }
  };
  return {
    dims, get, shapeAt, shapesIn, shapes, damage,
    damageAt: (x, y, z) => (inside(x, y, z) ? damage.get(at(x, y, z)) ?? 0 : 0),
    put(x, y, z, id, boxes = null) {
      blocks[at(x, y, z)] = id;
      if (boxes) shapes.set(at(x, y, z), shapeFromBoxes(boxes));
      else shapes.delete(at(x, y, z));
    },
    hit: (x, y, z, progress) => damage.set(at(x, y, z), progress),
    index: at,
    probes: () => probes,
    store(options = {}) {
      return new ChunkStore(new THREE.Scene(), atlas, get, this.damageAt, dims, { shapeAt, shapesIn, ...options });
    },
  };
};
const meshesOf = (s) => [...s.chunks.values()].flatMap((rec) => rec.meshes);
/** fingerprint() chunk by chunk (debris too), whatever order they rebuilt in. */
const chunkPrint = (s) => [...s.chunks.keys()].sort().map((key) => {
  const rec = s.chunks.get(key);
  return `${key}:${fingerprint({ children: [...rec.meshes, ...(rec.debris || []).map((lod) => lod.levels[0].object)] })}`;
}).join('\n');

// Foundry starts with no shaped cells. The first server cut must switch an
// already-built chunk to fine geometry; removing the last cut switches it back.
{
  const map = createMapState('foundry');
  const game = new GameEngine({ world: map, mapMeta: map.meta });
  const c = [74, 36, 35], type = map.getBlock(...c);
  assert.ok(type && !map.hasShapes);
  const view = new ChunkStore(new THREE.Scene(), atlas, map.getBlock, () => 0, map.dimensions);
  view.rebuildChunk(c[0] >> 4, c[2] >> 4);
  const before = chunkPrint(view);
  const front = (oy) => quads(meshesOf(view)).filter(q => q.n[0] === -1 && q.lo[0] === c[0]
    && q.lo[1] < c[1] + oy && q.hi[1] > c[1] + oy
    && q.lo[2] < c[2] + .375 && q.hi[2] > c[2] + .375);
  assert.equal(front(.375).length, 1);
  damageBlock(...c, type, BLOCK_HP[type] / 4, game.contexts.combat, 'a', { mat: type, sub: [0, 1, 1], d: [1, 0, 0] });
  view.applyBlockDelta(...c);
  view.update(Infinity);
  assert.notEqual(chunkPrint(view), before);
  assert.equal(front(.375).length, 0, 'the real opening is visible');
  assert.equal(front(.625).length, 1, 'the adjacent strip remains');
  game.restoreWorld();
  view.applyBlockDelta(...c);
  view.update(Infinity);
  assert.equal(chunkPrint(view), before, 'restoring the map brings its original geometry back');
  view.dispose();
}

/**
 * The quarter-voxel faces `meshes` must show over the world: exactly one quad,
 * of the right material, wherever matter meets air or see-through matter of
 * another kind, and none anywhere else.
 */
function surfaceErrors(world, meshes) {
  const { dims } = world;
  const through = (m) => m === GLASS || m === LEAVES;
  const material = (sx, sy, sz) => {
    const x = Math.floor(sx / 4), y = Math.floor(sy / 4), z = Math.floor(sz / 4), id = world.get(x, y, z);
    if (id === AIR) return 0;
    const lx = sx - x * 4, ly = sy - y * 4, lz = sz - z * 4;
    const stage = damageStage(world.damageAt(x, y, z));
    const shape = world.shapes.get(world.index(x, y, z));
    if (shape) return erodedShape(shape, x, y, z, stage).cells[lx + 4 * (ly + 4 * lz)];
    return stage && !damageCells(x, y, z, stage)[lx + 4 * (ly + 4 * lz)] ? 0 : id;
  };
  const faces = new Map();
  for (const mesh of meshes) {
    const { position, normal, terrainLayer } = mesh.geometry.attributes;
    for (let q = 0; q < position.count; q += 4) {
      const n = [normal.getX(q), normal.getY(q), normal.getZ(q)];
      const axis = n.findIndex((v) => Math.abs(v) > 0.5);
      const f = axis * 2 + (n[axis] > 0 ? 0 : 1);
      const corners = [0, 1, 2, 3].map((c) => [position.getX(q + c), position.getY(q + c), position.getZ(q + c)]
        .map((v) => Math.round(v * 4)));
      const lo = [0, 1, 2].map((a) => Math.min(...corners.map((p) => p[a])));
      const hi = [0, 1, 2].map((a) => Math.max(...corners.map((p) => p[a])));
      const [u, v] = [0, 1, 2].filter((a) => a !== axis);
      for (let i = lo[u]; i < hi[u]; i++) {
        for (let j = lo[v]; j < hi[v]; j++) {
          const cell = [0, 0, 0];
          cell[axis] = lo[axis] - (n[axis] > 0 ? 1 : 0);
          cell[u] = i;
          cell[v] = j;
          const key = `${cell.join(',')},${f}`;
          faces.set(key, [...(faces.get(key) || []), terrainLayer.getX(q)]);
        }
      }
    }
  }
  const errors = [];
  for (let sy = 0; sy < dims.sy * 4; sy++) {
    for (let sz = 0; sz < dims.sz * 4; sz++) {
      for (let sx = 0; sx < dims.sx * 4; sx++) {
        const own = material(sx, sy, sz);
        for (let f = 0; f < 6; f++) {
          const next = [sx, sy, sz];
          next[f >> 1] += f & 1 ? -1 : 1;
          const other = own ? material(...next) : 0;
          const shows = own !== 0 && (other === 0 || (other !== own && through(other)));
          const drawn = faces.get(`${sx},${sy},${sz},${f}`) || [];
          if (drawn.length !== (shows ? 1 : 0) || (shows && drawn[0] !== atlas.faceTile(own, f))) {
            errors.push(`${sx / 4},${sy / 4},${sz / 4} face ${f}: ${shows ? own : 'no'} face, drawn ${drawn}`);
          }
        }
      }
    }
  }
  return errors;
}

// Windows whose block id is not the frame's material: a wood frame that stays a
// GLASS block, and a glazed CONCRETE one, among whole blocks, glass and damage.
{
  const world = cellStore({ sx: 16, sy: 8, sz: 16 });
  const frame = (material) => [[0, 0, 1, 4, 4, 3, material], [1, 1, 1, 3, 3, 3, 0], [1, 1, 2, 3, 3, 3, GLASS]];
  for (let x = 2; x < 12; x++) for (let z = 4; z < 9; z++) world.put(x, 1, z, STONE);
  for (let x = 3; x < 11; x++) for (let y = 2; y < 5; y++) world.put(x, y, 6, STONE);
  world.put(4, 3, 6, GLASS, frame(PLANK));
  world.put(5, 3, 6, GLASS);
  world.put(7, 3, 6, CONCRETE, frame(CONCRETE));
  world.put(8, 3, 6, GLASS, frame(PLANK));
  world.put(8, 2, 6, GLASS, frame(PLANK));
  world.put(7, 3, 5, STONE);
  world.put(4, 3, 7, GLASS);
  const framed = world.store().buildAll();
  assert.deepEqual(surfaceErrors(world, meshesOf(framed)), [], 'framed glass: no hole, no hidden face');
  const listed = [];
  for (let y = 0; y < 8; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
    if (world.get(x, y, z)) listed.push(x, y, z, world.get(x, y, z));
  }
  assert.deepEqual(surfaceErrors(world, framed.meshCells(listed, world.get, { shapeAt: world.shapeAt })), [],
    'nor in a structure proxy');

  // Damage erodes shaped cells as drawn, beside eroded and intact neighbours.
  const intact = chunkPrint(framed);
  const shape = world.shapes.get(world.index(4, 3, 6));
  world.hit(4, 3, 6, 0.65);
  framed.applyBlockDelta(4, 3, 6);
  framed.update(Infinity);
  assert.notEqual(chunkPrint(framed), intact, 'a damaged shaped cell shows it');
  assert.equal(world.shapes.get(world.index(4, 3, 6)), shape, 'render only');
  assert.deepEqual(surfaceErrors(world, meshesOf(framed)), []);
  for (const [x, y, z, progress] of [[7, 3, 6, 0.97], [8, 3, 6, 0.25], [7, 3, 5, 0.65], [5, 3, 6, 0.45],
    [6, 3, 6, 0.85], [8, 4, 6, 0.65], [4, 3, 7, 0.97]]) {
    world.hit(x, y, z, progress);
    framed.applyBlockDelta(x, y, z);
  }
  framed.update(Infinity);
  assert.deepEqual(surfaceErrors(world, meshesOf(framed)), [], 'damaged shapes, blocks and glass leave no hole');
}

// A thin plate shows every stage's damage, only ever loses more and never all.
{
  const plate = shapeFromBoxes([[1, 0, 0, 2, 4, 4, STONE]]);
  for (let x = 0; x < 96; x++) {
    let before = plate.cells;
    for (let stage = 1; stage <= 5; stage++) {
      const cells = erodedShape(plate, x, 3, 5, stage).cells;
      assert.ok(cells.some(Boolean) && cells.filter(Boolean).length < plate.count);
      assert.ok(cells.every((m, i) => !m || before[i] === m));
      before = cells;
    }
  }
  assert.equal(erodedShape(plate, 1, 2, 3, 0), plate);
}

// shapesIn answers like the probing scan, and a chunk without shapes around it
// asks the shape getter nothing.
{
  const world = cellStore({ sx: 80, sy: 12, sz: 80 });
  for (let z = 0; z < 80; z++) for (let x = 0; x < 80; x++) {
    for (let y = 0; y < 4 + ((x * 7 + z * 13) % 11 < 3 ? 1 : 0); y++) world.put(x, y, z, x < 40 ? GRASS : DIRT);
  }
  for (let z = 10; z < 22; z++) world.put(16, 4, z, STONE, [[0, 0, 0, 4, 1, 4, STONE]]);
  world.put(14, 4, 15, PLANK, [[1, 0, 1, 3, 4, 3, PLANK]]);
  world.put(15, 2, 15, STONE, [[0, 0, 0, 4, 4, 2, STONE]]);
  world.hit(16, 4, 15, 0.65);
  for (const organic of [false, true]) {
    const indexed = world.store({ organic }).buildAll();
    const scanned = world.store({ organic, shapesIn: null }).buildAll();
    assert.equal(chunkPrint(indexed), chunkPrint(scanned), `shapesIn equals the scan (organic ${organic})`);
    let probes = world.probes();
    indexed.rebuildChunk(4, 4);
    assert.equal(world.probes(), probes, `no probe far from shapes (organic ${organic})`);
    // The getter's own shapesIn serves when its shapeAt is the one in use.
    const get = (x, y, z) => world.get(x, y, z);
    get.shapeAt = world.shapeAt;
    get.shapesIn = world.shapesIn;
    const own = new ChunkStore(new THREE.Scene(), atlas, get, world.damageAt, world.dims, { organic });
    probes = world.probes();
    own.rebuildChunk(4, 4);
    assert.equal(world.probes(), probes);
  }
}

// Queued rebuilds trust the column cache: edits, damage and hidden cells deep
// below the surface still show.
{
  const world = cellStore({ sx: 48, sy: 24, sz: 48 });
  for (let z = 0; z < 48; z++) for (let x = 0; x < 48; x++) for (let y = 0; y < 14; y++) world.put(x, y, z, STONE);
  const live = world.store().buildAll();
  const same = (label) => {
    live.update(Infinity);
    const fresh = world.store();
    for (const index of live.hidden.keys()) fresh.hideCells([index]);
    assert.equal(chunkPrint(live), chunkPrint(fresh.buildAll()), label);
  };
  const edit = (x, y, z, id, boxes) => {
    world.put(x, y, z, id, boxes);
    live.applyBlockDelta(x, y, z);
  };
  const hurt = (x, y, z) => {
    world.hit(x, y, z, 0.8);
    live.applyBlockDelta(x, y, z);
  };
  for (let y = 13; y > 3; y--) edit(15, y, 15, AIR);
  same('a shaft into buried layers');
  edit(24, 5, 24, AIR);
  edit(30, 2, 30, STONE, [[0, 0, 0, 4, 2, 4, STONE]]);
  hurt(8, 3, 8);
  live.hideCells([world.index(40, 6, 40)]);
  same('buried hole, shape, damage and hidden cell');
  for (let y = 4; y < 14; y++) edit(15, y, 15, STONE);
  edit(24, 5, 24, STONE);
  edit(30, 2, 30, STONE);
  edit(20, 22, 20, STONE);
  world.damage.clear();
  live.applyBlockDelta(8, 3, 8);
  live.showCells([world.index(40, 6, 40)]);
  same('filled again, one block high above');
  edit(20, 22, 20, AIR);
  same('and removed');
}

// Streaming loads share the frame's time budget and never stop entirely.
{
  const store = new ChunkStore(new THREE.Scene(), atlas, (x, y) => (y === 0 ? STONE : AIR), undefined,
    { sx: 384, sy: 2, sz: 384 });
  store.setViewPosition({ x: 192, z: 192 }, { ensureNear: false });
  let clock = 0, cost = 0;
  const rebuild = store.rebuildChunk.bind(store);
  store.rebuildChunk = (...args) => {
    clock += cost;
    return rebuild(...args);
  };
  performance.now = () => clock;
  try {
    cost = 1;
    assert.equal(store.update(), 3);
    cost = 3;
    assert.equal(store.update(), 2);
    cost = 9;
    assert.equal(store.update(), 1);
    store.applyBlockDelta(196, 0, 196);
    assert.equal(store.update(), 1, 'an edit that used the budget up has the frame to itself');
    clock += 200;
    store.applyBlockDelta(196, 0, 196);
    assert.equal(store.update(), 2, 'but edits never hold the loads up for long');
  } finally {
    delete performance.now;
  }
}

console.log('voxel-shapes-mesh-test: OK');
