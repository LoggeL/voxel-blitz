// The replace-only pass brushes (shared/world/shape-brushes.js): each one on a
// small fixture writes through pass.put only, never empties a cell, is
// deterministic and keeps its promise (cover height, openings, closed shells).
import assert from 'node:assert/strict';
import * as brush from '../shared/world/shape-brushes.js';
import {
  AIR, BARRICADE, CONCRETE, DUST_CRATE, DUST_WOOD, GLASS, METAL, PALE, PLANK, RUST, STONE, TERRACOTTA_ROOF,
  TIMBER, isSolidBlock,
} from '../shared/world/blocks.js';
import { shapeHasMaterial } from '../shared/world/voxel-shapes.js';

const N = 32;
const key = (x, y, z) => x + N * (y + N * z);

function grid(build) {
  const blocks = new Uint8Array(N ** 3);
  const get = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= N || y >= N || z >= N ? AIR : blocks[key(x, y, z)]);
  const box = (x0, y0, z0, x1, y1, z1, id) => {
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) blocks[key(x, y, z)] = id;
  };
  box(0, 0, 0, N - 1, 0, N - 1, STONE);
  build(box);
  return { blocks, get };
}

/** Run a brush call twice on a strict pass; returns the world and cell -> Shape. */
function apply(build, run) {
  let first = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const world = grid(build);
    const before = world.blocks.slice();
    const puts = new Map();
    const api = {
      get: world.get,
      solid: (x, y, z) => isSolidBlock(world.get(x, y, z)),
      put(x, y, z, shape) {
        assert.ok(shape && shape.count > 0, 'a cell is never emptied');
        assert.ok(isSolidBlock(world.get(x, y, z)), `no write into air at ${x},${y},${z}`);
        assert.ok(shapeHasMaterial(shape, world.get(x, y, z)), 'the shape holds the block id');
        assert.ok(!puts.has(key(x, y, z)), `cell ${x},${y},${z} written twice`);
        puts.set(key(x, y, z), shape);
        return true;
      },
    };
    const pass = new Proxy(api, {
      get(target, name) {
        assert.ok(['get', 'solid', 'put'].includes(name), `brushes use get/solid/put only, not ${String(name)}`);
        return target[name];
      },
    });
    const written = run(pass);
    assert.equal(written, puts.size, 'the return value counts the writes');
    assert.ok(written > 0, 'the brush wrote something');
    assert.deepEqual(world.blocks, before, 'blocks change through put only');
    const codes = [...puts].map(([i, s]) => [i, s.code]);
    if (first) assert.deepEqual(codes, first, 'deterministic');
    first = codes;
    if (attempt) return { world, puts, at: (x, y, z) => puts.get(key(x, y, z)) ?? null };
  }
  return null;
}

const sub = (shape, ix, iy, iz) => shape.cells[ix + 4 * (iy + 4 * iz)];
/** Height in quarters of a shape's column. */
const top = (shape, ix, iz) => {
  for (let iy = 3; iy >= 0; iy--) if (sub(shape, ix, iy, iz)) return iy + 1;
  return 0;
};
const every = (test) => {
  for (let ix = 0; ix < 4; ix++) for (let iy = 0; iy < 4; iy++) for (let iz = 0; iz < 4; iz++) test(ix, iy, iz);
};

