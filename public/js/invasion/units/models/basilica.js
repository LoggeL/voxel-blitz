// BASILICA: the Choir's tracked fortress, a church on siege tracks. A west front with a drawbridge for a gate and
// the factory furnace behind it, two gun towers, a buttressed nave over the aisles, organ-pipe exhausts at the apse
// and a drum at the stern that carries the three-barrelled howitzer.
// SPECIAL drops the drawbridge into a ramp, SPECIAL2 hauls it up again. Each tower gun swings onto the point of its
// own `aim` event, the howitzer onto the `salvo` event; `fire` and `lob` are the recoils. DYING plays alive, ~5.6 s.
import { kit as K, UNIT_STATE as S } from '../kit.js';
import { Spring, frac, wrapAngle } from '../rig.js';
import { build, AXLE_Y, AXLE_Z, R_OUT, TRACK_X, STEP, LINK, GUN_X, GUN_Y, GUN_Z, GUN_SEAT, HOW_Y, HOW_Z, HOW_SEAT, HOW_REST, DROP, SILL_Y, SILL_Z, BELL, CHAIN, CHAIN_HOLD, CHAIN_M, STACKS, SIDES } from './basilica-build.js';

const TAU = Math.PI * 2;

/** Yaw (in hull space) and pitch that lay a gun whose turning centre is (px, py, pz) in model space on a world point. */
const _lay = [0, 0];
function layOn(u, px, py, pz, at) {
  const c = Math.cos(u.yaw), s = Math.sin(u.yaw);
  const wx = at.x - (u.x + px * c + pz * s), wz = at.z - (u.z - px * s + pz * c);
  _lay[0] = Math.atan2(-wx, -wz) - u.yaw;
  _lay[1] = Math.atan2(at.y - (u.y + py), Math.hypot(wx, wz));
  return _lay;
}

