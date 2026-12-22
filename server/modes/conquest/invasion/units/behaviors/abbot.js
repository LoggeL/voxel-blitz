// ABBOT, the siege tank and wave-6 miniboss. The hull grinds toward the post and turns slowly; the turret
// tracks on its own (aimYaw / aimPitch are world angles). Two weapons, never at once:
//   cannon  halts, lays the gun on a locked point and draws a ring where the shell will burst (WINDUP),
//           then fires (ATTACK). Prefers walls and defence turrets, hulls first, soldiers every other shot.
//   coax    bursts at soldiers between shells (SPECIAL), while it keeps rolling. The stream starts short
//           of the target and walks onto it.
// Beside them the two sponson guns, fixed to the hull, give short bursts at whoever is close in front of it (inside
// the cannon's minimum range); a sponson shot off, that gun is silent.
// The furnace on the stern is shuttered except while the cannon is laid and fired. Every `vent.shots` shells it has
// to vent (SPECIAL2): it stands still, a ring burns behind the stern, a backblast sweeps it, and then the furnace
// lies open for seconds. The same backblast answers whoever makes himself at home behind it. Below half health it
// fires its shells in one go, back to back, and vents right after them.
// The answers: step out of the ring, sprint or take cover when the tracers walk in, get inside the
// barrel's minimum range (past the sponsons, or after shooting them off), be behind it when it vents, but not
// before the backblast, blow a track off, or break a shell by hitting the core hard during the WINDUP (STAGGER).
//
// Client events (api.custom): charge ms x y z | fire | coax | misfire | enrage | part zoneId
//   | vent warnMs ms (the ring burns, then the furnace is open) | backblast x y z | shut (the furnace took its share)
// The shell's ring is keyed with u.n: a shot that never leaves takes it back with fx 'tend'.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { show } from './_common.js';
import { countdown, limitTurn, openWindow, takeWindow, windowOpen, windowPhase } from './_phases.js';
import { clamp, flat, round2, wrap } from '../util.js';

export const ABBOT = Object.freeze({
  /** rad/s of the hull, the turret while tracking, and the turret while laying a shot. */
  hullTurn: 1.0,
  turretTurn: 1.5,
  layTurn: 2.3,
  sight: 70,
  crush: Object.freeze({ structureDps: 220, reach: 1.4 }),
  cannon: Object.freeze({
    range: 62, minRange: 9,
    windupMs: 1900, recoverMs: 900, reloadMs: 4600, firstMs: 3500, retryMs: 500,
    shellSpeed: 75, terrain: 2.2,
    radius: 5, damage: 110, structureDamage: 1300,
    /** Against a hull the burst is tighter and much harder. */
    hullRadius: 4, hullDamage: 240,
  }),
  coax: Object.freeze({
    range: 50, spinUpMs: 500, rounds: 18, gapMs: 95, pauseMs: 1900, firstMs: 1500, maxMs: 4500,
    damage: 7, spread: 0.022,
    /** The stream starts `lead` metres short of the target and closes on it at `walk` m/s. */
    lead: 3, walk: 5,
    /** It holds fire until the turret is this close to the line (radians). */
    onTarget: 0.3,
    driveSpeed: 0.6,
  }),
  /** Hull guns: a burst each at the nearest target within `arc` radians of the hull's heading, one gun after the other. */
  sponson: Object.freeze({ range: 26, arc: 0.7, lockMs: 450, burst: 3, gapMs: 100, pauseMs: 2200, firstMs: 1200, offsetMs: 1000,
    damage: 6, spread: 0.03 }),
  /** Damage taken during one WINDUP that breaks the shot. */
  interrupt: Object.freeze({ core: 450, explosive: 900, staggerMs: 2800, lockoutMs: 9000, reloadMs: 5200 }),
  /** Below this health share the coax bursts grow and pauses shorten, and the shells come `gapMs` apart. */
  enrage: Object.freeze({ at: 0.5, reload: 0.78, rounds: 6, gapMs: 700 }),
  /** What the open furnace takes at most, as shares of its health: while it vents, and around one shot. */
  core: Object.freeze({ vent: 0.35, shot: 0.15 }),
  vent: Object.freeze({ shots: 2, warnMs: 1200, openMs: 5200, reloadMs: 3200 }),
  /** The ring behind the stern (`back` metres behind its centre), and what it takes to be sent one outside of a vent. */
  backblast: Object.freeze({ back: 6.6, radius: 4, damage: 65, vehicleDamage: 120, knockback: 15,
    reach: 9.5, cos: 0.7, patienceMs: 2600, cooldownMs: 7000, warnMs: 1100 }),
  /** Structures worth a shell, and how many metres closer each kind counts. */
  worth: Object.freeze({ railgun: 18, atturret: 18, mgturret: 12, wreckarm: 14, trebuchet: 12, thresher: 6, gate: 5, steelwall: 3, wall: 3, traps: 2, sandbags: 0, ammo: 0 }),
});

