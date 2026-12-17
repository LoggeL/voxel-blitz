// STILT. Six-metre gun walker. It marches, settles into a firing stance (WINDUP, a ring under its
// target), then walks a burst of shells onto the target (ATTACK): the aim point starts short and trails
// the target slower than a sprint. Walls in its way and soldiers at its feet are kicked (SPECIAL, ring
// first). One knee gone: it limps. Both gone: it drops and fights on as a slow turret (SPECIAL2).
// Gun shot off: it never fires again and just walks into whoever it can reach to kick them.
// Answers: sprint or break sight, punish the belly core while it settles (breaks the burst), shoot the
// knees or the gun, stay behind the fallen turret.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import DEF from '../../../../../../shared/invasion/units/stilt.js';

export const TUNING = Object.freeze({
  sight: 60, hold: 16, breakDamage: 260, breakStunMs: 1400,
  gun: Object.freeze({ range: 48, minRange: 4.5, windupMs: 1300, shots: 12, gapMs: 130, damage: 11, spread: 0.018,
    track: 5.6, lead: 3.2, recoverMs: 2400, turn: 1.6, arc: 0.65 }),
  turret: Object.freeze({ range: 42, minRange: 2.5, windupMs: 1500, shots: 8, gapMs: 170, damage: 10, spread: 0.025,
    track: 4.0, lead: 3.2, recoverMs: 2800, turn: 0.75, arc: 0.65, startArc: 1.1 }),
  kick: Object.freeze({ durMs: 1750, hitMs: 750, aimMs: 400, out: 2.4, radius: 2.6, damage: 55, knockback: 16,
    wall: 820, splash: 380, gapMs: 700, soldierRange: 4.6, soldierGapMs: 3500, burstEvery: 3 }),
  limp: Object.freeze({ speed: 0.5, track: 0.8, kick: 0.6, kickGapMs: 900, stunMs: 1500 }),
  fall: Object.freeze({ ms: 850, settleMs: 500, radius: 3.2, damage: 35, knockback: 10, firstShotMs: 1300 }),
});

const KNEES = ['kneeL', 'kneeR'];
const armed = (u, api) => !api.partLost(u, 'gun');
const LOS_EVERY_MS = 150;
const LOS_GRACE_MS = 600;
const STANCES = { rest: DEF };
for (const [name, stance] of Object.entries(DEF.stances)) STANCES[name] = Object.freeze({ ...DEF, ...stance });

// Where the pose draws the gun: the pelvis / head / gun chain of models/stilt.js for the firing and
// the fallen body. MUZZLE and BREECH are points of the barrel in model space at rest.
const MUZZLE = [1.3, 5.02, -3.6], BREECH = [1.3, 5.02, -1.2], HEAD_YAW = 0.6;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function turned(point, pivot, rx, ry, rz) {
  let x = point[0] - pivot[0], y = point[1] - pivot[1], z = point[2] - pivot[2];
  let c = Math.cos(rz), s = Math.sin(rz);
  [x, y] = [x * c - y * s, x * s + y * c];
  c = Math.cos(rx); s = Math.sin(rx);
  [y, z] = [y * c - z * s, y * s + z * c];
  c = Math.cos(ry); s = Math.sin(ry);
  [x, z] = [x * c + z * s, z * c - x * s];
  return [x + pivot[0], y + pivot[1], z + pivot[2]];
}

