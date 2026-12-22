/**
 * What a toll of the bell does to the field: the wave rolling out (`sup_toll`), the marks on the weak points it has
 * opened, and the tumble of machines that were thrown (`sup_fling`, `sup_thud`, from any of the extra calls).
 */
import * as THREE from '../../vendor/three.module.js';
import { clamp01, drape, patch, smooth } from './kit.js';

const MARKS = 96, SPEED = 30;

const WAVE_FRAGMENT = `
uniform float front;
uniform float power;
varying vec2 vP;
varying vec3 vAt;
void main() {
  float d = length( vP );
  // Not up the walls and tree trunks between two points of the patch.
  vec3 n = cross( dFdx( vAt ), dFdy( vAt ) );
  if ( d > 1.0 || abs( n.y ) < 0.72 * length( n ) ) discard;
  float a = 0.0;
  for ( int i = 0; i < 3; i++ ) {
    float at = front - float( i ) * 0.13;
    a += step( 0.0, at ) * smoothstep( at - 0.09, at, d ) * ( 1.0 - smoothstep( at, at + 0.012, d ) ) * ( 1.0 - float( i ) * 0.28 );
  }
  gl_FragColor = vec4( 1.0, 0.72, 0.32, a * power * ( 1.0 - smoothstep( 0.9, 1.0, d ) ) );
}`;
const FLAT_VERTEX = 'attribute vec2 local; varying vec2 vP; varying vec3 vAt; void main() { vP = local; vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }';

const WALL_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }';
const WALL_FRAGMENT = `
uniform float power;
varying vec2 vUv;
void main() {
  float a = pow( max( 0.0, 1.0 - vUv.y ), 2.4 ) * ( 0.75 + 0.25 * sin( vUv.x * 220.0 ) );
  gl_FragColor = vec4( 1.0, 0.7, 0.3, a * power * 0.55 );
}`;

const MARK_VERTEX = `
attribute float seed;
varying vec2 vUv;
varying float vSeed;
void main() {
  vUv = position.xy;
  vSeed = seed;
  vec4 centre = modelViewMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
  float size = length( instanceMatrix[ 0 ].xyz );
  // Never smaller than a few pixels, and in front of the plate it sits on.
  size = max( size, - centre.z * 0.017 );
  centre.xyz *= 1.0 - min( 0.4, size * 1.4 / max( 1.0, - centre.z ) );
  gl_Position = projectionMatrix * ( centre + vec4( position.xy * size, 0.0, 0.0 ) );
}`;
const MARK_FRAGMENT = `
uniform float time;
varying vec2 vUv;
varying float vSeed;
void main() {
  vec2 p = abs( vUv );
  float beat = 0.5 + 0.5 * sin( time * 11.0 + vSeed );
  float m = max( p.x, p.y ), n = min( p.x, p.y );
  float edge = 0.86 - beat * 0.12;
  float bracket = smoothstep( edge - 0.13, edge - 0.09, m ) * ( 1.0 - smoothstep( edge, edge + 0.04, m ) ) * step( edge * 0.45, n );
  float core = 1.0 - smoothstep( 0.05, 0.3 + beat * 0.12, length( vUv ) );
  float a = bracket + core * 0.85;
  if ( a < 0.01 ) discard;
  gl_FragColor = vec4( mix( vec3( 1.0, 0.5, 0.08 ), vec3( 1.0, 0.92, 0.7 ), core * beat ), a );
}`;

const additive = (vertexShader, fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, ...extra });
/** Three rings on a draped patch; `front` 0..1 is the radius of the outer one. */
export const waveMaterial = (front = 0, power = 1) => additive(FLAT_VERTEX, WAVE_FRAGMENT, { front: { value: front }, power: { value: power } },
  { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });

