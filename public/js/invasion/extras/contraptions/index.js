/**
 * Extra 'contraptions', client side: the four machines that throw other machines about. What stands comes from the
 * structure rows (ctx.state.structures), what it does from the rows of ctx.state.x.contraptions
 * ([id, mode, server ms, ...], shared/invasion/extras/contraptions.js) and from these fx entries:
 *   ['x_contraptions_snap', id, soldiers]              a spring plate went off (1: under a soldier)
 *   ['x_contraptions_fly', unit, ms]                   a machine is in the air for `ms`: it tumbles
 *   ['x_contraptions_fall', x, y, z, how, radius]      and comes down: 0 on the ground, 1 against a wall, 2 in water
 *   ['x_contraptions_jam', id] ['x_contraptions_choke', id] ['x_contraptions_empty', id] ['x_contraptions_sender', id, unit]
 *   ['x_contraptions_eat', id, n]                      the drum took n machines
 *   ['x_contraptions_hit', id, x, y, z, speed, what]   the ball met 0 something small, 1 something big, 2 masonry
 *   ['x_contraptions_pick', id, x, y, z, load]         scrap is dragged to a trebuchet
 *   ['x_contraptions_throw', id, load, x, y, z, ms]    and thrown
 *   ['x_contraptions_land', x, y, z, load, dx, dz, bounces left]
 * The ball of a wrecking arm is simulated here with the same steps as on the server, from its last row.
 */
import * as THREE from '../../../vendor/three.module.js';
import { createMaterial } from '../../fx/defences.js';
import { uploadInstances } from '../../../weapons/instancing.js';
import { createAssembly } from '../../fx/assembly.js';
import { BUILDERS, BUCKET, HOLD_LINE, PILE, PLATE_HINGE, PLATE_SPRING, chainGeometry, loadGeometries } from './models.js';
import { BUILD_CATALOG, buildFootprint } from '../../../../../shared/invasion/build.js';
import { MODE, SPRINGPLATE, THRESHER, TREBUCHET, WRECKARM, offsetOf, swingStep, winchAngle } from '../../../../../shared/invasion/extras/contraptions.js';

const FACING_YAW = [-Math.PI / 2, Math.PI, Math.PI / 2, 0];
const RANGE = 120, LOADS = 48, LAMPS = 16;
const PLATE_UP = 1.08, PLATE_JAM = 0.07;
const DRUM_SPEED = 13, DRUM_BACK = -8;
/** Arm of the trebuchet about its axle: hauled down, a little further before the throw, over the top, and how long the swing takes. */
const ARM = { rest: 0.86, wound: 0.93, over: -2.3, swing: 0.5, release: 0.62 };
/** A fallen crane lies this long and sinks in that many seconds. */
const LIE = 9, SINK = 2.4;
const LAMP = { green: 0x4dff8a, amber: 0xffa21a, red: 0xff2a1a, off: 0x2a0806 };

