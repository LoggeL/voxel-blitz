// MIMIC. It poses as something of yours: an ammo crate nobody built, a stretch of sandbags too many. Folded up it is a
// piece of the scenery: guns, allied soldiers and the radar take it for one. Whoever looks sees it breathe.
//
//   walk    in with the push, until it is close to the line and nobody looks; then it folds up (SPECIAL)
//   posed   it waits (mark A). Who comes within `spring.reach` is bitten; in the middle of an assault it
//           unfolds behind somebody's back by itself. A hit gives it away and leaves it stunned.
//   hunt    on its legs: after soldiers, biting. Lost sight of everybody and unseen, it folds up again.
// extras/bestiary also plants some between two waves.
import DEF, { POSED, STUMP } from '../../../../../../shared/invasion/units/mimic.js';
import { MARK_A, MARK_B } from '../../../../../../shared/invasion/extras/bestiary.js';
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { hold, present, show, structureTarget } from './_common.js';
import { flat, round2, wrap, yawToward } from '../util.js';

export const MIMIC = Object.freeze({
  /** It folds up this close to the works of the front, with no soldier closer than `alone`. */
  pose: Object.freeze({ near: Object.freeze([3, 26]), alone: 13, foldMs: 900, seenRange: 60, lookMs: 500, walkMs: 45000 }),
  spring: Object.freeze({ reach: 2.35, windupMs: 420, hull: 3.6 }),
  /** In an assault it waits this long, then for a back turned within `sneak` metres, then no longer. */
  wake: Object.freeze({ fromMs: 9000, spreadMs: 16000, sneak: 17, latestMs: 45000 }),
  bite: Object.freeze({ range: 1.15, damage: 44, knockback: 9, windupMs: 360, durationMs: 520, cooldownMs: 850, vehicle: 70, structure: 60 }),
  /** Caught posing: the first hit counts more, and it lies there with its mouth open. */
  caught: Object.freeze({ factor: 2.2, staggerMs: 1700 }),
  sight: 34, chase: 1.12, giveUpMs: 7000, poses: 3,
  /** A posed one this far from the front is forgotten. */
  forget: 110,
});

const M = MIMIC;
/** Yaw of a piece whose front looks along each facing (shared/invasion/build.js BUILD_FACINGS). */
export const FACING_YAW = Object.freeze([-Math.PI / 2, Math.PI, Math.PI / 2, 0]);
const legs = (u, api) => api.partsLost(u, ['legsL', 'legsR']);

function stance(u, def) {
  if (u.def === def) return;
  u.def = u.body.unitDef = def;
  for (const sample of u.body.hist) sample.unitDef = def;
}

/** Does a living player have `p` in view? Allied bots do not count: they do not look twice either. */
export function watched(policy, api, p, range = M.pose.seenRange) {
  for (const id of policy.humanIds()) {
    const e = policy.engine.entities.get(id);
    if (!e || e.state !== 'alive') continue;
    const dx = p.x - e.x, dz = p.z - e.z, d = Math.hypot(dx, dz);
    if (d > range) continue;
    if (d < M.pose.alone) return true;
    if (Math.abs(wrap(yawToward(dx, dz) - e.yaw)) > 1.05) continue;
    if (api.canSee({ x: e.x, y: e.y, z: e.z, def: { height: 2 } }, p.x, p.y + 0.8, p.z)) return true;
  }
  return false;
}

/** Level, open ground for a piece two metres wide that looks along `yaw`? */
export function fits(policy, api, x, y, z, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const lx of [-1, 0, 1]) for (const lz of [-0.5, 0.5]) {
    const px = x + lx * c + lz * s, pz = z - lx * s + lz * c;
    if (!api.solid(px, y - 0.5, pz) || api.solid(px, y + 0.5, pz) || api.solid(px, y + 1.5, pz)) return false;
    if (policy.structures.blockingAt(px, pz)) return false;
  }
  return true;
}

/** Close to something it may be taken for a part of? Returns that piece. */
function company(u, api) {
  let best = null, least = M.pose.near[1];
  for (const s of api.structuresNear(u.x, u.z, M.pose.near[1])) {
    if (s.stage >= 3) continue;
    const d = Math.hypot(s.x + 0.5 - u.x, s.z + 0.5 - u.z);
    if (d < least && d > M.pose.near[0] && Math.abs(s.y - u.y) < 3) { least = d; best = s; }
  }
  return best;
}

