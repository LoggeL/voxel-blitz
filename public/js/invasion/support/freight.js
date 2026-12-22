/**
 * FREIGHT 404 presentation: rails unrolling across the field between two tunnel mouths (`sup_rails`), a departure board
 * that says how late it is (`sup_late`), the train itself (its place follows from the departure time, `active` rows),
 * machines slapped aside (`sup_slap`) and, when a giant stands on the line, the pile-up (`sup_derail`).
 * The train is cut off at the two mouths by the clip planes of its material (forge.js).
 */
import * as THREE from '../../vendor/three.module.js';
import { FREIGHT, freightLength } from '../../../../shared/invasion/extras/calls.js';
import { clamp01, mesh, smooth } from './kit.js';
import { createFinish, hash, instanced } from './forge.js';
import { boxCarGeometry, createBoard, createNumber, engineGeometry, mouthGeometry, portalGeometry, shellCarGeometry, tankCarGeometry, trackGeometry, trestleGeometry } from './freight-models.js';

const PIECE = 2, UNROLL = 1.7, ROLL_UP = 0.4, PILE = 0.26, PITCH = FREIGHT.carLength + FREIGHT.gap;
const CARS = ['box', 'tank', 'shells', 'tank', 'box'];

const CONE_VERTEX = 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { vUv = uv; vN = normalize( normalMatrix * normal ); vec4 mv = modelViewMatrix * vec4( position, 1.0 ); vV = - mv.xyz; gl_Position = projectionMatrix * mv; }';
const CONE_FRAGMENT = 'uniform float power; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { float f = pow( abs( dot( normalize( vN ), normalize( vV ) ) ), 1.6 ); gl_FragColor = vec4( 1.0, 0.86, 0.6, f * pow( max( 0.0, 1.0 - vUv.y ), 1.6 ) * power ); }';

