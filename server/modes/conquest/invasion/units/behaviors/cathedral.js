// CATHEDRAL, the wave-12 boss. It walks through walls and buildings toward the post while four flank turrets
// fire on their own, stomps (ring on the ground, then an expanding shockwave that cover or a jump beats) and
// coughs mites out of its belly. Its hp only drains through the heart: with all four knee cores shot out it
// kneels with the chest open (SPECIAL), takes at most `capShare` of its health in that window, gets up again
// and kneels again later. Turrets and knees take damage on their own part health. Explosives and fire that
// land anywhere else are not wasted: a share goes into the nearest knee (then turret), or into the open heart,
// with a ceiling per shooter and weapon so that one support call cannot strip it.
// It marches fast while it has the field to itself and drops to its fighting pace as defenders come near.
//
// Model cues: WINDUP lifts a front leg (side from the stomp event, else aimYaw), ATTACK is the stomp, SPECIAL the
// kneel with open doors (left for IDLE as soon as the doors slam), SPECIAL2 the belly hatch, DYING the collapse.
// custom events: aim(turret, x,y,z) ahead of every burst, stomp(x,y,z), shockwave(x,y,z,radius,ms), kneel, slam,
// rise, mites, part(zoneId), collapse.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { hold, present, show } from './_common.js';
import { countdown, finalBlast, nearestFoe, openWindow, smashThrough, soakPart, splashCall, takeWindow, turnTo, windowOpen, windowPhase, zoneCentre } from './_phases.js';
import { flat, round2, wrap } from '../util.js';

export const CATHEDRAL = Object.freeze({
  /** Kneeling it turns on the spot at `turn` rad/s: the heart stays `slack` radians or less off the nearest defender. */
  kneel: Object.freeze({ ms: 16000, openMs: 900, capShare: 0.3, slamMs: 700, riseMs: 12000, standUpMs: 1800, turn: 0.65, slack: 0.3, watchMs: 400 }),
  stomp: Object.freeze({
    firstMs: 5000, windupMs: 1600, attackMs: 2000, hitMs: 160, cooldownMs: 7500, riseCooldownMs: 5200, reach: 30,
    foot: Object.freeze([6.4, -8.1]), radius: 10, damage: 110, knockback: 16, structureDamage: 2600, crater: 2.4,
    wave: Object.freeze({ radius: 28, speed: 14, damage: 40, vehicleDamage: 260, knockback: 12, hop: 0.6 }),
  }),
  turrets: Object.freeze({
    range: 85, aimMs: 600, burst: 6, gapMs: 110, intervalMs: 2800, kneelIntervalMs: 4200, damage: 9, spread: 0.035,
    structureDamage: 90, arcCos: -0.35, barrel: 4.3, minPitch: -1.1, maxPitch: 0.6,
  }),
  mites: Object.freeze({ firstMs: 9000, everyMs: 15000, riseEveryMs: 11000, ms: 2700, coughs: Object.freeze([900, 1750, 2600]), perCough: 3, maxOwn: 24 }),
  crush: Object.freeze({ structureDps: 5000, reach: 2.5 }),
  smash: Object.freeze({ reach: 7.5, side: 3.5, probe: [5, 8, 11, 15], low: [7, 4.5], high: [14, 4], over: [13, 16], boom: 6 }),
  /** `risen`: how much faster it walks between two times on its knees. */
  march: Object.freeze({ speed: 2.5, near: 140, far: 185, risen: 1.5 }),
  /**
   * Factors on a blast or fire hit that reaches a part instead (fire arrives with the siege armour already off it:
   * 3.5 is 35 % of the flame), and the most one shooter's weapon moves per window, in knees.
   */
  splash: Object.freeze({ blast: 0.6, fire: 3.5, knees: 1.25, windowMs: 6000 }),
  dieMs: 4300,
});

const C = CATHEDRAL;
const KNEES = ['kneeFL', 'kneeFR', 'kneeRL', 'kneeRR'];
const TURRETS = [['turretFL', -1, -1], ['turretFR', 1, -1], ['turretRL', -1, 1], ['turretRR', 1, 1]];

/** How far the nave has sunk: every lost knee lets it sag, kneeling drops it onto its legs. */
function sag(u, api) {
  return Math.min(4.6, 0.72 * api.partsLost(u, KNEES) + (u.data.mode === 'kneel' ? 3.75 : 0));
}

// --- turrets ------------------------------------------------------------------------------------------