function fold(u, api, yaw = null) {
  const d = u.data;
  d.mode = 'fold';
  d.poses = (d.poses ?? 0) + 1;
  if (yaw !== null) u.yaw = yaw;
  api.setState(u, S.SPECIAL, M.pose.foldMs);
}

/** From now on it is a crate. */
function freeze(u, api) {
  const d = u.data;
  d.mode = 'posed';
  d.since = api.now;
  d.wakeAt = null;
  u.hidden = true;
  u.target = null;
  u.vx = u.vy = u.vz = 0;
  stance(u, POSED);
  api.setState(u, S.IDLE);
}

function reveal(u, api) {
  const d = u.data;
  d.mode = 'hunt';
  d.seenAt = api.now;
  u.hidden = false;
  stance(u, legs(u, api) >= 2 ? STUMP : DEF);
  api.fx('x_bestiary_unfold', u.n, round2(u.x), round2(u.y), round2(u.z));
}

function snap(u, api, t, windupMs) {
  const d = u.data;
  d.bite = { t, at: api.now + windupMs };
  api.setState(u, S.WINDUP, windupMs);
}

function pose(u, api, dt) {
  const d = u.data, now = api.now, { policy } = api;
  u.vx = u.vz = 0;
  if (!api.solid(u.x, u.y - 0.05, u.z)) { u.y = Math.max(0, u.y - 9 * dt); if (now - d.since > 600) reveal(u, api); return; }
  if (now < (d.sniffAt ?? 0)) return;
  d.sniffAt = now + 120;
  let near = null, least = Infinity;
  for (const t of api.enemiesNear(u.x, u.y, u.z, M.wake.sneak)) {
    const far = flat(u, t) - (t.kind === 'vehicle' ? M.spring.hull - M.spring.reach : 0);
    if (far < least) { least = far; near = t; }
  }
  if (near && least <= M.spring.reach) { reveal(u, api); snap(u, api, near, M.spring.windupMs); return; }
  if (policy.waves?.phase !== 'assault' || policy.waves.queue.length === 0) {
    d.wakeAt = null;
    const post = api.objective();
    if (Math.hypot(u.x - post.x, u.z - post.z) > M.forget && !watched(policy, api, u)) api.kill(u, { silent: true });
    return;
  }
  d.wakeAt ??= now + M.wake.fromMs + api.rand() * M.wake.spreadMs;
  if (now < d.wakeAt) return;
  const behind = near?.kind === 'soldier' && Math.abs(wrap(yawToward(u.x - near.x, u.z - near.z) - near.ref.yaw)) > 1.7;
  if (behind || now > d.wakeAt + M.wake.latestMs) { reveal(u, api); api.setState(u, S.SPECIAL2, 500); d.wait = now + 500; }
}

function bite(u, api, dt) {
  const d = u.data, b = d.bite, now = api.now, B = M.bite;
  if (u.state === S.WINDUP) {
    if (present(b.t) && b.t.kind !== 'structure') api.face(u, b.t.ref.x, b.t.ref.z, 9, dt);
    // Into the bite with its whole weight, unless it has nothing to jump with.
    hold(u, api, dt);
    if (now < b.at) return;
    api.setState(u, S.ATTACK, B.durationMs);
    const toothless = api.partLost(u, 'lid') ? 0.4 : 1, t = b.t;
    if (present(t)) {
      if (t.kind !== 'structure') { t.x = t.ref.x; t.y = t.ref.y; t.z = t.ref.z; }
      const damage = t.kind === 'soldier' ? B.damage : t.kind === 'vehicle' ? B.vehicle : B.structure;
      if (api.melee(u, t, { damage: damage * toothless, range: B.range, knockback: B.knockback })) api.custom(u, 'chomp');
    }
    return;
  }
  hold(u, api, dt);
  if (now < u.stateUntil) return;
  d.bite = null;
  d.biteAt = now + B.cooldownMs;
  show(u, api, S.IDLE);
}

