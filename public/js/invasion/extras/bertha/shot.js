// The shot of GRAND BERTHA, from the muzzle flash on the ridge to the last clod: flash, shell in flight, the three kinds
// of impact, dust on the lens. Most of it is dressed particles of the shared field; the few own meshes exist from the
// start and are drawn only while something happens.
import * as THREE from '../../../vendor/three.module.js';
import { BERTHA, SHELLS, flightPoint } from '../../../../../shared/invasion/extras/bertha.js';
import { displaySettings } from '../../../ui/display-settings.js';
import { clamp01, drape, merge, paint, patch, smooth } from '../../support/kit.js';

/** Metres per second of the pressure front (server: IMPACT.front). `lo` and `hi` of a pit are its reach to either side of the mark. */
const FRONT = 58;
const CLODS = 110, SCORCH_S = 45;
const EARTH = [[0.15, 0.115, 0.08], [0.33, 0.275, 0.21]], DIRT = [[0.055, 0.034, 0.02], [0.125, 0.084, 0.052]], ASH = [[0.032, 0.024, 0.018], [0.105, 0.084, 0.066]], PALE = [[0.46, 0.42, 0.36], [0.6, 0.56, 0.5]], GROUND = [[0.2, 0.155, 0.11], [0.36, 0.3, 0.23]];
const rand = (a, b) => a + (b - a) * Math.random();

function glowTexture() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, a] of [[0, 1], [0.12, 0.92], [0.3, 0.42], [0.6, 0.1], [1, 0]]) fade.addColorStop(at, `rgba(255,255,255,${a})`);
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

function domeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color('#ffffff') }, opacity: { value: 0 } },
    vertexShader: `varying float vRim; varying float vUp;
      void main() { vec4 mv = modelViewMatrix * vec4( position, 1.0 ); vRim = 1.0 - abs( dot( normalize( normalMatrix * normal ), normalize( - mv.xyz ) ) ); vUp = position.y; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 color; uniform float opacity; varying float vRim; varying float vUp;
      void main() { float a = pow( vRim, 3.2 ) * smoothstep( 0.0, 0.12, vUp ) + 0.35 * ( 1.0 - smoothstep( 0.0, 0.16, vUp ) ); gl_FragColor = vec4( color, a * opacity ); }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
}

function scorchMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { opacity: { value: 0 }, heat: { value: 0 }, time: { value: 0 } },
    vertexShader: 'attribute vec2 local; varying vec2 vP; void main() { vP = local; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    fragmentShader: `uniform float opacity; uniform float heat; uniform float time; varying vec2 vP;
      float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
      float noise( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
        return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y ); }
      void main() {
        float d = length( vP ), turn = atan( vP.y, vP.x );
        // Soot thrown out in rays, thickest at the bottom of the bowl.
        float ray = noise( vec2( turn * 5.0, 3.0 ) ) * 0.6 + noise( vec2( turn * 13.0, 9.0 ) ) * 0.4;
        float n = noise( vP * 7.0 ) * 0.6 + noise( vP * 19.0 ) * 0.4;
        float body = 1.0 - smoothstep( 0.3 + ray * 0.45, 0.48 + ray * 0.55, d + ( n - 0.5 ) * 0.16 );
        if ( body < 0.004 ) discard;
        float crack = smoothstep( 0.075, 0.0, abs( n - 0.5 ) ) * heat * ( 1.0 - smoothstep( 0.12, 0.34, d ) ) * ( 0.8 + 0.2 * sin( time * 3.0 + n * 9.0 ) );
        gl_FragColor = vec4( mix( vec3( 0.03, 0.025, 0.021 ), vec3( 2.6, 0.7, 0.1 ), crack ), body * opacity * ( 0.62 + crack * 0.38 ) );
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
}

/** The shell itself, nose along +X, 7 m long: large for her calibre, but it has to be seen from 80 m below. */
function shellGeometry() {
  const lathe = (profile, hex) => paint(new THREE.LatheGeometry(profile.map(([x, r]) => new THREE.Vector2(r, x)), 18).rotateZ(-Math.PI / 2), hex);
  return merge([lathe([[-3.4, 0], [-3.4, 0.86], [-3, 0.95], [1, 0.95], [2.2, 0.72], [3.1, 0.36], [3.5, 0]], '#343a3c'),
    lathe([[-2.5, 0.96], [-2.5, 1.02], [-2.1, 1.02], [-2.1, 0.96]], '#b98a3c'), lathe([[0.7, 0.96], [0.7, 1], [0.95, 1], [0.95, 0.96]], '#cfc8ad')]);
}

