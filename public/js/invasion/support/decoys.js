/**
 * DECOY REGIMENT presentation: a pallet comes down (`sup_decoyw`), ten inflatable soldiers and a tank pop upright
 * around it (`sup_decoys`, or the `active` row), wobble when they are hit (`sup_poke`) and fly off squealing when they
 * are punctured (`sup_pop`). The tank swells before its charge goes off (`sup_fuse`, `sup_decoytank`); what is left at
 * the end sags to the ground (`sup_sag`). Where each one stands follows from the shared layout.
 */
import * as THREE from '../../vendor/three.module.js';
import { DECOY_LAYOUT, DECOY_TANK, decoySpot } from '../../../../shared/invasion/extras/calls.js';
import { beamGeometry, beamMaterial, clamp01, drape, mesh, patch, ringMaterial, smooth } from './kit.js';
import { elastic, geo, hash, instanced, merge, tone } from './forge.js';

const FALL = 1.5, HEIGHT = 150, FLIGHT = 2.6, LITTER = 7, SAG = 3;
const RUBBER = 0x47602f, LIGHT = 0x6d8746, HELMET = 0x32461f, PACK = 0x5d5a35, SKIN = 0xd99a72, DARK = 0x262b1c, WHITE = 0xe8e2cc, RED = 0xb4352a;
const rubber = (g, hex = RUBBER) => tone(g, hex, 0.24, 0.02);

/** An inflatable soldier, 1.95 m, facing -Z, standing on his own water ring. He looks straight ahead. */
function soldierGeometry() {
  const parts = [
    rubber(geo.torus(0.3, 0.1, { at: [0, 0.1, 0], seg: 22, tubeSeg: 10 }), DARK),
    // Hips, belt, a chest that has been told to stick out, shoulders.
    rubber(geo.sphere(0.23, { at: [0, 0.93, 0], scale: [1.08, 0.72, 0.85], seg: [18, 12] })),
    rubber(geo.torus(0.225, 0.045, { at: [0, 1.0, 0], scale: [1.05, 1, 0.88], seg: 22, tubeSeg: 8 }), DARK),
    rubber(geo.sphere(0.27, { at: [0, 1.25, -0.03], scale: [1.08, 1.05, 0.86], seg: [20, 14] })),
    rubber(geo.capsule(0.12, 0.42, { axis: 'x', at: [0, 1.42, 0], seg: 14 })),
    // Pack, bedroll, and the valve, for later.
    rubber(geo.box(0.36, 0.42, 0.2, { at: [0, 1.24, 0.29], bevel: 0.09, seg: 3 }), PACK), rubber(geo.capsule(0.085, 0.34, { axis: 'x', at: [0, 1.5, 0.29], seg: 12 }), LIGHT),
    rubber(geo.cyl(0.035, 0.1, { axis: 'z', at: [0.1, 1.17, 0.42], seg: 10 }), WHITE), rubber(geo.torus(0.04, 0.018, { axis: 'z', at: [0.1, 1.17, 0.47], seg: 12 }), RED),
    // Neck, head and ears under a wide helmet.
    tone(geo.cyl(0.075, 0.14, { at: [0, 1.56, 0], seg: 12 }), SKIN, 0.22, 0.02), tone(geo.sphere(0.165, { at: [0, 1.7, 0], scale: [0.95, 1.08, 1], seg: [18, 14] }), SKIN, 0.22, 0.02),
    rubber(geo.dome(0.2, { at: [0, 1.755, 0.01], scale: [1, 0.92, 1.1] }), HELMET), rubber(geo.torus(0.215, 0.028, { at: [0, 1.76, 0], scale: [1, 1, 1.12], seg: 24, tubeSeg: 8 }), HELMET),
    // A printed face: two dots and a line.
    tone(geo.sphere(0.024, { at: [-0.06, 1.71, -0.155], seg: [8, 6] }), 0x14120f, 0.4, 0), tone(geo.sphere(0.024, { at: [0.06, 1.71, -0.155], seg: [8, 6] }), 0x14120f, 0.4, 0),
    tone(geo.box(0.1, 0.016, 0.02, { at: [0, 1.62, -0.152], bevel: 0.006 }), 0x14120f, 0.4, 0),
    // The rifle is part of the balloon. So is the medal.
    rubber(geo.limb([-0.34, 1.02, -0.32], [0.4, 1.42, -0.3], 0.05, { seg: 12 }), DARK), rubber(geo.capsule(0.045, 0.14, { at: [-0.14, 1.03, -0.33], seg: 10 }), DARK),
    tone(geo.sphere(0.04, { at: [-0.13, 1.36, -0.25], seg: [10, 8] }), 0xd9a21d, 0.25, 0.1),
  ];
  for (const s of [-1, 1]) {
    parts.push(rubber(geo.limb([s * 0.13, 0.2, 0], [s * 0.12, 0.88, 0], 0.11, { seg: 14 })), rubber(geo.sphere(0.125, { at: [s * 0.14, 0.17, -0.05], scale: [1, 0.75, 1.45], seg: [14, 10] }), DARK),
      rubber(geo.limb([s * 0.32, 1.41, 0], [s * 0.42, 1.12, -0.08], 0.088, { seg: 12 })), rubber(geo.limb([s * 0.42, 1.12, -0.08], [s * 0.22, s < 0 ? 1.09 : 1.31, -0.31], 0.072, { seg: 12 })),
      tone(geo.sphere(0.08, { at: [s * 0.22, s < 0 ? 1.09 : 1.31, -0.31], seg: [12, 9] }), SKIN, 0.22, 0.02), tone(geo.sphere(0.035, { at: [s * 0.16, 1.68, 0], seg: [8, 6] }), SKIN, 0.22, 0.02),
      rubber(geo.torus(0.112, 0.016, { at: [s * 0.126, 0.55, 0], seg: 18, tubeSeg: 6 }), LIGHT));
  }
  return merge(parts);
}

