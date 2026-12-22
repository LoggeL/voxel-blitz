/**
 * BELL DROP presentation: a growing shadow and the bell coming down on it (`sup_bellw`), the impact (`sup_bell`), the
 * cracked bell leaning in its own crater for as long as the server keeps it (`active` rows), one more glowing crack per
 * ring, and the burst (`sup_bellx`). Waves and weak-point marks are toll.js.
 */
import * as THREE from '../../vendor/three.module.js';
import { BELL } from '../../../../shared/invasion/extras/calls.js';
import { beamGeometry, beamMaterial, clamp01, drape, mesh, paint, patch, ringMaterial, smooth } from './kit.js';
import { geo, hash, merge, tone } from './forge.js';

const FALL = 1.15, HEIGHT = 300, SUNK = 0.35, AMBER = 0xffb04a;
/** The bell's outer line, [radius, height]; the hidden cover (BELL_CELLS) stays inside it. */
const LINE = [[3.02, 0], [3.1, 0.12], [3.04, 0.3], [2.85, 0.6], [2.6, 1.2], [2.42, 2], [2.32, 2.8], [2.22, 3.6], [2.06, 4.3], [1.7, 4.9], [1.15, 5.3], [0.55, 5.5], [0, 5.55]];
function radiusAt(y) {
  for (let i = 1; i < LINE.length; i++) if (LINE[i][1] >= y) {
    const [r0, y0] = LINE[i - 1], [r1, y1] = LINE[i];
    return r0 + (r1 - r0) * (y - y0) / Math.max(1e-6, y1 - y0);
  }
  return 0;
}

function bellGeometry() {
  const inner = [[0, 4.9], [1.3, 4.6], [1.85, 3.8], [2.05, 2.4], [2.35, 1.2], [2.75, 0.3]];
  const parts = [geo.lathe([...inner, ...LINE], { seg: 40, mat: 'ceramic', tint: 1 })];
  const band = (y, r, mat, k = 0) => parts.push(geo.torus(radiusAt(y) + k, r, { mat, at: [0, y, 0], seg: 44, tubeSeg: 6 }));
  band(0.22, 0.14, 'brass'); band(0.72, 0.07, 'brass'); band(1.32, 0.05, 'steel'); band(4.12, 0.08, 'brass'); band(4.42, 0.05, 'steel');
  // Six blind windows, a cross between each pair, and lamps that are still on.
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2, put = (g, r, y, turn = 0, tip = 0.05) => {
      g.rotateX(tip); g.rotateY(turn); g.translate(Math.sin(turn) * r, y, Math.cos(turn) * r);
      parts.push(g);
    };
    put(geo.arch(1.35, 2.2, 0.16, { mat: 'brass', frame: 0.13, point: 0.7, bevel: 0.03 }), 2.37, 1.62, a);
    put(geo.arch(1.05, 1.9, 0.08, { mat: 'shade', point: 0.7, bevel: 0.02 }), 2.37, 1.74, a);
    put(geo.slit(0.16, 1.05, { d: 0.12, mat: 'amber' }), 2.41, 2.55, a);
    put(geo.cross(0.72, { d: 0.1, mat: 'steel' }), 2.42, 2.65, a + Math.PI / 6);
  }
  // The crown it hung from, torn off its mount.
  parts.push(geo.cyl(0.75, 0.35, { r2: 0.55, mat: 'steel', at: [0, 5.6, 0], bevel: 0.08, seg: 20 }));
  for (let i = 0; i < 4; i++) parts.push(geo.torus(0.42, 0.13, { axis: 'z', mat: 'steel', at: [Math.sin(i * Math.PI / 4) * 0.12, 5.95, 0], rot: [0, i * Math.PI / 4, 0], arc: Math.PI, seg: 14, tubeSeg: 7 }));
  parts.push(geo.tube([0, 6.3, 0], [0.55, 7.1, 0.2], 0.11, { mat: 'steel' }), geo.torus(0.26, 0.08, { axis: 'x', mat: 'brass', at: [0.62, 7.25, 0.22], seg: 14 }));
  // The clapper, seen when it falls and under the raised lip.
  parts.push(geo.tube([0, 4.7, 0], [0.35, 0.8, 0.1], 0.13, { mat: 'steel' }), geo.sphere(0.52, { mat: 'brass', at: [0.37, 0.45, 0.1], scale: [1, 1.15, 1] }));
  return merge(parts);
}

