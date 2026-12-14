// What the Conquest maps put on the ground sits on or above the smooth surface
// (docs/smooth-ground.md): authored spawns, flags, pads and event points, the
// runtime placements (extra spawns, Titanfall edges, bodies, drops, mortars)
// and the bots' standing cells, cover nodes, sight rays and hop probe.
//
//   node tools/smooth-placement-test.mjs
import assert from 'node:assert/strict';
import { createMapState } from '../shared/worlddata.js';
import { AIR, isSolidBlock, STONE } from '../shared/world/blocks.js';
import { PHYSICS, boxCollides, solidBelow } from '../shared/player-movement.js';
import { liftToGround, restOnGround } from '../shared/world/ground-field.js';
import { mapEventsFor } from '../shared/conquest-map-events.js';
import { raycastVoxels } from '../shared/raycast.js';
import { GameEngine } from '../server/game.js';
import { titanfallPlayArea, surfaceUnder } from '../server/sim/titanfall/play-area.js';
import { TitanBatteries } from '../server/sim/titanfall/batteries.js';
import { settleBodyY } from '../server/modes/conquest/roles.js';
import { MapEventController } from '../server/modes/conquest/map-events/controller.js';
import { surfaceNavigation } from '../server/bot-surface-nav.js';
import { VEHICLE_COLLIDERS } from '../shared/vehicle-collision.js';
import { CoverIndex } from '../server/bot-cover.js';
import { BotRecon } from '../server/bot-recon.js';
import { ConquestFpvBots } from '../server/bot-fpv.js';
import { canHopObstacle } from '../server/bot-locomotion.js';

const H = PHYSICS.halfW;

/** Gentle open slopes of smooth ground: body centres with four free cells over the 3x3 around them. */
function slopes(world, field, step = 11) {
  const out = [];
  for (let z = 80.5; z < field.sz - 80; z += step) {
    for (let x = 80.5; x < field.sx - 80; x += step) {
      const normal = field.normalAt(x, z);
      if (!normal || normal.y > 0.95 || normal.y < 0.8) continue;
      let open = true;
      for (let dx = -1; open && dx <= 1; dx++) {
        for (let dz = -1; open && dz <= 1; dz++) {
          const h = field.topY(Math.floor(x) + dx, Math.floor(z) + dz);
          if (h < 0) { open = false; break; }
          for (let y = h + 1; y <= h + 4; y++) open &&= world.getBlock(Math.floor(x) + dx, y, Math.floor(z) + dz) === AIR;
        }
      }
      if (open) out.push({ x, z, face: field.topY(Math.floor(x), Math.floor(z)) + 1,
        y: field.footprintY(x - H + 1e-4, z - H + 1e-4, x + H - 1e-4, z + H - 1e-4) });
    }
  }
  return out;
}