// Gun geometry of the model (models/abbot.js), metres: the turret turns around RING_Z, the gun tips around a
// trunnion PIVOT ahead of it at GUN_Y. The muzzles are measured from the trunnion. The model clamps to the same pitch.
const RING_Z = -0.05, GUN_Y = 2.98, PIVOT = 1.15, ROOT = 1.4, MUZZLE = 3.9;
const COAX = Object.freeze({ length: 1.4, side: 0.74, up: 0.22 });
// Muzzles of the sponson pipes in unit space (models/abbot.js buildSponson).
const SPONSONS = Object.freeze([{ id: 'sponsonL', muzzle: [-1.45, 1.98, -3.0] }, { id: 'sponsonR', muzzle: [1.45, 1.98, -3.0] }]);
const PITCH_MIN = -0.2, PITCH_MAX = 0.6;
/** States in which the shutters of the furnace are open (the zone's `states`). */
const OPEN = new Set([S.WINDUP, S.ATTACK, S.STAGGER, S.SPECIAL2]);

/** A point on the gun: `length` metres out from the trunnion, `side` to the right of the bore, `up` above it. */
function gunPoint(u, api, length, side = 0, up = 0) {
  const [px, , pz] = api.localToWorld(u, [0, 0, RING_Z]);
  const fx = -Math.sin(u.aimYaw), fz = -Math.cos(u.aimYaw), c = Math.cos(u.aimPitch), s = Math.sin(u.aimPitch);
  const out = PIVOT + c * length - s * up;
  return [px + fx * out - fz * side, u.y + GUN_Y + s * length + c * up, pz + fz * out + fx * side];
}

/** Turn the turret toward a point at `rate` rad/s. Returns the yaw error left. */
function lay(u, api, p, dt, rate) {
  const [px, , pz] = api.localToWorld(u, [0, 0, RING_Z]);
  const dx = p.x - px, dz = p.z - pz;
  const delta = wrap(Math.atan2(-dx, -dz) - u.aimYaw), max = rate * dt;
  u.aimYaw = wrap(u.aimYaw + clamp(delta, -max, max));
  const pitch = clamp(Math.atan2(p.y - (u.y + GUN_Y), Math.max(0.5, Math.hypot(dx, dz) - PIVOT)), PITCH_MIN, PITCH_MAX);
  u.aimPitch += clamp(pitch - u.aimPitch, -max * 0.6, max * 0.6);
  return Math.max(0, Math.abs(delta) - max);
}

/** Turret back to straight ahead. */
function rest(u, api, dt) {
  const [x, , z] = api.localToWorld(u, [0, 0, -20]);
  lay(u, api, { x, y: u.y + GUN_Y, z }, dt, ABBOT.turretTurn * 0.6);
}

/** Where a flat shot from `from` through `to` bursts: just in front of the first solid, else at `to`. */
function burstPoint(api, from, to) {
  const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2], d = Math.hypot(dx, dy, dz) || 1;
  for (let k = 0.25; k <= d + 3; k += 0.25) {
    const x = from[0] + dx / d * k, y = from[1] + dy / d * k, z = from[2] + dz / d * k;
    if (api.solid(x, y, z)) { const b = k - 0.25; return [from[0] + dx / d * b, from[1] + dy / d * b, from[2] + dz / d * b]; }
  }
  return [to[0], to[1], to[2]];
}