// ------------------------------------------------------------ roofs and stairs
{
  // An even gable (two-wide ridge), an odd one (tent ridge) and a stepped spire.
  const build = (box) => {
    box(3, 1, 4, 9, 4, 9, STONE);
    for (let c = 0; c < 4; c++) for (const z of [3 + c, 10 - c]) box(2, 5 + c, z, 10, 5 + c, z, TERRACOTTA_ROOF);
    for (let c = 0; c < 3; c++) for (const z of [14 + c, 18 - c]) box(2, 5 + c, z, 10, 5 + c, z, TERRACOTTA_ROOF);
    for (let c = 0; c < 3; c++) box(20 + c, 5 + c, 20 + c, 24 - c, 5 + c, 24 - c, TERRACOTTA_ROOF);
  };
  const { at } = apply(build, (pass) => brush.roofPitch(pass, [0, 1, 0, 31, 12, 31], { materials: TERRACOTTA_ROOF }));
  const heights = (shape) => [0, 1, 2, 3].map((iz) => top(shape, 1, iz));
  assert.deepEqual(heights(at(5, 6, 4)), [1, 2, 3, 4], 'a pitch rises toward the ridge');
  assert.deepEqual(heights(at(5, 8, 6)), [1, 2, 3, 4], 'the two-wide ridge closes the pitch');
  assert.deepEqual(heights(at(5, 8, 7)), [4, 3, 2, 1]);
  assert.deepEqual(heights(at(5, 7, 16)), [1, 2, 2, 1], 'the one-wide ridge is a tent');
  assert.equal(sub(at(5, 5, 3), 1, 0, 3), AIR, 'the overhanging eave is thinned from below');
  assert.equal(sub(at(5, 6, 4), 1, 0, 3), TERRACOTTA_ROOF, 'inner courses keep their underside');
  assert.deepEqual([top(at(20, 5, 20), 0, 0), top(at(20, 5, 20), 3, 3), top(at(20, 5, 20), 3, 0)], [1, 4, 1], 'hip');
  assert.deepEqual(heights(at(22, 7, 22)), [1, 2, 2, 1], 'the cap of the pyramid');
}
{
  // Four flights, one per direction: three steps up to a floor edge each.
  const flights = [['+x', 1, 0, 4, 4], ['-x', -1, 0, 24, 8], ['+z', 0, 1, 4, 14], ['-z', 0, -1, 24, 26]];
  const build = (box) => {
    for (const [, dx, dz, x, z] of flights) {
      for (let k = 0; k < 3; k++) box(x + k * dx, 1, z + k * dz, x + k * dx, 1 + k, z + k * dz, PLANK);
      box(x + 3 * dx, 4, z + 3 * dz, x + 3 * dx, 4, z + 3 * dz, PLANK);
      box(x + 4 * dx, 4, z + 4 * dz, x + 4 * dx, 4, z + 4 * dz, PLANK);
    }
  };
  const { at } = apply(build, (pass) => flights.reduce((n, [rise, dx, dz, x, z]) => n + brush.flight(pass, [
    Math.min(x, x + 3 * dx), 1, Math.min(z, z + 3 * dz), Math.max(x, x + 3 * dx), 4, Math.max(z, z + 3 * dz),
  ], { rise, materials: PLANK }), 0));
  for (const [rise, dx, dz, x, z] of flights) {
    for (let k = 0; k < 4; k++) {
      const shape = at(x + k * dx, 1 + k, z + k * dz);
      assert.ok(shape, `${rise} step ${k}`);
      const line = [0, 1, 2, 3].map((i) => (dx ? top(shape, dx > 0 ? i : 3 - i, 1) : top(shape, 1, dz > 0 ? i : 3 - i)));
      assert.deepEqual(line, [1, 2, 3, 4], `${rise} step ${k} has four treads`);
    }
  }
}

