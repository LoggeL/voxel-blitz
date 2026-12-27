// TEMPLAR. Slow siege knight: a breakable shield on the left arm, a belt-fed rotary cannon on the right. It takes
// a lane and holds it. The barrels spin up under a ring (WINDUP), a long burst starts short of the target and
// walks in slower than a run (ATTACK), suppressing whoever it passes and staying on the last spot it saw; light
// Choir units nearby move faster meanwhile. Then it has to vent: shutters open, shield aside, rooted (SPECIAL2).
//
// The body yaw is the shield: it turns to whoever hurts it most, late and slowly, and takes the cannon along,
// which only swings `ARC` to either side. One shooter from the flank pulls the burst off its lane, two open it.
//
// Parts: shield gone: it braces: slower, longer spin-up, much tighter fire, faster to turn. Cannon gone: it
// charges behind the shield (WINDUP, SPECIAL). Drum: the burst stops, the drum cooks off among its own, and only
// short bursts are left on the belt. A leg: down on one knee it is a slow turret that hobbles on only when it has
// nothing to shoot. Second leg, or a kneeling one without a cannon: it blows its furnace (a ring first).
import DEF, { ARC, CANNON, KNEEL_DROP, templarStance } from '../../../../../../shared/invasion/units/templar.js';
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';

export const TEMPLAR = Object.freeze({
  sight: 40, hold: 18, retargetMs: 400, losMs: 160,
  /** The shield: turn rates (rad/s) on the march, in a burst, without the shield, on one knee. */
  turn: Object.freeze({ march: 1.5, burst: 0.75, braced: 2.1, kneel: 0.8 }),
  reactMs: 450, threatHalfMs: 1600,
  /** Share of a hit on the shield that still reaches the body. */
  leak: Object.freeze({ bullet: 0.05, blast: 0.5 }),
  gun: Object.freeze({ range: 38, minRange: 3.2, windupMs: 1100, burstMs: 3200, gapMs: 90, damage: 6, structureDamage: 14,
    spread: 0.034, lead: 5.5, track: 3.4, structureTrack: 9, offArcMs: 900, ventMs: 2600, pauseMs: Object.freeze([500, 1400]), ring: 1.5 }),
  braced: Object.freeze({ windupMs: 1450, spread: 0.016, speed: 0.62 }),
  /** Belt only, the drum is gone. */
  belt: Object.freeze({ burstMs: 850, ventMs: 1500, pauseMs: Object.freeze([1400, 2200]) }),
  shove: Object.freeze({ range: 1.9, cone: 0.95, hitMs: 420, durationMs: 1050, cooldownMs: 2600, damage: 26, knockback: 14, wallFactor: 1.6, wallEveryMs: 1350 }),
  charge: Object.freeze({ range: 28, windupMs: 1100, speed: 8.5, maxDist: 20, overshoot: 4, width: 2.6, structureDamage: 520,
    damage: 46, knockback: 14, stunMs: 1900, cooldownMs: 3200, bareDamage: 34 }),
  drum: Object.freeze({ delayMs: 900, radius: 4, damage: 28, units: 150, self: 110 }),
  leg: Object.freeze({ staggerMs: 1300, hobble: 0.45, idleMs: 3000 }),
  scuttle: Object.freeze({ ms: 2400, radius: 5.5, damage: 65, structureDamage: 350, units: 220 }),
  /** Light units this close move this much faster while it fires. */
  cover: Object.freeze({ radius: 14, speed: 1.25, everyMs: 500 }),
  /** Structures it shoots at, times the distance. Walls are only pushed over. */
  weight: Object.freeze({ mgturret: 0.7, atturret: 0.7, tesla: 0.75, flame: 0.75, mortar: 0.9, railgun: 0.8, wreckarm: 0.8, trebuchet: 0.9 }),
  still: 0.75, botWeight: 1.15, vehicleWeight: 1.4,
});

const T = TEMPLAR;
const LEGS = ['legL', 'legR'];
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const flat = (u, t) => Math.hypot(t.x - u.x, t.z - u.z);
const yawTo = (u, x, z) => Math.atan2(u.x - x, u.z - z);
const between = (api, [a, b]) => a + (b - a) * api.rand();
const alive = t => !!t && (t.kind === 'soldier' ? t.ref.state === 'alive' : t.kind === 'vehicle' ? t.ref.hp > 0 : t.ref.hp > 0 && t.ref.stage < 3);
const chestY = t => (t.kind === 'structure' ? t.top - 0.7 : t.ref.y + (t.kind === 'vehicle' ? 1.3 : 1.05));
const has = (u, api, part) => !api.partLost(u, part);
const lame = (u, api) => api.partsLost(u, LEGS) > 0;

