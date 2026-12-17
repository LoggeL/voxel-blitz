import { redrockAtmosphere, resolveRedrockWeather } from './redrock-atmosphere.js';
import { fjordAtmosphere, resolveFjordWeather } from './fjord-atmosphere.js';
import { longwatchAtmosphere, resolveLongwatchWeather } from './longwatch-atmosphere.js';
import { isBattlefieldMap } from '../../../shared/world/battlefields.js';

/**
 * Per-map atmosphere. Colours, fog, sun placement, the post grade and the
 * voxel light floor all live here so a map's mood is one reviewable block.
 *   sunDir    direction TO the sun; elevation stays at or above ~45 degrees so
 *             baked shadows never swallow a main lane
 *   sunDisc   sky disc/halo strength (0 = overcast)
 *   clouds    cloudLayer { cover 0..1, lit, shade } cumulus and cirrus 0..1 ice
 *             streaks painted in the dome (sky.js); clouds: true keeps the
 *             blocky puffs instead
 *   sky moods (sky.js, uniforms only): skyHaze 0..1 pulls the sky toward
 *             skyHorizon; horizonGlow + horizonGlowStrength add a warm band;
 *             overcast 0..1 lays a grey deck (deckColor) over a panorama-free sky
 *   grade     post-process grade (combat-post-process.js resolveGrade)
 *   light     voxel light: minSky floor for fully enclosed rooms; shadow = share
 *             of the sun a baked or mapped shadow takes away
 *   envIntensity  image-based light on PBR weapons and props
 *   water     fluid surfaces: sky `reflection` (fresnel weight), bank `foam` and
 *             `foamLight` (foam brightness for the map's light level; indoor < 1)
 */