/** An inflatable tank, 4.6 m. The barrel could use some air. */
function tankGeometry() {
  const parts = [
    rubber(geo.box(2.1, 0.86, 4.3, { at: [0, 0.9, 0], bevel: 0.36, seg: 4 })), rubber(geo.box(2.35, 0.26, 3.5, { at: [0, 1.28, 0.1], bevel: 0.12, seg: 4 }), LIGHT),
    rubber(geo.box(1.55, 0.62, 1.9, { at: [0, 1.72, 0.25], bevel: 0.29, seg: 4 })), rubber(geo.torus(0.78, 0.07, { at: [0, 1.45, 0.25], scale: [1, 1, 1.16], seg: 28, tubeSeg: 8 }), DARK),
    rubber(geo.cyl(0.27, 0.22, { at: [0.32, 2.08, 0.4], seg: 18, bevel: 0.09 }), LIGHT), rubber(geo.limb([-0.55, 1.95, 0.95], [-0.72, 3.15, 1.25], 0.03, { seg: 8 }), DARK), rubber(geo.sphere(0.07, { at: [-0.73, 3.2, 1.26], seg: [10, 8] }), RED),
    rubber(geo.limb([0, 1.72, -0.6], [0, 1.78, -1.8], 0.17, { seg: 14 })), rubber(geo.limb([0, 1.78, -1.8], [0.05, 1.66, -2.65], 0.155, { seg: 14 })), rubber(geo.limb([0.05, 1.66, -2.65], [0.1, 1.3, -3.2], 0.14, { seg: 14 })),
    rubber(geo.torus(0.14, 0.05, { at: [0.11, 1.24, -3.27], rot: [0.9, 0, 0], seg: 16, tubeSeg: 8 }), DARK),
    rubber(geo.cyl(0.06, 0.16, { axis: 'z', at: [0.6, 1.1, 2.12], seg: 10 }), WHITE), rubber(geo.torus(0.07, 0.03, { axis: 'z', at: [0.6, 1.1, 2.2], seg: 14 }), RED),
    // A plaster over an old hole.
    tone(geo.box(0.42, 0.13, 0.03, { at: [-0.45, 1.05, -2.1], rot: [0, 0, 0.7], bevel: 0.01 }), WHITE, 0.8, 0), tone(geo.box(0.42, 0.13, 0.03, { at: [-0.45, 1.05, -2.11], rot: [0, 0, -0.7], bevel: 0.01 }), WHITE, 0.8, 0),
  ];
  for (const s of [-1, 1]) {
    parts.push(rubber(geo.box(0.72, 0.98, 4.5, { at: [s * 1.24, 0.5, 0], bevel: 0.34, seg: 4 }), DARK));
    for (let i = 0; i < 9; i++) parts.push(rubber(geo.capsule(0.07, 0.52, { axis: 'x', at: [s * 1.24, 0.98, -1.85 + i * 0.46], seg: 8 }), 0x343a26));
    for (let i = 0; i < 4; i++) parts.push(rubber(geo.sphere(0.27, { at: [s * 1.56, 0.45, -1.35 + i * 0.9], scale: [0.42, 1, 1], seg: [16, 10] }), LIGHT));
    parts.push(rubber(geo.tube([s * 1.3, 0.7, -1.9], [s * 2.0, 0.02, -2.5], 0.025, { seg: 5 }), WHITE), rubber(geo.tube([s * 1.3, 0.7, 1.9], [s * 2.0, 0.02, 2.5], 0.025, { seg: 5 }), WHITE));
  }
  return merge(parts);
}

