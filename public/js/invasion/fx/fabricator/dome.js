/**
 * The defence of a fabricator (server/.../fabricator/defence.js): the shield dome, the power that runs into it from
 * the AEGIS PYLONS, and the shots of the BULWARK guns.
 *
 *   ['op_shield', id, charge01, feeding, built, state, backAt]   on change and every 2 s
 *   ['op_dome', id, x, y, z, size]                               it stopped something: 0 bullet, 1 blast, 2 burst
 *   ['op_pd', unit, x, y, z, rounds]                             a gun shot something down at x y z
 *
 * Blue is the shield and only the shield: what is worth shooting at stays amber. It turns red before it bursts.
 */
import * as THREE from '../../../vendor/three.module.js';
import { DOME, SHIELD_STATE } from '../../../../../shared/invasion/fabricator.js';
import { UNIT_STATE } from '../../../../../shared/invasion/wire.js';
import { MUZZLES } from '../../units/models/bulwark.js';

const HITS = 6, FEEDS = 24, RANGE = 420, CAP = 12, BURST_S = 0.9;
/** A pylon belongs to the dome it stands this close to. */
const PYLON_REACH = 24;

const DOME_VERTEX = `
attribute vec3 bary;
attribute vec3 face;
uniform float uBurst;
varying vec3 vBary;
varying vec3 vFace;
varying vec3 vDir;
varying vec3 vN;
varying vec3 vV;
void main() {
  vBary = bary; vFace = face; vDir = position;
  // Bursting: the panes drift outward.
  vec3 p = position + face * uBurst * 0.22;
  vec4 mv = modelViewMatrix * vec4( p, 1.0 );
  vN = normalMatrix * position;
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const DOME_FRAGMENT = `
uniform float uTime;
uniform float uStrength;
uniform float uCharge;
uniform float uRise;
uniform float uBurst;
uniform float uInside;
uniform vec4 uHits[ ${HITS} ];
uniform float uPower[ ${HITS} ];
varying vec3 vBary;
varying vec3 vFace;
varying vec3 vDir;
varying vec3 vN;
varying vec3 vV;
float hash( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
void main() {
  vec3 dir = normalize( vDir );
  float cell = hash( floor( vFace * 91.0 ) );
  if ( vFace.y > uRise * 2.2 - 1.1 + cell * 0.1 || cell < uBurst * 1.15 - 0.1 ) discard;
  float rim = pow( 1.0 - abs( dot( normalize( vN ), normalize( vV ) ) ), 2.6 );
  float edge = min( vBary.x, min( vBary.y, vBary.z ) );
  float seam = 1.0 - smoothstep( 0.0, max( fwidth( edge ) * 1.6, 0.035 ), edge );
  float wave = 0.5 + 0.5 * sin( uTime * 1.6 + vFace.y * 7.0 + cell * 6.283 );
  float hit = 0.0;
  for ( int i = 0; i < ${HITS}; i++ ) {
    float age = uHits[ i ].w;
    if ( age > 1.6 ) continue;
    float d = acos( clamp( dot( dir, uHits[ i ].xyz ), -1.0, 1.0 ) ) * ${DOME.radius.toFixed(1)};
    float ring = exp( -pow( ( d - age * 15.0 * uPower[ i ] ) * 0.9, 2.0 ) ) * exp( -age * 3.2 );
    float spot = exp( -d * d / ( 0.5 + 5.0 * uPower[ i ] ) ) * exp( -age * 4.5 );
    hit += ( ring * ( 0.35 + 0.65 * seam ) + spot * 1.5 ) * uPower[ i ];
  }
  float weak = 1.0 - smoothstep( 0.12, 0.55, uCharge );
  float flicker = 1.0 - weak * 0.55 * step( 0.55, hash( vec3( floor( uTime * 14.0 ), cell, 1.0 ) ) );
  float body = ( 0.018 + 0.022 * wave + rim * 0.34 + seam * ( 0.035 + 0.2 * rim + 0.05 * wave ) ) * flicker;
  body *= mix( 1.0, 0.45, uInside );
  vec3 color = mix( vec3( 0.2, 0.55, 1.0 ), vec3( 1.0, 0.2, 0.12 ), weak );
  color = mix( color, vec3( 0.85, 0.95, 1.0 ), clamp( hit + uBurst, 0.0, 1.0 ) * 0.75 );
  float ground = smoothstep( -0.16, 0.0, dir.y );
  float a = ( body + hit * 0.8 + uBurst * ( 1.0 - uBurst ) * 2.4 * ( 0.3 + seam ) ) * uStrength * ground;
  gl_FragColor = vec4( color * ( 1.0 + hit * 1.4 ), min( a, 1.0 ) );
}`;

const FEED_VERTEX = `
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
varying float vSeed;
void main() {
  vUv = vec2( uv.x, position.y );
  vec4 mv = modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
  vN = normalMatrix * mat3( instanceMatrix ) * vec3( position.x, 0.0, position.z );
  vV = -mv.xyz;
  vSeed = instanceMatrix[ 3 ].x;
  gl_Position = projectionMatrix * mv;
}`;
const FEED_FRAGMENT = `
uniform float uTime;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
varying float vSeed;
void main() {
  float core = pow( abs( dot( normalize( vN ), normalize( vV ) ) ), 2.0 );
  float pulse = pow( 0.5 + 0.5 * sin( vUv.y * 11.0 - uTime * 13.0 + vSeed ), 6.0 );
  gl_FragColor = vec4( mix( vec3( 0.25, 0.6, 1.0 ), vec3( 0.9, 0.97, 1.0 ), pulse * core ) * 1.5, core * ( 0.28 + 0.72 * pulse ) );
}`;

/** Unit sphere of flat triangular panes: barycentric corners for the seams, the pane's centre for its flicker. */
function domeGeometry() {
  const sphere = new THREE.IcosahedronGeometry(1, 5), geometry = sphere.index ? sphere.toNonIndexed() : sphere;
  const p = geometry.getAttribute('position'), bary = new Float32Array(p.count * 3), face = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 3) {
    const c = [0, 1, 2].map(k => (p.getComponent(i, k) + p.getComponent(i + 1, k) + p.getComponent(i + 2, k)) / 3);
    for (let k = 0; k < 3; k++) { bary[(i + k) * 3 + k] = 1; face.set(c, (i + k) * 3); }
  }
  geometry.setAttribute('bary', new THREE.BufferAttribute(bary, 3));
  geometry.setAttribute('face', new THREE.BufferAttribute(face, 3));
  return geometry;
}

export function createDefenceFx({ ctx, parent, eye }) {
  const group = new THREE.Group();
  group.name = 'invasion-outpost-domes';
  parent.add(group);
  const geometry = domeGeometry();
  const time = { value: 0 };
  /** Additive light that leaves the target's alpha alone (see fx/defences.js GLOW). */
  const LIGHT = { transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: true,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
  const domes = new Map();
  /** Domes to reuse: their materials are made once, with the match. */
  const free = [];

  function make() {
    const material = new THREE.ShaderMaterial({ ...LIGHT, vertexShader: DOME_VERTEX, fragmentShader: DOME_FRAGMENT,
      uniforms: { uTime: time, uStrength: { value: 0 }, uCharge: { value: 1 }, uRise: { value: 0 }, uBurst: { value: 0 }, uInside: { value: 0 },
        uHits: { value: Array.from({ length: HITS }, () => new THREE.Vector4(0, 1, 0, 99)) }, uPower: { value: new Array(HITS).fill(0) } } });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.setScalar(DOME.radius);
    mesh.renderOrder = 5;
    mesh.userData.noShadow = true;
    mesh.visible = false;
    group.add(mesh);
    return { mesh, u: material.uniforms, next: 0 };
  }

  const feedGeometry = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).translate(0, 0.5, 0);
  const feedMaterial = new THREE.ShaderMaterial({ ...LIGHT, vertexShader: FEED_VERTEX, fragmentShader: FEED_FRAGMENT, uniforms: { uTime: time } });
  const feeds = new THREE.InstancedMesh(feedGeometry, feedMaterial, FEEDS);
  feeds.count = 0;
  feeds.frustumCulled = false;
  feeds.userData.noShadow = true;
  feeds.renderOrder = 4;
  group.add(feeds);
  for (let i = 0; i < 4; i++) free.push(make());

  let warmed = false, feedAt = 0;
  function warm() {
    const { renderer, scene, camera } = ctx;
    if (warmed || !renderer?.compileAsync || !scene || !camera) return;
    warmed = true;
    void renderer.compileAsync(group, camera, scene).catch(() => {});
  }

  ctx.fx?.registerStyle?.('pd', { color: '#fff0c0', width: 2.4, len: 70, blast: 'bolt' });

  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), from = new THREE.Vector3(), to = new THREE.Vector3(), size = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  function layFeeds() {
    let n = 0;
    for (const unit of ctx.units?.units?.values?.() ?? []) {
      if (unit.def?.id !== 'aegis' || !unit.present || unit.state !== UNIT_STATE.IDLE || n >= FEEDS) continue;
      for (const d of domes.values()) {
        const cy = d.y + DOME.rise;
        if (Math.hypot(unit.x - d.x, unit.z - d.z) > PYLON_REACH) continue;
        from.set(unit.x, unit.y + 3.95, unit.z);
        to.set(unit.x - d.x, unit.y + 7 - cy, unit.z - d.z).setLength(DOME.radius).add(size.set(d.x, cy, d.z)).sub(from);
        const length = to.length();
        turn.setFromUnitVectors(UP, to.divideScalar(length));
        feeds.setMatrixAt(n++, matrix.compose(from, turn, size.set(0.1, length, 0.1)));
        break;
      }
    }
    feeds.count = n;
    feeds.instanceMatrix.needsUpdate = true;
  }

  const handlers = {
    op_dome([, id, x, y, z, big]) {
      const d = domes.get(String(id));
      if (!d || ![x, y, z].every(Number.isFinite)) return;
      const { u } = d.part, slot = d.part.next++ % HITS;
      u.uHits.value[slot].set(x - d.x, y - d.y - DOME.rise, z - d.z, 0);
      const hit = u.uHits.value[slot], len = Math.hypot(hit.x, hit.y, hit.z) || 1;
      hit.set(hit.x / len, hit.y / len, hit.z / len, 0);
      u.uPower.value[slot] = big ? 1 : 0.32;
      if (eye(x, y, z) > RANGE) return;
      ctx.fx?.sparks?.(x, y, z, big ? 26 : 3, { color: 0x9fd0ff, speed: big ? 10 : 4, size: big ? 1.2 : 0.7, life: big ? 0.55 : 0.25 });
      if (big > 1) {
        d.burst = 0.001;
        for (let i = 0; i < 5; i++) {
          const a = i / 5 * Math.PI * 2;
          ctx.fx?.sparks?.(d.x + Math.cos(a) * 9, d.y + 5, d.z + Math.sin(a) * 9, 22, { color: 0xaad8ff, speed: 13, size: 1.4, life: 0.8 });
        }
        ctx.fx?.shakeAt?.(d.x, d.y, d.z, 5);
      }
    },
    op_pd([, n, x, y, z]) {
      if (![x, y, z].every(Number.isFinite)) return;
      ctx.units?.shot?.(n);
      for (let k = 0; k < 4; k++) {
        const muzzle = ctx.units?.partPoint?.(n, 'barrels', MUZZLES[k]);
        if (muzzle) ctx.fx?.tracer?.(muzzle, [x, y, z], 'pd', { flash: k < 2 });
      }
      // The airburst is the point: small, white and high up, so it never reads as a hit on the fabricator.
      ctx.fx?.explosion?.(x, y, z, 1.7, 'bolt');
      ctx.fx?.sparks?.(x, y, z, 14, { speed: 9, size: 1, life: 0.4 });
      ctx.fx?.emit?.('smoke', [x, y, z], { count: 4, scale: 0.9 });
    },
  };

  return {
    domes,
    onEvent(entry) { handlers[entry[0]]?.(entry); },
    /** One op_shield row for the fabricator standing at (x, y, z). */
    shield(key, x, y, z, charge, feeding, built, state, backAt) {
      let d = domes.get(key);
      if (!d) {
        if (domes.size >= CAP) return;
        d = { key, part: free.pop() ?? make(), burst: 0, rise: 0, shown: charge };
        domes.set(key, d);
        d.part.u.uBurst.value = 0;
        for (const hit of d.part.u.uHits.value) hit.w = 99;
      }
      Object.assign(d, { x, y, z, charge, feeding, built, state, backAt });
      d.part.mesh.position.set(x, y + DOME.rise, z);
    },
    get: key => domes.get(key) ?? null,
    remove(key) {
      const d = domes.get(key);
      if (!d) return;
      d.part.mesh.visible = false;
      free.push(d.part);
      domes.delete(key);
    },
    update(dt) {
      warm();
      time.value = (time.value + dt) % 3600;
      const eyeAt = ctx.camera?.position;
      for (const d of domes.values()) {
        const { u, mesh } = d.part, up = d.state === SHIELD_STATE.UP;
        for (const hit of u.uHits.value) hit.w += dt;
        d.shown += (d.charge - d.shown) * Math.min(1, dt * 6);
        if (d.burst) d.burst += dt / BURST_S;
        if (d.burst >= 1) { d.burst = 0; d.rise = 0; }
        // Losing its last pylon it sinks back into the ground; coming up it climbs out of it.
        if (!d.burst) d.rise = Math.max(0, Math.min(1, d.rise + dt * (up ? 0.8 : -1.4)));
        u.uBurst.value = d.burst;
        u.uRise.value = d.burst ? 1 : d.rise;
        u.uCharge.value = d.burst ? 0.4 : d.shown;
        u.uStrength.value = 1;
        const inside = eyeAt && Math.hypot(eyeAt.x - d.x, eyeAt.y - d.y - DOME.rise, eyeAt.z - d.z) < DOME.radius;
        u.uInside.value += ((inside ? 1 : 0) - u.uInside.value) * Math.min(1, dt * 8);
        mesh.visible = (d.rise > 0 || d.burst > 0) && eye(d.x, d.y, d.z) < 900;
      }
      feedAt -= dt;
      if (feedAt <= 0) { feedAt = 0.2; layFeeds(); }
    },
    dispose() {
      for (const mesh of [...group.children]) { mesh.material?.dispose(); mesh.dispose?.(); }
      geometry.dispose();
      feedGeometry.dispose();
      group.parent?.remove(group);
      domes.clear();
    },
  };
}