/** The gun root as it will be once the turret points at `p`. */
function rootToward(u, api, p) {
  const [px, , pz] = api.localToWorld(u, [0, 0, RING_Z]);
  const dx = p.x - px, dz = p.z - pz, d = Math.hypot(dx, dz) || 1;
  return [px + dx / d * ROOT, u.y + GUN_Y, pz + dz / d * ROOT];
}

function structurePoint(u, s) {
  let best = null, bestSq = Infinity;
  for (const [cx, , cz] of s.cells) {
    const sq = (cx + 0.5 - u.x) ** 2 + (cz + 0.5 - u.z) ** 2;
    if (sq < bestSq) { bestSq = sq; best = { kind: 'structure', x: cx + 0.5, y: s.y + 0.8, z: cz + 0.5, base: s.y }; }
  }
  return best;
}

/** True when a shell at `p` bursts on it, or on some other structure in the way (also fine). */
function clearShot(u, api, p) {
  const hit = burstPoint(api, rootToward(u, api, p), [p.x, p.y, p.z]);
  return Math.hypot(hit[0] - p.x, hit[2] - p.z) < 3 || api.structuresNear(hit[0], hit[2], 1.5).some(s => s.stage < 3);
}

function pickWall(u, api) {
  const C = ABBOT.cannon, goal = api.objective();
  const gx = goal.x - u.x, gz = goal.z - u.z, gd = Math.hypot(gx, gz) || 1;
  const found = [];
  for (const s of api.structuresNear(u.x, u.z, C.range)) {
    const worth = ABBOT.worth[s.kind];
    if (worth === undefined || s.stage >= 3) continue;
    const p = structurePoint(u, s);
    if (!p) continue;
    const d = flat(u, p);
    // Not what it has already driven past.
    if (d > C.range || (d > 3 && ((p.x - u.x) * gx + (p.z - u.z) * gz) / gd < 0)) continue;
    found.push({ p, score: d - worth });
  }
  found.sort((a, b) => a.score - b.score);
  for (let i = 0; i < found.length && i < 4; i++) if (clearShot(u, api, found[i].p)) return found[i].p;
  return null;
}

function pickShot(u, api, move, enemy) {
  const C = ABBOT.cannon;
  if (move.status === 'blocked' && move.structure && move.structure.stage < 3) return structurePoint(u, move.structure);
  const hull = api.findVehicle(u, { range: C.range });
  if (hull && flat(u, hull) >= C.minRange) return { kind: 'vehicle', x: hull.x, y: hull.y + 0.8, z: hull.z, base: hull.y };
  const wall = pickWall(u, api);
  let soldier = null;
  if (enemy?.kind === 'soldier') {
    const d = flat(u, enemy);
    if (d >= C.minRange && d <= C.range) soldier = { kind: 'soldier', x: enemy.x, y: enemy.y + 0.3, z: enemy.z, base: enemy.y };
  }
  if (wall && soldier) return u.data.shots & 1 ? soldier : wall;
  return wall ?? soldier;
}

const flightMs = (a, b) => Math.round(Math.max(150, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / ABBOT.cannon.shellSpeed * 1000));
const blastRadius = shot => (shot.kind === 'vehicle' ? ABBOT.cannon.hullRadius : ABBOT.cannon.radius);

