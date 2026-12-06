// Conquest gadgets and map event edits on shaped cells (docs/voxel-shapes.md):
// AT mines and beacons refuse them; crates, sensors, mortars and parachutes use
// the real surface or refuse; a gadget goes with the sub-voxels it stands on;
// staged edits compare the shape as well as the id.
import assert from 'node:assert/strict';
import { GameEngine } from '../server/game.js';
import { FlagCaches } from '../server/modes/conquest/flag-caches.js';
import { StagedEdits, planBoxEdit } from '../server/modes/conquest/map-events/staged-edits.js';
import { placeAtMine } from '../shared/at-mine-rules.js';
import { groundClearance } from '../shared/parachute.js';
import { placeBeacon } from '../shared/recon-gadgets.js';
import { STONE } from '../shared/world/blocks.js';
import { createStateApi } from '../shared/world/state.js';
import { shapeFromBoxes } from '../shared/world/voxel-shapes.js';

const SX = 128, SY = 24, SZ = 128;
// A quarter slab, four steps rising along +x, a post in the cell's first corner,
// the half of the slab at high z, and a slab with its middle cut out.
const SLAB = shapeFromBoxes([[0, 0, 0, 4, 1, 4, STONE]]);
const STAIR = shapeFromBoxes([0, 1, 2, 3].map(i => [i, 0, 0, i + 1, i + 1, 4, STONE]));
const POST = shapeFromBoxes([[0, 0, 0, 1, 4, 1, STONE]]);
const BACK = shapeFromBoxes([[0, 0, 2, 4, 1, 4, STONE]]);
const HOLLOW = shapeFromBoxes([[0, 0, 0, 4, 1, 4, STONE], [1, 0, 1, 3, 1, 3, 0]]);

// A stone floor two cells deep: feet on it are at y = 2.
const blocks = new Uint8Array(SX * SY * SZ);
blocks.fill(STONE, 0, SX * SZ * 2);
const world = createStateApi(blocks, new Int16Array(SX * SZ), [{ x: 8.5, y: 2, z: 8.5 }], 'foundry', null, { sx: SX, sy: SY, sz: SZ });
/** A block standing on the floor at (x, 2, z), shaped. */
const put = (x, z, shape, y = 2) => assert(world.setShape(x, y, z, shape));

const spawn = (x, z) => ({ x: x + 0.5, y: 2, z: z + 0.5 });
const game = new GameEngine({ mode: 'conquest', world, broadcast() {}, mapMeta: {
  id: 'frontier', dimensions: world.dimensions,
  spawns: { conquest: { alpha: [spawn(8, 8)], bravo: [spawn(120, 120)] } },
  conquest: { flags: [], bases: {}, vehicleSpawns: [] },
} });
const policy = game.mode.policy;
for (const id of ['support', 'enemy']) game.addClient(id, id);
const p = game.entities.get('support');
game.step(1000 / 60);
assert.equal(policy.phase, 'live');
/** The soldier at the middle of cell (x, z), feet at y, facing -z. */
const stand = (x, z, y = 2) => Object.assign(p, { x: x + 0.5, y, z: z + 0.5, yaw: 0, vx: 0, vy: 0, vz: 0, grounded: true,
  vehicleId: null, state: 'alive' });
const solidAt = game.solidAt;

// AT mines and beacons: whole floor only, aimed or dropped ahead.
{
  put(20, 19, SLAB);
  const aim = (x, z) => ({ x: x + 0.5, eyeY: 3.6, z: z + 0.5, dir: { x: 0, y: -1.5, z: -1.1 } });
  assert.equal(placeAtMine(aim(20, 20), solidAt), null, 'no mine on a shaped cell');
  assert.equal(placeBeacon(aim(20, 20), solidAt), null, 'no beacon either');
  assert.equal(placeAtMine({ ...aim(20, 20), dir: { x: 0, y: 0, z: -1 } }, solidAt), null, 'nor dropped onto one');
  assert.equal(placeAtMine(aim(24, 20), solidAt).y, 2.06, 'the whole floor beside it takes one');
}

// Parachute: the air below ends on the real surface, thin parts only where they are.
{
  put(30, 30, SLAB);
  put(31, 30, POST);
  assert.equal(groundClearance(solidAt, null, 30.5, 12, 30.5), 12 - 2.25);
  assert.equal(groundClearance(solidAt, null, 31.1, 12, 30.1), 12 - 3, 'on the post');
  assert.equal(groundClearance(solidAt, null, 31.6, 12, 30.6), 12 - 2, 'past the post');
  assert.equal(groundClearance(solidAt, null, 30.5, 2.25, 30.5), 0, 'standing on the slab');
  assert.equal(groundClearance(solidAt, null, 40.5, 12, 30.5), 10, 'whole floor as before');
  assert.equal(groundClearance(solidAt, (x, y) => y === 5, 30.5, 12, 30.5), 6, 'water still counts');
}

