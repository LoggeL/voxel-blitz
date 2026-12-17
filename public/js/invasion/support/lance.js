/**
 * ORBITAL LANCE presentation: `sup_lance` paints the warning ring and a guide
 * beam that tightens over the delay, `sup_beam` is the strike itself: a column
 * of light from the sky, a shockwave and a glowing scorch.
 */
import * as THREE from '../../vendor/three.module.js';
import { beamGeometry, beamMaterial, clamp01, drape, mesh, patch, ringMaterial, smooth } from './kit.js';

const HEIGHT = 340, STRIKE_LIFE = 2.1, SCORCH_LIFE = 22;
const LAYERS = [
  { color: 0xfff6dc, radius: 2.3, power: 1.1, opacity: 1 },
  { color: 0xffb341, radius: 5.6, power: 2.0, opacity: 0.85 },
  { color: 0xff6a1a, radius: 10.5, power: 3.2, opacity: 0.5 },
];

const SCORCH_FRAGMENT = `
uniform float opacity;
uniform float heat;
uniform float time;
varying vec2 vP;
float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float noise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y );
}
void main() {
  float d = length( vP );
  float n = noise( vP * 4.5 ) * 0.65 + noise( vP * 11.0 ) * 0.35;
  float body = 1.0 - smoothstep( 0.55, 1.0, d + ( n - 0.5 ) * 0.5 );
  if ( body <= 0.003 ) discard;
  float crack = smoothstep( 0.09, 0.0, abs( n - 0.5 ) ) * heat * ( 0.8 + 0.2 * sin( time * 3.0 + n * 9.0 ) );
  vec3 col = mix( vec3( 0.025, 0.02, 0.018 ), vec3( 2.6, 0.75, 0.12 ), crack );
  gl_FragColor = vec4( col, body * opacity * ( 0.78 + crack * 0.22 ) );
}`;

function scorchMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { opacity: { value: 1 }, heat: { value: 1 }, time: { value: 0 } },
    vertexShader: `attribute vec2 local; varying vec2 vP; void main() { vP = local; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
    fragmentShader: SCORCH_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
}

export function createLances(ctx, root) {
  const geometry = beamGeometry();
  const shockGeometry = new THREE.RingGeometry(0.86, 1, 64).rotateX(-Math.PI / 2);
  const warnings = new Map(), strikes = new Map();

  function drop(map, serial) {
    const item = map.get(serial);
    if (!item) return;
    map.delete(serial);
    root.remove(item.group);
    for (const m of item.materials) m.dispose();
    for (const g of item.geometries) g.dispose();
  }

  function beamMesh(spec) {
    const m = mesh(geometry, beamMaterial(spec.color, spec.power), false);
    m.frustumCulled = false;
    m.renderOrder = 5;
    return m;
  }

  return {
    warn([, serial, x, y, z, ms, radius], now) {
      if (warnings.has(serial) || strikes.has(serial)) return;
      const group = new THREE.Group();
      group.name = 'invasion-lance-warning';
      const ring = patch(ringMaterial(0xff5a26, 1), 40);
      drape(ctx, ring, x, y, z, radius);
      const guide = beamMesh({ color: 0xffa030, power: 1.3 });
      guide.position.set(x, y, z);
      group.add(ring, guide);
      root.add(group);
      warnings.set(serial, { group, ring, guide, t0: now, life: Math.max(0.3, ms / 1000),
        materials: [ring.material, guide.material], geometries: [ring.geometry] });
    },

    strike([, serial, x, y, z, radius], now) {
      drop(warnings, serial);
      if (strikes.has(serial)) return;
      const group = new THREE.Group();
      group.name = 'invasion-lance-strike';
      const beams = LAYERS.map(spec => {
        const m = beamMesh(spec);
        m.position.set(x, y - 2, z);
        group.add(m);
        return m;
      });
      const shock = mesh(shockGeometry, new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }), false);
      shock.frustumCulled = false;
      shock.position.set(x, y + 0.5, z);
      const scorch = patch(scorchMaterial(), 34);
      drape(ctx, scorch, x, y, z, radius * 0.95);
      group.add(shock, scorch);
      root.add(group);
      strikes.set(serial, { group, beams, shock, scorch, t0: now, x, y, z, radius, redraped: false,
        materials: [...beams.map(b => b.material), shock.material, scorch.material], geometries: [scorch.geometry] });
      const fx = ctx.fx;
      if (fx) {
        fx.shake?.(0.55);
        fx.shakeAt?.(x, y, z, radius * 1.6);
        fx.emit('ember', [x, y + 1, z], { count: 140, scale: 3.2, speed: 4.5, spread: 1.2 });
        fx.emit('dust', [x, y + 0.6, z], { count: 60, scale: 4, speed: 6, spread: 1.45 });
        fx.emit('smokeColumn', [x, y + 2, z], { count: 9, scale: 2.2 });
        fx.emit('debris', [x, y + 1, z], { count: 70, scale: 1.8, speed: 1.9 });
        fx.sparks?.(x, y + 1.5, z, 46, { speed: 18, size: 1.5, life: 0.9 });
      }
      ctx.particles?.addEmitter?.({ kind: 'fire', pos: [x, y + 0.4, z], rate: 40, until: 4.5, params: { scale: 3, jitter: radius * 0.45 } });
    },

    update(now) {
      for (const [serial, w] of warnings) {
        const k = (now - w.t0) / w.life;
        // A strike that never came (match reset, lost event) takes its ring with it.
        if (k > 1.6) { drop(warnings, serial); continue; }
        const p = clamp01(k), u = w.ring.material.uniforms;
        u.time.value = now; u.progress.value = p; u.opacity.value = smooth((now - w.t0) * 5);
        const charge = smooth((k - 0.7) / 0.3), r = 0.1 + 0.12 * p + 0.75 * charge;
        w.guide.scale.set(r, HEIGHT, r);
        const g = w.guide.material.uniforms;
        g.time.value = now;
        g.opacity.value = (0.25 + 0.55 * p) * (0.75 + 0.25 * Math.sin(now * (6 + 22 * p)));
      }
      for (const [serial, s] of strikes) {
        const t = now - s.t0;
        if (t > SCORCH_LIFE) { drop(strikes, serial); continue; }
        // The crater arrives with the block deltas: lay the scorch into it once.
        if (!s.redraped && t > 0.35) { s.redraped = true; drape(ctx, s.scorch, s.x, s.y, s.z, s.radius * 0.95); }
        const open = smooth(t / 0.09), fade = 1 - smooth((t - 0.95) / (STRIKE_LIFE - 0.95));
        const flicker = 0.9 + 0.1 * Math.sin(t * 53);
        for (let i = 0; i < s.beams.length; i++) {
          const b = s.beams[i], spec = LAYERS[i], r = spec.radius * open * (0.25 + 0.75 * fade) * (i ? 1 : flicker);
          b.visible = t < STRIKE_LIFE;
          b.scale.set(r, HEIGHT, r);
          b.material.uniforms.time.value = now;
          b.material.uniforms.opacity.value = spec.opacity * fade;
        }
        const wave = t / 0.95;
        s.shock.visible = wave < 1;
        if (wave < 1) {
          const r = 3 + (s.radius * 3.2) * (1 - Math.pow(1 - wave, 2.2));
          s.shock.scale.set(r, 1, r);
          s.shock.material.opacity = 0.85 * (1 - wave) * (1 - wave);
        }
        const c = s.scorch.material.uniforms;
        c.time.value = now;
        c.heat.value = 1 - smooth((t - 1) / 9);
        c.opacity.value = smooth(t / 0.25) * (1 - smooth((t - SCORCH_LIFE + 6) / 6));
      }
    },

    warm(group) {
      const ring = patch(ringMaterial(0xff5a26, 1), 1), scorch = patch(scorchMaterial(), 1);
      group.add(ring, scorch, beamMesh(LAYERS[0]),
        mesh(shockGeometry, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }), false));
    },
    clear() {
      for (const serial of [...warnings.keys()]) drop(warnings, serial);
      for (const serial of [...strikes.keys()]) drop(strikes, serial);
    },
    count() { return warnings.size + strikes.size; },
    dispose() {
      this.clear();
      geometry.dispose();
      shockGeometry.dispose();
    },
  };
}
