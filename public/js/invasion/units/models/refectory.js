// REFECTORY: a dining hall on six legs. Its ovens open, a tray of fresh machines comes down on a hoist; soldiers ride on
// its roof (extras/strider/). `u.lean` { roll, pitch, drop } is the server's pose of the body: the hall is drawn exactly
// there and nothing else moves it, or the riders would see their floor shake. The legs find their own footing: two
// tripods in turn, each foot stays where it came down until the body has walked past it.
// SPECIAL serves, SPECIAL2 is down on its knees, DYING is the boiler's last five seconds.
import { kit as K, UNIT_STATE as S } from '../kit.js';
import { clamp, smooth, wrapAngle } from '../rig.js';
import { BODY, CHIMNEYS, DECK, HATCH, HIP, LEGS, SERVE, STRIDER_DECK, trayAt } from '../../../../../shared/invasion/extras/strider.js';
import { worldToDeck } from '../../../../../shared/moving-deck.js';
import { build, BAIL, CHAIN_M, GRATE, GUN, HOOK, REST } from './refectory-build.js';

const STEP_S = 0.85, LIFT = 2.3, REACH = 1.55, LEAD_S = STEP_S + 1.05;
/** The two tripods. */
const GROUP = { legL1: 0, legR2: 0, legL3: 0, legR1: 1, legL2: 1, legR3: 1 };
const STILL = Object.freeze({ roll: 0, pitch: 0, drop: 0 });
const _flat = { x: 0, y: 0, z: 0, yaw: 0, roll: 0, pitch: 0 }, _p = { x: 0, y: 0, z: 0 }, _t = { y: 0, z: 0 };

const restX = (leg, drop) => leg.side * (HIP.footX + HIP.spread * clamp(drop / BODY.drop, 0, 1));

/** Where the feet stand and which are on their way. World positions in D.feet: { x, y, z, t (< 0 waiting, 1 down), from, to }. */
function stepFeet(D, u, dt, fresh, lean) {
  const c = Math.cos(u.yaw), s = Math.sin(u.yaw), floor = u.y + lean.drop;
  const world = (leg, ahead) => {
    const lx = restX(leg, lean.drop), lz = leg.footZ;
    return [u.x + lx * c + lz * s - s * u.speed * ahead, u.z - lx * s + lz * c - c * u.speed * ahead];
  };
  if (fresh) {
    D.feet = LEGS.map(leg => { const [x, z] = world(leg, 0); return { x, y: floor, z, t: 1, from: [x, floor, z], to: [x, floor, z], ask: false }; });
    D.landed = [];
    return;
  }
  if (!(dt > 0)) return;
  const kneeling = lean.drop > 0.05, busy = [false, false], late = [0, 0];
  LEGS.forEach((leg, i) => {
    const f = D.feet[i], g = GROUP[leg.id];
    if (f.t < 1) {
      f.t = Math.min(1, f.t + dt / STEP_S);
      const k = smooth(f.t);
      if (f.t > 0) {
        f.x = f.from[0] + (f.to[0] - f.from[0]) * k; f.z = f.from[2] + (f.to[2] - f.from[2]) * k;
        f.y = f.from[1] + (f.to[1] - f.from[1]) * k + Math.sin(Math.PI * f.t ** 1.3) * LIFT;
      }
      if (f.t >= 1 && !u.lost(leg.id)) D.landed.push([f.x, f.y, f.z]);
      if (f.t < 1) busy[g] = true;
      if (!kneeling) return;
    }
    const [x, z] = world(leg, 0);
    if (kneeling) {
      // The feet give way outward as it goes down and are drawn in again as it rises.
      const q = 1 - Math.exp(-dt * 5);
      f.t = 1; f.x += (x - f.x) * q; f.z += (z - f.z) * q; f.y += (floor - f.y) * q;
      return;
    }
    late[g] = Math.max(late[g], Math.hypot(f.x - x, f.z - z));
  });
  if (kneeling) return;
  const g = late[0] >= late[1] ? 0 : 1;
  if (late[g] < (u.speed > 0.25 ? REACH : 0.9) || busy[0] || busy[1]) return;
  LEGS.forEach((leg, i) => {
    if (GROUP[leg.id] !== g) return;
    const f = D.feet[i], [x, z] = world(leg, LEAD_S);
    f.t = -0.09 * (i % 3);
    f.from = [f.x, f.y, f.z]; f.to = [x, floor, z]; f.ask = true;
  });
}

