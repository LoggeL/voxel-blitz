// REFECTORY, the walking soup kitchen (shared/invasion/extras/strider.js holds its measures). It walks down the middle
// over walls and trenches and nothing stops it; what it steps on breaks.
//   ovens    every 15 s it stands still, opens the doors in its front (SPECIAL) and lets a tray down on chains: fresh
//            small units, at most `maxOwn` of its own alive. In front of the line the menu gets heavier with every
//            course. The open ovens are the weak core; one window takes at most `capShare` of its health.
//   guns     one on each side, each only for its own flank: ring, then a shell on the locked point.
//   furnace  whoever or whatever is under the belly gets a ring on the ground, then the ashes.
//   legs     a broken leg brings it down on that side: it slides, kneels (SPECIAL2) with the ovens sprung open and the
//            cable ladders down, and gets up again if two legs are left there. Otherwise it stays down and cooks on.
//   boiler   `boil`: by its health, by a grenade through the hatch or at the valve (extras/strider/index.js). It sinks
//            to its knees, blows off steam for five seconds (DYING) and bursts.
// Soldiers can ride on its roof: `u.lean` { roll, pitch, drop } is the exact pose of the body, nothing else moves it.
// It sets its own height, so the api functions that settle a body on the ground (advance, moveToward) are not for it.
//
// custom events: aim(gun, x,y,z, ms), fire(gun), serve(course), slam, kneel(side), rise, pour(ms), part(zoneId), boil(how).
import { BODY, BOILER, COURSES, HIP, LEGS, SERVE, trayAt } from '../../../../../../shared/invasion/extras/strider.js';
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { muzzleToward } from './basilica.js';
import { countdown, finalBlast, openWindow, smashThrough, soakPart, splashCall, takeWindow, windowOpen, windowPhase, zoneCentre } from './_phases.js';
import { show } from './_common.js';
import { clamp, flat, round2, smooth, wrap } from '../util.js';

export const REFECTORY = Object.freeze({
  march: Object.freeze({ speed: 2.6, near: 130, far: 180 }),
  /** Metres off the middle of the post where it stops for good; m/s2; from how near the menu goes on to the next course. */
  stopAt: 8, accel: 0.7, front: 80,
  slide: Object.freeze({ speed: 2.7, ms: 1600 }),
  kneel: Object.freeze({ ms: 14000, opensIn: 900, capShare: 0.3 }),
  guns: Object.freeze({
    pivot: Object.freeze([5.4, 9.5, 3.8]), barrel: 3.6, range: 80, minRange: 11, wallRange: 45, arcCos: 0.2,
    firstMs: 4500, intervalMs: 6200, aimMs: 1500, retryMs: 800, shellSpeed: 70, terrain: 1.5,
    radius: 4.2, damage: 58, structureDamage: 900, hullDamage: 190,
  }),
  pour: Object.freeze({ firstMs: 5000, everyMs: 8500, retryMs: 900, ms: 1500, reach: 6.5, radius: 6.2, damage: 75, structureDamage: 1100 }),
  feet: Object.freeze({ everyMs: 400, reach: 2.2, damage: 32, knockback: 12, vehicleDamage: 130 }),
  smash: Object.freeze({ reach: 11.5, side: 3.6, probe: [8, 10, 12], low: [8.5, 4.5], high: [13, 4], over: [13, 15], boom: 9 }),
  splash: Object.freeze({ blast: 0.35, fire: 2, cap: 0.12, windowMs: 6000 }),
  /** Heave (m) and roll (rad) of the body per stride of `stride` metres. */
  gait: Object.freeze({ stride: 3.4, heave: 0.05, roll: 0.007, pitch: 0.004 }),
});

const C = REFECTORY;
const GUNS = [['gunL', -1], ['gunR', 1]];
const SIDE_LEGS = s => LEGS.filter(leg => leg.side === s).map(leg => leg.id);

// --- the body -------------------------------------------------------------------------------------------

