// Ironfjord scenery and weather (map-atmosphere.js mapAtmosphere('fjord')).
// Shares Frontier and Redrock's battlefield render path (far terrain, distant
// shell, airspace apron, horizon ranges), so every mood only changes uniform
// values and baked vertex colours, never a program key:
//   arctic    crisp golden-arctic sunlight, clear glacial azure zenith over a
//             warm low gold horizon, thin alpine haze so the 1024 m fjord and
//             snow-capped peaks read end to end, drifting ice crystals (default)
//   mist      glacial fjord sea-fog, veiled pale sun, low mist over the water
//   overcast  Nordic winter slate deck, flat crisp light, light snow flurries
//   storm     blizzard-slate squall, cold dense fog, dim overcast light, sleet
// The outer ranges beyond the 900 m airspace apron are dark Nordic granite and
// gneiss massifs with boreal pine foothills and bright glacial snow caps.

export const FJORD_WEATHER = Object.freeze(['arctic', 'mist', 'overcast', 'storm']);

const FJORD_SCENERY = {
  density: 0.0018,
  clouds: false,
  // Layered Nordic alpine ranges closing the glacial fjord horizon: boreal
  // spruce headlands up front, dark jagged granite massifs behind, then
  // towering snow-capped glacial horns that fade into crisp arctic haze.
  backdrop: Object.freeze({ style: 'terrain', shape: 'peaks', seed: 47, ground: 36,
    colors: ['#4b5563', '#3e4756', '#566170', '#444e5c'], top: '#5f6f58', top2: '#7a8a78', rock: '#6c7785', rockAbove: 72,
    forest: Object.freeze({ color: '#263e34', below: 92 }), snow: Object.freeze({ color: '#eef4fa', above: 132 }),
    lip: 1.1, ambient: 0.38, direct: 1.0, height: [24, 340], near: 40, rise: 55, depth: 450, scale: 145, band: 18, cell: 14, step: 4,
    maxRise: 0.9, risePow: 1.75, jitter: 0.06,
    ranges: Object.freeze([
      Object.freeze({ near: 40, far: 190, height: [8, 85], scale: 68, sharp: 1.7, haze: 0 }),
      Object.freeze({ near: 150, far: 330, height: [36, 250], scale: 108, sharp: 2.1, haze: 0.14 }),
      Object.freeze({ near: 280, far: 490, height: [55, 580], scale: 155, sharp: 2.7, haze: 0.28 }),
    ]),
    slope: 1.15,
    groundColor: '#566470', groundHaze: [0.15, 0.85], groundSkirt: 30, baseHaze: 0.18, hazeHeight: 28,
    air: Object.freeze({ strength: 0.28, near: 700, far: 1700, fog: 0.18 }),
    // Beyond the 900 m airspace apron: taller alpine peaks on a coarser grid
    // so snow-capped fjord horns still frame the 1024 m valley from the ground.
    airspace: Object.freeze({ cell: 24, step: 6, band: 26,
      ranges: Object.freeze([
        Object.freeze({ near: 40, far: 210, height: [14, 130], scale: 90, sharp: 1.7, haze: 0.05 }),
        Object.freeze({ near: 160, far: 350, height: [48, 350], scale: 130, sharp: 2.1, haze: 0.16 }),
        Object.freeze({ near: 290, far: 490, height: [75, 720], scale: 185, sharp: 2.7, haze: 0.28 }),
      ]),
      height: [36, 460], snow: Object.freeze({ color: '#eef4fa', above: 168 }) }),
    // Outer alpine fjord (airspace-apron.js): colours in APRON_KIND order
    // (meadow, dry, field, forest, rock, shore, water, gravel, desert=snow, red rock=gneiss).
    apron: Object.freeze({
      colors: Object.freeze([
        '#56664e', '#7a8274', '#8c968b', '#243d33', '#4e5863',
        '#626d78', '#1d4456', '#8e99a4', '#dce6f0', '#738496',
      ]),
      bank: '#4f5d68',
      jitter: 0.08,
    }) }),
};

