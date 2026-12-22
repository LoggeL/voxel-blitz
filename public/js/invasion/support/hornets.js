/**
 * HORNETS presentation: the crate comes down (`sup_hivew`), flips its lids open (`sup_hive`), and thirty small drones
 * swarm over the field. The server only names where each pack of five is and whom it is after (`active` rows); every
 * drone's own path, buzzing around its pack, is drawn here. Stings and the end of the swarm are `sup_sting`, `sup_hivex`.
 */
import * as THREE from '../../vendor/three.module.js';
import { HORNETS } from '../../../../shared/invasion/extras/calls.js';
import { beamGeometry, beamMaterial, clamp01, drape, mesh, patch, ringMaterial, smooth } from './kit.js';
import { elastic, geo, hash, instanced, merge, tone } from './forge.js';

const FALL = 1.35, HEIGHT = 170, PER = HORNETS.drones / HORNETS.packs, TRAIL = 9, STEP = 0.028;
const YELLOW = 0xe9b91c, BLACK = 0x16181a, OLIVE = 0x56613a, STEEL = 0x3b4146;

/** One drone, 0.5 m across the rotors, nose to -Z: a striped barrel with a sting. */
function droneGeometry() {
  const parts = [
    tone(geo.sphere(0.085, { at: [0, 0, -0.1], scale: [1, 0.9, 1.1], seg: [12, 8] }), BLACK, 0.35, 0.4), tone(geo.sphere(0.034, { at: [-0.035, 0.02, -0.18], seg: [8, 6] }), 0x86f0ff, 0.3, 0, 5), tone(geo.sphere(0.034, { at: [0.035, 0.02, -0.18], seg: [8, 6] }), 0x86f0ff, 0.3, 0, 5),
    tone(geo.cone(0.026, 0.16, { axis: 'z', at: [0, -0.01, 0.33], seg: 8 }), 0xc9ccd0, 0.25, 0.8), tone(geo.sphere(0.03, { at: [0, 0.075, 0.1], seg: [8, 6] }), 0xffc23a, 0.3, 0, 6),
  ];
  for (let i = 0; i < 4; i++) parts.push(tone(geo.cyl(0.1 - i * 0.012, 0.065, { axis: 'z', at: [0, 0, -0.03 + i * 0.066], seg: 14, bevel: 0.015 }), i % 2 ? BLACK : YELLOW, 0.4, 0.15));
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    parts.push(tone(geo.tube([0, 0.02, z * 0.05], [x * 0.19, 0.06, z * 0.15], 0.012, { seg: 5 }), STEEL, 0.4, 0.5), tone(geo.torus(0.095, 0.01, { at: [x * 0.2, 0.065, z * 0.155], seg: 14, tubeSeg: 4 }), BLACK, 0.5, 0.2), tone(geo.cyl(0.085, 0.004, { at: [x * 0.2, 0.068, z * 0.155], seg: 12 }), 0x9aa3a8, 0.5, 0.1));
  }
  return merge(parts);
}

function crateGeometries() {
  const body = [tone(geo.box(1.9, 1.15, 1.9, { at: [0, 0.68, 0], bevel: 0.1, seg: 2 }), OLIVE, 0.65, 0.25), tone(geo.box(2.0, 0.14, 2.0, { at: [0, 0.14, 0], bevel: 0.04 }), STEEL, 0.5, 0.5), tone(geo.box(1.6, 0.05, 1.6, { at: [0, 1.24, 0], bevel: 0.01 }), 0x100d06, 0.9, 0)];
  // Comb: hexagonal tubes, lit from inside, on the top and all four sides.
  for (let i = 0; i < 4; i++) for (const [x, y] of [[-0.42, 0.95], [0, 0.95], [0.42, 0.95], [-0.21, 0.6], [0.21, 0.6], [-0.63, 0.6], [0.63, 0.6]]) {
    for (const g of [tone(geo.cyl(0.215, 0.1, { axis: 'z', at: [x, y, -0.97], seg: 6 }), YELLOW, 0.45, 0.2), tone(geo.cyl(0.15, 0.03, { axis: 'z', at: [x, y, -1.015], seg: 6 }), 0xff9a1a, 0.4, 0, 1.7)]) { g.rotateY(i * Math.PI / 2); body.push(g); }
  }
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) body.push(tone(geo.cyl(0.22, 0.08, { at: [(c - 1) * 0.5 + (r % 2 ? 0.12 : -0.06), 1.26, (r - 1) * 0.46], seg: 6 }), YELLOW, 0.45, 0.2), tone(geo.cyl(0.15, 0.03, { at: [(c - 1) * 0.5 + (r % 2 ? 0.12 : -0.06), 1.31, (r - 1) * 0.46], seg: 6 }), 0xff9a1a, 0.4, 0, 1.7));
  // One lid, hinged along x 0.
  const lid = [tone(geo.box(0.98, 0.14, 1.96, { at: [-0.49, 0.07, 0], bevel: 0.05 }), OLIVE, 0.65, 0.25), tone(geo.box(0.12, 0.18, 1.7, { at: [-0.5, 0.09, 0], bevel: 0.03 }), YELLOW, 0.5, 0.1), tone(geo.cyl(0.05, 1.9, { axis: 'z', at: [0, 0.02, 0], seg: 8 }), STEEL, 0.4, 0.6)];
  return { body: merge(body), lid: merge(lid) };
}