/** Hit volumes of the pose; it only gets up from the knee to hobble (MOVE). */
function syncShape(u, api) {
  const d = u.data, shoving = d.phase === 'shove' && api.now >= d.until - T.shove.durationMs + 380 && api.now < d.until - 380;
  if (!u.parts && !shoving && !d.shape) return;
  const shape = templarStance(u.parts > 0 && lame(u, api) && u.state !== S.MOVE, u.parts > 0 && !has(u, api, 'gun'), shoving);
  if (d.shape === shape) return;
  d.shape = shape;
  u.body.unitDef = shape;
  for (const sample of u.body.hist) sample.unitDef = shape;
}

function show(u, api, state, ms = 0) {
  if (u.state !== state || ms) api.setState(u, state, ms);
}

function stand(u, api, dt) {
  api.moveToward(u, dt, u.x, u.z);
  u.vx = u.vz = 0;
}

// ---- whom it shoots at, and whom the shield faces -----------------------------------------------------

function turretTarget(s) {
  let x = 0, z = 0, top = -Infinity;
  for (const [cx, cy, cz] of s.cells) { x += cx + 0.5; z += cz + 0.5; top = Math.max(top, cy + 1); }
  return { kind: 'structure', id: String(s.id), x: x / s.cells.length, y: s.y, z: z / s.cells.length, top, ref: s };
}

function seen(u, api, t) {
  return api.canSee(u, t.x, t.kind === 'structure' ? t.top + 0.3 : chestY(t), t.z);
}

/** Players in the open first: whoever stands still in its sight counts as closer; then turrets. */
function pick(u, api) {
  const d = u.data, now = api.now;
  if (now < (d.pickAt ?? 0) && (!d.target || alive(d.target))) {
    const t = d.target;
    if (t && t.kind !== 'structure') { t.x = t.ref.x; t.y = t.ref.y; t.z = t.ref.z; }
    return t;
  }
  d.pickAt = now + T.retargetMs + (u.n % 8) * 20;
  const found = [], last = d.target?.id;
  for (const t of api.enemiesNear(u.x, u.y, u.z, T.sight)) {
    let score = flat(u, t);
    if (t.kind === 'vehicle') score *= T.vehicleWeight;
    else {
      if (t.ref.bot) score *= T.botWeight;
      if (Math.hypot(t.ref.vx, t.ref.vz) < 2) score *= T.still;
    }
    found.push({ t, score: t.id === last ? score * 0.8 : score });
  }
  if (has(u, api, 'gun')) for (const s of api.structuresNear(u.x, u.z, T.sight)) {
    const weight = T.weight[s.kind];
    if (!weight || s.stage >= 3 || !s.cells?.length) continue;
    const t = turretTarget(s);
    found.push({ t, score: flat(u, t) * weight * (t.id === last ? 0.8 : 1) });
  }
  found.sort((a, b) => a.score - b.score);
  d.target = null;
  for (let i = 0; i < found.length && i < 5; i++) if (seen(u, api, found[i].t)) { d.target = found[i].t; break; }
  return d.target;
}

function threaten(u, api, by, amount) {
  const list = u.data.threats ??= [], now = api.now;
  let e = list.find(o => o.ref === by);
  if (!e) {
    if (list.length < 4) list.push(e = { ref: by, score: 0, at: now });
    else {
      e = list[0];
      for (const o of list) if (weigh(o, now) < weigh(e, now)) e = o;
      e.ref = by; e.score = 0;
    }
  }
  e.score = weigh(e, now) + amount;
  e.at = now;
}
const weigh = (e, now) => (e.ref.state === 'alive' ? e.score * 0.5 ** ((now - e.at) / T.threatHalfMs) : 0);

/** The shield's focus: who dealt the most damage lately, else the target. Two equal shooters do not swap it. */
function focusOf(u, api, target) {
  const d = u.data, now = api.now;
  let best = null, most = 4;
  if (d.threats) for (const e of d.threats) {
    const w = weigh(e, now) * (e.ref === d.focus ? 1.35 : 1);
    if (w > most) { most = w; best = e.ref; }
  }
  return best ?? (target && target.kind !== 'structure' ? target.ref : target);
}

