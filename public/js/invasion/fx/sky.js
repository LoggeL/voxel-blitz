// Sky and light over the course of the match. See the MODULES note in ../index.js.
//
//   wave 1      the map's own dusk
//   waves 3-6   the last red light drains away
//   waves 7-9   moonlit night: stars, parachute flares over the front, searchlights
//               sweeping from the held command posts
//   wave 12     storm over the night: deck, rain, wet ground, lightning
//   victory     dawn; defeat: a red, smoke-lit night
//
// The mood reaches the world through the weather view (engine/conquest-weather-view.js),
// which already blends sky, fog, lights, grade, water and rain uniform-only: its clear and
// storm looks are replaced by ours and its target mix is set every frame (this module
// updates before it does). Readability at night: a high ambient floor, moonlight from
// behind the defenders, a stronger character rim and flares that are real point lights.
import * as THREE from '../../vendor/three.module.js';
import { SKY_ORDER } from '../../engine/sky.js';
import { blendLooks, weatherLook } from '../../engine/conquest-weather-view.js';
import { CHARACTER_LIGHT, characterLightUniforms } from '../../engine/character-light.js';
import { displaySettings } from '../../ui/display-settings.js';
import { WEATHER_IDS } from '../../../../shared/conquest-weather.js';
import { ENCORE, encoreOf, inEncore } from '../../../../shared/invasion/extras/encore.js';

const clamp01 = v => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
const smooth = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

/** Mood targets of an invasion state: look weights (dusk, deep, night, dawn, defeat), night and storm 0..1. */
export function moodFor(state) {
  const phase = state?.phase ?? 'build', waves = state?.waves || 12, wave = state?.wave || 0;
  if (phase === 'victory') return { weights: [0, 0, 0, 1, 0], night: 0, storm: 0 };
  if (phase === 'defeat') return { weights: [0, 0, 0.25, 0, 0.75], night: 0.25, storm: 0 };
  // The director counts cleared waves while building, so a build phase sits between two waves.
  const at = phase === 'build' ? wave + 0.5 : wave;
  // NIGHT SHIFT (extras/encore) starts where the other doctrines arrive at wave eight.
  const t = clamp01(((encoreOf(state)?.doctrine === 'night' ? Math.max(at, 8.4) : at) - 1) / 8);
  const deep = smooth(0, 0.4, t), dark = smooth(0.4, 0.82, t);
  // The encore is a clear night; the weather comes back with the bosses.
  const storm = inEncore(state) ? (Math.ceil(at) % ENCORE.bossEvery === 0 ? (phase === 'build' ? 0.55 : 1) : 0) : at >= waves ? 1 : at >= waves - 0.5 ? 0.55 : 0;
  return { weights: [1 - deep, deep * (1 - dark), dark, 0, 0], night: smooth(0.3, 0.8, t), storm };
}