export function createShot(ctx, gun) {
  const root = new THREE.Group();
  root.name = 'invasion-bertha-shot';
  ctx.root.add(root);
  const glow = glowTexture();
  const sprite = () => {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    m.visible = false; m.renderOrder = 6;
    root.add(m);
    return m;
  };
  const flash = sprite(), ember = sprite();
  const domeGeometry = new THREE.SphereGeometry(1, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  const domes = [0, 1, 2].map(() => { const m = new THREE.Mesh(domeGeometry, domeMaterial()); m.visible = false; m.frustumCulled = false; m.renderOrder = 4; root.add(m); return m; });
  const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2 });
  const shell = new THREE.Mesh(shellGeometry(), solid);
  shell.visible = false; shell.frustumCulled = false;
  const clodMesh = new THREE.InstancedMesh(paint(new THREE.IcosahedronGeometry(1, 0), '#4b3b2a'), solid, CLODS);
  clodMesh.count = 0; clodMesh.visible = clodMesh.frustumCulled = false;
  const scorch = patch(scorchMaterial(), 44);
  scorch.visible = false;
  root.add(shell, clodMesh, scorch);
  for (const m of [shell, clodMesh, flash, ember, ...domes]) m.userData.noShadow = true;

  // Dust on the lens, and the flash that lights the whole valley.
  const lens = document.createElement('canvas'), light = document.createElement('div');
  lens.className = 'xb-lens'; light.className = 'xb-light';
  lens.hidden = light.hidden = true;
  document.body.append(lens, light);

  let clock = 0, due = [], clods = [], tumbling = [], centre = [0, 0], flight = null, spots = [], burnt = null, dirt = 0, dirtAt = 0, lit = null, wave = null, rolling = [];
  const from = [0, 0, 0], here = [0, 0, 0], next = [0, 0, 0], dir = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0);
  const m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), euler = new THREE.Euler(), place = new THREE.Vector3(), scale = new THREE.Vector3();
  const later = (s, fn) => { due.push({ at: clock + s, fn }); };
  const emit = (kind, x, y, z, params) => ctx.fx?.emit(kind, [x, y, z], params);
  const calm = () => displaySettings().reducedMotion;
  const eyeTo = (x, y, z) => { const e = ctx.camera?.position; return e ? Math.hypot(e.x - x, e.y - y, e.z - z) : 1e6; };
  const say = (name, pos, options) => ctx.sound?.(name, pos, options);

  function spot(mesh, x, y, z, size, color, life, delay = 0) {
    mesh.position.set(x, y, z);
    mesh.material.color.set(color).multiplyScalar(3);
    spots.push({ mesh, size, life, at: clock + delay });
  }
  function daylight(strength, color, life) {
    light.style.background = color;
    lit = { at: clock, life, strength: calm() ? strength * 0.35 : strength };
  }
  function dome(index, x, y, z, radius, speed, color, strength, delay = 0) {
    const mesh = domes[index];
    mesh.material.uniforms.color.value.set(color);
    mesh.position.set(x, y, z);
    rolling = rolling.filter(r => r.mesh !== mesh);
    rolling.push({ mesh, radius, speed, strength, at: clock + delay });
  }

  function throwClods(x, y, z, count, { out, up, size, axis = null, lo = 0, hi = 0 }) {
    for (let i = 0; i < count; i++) {
      if (clods.length >= CLODS) clods.shift();
      const a = Math.random() * Math.PI * 2, k = Math.sqrt(Math.random()), along = axis ? rand(-lo, hi) : 0;
      const s = size * rand(0.35, 1) ** 1.6;
      clods.push({ x: x + Math.cos(a) * 2 + (axis?.x ?? 0) * along, y: y + 1, z: z + Math.sin(a) * 2 + (axis?.z ?? 0) * along, base: y, vx: Math.cos(a) * out * k, vz: Math.sin(a) * out * k,
        vy: up * rand(0.55, 1), s, sx: rand(0.7, 1.3), sy: rand(0.6, 1), a: Math.random() * 6, b: Math.random() * 6, wa: rand(-5, 5), wb: rand(-5, 5), rest: 0 });
    }
  }

  /** The skirt of dust the front drives over the ground, wherever it is at that moment. */
  function skirt(x, y, z, reach, colors, puff = 3.3) {
    const step = 0.075;
    for (let i = 1; i * step * FRONT < reach; i++) later(i * step, () => {
      const r = i * step * FRONT, n = Math.min(34, 10 + i * 3), fade = 1 - r / reach;
      for (let j = 0; j < n; j++) {
        const a = (j + Math.random() * 0.8) / n * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        const py = ctx.groundAt(px, y + 6, pz);
        if (Math.abs(py - y) > 9) continue;
        emit('dust', px, py + 0.5, pz, { count: 1, scale: puff * (1 + 0.6 * fade), life: 1.3, alpha: 0.2 + 0.42 * fade, velocity: [Math.cos(a) * 15, 1.1, Math.sin(a) * 15], color0: colors[0], color1: colors[1] });
      }
    });
  }

  /** The shake, the ringing and the dirt on the lens that come from standing too close. */
  function felt(x, y, z, reach, { ring = 1, dust = 1 } = {}) {
    const d = eyeTo(x, y + 1, z), near = clamp01(1 - (d - 12) / reach);
    ctx.fx?.shake(0.16 + 0.75 * near);
    if (d < 260) later(Math.min(1.2, d / 343), () => ctx.fx?.shake(0.3 + 0.4 * near));
    if (ring && near > 0.25) later(Math.min(1.2, d / 343) + 0.35, () => say('berthaRing', null, { args: [near * ring], gain: 0.8, cat: 'boss', priority: 2 }));
    if (dust && near > 0.05) later(d / FRONT + 0.25, () => { dirt = Math.max(dirt, clamp01(near * 1.25) * dust); dirtAt = clock; drawLens(); });
    if (near > 0) later(1.3 + d / 200, () => say('berthaClods', [x, y, z], { args: [2.6], gain: 0.9, ref: 30, max: 160, cat: 'structure', priority: 1 }));
  }

  /** Specks, smears and two or three clots, a new pane for every shot. */
  function drawLens() {
    const w = lens.width = Math.min(1280, window.innerWidth), h = lens.height = Math.round(w * window.innerHeight / Math.max(1, window.innerWidth)), g = lens.getContext('2d');
    if (!g) return;
    const px = Math.max(0.6, Math.min(w, h) / 760);
    g.clearRect(0, 0, w, h);
    const blot = (x, y, r, a, tone) => {
      const f = g.createRadialGradient(x, y, 0, x, y, r);
      f.addColorStop(0, `rgba(${tone},${a})`); f.addColorStop(0.55, `rgba(${tone},${a * 0.75})`); f.addColorStop(1, `rgba(${tone},0)`);
      g.fillStyle = f; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    };
    // The rim collects more of it than the middle: nobody should be blind while they are shot at.
    const spread = () => { for (let i = 0; i < 8; i++) { const x = Math.random() * w, y = Math.random() * h, away = Math.hypot(x / w - 0.5, (y / h - 0.5) * 0.9) * 2; if (Math.random() < 0.08 + away * away) return [x, y]; } return [Math.random() * w, h]; };
    for (let i = 0; i < 44; i++) { const [x, y] = spread(); blot(x, y, rand(30, 130) * px, rand(0.08, 0.24), Math.random() < 0.5 ? '70,56,41' : '104,86,64'); }
    for (let i = 0; i < 300; i++) { const [x, y] = spread(); blot(x, y, rand(1, 6) * px, rand(0.4, 0.9), Math.random() < 0.6 ? '40,31,23' : '88,72,53'); }
    // Wet clots: a ragged middle and what flew off it, all away from the centre of the view.
    for (let i = 0; i < 13; i++) {
      const [x, y] = spread(), r = rand(5, 15) * px, away = Math.atan2(y - h / 2, x - w / 2), tone = Math.random() < 0.5 ? '36,28,20' : '58,45,32';
      g.fillStyle = `rgba(${tone},${rand(0.6, 0.88)})`;
      g.beginPath();
      const seed = Math.random() * 9;
      for (let k = 0; k <= 30; k++) {
        const a = k / 30 * Math.PI * 2, q = r * (0.72 + 0.2 * Math.sin(a * 3 + seed) + 0.13 * Math.sin(a * 7 + seed * 2)) * (1 + 0.6 * Math.max(0, Math.cos(a - away)) ** 3);
        if (k) g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); else g.moveTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
      }
      g.fill();
      for (let k = 0; k < 8; k++) { const a = away + rand(-0.7, 0.7), q = r * rand(1.5, 3.8); blot(x + Math.cos(a) * q, y + Math.sin(a) * q, r * rand(0.08, 0.28), 0.85, tone); }
    }
  }

  function burnGround(x, y, z, radius, heat) {
    burnt = { x, y, z, radius, heat, at: clock, laid: 0 };
    scorch.visible = true;
  }

  const impacts = {
    he(x, y, z, spec) {
      const R = spec.radius;
      spot(flash, x, y + 6, z, 120, '#fff0d0', 0.55); spot(ember, x, y + 9, z, 64, '#ff8a2c', 1.7, 0.03);
      daylight(0.75 * clamp01(1.25 - eyeTo(x, y, z) / 260) + 0.08, 'radial-gradient(circle, #fff6e0, #ffb35a)', 0.5);
      dome(0, x, y, z, R * 1.9, FRONT, '#ffe9c8', 0.8);
      wave = { x, z, at: clock, reach: 70, strength: 1 };
      // Fire at the root, torn upward.
      emit('fire', x, y + 2, z, { count: 60, scale: 15, speed: 6, spread: 1.45, life: 2.4, jitter: 6, near: true });
      emit('fire', x, y + 4, z, { count: 34, scale: 12, speed: 3, spread: 0.6, life: 3.4, jitter: 4, velocity: [0, 17, 0], near: true });
      emit('ember', x, y + 3, z, { count: 170, scale: 5, speed: 8, spread: 1.3, life: 2.4, jitter: 5 });
      emit('debris', x, y + 1, z, { count: 190, scale: 1.7, speed: 4.4, spread: 1.05, life: 2.5, jitter: 6, color0: [0.05, 0.034, 0.02], color1: [0.05, 0.034, 0.02] });
      ctx.fx?.sparks(x, y + 2, z, 60, { speed: 34, size: 2.4, life: 1 });
      // The wall of dirt that leaves first, then stem and cap of the mushroom.
      for (let i = 0; i < 46; i++) {
        const a = (i + Math.random()) / 46 * Math.PI * 2, steep = Math.random(), out = 6 + 17 * (1 - steep), up = 13 + 27 * steep;
        emit('smoke', x + Math.cos(a) * 5, y + 1, z + Math.sin(a) * 5, { count: 1, scale: rand(3.6, 5.6), life: 1.35, velocity: [Math.cos(a) * out, up, Math.sin(a) * out], color0: DIRT[0], color1: DIRT[1], alpha: 1.42 });
      }
      for (let i = 0; i < 9; i++) later(0.08 + i * 0.09, () => {
        emit('smokeColumn', x, y + 2, z, { count: 9, scale: 2.3 + i * 0.1, life: 0.95, jitter: 5.5, velocity: [0, 2.5 + i * 1.7, 0], color0: DIRT[0], color1: DIRT[1], alpha: 1.6 });
      });
      // The cap: it rises as one body, rolls outward and drinks the last of the fire.
      later(0.3, () => {
        for (let i = 0; i < 52; i++) {
          const a = i * 2.399, k = Math.sqrt((i + 0.5) / 52), out = 11 * k;
          emit('smokeColumn', x + Math.cos(a) * 5 * k, y + 8 + rand(-2, 3) + 4 * (1 - k), z + Math.sin(a) * 5 * k, { count: 1, scale: rand(3, 4.1), life: 1.1, velocity: [Math.cos(a) * out, 16 + 3.5 * (1 - k * k), Math.sin(a) * out], color0: ASH[0], color1: DIRT[1], alpha: 1.6 });
        }
        emit('fire', x, y + 14, z, { count: 34, scale: 13, speed: 3, spread: 2, life: 2.8, jitter: 6, velocity: [0, 12, 0] });
      });
      // What stays on the ground when the rest has gone up.
      later(0.45, () => {
        for (let i = 0; i < 34; i++) {
          const a = i * 2.399, r = 3 + 15 * Math.sqrt(i / 34);
          emit('smokeColumn', x + Math.cos(a) * r, y + 1, z + Math.sin(a) * r, { count: 1, scale: rand(1.8, 2.7), life: 1.2, velocity: [Math.cos(a) * 1.6, rand(-1.4, 0.8), Math.sin(a) * 1.6], color0: DIRT[0], color1: EARTH[1], alpha: 1.35 });
        }
      });
      later(0.9, () => emit('fire', x, y + 21, z, { count: 20, scale: 12, speed: 3, spread: 2, life: 2.6, jitter: 7, velocity: [0, 12, 0] }));
      skirt(x, y, z, 62, GROUND);
      later(0.12, () => throwClods(x, y, z, 86, { out: 21, up: 32, size: 0.85 }));
      for (const s of [0, 0.22, 0.4]) later(s, () => ctx.units?.kick(x, y, z, 12 + s * FRONT, 21 - s * 24));
      later(1, () => { emit('smoke', x, y + 1, z, { count: 26, scale: 4.2, life: 1.9, jitter: 15, speed: 1, color0: EARTH[0], color1: PALE[0] }); });
      ctx.particles?.addEmitter?.({ kind: 'smokeColumn', pos: [x, y - 2, z], rate: 5, until: 16, params: { scale: 1.3, jitter: 5 } });
      ctx.particles?.addEmitter?.({ kind: 'fire', pos: [x, y - 3, z], rate: 26, until: 9, params: { scale: 2.6, jitter: 6 } });
      burnGround(x, y, z, R * 0.95, 1);
      felt(x, y, z, 95);
      say('berthaImpact', [x, y + 4, z], { gain: 1.6, ref: 55, max: 900, cat: 'boss', priority: 5 });
    },
    shovel(x, y, z, spec, axis, lo, hi) {
      spot(flash, x, y + 1, z, 26, '#ffe6b0', 0.2);
      daylight(0.08, '#ffd9a0', 0.2);
      wave = { x, z, at: clock + 0.24, reach: 42, strength: 0.85 };
      emit('dust', x, y + 0.5, z, { count: 26, scale: 3, speed: 5, spread: 1.4, color0: DIRT[0], color1: DIRT[1] });
      // It goes in first. Then the ground lifts along the pit, from the middle outward, like a page being torn.
      const cells = 9;
      for (let i = 0; i < cells; i++) {
        const k = i / (cells - 1) * 2 - 1, along = k * (k < 0 ? lo : hi), px = x + axis.x * along, pz = z + axis.z * along, end = 1 - Math.abs(k) * 0.35;
        later(0.24 + Math.abs(k) * 0.3, () => {
          emit('smokeColumn', px, y + 0.5, pz, { count: 7, scale: 1.15, life: 0.5, jitter: 2.2, velocity: [0, 15 * end, 0], color0: DIRT[0], color1: DIRT[1], alpha: 1.5 });
          emit('smoke', px, y + 0.5, pz, { count: 8, scale: 2.5, life: 1.1, jitter: 2, spread: 0.4, speed: 2, velocity: [0, 21 * end, 0], color0: DIRT[0], color1: DIRT[1], alpha: 1.4 });
          emit('debris', px, y + 1, pz, { count: 24, scale: 1.8, speed: 2.4, spread: 0.45, life: 1.9, velocity: [0, 11 * end, 0], color0: [0.05, 0.034, 0.02], color1: [0.05, 0.034, 0.02] });
          ctx.units?.kick(px, y, pz, 7, 15);
        });
      }
      later(0.3, () => { dome(0, x, y, z, 34, FRONT, '#e9d8b4', 0.45); throwClods(x, y, z, 80, { out: 9, up: 25, size: 1.15, axis, lo, hi }); });
      later(0.24, () => skirt(x, y, z, 34, EARTH, 2.8));
      later(1.3, () => { for (let i = -2; i <= 2; i++) emit('smoke', x + axis.x * i * 4, y + 1, z + axis.z * i * 4, { count: 5, scale: 2.8, life: 1.9, jitter: 4, color0: EARTH[0], color1: PALE[0] }); });
      later(0.24, () => felt(x, y, z, 70, { ring: 0.4, dust: 0.85 }));
      say('berthaBuried', [x, y, z], { gain: 1.5, ref: 48, max: 800, cat: 'boss', priority: 5 });
    },
    bell(x, y, z, spec) {
      spot(flash, x, y + 8, z, 90, '#d5e6ff', 0.7); spot(ember, x, y + 5, z, 34, '#7fb0ff', 2.6, 0.05);
      daylight(0.4 * clamp01(1.25 - eyeTo(x, y, z) / 220) + 0.06, '#cfe2ff', 0.6);
      for (let i = 0; i < 3; i++) dome(i, x, y, z, spec.radius * (1.5 - i * 0.18), 34, '#8fb8ff', 1 - i * 0.22, i * 0.42);
      wave = { x, z, at: clock, reach: 55, strength: 0.7 };
      emit('dust', x, y + 1, z, { count: 60, scale: 4, speed: 7, spread: 1.45, color0: PALE[0], color1: PALE[1] });
      emit('smokeColumn', x, y + 1, z, { count: 16, scale: 1.2, life: 0.7, jitter: 3, velocity: [0, 9, 0], color0: [0.2, 0.22, 0.27], color1: [0.42, 0.45, 0.52] });
      emit('ember', x, y + 2, z, { count: 130, scale: 4, speed: 7, spread: 1.4, life: 2.2, color0: [1.2, 2.2, 4.4], color1: [0.4, 0.9, 2.6] });
      skirt(x, y, z, 40, PALE, 2.6);
      later(0.05, () => throwClods(x, y, z, 18, { out: 11, up: 18, size: 0.6 }));
      ctx.units?.kick(x, y, z, 14, 9);
      burnGround(x, y, z, 11, 0);
      felt(x, y, z, 60, { ring: 0.9, dust: 0.4 });
      say('berthaBell', [x, y + 6, z], { gain: 1.4, ref: 55, max: 900, cat: 'boss', priority: 5 });
    },
  };

  return {
    root,
    /** She speaks: `to` is the mark, `ms` the rest of the flight. */
    fire(to, ms, index) {
      gun.fire();
      const at = gun.muzzle();
      from[0] = at[0]; from[1] = at[1]; from[2] = at[2];
      flight = { to, k: 1 - ms / BERTHA.flightMs, trail: 0, passed: false };
      dir.set(to[0] - from[0], 60, to[2] - from[2]).normalize();
      const [x, y, z] = from, d = eyeTo(x, y, z), far = ctx.far;
      if (ms > BERTHA.flightMs - 700) {
        spot(flash, x, y, z, 190, '#ffdca0', 0.5); spot(ember, x + dir.x * 5, y + 3, z + dir.z * 5, 74, '#ff9a3a', 1.3);
        // The sky over the ridge, and the light of it on everything in front.
        far?.burst(far.FLASH, x, y + 10, z, far.clock, 1.3, 330); far?.burst(far.FLASH, x + 30, y + 26, z, far.clock + 0.05, 1, 230);
        daylight(d < 700 ? 0.2 : 0.1, 'linear-gradient(#ffd9a0, #ffb35a)', 0.4);
        emit('fire', x, y, z, { count: 46, scale: 9, speed: 5, spread: 0.45, life: 1.4, jitter: 2, dir: [dir.x, dir.y, dir.z], velocity: [dir.x * 26, dir.y * 26, dir.z * 26] });
        for (const side of [-1, 1]) emit('smoke', x, y, z, { count: 14, scale: 4.4, life: 1.7, spread: 0.5, speed: 7, dir: [-dir.z * side, 0.1, dir.x * side], color0: [0.34, 0.33, 0.31], color1: [0.55, 0.54, 0.52] });
        // A long tongue of smoke down the line of fire, and a ring around the muzzle.
        for (let i = 0; i < 34; i++) {
          const v = 5 + 40 * (i / 34) ** 1.5, a = Math.random() * Math.PI * 2, r = 3 + 5 * Math.random();
          emit('smokeColumn', x, y, z, { count: 1, scale: rand(1.7, 3.1), life: 0.9, jitter: 3, velocity: [dir.x * v - dir.z * Math.cos(a) * r, dir.y * v * 0.7 + Math.sin(a) * r, dir.z * v + dir.x * Math.cos(a) * r], color0: [0.24, 0.22, 0.2], color1: [0.5, 0.47, 0.44], alpha: 1.2 });
        }
        // The blast sweeps the ridge under the barrel.
        for (let i = -3; i <= 3; i++) emit('dust', x - 14 + i * 7, y - 17, z + 3, { count: 5, scale: 5, speed: 3, spread: 1.3, life: 1.5, color0: PALE[0], color1: PALE[1] });
        // The ground knows before the air does.
        later(0.22, () => ctx.fx?.shake(0.34));
        later(Math.min(1.2, d / 343), () => ctx.fx?.shake(0.5));
        say('berthaShot', at, { gain: 1.6, ref: 90, max: 1600, cat: 'boss', priority: 5 });
      }
      // Where and when it is closest to these ears.
      const e = ctx.camera?.position;
      let best = Infinity, when = 0.6, point = null;
      const now = flight.k, whole = BERTHA.flightMs / 1000;
      if (e) for (let k = Math.max(0.12, now); k < 0.97; k += 0.03) {
        flightPoint(from, to, k, here);
        const gap = Math.hypot(here[0] - e.x, here[1] - e.y, here[2] - e.z);
        if (gap < best) { best = gap; when = k; point = [here[0], here[1], here[2]]; }
      }
      if (point) say('berthaPass', point, { args: [Math.max(0.35, (when - now) * whole), Math.max(1.2, (1 - now) * whole - 0.1)], gain: 1.3, ref: 70, max: 700, cat: 'whistle', priority: 4, travel: false });
      shell.visible = true;
      shell.userData.glow = SHELLS[index]?.color ?? '#ffb45a';
    },
    /** Machines that live and fly: the server moves them, here they turn over in the air. */
    tumble(list) {
      for (const n of list) {
        const u = ctx.units?.get(n);
        if (!u || u.die) continue;
        const dx = u.x - centre[0], dz = u.z - centre[1], d = Math.hypot(dx, dz) || 1;
        tumbling.push({ n, at: clock, life: 1.5, tilt: u.tilt = { x: dz / d, z: -dx / d, a: 0 }, turn: rand(0.7, 1.5) });
      }
    },
    hit(index, x, y, z, axis, lo, hi) {
      flight = null; centre = [x, z];
      shell.visible = false;
      const spec = SHELLS[index] ?? SHELLS[0];
      impacts[spec.id](x, y, z, spec, axis, lo, hi);
    },
    /** Compile everything before the first shot. */
    warm(group) {
      for (const m of [flash, domes[0], shell, scorch]) { const copy = m.clone(); copy.visible = true; group.add(copy); }
      const one = new THREE.InstancedMesh(clodMesh.geometry, solid, 1);
      group.add(one);
    },
    clear() {
      due.length = clods.length = spots.length = rolling.length = tumbling.length = 0;
      flight = burnt = lit = wave = null; dirt = 0;
      for (const m of [flash, ember, shell, scorch, ...domes]) m.visible = false;
      clodMesh.count = 0;
      lens.hidden = light.hidden = true;
    },

    /** `fly`: how far the shell is on its way (0 muzzle, 1 impact) by the server's clock, null without one. */
    update(dt, fly = null) {
      clock += dt;
      if (due.length) {
        const ready = due.filter(d => d.at <= clock);
        if (ready.length) { due = due.filter(d => d.at > clock); for (const d of ready) d.fn(); }
      }
      if (flight) {
        const k = flight.k = fly ?? 2;
        if (k > 1.6) { flight = null; shell.visible = false; } else {
          const at = Math.min(1, k);
          flightPoint(from, flight.to, at, here); flightPoint(from, flight.to, Math.min(1, at + 0.01), next);
          shell.position.set(here[0], here[1], here[2]);
          dir.set(next[0] - here[0], next[1] - here[1], next[2] - here[2]);
          if (dir.lengthSq() > 1e-6) shell.quaternion.setFromUnitVectors(X, dir.normalize());
          shell.visible = k < 1;
          flight.trail -= dt;
          if (flight.trail <= 0 && k < 1) {
            flight.trail = 0.05;
            emit('smoke', here[0] - dir.x * 4, here[1] - dir.y * 4, here[2] - dir.z * 4, { count: 1, scale: 1.5, life: 0.8, alpha: 0.55, color0: [0.5, 0.5, 0.5], color1: [0.68, 0.68, 0.68], near: false });
            emit('tracerPuff', here[0] - dir.x * 3.6, here[1] - dir.y * 3.6, here[2] - dir.z * 3.6, { count: 1, scale: 7, life: 1.2 });
          }
          if (!flight.passed && eyeTo(here[0], here[1], here[2]) < 95) { flight.passed = true; ctx.fx?.shake(0.22); }
        }
      }
      for (let i = tumbling.length - 1; i >= 0; i--) {
        const r = tumbling[i], u = ctx.units?.get(r.n), k = (clock - r.at) / r.life;
        if (!u || u.die || u.tilt !== r.tilt) { tumbling.splice(i, 1); continue; }
        if (k >= 1) { u.tilt = null; tumbling.splice(i, 1); continue; }
        r.tilt.a = r.turn * Math.sin(k * Math.PI) ** 0.8;
      }
      for (let i = spots.length - 1; i >= 0; i--) {
        const s = spots[i], t = clock - s.at, k = t / s.life;
        if (k >= 1) { s.mesh.visible = false; spots.splice(i, 1); continue; }
        s.mesh.visible = t >= 0;
        if (t < 0) continue;
        s.mesh.scale.setScalar(s.size * (0.35 + 0.65 * smooth(t / 0.07)) * (1 + 0.25 * k));
        s.mesh.material.opacity = (1 - k) ** 1.7;
      }
      for (let i = rolling.length - 1; i >= 0; i--) {
        const r = rolling[i], t = clock - r.at, size = t * r.speed, k = size / r.radius;
        if (k >= 1) { r.mesh.visible = false; rolling.splice(i, 1); continue; }
        r.mesh.visible = t > 0;
        if (t <= 0) continue;
        r.mesh.scale.set(size, size * 0.8, size);
        r.mesh.material.uniforms.opacity.value = r.strength * (1 - k) ** 1.4 * smooth(size / 7);
      }
      const grass = ctx.worldview?.grassTufts?.uniforms?.tuftBlast?.value;
      if (wave && grass) {
        const t = clock - wave.at, r = t * FRONT;
        if (r > wave.reach * 1.9) { wave = null; grass.w = 0; } else grass.set(wave.x, wave.z, Math.max(0, r), t > 0 ? wave.strength * clamp01((wave.reach * 1.9 - r) / wave.reach) : 0);
      }
      if (clods.length) {
        let n = 0;
        for (let i = clods.length - 1; i >= 0; i--) {
          const c = clods[i];
          if (c.rest) { c.rest += dt; if (c.rest > 7) { clods.splice(i, 1); continue; } } else {
            c.vy -= 19 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.a += c.wa * dt; c.b += c.wb * dt;
            if (c.vy < 0 && c.y < c.base + 14) {
              const floor = ctx.groundAt(c.x, c.y + 1.5, c.z);
              if (c.y <= floor + c.s * 0.3) {
                c.y = floor + c.s * 0.3; c.rest = dt || 0.01;
                if (c.s > 0.3) emit('dust', c.x, floor + 0.2, c.z, { count: 2, scale: 0.9 + c.s, speed: 1.2, alpha: 0.6, color0: DIRT[1], color1: EARTH[1] });
              } else if (c.y < c.base - 24) { clods.splice(i, 1); continue; }
            }
          }
          const s = c.s * (c.rest > 5 ? clamp01((7 - c.rest) / 2) : 1);
          clodMesh.setMatrixAt(n++, m4.compose(place.set(c.x, c.y, c.z), quat.setFromEuler(euler.set(c.a, c.b, 0)), scale.set(s * c.sx, s * c.sy, s)));
        }
        clodMesh.count = n;
        clodMesh.visible = n > 0;
        clodMesh.instanceMatrix.needsUpdate = true;
      } else if (clodMesh.count) { clodMesh.count = 0; clodMesh.visible = false; }
      if (burnt) {
        const t = clock - burnt.at, u = scorch.material.uniforms;
        // The bowl arrives with the block deltas over a second: lay the soot into it again.
        const lay = t < 0.35 ? 1 : t < 0.9 ? 2 : t < 1.8 ? 3 : 4;
        if (burnt.laid < lay) { burnt.laid = lay; drape(ctx, scorch, burnt.x, burnt.y, burnt.z, burnt.radius, burnt.radius, 0, 5); }
        u.time.value = clock; u.heat.value = burnt.heat * clamp01(1 - t / 13); u.opacity.value = smooth(t / 0.2) * clamp01((SCORCH_S - t) / 12);
        if (t > SCORCH_S) { burnt = null; scorch.visible = false; }
      }
      if (lit) {
        const k = (clock - lit.at) / lit.life;
        light.hidden = k >= 1;
        if (k >= 1) lit = null; else light.style.opacity = (lit.strength * (1 - k) ** 2).toFixed(3);
      }
      if (dirt > 0) {
        const k = clamp01((clock - dirtAt) / (3.5 + 4 * dirt)), a = dirt * (1 - k) ** 1.3;
        lens.hidden = a < 0.02;
        if (lens.hidden) dirt = 0; else lens.style.opacity = Math.min(0.95, a).toFixed(3);
      }
    },
    dispose() {
      const grass = ctx.worldview?.grassTufts?.uniforms?.tuftBlast?.value;
      if (grass) grass.w = 0;
      root.parent?.remove(root);
      lens.remove(); light.remove();
      glow?.dispose(); domeGeometry.dispose(); shell.geometry.dispose(); clodMesh.geometry.dispose(); clodMesh.dispose(); scorch.geometry.dispose(); scorch.material.dispose(); solid.dispose();
      for (const m of [flash, ember, ...domes]) m.material.dispose();
    },
  };
}