/** Height of the ground around it: five spots, walls and roofs of the players left out. */
function footing(u, api) {
  const d = u.data, structures = api.policy.structures, from = d.foot + 3;
  let sum = 0;
  for (const [lx, lz] of [[0, 0], [0, -6], [0, 6], [-6, 0], [6, 0]]) {
    const [x, , z] = api.localToWorld(u, [lx, 0, lz]), cx = Math.floor(x), cz = Math.floor(z);
    let y = Math.floor(from);
    while (y > from - 16 && (!api.solid(cx, y - 1, cz) || structures?.atCell?.(cx, y - 1, cz))) y--;
    sum += y;
  }
  return sum / 5;
}

/** Let the body move to { drop, roll, pitch } over `ms`. */
function settleTo(u, api, drop, roll, pitch, ms) {
  const L = u.data.body;
  u.data.shift = { at: api.now, ms, from: { ...L }, to: { drop, roll, pitch } };
}

/** The pose of this tick: height over the ground, the shift that is running, and the sway of its walk. */
function poseBody(u, api, dt) {
  const d = u.data, now = api.now, G = C.gait;
  if (now >= d.footAt) { d.footAt = now + 120; d.footWant = footing(u, api); }
  d.foot += clamp((d.footWant - d.foot) * Math.min(1, dt * 1.6), -1.5 * dt, 1.5 * dt);
  const w = d.shift, B = d.body;
  if (w) {
    // It drops fast and lands hard; it gets up slowly.
    const t = clamp((now - w.at) / w.ms, 0, 1), k = w.to.drop > w.from.drop ? t * t * (2.4 - 1.4 * t) : smooth(t);
    for (const key of ['drop', 'roll', 'pitch']) B[key] = w.from[key] + (w.to[key] - w.from[key]) * k;
    if (t >= 1) d.shift = null;
  }
  const sway = d.speed / u.def.speed * (1 - B.drop / BODY.drop), a = d.gone / G.stride * Math.PI * 2;
  u.lean.drop = B.drop;
  u.lean.roll = B.roll + Math.sin(a) * G.roll * sway;
  u.lean.pitch = B.pitch + Math.sin(a * 2 + 0.6) * G.pitch * sway;
  u.y = d.foot - B.drop + Math.sin(a * 2) * G.heave * sway;
}

/** The point of the flow field about 14 m ahead: what it steers by. */
function waypoint(u, api) {
  const goal = api.objective(), field = api.policy.units.nav.field(u.def.nav), d = u.data;
  let x = u.x, y = d.foot, z = u.z;
  for (let k = 0; field && k < 14 && Math.hypot(x - u.x, z - u.z) < 14; k++) {
    const n = field.next(x, y, z);
    if (!n || n.arrived) return goal;
    const i = field.index(n.x, n.z);
    x = n.x; z = n.z;
    if (i >= 0) y = field.height[i];
  }
  return Math.hypot(x - u.x, z - u.z) > 1 ? { x, z } : goal;
}

function walk(u, api, dt) {
  const d = u.data, now = api.now, goal = api.objective(), still = d.serve || flat(u, goal) <= C.stopAt;
  if (now >= d.wayAt) { d.wayAt = now + 300; d.way = waypoint(u, api); }
  const want = wrap(Math.atan2(u.x - d.way.x, u.z - d.way.z) - u.yaw);
  // A heavy thing: neither its speed nor its turning ever jumps. Whoever rides it feels both.
  const turn = still ? 0 : clamp(want * 0.8, -u.def.turnRate, u.def.turnRate);
  d.turn += clamp(turn - d.turn, -0.2 * dt, 0.2 * dt);
  u.yaw = wrap(u.yaw + d.turn * dt);
  const speed = still ? 0 : api.pace(u, dt, C.march) * clamp(1.25 - Math.abs(want) / 1.2, 0.15, 1);
  d.speed += clamp(speed - d.speed, -1.6 * C.accel * dt, C.accel * dt);
  stride(u, dt, -Math.sin(u.yaw) * d.speed, -Math.cos(u.yaw) * d.speed);
  d.gone += d.speed * dt;
}

function stride(u, dt, vx, vz) {
  u.vx = vx; u.vz = vz;
  u.x += vx * dt; u.z += vz * dt;
}