/** Where the model holds the gun axis of one turret, in world space. Kneeling tips the nave back. */
function gunAxis(u, api, sx, sz) {
  if (u.data.mode === 'kneel' && !u.data.slammed) return api.localToWorld(u, sz < 0 ? [sx * 5.55, 14.8, -4.25] : [sx * 5.55, 12.5, 6.65]);
  // Walking it carries the nave a little lower, coughing it stands up tall.
  const bob = u.state === UNIT_STATE.MOVE ? -0.68 : u.state === UNIT_STATE.SPECIAL2 ? 0.75 : 0;
  return api.localToWorld(u, [sx * 5.55, 18.2 + bob - sag(u, api), sz * 5.55]);
}

/** The drawn muzzle of a turret that points at `to`. */
function muzzle(pivot, to) {
  const T = C.turrets, dx = to[0] - pivot[0], dz = to[2] - pivot[2], h = Math.hypot(dx, dz) || 1;
  const pitch = Math.max(T.minPitch, Math.min(T.maxPitch, Math.atan2(to[1] - pivot[1], h)));
  const reach = Math.cos(pitch) * T.barrel;
  return [pivot[0] + dx / h * reach, pivot[1] + Math.sin(pitch) * T.barrel, pivot[2] + dz / h * reach];
}

const aimPoint = t => (t.kind === 'structure' ? [t.x, t.y + 1.5, t.z] : [t.ref.x, t.ref.y + (t.kind === 'vehicle' ? 1.4 : 1.1), t.ref.z]);

function pickTarget(u, api, pivot, sx, sz, enemies) {
  const [ox, , oz] = api.localToWorld(u, [sx, 0, sz]);
  const cx = (ox - u.x) / Math.SQRT2, cz = (oz - u.z) / Math.SQRT2;
  const inArc = t => {
    const dx = t.x - pivot[0], dz = t.z - pivot[2], d = Math.hypot(dx, dz);
    return d < 1 || (dx * cx + dz * cz) / d > C.turrets.arcCos;
  };
  const eye = { x: pivot[0], y: pivot[1], z: pivot[2], def: { height: 0 } };
  const near = enemies.filter(inArc).sort((a, b) => flat(a, u) - flat(b, u));
  for (let i = 0; i < near.length && i < 3; i++) {
    const t = near[i];
    if (api.canSee(eye, t.x, t.y + (t.kind === 'vehicle' ? 1.4 : 1.1), t.z)) return t;
  }
  // Nobody in its quarter: it works on the nearest wall.
  let wall = null, best = Infinity;
  for (const s of api.structuresNear(pivot[0], pivot[2], 60)) {
    if (s.stage >= 3) continue;
    const t = { kind: 'structure', id: String(s.id), x: s.x + 0.5, y: s.y, z: s.z + 0.5, ref: s };
    const d = flat(t, u);
    if (d < best && inArc(t)) { best = d; wall = t; }
  }
  return wall;
}

function turrets(u, api) {
  const d = u.data, now = api.now, T = C.turrets;
  const guns = d.guns ??= TURRETS.map((_, i) => ({ nextAt: now + 1400 + i * 650, left: 0, shotAt: 0, target: null }));
  const interval = d.mode === 'kneel' ? T.kneelIntervalMs : T.intervalMs;
  let enemies = null;
  for (let i = 0; i < 4; i++) {
    const [id, sx, sz] = TURRETS[i], g = guns[i];
    if (api.partLost(u, id)) { g.left = 0; continue; }
    if (g.left === 0 && now < g.nextAt) continue;
    const pivot = gunAxis(u, api, sx, sz);
    if (g.left === 0) {
      enemies ??= api.enemiesNear(u.x, u.y, u.z, T.range);
      g.target = pickTarget(u, api, pivot, sx, sz, enemies);
      if (!g.target) { g.nextAt = now + 600; continue; }
      g.left = T.burst;
      // It swings onto the target first: that is the warning, and the model needs it to point the barrels.
      g.shotAt = now + T.aimMs;
      g.nextAt = now + interval + i * 90;
      api.custom(u, 'aim', i, ...aimPoint(g.target).map(round2));
    }
    if (now < g.shotAt) continue;
    const t = g.target;
    if (!t || !present(t)) { g.left = 0; continue; }
    g.left--;
    g.shotAt = now + T.gapMs;
    const wall = t.kind === 'structure', to = aimPoint(t);
    api.hitscan(u, { from: muzzle(pivot, to), to, damage: T.damage, spread: T.spread, style: 'bolt', range: T.range + 25 });
    if (wall) api.damageStructure(t.ref, T.structureDamage, u);
  }
}

// --- stomp and shockwave ------------------------------------------------------------------------------