/** Glowing cracks from the lip up, one after the other in the buffer: drawRange shows the first n. */
function crackGeometry(count) {
  const position = [], per = [];
  for (let c = 0; c < count; c++) {
    let a = c * 2.4 + 0.35, y = 0.05;
    const top = 2.8 + hash(c, 1) * 2, steps = 15, at = [];
    for (let i = 0; i <= steps; i++) {
      at.push([a, y, 0.085 * (1 - i / steps) + 0.012]);
      a += (hash(c, i, 2) - 0.5) * 0.34; y += top / steps;
    }
    const v = (k, side) => { const [aa, yy, w] = at[k], r = radiusAt(yy) + 0.045; return [Math.sin(aa + side * w / r) * r, yy, Math.cos(aa + side * w / r) * r]; };
    for (let i = 0; i < steps; i++) position.push(...v(i, -1), ...v(i, 1), ...v(i + 1, -1), ...v(i + 1, -1), ...v(i, 1), ...v(i + 1, 1));
    per.push(steps * 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.computeVertexNormals();
  return { geometry: paint(g, 0xff8a1e, 3), per: per[0] };
}

/** Thrown-up earth around the bell. */
function moundGeometry() {
  const parts = [];
  for (let i = 0; i < 30; i++) {
    const a = i / 30 * Math.PI * 2 + hash(i, 1) * 0.2, r = 3.35 + hash(i, 2) * 1.05, s = 0.5 + hash(i, 3) * 0.65;
    const g = geo.sphere(s, { seg: [8, 6], at: [Math.sin(a) * r, -0.12, Math.cos(a) * r], scale: [1.35, 0.55 + hash(i, 4) * 0.35, 1], rot: [0, a + hash(i, 5), 0] });
    parts.push(tone(g, i % 4 === 0 ? 0x6d6455 : i % 3 ? 0x54432f : 0x463826, 0.96, 0));
  }
  return merge(parts);
}

const SHADOW_FRAGMENT = 'uniform float power; varying vec2 vP; void main() { float d = length( vP ); gl_FragColor = vec4( 0.0, 0.0, 0.0, ( 1.0 - smoothstep( 0.35, 1.0, d ) ) * power ); }';
const shadowMaterial = () => new THREE.ShaderMaterial({ uniforms: { power: { value: 0 } },
  vertexShader: 'attribute vec2 local; varying vec2 vP; void main() { vP = local; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
  fragmentShader: SHADOW_FRAGMENT, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

export function createBells(ctx, root, materials) {
  const items = new Map(), done = new Set(), beamGeo = beamGeometry(20);
  let shapes = null;
  const shape = () => (shapes ??= { bell: bellGeometry(), crack: crackGeometry(BELL.ring.max + 1), mound: moundGeometry() });

  function build(serial, x, y, z, yaw, now) {
    const s = shape(), group = new THREE.Group(), lean = new THREE.Group(), body = new THREE.Group();
    group.name = 'invasion-bell';
    const cracks = mesh(s.crack.geometry.clone(), materials.glow, false), mound = mesh(s.mound, materials.finish);
    const trail = mesh(beamGeo, beamMaterial(0xff7a24, 1.3), false);
    trail.renderOrder = 4;
    body.add(mesh(s.bell, materials.finish), cracks);
    lean.add(body);
    lean.rotation.order = 'YXZ';
    const ring = patch(ringMaterial(AMBER, 1), 20), far = patch(ringMaterial(AMBER), 32), shadow = patch(shadowMaterial(), 14);
    drape(ctx, ring, x, y, z, BELL.radius);
    drape(ctx, far, x, y, z, BELL.toll.radius, BELL.toll.radius, 0, 4);
    drape(ctx, shadow, x, y, z, 9);
    mound.visible = false;
    group.add(lean, mound, trail);
    group.position.set(x, y, z);
    root.add(group, ring, far, shadow);
    const item = { serial, group, lean, body, cracks, mound, trail, ring, far, shadow, x, y, z, yaw, t0: now, hit: now + 4, down: false, rings: 0, rungAt: -9, seen: now, confirmed: false,
      materials: [trail.material, ring.material, far.material, shadow.material], geometries: [cracks.geometry, ring.geometry, far.geometry, shadow.geometry] };
    group.traverse(o => { o.frustumCulled = false; });
    items.set(serial, item);
    return item;
  }

  function remove(serial) {
    const item = items.get(serial);
    if (!item) return;
    items.delete(serial);
    root.remove(item.group, item.ring, item.far, item.shadow);
    for (const m of item.materials) m.dispose();
    for (const g of item.geometries) g.dispose();
  }

  function land(item, now, loud) {
    if (item.down) return;
    item.down = true;
    item.hit = now;
    item.mound.visible = true;
    item.ring.visible = item.far.visible = item.shadow.visible = false;
    if (!loud) return;
    const { x, y, z } = item, fx = ctx.fx;
    fx?.emit?.('dust', [x, y + 0.6, z], { count: 90, scale: 4.2, speed: 6, spread: 1.5 });
    fx?.emit?.('debris', [x, y + 1, z], { count: 70, scale: 1.9, speed: 1.7 });
    fx?.emit?.('smokeColumn', [x, y + 1, z], { count: 5, scale: 0.9 });
    fx?.sparks?.(x, y + 1, z, 40, { speed: 15, size: 1.5, life: 0.8 });
    fx?.shakeAt?.(x, y, z, 18);
  }

  return {
    warn([, serial, x, y, z, ms], now) {
      if (items.has(serial)) return;
      build(serial, x, y, z, 0, now).hit = now + Math.max(0.2, ms / 1000);
    },
    strike([, serial, x, y, z, yaw256], now) {
      const item = items.get(serial) ?? build(serial, x, y, z, 0, now);
      item.y = y;
      item.yaw = yaw256 / 128 * Math.PI;
      item.t0 = now;
      land(item, now, true);
    },
    /** Every toll shakes the bell it came from. */
    rung([, serial, , , , , , impact], now) {
      const item = items.get(serial);
      if (!item) return;
      item.rungAt = now;
      if (!impact) { item.rings++; ctx.fx?.sparks?.(item.x, item.y + 3, item.z, 22, { speed: 9, size: 1.2, life: 0.5 }); }
    },
    burst([, serial, x, y, z]) {
      remove(serial);
      done.add(serial);
      for (let i = 0; i < 5; i++) ctx.fx?.plates?.(x + (hash(i, 1) - 0.5) * 3, y + 1 + i * 0.8, z + (hash(i, 2) - 0.5) * 3, { count: 9, size: 0.95, force: 1.8, up: 1.2 });
      ctx.fx?.emit?.('dust', [x, y + 1, z], { count: 50, scale: 3, speed: 4 });
    },
    sync(rows, now) {
      for (const [serial, x, y, z, yaw256, rings] of rows ?? []) {
        if (done.has(serial)) continue;
        let item = items.get(serial);
        if (!item) { item = build(serial, x, y, z, yaw256 / 128 * Math.PI, now); land(item, now - 5, false); }
        item.confirmed = true;
        item.seen = now;
        item.rings = rings;
        item.yaw = yaw256 / 128 * Math.PI;
        item.y = y;
      }
      for (const [serial, item] of items) if ((item.confirmed && now - item.seen > 1.5) || (!item.confirmed && now - item.t0 > 20)) remove(serial);
    },
    update(now) {
      for (const item of items.values()) {
        item.group.position.y = item.y;
        if (!item.down) {
          const wait = item.hit - now, k = 1 - clamp01(wait / FALL), h = HEIGHT * (1 - k * k), p = clamp01((now - item.t0) / Math.max(0.2, item.hit - item.t0));
          item.body.visible = item.trail.visible = k > 0;
          item.body.position.y = h;
          item.body.rotation.set(Math.sin(now * 3) * 0.05, now * 0.7, 0);
          item.trail.position.y = h + 4;
          item.trail.scale.set(3.4, 60 + 60 * k, 3.4);
          item.trail.material.uniforms.time.value = now;
          item.ring.material.uniforms.time.value = item.far.material.uniforms.time.value = now;
          item.ring.material.uniforms.progress.value = p;
          item.ring.material.uniforms.opacity.value = smooth((now - item.t0) * 4);
          item.far.material.uniforms.opacity.value = 0.38 * smooth((now - item.t0) * 3);
          item.shadow.material.uniforms.power.value = 0.25 + 0.55 * p * p;
          item.shadow.scale.setScalar(1.25 - 0.45 * p);
          if (k > 0) ctx.fx?.emit?.('fire', [item.x, item.y + h + 1, item.z], { count: 4, scale: 4 });
          // A lost `sup_bell` must not leave it hanging in the sky.
          if (now > item.hit + 0.6) land(item, now, true);
          continue;
        }
        const age = now - item.hit, rung = now - item.rungAt, settle = smooth(age / 0.45);
        item.trail.visible = age < 0.4;
        item.trail.position.y = 2;
        item.trail.material.uniforms.opacity.value = 1 - clamp01(age / 0.4);
        const hum = rung < 3 ? Math.exp(-rung * 1.9) * 0.045 * Math.sin(rung * 38) : 0;
        item.body.position.y = -SUNK;
        item.body.rotation.set(0, 0, 0);
        item.lean.rotation.set(BELL.shape.lean * settle + hum, item.yaw, hum * 0.7);
        item.cracks.geometry.setDrawRange(0, shape().crack.per * Math.min(BELL.ring.max + 1, item.rings + 1));
        if (item.rings >= BELL.ring.max - 2 && hash(Math.floor(now * 20), item.serial) < 0.12) {
          const a = now * 7;
          ctx.fx?.emit?.('ember', [item.x + Math.sin(a) * 2.4, item.y + 1.5, item.z + Math.cos(a) * 2.4], { count: 3, scale: 1.2 });
        }
      }
    },
    warm(group) { const s = shape(); group.add(mesh(s.bell, materials.finish), mesh(s.crack.geometry, materials.glow, false), patch(shadowMaterial(), 1)); },
    clear() { for (const serial of [...items.keys()]) remove(serial); done.clear(); },
    count: () => items.size,
    dispose() {
      this.clear();
      beamGeo.dispose();
      if (shapes) { shapes.bell.dispose(); shapes.crack.geometry.dispose(); shapes.mound.dispose(); }
    },
  };
}
