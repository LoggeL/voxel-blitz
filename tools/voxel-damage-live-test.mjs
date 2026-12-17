// Exercise shipped worlds, including metadata and the reset each room actually
// invokes. The separate fixture test covers custom maps with fill-scaled HP.
import assert from 'node:assert/strict';
import { GameEngine } from '../server/game.js';
import { aimAngles } from '../server/sim/player.js';
import { damageBlock, resolveWeaponIntent } from '../server/sim/combat.js';
import { cellMaxHp, contactHp, FINE_DAMAGE_RULES } from '../server/sim/voxel-damage.js';
import { canChipCell, MAX_CHIPPED_CELLS } from '../server/sim/damage-surfaces.js';
import { WEAPONS } from '../shared/combatmath.js';
import { raycastVoxels } from '../shared/raycast.js';
import { MAP_IDS, createMapState } from '../shared/worlddata.js';
import { frontierTerrain, FRONTIER_CELL_KIND as KIND } from '../shared/world/frontier-terrain.js';
import { redrockTerrain } from '../shared/world/redrock-terrain.js';
import { fjordTerrain } from '../shared/world/fjord-terrain.js';
import { DAM_TUNING } from '../shared/map-events/dam.js';
import { SLUICES } from '../shared/map-events/weir.js';
import { trapWallCell } from '../shared/world/traps.js';
import {
  AIR, BARRICADE, BEDROCK, BLOCK_HP, BRICK, CONCRETE, GROUND, MC_WATER, METAL, MINING_HITS, SOOT_BRICK, STONE, isSolidBlock,
} from '../shared/world/blocks.js';
import { isGlassMaterial } from '../shared/world/voxel-shapes.js';

function room(map, mode) {
  const world = createMapState(map);
  return new GameEngine({ world, mapMeta: world.meta, mode: mode ?? world.meta.modes[0] });
}

const position = ({ sx, sz }, i) => [i % sx, Math.floor(i / (sx * sz)), Math.floor(i / sx) % sz];
const subposition = ({ res }, i) => [i % res, Math.floor(i / res) % res, Math.floor(i / (res * res))];
const impact = mat => ({ sub: [0, 1, 1], mat, d: [1, 0, 0] });

// Find an isolated face in the actual level. An author can move or replace a
// building without invalidating the proof that the arena has cuttable cover.
function cover(world, ctx) {
  const { sx, sz } = world.dimensions;
  const blocks = world.templateBlocks;
  for (let i = blocks.length - 1; i >= sx * sz; i--) {
    const type = blocks[i];
    if (!type || blocks[i - 1] || blocks[i + 1] || !BLOCK_HP[type] || isGlassMaterial(type)) continue;
    const c = position(world.dimensions, i);
    if (c[0] < 2 || c[0] >= sx - 2 || c[2] < 2 || c[2] >= sz - 2) continue;
    if (!world.shapeAt(...c) && ctx.canChipCell(...c, type)) return c;
  }
  assert.fail('No exposed cover on ' + world.mapId);
}

function checkWindow(engine) {
  const { world, contexts: { combat: ctx } } = engine;
  for (const [i, shape] of world.shapeEntries()) {
    const c = position(world.dimensions, i);
    const type = world.getBlock(...c), frame = shape.material;
    if (!isGlassMaterial(type) || isGlassMaterial(frame)) continue;
    const sub = index => subposition(shape, index);
    const pane = { sub: sub(shape.cells.indexOf(type)), mat: type, d: [1, 0, 0] };
    const mullion = { sub: sub(shape.cells.indexOf(frame)), mat: frame, d: [1, 0, 0] };
    assert.equal(cellMaxHp(...c, type, ctx), BLOCK_HP[frame]);
    damageBlock(...c, type, 1, ctx, 'frame', mullion);
    damageBlock(...c, type, 1, ctx, 'pane', pane);
    assert.equal(contactHp(...c, type, type, ctx), BLOCK_HP[type] - 1);
    assert.equal(contactHp(...c, type, frame, ctx), BLOCK_HP[frame] - 1);
    damageBlock(...c, type, BLOCK_HP[type] - 1, ctx, 'pane', pane);
    assert.equal(world.getBlock(...c), frame, 'a shattered window leaves the frame');
    assert.equal(world.shapeAt(...c).count, shape.cells.filter(v => v && !isGlassMaterial(v)).length);
    assert.equal(engine.blockHp.get(c.join()), BLOCK_HP[frame] - 1);
    assert.equal(engine.blockGlass.has(c.join()), false);
    assert.equal(engine.tickBlocks.at(-1).v, frame);
    assert.equal(engine.tickBlocks.at(-1).s, world.shapeAt(...c).code);
    return;
  }
  assert.fail('Missing a framed GLASS window on ' + world.mapId);
}