/** `point` of the gun in unit space, where the model draws it for this aim. */
export function gunPoint(u, point, lostL = false, lostR = false) {
  const yaw = clamp(wrap(u.aimYaw - u.yaw), -HEAD_YAW, HEAD_YAW), aim = clamp(u.aimPitch, -0.75, 0.85);
  let px = 0, py = -0.44, pz = 0, pp = 0.06, pr = 0, headP = aim * 0.3, headR = 0;
  if (u.data.crippled) {
    py = -2.76; pz = 0.15; pp = -0.1; pr = 0.2; headP += 0.14; headR = -0.12;
  } else if (lostL || lostR) {
    const side = lostR ? 1 : -1;
    py -= 0.3; px = -side * 0.2; pr = -side * 0.1; headR = side * 0.04;
  }
  let at = turned(point, [0.98, 5.02, -0.1], aim * 0.7, 0, 0);
  at = turned(at, [0, 4.38, 0], headP - pp, yaw, headR - pr * 0.8);
  at = turned(at, [0, 4, 0], pp, 0, pr);
  return [at[0] + px, at[1] + py, at[2] + pz];
}

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const yawTo = (u, x, z) => Math.atan2(u.x - x, u.z - z);
const flat = (u, x, z) => Math.hypot(x - u.x, z - u.z);
const chest = t => [t.ref.x, t.ref.y + (t.kind === 'vehicle' ? 1.4 : 1.1), t.ref.z];
const living = t => !!t && (t.kind === 'soldier' ? t.ref.state === 'alive' : t.ref.hp > 0);

/** Hit zones follow the pose. The part list keeps its order, so `parts` bits stay valid. */
function syncStance(u) {
  const firing = u.state === UNIT_STATE.WINDUP || u.state === UNIT_STATE.ATTACK;
  let side = '';
  if (u.parts) side = (u.parts >> u.hpZones.findIndex(zone => zone.id === 'kneeL')) & 1 ? 'L' : 'R';
  const def = u.data.crippled ? STANCES.crippled
    : side ? STANCES[(firing ? 'firing' : 'rest') + side] : firing ? STANCES.firing : STANCES.rest;
  if (u.def === def) return;
  u.def = u.body.unitDef = def;
  // The fallen stance has no hp zones left; the old list keeps the destroyed knees readable.
  if (!u.data.crippled) u.hpZones = def.zones.filter(zone => zone.hp);
  for (const sample of u.body.hist) sample.unitDef = def;
}

function setState(u, api, state, ms = 0) {
  if (u.state !== state || ms) api.setState(u, state, ms);
  syncStance(u);
}

/** Back to marching; the gun stays quiet for `ms`. */
function stand(u, api, ms) {
  const d = u.data;
  d.phase = 'march';
  d.lock = d.aim = d.kick = null;
  d.fireAt = Math.max(d.fireAt ?? 0, api.now + ms);
  if (u.state !== UNIT_STATE.STAGGER && u.state !== UNIT_STATE.SPECIAL2) setState(u, api, UNIT_STATE.IDLE);
}

function muzzleOf(u, api) {
  const lostL = api.partLost(u, 'kneeL'), lostR = api.partLost(u, 'kneeR');
  const tip = api.localToWorld(u, gunPoint(u, MUZZLE, lostL, lostR));
  const breech = api.localToWorld(u, gunPoint(u, BREECH, lostL, lostR));
  // A barrel poked into or through cover fires from the breech, so the cover takes the shell.
  for (let k = 0.2; k < 1.01; k += 0.2) {
    if (api.solid(breech[0] + (tip[0] - breech[0]) * k, breech[1] + (tip[1] - breech[1]) * k, breech[2] + (tip[2] - breech[2]) * k)) return breech;
  }
  return tip;
}

function beginWindup(u, api, enemy, gun) {
  const d = u.data, now = api.now, r = enemy.ref;
  d.phase = 'windup';
  d.lock = enemy;
  d.until = now + gun.windupMs;
  d.seenAt = now;
  d.visible = true;
  d.losAt = now + LOS_EVERY_MS;
  d.punish = 0;
  d.kicks = 0;
  setState(u, api, UNIT_STATE.WINDUP, gun.windupMs);
  api.telegraph(r.x, r.y, r.z, 2.4, gun.windupMs, 'shell');
}

function beginBurst(u, api, gun) {
  const d = u.data, r = d.lock.ref;
  const dist = flat(u, r.x, r.z) || 1, lead = Math.min(gun.lead, dist * 0.35);
  // The first shells kick up dirt short of the target and walk in from there.
  d.aim = [r.x + (u.x - r.x) / dist * lead, r.y + 0.3, r.z + (u.z - r.z) / dist * lead];
  d.phase = 'burst';
  d.shots = gun.shots;
  d.shotAt = api.now;
  setState(u, api, UNIT_STATE.ATTACK);
}