function startShot(u, api, shot) {
  const d = u.data, C = ABBOT.cannon;
  const root = rootToward(u, api, shot), hit = burstPoint(api, root, [shot.x, shot.y, shot.z]);
  d.act = 'aim';
  d.shot = shot;
  d.coax = null;
  d.coreDamage = 0;
  d.blastDamage = 0;
  d.fireAt = api.now + C.windupMs;
  // The state outlasts fireAt: once a WINDUP has expired the stragglers walk takes the unit and update never fires.
  api.setState(u, S.WINDUP, C.windupMs + 500);
  const onTarget = Math.hypot(hit[0] - shot.x, hit[2] - shot.z) < 3;
  api.fx('telegraph', round2(hit[0]), round2((onTarget ? shot.base : Math.min(hit[1], u.y)) + 0.05), round2(hit[2]), blastRadius(shot), C.windupMs + flightMs(root, hit), 'shell', u.n);
  api.custom(u, 'charge', C.windupMs, round2(hit[0]), round2(hit[1]), round2(hit[2]));
}

function fire(u, api) {
  const d = u.data, C = ABBOT.cannon, shot = d.shot;
  // The point was locked when the windup began; only what stands in the way can have changed.
  const root = rootToward(u, api, shot), hit = burstPoint(api, root, [shot.x, shot.y, shot.z]);
  const muzzle = gunPoint(u, api, MUZZLE);
  api.fx('shot', u.n, round2(muzzle[0]), round2(muzzle[1]), round2(muzzle[2]), round2(hit[0]), round2(hit[1]), round2(hit[2]), 'shell');
  // A queued blast: the shell lands even if the ABBOT dies while it flies.
  api.explode(hit[0], hit[1], hit[2], { radius: blastRadius(shot), damage: shot.kind === 'vehicle' ? C.hullDamage : C.damage,
    structureDamage: C.structureDamage, terrain: C.terrain, style: 'shell', owner: u, delayMs: flightMs(root, hit) });
  api.custom(u, 'fire');
  d.shots++;
  d.act = 'recover';
  api.setState(u, S.ATTACK, C.recoverMs);
}

function startCoax(u, api, enemy) {
  const M = ABBOT.coax, d = u.data, now = api.now;
  const dist = flat(u, enemy) || 1, lead = Math.min(M.lead, dist * 0.5);
  d.coax = {
    ref: enemy, left: M.rounds + (d.enraged ? ABBOT.enrage.rounds : 0),
    fireAt: now + M.spinUpMs, until: now + M.maxMs,
    x: enemy.x + (u.x - enemy.x) / dist * lead, y: enemy.y + 0.15, z: enemy.z + (u.z - enemy.z) / dist * lead,
  };
  api.setState(u, S.SPECIAL);
  api.custom(u, 'coax');
}

function coaxStep(u, api, dt) {
  const M = ABBOT.coax, d = u.data, c = d.coax, now = api.now, t = c.ref, body = t.ref;
  const here = body.state === 'alive' && !body.vehicleId;
  if (now >= c.fireAt && here && api.canSee(u, body.x, body.y + 1.1, body.z)) {
    // Walk the point of fire onto the soldier; out of sight it keeps hosing the last spot.
    const dx = body.x - c.x, dy = body.y + 1.0 - c.y, dz = body.z - c.z, dist = Math.hypot(dx, dy, dz);
    const k = dist > 1e-6 ? Math.min(1, M.walk * dt / dist) : 0;
    c.x += dx * k; c.y += dy * k; c.z += dz * k;
  }
  const off = lay(u, api, c, dt, ABBOT.turretTurn);
  if (now >= c.fireAt && off < M.onTarget) {
    c.fireAt = now + M.gapMs;
    c.left--;
    api.hitscan(u, { from: gunPoint(u, api, COAX.length, COAX.side, COAX.up), to: [c.x, c.y, c.z], damage: M.damage, spread: M.spread, style: 'bolt', range: M.range + 25 });
  }
  if (c.left <= 0 || now >= c.until || !here) {
    d.coax = null;
    d.coaxAt = now + M.pauseMs * (d.enraged ? ABBOT.enrage.reload : 1);
    api.setState(u, S.IDLE);
  }
}