function turnShield(u, api, dt, focus, heading, rate) {
  const d = u.data;
  if (focus !== d.focus) {
    d.focus = focus;
    d.focusAt = focus && Math.abs(wrap(yawTo(u, focus.x, focus.z) - u.yaw)) > 0.5 ? api.now + T.reactMs : api.now;
  }
  if (!focus) { const max = rate * dt; u.yaw = wrap(u.yaw + clamp(wrap(heading - u.yaw), -max, max)); }
  else if (api.now >= d.focusAt) api.face(u, focus.x, focus.z, rate, dt);
}

function turnRate(u, api) {
  if (lame(u, api)) return T.turn.kneel;
  if (!has(u, api, 'shield')) return T.turn.braced;
  return u.data.phase === 'burst' ? T.turn.burst : T.turn.march;
}

// ---- cannon -----------------------------------------------------------------------------------------

/** Where the model draws the muzzle for this aim; behind cover or inside a wall it fires from the elbow, then the chest. */
export function muzzleOf(u, api) {
  const a = clamp(wrap(u.aimYaw - u.yaw), -ARC, ARC), p = clamp(u.aimPitch, -0.7, 0.8);
  const [ex, ey, ez] = CANNON.elbow, y = ey - (lame(u, api) ? KNEEL_DROP : CANNON.crouch), r = CANNON.reach;
  const elbow = api.localToWorld(u, [ex, y, ez]);
  const tip = api.localToWorld(u, [ex - Math.sin(a) * Math.cos(p) * r, y + Math.sin(p) * r, ez - Math.cos(a) * Math.cos(p) * r]);
  for (let k = 0.4; k < 1.01; k += 0.3) {
    if (!api.solid(elbow[0] + (tip[0] - elbow[0]) * k, elbow[1] + (tip[1] - elbow[1]) * k, elbow[2] + (tip[2] - elbow[2]) * k)) continue;
    return api.solid(...elbow) ? [u.x, u.y + y, u.z] : elbow;
  }
  return tip;
}

function march(u, api, ms) {
  const d = u.data;
  d.phase = 'march';
  d.aim = d.hit = d.wall = d.victim = null;
  d.fireAt = Math.max(d.fireAt ?? 0, api.now + ms);
  if (u.state !== S.STAGGER) show(u, api, S.IDLE);
}

function spinUp(u, api, target) {
  const d = u.data, now = api.now, g = T.gun, ms = has(u, api, 'shield') ? g.windupMs : T.braced.windupMs;
  const dist = flat(u, target) || 1, lead = target.kind === 'soldier' ? Math.min(g.lead, dist * 0.45) : 0;
  d.phase = 'spin';
  d.until = now + ms;
  d.lock = target;
  d.seenAt = now;
  // The burst starts here, short of the target, and walks in: the ring shows where.
  d.aim = [target.x + (u.x - target.x) / dist * lead, target.kind === 'structure' ? chestY(target) : target.y, target.z + (u.z - target.z) / dist * lead];
  api.setState(u, S.WINDUP, ms);
  api.telegraph(d.aim[0], target.y, d.aim[2], g.ring, ms, 'bolt');
}

function vent(u, api) {
  const d = u.data, ms = has(u, api, 'drum') ? T.gun.ventMs : T.belt.ventMs;
  d.phase = 'vent';
  d.until = api.now + ms;
  d.lock = null;
  api.setState(u, S.SPECIAL2, ms);
}