/** Two bones from the hip to a foot, in the hall's own space. */
function bend(p, leg, x, y, z) {
  const s = leg.side, dx = (x - s * HIP.x) * s, dy = y - HIP.y, dz = z - leg.hipZ, U = HIP.upper, L = HIP.lower;
  const r = Math.hypot(dx, dz), d = clamp(Math.hypot(r, dy), L - U + 0.05, U + L - 0.05);
  const thigh = Math.min(1.5, Math.atan2(dy, r) + Math.acos(clamp((U * U + d * d - L * L) / (2 * U * d), -1, 1)));
  const shin = Math.atan2(dy - Math.sin(thigh) * U, r - Math.cos(thigh) * U), n = leg.id.slice(3), a = thigh - REST.thigh;
  p.rot(`thigh${n}`, 0, Math.atan2(-dz * s, dx), s * a);
  p.rot(leg.id, 0, 0, s * (wrapAngle(shin - REST.shin) - a));
}

const _lay = [0, 0];
function layOn(u, x, y, z, at) {
  const c = Math.cos(u.yaw), s = Math.sin(u.yaw), wx = at.x - (u.x + x * c + z * s), wz = at.z - (u.z - x * s + z * c);
  _lay[0] = Math.atan2(-wx, -wz) - u.yaw;
  _lay[1] = Math.atan2(at.y - (u.y + y), Math.hypot(wx, wz));
  return _lay;
}