// Frontier has windows with three materials. Exposing more trim than frame
// must not silently change the HP of the window between hits.
function checkWindowTrim(engine) {
  const { world, contexts: { combat: ctx } } = engine;
  for (const [i, shape] of world.shapeEntries()) {
    const c = position(world.dimensions, i);
    const type = world.getBlock(...c), frame = shape.material;
    if (!isGlassMaterial(type) || isGlassMaterial(frame)) continue;
    const trim = shape.cells.filter(v => v && v !== frame && !isGlassMaterial(v)).length;
    const core = shape.cells.filter(v => v === frame).length;
    if (trim < 2 || core - trim > 8) continue;
    const hp = BLOCK_HP[frame];
    for (let n = 0; n <= core - trim; n++) {
      const index = world.shapeAt(...c).cells.indexOf(frame);
      const sub = subposition(shape, index);
      damageBlock(...c, type, hp / 16, ctx, 'a', { mat: frame, sub, d: [1, 0, 0] });
    }
    assert.notEqual(world.shapeAt(...c).material, frame);
    assert.equal(cellMaxHp(...c, type, ctx), hp);
    assert.equal(engine.blockHp.get(c.join()), hp - (core - trim + 1) * hp / 16);
    return;
  }
  assert.fail('No mixed-material trim in Frontier');
}

function protectedCells(engine) {
  const { mapMeta: meta, world, contexts: { combat: ctx } } = engine;
  const intact = (x, y, z) => assert.equal(ctx.canChipCell(x, y, z, STONE), false,
    meta.id + ' must keep its support at ' + [x, y, z]);
  const stand = ({ x, y, z }) => intact(Math.floor(x), Math.floor(y) - 1, Math.floor(z));
  for (const spawn of meta.spawns.fun) stand(spawn);
  for (const trap of meta.traps) {
    const { x, y, z } = trapWallCell(trap);
    stand(trap.button);
    intact(x, y, z);
    intact(x, y + 1, z);
    const r = trap.effect.region;
    if (r) intact(r.minX, r.minY, r.minZ);
  }
  if (meta.conquest) {
    for (const flag of meta.conquest.flags) stand(flag);
    for (const pad of meta.conquest.vehicleSpawns) stand(pad);
    for (const base of Object.values(meta.conquest.bases)) for (const spawn of base.spawns) stand(spawn);
  }
  if (meta.bastion) {
    for (const stage of meta.bastion.stages) {
      stand(stage.objective);
      intact(Math.floor(stage.objective.x), GROUND + 1, Math.floor(stage.objective.z));
      for (const spawn of stage.defenders) stand(spawn);
    }
    const cell = [64, GROUND + 1, 32];
    world.setBlock(...cell, BARRICADE);
    engine.pushBlockDelta(...cell, BARRICADE);
    damageBlock(...cell, BARRICADE, 100, ctx);
    assert.equal(world.shapeAt(...cell), null);
    assert.equal(engine.blockDamage.get(cell.join()).progress, 1 - (BLOCK_HP[BARRICADE] - 100) / BLOCK_HP[BARRICADE]);
  }
}

const CONQUEST_TERRAINS = { frontier: frontierTerrain, redrock: redrockTerrain, fjord: fjordTerrain };

