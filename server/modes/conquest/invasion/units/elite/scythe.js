// ASCENDED SCYTHE: REAPING WHEEL. Hooks: ./README.md
//
// An ordinary scythe is beaten by circling behind it, since its cut only goes forward. This one punishes
// that: if a soldier is still close and outside its front arc when a cut ends, it hauls its blades up
// again and spins a full turn, cutting everything around it.
//
//   tell     WINDUP: blades up, a ring around its feet fills until the cut.
//   counter  back out of the ring instead of going around it, or shoot a raised blade off: that
//            staggers it out of the wheel like out of any other attack.
//   punish   a wheel that cuts nobody leaves it dizzy: STAGGER, core open.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { SCYTHE } from '../behaviors/scythe.js';

export const WHEEL = Object.freeze({
  damage: 34,
  /** A soldier this close to its hull, outside the cut's arc, sets it off. */
  notice: 2.4,
  radius: 3.6,
  maxHeight: 2.2,
  windupMs: 850,
  hitMs: 220,
  spinMs: 520,
  swingMs: 700,
  knockback: 10,
  cooldownMs: 6500,
  recoverMs: 550,
  whiffMs: 1400,
});

const BLADES = ['bladeR', 'bladeL'];

/** A visible soldier within reach who is beside or behind it, or null. */
function flanker(u, api) {
  const fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw);
  for (const t of api.enemiesNear(u.x, u.y, u.z, u.def.radius + WHEEL.notice)) {
    if (t.kind !== 'soldier' || Math.abs(t.y - u.y) > WHEEL.maxHeight) continue;
    const dx = t.x - u.x, dz = t.z - u.z, d = Math.hypot(dx, dz);
    if (d < u.def.radius + 0.3 || (fx * dx + fz * dz) / d >= SCYTHE.slash.arc) continue;
    if (api.canSee(u, t.x, t.y + 1.1, t.z)) return t;
  }
  return null;
}

function reap(u, api) {
  const damage = WHEEL.damage * SCYTHE.power[api.partsLost(u, BLADES)];
  let hits = 0;
  for (const t of api.enemiesNear(u.x, u.y, u.z, WHEEL.radius + 3)) {
    const r = t.kind === 'vehicle' ? WHEEL.radius + 1.5 : WHEEL.radius;
    if (Math.hypot(t.x - u.x, t.z - u.z) > r || Math.abs(t.y - u.y) > WHEEL.maxHeight) continue;
    // Cover works: it does not cut through walls.
    if (t.kind === 'soldier' && !api.canSee(u, t.x, t.y + 1.1, t.z)) continue;
    if (api.melee(u, t, { damage, range: WHEEL.radius + 1, knockback: WHEEL.knockback })) hits++;
  }
  return hits;
}

function start(u, api, e, target) {
  const now = api.now;
  // Borrows the behavior's slash windup, held open: it stands still until this file ends the act,
  // and everything that cancels a slash (stagger, a lost blade) cancels the wheel.
  const act = { kind: 'slash', target, lockAt: 0, at: Infinity };
  u.data.act = act;
  e.wheel = { act, at: now + WHEEL.windupMs, spinAt: 0, yaw: 0, done: false, hits: 0 };
  e.readyAt = now + WHEEL.cooldownMs;
  api.setState(u, S.WINDUP, WHEEL.windupMs);
  api.telegraph(u.x, u.y, u.z, WHEEL.radius, WHEEL.windupMs + WHEEL.hitMs, 'stomp');
}

function turn(u, api, e) {
  const w = e.wheel, d = u.data, now = api.now;
  if (d.act !== w.act || u.state === S.STAGGER || u.motion) {
    if (d.act === w.act) d.act = null;
    e.wheel = null;
    return;
  }
  if (!w.spinAt) {
    if (now < w.at) return;
    w.spinAt = now;
    w.yaw = u.yaw;
    api.setState(u, S.ATTACK, WHEEL.swingMs);
    return;
  }
  const t = now - w.spinAt, k = Math.min(1, t / WHEEL.spinMs);
  u.yaw = w.yaw + Math.PI * 2 * k * k * (3 - 2 * k);
  api.aim(u, u.x - Math.sin(u.yaw) * 3, u.y + 1.2, u.z - Math.cos(u.yaw) * 3);
  if (!w.done && t >= WHEEL.hitMs) {
    w.done = true;
    w.hits = reap(u, api);
  }
  if (t < WHEEL.swingMs) return;
  u.yaw = w.yaw;
  e.wheel = null;
  d.act = null;
  if (w.hits) {
    d.slashAt = now + WHEEL.recoverMs;
    api.setState(u, S.IDLE);
  } else api.stagger(u, WHEEL.whiffMs);
}

export default {
  spawn(u) {
    u.data.eliteWheel = { cut: null, wheel: null, readyAt: 0 };
  },

  step(u, api) {
    const d = u.data, e = d.eliteWheel;
    if (e.wheel) { turn(u, api, e); return; }
    const cut = e.cut, act = d.act;
    if (act?.kind === 'cut' && act.target.kind === 'soldier') { e.cut = act; return; }
    e.cut = null;
    // Only right after a cut that came down and ended by itself.
    if (!cut?.done || act || u.motion || u.state === S.STAGGER || api.now < e.readyAt) return;
    if (api.partsLost(u, BLADES) >= BLADES.length) return;
    const target = flanker(u, api);
    if (target) start(u, api, e, target);
  },
};