const DEFAULT = Object.freeze({
  fog: '#b4cde1', density: 0.0036, skyTop: '#397fc4', skyHorizon: '#b3ddf5',
  skyLight: '#c2dafc', groundLight: '#948873', sun: '#ffedd2',
  ambient: 0.9, sunlight: 2.4, cloud: '#ffffff',
  sunDir: Object.freeze([60, 90, 20]), sunDisc: 1, envIntensity: 0.45,
  // Clear daylight keeps colour in the buildings and props, without a sepia cast.
  grade: Object.freeze({}),
  light: Object.freeze({ minSky: 0.5, shadow: 0.88 }),
  water: Object.freeze({ reflection: 0.5, foam: 0.85, foamLight: 1 }),
});
/** Fair-weather sky of the arenas (the battlefields author their own). */
const clouds = (cover, lit = '#fffbf5', shade = '#8da2c0') => Object.freeze({ cover, lit, shade });
const DAY_SKY = Object.freeze({ clouds: false, cloudLayer: clouds(0.42), cirrus: 0.45 });
const PALETTES = {
  harbor: { cloudLayer: clouds(0.54, '#fbfbf8', '#7f93ab'), cirrus: 0.3, skyTop: '#467d99', skyHorizon: '#bedbe8', fog: '#bbd7e2',
    groundLight: '#66858c', skyLight: '#c8e4fa', sun: '#ffeccc', ambient: 0.94, sunlight: 2.6, density: 0.0018,
    // Cool morning over the water: low-ish eastern sun, teal shadows.
    sunDir: [85, 95, -35], grade: { shadowTint: [-0.007, 0.002, 0.012], saturation: 0.97 } },
  canyon: { cloudLayer: clouds(0.2, '#fff6e8', '#b3aca8'), cirrus: 0.75, fog: '#dfd3b9', groundLight: '#b49872',
    skyLight: '#cfdff2', sun: '#ffe7c0', ambient: 0.92, sunlight: 2.7, density: 0.0018,
    sunDir: [-55, 85, 45], grade: { highlightTint: [0.022, 0.01, -0.01], saturation: 1.0 } },
  foundry: { skyTop: '#367ab9', skyHorizon: '#b7dced', groundLight: '#869277',
    sunDir: [50, 95, -40] },
  // Afternoon over the goods yard: a warm sun from the south side, so neither team
  // faces into it. The open fill keeps players readable in the shade of the
  // containers and under LOW's baked light.
  depot: { skyTop: '#4a7fb4', skyHorizon: '#e4dccb', groundLight: '#a8a092', sunDir: [-18, 92, 56], sun: '#ffe3bd',
    ambient: 1.14, sunlight: 2.4, light: { minSky: 0.68, shadow: 0.7 } },
  citadel: { skyTop: '#377fc1', skyHorizon: '#bcdef2', groundLight: '#8b9078',
    sunDir: [40, 90, 55], grade: { saturation: 0.99 } },
  solstice: { cloudLayer: clouds(0.2, '#fff6e8', '#b3aca8'), cirrus: 0.75, skyTop: '#378bc9', skyHorizon: '#bce5f7',
    groundLight: '#a39a80', density: 0.003, sunDir: [30, 110, 25], sunlight: 2.4,
    grade: { highlightTint: [0.02, 0.012, -0.006], saturation: 0.99 } },
  caldera: { cloudLayer: clouds(0.68, '#f4e6da', '#67606a'), cirrus: 0.2, skyTop: '#5686b4', skyHorizon: '#c1d7e8',
    groundLight: '#8e8486', sun: '#ffdcb4', sunlight: 2.2, sunDisc: 0.55, sunDir: [-60, 85, -30],
    // Warm ash glow low on the horizon; the fog follows it so the volcano ridge melts in.
    fog: '#c3beb8', horizonGlow: '#ff8a45', horizonGlowStrength: 0.16,
    // Ash haze: warmer highlights, desaturated shadows with only a faint warm lean
    // (no contrast boost: the dark basalt under the overhangs must keep its grout).
    grade: { highlightTint: [0.028, 0.008, -0.012], shadowTint: [0.002, 0.001, 0.0], saturation: 1.0 } },
  nuketown: { cloudLayer: clouds(0.3, '#fff6ea', '#98a6bd'), cirrus: 0.65, skyTop: '#3987c9', skyHorizon: '#bee6fa', groundLight: '#999474', density: 0.003,
    sunDir: [55, 100, 35], grade: { saturation: 1.0 } },
  dust2: { cloudLayer: clouds(0.2, '#fff6e8', '#b3aca8'), cirrus: 0.75, skyTop: '#438fc9', skyHorizon: '#d5e6ec',
    groundLight: '#bb9e76', sun: '#ffe8c4', density: 0.0028, sunlight: 2.6, sunDir: [70, 85, -30],
    grade: { highlightTint: [0.024, 0.012, -0.01], shadowTint: [-0.006, 0.0, 0.012], saturation: 0.99 },
    // Sandstone tunnels and stairwells: a higher enclosed floor keeps treads readable.
    light: { minSky: 0.62 } },
  killhouse: { skyTop: '#4e8dc5', skyHorizon: '#c9e5f5', groundLight: '#948e82', ambient: 0.92,
    sunDir: [45, 100, 50] },
  // Bright overworld day; the fog colour matches the map's env_fog_controller (173 199 255).
  minecraft_b5: { clouds: true, cloudLayer: null, cirrus: 0, skyTop: '#3d8fe0', skyHorizon: '#c4dcff', fog: '#adc7ff', groundLight: '#86a06c',
    sun: '#fff0d8', ambient: 0.94, sunlight: 2.3, density: 0.0022, grade: { saturation: 1.02, contrast: 1.03 }, light: { minSky: 0.44 } },
  // Bright seaside day through the foyer glazing and the roof skylights; the
  // long pool sight lines want thin, cool fog (sky_camera fog 225 242 237).
  // A warm sun over pale aqua bounce light keeps the roofed hall airy.
  waterworld: { skyTop: '#3d95dc', skyHorizon: '#cfe7f7', fog: '#d6ecec', groundLight: '#a9c3c4',
    skyLight: '#eef8ff', sun: '#fff0d4', ambient: 1.08, sunlight: 2.15, density: 0.0014,
    sunDir: [45, 95, 40],
    grade: { saturation: 1.02, shadowTint: [-0.006, 0.003, 0.012], highlightTint: [0.014, 0.006, -0.006] },
    light: { minSky: 0.62 }, envIntensity: 0.6,
    // Turquoise pool water. Under a roof it mirrors only a little sky and no
    // clouds, with a narrow dim foam lip (the fluid pass has no voxel light).
    // The body colours stay this deep so swimmers keep their contrast.
    water: { reflection: 0.22, clouds: 0, foam: 0.5, foamLight: 0.68,
      shallow: '#7fd2ce', deep: '#136c90', tile: 0.16, specular: 0.9 } },
  // Industrial reactor yard: grey-green haze, cool grade, softened sun.
  reactor: { cloudLayer: clouds(0.66, '#e6ebe8', '#74858f'), cirrus: 0.15, skyTop: '#4d6f86', skyHorizon: '#b9c9cf', fog: '#aebcbf', groundLight: '#5f6a66', skyHaze: 0.5,
    skyLight: '#c6d8e4', sun: '#f8ead6', ambient: 0.92, sunlight: 2.05, density: 0.0032, sunDisc: 0.6,
    sunDir: [-40, 95, -45],
    grade: { shadowTint: [-0.002, 0.005, 0.006], highlightTint: [0.006, 0.008, 0.0], saturation: 0.98 } },
  // Overcast dam crossing: procedural grey deck (no panorama, no sun disc),
  // grey scud for the voxel clouds and fog matched to the horizon.
  causeway: { cloudLayer: clouds(0.55, '#bcc5cc', '#67737e'), cirrus: 0, skyTop: '#87949c', skyHorizon: '#bac4c9', fog: '#b8c2c7', density: 0.0026, groundLight: '#5d6e70',
    overcast: 0.85, deckColor: '#a7b1b7', cloud: '#b1babf',
    sun: '#fff9f0', ambient: 0.96, sunlight: 0.95, sunDisc: 0, sunDir: [20, 120, 30],
    grade: { saturation: 0.92, contrast: 1.02, shadowTint: [-0.003, 0.002, 0.008], highlightTint: [0.0, 0.004, 0.008] },
    light: { minSky: 0.54, shadow: 0.55 } },
  // Sunlit shallow sea: teal gradient, pink puff clouds read as "sky flowers",
  // soft overhead surface glow. skybox: null keeps the clouds visible; fog
  // stays under the 0.007 bot-fairness cap (bots see through client fog).
  bikini_bottom: { clouds: true, cloudLayer: null, cirrus: 0, skyTop: '#0b5a86', skyHorizon: '#46c2d4', fog: '#3aa8bf', density: 0.0062,
    skyLight: '#c8f6ff', groundLight: '#d8c48c', sun: '#eafcff', ambient: 0.98, sunlight: 1.05, cloud: '#ffd6ec',
    sunDisc: 0.35, sunDir: [20, 120, 10],
    grade: { shadowTint: [-0.01, 0.008, 0.02], highlightTint: [0.0, 0.01, 0.012], saturation: 1.1 },
    light: { minSky: 0.4, shadow: 0.6 }, envIntensity: 0.55 },
  // Ashfall: smelter-colony dusk. Deep violet zenith over a burning orange
  // horizon, a low western sun (about 34 degrees: long shadows, the alleys still
  // readable), ember haze, warm highlights and cool violet shadows dark enough
  // for the work lamps and the slag to glow.
  ashfall: { cirrus: 0.5, skyTop: '#2c2452', skyHorizon: '#f2803e', skyMid: '#b65c5c', skyMidAt: 0.3,
    fog: '#8d5a4a', density: 0.002, horizonGlow: '#ff6a1e', horizonGlowStrength: 0.32, sunGlow: 0.45,
    // Heavy dusk banks lit from below the western sun.
    cloudLayer: { cover: 0.42, lit: '#ff9f62', shade: '#4c3656' }, cloud: '#e48a60',
    skyLight: '#8f80bc', groundLight: '#6e4232', sun: '#ffa35e', ambient: 0.7, sunlight: 2.0,
    sunDir: [-75, 56, 22], sunDisc: 1.4, envIntensity: 0.38,
    grade: { highlightTint: [0.05, 0.012, -0.03], shadowTint: [-0.01, -0.006, 0.026], saturation: 1.14, contrast: 1.08 },
    // Violet shade stays soft: a deeper shadow reads as a purple glow round bodies.
    light: { minSky: 0.38, shadow: 0.78 } },
};
/**
 * Scenery beyond the walls and in the air (map-backdrop.js, map-ambience.js).
 *   ambience  { kind: dust|sparse|embers|pollen|mist|drizzle|none, ...preset overrides }
 *   backdrop  map-backdrop.js: { style terrain|mesa|industrial|city|harbor|islands|nuketown,
 *               ground (base y), shape mesa|hills|peaks|islands, colors (wall strata),
 *               top/top2 (caps), height [lo, hi] m, near/depth (landform ring, m beyond
 *               the map rectangle), maxRise (height cap per metre of distance), air
 *               { strength, near, far, fog } aerial perspective, open sectors [deg,
 *               0 = +x, 90 = +z], sea, volcano, towers/stacks/cranes [angle, gap, h, r],
 *               skyline [h0, h1] fades it out as the camera rises h0..h1 m above ground }
 */
