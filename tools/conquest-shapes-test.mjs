// The Conquest shape pass (shared/world/shape-pass.js, docs/voxel-shapes.md
// "Authoring"): shaped cells keep the coarse map, obey the authoring rules and
// caps, never make a doorway or entrance flight harder to walk, never trap a
// body that can get away from the unshaped cell, and leave the bot graph as it
// is. Run: node tools/conquest-shapes-test.mjs [--map frontier|redrock] [--site name]
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { fnv1a } from './lib/assert.mjs';
import { createMapState } from '../shared/worlddata.js';
import { createStateApi } from '../shared/world/state.js';
import { FLUID_BLOCKS, GLASS, STONE, isSolidBlock } from '../shared/world/blocks.js';
import { shapeFromBoxes, shapeHasMaterial, solidFrom, fullShape } from '../shared/world/voxel-shapes.js';
import { MAP_SHAPED_HEADER_BYTES, MAP_SHAPED_VERSION } from '../shared/world/serialize.js';
import { SHAPE_CAPS, createShapePass, shapeCapsFor } from '../shared/world/shape-pass.js';
import { generateFrontierV2Into } from '../shared/world/frontier-sites/generate.js';
import { generateRedrockInto } from '../shared/world/redrock-sites/generate.js';
import { generateFjordInto } from '../shared/world/fjord-sites/generate.js';
import { frontierTerrain } from '../shared/world/frontier-terrain.js';
import { redrockTerrain } from '../shared/world/redrock-terrain.js';
import { fjordTerrain } from '../shared/world/fjord-terrain.js';
import { RADAR_SITES } from '../shared/map-events/radar.js';
import { WEIR } from '../shared/map-events/weir.js';
import { PHYSICS, boxCollides, solidBelow } from '../shared/player-movement.js';
import { PlayerEntity } from '../server/sim/player.js';
import { stepMovement } from '../server/sim/movement.js';
import { SurfaceNav } from '../server/bot-surface-nav.js';

const MAPS = {
  frontier: { generate: generateFrontierV2Into, terrain: frontierTerrain, fnv: '2d3a3f6b', bytes: 2018094 },
  redrock: { generate: generateRedrockInto, terrain: redrockTerrain, fnv: '7c47d30e', bytes: 1565649 },
  fjord: { generate: generateFjordInto, terrain: fjordTerrain, fnv: 'a50d2128', bytes: 4689579 },
};
const TICK = 1 / 60;

const { values: args } = parseArgs({ options: { map: { type: 'string' }, site: { type: 'string' } } });
const mapIds = args.map ? [args.map] : Object.keys(MAPS);
assert.ok(mapIds.every((id) => MAPS[id]), `unknown map ${args.map}`);

const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };
let sitesSeen = 0;

/** What walking needs of a world. */
function view(world) {
  return {
    world,
    meta: world.meta,
    solidAt: solidFrom(world.getBlock),
    fluidAt: (x, y, z) => FLUID_BLOCKS.has(world.getBlock(x, y, z)),
  };
}

/** A live body with the server's movement step. */
function body(w, at) {
  const p = Object.assign(new PlayerEntity('walker', 'Walker', at, false, w.world.dimensions), at, { grounded: true, deployT: 0 });
  p.input = { yaw: 0, pitch: 0, keys: {} };
  const ctx = { solidAt: w.solidAt, fluidAt: w.fluidAt, mapMeta: w.meta, now: 0, onFall: () => { p.fell = true; } };
  let stalled = 0;
  return {
    p,
    /** One tick; `yaw` null stands still. A walker that stops getting on hops. */
    step(yaw) {
      const walking = yaw !== null;
      if (walking) p.input.yaw = yaw;
      const jump = walking && stalled >= 12 && p.grounded;
      if (jump) stalled = 0;
      p.input.keys = { f: walking, jump };
      const x = p.x, z = p.z;
      ctx.now += 1000 * TICK;
      stepMovement(p, TICK, ctx);
      stalled = walking && Math.hypot(p.x - x, p.z - z) < PHYSICS.walk * TICK * 0.3 ? stalled + 1 : 0;
    },
  };
}

/** Walk from `from` through the doorway until a metre inside it, at floor height. */
function enters(w, door, from, seconds) {
  const walker = body(w, from), { p } = walker;
  const goalX = door.x + 0.5 - door.nx * 1.5, goalZ = door.z + 0.5 - door.nz * 1.5;
  for (let i = 0; i < seconds / TICK && !p.fell; i++) {
    const depth = (p.x - door.x - 0.5) * -door.nx + (p.z - door.z - 0.5) * -door.nz;
    // On smooth ground the floor is the surface over the floor block.
    const floor = w.solidAt.groundField?.()?.groundY(p.x, p.z, door.floorY + 1) ?? door.floorY + 1;
    if (depth >= 1 && Math.abs(p.y - floor) <= 0.75) return true;
    walker.step(Math.atan2(-(goalX - p.x), -(goalZ - p.z)));
  }
  return false;
}

