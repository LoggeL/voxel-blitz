/**
 * Everything relics put into the air or onto the ground: thrown machines, the toll's wave, rockets of the pipes, the
 * flying saw, the pot and its well. Events in, pools out; nothing here decides anything.
 */
import * as THREE from '../../../vendor/three.module.js';
import { RELICS, launchPipe, sawSpeed, steerPipe } from '../../../../../shared/invasion/extras/relics.js';
import { geo } from '../../units/kit.js';
import { buildRelic, hangChain } from './forge.js';

const ROCKETS = 60, WAVES = 4;
const FORWARD = new THREE.Vector3(0, 0, -1);
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4();
const AMBER = 0xffa23a;
/** The scale the pipes climb: a major sixth chord spread over an octave and a half. */
export const NOTES = Object.freeze([1, 1.25, 1.5, 1.6818, 2, 2.5]);

export function createFlight(ctx, forge) {
  const root = new THREE.Group();
  root.name = 'invasion-relic-flight';
  ctx.root.add(root);
  ctx.fx?.registerStyle?.('relic', { color: '#ffb347', width: 3.4, len: 4, blast: 'rocket' });
  ctx.fx?.registerStyle?.('relicChord', { color: '#ffcf70', width: 3, len: 10, blast: 'shell' });
  const materials = {
    wave: new THREE.MeshBasicMaterial({ color: 0xffb04a, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }),
    flame: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff8a2a).multiplyScalar(1.8), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
  };
  const sound = (name, at, options) => ctx.sound?.(name, at, options);

  // ---------------------------------------------------------------- thrown machines
  const tossed = new Map();
  function toss(n, vx, vy, vz) {
    const flat = Math.hypot(vx, vz), held = flat < 0.01 && Math.abs(vy) < 0.01;
    const old = tossed.get(n);
    tossed.set(n, { x: held ? 1 : vz / (flat || 1), z: held ? 0.4 : -vx / (flat || 1), a: old?.a ?? 0, spin: held ? 2.2 : 2.5 + flat * 0.32, t: 0, down: 0, dust: 0 });
  }
  function landed(n, x, y, z, speed, broken) {
    const row = tossed.get(n);
    if (row) row.down = 1e-3;
    const w = Math.min(1, speed / 26);
    ctx.fx?.emit?.('dust', [x, y + 0.2, z], { count: 3 + Math.round(w * 7), scale: 0.6 + w });
    ctx.fx?.sparks?.(x, y + 0.4, z, 5 + Math.round(w * 14), { color: AMBER, speed: 5 + w * 5 });
    if (broken) { ctx.fx?.shards?.(x, y + 0.6, z, 10 + Math.round(w * 12), 0.1); if (w > 0.4) ctx.fx?.shakeAt?.(x, y, z, 1.6); }
    sound('relicsClatter', [x, y, z], { args: [w, broken], gain: 0.5 + w * 0.35, ref: 8, max: 120 });
  }
  function stepTossed(dt) {
    for (const [n, row] of tossed) {
      const unit = ctx.units.get(n);
      row.t += dt;
      if (!unit || unit.die || row.t > 9 || (row.down > 0.45)) { if (unit && !unit.die) unit.tilt = null; tossed.delete(n); continue; }
      if (row.down > 0 || row.t > 6.5) {
        // Down: over the short way to its feet, with a wobble.
        row.down += dt;
        const k = Math.min(1, row.down / 0.4), rest = Math.atan2(Math.sin(row.a), Math.cos(row.a));
        unit.tilt = { x: row.x, z: row.z, a: rest * (1 - k) ** 2 + Math.sin(k * 9) * 0.12 * (1 - k), h: unit.def.height * 0.5 * (1 - k) };
        continue;
      }
      row.a += row.spin * dt;
      unit.tilt ??= { x: 0, z: 0, a: 0, h: 0 };
      unit.tilt.x = row.x; unit.tilt.z = row.z; unit.tilt.a = row.a; unit.tilt.h = unit.def.height * 0.5 * Math.min(1, row.t * 5);
      row.dust -= dt;
      if (row.dust <= 0 && row.spin > 6) { row.dust = 0.07; ctx.fx?.emit?.('smoke', [unit.x, unit.y + unit.def.height * 0.5, unit.z], { count: 1, scale: 0.4 }); }
    }
  }

  // ---------------------------------------------------------------- the toll
  const wall = (() => {
    const geometry = new THREE.CylinderGeometry(1, 0.94, 1, 72, 5, true);
    geometry.translate(0, 0.5, 0);
    const position = geometry.getAttribute('position'), color = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) color.fill((1 - position.getY(i)) ** 2.4, i * 3, i * 3 + 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    return geometry;
  })();
  const waves = Array.from({ length: WAVES }, () => {
    const rings = [0, 1].map(() => { const mesh = new THREE.Mesh(wall, materials.wave.clone()); mesh.userData.noShadow = true; mesh.renderOrder = 4; mesh.visible = false; root.add(mesh); return mesh; });
    return { rings, t: 9, x: 0, y: 0, z: 0, dust: 0 };
  });
  function toll(x, y, z) {
    const w = waves.reduce((a, b) => (a.t > b.t ? a : b));
    Object.assign(w, { t: 0, x, y, z, dust: 0 });
    ctx.fx?.emit?.('dust', [x, y + 0.3, z], { count: 14, scale: 1.7 });
    ctx.fx?.shards?.(x, y + 0.2, z, 12, 0.08);
    ctx.fx?.sparks?.(x, y + 0.25, z, 22, { color: 0xffc061, speed: 9 });
    ctx.fx?.shakeAt?.(x, y, z, 5);
    ctx.units?.kick?.(x, y, z, 9, 6);
    sound('relicsToll', [x, y + 0.5, z], { gain: 1, ref: 16, max: 220, priority: 1 });
  }
  function stepWaves(dt) {
    const T = RELICS.clapper.toll;
    for (const w of waves) {
      if (w.t > 1.2) { if (w.rings[0].visible) for (const ring of w.rings) ring.visible = false; continue; }
      w.t += dt;
      const r = Math.min(T.radius * 1.12, 0.5 + T.speed * w.t), k = r / T.radius;
      w.rings.forEach((ring, i) => {
        const rr = Math.max(0.1, r * (i ? 0.72 : 1)), fade = Math.max(0, 1 - w.t / (i ? 0.75 : 0.62));
        ring.visible = fade > 0;
        ring.position.set(w.x, w.y - 0.15, w.z);
        ring.scale.set(rr, (i ? 0.9 : 2.1) * (1 - 0.55 * k) + 0.25, rr);
        ring.material.opacity = fade * (i ? 0.5 : 0.95);
      });
      // Earth jumps where the front passes.
      w.dust -= dt;
      if (r < T.radius && w.dust <= 0) {
        w.dust = 0.035;
        for (let i = 0; i < 6; i++) {
          const a = Math.random() * Math.PI * 2, x = w.x + Math.cos(a) * r, z = w.z + Math.sin(a) * r;
          ctx.fx?.emit?.('dust', [x, (ctx.groundAt?.(x, w.y + 1, z) ?? w.y) + 0.15, z], { count: 1, scale: 0.9 });
        }
      }
    }
  }

  // ---------------------------------------------------------------- the pipes
  const shell = forge.solid('pipeRocket', () => rocketParts());
  const bodies = new THREE.InstancedMesh(shell.geometry, forge.material, ROCKETS);
  const flames = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), materials.flame, ROCKETS);
  for (const mesh of [bodies, flames]) { mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.userData.noShadow = true; root.add(mesh); }
  let rockets = [];
  function volley([, , first, x, y, z, yaw, pitch, n, ...targets]) {
    for (let i = 0; i < n && rockets.length < ROCKETS; i++) {
      const r = launchPipe({ x, y, z, px: x, py: y, pz: z, id: first + i, note: i, target: targets[i] ?? 0, trail: 0 }, i, n, yaw, pitch);
      rockets.push(r);
      ctx.fx?.sparks?.(x + r.dx, y + r.dy, z + r.dz, 4, { color: AMBER, speed: 6 });
    }
    ctx.fx?.emit?.('smoke', [x, y, z], { count: 2 + n, scale: 0.8 });
  }
  function pop(id, x, y, z, note) {
    rockets = rockets.filter(r => r.id !== id);
    ctx.fx?.explosion?.(x, y, z, 2.6, 'relic');
    sound('relicsPop', [x, y, z], { args: [NOTES[note] ?? 1], gain: 0.8, ref: 12, max: 170 });
  }
  function chord(x, y, z) {
    ctx.fx?.explosion?.(x, y, z, 6.5, 'relicChord');
    ctx.fx?.shards?.(x, y + 1, z, 20, 0.11);
    ctx.units?.kick?.(x, y, z, 8, 7);
    sound('relicsChord', [x, y, z], { gain: 1, ref: 20, max: 260, priority: 1 });
  }
  function stepRockets(dt) {
    let n = 0;
    if (rockets.length) {
      rockets = rockets.filter(r => r.age * 1000 < RELICS.organ.rocket.lifeMs + 400);
      for (const r of rockets) {
        const unit = r.target ? ctx.units.get(r.target) : null, live = unit && !unit.die && unit.present;
        steerPipe(r, live ? unit.x : undefined, live ? unit.y + unit.def.height * 0.55 : 0, live ? unit.z : 0, Math.min(dt, 0.05));
        _d.set(r.dx, r.dy, r.dz);
        _q.setFromUnitVectors(FORWARD, _d);
        bodies.setMatrixAt(n, _m.compose(_v.set(r.x, r.y, r.z), _q, _s.set(1, 1, 1)));
        const f = 0.12 + Math.random() * 0.05;
        flames.setMatrixAt(n++, _m.compose(_v.set(r.x - r.dx * 0.42, r.y - r.dy * 0.42, r.z - r.dz * 0.42), _q, _s.set(f, f, f * 3.4)));
        r.trail -= dt;
        if (r.trail <= 0) {
          r.trail = 0.035;
          ctx.fx?.tracer?.([r.px, r.py, r.pz], [r.x, r.y, r.z], 'relic', { flash: false });
          ctx.fx?.emit?.('smoke', [r.x - r.dx * 0.5, r.y - r.dy * 0.5, r.z - r.dz * 0.5], { count: 1, scale: 0.42 });
          r.px = r.x; r.py = r.y; r.pz = r.z;
        }
      }
      bodies.instanceMatrix.needsUpdate = flames.instanceMatrix.needsUpdate = true;
    }
    bodies.count = flames.count = n;
    bodies.visible = flames.visible = n > 0;
  }

  // ---------------------------------------------------------------- the saw
  const saws = new Map();
  /** Where a carrier's hands are; null when that soldier is not to be seen. */
  function handsOf(id, out) {
    if (id === String(ctx.selfId)) {
      const eye = ctx.camera?.position;
      return eye ? out.set(eye.x, eye.y - 0.25, eye.z) : null;
    }
    const row = ctx.players?.find(p => String(p?.id) === id);
    return Number.isFinite(row?.x) ? out.set(row.x, row.y + 1.3, row.z) : null;
  }
  function saw(id, x, y, z, dx, dy, dz, level) {
    let row = saws.get(id);
    if (!row) {
      const relic = buildRelic('saw', forge), trail = [];
      relic.hold.visible = false;
      relic.root.scale.setScalar(1.25);
      root.add(relic.root);
      saws.set(id, row = { id, relic, trail });
    }
    Object.assign(row, { x, y, z, dx, dy, dz, px: x, py: y, pz: z, level, back: false, t: 0, spin: 0, spark: 0, on: true });
    row.relic.root.visible = true;
    row.relic.set(1.3 + level * 0.25);
  }
  function ping(id, x, y, z, dx, dy, dz, what) {
    const row = saws.get(id);
    // Small corrections are taken up on the way, a bounce is where it is.
    if (row?.on) { Object.assign(row, { x, y, z, dx, dy, dz }); row.back ||= what === 3; row.t = 0; }
    if (what === 3) return;
    const at = [x, y, z];
    ctx.fx?.sparks?.(x, y, z, what === 1 ? 26 : 14, { color: what === 0 ? 0xffd9a0 : AMBER, speed: what === 1 ? 11 : 8, life: 0.45 });
    if (what === 1) { ctx.fx?.plates?.(x, y, z, { count: 3, size: 0.18 }); ctx.fx?.shakeAt?.(x, y, z, 1.5); }
    if (what === 2) ctx.fx?.shards?.(x, y, z, 14, 0.1);
    if (what === 0) ctx.fx?.emit?.('dust', at, { count: 3, scale: 0.6 });
    sound('relicsPing', at, { args: [what, row?.level ?? 0], gain: 0.75, ref: 10, max: 150 });
  }
  function stepSaws(dt) {
    for (const row of saws.values()) {
      if (!row.on) continue;
      row.t += dt;
      if (row.t > 4) { row.on = false; row.relic.root.visible = false; continue; }
      const speed = sawSpeed(row.level) * (row.back ? 1.12 : 1);
      if (row.back && handsOf(row.id, _v)) {
        const x = _v.x - row.x, y = _v.y - row.y, z = _v.z - row.z, d = Math.hypot(x, y, z) || 1;
        row.dx = x / d; row.dy = y / d; row.dz = z / d;
        if (d < 1) continue;
      }
      row.x += row.dx * speed * dt; row.y += row.dy * speed * dt; row.z += row.dz * speed * dt;
      row.spin += dt * (26 + row.level * 5);
      const o = row.relic.root;
      o.position.set(row.x, row.y, row.z);
      // Flat like a thrown plate, banked a little into its way.
      _d.set(row.dx * 0.22, 1, row.dz * 0.22).normalize();
      o.quaternion.setFromUnitVectors(_v.set(0, 0, 1), _d);
      row.relic.rotor.rotation.z = -row.spin;
      row.spark -= dt;
      if (row.spark <= 0) {
        row.spark = 0.03;
        ctx.fx?.tracer?.([row.px, row.py, row.pz], [row.x, row.y, row.z], 'relic', { flash: false });
        ctx.fx?.emit?.('ember', [row.x, row.y, row.z], { count: 1, scale: 0.4 });
        row.px = row.x; row.py = row.y; row.pz = row.z;
      }
    }
  }
  function endSaw(id) { const row = saws.get(id); if (row) { row.on = false; row.relic.root.visible = false; } }

  // ---------------------------------------------------------------- the pot and its well
  const pots = new Map();
  const orbs = { rings: [new THREE.TorusGeometry(1, 0.035, 6, 56), new THREE.TorusGeometry(1, 0.02, 6, 56)] };
  function potOf(id) {
    let row = pots.get(id);
    if (row) return row;
    const relic = buildRelic('censer', forge), well = new THREE.Group();
    relic.ring.visible = false;
    relic.root.scale.setScalar(1.5);
    relic.root.remove(relic.chain);
    root.add(relic.chain);
    const halo = [0, 1, 2].map(i => { const mesh = new THREE.Mesh(orbs.rings[i & 1], materials.flame); mesh.userData.noShadow = true; well.add(mesh); return mesh; });
    root.add(relic.root, well);
    pots.set(id, row = { id, relic, well, halo, mode: '', t: 0 });
    return row;
  }
  function lob(id, x, y, z, vx, vy, vz) {
    const row = potOf(id);
    Object.assign(row, { mode: 'fly', t: 0, x, y, z, vx, vy, vz });
    row.relic.root.visible = row.relic.chain.visible = true;
    row.well.visible = false;
    row.relic.set(1.8);
  }
  function well(id, x, y, z, ms) {
    const row = potOf(id);
    Object.assign(row, { mode: 'well', t: 0, x, y, z, ms });
    row.relic.root.visible = row.relic.chain.visible = row.well.visible = true;
    row.relic.set(2.6);
    ctx.fx?.sparks?.(x, y, z, 24, { color: AMBER, speed: 8 });
    sound('relicsWell', [x, y, z], { args: [ms / 1000], gain: 0.95, ref: 14, max: 180, priority: 1 });
  }
  function crush(id, x, y, z, held, share) {
    const row = pots.get(id);
    if (row) Object.assign(row, { mode: 'home', t: 0 }, row.mode ? {} : { x, y, z });
    if (row) row.well.visible = false;
    ctx.fx?.explosion?.(x, y, z, 3 + 3 * share, 'relicChord');
    ctx.fx?.shards?.(x, y, z, 10 + held * 2, 0.11);
    ctx.fx?.sparks?.(x, y, z, 30, { color: 0xffc061, speed: 14, life: 0.6 });
    ctx.units?.kick?.(x, y, z, 8, 8);
    sound('relicsCrush', [x, y, z], { args: [share], gain: 1, ref: 18, max: 240, priority: 1 });
  }
  function stepPots(dt) {
    for (const row of pots.values()) {
      if (!row.mode) continue;
      row.t += dt;
      const o = row.relic.root, from = handsOf(row.id, _v) ? _d.copy(_v) : _d.set(row.x, row.y, row.z);
      if (row.mode === 'fly') {
        row.vy -= RELICS.censer.gravity * dt;
        row.x += row.vx * dt; row.y += row.vy * dt; row.z += row.vz * dt;
        o.rotation.x += dt * 9;
        ctx.fx?.emit?.('ember', [row.x, row.y, row.z], { count: 1, scale: 0.5 });
        if (row.t > 2.2) row.mode = 'home';
      } else if (row.mode === 'well') {
        const life = row.t * 1000 / row.ms, open = Math.min(1, row.t * 4), tight = 1 - 0.35 * life;
        o.rotation.set(0, row.t * (4 + 14 * life), 0.12 * Math.sin(row.t * 9));
        row.well.position.set(row.x, row.y, row.z);
        const beat = 1 + 0.06 * Math.sin(row.t * (18 + 22 * life));
        row.halo.forEach((ring, i) => {
          ring.scale.setScalar((1.25 + i * 0.75) * open * tight * beat);
          ring.rotation.set(1.2 + i * 0.7 + row.t * (0.9 + i * 0.6), row.t * (1.6 - i * 0.7), 0);
        });
        row.spark = (row.spark ?? 0) - dt;
        if (row.spark <= 0) {
          // Dust and embers go in, not out.
          row.spark = 0.03;
          const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * 6, x = row.x + Math.cos(a) * r, z = row.z + Math.sin(a) * r, y = (ctx.groundAt?.(x, row.y, z) ?? row.y - 2) + 0.2;
          ctx.fx?.tracer?.([x, y, z], [x + (row.x - x) * 0.35, y + (row.y - y) * 0.35, z + (row.z - z) * 0.35], 'relic', { flash: false });
          ctx.fx?.emit?.('dust', [x, y, z], { count: 1, scale: 0.7 });
        }
        if (life > 1.6) { row.mode = 'home'; row.well.visible = false; }
      } else {
        const x = from.x - row.x, y = from.y - row.y, z = from.z - row.z, d = Math.hypot(x, y, z) || 1, v = Math.min(d, (16 + row.t * 60) * dt);
        row.x += x / d * v; row.y += y / d * v; row.z += z / d * v;
        o.rotation.x -= dt * 12;
        if (d < 1.2) { row.mode = ''; o.visible = row.relic.chain.visible = row.well.visible = false; continue; }
      }
      o.position.set(row.x, row.y, row.z);
      // The chain runs back to whoever threw it, for as far as one can believe it does.
      const own = row.id === String(ctx.selfId);
      row.relic.chain.visible = !own;
      if (!own) hangChain(row.relic.chain, row.x, row.y + 0.3, row.z, from.x, from.y, from.z, 0.4);
    }
  }

  return {
    tossed, toss, landed, toll, volley, pop, chord, saw, ping, endSaw, lob, well, crush, handsOf,
    busy: () => tossed.size > 0 || rockets.length > 0 || bodies.count > 0 || [...saws.values()].some(s => s.on) || [...pots.values()].some(p => p.mode) || waves.some(w => w.rings[0].visible || w.t < 1.2),
    /** Where the pot of a carrier is while it is out, else null. */
    tether(id) { const row = pots.get(id); return row?.mode ? row : null; },
    sawOf: id => { const row = saws.get(id); return row?.on ? row : null; },
    update(dt) {
      stepTossed(dt);
      stepWaves(dt);
      stepRockets(dt);
      stepSaws(dt);
      stepPots(dt);
    },
    dispose() {
      for (const [n] of tossed) { const unit = ctx.units?.get(n); if (unit) unit.tilt = null; }
      for (const row of saws.values()) row.relic.dispose();
      for (const row of pots.values()) { row.relic.chain.dispose(); row.relic.dispose(); }
      for (const w of waves) for (const ring of w.rings) ring.material.dispose();
      wall.dispose();
      for (const geometry of [...orbs.rings, flames.geometry]) geometry.dispose();
      bodies.dispose(); flames.dispose();
      for (const material of Object.values(materials)) material.dispose();
      root.parent?.remove(root);
    },
  };
}

/** A pipe's rocket: a small stopped pipe with fins. */
function rocketParts() {
  const list = [geo.cyl(0.055, 0.5, { axis: 'z', mat: 'brass', seg: 12, bevel: 0.012 }), geo.cone(0.056, 0.16, { at: [0, 0, -0.33], rot: [-Math.PI / 2, 0, 0], mat: 'ceramic' }),
    geo.torus(0.057, 0.008, { axis: 'z', at: [0, 0, -0.2], mat: 'steel', seg: 14 }), geo.cyl(0.04, 0.02, { axis: 'z', at: [0, 0, 0.26], mat: 'flame', seg: 10 })];
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4; list.push(geo.box(0.012, 0.09, 0.12, { at: [Math.cos(a) * 0.075, Math.sin(a) * 0.075, 0.19], rot: [0, 0, a - Math.PI / 2], mat: 'steel', bevel: 0.003 })); }
  return list;
}
