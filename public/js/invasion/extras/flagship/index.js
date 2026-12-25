/**
 * flagship, client side: what the REQUIEM does beside being there (units/models/requiem.js): its guns turn and fire,
 * the eye gathers its light and draws the line, smoke and fire where it was hit, its fall and its end.
 * Rows and state: shared/invasion/extras/flagship.js. Shells fly as `lob` rows, rings are ordinary telegraphs.
 */
import * as THREE from '../../../vendor/three.module.js';
import { FLAGSHIP, PARTS, PHASE } from '../../../../../shared/invasion/extras/flagship.js';
import { Beams } from '../airship/ground.js';
import { createHulk } from '../airship/props.js';

const NAME = FLAGSHIP.name, PI = Math.PI, HOT = [1, 0.32, 0.06], WHITE = [1, 0.86, 0.6];
const SOOT = { color0: [0.05, 0.045, 0.04], color1: [0.2, 0.19, 0.18] };
/** Seconds the hull burns on the ground until nothing is left. */
const BURN_S = 7;

export function create(ctx) {
  const group = new THREE.Group();
  group.name = 'invasion-flagship';
  ctx.root?.add(group);
  const hulk = createHulk(ctx), _v = new THREE.Vector3(), out = [0, 0, 0];
  let beams = null, sweep = null, fall = null, clock = 0, smoke = 0, sparks = 0, pyre = null, known = false;

  ctx.fx?.registerStyle?.('requiem', { color: '#ff7a1e', blast: 'shell' });
  ctx.fx?.registerStyle?.('requiem_eye', { color: '#ff3a10', blast: 'shell' });
  // Its end is staged here, not by units/deaths.js (`ownWreck` of its definition); the airship keeps its own.
  const base = ctx.units?.ownWreck ?? null;
  if (ctx.units) ctx.units.ownWreck = unit => { if (unit.def.id !== FLAGSHIP.unit) base?.(unit); else if (unit.present) hulk.take(unit); };

  const state = () => ctx.state?.x?.flagship ?? null;
  const say = (title, detail, tone, more = {}) => ctx.announce?.({ key: `flagship:${title}`, title, detail, tone, ms: 4200, priority: 6, ...more });
  const loud = (name, pos, args = [], more = {}) => ctx.sound?.(name, pos, { args, gain: 0.95, ref: 60, max: 520, priority: 4, cat: 'boss', travel: true, rolloff: 0.7, ...more });

  function ship() {
    const s = state(), unit = s ? ctx.units?.get(s.n) : null;
    if (!unit?.type || unit.present === false) return null;
    if (!unit.visible) ctx.units.partPoint(unit.n, 'hull', [0, 0, 0], out);
    return unit;
  }
  const lost = (unit, id) => { const bit = unit.type.zoneBits.get(id); return bit !== undefined && (unit.parts >> bit & 1) === 1; };
  const point = (unit, part, x, y, z) => { _v.set(x, y, z).applyMatrix4(unit.type.world[unit.type.index.get(part)]); return [_v.x, _v.y, _v.z]; };
  const eyeOf = unit => point(unit, 'eye', 0, 1.8, PARTS.eye.z);
  const target = () => { const u = ship(); return u ? { x: u.x, z: u.z } : undefined; };

  const handlers = {
    x_flagship_come() {
      known = true;
      const u = ship(), post = ctx.mapMeta?.invasion?.lines?.find(l => l.n === ctx.state?.front)?.post;
      const at = u ? [u.x, u.y, u.z] : post ? [post.x + 190, post.y + 90, post.z] : null;
      if (at) loud('flagshipHorn', at, [], { gain: 1, max: 900 });
      say(NAME, 'A BATTLESHIP LEAVES THE FLEET · SHOOT OUT ITS THREE GUNS', 'danger', { ms: 5600, target: target() ?? (at && { x: at[0], z: at[2] }) });
    },
    x_flagship_gun([, gun, x, y, z]) {
      const u = ship(), part = PARTS.guns[gun];
      if (!u || !part || ![x, y, z].every(Number.isFinite) || lost(u, part.id)) return;
      const from = point(u, 'hull', part.x, part.y, part.z), dx = x - from[0], dz = z - from[2], d = Math.hypot(dx, dz);
      const aim = u.data.guns ??= [null, null, null];
      aim[gun] = { yaw: Math.atan2(-dx, -dz), pitch: Math.max(-0.35, Math.min(0.25, Math.atan2(y - from[1], d) + 0.35)), fired: true };
      const muzzle = [from[0] + dx / d * 9, from[1] - 0.4, from[2] + dz / d * 9];
      ctx.fx?.emit?.('fire', muzzle, { count: 14, scale: 3.2, jitter: 1.2, speed: 6, dir: [dx / d, -0.1, dz / d], spread: 0.3 });
      ctx.fx?.emit?.('smoke', muzzle, { count: 8, scale: 3.4, speed: 4, dir: [dx / d, 0, dz / d], spread: 0.5 });
      ctx.fx?.sparks?.(...muzzle, 18, { speed: 16, size: 1.6, life: 0.5 });
      loud('flagshipGun', muzzle, [gun], { cat: 'boom' });
    },
    x_flagship_eye([, x0, z0, x1, z1, charge, ms]) {
      if (![x0, z0, x1, z1, charge, ms].every(Number.isFinite)) return;
      sweep = { x0, z0, x1, z1, t: -charge / 1000, life: Math.max(0.5, ms / 1000), lit: false, puff: 0 };
      const u = ship();
      if (u) loud('flagshipCharge', eyeOf(u), [charge / 1000]);
      say('THE EYE OPENS', 'SHOOT INTO IT · OR LEAVE THE LINE', 'danger', { ms: 4600, target: target() });
    },
    x_flagship_blind([, ms]) {
      sweep = null;
      const u = ship();
      if (u) {
        const at = eyeOf(u);
        loud('flagshipBlind', at, [], { cat: 'boom' });
        ctx.fx?.explosion?.(...at, 6, 'requiem');
        ctx.fx?.shards?.(...at, 60, 0.4);
      }
      say(`${NAME} IS BLIND`, `NOTHING ON IT FIRES FOR ${Math.round(ms / 1000)} SECONDS`, 'own', { target: target() });
    },
    x_flagship_shut() { sweep = null; },
    x_flagship_lost([, , left]) { say('MAIN GUN DOWN', left === 1 ? `ONE MORE AND ${NAME} FALLS` : `${left} GUNS LEFT ON ${NAME}`, 'own', { ms: 3400, target: target() }); },
    x_flagship_near([, step]) { if (step === 1 || step >= FLAGSHIP.course.steps) say(`${NAME} COMES CLOSER`, 'LOWER, AND INTO THE REACH OF YOUR TURRETS', 'warn', { ms: 3600, target: target() }); },
    x_flagship_down([, x, z, ms, by]) {
      if (![x, z, ms].every(Number.isFinite)) return;
      sweep = null;
      fall = { x, z, t: 0, life: Math.max(1, ms / 1000), next: 0 };
      const u = ship(), name = by ? ctx.players?.find?.(row => String(row.id) === String(by))?.name : null;
      if (u) loud('flagshipDying', [u.x, u.y + 10, u.z], [ms / 1000], { gain: 1, ref: 90, max: 900, priority: 5 });
      say(`${NAME} IS GOING DOWN`, name ? `BROUGHT DOWN BY ${String(name).toUpperCase()}` : 'CLEAR THE GROUND BELOW IT', 'own', { ms: 5600, priority: 7, target: { x, z } });
    },
    x_flagship_crash([, x, y, z, yaw]) {
      if (![x, y, z].every(Number.isFinite)) return;
      fall = null;
      const a = (yaw || 0) / 128 * PI, s = Math.sin(a), c = Math.cos(a);
      pyre = { x, y, z, s, c, t: 0, next: 0 };
      loud('flagshipCrash', [x, y + 4, z], [], { gain: 1, ref: 90, max: 900, priority: 6, cat: 'boom' });
      for (let d = -44; d <= 44; d += 5.5) for (const side of [-1, 1]) {
        const px = x + s * d + c * side * 8, pz = z + c * d - s * side * 8, py = ctx.groundAt(px, y + 10, pz);
        ctx.fx?.emit?.('dust', [px, py + 0.4, pz], { count: 9, scale: 4.6, speed: 5, dir: [c * side, 0.35, -s * side], spread: 0.6 });
        ctx.fx?.shards?.(px, py + 1.5, pz, 14, 0.5);
      }
      for (const d of [-30, 0, 30]) { ctx.fx?.shakeAt?.(x + s * d, y, z + c * d, 18); ctx.fx?.emit?.('smokeColumn', [x + s * d, y + 4, z + c * d], { count: 3, scale: 2.2 }); }
    },
  };

  /** The light in the eye, the thread it lays on the first point of the line, and the burning line itself. */
  function drawEye(dt, unit) {
    beams ??= new Beams(group);
    beams.begin();
    if (sweep && unit) {
      sweep.t += dt;
      const from = eyeOf(unit), charging = sweep.t < 0, k = Math.max(0, Math.min(1, sweep.t / sweep.life));
      const x = sweep.x0 + (sweep.x1 - sweep.x0) * k, z = sweep.z0 + (sweep.z1 - sweep.z0) * k, y = ctx.groundAt(x, unit.y - 6, z);
      if (charging) {
        const near = Math.max(0, 1 + sweep.t / 6), flick = 0.7 + 0.3 * Math.sin(clock * 40);
        beams.add(from, [x, y, z], 0.3 + 0.5 * near, HOT, (0.1 + 0.34 * near) * flick);
        sparks -= dt;
        if (sparks <= 0) { sparks = 0.05; ctx.fx?.emit?.('ember', [from[0] + (Math.random() - 0.5) * 7, from[1] - Math.random() * 3, from[2] + (Math.random() - 0.5) * 7], { count: 2, scale: 1.6 }); }
      } else {
        if (!sweep.lit) { sweep.lit = true; loud('flagshipBeam', [x, y + 6, z], [sweep.life], { ref: 40, travel: false }); }
        const flick = 0.85 + 0.15 * Math.sin(clock * 60);
        beams.add(from, [x, y, z], 1.5 * flick, WHITE, 0.95);
        beams.add(from, [x, y, z], 3.4, HOT, 0.55 * flick);
        sweep.puff -= dt;
        if (sweep.puff <= 0) {
          sweep.puff = 0.045;
          ctx.fx?.emit?.('fire', [x, y + 0.4, z], { count: 5, scale: 2.6, jitter: 1.4, life: 1.2 });
          ctx.fx?.emit?.('ember', [x, y + 0.6, z], { count: 5, scale: 1.8, jitter: 1, speed: 9 });
          if (Math.random() < 0.3) ctx.fx?.emit?.('smoke', [x, y + 1.2, z], { count: 1, scale: 2.4, ...SOOT });
        }
        if (k >= 1) sweep = null;
      }
    }
    beams.end();
  }

  /** Smoke out of what is broken, more the less is left of it; blasts from end to end while it falls. */
  function drawWounds(dt, unit) {
    smoke -= dt;
    const sinking = state()?.p === PHASE.SINK;
    if (smoke <= 0) {
      smoke = 0.09;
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
    if (!fall) return;
    fall.t += dt;
    if (fall.t < fall.next) return;
    fall.next = fall.t + 0.35 + Math.random() * 0.5 * (1 - fall.t / fall.life);
    const at = point(unit, 'hull', (Math.random() - 0.5) * 20, 7 + Math.random() * 14, -40 + Math.random() * 82);
    ctx.fx?.explosion?.(...at, 5 + Math.random() * 3, 'requiem');
    ctx.fx?.shards?.(...at, 20, 0.45);
  }

  /** Where it lies it burns a while longer than its hull. */
  function burn(dt) {
    if (!pyre) return;
    pyre.t += dt;
    if (pyre.t > 22) { pyre = null; return; }
    if (pyre.t < pyre.next) return;
    pyre.next = pyre.t + 0.07;
    const d = (Math.random() - 0.5) * 84, e = (Math.random() - 0.5) * 14, x = pyre.x + pyre.s * d + pyre.c * e, z = pyre.z + pyre.c * d - pyre.s * e, y = ctx.groundAt(x, pyre.y + 9, z);
    const k = 1 - pyre.t / 24;
    ctx.fx?.emit?.('fire', [x, y + 0.3, z], { count: 4, scale: 3.4 * k, jitter: 1.4, life: 1.4 });
    if (Math.random() < 0.35) ctx.fx?.emit?.('smoke', [x, y + 2, z], { count: 1, scale: 3 * k, ...SOOT });
    if (Math.random() < 0.05) ctx.fx?.emit?.('smokeColumn', [x, y + 1, z], { count: 1, scale: 1.6 * k });
  }

  return {
    /** Tests and tools. */
    hulk, get sweep() { return sweep; }, get fall() { return fall; }, get group() { return group; },
    warm() { beams ??= new Beams(group); },
    update(dt) {
      clock = (clock + dt) % 3600;
      const unit = ship();
      if (unit && !known) known = true;
      if (sweep || beams?.mesh.visible) drawEye(dt, unit);
      if (unit && ctx.fx) drawWounds(dt, unit);
      hulk.draw(dt, BURN_S);
      burn(dt);
    },
    onEvent(entry) { if (typeof entry[0] === 'string' && entry[0].startsWith('x_flagship_')) handlers[entry[0]]?.(entry); },
    onState() { if (!state()) { sweep = null; known = false; if (!hulk.on) fall = null; } },
    dispose() {
      if (ctx.units) ctx.units.ownWreck = base;
      beams?.dispose();
      group.parent?.remove(group);
    },
  };
}
