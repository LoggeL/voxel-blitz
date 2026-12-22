// Extra 'strider', client side: riding the REFECTORY (deck.js), the markers for whoever wants up there or is up there,
// the kitchen that comes down after the burst, and the wreck that stays. The walking model is units/models/refectory.js.
//
//   state.x.strider  { n: unit, l: ladders, h: hatch open, v: valve %, r: soldiers aboard, w: [x, y, z, yaw] wreck }
//   ['x_strider_blow', how, player id]      1 hatch, 2 valve: somebody set the boiler off
//   ['x_strider_hatch', x, y, z]            a grenade fell in
import { unitDef } from '../../../../../shared/invasion/units/index.js';
import { BODY, BOILER, HATCH, LADDER, REFECTORY_ID, STRIDER_DECK, VALVE } from '../../../../../shared/invasion/extras/strider.js';
import { deckToWorld } from '../../../../../shared/moving-deck.js';
import { kit } from '../../units/kit.js';
import { buildBay, buildPot, buildWreck } from '../../units/models/refectory-build.js';
import { createRide } from './deck.js';
import { createMarkers } from './markers.js';

const POTS = 34, BAYS = 12, SETTLE_S = 1.1;

export function create(ctx) {
  const { THREE } = ctx, ride = createRide(ctx), random = ctx.random ?? Math.random;
  const markers = createMarkers(), entries = [], point = { x: 0, y: 0, z: 0 };
  let state = null, unit = null, player = null, projectiles = null, told = false, wasDown = false, valveT = 0, lastPose = null, burst = null;
  const flying = [];
  let wreck = null;

  const announce = (key, title, detail, priority, ms = 3000) => ctx.announce?.({ key: `strider:${key}`, tone: 'danger', title, detail, ms, priority });

  function hook(on) {
    const p = on ? ctx.player : null, q = on ? ctx.effects?.projectiles ?? null : null;
    if (player !== p) { if (player?.deckRide === ride) player.deckRide = null; if (p) p.deckRide = ride; player = p; }
    if (projectiles !== q) { if (projectiles?.deckHolds === ride.holds) projectiles.deckHolds = null; if (q) q.deckHolds = ride.holds; projectiles = q; }
  }

  /** One static piece on the units' own material, so it lights, fogs and glows like them: one draw call. */
  function piece(geometry, count, glow, scorch) {
    const fx = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) { fx[i * 4 + 1] = glow; fx[i * 4 + 3] = scorch; }
    geometry.setAttribute('instanceFx', new THREE.InstancedBufferAttribute(fx, 4));
    const mesh = new THREE.InstancedMesh(geometry, ctx.units.material, count);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    ctx.root.add(mesh);
    return mesh;
  }
  const drop = item => { if (!item) return; item.mesh.parent?.remove(item.mesh); item.mesh.geometry.dispose(); item.mesh.dispose(); };

  function setWreck(row) {
    if (wreck && row && wreck.row.every((v, i) => v === row[i])) return;
    drop(wreck);
    wreck = null;
    if (!row) return;
    const [x, y, z, yaw] = row, mesh = piece(buildWreck(kit), 1, 0.35, 0.55);
    mesh.name = 'invasion-refectory-wreck';
    mesh.position.set(x, y, z); mesh.rotation.y = yaw;
    mesh.setMatrixAt(0, new THREE.Matrix4());
    mesh.instanceMatrix.needsUpdate = true;
    // Seen going down, the front drops the last metres out of the blast; for a late joiner it just lies there.
    wreck = { row: [...row], mesh, t: burst && burst.t < 3 ? 0 : SETTLE_S, smoke: 0 };
  }

  /** The kitchen flies about, and the walls it was in. */
  function scatter(x, y, z, yaw, ground) {
    flying.splice(0).forEach(drop);
    const throwAbout = (geometry, count, spawn, scorch, life) => flying.push({ mesh: piece(geometry, count, 0, scorch), t: 0, life, ground, list: Array.from({ length: count }, (_, i) => ({ floor: null, still: false, ...spawn(i) })) });
    throwAbout(buildPot(kit), POTS, () => {
      const a = random() * Math.PI * 2, r = 4 + random() * 11, s = 0.7 + random() * 1.5;
      return { x: x + Math.cos(a) * 2, y: y + random() * 3, z: z + Math.sin(a) * 4, vx: Math.cos(a) * r, vy: 9 + random() * 15, vz: Math.sin(a) * r,
        // round pots, flat plates, tall cans
        s: [s, s * [1, 0.18, 1.7][Math.floor(random() * 3)], s], ax: random() * 6, ay: 0, az: random() * 6, wx: (random() - 0.5) * 14, wz: (random() - 0.5) * 14, lift: 0.2 };
    }, 0.15, 9);
    // Six bays a side, outwards from where they stood.
    const c = Math.cos(yaw), n = Math.sin(yaw);
    throwAbout(buildBay(kit), BAYS, i => {
      const side = i & 1 ? 1 : -1, lx = side * 4.6, lz = ((i >> 1) - (BAYS / 2 - 1) / 2) * 2.7, out = 5 + random() * 7, s = 0.75 + random() * 0.45;
      return { x: x + lx * c + lz * n, y: y + random() * 1.5, z: z - lx * n + lz * c, vx: side * out * c + (random() - 0.5) * 4, vy: 5 + random() * 8, vz: -side * out * n + (random() - 0.5) * 4,
        s: [s, s, s], ax: 0, ay: yaw + Math.PI / 2, az: 0, wx: side * (2 + random() * 4), wz: (random() - 0.5) * 4, lift: 0.3, flat: true };
    }, 0.4, 13);
  }

  const matrix = new THREE.Matrix4(), quat = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'YXZ'), at = new THREE.Vector3(), size = new THREE.Vector3();
  function stepFlying(dt) {
    for (let f = flying.length - 1; f >= 0; f--) {
      const set = flying[f];
      set.t += dt;
      if (set.t > set.life) { drop(set); flying.splice(f, 1); continue; }
      const shrink = Math.min(1, (set.life - set.t) / 0.8);
      let moved = shrink < 1;
      for (let i = 0; i < set.list.length; i++) {
        const p = set.list[i];
        if (p.still && shrink === 1) continue;
        moved = true;
        if (!p.still) fall(p, dt, set.ground);
        matrix.compose(at.set(p.x, p.y, p.z), quat.setFromEuler(euler.set(p.ax, p.ay, p.az)), size.set(p.s[0], p.s[1], p.s[2]).multiplyScalar(shrink));
        set.mesh.setMatrixAt(i, matrix);
      }
      if (moved) set.mesh.instanceMatrix.needsUpdate = true;
    }
  }
  function fall(p, dt, ground) {
    p.vy -= 20 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.ax += p.wx * dt; p.az += p.wz * dt;
    // Once it has touched the ground a wall tips over onto its face.
    if (p.tips) { const k = Math.min(1, dt * 8); p.ax += (Math.PI / 2 - p.ax) * k; p.az -= p.az * k; }
    if (p.vy >= 0) return;
    p.floor ??= ctx.groundAt(p.x, Math.max(p.y, ground), p.z) + p.lift;
    if (p.y >= p.floor) return;
    p.y = p.floor;
    p.vx *= 0.55; p.vz *= 0.55; p.wx *= 0.5; p.wz *= 0.5;
    if (p.flat && !p.tips) { p.tips = true; p.wx = p.wz = 0; p.ax %= Math.PI * 2; p.az %= Math.PI * 2; }
    if (p.vy < -3) { p.vy *= -0.36; p.floor = null; return; }
    p.vy = 0;
    p.still = !p.tips || Math.abs(p.ax - Math.PI / 2) < 0.02;
  }

  const onDeck = (x, y, z) => deckToWorld(STRIDER_DECK, { x: unit.x, y: unit.y, z: unit.z, yaw: unit.yaw, roll: unit.lean?.roll ?? 0, pitch: unit.lean?.pitch ?? 0 }, x, y, z, point);
  const mark = (key, label, note, lx, ly, lz, extra) => { const p = onDeck(lx, ly, lz); entries.push({ key, label, note, x: p.x, y: p.y, z: p.z, ...extra }); };

  function mark3d() {
    entries.length = 0;
    const me = ctx.player, alive = ctx.self?.state === 'alive';
    if (!unit || !alive || !me?.pos || state?.n !== unit.n) return;
    const going = unit.data.boilAt !== undefined;
    if (ride.riding) {
      if (going) return;
      mark('valve', state.v > 0 ? 'VENTING' : 'BOILER VALVE', state.v > 0 ? `${state.v}%` : 'STAND HERE', VALVE.x, VALVE.y + 1.9, VALVE.z, { hp: state.v > 0 ? state.v / 100 : null });
      if (state.h) mark('hatch', 'HATCH OPEN', 'GRENADE', HATCH.x, HATCH.y + 0.7, HATCH.z);
    } else if (state.l && !going && Math.hypot(unit.x - me.pos.x, unit.z - me.pos.z) < 55) {
      const side = [-1, 1].map(s => ({ s, p: { ...onDeck(s * (LADDER.x + 0.4), LADDER.bottom + 2.4, LADDER.z) } })).filter(({ s }) => state.l >> (s < 0 ? 0 : 1) & 1)
        .sort((a, b) => Math.hypot(a.p.x - me.pos.x, a.p.z - me.pos.z) - Math.hypot(b.p.x - me.pos.x, b.p.z - me.pos.z))[0];
      if (side) entries.push({ key: 'ladder', label: 'LADDER', note: 'CLIMB', ...side.p });
    }
  }

  return {
    onState(next) {
      state = next?.x?.strider ?? null;
      if (!next || next.phase === 'build' && next.wave === 0) told = false;
      setWreck(state?.w ?? null);
    },

    onEvent(item) {
      const [kind] = item;
      if (kind === 'x_strider_hatch') { ctx.sound?.('strider_clink', item.slice(1, 4), { gain: 1, ref: 14, max: 140, priority: 2 }); return; }
      if (kind === 'x_strider_blow') {
        const who = [...(ctx.players?.values?.() ?? ctx.players ?? [])].find(p => String(p.id) === String(item[2]))?.name;
        announce('blow', 'BOILER GOING', `${who ? `${String(who).toUpperCase()} · ` : ''}${item[1] === 1 ? 'GRENADE IN THE SOUP' : 'VALVE IS OPEN'}`, 6);
        return;
      }
      if (kind === 'custom' && unit && item[1] === unit.n && item[3] === 'boil') {
        unit.data.boilAt = 0;
        if (ride.riding) announce('off', 'GET OFF THE ROOF', `${BOILER.burstMs / 1000} SECONDS`, 9, 3600);
      }
      if (kind === 'death' && unitDef(item[2])?.id === REFECTORY_ID && lastPose) {
        const p = lastPose, ground = p.y + p.drop;
        burst = { t: 0 };
        scatter(p.x, ground + 7, p.z, p.yaw, ground);
        for (let i = 0; i < 4; i++) ctx.fx?.explosion?.(p.x - Math.sin(p.yaw) * (i * 4.4 - 6.6), ground + 5 + (i & 1) * 3, p.z - Math.cos(p.yaw) * (i * 4.4 - 6.6), 7 + (i & 1) * 3, 'core');
        ctx.fx?.emit?.('smoke', [p.x, ground + 6, p.z], { count: 34, scale: 6 });
        ctx.fx?.emit?.('ember', [p.x, ground + 7, p.z], { count: 60, scale: 3, speed: 12 });
        ctx.fx?.shards?.(p.x, ground + 7, p.z, 40, 0.3);
        ctx.fx?.shakeAt?.(p.x, ground, p.z, 160);
        ctx.sound?.('strider_crockery', [p.x, ground + 2, p.z], { gain: 1, ref: 26, max: 300, cat: 'boss', priority: 3 });
      }
    },

    update(dt, frame) {
      const found = state?.n ? ctx.units.get(state.n) : null;
      unit = found?.def.id === REFECTORY_ID ? found : null;
      hook(!!unit);
      ride.set(unit, state?.l ?? 0);
      if (burst && (burst.t += dt) > 6) burst = null;
      if (unit) {
        lastPose ??= {};
        lastPose.x = unit.x; lastPose.y = unit.y; lastPose.z = unit.z; lastPose.yaw = unit.yaw; lastPose.drop = unit.lean?.drop ?? 0;
        unit.data.valve = (state?.v ?? 0) / 100;
        const down = lastPose.drop > BODY.drop * 0.85;
        if (down && !wasDown && unit.data.boilAt === undefined) announce('down', 'REFECTORY IS DOWN', 'LADDERS ARE HANGING', 4);
        wasDown = down;
        if (ride.riding && !told) { told = true; announce('aboard', 'ABOARD', 'VALVE BY THE BOILER · GRENADE DOWN THE HATCH', 6, 4200); }
        if (state?.v > 0 && (valveT -= dt) <= 0) {
          valveT = 0.55;
          const p = onDeck(VALVE.x, VALVE.y + 1.6, VALVE.z);
          ctx.sound?.('strider_valve', [p.x, p.y, p.z], { gain: 0.8, ref: 9, max: 90 });
          ctx.fx?.emit?.('smoke', [p.x, p.y, p.z], { count: 3, scale: 0.8 });
        }
      } else wasDown = false;
      if (flying.length) stepFlying(Math.min(0.05, dt));
      if (wreck) {
        if (wreck.t < SETTLE_S) {
          wreck.t = Math.min(SETTLE_S, wreck.t + dt);
          const k = 1 - (wreck.t / SETTLE_S) ** 2;
          wreck.mesh.position.y = wreck.row[1] + 3.6 * k;
          if (wreck.t >= SETTLE_S) { ctx.fx?.emit?.('dust', [wreck.row[0], wreck.row[1] + 0.5, wreck.row[2]], { count: 30, scale: 5 }); ctx.sound?.('strider_slam', [wreck.row[0], wreck.row[1] + 2, wreck.row[2]], { gain: 0.8, ref: 24, max: 240, cat: 'boss' }); }
        }
        // The stove is still on.
        const eye = frame.camera?.position;
        if (eye && (wreck.smoke -= dt) <= 0 && Math.hypot(eye.x - wreck.row[0], eye.z - wreck.row[2]) < 220) {
          wreck.smoke = 0.7;
          ctx.fx?.emit?.('smoke', [wreck.row[0], wreck.row[1] + 5.5, wreck.row[2]], { count: 2, scale: 2.6 });
        }
      }
      mark3d();
      markers.update(entries, frame.camera, globalThis.innerWidth, globalThis.innerHeight);
    },

    /** Diagnostics for captures. */
    get riding() { return ride.riding; },

    dispose() {
      hook(false);
      ride.dispose();
      drop(wreck); flying.splice(0).forEach(drop);
      wreck = null;
      markers.dispose();
    },
  };
}