/** The pallet: planks, and the regiment folded up under straps. */
function palletGeometry() {
  const parts = [];
  for (let i = 0; i < 7; i++) parts.push(tone(geo.box(0.24, 0.07, 2.1, { at: [-0.96 + i * 0.32, 0.3, 0], bevel: 0.02 }), 0x8a6a42, 0.9, 0));
  for (const z of [-0.85, 0, 0.85]) parts.push(tone(geo.box(2.2, 0.16, 0.2, { at: [0, 0.18, z], bevel: 0.03 }), 0x6f5434, 0.9, 0));
  for (let i = 0; i < 5; i++) parts.push(rubber(geo.box(1.9 - i * 0.1, 0.27, 1.8 - i * 0.08, { at: [hash(i) * 0.1, 0.48 + i * 0.23, hash(i, 2) * 0.1], bevel: 0.12, seg: 3 }), [RUBBER, LIGHT, SKIN, RUBBER, DARK][i]));
  for (const x of [-0.5, 0.5]) parts.push(tone(geo.box(0.09, 1.35, 1.94, { at: [x, 0.92, 0.02], bevel: 0.03 }), 0xd9a21d, 0.7, 0));
  return merge(parts);
}

export function createDecoys(ctx, root, materials) {
  const sets = new Map(), done = new Set(), beamGeo = beamGeometry(12), dummy = new THREE.Object3D();
  dummy.rotation.order = 'YXZ';
  let shapes = null;
  const shape = () => (shapes ??= { soldier: soldierGeometry(), tank: tankGeometry(), pallet: palletGeometry() });

  function build(serial, x, y, z, yaw, now) {
    const s = shape(), group = new THREE.Group(), pallet = mesh(s.pallet, materials.finish), tank = mesh(s.tank, materials.finish), men = instanced(s.soldier, materials.finish, DECOY_TANK);
    group.name = 'invasion-decoys';
    const ring = patch(ringMaterial(0xa9d46a), 16), trail = mesh(beamGeo, beamMaterial(0xff9a3a, 1.4), false);
    drape(ctx, ring, x, y, z, 7.5);
    tank.rotation.order = 'YXZ';
    tank.visible = men.visible = false;
    group.add(pallet, tank, men, trail);
    group.traverse(o => { o.frustumCulled = false; });
    root.add(group, ring);
    const set = { serial, group, pallet, tank, men, ring, trail, x, y, z, yaw, t0: now, hit: now + 2, popped: 0, gone: 0, fuse: 0, sag: 0, seen: now, confirmed: false, items: null };
    sets.set(serial, set);
    return set;
  }

  /** The layout stands: one record per inflatable. */
  function muster(set, yaw, now) {
    set.yaw = yaw;
    set.popped = now;
    set.items = DECOY_LAYOUT.map((_, i) => {
      const [x, z] = decoySpot(set.x, set.z, yaw, i);
      return { i, x, y: ctx.groundAt ? ctx.groundAt(x, set.y + 2.5, z) : set.y, z, yaw: yaw + (i === DECOY_TANK ? 0.55 : (hash(set.serial, i) - 0.5) * 0.6), wait: i === DECOY_TANK ? 0.25 : 0.05 + hash(set.serial, i, 3) * 0.55,
        rx: 0, rz: 0, vx: 0, vz: 0, air: 1, flight: null, seed: hash(i, set.serial) * 9 };
    });
    for (const it of set.items) { it.vx = (hash(it.i, 7) - 0.5) * 6; it.vz = (hash(it.i, 8) - 0.5) * 6; }
  }

  function remove(serial) {
    const set = sets.get(serial);
    if (!set) return;
    sets.delete(serial);
    root.remove(set.group, set.ring);
    set.men.dispose();
    set.trail.material.dispose(); set.ring.material.dispose(); set.ring.geometry.dispose();
  }

  function takeOff(item, dir256, now) {
    if (item.flight) return;
    const a = dir256 / 128 * Math.PI;
    item.flight = { t0: now, dx: -Math.sin(a), dz: -Math.cos(a), vy: 7 + hash(item.seed) * 4, down: 0, floor: item.y, puff: 0 };
  }

  /** A punctured inflatable: loops and swerves, thinner by the second, then a rag on the ground. */
  function fly(item, now, dt, big) {
    const f = item.flight, t = now - f.t0;
    if (f.down) { item.air = Math.max(0.05, item.air - dt * 2); item.rx += (Math.PI / 2 - item.rx) * Math.min(1, dt * 9); item.rz += (0 - item.rz) * Math.min(1, dt * 9); return now - f.down < LITTER; }
    const k = clamp01(t / FLIGHT), speed = (big ? 8 : 15) * (1 - k * 0.75), swerve = Math.sin(t * (7 + item.seed) + item.seed) * 2.1;
    const c = Math.cos(swerve), s = Math.sin(swerve);
    item.x += (f.dx * c - f.dz * s) * speed * dt; item.z += (f.dx * s + f.dz * c) * speed * dt;
    f.vy += (Math.sin(t * 11 + item.seed * 3) * 34 - 9 - k * 14) * dt;
    item.y += f.vy * dt;
    item.air = 1 - k * 0.68;
    item.rx += 13 * dt * (1.2 - k); item.rz += 9 * dt * Math.cos(t * 5); item.yaw += 7 * dt;
    if (now > f.puff) {
      f.puff = now + 0.045;
      ctx.fx?.emit?.('exhaust', [item.x, item.y + 0.7, item.z], { count: 2, scale: big ? 1.4 : 0.6, color0: [0.85, 0.86, 0.82], color1: [0.95, 0.95, 0.93] });
      f.floor = ctx.groundAt ? ctx.groundAt(item.x, item.y + 1, item.z) : f.floor;
    }
    if (item.y < f.floor + 0.12) {
      item.y = f.floor + 0.12;
      if (t > FLIGHT * 0.7) { f.down = now; ctx.fx?.emit?.('dust', [item.x, item.y, item.z], { count: 3, scale: 0.6 }); }
      else f.vy = Math.abs(f.vy) * 0.5 + 5;
    }
    if (t > FLIGHT * 1.6) { f.vy -= 30 * dt; }
    return t < 9;
  }

  return {
    warn([, serial, x, y, z, ms], now) { if (!sets.has(serial)) build(serial, x, y, z, 0, now).hit = now + Math.max(0.2, ms / 1000); },
    stand([, serial, x, y, z, yaw256], now) {
      const set = sets.get(serial) ?? build(serial, x, y, z, 0, now);
      set.y = y;
      set.hit = Math.min(set.hit, now);
      if (!set.items) muster(set, yaw256 / 128 * Math.PI, now);
      ctx.fx?.emit?.('dust', [x, y + 0.3, z], { count: 26, scale: 2, speed: 3 });
      ctx.fx?.shakeAt?.(x, y, z, 4);
    },
    poke([, serial, i], now) {
      const item = sets.get(serial)?.items?.[i];
      if (!item || item.flight) return;
      const a = hash(now * 10, i) * Math.PI * 2, k = i === DECOY_TANK ? 1.6 : 5;
      item.vx += Math.cos(a) * k; item.vz += Math.sin(a) * k;
      ctx.fx?.emit?.('exhaust', [item.x, item.y + 1.2, item.z], { count: 3, scale: 0.4, color0: [0.9, 0.9, 0.86] });
    },
    pop([, serial, i, dir256], now) {
      const set = sets.get(serial), item = set?.items?.[i];
      if (!item) return;
      set.gone |= 1 << i;
      takeOff(item, dir256, now);
    },
    fuse([, serial, ms], now) { const set = sets.get(serial); if (set) { set.fuse = now; set.fuseS = ms / 1000; } },
    tankGone([, serial, x, y, z]) {
      const set = sets.get(serial);
      if (set) { set.gone |= 1 << DECOY_TANK; set.tank.visible = false; if (set.items) set.items[DECOY_TANK].blown = true; }
      ctx.fx?.emit?.('fire', [x, y + 1.4, z], { count: 40, scale: 4 });
      ctx.fx?.emit?.('debris', [x, y + 1.4, z], { count: 60, scale: 2.2, speed: 1.8, color0: [0.16, 0.2, 0.07], color1: [0.2, 0.24, 0.09] });
      ctx.fx?.emit?.('smokeColumn', [x, y + 1, z], { count: 5, scale: 0.8 });
    },
    sag([, serial], now) { const set = sets.get(serial); if (set) set.sag = now; },
    sync(rows, now, serverNow) {
      for (const [serial, x, y, z, yaw256, until, gone] of rows ?? []) {
        if (done.has(serial)) continue;
        let set = sets.get(serial);
        if (!set) { set = build(serial, x, y, z, 0, now); set.hit = now - 9; }
        if (!set.items) { muster(set, yaw256 / 128 * Math.PI, now - 9); set.items.forEach(it => { if (gone >> it.i & 1) it.blown = true; }); }
        set.confirmed = true;
        set.seen = now;
        set.gone |= gone;
      }
      for (const [serial, set] of sets) {
        if (set.confirmed && !set.sag && now - set.seen > 1.5) set.sag = now;
        if ((set.sag && now - set.sag > SAG + LITTER) || (!set.confirmed && now - set.t0 > 20)) { remove(serial); done.add(serial); }
      }
    },
    update(now, dt) {
      for (const set of sets.values()) {
        const u = set.ring.material.uniforms;
        u.time.value = now;
        if (!set.items) {
          const k = 1 - clamp01((set.hit - now) / FALL), h = HEIGHT * (1 - k * k);
          set.pallet.visible = set.trail.visible = k > 0;
          set.pallet.position.set(set.x, set.y + h, set.z);
          set.pallet.rotation.set(0, (1 - k) * 5, Math.sin(now * 9) * 0.06);
          set.trail.position.set(set.x, set.y + h + 1.6, set.z);
          set.trail.scale.set(1.1, 26, 1.1);
          set.trail.material.uniforms.time.value = now;
          u.progress.value = clamp01((now - set.t0) / Math.max(0.2, set.hit - set.t0));
          u.opacity.value = smooth((now - set.t0) * 4);
          continue;
        }
        const age = now - set.popped;
        set.trail.visible = false;
        u.opacity.value = Math.max(0, 0.8 - age * 2);
        set.ring.visible = age < 0.4;
        set.pallet.position.set(set.x, set.y, set.z);
        set.pallet.visible = age < 0.7;
        set.pallet.scale.set(1, Math.max(0.05, 1 - smooth(age / 0.6)), 1);
        set.men.visible = true;
        for (const it of set.items) {
          const big = it.i === DECOY_TANK;
          let up = elastic(age - it.wait), wide = 0.45 + 0.55 * clamp01(up);
          if (it.flight) { if (!fly(it, now, dt, big)) it.blown = true; }
          else {
            // Springs: rubber on a ring of water leans, swings back and never quite stops.
            it.vx += (-it.rx * 62 - it.vx * 2.6) * dt; it.vz += (-it.rz * 62 - it.vz * 2.6) * dt;
            it.rx += it.vx * dt; it.rz += it.vz * dt;
            if (set.sag) { const s = clamp01((now - set.sag - it.wait) / SAG); it.air = 1 - 0.93 * smooth(s); it.rx += dt * (big ? 0 : 1.1) * (1 - s) * (it.seed > 4.5 ? 1 : -1); }
          }
          const breathe = 1 + Math.sin(now * 2.3 + it.seed) * 0.012 + (big && set.fuse ? 0.28 * smooth((now - set.fuse) / set.fuseS) + 0.03 * Math.sin(now * 50) : 0);
          const on = !it.blown && up > 0.02;
          dummy.position.set(it.x, it.y, it.z);
          dummy.rotation.set(it.rx + Math.sin(now * 1.3 + it.seed) * 0.025, it.yaw, it.rz + Math.cos(now * 1.1 + it.seed) * 0.03);
          if (!on) dummy.scale.setScalar(0);
          else if (it.flight) dummy.scale.set(0.55 + 0.45 * it.air, it.flight.down ? 1 : 0.5 + 0.5 * it.air, Math.max(0.05, it.air));
          else dummy.scale.set(wide * breathe * (1 + (1 - it.air) * 0.25), Math.max(0.03, up * it.air) * breathe, wide * breathe * (1 + (1 - it.air) * 0.25));
          if (big) { set.tank.visible = on; set.tank.position.copy(dummy.position); set.tank.rotation.copy(dummy.rotation); set.tank.scale.copy(dummy.scale); } else { dummy.updateMatrix(); set.men.setMatrixAt(it.i, dummy.matrix); }
        }
        set.men.instanceMatrix.needsUpdate = true;
      }
    },
    /** Where inflatable `i` is now (sounds). */
    spot(serial, i) { const it = sets.get(serial)?.items?.[i]; return it ? [it.x, it.y + 1, it.z] : null; },
    warm(group) { const s = shape(); group.add(mesh(s.tank, materials.finish), instanced(s.soldier, materials.finish, 1)); },
    clear() { for (const serial of [...sets.keys()]) remove(serial); done.clear(); },
    count: () => sets.size,
    dispose() { this.clear(); beamGeo.dispose(); if (shapes) for (const g of Object.values(shapes)) g.dispose(); },
  };
}