function gunStep(u, api, dt, gun) {
  const d = u.data, now = api.now, t = d.lock;
  api.moveToward(u, dt, u.x, u.z);
  if (living(t) && now >= d.losAt) {
    d.losAt = now + LOS_EVERY_MS;
    d.visible = api.canSee(u, ...chest(t));
    if (d.visible) d.seenAt = now;
  }
  if (d.phase === 'windup') {
    // Out of sight (or dead) before it has settled: no burst.
    if (!living(t) || now - d.seenAt > LOS_GRACE_MS) return stand(u, api, 900);
    const [x, y, z] = chest(t);
    api.face(u, x, z, gun.turn, dt);
    api.aim(u, x, y, z);
    if (now >= d.until) beginBurst(u, api, gun);
    return;
  }
  const aim = d.aim;
  if (living(t) && d.visible) {
    // The aim point trails the target; behind cover it stays on the last spot and chews the cover.
    const to = chest(t), dx = to[0] - aim[0], dy = to[1] - aim[1], dz = to[2] - aim[2];
    const speed = gun.track * (api.partsLost(u, KNEES) === 1 ? TUNING.limp.track : 1);
    const k = Math.min(1, speed * dt / (Math.hypot(dx, dy, dz) || 1));
    aim[0] += dx * k; aim[1] += dy * k; aim[2] += dz * k;
  }
  api.face(u, aim[0], aim[2], gun.turn, dt);
  api.aim(u, aim[0], aim[1], aim[2]);
  if (d.shots > 0 && now >= d.shotAt) {
    d.shots--;
    d.shotAt = now + gun.gapMs;
    if (Math.abs(wrap(yawTo(u, aim[0], aim[2]) - u.yaw)) <= gun.arc) {
      api.hitscan(u, { from: muzzleOf(u, api), to: aim, damage: gun.damage, spread: gun.spread, style: 'shell', range: gun.range + 25 });
    }
  }
  if (d.shots <= 0) stand(u, api, gun.recoverMs);
}

function beginKick(u, api, x, z, structure) {
  const d = u.data, now = api.now, K = TUNING.kick;
  const dist = flat(u, x, z) || 1, out = Math.min(K.out, dist);
  const px = u.x + (x - u.x) / dist * out, pz = u.z + (z - u.z) / dist * out;
  d.phase = 'kick';
  d.lock = d.aim = null;
  d.kick = { x: px, z: pz, id: structure?.id ?? null, at: now + K.hitMs, until: now + K.durMs, turnUntil: now + K.aimMs, done: false };
  setState(u, api, UNIT_STATE.SPECIAL, K.durMs);
  api.telegraph(px, u.y, pz, K.radius, K.hitMs, 'stomp');
}

function kickStep(u, api, dt) {
  const d = u.data, k = d.kick, now = api.now, K = TUNING.kick;
  api.moveToward(u, dt, u.x, u.z);
  if (now < k.turnUntil) api.face(u, k.x, k.z, 6, dt);
  const limp = api.partsLost(u, KNEES) > 0;
  if (!k.done && now >= k.at) {
    k.done = true;
    const power = limp ? TUNING.limp.kick : 1;
    let struck = false;
    const walls = api.structuresNear(k.x, k.z, K.radius);
    for (const s of walls) {
      if (s.stage >= 3) continue;
      struck ||= s.id === k.id;
      api.damageStructure(s, (s.id === k.id ? K.wall : K.splash) * power, u);
    }
    if (k.id && !struck) {
      const s = api.structuresNear(u.x, u.z, u.def.radius + 4).find(o => o.id === k.id);
      if (s) api.damageStructure(s, K.wall * power, u);
    }
    api.stomp(u, { x: k.x, y: u.y, z: k.z, radius: K.radius, damage: K.damage * power, knockback: K.knockback });
    api.custom(u, 'kick');
  }
  if (now < k.until) return;
  if (k.id) {
    d.kicks = (d.kicks ?? 0) + 1;
    d.kickAt = now + K.gapMs + (limp ? TUNING.limp.kickGapMs : 0);
  }
  d.phase = 'march';
  d.kick = null;
  setState(u, api, UNIT_STATE.IDLE);
}