function tryStomp(u, api) {
  const d = u.data, now = api.now, S = C.stomp;
  if (now < d.stompAt) return false;
  const fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw);
  let target = null, best = Infinity;
  for (const t of api.enemiesNear(u.x, u.y, u.z, S.reach)) {
    const dist = flat(t, u);
    // Only what is ahead or beside it: the front legs do the stomping.
    if (dist < best && (dist < 9 || ((t.x - u.x) * fx + (t.z - u.z) * fz) / dist > -0.2)) { best = dist; target = t; }
  }
  if (!target) {
    const s = api.structureAhead(u, 7);
    if (s) target = { x: s.x + 0.5, y: s.y, z: s.z + 0.5 };
  }
  if (!target) { d.stompAt = now + 500; return false; }
  api.aim(u, target.x, target.y + 1, target.z);
  // The model picks the leg by the same rule: aim side first, the other one once that knee is gone.
  let side = wrap(u.aimYaw - u.yaw) > 0 ? -1 : 1;
  if (api.partLost(u, side < 0 ? 'kneeFL' : 'kneeFR')) side = -side;
  const [x, , z] = api.localToWorld(u, [side * S.foot[0], 0, S.foot[1]]);
  d.stomp = { x, y: u.y, z, hit: false, hitAt: Infinity };
  api.setState(u, UNIT_STATE.WINDUP, S.windupMs);
  api.telegraph(x, u.y, z, S.radius, S.windupMs + S.hitMs, 'stomp');
  api.custom(u, 'stomp', round2(x), round2(u.y), round2(z));
  return true;
}

function stompUpdate(u, api, dt) {
  const d = u.data, now = api.now, S = C.stomp, s = d.stomp;
  hold(u, api, dt);
  if (u.state === UNIT_STATE.WINDUP) {
    if (now < u.stateUntil) return;
    api.setState(u, UNIT_STATE.ATTACK, S.attackMs);
    s.hitAt = now + S.hitMs;
    return;
  }
  if (u.state !== UNIT_STATE.ATTACK) { d.stomp = null; return; }
  if (!s.hit && now >= s.hitAt) {
    s.hit = true;
    api.stomp(u, { x: s.x, y: s.y, z: s.z, radius: S.radius, damage: S.damage, knockback: S.knockback, structureDamage: S.structureDamage });
    api.breakTerrain(s.x, s.y + 0.6, s.z, S.crater);
    d.waves.push({ x: s.x, y: s.y, z: s.z, at: now, hit: new Set() });
    const ms = Math.round(S.wave.radius / S.wave.speed * 1000);
    api.telegraph(s.x, s.y, s.z, S.wave.radius, ms, 'stomp');
    api.custom(u, 'shockwave', round2(s.x), round2(s.y), round2(s.z), S.wave.radius, ms);
  }
  if (now >= u.stateUntil) {
    d.stomp = null;
    d.stompAt = now + (d.risen ? S.riseCooldownMs : S.cooldownMs);
    api.setState(u, UNIT_STATE.IDLE);
  }
}

/** The ring runs outward from the foot: it hits whoever stands on the ground in sight of it, once. */
function stepWaves(u, api) {
  const d = u.data, now = api.now, S = C.stomp, W = S.wave;
  if (!d.waves.length) return;
  for (const w of d.waves) {
    const front = (now - w.at) / 1000 * W.speed;
    for (const t of api.enemiesNear(w.x, w.y, w.z, Math.min(front, W.radius) + 2)) {
      const dist = Math.hypot(t.x - w.x, t.z - w.z);
      if (dist > front || dist > W.radius || w.hit.has(t.id)) continue;
      w.hit.add(t.id);
      if (dist <= S.radius) continue; // the impact itself already dealt with these
      if (!api.canSee({ x: w.x, y: w.y, z: w.z, def: { height: 1.5 } }, t.x, t.y + 0.6, t.z)) continue;
      if (t.kind === 'vehicle') { api.damageVehicle(u, t, W.vehicleDamage, { cls: 'he' }); continue; }
      if (!api.solid(t.x, t.y - W.hop, t.z)) continue; // jumped over it
      api.melee(u, t, { damage: W.damage, range: 60, knockback: W.knockback });
    }
  }
  d.waves = d.waves.filter(w => (now - w.at) / 1000 * W.speed < W.radius + 2);
}

// --- mites --------------------------------------------------------------------------------------------

function tryMites(u, api) {
  const d = u.data, now = api.now, M = C.mites;
  if (now < d.miteAt) return false;
  d.brood = d.brood.filter(m => m.alive);
  if (d.brood.length >= M.maxOwn) { d.miteAt = now + 3000; return false; }
  d.mites = { next: 0, start: now };
  api.setState(u, UNIT_STATE.SPECIAL2, M.ms);
  api.custom(u, 'mites');
  return true;
}

