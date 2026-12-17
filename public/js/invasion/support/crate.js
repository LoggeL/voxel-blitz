/**
 * RESUPPLY presentation: a crate drifting down under a parachute (`sup_drop`),
 * the landed crate with its beacon and reach ring (`sup_land` or a snapshot
 * row), a sparkle per soldier it serves (`sup_take`).
 */
import * as THREE from '../../vendor/three.module.js';
import { beamGeometry, beamMaterial, box, clamp01, cyl, drape, merge, mesh, patch, ringMaterial, smooth } from './kit.js';

const DROP_HEIGHT = 74, REACH = 3.6, GREEN = 0x5dff9b;

function crateGeometry() {
  const olive = 0x58613b, dark = 0x2c3124, strap = 0x1f231b, white = 0xe9e7dc, yellow = 0xe0a81e;
  const parts = [
    box(1.6, 1.05, 1.15, 0, 0.72, 0, olive),
    box(1.68, 0.1, 1.23, 0, 1.28, 0, dark), box(1.68, 0.1, 1.23, 0, 0.22, 0, dark),
    box(0.16, 1.14, 1.24, -0.52, 0.74, 0, strap), box(0.16, 1.14, 1.24, 0.52, 0.74, 0, strap),
    box(0.5, 0.05, 0.16, 0, 1.355, 0, white), box(0.16, 0.05, 0.5, 0, 1.355, 0, white),
    box(0.52, 0.17, 0.03, 0, 0.74, 0.59, white), box(0.17, 0.52, 0.03, 0, 0.74, 0.59, white),
    box(0.52, 0.17, 0.03, 0, 0.74, -0.59, white), box(0.17, 0.52, 0.03, 0, 0.74, -0.59, white),
    box(0.03, 0.13, 0.95, 0.815, 0.98, 0, yellow), box(0.03, 0.13, 0.95, -0.815, 0.98, 0, yellow),
    box(0.2, 0.18, 1.35, -0.6, 0.09, 0, dark), box(0.2, 0.18, 1.35, 0.6, 0.09, 0, dark),
    cyl(0.07, 0.09, 0.24, 8, 0.7, 1.43, -0.45, strap),
  ];
  return merge(parts);
}

function canopyGeometry() {
  const gores = 16, radius = 4.3;
  const g = new THREE.SphereGeometry(radius, gores * 2, 9, 0, Math.PI * 2, 0, Math.PI * 0.4).toNonIndexed();
  const p = g.attributes.position, data = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i += 3) {
    const cx = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, cz = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    const gore = Math.floor((Math.atan2(cz, cx) / (Math.PI * 2) + 1) * gores) % gores;
    c.set(gore % 2 ? 0xd8d2bd : 0x7b8550);
    for (let k = 0; k < 3; k++) data.set([c.r, c.g, c.b], (i + k) * 3);
  }
  for (let i = 0; i < p.count; i++) {
    // Cloth bellies out between the lines.
    const a = Math.atan2(p.getZ(i), p.getX(i)), rim = 1 - p.getY(i) / radius;
    const puff = 1 + 0.07 * rim * Math.abs(Math.sin(a * gores / 2));
    p.setXYZ(i, p.getX(i) * puff, (p.getY(i) - radius * Math.cos(Math.PI * 0.4)) * 0.78, p.getZ(i) * puff);
  }
  g.setAttribute('color', new THREE.BufferAttribute(data, 3));
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g.translate(0, 6.6, 0);
}

function lineGeometry() {
  const parts = [], a = new THREE.Vector3(), b = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion();
  for (let i = 0; i < 8; i++) {
    const t = i / 8 * Math.PI * 2;
    a.set(Math.sign(Math.cos(t)) * 0.7, 1.3, Math.sign(Math.sin(t)) * 0.5);
    b.set(Math.cos(t) * 4.1, 6.6, Math.sin(t) * 4.1);
    const g = cyl(0.028, 0.028, a.distanceTo(b), 4, 0, a.distanceTo(b) / 2, 0, 0x2b2b28);
    q.setFromUnitVectors(up, b.clone().sub(a).normalize());
    g.applyQuaternion(q);
    parts.push(g.translate(a.x, a.y, a.z));
  }
  return merge(parts);
}

