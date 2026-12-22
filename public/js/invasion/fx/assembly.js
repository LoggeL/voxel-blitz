/**
 * How a gun tower goes up, and how a field module goes on. The tower's cladding is welded on from the
 * ground up by two builder drones (a height cut in the defence material, defences.js), then the drones
 * fly the gun head in on cables, it drops onto its ring, the barrel runs out and the gun boots.
 *
 * Between waves the server puts the tower up at once and this is only the show (SHOW seconds, the
 * tower already works). In an assault the show follows the real construction: `until` is the server
 * time at which the tower is finished (structure row, buildUntil).
 *
 *   const assembly = createAssembly(ctx, group, bolts);
 *   assembly.begin(view, { until, buildMs })   view: a record of defences.js with a head, or the tesla coil
 *   assembly.fit(view, meshes)                 the module's meshes come down and lock on
 *   assembly.busy(view)                        the tower is still going up: its own animation waits
 *   assembly.finish(view), .drop(view)         done now / the tower is gone
 *   assembly.update(dt, time), .dispose()
 */
import * as THREE from '../../vendor/three.module.js';
import { patchCharacterMaterial } from '../../engine/character-light.js';
import { merge } from '../units/kit.js';
import { P, box, capsule, cyl, torus, tube } from './defence-kit.js';

/** Seconds of the show between waves, and how far the barrel runs out. `half`: half width of the base. */
const SHOW = {
  mgturret: { seconds: 2.6, out: 0.7, half: 1.15, top: 2.3, crown: 3.9 },
  atturret: { seconds: 3.3, out: 1.7, half: 1.7, top: 2.35, crown: 3.9 },
  tesla: { seconds: 3.1, out: 0, half: 1.2, top: 6.6, crown: 6.6 },
  flame: { seconds: 2.9, out: 0.9, half: 1.25, top: 3.35, crown: 4.7 },
  mortar: { seconds: 2.9, out: 1.5, half: 1.7, top: 2.3, crown: 2.6 },
  railgun: { seconds: 4.1, out: 2.3, half: 1.9, top: 2.4, crown: 4.2 },
  // The contraptions (extras/contraptions/): cladding alone, like the coil; the view plays its own last beat.
  thresher: { seconds: 2.9, out: 0, half: 1.9, top: 4.9, crown: 3.6 },
  wreckarm: { seconds: 4.2, out: 0, half: 1.5, top: 16.8, crown: 14.6 },
  trebuchet: { seconds: 3.4, out: 0, half: 1.8, top: 8.4, crown: 6.2 },
};
/** Shares of the whole: cladding, head flown in and dropped, barrel out. The coil is cladding alone. */
const CLAD = [0.05, 0.58], HEAD = [0.5, 0.84], BARREL = [0.86, 0.97];
const CLAD_COIL = [0.05, 0.92];
const RIGS = 6, FIT_SECONDS = 1.15, HIGH = 1e6;
const VIEW_RANGE = 130;

const clamp01 = x => Math.max(0, Math.min(1, x));
const span = (k, [a, b]) => clamp01((k - a) / (b - a));
const smooth = x => x * x * (3 - 2 * x);

function droneGeometry() {
  const parts = [
    capsule(P.oliveDark, 0.17, 0.34, { axis: 'z', at: [0, 0, 0], seg: 12 }),
    box(P.yellow, 0.36, 0.05, 0.16, { at: [0, 0.14, 0.06], bevel: 0.015 }),
    cyl(P.lens, 0.075, 0.06, { axis: 'z', at: [0, -0.02, -0.36] }),
    tube(P.gun, [0, -0.14, -0.1], [0, -0.42, -0.2], 0.035),
  ];
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    parts.push(tube(P.gun, [0, 0.04, 0], [x * 0.46, 0.1, z * 0.46], 0.03), cyl(P.gun, 0.06, 0.12, { at: [x * 0.46, 0.13, z * 0.46], seg: 10 }),
      torus(P.steel, 0.27, 0.018, { at: [x * 0.46, 0.17, z * 0.46], seg: 20 }));
  }
  return merge(parts);
}