/** The nearest target in the sponsons' cone in front of the hull and in sight, or null. Rescanned a few times a second. */
function sponsonTarget(u, api) {
  const d = u.data, now = api.now, P = ABBOT.sponson;
  if (now >= d.sponsonScan) {
    d.sponsonScan = now + 300;
    d.sponsonTarget = null;
    let best = Infinity;
    for (const t of api.enemiesNear(u.x, u.y, u.z, P.range)) {
      const dist = flat(u, t);
      if (dist >= best || Math.abs(wrap(Math.atan2(u.x - t.x, u.z - t.z) - u.yaw)) > P.arc) continue;
      if (!api.canSee(u, t.x, t.y + 1.1, t.z)) continue;
      best = dist;
      d.sponsonTarget = t;
    }
  }
  const t = d.sponsonTarget;
  if (!t) return null;
  if (t.kind === 'soldier' ? t.ref.state !== 'alive' : !(t.ref.hp > 0)) return (d.sponsonTarget = null);
  t.x = t.ref.x; t.y = t.ref.y; t.z = t.ref.z;
  return t;
}

/** Each intact sponson locks on, then fires its burst; they take turns by their offsets. */
function sponsons(u, api) {
  const d = u.data, now = api.now, P = ABBOT.sponson;
  SPONSONS.forEach((gun, i) => {
    const g = d.sponson[i];
    if (api.partLost(u, gun.id)) { g.left = 0; return; }
    const t = sponsonTarget(u, api);
    if (g.left > 0) {
      if (now < g.at) return;
      g.left--;
      g.at = now + P.gapMs;
      if (t) api.hitscan(u, { from: api.localToWorld(u, gun.muzzle), to: [t.x, t.y + 1.1, t.z], damage: P.damage, spread: P.spread, style: 'bolt', range: P.range + 20 });
      return;
    }
    if (!t || now < g.readyAt) return;
    g.left = P.burst;
    g.at = now + P.lockMs;
    g.readyAt = now + P.lockMs + P.pauseMs;
  });
}

/** Follow the flow field, with a tank's turn rate on the hull. */
function drive(u, api, dt, speedK) {
  const before = u.yaw;
  const move = api.advance(u, dt, { speed: u.def.speed * speedK });
  limitTurn(u, before, ABBOT.hullTurn, dt);
  return move;
}

// --- the furnace ------------------------------------------------------------------------------------------

/** The spot behind the stern where a backblast lands. */
const behind = (u, api) => {
  const [x, , z] = api.localToWorld(u, [0, 0, ABBOT.backblast.back]);
  return { x, y: u.y, z };
};

function warn(u, api, ms) {
  const d = u.data, B = ABBOT.backblast, at = behind(u, api);
  d.blast = { ...at, at: api.now + ms };
  d.patience = 0;
  api.telegraph(at.x, at.y + 0.05, at.z, B.radius, ms, 'flame');
}

/** The ring goes off: fire out of the stern grates. */
function backblast(u, api) {
  const d = u.data, B = ABBOT.backblast, b = d.blast;
  if (!b || api.now < b.at) return;
  d.blast = null;
  d.guardAt = api.now + B.cooldownMs;
  api.fx('boom', round2(b.x), round2(b.y + 0.8), round2(b.z), B.radius, 'core');
  api.custom(u, 'backblast', round2(b.x), round2(b.y), round2(b.z));
  for (const t of api.enemiesNear(b.x, b.y, b.z, B.radius + 1.5)) {
    if (Math.hypot(t.x - b.x, t.z - b.z) > B.radius) continue;
    if (t.kind === 'vehicle') api.damageVehicle(u, t, B.vehicleDamage, { cls: 'he' });
    else api.melee(u, t, { damage: B.damage, range: B.back + B.radius, knockback: B.knockback });
  }
}

/** Whoever stays behind the stern for a while gets the ring under his feet. */
function guardStern(u, api, dt) {
  const d = u.data, B = ABBOT.backblast;
  if (d.blast || d.act || api.now < d.guardAt) return;
  const bx = Math.sin(u.yaw), bz = Math.cos(u.yaw);
  let lingering = false;
  for (const t of api.enemiesNear(u.x, u.y, u.z, B.reach)) {
    if (t.kind === 'soldier' && ((t.x - u.x) * bx + (t.z - u.z) * bz) / (flat(u, t) || 1) > B.cos) { lingering = true; break; }
  }
  d.patience = lingering ? d.patience + dt * 1000 : Math.max(0, d.patience - dt * 1000);
  if (d.patience >= B.patienceMs) warn(u, api, B.warnMs);
}