const FJORD_PRESETS = {
  arctic: { skyTop: '#4a7fb8', skyHorizon: '#f2d8bc', skyMid: '#bdd8ee', skyMidAt: 0.3, fog: '#cde0ee', skyHaze: 0.1,
    horizonGlow: '#ffd098', horizonGlowStrength: 0.14, sunGlow: 0.34,
    cloudLayer: { cover: 0.44, lit: '#fff5e6', shade: '#8da4bf' }, cloud: '#eef5fc', cirrus: 0.72,
    skyLight: '#b4d2f0', groundLight: '#7d8fa0', sun: '#ffe6be', ambient: 0.68, sunlight: 2.15,
    sunDir: [-56, 62, 42], sunDisc: 1.35, envIntensity: 0.46, fogScale: 0.32, airFogScale: 0.9,
    grade: { highlightTint: [0.028, 0.014, -0.012], shadowTint: [-0.014, 0.002, 0.024], saturation: 1.06, contrast: 1.05 },
    light: { minSky: 0.46, shadow: 0.78 },
    ambience: { kind: 'sparse', floor: 22, band: 75, color: '#f2f8ff', color2: '#e2effa', density: 0.75, sunlit: 0.9,
      size: 0.036, alpha: 0.42, vel: [0.45, -0.18, 0.22], vel2: [0.32, -0.12, 0.16], wobble: 1.2 },
    water: { reflection: 0.72, shallow: '#2e6b7c', deep: '#0e2d3d', tile: 0.22, specular: 1.15 },
    backdropHaze: '#a9c4de', backdropHazeTint: 0.82, backdropLight: { sun: '#ffe8c6', sky: '#9cb8d8' } },
  mist: { skyTop: '#8da0b8', skyHorizon: '#dce6ee', skyMid: '#e6eef4', skyMidAt: 0.3, fog: '#cddae4', skyHaze: 0.46,
    horizonGlow: '#ffe0c4', horizonGlowStrength: 0.08, sunGlow: 0.12,
    cloudLayer: { cover: 0.3, lit: '#f4f8fc', shade: '#aebcc9' }, cloud: '#e8eff4',
    skyLight: '#cedbe6', groundLight: '#6b7882', sun: '#ffecd6', ambient: 0.9, sunlight: 1.2,
    sunDir: [-56, 62, 42], sunDisc: 0.5, envIntensity: 0.5, fogScale: 1.45, airFogScale: 1.15,
    grade: { highlightTint: [0.008, 0.008, 0.006], shadowTint: [-0.006, 0.002, 0.014], saturation: 0.98 },
    light: { minSky: 0.5, shadow: 0.54 },
    ambience: { kind: 'mist', floor: 22.5, band: 7, alpha: 0.068, color: '#e2edf4', color2: '#e2edf4' },
    water: { reflection: 0.8, shallow: '#66818c', deep: '#273c48', tile: 0.25, specular: 0.48 },
    backdropHaze: '#c4d2df', backdropLight: { sun: '#f2e4d4', sky: '#b8c8d8' }, backdropAirFog: 0.62, backdropBaseHaze: 0.82, backdropHazeHeight: 100 },
  overcast: { skyTop: '#607082', skyHorizon: '#a4b2be', fog: '#a5b2bc', skyHaze: 0.32,
    overcast: 0.9, deckColor: '#8d9ba8', cloud: '#aebbc4',
    skyLight: '#c4d2de', groundLight: '#5a6670', sun: '#e8eef2', ambient: 0.94, sunlight: 0.92,
    sunDir: [-30, 110, 30], sunDisc: 0, envIntensity: 0.5, fogScale: 0.72, airFogScale: 1,
    grade: { saturation: 0.94, contrast: 1.04, shadowTint: [-0.005, 0.002, 0.012], highlightTint: [0.0, 0.004, 0.01] },
    light: { minSky: 0.54, shadow: 0.36 },
    ambience: { kind: 'sparse', floor: 22, band: 70, color: '#ebf2f8', color2: '#dce6f0', density: 0.9,
      vel: [0.6, -0.45, 0.3], vel2: [0.45, -0.35, 0.2], wobble: 1.4 },
    water: { reflection: 0.84, shallow: '#4d6572', deep: '#1e303c', tile: 0.25, specular: 0.26 },
    backdropHaze: '#98a6b4', backdropLight: { sun: '#c4ced6', sky: '#a4b4c2' }, backdropAirFog: 0.48, backdropBaseHaze: 0.68 },
  storm: { skyTop: '#263240', skyHorizon: '#5e6d7a', fog: '#667582', skyHaze: 0.52,
    overcast: 1, deckColor: '#4c5a68', cloud: '#6b7a88',
    skyLight: '#90a6ba', groundLight: '#38444e', sun: '#bfd2e2', ambient: 0.72, sunlight: 0.36,
    sunDir: [-30, 110, 30], sunDisc: 0, envIntensity: 0.36, fogScale: 1.55, airFogScale: 1.4,
    grade: { exposure: 0.92, saturation: 0.82, contrast: 1.1, shadowTint: [-0.008, 0.004, 0.022], highlightTint: [-0.008, 0.002, 0.014] },
    light: { minSky: 0.5, shadow: 0.18 },
    ambience: { kind: 'rain', floor: 22, color: '#dce6f0', color2: '#c4d4e2' },
    water: { reflection: 0.9, shallow: '#3b505c', deep: '#14232d', tile: 0.32, specular: 0.14 },
    backdropHaze: '#62707e', backdropLight: { sun: '#8e9ea8', sky: '#768696' }, backdropAirFog: 0.86, backdropBaseHaze: 0.9, backdropHazeHeight: 130 },
};

/** The Fjord weather a map shows: a capture override, else the authored mapMeta value, else arctic. */
export function resolveFjordWeather(meta, override = null) {
  const wanted = override ?? meta?.conquest?.weather ?? null;
  return FJORD_WEATHER.includes(wanted) ? wanted : 'arctic';
}

export function fjordAtmosphere(weather) {
  const name = FJORD_WEATHER.includes(weather) ? weather : 'arctic';
  const { backdropHaze, backdropHazeTint = 0.55, backdropLight = null, backdropAirFog = null, backdropBaseHaze = null,
    backdropHazeHeight = null, ...rest } = FJORD_PRESETS[name];
  const base = FJORD_SCENERY.backdrop;
  return {
    ...rest,
    ...FJORD_SCENERY,
    weather: name,
    backdrop: { ...base, hazeColor: backdropHaze, hazeTint: backdropHazeTint, light: backdropLight,
      air: backdropAirFog == null ? base.air : { ...base.air, fog: backdropAirFog },
      baseHaze: backdropBaseHaze ?? base.baseHaze, hazeHeight: backdropHazeHeight ?? base.hazeHeight },
  };
}
