// Lightweight client voxel-world singleton and block/dimension facade.
// Carries ZERO procedural map generators: the browser receives arenas via
// deserializeWorld() from server map frames, while shared/world/templates.js
// re-exports this same singleton and registers the lazy Foundry baseline for
// Node/server callers that read the legacy singleton directly.

export * from './blocks.js';
export { ladderContact, portalAt } from './state.js';
export { getMapDimensions, worldDimensions } from './dimensions.js';

import { SX, SY, SZ } from './blocks.js';
import { createStateApi } from './state.js';
import { decodeMapFrame } from './serialize.js';
import { deriveGroundField, groundRegions } from './ground-field.js';

let data = new Uint8Array(SX * SY * SZ);
let heightMap = new Int16Array(SX * SZ);
let defaultWorld = createStateApi(data, heightMap);
let defaultWorldReady = false;
let defaultWorldInitializer = null;

/** Registered by shared/world/templates.js to lazily populate the legacy Foundry singleton. */
export function registerDefaultWorldInitializer(fn) {
  defaultWorldInitializer = typeof fn === 'function' ? fn : null;
}

function ensureDefaultWorld() {
  if (defaultWorldReady) return;
  defaultWorldReady = true;
  if (defaultWorldInitializer) {
    const template = defaultWorldInitializer();
    if (template?.blocks && template?.heights) {
      data.set(template.blocks);
      heightMap.set(template.heights);
    }
  }
}

/** Internal hook used by shared/world/templates.js generateWorld(). */
export function _replaceDefaultWorld(nextData, nextHeightMap, nextWorld) {
  defaultWorldReady = true;
  data = nextData;
  heightMap = nextHeightMap;
  defaultWorld = nextWorld;
}

export function getBlock(x, y, z) {
  if (!defaultWorldReady) ensureDefaultWorld();
  return defaultWorld.getBlock(x, y, z);
}

export function setBlock(x, y, z, value) {
  if (!defaultWorldReady) ensureDefaultWorld();
  return defaultWorld.setBlock(x, y, z, value);
}

/** The singleton's shaped cell (voxel-shapes.js) or null. */
export function shapeAt(x, y, z) {
  if (!defaultWorldReady) ensureDefaultWorld();
  return defaultWorld.shapeAt(x, y, z);
}

export function setShape(x, y, z, shape, options) {
  if (!defaultWorldReady) ensureDefaultWorld();
  return defaultWorld.setShape(x, y, z, shape, options);
}

/** Block and shape in one change (live deltas). */
export function setCell(x, y, z, value, shape) {
  if (!defaultWorldReady) ensureDefaultWorld();
  return defaultWorld.setCell(x, y, z, value, shape);
}

/** Calls visit(x, y, z, shape) for the singleton's shaped cells of the 16x16 column (cx, cz). */
export function shapesIn(cx, cz, visit) {
  if (!defaultWorldReady) ensureDefaultWorld();
  defaultWorld.shapesIn(cx, cz, visit);
}

// The singleton getter carries its shapes, as every world's getBlock does.
getBlock.shapeAt = shapeAt;
getBlock.hasShapes = () => {
  if (!defaultWorldReady) ensureDefaultWorld();
  return defaultWorld.hasShapes;
};
getBlock.shapesIn = shapesIn;
getBlock.groundField = () => {
  if (!defaultWorldReady) ensureDefaultWorld();
  return defaultWorld.groundField();
};

export function heightAt(x, z) {
  if (!defaultWorldReady) ensureDefaultWorld();
  return defaultWorld.heightAt(x, z);
}

/** Deterministic spread surface spawns in the legacy Foundry singleton. */
export function findSpawns(n) {
  if (!defaultWorldReady) ensureDefaultWorld();
  return defaultWorld.findSpawns(n);
}

/** 'VB', version, dimensions, then raw block bytes. */
export function serializeWorld() {
  if (!defaultWorldReady) ensureDefaultWorld();
  return defaultWorld.serializeWorld();
}

/**
 * The legacy singleton's live voxels, dimensions and shaped cells (read-only by
 * contract): lets the client copy the decoded arena without re-encoding it.
 */
export function worldBlocks() {
  if (!defaultWorldReady) ensureDefaultWorld();
  return { blocks: data, dimensions: defaultWorld.dimensions, shapes: defaultWorld.shapeMap };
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

/**
 * Install a map frame as the singleton world: V1/V2 bytes, or a V3 frame whose
 * template comes from the frame or from `resolveTemplate(fingerprint)` (the
 * client's map cache). `mapId` names the map whose airspace apron answers
 * out-of-map queries and whose smooth ground (ground-field.js) is derived from
 * the template voxels. Returns the V3 fingerprint, or null.
 */
export function deserializeWorld(buf, { resolveTemplate = null, mapId = null } = {}) {
  defaultWorldReady = true;
  let ground = null;
  const decoded = decodeMapFrame(buf, {
    resolveTemplate,
    onTemplate: groundRegions(mapId).length
      ? (template, fingerprint) => { ground = decodedGroundField(mapId, template, fingerprint); } : null,
  });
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

/** The singleton's smooth ground (ground-field.js GroundField), or null. */
export function groundField() {
  if (!defaultWorldReady) ensureDefaultWorld();
  return defaultWorld.groundField();
}

export function rebuildHeightMap() {
  if (!defaultWorldReady) ensureDefaultWorld();
  defaultWorld.rebuildHeightMap();
}