const SCENERY = {
  dust2: { ambience: { kind: 'dust' },
    // Low, far sandstone mesas that only peek over the walls; the overview
    // camera sees the arena on open sky (skyline fade).
    backdrop: { style: 'terrain', shape: 'mesa', seed: 2, ground: 12.95,
      colors: ['#c4a071', '#ae8a5f', '#d0af80', '#a6825a'], top: '#d6be90', top2: '#cbb080',
      height: [8, 22], near: 135, depth: 100, terrace: 6, scale: 48, band: 3, maxRise: 0.13, baseHaze: 0.3,
      groundColor: '#c09f70', groundHaze: [0.25, 0.9], hazeColor: '#d2b88e', hazeTint: 0.6,
      air: { strength: 0.2, fog: 0.3 }, skyline: [30, 60] } },
  canyon: { ambience: { kind: 'dust', color: '#f1d7b2' },
    backdrop: { style: 'terrain', shape: 'mesa', seed: 3, ground: 14.95,
      colors: ['#c2875a', '#a66b45', '#d49d6b', '#98603f'], top: '#d9ae7c', top2: '#c99a68',
      height: [22, 58], near: 92, depth: 110, terrace: 8, scale: 55, band: 4, maxRise: 0.38, groundColor: '#c59a6a', hazeColor: '#e6d4b8', skyline: [30, 60] } },
  solstice: { ambience: { kind: 'dust', color: '#f7ead0' },
    backdrop: { style: 'terrain', shape: 'mesa', seed: 4, ground: 14.95,
      colors: ['#c3966a', '#a97d56', '#d3a877', '#9c7250'], top: '#dcc196', top2: '#cfae80',
      height: [20, 52], near: 98, depth: 105, terrace: 6, scale: 50, band: 3, maxRise: 0.34, groundColor: '#d2b98e', hazeColor: '#e4d6bc', skyline: [30, 60] } },
  caldera: { ambience: { kind: 'embers' },
    backdrop: { style: 'terrain', shape: 'peaks', seed: 5, ground: 14.95,
      colors: ['#3a3133', '#57494a', '#463b3c', '#6e5d58'], top: '#8a7d74', top2: '#6f6560', crater: '#2a2220', glow: '#ff7a1a',
      height: [14, 44], near: 105, depth: 110, scale: 60, band: 3, maxRise: 0.28, groundColor: '#4a4345', groundHaze: [0.06, 0.9], baseHaze: 0.45,
      volcano: { angle: 268, gap: 165, height: 80, radius: 80, crater: 13, deep: 6 }, air: { strength: 0.52, far: 300 } } },
  foundry: { ambience: { kind: 'embers', density: 0.35, mix: 0.7 },
    backdrop: { style: 'industrial', seed: 6, ground: 14.95, hills: ['#66705d', '#59624f', '#727a63'], hillTop: '#71864f', hillTop2: '#7d8a5c',
      gap: [130, 170], hillHeight: [22, 52], hillNear: 125, maxRise: 0.36, groundColor: '#6c7163', groundHaze: [0.06, 0.9], baseHaze: 0.45, sheds: ['#7d7f82', '#8a6f5c', '#6c7075'], shedCount: 9,
      stacks: [[250, 150, 74, 5], [262, 162, 82, 6], [300, 140, 66, 5], [200, 155, 70, 5], [60, 150, 68, 5]] } },
  depot: {
    backdrop: { style: 'industrial', seed: 7, ground: 14.95, hills: ['#6d7468', '#62685f', '#777d6c'], hillTop: '#768560',
      gap: [125, 165], hillHeight: [22, 52], hillNear: 125, maxRise: 0.36, groundColor: '#6f726d', groundHaze: [0.06, 0.9], baseHaze: 0.45, sheds: ['#7f8386', '#8b6c57', '#5f6f7a', '#a19a8a'], shedCount: 14,
      stacks: [[228, 150, 44, 5], [96, 148, 38, 5]] } },
  reactor: { ambience: { kind: 'sparse', color: '#e6ece6' },
    backdrop: { style: 'industrial', seed: 8, ground: 14.95, hills: ['#687169', '#5c645d', '#737a70'], hillTop: '#6d7a64',
      gap: [125, 170], hillHeight: [22, 50], hillNear: 125, maxRise: 0.36, groundColor: '#62685f', groundHaze: [0.06, 0.9], baseHaze: 0.45, sheds: ['#8b8e8a', '#6e726f'], shedCount: 8, concrete: '#b0b2ad',
      towers: [[222, 175, 56, 20], [248, 195, 62, 22], [200, 205, 52, 18], [38, 185, 54, 20], [300, 190, 58, 20]],
      stacks: [[272, 150, 60, 5]] } },
  // Over the Citadel's curtain wall: wooded foothills rising to bare mountain flanks.
  citadel: { ambience: { kind: 'pollen' },
    backdrop: { style: 'terrain', shape: 'peaks', seed: 9, ground: 14.95,
      colors: ['#4f6146', '#5a6b4c', '#465640', '#687453'], top: '#5f7a45', top2: '#6d854c', rock: '#8b8e86', rockAbove: 34, lip: 0.8,
      height: [18, 54], near: 100, depth: 115, scale: 60, band: 3.5, maxRise: 0.32, groundColor: '#68745a', groundHaze: [0.06, 0.9], baseHaze: 0.45 } },
  nuketown: { ambience: { kind: 'pollen', density: 0.45 },
    backdrop: { style: 'nuketown', lit: true, ground: 13.9, groundColor: '#c4ad83', colors: ['#a79078'] } },
  killhouse: {
    backdrop: { style: 'terrain', shape: 'hills', seed: 10, ground: 14.95,
      colors: ['#6f6a55', '#5e5a48', '#7a735c', '#66614e'], top: '#6f8a4c', top2: '#80905c', lip: 0.8,
      height: [22, 58], near: 92, depth: 105, scale: 55, band: 3.5, maxRise: 0.38, groundColor: '#7c8166', groundHaze: [0.06, 0.9], baseHaze: 0.45 } },
  harbor: { ambience: { kind: 'mist', floor: 15 },
    backdrop: { style: 'harbor', seed: 11, ground: 8, sea: { y: 12.4, color: '#3f7286' },
      colors: ['#8d8f92', '#a39a8a', '#6f7a80', '#b8b1a3'], height: [22, 56], maxRise: 0.36, gap: [120, 160],
      land: { color: '#7b7e7b', y: 15, channel: 64, cityOpen: [[62, 298]] },
      cranes: [[330, 90, 34], [348, 84, 34], [14, 86, 34], [32, 92, 34]], stacks: [],
      headland: ['#6f7564', '#5f6656', '#77725f'], headlandTop: '#6f8a55', headlandSand: '#8f7f58', headlandOpen: [[0, 70], [200, 255], [290, 360]],
      headlandShape: 'islands', headlandHeight: [6, 38], headlandNear: 100, scale: 45,
      baseHaze: 0.15, hazeGround: 12.4, hazeHeight: 10 } },
  // Overcast dam valley: steep grass-topped ridges and the reservoir to the north.
  causeway: { ambience: { kind: 'drizzle' },
    backdrop: { style: 'terrain', shape: 'peaks', seed: 12, ground: 14.95,
      colors: ['#5e6a62', '#6b766d', '#535e57', '#646d60'], top: '#62745a', top2: '#6f7d5f', rock: '#7d8581', rockAbove: 30, lip: 0.8,
      height: [22, 60], near: 95, depth: 110, scale: 65, band: 3.5, maxRise: 0.34, groundColor: '#56635b',
      sea: { y: 33, sides: ['north'], color: '#4b6a72' } } },
  // Ashfall: red mesas round the colony; the smelter works' stacks and cooling towers rise
  // between the canyon rim and the mesas, mostly north-west and south-east (the hero and
  // boulevard views), sooted brick and stained concrete.
  ashfall: { ambience: { kind: 'embers', density: 0.55, mix: 0.6 },
    backdrop: { style: 'terrain', shape: 'mesa', seed: 15, ground: 14.95,
      colors: ['#80392a', '#6c3025', '#97482f', '#5c2b21'], top: '#a0583a', top2: '#8a4a33',
      height: [16, 46], near: 100, depth: 115, terrace: 7, scale: 52, band: 4, maxRise: 0.3,
      groundColor: '#62392b', hazeColor: '#c9714f', hazeTint: 0.32, air: { strength: 0.2, fog: 0.22 }, skyline: [70, 140],
      stacks: [[214, 52, 84, 7], [226, 64, 92, 8], [238, 48, 76, 6], [34, 52, 84, 7], [46, 64, 92, 8], [352, 58, 70, 6]],
      towers: [[198, 78, 58, 20], [256, 70, 62, 22], [18, 78, 58, 20]],
      industry: { white: '#7b6a60', band: '#3b2a25', metal: '#2a2120', concrete: '#9a8a7e', stain: '#4d3b33' } } },
  minecraft_b5: { ambience: { kind: 'sparse' },
    backdrop: { style: 'islands', seed: 13, ground: 35, colors: ['#7c7c7a', '#6e6e6c', '#86786a', '#747472'], top: '#6a9a45', top2: '#5f8f3d',
      sand: '#d9cc93', sandBelow: 2, height: [1, 18], near: 110, depth: 120, scale: 38, band: 2, baseHaze: 0.15, hazeHeight: 6, cell: 4, step: 2, air: { strength: 0.2 }, open: [[240, 300]] } },
  waterworld: { ambience: { kind: 'mist', floor: 8, indoor: 0, fixed: 70, alpha: 0.03 },
    backdrop: { style: 'city', seed: 14, ground: 8.95, colors: ['#b8ad9a', '#9c8f80', '#8a9296'],
      height: [12, 34], gap: [110, 150], count: 20, groundColor: '#7f8a80', hills: ['#6f7d6a', '#65725f'], hillTop: '#7c9160', hillHeight: [10, 26] } },
};
/**
 * Frontier weather moods (mapMeta.conquest.weather, capture override
 * ?weather=). Every preset only changes uniform values, object visibility and
 * the backdrop's baked vertex colours (sky dome, fog, lights, grade, ambience,
 * water, mountain light and haze): the same programs compile for all three,
 * so the mood never touches a program key.
 *   golden    late-afternoon sun from the west-south-west, warm haze, long shadows
 *   mist      valley mist, hazy soft sun, denser fog
 *   overcast  grey deck, no sun disc, flat light
 *   storm     dark slate deck, cold dense fog, dim sun, rain (Conquest dynamic weather:
 *             conquest-weather-view.js blends between these presets at runtime)
 * fogScale multiplies the render-distance profile's ground density and, unless
 * airFogScale is given, its airborne density. Golden thins the ground haze so
 * the flags' landmarks read across the valley; the air keeps the profile's.
 */
