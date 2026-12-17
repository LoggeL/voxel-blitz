/**
 * NAPALM RUN presentation: a warning strip on the ground, one jet low over the
 * target dropping tumbling canisters, then the strip on fire: flame tongues,
 * glowing charred ground, smoke and embers for as long as the server burns it.
 * Fed by `sup_napalm` and by the `active` rows of calls.napalm.
 */
import * as THREE from '../../vendor/three.module.js';
import { createJetKit } from './airstrike.js';
import { box, clamp01, cyl, drape, merge, mesh, patch, smooth } from './kit.js';

const SPEED = 120, ALTITUDE = 23, FALL = 0.95, THROW = 42, HALF_WIDTH = 4.5;
const FLAMES = 11, SCORCH_S = 24;

function canisterGeometry() {
  return merge([
    cyl(0.3, 0.3, 1.9, 10, 0, 0, 0, 0xaab0a4),
    cyl(0.32, 0.32, 0.28, 10, 0, 0.45, 0, 0xff6a14),
    cyl(0.32, 0.32, 0.16, 10, 0, -0.55, 0, 0x2c3124),
    box(0.06, 0.5, 0.8, 0, -1.05, 0, 0x2c3124), box(0.8, 0.5, 0.06, 0, -1.05, 0, 0x2c3124),
  ]);
}

const NOISE = `
float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float noise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y );
}`;

const FLAME_VERTEX = `
uniform float time;
uniform float burn;
attribute vec3 flame;
varying vec2 vUv;
varying float vLife;
varying float vSeed;
void main() {
  float age = time - flame.x;
  float grow = smoothstep( 0.0, 0.3, age ) * ( 1.0 - smoothstep( burn - 1.2, burn + 0.25, age ) );
  grow *= 1.0 + 0.7 * ( 1.0 - smoothstep( 0.2, 1.4, age ) );
  vec3 base = ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
  vec2 f = normalize( cameraPosition.xz - base.xz + vec2( 0.0001 ) );
  vec3 right = vec3( f.y, 0.0, - f.x );
  float flick = 0.82 + 0.18 * sin( time * ( 6.0 + flame.z * 5.0 ) + flame.z * 31.0 );
  vec3 p = base + right * position.x * flame.y * 0.85 * min( 1.0, grow * 1.5 ) + vec3( 0.0, position.y * flame.y * grow * flick, 0.0 );
  vUv = uv;
  vLife = min( 1.0, grow );
  vSeed = flame.z;
  gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
}`;

const FLAME_FRAGMENT = `
uniform float time;
varying vec2 vUv;
varying float vLife;
varying float vSeed;
${NOISE}
void main() {
  if ( vLife <= 0.002 ) discard;
  vec2 q = vec2( vUv.x * 2.6 + vSeed * 9.0, vUv.y * 2.3 - time * 2.6 );
  float n = noise( q ) * 0.65 + noise( q * 2.3 ) * 0.35;
  float x = abs( vUv.x * 2.0 - 1.0 ) + ( n - 0.5 ) * 0.55 * vUv.y;
  float body = 1.0 - smoothstep( 0.15, 0.95, x * ( 0.75 + vUv.y * 1.5 ) );
  float top = 1.0 - smoothstep( 0.35, 1.0, vUv.y + ( 0.55 - n ) * 0.75 );
  float a = body * top * smoothstep( 0.0, 0.08, vUv.y );
  float heat = a * ( 1.0 - vUv.y * 0.85 );
  vec3 col = mix( vec3( 0.95, 0.16, 0.015 ), vec3( 1.0, 0.62, 0.12 ), smoothstep( 0.2, 0.6, heat ) );
  col = mix( col, vec3( 1.0, 0.93, 0.6 ), smoothstep( 0.68, 0.95, heat ) );
  gl_FragColor = vec4( col * 1.5, a * vLife * 0.82 );
}`;