// Authored shaped Conquest walls widen into substantial craters at 40-95% HP
// while preserving HP balance, collapseShare, thin-part exactness and framed glass.
function checkConquestAuthoredCratering(engine) {
  const { world, contexts: { combat: ctx } } = engine;
  let thick = null, medium = null, thin = null, framed = null;
  for (const [i, shape] of world.shapeEntries()) {
    const c = position(world.dimensions, i);
    const type = world.getBlock(...c);
    if (engine.blockHp.has(c.join()) || world.templateShape(...c) !== shape || !ctx.canChipCell(...c, type)) continue;
    const hasGlass = shape.cells.some(isGlassMaterial);
    if (!hasGlass) {
      if (!thick && shape.count >= 40) thick = { c, shape, type };
      else if (!medium && shape.count >= 24 && shape.count < 40) medium = { c, shape, type };
      else if (!thin && shape.count >= 8 && shape.count < 24) thin = { c, shape, type };
    } else if (!framed && shape.count >= 24 && !isGlassMaterial(shape.material)) {
      const nonGlass = shape.cells.filter(v => v && !isGlassMaterial(v)).length;
      if (nonGlass >= 20) framed = { c, shape, type };
    }
    if (thick && medium && thin && framed) break;
  }
  assert.ok(thick && medium && thin && framed, `missing authored shape samples on ${world.mapId}`);

  for (const [label, sample] of [['thick', thick], ['medium', medium]]) {
    const { c, shape: authored, type } = sample;
    const hp = cellMaxHp(...c, type, ctx);
    const minKeep = Math.ceil(authored.count * FINE_DAMAGE_RULES.collapseShare);
    let spent = 0;
    for (const [pct, minRemovedShare] of [[25, 0.01], [40, 0.17], [60, 0.34], [80, 0.52], [85, 0.56], [95, 0.65]]) {
      const before = world.shapeAt(...c);
      const index = before.cells.findIndex(v => v !== 0);
      const sub = subposition(before, index);
      damageBlock(...c, type, hp * (pct - spent) / 100, ctx, 'a', { mat: before.cells[index], sub, d: [1, 0, 0] });
      const now = world.shapeAt(...c);
      assert.ok(now, `${world.mapId} ${label} stayed shaped at ${pct}%`);
      assert.equal(world.getBlock(...c), type, `${world.mapId} ${label} kept body material`);
      assert.equal(cellMaxHp(...c, type, ctx), hp, `${world.mapId} ${label} max HP unchanged`);
      assert.ok(Math.abs(engine.blockHp.get(c.join()) - hp * (100 - pct) / 100) < 1e-6, `${world.mapId} ${label} HP exact`);
      assert.ok(now.count >= minKeep, `${world.mapId} ${label} respects collapseShare (${now.count} >= ${minKeep})`);
      assert.ok(now.cells.every((v, k) => !v || before.cells[k] === v), `${world.mapId} ${label} never heals`);
      const removedShare = (authored.count - now.count) / authored.count;
      assert.ok(removedShare >= minRemovedShare,
        `${world.mapId} ${label} (${authored.count}) at ${pct}% removed ${(removedShare * 100).toFixed(1)}% < ${minRemovedShare * 100}%`);
      spent = pct;
    }
    damageBlock(...c, type, hp * 0.05 + 1, ctx);
    assert.equal(world.getBlock(...c), AIR, `${world.mapId} ${label} breaks at 100% HP`);
  }

  // Ultra-thin authored part (< 24 sub-voxels) stays exact on a single 85% ray hit.
  {
    const { c, shape: authored, type } = thin;
    const hp = cellMaxHp(...c, type, ctx);
    const index = authored.cells.findIndex(v => v !== 0);
    const sub = subposition(authored, index);
    damageBlock(...c, type, hp * 0.85, ctx, 'a', { mat: authored.cells[index], sub, d: [1, 0, 0] });
    const now = world.shapeAt(...c);
    assert.ok(authored.count - now.count <= 4,
      `${world.mapId} thin shape (${authored.count}) should keep exact ray cut, removed ${authored.count - now.count}`);
  }

  // Framed glass breaks independently, then the substantial remaining frame widens cleanly.
  {
    const { c, shape: authored, type } = framed;
    const hp = cellMaxHp(...c, type, ctx);
    const glassIdx = authored.cells.findIndex(isGlassMaterial);
    damageBlock(...c, type, BLOCK_HP[authored.cells[glassIdx]], ctx, 'pane',
      { mat: authored.cells[glassIdx], sub: subposition(authored, glassIdx), d: [1, 0, 0] });
    assert.equal(engine.blockHp.has(c.join()), false, `${world.mapId} framed glass left frame HP untouched`);
    const frameType = world.getBlock(...c);
    assert.equal(cellMaxHp(...c, frameType, ctx), hp, `${world.mapId} frame max HP preserved after shatter`);
    const postGlass = world.shapeAt(...c);
    assert.equal(postGlass.cells.some(isGlassMaterial), false);
    const idx = postGlass.cells.findIndex(v => v !== 0);
    damageBlock(...c, frameType, hp * 0.85, ctx, 'frame', { mat: postGlass.cells[idx], sub: subposition(postGlass, idx), d: [1, 0, 0] });
    const now = world.shapeAt(...c);
    assert.ok(now.count >= Math.ceil(authored.count * FINE_DAMAGE_RULES.collapseShare));
    assert.ok(postGlass.count - now.count >= 4, `${world.mapId} post-shatter thick frame widens`);
  }
}