function miteUpdate(u, api, dt) {
  const d = u.data, now = api.now, M = C.mites, m = d.mites;
  hold(u, api, dt);
  const interrupted = u.state !== UNIT_STATE.SPECIAL2;
  while (!interrupted && m.next < M.coughs.length && now >= m.start + M.coughs[m.next]) {
    m.next++;
    const room = M.maxOwn - d.brood.length;
    if (room > 0) d.brood.push(...api.dropUnits(u, 'mite', Math.min(M.perCough, room), { spread: 4.5 }));
  }
  if (interrupted || now >= m.start + M.ms) {
    d.mites = null;
    d.miteAt = now + (d.risen ? M.riseEveryMs : M.everyMs);
    if (!interrupted) api.setState(u, UNIT_STATE.IDLE);
  }
}

// --- kneel, walking -----------------------------------------------------------------------------------

/** It kneels only where its heart can be shot at: far behind a front that fell back, it keeps walking. */
const inFight = (u, api) => flat(u, api.objective()) < 110 || api.enemiesNear(u.x, u.y, u.z, 80).length > 0;

function kneel(u, api) {
  const d = u.data, now = api.now, K = C.kneel;
  d.mode = 'kneel';
  d.slammed = false;
  d.stomp = d.mites = null;
  d.front = null;
  d.watchAt = 0;
  d.heart = openWindow(now, { ms: K.ms, opensIn: K.openMs, cap: u.maxHp * K.capShare });
  api.setState(u, UNIT_STATE.SPECIAL, K.ms);
  api.custom(u, 'kneel');
}

function kneelUpdate(u, api, dt) {
  const d = u.data, now = api.now, K = C.kneel;
  hold(u, api, dt);
  // The chest follows whoever is nearest, so the heart is there to be shot from wherever they stand.
  if (now >= d.watchAt) {
    d.watchAt = now + K.watchMs;
    d.front = nearestFoe(u, api, 90) ?? d.front;
  }
  if (d.front && !d.slammed) turnTo(u, d.front.x, d.front.z, K.turn, dt, K.slack);
  turrets(u, api);
  // A bolt can collapse a minefield whose blast kills it right here: the collapse must not be overwritten.
  if (d.mode !== 'kneel') return;
  if (now < d.heart.until) {
    // Something staggered it out of the pose: back down for the rest of the window. A slam stays shut.
    if (!d.slammed) show(u, api, UNIT_STATE.SPECIAL, d.heart.until - now);
    return;
  }
  d.mode = 'walk';
  d.slammed = false;
  d.risen = true;
  d.heart = null;
  d.roseAt = now;
  d.kneelAt = now + K.riseMs;
  d.busyUntil = now + K.standUpMs;
  d.stompAt = d.busyUntil + 1200;
  d.miteAt = Math.max(d.miteAt, d.busyUntil + 3500);
  api.setState(u, UNIT_STATE.IDLE, K.standUpMs);
  api.custom(u, 'rise');
}

// --- damage -------------------------------------------------------------------------------------------

const heartOpen = (u, api) => u.data.mode === 'kneel' && u.state === UNIT_STATE.SPECIAL && windowOpen(u.data.heart, api.now);

/** What the open heart takes of `amount`: never more than the rest of this window, and the last of it slams the doors. */
function heartTake(u, api, amount) {
  const d = u.data, w = d.heart, dealt = takeWindow(w, amount);
  if (w.shut && !d.slammed) {
    // Enough for one window: the doors slam and it gets up.
    w.until = Math.min(w.until, api.now + C.kneel.slamMs);
    d.slammed = true;
    api.setState(u, UNIT_STATE.IDLE, C.kneel.slamMs);
    api.custom(u, 'slam');
  }
  return dealt;
}

/** Intact parts a blast goes into, first choice first: by distance to where it went off, or the weakest without a point. */
function splashOrder(u, api, point) {
  let ids = KNEES.filter(id => !api.partLost(u, id));
  if (!ids.length) ids = TURRETS.map(t => t[0]).filter(id => !api.partLost(u, id));
  if (!point) return ids.sort((a, b) => u.partHp[a] - u.partHp[b]);
  const away = id => {
    const [x, y, z] = zoneCentre(u, api, id);
    return (x - point.x) ** 2 + (y - point.y) ** 2 + (z - point.z) ** 2;
  };
  return ids.sort((a, b) => away(a) - away(b));
}