// ----------------------------------------------------------- walls and openings
{
  // A house front with two stacked windows and a doorway.
  const build = (box) => {
    box(4, 1, 4, 14, 6, 10, CONCRETE);
    box(5, 1, 5, 13, 6, 9, AIR);
    box(6, 3, 4, 6, 4, 4, GLASS);
    box(10, 1, 4, 11, 3, 4, AIR);
  };
  const house = [4, 1, 4, 14, 6, 10];
  const windows = apply(build, (pass) => brush.recessWindow(pass, house, { frame: TIMBER }));
  const low = windows.at(6, 3, 4), high = windows.at(6, 4, 4);
  assert.equal(windows.puts.size, 2);
  assert.ok(shapeHasMaterial(low, GLASS) && shapeHasMaterial(high, GLASS));
  assert.equal(sub(low, 1, 2, 0), AIR, 'the pane is set back');
  assert.equal(sub(low, 1, 2, 1), GLASS);
  assert.equal(sub(low, 1, 0, 3), TIMBER, 'the sill runs through the wall');
  assert.equal(sub(high, 0, 1, 0), TIMBER, 'jamb');
  assert.equal(sub(high, 1, 3, 0), TIMBER, 'lintel');

  const door = apply(build, (pass) => brush.reveal(pass, [10, 1, 4, 11, 3, 4], { face: '-z', casing: STONE }));
  for (let x = 10; x <= 11; x++) for (let y = 1; y <= 3; y++) assert.equal(door.at(x, y, 4), null, 'opening untouched');
  assert.equal(door.puts.size, 3 + 3 + 2 + 2, 'jambs, lintel and corners');
  assert.equal(sub(door.at(9, 2, 4), 3, 1, 0), AIR, 'rebate at the opening');
  assert.equal(sub(door.at(9, 2, 4), 2, 1, 0), STONE, 'casing strip');
  assert.equal(sub(door.at(9, 2, 4), 0, 1, 0), CONCRETE);
}
{
  const wall = (id, height = 2) => (box) => box(4, 1, 8, 20, height, 8, id);
  for (const style of ['ragged', 'shoulder']) {
    const { puts } = apply(wall(STONE), (pass) => brush.coping(pass, [4, 1, 8, 20, 2, 8], { style }));
    assert.equal(puts.size, 17, 'only the top row');
    for (const shape of puts.values()) every((ix, iy, iz) => {
      if (iy < 3 || (iz > 0 && iz < 3)) assert.equal(sub(shape, ix, iy, iz), STONE, 'at most the top edges go');
    });
  }
  const broken = apply(wall(CONCRETE), (pass) => brush.brokenTop(pass, [4, 1, 8, 20, 2, 8]));
  for (const shape of broken.puts.values()) every((ix, iy, iz) => {
    if (iy < 2) assert.equal(sub(shape, ix, iy, iz), CONCRETE, 'a broken top keeps 0.5');
  });
  const bags = apply(wall(BARRICADE), (pass) => brush.courses(pass, [4, 1, 8, 20, 2, 8]));
  assert.equal(bags.puts.size, 34);
  for (const shape of bags.puts.values()) every((ix, iy, iz) => {
    if (iz > 0 && iz < 3 && ix > 0 && ix < 3) assert.equal(sub(shape, ix, iy, iz), BARRICADE, 'the core stays');
  });
  const grooves = apply(wall(TIMBER), (pass) => brush.relief(pass, [4, 1, 8, 20, 2, 8]));
  const board = grooves.at(10, 1, 8);
  assert.deepEqual([sub(board, 3, 1, 0), sub(board, 3, 1, 3), sub(board, 3, 1, 1), sub(board, 2, 1, 0)],
    [AIR, AIR, TIMBER, TIMBER], 'grooves only on the faces');
  assert.equal(sub(grooves.at(10, 2, 8), 3, 3, 0), TIMBER, 'the top stays flush');
  const slats = apply((box) => box(4, 1, 4, 8, 1, 8, PLANK), (pass) => brush.relief(pass, [4, 1, 4, 8, 1, 8], { face: 'top' }));
  assert.deepEqual([0, 1, 2, 3].map((iz) => top(slats.at(6, 1, 6), 1, iz)), [4, 4, 4, 3]);
}
{
  // Pillbox front: a slit three wide under an overhanging roof slab.
  const build = (box) => {
    box(6, 1, 8, 14, 3, 8, CONCRETE);
    box(9, 2, 8, 11, 2, 8, AIR);
    box(5, 4, 7, 15, 4, 9, CONCRETE);
  };
  const { at, puts } = apply(build, (pass) => brush.embrasure(pass, [9, 2, 8, 11, 2, 8], { face: '-z', roof: 4 }));
  for (let x = 9; x <= 11; x++) assert.equal(at(x, 2, 8), null, 'slit untouched');
  const sill = at(10, 1, 8);
  assert.deepEqual([sub(sill, 1, 3, 0), sub(sill, 1, 3, 3), sub(sill, 1, 2, 0)], [AIR, CONCRETE, CONCRETE]);
  assert.ok(at(8, 2, 8) && at(12, 2, 8) && at(10, 3, 8), 'jambs and lintel');
  assert.equal(sub(at(10, 4, 7), 1, 3, 0), AIR, 'bevelled roof edge');
  for (const shape of puts.values()) assert.ok(shape.fill >= 0.75, 'nothing opens through the wall');
}