// Conquest terrain chipping: non-smooth cliffs and exposed sub-surface crater
// walls chip and receive blast fringe; smooth tops, shallow crater floors,
// roads, fords, bridge decks, riverbeds and flood zones stay protected.
function checkConquestTerrainChipping(engine) {
  const { world, contexts: { combat: ctx } } = engine;
  const mapId = world.mapId;
  const terrain = CONQUEST_TERRAINS[mapId]();
  const field = world.groundField();
  assert.ok(field, `${mapId} has smooth ground field`);

  let cliff = null, cliffBlast = null, smooth = null, road = null, bridge = null, ford = null, river = null;
  for (let z = 120; z < terrain.sz - 120; z++) {
    for (let x = 120; x < terrain.sx - 120; x++) {
      const i = z * terrain.sx + x, h = terrain.heights[i], k = terrain.kind[i];
      if (!cliff && k === KIND.CLIFF && h >= 24 && !terrain.water[i] && ctx.canChipCell(x, h, z, world.getBlock(x, h, z))) {
        cliff = [x, h, z];
      } else if (cliff && !cliffBlast && k === KIND.CLIFF && h >= 24 && !terrain.water[i]
        && Math.hypot(x - cliff[0], z - cliff[2]) > 20 && ctx.canChipCell(x, h, z, world.getBlock(x, h, z))) {
        cliffBlast = [x, h, z];
      }
      if (!smooth && k === KIND.GROUND && !terrain.roadIndex[i] && field.topAt(x, z) === h && h >= 22
        && world.getBlock(x, h + 1, z) === AIR && ctx.canChipCell(x, h - 1, z, world.getBlock(x, h - 1, z))) {
        smooth = [x, h, z];
      }
      if (!road && terrain.roadIndex[i] && k !== KIND.BRIDGE && !terrain.water[i]) road = [x, h, z];
      if (!bridge && k === KIND.BRIDGE) bridge = [x, h, z];
      if (!ford && k === KIND.FORD) ford = [x, h, z];
      if (!river && terrain.water[i] > 0 && k === KIND.RIVER) river = [x, h, z];
    }
    if (cliff && cliffBlast && smooth && road && bridge && river && (mapId === 'fjord' || ford)) break;
  }
  assert.ok(cliff && cliffBlast && smooth && road && bridge && river, `missing terrain samples on ${mapId}`);
  if (mapId !== 'fjord') assert.ok(ford, `missing ford sample on ${mapId}`);

  // Protected surfaces stay unchippable.
  assert.equal(ctx.canChipCell(...smooth, world.getBlock(...smooth)), false, `${mapId} smooth ground top protected`);
  assert.equal(ctx.canChipCell(...road, world.getBlock(...road)), false, `${mapId} road protected`);
  assert.equal(ctx.canChipCell(...bridge, world.getBlock(...bridge)), false, `${mapId} bridge deck top protected`);
  assert.equal(ctx.canChipCell(bridge[0], bridge[1] - 1, bridge[2], STONE), false, `${mapId} bridge deck sub-layer protected`);
  assert.equal(ctx.canChipCell(...river, STONE), false, `${mapId} riverbed protected`);
  if (ford) assert.equal(ctx.canChipCell(...ford, STONE), false, `${mapId} ford protected`);
  const floodSpot = mapId === 'redrock'
    ? [Math.floor((DAM_TUNING.flood.canyon.x0 + DAM_TUNING.flood.canyon.x1) / 2), 10, DAM_TUNING.flood.canyon.z0 + 5]
    : mapId === 'frontier'
      ? [Math.floor((SLUICES[0].pond.x0 + SLUICES[0].pond.x1) / 2), SLUICES[0].pond.faceY - 2, SLUICES[0].pond.z0 + 2]
      : [512, 18, 236];
  assert.equal(ctx.canChipCell(...floodSpot, STONE), false, `${mapId} flood box protected`);

  // Non-smooth rock cliff chips with bullets and widens into a crater.
  {
    const type = world.getBlock(...cliff);
    const hp = BLOCK_HP[type];
    damageBlock(...cliff, type, hp * 0.85, ctx, 'a', impact(type));
    const carved = world.shapeAt(...cliff);
    assert.ok(carved && carved.count <= 28 && carved.count >= 16,
      `${mapId} cliff widened into crater (left ${carved?.count}/64)`);
  }

  // Blast on rock cliff carves blast-fringe cells while keeping smooth tops unshaped.
  {
    const beforeCount = world.shapeCount;
    const rules = { terrainRadius: 3.9, terrainPower: 165, maxDestroyedBlocks: 130 };
    engine.projectiles._destroyTerrain([cliffBlast[0] + 0.5, cliffBlast[1] + 1.1, cliffBlast[2] + 0.5],
      rules, engine.contexts.projectiles, 'a');
    assert.ok(world.shapeCount > beforeCount, `${mapId} cliff blast carved fringe cells (${world.shapeCount - beforeCount})`);
    for (let dz = -5; dz <= 5; dz++) for (let dx = -5; dx <= 5; dx++) {
      const gx = cliffBlast[0] + dx, gz = cliffBlast[2] + dz, top = field.topAt(gx, gz);
      if (top >= 0 && world.getBlock(gx, top, gz) !== AIR) {
        assert.equal(world.shapeAt(gx, top, gz), null, `${mapId} smooth top at ${gx},${top},${gz} never shaped by blast`);
      }
    }
  }

  // Exposed sub-surface crater wall under intact smooth top chips cleanly without breaking smooth ground;
  // shallow crater floor capped by GroundSurface.emitCraterCell stays whole; deep crater walls chip.
  {
    const [sx0, sy0, sz0] = smooth;
    const subType = world.getBlock(sx0, sy0 - 1, sz0);
    assert.equal(ctx.canChipCell(sx0, sy0 - 1, sz0, subType), true, `${mapId} sub-surface crater wall chippable`);
    damageBlock(sx0, sy0 - 1, sz0, subType, BLOCK_HP[subType] * 0.85, ctx, 'a', impact(subType));
    assert.ok(world.shapeAt(sx0, sy0 - 1, sz0)?.count <= 28, `${mapId} sub-surface crater wall widened`);
    assert.equal(field.topY(sx0, sz0), sy0, `${mapId} smooth top over chipped sub-surface wall stays smooth`);
    // Blowing the smooth top exposes a shallow crater floor (capped by emitCraterCell -> protected),
    // while a >4 m deep crater floor stays chippable.
    world.setBlock(sx0, sy0, sz0, AIR);
    engine.pushBlockDelta(sx0, sy0, sz0, AIR);
    assert.equal(ctx.canChipCell(sx0, sy0 - 1, sz0, subType), false, `${mapId} shallow smooth crater floor stays flush`);
    assert.equal(ctx.canChipCell(sx0, sy0 - 5, sz0, world.getBlock(sx0, sy0 - 5, sz0)), true,
      `${mapId} deep crater wall (>4 m) chippable`);
  }
}