/** What its feet come down on: works break, soldiers and hulls are knocked aside. */
function trample(u, api) {
  const d = u.data, now = api.now, F = C.feet;
  if (now < d.trampleAt || d.speed < 0.3) return;
  d.trampleAt = now + F.everyMs;
  const near = api.enemiesNear(u.x, d.foot, u.z, 16);
  for (const leg of LEGS) {
    if (api.partLost(u, leg.id)) continue;
    const [x, , z] = api.localToWorld(u, [leg.side * HIP.footX, 0, leg.footZ]);
    for (const s of api.structuresNear(x, z, F.reach)) if (s.stage < 3) api.damageStructure(s, u.def.wallDps * F.everyMs / 1000, u);
    for (const t of near) {
      if (Math.hypot(t.x - x, t.z - z) > F.reach - 0.4 || t.y > d.foot + 3 || (d.trod.get(t.id) ?? 0) > now) continue;
      d.trod.set(t.id, now + 1200);
      if (t.kind === 'vehicle') api.damageVehicle(u, t, F.vehicleDamage, { cls: 'he' });
      else api.melee(u, t, { damage: F.damage, range: 8, knockback: F.knockback });
    }
  }
}

// --- broadside guns -------------------------------------------------------------------------------------

function broadside(u, api, pivot, side) {
  const G = C.guns, ox = Math.cos(u.yaw) * side, oz = -Math.sin(u.yaw) * side;
  const reachable = t => {
    const dx = t.x - pivot[0], dz = t.z - pivot[2], r = Math.hypot(dx, dz);
    return r >= G.minRange && r <= G.range && (dx * ox + dz * oz) / r > G.arcCos;
  };
  const eye = { x: pivot[0], y: pivot[1], z: pivot[2], def: { height: 0 } };
  const near = api.enemiesNear(u.x, u.y, u.z, G.range + 8).filter(reachable).sort((a, b) => flat(a, u) - flat(b, u));
  for (const t of near.slice(0, 3)) if (api.canSee(eye, t.x, t.y + (t.kind === 'vehicle' ? 1.4 : 1.1), t.z)) return t;
  let wall = null, best = G.wallRange;
  for (const s of api.structuresNear(u.x, u.z, G.wallRange)) {
    const t = { kind: 'structure', x: s.x + 0.5, y: s.y, z: s.z + 0.5 }, r = flat(t, u);
    if (s.stage < 3 && r < best && reachable(t)) { best = r; wall = t; }
  }
  return wall;
}

function guns(u, api) {
  const d = u.data, now = api.now, G = C.guns;
  for (let i = 0; i < 2; i++) {
    const [id, side] = GUNS[i], g = d.guns[i];
    if (api.partLost(u, id)) { g.shot = null; continue; }
    if (!g.shot && now < g.nextAt) continue;
    const pivot = api.localToWorld(u, [side * G.pivot[0], G.pivot[1], G.pivot[2]]);
    if (!g.shot) {
      const t = broadside(u, api, pivot, side);
      if (!t) { g.nextAt = now + G.retryMs; continue; }
      // Locked here: stepping out of the ring is the answer.
      const y = t.y + (t.kind === 'soldier' ? 0.3 : 0.8), flight = Math.round(Math.hypot(t.x - pivot[0], y - pivot[1], t.z - pivot[2]) / G.shellSpeed * 1000);
      g.shot = { at: now + G.aimMs, x: t.x, y, z: t.z, damage: t.kind === 'vehicle' ? G.hullDamage : G.damage, flight };
      api.telegraph(t.x, t.y + 0.05, t.z, G.radius, G.aimMs + flight, 'shell');
      api.custom(u, 'aim', i, round2(t.x), round2(y), round2(t.z), G.aimMs);
      continue;
    }
    if (now < g.shot.at) continue;
    const s = g.shot, m = muzzleToward(pivot, s.x, s.y, s.z, G.barrel, -0.8, 0.4);
    g.shot = null;
    g.nextAt = now + G.intervalMs - G.aimMs;
    api.fx('shot', u.n, round2(m[0]), round2(m[1]), round2(m[2]), round2(s.x), round2(s.y), round2(s.z), 'shell');
    api.custom(u, 'fire', i);
    u.body.shotSeq++;
    api.explode(s.x, s.y, s.z, { radius: G.radius, damage: s.damage, structureDamage: G.structureDamage, terrain: G.terrain, style: 'shell', owner: u, delayMs: s.flight });
  }
}