export const FRONTIER_WEATHER = Object.freeze(['golden', 'mist', 'overcast', 'storm']);
const FRONTIER_SCENERY = {
  density: 0.002,
  // No blocky puffs: each mood paints its own cloud layer in the sky dome
  // (sky.js cloudLayer), or the overcast deck.
  clouds: false,
  // Horizon mountain ring beyond the map edge: ridged peaks with forested
  // benches and bare rock above 96 m, tallest at the back of the ring, so the
  // valley reads as closed by layered ranges that fade into the air.
  backdrop: Object.freeze({ style: 'terrain', shape: 'peaks', seed: 21, ground: 34,
    colors: ['#6a5d53', '#655950', '#6f6157', '#615549'], top: '#3f5034', top2: '#4d5a39', rock: '#8a7b70', rockAbove: 96,
    forest: Object.freeze({ color: '#3a5230', below: 120 }), snow: Object.freeze({ color: '#ece2d6', above: 205 }),
    lip: 1.2, ambient: 0.36, direct: 0.95, height: [20, 310], near: 40, rise: 60, depth: 430, scale: 150, band: 20, cell: 14, step: 4,
    maxRise: 0.85, risePow: 1.8, jitter: 0.06,
    // Three ranges stacked in depth: rolling forested foothills, mid ridges,
    // then tall sharp peaks that carry snow and the most baked haze.
    ranges: Object.freeze([
      Object.freeze({ near: 40, far: 190, height: [6, 70], scale: 60, sharp: 1.5, haze: 0 }),
      Object.freeze({ near: 150, far: 320, height: [30, 210], scale: 100, sharp: 1.8, haze: 0.14 }),
      Object.freeze({ near: 280, far: 470, height: [40, 520], scale: 150, sharp: 2.4, haze: 0.3 }),
    ]),
    slope: 1.1,
    groundColor: '#5f6340', groundHaze: [0.15, 0.85], groundSkirt: 30, baseHaze: 0.2, hazeHeight: 25,
    air: Object.freeze({ strength: 0.3, near: 600, far: 1400, fog: 0.2 }),
    // Beyond the airspace apron (shared/world/airspace.js) the ranges stand
    // 800 m further out: coarser cells (the same vertex budget on the larger
    // ring) and taller ridges, so they still close the valley from the map.
    airspace: Object.freeze({ cell: 22, step: 6, band: 24,
      ranges: Object.freeze([
        Object.freeze({ near: 40, far: 200, height: [10, 110], scale: 80, sharp: 1.5, haze: 0.05 }),
        Object.freeze({ near: 160, far: 340, height: [40, 300], scale: 120, sharp: 1.8, haze: 0.16 }),
        Object.freeze({ near: 290, far: 470, height: [60, 640], scale: 170, sharp: 2.4, haze: 0.3 }),
      ]),
      height: [30, 420], snow: Object.freeze({ color: '#ece2d6', above: 260 }) }),
    // The outer valley between the map and the ranges (airspace-apron.js):
    // surface kinds in the order of APRON_KIND.
    apron: Object.freeze({ colors: Object.freeze(['#5d7238', '#857d4a', '#a8914e', '#344a2b', '#7d7468', '#9a8a66', '#36505a', '#8a8378']),
      bank: '#6b6648', jitter: 0.08 }) }),
};
/**
 * Weather presets on top of FRONTIER_SCENERY. Golden hour follows the
 * redesign references (docs/design/conquest/redesign/world/): crisp, warm
 * low sun, a readable mid-distance (thin ground haze), a blue-violet zenith
 * over an orange horizon that burns under the sun, scattered lit clouds,
 * cool aerial perspective on the mountain ring (backdropHaze) and a dark,
 * deep river that mirrors the sky.
 *   sunGlow     sky.js: horizon glow strength toward the sun's azimuth
 *   cloudLayer  sky.js: { cover 0..1, lit, shade } pixel-snapped cloud deck
 *   water       fluid-material.js applyWaterPalette: body colours and glint
 */