function hunt(u, api, dt) {
  const d = u.data, now = api.now, { policy } = api, stuck = legs(u, api) >= 2;
  if (stuck) stance(u, STUMP);
  if (now < (d.wait ?? 0)) { hold(u, api, dt); return; }
  const t = api.findEnemy(u, { range: M.sight, prefer: 'soldier' });
  if (t) {
    d.seenAt = now;
    u.target = t.id;
    api.aim(u, t.x, t.y + 1, t.z);
    const reach = u.def.radius + M.bite.range + (t.kind === 'vehicle' ? 2 : 0.2);
    if (flat(u, t) <= reach && Math.abs(t.y - u.y) < 2.6) {
      if (now >= (d.biteAt ?? 0)) snap(u, api, t, M.bite.windupMs);
      else { api.face(u, t.x, t.z, 8, dt); hold(u, api, dt); show(u, api, S.IDLE); }
      return;
    }
    if (stuck) { api.face(u, t.x, t.z, 2, dt); hold(u, api, dt); show(u, api, S.IDLE); return; }
    if (flat(u, t) < 20) {
      const wall = api.structureAhead(u, 0.8);
      if (wall && api.tryClimb(u, { maxHeight: 2.4, speed: 3.4, toward: t })) return;
      if (wall && now >= (d.biteAt ?? 0)) { snap(u, api, structureTarget(wall), M.bite.windupMs); return; }
      api.moveToward(u, dt, t.x, t.z, { speed: u.def.speed * M.chase });
      show(u, api, S.MOVE);
      return;
    }
  } else u.target = null;
  if (stuck) { hold(u, api, dt); show(u, api, S.IDLE); return; }

  // Nobody left to bite and nobody looking: back to being furniture.
  const walked = now - (d.born ?? now), inFresh = d.poses ? now - d.seenAt > M.giveUpMs : true;
  if (inFresh && (d.poses ?? 0) < M.poses && u.parts === 0 && now >= (d.lookAt ?? 0) && walked < M.pose.walkMs * 2) {
    d.lookAt = now + M.pose.lookMs;
    const mate = company(u, api);
    if (mate && !policy.finale?.locked && u.y === Math.floor(u.y) && !watched(policy, api, u)) {
      const yaw = FACING_YAW[mate.facing] + (api.rand() < 0.5 ? -1 : 1) * (0.16 + api.rand() * 0.14);
      if (fits(policy, api, u.x, u.y, u.z, yaw)) { d.bags = mate.kind === 'sandbags' || (mate.kind !== 'ammo' && api.rand() < 0.45); fold(u, api, yaw); return; }
    }
  }
  const m = api.advance(u, dt, { speed: u.def.speed * 0.85 });
  if (m.status === 'blocked' && m.structure) {
    if (api.tryClimb(u, { maxHeight: 2.4, speed: 3 })) return;
    if (now >= (d.biteAt ?? 0)) snap(u, api, structureTarget(m.structure), M.bite.windupMs);
    return;
  }
  show(u, api, m.status === 'arrived' ? S.IDLE : S.MOVE);
}

export default {
  /** opts.data: { posed: true, bags } puts it down folded up. */
  spawn(u, api) {
    const d = u.data;
    d.born = d.seenAt = api.now;
    d.mode = 'hunt';
    d.bags = d.bags ?? api.rand() < 0.4;
    if (d.posed) { d.poses = 1; freeze(u, api); }
    d.mark = (u.hidden ? MARK_A : 0) | (d.bags ? MARK_B : 0);
  },

  update(u, api, dt) {
    const d = u.data;
    if (d.mode === 'posed') pose(u, api, dt);
    else if (!api.staggered(u, dt)) {
      if (d.mode === 'fold') { hold(u, api, dt); if (api.now >= u.stateUntil) freeze(u, api); }
      else if (d.bite) bite(u, api, dt);
      else hunt(u, api, dt);
    } else d.bite = null;
    d.mark = (d.mode === 'posed' ? MARK_A : 0) | (d.bags ? MARK_B : 0);
  },

  onDamage(u, hit, api) {
    const d = u.data;
    if (d.mode !== 'posed' && d.mode !== 'fold') return undefined;
    const caught = d.mode === 'posed', by = hit.attacker;
    reveal(u, api);
    api.stagger(u, M.caught.staggerMs);
    if (!caught) return undefined;
    api.fx('x_bestiary_caught', u.n, by && !by.unitBody ? String(by.id) : '', round2(u.x), round2(u.y), round2(u.z));
    if (by && !by.unitBody && !by.bot) api.policy.extras?.get('overkill')?.trick?.(by.id, 'mimic_caught');
    return hit.amount * M.caught.factor;
  },
};
