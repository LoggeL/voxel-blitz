/**
 * EMP STRIKE presentation: `sup_empw` paints the ring and drops a charged orb
 * onto it, `sup_emp` is the pulse: a dome of light and, for as long as each
 * caught unit is frozen, lightning running over its hull. A frozen unit's
 * animation is held through `hold` on its UnitView record.
 */
import * as THREE from '../../vendor/three.module.js';
import { beamGeometry, beamMaterial, clamp01, drape, mesh, patch, ringMaterial, smooth } from './kit.js';

const BLUE = 0x6fc8ff, SPARK = 0xaee2ff, DROP_HEIGHT = 150, ORB_END = 6, DOME_S = 1.5;
/** Lightning quads alive at once, over all units. */
const CAPACITY = 6000, SEGMENTS = 6;

const DOME_VERTEX = `
varying vec3 vN;
varying vec3 vView;
varying vec3 vP;
void main() {
  vP = position;
  vN = normalize( normalMatrix * normal );
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  vView = - mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const DOME_FRAGMENT = `
uniform vec3 color;
uniform float opacity;
uniform float time;
varying vec3 vN;
varying vec3 vView;
varying vec3 vP;
void main() {
  float rim = pow( 1.0 - abs( dot( normalize( vN ), normalize( vView ) ) ), 2.2 );
  float turn = atan( vP.z, vP.x );
  float veins = pow( abs( sin( turn * 9.0 + sin( vP.y * 13.0 + time * 7.0 ) * 1.6 ) ), 18.0 )
              + pow( abs( sin( vP.y * 16.0 - time * 9.0 + sin( turn * 5.0 ) * 1.3 ) ), 26.0 );
  float base = 1.0 - smoothstep( 0.0, 0.18, vP.y );
  gl_FragColor = vec4( color, ( rim * 0.85 + veins * 0.5 + base * 0.45 + 0.04 ) * opacity );
}`;

function hash(a, b, c) {
  const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

function lightning() {
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(CAPACITY * 12), 3);
  position.setUsage(THREE.DynamicDrawUsage);
  const index = new Uint32Array(CAPACITY * 6);
  for (let i = 0; i < CAPACITY; i++) index.set([0, 1, 2, 2, 1, 3].map(k => k + i * 4), i * 6);
  geometry.setAttribute('position', position);
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.setDrawRange(0, 0);
  const material = new THREE.MeshBasicMaterial({ color: SPARK, transparent: true, opacity: 0.95, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false });
  const m = new THREE.Mesh(geometry, material);
  m.name = 'invasion-emp-sparks';
  m.frustumCulled = false;
  m.renderOrder = 5;
  m.userData.noShadow = true;
  return m;
}

export function createEmps(ctx, root) {
  const orbGeo = new THREE.IcosahedronGeometry(1, 2), beamGeo = beamGeometry(16);
  const domeGeo = new THREE.SphereGeometry(1, 56, 18, 0, Math.PI * 2, 0, Math.PI / 2);
  const additive = hex => new THREE.MeshBasicMaterial({ color: hex, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
  const domeMaterial = () => new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(BLUE) }, opacity: { value: 1 }, time: { value: 0 } },
    vertexShader: DOME_VERTEX, fragmentShader: DOME_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const warnings = new Map(), domes = new Map();
  const frozen = new Map();   // unit number -> { until (client s), sparkAt }
  let bolts = null;

  function drop(map, serial) {
    const item = map.get(serial);
    if (!item) return;
    map.delete(serial);
    root.remove(item.group);
    for (const m of item.materials) m.dispose();
    for (const g of item.geometries) g.dispose();
  }

  function catchUnits(numbers, until) {
    for (const n of numbers ?? []) {
      const entry = frozen.get(n);
      if (entry) entry.until = Math.max(entry.until, until);
      else frozen.set(n, { until, sparkAt: 0, seen: false });
    }
  }

  const eye = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), side = new THREE.Vector3();

  function drawUnits(now) {
    if (!bolts) {
      if (!frozen.size) return;
      bolts = lightning();
      root.add(bolts);
    }
    const out = bolts.geometry.attributes.position.array, camera = ctx.camera;
    let quads = 0;
    if (camera) camera.getWorldPosition(eye);
    const serverNow = ctx.serverTime?.() ?? null;
    for (const [n, entry] of frozen) {
      const unit = ctx.units?.get?.(n);
      if (now >= entry.until || (!unit && entry.seen)) {
        if (unit) unit.hold = null;
        frozen.delete(n);
        continue;
      }
      if (!unit || !unit.present) continue;
      entry.seen = true;
      if (serverNow !== null && !unit.hold) unit.hold = { at: serverNow, until: Infinity, speed: unit.speed };
      if (!unit.visible) continue;
      const h = unit.def.height, r = Math.max(0.3, unit.def.radius) * 1.06;
      const arcs = Math.min(16, 4 + Math.round(h * 1.4)), width = 0.022 + h * 0.007, jitter = 0.1 + Math.min(r, h) * 0.16;
      // The last second sputters out.
      const power = Math.min(1, (entry.until - now) / 1.1);
      for (let k = 0; k < arcs && quads + SEGMENTS <= CAPACITY; k++) {
        const beat = Math.floor(now * 13 + k * 0.37);
        if (hash(n, k, beat) > 0.25 + 0.6 * power) continue;
        const a0 = hash(n, k, 1) * 6.283 + now * (hash(n, k, 2) * 5 - 2.5) + hash(beat, k, n) * 1.4;
        const sweep = (hash(beat, n, k + 3) - 0.5) * 3.4;
        const h0 = hash(k, beat, n) * h, h1 = clamp01(h0 / h + (hash(n, beat, k + 7) - 0.5) * 0.9) * h;
        for (let s = 0; s <= SEGMENTS; s++) {
          const t = s / SEGMENTS, ang = a0 + sweep * t;
          const j = s === 0 || s === SEGMENTS ? 0 : jitter;
          const rr = r + (hash(s, k, beat + n) - 0.3) * j * 2;
          b.set(unit.x + Math.cos(ang) * rr, unit.y + h0 + (h1 - h0) * t + (hash(k, s + 5, beat) - 0.5) * j * 2, unit.z + Math.sin(ang) * rr);
          if (s > 0) {
            side.set(b.x - a.x, b.y - a.y, b.z - a.z).cross(_to(a)).normalize().multiplyScalar(width);
            const o = quads * 12;
            out[o] = a.x - side.x; out[o + 1] = a.y - side.y; out[o + 2] = a.z - side.z;
            out[o + 3] = a.x + side.x; out[o + 4] = a.y + side.y; out[o + 5] = a.z + side.z;
            out[o + 6] = b.x - side.x; out[o + 7] = b.y - side.y; out[o + 8] = b.z - side.z;
            out[o + 9] = b.x + side.x; out[o + 10] = b.y + side.y; out[o + 11] = b.z + side.z;
            quads++;
          }
          a.copy(b);
        }
      }
      if (now >= entry.sparkAt) {
        entry.sparkAt = now + 0.12 + Math.random() * 0.4;
        const ang = Math.random() * 6.283;
        ctx.fx?.sparks?.(unit.x + Math.cos(ang) * r, unit.y + Math.random() * h, unit.z + Math.sin(ang) * r, 3 + Math.round(h),
          { color: SPARK, speed: 3.5, size: 0.7, life: 0.32 });
      }
    }
    bolts.geometry.setDrawRange(0, quads * 6);
    bolts.visible = quads > 0;
    if (quads) {
      const attr = bolts.geometry.attributes.position;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, quads * 12);
      attr.needsUpdate = true;
    }
  }

  const toEye = new THREE.Vector3();
  function _to(p) { return toEye.set(eye.x - p.x, eye.y - p.y, eye.z - p.z); }

  return {
    warn([, serial, x, y, z, ms, radius], now) {
      if (warnings.has(serial) || domes.has(serial)) return;
      const group = new THREE.Group();
      group.name = 'invasion-emp-warning';
      const ring = patch(ringMaterial(BLUE, 1), 44);
      drape(ctx, ring, x, y, z, radius, radius, 0, 2.2);
      const orb = mesh(orbGeo, additive(SPARK), false), halo = mesh(orbGeo, additive(BLUE), false);
      halo.material.opacity = 0.3;
      halo.scale.setScalar(2.3);
      orb.add(halo);
      orb.scale.setScalar(0.85);
      orb.frustumCulled = halo.frustumCulled = false;
      const trail = mesh(beamGeo, beamMaterial(BLUE, 1.5), false);
      trail.frustumCulled = false;
      trail.renderOrder = 4;
      group.add(ring, orb, trail);
      root.add(group);
      warnings.set(serial, { group, ring, orb, trail, x, y, z, t0: now, life: Math.max(0.3, ms / 1000),
        materials: [ring.material, orb.material, halo.material, trail.material], geometries: [ring.geometry] });
    },

    strike([, serial, x, y, z, radius, ms, numbers], now) {
      drop(warnings, serial);
      if (domes.has(serial)) return;
      catchUnits(numbers, now + ms / 1000);
      const group = new THREE.Group();
      group.name = 'invasion-emp-pulse';
      const dome = mesh(domeGeo, domeMaterial(), false);
      dome.frustumCulled = false;
      dome.renderOrder = 5;
      dome.position.set(x, y - 0.3, z);
      const ring = patch(ringMaterial(BLUE), 40);
      drape(ctx, ring, x, y, z, radius, radius, 0, 2.2);
      group.add(dome, ring);
      root.add(group);
      domes.set(serial, { group, dome, ring, t0: now, radius, materials: [dome.material, ring.material], geometries: [ring.geometry] });
      const fx = ctx.fx;
      if (fx) {
        fx.shakeAt?.(x, y, z, radius);
        fx.sparks?.(x, y + 2, z, 60, { color: SPARK, speed: 17, size: 1.3, life: 0.8 });
        fx.emit('dust', [x, y + 0.5, z], { count: 40, scale: 2.8, speed: 7, spread: 1.5 });
      }
    },

    sync(rows, now, serverNow) {
      if (!Number.isFinite(serverNow)) return;
      for (const [, until, numbers] of rows ?? []) {
        if (until > serverNow) catchUnits(numbers, now + (until - serverNow) / 1000);
      }
    },

    update(now) {
      for (const [serial, w] of warnings) {
        const k = (now - w.t0) / w.life;
        if (k > 1.7) { drop(warnings, serial); continue; }
        const p = clamp01(k), u = w.ring.material.uniforms;
        u.time.value = now; u.progress.value = p; u.opacity.value = smooth((now - w.t0) * 5);
        const oy = w.y + ORB_END + DROP_HEIGHT * (1 - p * p);
        w.orb.position.set(w.x, oy, w.z);
        w.orb.scale.setScalar(0.85 + 0.2 * Math.sin(now * (9 + 20 * p)));
        w.trail.position.set(w.x, oy, w.z);
        w.trail.scale.set(0.7, 16 + 34 * p, 0.7);
        w.trail.material.uniforms.time.value = now;
        w.trail.material.uniforms.opacity.value = 0.8;
      }
      for (const [serial, d] of domes) {
        const t = (now - d.t0) / DOME_S;
        if (t > 1) { drop(domes, serial); continue; }
        const grow = 1 - Math.pow(1 - clamp01(t / 0.32), 3), fade = 1 - smooth((t - 0.3) / 0.7);
        const r = Math.max(0.2, d.radius * grow);
        d.dome.scale.set(r, r * 0.62, r);
        d.dome.material.uniforms.time.value = now;
        d.dome.material.uniforms.opacity.value = 0.9 * fade;
        const u = d.ring.material.uniforms;
        u.time.value = now; u.progress.value = 1 - t; u.opacity.value = fade;
      }
      drawUnits(now);
    },

    warm(group) {
      group.add(mesh(domeGeo, domeMaterial(), false), mesh(orbGeo, additive(BLUE), false), patch(ringMaterial(BLUE, 1), 1), lightning());
    },
    clear() {
      for (const serial of [...warnings.keys()]) drop(warnings, serial);
      for (const serial of [...domes.keys()]) drop(domes, serial);
      for (const n of frozen.keys()) { const unit = ctx.units?.get?.(n); if (unit) unit.hold = null; }
      frozen.clear();
      if (bolts) { root.remove(bolts); bolts.geometry.dispose(); bolts.material.dispose(); bolts = null; }
    },
    count() { return warnings.size + domes.size + frozen.size; },
    dispose() {
      this.clear();
      orbGeo.dispose(); beamGeo.dispose(); domeGeo.dispose();
    },
  };
}
