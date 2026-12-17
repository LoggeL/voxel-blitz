/**
 * SENTRY POD presentation: the capsule falling on a column of fire (`sup_pod`),
 * the slam and the unfolding into a twin autocannon (`sup_slam`), the gun
 * tracking its shots (`sup_shot`) and the self-destruct (`sup_gone`).
 */
import * as THREE from '../../vendor/three.module.js';
import { beamGeometry, beamMaterial, box, clamp01, cyl, drape, merge, mesh, paint, patch, ringMaterial, smooth, tube } from './kit.js';

const OLIVE = 0x5b6440, STEEL = 0x2b3034, YELLOW = 0xe0a81e, CYAN = 0x59d6ff;
const FALL = 1.25, FALL_HEIGHT = 210, LIFE = 90, AMBER = 0xffa324;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

function geometries() {
  const base = merge([
    cyl(1.2, 1.42, 0.42, 12, 0, 0.21, 0, STEEL),
    cyl(1.03, 1.2, 0.22, 12, 0, 0.53, 0, YELLOW),
    cyl(0.5, 0.62, 0.5, 10, 0, 0.82, 0, STEEL),
  ]);
  // One quarter of the hull, authored around +Z with its hinge at the origin.
  const R = 1.05, arc = Math.PI * 0.485;
  const shell = paint(new THREE.CylinderGeometry(R, R, 2.5, 7, 1, true, -arc / 2, arc).translate(0, 1.25, -R), OLIVE);
  const cap = paint(new THREE.CylinderGeometry(0.16, R, 1.15, 7, 1, true, -arc / 2, arc).translate(0, 3.075, -R), OLIVE);
  const petal = merge([shell, cap,
    paint(new THREE.CylinderGeometry(R + 0.025, R + 0.025, 0.2, 7, 1, true, -arc / 2, arc).translate(0, 2.05, -R), YELLOW),
    box(0.3, 1.5, 0.12, 0, 0.95, 0.02, STEEL),
    paint(new THREE.SphereGeometry(0.085, 8, 6).translate(0, 2.35, 0.03), 0xff5130),
  ]);
  const column = merge([cyl(0.3, 0.34, 1.7, 10, 0, -0.85, 0, STEEL), cyl(0.46, 0.46, 0.16, 12, 0, -0.08, 0, YELLOW)]);
  const head = merge([
    box(0.92, 0.62, 1.2, 0, 0.12, 0.08, OLIVE),
    box(0.7, 0.2, 0.8, 0, 0.53, 0.2, STEEL),
    tube(0.34, 0.34, 0.34, 14, 0.66, 0.06, 0.2, STEEL), tube(0.34, 0.34, 0.34, 14, -0.66, 0.06, 0.2, STEEL),
    box(0.96, 0.1, 0.34, 0, -0.14, -0.35, YELLOW),
    cyl(0.035, 0.035, 0.7, 5, 0.3, 0.92, 0.5, STEEL),
  ]);
  const guns = merge([
    tube(0.075, 0.095, 1.45, 10, 0.27, 0.08, -1.18, STEEL), tube(0.075, 0.095, 1.45, 10, -0.27, 0.08, -1.18, STEEL),
    tube(0.135, 0.135, 0.3, 10, 0.27, 0.08, -1.82, 0x15181a), tube(0.135, 0.135, 0.3, 10, -0.27, 0.08, -1.82, 0x15181a),
  ]);
  const eye = merge([
    tube(0.13, 0.13, 0.08, 14, 0, 0.3, -0.55, CYAN, 4),
    paint(new THREE.SphereGeometry(0.07, 8, 6).translate(0.3, 1.3, 0.5), CYAN, 4),
  ]);
  return { base, petal, column, head, guns, eye };
}