function pose(p, u, t) {
  const D = u.data, st = u.state, T = u.stateTime, lean = u.lean ?? STILL, sd = u.seed * 6.283;
  let dt = D.t === undefined ? -1 : t - D.t;
  const fresh = dt < 0 || dt > 1 || !D.feet;
  if (fresh) dt = 0;
  D.t = t;
  _flat.roll = lean.roll; _flat.pitch = lean.pitch;
  p.rot('hall', lean.pitch, 0, lean.roll);

  // ---- legs
  stepFeet(D, u, dt, fresh, lean);
  const c = Math.cos(u.yaw), s = Math.sin(u.yaw);
  LEGS.forEach((leg, i) => {
    if (u.lost(leg.id)) {
      // The stump hangs and kicks.
      p.rot(`thigh${leg.id.slice(3)}`, 0, 0, leg.side * (-1.15 + Math.sin(t * 5.3 + i * 2) * 0.07 + Math.max(0, Math.sin(t * 1.7 + i)) ** 6 * 0.35));
      return;
    }
    const f = D.feet[i], dx = f.x - u.x, dz = f.z - u.z;
    worldToDeck(STRIDER_DECK, _flat, dx * c - dz * s, f.y - u.y + HIP.ankle, dx * s + dz * c, _p);
    bend(p, leg, _p.x, _p.y, _p.z);
  });

  // ---- ovens: doors, tray, hoist
  const down = lean.drop > BODY.drop * 0.85, dying = st === S.DYING, serving = st === S.SPECIAL;
  if (serving && D.serveAt !== t - T) { if (!(Math.abs((D.serveAt ?? -99) - (t - T)) < 1)) D.bellV = 5; D.serveAt = t - T; }
  const want = serving ? 1 : dying ? 0.75 : st === S.SPECIAL2 && T > 0.8 ? 0.6 : 0;
  if (fresh) { D.open = want; D.lid = 0; D.turn = [-1, 1].flatMap(side => [-side * Math.PI / 2, 0]); D.wheel = 0; D.bell = 0; D.bellV = 0; D.ladder = down ? 1 : 0; }
  const rate = dt / (want > D.open ? SERVE.doorMs / 1000 : serving ? 1.2 : 0.8);
  D.open += clamp(want - D.open, -rate, rate);
  const open = smooth(D.open) * 1.95, slack = down && !serving ? Math.sin(t * 2.3 + sd) * 0.05 : 0;
  p.rot('doorL', 0, open + slack, 0);
  p.rot('doorR', 0, -open * (down && !serving ? 0.72 : 1) - slack, 0);
  const glow = 0.85 + 0.15 * Math.sin(t * 6 + sd) * Math.sin(t * 2.3);
  p.glow('doorL', glow + D.open); p.glow('doorR', glow + D.open);
  const ms = D.serveAt === undefined ? Infinity : (t - D.serveAt) * 1000;
  let hung = false;
  if (ms > 0 && ms < SERVE.stepOffMs + 2100 && D.open > 0.1) {
    trayAt(ms, lean.drop, _t);
    worldToDeck(STRIDER_DECK, _flat, 0, _t.y, _t.z, _p);
    p.move('tray', _p.x, _p.y - SERVE.tray.y, _p.z + 6);
    p.rot('tray', Math.sin(t * 1.9) * 0.02, 0, Math.sin(t * 1.3 + 1) * 0.02);
    const dy = _p.y + BAIL - HOOK[1], dz = _p.z - HOOK[2];
    if (_p.z < -9.2) { hung = true; p.rot('chain', Math.atan2(-dz, -dy), 0, 0); p.scale('chain', Math.hypot(dy, dz) / CHAIN_M); }
  } else p.hide('tray');
  if (!hung) p.hide('chain');

  // ---- roof: lid, valve wheel (extras/strider sets data.valve), ladders, bell
  const lid = down || serving || dying ? 1 : 0;
  D.lid += clamp(lid - D.lid, -dt * 2.2, dt * 2.2);
  if (u.lost('hatch')) p.hide('hatch'); else p.rot('hatch', smooth(D.lid) * 1.95, 0, 0);
  D.wheel += dt * (dying ? 9 : (D.valve ?? 0) > 0 ? 4.5 : 0);
  p.rot('wheel', 0, D.wheel, 0);
  D.ladder += clamp((down ? 1 : 0) - D.ladder, -dt * 1.6, dt * 1.6);
  for (const id of ['ladderL', 'ladderR']) if (D.ladder < 0.02) p.hide(id); else { p.scale(id, 0.06 + 0.94 * smooth(D.ladder)); p.glow(id, 1.2 + 0.5 * Math.sin(t * 5)); }
  D.bellV += (-9 * Math.sin(D.bell) - 0.55 * D.bellV + u.speed * 0.7 * Math.sin(t * 2.1) + (dying ? 9 * Math.sin(t * 6) : 0)) * dt;
  D.bell = clamp(D.bell + D.bellV * dt, -1.1, 1.1);
  p.rot('bell', D.bell, 0, D.bell * 0.3);

  // ---- guns
  const ease = fresh ? 1 : 1 - Math.exp(-dt * 4.5);
  [['gunL', -1], ['gunR', 1]].forEach(([id, side], i) => {
    if (u.lost(id)) { p.hide(id); return; }
    let yaw = -side * Math.PI / 2 + Math.sin(t * 0.37 + i * 2 + sd) * 0.45, pitch = -0.1 + Math.sin(t * 0.51 + i) * 0.08, warn = 0, kick = 0;
    const order = D.aims?.[i], shot = D.fires?.[i];
    if (order) {
      order.t0 ??= t;
      const age = t - order.t0, lay = order.ms / 1000;
      if (age >= 0 && age < lay + 0.9) { [yaw, pitch] = layOn(u, side * GUN[0], GUN[1], GUN[2], order); pitch = clamp(pitch, -0.8, 0.4); warn = age < lay ? age / lay : 0; }
    }
    if (shot) { shot.t0 ??= t; kick = t >= shot.t0 ? Math.exp(-(t - shot.t0) * 5.5) : 0; }
    const turn = D.turn, j = i * 2;
    turn[j] += wrapAngle(yaw - turn[j]) * ease;
    turn[j + 1] += (pitch - turn[j + 1]) * ease;
    p.rot(id, turn[j + 1] + kick * 0.05, turn[j], 0);
    p.move(id, Math.sin(turn[j]) * kick * 0.6, 0, Math.cos(turn[j]) * kick * 0.6);
    p.glow(id, 0.9 + 2.4 * warn + kick);
  });

  // The windows blaze as the pressure rises.
  p.glow('hall', dying ? 1.1 + 0.55 * T + 0.35 * Math.sin(t * 17) : 0.9 + 0.12 * Math.sin(t * 3.1 + sd) + 0.35 * D.open);
}