// ----------------------------------------------------------- fences and frames
{
  // kit.fence: posts two high every fourth cell, one rail cell between.
  const build = (box) => {
    for (let x = 4; x <= 16; x++) box(x, (x - 4) % 4 ? 2 : 1, 8, x, 2, 8, (x - 4) % 4 ? PLANK : TIMBER);
  };
  const fence = apply(build, (pass) => brush.railFence(pass, [4, 1, 8, 16, 2, 8], { materials: [PLANK, TIMBER] }));
  assert.deepEqual([0, 1, 2, 3].map((iy) => !!sub(fence.at(6, 2, 8), 0, iy, 1)), [true, false, true, false], 'two rails');
  assert.deepEqual([0, 1, 2, 3].map((iy) => !!sub(fence.at(8, 1, 8), 1, iy, 2)), [true, true, true, true], 'post');
  const guard = apply((box) => box(4, 1, 8, 16, 1, 8, METAL), (pass) => brush.railFence(pass, [4, 1, 8, 16, 1, 8],
    { materials: METAL, style: 'guard', kick: 2 }));
  assert.deepEqual([0, 1, 2, 3].map((iy) => !!sub(guard.at(9, 1, 8), 0, iy, 1)), [true, true, false, true]);
}

/** Do all solid quarters of the shaped cells hang together (faces, edges or corners)? */
function oneBody(puts) {
  const solid = new Set();
  for (const [i, shape] of puts) {
    const x = i % N, y = (i / N | 0) % N, z = i / (N * N) | 0;
    every((ix, iy, iz) => { if (sub(shape, ix, iy, iz)) solid.add(`${x * 4 + ix},${y * 4 + iy},${z * 4 + iz}`); });
  }
  const open = [solid.values().next().value];
  const seen = new Set(open);
  while (open.length) {
    const [x, y, z] = open.pop().split(',').map(Number);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const next = `${x + dx},${y + dy},${z + dz}`;
      if (solid.has(next) && !seen.has(next)) { seen.add(next); open.push(next); }
    }
  }
  return seen.size === solid.size;
}
{
  // A lattice leg with a diagonal line and a cross beam, as kit.line leaves them.
  const build = (box) => {
    box(6, 1, 8, 6, 10, 8, METAL);
    for (let k = 1; k <= 8; k++) box(6 + k, 1 + k, 8, 6 + k, 1 + k, 8, METAL);
    box(7, 10, 8, 14, 10, 8, METAL);
    for (let k = 1; k <= 4; k++) box(6, 10 + k, 8 + k, 6, 10 + k, 8 + k, METAL);
  };
  for (const name of ['member', 'brace']) {
    for (const thickness of [1, 2]) {
      const { puts } = apply(build, (pass) => brush[name](pass, [0, 1, 0, 31, 20, 31], { materials: METAL, thickness }));
      assert.equal(puts.size, 10 + 8 + 8 + 4, `${name} ${thickness}: every cell`);
      assert.ok(oneBody(puts), `${name} ${thickness}: the frame hangs together`);
      for (const shape of puts.values()) assert.ok(shape.fill <= 0.75, `${name} is slim`);
    }
  }
}

// --------------------------------------------------------------- round shells