const FRONTIER_PRESETS = {
  golden: { skyTop: '#8e9ccf', skyHorizon: '#f7b062', skyMid: '#f6d6a0', skyMidAt: 0.3, fog: '#dcb88e', skyHaze: 0.12,
    horizonGlow: '#ff9a40', horizonGlowStrength: 0.16, sunGlow: 0.35,
    cloudLayer: { cover: 0.6, lit: '#ffd49a', shade: '#8f7488' }, cloud: '#ffd2a8', cirrus: 0.55,
    skyLight: '#a3b3d8', groundLight: '#7a5d3c', sun: '#ffc888', ambient: 0.62, sunlight: 2.0,
    sunDir: [-62, 52, 38], sunDisc: 1.4, envIntensity: 0.42, fogScale: 0.36, airFogScale: 1,
    grade: { highlightTint: [0.04, 0.016, -0.02], shadowTint: [-0.01, -0.002, 0.02], saturation: 1.1, contrast: 1.06 },
    light: { minSky: 0.42, shadow: 0.8 },
    ambience: { kind: 'pollen', floor: 20, band: 46, color: '#ffe0a3', color2: '#fff4dc', density: 0.55, sunlit: 0.85 },
    water: { reflection: 0.7, shallow: '#2f4a55', deep: '#132a33', tile: 0.2, specular: 1.1 },
    backdropHaze: '#9da0c8', backdropHazeTint: 0.85, backdropLight: { sun: '#ffd2a6', sky: '#9aa2c2' } },
  mist: { skyTop: '#9aa4c6', skyHorizon: '#e6d6c6', skyMid: '#ece4dc', skyMidAt: 0.3, fog: '#d2d0d2', skyHaze: 0.45,
    horizonGlow: '#ffc79a', horizonGlowStrength: 0.1, sunGlow: 0.12,
    cloudLayer: { cover: 0.25, lit: '#f6eadc', shade: '#b8b8c8' }, cloud: '#e9ecec',
    skyLight: '#d0d6e2', groundLight: '#6d7266', sun: '#ffe2c0', ambient: 0.88, sunlight: 1.25,
    sunDir: [-62, 52, 38], sunDisc: 0.55, envIntensity: 0.5, fogScale: 1.5, airFogScale: 1.2,
    grade: { highlightTint: [0.014, 0.01, 0.0], shadowTint: [-0.004, 0.002, 0.012], saturation: 1.0 },
    light: { minSky: 0.48, shadow: 0.58 },
    ambience: { kind: 'mist', floor: 21.5, band: 5, alpha: 0.07 },
    water: { reflection: 0.8, shallow: '#76878e', deep: '#33464f', tile: 0.25, specular: 0.5 },
    backdropHaze: '#c3bfd0', backdropLight: { sun: '#f4dcc4', sky: '#bcbcd0' }, backdropAirFog: 0.6, backdropBaseHaze: 0.8, backdropHazeHeight: 90 },
  overcast: { skyTop: '#6f7b88', skyHorizon: '#aab3bb', fog: '#a9b1b8', skyHaze: 0.3,
    overcast: 0.88, deckColor: '#929ca6', cloud: '#b0b8bd',
    skyLight: '#c6d0d8', groundLight: '#5c665c', sun: '#eef0ee', ambient: 0.92, sunlight: 0.95,
    sunDir: [-30, 110, 30], sunDisc: 0, envIntensity: 0.5, fogScale: 0.75, airFogScale: 1,
    grade: { saturation: 0.95, contrast: 1.04, shadowTint: [-0.003, 0.002, 0.01], highlightTint: [0.0, 0.004, 0.008] },
    light: { minSky: 0.52, shadow: 0.38 },
    ambience: { kind: 'sparse', floor: 20, band: 40 },
    water: { reflection: 0.85, shallow: '#5b6c72', deep: '#26363d', tile: 0.25, specular: 0.25 },
    backdropHaze: '#99a3ad', backdropLight: { sun: '#c8ccd0', sky: '#a8b2bc' }, backdropAirFog: 0.45, backdropBaseHaze: 0.65 },
  // Design reference: docs/design/conquest/weather/ (storm look).
  storm: { skyTop: '#323a44', skyHorizon: '#6b757e', fog: '#717b84', skyHaze: 0.5,
    overcast: 1, deckColor: '#58626c', cloud: '#737d85',
    skyLight: '#9ba8b4', groundLight: '#3c443c', sun: '#c4ced8', ambient: 0.7, sunlight: 0.38,
    sunDir: [-30, 110, 30], sunDisc: 0, envIntensity: 0.36, fogScale: 1.65, airFogScale: 1.45,
    grade: { exposure: 0.9, saturation: 0.8, contrast: 1.1, shadowTint: [-0.004, 0.003, 0.016], highlightTint: [-0.006, 0.0, 0.01] },
    light: { minSky: 0.5, shadow: 0.18 },
    ambience: { kind: 'rain', floor: 20 },
    water: { reflection: 0.9, shallow: '#45555b', deep: '#1b282e', tile: 0.32, specular: 0.12 },
    backdropHaze: '#6c757d', backdropLight: { sun: '#949ca4', sky: '#7c8791' }, backdropAirFog: 0.85, backdropBaseHaze: 0.9, backdropHazeHeight: 120 },
};