for (const map of MAP_IDS) {
  const engine = room(map, map === 'foundry' ? 'ttt' : undefined);
  const { world, contexts: { combat: ctx }, mode: { mode, policy } } = engine;
  assert.ok(ctx.fineDamage && ctx.preserveCellBalance && engine.contexts.projectiles.fineDamage, map);
  const before = world.shapeCount;
  const c = cover(world, ctx);
  const [x, y, z] = c, type = world.getBlock(...c), hp = BLOCK_HP[type];
  const ray = offset => raycastVoxels(engine.solidAt, x - .5, y + offset, z + .375, 1, 0, 0, 1.75);
  assert.ok(ray(.375), map);
  damageBlock(...c, type, hp / 32, ctx, 'a', impact(type));
  assert.equal(world.shapeAt(...c), null);
  assert.equal(engine.blockDamage.get(c.join()).progress, 1 / 32);
  damageBlock(...c, type, hp * 7 / 32, ctx, 'b', impact(type));
  assert.equal(world.shapeAt(...c).count, 60, map);
  assert.equal(engine.tickBlocks.at(-1).s, world.shapeAt(...c).code);
  assert.equal(engine.blockDamage.has(c.join()), false);
  assert.equal(engine.tickBlockDamage.get(c.join()).progress, 0);
  assert.equal(engine.blockHp.get(c.join()), hp * .75);
  assert.equal(ray(.375), null, map + ' ray travels through the opening');
  assert.ok(ray(.625), map + ' material beside the opening is still solid');
  protectedCells(engine);
  // Authored shapes, windows and fords of the three hand-pinned battlefields (The Long Watch has none yet).
  if (mode === 'conquest' && CONQUEST_TERRAINS[map]) {
    checkWindow(engine);
    checkConquestAuthoredCratering(engine);
    checkConquestTerrainChipping(engine);
  }
  if (map === 'frontier') checkWindowTrim(engine);

  if (mode === 'ttt') {
    policy.phase = 'post';
    policy.tick();
    assert.equal(policy.phase, 'prep');
  } else if (mode === 'conquest' || mode === 'bastion') policy.reset();
  else engine.restoreWorld();
  assert.ok(world.matchesTemplate(), map + ' restored its template');
  assert.equal(world.shapeCount, before);
  assert.ok(ray(.375), map + ' restored its collision surface');
  for (const collection of [engine.changedBlocks, engine.blockHp, engine.blockGlass, engine.blockMining, engine.blockDamage]) {
    assert.equal(collection.size, 0, map);
  }
}

// A fixed aim must keep reaching the same cell, at the edge of melee range,
// at an oblique angle and on very hard materials. No mining count changes.
{
  const game = room('foundry');
  const c = [30, 35, 30], key = c.join();
  function mine(type, eye, target) {
    const [x, eyeY, z] = eye.map((v, i) => v + c[i]);
    const p = { id: 'm', state: 'alive', x, z, eyeY, ...aimAngles(eye, target),
      def: WEAPONS.knife, weapon: 9, deployT: 0, input: { wantFire: true }, shotSeq: 0, mag: [], reserve: [] };
    const needed = MINING_HITS[type];
    game.world.setBlock(...c, type);
    game.pushBlockDelta(...c, type);
    for (let i = 1; i <= needed; i++) {
      p.cooldown = 0;
      game.now += 500;
      resolveWeaponIntent(p, .5, game.contexts.combat);
      if (i < needed) {
        assert.equal(game.world.getBlock(...c), type);
        assert.equal(game.blockMining.get(key), i, 'material ' + type + ' swing ' + i);
        if (type === METAL) assert.ok(game.world.shapeAt(...c)?.count < 64);
      }
    }
    assert.equal(game.world.getBlock(...c), AIR);
    assert.equal(game.blockMining.has(key), false);
  }
  for (const type of Object.keys(MINING_HITS).map(Number).filter(isSolidBlock)) {
    mine(type, [.5, .5, 2.5], [.5, .5, 1]);
    mine(type, [.5, .5, 1 + WEAPONS.knife.melee.reach - 1e-8], [.5, .5, 1]);
  }
  mine(METAL, [-.5, 1.3, -.5], [.01, .99, .02]);
  mine(METAL, [.5, 2.9, .5], [.5, 1, .5]);
}

