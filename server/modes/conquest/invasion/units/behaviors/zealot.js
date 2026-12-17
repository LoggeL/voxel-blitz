// ZEALOT. Cheap Iron Choir infantry in a hurry: it sprints at the nearest defender and sprays a belt-fed rifle
// from the hip the whole way. The aim is hopeless, the noise is not: every round is a bolt and a flash, near
// misses rattle the soldiers they pass, hulls get scratched. Up close it bites.
//
//   run     at the nearest defender, own pace, firing in bursts of ~10 rounds with a pause between them
//   bite    adjacent: a short windup, then a strike (WINDUP, ATTACK); walls in its way are bitten down too
// Parts: shoot off the rifle (`gun`) and it drops it and sprints on to bite, faster than before; the ammunition
// pack on its back (`pack`, brittle) trips it when hit (a short STAGGER) and leaves it dry when it bursts, a
// few rounds, then a long pause. Answers: kill them as they come, strafe (the spray follows the target
// only loosely), cover, or shoot the pack.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';

export const ZEALOT = Object.freeze({
  sight: 50,
  /** Runs at the target from this far (m), and sprays it from this far. */
  chase: 40,
  range: 45,
  pace: Object.freeze([0.95, 1.2]),
  stopRange: Object.freeze([1, 4]),
  spray: Object.freeze({ rounds: Object.freeze([9, 14]), gapMs: 120, pauseMs: Object.freeze([700, 1300]), damage: 3, spread: 0.1 }),
  /** The pack gone: short bursts, long pauses. */
  dry: Object.freeze({ rounds: Object.freeze([4, 6]), pauseMs: Object.freeze([1800, 2600]) }),
  /** A hit on the pack of at least this much trips the unit for staggerMs; it can be tripped again after cooldownMs. */
  trip: Object.freeze({ minDamage: 3, staggerMs: 600, cooldownMs: 3000 }),
  bite: Object.freeze({ range: 1.2, windupMs: 280, recoverMs: 320, damage: 12, cooldownMs: 900, knockback: 3 }),
  /** Without the rifle: sprints this much faster, bites this much harder. */
  disarmed: Object.freeze({ pace: 1.3, damage: 1.5 }),
});

const Z = ZEALOT;
const between = (api, [a, b]) => a + (b - a) * api.rand();
const flat = (u, p) => Math.hypot(p.x - u.x, p.z - u.z);
const structureTarget = s => ({ kind: 'structure', id: String(s.id), x: s.x + 0.5, z: s.z + 0.5, ref: s });
const valid = t => (t.kind === 'soldier' ? t.ref.state === 'alive'
  : t.kind === 'vehicle' ? t.ref.hp > 0 : t.ref.stage < 3 && t.ref.hp > 0);
const aimPoint = t => [t.ref.x, t.ref.y + (t.kind === 'vehicle' ? 1.4 : 1.1), t.ref.z];

function show(u, api, state) {
  if (u.state !== state) api.setState(u, state);
}

function stand(u, api, dt) {
  api.moveToward(u, dt, u.x, u.z);
  show(u, api, S.IDLE);
}

/** The drawn muzzle of the hip-fired rifle; against a wall the shot leaves from the chest. */
function muzzle(u, api) {
  const at = api.localToWorld(u, [0.14, 1.3, -1.1]);
  return api.solid(at[0], at[1], at[2]) ? [u.x, u.y + 1.3, u.z] : at;
}

/** One round of the burst in progress, or the start of the next one. */
function spray(u, api, enemy, dist) {
  const d = u.data, now = api.now;
  if (dist > Z.range || now < d.nextShot) return;
  if (d.rounds <= 0) {
    const v = api.partLost(u, 'pack') ? Z.dry : Z.spray;
    d.rounds = Math.round(between(api, v.rounds));
    d.pauseMs = between(api, v.pauseMs);
  }
  const to = aimPoint(enemy);
  api.aim(u, to[0], to[1], to[2]);
  api.hitscan(u, { from: muzzle(u, api), to, damage: Z.spray.damage, spread: Z.spray.spread, style: 'bolt', range: Z.range + 15, suppress: true });
  d.nextShot = now + (--d.rounds > 0 ? Z.spray.gapMs : d.pauseMs);
}

