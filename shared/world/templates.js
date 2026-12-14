import { generateFrontierInto } from './flatmap-frontier.js';
import { generateRedrockInto } from './flatmap-redrock.js';
import { generateFjordInto } from './flatmap-fjord.js';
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
  decodeMapFrame,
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
import { deriveGroundField, groundRegions } from './ground-field.js';
import { generateFoundryInto } from './terrain-foundry.js';

export { MAP_IDS };

let data = new Uint8Array(SX * SY * SZ);
let heightMap = new Int16Array(SX * SZ);
let defaultWorld = createStateApi(data, heightMap);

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

// Build authoritative private baselines at import. Every state receives fresh cells.
const pristineTemplates = new Map();
for (const id of MAP_IDS) if (!isBattlefieldMap(id)) pristineTemplates.set(id, buildPristineTemplate(id));
function getTemplate(id) {
  requireMapId(id);
  if (!pristineTemplates.has(id)) pristineTemplates.set(id, buildPristineTemplate(id));
  return pristineTemplates.get(id);
}
// Battlefield metadata (Frontier, Redrock) is static (terrain-derived, no voxels) and built on first use.
const battlefieldMetadata = new Map();
const battlefieldMeta = (id) => {
  if (!battlefieldMetadata.has(id)) battlefieldMetadata.set(id, createMapMetadata(id, { dimensions: getMapDimensions(id) }));
  return battlefieldMetadata.get(id);
};

const defaultTemplate = pristineTemplates.get('foundry');
data.set(defaultTemplate.blocks);
heightMap.set(defaultTemplate.heights);

export function getBlock(x, y, z) {
  return defaultWorld.getBlock(x, y, z);
}

export function setBlock(x, y, z, value) {
  return defaultWorld.setBlock(x, y, z, value);
}

/** The singleton's shaped cell (voxel-shapes.js) or null. */
export function shapeAt(x, y, z) {
  return defaultWorld.shapeAt(x, y, z);
}

export function setShape(x, y, z, shape, options) {
  return defaultWorld.setShape(x, y, z, shape, options);
}

/** Block and shape in one change (live deltas). */
export function setCell(x, y, z, value, shape) {
  return defaultWorld.setCell(x, y, z, value, shape);
}

/** Calls visit(x, y, z, shape) for the singleton's shaped cells of the 16x16 column (cx, cz). */
export function shapesIn(cx, cz, visit) {
  defaultWorld.shapesIn(cx, cz, visit);
}

// The singleton getter carries its shapes, as every world's getBlock does.
getBlock.shapeAt = shapeAt;
getBlock.hasShapes = () => defaultWorld.hasShapes;
getBlock.shapesIn = shapesIn;
getBlock.groundField = () => defaultWorld.groundField();

export function heightAt(x, z) {
  return defaultWorld.heightAt(x, z);
}

/** Deterministic spread surface spawns in the legacy Foundry singleton. */
export function findSpawns(n) {
  return defaultWorld.findSpawns(n);
}

/** 'VB', version, dimensions, then raw block bytes. */
export function serializeWorld() {
  return defaultWorld.serializeWorld();
}

/**
 * The legacy singleton's live voxels, dimensions and shaped cells (read-only by
 * contract): lets the client copy the decoded arena without re-encoding it.
 */
export function worldBlocks() {
  return { blocks: data, dimensions: defaultWorld.dimensions, shapes: defaultWorld.shapeMap };
}

/**
 * Install a map frame as the singleton world: V1/V2 bytes, or a V3 frame whose
 * template comes from the frame or from `resolveTemplate(fingerprint)` (the
 * client's map cache). `mapId` names the map whose airspace apron answers
 * out-of-map queries and whose smooth ground (ground-field.js) is derived from
 * the template voxels. Returns the V3 fingerprint, or null.
 */
export function deserializeWorld(buf, { resolveTemplate = null, mapId = null } = {}) {
  let ground = null;
  const decoded = decodeMapFrame(buf, { resolveTemplate, onTemplate: groundRegions(mapId).length
    ? (template, fingerprint) => { ground = decodedGroundField(mapId, template, fingerprint); } : null });
  const { dimensions } = decoded;
  data = decoded.blocks;
  heightMap = new Int16Array(dimensions.sx * dimensions.sz);
  defaultWorld = createStateApi(data, heightMap, null, 'foundry', null, dimensions, null, null, decoded.shapes);
  // The singleton keeps its legacy id; `mapId` names the airspace beyond the map.
  if (mapId) defaultWorld.setAirspaceMap(mapId);
  // Plain V1/V2 bytes carry no template: derive from the voxels as sent.
  if (decoded.fingerprint === null && groundRegions(mapId).length) ground = decodedGroundField(mapId, decoded, null);
  defaultWorld.setGroundTemplate(ground);
  defaultWorld.rebuildHeightMap();
  return decoded.fingerprint;
}

// Fields of decoded templates by fingerprint, so a rejoin does not derive again.
const decodedGrounds = new Map();
function decodedGroundField(mapId, { blocks, shapes, dimensions }, fingerprint) {
  const key = fingerprint && `${mapId}:${fingerprint}`;
  let field = key ? decodedGrounds.get(key) : undefined;
  if (field === undefined) {
    field = deriveGroundField(mapId, blocks, dimensions, { shapes });
    if (key) {
      decodedGrounds.set(key, field);
      // Keep all active battlefields cached; older server generations drop out.
      if (decodedGrounds.size > 4) decodedGrounds.delete(decodedGrounds.keys().next().value);
    }
  }
  return field;
}

/** The singleton's smooth ground (ground-field.js GroundField), or null. */
export function groundField() {
  return defaultWorld.groundField();
}

export function rebuildHeightMap() {
  defaultWorld.rebuildHeightMap();
}

/** Rebuild the process-global legacy singleton as Foundry. */
export function generateWorld() {
  data = new Uint8Array(SX * SY * SZ);
  heightMap = new Int16Array(SX * SZ);
  defaultWorld = createStateApi(data, heightMap);
  generateFoundryInto(defaultWorld, data, heightMap);
  data.fill(BEDROCK, 0, SX * SZ);
  defaultWorld.rebuildHeightMap();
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