const GROUND_FRAGMENT = `
uniform float time;
uniform float burn;
uniform float spread;
uniform float warn;
varying vec2 vP;
${NOISE}
void main() {
  float u = abs( vP.x ), v = vP.y;
  if ( time < 0.0 ) {
    float border = smoothstep( 0.86, 0.9, u ) * ( 1.0 - smoothstep( 0.96, 1.0, u ) );
    float chev = fract( - v * 5.0 - u * 0.55 - time * 1.6 );
    float arrow = smoothstep( 0.0, 0.08, chev ) * ( 1.0 - smoothstep( 0.22, 0.34, chev ) ) * ( 1.0 - smoothstep( 0.74, 0.82, u ) );
    float ends = 1.0 - smoothstep( 0.92, 1.0, abs( v ) );
    float a = ( border * 0.9 + arrow * ( 0.3 + 0.45 * warn ) + 0.1 ) * ends * min( 1.0, warn * 6.0 );
    gl_FragColor = vec4( 1.0, 0.42, 0.05, a );
    return;
  }
  float front = ( v * 0.5 + 0.5 ) * spread;
  float age = time - front;
  float n = noise( vec2( vP.x * 3.0, v * 14.0 ) ) * 0.65 + noise( vec2( vP.x * 7.0, v * 33.0 ) ) * 0.35;
  float body = ( 1.0 - smoothstep( 0.62, 1.0, u + ( n - 0.5 ) * 0.7 ) ) * ( 1.0 - smoothstep( 0.9, 1.0, abs( v ) + ( n - 0.5 ) * 0.12 ) );
  body *= smoothstep( 0.0, 0.25, age );
  if ( body <= 0.003 ) discard;
  float heat = 1.0 - smoothstep( burn * 0.75, burn + 2.5, age );
  float pulse = 0.75 + 0.25 * sin( time * 4.0 + n * 11.0 );
  float glow = smoothstep( 0.2, 0.0, abs( n - 0.5 ) ) * heat * pulse;
  vec3 col = mix( vec3( 0.03, 0.022, 0.018 ), vec3( 2.4, 0.62, 0.07 ), glow );
  col += vec3( 0.55, 0.13, 0.01 ) * heat * 0.55;
  float fade = 1.0 - smoothstep( ${(SCORCH_S - 6).toFixed(1)}, ${SCORCH_S.toFixed(1)}, age );
  gl_FragColor = vec4( col, body * fade * 0.82 );
}`;

