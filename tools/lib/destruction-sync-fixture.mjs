// Test-only IPC controls. The real room, structural simulation, map encoders
// and WebSocket writer own everything the observing clients receive.
import { damageBlock, destroyBlockDirect } from '../../server/sim/combat.js';
import { AIR, BLOCK_HP, PLANK } from '../../shared/world/blocks.js';
import { raycastVoxels } from '../../shared/raycast.js';
import { serveEngineCommands } from './engine-fixture.mjs';

// Flat, unobstructed ground on the two production maps.
const plots = { foundry: [49, 15, 71], frontier: [28, 37, 155] };
let probe, authored;

function put(engine, x, y, z) {
  engine.world.setBlock(x, y, z, PLANK);
  engine.pushBlockDelta(x, y, z, PLANK);
}

function cell(world, x, y, z) {
  const { sx, sz } = world.dimensions;
  return { x, y, z, i: (y * sz + z) * sx + x, v: world.getBlock(x, y, z), s: world.shapeAt(x, y, z)?.code ?? null };
}

function readCell(world, i) {
  const { sx, sz } = world.dimensions;
  return cell(world, i % sx, Math.floor(i / (sx * sz)), Math.floor(i / sx) % sz);
}

function blocked(engine) {
  const { x, y, z } = probe;
  return !!raycastVoxels(engine.solidAt, x - 0.25, y + 0.375, z + 0.375, 1, 0, 0, 1.5);
}

serveEngineCommands({
  cutMast(engine) {
    // Let the server resolve flight, the hit on the Juniper Post steel
    // post and the falling sign's contacts with the fuel canopy.
    if (engine.mode.mode !== 'conquest' || engine.world.mapId !== 'redrock' ||
        !engine.world.matchesTemplate()) throw new Error('Expected pristine Redrock Canyon');
    const round = engine.projectiles.launchVehicleProjectile({ id: 'sapper', team: 'alpha' }, {
      weapon: 'tankAP', origin: [578.5, 34.5, 404.5], dir: [-1, 0, 0], vehicleId: 'test-tank',
    }, engine.contexts.projectiles);
    if (!round) throw new Error('Expected tank projectile');
    return true;
  },
  stage(engine) {
    const world = engine.world;
    if (!world.fineDamage) throw new Error('Production map lacks fine damage');
    const [x, y, z] = plots[world.mapId];
    if (world.getBlock(x + 5, y, z) !== AIR) throw new Error('Expected a clear cell');
    // A one-column platform and a separate block for same-material changes.
    for (let dy = 0; dy < 4; dy++) put(engine, x, y + dy, z);
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) put(engine, x + dx, y + 4, z + dz);
    put(engine, x + 5, y, z);
    probe = cell(world, x + 5, y, z);
    authored = null;
    for (const [i, shape] of world.shapeEntries()) {
      if (shape.material !== PLANK || shape.count < 32) continue;
      const current = readCell(world, i);
      if (current.v === PLANK) { authored = current; break; }
    }
    return { probe, authored, blocked: blocked(engine) };
  },
  scratch(engine) {
    const { x, y, z } = probe;
    damageBlock(x, y, z, PLANK, 1, engine.contexts.combat);
    return blocked(engine);
  },
  carve(engine) {
    const { x, y, z } = probe;
    const ctx = engine.contexts.combat;
    damageBlock(x, y, z, PLANK, BLOCK_HP[PLANK] * 0.25, ctx, null, { sub: [0, 1, 1], mat: PLANK, d: [1, 0, 0] });
    if (authored) damageBlock(authored.x, authored.y, authored.z, PLANK, 3, ctx);
    return { probe: readCell(engine.world, probe.i), authored: authored && readCell(engine.world, authored.i),
      blocked: blocked(engine) };
  },
  cut(engine) {
    const [x, y, z] = plots[engine.world.mapId];
    destroyBlockDirect(x, y + 1, z, null, engine.contexts.combat, null);
    return true;
  },
  state(engine) {
    if (!engine.structure.idle) return { now: engine.now, idle: false };
    return { now: engine.now, idle: true, cells: Array.from(engine.changedBlocks, i => readCell(engine.world, i)),
      rubble: engine.structure.stats.rubble, sweptBreaks: engine.structure.stats.sweptBreaks, shapes: engine.world.shapeMap.size };
  },
  repair(engine) {
    put(engine, probe.x, probe.y, probe.z);
    if (authored) put(engine, authored.x, authored.y, authored.z);
    return blocked(engine);
  },
  reset(engine) {
    engine.restoreWorld();
    return { restored: engine.world.matchesTemplate(), shapes: engine.world.shapeMap.size };
  },
});

await import('../../server/index.js');