/** The weather a map shows: a capture override, else the authored mapMeta value, else golden (Redrock: desert, Fjord: arctic). */
export function resolveWeather(meta, override = null) {
  if (meta?.id === 'redrock') return resolveRedrockWeather(meta, override);
  if (meta?.id === 'fjord') return resolveFjordWeather(meta, override);
  if (meta?.id === 'longwatch') return resolveLongwatchWeather(meta, override);
  const wanted = override ?? meta?.conquest?.weather ?? null;
  return FRONTIER_WEATHER.includes(wanted) ? wanted : 'golden';
}

function frontierAtmosphere(weather) {
  const preset = FRONTIER_PRESETS[FRONTIER_WEATHER.includes(weather) ? weather : 'golden'];
  const { backdropHaze, backdropHazeTint = 0.55, backdropLight = null, backdropAirFog = null, backdropBaseHaze = null,
    backdropHazeHeight = null, ...rest } = preset;
  const base = FRONTIER_SCENERY.backdrop;
  return {
    ...rest,
    ...FRONTIER_SCENERY,
    weather: FRONTIER_WEATHER.includes(weather) ? weather : 'golden',
    // Denser moods fog the mountain ring more, so it melts into the valley
    // haze instead of standing sharp over a white band.
    backdrop: { ...base, hazeColor: backdropHaze, hazeTint: backdropHazeTint, light: backdropLight,
      air: backdropAirFog == null ? base.air : { ...base.air, fog: backdropAirFog },
      baseHaze: backdropBaseHaze ?? base.baseHaze, hazeHeight: backdropHazeHeight ?? base.hazeHeight },
  };
}

export function mapAtmosphere(mapId, { weather = null } = {}) {
  const palette = mapId === 'frontier' ? frontierAtmosphere(weather)
    : mapId === 'redrock' ? redrockAtmosphere(weather)
    : mapId === 'fjord' ? fjordAtmosphere(weather)
    : mapId === 'longwatch' ? longwatchAtmosphere(weather) : PALETTES[mapId] || {};
  const battlefield = isBattlefieldMap(mapId) || mapId === 'fjord';
  return {
    ...DEFAULT,
    ...(battlefield ? null : DAY_SKY),
    ...palette,
    ...SCENERY[mapId],
    grade: { ...DEFAULT.grade, ...palette.grade },
    light: { ...DEFAULT.light, ...palette.light },
    water: { ...DEFAULT.water, ...palette.water },
  };
}