for (const id of ['frontier', 'redrock', 'fjord']) {
  const world = createMapState(id);
  const meta = world.meta;
  const engine = new GameEngine({ mode: 'conquest', world, mapMeta: meta });
  const field = world.groundField(), solidAt = engine.solidAt;
  const buried = (p, up = 0.05) => field.inGround(p.x, p.y + up, p.z);

  // Authored spawn pools: a clear body on a floor.
  const pools = [];
  for (const value of Object.values(meta.spawns)) {
    if (Array.isArray(value)) pools.push(value); else pools.push(...Object.values(value));
  }
  pools.push(...meta.conquest.flags.map((f) => f.spawns), ...Object.values(meta.conquest.bases).map((b) => b.spawns));
  let spawns = 0;
  for (const point of pools.flat()) {
    spawns++;
    assert.ok(!boxCollides(solidAt, point.x, point.y, point.z) && solidBelow(solidAt, point.x, point.y, point.z),
      `${id}: spawn ${point.x},${point.y},${point.z}`);
  }
  // The extra spawn ring of the small modes keeps its points on slopes.
  const fun = meta.spawns.fun ?? pools[0];
  const expanded = engine.spawnSelector.expand(fun);
  for (const point of expanded.slice(fun.length)) {
    assert.ok(!boxCollides(solidAt, point.x, point.y, point.z) && solidBelow(solidAt, point.x, point.y, point.z),
      `${id}: expanded spawn ${point.x},${point.y},${point.z}`);
  }

  // Fixed objects: nothing buried.
  const fixed = [...meta.conquest.flags, ...meta.conquest.flags.map((f) => f.cache), ...(meta.landmarks ?? []),
    ...meta.conquest.vehicleSpawns, ...meta.conquest.vehicleSpawns.flatMap((v) => [...(v.walkingRoute ?? []), ...(v.exitRoute ?? [])]),
    ...meta.conquest.airfields.flatMap((a) => [a.runway?.takeoffStart, a.runway?.takeoffEnd])].filter((p) => Number.isFinite(p?.y));
  const heads = [];
  for (const def of mapEventsFor(id)) {
    const site = def.tuning?.sites?.[id];
    fixed.push(...[site?.pump, site?.anchor, def.anchor?.[id] ?? def.anchor, ...(def.points ?? [])].filter((p) => Number.isFinite(p?.y)));
    heads.push(...(def.tuning?.levolution?.structure?.heads ?? []));
  }
  for (const point of fixed) assert.ok(!buried(point), `${id}: fixed object buried at ${point.x},${point.y},${point.z}`);
  // Bridgeheads are authored on block heights: the bots' hold task puts them on the surface.
  for (const head of heads) {
    const task = MapEventController.prototype.areaTask.call({ system: { engine } }, 'hold', head);
    assert.ok(!buried(task.point), `${id}: bridgehead task buried at ${head.x},${head.z}`);
  }

  // Runtime placements, on open slopes.
  const spots = slopes(world, field);
  assert.ok(spots.length > 60, `${id}: ${spots.length} test slopes`);
  const batteries = { titans: { engine } };
  for (const spot of spots) {
    // A body standing there stays there (death spot, ammo pouch, revive); one in the air comes down onto it.
    assert.equal(settleBodyY(spot, solidAt), spot.y, `${id}: standing body sinks at ${spot.x},${spot.z}`);
    const settled = settleBodyY({ ...spot, y: spot.y + 2.4 }, solidAt);
    assert.ok(Math.abs(settled - spot.y) < 1e-9, `${id}: falling body settles to ${settled} for ${spot.y}`);
    // Titanfall footing (spawns, grunts) and a dropped battery.
    assert.equal(surfaceUnder(world, spot.x, spot.face, spot.z), restOnGround(solidAt, spot.x, spot.face, spot.z, H));
    assert.ok(!boxCollides(solidAt, spot.x, surfaceUnder(world, spot.x, spot.face, spot.z), spot.z));
    const drop = TitanBatteries.prototype.groundBelow.call(batteries, spot.x, spot.y + 1.5, spot.z);
    assert.ok(Math.abs(drop - field.surfaceY(spot.x, spot.z)) < 1e-9, `${id}: battery at ${drop}`);
  }

  // A mortar lies on the slope, stays through a support check and goes with its block.
  const walker = 'mortar-man';
  engine.addClient(walker, 'Mortar');
  const p = engine.entities.get(walker);
  let mortar = null;
  for (const spot of spots) {
    Object.assign(p, { x: spot.x, y: spot.y, z: spot.z + 1.4, yaw: 0, grounded: true, state: 'alive', vehicleId: null });
    p.y = restOnGround(solidAt, p.x, field.topY(Math.floor(p.x), Math.floor(p.z)) + 1, p.z, H);
    engine.vehicles.mortars.readyAt.clear();
    const result = engine.vehicles.mortars.deploy(p);
    if (!result.ok) continue;
    mortar = engine.vehicles.vehicles.get(result.vehicleId);
    if (mortar.y > mortar.supportY + 0.1) break;
    engine.vehicles.mortars.remove(mortar);
    mortar = null;
  }
  assert.ok(mortar, `${id}: a mortar can be laid on a slope`);
  assert.equal(mortar.y, restOnGround(solidAt, mortar.x, mortar.supportY, mortar.z, VEHICLE_COLLIDERS.mortar.halfWidth), `${id}: on the surface`);
  engine.vehicles.mortars.advance(mortar);
  assert.ok(mortar.hp > 0 && engine.vehicles.vehicles.has(mortar.id), `${id}: the slope carries it`);
  const under = [Math.floor(mortar.x), mortar.supportY - 1, Math.floor(mortar.z)];
  world.setBlock(...under, AIR);
  mortar.supportRevision = null;
  engine.vehicles.mortars.advance(mortar);
  assert.ok(!(mortar.hp > 0), `${id}: lost with its block`);
  world.restoreCell(...under);

  // Bots: standing cells of the surface graph, once lifted onto the ground.
  const voxelAt = (x, y, z) => isSolidBlock(world.getBlock(x, y, z));
  const nav = surfaceNavigation(world);
  let walkable = 0, blocked = 0;
  for (let node = 0; node < nav.nodes; node++) {
    if (!(nav.flags[node] & 1)) continue;
    walkable++;
    const point = nav.nodePoint(node);
    if (boxCollides(voxelAt, point.x, point.y, point.z)) continue;
    if (boxCollides(solidAt, point.x, restOnGround(solidAt, point.x, point.y, point.z, H), point.z)) blocked++;
  }
  assert.ok(blocked <= walkable * 0.002, `${id}: ${blocked}/${walkable} nav cells blocked by the ground`);
  // A body up on a slope is on the same graph node as the block face under it.
  for (const spot of spots) {
    assert.equal(nav.nodeAt(spot, 1), nav.nodeAt({ x: spot.x, y: spot.face, z: spot.z }, 1), `${id}: node at ${spot.x},${spot.z}`);
  }

  // Cover, overwatch and armour spots stand on the surface.
  const cover = new CoverIndex(engine);
  let nodes = 0, sunk = 0;
  for (const flag of meta.conquest.flags) {
    const set = cover.build(flag);
    for (const node of [...set.cover, ...set.overwatch, ...set.armor]) {
      nodes++;
      if (buried(node, 0) || (boxCollides(solidAt, node.x, node.y, node.z) && !boxCollides(voxelAt, node.x, node.y - 0.02, node.z))) sunk++;
    }
  }
  assert.ok(nodes > 100 && sunk === 0, `${id}: ${sunk}/${nodes} tactical spots in the ground`);

  // Bot rays stop at the ground like the player's (sight, drone flight, gadget shots).
  const getters = [solidAt, cover.solidAt, new BotRecon(engine).solidAt, new ConquestFpvBots(engine, null).solidAt];
  for (const spot of spots.slice(0, 20)) {
    const surface = field.surfaceY(spot.x, spot.z);
    for (const getter of getters) {
      const hit = raycastVoxels(getter, spot.x, surface + 3, spot.z, 0, -1, 0, 6);
      assert.ok(hit && Math.abs(surface + 3 - hit.t - surface) < 0.02, `${id}: a bot ray ends under the surface`);
    }
  }

  // Walking up a slope asks for no hop; a block standing on flat ground still does.
  let uphill = 0;
  for (const spot of spots) {
    const n = field.normalAt(spot.x, spot.z), length = Math.hypot(n.x, n.z);
    const dx = -n.x / length, dz = -n.z / length;
    const input = { keys: { f: true }, yaw: Math.atan2(-dx, -dz) };
    // Only where the way ahead is more of the same open ground.
    let open = true;
    for (let s = 0.5; open && s <= 1.5; s += 0.5) {
      const x = Math.floor(spot.x + dx * s), z = Math.floor(spot.z + dz * s), h = field.topY(x, z);
      open = h >= 0 && Math.abs(h + 1 - spot.face) <= 2 && [1, 2, 3, 4].every((k) => world.getBlock(x, h + k, z) === AIR);
    }
    if (!open) continue;
    uphill++;
    assert.equal(canHopObstacle(solidAt, { x: spot.x, y: spot.y, z: spot.z }, input), false,
      `${id}: a hop on the open slope at ${spot.x},${spot.z}`);
  }
  assert.ok(uphill > 40, `${id}: ${uphill} uphill probes`);
  const flatSpot = findFlat(world, field);
  const wall = [-1, 0, 1].map((dx) => [flatSpot.x + dx, flatSpot.y, flatSpot.z - 1]);
  for (const cell of wall) world.setBlock(...cell, STONE);
  assert.equal(canHopObstacle(solidAt, { x: flatSpot.x + 0.5, y: flatSpot.y, z: flatSpot.z + 0.7 }, { keys: { f: true }, yaw: 0 }), true,
    `${id}: a block on the ground is hopped`);
  for (const cell of wall) world.restoreCell(...cell);

  // Titanfall's Frontier edges.
  let titanfall = '';
  if (id === 'frontier') {
    const area = titanfallPlayArea(meta, world);
    for (const point of [...area.spawns.alpha, ...area.spawns.bravo]) {
      assert.ok(!boxCollides(solidAt, point.x, point.y, point.z) && solidBelow(solidAt, point.x, point.y, point.z),
        `titanfall spawn ${point.x},${point.y},${point.z}`);
    }
    assert.ok(area.spawns.alpha.length === 16 && area.spawns.bravo.length === 16);
    titanfall = ', 32 titanfall edge spawns';
  }
  assert.ok(liftToGround(solidAt, spots[0].x, spots[0].z, spots[0].face) > spots[0].face - 1e-9);
  console.log(`smooth placement ${id}: ${spawns} spawns (+${expanded.length - fun.length} ring), ${fixed.length} fixed objects, `
    + `${heads.length} bridgeheads, ${spots.length} slopes, nav ${blocked}/${walkable} blocked, ${nodes} tactical spots, `
    + `${uphill} uphill probes${titanfall}, passed`);
}

/** The middle of a flat open patch of smooth ground: {x, y, z} with y the standing height. */
function findFlat(world, field) {
  for (let z = 100; z < field.sz - 100; z += 3) {
    for (let x = 100; x < field.sx - 100; x += 3) {
      const h = field.topY(x, z);
      if (h < 0) continue;
      let flat = true;
      for (let dx = -2; flat && dx <= 3; dx++) {
        for (let dz = -3; flat && dz <= 2; dz++) {
          flat = field.surfaceY(x + dx, z + dz) === h + 1
            && [1, 2, 3, 4].every((k) => world.getBlock(x + dx, h + k, z + dz) === AIR);
        }
      }
      if (flat) return { x, y: h + 1, z };
    }
  }
  assert.fail('no flat open smooth patch');
}