export function createNapalm(ctx, root, materials) {
  const jets = createJetKit(materials), canisterGeo = canisterGeometry();
  const flameGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const runs = new Map(), done = new Set();
  const dummy = new THREE.Object3D();

  function flameMaterial() {
    return new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, burn: { value: 10 } }, vertexShader: FLAME_VERTEX, fragmentShader: FLAME_FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
  }
  function groundMaterial() {
    return new THREE.ShaderMaterial({
      uniforms: { time: { value: -1 }, burn: { value: 10 }, spread: { value: 0.9 }, warn: { value: 0 } },
      vertexShader: `attribute vec2 local; varying vec2 vP; void main() { vP = local; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
      fragmentShader: GROUND_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
  }
  function flames(count, material) {
    const geometry = flameGeo.clone();
    geometry.setAttribute('flame', new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3));
    const m = new THREE.InstancedMesh(geometry, material, count);
    m.frustumCulled = false;
    m.renderOrder = 4;
    m.userData.noShadow = true;
    return m;
  }

  function remove(serial) {
    const run = runs.get(serial);
    if (!run) return;
    runs.delete(serial);
    root.remove(run.group);
    for (const handle of run.emitters) ctx.particles?.removeEmitter?.(handle);
    run.cans.dispose();
    run.fire.geometry.dispose(); run.fire.material.dispose(); run.fire.dispose();
    run.ground.geometry.dispose(); run.ground.material.dispose();
  }

  /** ignite: client seconds at which the first patch catches fire. */
  function build(serial, x, y, z, yaw256, ignite, burnMs, points, now) {
    if (runs.has(serial) || done.has(serial) || !Array.isArray(points) || !points.length) return;
    const yaw = yaw256 / 256 * Math.PI * 2, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const n = points.length, spacing = n > 1 ? Math.hypot(points[1][0] - points[0][0], points[1][2] - points[0][2]) : 4;
    const spread = points[n - 1][3] / 1000, burn = burnMs / 1000;
    const group = new THREE.Group();
    group.name = 'invasion-napalm';
    const ground = patch(groundMaterial(), 12, 48);
    drape(ctx, ground, x, y, z, HALF_WIDTH + 1.2, n * spacing / 2 + 1.5, yaw + Math.PI, 3.2);
    ground.material.uniforms.burn.value = burn;
    ground.material.uniforms.spread.value = spread;
    const fire = flames(n * FLAMES, flameMaterial());
    fire.material.uniforms.burn.value = burn;
    const attr = fire.geometry.getAttribute('flame');
    let i = 0;
    for (const [px, py, pz, t] of points) {
      for (let k = 0; k < FLAMES; k++, i++) {
        const along = (Math.random() - 0.5) * spacing * 1.15, side = (Math.random() * 2 - 1) * HALF_WIDTH * (k < 7 ? 0.95 : 0.55);
        const ax = px + fx * along - fz * side, az = pz + fz * along + fx * side;
        dummy.position.set(ax, (ctx.groundAt ? ctx.groundAt(ax, py + 2.5, az) : py) - 0.08, az);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        fire.setMatrixAt(i, dummy.matrix);
        const edge = 1 - Math.abs(side) / (HALF_WIDTH + 0.5);
        attr.setXYZ(i, t / 1000 + Math.random() * 0.25, (1.1 + Math.random() * 1.5) * (0.75 + edge), Math.random());
      }
    }
    fire.visible = false;
    const drops = points.filter((_, k) => k % 2 === 1);
    const cans = new THREE.InstancedMesh(canisterGeo, materials.solid, Math.max(1, drops.length));
    cans.frustumCulled = false;
    cans.userData.noShadow = true;
    cans.visible = false;
    const jet = jets.make();
    jet.rotation.order = 'YXZ';
    jet.rotation.y = yaw;
    group.add(ground, fire, cans, jet);
    root.add(group);
    const top = points.reduce((h, p) => Math.max(h, p[1]), y);
    runs.set(serial, { group, ground, fire, cans, jet, drops, points, x, z, fx, fz, altitude: top + ALTITUDE,
      t0: now, ignite, burn, spread, lit: 0, emitters: [] });
  }

  function lightUp(run, now) {
    const t = now - run.ignite;
    while (run.lit < run.points.length && t * 1000 >= run.points[run.lit][3]) {
      const k = run.lit++, [px, py, pz, ms] = run.points[k];
      const left = run.burn + ms / 1000 - t;
      if (left <= 0.2) continue;
      if (t < run.spread + 1) ctx.fx?.emit('ember', [px, py + 0.8, pz], { count: 18, scale: 1.8, speed: 2.6 });
      if (k % 2 === 0) {
        const fireHandle = ctx.particles?.addEmitter?.({ kind: 'fire', pos: [px, py + 0.3, pz], rate: 9, until: left, params: { scale: 1.9, jitter: 3 } });
        if (fireHandle) run.emitters.push(fireHandle);
      }
      if (k % 3 === 1) {
        const smoke = ctx.particles?.addEmitter?.({ kind: 'smoke', pos: [px, py + 2.6, pz], rate: 4.5, until: left + 1,
          params: { scale: 2.1, speed: 1.4, jitter: 2.5, color0: [0.14, 0.11, 0.09], color1: [0.07, 0.065, 0.06] } });
        const embers = ctx.particles?.addEmitter?.({ kind: 'ember', pos: [px, py + 1, pz], rate: 9, until: left, params: { scale: 1.2, jitter: 4 } });
        if (smoke) run.emitters.push(smoke);
        if (embers) run.emitters.push(embers);
      }
    }
  }

  return {
    spawn([, serial, x, y, z, yaw256, ms, burnMs, points], now) {
      build(serial, x, y, z, yaw256, now + ms / 1000, burnMs, points, now);
    },
    sync(rows, now, serverNow) {
      if (!Number.isFinite(serverNow)) return;
      for (const [serial, x, y, z, yaw256, igniteAt, burnMs, points] of rows ?? []) {
        if (!runs.has(serial)) build(serial, x, y, z, yaw256, now + (igniteAt - serverNow) / 1000, burnMs, points, now);
      }
    },

    update(now) {
      for (const [serial, run] of runs) {
        const t = now - run.ignite;
        if (t > run.spread + SCORCH_S) { remove(serial); done.add(serial); continue; }
        const u = run.ground.material.uniforms;
        u.time.value = t;
        u.warn.value = clamp01((now - run.t0) / Math.max(0.1, run.ignite - run.t0));
        run.fire.visible = t >= 0 && t < run.spread + run.burn + 0.6;
        run.fire.material.uniforms.time.value = t;
        if (t >= 0) lightUp(run, now);
        const along = SPEED * (t + 0.35);
        run.jet.visible = along > -520 && along < 700;
        run.jet.position.set(run.x + run.fx * along, run.altitude + Math.max(0, along - 40) * 0.14, run.z + run.fz * along);
        run.jet.rotation.x = along > 40 ? Math.min(0.24, (along - 40) / 450) : 0;
        run.jet.rotation.z = Math.sin(now * 1.4) * 0.05 + (along > 130 ? Math.min(0.6, (along - 130) / 240) : 0);
        let falling = false;
        for (let i = 0; i < run.drops.length; i++) {
          const [bx, by, bz, ms] = run.drops[i], s = (t - ms / 1000 + FALL) / FALL;
          if (s <= 0 || s >= 1) dummy.scale.setScalar(0);
          else {
            falling = true;
            const back = THROW * Math.pow(1 - s, 1.5), h = run.altitude - by - 0.5;
            dummy.position.set(bx - run.fx * back, by + h * (1 - s * s), bz - run.fz * back);
            dummy.rotation.set(s * 9 + i, i * 1.7, s * 4);
            dummy.scale.setScalar(1.25);
          }
          dummy.updateMatrix();
          run.cans.setMatrixAt(i, dummy.matrix);
        }
        run.cans.visible = falling;
        run.cans.instanceMatrix.needsUpdate = true;
      }
    },

    warm(group) {
      const c = new THREE.InstancedMesh(canisterGeo, materials.solid, 1);
      group.add(jets.make(), c, flames(1, flameMaterial()), patch(groundMaterial(), 1, 1));
    },
    clear() { for (const serial of [...runs.keys()]) remove(serial); done.clear(); },
    count() { return runs.size; },
    dispose() {
      this.clear();
      jets.dispose(); canisterGeo.dispose(); flameGeo.dispose();
    },
  };
}