function pose(p, u, t) {
  const A = K.anim, D = u.data, st = u.state, T = u.stateTime, sd = u.seed * TAU;
  D.rock ??= new Spring(); D.list ??= new Spring();
  let dt = D.t === undefined ? -1 : t - D.t;
  const fresh = dt < 0 || dt > 1 || D.open === undefined;
  if (fresh) dt = 0;
  D.t = t;

  // the drawbridge: falls with some weight, is hauled up slowly, slams in a hurry
  let openT = 0;
  if (st === S.SPECIAL) openT = 1;
  else if (st === S.DYING) openT = A.smooth((T - 1.3) / 0.9);
  if (fresh) { D.open = st === S.SPECIAL && T > 1.3 ? 1 : 0; D.spin = sd; D.gear = 0; D.turn = [0, 0, 0, 0, 0, HOW_REST]; D.yaw = u.yaw; D.slew = 0; D.rock.reset(); D.list.reset(); D.bell = D.bellV = 0; D.k = 0; }
  else {
    const rate = (openT > D.open ? 1 / 1.25 : st === S.SPECIAL2 ? 1 / 1.1 : 1 / 0.8) * dt;
    D.open += Math.max(-rate, Math.min(rate, openT - D.open));
  }
  const open = D.open, swing = A.smooth(open);
  const bounce = st === S.SPECIAL && T > 1.2 && T < 2.4 ? Math.abs(Math.sin((T - 1.2) * 8)) * Math.exp(-(T - 1.2) * 4) * 0.12 : 0;
  // Going down with the hull, the bridge is pushed up by the ground.
  const sink = st === S.DYING ? A.clamp01((T - 2.4) / 2.6) ** 2 : 0, drop = DROP * swing - bounce - 0.62 * sink * swing;
  p.rot('ramp', -drop, 0, 0);

  const die = st === S.DYING ? T : 0;
  let dx = 0, dy = 0, dz = 0, rx = 0, ry = 0, rz = 0, all = 1;
  const k = die ? 0 : A.clamp01(u.speed / 1.6);
  // engine shudder at rest, a slow heave on the move
  dy += Math.sin(t * 9 + sd) * 0.012 + Math.sin(u.walk * 0.9 + sd) * 0.07 * k;
  rx += Math.sin(u.walk * 0.55 + sd) * 0.008 * k;
  rz += Math.sin(u.walk * 0.37 + sd * 2) * 0.009 * k;
  const fl = A.flinch(u, 7);
  // the whole church rocks on its springs from its own guns
  rx += D.rock.step(0, 4.2, dt); rz += D.list.step(0, 4.2, dt);
  if (fl > 0) { rx += fl * 0.006 * Math.sin(u.hitTime * 30); dz += fl * 0.04; }
  if (st === S.STAGGER) { const b = Math.exp(-T * 1.4) * A.smooth(T / 0.2); rz += 0.03 * b * Math.sin(T * 7); rx += 0.022 * b; }
  if (die > 0) {
    const shake = (1 - A.smooth((die - 4.4) / 1.2)) * A.smooth(die / 0.2);
    dx += Math.sin(t * 27) * 0.1 * shake; dz += Math.sin(t * 21 + 1) * 0.1 * shake;
    dy -= 1.5 * sink; rx -= 0.075 * sink; rz += 0.11 * sink;
    ry += Math.sin(t * 11) * 0.012 * shake;
    all = 1 + 0.5 * shake * Math.sin(t * 19);
    if (die > 4.6) all = A.lerp(all, 0.15, A.smooth((die - 4.6) / 1));
  }
  p.rot('hull', rx, ry, rz);
  // the bell swings free: with the engine, harder when it starts, stops, fires or dies
  D.bellV += (k - D.k) * 2.2 + (die > 0 && die < 4.6 ? Math.sin(t * 3.4) * 7 * dt : 0) + Math.sin(t * 2.6 + sd) * k * 0.9 * dt;
  D.k = k;
  D.bellV += (-7.5 * Math.sin(D.bell) - 0.5 * D.bellV) * dt;
  D.bell = Math.max(-1.3, Math.min(1.3, D.bell + D.bellV * dt));
  p.rot('bell', D.bell - rx, 0, 0);
  p.move('hull', dx, dy, dz);
  p.glow('hull', 1 + 0.14 * Math.sin(t * 1.3 + sd) + 0.35 * swing);

  // the chains pay out with the bridge
  const cy = SILL_Y + CHAIN_HOLD * Math.cos(drop) - CHAIN[1], cz = SILL_Z - CHAIN_HOLD * Math.sin(drop) - CHAIN[2];
  if (open < 0.02) p.hide('chains');
  else { p.rot('chains', Math.atan2(-cz, -cy), 0, 0); p.scale('chains', 2 * Math.hypot(cy, cz) / CHAIN_M); }

  // tracks: the lower run stays put on the ground, the upper one overtakes the hull; turning, the outer one runs ahead
  D.slew += wrapAngle(u.yaw - D.yaw) * TRACK_X;
  D.yaw = u.yaw;
  for (const [tag, side] of SIDES) {
    const walk = u.walk + side * D.slew, step = frac(walk / LINK) * LINK, roll = frac(walk / R_OUT / STEP) * STEP;
    p.move(`top${tag}`, 0, 0, -step);
    p.move(`bottom${tag}`, 0, 0, step);
    p.rot(`sprocket${tag}F`, -roll, 0, 0);
    p.rot(`sprocket${tag}R`, -roll, 0, 0);
    if (die > 3) {
      const s = tag === 'L' ? -1 : 1, q = A.smooth((die - 3) / 1.6);
      p.rot(`banner${tag}`, 0, 0, s * 0.7 * q);
    } else p.rot(`banner${tag}`, Math.sin(t * 1.15 + sd + (tag === 'L' ? 0 : 2)) * (0.05 + 0.05 * k), 0, (tag === 'L' ? -1 : 1) * (0.04 + 0.03 * (1 + Math.sin(t * 1.4 + sd))));
  }

  // furnace
  D.spin += dt * (0.25 + 2.6 * swing + (die > 0 ? 4 : 0));
  p.rot('coreRing', 0, 0, D.spin);
  p.glow('coreRing', 0.8 + 0.9 * swing);
  const beat = Math.max(0, Math.sin(t * 2.4 + sd)) ** 4;
  let heat = 0.8 + 0.25 * beat + (0.75 + 0.25 * Math.sin(t * 5)) * swing;
  if (die > 0) heat = die < 4.6 ? 2 + 2.5 * A.smooth(die / 4.6) + Math.sin(t * 15) : 5 * Math.exp(-(die - 4.6) * 1.4);
  p.glow('core', heat);
  p.scale('core', 1 + 0.03 * beat + 0.045 * swing * (0.6 + 0.4 * Math.sin(t * 5)));

  // tower guns: each on its own target from the `aim` event, otherwise a slow watch over its quarter
  const turn = D.turn, ease = fresh ? 1 : 1 - Math.exp(-dt * 4.5);
  for (let i = 0; i < 2; i++) {
    const [tag, s] = SIDES[i], id = `gun${tag}`;
    if (u.lost(id)) { p.hide(id); continue; }
    let yaw = -s * 0.22 + Math.sin(t * 0.31 + i * 2.1 + sd) * 0.3, pitch = 0.05 + Math.sin(t * 0.47 + i * 1.7) * 0.05, warn = 0;
    const order = D.aims?.[i];
    if (order) {
      order.t0 ??= t;
      const age = t - order.t0, lay = order.ms / 1000;
      if (age >= 0 && age < lay + 1.1) {
        [yaw, pitch] = layOn(u, s * GUN_X, GUN_Y, GUN_Z, order);
        pitch = Math.max(-0.55, Math.min(0.5, pitch));
        warn = age < lay ? age / lay : 0;
      }
    }
    const j = i * 2;
    turn[j] += wrapAngle(yaw - turn[j]) * ease;
    turn[j + 1] += (pitch - turn[j + 1]) * ease;
    let recoil = 0;
    const shot = D.fires?.[i];
    if (shot) {
      if (shot.t0 === undefined) { shot.t0 = t; D.rock.kick(0.013, 4.2); D.list.kick(-s * Math.sin(turn[j]) * 0.02 + s * 0.006, 4.2); D.bellV += 0.5; }
      const age = t - shot.t0;
      if (age >= 0 && age < 1.2) recoil = Math.exp(-age * 5.5);
    }
    p.rot(id, 0, turn[j], 0);
    p.rot(`${id}Barrels`, turn[j + 1] + recoil * 0.06, 0, 0);
    p.move(`${id}Barrels`, 0, 0, recoil * 0.85);
    p.glow(id, 0.85 + 0.2 * Math.sin(t * 2.1 + i * 1.6) + 1.5 * warn + 1.2 * recoil);
    p.glow(`${id}Barrels`, 1 + 2.4 * warn);
  }

  // howitzer: comes round and up for a salvo
  if (u.lost('howitzer')) p.hide('howitzer');
  else {
    let yaw = Math.sin(t * 0.19 + sd) * 0.18, pitch = HOW_REST, warn = 0;
    const order = D.salvo;
    if (order) {
      order.t0 ??= t;
      const age = t - order.t0, lay = order.ms / 1000;
      if (age >= 0 && age < lay + 3.4) {
        yaw = layOn(u, 0, HOW_Y, HOW_Z, order)[0];
        pitch = 0.95;
        warn = age < lay ? age / lay : 0.6;
      }
    }
    turn[4] += wrapAngle(yaw - turn[4]) * (fresh ? 1 : 1 - Math.exp(-dt * 2.6));
    turn[5] += (pitch - turn[5]) * (fresh ? 1 : 1 - Math.exp(-dt * 2.6));
    let recoil = 0;
    if (D.lob) {
      if (D.lob.t0 === undefined) { D.lob.t0 = t; D.rock.kick(0.026, 4.2); D.bellV += 1.1; }
      const age = t - D.lob.t0;
      if (age >= 0 && age < 1) recoil = Math.exp(-age * 7);
    }
    p.rot('howitzer', 0, turn[4], 0);
    p.rot('howitzerBarrels', turn[5] - HOW_REST, 0, 0);
    p.move('howitzerBarrels', 0, -recoil * 0.45, recoil * 0.55);
    p.glow('howitzer', 0.85 + 0.2 * Math.sin(t * 1.7 + 1) + 1.6 * warn + 1.4 * recoil);
    p.glow('howitzerBarrels', 1 + 2 * warn + 2 * recoil);
  }
  p.glowAll(all);
}