/** Does air flow from the point inside to the border of the grid, quarter by quarter? */
function leaks(world, puts, from) {
  const M = N * 4;
  const full = (qx, qy, qz) => {
    const x = qx >> 2, y = qy >> 2, z = qz >> 2;
    if (!isSolidBlock(world.get(x, y, z))) return false;
    const shape = puts.get(key(x, y, z));
    return !shape || !!sub(shape, qx & 3, qy & 3, qz & 3);
  };
  const seen = new Uint8Array(M ** 3);
  const open = [from.map((v) => Math.floor(v * 4))];
  assert.ok(!full(...open[0]), 'the probe starts in air');
  while (open.length) {
    const [x, y, z] = open.pop();
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (nx < 0 || ny < 0 || nz < 0 || nx >= M || ny >= M || nz >= M) return true;
      const i = nx + M * (ny + M * nz);
      if (seen[i] || full(nx, ny, nz)) continue;
      seen[i] = 1;
      open.push([nx, ny, nz]);
    }
  }
  return false;
}
{
  /** kit.cylinder: cells by their centre, hollow keeps a one-voxel wall. */
  const disk = (box, cx, cz, r, y, id, hollow = false) => {
    for (let z = Math.floor(cz - r); z <= Math.ceil(cz + r); z++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const d2 = (x + 0.5 - cx) ** 2 + (z + 0.5 - cz) ** 2;
      if (d2 <= r * r && !(hollow && d2 < (r - 1.1) ** 2)) box(x, y, z, x, y, z, id);
    }
  };
  const taper = (y) => 7.4 - 2.4 * Math.min(1, (y - 2) / 7);
  const shells = [
    {
      name: 'tank', centre: [16.5, 5, 16.5], min: 40,
      build(box) {
        disk(box, 16.5, 16.5, 6.4, 1, CONCRETE);
        for (let y = 2; y <= 8; y++) disk(box, 16.5, 16.5, 6.4, y, CONCRETE, true);
        disk(box, 16.5, 16.5, 6.4, 9, CONCRETE);
      },
      runs: [6.4, 5.4].map((r) => (pass) => brush.round(pass, [9, 1, 9, 24, 9, 24],
        { materials: CONCRETE, cx: 16.5, cz: 16.5, r })),
    },
    {
      // A drum with a smaller cap, each layer rounded on its own call.
      name: 'capped drum', centre: [16.5, 5, 16.5], min: 20,
      build(box) {
        disk(box, 16.5, 16.5, 3.8, 3, CONCRETE);
        for (let y = 4; y <= 5; y++) disk(box, 16.5, 16.5, 3.4, y, PALE, true);
        disk(box, 16.5, 16.5, 2.4, 6, RUST);
      },
      runs: [(pass) => [[3, 3, 3.8, CONCRETE], [4, 5, 3.4, PALE], [6, 6, 2.4, RUST]].reduce((n, [a, b, r, id]) => n
        + brush.round(pass, [12, a, 12, 21, b, 21], { materials: id, cx: 16.5, cz: 16.5, r }), 0)],
    },
    {
      name: 'cooling tower', centre: [16, 5, 16], min: 40,
      build(box) {
        disk(box, 16, 16, 7.4, 1, CONCRETE);
        for (let y = 2; y <= 10; y++) disk(box, 16, 16, taper(y), y, CONCRETE, true);
        disk(box, 16, 16, taper(10), 11, CONCRETE);
      },
      runs: [(pass) => brush.round(pass, [7, 2, 7, 25, 10, 25], { materials: CONCRETE, cx: 16, cz: 16, r: taper })],
    },
    {
      name: 'radome', centre: [16.5, 12, 16.5], min: 100,
      build(box) {
        for (let y = 2; y <= 22; y++) for (let z = 4; z <= 28; z++) for (let x = 4; x <= 28; x++) {
          const d = Math.hypot(x + 0.5 - 16.5, y + 0.5 - 12.5, z + 0.5 - 16.5);
          if (d <= 7.5 && d > 6.3) box(x, y, z, x, y, z, PALE);
        }
      },
      runs: [[7.5, 1], [7.5, 2], [6.6, 1]].map(([r, grain]) => (pass) => brush.round(pass, [8, 4, 8, 25, 21, 25],
        { materials: PALE, mode: 'sphere', cx: 16.5, cy: 12.5, cz: 16.5, r, grain })),
    },
    {
      name: 'quonset', centre: [16, 3, 16], min: 40,
      build(box) {
        box(10, 1, 8, 21, 1, 23, CONCRETE);
        for (let y = 2; y <= 9; y++) for (let x = 10; x <= 21; x++) {
          const d = Math.hypot((x + 0.5 - 16) / 6, (y + 0.5 - 2) / 7);
          if (d <= 1) box(x, y, 8, x, y, 23, METAL);
          if (d <= 0.78) box(x, y, 9, x, y, 22, AIR);
        }
      },
      runs: [(pass) => brush.round(pass, [10, 2, 8, 21, 9, 23],
        { materials: METAL, mode: 'barrel', axis: 'z', cx: 16, cy: 2, rx: 6, ry: 7 })],
    },
  ];
  for (const shell of shells) {
    assert.equal(leaks(grid(shell.build), new Map(), shell.centre), false, `${shell.name}: closed as built`);
    // The undersized radii would cut the wall open without the protected skin.
    for (const run of shell.runs) {
      const { world, puts } = apply(shell.build, run);
      assert.ok(puts.size >= shell.min, `${shell.name}: rounded ${puts.size} cells`);
      assert.equal(leaks(world, puts, shell.centre), false, `${shell.name}: no through-slit`);
    }
  }
  const dome = shells.find((shell) => shell.name === 'radome');
  const codes = (grain) => [...apply(dome.build, (pass) => brush.round(pass, [8, 4, 8, 25, 21, 25],
    { materials: PALE, mode: 'sphere', cx: 16.5, cy: 12.5, cz: 16.5, r: 7.5, grain })).puts.values()].map((s) => s.code);
  assert.deepEqual(codes(undefined), codes(2), 'a large surface defaults to 0.5 steps');
  assert.notDeepEqual(codes(1), codes(2));
  // A solid block is carved freely; a cell wholly outside keeps a sliver.
  const bale = apply((box) => box(6, 1, 6, 9, 2, 9, DUST_CRATE),
    (pass) => brush.round(pass, [6, 1, 6, 9, 2, 9], { materials: DUST_CRATE, cx: 8, cz: 8, r: 1 }));
  assert.ok(bale.at(6, 1, 6).fill > 0 && bale.at(6, 1, 6).fill <= 0.25, 'never emptied');
}

