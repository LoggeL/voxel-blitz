import { DEFAULT_DIMENSIONS } from '../../../shared/world/dimensions.js';
// Sky assembly: an atmosphere dome with in-shader sun, cumulus, cirrus and
// overcast layers (one tileable noise sheet, sky-noise.js, so Low stays cheap),
// plus drifting blocky puffs for the maps that ask for that look (Minecraft,
// Bikini Bottom).
//
// Design note: the sun is baked INTO the dome shader instead of being a separate
// additive sprite. Two reasons:
//  1. A real 900-unit-distant sprite depends on camera.far (>900) or it vanishes,
//     and a close-by depth-tested-free sprite lands in the transparent pass where
//     it would paint OVER terrain. In-shader costs nothing and cannot break.
//  2. Same trick protects the dome itself: its vertex shader clamps gl_Position.z
//     to just inside the clip volume, so the sky renders regardless of how tight
//     the main camera's far plane is, and behind everything that wrote depth.

import * as THREE from '../vendor/three.module.js';
import { mulberry32 } from '../../../shared/noise.js';
import { SEED } from '../../../shared/world/blocks.js';
import { createSkyNoiseTexture } from './sky-noise.js';

/** Canonical sunlight direction (matches WorldView's DirectionalLight placement). */
export const SUN_DIR = new THREE.Vector3(60, 90, 20).normalize();

const SKY_TOP_HEX = '#2c63b8';
const SKY_HORIZON_HEX = '#aee0f4';
const SKY_RADIUS = 480;
/** renderOrder of the dome within the opaque draws; what belongs on the sky (stars) follows it. */
export const SKY_ORDER = 900;