/**
 * Feet position nearest height `hint` where a whole body stands clear of every
 * coarse block (a start inside a block would be the walk's own fault), or null.
 */
function standAt(solid, x, z, hint) {
  for (const dy of [0, -1, 1, -2, 2, -3, 3]) {
    const y = hint + dy + 0.02;
    if (!boxCollides(solid, x, y, z) && solidBelow(solid, x, y, z)) return { x, y, z };
  }
  return null;
}

/** Doorway and entrance-flight walks of the buildings (from the coarse map, so the same on both worlds). */
function walkCases(kit, getBlock) {
  const doors = [], flights = [];
  // A bare predicate: whole cells, whatever the world it came from holds.
  const solid = (x, y, z) => isSolidBlock(getBlock(x, y, z));
  for (const b of kit.features.filter((f) => f.kind === 'building' && f.enterable && !f.open)) {
    const ring = [];
    for (let x = b.minX; x <= b.maxX; x++) ring.push([x, b.minZ, 0, -1], [x, b.maxZ, 0, 1]);
    for (let z = b.minZ + 1; z < b.maxZ; z++) ring.push([b.minX, z, -1, 0], [b.maxX, z, 1, 0]);
    for (const [x, z, nx, nz] of ring) {
      const f = b.floorY;
      if (solid(x, f + 1, z) || solid(x, f + 2, z) || !solid(x, f, z)) continue;
      const from = standAt(solid, x + 0.5 + nx * 1.5, z + 0.5 + nz * 1.5, f + 1);
      if (from) doors.push({ x, z, nx, nz, floorY: f, from, seconds: 3 });
    }
  }
  for (const e of kit.features.filter((f) => f.kind === 'entrance')) {
    const from = standAt(solid, e.x + 0.5 + e.nx * (e.steps + 1.5), e.z + 0.5 + e.nz * (e.steps + 1.5), e.floorY - e.steps + 1);
    if (from) flights.push({ ...e, from, seconds: 3 + e.steps * 0.8 });
  }
  return { doors, flights };
}

/**
 * Drop a body onto the cell: 'none' when nothing of it can be stood on,
 * 'free' when the body then gets 1.2 m away in some direction, else 'trapped'.
 */
function dropOn(w, x, y, z) {
  const at = { x: x + 0.5, y: y + 1.02, z: z + 0.5 };
  if (boxCollides(w.solidAt, at.x, at.y, at.z)) return 'none';
  const drop = body(w, at);
  drop.p.grounded = false;
  for (let i = 0; i < 60 && !drop.p.grounded && !drop.p.fell; i++) drop.step(null);
  const { x: restX, y: restY, z: restZ } = drop.p;
  if (!drop.p.grounded || restY < y - 0.01) return 'none';
  for (let turn = 0; turn < 8; turn++) {
    const walker = body(w, { x: restX, y: restY, z: restZ }), { p } = walker;
    for (let i = 0; i < 90; i++) {
      walker.step(turn * Math.PI / 4);
      if (p.fell || Math.hypot(p.x - restX, p.z - restZ) >= 1.2) return 'free';
    }
  }
  return 'trapped';
}

