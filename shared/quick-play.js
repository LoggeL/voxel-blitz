// Quick Play choices, shared by the menu, the admission parser and the room manager.
// The menu loads this at boot: plain data, no imports.

/**
 * `population` is how full a fresh room starts (humans plus bots); humans who join later replace bots.
 * `maps` rotate over the rooms the server opens; the vote after a match may leave this list.
 */
export const QUICK_PLAY = Object.freeze({
  fun: Object.freeze({ label: 'FUN', gameMode: 'fun', population: 6, maps: Object.freeze(['foundry', 'depot', 'solstice', 'caldera']) }),
  tdm: Object.freeze({ label: 'TEAM DEATHMATCH', gameMode: 'tdm', population: 10, maps: Object.freeze(['foundry', 'solstice', 'dust2', 'caldera', 'citadel']) }),
  conquest: Object.freeze({ label: 'CONQUEST', gameMode: 'conquest', population: 14, maps: Object.freeze(['frontier', 'redrock', 'fjord']) }),
  invasion: Object.freeze({ label: 'INVASION', gameMode: 'conquest', population: 5, maps: Object.freeze(['longwatch']) }),
});
export const QUICK_PLAY_IDS = Object.freeze(Object.keys(QUICK_PLAY));
export const DEFAULT_QUICK_PLAY = 'fun';

export const isQuickPlayId = value => typeof value === 'string' && Object.hasOwn(QUICK_PLAY, value);