const PRESETS = {
  deep: { skyTop: '#1d1c3b', skyHorizon: '#a44a38', skyMid: '#553550', fog: '#503b44', skyHaze: 0.3,
    horizonGlow: '#ff5420', horizonGlowStrength: 0.42, sunGlow: 0.24, sunDisc: 0.5,
    cloudLayer: { cover: 0.48, lit: '#b4584a', shade: '#2e2238' },
    skyLight: '#8079aa', groundLight: '#4f3836', sun: '#ff8a58', ambient: 0.7, sunlight: 1.25,
    envIntensity: 0.3, fogScale: 0.72, airFogScale: 1.05,
    grade: { exposure: 1.03, highlightTint: [0.03, 0.004, -0.016], shadowTint: [-0.006, -0.004, 0.028], saturation: 1.0, contrast: 1.07 },
    light: { minSky: 0.45, shadow: 0.66 },
    water: { reflection: 0.66, shallow: '#343b4a', deep: '#10161f', tile: 0.22, specular: 0.75 } },
  night: { skyTop: '#050916', skyHorizon: '#1d2842', skyMid: '#0d1429', fog: '#1b2334', skyHaze: 0.3,
    horizonGlow: '#ff4a14', horizonGlowStrength: 0.26, sunGlow: 0, sunDisc: 0,
    cloudLayer: { cover: 0.3, lit: '#36425f', shade: '#0b0e1b' },
    skyLight: '#8b9fd0', groundLight: '#35343e', sun: '#b4c7ff', ambient: 0.72, sunlight: 0.95,
    envIntensity: 0.22, fogScale: 0.78, airFogScale: 1,
    grade: { exposure: 1.1, highlightTint: [-0.004, 0.006, 0.022], shadowTint: [-0.006, 0.0, 0.03], saturation: 0.84, contrast: 1.05 },
    light: { minSky: 0.5, shadow: 0.52 },
    water: { reflection: 0.6, shallow: '#1b2838', deep: '#070d17', tile: 0.22, specular: 0.55 } },
  storm: { skyTop: '#04060b', skyHorizon: '#1a1e29', fog: '#1a1f29', skyHaze: 0.55,
    overcast: 1, deckColor: '#1d222e', horizonGlow: '#ff4210', horizonGlowStrength: 0.24, sunDisc: 0,
    skyLight: '#8d9cb8', groundLight: '#2d3034', sun: '#9fb1d4', ambient: 0.78, sunlight: 0.48,
    envIntensity: 0.22, fogScale: 0.98, airFogScale: 1.2,
    grade: { exposure: 1.1, highlightTint: [-0.006, 0.002, 0.018], shadowTint: [-0.006, 0.002, 0.024], saturation: 0.78, contrast: 1.09 },
    light: { minSky: 0.52, shadow: 0.2 },
    water: { reflection: 0.82, shallow: '#1f2a33', deep: '#090e14', tile: 0.32, specular: 0.14 } },
  dawn: { skyTop: '#51619a', skyHorizon: '#f7b894', skyMid: '#d9a6a8', fog: '#b89a9c', skyHaze: 0.22,
    horizonGlow: '#ff9a5a', horizonGlowStrength: 0.26, sunGlow: 0.5, sunDisc: 1.2,
    cloudLayer: { cover: 0.34, lit: '#ffc6a0', shade: '#7b6b8e' },
    skyLight: '#b2bce0', groundLight: '#725b4a', sun: '#ffd0a0', ambient: 0.8, sunlight: 1.9,
    envIntensity: 0.4, fogScale: 0.6, airFogScale: 1,
    grade: { highlightTint: [0.036, 0.016, -0.016], shadowTint: [-0.006, -0.002, 0.02], saturation: 1.05, contrast: 1.05 },
    light: { minSky: 0.45, shadow: 0.75 },
    water: { reflection: 0.75, shallow: '#56646f', deep: '#1d2b37', tile: 0.22, specular: 1.0 } },
  defeat: { skyTop: '#120809', skyHorizon: '#6e1d12', skyMid: '#38100f', fog: '#3a1d1a', skyHaze: 0.5,
    horizonGlow: '#ff3a0c', horizonGlowStrength: 0.42, sunGlow: 0.1, sunDisc: 0,
    cloudLayer: { cover: 0.7, lit: '#7e2b1d', shade: '#170b0c' },
    skyLight: '#9a7a80', groundLight: '#4c2a22', sun: '#ff7a52', ambient: 0.66, sunlight: 0.85,
    envIntensity: 0.26, fogScale: 1.1, airFogScale: 1.2,
    grade: { highlightTint: [0.04, -0.004, -0.02], shadowTint: [0.008, -0.004, 0.008], saturation: 0.86, contrast: 1.08 },
    light: { minSky: 0.46, shadow: 0.45 },
    water: { reflection: 0.7, shallow: '#3b2423', deep: '#120a0a', tile: 0.26, specular: 0.4 } },
};

// Unlit horizon scenery (baked vertex colours) is dimmed by a material tint.
const SCENERY_TINT = [[1, 1, 1], [0.52, 0.45, 0.55], [0.17, 0.21, 0.34], [0.95, 0.9, 0.95], [0.4, 0.2, 0.19]];
const STORM_TINT = [0.1, 0.12, 0.17];
const FLARE_SKY = new THREE.Color('#ffd9a0'), FLARE_GROUND = new THREE.Color('#7a5836');

const FLARE = { max: 6, lights: 2, rise: 2.3, sink: 1.7, fade: 2.4, intensity: 520, range: 190, decay: 1.45 };
const LAMP = { max: 6, height: 8.4, reach: 230, spread: Math.tan(3.4 * Math.PI / 180) };
const EASE_SECONDS = 5.5;