/** The cell of a structure closest to the unit: where the foot goes. */
function nearestCell(u, s) {
  let best = [s.x + 0.5, s.z + 0.5], sq = Infinity;
  for (const [x, , z] of s.cells) {
    const d = (x + 0.5 - u.x) ** 2 + (z + 0.5 - u.z) ** 2;
    if (d < sq) { sq = d; best = [x + 0.5, z + 0.5]; }
  }
  return best;
}

/** The flow field can aim it at a two-block step it cannot take: after 2.5 s without ground gained it walks off to a side. */
function detour(u, api, dt) {
  const d = u.data, now = api.now;
  if (!d.mark || now - d.markSeen > 500 || Math.hypot(u.x - d.mark.x, u.z - d.mark.z) > 1.5) d.mark = { x: u.x, z: u.z, at: now };
  d.markSeen = now;
  if (d.detour && now < d.detour.until) {
    d.blocked = false;
    api.moveToward(u, dt, u.x + d.detour.x * 4, u.z + d.detour.z * 4);
    setState(u, api, UNIT_STATE.MOVE);
    return true;
  }
  if (now - d.mark.at > 2500) {
    const turn = d.wedged = (d.wedged ?? 0) + 1;
    const yaw = u.yaw + (turn & 1 ? 1 : -1) * (1.3 + 0.45 * ((turn >> 1) % 3));
    const ms = 1600 + 500 * Math.min(4, turn >> 1);
    d.detour = { until: now + ms, x: -Math.sin(yaw), z: -Math.cos(yaw) };
    d.mark.at = now + ms;
  }
  return false;
}

function march(u, api, dt) {
  const d = u.data, now = api.now, gun = TUNING.gun, K = TUNING.kick;
  const enemy = api.findEnemy(u, { range: TUNING.sight, los: true });
  u.target = enemy?.id ?? null;
  let dist = Infinity;
  if (enemy) {
    dist = flat(u, enemy.x, enemy.z);
    api.aim(u, enemy.x, enemy.y + 1.1, enemy.z);
    const reach = K.soldierRange + (enemy.kind === 'vehicle' ? 0.4 : 0);
    if (dist <= reach && Math.abs(enemy.y - u.y) < 2.5 && now >= (d.footAt ?? 0)) {
      d.footAt = now + K.durMs + K.soldierGapMs;
      return beginKick(u, api, enemy.x, enemy.z, null);
    }
    // Against a wall it kicks first and only fires between kicks.
    if (armed(u, api) && dist >= gun.minRange && dist <= gun.range && now >= (d.fireAt ?? 0) && (!d.blocked || (d.kicks ?? 0) >= K.burstEvery)) {
      return beginWindup(u, api, enemy, gun);
    }
    // Holds its ground at gun distance, unless a wall is in between: that gets kicked in. Without a gun it walks in.
    if (armed(u, api) && dist < TUNING.hold && !api.structureAhead(u, Math.max(1.6, dist - u.def.radius))) {
      d.blocked = false;
      api.face(u, enemy.x, enemy.z, gun.turn * 2, dt);
      api.moveToward(u, dt, u.x, u.z);
      return setState(u, api, UNIT_STATE.IDLE);
    }
  } else {
    u.aimYaw = u.yaw;
    u.aimPitch = 0;
  }
  if (detour(u, api, dt)) return;
  const move = api.advance(u, dt);
  if (move.status === 'arrived') d.mark = null;
  d.blocked = move.status === 'blocked' && !!move.structure;
  if (d.blocked) {
    if (now >= (d.kickAt ?? 0)) return beginKick(u, api, ...nearestCell(u, move.structure), move.structure);
    return setState(u, api, UNIT_STATE.IDLE);
  }
  setState(u, api, move.status === 'arrived' ? UNIT_STATE.IDLE : UNIT_STATE.MOVE);
}

