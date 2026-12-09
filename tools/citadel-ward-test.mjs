// Citadel outer ward (shared/world/ward-citadel.js): dressed, but spawn anchors
// and power-up pads stay open, every one of them stays connected, no spawn point
// stands on a ward prop, the ward does not fall back to bare paving without
// cover, and bots still route through it.
import assert from 'node:assert/strict';
import { createMapState, getMapMeta, isSolidBlock, GROUND } from '../shared/worlddata.js';
import { findPowerupSites } from '../shared/powerup-sites.js';
import { SpawnSelector } from '../server/sim/spawn.js';
import { surfaceNavigation } from '../server/bot-surface-nav.js';
import * as BLOCKS from '../shared/world/blocks.js';

// The ward ground only looks natural: it breaks, mines and supports like the
// concrete it replaced.
for (const name of ['BAILEY_TURF', 'BAILEY_STRAW', 'BAILEY_EARTH', 'BAILEY_GRAVEL']) {
  for (const table of ['BLOCK_HP', 'BLOCK_HARDNESS', 'GRENADE_RESISTANCE', 'MINING_HITS', 'STRUCTURE_CLASS']) {
    assert.equal(BLOCKS[table][BLOCKS[name]], BLOCKS[table][BLOCKS.CONCRETE], `${name} ${table}`);
  }
  assert.equal(BLOCKS.STRUCTURE_GROUND.has(BLOCKS[name]), false, `${name} is not natural ground`);
}

const world = createMapState('citadel');
const meta = getMapMeta('citadel');
const { sx, sz } = world.dimensions;
const solid = (x, y, z) => x < 0 || z < 0 || x >= sx || z >= sz || isSolidBlock(world.getBlock(x, y, z));
const stand = (x, y, z) => solid(x, y - 1, z) && !solid(x, y, z) && !solid(x, y + 1, z);

const anchors = [meta.spawns.fun, meta.spawns.tdm.alpha, meta.spawns.tdm.bravo].flat()
  .map((s) => [Math.floor(s.x), Math.floor(s.z)]);
const pads = findPowerupSites(world, meta).map((s) => [Math.floor(s.x), Math.floor(s.z)]);
assert.equal(pads.length, 4, 'all four power-up pads stay open and exposed');
for (const [x, z] of [...anchors, ...pads]) {
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      for (let y = GROUND + 1; y <= GROUND + 2; y++) {
        assert.ok(!solid(x + dx, y, z + dz), `anchor ${x},${z} is crowded at ${x + dx},${y},${z + dz}`);
      }
    }
  }
}

// The server also spawns 3, 6 and 9 m around each anchor, up to two blocks up:
// none of those points may land on top of a crate stack, wagon or lean-to.
const selector = new SpawnSelector({ entities: new Map(), isEnemy: () => false, solidAt: solid, now: 0, dimensions: world.dimensions });
const props = new Set(['DUST_CRATE', 'DUST_PLASTER', 'TIMBER', 'WOOD', 'ROOF', 'TERRACOTTA_ROOF', 'COBBLE_WALL', 'BRICK']
  .map((name) => BLOCKS[name]));
for (const pool of [meta.spawns.fun, meta.spawns.tdm.alpha, meta.spawns.tdm.bravo]) {
  for (const { x, y, z } of selector.expand(pool)) {
    const below = world.getBlock(Math.floor(x), Math.floor(y) - 1, Math.floor(z));
    assert.ok(!props.has(below), `spawn point ${x},${Math.floor(y)},${z} stands on a ward prop`);
  }
}

// Walk (one block up, three down) from the first anchor.
const start = [anchors[0][0], GROUND + 1, anchors[0][1]];
const seen = new Map([[start.join(), start]]);
const queue = [start];
for (let i = 0; i < queue.length; i++) {
  const [x, y, z] = queue[i];
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    for (const dy of [0, 1, -1, -2, -3]) {
      if (!stand(x + dx, y + dy, z + dz)) continue;
      const cell = [x + dx, y + dy, z + dz];
      if (!seen.has(cell.join())) {
        seen.set(cell.join(), cell);
        queue.push(cell);
      }
      break;
    }
  }
}
const columns = new Set(queue.map(([x, , z]) => `${x},${z}`));
for (const [x, z] of [...anchors, ...pads]) assert.ok(columns.has(`${x},${z}`), `anchor ${x},${z} is cut off`);

const exposed = queue.filter(([x, y, z]) => {
  for (let dz = -4; dz <= 4; dz++) {
    for (let dx = -4; dx <= 4; dx++) {
      if (dx * dx + dz * dz <= 16 && (solid(x + dx, y, z + dz) || solid(x + dx, y + 1, z + dz))) return false;
    }
  }
  return true;
}).length / queue.length;
assert.ok(exposed < 0.2, `${(exposed * 100).toFixed(1)}% of the Citadel floor has no cover within 4 m`);

// Bots route on the surface graph: from every spawn anchor to both bomb sites,
// the raised Site B included, over nodes whose centre a body can stand on.
const nav = surfaceNavigation(world);
assert.ok(nav, 'Citadel bots use the surface graph');
for (const [x, z] of anchors) {
  for (const site of world.meta.sites) {
    const goal = { x: (site.minX + site.maxX + 1) / 2, y: site.y, z: (site.minZ + site.maxZ + 1) / 2 };
    const route = nav.route({ x: x + 0.5, y: GROUND + 1.02, z: z + 0.5 }, goal);
    assert.ok(route.reached && Math.abs(route.points.at(-1).y - site.y) <= 1, `no bot route from ${x},${z} to site ${site.id}`);
  }
}
for (let node = 0; node < nav.nodes; node++) {
  if (!nav.flags[node]) continue;
  const p = nav.nodePoint(node);
  assert.ok(Number.isFinite(nav.floorNear(p.x, p.z, Math.round(p.y), 1, 1)), `nav node inside a wall at ${p.x},${p.z}`);
}

console.log(`citadel ward ok: ${anchors.length} anchors open, connected and routed, ${(exposed * 100).toFixed(1)}% exposed`);