/** The pass's own answers on this map, with or without any site writing yet. */
function ruleCases(mapId, world, blocks, kit) {
  const { dimensions } = world;
  const { sx, sz } = dimensions;
  const pass = createShapePass({ world, blocks, dimensions, mapId, features: kit.features });
  const at = (x, y, z) => blocks[(y * sz + z) * sx + x];
  const slab = (id) => shapeFromBoxes([[0, 0, 0, 4, 2, 4, id]]);
  const why = (x, y, z) => pass.refusal(x, y, z, slab(isSolidBlock(at(x, y, z)) ? at(x, y, z) : STONE));
  const refused = (label, cell, ...reasons) => {
    const got = cell ? why(...cell) : 'no such cell';
    check(reasons.includes(got), `${mapId} rule ${label} at ${cell}: ${got}, expected ${reasons.join(' or ')}`);
  };
  const first = (x, z, from, to) => {
    for (let y = from; y <= to; y++) if (isSolidBlock(at(x, y, z))) return [x, y, z];
    return null;
  };
  const terrain = MAPS[mapId].terrain();
  const groundCell = (x, z) => [x, terrain.heights[z * sx + x], z];
  const skyY = dimensions.sy - 5;
  refused('bedrock layer', [200, 0, 200], 'outside');
  refused('air', [200, skyY, 200], 'air');
  refused('open ground', groundCell(200, 130), 'natural', 'rock', 'road');
  check(pass.refusal(200, 5, 200, slab(GLASS)) === 'material', `${mapId} a shape without the cell's block id is refused`);
  check(pass.refusal(200, 5, 200, null) === 'empty', `${mapId} an empty shape is refused`);
  for (const site of Object.values(RADAR_SITES).filter((s) => s.map === mapId)) {
    const { x, y, z } = site.mount;
    refused(`radar mount ${site.flag}`, [Math.floor(x), Math.floor(y) - 1, Math.floor(z)],
      'radar', 'natural', 'ladder', 'bridge', 'air');
  }
  if (mapId === 'fjord') {
    refused('Koldvik runway', [52, 42, 512], 'airfield', 'natural');
    refused('Valkyrie Viaduct deck', [512, 36, 236], 'bridge', 'flag', 'spawn', 'natural');
    refused('fjord boat-lane', [512, 22, 236], 'air', 'water', 'airfield', 'bridge');
  } else {
    // HQ runway strip & helipad floor stay protected ('airfield'), while HQ hangar walls/roof (y >= 37) may be shaped.
    refused('HQ runway', [44, 36, 384], 'airfield', 'natural');
    refused('HQ helipad', [112, 36, 300], 'airfield', 'natural');
    let hangar = null;
    for (let x = 70; x <= 106 && !hangar; x++) for (let z = 228; z <= 262 && !hangar; z++) hangar = first(x, z, 39, 45);
    check(hangar && why(...hangar) === null, `${mapId} rule HQ hangar wall at ${hangar}: ${hangar ? why(...hangar) : 'missing'}, expected accepted (null)`);
    if (mapId === 'frontier') {
      refused('Iron Bridge deck', [384, 25, 383], 'bridge', 'natural', 'flag', 'spawn');
      refused('sluice gate leaf', [WEIR.bays[0].x0, WEIR.shutTopY, WEIR.gateZ], 'gate', 'water');
    } else {
      refused('dam crest road', [384, 33, 383], 'bridge');
      refused('radar head column', first(564, 249, 34, 45), 'radar');
    }
  }
  // Something built is accepted, written with its id, and given back as a block.
  let wall = null;
  for (const b of kit.features.filter((f) => f.kind === 'building' && f.enterable && !f.open)) {
    for (let x = b.minX; x <= b.maxX && !wall; x++) {
      for (let y = b.floorY + 2; y <= b.floorY + 3 && !wall; y++) {
        if (isSolidBlock(at(x, y, b.minZ)) && why(x, y, b.minZ) === null) wall = [x, y, b.minZ];
      }
    }
    if (wall) break;
  }
  check(!!wall, `${mapId}: no building wall cell is accepted`);
  if (!wall) return;
  const id = at(...wall), shape = slab(id), count = pass.count;
  check(pass.put(...wall, shape) && pass.count === count + 1 && pass.distinct === 1
    && world.shapeAt(...wall)?.code === shape.code && at(...wall) === id, `${mapId}: put keeps the block id`);
  check(pass.put(...wall, fullShape(id)) && pass.count === count && pass.distinct === 0
    && world.shapeAt(...wall) === null && at(...wall) === id, `${mapId}: a full shape gives the block back`);
  const refusedBefore = pass.refused;
  check(!pass.put(...wall, fullShape(id)) && pass.refused === refusedBefore, `${mapId}: an unchanged block is no refusal`);
  check(!pass.put(200, skyY, 200, shape) && pass.refused === refusedBefore + 1, `${mapId}: refusals are counted`);
}