const clamp01 = x => Math.max(0, Math.min(1, x));
const smooth = x => x * x * (3 - 2 * x);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export function create(ctx) {
  const group = new THREE.Group();
  group.name = 'invasion-contraptions';
  ctx.root?.add(group);
  ctx.app?.worldview?.dynamicShadows?.addCasterRoot(group);
  const views = new Map(), rows = new Map(), geometries = new Map();
  const tumbling = new Map();      // unit number -> { at, ms, turns }
  const loose = [];                // drums and arms that have come off
  const cargo = [];                // loads under way: { load, from, to, at, for, high, spin, line }
  const assembly = createAssembly(ctx, group, null);
  // All lamps are one draw: view.leds only says where, how big, which colour.
  const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), LAMPS);
  lamps.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  lamps.count = 0; lamps.frustumCulled = false; lamps.userData.noShadow = true;
  group.add(lamps);
  const lineGeometry = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  const lineMaterial = new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.6, metalness: 0.6 });
  let structureRows = null, loads = null, loadMaterial = null, time = 0, primed = false;
  const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _w = new THREE.Matrix4(), _c = new THREE.Color();

  const serverNow = () => ctx.serverTime?.() ?? NaN;
  const near = (x, y, z, range = RANGE) => {
    const c = ctx.camera?.position;
    return !c || (c.x - x) ** 2 + (c.y - y) ** 2 + (c.z - z) ** 2 < range * range;
  };
  const sound = (name, x, y, z, options) => ctx.sound?.(name, [x, y, z], options);
  const partsOf = kind => {
    let parts = geometries.get(kind);
    if (!parts) geometries.set(kind, parts = BUILDERS[kind]());
    return parts;
  };
  const mesh = (geometry, material, parent) => {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const line = parent => {
    const m = new THREE.Mesh(lineGeometry, lineMaterial);
    m.userData.noShadow = true;
    m.visible = false;
    parent.add(m);
    return m;
  };
  /** Lay `m` (a line) from a to b in its parent's axes; lookAt wants world space, so the turn is made by hand. */
  function lay(m, ax, ay, az, bx, by, bz, width) {
    _p.set(bx - ax, by - ay, bz - az);
    const length = _p.length();
    m.position.set(ax, ay, az);
    m.quaternion.setFromUnitVectors(_s.set(0, 0, 1), _p.multiplyScalar(1 / Math.max(1e-6, length)));
    m.scale.set(width, width, length);
    m.visible = true;
  }
  /** World point of (x, y, z) in a view's own axes. */
  function place(view, x, y, z) {
    const c = Math.cos(view.facingYaw), s = Math.sin(view.facingYaw), p = view.root.position;
    return [p.x + x * c + z * s, p.y + y, p.z - x * s + z * c];
  }
  const ahead = view => [-Math.sin(view.facingYaw), -Math.cos(view.facingYaw)];

  // --- views --------------------------------------------------------------------------

  function createView(id, kind, x, y, z, facing) {
    const cells = buildFootprint(kind, { x, y, z }, facing);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [cx, , cz] of cells) { x0 = Math.min(x0, cx); x1 = Math.max(x1, cx + 1); z0 = Math.min(z0, cz); z1 = Math.max(z1, cz + 1); }
    const { material, uniforms } = createMaterial(), parts = partsOf(kind), root = new THREE.Group(), body = new THREE.Group();
    root.name = `invasion-${kind}-${id}`;
    root.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    const facingYaw = FACING_YAW[facing] ?? 0;
    body.rotation.y = facingYaw;
    root.add(body);
    const view = { id, kind, facing, facingYaw, root, body, material, uniforms, hp: 1, maxHp: 1, stage: 0, gone: 0, flash: 0, smokeAt: 0, sparkAt: 0,
      seed: (x * 13 + z * 7) % 17, leds: [], boot: 0, age: primed ? 0 : 10, row: null, next: null, top: 1, finale: () => finale(view) };
    mesh(parts.base, material, body);
    const lamp = (parent, lx, ly, lz, size) => {
      view.leds.push({ parent, at: [lx, ly, lz], size, color: LAMP.green, visible: true });
    };
    if (kind === 'springplate') {
      view.plate = new THREE.Group();
      view.plate.position.set(...PLATE_HINGE);
      mesh(parts.plate, material, view.plate);
      view.springs = mesh(parts.springs, material, body);
      view.springs.position.set(0, 0.1, PLATE_HINGE[2] + PLATE_SPRING);
      body.add(view.plate);
      Object.assign(view, { lift: 0, speed: 0, snapAt: -10, top: 0.4 });
    } else if (kind === 'thresher') {
      view.drum = mesh(parts.drum, material, body);
      view.drum.position.y = THRESHER.axle;
      lamp(body, 0, 3.32, -0.72, 0.15);
      Object.assign(view, { spin: 0, rumbleAt: 0, top: 3.6 });
    } else if (kind === 'wreckarm') {
      view.jib = mesh(parts.jib, material, body);
      view.jib.position.y = WRECKARM.height;
      view.pivot = new THREE.Group();
      view.pivot.position.set(0, WRECKARM.height, -WRECKARM.reach);
      body.add(view.pivot);
      view.holds = line(body);
      lamp(view.jib, 0, 2.56, 0.1, 0.17);
      Object.assign(view, { ball: null, length: 0, theta: 0, omega: 0, steps: 0, side: 0, top: 3 });
    } else {
      view.frame = new THREE.Group();
      mesh(parts.yaw, material, view.frame);
      view.arm = mesh(parts.arm, material, view.frame);
      view.arm.position.y = TREBUCHET.axle;
      view.arm.rotation.x = ARM.rest;
      body.add(view.frame);
      lamp(view.frame, 0, TREBUCHET.axle + 0.34, 0, 0.11);
      Object.assign(view, { angle: ARM.rest, thrownAt: -10, aimYaw: 0, pile: [], sling: -1, creaked: false, top: 5 });
    }
    group.add(root);
    views.set(id, view);
    return view;
  }

  function dropView(view) {
    assembly.drop(view);
    views.delete(view.id);
    rows.delete(view.id);
    group.remove(view.root);
    view.material.dispose();
    view.ball?.geometry.dispose();
  }

  /** It is done: every machine shows what it does. */
  function finale(view) {
    const [x, y, z] = place(view, 0, view.kind === 'wreckarm' ? WRECKARM.height : 3, 0);
    sound('gunBoot', x, y, z, { gain: 0.4, max: 65 });
    if (view.kind === 'thresher') { view.spin = 0; sound('contraptionsClear', x, y, z, { gain: 0.5, max: 70 }); ctx.fx?.emit('smoke', place(view, THRESHER.half + 0.4, 4.8, 0.5), { count: 7, scale: 0.8 }); }
    else if (view.kind === 'trebuchet') sound('contraptionsCreak', x, y, z, { gain: 0.5, max: 70 });
    else sound('contraptionsWinch', x, y, z, { args: [1.6], gain: 0.5, max: 90 });
  }

  function syncStructures(list) {
    const seen = new Set();
    for (const row of list) {
      const [id, kind, , x, y, z, facing, hp, maxHp, stage] = row;
      if (!BUILDERS[kind] || stage >= 3) continue;
      seen.add(id);
      let view = views.get(id);
      const until = row[10] || 0;
      if (!view) {
        view = createView(id, kind, x, y, z, facing);
        if ((primed || until) && !assembly.begin(view, { until, buildMs: BUILD_CATALOG[kind].buildMs })) {
          const p = view.root.position;
          if (near(p.x, p.y, p.z)) { ctx.fx?.emit('dust', [p.x, p.y + 0.2, p.z], { count: 12, scale: 1.1 }); sound('foundation', p.x, p.y, p.z, { gain: 0.4, max: 50 }); }
        }
      }
      if (hp < view.hp && view.maxHp === maxHp) view.flash = 1;
      view.hp = hp; view.maxHp = maxHp; view.stage = stage; view.gone = 0;
    }
    for (const view of views.values()) if (!seen.has(view.id) && !view.gone) view.gone = time + 0.4;
    primed = true;
  }

  // --- it breaks ----------------------------------------------------------------------

  function destroy(view) {
    assembly.finish(view);
    const p = view.root.position, fx = ctx.fx, seen = near(p.x, p.y, p.z, 170), [dx, dz] = ahead(view);
    if (seen) {
      fx?.explosion(p.x, p.y + 1.6, p.z, view.kind === 'springplate' ? 1.8 : 3.8, 'shell');
      fx?.shards(p.x, p.y + 1.4, p.z, view.kind === 'springplate' ? 10 : 24, 0.12);
      fx?.emit('smoke', [p.x, p.y + 1.4, p.z], { count: 12, scale: 1.4 });
    }
    if (view.kind === 'wreckarm') {
      // The whole crane goes over; syncStructures no longer knows it.
      views.delete(view.id); rows.delete(view.id); assembly.drop(view);
      view.fallAt = time; view.stage = 3; view.holds.visible = false;
      loose.push({ view, fall: true });
      sound('contraptionsTopple', p.x + dx * 6, p.y + 6, p.z + dz * 6, { gain: 1, max: 220, priority: 1.5 });
      return;
    }
    const piece = view.kind === 'thresher' ? view.drum : view.kind === 'trebuchet' ? view.arm : view.plate;
    group.attach(piece);
    piece.traverse(o => { if (o.isMesh) o.material = view.material; });
    const kept = view.material, out = view.kind === 'thresher' ? 6.5 : 2.4;
    view.material = { dispose() {} };
    loose.push({ piece, material: kept, age: 0, roll: view.kind === 'thresher', low: view.kind === 'thresher' ? THRESHER.drumRadius : 0.35, axis: _p.set(Math.cos(view.facingYaw), 0, -Math.sin(view.facingYaw)).clone(),
      vx: dx * out, vz: dz * out, vy: view.kind === 'thresher' ? 3.4 : 8, spin: view.kind === 'thresher' ? -8 : 5 });
    dropView(view);
  }

  /** Kinematics of a crane going over: the mast about its foot, the jib with it until its tip meets the ground. */
  function fallen(view, dt) {
    const t = time - view.fallAt, T = WRECKARM.topple.ms / 1000, H = WRECKARM.height, R = WRECKARM.reach;
    const k = clamp01(t / T), a = (Math.PI / 2 - 0.05) * k ** 2.3, lie = t - T;
    const high = H * Math.cos(a), nose = high < R * Math.sin(a) ? Math.asin(clamp01(high / R)) : a;
    const rock = lie > 0 ? 0.035 * Math.exp(-lie * 5) * Math.cos(lie * 21) : 0, down = Math.max(0, lie - LIE);
    view.body.rotation.set(0, view.facingYaw, 0);
    view.body.rotateX(-a + rock);
    view.body.position.y = -1.6 * smooth(clamp01(down / SINK)) - 0.4 * k;
    // The jib and the chain are children of the falling mast: turn them back by what they lag behind.
    view.jib.rotation.x = a - nose;
    const tipY = high - R * Math.sin(nose), c = Math.cos(a - nose), s = Math.sin(a - nose);
    view.pivot.position.set(0, H + R * s, -R * c);
    if (view.length) {
      const hang = Math.acos(clamp01((tipY - WRECKARM.radius) / view.length)), side = Math.sign(view.theta) || 1;
      view.theta = Math.abs(hang) > Math.abs(view.theta) ? side * hang : view.theta;
      view.pivot.rotation.set(a, 0, view.theta, 'XYZ');
    }
    if (k >= 1 && !view.down) {
      view.down = true;
      for (let i = 1; i < 9; i++) {
        const at = place(view, 0, 0.4, -i * 2.8);
        if (!near(...at)) continue;
        ctx.fx?.emit('dust', at, { count: 7, scale: 1.9, speed: 1.6 });
        ctx.fx?.sparks(...at, 7, { speed: 8, size: 1, life: 0.5 });
      }
      const mid = place(view, 0, 0.6, -11);
      ctx.fx?.plates?.(mid[0], mid[1], mid[2], { count: 12, size: 0.5, force: 1.1 });
      ctx.fx?.shakeAt(mid[0], mid[1], mid[2], 7);
      sound('contraptionsLand', mid[0], mid[1], mid[2], { args: [2], gain: 1, max: 240, priority: 1.5 });
    }
    if (view.down && time >= view.smokeAt && down <= 0) { view.smokeAt = time + 0.5; ctx.fx?.emit('smoke', place(view, 0, 0.8, -1 - Math.random() * 13), { count: 1, scale: 1 }); }
    if (down < SINK) return false;
    group.remove(view.root);
    view.material.dispose(); view.ball?.geometry.dispose();
    return true;
  }

  function updateLoose(dt) {
    for (let i = loose.length - 1; i >= 0; i--) {
      const it = loose[i];
      if (it.fall) { if (fallen(it.view, dt)) loose.splice(i, 1); continue; }
      const m = it.piece;
      it.age += dt;
      it.vy -= 19 * dt;
      m.position.x += it.vx * dt; m.position.y += it.vy * dt; m.position.z += it.vz * dt;
      const floor = (ctx.groundAt?.(m.position.x, m.position.y, m.position.z) ?? 0) + it.low;
      if (m.position.y < floor && it.vy < 0) {
        if (it.vy < -3 && near(m.position.x, floor, m.position.z)) { ctx.fx?.emit('dust', [m.position.x, floor - it.low + 0.1, m.position.z], { count: 5, scale: 1.1 }); sound('clampOn', m.position.x, floor, m.position.z, { gain: 0.4, max: 60 }); }
        m.position.y = floor; it.vy = it.vy < -3 ? it.vy * -0.35 : 0;
        const k = Math.exp(-dt * (it.roll ? 0.9 : 5));
        it.vx *= k; it.vz *= k;
        it.spin = it.roll ? -Math.hypot(it.vx, it.vz) / it.low : it.spin * Math.exp(-dt * 7);
      }
      m.quaternion.premultiply(_q.setFromAxisAngle(it.axis, it.spin * dt));
      const sink = (it.age - 7) / 1.6;
      if (sink > 0) m.position.y = floor - 1.7 * smooth(clamp01(sink));
      if (sink >= 1) { group.remove(m); it.material.dispose(); loose.splice(i, 1); }
    }
  }

  // --- what each one does -------------------------------------------------------------

  function updatePlate(view, dt, now) {
    const [mode, at] = view.row ?? [0, 0], t = (now - at) / 1000;
    let want = 0;
    if (mode === MODE.jammed) want = PLATE_JAM + 0.02 * Math.sin(time * 31) * Math.exp(-(t % 1.4) * 3);
    if (mode === MODE.winding && time - view.snapAt > 0.35) want = PLATE_UP * (1 - smooth(clamp01((t - 0.5) / (SPRINGPLATE.windMs / 1000 - 0.7))));
    else if (time - view.snapAt < 0.35) want = PLATE_UP;
    // Up in two frames and trembling, down on the ratchet.
    if (want >= PLATE_UP) { view.speed += ((want - view.lift) * 900 - view.speed * 16) * Math.min(dt, 1 / 60); view.lift = Math.max(0, view.lift + view.speed * dt); }
    else { view.speed = 0; view.lift += (want - view.lift) * Math.min(1, dt * 9); }
    if (mode === MODE.winding && t > 0.6 && view.lift > 0.05 && time >= view.sparkAt) {
      view.sparkAt = time + 0.34;
      const p = view.root.position;
      if (near(p.x, p.y, p.z, 40)) sound('contraptionsRatchet', p.x, p.y, p.z, { gain: 0.24, max: 32, priority: 0.4 });
    }
    view.plate.rotation.x = -view.lift;
    const gap = Math.sin(view.lift) * PLATE_SPRING;
    view.springs.visible = gap > 0.06;
    view.springs.scale.y = Math.max(0.05, gap);
  }

  function updateThresher(view, dt, now) {
    const [mode, at] = view.row ?? [0, 0], t = (now - at) / 1000, p = view.root.position;
    const want = mode === MODE.ready ? DRUM_SPEED : mode === MODE.clearing ? DRUM_BACK : 0;
    view.spin += (want - view.spin) * Math.min(1, dt * (mode === MODE.choked ? 14 : 2.6));
    // Choked it shudders against what is in it.
    const shudder = mode === MODE.choked ? Math.sin(time * 47) * 0.035 * (0.4 + 0.6 * Math.abs(Math.sin(t * 2.2))) : 0;
    view.drum.rotation.x = (view.drum.rotation.x + view.spin * dt) % (Math.PI * 2);
    view.drum.position.y = THRESHER.axle + shudder;
    view.body.position.y = Math.abs(shudder) * 0.4;
    const flash = Math.sin(time * 9 + view.seed) > 0;
    view.leds[0].color = (mode === MODE.ready ? LAMP.green : mode === MODE.choked ? (flash ? LAMP.red : LAMP.off) : flash ? LAMP.amber : LAMP.off);
    if (!near(p.x, p.y, p.z)) return;
    if (time >= view.rumbleAt && Math.abs(view.spin) > 3) {
      view.rumbleAt = time + 1.15;
      sound('contraptionsDrum', p.x, p.y + 1, p.z, { args: [mode === MODE.clearing ? 0.6 : 1], gain: 0.2, max: 38, priority: 0.35 });
    }
    if (time >= view.sparkAt) {
      const choked = mode === MODE.choked;
      view.sparkAt = time + (choked ? 0.16 : 0.5);
      ctx.fx?.emit('smoke', place(view, THRESHER.half + 0.4, 4.85, 0.5), { count: choked ? 2 : 1, scale: choked ? 1.1 : 0.4, speed: 1.4 });
      if (choked) {
        ctx.fx?.emit('smoke', place(view, (Math.random() - 0.5) * 3.4, 1.6, 0), { count: 2, scale: 1.2 });
        if (Math.random() < 0.5) ctx.fx?.sparks(...place(view, (Math.random() - 0.5) * 3.4, 1.4, -0.7), 5, { speed: 5, size: 0.8, life: 0.4 });
      }
    }
  }

  function updateArm(view, dt, now) {
    const row = view.row;
    if (!row) return;
    const [mode, at, from, to, length, ms = 1] = row;
    if (!view.ball && length > 0) { view.length = length; view.ball = mesh(chainGeometry(length), view.material, view.pivot); }
    const before = view.theta;
    if (mode === MODE.swinging) {
      if (view.simulated !== row) { view.simulated = row; view.steps = 0; view.theta = from; view.omega = to; }
      const due = Math.min(4000, Math.floor((now - at) / WRECKARM.stepMs));
      for (; view.steps < due; view.steps++) swingStep(view, length);
      const speed = Math.abs(view.omega) * length;
      if (before * view.theta < 0 && speed > 3) {
        const [x, y, z] = place(view, 0, WRECKARM.height - length, -WRECKARM.reach);
        sound('contraptionsSwoosh', x, y, z, { args: [clamp01(speed / 14)], gain: 0.35 + 0.5 * clamp01(speed / 14), max: 90 });
      }
    } else {
      const want = mode === MODE.winching ? winchAngle(from, to, (now - at) / ms) : from;
      view.theta += (want - view.theta) * Math.min(1, dt * 12);
      // Held still, it hangs in the wind.
      if (mode === MODE.ready) view.theta += 0.0006 * Math.sin(time * 0.9 + view.seed);
      if (mode === MODE.winching && ms > 100 && time >= view.sparkAt) {
        view.sparkAt = time + 1.5;
        const p = view.root.position;
        if (near(p.x, p.y, p.z, 60)) sound('contraptionsWinch', p.x, p.y + 2.6, p.z, { args: [1.5], gain: 0.3, max: 60, priority: 0.4 });
      }
    }
    view.pivot.rotation.z = view.theta;
    view.jib.rotation.z = mode === MODE.swinging ? -0.02 * Math.sin(view.theta) : 0;
    // The line to the winch, over the outrigger on the side it is held at; let go, it falls away.
    const held = mode !== MODE.swinging, side = Math.sign(held && mode === MODE.winching ? to : view.theta) || 1;
    view.holds.visible = held;
    if (held) lay(view.holds, side * HOLD_LINE[0], HOLD_LINE[1], 0, Math.sin(view.theta) * length - side * 0.4, WRECKARM.height - Math.cos(view.theta) * length + 0.6, -WRECKARM.reach + 1.1, 0.035);
    view.leds[0].color = (mode === MODE.swinging ? (Math.sin(time * 14) > 0 ? LAMP.red : LAMP.off) : mode === MODE.ready ? LAMP.green : LAMP.amber);
  }

  function updateTrebuchet(view, dt, now) {
    const [mode, at, ax, az, sling, ...pile] = view.row ?? [0, 0, 0, 0, -1], p = view.root.position, t = (now - at) / 1000;
    view.pile = pile; view.sling = mode === MODE.aiming ? sling : -1;
    if (view.row && mode !== MODE.hauling) {
      const want = wrap(Math.atan2(-(ax - p.x), -(az - p.z)) - view.facingYaw);
      view.aimYaw += wrap(want - view.aimYaw) * Math.min(1, dt * (mode === MODE.aiming ? 5 : 1.4));
    }
    view.frame.rotation.y = view.aimYaw;
    const since = time - view.thrownAt;
    let rock = 0;
    if (since < ARM.swing) view.angle = ARM.wound + (ARM.over - ARM.wound) * (since / ARM.swing) ** 1.9;
    else if (since < 1.7) {
      // It hits the stop and swings itself out.
      const s = since - ARM.swing;
      view.angle = ARM.over + 0.42 * Math.exp(-s * 2.6) * Math.abs(Math.sin(s * 7)) ;
      rock = 0.05 * Math.exp(-s * 5) * Math.cos(s * 24);
    } else if (mode === MODE.hauling) {
      const k = smooth(clamp01((t - 1.7) / (TREBUCHET.haulMs / 1000 - 1.9)));
      view.angle += (ARM.over + (ARM.rest - ARM.over) * k - view.angle) * Math.min(1, dt * 8);
      if (time >= view.sparkAt && near(p.x, p.y, p.z, 60)) { view.sparkAt = time + 1.5; sound('contraptionsWinch', p.x, p.y + 2.7, p.z, { args: [1.5], gain: 0.28, max: 55, priority: 0.4 }); }
    } else view.angle += ((mode === MODE.aiming ? ARM.wound : ARM.rest) - view.angle) * Math.min(1, dt * 3);
    view.arm.rotation.x = view.angle;
    view.frame.rotation.x = rock;
    view.leds[0].color = (mode === MODE.aiming ? (Math.sin(time * 16) > 0 ? LAMP.red : LAMP.off) : pile.length ? LAMP.green : LAMP.amber);
  }

  const UPDATE = { springplate: updatePlate, thresher: updateThresher, wreckarm: updateArm, trebuchet: updateTrebuchet };

  function updateDamage(view, dt) {
    const want = view.stage > 0 ? clamp01(1 - view.hp / Math.max(1, view.maxHp)) : 0;
    view.uniforms.defDamage.value += (want - view.uniforms.defDamage.value) * Math.min(1, dt * 6);
    view.flash = Math.max(0, view.flash - dt * 7);
    view.uniforms.defFlash.value = view.flash;
    if (!view.stage || time < view.smokeAt) return;
    view.smokeAt = time + (view.stage === 2 ? 0.3 : 0.9);
    const p = view.root.position;
    if (!near(p.x, p.y, p.z)) return;
    ctx.fx?.emit('smoke', [p.x, p.y + view.top, p.z], { count: view.stage, scale: view.stage === 2 ? 1 : 0.6 });
    if (view.stage === 2 && Math.random() < 0.3) ctx.fx?.sparks(p.x, p.y + view.top - 0.2, p.z, 6, { speed: 4, size: 0.7, life: 0.4 });
  }

  // --- loads --------------------------------------------------------------------------

  const DRAG = 1.5, LOAD_SIZE = [0.92, 0.95, 1.05], PILE_SIZE = 0.62;

  function readyLoads() {
    if (loads) return;
    ({ material: loadMaterial } = createMaterial());
    loads = loadGeometries().map(geometry => {
      const m = new THREE.InstancedMesh(geometry, loadMaterial, LOADS);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0; m.visible = m.frustumCulled = false; m.castShadow = m.receiveShadow = true;
      group.add(m);
      return m;
    });
  }
  function draw(load, matrix) {
    const m = loads[load];
    if (m && m.count < LOADS) m.setMatrixAt(m.count++, matrix);
  }

  function updateLoads(dt) {
    let busy = cargo.length > 0;
    for (const view of views.values()) if (view.kind === 'trebuchet') { busy = true; break; }
    if (!busy) { if (loads) for (const m of loads) { m.count = 0; m.visible = false; } return; }
    readyLoads();
    for (const m of loads) m.count = 0;
    for (const view of views.values()) {
      if (view.kind !== 'trebuchet' || assembly.busy(view)) continue;
      const coming = cargo.reduce((n, c) => n + (c.home === view), 0);
      view.body.updateWorldMatrix(true, true);
      view.pile.slice(0, Math.max(0, Math.min(PILE.length, view.pile.length - coming))).forEach((load, i) => {
        _m.compose(_p.set(...PILE[i]), _q.setFromEuler(_e.set(i * 1.3, i * 2.1, i * 0.7)), _s.setScalar(PILE_SIZE * (load === 2 ? 0.9 : 1)));
        draw(load, _w.multiplyMatrices(view.body.matrixWorld, _m));
      });
      const since = time - view.thrownAt;
      const held = view.sling >= 0 ? view.sling : since < ARM.swing * ARM.release && view.thrown >= 0 ? view.thrown : -1;
      if (held >= 0) draw(held, _w.multiplyMatrices(view.arm.matrixWorld, _m.compose(_p.set(...BUCKET), _q.setFromEuler(_e.set(0.4, 0.7, 0.2)), _s.setScalar(LOAD_SIZE[held]))));
    }
    for (let i = cargo.length - 1; i >= 0; i--) {
      const c = cargo[i], t = time - c.at;
      if (t < 0) continue;
      const k = t / c.for;
      if (k >= 1) { if (c.cable) group.remove(c.cable); cargo.splice(i, 1); continue; }
      let x, y, z;
      if (c.home) {
        // Dragged over the ground by the winch, then up into the basket.
        const run = smooth(clamp01(k / 0.8)), up = clamp01((k - 0.72) / 0.28);
        x = c.from[0] + (c.to[0] - c.from[0]) * run; z = c.from[2] + (c.to[2] - c.from[2]) * run;
        const floor = (ctx.groundAt?.(x, Math.max(c.from[1], c.to[1]), z) ?? c.from[1]) + 0.3;
        y = floor + (c.to[1] - floor) * smooth(up) + Math.sin(up * Math.PI) * 0.7 + Math.abs(Math.sin(k * 23)) * 0.12 * (1 - up);
        const p = c.home.root.position;
        lay(c.cable, p.x, p.y + 1.9, p.z, x, y, z, 0.025);
        if (time >= c.puff && up <= 0) { c.puff = time + 0.09; ctx.fx?.emit('dust', [x, floor - 0.2, z], { count: 1, scale: 0.7 }); if (Math.random() < 0.3) ctx.fx?.sparks(x, floor, z, 2, { speed: 3, size: 0.6, life: 0.3 }); }
      } else {
        x = c.from[0] + (c.to[0] - c.from[0]) * k; z = c.from[2] + (c.to[2] - c.from[2]) * k;
        y = c.from[1] + (c.to[1] - c.from[1]) * k + 4 * c.high * k * (1 - k);
        if (time >= c.puff) { c.puff = time + 0.06; ctx.fx?.emit(c.load === 2 ? 'smoke' : 'dust', [x, y, z], { count: 1, scale: c.load === 2 ? 0.8 : 0.5 }); }
      }
      draw(c.load, _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(c.spin * t, c.spin * 0.6 * t, 0.4)), _s.setScalar(LOAD_SIZE[c.load] * (c.home ? 0.7 : 1.15))));
    }
    for (const m of loads) { m.visible = m.count > 0; uploadInstances(m); }
  }

  function updateLamps() {
    lamps.count = 0;
    for (const view of views.values()) for (const l of view.leds) {
      if (!l.visible || lamps.count >= LAMPS) continue;
      _p.set(...l.at).applyMatrix4(l.parent.matrixWorld);
      lamps.setColorAt(lamps.count, _c.setHex(l.color));
      lamps.setMatrixAt(lamps.count++, _m.makeScale(l.size, l.size, l.size).setPosition(_p));
    }
    lamps.visible = lamps.count > 0;
    uploadInstances(lamps);
  }

  // --- events -------------------------------------------------------------------------

  const events = {
    snap(id, soldier) {
      const view = views.get(id);
      if (!view) return;
      assembly.finish(view);
      view.snapAt = time;
      const [x, y, z] = place(view, 0, 0.3, 0);
      sound('contraptionsSpring', x, y, z, { gain: 0.95, max: 130, priority: 1.2 });
      if (!near(x, y, z)) return;
      ctx.fx?.emit('dust', [x, y, z], { count: 14, scale: 1.3, speed: 1.6 });
      ctx.fx?.sparks(...place(view, 0, 0.3, -1.3), 12, { speed: 7, size: 0.9, life: 0.4 });
      if (!soldier) ctx.fx?.shakeAt(x, y, z, 1.6);
    },
    fly(n, ms) { tumbling.set(n, { at: time, ms: ms / 1000, turns: ms > 1300 ? 2 : 1 }); },
    fall(x, y, z, how, radius) {
      const size = Math.max(0.6, radius * 1.4);
      sound(how === 2 ? 'contraptionsSplash' : 'contraptionsThud', x, y, z, { args: [size], gain: 0.8, max: 110 });
      if (!near(x, y, z)) return;
      if (how === 2) {
        ctx.fx?.emit('water', [x, y + 0.4, z], { count: 26, scale: 1.3, speed: 1.5 });
        ctx.fx?.sparks(x, y + 0.6, z, 26, { color: 0x9fe4ff, speed: 8, size: 1.1, life: 0.6 });
        return;
      }
      ctx.fx?.emit('dust', [x, y + 0.2, z], { count: Math.round(6 + 5 * size), scale: 0.8 + 0.5 * size });
      ctx.fx?.sparks(x, y + 0.3, z, 12, { speed: 6, size: 0.9, life: 0.4 });
      ctx.fx?.plates?.(x, y + 0.4, z, { count: how ? 5 : 3, size: 0.22 + 0.1 * size, force: 0.7 });
      ctx.fx?.shakeAt(x, y, z, 0.8 + size * 0.5);
    },
    jam(id) {
      const view = views.get(id);
      if (!view) return;
      const [x, y, z] = place(view, 0, 0.3, 0.6);
      sound('contraptionsJam', x, y, z, { gain: 0.8, max: 90 });
      if (near(x, y, z)) ctx.fx?.sparks(x, y, z, 18, { speed: 6, size: 0.9, life: 0.5 });
    },
    choke(id) {
      const view = views.get(id);
      if (!view) return;
      const [x, y, z] = place(view, 0, 1.4, -0.6);
      sound('contraptionsChoke', x, y, z, { gain: 1, max: 130, priority: 1.3 });
      if (!near(x, y, z)) return;
      ctx.fx?.sparks(x, y, z, 34, { speed: 9, size: 1.2, life: 0.6 });
      ctx.fx?.emit('smoke', [x, y + 0.6, z], { count: 14, scale: 1.6 });
      ctx.fx?.plates?.(x, y, z, { count: 7, size: 0.35, force: 1 });
      ctx.fx?.shakeAt(x, y, z, 2.6);
    },
    eat(id, count) {
      const view = views.get(id);
      if (!view) return;
      const at = place(view, (Math.random() - 0.5) * 2.6, 1.7, 0.2), [dx, dz] = ahead(view);
      sound('contraptionsGrind', at[0], at[1], at[2], { args: [count], gain: 0.9, max: 110, priority: 1.1 });
      if (!near(...at)) return;
      ctx.fx?.sparks(at[0], at[1], at[2], 22, { speed: 9, size: 1, life: 0.5 });
      ctx.fx?.emit('smoke', at, { count: 4, scale: 0.9 });
      // Up over the drum and out at the back.
      ctx.fx?.plates?.(at[0], at[1] + 0.4, at[2], { count: 6 + 3 * count, size: 0.3, force: 1.15, dx: -dx, dz: -dz, up: 1.2 });
    },
    hit(id, x, y, z, speed, what) {
      sound(what === 2 ? 'contraptionsLand' : 'contraptionsBallHit', x, y, z, { args: [what === 2 ? 0 : what], gain: 0.55 + 0.45 * clamp01(speed / 13), max: 190, priority: 1.4 });
      if (!near(x, y, z, 160)) return;
      ctx.fx?.sparks(x, y, z, Math.round(10 + speed * 1.6), { speed: 5 + speed * 0.5, size: 1.1, life: 0.5 });
      ctx.fx?.emit('dust', [x, y, z], { count: 6, scale: 1.2 });
      if (what !== 2) ctx.fx?.plates?.(x, y, z, { count: what ? 10 : 5, size: what ? 0.5 : 0.3, force: 0.6 + speed * 0.05 });
      ctx.fx?.shakeAt(x, y, z, what ? 3.6 : 1.8);
    },
    pick(id, x, y, z, load) {
      const view = views.get(id);
      if (!view) return;
      cargo.push({ load, home: view, from: [x, y, z], to: place(view, ...PILE[Math.min(PILE.length - 1, Math.max(0, (view.row?.length ?? 5) - 5))]), at: time, for: DRAG, spin: 2.6, puff: 0, cable: line(group) });
      if (near(x, y, z, 50)) sound('contraptionsPick', x, y, z, { gain: 0.45, max: 55, priority: 0.7 });
    },
    throw(id, load, x, y, z, ms) {
      const view = views.get(id);
      if (!view) return;
      assembly.finish(view);
      view.thrownAt = time; view.thrown = load;
      const p = view.root.position, at = ARM.swing * ARM.release, yaw = view.facingYaw + view.aimYaw;
      const from = [p.x - Math.sin(yaw) * 0.6, p.y + TREBUCHET.axle + TREBUCHET.arm - 0.4, p.z - Math.cos(yaw) * 0.6];
      const d = Math.hypot(x - from[0], z - from[2]);
      cargo.push({ load, home: null, from, to: [x, y + 0.4, z], at: time + at, for: Math.max(0.4, ms / 1000 - at), high: 6 + d * 0.24, spin: load === 2 ? 2.2 : 4.5, puff: 0, cable: null });
      sound('contraptionsTreb', p.x, p.y + 4, p.z, { gain: 1, max: 160, priority: 1.3 });
      if (near(p.x, p.y, p.z)) { ctx.fx?.emit('dust', [p.x, p.y + 2.3, p.z], { count: 9, scale: 1.2 }); ctx.fx?.shakeAt(p.x, p.y, p.z, 2); }
    },
    land(x, y, z, load, dx, dz, left) {
      const big = load === 2;
      sound('contraptionsLand', x, y, z, { args: [load], gain: 1, max: 230, priority: 1.4 });
      if (left > 0) cargo.push({ load, home: null, from: [x, y + 0.4, z], to: [x + dx * TREBUCHET.bounce.step, y + 0.4, z + dz * TREBUCHET.bounce.step], at: time, for: TREBUCHET.bounce.ms / 1000, high: 1.7, spin: 7, puff: 0, cable: null });
      if (!near(x, y, z, 190)) return;
      ctx.fx?.emit('dust', [x, y + 0.3, z], { count: big ? 20 : 14, scale: big ? 2.6 : 2, speed: 1.5 });
      ctx.fx?.emit('smoke', [x, y + 0.6, z], { count: 6, scale: 1.6 });
      ctx.fx?.sparks(x, y + 0.5, z, big ? 40 : 22, { speed: 10, size: 1.3, life: 0.6 });
      ctx.fx?.shards(x, y + 0.4, z, load ? 12 : 24, 0.13);
      if (load) ctx.fx?.plates?.(x, y + 0.6, z, { count: left > 0 ? 6 : 13, size: big ? 0.6 : 0.4, force: 1.2, dx, dz });
      ctx.fx?.shakeAt(x, y, z, big ? 5 : 3.4);
    },
    sender(id) {
      const view = views.get(id);
      if (!view) return;
      assembly.finish(view);
      view.thrownAt = time; view.thrown = -1;
      const p = view.root.position;
      sound('contraptionsTreb', p.x, p.y + 4, p.z, { gain: 1, max: 160, priority: 1.3 });
    },
  };

  /** Machines in the air turn over the way they fly; they land on their feet, or what is left of them. */
  function updateTumbling() {
    for (const [n, f] of tumbling) {
      const unit = ctx.units?.get?.(n), k = (time - f.at) / f.ms;
      if (!unit || k >= 1) { if (unit) unit.tilt = null; tumbling.delete(n); continue; }
      if (!f.axis) {
        const v = Math.hypot(unit.vx || 0, unit.vz || 0);
        if (v > 1) f.axis = [unit.vz / v, -unit.vx / v]; else if (k > 0.3) f.axis = [1, 0]; else continue;
      }
      unit.tilt = { x: f.axis[0], z: f.axis[1], a: f.turns * Math.PI * 2 * (1 - (1 - k) ** 1.4), h: unit.def.height * 0.5 };
      if (time >= (f.puff ?? 0)) { f.puff = time + 0.07; if (near(unit.x, unit.y, unit.z, 80)) ctx.fx?.emit('smoke', [unit.x, unit.y + unit.def.height * 0.5, unit.z], { count: 1, scale: 0.4 }); }
    }
  }

  return {
    onState(state) {
      const list = state?.structures;
      if (list && list !== structureRows) { structureRows = list; syncStructures(list); }
      if (!state && views.size) { for (const view of [...views.values()]) dropView(view); structureRows = null; primed = false; }
      const news = state?.x?.contraptions;
      if (news) for (const row of news) rows.set(row[0], row.slice(1));
    },
    onEvent(entry) {
      if (entry[0] === 'wall') { const view = entry[2] === 3 ? views.get(entry[1]) : null; if (view) destroy(view); return; }
      if (typeof entry[0] !== 'string' || !entry[0].startsWith('x_contraptions_')) return;
      events[entry[0].slice(15)]?.(...entry.slice(1));
    },
    update(dt) {
      time += dt;
      const now = serverNow();
      for (const view of views.values()) {
        if (view.gone && time >= view.gone) { dropView(view); continue; }
        view.age += dt;
        // A row counts from its own moment on: what is on screen lags a little behind what has arrived.
        const row = rows.get(view.id);
        if (row && row !== view.row && (!view.row || !Number.isFinite(now) || now >= row[1])) view.row = row;
        UPDATE[view.kind](view, dt, Number.isFinite(now) ? now : view.row?.[1] ?? 0);
        if (assembly.busy(view)) { for (const l of view.leds) l.visible = false; if (view.holds) view.holds.visible = false; }
        updateDamage(view, dt);
      }
      assembly.update(dt, time);
      updateLoads(dt);
      updateLoose(dt);
      updateTumbling();
      updateLamps();
    },
    warm(target) {
      for (const kind of Object.keys(BUILDERS)) partsOf(kind);
      readyLoads();
      lamps.setColorAt(0, _c.setHex(LAMP.green));
      target.add(new THREE.Mesh(loads[0].geometry, loadMaterial), new THREE.Mesh(lineGeometry, lineMaterial));
    },
    /** For captures and tests. */
    stats: () => ({ views: views.size, cargo: cargo.length, loose: loose.length, tumbling: tumbling.size, ...assembly.stats() }),
    dispose() {
      for (const view of [...views.values()]) dropView(view);
      for (const it of loose) if (it.fall) { it.view.material.dispose(); it.view.ball?.geometry.dispose(); } else it.material.dispose();
      loose.length = cargo.length = 0;
      tumbling.clear();
      assembly.dispose();
      for (const m of loads ?? []) { m.geometry.dispose(); m.dispose(); }
      loadMaterial?.dispose();
      for (const parts of geometries.values()) for (const g of Object.values(parts)) g.dispose();
      geometries.clear();
      lamps.geometry.dispose(); lamps.material.dispose(); lamps.dispose(); lineGeometry.dispose(); lineMaterial.dispose();
      ctx.app?.worldview?.dynamicShadows?.removeCasterRoot(group);
      group.parent?.remove(group);
    },
  };
}
