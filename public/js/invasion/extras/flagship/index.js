/**
 * flagship, client side: what REQUIEM battleship(s) do beside being there (units/models/requiem.js): their guns turn
 * and fire, their eyes gather light and carve blazing laser trenches across terrain and walls, smoke and fire billow
 * where they are hit, and their falls and wrecks play out. Supports multiple simultaneous ships in formation.
 * Rows and state: shared/invasion/extras/flagship.js. Shells fly as `lob` rows, rings are ordinary telegraphs.
 */
import * as THREE from '../../../vendor/three.module.js';
import { FLAGSHIP, PARTS, PHASE } from '../../../../../shared/invasion/extras/flagship.js';
import { Beams } from '../airship/ground.js';
import { createHulk } from '../airship/props.js';

const NAME = FLAGSHIP.name, PI = Math.PI;
const CRIMSON = [1, 0.16, 0.04], HOT = [1, 0.42, 0.08], WHITE = [1, 0.92, 0.72];
const SOOT = { color0: [0.05, 0.045, 0.04], color1: [0.2, 0.19, 0.18] };
/** Seconds a hull burns on the ground until nothing is left. */
const BURN_S = 7;

export function create(ctx) {
  const group = new THREE.Group();
  group.name = 'invasion-flagship';
  ctx.root?.add(group);
  const hulks = [], _v = new THREE.Vector3(), out = [0, 0, 0];
  let beams = null, clock = 0, smoke = 0, sparks = 0;
  /** Per-ship active laser sweeps and falls, keyed by unit number `n`. */
  const sweeps = new Map(), falls = new Map(), pyres = [], announced = new Set();

  ctx.fx?.registerStyle?.('requiem', { color: '#ff7a1e', blast: 'shell' });
  ctx.fx?.registerStyle?.('requiem_eye', { color: '#ff3a10', blast: 'shell' });
  // Its end is staged here, not by units/deaths.js (`ownWreck` of its definition); the airship keeps its own.
  const base = ctx.units?.ownWreck ?? null;
  if (ctx.units) {
    ctx.units.ownWreck = unit => {
      if (unit.def.id !== FLAGSHIP.unit) base?.(unit);
      else if (unit.present) {
        const h = createHulk(ctx);
        h.take(unit);
        hulks.push(h);
      }
    };
  }

  const state = () => ctx.state?.x?.flagship ?? null;
  const shipEntries = () => {
    const s = state();
    if (!s) return [];
    if (Array.isArray(s.ships)) return s.ships;
    return Number.isFinite(s.n) ? [s] : [];
  };
  const say = (title, detail, tone, more = {}) => ctx.announce?.({ key: `flagship:${title}`, title, detail, tone, ms: 4200, priority: 6, ...more });
  const loud = (name, pos, args = [], more = {}) => ctx.sound?.(name, pos, { args, gain: 0.95, ref: 60, max: 520, priority: 4, cat: 'boss', travel: true, rolloff: 0.7, ...more });

  function unitOf(n) {
    const unit = Number.isFinite(n) ? ctx.units?.get(n) : null;
    if (!unit?.type || unit.present === false) return null;
    return unit;
  }
  function resolveShip(n) {
    // Explicit ship id never falls back to a different battleship (prevents cross-ship FX routing).
    if (Number.isFinite(n)) return unitOf(n);
    for (const entry of shipEntries()) {
      const u = unitOf(entry.n);
      if (u) return u;
    }
    return null;
  }
  function labelFor(n) {
    const entries = shipEntries();
    const entry = Number.isFinite(n) ? entries.find(e => e.n === n) : entries[0];
    return entry?.tag && entries.length > 1 ? `${NAME} ${entry.tag}` : NAME;
  }

  const lost = (unit, id) => { const bit = unit.type.zoneBits.get(id); return bit !== undefined && (unit.parts >> bit & 1) === 1; };
  // Pose each ship individually via partPoint: unit.type.world is shared across instances of the same unit type.
  const point = (unit, part, x, y, z) => {
    const world = ctx.units?.partPoint?.(unit.n, part, [x, y, z], [0, 0, 0]);
    if (world) return world;
    _v.set(x, y, z).applyMatrix4(unit.type.world[unit.type.index.get(part)]);
    return [_v.x, _v.y, _v.z];
  };
  const eyeOf = unit => point(unit, 'eye', 0, 1.8, PARTS.eye.z);
  const targetOf = n => { const u = resolveShip(n); return u ? { x: u.x, z: u.z } : undefined; };

  const handlers = {
    x_flagship_come([, n]) {
      if (Number.isFinite(n)) announced.add(n);
      const u = resolveShip(n), post = ctx.mapMeta?.invasion?.lines?.find(l => l.n === ctx.state?.front)?.post;
      const at = u ? [u.x, u.y, u.z] : post ? [post.x + 190, post.y + 90, post.z] : null;
      if (at) loud('flagshipHorn', at, [], { gain: 1, max: 900 });
      const multi = announced.size > 1;
      say(labelFor(n), multi ? 'ANOTHER BATTLESHIP JOINS THE FORMATION · BREAK ITS GUNS' : 'A BATTLESHIP LEAVES THE FLEET · SHOOT OUT ITS THREE GUNS',
        'danger', { ms: 5600, target: targetOf(n) ?? (at && { x: at[0], z: at[2] }) });
    },
    x_flagship_gun([, gun, x, y, z, , n]) {
      const u = resolveShip(n), part = PARTS.guns[gun];
      if (!u || !part || ![x, y, z].every(Number.isFinite) || lost(u, part.id)) return;
      const from = point(u, 'hull', part.x, part.y, part.z), dx = x - from[0], dz = z - from[2], d = Math.hypot(dx, dz) || 1;
      const aim = u.data.guns ??= [null, null, null];
      aim[gun] = { yaw: Math.atan2(-dx, -dz), pitch: Math.max(-0.35, Math.min(0.25, Math.atan2(y - from[1], d) + 0.35)), fired: true };
      const muzzle = [from[0] + dx / d * 9, from[1] - 0.4, from[2] + dz / d * 9];
      ctx.fx?.emit?.('fire', muzzle, { count: 14, scale: 3.2, jitter: 1.2, speed: 6, dir: [dx / d, -0.1, dz / d], spread: 0.3 });
      ctx.fx?.emit?.('smoke', muzzle, { count: 8, scale: 3.4, speed: 4, dir: [dx / d, 0, dz / d], spread: 0.5 });
      ctx.fx?.sparks?.(...muzzle, 18, { speed: 16, size: 1.6, life: 0.5 });
      loud('flagshipGun', muzzle, [gun], { cat: 'boom' });
    },
    x_flagship_eye([, x0, z0, x1, z1, charge, ms, n]) {
      if (![x0, z0, x1, z1, charge, ms].every(Number.isFinite)) return;
      const u = resolveShip(n), key = Number.isFinite(n) ? n : u?.n ?? 0;
      sweeps.set(key, { n: key, x0, z0, x1, z1, charge: Math.max(0.5, charge / 1000), t: -charge / 1000, life: Math.max(0.5, ms / 1000), lit: false, puff: 0, shake: 0 });
      if (u) loud('flagshipCharge', eyeOf(u), [charge / 1000]);
      say('THE EYE OPENS', `${labelFor(n)} LASER LOCKING · SHOOT INTO IT OR CLEAR THE LINE`, 'danger', { ms: 4600, target: targetOf(n) });
    },
    x_flagship_blind([, ms, n]) {
      const u = resolveShip(n), key = Number.isFinite(n) ? n : u?.n ?? 0;
      sweeps.delete(key);
      if (u) {
        const at = eyeOf(u);
        loud('flagshipBlind', at, [], { cat: 'boom' });
        ctx.fx?.explosion?.(...at, 6, 'requiem');
        ctx.fx?.shards?.(...at, 60, 0.4);
      }
      say(`${labelFor(n)} IS BLIND`, `NOTHING ON IT FIRES FOR ${Math.round(ms / 1000)} SECONDS`, 'own', { target: targetOf(n) });
    },
    x_flagship_shut([, n]) {
      if (Number.isFinite(n)) sweeps.delete(n);
      else sweeps.clear();
    },
    x_flagship_lost([, , left, n]) {
      const tag = labelFor(n);
      say('MAIN GUN DOWN', left === 1 ? `ONE MORE AND ${tag} FALLS` : `${left} GUNS LEFT ON ${tag}`, 'own', { ms: 3400, target: targetOf(n) });
    },
    x_flagship_near([, step, n]) {
      if (step === 1 || step >= FLAGSHIP.course.steps) say(`${labelFor(n)} COMES CLOSER`, 'LOWER, AND INTO THE REACH OF YOUR TURRETS', 'warn', { ms: 3600, target: targetOf(n) });
    },
    x_flagship_down([, x, z, ms, by, n]) {
      if (![x, z, ms].every(Number.isFinite)) return;
      const u = resolveShip(n), key = Number.isFinite(n) ? n : u?.n ?? 0;
      sweeps.delete(key);
      falls.set(key, { n: key, x, z, t: 0, life: Math.max(1, ms / 1000), next: 0 });
      const name = by ? ctx.players?.find?.(row => String(row.id) === String(by))?.name : null;
      if (u) loud('flagshipDying', [u.x, u.y + 10, u.z], [ms / 1000], { gain: 1, ref: 90, max: 900, priority: 5 });
      say(`${labelFor(n)} IS GOING DOWN`, name ? `BROUGHT DOWN BY ${String(name).toUpperCase()}` : 'CLEAR THE GROUND BELOW IT', 'own', { ms: 5600, priority: 7, target: { x, z } });
    },
    x_flagship_crash([, x, y, z, yaw, n]) {
      if (![x, y, z].every(Number.isFinite)) return;
      if (Number.isFinite(n)) falls.delete(n); else falls.clear();
      const a = (yaw || 0) / 128 * PI, s = Math.sin(a), c = Math.cos(a);
      pyres.push({ x, y, z, s, c, t: 0, next: 0 });
      loud('flagshipCrash', [x, y + 4, z], [], { gain: 1, ref: 90, max: 900, priority: 6, cat: 'boom' });
      for (let d = -44; d <= 44; d += 5.5) for (const side of [-1, 1]) {
        const px = x + s * d + c * side * 8, pz = z + c * d - s * side * 8, py = ctx.groundAt(px, y + 10, pz);
        ctx.fx?.emit?.('dust', [px, py + 0.4, pz], { count: 9, scale: 4.6, speed: 5, dir: [c * side, 0.35, -s * side], spread: 0.6 });
        ctx.fx?.shards?.(px, py + 1.5, pz, 14, 0.5);
      }
      for (const d of [-30, 0, 30]) { ctx.fx?.shakeAt?.(x + s * d, y, z + c * d, 18); ctx.fx?.emit?.('smokeColumn', [x + s * d, y + 4, z + c * d], { count: 3, scale: 2.2 }); }
    },
  };

  /** Draw active charging targeting beams and block-cutting thermal laser sweeps for every firing battleship. */
  function drawEyes(dt) {
    beams ??= new Beams(group, FLAGSHIP.maxShips * 4);
    beams.begin();
    sparks -= dt;
    const emitChargeSparks = sparks <= 0;
    if (emitChargeSparks) sparks = 0.045;

    const entries = shipEntries();
    for (const [key, sweep] of sweeps) {
      const unit = resolveShip(key);
      if (!unit) {
        // Keep sweep queued while the ship is still listed in x.flagship (e.g. event arrived before unit snapshot).
        if (entries.some(e => e.n === key)) {
          sweep.t += dt;
          if (sweep.t >= sweep.life) sweeps.delete(key);
          continue;
        }
        sweeps.delete(key);
        continue;
      }
      sweep.t += dt;
      const from = eyeOf(unit), charging = sweep.t < 0, k = Math.max(0, Math.min(1, sweep.t / sweep.life));
      const x = sweep.x0 + (sweep.x1 - sweep.x0) * k, z = sweep.z0 + (sweep.z1 - sweep.z0) * k;
      // Dynamically follow carved blocks / breached walls as voxels disappear beneath the laser.
      const y = ctx.groundAt(x, unit.y - 4, z);
      if (charging) {
        const near = Math.max(0, 1 + sweep.t / sweep.charge), flick = 0.72 + 0.28 * Math.sin(clock * 46);
        beams.add(from, [x, y, z], 0.28 + 0.55 * near, HOT, (0.14 + 0.4 * near) * flick);
        beams.add(from, [x, y, z], 0.7 + 0.9 * near, CRIMSON, (0.06 + 0.2 * near) * flick);
        if (emitChargeSparks) {
          ctx.fx?.emit?.('ember', [from[0] + (Math.random() - 0.5) * 7, from[1] - Math.random() * 3, from[2] + (Math.random() - 0.5) * 7], { count: 3, scale: 1.8 });
          ctx.fx?.sparks?.(x, y + 0.5, z, 4, { speed: 9, size: 1.0, life: 0.35, color: 0xff7020 });
        }
      } else {
        if (!sweep.lit) { sweep.lit = true; loud('flagshipBeam', [x, y + 6, z], [sweep.life], { ref: 45, travel: false }); }
        const flick = 0.86 + 0.14 * Math.sin(clock * 65);
        beams.add(from, [x, y, z], 1.35 * flick, WHITE, 0.98);
        beams.add(from, [x, y, z], 2.65 * flick, HOT, 0.72 * flick);
        beams.add(from, [x, y, z], 4.5, CRIMSON, 0.42 * flick);
        sweep.puff -= dt;
        if (sweep.puff <= 0) {
          sweep.puff = 0.036;
          ctx.fx?.emit?.('fire', [x, y + 0.4, z], { count: 7, scale: 3.0, jitter: 1.5, life: 1.3 });
          ctx.fx?.emit?.('ember', [x, y + 0.8, z], { count: 8, scale: 2.1, jitter: 1.3, speed: 12 });
          ctx.fx?.sparks?.(x, y + 0.6, z, 10, { speed: 15, size: 1.3, life: 0.45, color: 0xffaa38 });
          if (Math.random() < 0.45) ctx.fx?.emit?.('smoke', [x, y + 1.4, z], { count: 2, scale: 2.8, ...SOOT });
          if (Math.random() < 0.35) ctx.fx?.shards?.(x, y + 0.8, z, 6, 0.45);
        }
        sweep.shake -= dt;
        if (sweep.shake <= 0) {
          sweep.shake = 0.16;
          ctx.fx?.shakeAt?.(x, y, z, 7);
        }
        if (k >= 1) sweeps.delete(key);
      }
    }
    beams.end();
  }

  /** Smoke out of what is broken on each ship, more the less is left of it; blasts end to end while falling. */
  function drawWounds(dt, entries) {
    smoke -= dt;
    const emitSmoke = smoke <= 0;
    if (emitSmoke) smoke = 0.09;
    for (const entry of entries) {
      const unit = unitOf(entry.n);
      if (!unit) continue;
      const sinking = entry.p === PHASE.SINK;
      if (emitSmoke && ctx.fx) {
        for (const g of PARTS.guns) if (lost(unit, g.id) && Math.random() < 0.6) {
          const at = point(unit, 'hull', g.x, 4.4, g.z);
          ctx.fx.emit('smoke', at, { count: 1, scale: 3, ...SOOT });
          ctx.fx.emit('fire', at, { count: 3, scale: 2.4, jitter: 1.6 });
        }
        const worn = 1 - (unit.hp ?? 1);
        if (Math.random() < (sinking ? 1 : worn * 0.9 - 0.25)) {
          const at = point(unit, 'hull', (Math.random() - 0.5) * 18, 9 + Math.random() * 11, -36 + Math.random() * 74);
          ctx.fx.emit('smoke', at, { count: 1, scale: sinking ? 5 : 3.4, life: 1.3, ...SOOT });
          ctx.fx.emit('fire', at, { count: sinking ? 8 : 3, scale: sinking ? 4 : 2.2, jitter: 2.4, life: 1.4 });
        }
      }
      const fall = falls.get(entry.n);
      if (!fall) continue;
      fall.t += dt;
      if (fall.t < fall.next) continue;
      fall.next = fall.t + 0.35 + Math.random() * 0.5 * (1 - fall.t / fall.life);
      const at = point(unit, 'hull', (Math.random() - 0.5) * 20, 7 + Math.random() * 14, -40 + Math.random() * 82);
      ctx.fx?.explosion?.(...at, 5 + Math.random() * 3, 'requiem');
      ctx.fx?.shards?.(...at, 20, 0.45);
    }
  }

  /** Where crashed ships lie they burn a while longer than their hulls. */
  function burnPyres(dt) {
    for (let i = pyres.length - 1; i >= 0; i--) {
      const pyre = pyres[i];
      pyre.t += dt;
      if (pyre.t > 22) { pyres.splice(i, 1); continue; }
      if (pyre.t < pyre.next) continue;
      pyre.next = pyre.t + 0.07;
      const d = (Math.random() - 0.5) * 84, e = (Math.random() - 0.5) * 14;
      const x = pyre.x + pyre.s * d + pyre.c * e, z = pyre.z + pyre.c * d - pyre.s * e, y = ctx.groundAt(x, pyre.y + 9, z);
      const k = 1 - pyre.t / 24;
      ctx.fx?.emit?.('fire', [x, y + 0.3, z], { count: 4, scale: 3.4 * k, jitter: 1.4, life: 1.4 });
      if (Math.random() < 0.35) ctx.fx?.emit?.('smoke', [x, y + 2, z], { count: 1, scale: 3 * k, ...SOOT });
      if (Math.random() < 0.05) ctx.fx?.emit?.('smokeColumn', [x, y + 1, z], { count: 1, scale: 1.6 * k });
    }
  }

  return {
    /** Tests and tools. */
    get hulk() { return hulks[0] ?? { on: false }; },
    get hulks() { return hulks; },
    get sweep() { return sweeps.values().next().value ?? null; },
    get sweeps() { return sweeps; },
    get fall() { return falls.values().next().value ?? null; },
    get group() { return group; },
    warm() { beams ??= new Beams(group, FLAGSHIP.maxShips * 4); },
    update(dt) {
      clock = (clock + dt) % 3600;
      const entries = shipEntries();
      if (sweeps.size || beams?.mesh.visible) drawEyes(dt);
      if (entries.length && ctx.fx) drawWounds(dt, entries);
      for (let i = hulks.length - 1; i >= 0; i--) {
        hulks[i].draw(dt, BURN_S);
        if (!hulks[i].on) hulks.splice(i, 1);
      }
      burnPyres(dt);
    },
    onEvent(entry) { if (typeof entry[0] === 'string' && entry[0].startsWith('x_flagship_')) handlers[entry[0]]?.(entry); },
    onState() {
      const entries = shipEntries();
      if (!entries.length) {
        sweeps.clear();
        announced.clear();
        if (!hulks.length) falls.clear();
        return;
      }
      const live = new Set(entries.map(e => e.n));
      for (const key of sweeps.keys()) if (!live.has(key)) sweeps.delete(key);
      for (const key of falls.keys()) if (!live.has(key)) falls.delete(key);
    },
    dispose() {
      if (ctx.units) ctx.units.ownWreck = base;
      beams?.dispose();
      group.parent?.remove(group);
    },
  };
}
