import { generateFrontierInto } from './flatmap-frontier.js';
import { generateRedrockInto } from './flatmap-redrock.js';
import { generateFjordInto } from './flatmap-fjord.js';
import { generateLongwatchInto } from './longwatch/generate.js';
import { isBattlefieldMap } from './battlefields.js';
import { getMapDimensions } from './dimensions.js';
import { generateHarborInto, generateCanyonInto } from './flatmap-large.js';
import { generateNuketownInto } from './flatmap-nuketown.js';
import { generateDust2Into } from './flatmap-dust2.js';
import { generateReactorInto } from './flatmap-reactor.js';
import { generateCausewayInto } from './flatmap-causeway.js';
import { MAP_IDS } from '../modes.js';
import { BEDROCK, SX, SY, SZ } from './blocks.js';
import { generateDepotInto } from './flatmap-depot.js';
import { generateCitadelInto } from './flatmap-citadel.js';
import { generateSolsticeInto } from './flatmap-solstice.js';
import { generateCalderaInto } from './flatmap-caldera.js';
import { createMapMetadata } from './metadata.js';
import {
  deserializeBlocks,
  rebuildHeights,
  validateSerializedWorld,
} from './serialize.js';
import { generateKillhouseInto } from './flatmap-killhouse.js';
import { generateMinecraftB5Into } from './flatmap-minecraft-b5.js';
import { generateWaterworldInto } from './flatmap-waterworld.js';
import { generateBikiniBottomInto } from './flatmap-bikini-bottom.js';
import { generateAshfallInto } from './flatmap-ashfall.js';
import { createStateApi } from './state.js';
import { shapeHasMaterial } from './voxel-shapes.js';
import { generateFoundryInto } from './terrain-foundry.js';
import {
  getBlock,
  setBlock,
  shapeAt,
  setShape,
  setCell,
  shapesIn,
  groundField,
  heightAt,
  findSpawns,
  serializeWorld,
  worldBlocks,
  deserializeWorld,
  rebuildHeightMap,
  registerDefaultWorldInitializer,
  _replaceDefaultWorld,
} from './client-state.js';

export {
  MAP_IDS,
  getBlock,
  setBlock,
  shapeAt,
  setShape,
  setCell,
  shapesIn,
  groundField,
  heightAt,
  findSpawns,
  serializeWorld,
  worldBlocks,
  deserializeWorld,
  rebuildHeightMap,
};

function requireMapId(id) {
  if (typeof id !== 'string' || !MAP_IDS.includes(id)) {
    throw new Error(`unknown map: ${String(id)}`);
  }
  return id;
}

function buildPristineTemplate(id) {
  const dimensions = getMapDimensions(id);
  const { sx: SX, sy: SY, sz: SZ } = dimensions;
  const blocks = new Uint8Array(SX * SY * SZ);
  const heights = new Int16Array(dimensions.sx * dimensions.sz);
  const world = createStateApi(blocks, heights, null, id);

  if (id === 'frontier') generateFrontierInto(world, blocks, heights);
  else if (id === 'redrock') generateRedrockInto(world, blocks, heights);
  else if (id === 'fjord') generateFjordInto(world, blocks, heights);
  else if (id === 'longwatch') generateLongwatchInto(world, blocks, heights);
  else if (id === 'harbor') generateHarborInto(world, blocks, heights);
  else if (id === 'canyon') generateCanyonInto(world, blocks, heights);
  else if (id === 'foundry') generateFoundryInto(world, blocks, heights);
  else if (id === 'depot') generateDepotInto(world, blocks, heights);
  else if (id === 'citadel') generateCitadelInto(world, blocks, heights);
  else if (id === 'caldera') generateCalderaInto(world, blocks, heights);
  else if (id === 'nuketown') generateNuketownInto(world, blocks, heights);
  else if (id === 'dust2') generateDust2Into(world, blocks, heights);
  else if (id === 'reactor') generateReactorInto(world, blocks, heights);
  else if (id === 'killhouse') generateKillhouseInto(world, blocks, heights);
  else if (id === 'minecraft_b5') generateMinecraftB5Into(world, blocks, heights);
  else if (id === 'waterworld') generateWaterworldInto(world, blocks, heights);
  else if (id === 'causeway') generateCausewayInto(world, blocks, heights);
  else if (id === 'bikini_bottom') generateBikiniBottomInto(world, blocks, heights);
  else if (id === 'ashfall') generateAshfallInto(world, blocks, heights);
  else generateSolsticeInto(world, blocks, heights);

  blocks.fill(BEDROCK, 0, SX * SZ);
  rebuildHeights(blocks, heights, dimensions);
  // The shapes the generator set above the bedrock layer, shared by every state.
  let shapes = null;
  for (const [index, shape] of world.shapeEntries()) {
    if (index >= SX * SZ && shapeHasMaterial(shape, blocks[index])) (shapes ??= new Map()).set(index, shape);
  }
  return Object.freeze({
    blocks,
    heights,
    meta: createMapMetadata(id, world),
    shapes,
  });
}

// Build authoritative private baselines lazily on first use per map. Every state receives fresh cells.
const pristineTemplates = new Map();
function getTemplate(id) {
  requireMapId(id);
  if (!pristineTemplates.has(id)) pristineTemplates.set(id, buildPristineTemplate(id));
  return pristineTemplates.get(id);
}
// Battlefield metadata (Frontier, Redrock, Fjord) is static (terrain-derived, no voxels) and built on first use.
const battlefieldMetadata = new Map();
const battlefieldMeta = (id) => {
  if (!battlefieldMetadata.has(id)) battlefieldMetadata.set(id, createMapMetadata(id, { dimensions: getMapDimensions(id) }));
  return battlefieldMetadata.get(id);
};

// Populate the legacy Foundry singleton lazily only if read before deserializeWorld()/generateWorld().
registerDefaultWorldInitializer(() => getTemplate('foundry'));

/** Rebuild the process-global legacy singleton as Foundry. */
export function generateWorld() {
  const nextData = new Uint8Array(SX * SY * SZ);
  const nextHeights = new Int16Array(SX * SZ);
  const nextWorld = createStateApi(nextData, nextHeights);
  generateFoundryInto(nextWorld, nextData, nextHeights);
  nextData.fill(BEDROCK, 0, SX * SZ);
  nextWorld.rebuildHeightMap();
  _replaceDefaultWorld(nextData, nextHeights, nextWorld);
}

export function getMapMeta(id) {
  requireMapId(id);
  return isBattlefieldMap(id) ? battlefieldMeta(id) : getTemplate(id).meta;
}

export function createMapState(id, serializedBytes) {
  const template = getTemplate(id);
  const dimensions = getMapDimensions(id);
  let blocks;
  let heights;
  let pristine = null;
  let liveShapes = null;
  if (serializedBytes === undefined) {
    blocks = template.blocks.slice();
    heights = template.heights.slice();
    pristine = template.blocks;
  } else {
    validateSerializedWorld(serializedBytes, dimensions);
    ({ blocks, shapes: liveShapes } = deserializeBlocks(serializedBytes, dimensions));
    heights = new Int16Array(dimensions.sx * dimensions.sz);
    rebuildHeights(blocks, heights, dimensions);
  }
  return createStateApi(blocks, heights, template.meta.spawns.fun, id, template.meta, dimensions,
    pristine, pristine ? template.shapes : null, liveShapes);
}

export function createWorldState(serializedBytes) {
  return createMapState('foundry', serializedBytes);
}