export function createTolls(ctx, root) {
  const wallGeo = new THREE.CylinderGeometry(1, 1, 1, 64, 1, true).translate(0, 0.5, 0);
  const waves = [], bared = new Map(), flying = new Map();
  const wallMaterial = () => additive(WALL_VERTEX, WALL_FRAGMENT, { power: { value: 1 } });

  // Marks: built with the first toll.
  const markGeo = new THREE.PlaneGeometry(2, 2);
  markGeo.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: MARKS }, (_, i) => i * 1.7), 1));
  const markMat = additive(MARK_VERTEX, MARK_FRAGMENT, { time: { value: 0 } });
  let marks = null;
  const makeMarks = () => {
    const m = new THREE.InstancedMesh(markGeo, markMat, MARKS);
    m.frustumCulled = false;
    m.renderOrder = 7;
    m.userData.noShadow = true;
    m.count = 0;
    return m;
  };
  const matrix = new THREE.Matrix4();

  function drop(wave) {
    root.remove(wave.ground, wave.wall);
    wave.ground.geometry.dispose(); wave.ground.material.dispose(); wave.wall.material.dispose();
  }

  function drawMarks(now) {
    let n = 0;
    for (const [id, until] of bared) {
      const unit = ctx.units?.get?.(id);
      if (now >= until || !unit) { bared.delete(id); continue; }
      if (!unit.visible) continue;
      const c = Math.cos(unit.yaw), s = Math.sin(unit.yaw), seen = new Set(), left = clamp01((until - now) * 2);
      for (const zone of unit.def.zones) {
        if (!zone.weak || seen.has(zone.id) || n >= MARKS) continue;
        seen.add(zone.id);
        const x = (zone.min[0] + zone.max[0]) / 2, y = (zone.min[1] + zone.max[1]) / 2, z = (zone.min[2] + zone.max[2]) / 2;
        const size = Math.min(1.4, 0.16 + 0.55 * Math.max(zone.max[0] - zone.min[0], zone.max[1] - zone.min[1])) * left;
        matrix.makeScale(size, size, size).setPosition(unit.x + x * c + z * s, unit.y + y, unit.z - x * s + z * c);
        marks.setMatrixAt(n++, matrix);
      }
    }
    marks.count = n;
    marks.instanceMatrix.needsUpdate = true;
  }

  return {
    toll([, , x, y, z, radius, openMs, impact, units], now) {
      const ground = patch(waveMaterial(), 36);
      drape(ctx, ground, x, y, z, radius, radius, 0, 5);
      const wall = new THREE.Mesh(wallGeo, wallMaterial());
      wall.position.set(x, y, z);
      wall.renderOrder = 4;
      wall.frustumCulled = false;
      wall.userData.noShadow = true;
      root.add(ground, wall);
      waves.push({ ground, wall, t0: now, radius, impact });
      if (!marks) { marks = makeMarks(); root.add(marks); }
      for (const n of units ?? []) bared.set(n, now + openMs / 1000);
      ctx.fx?.shakeAt?.(x, y, z, impact ? 16 : 6);
      for (let i = 0; i < (impact ? 26 : 12); i++) {
        const a = i / (impact ? 26 : 12) * Math.PI * 2, r = 4 + (i % 3);
        ctx.fx?.emit?.('dust', [x + Math.cos(a) * r, y + 0.3, z + Math.sin(a) * r], { count: 2, scale: impact ? 2 : 1.3, speed: 3 });
      }
    },
    fling([, n, dir256, ms], now) {
      const a = dir256 / 128 * Math.PI, dx = -Math.sin(a), dz = -Math.cos(a);
      flying.set(n, { t0: now, x: dz, z: -dx, rate: 6 + (n % 5), until: now + ms / 1000 + 1.6, landed: 0 });
    },
    thud([, n, x, y, z], now) {
      const item = flying.get(n);
      if (item) item.landed = now;
      const size = Math.min(2.4, ctx.units?.get?.(n)?.def.height ?? 1.6);
      ctx.fx?.emit?.('dust', [x, y + 0.2, z], { count: 7, scale: 0.6 + size * 0.4, speed: 2 });
      ctx.fx?.sparks?.(x, y + 0.3, z, 7, { speed: 6, size: 0.9 });
    },
    update(now) {
      for (let i = waves.length - 1; i >= 0; i--) {
        const wave = waves[i], t = (now - wave.t0) * SPEED / wave.radius;
        if (t > 1.35) { drop(wave); waves.splice(i, 1); continue; }
        wave.ground.material.uniforms.front.value = t;
        wave.ground.material.uniforms.power.value = (wave.impact ? 1.1 : 0.7) * (1 - smooth((t - 0.8) / 0.5));
        const r = Math.max(0.1, Math.min(1, t) * wave.radius);
        wave.wall.scale.set(r, (wave.impact ? 5.5 : 2.6) * (1 - t * 0.6), r);
        wave.wall.material.uniforms.power.value = clamp01(1 - t) * (wave.impact ? 1 : 0.6);
      }
      for (const [n, item] of flying) {
        const unit = ctx.units?.get?.(n);
        if (!unit || now > item.until || (item.landed && now > item.landed + 0.3)) { if (unit && item.tilt && unit.tilt === item.tilt) unit.tilt = null; flying.delete(n); continue; }
        const turn = Math.PI * 2, spin = ((item.landed || now) - item.t0) * item.rate;
        // On landing it rolls on to the nearest upright.
        const rest = Math.round(spin / turn) * turn, a = item.landed ? spin + (rest - spin) * smooth((now - item.landed) / 0.3) : spin;
        item.tilt ??= { x: item.x, z: item.z, a: 0 };
        item.tilt.a = a % turn;
        unit.tilt = item.tilt;
      }
      if (marks && (bared.size || marks.count)) { markMat.uniforms.time.value = now % 600; drawMarks(now); }
    },
    warm(group) {
      group.add(patch(waveMaterial(), 1), new THREE.Mesh(wallGeo, wallMaterial()), makeMarks());
    },
    clear() {
      for (const wave of waves) drop(wave);
      waves.length = 0;
      bared.clear();
      for (const [n, item] of flying) { const unit = ctx.units?.get?.(n); if (unit && item.tilt && unit.tilt === item.tilt) unit.tilt = null; }
      flying.clear();
      if (marks) { root.remove(marks); marks.dispose(); marks = null; }
    },
    count: () => waves.length + bared.size,
    dispose() { this.clear(); wallGeo.dispose(); markGeo.dispose(); markMat.dispose(); },
  };
}