export function createAssembly(ctx, group, bolts) {
  const root = new THREE.Group();
  root.name = 'invasion-assembly';
  group.add(root);
  const droneMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 });
  patchCharacterMaterial(droneMaterial);
  let droneMesh = null;
  const rotorGeometry = new THREE.CircleGeometry(0.25, 16).rotateX(-Math.PI / 2);
  const rotorMaterial = new THREE.MeshBasicMaterial({ color: 0xbfd0dc, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
  const lineGeometry = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  const cableMaterial = new THREE.MeshBasicMaterial({ color: 0x1c1f22 });
  const glow = { transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
  const torchMaterial = new THREE.MeshBasicMaterial({ color: 0xffb15a, opacity: 0.55, ...glow });
  const sparkMaterial = new THREE.MeshBasicMaterial({ color: 0xfff0c8, opacity: 0.8, ...glow });
  const ballGeometry = new THREE.SphereGeometry(1, 10, 6);
  const rigs = [];
  const jobs = new Map();   // view -> job
  const fits = new Map();   // view -> { meshes, t, rig }
  const from = new THREE.Vector3(), to = new THREE.Vector3();

  function part(geometry, material, parent = root) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.noShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function makeRig() {
    droneMesh ??= droneGeometry();
    const drones = [0, 1].map(() => {
      const body = new THREE.Group();
      part(droneMesh, droneMaterial, body);
      for (const x of [-1, 1]) for (const z of [-1, 1]) part(rotorGeometry, rotorMaterial, body).position.set(x * 0.46, 0.2, z * 0.46);
      root.add(body);
      return { body, torch: part(lineGeometry, torchMaterial), spot: part(ballGeometry, sparkMaterial), cable: part(lineGeometry, cableMaterial), weldAt: 0 };
    });
    const rig = { drones, view: null, leaving: 0 };
    rigs.push(rig);
    show(rig, false);
    return rig;
  }

  function show(rig, on) {
    for (const d of rig.drones) { d.body.visible = on; d.torch.visible = d.spot.visible = d.cable.visible = false; }
  }

  function near(p) {
    const c = ctx.camera?.position;
    return !c || (c.x - p.x) ** 2 + (c.y - p.y) ** 2 + (c.z - p.z) ** 2 < VIEW_RANGE ** 2;
  }

  /** Two drones for `view`, out of the sky behind it, or null when all of them are at work. */
  function hire(view) {
    const p = view.root.position;
    if (!near(p)) return null;
    // Drones on their way out are free to turn round.
    const rig = rigs.find(r => !r.view && !r.leaving) ?? (rigs.length < RIGS ? makeRig() : rigs.find(r => !r.view));
    if (!rig) return null;
    const fresh = !rig.leaving;
    rig.view = view;
    rig.leaving = 0;
    show(rig, true);
    if (fresh) rig.drones.forEach((d, i) => d.body.position.set(p.x - 9, p.y + 15 + i * 2, p.z + (i ? 7 : -7)));
    return rig;
  }

  function dismiss(rig) {
    if (!rig) return;
    rig.view = null;
    rig.leaving = 1.6;
    for (const d of rig.drones) d.torch.visible = d.spot.visible = d.cable.visible = false;
  }

  function line(mesh, a, b, width) {
    from.set(...a); to.set(...b);
    mesh.position.copy(from);
    mesh.lookAt(to);
    mesh.scale.set(width, width, Math.max(0.01, from.distanceTo(to)));
    mesh.visible = true;
  }

  /** Ease a drone toward (x, y, z); it banks into the flight and looks at (lx, lz). */
  function fly(d, x, y, z, lx, lz, dt, quick = 6) {
    const p = d.body.position, k = 1 - Math.exp(-dt * quick);
    const dx = (x - p.x) * k, dy = (y - p.y) * k, dz = (z - p.z) * k;
    p.x += dx; p.y += dy; p.z += dz;
    const yaw = Math.atan2(-(lx - p.x), -(lz - p.z));
    d.body.rotation.y = yaw;
    const c = Math.cos(yaw), s = Math.sin(yaw), ahead = (-dx * s - dz * c) / Math.max(dt, 1e-3), side = (dx * c - dz * s) / Math.max(dt, 1e-3);
    d.body.rotation.x += (-Math.max(-0.5, Math.min(0.5, ahead * 0.06)) - d.body.rotation.x) * Math.min(1, dt * 8);
    d.body.rotation.z += (-Math.max(-0.5, Math.min(0.5, side * 0.06)) - d.body.rotation.z) * Math.min(1, dt * 8);
  }

  /** Torch of drone `d` on the point (x, y, z). */
  function weld(d, x, y, z, time) {
    const p = d.body.position;
    line(d.torch, [p.x, p.y - 0.42, p.z], [x, y, z], 0.018 + 0.012 * Math.random());
    d.spot.position.set(x, y, z);
    d.spot.scale.setScalar(0.09 + Math.random() * 0.13);
    d.spot.visible = true;
    if (time < d.weldAt) return;
    d.weldAt = time + 0.055;
    ctx.fx?.sparks(x, y, z, 4, { color: 0xffc27a, speed: 4.5, size: 0.75, life: 0.5 });
    if (Math.random() < 0.12) ctx.fx?.emit('smoke', [x, y, z], { count: 1, scale: 0.4 });
  }

  /** Dust thrown out along the ground around the base. */
  function dustRing(p, y, half, count, scale) {
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
      ctx.fx?.emit('dust', [p.x + c * half, y, p.z + s * half], { count, scale, dir: [c, 0.15, s], spread: 0.35, speed: 3.2 });
    }
  }

  function begin(view, { until = 0, buildMs = 0 } = {}) {
    const spec = SHOW[view.kind];
    if (!spec || jobs.has(view)) return false;
    const p = view.root.position, seconds = until && buildMs ? buildMs / 1000 : spec.seconds;
    const job = { spec, seconds, until, buildMs, k: 0, rig: hire(view), landed: false, booted: false, settle: 0, soundAt: 0, started: false,
      spin: view.seed, swing: 0.5 + (view.seed % 5) * 0.12 };
    jobs.set(view, job);
    pose(view, job, 0, 0);
    if (near(p)) {
      dustRing(p, p.y + 0.15, spec.half + 0.2, 3, 1.1);
      ctx.sound?.('foundation', [p.x, p.y + 0.5, p.z], { gain: 0.5, max: 70 });
    }
    return true;
  }

  function progress(job, dt) {
    if (!job.until) return job.k + dt / job.seconds;
    const now = ctx.serverTime?.();
    const real = Number.isFinite(now) ? 1 - (job.until - now) / job.buildMs : job.k + dt / job.seconds;
    // The server's clock leads; the show closes the gap without a jump, except for somebody who joins into it.
    if (!job.started) { job.started = true; return clamp01(real); }
    return Math.max(job.k, job.k + dt / job.seconds + (real - job.k) * Math.min(1, dt * 3));
  }

  /** Put the tower into the state it has at share `k` of its construction. */
  function pose(view, job, k, time) {
    const { spec } = job, p = view.root.position, coil = !view.head;
    const clad = span(k, coil ? CLAD_COIL : CLAD);
    view.uniforms.defCut.value.set(clad >= 1 ? HIGH : p.y - 0.1 + (spec.top + 0.4) * clad, clad >= 1 ? 0 : 1);
    if (coil) {
      if (!view.orb) return;
      const lit = clamp01((k - 0.92) / 0.08);
      view.orb.visible = view.halo.visible = lit > 0;
      view.orb.scale.setScalar(0.3 * lit); view.halo.scale.setScalar(0.9 * lit);
      return;
    }
    const h = span(k, HEAD);
    view.head.visible = h > 0;
    const carry = smooth(clamp01(h / 0.8)), fall = clamp01((h - 0.8) / 0.2);
    const sway = (1 - fall) * (1 - carry * 0.75);
    view.head.position.set(Math.sin(time * 2.1 + view.seed) * 0.55 * sway - 5 * (1 - carry), h < 0.8 ? 1.5 + 13 * (1 - carry) : 1.5 * (1 - fall * fall), Math.cos(time * 1.7 + view.seed) * 0.55 * sway);
    if (job.landed) view.head.position.y = -0.14 * Math.exp(-job.settle * 9) * Math.cos(job.settle * 26);
    view.head.rotation.set(Math.sin(time * 2.3) * 0.09 * sway, view.facingYaw + (1 - carry) * job.swing + Math.sin(time * 1.3) * 0.12 * sway, Math.cos(time * 1.9) * 0.09 * sway);
    // The head hangs with a drooping gun; barrel out and gun up come last.
    const b = smooth(span(k, BARREL));
    view.barrel.position.z = spec.out * (1 - b);
    view.gun.rotation.x = view.kind === 'mortar' ? 0.35 + 0.81 * b : -0.3 * (1 - b);
    for (const l of view.leds) l.visible = b > 0.5;
  }

  function step(view, job, dt, time) {
    const { spec, rig } = job, p = view.root.position, seen = near(p), coil = !view.head;
    const before = job.k;
    job.k = Math.min(1, progress(job, dt));
    const k = job.k, clad = span(k, coil ? CLAD_COIL : CLAD), h = coil ? 0 : span(k, HEAD);
    if (!job.landed && !coil && h >= 1) {
      job.landed = true;
      if (seen) {
        const y = p.y + spec.top;
        dustRing(p, y, spec.half * 0.8, 3, 1.3);
        dustRing(p, p.y + 0.2, spec.half + 0.5, 4, 1.6);
        ctx.fx?.sparks(p.x, y + 0.2, p.z, 22, { color: 0xffc27a, speed: 7, size: 1, life: 0.5 });
        ctx.fx?.shakeAt(p.x, y, p.z, 1.6 + spec.half);
        ctx.sound?.('craneLand', [p.x, y, p.z], { args: [spec.half], gain: 0.85, max: 150, priority: 1.4 });
      }
    }
    if (job.landed) job.settle += dt;
    pose(view, job, k, time);
    if (seen && !coil && before < BARREL[0] && k >= BARREL[0]) ctx.sound?.('servoRun', [p.x, p.y + spec.crown, p.z], { args: [0.5], gain: 0.4, max: 60 });
    if (seen && clad > 0 && clad < 1 && time >= job.soundAt) {
      job.soundAt = time + 0.42 + Math.random() * 0.3;
      ctx.sound?.('weld', [p.x, p.y + spec.top * clad, p.z], { gain: 0.32, max: 55, priority: 0.5 });
    }
    if (rig) {
      const cut = p.y + spec.top * clad;
      rig.drones.forEach((d, i) => {
        d.torch.visible = d.spot.visible = d.cable.visible = false;
        const side = i ? -1 : 1, carrying = !coil && (i === 1 ? h > 0 : clad >= 1) && h < 1;
        if (!carrying && clad < 1) {
          // Round the tower, one on either side, torch on the seam.
          job.spin += dt * 0.95;
          const a = job.spin + i * Math.PI, c = Math.cos(a), s = Math.sin(a), out = spec.half + 1.35;
          fly(d, p.x + c * out, cut + 0.75, p.z + s * out, p.x, p.z, dt, 5);
          const reach = spec.half / Math.max(Math.abs(c), Math.abs(s));
          const q = d.body.position;
          if (clad > 0 && Math.hypot(q.x - p.x, q.z - p.z) < out + 1.6) weld(d, p.x + c * Math.min(reach, spec.half * 1.25), cut - 0.05 + Math.random() * 0.1, p.z + s * Math.min(reach, spec.half * 1.25), time);
        } else if (carrying) {
          const x = view.head.position.x + p.x, y = view.head.position.y + p.y + spec.crown, z = view.head.position.z + p.z;
          fly(d, x + side * 0.4, y + 2.4 + i * 0.25, z + side * 1.15, x + 4, z, dt, 14);
          const q = d.body.position;
          if (h < 0.8) line(d.cable, [q.x, q.y - 0.15, q.z], [x + side * 0.15, y - 0.25, z + side * 0.35], 0.022);
        } else {
          const a = job.spin + i * Math.PI, out = spec.half + 2.1;
          fly(d, p.x + Math.cos(a) * out, p.y + spec.crown + 1.2, p.z + Math.sin(a) * out, p.x, p.z, dt, 4);
        }
      });
    }
    if (k >= 1) finish(view, seen);
  }

  function finish(view, seen = false) {
    const job = jobs.get(view);
    if (!job) return;
    jobs.delete(view);
    view.uniforms.defCut.value.set(HIGH, 0);
    if (view.head) {
      view.head.visible = true;
      view.head.position.set(0, 0, 0);
      view.head.rotation.set(0, view.facingYaw, 0);
      view.barrel.position.z = 0;
    } else if (view.orb) view.orb.visible = view.halo.visible = true;
    for (const l of view.leds) l.visible = true;
    view.boot = 1.6;
    dismiss(job.rig);
    if (!seen) return;
    const p = view.root.position;
    finale(view, p);
  }

  /** The last beat: every gun shows what it is. */
  function finale(view, p) {
    if (view.finale) { view.finale(); return; }
    const fx = ctx.fx, top = p.y + SHOW[view.kind].crown;
    ctx.sound?.('gunBoot', [p.x, top, p.z], { gain: 0.45, max: 65 });
    if (view.kind === 'tesla') {
      for (let i = 0; i < 6; i++) {
        const a = i * 1.047 + view.seed;
        bolts.add([p.x, p.y + 6.3, p.z], [p.x + Math.cos(a) * 2.6, p.y + 0.3, p.z + Math.sin(a) * 2.6], { life: 0.4, delay: i * 0.05, width: 0.8, forks: 2 });
      }
      fx?.sparks(p.x, p.y + 6.3, p.z, 24, { color: 0xcff4ff, speed: 8, size: 1.1, life: 0.5 });
      fx?.shakeAt(p.x, p.y + 3, p.z, 2);
      ctx.sound?.('arcZap', [p.x, p.y + 6, p.z], { gain: 0.7, max: 120 });
      return;
    }
    const yaw = view.facingYaw, dir = [-Math.sin(yaw), 0, -Math.cos(yaw)], reach = view.kind === 'railgun' ? 4.4 : 1.6;
    const tip = [p.x + dir[0] * reach, top - 0.35, p.z + dir[2] * reach];
    if (view.kind === 'flame') fx?.emit('fire', tip, { count: 9, dir: [dir[0], 0.35, dir[2]], spread: 0.3, speed: 6, scale: 1 });
    else if (view.kind === 'railgun') fx?.sparks(...tip, 26, { color: 0x9fe4ff, speed: 7, size: 1.1, life: 0.55 });
    else fx?.sparks(...tip, 8, { color: 0xffe0a0, speed: 4, size: 0.8, life: 0.35 });
  }

  // --- field modules ---------------------------------------------------------------

  function fit(view, meshes) {
    const old = fits.get(view);
    if (old) dismiss(old.rig);
    fits.set(view, { meshes, t: 0, rig: jobs.has(view) ? null : hire(view), soundAt: 0 });
    settleFit(meshes, 0);
  }

  function settleFit(meshes, k) {
    const come = smooth(clamp01(k / 0.72)), snap = clamp01((k - 0.72) / 0.12);
    for (const mesh of meshes) {
      mesh.visible = k > 0.02;
      mesh.position.y = 3.6 * (1 - come) + 0.28 * (1 - snap);
      mesh.scale.setScalar(0.72 + 0.28 * come);
    }
  }

  function stepFit(view, job, dt, time) {
    if (jobs.has(view)) return;       // the gun itself first
    const before = job.t;
    job.t = Math.min(1, job.t + dt / FIT_SECONDS);
    settleFit(job.meshes, job.t);
    const p = view.root.position, seen = near(p), crown = SHOW[view.kind].crown;
    if (job.rig) {
      job.rig.drones.forEach((d, i) => {
        const a = time * 1.4 + i * Math.PI, out = SHOW[view.kind].half + 1.2, y = p.y + crown - (view.head ? 0.3 : 1);
        d.torch.visible = d.spot.visible = d.cable.visible = false;
        fly(d, p.x + Math.cos(a) * out, y + 1.3, p.z + Math.sin(a) * out, p.x, p.z, dt, 9);
        if (job.t > 0.6) weld(d, p.x + Math.cos(a) * 0.55, y, p.z + Math.sin(a) * 0.55, time);
      });
    }
    if (before < 0.84 && job.t >= 0.84) {
      view.flash = 1;
      if (seen) {
        ctx.fx?.sparks(p.x, p.y + crown, p.z, 18, { color: 0xffd08a, speed: 6, size: 0.95, life: 0.45 });
        ctx.sound?.('clampOn', [p.x, p.y + crown, p.z], { gain: 0.6, max: 80 });
      }
    }
    if (job.t >= 1) { fits.delete(view); view.boot = 1.2; dismiss(job.rig); }
  }

  return {
    begin, finish, fit,
    busy: view => jobs.has(view),
    drop(view) {
      const job = jobs.get(view), fitting = fits.get(view);
      if (job) { jobs.delete(view); dismiss(job.rig); }
      if (fitting) { fits.delete(view); dismiss(fitting.rig); }
    },
    update(dt, time) {
      for (const [view, job] of jobs) step(view, job, dt, time);
      for (const [view, job] of fits) stepFit(view, job, dt, time);
      for (const rig of rigs) {
        if (rig.view || !rig.leaving) continue;
        rig.leaving = Math.max(0, rig.leaving - dt);
        rig.drones.forEach((d, i) => {
          const q = d.body.position;
          fly(d, q.x - 7, q.y + 9, q.z + (i ? 4 : -4), q.x - 20, q.z, dt, 1.6);
        });
        if (!rig.leaving) show(rig, false);
      }
    },
    /** Live counts, for captures and tests. */
    stats: () => ({ jobs: jobs.size, fits: fits.size, rigs: rigs.length }),
    dispose() {
      jobs.clear(); fits.clear();
      group.remove(root);
      droneMesh?.dispose();
      for (const g of [rotorGeometry, lineGeometry, ballGeometry]) g.dispose();
      for (const m of [droneMaterial, rotorMaterial, cableMaterial, torchMaterial, sparkMaterial]) m.dispose();
    },
  };
}