function burst(u, api, dt) {
  const d = u.data, now = api.now, g = T.gun, aim = d.aim;
  stand(u, api, dt);
  if (now >= d.losAt) {
    d.losAt = now + T.losMs;
    // Whoever it lost keeps the lane suppressed; someone else in the open takes the burst over.
    d.visible = alive(d.lock) && seen(u, api, d.lock);
    if (d.visible) d.seenAt = now;
    else if (now - d.seenAt > 500) { d.pickAt = 0; const next = pick(u, api); if (next) { d.lock = next; d.visible = true; d.seenAt = now; } }
    if (now >= d.coverAt) {
      d.coverAt = now + T.cover.everyMs;
      for (const o of api.unitsNear(u.x, u.z, T.cover.radius)) {
        if (o.alive && o.def.armor === 'light' && o.def.nav !== 'air') api.speedMul(o, 'templar', T.cover.speed, T.cover.everyMs + 200);
      }
    }
  }
  const t = d.lock;
  if (d.visible && alive(t)) {
    if (t.kind !== 'structure') { t.x = t.ref.x; t.y = t.ref.y; t.z = t.ref.z; }
    const dx = t.x - aim[0], dz = t.z - aim[2], left = Math.hypot(dx, dz);
    const k = Math.min(1, (t.kind === 'soldier' ? g.track : g.structureTrack) * dt / (left || 1));
    aim[0] += dx * k; aim[2] += dz * k;
    // It walks in along the ground and climbs onto the target over the last metre.
    const low = t.kind === 'structure' ? chestY(t) : t.y, on = clamp(1.4 - left, 0, 1);
    aim[1] += (low + (chestY(t) - low) * on - aim[1]) * Math.min(1, dt * 14);
  }
  turnShield(u, api, dt, focusOf(u, api, t), u.yaw, turnRate(u, api));
  api.aim(u, aim[0], aim[1], aim[2]);
  const off = wrap(u.aimYaw - u.yaw);
  if (Math.abs(off) <= ARC) {
    d.offAt = now;
    const braced = !has(u, api, 'shield');
    for (let i = 0; i < 2 && now >= d.shotAt; i++) {
      d.shotAt += g.gapMs;
      if (api.policy.extras?.get('sortie')?.backfire(u)) return;
      api.hitscan(u, { from: muzzleOf(u, api), to: aim, damage: t?.kind === 'structure' ? g.structureDamage : g.damage,
        spread: braced ? T.braced.spread : g.spread, style: 'bolt', range: g.range + 20, suppress: true });
    }
  } else {
    // The shield has been pulled off the lane: the barrels idle, and after a moment it gives up.
    u.aimYaw = wrap(u.yaw + clamp(off, -ARC, ARC));
    d.shotAt = now;
    if (now - d.offAt > g.offArcMs) return vent(u, api);
  }
  if (now >= d.until) vent(u, api);
}

function gunStep(u, api, dt) {
  const d = u.data, now = api.now;
  if (d.phase === 'burst') return burst(u, api, dt);
  stand(u, api, dt);
  if (d.phase === 'vent') {
    turnShield(u, api, dt, focusOf(u, api, null), u.yaw, T.turn.burst);
    if (now >= d.until) march(u, api, between(api, has(u, api, 'drum') ? T.gun.pauseMs : T.belt.pauseMs));
    return;
  }
  if (!alive(d.lock)) return march(u, api, 700);
  // Turning into the lane; from the halfway mark the start of the burst is fixed.
  api.face(u, d.aim[0], d.aim[2], Math.max(1.6, turnRate(u, api)), dt);
  api.aim(u, d.aim[0], d.aim[1], d.aim[2]);
  if (now < d.until) return;
  d.phase = 'burst';
  d.until = now + (has(u, api, 'drum') ? T.gun.burstMs : T.belt.burstMs);
  d.shotAt = d.offAt = now;
  d.losAt = d.coverAt = 0;
  api.setState(u, S.ATTACK, d.until - now);
}

// ---- shield -----------------------------------------------------------------------------------------

function shove(u, api, victim, wall) {
  const d = u.data, now = api.now;
  d.phase = 'shove';
  d.until = now + T.shove.durationMs;
  d.hit = now + T.shove.hitMs;
  d.victim = victim;
  d.wall = wall;
  d.shoveAt = now + (wall ? T.shove.wallEveryMs : T.shove.cooldownMs);
  api.setState(u, S.SPECIAL, T.shove.durationMs);
}

function shoveStep(u, api, dt) {
  const d = u.data, now = api.now, b = T.shove;
  stand(u, api, dt);
  if (d.hit) {
    const at = d.victim?.ref ?? (d.wall && { x: d.wall.x + 0.5, z: d.wall.z + 0.5 });
    if (at) api.face(u, at.x, at.z, 2.4, dt);
    if (now >= d.hit) {
      d.hit = 0;
      if (d.wall) { if (d.wall.stage < 3) api.damageStructure(d.wall, u.def.wallDps * b.wallFactor, u); }
      else for (const t of api.enemiesNear(u.x, u.y, u.z, u.def.radius + b.range + 0.6)) {
        if (Math.abs(wrap(yawTo(u, t.x, t.z) - u.yaw)) <= b.cone) api.melee(u, t, { damage: b.damage, range: b.range, knockback: b.knockback });
      }
    }
  }
  if (now >= d.until) march(u, api, 300);
}