/** Continuous effects: exhaust, the dust under the tracks, burning gun mounts and the death blasts. */
function frame(u, dt, ctx) {
  const fx = ctx?.fx;
  if (!fx?.emit || !ctx.partPoint || u.dist > 300) return;
  const D = u.data, st = u.state, T = u.stateTime;
  const at = (part, x, y, z) => ctx.partPoint(part, [x, y, z]);
  D.fxT = (D.fxT || 0) - dt;
  if (D.fxT > 0) return;
  if (st === S.DYING) {
    D.fxT = T < 5 ? 0.24 : 0.6;
    const pt = at('hull', (Math.random() - 0.5) * 10, 3 + Math.random() * 9, (Math.random() - 0.5) * 18);
    if (!pt) return;
    if (T < 5.1) {
      fx.explosion?.(pt[0], pt[1], pt[2], 2 + Math.random() * 2.6, 'core');
      fx.sparks?.(pt[0], pt[1], pt[2], 14, { speed: 10, size: 1.5, life: 0.7 });
    }
    fx.emit('smoke', pt, { count: 6, scale: 2.8 });
    if (!D.boomed && T >= 5.1) {
      D.boomed = true;
      const c = at('hull', 0, 7, 0);
      if (c) {
        fx.explosion?.(c[0], c[1], c[2], 10, 'core');
        fx.emit('dust', [c[0], u.y + 0.5, c[2]], { count: 44, scale: 6.5 });
        fx.shards?.(c[0], c[1], c[2], 44, 0.35);
        fx.shakeAt?.(c[0], c[1], c[2], 130);
      }
    }
    return;
  }
  D.boomed = false;
  D.fxT = 0.3;
  const [sx, sy] = STACKS[(D.stack = ((D.stack ?? 0) + 1) % STACKS.length)];
  const top = at('hull', sx, sy + 0.5, 9.7);
  if (top) fx.emit('smoke', top, { count: 3, scale: st === S.SPECIAL ? 2.8 : 1.9 });
  if (u.speed > 0.35) {
    for (const s of [-1, 1]) {
      const pt = at(`belt${s < 0 ? 'L' : 'R'}`, s * TRACK_X, 0.3, Math.random() < 0.5 ? 9.2 : -9.2);
      if (pt) fx.emit('dust', pt, { count: 5, scale: 2.6 });
    }
    D.rumble = (D.rumble ?? 0) + 1;
    if (D.rumble % 4 === 0) fx.shakeAt?.(u.x, u.y, u.z, 22);
  }
  if (st === S.SPECIAL && T > 1) {
    const pt = at('hull', (Math.random() - 0.5) * 3.6, 2.2, -9.4);
    if (pt) fx.emit('ember', pt, { count: 5, scale: 1.6 });
  }
  if (!u.parts) return;
  for (const [id, x, y, z] of [['gunL', -GUN_X, GUN_SEAT, GUN_Z], ['gunR', GUN_X, GUN_SEAT, GUN_Z], ['howitzer', 0, HOW_SEAT, HOW_Z]]) {
    if (!u.lost(id) || Math.random() > 0.7) continue;
    const pt = at('hull', x, y + 0.3, z);
    if (pt) {
      fx.emit('smoke', pt, { count: 3, scale: 2 });
      fx.emit('ember', pt, { count: 3, scale: 1.1 });
    }
  }
}