export function createSentries(ctx, root, materials) {
  const geo = geometries(), beamGeo = beamGeometry(16);
  const items = new Map();
  const hull = materials.solid.clone();
  hull.side = THREE.DoubleSide;

  function build(serial, x, y, z, yaw = 0) {
    const group = new THREE.Group();
    group.name = 'invasion-sentry';
    const pod = new THREE.Group();
    pod.add(mesh(geo.base, materials.solid));
    const petals = [];
    for (let i = 0; i < 4; i++) {
      const slot = new THREE.Group(), hinge = new THREE.Group();
      slot.rotation.y = i * Math.PI / 2 + Math.PI / 4;
      hinge.position.set(0, 0.5, 1.05);
      hinge.add(mesh(geo.petal, hull));
      slot.add(hinge);
      pod.add(slot);
      petals.push(hinge);
    }
    const riser = new THREE.Group(), turn = new THREE.Group(), pitch = new THREE.Group(), guns = mesh(geo.guns, materials.solid);
    pitch.add(mesh(geo.head, materials.solid), guns, mesh(geo.eye, materials.glow, false));
    turn.add(pitch);
    riser.add(mesh(geo.column, materials.solid), turn);
    pod.add(riser);
    const trail = mesh(beamGeo, beamMaterial(0xff8a2a, 1.4), false);
    trail.renderOrder = 4;
    const ring = patch(ringMaterial(AMBER), 18);
    drape(ctx, ring, x, y, z, 4.5);
    ring.position.set(0, 0, 0);
    group.add(pod, trail, ring);
    group.position.set(x, y, z);
    group.traverse(o => { o.frustumCulled = false; });
    root.add(group);
    const item = { serial, group, pod, petals, riser, turn, pitch, guns, trail, ring, x, y, z,
      t0: 0, hit: 0, unfold: 1.6, slammed: false, expires: 0, yaw, aim: yaw, tilt: 0, aimTilt: 0, recoil: 0, barrel: 1,
      confirmed: false, seen: 0, armed: false, materials: [trail.material, ring.material], geometries: [ring.geometry] };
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

  function slam(item, now) {
    if (item.slammed) return;
    item.slammed = true;
    item.hit = now;
    const { x, y, z, fx } = { x: item.x, y: item.y, z: item.z, fx: ctx.fx };
    fx?.emit('dust', [x, y + 0.4, z], { count: 55, scale: 3, speed: 4.5, spread: 1.5 });
    fx?.emit('debris', [x, y + 0.6, z], { count: 30, scale: 1.3, speed: 1.3 });
    fx?.sparks?.(x, y + 0.8, z, 26, { speed: 11, size: 1.2, life: 0.6 });
    fx?.shakeAt?.(x, y, z, 6);
  }

  const muzzle = new THREE.Vector3();

  return {
    pod([, serial, x, y, z, ms], now) {
      if (items.has(serial)) return;
      const item = build(serial, x, y, z);
      item.t0 = item.seen = now;
      item.hit = now + Math.max(0.2, ms / 1000);
    },
    slam([, serial, x, y, z, unfoldMs], now) {
      let item = items.get(serial);
      if (!item) { item = build(serial, x, y, z); item.t0 = item.seen = now; }
      item.y = y;
      item.unfold = Math.max(0.3, unfoldMs / 1000);
      slam(item, now);
    },
    shot([, serial, tx, ty, tz], now) {
      const item = items.get(serial);
      if (!item || !item.slammed) return;
      const dx = tx - item.x, dz = tz - item.z, dy = ty - (item.y + 2.25);
      item.aim = Math.atan2(-dx, -dz);
      item.aimTilt = Math.max(-0.6, Math.min(1.1, Math.atan2(dy, Math.hypot(dx, dz))));
      item.yaw = item.aim; item.tilt = item.aimTilt;
      item.turn.rotation.y = item.yaw; item.pitch.rotation.x = item.tilt;
      item.recoil = 1;
      item.barrel = -item.barrel;
      item.shotAt = now;
      item.group.updateMatrixWorld(true);
      muzzle.set(0.27 * item.barrel, 0.08, -2);
      item.pitch.localToWorld(muzzle);
      const from = [muzzle.x, muzzle.y, muzzle.z], fx = ctx.fx;
      if (!fx) return;
      fx.tracer(from, [tx, ty, tz], 'sentry');
      fx.emit('muzzle', from, { count: 2, scale: 0.9 });
      fx.sparks(tx, ty, tz, 5, { speed: 5, size: 0.8, life: 0.28 });
    },
    gone(serial) {
      const item = items.get(serial);
      if (!item) return false;
      ctx.fx?.explosion?.(item.x, item.y + 1.6, item.z, 3.2, 'sentry');
      ctx.fx?.shards?.(item.x, item.y + 1.6, item.z, 18, 0.12);
      ctx.fx?.emit?.('smokeColumn', [item.x, item.y + 1, item.z], { count: 4, scale: 0.9 });
      remove(serial);
      return true;
    },
    sync(rows, now, serverNow) {
      for (const [serial, x, y, z, armAt, expiresAt, yaw256] of rows ?? []) {
        let item = items.get(serial);
        if (!item) {
          item = build(serial, x, y, z, yaw256 / 256 * Math.PI * 2);
          item.t0 = now;
          item.slammed = true;
          item.hit = now - (Number.isFinite(serverNow) ? Math.max(0, (serverNow - armAt) / 1000 + item.unfold) : item.unfold);
        }
        item.confirmed = true;
        item.seen = now;
        item.y = y;
        if (now - (item.shotAt ?? -9) > 0.6) item.aim = yaw256 / 256 * Math.PI * 2;
        if (Number.isFinite(serverNow)) item.expires = now + (expiresAt - serverNow) / 1000;
      }
      for (const [serial, item] of items) {
        if ((item.confirmed && now - item.seen > 1.5) || (!item.confirmed && now - item.t0 > 20)) remove(serial);
      }
    },

    update(now, dt) {
      for (const item of items.values()) {
        item.group.position.set(item.x, item.y, item.z);
        const r = item.ring.material.uniforms, t = item.trail.material.uniforms;
        r.time.value = now;
        if (!item.slammed) {
          const k = 1 - clamp01((item.hit - now) / FALL), h = FALL_HEIGHT * (1 - k * k);
          item.pod.visible = item.trail.visible = k > 0;
          item.pod.position.y = h;
          item.pod.rotation.y = (1 - k) * 4;
          item.riser.position.y = 1.9;
          item.riser.visible = false;
          item.trail.position.y = h + 2.6;
          item.trail.scale.set(1.5, 26 + 40 * k, 1.5);
          t.time.value = now; t.opacity.value = 0.9;
          r.progress.value = clamp01((now - item.t0) / Math.max(0.2, item.hit - item.t0));
          r.opacity.value = smooth((now - item.t0) * 4);
          if (k > 0) {
            ctx.fx?.emit('fire', [item.x, item.y + h + 2, item.z], { count: 3, scale: 2.6 });
            ctx.fx?.emit('smoke', [item.x, item.y + h + 5, item.z], { count: 2, scale: 1.5 });
          }
          // A lost `sup_slam` must not leave the capsule hanging.
          if (now > item.hit + 0.6) slam(item, now);
          continue;
        }
        const age = now - item.hit, u = item.unfold;
        item.pod.visible = true;
        item.pod.position.y = 0;
        item.pod.rotation.y = 0;
        item.trail.visible = age < 0.5;
        t.opacity.value = 0.9 * (1 - smooth(age / 0.5));
        const open = smooth((age - u * 0.15) / (u * 0.5)), rise = smooth((age - u * 0.5) / (u * 0.5));
        const bounce = open < 1 ? 0 : Math.exp(-(age - u * 0.65) * 7) * Math.sin((age - u * 0.65) * 18) * 0.12;
        for (const hinge of item.petals) hinge.rotation.x = open * 1.82 + bounce;
        item.riser.visible = true;
        item.riser.position.y = 1.0 + rise * 1.2;
        const k = 1 - Math.exp(-dt * 9);
        item.yaw += wrap(item.aim - item.yaw) * k;
        item.tilt += (item.aimTilt - item.tilt) * k;
        item.turn.rotation.y = item.yaw + (1 - rise) * 2.5;
        item.pitch.rotation.x = item.tilt;
        item.recoil = Math.max(0, item.recoil - dt * 9);
        item.guns.position.z = item.recoil * 0.16;
        const left = item.expires ? clamp01((item.expires - now) / LIFE) : clamp01(1 - (age - u) / LIFE);
        r.progress.value = left * 0.45;
        r.opacity.value = 0.55 * (left < 0.1 ? 0.6 + 0.4 * Math.sin(now * 10) : 1);
        if (!item.armed && age > 0.25) { item.armed = true; drape(ctx, item.ring, item.x, item.y, item.z, 2.7); item.ring.position.set(0, 0, 0); }
      }
    },

    warm(group) {
      group.add(mesh(geo.base, materials.solid), mesh(geo.petal, hull), mesh(geo.eye, materials.glow, false));
    },
    clear() { for (const serial of [...items.keys()]) remove(serial); },
    count() { return items.size; },
    dispose() {
      this.clear();
      for (const g of Object.values(geo)) g.dispose();
      beamGeo.dispose();
      hull.dispose();
    },
  };
}