const CLOUD_COUNT = 14;
const CLOUD_Y = 46;
const CLOUD_SPEED = 1.6;        // units/s along +x
const CLOUD_SPAN = 240;         // drift wrap bounds: map center +/- span
const CLOUD_OPACITY = 0.85;

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w * 0.9999999;   // always inside the clip volume
}`;

const SKY_FRAG = /* glsl */ `
uniform vec3 topColor;
uniform vec3 horizonColor;
uniform vec3 sunDir;
uniform sampler2D noiseMap;
uniform vec3 hazeColor;
uniform float hazeMix;
uniform float sunDisc;
uniform float skyHaze;
uniform vec3 glowColor;
uniform float glow;
uniform float overcast;
uniform vec3 deckColor;
uniform float sunGlow;
uniform float cloudCover;
uniform vec3 cloudLit;
uniform vec3 cloudShade;
uniform float cirrus;
uniform float skyDetail;       // 0 on Low: no cirrus, no cloud self-shadow
uniform float cloudTime;
uniform vec3 midColor;
uniform float midAt;
varying vec3 vDir;
// Cumulus: x = signed density (broad masses, rounded billows, ragged fine
// edges), y = the billow value, which also shades the lumps inside a cloud.
// Billows and fine grain only round and fray the rim of a mass: far outside
// one they would scatter loose confetti, deep inside they would punch
// pinholes. soft (a mip bias) blurs far banks, so their foreshortened detail
// never combs into streaks.
vec2 cumulus(vec2 p, float threshold, float soft) {
  float base = texture2D(noiseMap, p * 0.115, soft * 0.5).r - threshold;
  float billow = texture2D(noiseMap, p * 0.31 + vec2(0.37, 0.11), soft).g;
  float fine = texture2D(noiseMap, p * 1.07 + vec2(0.71, 0.53), soft).g;
  float detail = (billow - 0.5) * 0.33 + (fine - 0.5) * 0.1;
  detail *= detail > 0.0 ? smoothstep(-0.11, 0.0, base) : 1.0 - smoothstep(0.05, 0.2, base);
  return vec2(base + detail, billow);
}
void main() {
  vec3 d = normalize(vDir);
  float y = max(d.y, 0.0);
  float sd = max(dot(d, sunDir), 0.0);
  vec3 col = mix(horizonColor, topColor, pow(y, 0.55));
  // Optional third stop (midAt 0 = off): a two-colour mix of a warm horizon
  // and a blue zenith passes through dusty pink; a pale gold stop between
  // them keeps a golden-hour sky gold below and blue-violet above.
  if (midAt > 0.0) {
    float h = pow(y, 0.65);
    col = h < midAt ? mix(horizonColor, midColor, h / midAt)
      : mix(midColor, topColor, smoothstep(0.0, 1.0, (h - midAt) / (1.0 - midAt)));
  }
  // Clear air scatters least overhead and away from the sun: the zenith deepens.
  col *= 1.0 - 0.2 * smoothstep(0.2, 1.0, y) * (1.0 - sd) * (1.0 - overcast);
  // Moods (uniform-only, so every map shares one sky program):
  // haze pulls the sky toward the horizon tone, strongest low down;
  if (skyHaze > 0.0) {
    float band = 1.0 - smoothstep(0.0, 0.55, abs(d.y));
    col = mix(col, horizonColor, skyHaze * (0.35 + 0.65 * band));
  }
  vec2 drift = vec2(cloudTime * 0.007, cloudTime * 0.0021);
  // high ice streaks, drawn out along the upper wind;
  if (cirrus > 0.0 && skyDetail > 0.5) {
    vec2 q = d.xz / (y + 0.16);
    q = vec2(q.x * 0.8 + q.y * 0.6, q.y * 0.8 - q.x * 0.6) + drift * 0.4;
    float warp = texture2D(noiseMap, q * 0.09).b - 0.5;
    float streak = texture2D(noiseMap, vec2(q.x * 0.055, q.y * 0.34 + warp * 0.28)).b;
    float fibre = texture2D(noiseMap, vec2(q.x * 0.19, q.y * 1.5 + warp * 0.9)).r;
    float patches = smoothstep(0.34, 0.74, texture2D(noiseMap, q * 0.047 + 0.43).r);
    float ice = smoothstep(0.42, 0.9, streak * 0.62 + fibre * 0.38) * patches;
    col = mix(col, mix(cloudLit, horizonColor, 0.22),
      ice * cirrus * 0.8 * smoothstep(0.04, 0.3, d.y) * (1.0 - overcast));
  }
  // an overcast deck: layered grey cloud base projected on a plane overhead;
  if (overcast > 0.0) {
    vec2 p = d.xz / (y + 0.12) * 1.4 + drift;
    // Toward the horizon the two finer octaves read blurred mips (no combed grain).
    float soft = (1.0 - smoothstep(0.12, 0.5, y)) * 1.6;
    float n = texture2D(noiseMap, p * 0.13).r * 0.62 + texture2D(noiseMap, p * 0.37 + 0.31, soft * 0.6).g * 0.23
      + texture2D(noiseMap, p * 0.95 - 0.17, soft).b * 0.15;
    // Heavy bellies and thin bright seams; the hidden sun lights its quarter.
    vec3 deck = deckColor * (0.5 + n * n * 1.9) + deckColor * pow(sd, 5.0) * 0.3;
    float above = smoothstep(-0.02, 0.22, d.y);
    col = mix(col, deck, overcast * above * (0.62 + 0.38 * smoothstep(0.3, 0.7, n)));
  }
  // cumulus on a curved shell, so banks shrink and crowd toward the horizon;
  float veil = 0.0;
  if (cloudCover > 0.0) {
    // Distance to the shell in layer heights: 1 overhead, 7 at the horizon (a
    // tighter curve than a flat sheet, so low banks are not squashed to slivers).
    float reach = sqrt(576.0 * y * y + 49.0) - 24.0 * y;
    vec2 p = d.xz * reach * 1.55 + drift * 3.0;
    float threshold = mix(0.833, 0.353, cloudCover);
    float soft = smoothstep(1.5, 3.6, reach) * 1.3;
    vec2 here = cumulus(p, threshold, soft);
    float body = here.x;
    float density = smoothstep(0.0, 0.2, body);
    // Self shadow: how much cloud lies between this point and the sun.
    vec2 toSun = sunDir.xz / max(length(sunDir.xz), 1e-4);
    float thick = smoothstep(0.04, 0.36, body);
    float shadow = thick;
    if (skyDetail > 0.5) shadow = smoothstep(-0.03, 0.3, cumulus(p + toSun * 0.4, threshold, soft).x);
    // Billows shade the lumps: strongly at the rim, softly inside, where the
    // full strength printed round light dots across a dark belly.
    float lumps = (here.y - 0.5) * mix(0.7, 0.35, thick);
    float lit = clamp(1.0 - 0.56 * shadow - 0.38 * thick + 0.3 * (1.0 - density) + lumps, 0.0, 1.0);
    // The core keeps a share of the sunlit colour: a belly in the bare shade
    // tone matches a dusk zenith and reads as a hole torn through the cloud.
    vec3 cloud = mix(cloudShade, cloudLit, 0.18 + 0.82 * lit);
    // Silver lining: thin rims light up around the sun.
    cloud += cloudLit * pow(sd, 9.0) * (1.0 - thick) * 0.55 * min(sunDisc, 1.0);
    // Aerial perspective: far banks take the colour of the air in front of them.
    cloud = mix(cloud, col, smoothstep(1.5, 6.4, reach) * 0.78);
    veil = density * smoothstep(0.012, 0.1, d.y) * 0.97;
    col = mix(col, cloud, veil);
  }
  // ground haze in the fog's own colour, so far terrain melts into the sky
  // (under a deck the murk reaches higher, so fogged ridges never stand paler
  // than the sky behind them);
  col = mix(col, hazeColor, hazeMix * exp(-y * mix(17.0, 5.0, overcast)));
  // and a warm band hugging the horizon (ash glow, dusk).
  col += glowColor * glow * exp(-abs(d.y) * 7.0);
  // Golden hour: a wide warm band, brightest under the sun's azimuth and
  // climbing higher there (sunGlow 0 = off, so every other map is unchanged).
  if (sunGlow > 0.0) {
    vec2 flatD = d.xz / max(length(d.xz), 1e-4);
    vec2 flatS = sunDir.xz / max(length(sunDir.xz), 1e-4);
    float toward = 0.5 + 0.5 * dot(flatD, flatS);
    col += glowColor * sunGlow * (0.3 + 0.7 * toward * toward) * exp(-y * 3.2);
  }
  // Sun: a small hard disc above 1.0 (HDR tiers bloom it), a tight corona and
  // a wide forward-scatter wash; clouds hide the disc, overcast sets sunDisc 0.
  float clear = 1.0 - veil * 0.92;
  col += vec3(1.00, 0.96, 0.86) * smoothstep(0.99986, 0.99993, sd) * 3.2 * sunDisc * clear * clear;
  col += vec3(1.00, 0.90, 0.68) * pow(sd, 700.0) * 0.7 * sunDisc * clear;
  col += vec3(1.00, 0.92, 0.76) * pow(sd, 48.0) * 0.16 * sunDisc * clear;
  col += vec3(1.00, 0.93, 0.80) * pow(sd, 7.0) * 0.07 * sunDisc;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const _tmpVec = new THREE.Vector3();

/**
 * Adds sky dome + clouds to the scene.
 * @returns {((dt:number)=>void) & {ready:Promise<void>, dispose:()=>void}} cloud updater with owned-resource cleanup.
 */
export function installSky(scene, palette = {}, dimensions = DEFAULT_DIMENSIONS, { detail = true } = {}) {
  const MAP_CX = dimensions.sx / 2, MAP_CZ = dimensions.sz / 2;
  const group = new THREE.Group();
  group.name = 'sky';
  const noise = createSkyNoiseTexture();

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(SKY_RADIUS, 32, 16),
    new THREE.ShaderMaterial({
      uniforms: {
        topColor: { value: new THREE.Color(palette.skyTop || SKY_TOP_HEX) },
        horizonColor: { value: new THREE.Color(palette.skyHorizon || SKY_HORIZON_HEX) },
        sunDir: { value: Array.isArray(palette.sunDir)
          ? new THREE.Vector3(...palette.sunDir).normalize() : SUN_DIR.clone() },
        sunDisc: { value: palette.sunDisc ?? 1 },
        skyHaze: { value: palette.skyHaze ?? 0 },
        glowColor: { value: new THREE.Color(palette.horizonGlow || '#000000') },
        glow: { value: palette.horizonGlow ? palette.horizonGlowStrength ?? 0.2 : 0 },
        overcast: { value: palette.overcast ?? 0 },
        deckColor: { value: new THREE.Color(palette.deckColor || palette.cloud || '#ffffff') },
        sunGlow: { value: palette.sunGlow ?? 0 },
        cloudCover: { value: palette.cloudLayer?.cover ?? 0 },
        cloudLit: { value: new THREE.Color(palette.cloudLayer?.lit || '#ffffff') },
        cloudShade: { value: new THREE.Color(palette.cloudLayer?.shade || '#8890a0') },
        cloudTime: { value: 0 },
        midColor: { value: new THREE.Color(palette.skyMid || '#ffffff') },
        midAt: { value: palette.skyMid ? palette.skyMidAt ?? 0.35 : 0 },
        cirrus: { value: palette.cirrus ?? 0 },
        skyDetail: { value: detail ? 1 : 0 },
        noiseMap: { value: noise },
        hazeColor: { value: new THREE.Color(palette.fog || SKY_HORIZON_HEX) },
        hazeMix: { value: palette.fog ? 0.85 : 0 },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    }),
  );
  dome.name = 'skydome';
  // Last of the opaque draws, at the far plane: the depth test keeps the clouds from being computed
  // behind terrain. Transparent draws still come after it.
  dome.renderOrder = SKY_ORDER;
  dome.frustumCulled = false;
  dome.onBeforeRender = (_renderer, rendered, camera) => {
    // The horizon haze follows the live fog (weather blends it mid-match).
    if (rendered?.fog) dome.material.uniforms.hazeColor.value.copy(rendered.fog.color);
    dome.position.copy(camera.getWorldPosition(_tmpVec));
    dome.updateMatrixWorld();         // apply THIS frame, no follow-lag
  };
  group.add(dome);

  const cloudMat = new THREE.MeshBasicMaterial({
    color: palette.cloud || 0xffffff,
    transparent: true,
    opacity: CLOUD_OPACITY,
  });
  // Note: no flatShading flag needed - MeshBasicMaterial is unlit, so the blocky
  // faces already read flat.

  // Large worlds lift, spread and scale the puffs (palette.clouds), so they
  // drift over the whole battlefield above every ridge.
  const cloudConfig = palette.clouds && typeof palette.clouds === 'object' ? palette.clouds : {};
  const cloudCount = Number.isInteger(cloudConfig.count) ? cloudConfig.count : CLOUD_COUNT;
  const cloudY = Number.isFinite(cloudConfig.y) ? cloudConfig.y : CLOUD_Y;
  const cloudSpan = Number.isFinite(cloudConfig.span) ? cloudConfig.span : CLOUD_SPAN;
  const cloudScale = Number.isFinite(cloudConfig.scale) ? cloudConfig.scale : 1;
  const rng = mulberry32(SEED ^ 0xC10D5EED);
  const clouds = [];
  // Low blocky puffs must never sit on the distant backdrop (map-backdrop.js,
  // built before the sky): seen against a ridge they shrink it to a model.
  // Each puff fades out while its line of sight would land on the landform
  // ring; per-puff material clones share one program, opacity is a uniform.
  const guard = scene.getObjectByName?.('map-backdrop')?.userData?.cloudGuard || null;
  const cloudMats = [];
  for (let i = 0; i < cloudCount; i++) {
    const material = guard ? cloudMat.clone() : cloudMat;
    if (guard) cloudMats.push(material);
    const mesh = new THREE.Mesh(buildPuffGeometry(rng), material);
    mesh.position.set(
      MAP_CX + (rng() - 0.5) * cloudSpan * 2,
      cloudY + rng() * 6 * cloudScale,
      MAP_CZ + (rng() - 0.5) * cloudSpan * 2,
    );
    if (cloudScale !== 1) mesh.scale.set(cloudScale, cloudScale * 0.8, cloudScale);
    if (guard) mesh.onBeforeRender = guardCloud(mesh, material, guard);
    clouds.push(mesh);
    group.add(mesh);
  }
  // An overcast deck already is the cloud layer; the puffs would read as scud boxes.
  if ((palette.overcast ?? 0) >= 0.5 || palette.clouds === false) {
    for (const cloud of clouds) cloud.visible = false;
  }

  scene.add(group);

  let disposed = false;
  const update = function update(dt) {
    if (disposed || !(dt > 0)) return;
    dome.material.uniforms.cloudTime.value = (dome.material.uniforms.cloudTime.value + dt) % 36000;
    const dx = CLOUD_SPEED * cloudScale * dt;
    const maxX = MAP_CX + cloudSpan;
    const span = cloudSpan * 2;
    for (const c of clouds) {
      c.position.x += dx;
      if (c.position.x > maxX) c.position.x -= span;
    }
  };
  update.ready = Promise.resolve();
  // The dome's mood uniforms, for runtime blends (Conquest weather: conquest-weather-view.js).
  update.uniforms = dome.material.uniforms;
  update.dispose = () => {
    if (disposed) return;
    disposed = true;
    group.removeFromParent();
    dome.geometry.dispose();
    dome.material.dispose();
    noise.dispose();
    for (const cloud of clouds) cloud.geometry.dispose();
    for (const material of cloudMats) material.dispose();
    cloudMat.dispose();
    group.clear();
    clouds.length = 0;
  };
  return update;
}

/**
 * Per-puff fade against the backdrop. The sight line from the camera through
 * the puff's lower near edge is followed to the backdrop's inner circle: if it
 * arrives there between the ground and the ridge top it would draw the puff
 * over the landforms, so the puff fades (opacity uniform, draw range 0 once
 * invisible). Allocation-free; called for every camera that renders it.
 */
function guardCloud(mesh, material, guard) {
  const geometry = mesh.geometry;
  return (_renderer, _scene, camera) => {
    const cam = camera.matrixWorld.elements;
    const px = cam[12], py = cam[13], pz = cam[14];
    const dx = mesh.position.x - px, dz = mesh.position.z - pz;
    const d = Math.hypot(dx, dz) + 1e-3;
    const ux = dx / d, uz = dz / d;
    const ox = px - guard.cx, oz = pz - guard.cz;
    const b = ox * ux + oz * uz;
    const c = ox * ox + oz * oz - guard.radius * guard.radius;
    const reach = Math.max(1, -b + Math.sqrt(Math.max(0, b * b - c)));
    const slope = (mesh.position.y - 1 - py) / Math.max(1, d - 12);
    const y = py + slope * reach;
    const k = Math.max(smooth01(guard.top, guard.top + 14, y), 1 - smooth01(guard.ground - 12, guard.ground, y));
    material.opacity = CLOUD_OPACITY * k;
    geometry.drawRange.count = k > 0.01 ? Infinity : 0;
  };
}

function smooth01(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * Merge a handful of randomly-sized boxes into one BufferGeometry per cloud
 * puff (one draw call per puff, 14 total).
 */
function buildPuffGeometry(rng) {
  const positions = [];
  const normals = [];
  const index = [];
  let base = 0;
  const boxes = 3 + ((rng() * 4) | 0);   // 3..6 blobs per puff
  for (let b = 0; b < boxes; b++) {
    const g = new THREE.BoxGeometry(
      7 + rng() * 11,
      3 + rng() * 4,
      6 + rng() * 9,
    );
    g.translate((rng() - 0.5) * 16, rng() * 2.4, (rng() - 0.5) * 12);
    positions.push(...g.attributes.position.array);
    normals.push(...g.attributes.normal.array);
    const ia = g.index.array;
    for (let i = 0; i < ia.length; i++) index.push(ia[i] + base);
    base += g.attributes.position.count;
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(new THREE.Uint32BufferAttribute(index, 1));
  geo.computeBoundingSphere();
  return geo;
}