function custom(name, args, ctx) {
  const unit = ctx?.unit;
  if (!unit) return;
  const D = unit.data, fx = ctx.fx;
  const point = (part, local) => ctx.partPoint?.(part, local);
  switch (name) {
    case 'aim': (D.aims ??= [null, null])[args[0]] = { x: args[1], y: args[2], z: args[3], ms: args[4] }; break;
    case 'fire': (D.fires ??= [null, null])[args[0]] = {}; break;
    case 'salvo': D.salvo = { x: args[0], y: args[1], z: args[2], ms: args[3] }; break;
    case 'lob': D.lob = {}; break;
    case 'roll': {
      const pt = point('hull', [0, 0.6, -12.5]);
      if (pt) fx?.emit?.('dust', pt, { count: 16, scale: 2.8 });
      break;
    }
    case 'slam': {
      const pt = point('hull', [0, 4.2, -10]);
      if (pt && fx?.sparks) { fx.sparks(pt[0], pt[1], pt[2], 32, { speed: 11, size: 1.6, life: 0.6 }); fx.shakeAt?.(pt[0], pt[1], pt[2], 60); }
      break;
    }
    case 'collapse': fx?.shakeAt?.(unit.x, unit.y, unit.z, 100); break;
    default: break;
  }
}

export default {
  id: 'basilica',
  motion: { sway: ['hull'], lean: 1.8, fall: null, free: ['bell', 'coreRing', 'chains', ...['L', 'R'].flatMap(s => [`top${s}`, `bottom${s}`, `sprocket${s}F`, `sprocket${s}R`])] },
  deathTime: 5.6,
  build,
  pose,
  frame,
  custom,
};