// A blast still removes the same whole cells. Additional damage is bounded,
// reaches only the exposed edge and keeps the normal cell's HP untouched.
{
  function blast(fine) {
    const game = room('foundry');
    const { world } = game;
    const wall = [];
    for (let x = 25; x <= 35; x++) for (let y = 28; y <= 38; y++) for (let z = 25; z <= 35; z++) {
      world.setBlock(x, y, z, x === 31 ? STONE : x === 33 ? METAL : AIR);
      if (x === 31) wall.push([x, y, z]);
    }
    const rules = { terrainRadius: 4.9, terrainPower: 165, maxDestroyedBlocks: 130 };
    game.projectiles._destroyTerrain([29.8, 33.5, 30.5], rules, { ...game.contexts.projectiles, fineDamage: fine }, 'a');
    const missing = wall.filter(c => !world.getBlock(...c));
    const chipped = wall.filter(c => world.shapeAt(...c));
    assert.ok(missing.length);
    assert.ok(chipped.length <= FINE_DAMAGE_RULES.fringeCells && (fine ? chipped.length > 0 : !chipped.length));
    for (const c of chipped) {
      assert.ok(world.shapeAt(...c).fill >= FINE_DAMAGE_RULES.collapseShare);
      assert.equal(cellMaxHp(...c, STONE, game.contexts.combat), BLOCK_HP[STONE]);
      assert.equal(game.blockHp.has(c.join()), false);
    }
    assert.equal(world.shapeCount, chipped.length, 'the unbreakable layer stays intact');
    return missing;
  }
  assert.deepEqual(blast(true), blast(false));
}

// A dense wall gets several hits per cell in the same tick. The opening
// widens around each later contact without healing earlier cuts or dropping
// the whole cell. No duplicate damage overlays or extra deltas are needed.
{
  const game = room('foundry');
  const { world, contexts: { combat: ctx } } = game;
  const cells = [];
  for (let y = 30; y < 38; y++) for (let z = 24; z < 32; z++) {
    const c = [30, y, z];
    world.setBlock(...c, STONE);
    game.pushBlockDelta(...c, STONE);
    cells.push(c);
  }
  const start = game.tickBlocks.length;
  const hp = BLOCK_HP[STONE];
  let spent = 0;
  for (const [percent, removed] of [[25, 4], [40, 13], [60, 25], [80, 36], [95, 45]]) {
    for (const c of cells) {
      const before = world.shapeAt(...c);
      const index = before ? before.cells.indexOf(STONE) : 0;
      const sub = before ? subposition(before, index) : impact(STONE).sub;
      damageBlock(...c, STONE, hp * (percent - spent) / 100, ctx, 'a', { mat: STONE, sub, d: [1, 0, 0] });
      const now = world.shapeAt(...c);
      assert.equal(now.count, 64 - removed);
      assert.ok(!before || now.cells.every((v, i) => !v || before.cells[i] === v));
      assert.equal(world.getBlock(...c), STONE);
      assert.equal(game.blockHp.get(c.join()), hp * (100 - percent) / 100);
      assert.equal(game.tickBlocks.at(-1).s, now.code);
    }
    spent = percent;
  }
  assert.equal(game.tickBlocks.length, start + cells.length * 5);
  assert.equal(game.blockDamage.size, 0);
  for (const c of cells) {
    damageBlock(...c, STONE, hp * .05, ctx);
    assert.equal(world.getBlock(...c), AIR);
  }
  assert.equal(world.shapeCount, 0);
  game.restoreWorld();
  assert.ok(world.matchesTemplate());
}

// Two off-centre cuts used to maroon a single cube beside an otherwise
// connected remnant. The same incoming lines stay open after widening.
{
  const game = room('foundry');
  const c = [30, 35, 30], { world } = game;
  world.setBlock(...c, STONE);
  const lines = [[0, 2, 3], [0, 3, 1]];
  for (const sub of lines) {
    damageBlock(...c, STONE, BLOCK_HP[STONE] * .475, game.contexts.combat, 'a', { mat: STONE, sub, d: [1, 0, 0] });
  }
  const shape = world.shapeAt(...c);
  assert.equal(shape.count, 19);
  for (const [, y, z] of lines) for (let x = 0; x < 4; x++) assert.equal(shape.cells[x + 4 * (y + 4 * z)], AIR);
  const linked = new Set([shape.cells.indexOf(STONE)]);
  for (const i of linked) {
    const [x, y, z] = subposition(shape, i);
    for (let j = 0; j < shape.cells.length; j++) {
      if (!shape.cells[j] || linked.has(j)) continue;
      const [a, b, d] = subposition(shape, j);
      if (Math.abs(x - a) + Math.abs(y - b) + Math.abs(z - d) === 1) linked.add(j);
    }
  }
  assert.equal(linked.size, shape.count, 'a single connected fragment');
}