export function createFreights(ctx, root, materials) {
  const runs = new Map(), done = new Set();
  let shapes = null;
  function shape() {
    if (shapes) return shapes;
    const cone = new THREE.CylinderGeometry(4.6, 0.4, 34, 22, 1, true).translate(0, 17, 0).rotateX(-Math.PI / 2);
    return (shapes = { engine: engineGeometry(), box: boxCarGeometry(), tank: tankCarGeometry(), shells: shellCarGeometry(), track: trackGeometry(), trestle: trestleGeometry(),
      portal: portalGeometry(), mouth: mouthGeometry(), sign: new THREE.PlaneGeometry(4.6, 1.34).rotateY(Math.PI), number: new THREE.PlaneGeometry(1.7, 0.85), cone,
      numbers: createNumber() });
  }
  const coneMaterial = () => new THREE.ShaderMaterial({ uniforms: { power: { value: 0 } }, vertexShader: CONE_VERTEX, fragmentShader: CONE_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const dummy = new THREE.Object3D();
  dummy.rotation.order = 'YXZ';

  const railAt = (run, k) => {
    const s = Math.max(0, Math.min(run.heights.length - 1.001, k / FREIGHT.step)), i = Math.floor(s);
    return run.heights[i] + (run.heights[i + 1] - run.heights[i]) * (s - i);
  };
  const at = (run, k, side = 0) => [run.x0 + run.dx * k - run.dz * side, run.z0 + run.dz * k + run.dx * side];

  function build(serial, x0, z0, x1, z1, heights, depart, now) {
    if (runs.has(serial) || done.has(serial) || !Array.isArray(heights) || heights.length < 2) return null;
    const s = shape(), length = Math.hypot(x1 - x0, z1 - z0) || 1, dx = (x1 - x0) / length, dz = (z1 - z0) / length, yaw = Math.atan2(-dx, -dz);
    const group = new THREE.Group();
    group.name = 'invasion-freight';
    const finish = createFinish();
    finish.userData.clip[0].set(dx, 0, dz, -(dx * x0 + dz * z0));
    finish.userData.clip[1].set(-dx, 0, -dz, dx * x1 + dz * z1);
    const paint = new THREE.MeshStandardMaterial({ map: s.numbers, transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 });
    const n = Math.round(length / PIECE), track = instanced(s.track, materials.finish, n), legs = instanced(s.trestle, materials.finish, n);
    const cars = CARS.map(kind => mesh(s[kind], finish));
    const engine = new THREE.Group(), cone = mesh(s.cone, coneMaterial(), false);
    cone.position.set(0, 3, -4.9);
    cone.rotation.x = -0.05;
    cone.renderOrder = 5;
    engine.add(mesh(s.engine, finish), cone);
    for (const side of [-1, 1]) { const plate = mesh(s.number, paint, false); plate.position.set(side * 1.53, 2.35, 2.75); plate.rotation.y = side * Math.PI / 2; engine.add(plate); }
    for (const o of [engine, ...cars]) { o.rotation.order = 'YXZ'; o.visible = false; }
    const board = createBoard(), signMat = new THREE.MeshBasicMaterial({ map: board.texture, toneMapped: false });
    const black = new THREE.MeshBasicMaterial({ color: 0x020203, fog: false, side: THREE.DoubleSide });
    const mouths = [[x0, z0, heights[0], yaw], [x1, z1, heights[heights.length - 1], yaw + Math.PI]].map(([x, z, y, turn], i) => {
      const g = new THREE.Group(), hole = mesh(s.mouth, black, false);
      hole.position.z = 0.02;
      g.add(mesh(s.portal, materials.finish), hole);
      if (!i) { const sign = mesh(s.sign, signMat, false); sign.position.set(0, 7.5, 0.16); g.add(sign); }
      g.position.set(x, y, z);
      g.rotation.y = turn;
      return g;
    });
    group.add(track, legs, engine, ...cars, ...mouths);
    group.traverse(o => { o.frustumCulled = false; });
    root.add(group);
    const ground = Array.from({ length: n }, (_, i) => { const [x, z] = at({ x0, z0, dx, dz }, (i + 0.5) * PIECE); return ctx.groundAt ? ctx.groundAt(x, heights[Math.min(heights.length - 1, Math.floor(i / 2))] + 1, z) : 0; });
    const run = { serial, group, track, legs, engine, cars, cone, mouths, board, x0, z0, dx, dz, length, yaw, heights, ground, n, t0: now, depart, late: 0, derail: 0, derailK: 0, blown: 0, horn: false,
      seen: now, confirmed: false, still: -1, own: [finish, paint, signMat, black, cone.material, board.texture] };
    board.show('ON TIME', '#7de08a');
    runs.set(serial, run);
    return run;
  }

  function remove(serial) {
    const run = runs.get(serial);
    if (!run) return;
    runs.delete(serial);
    root.remove(run.group);
    run.track.dispose(); run.legs.dispose();
    for (const thing of run.own) thing.dispose();
  }

  /** Put a car with its middle at `k` metres of the line; ends rest on the rails there. */
  function seat(run, o, k, now, i) {
    const a = railAt(run, k + 3.1), b = railAt(run, k - 3.1), [x, z] = at(run, k);
    o.position.set(x, (a + b) / 2 + 0.02 + Math.abs(Math.sin(now * 23 + i * 1.9)) * 0.045, z);
    o.rotation.set(Math.atan2(a - b, 6.2), run.yaw, Math.sin(now * 17 + i * 2.3) * 0.012);
  }

  function rails(run, now, tail) {
    // Unrolls from the first mouth to the second, and is rolled up again behind the train.
    const t = now - run.t0, laid = clamp01(t / (UNROLL + 0.4)), gone = run.derail ? (now - run.derail - 2.2) * 60 : tail - 4;
    const state = laid >= 1 && gone <= 0 ? 0 : 1;
    if (!state && run.still === 0) return;
    run.still = state;
    for (let i = 0; i < run.n; i++) {
      const k = i * PIECE, y0 = railAt(run, k), y1 = railAt(run, k + PIECE), [x, z] = at(run, k);
      const open = smooth((t - i / run.n * UNROLL) / 0.35), shut = smooth((gone - k) / (ROLL_UP * 34));
      const show = open * (1 - shut);
      dummy.position.set(x, y0 + (1 - open) * 0.2, z);
      dummy.rotation.set(Math.atan2(y1 - y0, PIECE) + (1 - open) * 2.7 - shut * 2.4, run.yaw, 0);
      dummy.scale.setScalar(show < 0.02 ? 0 : 0.6 + 0.4 * show);
      dummy.updateMatrix();
      run.track.setMatrixAt(i, dummy.matrix);
      const drop = (y0 + y1) / 2 - run.ground[i] - 0.15;
      dummy.position.y = (y0 + y1) / 2 - 0.12;
      dummy.rotation.set(0, run.yaw, 0);
      dummy.scale.set(show < 0.02 || drop < 0.35 ? 0 : 1, Math.max(0.01, drop * show), show < 0.02 || drop < 0.35 ? 0 : 1);
      dummy.updateMatrix();
      run.legs.setMatrixAt(i, dummy.matrix);
    }
    run.track.instanceMatrix.needsUpdate = run.legs.instanceMatrix.needsUpdate = true;
    if (laid < 1 && hash(Math.floor(now * 30)) < 0.6) {
      const [x, z] = at(run, clamp01(t / UNROLL) * run.length);
      ctx.fx?.emit?.('dust', [x, railAt(run, clamp01(t / UNROLL) * run.length) + 0.3, z], { count: 3, scale: 1.1 });
    }
  }

  function pileUp(run, now) {
    const t = now - run.derail, [ex, ez] = at(run, run.derailK - 4.7, 0.9), ey = railAt(run, run.derailK - 4.7), k = smooth(t / 0.3), fx = ctx.fx;
    const end = run.cars.length * PILE + 0.35;
    run.engine.visible = t < end;
    run.engine.position.set(ex, ey + 0.9 * k, ez);
    run.engine.rotation.set(0.34 * k, run.yaw + 0.16 * k, 0.13 * k);
    run.cone.material.uniforms.power.value = t < 0.3 ? 0.4 : 0;
    run.cars.forEach((car, i) => {
      const out = i % 2 ? 1 : -1, goal = run.derailK - 9 - i * 4.2, from = run.derailK - PITCH * (i + 1) - 4.7, m = smooth((t + 0.12 - i * PILE * 0.7) / 0.4);
      const s = from + (goal - from) * m, [x, z] = at(run, s, out * 2.6 * m);
      car.visible = t < (i + 1) * PILE + 0.12 && s > 0;
      car.position.set(x, railAt(run, s) + Math.sin(m * Math.PI) * 2.2 + 0.4 * m, z);
      car.rotation.set(0.12 * m * out, run.yaw + out * (0.75 + i * 0.1) * m, out * 0.42 * m);
    });
    while (run.blown < run.cars.length && t > (run.blown + 1) * PILE) {
      const i = run.blown++, [x, z] = at(run, Math.max(0, run.derailK - 3 - i * 4.2), i % 2 ? 3.4 : -3.4), y = railAt(run, Math.max(0, run.derailK - 3 - i * 4.2));
      for (let j = 0; j < 2; j++) fx?.plates?.(x, y + 1 + j * 1.5, z, { count: 12, size: 1, force: 2.1, up: 1.4, soot: 0.5 });
      fx?.emit?.('fire', [x, y + 1.5, z], { count: 26, scale: 3.2 });
      fx?.emit?.('smokeColumn', [x, y + 1.5, z], { count: 4, scale: 0.8 });
    }
    if (t >= end && !run.finished) {
      run.finished = true;
      fx?.explosion?.(ex, ey + 2, ez, 9, 'freight');
      for (let j = 0; j < 4; j++) fx?.plates?.(ex, ey + 1 + j, ez, { count: 14, size: 1.1, force: 2.5, up: 1.6, soot: 0.4 });
      fx?.emit?.('debris', [ex, ey + 2, ez], { count: 50, scale: 2, speed: 1.6 });
    }
  }

  return {
    lay([, serial, x0, z0, x1, z1, ms, heights], now) { build(serial, x0, z0, x1, z1, heights, now + ms / 1000, now); },
    late([, serial, ms]) {
      const run = runs.get(serial);
      if (!run || run.late) return;
      run.late = ms / 1000;
      run.depart += run.late;
      run.board.show('DELAYED', '#ff6a4a');
    },
    slap([, , n, x, y, z, heavy]) {
      ctx.fx?.sparks?.(x, y, z, heavy ? 30 : 16, { speed: 12, size: 1.2, life: 0.5 });
      ctx.fx?.plates?.(x, y, z, { count: heavy ? 7 : 4, size: heavy ? 0.6 : 0.35, force: 1.7, up: 1.3 });
      ctx.fx?.shakeAt?.(x, y, z, heavy ? 7 : 3);
    },
    derailed([, serial, k], now) {
      const run = runs.get(serial);
      if (!run || run.derail) return;
      run.derail = now;
      run.derailK = k;
      const [x, z] = at(run, k), y = railAt(run, k);
      ctx.fx?.sparks?.(x, y + 2, z, 60, { speed: 18, size: 1.6, life: 0.9 });
      ctx.fx?.shakeAt?.(x, y, z, 18);
    },
    sync(rows, now, serverNow) {
      if (!Number.isFinite(serverNow)) return;
      for (const [serial, x0, z0, x1, z1, departAt, derailAt, derailK, heights] of rows ?? []) {
        const depart = now + (departAt - serverNow) / 1000;
        let run = runs.get(serial);
        if (!run) { run = build(serial, x0, z0, x1, z1, heights, depart, now); if (!run) continue; run.t0 = now - 9; }
        run.confirmed = true;
        run.seen = now;
        if (Math.abs(run.depart - depart) > 0.15) run.depart = depart;
        if (derailAt && !run.derail) { run.derail = now - Math.max(0, (serverNow - derailAt) / 1000); run.derailK = derailK; }
      }
    },
    update(now) {
      for (const [serial, run] of runs) {
        const t = now - run.depart, head = t * FREIGHT.speed, tail = head - freightLength;
        const over = run.derail ? now - run.derail > 5 : tail > run.length + 60;
        if (over || now - run.t0 > 40) { remove(serial); done.add(serial); continue; }
        rails(run, now, Math.max(0, tail));
        const up = smooth((now - run.t0) / 0.7), leaving = smooth(((run.derail ? (now - run.derail - 3) * 34 : tail - run.length) - 4) / 34);
        run.mouths.forEach((m, i) => { m.position.y = run.heights[i ? run.heights.length - 1 : 0] - 8.6 * (1 - up) - 8.6 * leaving; m.visible = up > 0.01 && leaving < 0.99; });
        if (run.derail) { pileUp(run, now); continue; }
        // It shows itself in the mouth before it moves.
        const near = clamp01(1 + t / 1.6);
        run.engine.visible = head > -14 && tail < run.length - 0;
        run.cone.material.uniforms.power.value = head > run.length - 12 ? 0 : 0.42 * near * near;
        seat(run, run.engine, head - 4.7, now, 0);
        run.cone.visible = head > 2;
        run.cars.forEach((car, i) => {
          const s = head - 4.7 - PITCH * (i + 1);
          car.visible = s > -6 && s < run.length + 6;
          if (car.visible) seat(run, car, s, now, i + 1);
        });
        const fx = ctx.fx, [mx, mz] = at(run, 0.5), my = run.heights[0];
        if (t < 0 && t > -1.8) { fx?.emit?.('smoke', [mx, my + 4, mz], { count: 1, scale: 1.1, dir: [run.dx, 0.3, run.dz] }); if (hash(Math.floor(now * 18)) < 0.4) fx?.emit?.('muzzle', [mx, my + 3, mz], { count: 1, scale: 2.4 * near }); }
        if (head > 0 && tail < run.length) {
          const s = Math.min(run.length, head) - 3.2, [x, z] = at(run, s), y = railAt(run, s);
          if (head < run.length + 4) fx?.emit?.('smokeColumn', [x, y + 4.9, z], { count: 2, scale: 0.55, speed: 1.6 });
          const w = Math.max(1, Math.min(run.length - 1, tail + hash(Math.floor(now * 60)) * (head - tail))), side = hash(Math.floor(now * 61)) < 0.5 ? -1 : 1, [sx, sz] = at(run, w, side);
          fx?.emit?.('spark', [sx, railAt(run, w) + 0.25, sz], { count: 7, dir: [-run.dx, 0.35, -run.dz], scale: 1.3 });
          fx?.emit?.('dust', [sx, railAt(run, w) + 0.3, sz], { count: 2, scale: 1.7, speed: 2 });
          const eye = ctx.camera?.position;
          if (eye) {
            const k = Math.max(tail, Math.min(head, (eye.x - run.x0) * run.dx + (eye.z - run.z0) * run.dz)), [cx, cz] = at(run, k), d = Math.hypot(eye.x - cx, eye.z - cz);
            if (d < 45) fx?.shake?.(0.02 * (1 - d / 45));
          }
        }
      }
    },
    warm(group) {
      const s = shape(), finish = createFinish();
      group.add(mesh(s.box, finish), instanced(s.track, materials.finish, 1), mesh(s.cone, coneMaterial(), false));
    },
    clear() { for (const serial of [...runs.keys()]) remove(serial); done.clear(); },
    count: () => runs.size,
    dispose() {
      this.clear();
      if (shapes) for (const thing of Object.values(shapes)) thing.dispose();
      shapes = null;
    },
  };
}
