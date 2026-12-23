// Graphics quality tiers. A tier only ever changes at map load: every knob
// below either allocates render targets or changes shader program keys, and a
// mid-match switch would recompile every material while players are fighting.
// `auto` starts from the GPU's name, the screen and the CPU (gpu-class.js) and
// is corrected by how this machine's last matches ran. What moves during a
// match is the resolution (adaptive-resolution.js) and load.level
// (load-governor.js).

import { autoTierFor, classifyGpu, historyCap } from './gpu-class.js';

export const GRAPHICS_PREF_KEY = 'vb-graphics-quality';

export const GRAPHICS_TIERS = Object.freeze([
  { value: 'auto', label: 'AUTO' },
  { value: 'minimum', label: 'MINIMUM' },
  { value: 'low', label: 'LOW' },
  { value: 'medium', label: 'MEDIUM' },
  { value: 'high', label: 'HIGH' },
  { value: 'ultra', label: 'ULTRA' },
]);

/**
 * Per-tier knobs. renderScale caps the scene pixel ratio (the device ratio
 * still bounds it); ultra renders at the device ratio for integer-exact
 * texels on HiDPI screens. meshPieces ('planes' | 'full' | false) picks the
 * detail of the procedural mesh pieces built once at map load. loadFloor is
 * the lowest load.level (load-governor.js) of the tier.
 *
 * MINIMUM is LOW for everything that asks for `tier`, plus fewer pixels, plain
 * terrain shading (`plainTerrain`), a composite without edge smoothing and
 * less detailed terrain in the distance. Read `name` to tell the two apart.
 */
export const GRAPHICS_PROFILES = Object.freeze({
  minimum: Object.freeze({
    tier: 'low', name: 'minimum', renderScale: 0.72, msaa: 0, fxaa: false, hdr: false, bloomLevels: 0, ibl: false,
    anisotropy: 1, edgeShading: false, normalMaps: false, terrainDetail: false, organicShapes: false, grassDensity: 0,
    foliageRadius: 0, meshPieces: 'planes', plainTerrain: true, loadFloor: 2,
    ambientParticles: 250, shadowMapSize: 0, ssao: false,
  }),
  low: Object.freeze({
    tier: 'low', name: 'low', loadFloor: 1, renderScale: 1, msaa: 0, hdr: false, bloomLevels: 0, ibl: false,
    anisotropy: 4, edgeShading: false, normalMaps: false, terrainDetail: false, organicShapes: false, grassDensity: 0,
    foliageRadius: 0, meshPieces: 'planes',
    ambientParticles: 250, shadowMapSize: 0, ssao: false,
  }),
  medium: Object.freeze({
    tier: 'medium', name: 'medium', renderScale: 1, msaa: 2, hdr: true, bloomLevels: 3, ibl: true,
    anisotropy: 4, edgeShading: true, normalMaps: false, terrainDetail: false, organicShapes: false, grassDensity: 0.45,
    foliageRadius: 3, meshPieces: 'planes',
    ambientParticles: 600, shadowMapSize: 0, ssao: false,
  }),
  high: Object.freeze({
    tier: 'high', name: 'high', renderScale: 1.35, msaa: 4, hdr: true, bloomLevels: 5, ibl: true,
    anisotropy: 8, edgeShading: true, normalMaps: true, terrainDetail: true, organicShapes: true, organicRadius: 2, grassDensity: 1,
    foliageRadius: 5, meshPieces: 'full',
    ambientParticles: 1200, shadowMapSize: 2048, ssao: true,
  }),
  ultra: Object.freeze({
    tier: 'ultra', name: 'ultra', renderScale: 2, msaa: 4, hdr: true, bloomLevels: 5, ibl: true,
    anisotropy: 16, edgeShading: true, normalMaps: true, terrainDetail: true, organicShapes: true, organicRadius: 4, grassDensity: 1,
    foliageRadius: 8, meshPieces: 'full',
    ambientParticles: 1500, shadowMapSize: 4096, ssao: true,
  }),
});

/** Vehicle geometry (voxel-model/geometry-profile.js, plan D6): LOW and touch get coarser round parts and no skin. */
export const VEHICLE_GEOMETRY = Object.freeze({ full: Object.freeze({ round: true, roundDetail: 'full', skin: true }),
  low: Object.freeze({ round: true, roundDetail: 'low', skin: false }) });

export function normalizeGraphicsQuality(value) {
  return GRAPHICS_TIERS.some(tier => tier.value === value) ? value : 'auto';
}

let preference = 'auto';
try { preference = normalizeGraphicsQuality(localStorage.getItem(GRAPHICS_PREF_KEY)); } catch {}

export function graphicsQuality() { return preference; }