// Four contacts split the remnant in two. A third, lone cube at (0,2,3)
// should stay only when it actually rests against the neighbouring cell.
{
  const game = room('foundry');
  const c = [30, 35, 30], { world } = game;
  const lines = [[3, 2], [3, 1], [2, 2], [0, 2]];
  const cast = (y, z) => raycastVoxels(game.solidAt, c[0] - .5, c[1] + (y + .5) / 4, c[2] + (z + .5) / 4, 1, 0, 0, 1.75);
  for (const support of [AIR, STONE]) {
    world.setBlock(...c, STONE);
    game.pushBlockDelta(...c, STONE);
    world.setBlock(c[0], c[1], c[2] + 1, support);
    for (const [y, z] of lines) {
      const before = world.shapeAt(...c);
      const hit = cast(y, z);
      assert.deepEqual([hit.x, hit.y, hit.z], c);
      damageBlock(...c, STONE, 76, game.contexts.combat, 'a', { mat: STONE, sub: hit.sub ?? [0, y, z], d: [1, 0, 0] });
      assert.ok(!before || world.shapeAt(...c).cells.every((v, i) => !v || before.cells[i] === v));
    }
    const shape = world.shapeAt(...c);
    assert.equal(shape.count, 19);
    assert.equal(shape.cells[0 + 4 * (2 + 4 * 3)], support);
    assert.equal(game.blockHp.get(c.join()), BLOCK_HP[STONE] - 4 * 76);
    for (const line of lines) assert.equal(cast(...line), null, 'the original opening stays clear');
  }
}

// A mount, water or an exhausted shape table leaves the coarse HP / erosion
// path in charge. A replacement clears it; a free support can be cut again.
{
  const game = room('foundry');
  const { world, contexts: { combat: ctx } } = game;
  const c = [30, 35, 30], key = c.join();
  world.setBlock(...c, STONE);
  assert.equal(ctx.canChipCell(...c, BEDROCK), false);
  assert.equal(ctx.canChipCell(...c, MC_WATER), false);
  game.projectiles.active.set('mounted', { mount: c });
  damageBlock(...c, STONE, 80, ctx);
  assert.equal(world.shapeAt(...c), null);
  assert.equal(game.blockDamage.get(key).progress, .25);
  game.projectiles.active.clear();
  world.setBlock(30, 34, 30, MC_WATER);
  damageBlock(...c, STONE, 80, ctx);
  assert.equal(world.shapeAt(...c), null);
  assert.equal(game.blockDamage.get(key).progress, .5);
  world.setBlock(30, 34, 30, AIR);
  game.pushBlockDelta(...c, STONE);
  assert.equal(game.blockDamage.has(key), false);
  assert.equal(game.blockHp.has(key), false);
  const atLimit = { world: Object.create(world, { shapeCount: { value: MAX_CHIPPED_CELLS } }) };
  assert.equal(canChipCell(atLimit, ...c, STONE), false);
  damageBlock(...c, STONE, 80, ctx, 'a', impact(STONE));
  assert.equal(world.shapeAt(...c).count, 60);
  assert.equal(canChipCell(atLimit, ...c, STONE), true, 'already cut cells stay editable');
  damageBlock(...c, STONE, BLOCK_HP[STONE] - 80, ctx);
  assert.equal(world.getBlock(...c), AIR);
  assert.equal(world.shapeAt(...c), null);
}

// Blasting BRICK / CONCRETE / SOOT_BRICK building walls drops deterministic,
// settled rubble piles onto the floor below, and restoreWorld() clears them cleanly.
{
  function blastWall(material) {
    const game = room('foundry');
    const { world } = game;
    const initialShapes = world.shapeCount;
    for (let x = 24; x <= 36; x++) for (let y = 28; y <= 38; y++) for (let z = 24; z <= 36; z++) {
      const value = y === 28 ? STONE : (x === 31 && y >= 29 && y <= 34 && z >= 28 && z <= 32 ? material : AIR);
      if (world.getBlock(x, y, z) !== value || world.shapeAt(x, y, z)) {
        world.setBlock(x, y, z, value);
        game.pushBlockDelta(x, y, z, value);
      }
    }
    const rules = { terrainRadius: 4.5, terrainPower: 210, maxDestroyedBlocks: 130 };
    const origin = [29.8, 31.5, 30.5];
    game.projectiles._destroyTerrain(origin, rules, game.contexts.projectiles, 'a');
    assert.ok(game.structure.stats.blastRubble > 0, `blast on ${material} wall dropped rubble`);
    const piles = [];
    for (let x = 24; x <= 36; x++) for (let y = 29; y <= 34; y++) for (let z = 24; z <= 36; z++) {
      const shape = world.shapeAt(x, y, z);
      if (!shape || shape.material !== material) continue;
      // Ignore surviving wall-fringe cells on x === 31 above the floor; check settled floor rubble.
      if (y === 29 && isSolidBlock(world.getBlock(x, y - 1, z)) && shape.fill <= 0.75) {
        piles.push(`${x},${y},${z}:${shape.code}`);
      }
    }
    assert.ok(piles.length > 0, `blast on ${material} wall left settled floor rubble piles`);
    game.restoreWorld();
    assert.ok(world.matchesTemplate(), `restoreWorld cleared ${material} blast rubble cleanly`);
    assert.equal(world.shapeCount, initialShapes, `restoreWorld restored shape count after ${material} blast`);
    assert.equal(game.changedBlocks.size, 0, `restoreWorld cleared changedBlocks after ${material} blast`);
    return piles;
  }
  for (const material of [BRICK, CONCRETE, SOOT_BRICK]) {
    const first = blastWall(material);
    assert.deepEqual(blastWall(material), first, `blast rubble on ${material} is deterministic`);
  }
  // Stub contexts without onShapeChange / dropBlastRubble keep working cleanly.
  const game = room('foundry');
  const { world } = game;
  for (let x = 28; x <= 34; x++) for (let y = 28; y <= 34; y++) for (let z = 28; z <= 34; z++) {
    world.setBlock(x, y, z, y === 28 ? STONE : (x === 31 && y <= 32 ? BRICK : AIR));
  }
  const stub = { ...game.contexts.projectiles, onShapeChange: undefined, dropBlastRubble: undefined };
  game.projectiles._destroyTerrain([29.8, 30.5, 30.5], { terrainRadius: 3.5, terrainPower: 210, maxDestroyedBlocks: 64 }, stub, 'a');
  assert.equal(game.structure.stats.blastRubble, 0, 'stub without dropBlastRubble skips structure rubble');
}