// --------------------------------------------------------------------- details
{
  const debris = apply((box) => box(6, 1, 6, 8, 1, 6, STONE), (pass) => brush.debrisPile(pass, [6, 1, 6, 8, 1, 6]));
  for (const shape of debris.puts.values()) every((ix, iy, iz) => {
    if (iy >= 2) assert.equal(sub(shape, ix, iy, iz), AIR, 'a pile is at most 0.5');
  });
  const build = (box) => {
    box(6, 1, 8, 12, 5, 8, STONE);
    box(8, 4, 7, 8, 4, 7, DUST_WOOD);
    box(20, 1, 8, 20, 8, 8, METAL);
  };
  const beam = apply(build, (pass) => brush.viga(pass, [8, 4, 7, 8, 4, 7], { materials: DUST_WOOD })).at(8, 4, 7);
  assert.deepEqual([beam.count, sub(beam, 1, 1, 3), sub(beam, 1, 1, 0), sub(beam, 0, 1, 3)], [12, DUST_WOOD, AIR, AIR]);
  const ladder = apply(build, (pass) => brush.ladderProfile(pass, [20, 1, 8, 20, 8, 8], { face: '-x' })).at(20, 3, 8);
  assert.deepEqual([sub(ladder, 0, 0, 0), sub(ladder, 0, 1, 1), sub(ladder, 1, 1, 1), sub(ladder, 2, 1, 1), sub(ladder, 0, 0, 1)],
    [METAL, METAL, AIR, AIR, AIR], 'stiles and rungs on the climbing face');
}

console.log('PASS shape brushes');