/** Continuous effects: chimneys, footfalls, open ovens, torn hips and the boiler blowing off. */
function frame(u, dt, ctx) {
  const fx = ctx?.fx, D = u.data, st = u.state;
  if (!fx?.emit || !D.feet) return;
  const at = (x, y, z) => ctx.partPoint('hall', [x, y, z]), ground = u.y + (u.lean?.drop ?? 0), app = ctx.ctx;
  // A foot looks for its own ground: a wall, a roof, the bottom of a trench.
  for (const f of D.feet) if (f.ask) {
    f.ask = false;
    const y = app?.groundAt?.(f.to[0], ground + 3, f.to[2]);
    if (Number.isFinite(y)) f.to[1] = clamp(y, ground - 3.5, ground + 3.5);
  }
  for (const p of D.landed.splice(0)) {
    fx.emit('dust', [p[0], p[1] + 0.2, p[2]], { count: 7, scale: 2.4 });
    fx.shakeAt?.(p[0], p[1], p[2], 46);
    app?.sound?.('strider_step', p, { gain: 0.9, ref: 22, max: 260, cat: 'boss', priority: 2.4 });
  }
  if (u.dist > 320) return;
  D.fxT = (D.fxT || 0) - dt;
  if (D.fxT > 0) return;
  const dying = st === S.DYING;
  D.fxT = dying ? 0.12 : 0.26;
  D.stack = ((D.stack ?? 0) + 1) % 3;
  const [cx, cz] = CHIMNEYS[D.stack], top = at(cx, 18.2, cz);
  if (top) {
    fx.emit('smoke', top, { count: dying ? 6 : 3, scale: st === S.SPECIAL ? 3 : dying ? 3.6 : 2.1 });
    if (dying || st === S.SPECIAL) fx.emit('ember', top, { count: dying ? 8 : 3, scale: 1.6 });
  }
  if (dying) {
    // Rivets fly.
    const p = at((Math.random() < 0.5 ? -4.3 : 4.3), 7.6 + Math.random() * 4, (Math.random() - 0.5) * 17);
    if (p) { fx.sparks?.(p[0], p[1], p[2], 9, { speed: 15, size: 1.4, life: 0.8 }); if (Math.random() < 0.35) fx.shards?.(p[0], p[1], p[2], 3, 0.16); }
  }
  if (st === S.SPECIAL || st === S.SPECIAL2) {
    const p = at((Math.random() - 0.5) * 4, 8 + Math.random() * 2, -9.6), h = at(HATCH.x, DECK.y + 0.9, HATCH.z);
    if (p) fx.emit('ember', p, { count: 4, scale: 1.4 });
    if (h && Math.random() < 0.5) fx.emit('smoke', h, { count: 2, scale: 1.4 });
  }
  if (!u.parts) return;
  for (const leg of LEGS) if (u.lost(leg.id) && Math.random() < 0.3) {
    const p = at(leg.side * HIP.x, HIP.y, leg.hipZ);
    if (p) { fx.emit('smoke', p, { count: 2, scale: 1.7 }); fx.sparks?.(p[0], p[1], p[2], 5, { speed: 6, size: 1, life: 0.5 }); }
  }
}

const LOUD = { ref: 30, max: 340, cat: 'boss', priority: 3 };

function custom(name, args, ctx) {
  const unit = ctx?.unit;
  if (!unit) return;
  const D = unit.data, fx = ctx.fx, sound = (id, p, o = {}) => p && ctx.ctx?.sound?.(id, p, { gain: 0.9, ...LOUD, ...o });
  const at = (x, y, z) => ctx.partPoint?.('hall', [x, y, z]);
  switch (name) {
    case 'aim': (D.aims ??= [null, null])[args[0]] = { x: args[1], y: args[2], z: args[3], ms: args[4] }; break;
    case 'fire': (D.fires ??= [null, null])[args[0]] = {}; break;
    case 'serve': sound('strider_bell', at(-3.6, 10.6, -10.3)); sound('strider_doors', at(0, 9, -9.5), { delay: 0.15 }); break;
    case 'slam': {
      const p = at(0, 9, -9.8);
      if (p) { fx?.sparks?.(p[0], p[1], p[2], 30, { speed: 10, size: 1.5, life: 0.6 }); fx?.shakeAt?.(p[0], p[1], p[2], 50); }
      sound('strider_slam', p);
      break;
    }
    case 'kneel': {
      const p = at(args[0] * 5, 8, 0);
      sound('strider_kneel', p);
      break;
    }
    case 'rise': sound('strider_rise', at(0, 8, 0)); break;
    case 'pour': {
      const p = at(...GRATE);
      if (p) for (let i = 0; i < 3; i++) fx?.emit?.('ember', p, { count: 14, scale: 2.2 });
      sound('strider_pour', p, { args: [args[0] / 1000] });
      break;
    }
    case 'boil': sound('strider_boil', at(0, 14, 5), { args: [5], gain: 1, ref: 45, max: 420 }); break;
    default: break;
  }
}

const PARTS = ['hall', 'doorL', 'doorR', 'tray', 'chain', 'hatch', 'wheel', 'bell', 'ladderL', 'ladderR', 'gunL', 'gunR',
  ...LEGS.flatMap(({ id }) => [`thigh${id.slice(3)}`, id])];

export default {
  id: 'refectory',
  // The deck is where the server says: no sway, no hit reaction, no cross-fade.
  motion: { sway: [], torso: null, lean: 0, hit: 0, fall: null, free: PARTS },
  deathTime: 5,
  // A hall that lights up whole at every hit would blind whoever stands on it.
  flash: 0.12,
  // Burst from the inside: nothing of the hall is left in one piece (extras/strider throws the walls about).
  shatters: ['hall'],
  build,
  pose,
  frame,
  custom,
};