/** Without the cannon: a marked lane, then the run behind the shield (or behind the shoulder). */
function charge(u, api, t) {
  const c = T.charge, dist = flat(u, t);
  if (dist < 2) return false;
  const dx = (t.x - u.x) / dist, dz = (t.z - u.z) / dist, reach = Math.min(c.maxDist, dist + c.overshoot);
  u.data.chargeAt = api.now + c.windupMs + reach / c.speed * 1000 + c.stunMs + c.cooldownMs;
  u.data.phase = 'march';
  if (!api.charge(u, { x: u.x + dx * reach, z: u.z + dz * reach, windupMs: c.windupMs, speed: c.speed, maxDist: reach, width: c.width,
    structureDamage: c.structureDamage, damage: has(u, api, 'shield') ? c.damage : c.bareDamage, knockback: c.knockback, stunMs: c.stunMs })) return false;
  for (let k = 1.8; k < reach - 1; k += 2.6) api.telegraph(u.x + dx * k, u.y, u.z + dz * k, c.width / 2, c.windupMs, 'stomp');
  return true;
}

// ---- march ------------------------------------------------------------------------------------------

/** Wedged where the flow field wants it to go on: after 2.5 s without ground gained it walks off to a side. */
function detour(u, api, dt) {
  const d = u.data, now = api.now, m = d.mark;
  if (!m || now - m.seen > 500 || Math.hypot(u.x - m.x, u.z - m.z) > 1.2) d.mark = { x: u.x, z: u.z, at: now, seen: now };
  else m.seen = now;
  if (d.side && now < d.side.until) return api.moveToward(u, dt, u.x + d.side.x * 4, u.z + d.side.z * 4) || true;
  if (now - d.mark.at > 2500) {
    const turn = d.wedged = (d.wedged ?? 0) + 1, yaw = yawTo(u, api.objective().x, api.objective().z) + (turn & 1 ? 1 : -1) * (1.2 + 0.45 * ((turn >> 1) % 3));
    d.side = { until: now + 1500 + 500 * Math.min(4, turn >> 1), x: -Math.sin(yaw), z: -Math.cos(yaw) };
    d.mark.at = d.side.until;
  }
  return false;
}

function advance(u, api, dt) {
  const d = u.data, now = api.now, target = pick(u, api), armed = has(u, api, 'gun'), knee = lame(u, api);
  u.target = target?.id ?? null;
  const dist = target ? flat(u, target) : Infinity;
  if (target) {
    d.targetAt = now;
    api.aim(u, target.x, chestY(target), target.z);
    const off = Math.abs(wrap(yawTo(u, target.x, target.z) - u.yaw)), level = Math.abs(target.y - u.y);
    if (!knee && target.kind !== 'structure' && dist <= u.def.radius + T.shove.range + (target.kind === 'vehicle' ? 1.5 : 0)
        && level < 2.2 && off < T.shove.cone && now >= (d.shoveAt ?? 0)) return shove(u, api, target, null);
    if (armed && now >= d.fireAt && dist >= T.gun.minRange && dist <= T.gun.range) return spinUp(u, api, target);
    if (!armed && !knee && now >= (d.chargeAt ?? 0) && dist <= T.charge.range && level < 3 && charge(u, api, target)) return;
  } else { u.aimYaw = u.yaw; u.aimPitch = 0; }

  const focus = focusOf(u, api, target), yaw0 = u.yaw;
  let heading = yaw0, state = S.IDLE;
  const holds = armed && target && (dist <= T.hold || (knee && now - d.targetAt < T.leg.idleMs));
  if (holds || (knee && now - (d.targetAt ?? 0) < T.leg.idleMs)) {
    stand(u, api, dt);
    d.mark = null;
  } else if (!armed && target && dist < T.charge.range && Math.abs(target.y - u.y) < 3) {
    const wall = api.structureAhead(u, 0.8);
    if (wall && now >= (d.shoveAt ?? 0)) return shove(u, api, null, wall);
    if (dist > 1.8 && !wall && api.moveToward(u, dt, target.x, target.z)) state = S.MOVE;
    else stand(u, api, dt);
  } else if (detour(u, api, dt)) state = S.MOVE;
  else {
    const move = api.advance(u, dt);
    if (move.status === 'arrived') d.mark = null;
    if (move.status === 'blocked' && move.structure) {
      d.mark = null;
      u.yaw = yaw0;
      if (now >= (d.shoveAt ?? 0)) return shove(u, api, null, move.structure);
    } else if (move.status === 'moving') state = S.MOVE;
  }
  if (u.vx * u.vx + u.vz * u.vz > 0.04) heading = Math.atan2(-u.vx, -u.vz);
  // The movement helpers snap the yaw; the shield turns at its own pace, so it can be flanked.
  u.yaw = yaw0;
  turnShield(u, api, dt, focus, heading, turnRate(u, api));
  if (u.state !== state && now >= u.stateUntil) api.setState(u, state);
}

