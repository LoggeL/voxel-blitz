// The large Conquest battlefields (airspace apron, lazy templates, far terrain
// and the distant voxel shell): Frontier (default, 768 x 80 x 768), Redrock
// Canyon (768 x 80 x 768, docs/maps/redrock.md), Ironfjord (1024 x 112 x 1024)
// and The Long Watch (1024 x 96 x 320, the Invasion map). Dependency-free, so the client, server and tests can branch on it
// without building any terrain.

export const BATTLEFIELD_MAP_IDS = Object.freeze(['frontier', 'redrock', 'fjord', 'longwatch']);

/** True for a map built like Frontier (lazy large template, airspace, far terrain). */
export const isBattlefieldMap = mapId => BATTLEFIELD_MAP_IDS.includes(mapId);

/** Display names and the lobby hint's one-line identity. */
export const BATTLEFIELD_INFO = Object.freeze({
  frontier: Object.freeze({ name: 'Frontier', tagline: 'river valley · iron bridge · woods and farms' }),
  redrock: Object.freeze({ name: 'Redrock Canyon', tagline: 'desert canyon · dam crossing · mesas and rail' }),
  fjord: Object.freeze({ name: 'Ironfjord', tagline: 'glacial fjord · cable-stayed viaduct · harbor and alpine citadels' }),
  longwatch: Object.freeze({ name: 'The Long Watch', tagline: 'five defence lines · dam, river town, quarry · the Forge' }),
});