// --- belly furnace --------------------------------------------------------------------------------------

function furnace(u, api) {
  const d = u.data, now = api.now, P = C.pour;
  if (now < d.pourAt || d.body.drop > 0.5) return;
  const under = api.enemiesNear(u.x, d.foot, u.z, P.reach).some(t => t.y < d.foot + 5)
    || api.structuresNear(u.x, u.z, P.reach).some(s => s.stage < 3);
  if (!under) { d.pourAt = now + P.retryMs; return; }
  d.pourAt = now + P.everyMs;
  // It keeps walking: the ring lies where the belly will be when the ashes come down.
  const x = u.x + u.vx * P.ms / 1000, z = u.z + u.vz * P.ms / 1000;
  api.telegraph(x, d.foot + 0.05, z, P.radius, P.ms, 'stomp');
  api.custom(u, 'pour', P.ms);
  api.explode(x, d.foot + 0.6, z, { radius: P.radius, damage: P.damage, structureDamage: P.structureDamage, style: 'core', owner: u, delayMs: P.ms });
}

// --- ovens ----------------------------------------------------------------------------------------------

/** What the next tray carries: the menu goes on only in front of the line, and ends with the last course. */
const course = d => COURSES[Math.min(d.course, COURSES.length - 1)];

const working = (u, api) => flat(u, api.objective()) < 220 || api.enemiesNear(u.x, u.y, u.z, 200).length > 0;

function loadTray(u, api, g) {
  const d = u.data, load = course(d).load;
  d.brood = d.brood.filter(child => child.alive);
  const at = {};
  for (let i = 0; i < load.length && d.brood.length < SERVE.maxOwn; i++) {
    const lx = (i - (load.length - 1) / 2) * 1.05, lz = (i & 1 ? 0.55 : -0.55);
    const place = () => { trayAt(api.now - g.from, d.body.drop, at); return api.localToWorld(u, [lx, at.y + 0.12, at.z + lz]); };
    const child = api.spawn(load[i], ...place(), { yaw: u.yaw });
    if (!child) continue;
    d.brood.push(child);
    // It rides down on the tray, upright and in plain sight, and steps off.
    child.motion = { kind: 'tray', step(unit) {
      const [x, y, z] = place();
      unit.vx = u.vx; unit.vz = u.vz; unit.vy = 0;
      unit.x = x; unit.y = y; unit.z = z;
      return !u.alive || d.serve !== g || api.now >= g.from + SERVE.stepOffMs;
    } };
  }
}

function ovens(u, api) {
  const d = u.data, now = api.now, g = d.serve;
  if (!g) {
    if (now < d.serveAt || d.mode === 'kneel') return;
    if (!working(u, api)) { d.serveAt = now + 2000; return; }
    d.serve = { phase: 'open', from: now, until: now + SERVE.openMs, loaded: false,
      core: openWindow(now, { ms: SERVE.openMs, opensIn: SERVE.doorMs, cap: u.maxHp * SERVE.capShare }) };
    api.setState(u, S.SPECIAL, SERVE.openMs);
    api.custom(u, 'serve', Math.min(d.course, COURSES.length - 1));
    return;
  }
  if (g.phase === 'open') {
    if (!g.loaded && now >= g.from + SERVE.trayMs) { g.loaded = true; loadTray(u, api, g); }
    // Shot out, the doors slam; what is on the tray still comes down.
    const shut = g.core.shut && now >= g.from + SERVE.stepOffMs;
    if (!shut && now < g.until) { show(u, api, S.SPECIAL, g.until - now); return; }
    g.phase = 'closing';
    g.until = now + (g.core.shut ? SERVE.slamMs : SERVE.closeMs);
    api.setState(u, S.IDLE, g.until - now);
    if (g.core.shut) api.custom(u, 'slam');
    return;
  }
  if (now < g.until) return;
  if (flat(u, api.objective()) < C.front) d.course++;
  d.serves++;
  d.serve = null;
  d.serveAt = Math.max(now + 2000, g.from + SERVE.everyMs);
}