function startBite(u, api, target) {
  const b = Z.bite;
  Object.assign(u.data, { phase: 'bite', target, swung: false, biteAt: api.now + b.windupMs, rounds: 0, nextShot: api.now + b.windupMs + b.recoverMs });
  api.setState(u, S.WINDUP, b.windupMs);
}

function biteStep(u, api, dt) {
  const d = u.data, t = d.target, now = api.now, b = Z.bite;
  if (t.kind !== 'structure' && valid(t)) api.face(u, t.ref.x, t.ref.z, 10, dt);
  api.moveToward(u, dt, u.x, u.z);
  if (now < d.biteAt) return;
  if (!d.swung) {
    d.swung = true;
    api.setState(u, S.ATTACK, b.recoverMs);
    if (valid(t)) {
      const k = api.partLost(u, 'gun') ? Z.disarmed.damage : 1;
      if (t.kind === 'structure') api.damageStructure(t.ref, u.def.wallDps * b.cooldownMs / 1000 * k, u);
      else api.melee(u, t, { damage: b.damage * k, range: b.range + 0.4, knockback: b.knockback });
    }
  }
  if (now >= d.biteAt + b.recoverMs) {
    d.phase = null;
    d.biteReadyAt = now + b.cooldownMs - b.recoverMs;
    api.setState(u, S.IDLE);
  }
}

function run(u, api, dt) {
  const d = u.data, now = api.now, armed = !api.partLost(u, 'gun');
  const enemy = api.findEnemy(u, { range: Z.sight, los: true });
  u.target = enemy?.id ?? null;
  const speed = u.def.speed * d.pace * (armed ? 1 : Z.disarmed.pace);
  if (enemy) {
    const who = enemy.ref, dist = flat(u, enemy), near = Math.abs(who.y - u.y) < 2.5;
    if (armed) spray(u, api, enemy, dist);
    if (dist <= u.def.radius + Z.bite.range + (enemy.kind === 'vehicle' ? 2 : 0) && near) {
      api.face(u, enemy.x, enemy.z, 10, dt);
      if (now >= d.biteReadyAt) startBite(u, api, enemy);
      else stand(u, api, dt);
      return;
    }
    if (dist <= Z.chase && Math.abs(who.y - u.y) < 4) {
      // A wall in the way is bitten down; sliding along it would never get there.
      const wall = api.structureAhead(u, 0.9);
      if (wall) {
        stand(u, api, dt);
        if (now >= d.biteReadyAt) startBite(u, api, structureTarget(wall));
        return;
      }
      if (api.moveToward(u, dt, enemy.x, enemy.z, { speed })) {
        show(u, api, S.MOVE);
        return;
      }
    }
  }
  const move = api.advance(u, dt, { speed, stopRange: d.stopRange });
  if (move.status === 'blocked' && move.structure) {
    if (now >= d.biteReadyAt) startBite(u, api, structureTarget(move.structure));
    else show(u, api, S.IDLE);
    return;
  }
  show(u, api, move.status === 'arrived' ? S.IDLE : S.MOVE);
}

export default {
  spawn(u, api) {
    Object.assign(u.data, {
      phase: null, target: null, rounds: 0, nextShot: api.now + 600 * api.rand(), pauseMs: 0, biteReadyAt: 0, tripAt: 0,
      pace: between(api, Z.pace), stopRange: between(api, Z.stopRange),
    });
  },

  update(u, api, dt) {
    const d = u.data;
    if (api.staggered(u, dt)) {
      d.phase = null;
      d.rounds = 0;
      return;
    }
    if (d.phase === 'bite') return biteStep(u, api, dt);
    return run(u, api, dt);
  },

  onDamage(u, hit, api) {
    const d = u.data;
    if (hit.zone === 'pack' && hit.amount >= Z.trip.minDamage && hit.amount < u.hp && api.now >= d.tripAt && !api.partLost(u, 'pack')) {
      d.tripAt = api.now + Z.trip.cooldownMs;
      api.stagger(u, Z.trip.staggerMs);
      api.custom(u, 'trip');
    }
    return hit.amount;
  },

  onPartDestroyed(u, zoneId, api) {
    // A lost rifle ends the burst in progress; a burst pack is felt from the next burst on.
    if (zoneId === 'gun') u.data.rounds = 0;
    api.custom(u, 'part', zoneId);
  },
};