function startVent(u, api) {
  const d = u.data, V = ABBOT.vent, ms = V.warnMs + V.openMs;
  d.act = 'vent';
  d.coax = d.shot = null;
  d.unvented = 0;
  d.core = openWindow(api.now, { ms, opensIn: V.warnMs, cap: u.maxHp * ABBOT.core.vent });
  // Outlasts the window for the same reason as a WINDUP does.
  api.setState(u, S.SPECIAL2, ms + 500);
  warn(u, api, V.warnMs);
  api.custom(u, 'vent', V.warnMs, ms);
}

function endVent(u, api) {
  const d = u.data;
  d.act = null;
  d.core = null;
  d.cannonAt = Math.max(d.cannonAt, api.now + ABBOT.vent.reloadMs);
  api.setState(u, S.IDLE);
}

/** One window from the laying of a gun to the end of the recoil or the stagger it ends in. */
function shotWindow(u, api) {
  const d = u.data;
  if (d.act === 'vent') return d.core;
  if (!d.core || api.now >= d.core.until) d.core = openWindow(api.now, { ms: 4000, cap: u.maxHp * ABBOT.core.shot });
  return d.core;
}

function reloadMs(u) {
  return ABBOT.cannon.reloadMs * (u.data.enraged ? ABBOT.enrage.reload : 1);
}