const ovenOpen = (u, api) => (u.data.serve ? u.state === S.SPECIAL && windowOpen(u.data.serve.core, api.now)
  : u.data.mode === 'kneel' && u.state === S.SPECIAL2 && windowOpen(u.data.sprung, api.now));

// --- on its knees ---------------------------------------------------------------------------------------

/** Down on the side of the leg it just lost. */
function kneel(u, api, leg) {
  const d = u.data, now = api.now, K = C.kneel, row = SIDE_LEGS(leg.side).indexOf(leg.id);
  d.serve = null;
  d.mode = 'kneel';
  d.side = leg.side;
  d.until = now + K.ms;
  d.sprung = openWindow(now, { ms: K.ms, opensIn: K.opensIn, cap: u.maxHp * K.capShare });
  // Out of its stride and toward the lost leg.
  const [sx, , sz] = api.localToWorld(u, [leg.side * 0.7, 0, -Math.min(1, d.speed)]);
  d.slip = { at: now, vx: (sx - u.x) * C.slide.speed, vz: (sz - u.z) * C.slide.speed };
  d.speed = d.turn = 0;
  settleTo(u, api, BODY.drop, -leg.side * BODY.roll, (row - 1) * BODY.pitch, BODY.fallMs);
  api.setState(u, S.SPECIAL2, K.ms);
  api.custom(u, 'kneel', leg.side);
}

function kneeling(u, api, dt) {
  const d = u.data, now = api.now;
  slide(u, api, dt);
  if (d.mode === 'down') return;
  if (now < d.until) { show(u, api, S.SPECIAL2, d.until - now); return; }
  d.sprung = null;
  api.setState(u, S.IDLE);
  d.serveAt = Math.max(d.serveAt, now + BODY.riseMs + 1500);
  // Two legs on each side carry it. With fewer it stays where it is, and the kitchen stays open.
  if ([-1, 1].some(s => api.partsLost(u, SIDE_LEGS(s)) > 1)) { d.mode = 'down'; d.serveAt = now + 2500; return; }
  d.mode = 'rise';
  d.until = now + BODY.riseMs;
  settleTo(u, api, 0, 0, 0, BODY.riseMs);
  api.custom(u, 'rise');
}

function slide(u, api, dt) {
  const w = u.data.slip, k = w ? 1 - (api.now - w.at) / C.slide.ms : 0;
  if (!(k > 0)) { u.data.slip = null; u.vx = u.vz = 0; return; }
  stride(u, dt, w.vx * k * k, w.vz * k * k);
}

// --- damage and death -----------------------------------------------------------------------------------

/** A blast or fire on the plating, at its share and under the shooter's ceiling. */
function splash(u, hit, api) {
  const P = C.splash, share = hit.explosive ? P.blast : hit.cls === 'fire' ? P.fire : 0;
  if (!share || !(hit.amount > 0)) return 0;
  const call = splashCall(u, hit, api.now, u.maxHp * P.cap, P.windowMs), open = ovenOpen(u, api);
  const raw = hit.zone === 'oven' && open ? hit.amount / 3 : hit.amount;
  let amount = Math.min(raw * share, call.left);
  if (!(amount > 0)) return 0;
  if (open) amount = takeWindow(u.data.serve?.core ?? u.data.sprung, amount);
  call.used += amount;
  return amount;
}

/** The boiler goes: five seconds of steam, then the whole kitchen. `how`: 0 shot down, 1 hatch, 2 valve. */
export function boil(u, api, how = 0, player = null) {
  const d = u.data;
  if (d.mode === 'dying') return false;
  if (player) d._credit = { attacker: player, weapon: 'choir_core' };
  d.mode = 'dying';
  d.how = how;
  d.serve = d.sprung = null;
  d.dieAt = api.now + BOILER.burstMs;
  d.boomAt = api.now + 900;
  d.speed = d.turn = 0;
  u.data._lethalAsked = true;
  if (d.body.drop < BODY.drop - 0.1) settleTo(u, api, BODY.drop, 0, 0, BODY.fallMs);
  api.setState(u, S.DYING, BOILER.burstMs);
  api.custom(u, 'boil', how);
  return true;
}