for (const mapId of mapIds) {
  const started = performance.now();
  const map = MAPS[mapId];
  const shaped = createMapState(mapId);
  const { sx, sy, sz } = shaped.dimensions;
  const layer = sx * sz;

  // The coarse map is today's, shaped or not.
  const bytes = shaped.serializeWorld();
  const base = bytes[2] === MAP_SHAPED_VERSION ? bytes.subarray(MAP_SHAPED_HEADER_BYTES,
    MAP_SHAPED_HEADER_BYTES + new DataView(bytes.buffer, bytes.byteOffset).getUint32(5, true)) : bytes;
  check(base.length === map.bytes && base[2] === 2 && fnv1a(base) === map.fnv,
    `${mapId}: coarse V2 base is ${base.length} bytes / ${fnv1a(base)}, pinned ${map.bytes} / ${map.fnv}`);
  check((bytes[2] === MAP_SHAPED_VERSION) === shaped.hasShapes, `${mapId}: V4 exactly when shaped`);
  const plain = createMapState(mapId, base);

  // A second run of the generator for its features and per-site shape report.
  const blocks = new Uint8Array(sx * sy * sz), heights = new Int16Array(layer);
  const rerun = createStateApi(blocks, heights, null, mapId);
  const kit = map.generate(rerun, blocks, heights);
  const report = kit.shapes;
  check(report.count === shaped.shapeCount, `${mapId}: ${shaped.shapeCount} shaped cells, the pass wrote ${report.count}`);

  const names = Object.keys(report.sites).filter((name) => !args.site || name === args.site);
  sitesSeen += names.length;
  if (!names.length) continue;
  const siteBoxes = names.map((name) => report.sites[name].box);
  const picked = (x, z) => !args.site || siteBoxes.some((b) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1);

  // Rules, boxes and caps of every shaped cell.
  const caps = shapeCapsFor(mapId);
  const rules = createShapePass({ world: rerun, blocks, dimensions: shaped.dimensions, mapId, features: kit.features });
  const entries = new Map(shaped.shapeEntries());
  const broken = [], cells = [];
  for (const name of names) {
    const { box, cells: own } = report.sites[name];
    check(own.length <= caps.site, `${mapId} ${name}: ${own.length} cells, cap ${caps.site}`);
    for (const i of own) {
      const x = i % sx, z = (i % layer) / sx | 0, y = i / layer | 0, shape = entries.get(i);
      cells.push([x, y, z]);
      if (!shape) { broken.push(`${name} ${x},${y},${z}: shape lost`); continue; }
      const why = !shapeHasMaterial(shape, shaped.getBlock(x, y, z)) ? 'material' : rules.refusal(x, y, z, shape);
      if (why) broken.push(`${name} ${x},${y},${z}: ${why}`);
      if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1 || z < box.z0 || z > box.z1) {
        broken.push(`${name} ${x},${y},${z}: outside the site BOX`);
      }
    }
  }
  check(!broken.length, `${mapId}: ${broken.length} cells break the rules, e.g. ${broken.slice(0, 8).join('; ')}`);
  const distinct = new Set([...entries.values()].map((s) => s.code)).size;
  check(shaped.shapeCount <= caps.map, `${mapId}: ${shaped.shapeCount} cells, cap ${caps.map}`);
  check(distinct <= caps.distinct, `${mapId}: ${distinct} distinct shapes, cap ${caps.distinct}`);

  // Walking in: at least as often as on the unshaped map.
  const fine = view(shaped), coarse = view(plain);
  const walks = walkCases(kit, plain.getBlock);
  const counts = {};
  for (const [kind, list] of Object.entries(walks)) {
    const chosen = list.filter((d) => picked(d.x, d.z));
    let before = 0, after = 0;
    const lost = [];
    for (const door of chosen) {
      const was = enters(coarse, door, door.from, door.seconds), is = enters(fine, door, door.from, door.seconds);
      before += was;
      after += is;
      if (was && !is) lost.push(`${door.x},${door.floorY},${door.z}`);
    }
    counts[kind] = `${after}/${before} of ${chosen.length}`;
    check(after >= before, `${mapId} ${kind}: ${after} walks succeed, unshaped ${before}; lost ${lost.slice(0, 8).join(' ')}`);
  }
  if (!args.site) {
    check(walks.doors.length > 0 && walks.doors.some((d) => enters(coarse, d, d.from, d.seconds)), `${mapId}: no doorway walk works`);
  }

  // No body is trapped where the full cell would let it go.
  let standable = 0;
  const trapped = [];
  for (const [x, y, z] of cells) {
    const result = dropOn(fine, x, y, z);
    if (result === 'none') continue;
    standable++;
    if (result === 'trapped' && dropOn(coarse, x, y, z) !== 'trapped') trapped.push(`${x},${y},${z}`);
  }
  check(!trapped.length, `${mapId}: ${trapped.length} shaped tops trap a body, e.g. ${trapped.slice(0, 8).join(' ')}`);

  // The bot graph is the unshaped one.
  const graphs = [shaped, plain].map((world) => new SurfaceNav(world, shaped.meta.navigation).build());
  for (const key of ['height', 'flags', 'edges', 'component']) {
    const [a, b] = graphs.map((g) => g[key]);
    check(a.length === b.length && a.every((v, i) => v === b[i]), `${mapId}: bot graph ${key} differs`);
  }
  check(graphs[0].labels === graphs[1].labels, `${mapId}: bot graph component count differs`);

  ruleCases(mapId, rerun, blocks, kit);

  console.log(`${mapId}: ${shaped.shapeCount} shaped cells, ${distinct} distinct, refused ${report.refused}`
    + ` (${names.map((n) => `${n} ${report.sites[n].cells.length}`).join(', ')}); walks shaped/unshaped:`
    + ` doorways ${counts.doors}, flights ${counts.flights}; ${standable} standable tops, ${trapped.length} traps;`
    + ` ${((performance.now() - started) / 1000).toFixed(1)} s`);
}

assert.ok(sitesSeen, `no map has a site ${args.site}`);
assert.deepEqual(failures, []);
console.log('conquest-shapes-test: OK');