// Supply crates: on the real top, refused where a higher part is in the way, gone with their support.
{
  const crates = policy.supplyCrates;
  policy.roles.applyLoadout(p, 'support', 0, 0);
  const place = () => { crates.readyAt.clear(); return crates.place(p); };
  for (let x = 49; x <= 51; x++) for (let z = 38; z <= 40; z++) put(x, z, SLAB);
  stand(50, 40, 2.25);
  const onSlab = place();
  assert(onSlab, 'placed from a slab onto a slab');
  assert.deepEqual([onSlab.y, onSlab.mount], [2.25, [50, 2, 39]]);
  put(60, 39, STAIR);
  stand(60, 40);
  assert.equal(place(), null, 'a stair has no room for the box');
  put(70, 39, POST);
  stand(70, 40);
  assert.equal(place()?.y ?? 'refused', 'refused', 'a post inside the box');
  stand(50, 40, 2.25);
  const crate = place();
  crates.tick();
  assert(crates.crates.has(crate.id));
  // The crate stands near the low-z edge of its cell: carve that half away.
  put(50, 39, BACK);
  crates.tick();
  assert(!crates.crates.has(crate.id), 'the part it stood on is gone');
}

// A sensor still in the air drops to the real surface; a flag cache needs matter under it.
{
  const recon = policy.reconGadgets;
  assert(recon.deploySensor({ ownerId: p.id, x: 30.5, y: 6, z: 30.5 }));
  assert.equal([...recon.sensors.values()].at(-1).y, 2.25);
  const caches = new FlagCaches({ engine: { world } });
  const cache = { x: 80.5, y: 2.02, z: 80.5 };
  assert.equal(caches.floorStands(cache), true);
  put(80, 80, SLAB, 1);
  assert.equal(caches.floorStands(cache), true, 'a part under the centre holds it');
  put(80, 80, HOLLOW, 1);
  assert.equal(caches.floorStands(cache), false);
}

// Mortars: hulls read whole cells, so the baseplate needs the full floor height.
{
  const mortars = game.vehicles.mortars;
  const deploy = () => { mortars.readyAt.clear(); return mortars.deploy(p); };
  for (let z = 88; z <= 89; z++) for (let x = 89; x <= 91; x++) put(x, z, SLAB);
  stand(90, 90);
  assert.equal(deploy().reason, 'ground', 'not hanging over a slab');
  put(100, 90, SLAB);
  stand(100, 90, 2.25);
  const placed = deploy();
  assert.equal(placed.ok, true, 'from a slab onto the whole floor ahead: the wall ray sees the shape');
  game.vehicles.exit(p);
  const mortar = mortars.mortarOf(p.id);
  mortars.advance(mortar);
  assert(mortar.hp > 0);
  put(Math.floor(mortar.x), Math.floor(mortar.z), SLAB, 1);
  game.pushShapeDelta(Math.floor(mortar.x), 1, Math.floor(mortar.z));
  mortars.advance(mortar);
  assert.equal(mortar.hp > 0, false, 'lost with the floor under it');
}

// Staged edits write whole cells: a shaped cell of the target id still changes.
{
  put(110, 20, SLAB);
  const box = { x0: 109, x1: 111, y0: 2, y1: 2, z0: 20, z1: 20 };
  world.setBlock(111, 2, 20, STONE);
  assert.deepEqual([...planBoxEdit(world, box, { from: b => b === STONE, to: STONE })], [110, 2, 20, STONE]);
  const edits = new StagedEdits({ engine: game }, { cellsPerTick: 1 });
  game.tickBlocks.length = 0;
  edits.enqueue({ cells: [111, 2, 20, STONE, 110, 2, 20, STONE] });
  assert.equal(edits.tick(), 1, 'the whole cell costs no budget, the shaped one is written');
  assert.equal(world.shapeAt(110, 2, 20), null);
  assert.equal(world.getBlock(110, 2, 20), STONE);
  const { sx, sz } = world.dimensions;
  assert.deepEqual(game.tickBlocks, [{ i: (2 * sz + 20) * sx + 110, v: STONE }], 'a delta without a shape');
}

console.log('conquest shapes gadget test: ok');