// Bullet-chipping a load-bearing structural base triggers onShapeChange and
// collapses the unsupported upper tower once weakened to slivers.
{
  const game = room('foundry');
  const { world, contexts: { combat: ctx } } = game;
  const initialShapes = world.shapeCount;
  const setTracked = (x, y, z, value) => {
    if (world.getBlock(x, y, z) !== value || world.shapeAt(x, y, z)) {
      world.setBlock(x, y, z, value);
      game.pushBlockDelta(x, y, z, value);
    }
  };
  for (let x = 25; x <= 37; x++) for (let y = 15; y <= 36; y++) for (let z = 25; z <= 37; z++) {
    setTracked(x, y, z, y === 15 ? STONE : AIR);
  }
  // 2x2 load-bearing BRICK base at y=16 supporting a 3x3x12 BRICK tower (108 blocks).
  const base = [[30, 16, 30], [31, 16, 30], [30, 16, 31], [31, 16, 31]];
  for (const [x, y, z] of base) setTracked(x, y, z, BRICK);
  for (let y = 17; y <= 28; y++) for (let x = 29; x <= 31; x++) for (let z = 29; z <= 31; z++) {
    setTracked(x, y, z, BRICK);
  }
  for (let i = 0; i < 15; i++) { game.now += 16; game.step(); }
  assert.equal(game.structure.stats.creaks, 0, 'intact tower stands on full 2x2 base');
  assert.equal(world.getBlock(30, 28, 30), BRICK);

  const calls = [];
  const origOnShapeChange = game.structure.onShapeChange.bind(game.structure);
  game.structure.onShapeChange = (x, y, z, beforeShape, afterShape, cause) => {
    calls.push({ x, y, z, beforeShape, afterShape, cause });
    return origOnShapeChange(x, y, z, beforeShape, afterShape, cause);
  };
  for (const [x, y, z] of base) {
    damageBlock(x, y, z, BRICK, BLOCK_HP[BRICK] * 0.9, ctx, 'sniper', impact(BRICK));
    assert.equal(world.getBlock(x, y, z), BRICK, 'chipped base block stays non-AIR');
    assert.ok(world.shapeAt(x, y, z)?.fill <= 0.35, 'chipped base block reduced to sliver');
  }
  assert.equal(calls.length, 4, 'onShapeChange notified for all 4 carved base blocks');
  for (const call of calls) {
    assert.equal(call.beforeShape, null, 'plain block reports beforeShape === null');
    assert.equal(call.afterShape, world.shapeAt(call.x, call.y, call.z), 'afterShape matches live shape');
    assert.equal(call.cause, 'sniper', 'cause propagated to onShapeChange');
  }
  for (let i = 0; i < 600; i++) {
    game.now += 16;
    game.step();
    if (game.structure.idle && i > 60) break;
  }
  assert.ok(game.structure.stats.overloads >= 1, 'weakened sliver base triggered load failure');
  assert.ok(game.structure.stats.creaks >= 1, 'sliver collapse emitted creak');
  assert.ok(game.structure.stats.collapses >= 1, 'sliver collapse spawned falling chunks');
  assert.equal(world.getBlock(30, 28, 30), AIR, 'upper tower collapsed');
  assert.equal(world.getBlock(30, 22, 30), AIR, 'mid tower collapsed');
  game.restoreWorld();
  assert.ok(world.matchesTemplate(), 'restoreWorld restored sliver-collapse arena cleanly');
  assert.equal(world.shapeCount, initialShapes);
}

console.log('Live voxel damage passed on ' + MAP_IDS.length + ' maps, including mining, glass, protected cells, blast rubble, sliver collapse and resets.');
