// The Long Watch scenery and weather (map-atmosphere.js mapAtmosphere('longwatch')).
// Shares the battlefield render path (far terrain, distant shell, airspace
// apron, horizon ranges), so both moods only change uniform values and baked
// vertex colours, never a program key:
//   dusk   the last light of a war: a low copper sun behind the defenders, a
//          bruised violet zenith over a burning horizon, smoke haze down the
//          valley, ash drifting in the air (default)
//   smoke  the same hour under the Forge's smoke: a brown-red deck, dim sun,
//          dense haze and embers
// The ranges beyond the apron are dark burnt hills with scorched pine slopes.

export const LONGWATCH_WEATHER = Object.freeze(['dusk', 'smoke']);

const LONGWATCH_SCENERY = {
  density: 0.0021,
  clouds: false,
  backdrop: Object.freeze({ style: 'terrain', shape: 'peaks', seed: 61, ground: 34,
    colors: ['#4a3b3a', '#3d3132', '#564441', '#43383a'], top: '#54503a', top2: '#6a5c40', rock: '#66534f', rockAbove: 74,
    forest: Object.freeze({ color: '#2a2e22', below: 88 }),
    lip: 1.2, ambient: 0.38, direct: 1.0, height: [18, 260], near: 40, rise: 50, depth: 430, scale: 140, band: 12, cell: 14, step: 4,
    maxRise: 0.8, risePow: 1.65, jitter: 0.07,
    ranges: Object.freeze([
      Object.freeze({ near: 40, far: 190, height: [6, 64], scale: 72, sharp: 1.3, haze: 0.04 }),
      Object.freeze({ near: 150, far: 320, height: [26, 180], scale: 112, sharp: 1.6, haze: 0.2 }),
      Object.freeze({ near: 280, far: 470, height: [42, 390], scale: 160, sharp: 2.1, haze: 0.38 }),
    ]),
    slope: 1.1,
    groundColor: '#5a4a3d', groundHaze: [0.15, 0.85], groundSkirt: 30, baseHaze: 0.28, hazeHeight: 34,
    air: Object.freeze({ strength: 0.36, near: 560, far: 1400, fog: 0.26 }),
    airspace: Object.freeze({ cell: 22, step: 6, band: 24,
      ranges: Object.freeze([
        Object.freeze({ near: 40, far: 200, height: [10, 96], scale: 92, sharp: 1.3, haze: 0.08 }),
        Object.freeze({ near: 160, far: 340, height: [32, 250], scale: 132, sharp: 1.7, haze: 0.22 }),
        Object.freeze({ near: 290, far: 470, height: [52, 500], scale: 182, sharp: 2.2, haze: 0.38 }),
      ]),
      height: [30, 370] }),
    // Outer valley (airspace-apron.js): colours in APRON_KIND order
    // (meadow, dry, field, forest, rock, shore, water, gravel, desert, red rock).
    apron: Object.freeze({ colors: Object.freeze(['#545b36', '#76683f', '#8a7440', '#29331f', '#5c5250', '#77694f', '#33434a', '#6c655c', '#8a7658', '#7a4c3a']),
      bank: '#5e503e', jitter: 0.1 }) }),
};

const LONGWATCH_PRESETS = {
  dusk: { skyTop: '#3d3760', skyHorizon: '#f08a4b', skyMid: '#b96f6a', skyMidAt: 0.28, fog: '#9a6c5c', skyHaze: 0.26,
    horizonGlow: '#ff6426', horizonGlowStrength: 0.3, sunGlow: 0.48,
    cloudLayer: { cover: 0.5, lit: '#ff9d63', shade: '#533c58' }, cloud: '#e58f66', cirrus: 0.45,
    skyLight: '#9288b4', groundLight: '#70473a', sun: '#ffab6c', ambient: 0.72, sunlight: 2.0,
    sunDir: [-72, 46, 26], sunDisc: 1.45, envIntensity: 0.38, fogScale: 0.66, airFogScale: 1.1,
    grade: { highlightTint: [0.046, 0.011, -0.028], shadowTint: [-0.008, -0.005, 0.022], saturation: 1.06, contrast: 1.07 },
    light: { minSky: 0.42, shadow: 0.76 },
    ambience: { kind: 'dust', floor: 28, band: 48, color: '#e8b394', density: 0.55 },
    water: { reflection: 0.72, shallow: '#4f5f66', deep: '#1c2b33', tile: 0.22, specular: 1.15 },
    backdropHaze: '#9b6a68', backdropHazeTint: 0.85, backdropLight: { sun: '#ffb27e', sky: '#8f7f9e' } },
  smoke: { skyTop: '#2e2526', skyHorizon: '#a2522f', fog: '#765043', skyHaze: 0.54,
    overcast: 0.88, deckColor: '#5b403a', cloud: '#7a5246',
    horizonGlow: '#ff4b14', horizonGlowStrength: 0.34, sunGlow: 0.16,
    skyLight: '#9b7d76', groundLight: '#55352a', sun: '#ff9a68', ambient: 0.78, sunlight: 0.85,
    sunDir: [-60, 70, 26], sunDisc: 0.35, envIntensity: 0.34, fogScale: 1.3, airFogScale: 1.3,
    grade: { exposure: 0.94, highlightTint: [0.04, 0.004, -0.026], shadowTint: [0.006, -0.004, 0.006], saturation: 0.92, contrast: 1.08 },
    light: { minSky: 0.46, shadow: 0.38 },
    ambience: { kind: 'embers', floor: 28, band: 44 },
    water: { reflection: 0.82, shallow: '#4a3f3c', deep: '#1d1717', tile: 0.28, specular: 0.3 },
    backdropHaze: '#6b4238', backdropLight: { sun: '#c07a5a', sky: '#7c5c58' }, backdropAirFog: 0.72, backdropBaseHaze: 0.82, backdropHazeHeight: 110 },
};

/** The weather The Long Watch shows: a capture override, else the authored mapMeta value, else dusk. */
export function resolveLongwatchWeather(meta, override = null) {
  const wanted = override ?? meta?.conquest?.weather ?? null;
  return LONGWATCH_WEATHER.includes(wanted) ? wanted : 'dusk';
}

export function longwatchAtmosphere(weather) {
  const name = LONGWATCH_WEATHER.includes(weather) ? weather : 'dusk';
  const { backdropHaze, backdropHazeTint = 0.55, backdropLight = null, backdropAirFog = null, backdropBaseHaze = null,
    backdropHazeHeight = null, ...rest } = LONGWATCH_PRESETS[name];
  const base = LONGWATCH_SCENERY.backdrop;
  return {
    ...rest,
    ...LONGWATCH_SCENERY,
    weather: name,
    backdrop: { ...base, hazeColor: backdropHaze, hazeTint: backdropHazeTint, light: backdropLight,
      air: backdropAirFog == null ? base.air : { ...base.air, fog: backdropAirFog },
      baseHaze: backdropBaseHaze ?? base.baseHaze, hazeHeight: backdropHazeHeight ?? base.hazeHeight },
  };
}