export default {
  spawn(u, api) {
    const d = u.data, now = api.now;
    d.act = null;
    d.shot = null;
    d.coax = null;
    d.shots = 0;
    d.cannonAt = now + ABBOT.cannon.firstMs;
    d.coaxAt = now + ABBOT.coax.firstMs;
    d.sponson = SPONSONS.map((gun, i) => ({ left: 0, at: 0, readyAt: now + ABBOT.sponson.firstMs + i * ABBOT.sponson.offsetMs }));
    d.sponsonScan = 0;
    d.sponsonTarget = null;
    d.core = null;
    d.blast = null;
    d.unvented = 0;
    d.patience = 0;
    d.guardAt = now + 3000;
    u.aimYaw = u.yaw;
  },

  update(u, api, dt) {
    const d = u.data, now = api.now, C = ABBOT.cannon;
    backblast(u, api);
    if (api.staggered(u, dt)) {
      if (d.act === 'aim') {
        // The shell is lost, not put off: it has to be loaded again.
        api.fx('tend', u.n);
        d.cannonAt = Math.max(d.cannonAt, now + reloadMs(u));
      }
      if (d.act === 'vent') d.core = null;
      d.act = null; d.shot = null; d.coax = null;
      for (const g of d.sponson) g.left = 0;
      return;
    }
    api.pushOut(u);
    sponsons(u, api);
    if (d.act === 'vent') {
      api.moveToward(u, dt, u.x, u.z);
      rest(u, api, dt);
      if (d.core.shut) { api.custom(u, 'shut'); endVent(u, api); return; }
      if (now >= d.core.until) endVent(u, api);
      return;
    }
    guardStern(u, api, dt);
    if (d.act === 'aim') {
      lay(u, api, d.shot, dt, ABBOT.layTurn);
      api.moveToward(u, dt, u.x, u.z);
      if (now >= d.fireAt) fire(u, api);
      return;
    }
    if (d.act === 'recover') {
      api.moveToward(u, dt, u.x, u.z);
      if (now < u.stateUntil) return;
      d.act = null;
      d.shot = null;
      d.core = null;
      if (++d.unvented >= ABBOT.vent.shots) { startVent(u, api); return; }
      d.cannonAt = now + (d.enraged ? ABBOT.enrage.gapMs : ABBOT.cannon.reloadMs);
      api.setState(u, S.IDLE);
    }
    const enemy = api.findEnemy(u, { range: ABBOT.sight, los: true, prefer: 'soldier' });
    u.target = enemy?.id ?? null;
    // It brakes for a backblast: the ring stays where the stern is.
    const move = d.blast ? { status: 'braced' } : drive(u, api, dt, d.coax ? ABBOT.coax.driveSpeed : 1);
    if (d.blast) api.moveToward(u, dt, u.x, u.z);
    // advance may have started a scramble: the motion's end resets the state, which would cut a windup short.
    if (u.motion) return;
    if (move.status !== 'arrived' && !d.blast) api.crush(u, dt, ABBOT.crush);
    if (d.coax) { coaxStep(u, api, dt); return; }
    if (now >= d.cannonAt) {
      const shot = pickShot(u, api, move, enemy);
      if (shot) { startShot(u, api, shot); return; }
      d.cannonAt = now + C.retryMs;
    }
    if (enemy?.kind === 'soldier') {
      const dist = flat(u, enemy);
      if (now >= d.coaxAt && dist <= ABBOT.coax.range) { startCoax(u, api, enemy); return; }
    }
    if (enemy) lay(u, api, { x: enemy.x, y: enemy.y + 1.1, z: enemy.z }, dt, ABBOT.turretTurn);
    else rest(u, api, dt);
    show(u, api, move.status === 'moving' ? S.MOVE : S.IDLE);
  },

  onDamage(u, hit, api) {
    const d = u.data, I = ABBOT.interrupt, now = api.now;
    if (hit.zone === 'core' && OPEN.has(hit.state)) {
      const w = shotWindow(u, api);
      // A blast that finds the furnace full still lands on the plating.
      if (!windowOpen(w, now)) hit.amount = hit.explosive ? hit.amount / 3 : 0;
      else hit.amount = takeWindow(w, hit.amount);
    }
    if (!d.enraged && u.hp - hit.amount <= u.maxHp * ABBOT.enrage.at && hit.amount < u.hp) {
      d.enraged = true;
      api.custom(u, 'enrage');
    }
    if (d.act === 'aim' && u.state === S.WINDUP && now >= (d.interruptAt ?? 0)) {
      if (hit.zone === 'core') d.coreDamage += hit.amount;
      if (hit.explosive) d.blastDamage += hit.amount;
      if ((d.coreDamage >= I.core || d.blastDamage >= I.explosive) && hit.amount < u.hp) {
        d.act = null;
        d.shot = null;
        d.interruptAt = now + I.lockoutMs;
        d.cannonAt = now + I.reloadMs;
        api.stagger(u, I.staggerMs);
        api.fx('tend', u.n);
        api.custom(u, 'misfire');
        const [x, y, z] = api.localToWorld(u, [0, 3.6, RING_Z]);
        api.fx('boom', round2(x), round2(y), round2(z), 2.2, 'core');
      }
    }
    return hit.amount;
  },

  /** Boss bar: the open furnace with what it still takes, or the shell that can be broken. */
  phase(u, api) {
    const d = u.data, now = api.now;
    if (d.act === 'vent') return windowPhase(windowOpen(d.core, now) ? 'vent' : 'backblast', d.core, now);
    if (d.act === 'aim') return countdown('aim', d.fireAt - ABBOT.cannon.windupMs, d.fireAt, now);
    return null;
  },

  onPartDestroyed(u, zoneId, api) {
    api.custom(u, 'part', zoneId);
    const sponson = zoneId.startsWith('sponson');
    const [x, y, z] = api.localToWorld(u, [zoneId.endsWith('L') ? -1.6 : 1.6, sponson ? 2.0 : 0.9, sponson ? -2.2 : 0]);
    api.fx('boom', round2(x), round2(y), round2(z), sponson ? 1.4 : 2, 'shell');
  },

  onDeath(u, api) {
    if (u.data.act === 'aim') api.fx('tend', u.n);
    const [x, y, z] = api.localToWorld(u, [0, 1.6, 3.2]);
    api.fx('boom', round2(x), round2(y), round2(z), 3.5, 'core');
  },
};