export function createCrates(ctx, root, materials) {
  const crateGeo = crateGeometry(), canopyGeo = canopyGeometry(), lineGeo = lineGeometry(), beamGeo = beamGeometry(16);
  const items = new Map();

  function build(serial, x, y, z) {
    const group = new THREE.Group();
    group.name = 'invasion-resupply';
    const body = new THREE.Group(), crate = mesh(crateGeo, materials.solid), chute = new THREE.Group();
    const cloth = materials.cloth.clone(), ropes = materials.cloth.clone();
    chute.add(mesh(canopyGeo, cloth, false), mesh(lineGeo, ropes, false));
    body.add(crate, chute);
    const beacon = mesh(beamGeo, beamMaterial(GREEN, 1.5), false);
    beacon.renderOrder = 4;
    const ring = patch(ringMaterial(GREEN), 16);
    drape(ctx, ring, x, y, z, REACH);
    ring.position.set(0, 0, 0);
    group.add(body, beacon, ring);
    group.position.set(x, y, z);
    group.traverse(o => { o.frustumCulled = false; });
    root.add(group);
    const item = { serial, group, body, chute, beacon, ring, x, y, z, t0: 0, landAt: 0, landed: false, landedAt: 0, goneAt: 0,
      confirmed: false, seen: 0, groundAt: 0, materials: [cloth, ropes, beacon.material, ring.material], geometries: [ring.geometry] };
    items.set(serial, item);
    return item;
  }

  function remove(serial) {
    const item = items.get(serial);
    if (!item) return;
    items.delete(serial);
    root.remove(item.group);
    for (const m of item.materials) m.dispose();
    for (const g of item.geometries) g.dispose();
  }

  function land(item, now, y) {
    if (Number.isFinite(y)) item.y = y;
    if (item.landed) return;
    item.landed = true;
    item.landedAt = now;
    ctx.fx?.emit('dust', [item.x, item.y + 0.3, item.z], { count: 26, scale: 2.2, speed: 2.6, spread: 1.45 });
    ctx.fx?.shakeAt?.(item.x, item.y, item.z, 1.6);
  }

  return {
    drop([, serial, x, y, z, ms], now) {
      if (items.has(serial)) return;
      const item = build(serial, x, y, z);
      item.t0 = now; item.seen = now;
      item.landAt = now + Math.max(0.5, ms / 1000);
    },
    land([, serial, x, y, z], now) {
      let item = items.get(serial);
      if (!item) { item = build(serial, x, y, z); item.t0 = item.landAt = now; item.seen = now; }
      land(item, now, y);
    },
    take([, , x, y, z]) {
      ctx.fx?.sparks?.(x, y + 1.1, z, 18, { color: GREEN, speed: 3.2, size: 1.1, life: 0.7 });
    },
    gone(serial, now) {
      const item = items.get(serial);
      if (!item) return false;
      item.goneAt ||= now;
      return true;
    },
    sync(rows, now, serverNow) {
      for (const [serial, x, y, z, landAt] of rows ?? []) {
        let item = items.get(serial);
        if (!item) {
          item = build(serial, x, y, z);
          const left = Number.isFinite(serverNow) ? (landAt - serverNow) / 1000 : 0;
          item.t0 = now; item.landAt = now + Math.max(0, left);
        }
        item.confirmed = true;
        item.seen = now;
        if (item.landed) item.y = y;
      }
      for (const item of items.values()) {
        if (item.confirmed && now - item.seen > 1.5) item.goneAt ||= now;
        else if (!item.confirmed && now - item.t0 > 20) item.goneAt ||= now;
      }
    },

    update(now) {
      for (const [serial, item] of items) {
        if (item.goneAt && now - item.goneAt > 0.9) { remove(serial); continue; }
        const span = Math.max(0.5, item.landAt - item.t0), k = clamp01((now - item.t0) / span);
        if (!item.landed && k >= 1) land(item, now);
        const air = item.landed ? 0 : DROP_HEIGHT * (1 - k);
        const sway = item.landed ? 0 : Math.min(1, air / 12);
        item.group.position.set(item.x, item.y, item.z);
        item.body.position.set(Math.sin(now * 1.1 + serial) * 1.6 * sway, air, Math.cos(now * 0.83 + serial) * 1.3 * sway);
        item.body.rotation.set(Math.sin(now * 1.35) * 0.11 * sway, serial + (1 - k) * 1.8, Math.cos(now * 1.05) * 0.12 * sway);
        const down = item.landed ? now - item.landedAt : 0, fold = smooth(down / 1.3);
        item.chute.visible = down < 2.6;
        if (item.chute.visible) {
          item.chute.scale.set(1 + fold * 0.35, 1 - fold * 0.82, 1 + fold * 0.35);
          item.chute.rotation.z = fold * 0.9;
          item.chute.position.x = fold * 1.6;
          for (const child of item.chute.children) child.material.opacity = 1 - smooth((down - 1.5) / 1.1);
        }
        const out = item.goneAt ? smooth((now - item.goneAt) / 0.9) : 0;
        item.body.scale.setScalar(1 - out);
        const b = item.beacon.material.uniforms;
        b.time.value = now * 0.25;
        b.opacity.value = (item.landed ? 0.55 + 0.15 * Math.sin(now * 3) : 0.3) * (1 - out);
        item.beacon.scale.set(0.55, item.landed ? 18 : DROP_HEIGHT, 0.55);
        item.beacon.position.y = item.landed ? 1.3 : 0;
        const r = item.ring.material.uniforms;
        r.time.value = now * 0.6; r.progress.value = item.landed ? 0.15 : k; r.opacity.value = 0.75 * (1 - out);
        if (item.landed && !item.groundAt) { item.groundAt = now; drape(ctx, item.ring, item.x, item.y, item.z, REACH); item.ring.position.set(0, 0, 0); }
      }
    },

    warm(group) {
      group.add(mesh(crateGeo, materials.solid), mesh(canopyGeo, materials.cloth, false));
    },
    clear() { for (const serial of [...items.keys()]) remove(serial); },
    count() { return items.size; },
    dispose() {
      this.clear();
      crateGeo.dispose(); canopyGeo.dispose(); lineGeo.dispose(); beamGeo.dispose();
    },
  };
}