function turret(u, api, dt) {
  const d = u.data, now = api.now, gun = TUNING.turret;
  // SPECIAL2 is the drop itself; afterwards it idles, winds up and fires lying down.
  if (d.fallAt) {
    api.moveToward(u, dt, u.x, u.z);
    if (now < d.fallAt) return;
    d.fallAt = 0;
    api.stomp(u, { radius: TUNING.fall.radius, damage: TUNING.fall.damage, knockback: TUNING.fall.knockback });
    api.custom(u, 'fall');
    return;
  }
  if (u.state === UNIT_STATE.SPECIAL2) {
    if (now < u.stateSince + TUNING.fall.ms + TUNING.fall.settleMs) return void api.moveToward(u, dt, u.x, u.z);
    setState(u, api, UNIT_STATE.IDLE);
  }
  if (api.staggered(u, dt)) {
    if (d.phase !== 'march') stand(u, api, gun.recoverMs);
    return;
  }
  if (d.phase === 'windup' || d.phase === 'burst') return gunStep(u, api, dt, gun);
  api.moveToward(u, dt, u.x, u.z);
  const enemy = api.findEnemy(u, { range: gun.range, los: true });
  u.target = enemy?.id ?? null;
  if (!enemy) return;
  api.face(u, enemy.x, enemy.z, gun.turn, dt);
  api.aim(u, enemy.x, enemy.y + 1.1, enemy.z);
  if (armed(u, api) && now >= (d.fireAt ?? 0) && flat(u, enemy.x, enemy.z) >= gun.minRange
      && Math.abs(wrap(yawTo(u, enemy.x, enemy.z) - u.yaw)) <= gun.startArc) beginWindup(u, api, enemy, gun);
}

function cripple(u, api) {
  const d = u.data, F = TUNING.fall;
  d.crippled = true;
  api.stopMotion(u);
  d.phase = 'march';
  d.lock = d.aim = d.kick = null;
  d.fallAt = api.now + F.ms;
  d.fireAt = api.now + F.ms + F.firstShotMs;
  u.vx = u.vz = 0;
  api.setState(u, UNIT_STATE.SPECIAL2);
  syncStance(u);
  api.telegraph(u.x, u.y, u.z, F.radius, F.ms, 'stomp');
}

export default {
  spawn(u, api) {
    u.data.phase = 'march';
    u.data.fireAt = api.now + 1500 + api.rand() * 800;
  },
  update(u, api, dt) {
    const d = u.data;
    syncStance(u);
    if (d.crippled) return turret(u, api, dt);
    if (api.staggered(u, dt)) {
      if (d.phase !== 'march') stand(u, api, 1200);
      return;
    }
    if (d.phase === 'kick') return kickStep(u, api, dt);
    if (d.phase === 'windup' || d.phase === 'burst') return gunStep(u, api, dt, TUNING.gun);
    return march(u, api, dt);
  },
  onDamage(u, hit, api) {
    const d = u.data;
    if (d.phase === 'windup' && hit.zone === 'core' && hit.amount > 0) {
      d.punish += hit.amount;
      if (d.punish >= TUNING.breakDamage) {
        stand(u, api, (d.crippled ? TUNING.turret : TUNING.gun).recoverMs);
        api.stagger(u, TUNING.breakStunMs);
        syncStance(u);
      }
    }
    return hit.amount;
  },
  onPartDestroyed(u, zoneId, api) {
    api.custom(u, 'part', zoneId);
    if (zoneId === 'gun') {
      // A burst or windup in progress ends here; the zone's own stagger follows.
      if (u.data.phase === 'windup' || u.data.phase === 'burst') stand(u, api, 0);
      return;
    }
    if (u.data.crippled || !KNEES.includes(zoneId)) return;
    if (api.partsLost(u, KNEES) >= 2) return cripple(u, api);
    api.speedMul(u, 'limp', TUNING.limp.speed);
    stand(u, api, 1200);
    api.stagger(u, TUNING.limp.stunMs);
    syncStance(u);
  },
};
