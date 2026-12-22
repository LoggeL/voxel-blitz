/** What a litany does to sky, light and ground (ctx.veil in fx/sky.js). `to` = how much of the mood of the wave it covers. */
export const LOOKS = Object.freeze({
  // Lights out. Shapes at fifteen metres, eyes beyond that.
  vigil: { to: 1, hush: 1, shade: 1, seconds: 2.2, wet: 0, tint: [0.05, 0.06, 0.1], preset: {
    skyTop: '#010208', skyHorizon: '#070b16', skyMid: '#03050c', fog: '#05070d', skyHaze: 0.2,
    horizonGlow: '#30140a', horizonGlowStrength: 0.12, sunGlow: 0, sunDisc: 0,
    cloudLayer: { cover: 0.25, lit: '#0c111d', shade: '#04050a' },
    skyLight: '#5f72a6', groundLight: '#15161d', sun: '#93a8de', ambient: 0.24, sunlight: 0.17,
    envIntensity: 0.06, fogScale: 1.25, airFogScale: 1.2,
    grade: { exposure: 1.06, highlightTint: [0, 0.002, 0.014], shadowTint: [-0.004, 0, 0.018], saturation: 0.72, contrast: 1.06 },
    light: { minSky: 0.34, shadow: 0.3 },
    water: { reflection: 0.4, shallow: '#080d15', deep: '#020408', tile: 0.2, specular: 0.2 } } },
  // Lamp oil on everything, and the light of a lamp that needs trimming.
  oil: { to: 0.55, hush: 0, shade: 0, seconds: 2.5, wet: 1, tint: [0.8, 0.72, 0.5], preset: {
    skyTop: '#241f14', skyHorizon: '#a87a34', skyMid: '#5d4a27', fog: '#4d3f26', skyHaze: 0.34,
    horizonGlow: '#ffb04a', horizonGlowStrength: 0.4, sunGlow: 0.3, sunDisc: 0.4,
    cloudLayer: { cover: 0.55, lit: '#b08a4c', shade: '#2b2416' },
    skyLight: '#9c906c', groundLight: '#4c3c22', sun: '#ffc070', ambient: 0.68, sunlight: 1.3,
    envIntensity: 0.6, fogScale: 0.8, airFogScale: 1,
    grade: { exposure: 1.03, highlightTint: [0.03, 0.016, -0.02], shadowTint: [0.002, 0.002, -0.004], saturation: 0.95, contrast: 1.1 },
    light: { minSky: 0.46, shadow: 0.62 },
    water: { reflection: 0.85, shallow: '#3a3018', deep: '#120e06', tile: 0.3, specular: 1.2 } } },
  // Thin, pale, and very quiet.
  gravity: { to: 0.5, hush: 0, shade: 0, seconds: 2.5, wet: 0, tint: [0.75, 0.82, 1.1], preset: {
    skyTop: '#0c1030', skyHorizon: '#8f8ac0', skyMid: '#3e3f78', fog: '#5a5c80', skyHaze: 0.3,
    horizonGlow: '#c0a8ff', horizonGlowStrength: 0.26, sunGlow: 0.2, sunDisc: 1.1,
    cloudLayer: { cover: 0.2, lit: '#a9a6d6', shade: '#34356a' },
    skyLight: '#a3a9dc', groundLight: '#454466', sun: '#dcd8ff', ambient: 0.8, sunlight: 1.3,
    envIntensity: 0.34, fogScale: 0.6, airFogScale: 0.9,
    grade: { exposure: 1.06, highlightTint: [0, 0.002, 0.024], shadowTint: [0, -0.002, 0.026], saturation: 0.82, contrast: 1.04 },
    light: { minSky: 0.5, shadow: 0.7 },
    water: { reflection: 0.6, shallow: '#3a4066', deep: '#12142c', tile: 0.2, specular: 0.9 } } },
});