/** An explosion or fire that found no live part: part of it still counts. Returns the damage dealt. */
function splash(u, hit, api, open) {
  const S = C.splash, share = hit.explosive ? S.blast : hit.cls === 'fire' ? S.fire : 0;
  if (!share || !(hit.amount > 0)) return 0;
  const d = u.data, call = splashCall(u, hit, api.now, S.knees * d.kneeMax, S.windowMs);
  let left = Math.min(hit.amount * share, call.left);
  if (!(left > 0)) return 0;
  let dealt = 0;
  if (open) dealt = heartTake(u, api, left);
  else {
    for (const id of splashOrder(u, api, hit.point)) {
      const took = api.hurtPart(u, id, left);
      dealt += took; left -= took;
      if (left <= 1e-6 || d.mode === 'dying') break;
    }
    // Part damage stays off the boss bar.
    u.hp += dealt;
  }
  call.used += dealt;
  return dealt;
}

function init(u, api) {
  const d = u.data, now = api.now;
  d.mode ??= 'walk';
  d.kneeMax ??= Math.max(1, ...KNEES.map(id => u.partHp[id] ?? 0));
  d.waves ??= [];
  d.brood ??= [];
  d.kneelAt ??= 0;
  d.busyUntil ??= 0;
  d.stompAt ??= now + C.stomp.firstMs;
  d.miteAt ??= now + C.mites.firstMs;
}

export default {
  spawn: init,

  update(u, api, dt) {
    const d = u.data, now = api.now;
    if (d.mode === 'dying') {
      if (now < d.dieAt) { hold(u, api, dt); return; }
      finalBlast(u, api, { height: 7, radius: 14, units: 200 });
      return;
    }
    stepWaves(u, api);
    if (api.staggered(u, dt)) { d.stomp = d.mites = null; return; }
    api.pushOut(u, { radius: 3.5 });
    if (d.mode === 'kneel') return kneelUpdate(u, api, dt);
    turrets(u, api);
    if (d.stomp) return stompUpdate(u, api, dt);
    if (d.mites) return miteUpdate(u, api, dt);
    if (now < d.busyUntil) { hold(u, api, dt); return; }
    if (now >= d.kneelAt && api.partsLost(u, KNEES) === KNEES.length && inFight(u, api)) return kneel(u, api);

    const enemy = api.findEnemy(u, { range: 90, los: false });
    u.target = enemy?.id ?? null;
    if (enemy) api.aim(u, enemy.x, enemy.y + 1.1, enemy.z);
    if (tryStomp(u, api) || tryMites(u, api)) return;

    api.crush(u, dt, C.crush);
    smashThrough(u, api, C.smash);
    const move = api.advance(u, dt, { speed: api.pace(u, dt, C.march) * (d.risen ? C.march.risen : 1) });
    show(u, api, move.status === 'arrived' ? UNIT_STATE.IDLE : UNIT_STATE.MOVE);
  },

  onDamage(u, hit, api) {
    const d = u.data;
    if (d.mode === 'dying') return d.finalize ? u.hp + 1 : 0;
    const open = heartOpen(u, api);
    if (hit.zone === 'heart' && open) return heartTake(u, api, hit.amount);
    // Knees and turrets soak the hit on their own health; the boss bar belongs to the heart.
    return soakPart(u, hit, api) ?? splash(u, hit, api, open);
  },

  /** Boss bar: how long the heart stays open and how much of the window is left, or when it kneels again. */
  phase(u, api) {
    const d = u.data, now = api.now;
    if (d.mode === 'dying') return null;
    if (d.mode === 'kneel') return windowPhase(d.slammed ? 'slam' : windowOpen(d.heart, now) ? 'heart' : 'kneel', d.heart, now);
    if (d.risen && now < d.kneelAt) return countdown('march', d.roseAt, d.kneelAt, now);
    return null;
  },

  onLethal(u, _hit, api) {
    const d = u.data;
    d.mode = 'dying';
    d.stomp = d.mites = null;
    d.waves = [];
    d.dieAt = api.now + C.dieMs;
    api.stopMotion(u);
    api.setState(u, UNIT_STATE.DYING, C.dieMs);
    api.custom(u, 'collapse');
    return true;
  },

  onPartDestroyed(u, zoneId, api) {
    api.custom(u, 'part', zoneId);
    const [x, y, z] = zoneCentre(u, api, zoneId);
    const turret = zoneId.startsWith('turret');
    api.fx('boom', round2(x), round2(turret ? u.y + 18.2 - sag(u, api) : y), round2(z), turret ? 3.5 : 4.5, 'core');
  },

  onDeath() {},
};
