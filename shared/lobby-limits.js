/** Shared roster limits for admission, bot slots, and lobby controls. */
export const MAX_PLAYERS = 32;
export const MAX_TEAM_PLAYERS = 16;
export const MAX_BOTS = MAX_PLAYERS - 1;

// Deliberate arena population limits, shared by admission and lobby controls.
// Harbor and Canyon have the largest authored footprints (192 x 144 voxels).
export const MAP_PLAYER_LIMITS = Object.freeze({
  frontier: 16,
  depot: 8,
  nuketown: 12,
  solstice: 12,
  caldera: 12,
  foundry: 16,
  dust2: 16,
  citadel: 20,
  harbor: 32,
  canyon: 32,
  reactor: 4,
  killhouse: 4,
  minecraft_b5: 16,
  waterworld: 16,
  causeway: 4,
  bikini_bottom: 12,
  ashfall: 16,
  redrock: 16,
  fjord: 24,
  longwatch: 16,
});

export function lobbyCapacity(gameMode, map = 'foundry') {
  const mapLimit = MAP_PLAYER_LIMITS[map] ?? MAP_PLAYER_LIMITS.foundry;
  return Math.min(mapLimit, gameMode === 'duel' ? 2 : gameMode === 'bastion' ? 4 : gameMode === 'titanfall' ? 16 : MAX_PLAYERS);
}

/** Duel is 1v1, Training and Bastion populate their own targets: no lobby bots. */
export function modeAllowsBots(gameMode) {
  return !['training', 'duel', 'bastion'].includes(gameMode);
}

export function hasLobbyTeams(gameMode) {
  return gameMode === 'tdm' || gameMode === 'snd' || gameMode === 'conquest' || gameMode === 'titanfall';
}