/** Camera-facing additive glows (flares, lamp lenses, eyes in the dark): one instanced draw. */
export class Glows {
  constructor(parent, capacity) {
    this.capacity = capacity;
    this.count = 0;
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.pos = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('iPos', this.pos);
    geometry.setAttribute('iColor', this.col);
    geometry.instanceCount = 0;
    this.material = new THREE.ShaderMaterial({
      uniforms: {},
      vertexShader: /* glsl */ `
attribute vec4 iPos;
attribute vec3 iColor;
varying vec2 vUv;
varying vec3 vColor;
void main() {
  vUv = position.xy;
  vec4 mv = viewMatrix * vec4(iPos.xyz, 1.0);
  float d = max(-mv.z, 0.0);
  float size = iPos.w * (1.0 + d * 0.006);
  vColor = iColor * exp(-d * 0.0016);
  mv.xy += position.xy * size;
  // Drawn nearer along the view ray, so terrain does not cut the halo and it stays on its source.
  mv.xyz *= 1.0 - min(size * 0.35, d * 0.4) / max(d, 0.001);
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: /* glsl */ `
varying vec2 vUv;
varying vec3 vColor;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float a = (exp(-r * r * 160.0) * 5.0 + exp(-r * 7.0) * 0.5) * (1.0 - smoothstep(0.7, 1.0, r));
  gl_FragColor = vec4(vColor * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'invasion-sky-glows';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  begin() { this.count = 0; }

  add(x, y, z, size, color, k) {
    if (this.count >= this.capacity || !(k > 0.003)) return;
    const i = this.count++;
    this.pos.array.set([x, y, z, size], i * 4);
    this.col.array.set([color.r * k, color.g * k, color.b * k], i * 3);
  }

  end() {
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (this.count) { this.pos.needsUpdate = true; this.col.needsUpdate = true; }
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/** Stars and the moon, painted right after the sky dome. */
class Stars {
  constructor(parent, count, moonDir) {
    const positions = new Float32Array((count + 1) * 3), magnitude = new Float32Array(count + 1);
    let seed = 0x1a2b3c;
    const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < count; i++) {
      const y = 0.03 + rand() * 0.97, a = rand() * Math.PI * 2, r = Math.sqrt(1 - y * y);
      positions.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
      magnitude[i] = 0.18 + Math.pow(rand(), 2.6) * 0.82;
    }
    positions.set([moonDir.x, moonDir.y, moonDir.z], count * 3);
    magnitude[count] = 2;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aMag', new THREE.BufferAttribute(magnitude, 1));
    this.uniforms = { uOpacity: { value: 0 }, uTime: { value: 0 }, uScale: { value: 1 } };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
attribute float aMag;
uniform float uTime;
uniform float uScale;
uniform float uOpacity;
varying float vA;
varying float vMoon;
void main() {
  vec3 dir = normalize(position);
  vec4 clip = projectionMatrix * viewMatrix * vec4(dir * 300.0 + cameraPosition, 1.0);
  clip.z = clip.w * 0.9999999;
  gl_Position = clip;
  vMoon = step(1.5, aMag);
  gl_PointSize = mix(1.3 + aMag * 2.1, 96.0, vMoon) * uScale;
  float twinkle = 0.78 + 0.22 * sin(uTime * (1.4 + aMag * 2.0) + aMag * 57.0);
  vA = uOpacity * mix(aMag * twinkle * smoothstep(0.04, 0.3, dir.y), 1.0, vMoon);
}`,
      fragmentShader: /* glsl */ `
varying float vA;
varying float vMoon;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float star = exp(-r * r * 3.5);
  float disc = 1.0 - smoothstep(0.19, 0.215, r);
  float shade = 0.78 + 0.22 * sin(p.x * 23.0 + sin(p.y * 17.0) * 2.0) * sin(p.y * 19.0);
  vec3 moon = vec3(0.82, 0.88, 1.0) * (disc * 1.5 * shade + exp(-r * 4.2) * 0.34 * (1.0 - r));
  vec3 col = mix(vec3(0.74, 0.82, 1.0) * star * 0.95, moon, vMoon);
  gl_FragColor = vec4(col * vA, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
      // Opaque list on purpose: right after the dome, only where the sky shows, and before smoke and glass.
      transparent: false, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.name = 'invasion-stars';
    this.points.frustumCulled = false;
    this.points.renderOrder = SKY_ORDER + 1;
    this.points.visible = false;
    parent.add(this.points);
  }

  update(dt, opacity, scale) {
    this.points.visible = opacity > 0.01;
    this.uniforms.uOpacity.value = opacity;
    this.uniforms.uScale.value = scale;
    this.uniforms.uTime.value = (this.uniforms.uTime.value + dt) % 3600;
  }

  dispose() {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.material.dispose();
  }
}

/** Parachute flares launched from the front post to hang over the ground east of it. */
class Flares {
  constructor(ctx, parent, glows, { capacity, lights }) {
    this.ctx = ctx;
    this.glows = glows;
    this.capacity = capacity;
    this.items = [];
    this.nextAt = 0;
    this.clock = 0;
    this.level = 0;
    this.color = new THREE.Color(1.0, 0.72, 0.4);
    this.trailColor = new THREE.Color(1.0, 0.45, 0.2);
    this.geometry = new THREE.ConeGeometry(1.7, 1.25, 10, 1, true);
    this.material = new THREE.MeshBasicMaterial({ color: '#8d5b31', side: THREE.DoubleSide });
    this.chutes = new THREE.InstancedMesh(this.geometry, this.material, FLARE.max);
    this.chutes.name = 'invasion-flare-chutes';
    this.chutes.frustumCulled = false;
    this.chutes.count = 0;
    parent.add(this.chutes);
    this.matrix = new THREE.Matrix4();
    // Created once and only dimmed afterwards: the scene's light count (a program key) stays put.
    this.lights = [];
    const scene = ctx.scene;
    for (let i = 0; scene && i < lights; i++) {
      const light = new THREE.PointLight(0xffc888, 0, FLARE.range, FLARE.decay);
      light.name = 'invasion-flare-light';
      light.castShadow = false;
      scene.add(light);
      this.lights.push(light);
    }
  }

  launch(post) {
    const dims = this.ctx.mapMeta?.invasion?.forge;
    const x = Math.min((dims?.x1 ?? 1010) - 10, post.x + 15 + Math.random() * 125);
    const z = Math.max(25, Math.min(295, post.z + (Math.random() - 0.5) * 210));
    const ground = this.ctx.groundAt(x, 95, z);
    const sx = post.x - 6 - Math.random() * 12, sz = post.z + (Math.random() - 0.5) * 40;
    this.items.push({ sx, sy: this.ctx.groundAt(sx, post.y + 12, sz) + 1, sz,
      tx: x, ty: ground + 48 + Math.random() * 22, tz: z, x: sx, y: post.y, z: sz,
      age: 0, burn: 19 + Math.random() * 9, seed: Math.random() * 100, smokeAt: 0, k: 0 });
  }

  /** One the server set off: it lights up at (x, y, z) and has sunk to the ground after `ms`. Not subject to the sky's own count. */
  drop(x, y, z, ms) {
    const seconds = Math.max(2, ms / 1000);
    this.items.push({ sx: x, sy: y, sz: z, tx: x, ty: y, tz: z, x, y, z, sent: true, sink: Math.max(1, (y - this.ctx.groundAt(x, y, z) - 3) / seconds),
      age: FLARE.rise, burn: seconds - 1, seed: (x * 7 + z * 3) % 100, smokeAt: 0, k: 0 });
  }

  update(dt, amount, post, camera) {
    this.clock += dt;
    const want = post ? Math.min(this.capacity, Math.round(amount * this.capacity)) : 0;
    if (this.items.length < want && this.clock >= this.nextAt && !this.items.some(f => f.sent)) {
      this.launch(post);
      this.nextAt = this.clock + 1.6 + Math.random() * 3.2;
    }
    let level = 0, chutes = 0;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const f = this.items[i];
      f.age += dt;
      // A flare left over when the night ends burns out early.
      if (!want && !f.sent && f.age > FLARE.rise) f.burn = Math.min(f.burn, f.age - FLARE.rise + 1.5);
      const t = f.age - FLARE.rise;
      if (t > f.burn + FLARE.fade) { this.items.splice(i, 1); continue; }
      if (t < 0) {
        const p = f.age / FLARE.rise, e = 1 - (1 - p) * (1 - p);
        f.x = lerp(f.sx, f.tx, p);
        f.z = lerp(f.sz, f.tz, p);
        f.y = lerp(f.sy, f.ty, e) + Math.sin(p * Math.PI) * 14;
        f.k = 0;
        this.glows.add(f.x, f.y, f.z, 2.6, this.trailColor, 1.6);
        continue;
      }
      f.x = f.tx + Math.sin(t * 0.55 + f.seed) * 2.2 - t * 0.35;
      f.z = f.tz + Math.cos(t * 0.43 + f.seed) * 2.2 + t * 0.2;
      f.y = f.ty - t * (f.sink ?? FLARE.sink);
      const flicker = 0.86 + 0.09 * Math.sin(t * 17 + f.seed) + 0.05 * Math.sin(t * 41 + f.seed * 3);
      f.k = smooth(0, 0.5, t) * (1 - smooth(f.burn, f.burn + FLARE.fade, t)) * flicker;
      level += f.k;
      this.glows.add(f.x, f.y, f.z, 8.5, this.color, f.k * 1.5);
      if (chutes < FLARE.max) {
        this.matrix.makeRotationZ(Math.sin(t * 0.55 + f.seed) * 0.16);
        this.matrix.setPosition(f.x, f.y + 3.4, f.z);
        this.chutes.setMatrixAt(chutes++, this.matrix);
      }
      f.smokeAt -= dt;
      if (f.smokeAt <= 0 && camera && Math.abs(camera.position.x - f.x) < 320) {
        f.smokeAt = 0.8;
        this.ctx.fx?.emit?.('smoke', [f.x, f.y + 1, f.z], { count: 1, scale: 0.7 });
      }
    }
    this.chutes.count = chutes;
    this.chutes.visible = chutes > 0;
    if (chutes) this.chutes.instanceMatrix.needsUpdate = true;
    this.level = Math.min(1, level / 2.5);
    // The point lights go to the burning flares nearest the camera.
    if (this.lights.length) {
      const lit = this.items.filter(f => f.k > 0);
      if (camera) lit.sort((a, b) => dist2(a, camera.position) - dist2(b, camera.position));
      this.lights.forEach((light, i) => {
        const f = lit[i];
        light.intensity = f ? FLARE.intensity * f.k : 0;
        if (f) light.position.set(f.x, f.y - 1, f.z);
      });
    }
  }

  dispose() {
    for (const light of this.lights) { light.removeFromParent(); light.dispose(); }
    this.chutes.removeFromParent();
    this.chutes.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}

const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

/** First solid cell along a ray (voxel DDA): distance and face normal, or null. */
export function castBeam(getBlock, ox, oy, oz, dx, dy, dz, reach) {
  if (!Number.isFinite(ox + oy + oz + dx + dy + dz)) return null;
  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const sx = Math.sign(dx) || 1, sy = Math.sign(dy) || 1, sz = Math.sign(dz) || 1;
  const ix = Math.abs(1 / (dx || 1e-9)), iy = Math.abs(1 / (dy || 1e-9)), iz = Math.abs(1 / (dz || 1e-9));
  let tx = (sx > 0 ? x + 1 - ox : ox - x) * ix, ty = (sy > 0 ? y + 1 - oy : oy - y) * iy, tz = (sz > 0 ? z + 1 - oz : oz - z) * iz;
  for (;;) {
    let t, nx = 0, ny = 0, nz = 0;
    if (tx < ty && tx < tz) { t = tx; tx += ix; x += sx; nx = -sx; }
    else if (ty < tz) { t = ty; ty += iy; y += sy; ny = -sy; }
    else { t = tz; tz += iz; z += sz; nz = -sz; }
    if (t > reach || y < 0 || (y > 110 && sy > 0)) return null;
    if (t > 2.5 && getBlock(x, y, z)) return { t, nx, ny, nz };
  }
}

/** Searchlights on masts at the held command posts, sweeping the ground to the east. */
class Searchlights {
  constructor(ctx, parent, glows) {
    this.ctx = ctx;
    this.glows = glows;
    this.lamps = [];
    this.key = '';
    this.clock = 0;
    this.frameNo = 0;
    this.color = new THREE.Color(0.8, 0.88, 1.0);
    const n = LAMP.max;
    this.group = new THREE.Group();
    this.group.name = 'invasion-searchlights';
    parent.add(this.group);

    this.steel = new THREE.MeshLambertMaterial({ color: '#343a41' });
    this.mastGeo = new THREE.CylinderGeometry(0.11, 0.2, 1, 6);
    this.masts = new THREE.InstancedMesh(this.mastGeo, this.steel, n);
    this.headGeo = new THREE.CylinderGeometry(0.58, 0.48, 0.95, 14);
    this.headGeo.rotateX(Math.PI / 2);
    this.heads = new THREE.InstancedMesh(this.headGeo, this.steel, n);

    this.beamGeo = new THREE.CylinderGeometry(1, 0.055, 1, 28, 1, true);
    this.beamGeo.translate(0, 0.5, 0);
    this.beamGeo.rotateX(Math.PI / 2);
    this.beamAlpha = new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
    this.beamGeo.setAttribute('iAlpha', this.beamAlpha);
    this.beamMat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
attribute float iAlpha;
varying float vT;
varying float vA;
varying vec3 vN;
varying vec3 vV;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 wp = m * vec4(position, 1.0);
  vT = position.z;
  vA = iAlpha;
  vN = mat3(m) * vec3(normalize(position.xy + vec2(1e-6, 0.0)), 0.0);
  vV = cameraPosition - wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
      fragmentShader: /* glsl */ `
varying float vT;
varying float vA;
varying vec3 vN;
varying vec3 vV;
void main() {
  float d = length(vV);
  float facing = abs(dot(normalize(vN), vV / max(d, 1e-3)));
  // Clamped: interpolation overshoots the far rim, and pow of a negative is NaN (bloom spreads it).
  float a = vA * pow(max(facing, 1e-4), 1.7) * pow(max(1.0 - vT, 1e-4), 1.25) * smoothstep(0.0, 0.015, vT);
  a *= smoothstep(1.5, 10.0, d) * exp(-d * 0.0022);
  gl_FragColor = vec4(vec3(0.7, 0.8, 1.0) * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
    this.beams = new THREE.InstancedMesh(this.beamGeo, this.beamMat, n);
    this.beams.renderOrder = 5;

    this.spotGeo = new THREE.PlaneGeometry(2, 2);
    this.spotAlpha = new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
    this.spotGeo.setAttribute('iAlpha', this.spotAlpha);
    this.spotMat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
attribute float iAlpha;
varying vec2 vUv;
varying float vA;
void main() {
  vUv = position.xy;
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vA = iAlpha * exp(-length(cameraPosition - wp.xyz) * 0.0022);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
      fragmentShader: /* glsl */ `
varying vec2 vUv;
varying float vA;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float a = vA * (1.0 - smoothstep(0.35, 1.0, r));
  gl_FragColor = vec4(vec3(0.66, 0.76, 0.95) * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.spots = new THREE.InstancedMesh(this.spotGeo, this.spotMat, n);
    this.spots.renderOrder = 4;
    for (const mesh of [this.masts, this.heads, this.beams, this.spots]) {
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
    }
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.p = new THREE.Vector3();
    this.s = new THREE.Vector3();
    this.dir = new THREE.Vector3();
    this.z = new THREE.Vector3(0, 0, 1);
    this.still = new THREE.Quaternion();
  }

  /** One lamp pair on the front post, one lamp on every other held post. */
  layout(state) {
    const meta = this.ctx.mapMeta?.invasion?.lines;
    const front = state?.front ?? 1;
    const held = [];
    if (Array.isArray(meta)) {
      for (const line of meta) {
        const row = state?.lines?.find(l => l.n === line.n);
        if (!line.post || line.n < front || row?.state === 'lost') continue;
        held.push(line);
      }
    }
    held.sort((a, b) => a.n - b.n);
    const key = held.map(l => l.n).join(',');
    if (key === this.key) return;
    this.key = key;
    this.lamps.length = 0;
    held.forEach((line, index) => {
      const post = line.post, r = (post.radius ?? 12) + 5;
      const sides = index === 0 ? [-1, 1] : [line.n % 2 ? -1 : 1];
      for (const side of sides) {
        if (this.lamps.length >= LAMP.max) return;
        const x = post.x - 7, z = post.z + side * r;
        const ground = this.ctx.groundAt(x, post.y + 6, z);
        this.lamps.push({ x, z, ground, y: ground + LAMP.height, side, front: index === 0,
          seed: line.n * 2.3 + side, dir: new THREE.Vector3(1, -0.1, 0).normalize(), hit: null, track: index === 0 && side > 0 });
      }
    });
  }

  target(lamp) {
    // The second front lamp holds the biggest machine in reach, so it reads against the dark.
    let best = null, bestScore = 2.4;
    const units = this.ctx.units?.units;
    if (!units) return null;
    for (const u of units.values()) {
      if (!u.def || u.present === false || !(u.hp > 0)) continue;
      const height = u.def.height ?? 2;
      if (height < bestScore || u.x < lamp.x) continue;
      if ((u.x - lamp.x) ** 2 + (u.z - lamp.z) ** 2 > LAMP.reach ** 2) continue;
      bestScore = height;
      best = u;
    }
    return best;
  }

  update(dt, amount, state, storm) {
    this.clock += dt;
    this.frameNo++;
    const on = amount > 0.01;
    this.group.visible = on;
    if (!on) return;
    this.layout(state);
    const t = this.clock;
    let i = 0, spots = 0;
    for (const lamp of this.lamps) {
      const s = lamp.seed;
      const held = lamp.track ? this.target(lamp) : null;
      let dx, dy, dz;
      if (held) {
        dx = held.x - lamp.x; dy = held.y + (held.def.height ?? 2) * 0.55 - lamp.y; dz = held.z - lamp.z;
      } else {
        // Slow figure over the field, now and then up into the sky after flyers.
        const yaw = Math.sin(t * 0.21 + s) * 0.62 + Math.sin(t * 0.097 + s * 2.1) * 0.28 - lamp.side * 0.12;
        const range = 75 + 48 * Math.sin(t * 0.137 + s * 1.7);
        const up = smooth(0.82, 0.96, Math.sin(t * 0.071 + s * 3.3));
        const pitch = lerp(Math.atan2(-LAMP.height, range), 0.42 + 0.2 * Math.sin(t * 0.3 + s), up);
        dx = Math.cos(pitch) * Math.cos(yaw); dy = Math.sin(pitch); dz = Math.cos(pitch) * Math.sin(yaw);
      }
      this.dir.set(dx, dy, dz).normalize();
      lamp.dir.lerp(this.dir, 1 - Math.exp(-dt * (held ? 2.6 : 1.8))).normalize();
      const d = lamp.dir;
      if (!lamp.hit || (this.frameNo + i) % 2 === 0) {
        lamp.hit = castBeam(this.ctx.getBlock, lamp.x, lamp.y, lamp.z, d.x, d.y, d.z, LAMP.reach) || { t: LAMP.reach, sky: true };
      }
      const length = lamp.hit.t;
      const flick = amount * (0.95 + 0.05 * Math.sin(t * 9 + s * 5));
      this.q.setFromUnitVectors(this.z, d);
      this.p.set(lamp.x, lamp.y, lamp.z);
      this.m.compose(this.p, this.q, this.s.set(1, 1, 1));
      this.heads.setMatrixAt(i, this.m);
      const radius = length * LAMP.spread + 0.5;
      this.m.compose(this.p, this.q, this.s.set(radius, radius, length));
      this.beams.setMatrixAt(i, this.m);
      this.beamAlpha.array[i] = flick * (storm > 0.5 ? 0.3 : 0.2);
      this.p.set(lamp.x, lamp.ground + LAMP.height / 2, lamp.z);
      this.m.compose(this.p, this.still, this.s.set(1, LAMP.height, 1));
      this.masts.setMatrixAt(i, this.m);
      this.glows.add(lamp.x + d.x * 0.6, lamp.y + d.y * 0.6, lamp.z + d.z * 0.6, 3.2, this.color, flick * 0.9);
      const hit = lamp.hit;
      if (!hit.sky) {
        // Pool of light on the struck face, stretched by how flat the beam comes in.
        const incidence = Math.max(0.16, -(d.x * hit.nx + d.y * hit.ny + d.z * hit.nz));
        const wide = length * LAMP.spread + 1.2, long = Math.min(wide / incidence, wide * 4.5);
        this.dir.set(hit.nx, hit.ny, hit.nz);
        this.q.setFromUnitVectors(this.z, this.dir);
        if (hit.ny) {
          this.q.setFromAxisAngle(this.dir.set(0, 1, 0), Math.atan2(-d.z, d.x));
          this.q.multiply(_flat);
        }
        this.p.set(lamp.x + d.x * length + hit.nx * 0.14, lamp.y + d.y * length + hit.ny * 0.14, lamp.z + d.z * length + hit.nz * 0.14);
        this.m.compose(this.p, this.q, this.s.set(hit.ny ? long : wide, wide, 1));
        this.spots.setMatrixAt(spots, this.m);
        this.spotAlpha.array[spots++] = flick * 0.34 * (1 - smooth(150, LAMP.reach, length));
      }
      i++;
    }
    this.masts.count = this.heads.count = this.beams.count = i;
    this.spots.count = spots;
    if (i) {
      this.masts.instanceMatrix.needsUpdate = this.heads.instanceMatrix.needsUpdate = this.beams.instanceMatrix.needsUpdate = true;
      this.beamAlpha.needsUpdate = true;
    }
    if (spots) { this.spots.instanceMatrix.needsUpdate = true; this.spotAlpha.needsUpdate = true; }
  }

  dispose() {
    this.group.removeFromParent();
    for (const mesh of [this.masts, this.heads, this.beams, this.spots]) mesh.dispose();
    for (const geometry of [this.mastGeo, this.headGeo, this.beamGeo, this.spotGeo]) geometry.dispose();
    for (const material of [this.steel, this.beamMat, this.spotMat]) material.dispose();
  }
}

const _flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);

export function create(ctx) {
  const worldview = ctx.worldview;
  const palette = worldview?.palette;
  if (!palette || !ctx.root) return {};
  const tier = worldview.graphics?.tier ?? 'medium';
  const low = tier === 'low';

  const looks = [weatherLook(palette), weatherLook(PRESETS.deep), weatherLook(PRESETS.night), weatherLook(PRESETS.dawn), weatherLook(PRESETS.defeat)];
  const stormBase = weatherLook(PRESETS.storm);
  /**
   * What an extra lays over the sky (ctx.veil), eased in and out here: `look` (weatherLook) at strength `to`; at full strength
   * `hush` 1 puts out the searchlights and the sky's own flares, `shade` 1 takes the soldiers' and machines' extra light away,
   * `tint` colours the horizon. `wet` 0..1 soaks the ground. flare(x, y, z, ms) sets one off.
   */
  const veil = ctx.veil = { look: null, last: null, to: 0, hush: 0, shade: 0, tint: [1, 1, 1], wet: 0, amount: 0, seconds: 1.4,
    flare: (x, y, z, ms) => flares.drop(x, y, z, ms) };
  const under = weatherLook(palette);
  const clear = weatherLook(palette), storm = weatherLook(PRESETS.storm);
  const GOLDEN = WEATHER_IDS.indexOf('golden'), STORM = WEATHER_IDS.indexOf('storm');

  const mood = { weights: [1, 0, 0, 0, 0], night: 0, storm: 0 };
  let snapped = false, view = null, saved = null, scenery = null, sceneryLook = '';
  let strikeIn = 2.5, bossStruck = false;

  const group = new THREE.Group();
  group.name = 'invasion-sky';
  ctx.root.add(group);
  const glows = new Glows(group, FLARE.max + LAMP.max + 4);
  const sunDir = new THREE.Vector3(...(palette.sunDir ?? [-72, 46, 26])).normalize();
  const stars = new Stars(group, low ? 350 : 900, sunDir);
  const flares = new Flares(ctx, group, glows, { capacity: low ? 3 : FLARE.max - 1, lights: low ? 0 : FLARE.lights });
  const lamps = new Searchlights(ctx, group, glows);
  const rim = characterLightUniforms.charLight.value;

  // The weather view owns the atmosphere uniforms; we hand it our looks and give its own back on dispose.
  function hook() {
    const current = ctx.app?.weatherView ?? null;
    if (current === view) return view;
    unhook();
    view = current;
    if (view?.looks) {
      saved = { golden: view.looks[GOLDEN], storm: view.looks[STORM] };
      view.looks[GOLDEN] = clear;
      view.looks[STORM] = storm;
    }
    return view;
  }
  function unhook() {
    if (view?.looks && saved) {
      view.looks[GOLDEN] = saved.golden;
      view.looks[STORM] = saved.storm;
      view.targetWet = 0;
    }
    view = saved = null;
  }

  const hazes = new Map();
  function sceneryMaterials() {
    if (scenery) return scenery;
    const groups = [worldview.backdrop?.group, worldview.apron?.group].filter(Boolean);
    if (!groups.length) return null;
    scenery = new Map();
    for (const g of groups) {
      g.traverse(object => {
        const m = object.material;
        if (m?.isMeshBasicMaterial && m.color && !scenery.has(m)) scenery.set(m, m.color.clone());
      });
    }
    return scenery;
  }

  function tintScenery() {
    const key = `${mood.weights.map(w => w.toFixed(2))}|${mood.storm.toFixed(2)}|${veil.amount.toFixed(2)}`;
    if (key === sceneryLook) return;
    const materials = sceneryMaterials();
    if (!materials) return;
    sceneryLook = key;
    const rgb = [0, 0, 0];
    for (let i = 0; i < 5; i++) for (let c = 0; c < 3; c++) rgb[c] += SCENERY_TINT[i][c] * mood.weights[i];
    for (let c = 0; c < 3; c++) rgb[c] = lerp(rgb[c], STORM_TINT[c], mood.storm) * lerp(1, veil.tint[c], veil.amount);
    for (const [material, base] of materials) {
      material.color.setRGB(base.r * rgb[0], base.g * rgb[1], base.b * rgb[2]);
      const dust = material.userData.backdropHaze?.value;
      if (!dust) continue;
      if (!hazes.has(material)) hazes.set(material, dust.clone());
      const own = hazes.get(material), t = veil.tint, k = veil.amount;
      dust.set(own.x * lerp(1, t[0], k), own.y * lerp(1, t[1], k), own.z * lerp(1, t[2], k), own.w);
    }
  }

  function frontPost(state) {
    const lines = ctx.mapMeta?.invasion?.lines;
    return lines?.find(line => line.n === (state?.front ?? 1))?.post ?? null;
  }

  function lightning(dt, camera) {
    if (!view?.strike || !camera) return;
    if (mood.storm < 0.45) { strikeIn = Math.min(strikeIn, 2.5); return; }
    strikeIn -= dt;
    if (strikeIn > 0) return;
    const calm = displaySettings().reducedMotion;
    strikeIn = calm ? 16 + Math.random() * 14 : (2.5 + Math.random() * 6.5) / Math.max(0.5, mood.storm);
    // Mostly out over the Choir's side of the field, so bolts silhouette the machines.
    const reach = calm ? 900 + Math.random() * 400 : 130 + Math.random() * 520;
    const angle = (Math.random() - 0.5) * (Math.random() < 0.75 ? 1.9 : 6.28);
    const x = camera.position.x + Math.cos(angle) * reach, z = camera.position.z + Math.sin(angle) * reach;
    view.strike({ x, y: ctx.groundAt(x, 95, z) || 30, z }, camera.position);
  }

  return {
    update(dt, frame) {
      const state = frame.state;
      if (!state) return;
      // A rematch gets the strike that opens the last wave again.
      if (state.phase === 'build' && (!state.wave || inEncore(state))) bossStruck = false;
      const target = moodFor(state);
      const k = snapped ? 1 - Math.exp(-Math.min(dt, 0.25) / EASE_SECONDS) : 1;
      snapped = true;
      for (let i = 0; i < 5; i++) mood.weights[i] += (target.weights[i] - mood.weights[i]) * k;
      mood.night += (target.night - mood.night) * k;
      mood.storm += (target.storm - mood.storm) * k;
      veil.amount += ((veil.look ? veil.to : 0) - veil.amount) * (1 - Math.exp(-Math.min(dt, 0.25) / veil.seconds));
      if (veil.amount < 0.003 && !(veil.look && veil.to)) veil.amount = 0;
      // On the way out the last look still counts.
      if (veil.look) veil.last = veil.look;
      const lit = 1 - veil.amount * veil.hush;

      const camera = frame.camera;
      glows.begin();
      const over = state.phase === 'victory' || state.phase === 'defeat';
      flares.update(dt, over ? 0 : smooth(0.35, 0.95, mood.night) * lit, frontPost(state), camera);
      lamps.update(dt, over ? 0 : smooth(0.12, 0.6, mood.night) * lit, state, mood.storm);
      glows.end();
      stars.update(dt, smooth(0.25, 0.9, mood.weights[2]) * (1 - mood.storm), ctx.renderer?.getPixelRatio?.() ?? 1);
      tintScenery();

      if (hook()) {
        if (veil.last && veil.amount > 0) {
          const share = [1 - veil.amount, veil.amount];
          blendLooks([blendLooks(looks, mood.weights, under), veil.last], share, clear);
          blendLooks([stormBase, veil.last], share, storm);
        } else {
          blendLooks(looks, mood.weights, clear);
          blendLooks([stormBase], [1], storm);
        }
        // Burning flares lift the fill light of the whole field a little.
        const f = flares.level;
        if (f > 0) {
          for (const look of [clear, storm]) {
            look.ambient += 0.2 * f;
            look.skyLight.lerp(FLARE_SKY, 0.22 * f);
            look.groundLight.lerp(FLARE_GROUND, 0.3 * f);
          }
        }
        for (let i = 0; i < view.target.length; i++) view.target[i] = 0;
        view.target[GOLDEN] = 1 - mood.storm;
        view.target[STORM] = mood.storm;
        view.targetWet = Math.max(mood.storm * 0.85, veil.wet);
        // Weather soaks in slowly; what an extra pours out is wet at once and dries like rain.
        if (veil.wet > 0 && veil.to > 0) view.wet = Math.max(view.wet, veil.wet * Math.min(1, veil.amount / veil.to));
        if (mood.storm > 0.05 && view.wind) { view.wind.x = -0.93; view.wind.z = 0.37; view.wind.strength = 0.75; }
        lightning(dt, camera);
      }

      // Bodies keep a brighter floor and a cold rim in the dark.
      const dark = Math.max(mood.weights[2], mood.weights[4] * 0.7, mood.storm, mood.weights[1] * 0.45);
      const shaded = veil.amount * veil.shade;
      rim.x = lerp(lerp(CHARACTER_LIGHT.skyLift, 0.78, dark), 0.12, shaded);
      rim.z = lerp(lerp(CHARACTER_LIGHT.rim, 0.4, dark), 0.05, shaded);
    },
    onEvent(entry) {
      if (entry[0] !== 'wave') return;
      if (entry[1] >= (ctx.state?.waves || 12) && (entry[1] === 12 || entry[1] % ENCORE.bossEvery === 0) && entry[2] === 'assault' && !bossStruck) {
        bossStruck = true;
        strikeIn = 0;
      }
    },
    dispose() {
      ctx.veil = null;
      unhook();
      rim.x = CHARACTER_LIGHT.skyLift;
      rim.z = CHARACTER_LIGHT.rim;
      if (scenery) for (const [material, base] of scenery) material.color.copy(base);
      for (const [material, own] of hazes) material.userData.backdropHaze.value.copy(own);
      flares.dispose();
      lamps.dispose();
      stars.dispose();
      glows.dispose();
      group.removeFromParent();
    },
  };
}