export function createHornets(ctx, root, materials) {
  const hives = new Map(), done = new Set(), beamGeo = beamGeometry(12), dummy = new THREE.Object3D();
  dummy.rotation.order = 'YXZ';
  let shapes = null;
  const shape = () => (shapes ??= { drone: droneGeometry(), ...crateGeometries() });
  const trailMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false });

  function trails() {
    const n = HORNETS.drones, g = new THREE.BufferGeometry(), index = [], colour = new Float32Array(n * (TRAIL + 1) * 2 * 3);
    for (let d = 0; d < n; d++) for (let i = 0; i <= TRAIL; i++) {
      const v = (d * (TRAIL + 1) + i) * 2, k = (1 - i / TRAIL) ** 1.6;
      for (let s = 0; s < 2; s++) colour.set([1.5 * k, 0.86 * k, 0.16 * k], (v + s) * 3);
      if (i < TRAIL) index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(colour.length), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    g.setIndex(index);
    const m = new THREE.Mesh(g, trailMat);
    m.frustumCulled = false; m.renderOrder = 5; m.userData.noShadow = true;
    return m;
  }

  function build(serial, x, y, z, now) {
    const s = shape(), group = new THREE.Group(), crate = new THREE.Group(), lids = [0, 1].map(i => {
      const slot = new THREE.Group(), hinge = new THREE.Group();
      slot.rotation.y = i * Math.PI; hinge.position.set(0.98, 1.3, 0); hinge.add(mesh(s.lid, materials.finish)); slot.add(hinge); crate.add(slot);
      return hinge;
    });
    group.name = 'invasion-hornets';
    crate.add(mesh(s.body, materials.finish));
    const swarm = instanced(s.drone, materials.finish, HORNETS.drones, false), trail = trails(), jet = mesh(beamGeo, beamMaterial(0xffa53a, 1.4), false), ring = patch(ringMaterial(0xffd23a), 14);
    drape(ctx, ring, x, y, z, 3.4);
    swarm.visible = trail.visible = false;
    group.add(crate, swarm, trail, jet);
    group.traverse(o => { o.frustumCulled = false; });
    root.add(group, ring);
    const hive = { serial, group, crate, lids, swarm, trail, jet, ring, x, y, z, t0: now, hit: now + 2, down: false, open: 0, until: 0, packs: null, ended: 0, seen: now, confirmed: false, stamp: 0,
      drones: Array.from({ length: HORNETS.drones }, (_, i) => ({ x, y: y + 1.3, z, vx: 0, vy: 0, vz: 0, seed: hash(i, serial) * 40, trail: new Float32Array((TRAIL + 1) * 3), born: false })) };
    hives.set(serial, hive);
    return hive;
  }
  function remove(serial) {
    const hive = hives.get(serial);
    if (!hive) return;
    hives.delete(serial);
    root.remove(hive.group, hive.ring);
    hive.swarm.dispose(); hive.trail.geometry.dispose(); hive.jet.material.dispose(); hive.ring.material.dispose(); hive.ring.geometry.dispose();
  }
  function land(hive, now, openS, loud) {
    if (hive.down) return;
    hive.down = true;
    hive.hit = now;
    hive.open = now + openS;
    if (!loud) return;
    ctx.fx?.emit?.('dust', [hive.x, hive.y + 0.4, hive.z], { count: 30, scale: 2.2, speed: 3.5 });
    ctx.fx?.sparks?.(hive.x, hive.y + 0.6, hive.z, 14, { speed: 8 });
    ctx.fx?.shakeAt?.(hive.x, hive.y, hive.z, 5);
  }

  const eye = new THREE.Vector3(), side = new THREE.Vector3(), run = new THREE.Vector3();
  function swarm(hive, now, dt) {
    const out = hive.trail.geometry.getAttribute('position'), push = now >= hive.stamp;
    if (push) hive.stamp = now + STEP;
    if (ctx.camera) ctx.camera.getWorldPosition(eye);
    const age = now - hive.open;
    hive.drones.forEach((d, i) => {
      const pack = hive.packs?.[Math.floor(i / PER)], slot = i % PER, alive = !!pack && slot < pack.drones && !hive.ended && age > i * 0.025;
      if (alive) {
        if (!d.born) { d.born = true; d.x = hive.x + (hash(i) - 0.5) * 1.2; d.y = hive.y + 1.5; d.z = hive.z + (hash(i, 2) - 0.5) * 1.2; d.vy = 9 + hash(i, 3) * 6; d.vx = (hash(i, 4) - 0.5) * 12; d.vz = (hash(i, 5) - 0.5) * 12; for (let k = 0; k <= TRAIL; k++) d.trail.set([d.x, d.y, d.z], k * 3); }
        const unit = pack.n ? ctx.units?.get?.(pack.n) : null, size = unit ? unit.def.radius + 0.35 : 0.9, close = unit && Math.hypot(unit.x - pack.x, unit.z - pack.z) < unit.def.radius + 3;
        const cx = close ? unit.x : pack.x, cy = close ? unit.y + unit.def.height * 0.72 : pack.y, cz = close ? unit.z : pack.z, w = now * (3.1 + (i % 7) * 0.33) + d.seed;
        // Now and then one darts in at the hull.
        const dart = close && hash(Math.floor(now * 2.2 + d.seed), i) < 0.35 ? 0.35 : 1;
        const gx = cx + Math.cos(w) * size * dart * 1.25 + Math.sin(w * 2.3) * 0.3, gy = cy + Math.sin(w * 1.7 + d.seed) * (0.45 + size * 0.3), gz = cz + Math.sin(w * 1.13) * size * dart * 1.25 + Math.cos(w * 2.9) * 0.3;
        const k = 1 - Math.exp(-dt * 11);
        d.vx += ((gx - d.x) * 7 - d.vx) * k; d.vy += ((gy - d.y) * 7 - d.vy) * k; d.vz += ((gz - d.z) * 7 - d.vz) * k;
        const v = Math.hypot(d.vx, d.vy, d.vz), cap = v > 34 ? 34 / v : 1;
        d.x += d.vx * cap * dt; d.y += d.vy * cap * dt; d.z += d.vz * cap * dt;
      }
      dummy.position.set(d.x, d.y, d.z);
      dummy.rotation.set(clamp01(Math.hypot(d.vx, d.vz) / 20) * -0.55, Math.atan2(-d.vx, -d.vz), Math.sin(now * 9 + d.seed) * 0.3);
      const dist = eye.distanceTo(dummy.position);
      // A drone is half a metre: far away it is drawn a little larger, or the swarm would vanish.
      dummy.scale.setScalar(alive ? 1.35 + Math.min(2.4, dist * 0.022) : 0);
      dummy.updateMatrix();
      hive.swarm.setMatrixAt(i, dummy.matrix);
      if (push) { d.trail.copyWithin(3, 0, TRAIL * 3); }
      d.trail[0] = d.x; d.trail[1] = d.y; d.trail[2] = d.z;
      const half = alive ? 0.035 + Math.min(0.09, dist * 0.0012) : 0;
      for (let k = 0; k <= TRAIL; k++) {
        const o = k * 3, p = Math.max(0, k - 1) * 3, q = Math.min(TRAIL, k + 1) * 3;
        run.set(d.trail[p] - d.trail[q], d.trail[p + 1] - d.trail[q + 1], d.trail[p + 2] - d.trail[q + 2]);
        side.set(eye.x - d.trail[o], eye.y - d.trail[o + 1], eye.z - d.trail[o + 2]).cross(run);
        const l = side.length() || 1, w = half * (1 - k / TRAIL) / l, v = (i * (TRAIL + 1) + k) * 2;
        out.setXYZ(v, d.trail[o] + side.x * w, d.trail[o + 1] + side.y * w, d.trail[o + 2] + side.z * w);
        out.setXYZ(v + 1, d.trail[o] - side.x * w, d.trail[o + 1] - side.y * w, d.trail[o + 2] - side.z * w);
      }
    });
    hive.swarm.instanceMatrix.needsUpdate = true;
    out.needsUpdate = true;
  }

  return {
    warn([, serial, x, y, z, ms], now) { if (!hives.has(serial)) build(serial, x, y, z, now).hit = now + Math.max(0.2, ms / 1000); },
    land([, serial, x, y, z, ms], now) { const hive = hives.get(serial) ?? build(serial, x, y, z, now); hive.y = y; land(hive, now, ms / 1000, true); },
    sting([, , , x, y, z, lost]) {
      ctx.fx?.sparks?.(x, y, z, lost ? 22 : 7, { color: lost ? 0xffd9a0 : 0xffe14a, speed: lost ? 9 : 5, size: lost ? 1.2 : 0.8, life: lost ? 0.5 : 0.25 });
      if (lost) ctx.fx?.plates?.(x, y, z, { count: 4, size: 0.35, force: 1.2 });
    },
    end([, serial, packs], now) {
      const hive = hives.get(serial);
      if (hive) hive.ended = now;
      done.add(serial);
      for (const [x, y, z, n] of packs ?? []) for (let i = 0; i < n; i++) ctx.fx?.explosion?.(x + (hash(i, x) - 0.5) * 1.6, y + (hash(i, y) - 0.5) * 1.2, z + (hash(i, z) - 0.5) * 1.6, 1.1, 'hornets');
    },
    sync(rows, now, serverNow) {
      for (const [serial, x, y, z, openAt, until, flat] of rows ?? []) {
        if (done.has(serial)) continue;
        let hive = hives.get(serial);
        if (!hive) hive = build(serial, x, y, z, now);
        if (!hive.down) land(hive, now, Number.isFinite(serverNow) ? (openAt - serverNow) / 1000 : 0, false);
        hive.confirmed = true;
        hive.seen = now;
        if (Number.isFinite(serverNow)) hive.until = now + (until - serverNow) / 1000;
        hive.packs ??= [];
        for (let i = 0; i < flat.length; i += 5) Object.assign(hive.packs[i / 5] ??= {}, { x: flat[i], y: flat[i + 1], z: flat[i + 2], drones: flat[i + 3], n: flat[i + 4] });
      }
      for (const [serial, hive] of hives) {
        if (hive.confirmed && !hive.ended && now - hive.seen > 1.5) hive.ended = now;
        if ((hive.ended && now - hive.ended > 2.4) || (!hive.confirmed && now - hive.t0 > 20)) { remove(serial); done.add(serial); }
      }
    },
    update(now, dt) {
      for (const hive of hives.values()) {
        const u = hive.ring.material.uniforms;
        u.time.value = now;
        hive.crate.position.set(hive.x, hive.y, hive.z);
        if (!hive.down) {
          const k = 1 - clamp01((hive.hit - now) / FALL), h = HEIGHT * (1 - k * k);
          hive.crate.visible = hive.jet.visible = k > 0;
          hive.crate.position.y += h;
          hive.crate.rotation.y = (1 - k) * 6;
          hive.jet.position.set(hive.x, hive.y + h + 1.4, hive.z);
          hive.jet.scale.set(1, 24, 1);
          hive.jet.material.uniforms.time.value = now;
          u.progress.value = clamp01((now - hive.t0) / Math.max(0.2, hive.hit - hive.t0));
          u.opacity.value = smooth((now - hive.t0) * 4);
          if (now > hive.hit + 0.6) land(hive, now, 0.7, true);
          continue;
        }
        hive.jet.visible = false;
        hive.ring.visible = false;
        hive.crate.visible = true;
        // It hums and rattles until the lids fly open.
        const wait = hive.open - now, rattle = wait > 0 ? 0.05 : 0;
        hive.crate.rotation.set(Math.sin(now * 61) * rattle, 0, Math.cos(now * 53) * rattle);
        for (const lid of hive.lids) lid.rotation.z = -2.15 * elastic((now - hive.open) * 1.3, 0.2);
        if (hive.ended) hive.crate.position.y -= smooth((now - hive.ended - 1) / 1.2) * 1.7;
        if (now < hive.open) continue;
        hive.swarm.visible = hive.trail.visible = !hive.ended;
        if (!hive.ended) swarm(hive, now, Math.min(0.05, dt));
      }
    },
    warm(group) { const s = shape(); group.add(mesh(s.body, materials.finish), instanced(s.drone, materials.finish, 1, false), trails()); },
    clear() { for (const serial of [...hives.keys()]) remove(serial); done.clear(); },
    count: () => hives.size,
    dispose() { this.clear(); beamGeo.dispose(); trailMat.dispose(); if (shapes) for (const g of Object.values(shapes)) g.dispose(); },
  };
}