function dying(u, api, dt) {
  const d = u.data, now = api.now;
  slide(u, api, dt);
  poseBody(u, api, dt);
  if (now < d.dieAt) {
    if (now >= d.boomAt) {
      d.boomAt = now + 420;
      const [x, y, z] = api.localToWorld(u, [(api.rand() * 2 - 1) * 4, 7.5 + api.rand() * 4, (api.rand() * 2 - 1) * 8]);
      api.fx('boom', round2(x), round2(y), round2(z), 1.6 + api.rand() * 1.4, 'core');
    }
    return;
  }
  const y = u.y + 10;
  api.explode(u.x, y, u.z, { radius: BOILER.radius, damage: BOILER.damage, structureDamage: 700, style: 'core', owner: u });
  finalBlast(u, api, { height: 9, radius: 17, units: 240 });
}

export default {
  spawn(u, api) {
    const d = u.data, now = api.now;
    u.lean = { roll: 0, pitch: 0, drop: 0 };
    d.body = { drop: 0, roll: 0, pitch: 0 };
    d.mode = 'walk';
    d.foot = d.footWant = u.y;
    d.footAt = d.wayAt = d.trampleAt = 0;
    d.speed = d.turn = d.gone = 0;
    d.guns = GUNS.map((_, i) => ({ nextAt: now + C.guns.firstMs + i * 2600, shot: null }));
    d.pourAt = now + C.pour.firstMs;
    d.serveAt = now + SERVE.firstMs;
    d.course = d.serves = 0;
    d.brood = [];
    d.trod = new Map();
  },

  update(u, api, dt) {
    const d = u.data;
    if (d.mode === 'dying') return dying(u, api, dt);
    if (d.mode === 'rise' && api.now >= d.until) d.mode = 'walk';
    if (d.mode === 'walk') walk(u, api, dt);
    else if (d.mode === 'rise') u.vx = u.vz = 0;
    else kneeling(u, api, dt);
    poseBody(u, api, dt);
    guns(u, api);
    // A shell can set off a minefield that finishes it right here.
    if (d.mode === 'dying') return;
    furnace(u, api);
    ovens(u, api);
    const enemy = api.findEnemy(u, { range: 110, los: false });
    u.target = enemy?.id ?? null;
    if (enemy) api.aim(u, enemy.x, enemy.y + 1.1, enemy.z);
    if (d.mode !== 'walk') return;
    trample(u, api);
    smashThrough(u, api, C.smash);
    if (!d.serve) show(u, api, d.speed > 0.2 ? S.MOVE : S.IDLE);
  },

  onDamage(u, hit, api) {
    const d = u.data;
    if (d.mode === 'dying') return d.finalize ? u.hp + 1 : 0;
    const part = soakPart(u, hit, api);
    if (part !== null) return part;
    if (hit.zone === 'oven' && !hit.explosive && ovenOpen(u, api)) return takeWindow(d.serve?.core ?? d.sprung, hit.amount);
    return splash(u, hit, api);
  },

  /** Boss bar: how long the ovens are open and how much of the window is left; the boiler's last seconds. */
  phase(u, api) {
    const d = u.data, now = api.now;
    if (d.mode === 'dying') return countdown('boiler', d.dieAt - BOILER.burstMs, d.dieAt, now);
    if (d.serve?.phase === 'open') return windowPhase(windowOpen(d.serve.core, now) ? 'ovens' : 'gate', d.serve.core, now);
    if (d.mode === 'kneel') return windowPhase('kneel', d.sprung, now);
    return null;
  },

  onLethal(u, _hit, api) { return boil(u, api, 0); },

  onPartDestroyed(u, zoneId, api) {
    api.custom(u, 'part', zoneId);
    const [x, y, z] = zoneCentre(u, api, zoneId), leg = LEGS.find(l => l.id === zoneId);
    api.fx('boom', round2(x), round2(y), round2(z), leg ? 4 : 3, 'core');
    if (leg && u.data.mode !== 'dying') kneel(u, api, leg);
  },

  onDeath() {},
};