export function setGraphicsQuality(value) {
  preference = normalizeGraphicsQuality(value);
  try { localStorage.setItem(GRAPHICS_PREF_KEY, preference); } catch {}
  return preference;
}

/** Tier `auto` resolves to for this device (deviceFacts() below, or a test's own facts). */
export function autoGraphicsTier(env = {}) {
  return autoTierFor({ ...env, cap: env.cap === undefined ? historyCap(env.renderer) : env.cap });
}

const GPU_NAME_KEY = 'vb-gpu';
let gpuRenderer = '';
try { gpuRenderer = localStorage.getItem(GPU_NAME_KEY) || ''; } catch {}

/** UNMASKED_RENDERER_WEBGL of a context; remembered, so the menu can name the GPU before a match has a renderer. */
export function readGpuName(gl) {
  if (!gl?.getParameter) return gpuRenderer;
  let name = '';
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
  } catch {}
  if (name && name !== gpuRenderer) {
    gpuRenderer = name;
    try { localStorage.setItem(GPU_NAME_KEY, name); } catch {}
  }
  return gpuRenderer;
}

/** Ask a throwaway context for the GPU's name, if no match has told it yet. Software rendering is asked again: it gets fixed. */
export function probeGpuName() {
  if ((gpuRenderer && !softwareRendering()) || typeof document === 'undefined') return gpuRenderer;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    readGpuName(gl);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {}
  return gpuRenderer;
}

/** True when the browser paints 3D on the CPU: no driver, a blocked one, or hardware acceleration switched off. */
export function softwareRendering() { return classifyGpu(gpuRenderer).software; }

/** What `auto` reads about this machine. */
export function deviceFacts() {
  const memory = Number(globalThis.navigator?.deviceMemory), cores = Number(globalThis.navigator?.hardwareConcurrency);
  return {
    touch: isTouchDevice(), deviceMemory: Number.isFinite(memory) ? memory : undefined, cores: cores > 0 ? cores : undefined,
    renderer: gpuRenderer, width: globalThis.innerWidth || undefined, height: globalThis.innerHeight || undefined,
    pixelRatio: globalThis.devicePixelRatio || 1,
  };
}

/**
 * Resolve a preference into concrete knobs for this device. Capability
 * facts clamp the tier: no MSAA without multisampled targets, no HDR target
 * without renderable half floats, and never MSAA on touch devices, whose
 * multisampled depth resolve is unreliable.
 */
export function resolveGraphicsProfile(value = preference, env = {}) {
  const pref = normalizeGraphicsQuality(value);
  const tier = pref === 'auto' ? autoGraphicsTier(env) : pref;
  const base = GRAPHICS_PROFILES[tier];
  const lean = base.tier === 'low';
  const maxSamples = Number.isFinite(env.maxSamples) ? env.maxSamples : 0;
  const msaa = env.touch ? 0 : Math.min(base.msaa, maxSamples);
  const hdr = base.hdr && env.halfFloat === true;
  return Object.freeze({
    ...base,
    preference: pref,
    // Touch GPUs keep the plain voxel faces even on a forced High/Ultra.
    organicShapes: base.organicShapes && !env.touch,
    // Rounded plants and leaf tufts (foliage.js): radius of the tufts in chunks.
    foliageRadius: env.touch ? 0 : base.foliageRadius,
    // Procedural mesh pieces (engine/mesh-pieces): smooth roof planes and lattices on every tier, tile
    // courses and eaves only on High/Ultra; touch GPUs keep the plain planes. Pure geometry: no
    // shader program key, no light count, no draw call changes with it.
    meshPieces: env.touch && base.meshPieces ? 'planes' : base.meshPieces,
    vehicleGeometry: lean || env.touch ? VEHICLE_GEOMETRY.low : VEHICLE_GEOMETRY.full,
    msaa,
    fxaa: msaa === 0 && base.fxaa !== false,
    ssao: base.ssao && !!env.halfFloat,
    hdr,
    bloomLevels: hdr ? base.bloomLevels : 0,
    anisotropy: Math.min(base.anisotropy, Number.isFinite(env.maxAnisotropy) ? env.maxAnisotropy : base.anisotropy),
  });
}

/** Capability facts resolveGraphicsProfile reads from a live WebGLRenderer. */
export function rendererCapabilities(renderer) {
  const caps = renderer?.capabilities;
  const has = (name) => renderer?.extensions?.has?.(name) === true;
  return {
    maxSamples: Number(caps?.maxSamples) || 0,
    maxAnisotropy: typeof caps?.getMaxAnisotropy === 'function' ? caps.getMaxAnisotropy() : 1,
    halfFloat: has('EXT_color_buffer_float') || has('EXT_color_buffer_half_float'),
  };
}

export function isTouchDevice() {
  if (typeof matchMedia !== 'function') return false;
  try { return matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches; } catch { return false; }
}