// ---- parts ------------------------------------------------------------------------------------------

function scuttle(u, api) {
  const d = u.data, s = T.scuttle;
  if (d.scuttleAt) return;
  api.stopMotion(u);
  d.scuttleAt = api.now + s.ms;
  d.phase = 'march';
  d.cookAt = 0;
  api.setState(u, S.STAGGER, s.ms + 1000);
  api.custom(u, 'scuttle');
  api.fx('telegraph', Math.round(u.x * 100) / 100, Math.round(u.y * 100) / 100, Math.round(u.z * 100) / 100, s.radius, s.ms, 'flame', u.n);
}

function timers(u, api) {
  const d = u.data, now = api.now;
  if (d.cookAt && now >= d.cookAt) {
    const c = T.drum;
    d.cookAt = 0;
    const [x, y, z] = api.localToWorld(u, [0, 1.8, 0.6]);
    api.explode(x, y, z, { radius: c.radius, damage: c.damage, units: c.units, credit: d._credit?.attacker ?? null, owner: u, style: 'flame' });
    api.custom(u, 'cookoff');
  }
  if (!d.scuttleAt || now < d.scuttleAt) return !!d.scuttleAt;
  const s = T.scuttle;
  api.crash(u, { spin: 0, radius: s.radius, damage: s.damage, structureDamage: s.structureDamage, units: s.units, style: 'flame' });
  return true;
}

export default {
  spawn(u, api) {
    u.data.phase = 'march';
    u.data.fireAt = api.now + 900 + api.rand() * 900;
  },
  update(u, api, dt) {
    const d = u.data;
    if (timers(u, api)) { if (u.alive && !u.motion) stand(u, api, dt); syncShape(u, api); return; }
    if (api.staggered(u, dt)) { if (d.phase !== 'march') march(u, api, 800); }
    else if (d.phase === 'shove') shoveStep(u, api, dt);
    else if (d.phase !== 'march') gunStep(u, api, dt);
    else advance(u, api, dt);
    syncShape(u, api);
  },
  whileMotion(u, api) {
    timers(u, api);
    syncShape(u, api);
  },
  onDamage(u, hit, api) {
    const by = hit.attacker, whole = hit.zone === 'shield' && hit.cls !== 'fire' && has(u, api, 'shield');
    if (by && !by.unitBody && by.state === 'alive' && Number.isFinite(by.x)) threaten(u, api, by, Math.max(4, hit.amount));
    // UnitSystem.damage takes the full amount off the shield and off hp: hp gets back what the shield keeps.
    if (whole) u.hp += hit.amount * (1 - (hit.explosive ? T.leak.blast : T.leak.bullet));
    return hit.amount;
  },
  onPartDestroyed(u, zoneId, api) {
    const d = u.data;
    api.custom(u, 'part', zoneId);
    if (d.scuttleAt) return;
    if (u.motion?.kind === 'charge') api.stopMotion(u);
    // Whatever it was doing ends here; the zone's own stagger follows.
    march(u, api, 1200);
    if (zoneId === 'shield') api.speedMul(u, 'braced', T.braced.speed);
    else if (zoneId === 'drum') {
      const c = T.drum;
      d.cookAt = api.now + c.delayMs;
      u.hp = Math.max(1, u.hp - c.self);
      api.telegraph(u.x, u.y, u.z, c.radius, c.delayMs, 'flame');
    }
    if (LEGS.includes(zoneId)) {
      if (api.partsLost(u, LEGS) >= 2 || !has(u, api, 'gun')) return scuttle(u, api);
      api.speedMul(u, 'leg', T.leg.hobble);
      d.targetAt = api.now;
      api.stagger(u, T.leg.staggerMs);
    } else if (zoneId === 'gun') {
      if (lame(u, api)) return scuttle(u, api);
      api.speedMul(u, 'braced', 1);
    }
    syncShape(u, api);
  },
  onDeath(u, api) {
    if (u.data.scuttleAt && api.now < u.data.scuttleAt) api.fx('tend', u.n);
  },
};

export { DEF };
