// BASILICA, the tracked fortress. It grinds toward the post, through walls and buildings, and runs over whoever
// stays in front of it.
//   guns     each tower gun lays on a target of its own (ring where the shell will burst) and fires one shell at
//            the locked point: hulls first, then soldiers in sight, else the nearest wall. Nothing inside minRange.
//   salvo    the howitzer on the stern lobs a string of shells over the walls, every impact with its own ring.
//   factory  every 15 s the west gate opens (SPECIAL) and machines walk out of it while it keeps rolling, at most
//            `maxOwn` of its own alive; then the gate grinds shut (SPECIAL2). Behind the open gate is the furnace:
//            the weak core. One window takes at most `capShare` of its health, then the gate slams.
// Explosives and fire on the plating count at a share, capped per shooter and weapon; bullets there do nothing.
// The guns have their own health. It marches fast while it has the field to itself (api.pace).
//
// custom events: aim(gun, x,y,z, ms), fire(gun), salvo(x,y,z, ms), lob, roll, slam, part(zoneId), collapse.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';

export const BASILICA = Object.freeze({
  march: Object.freeze({ speed: 2.5, near: 140, far: 185 }),
  guns: Object.freeze({
    pivot: Object.freeze([4.55, 11.35, -8.1]), barrel: 4.7,
    range: 95, minRange: 14, wallRange: 70, arcCos: -0.25,
    firstMs: 3500, intervalMs: 5200, aimMs: 1300, retryMs: 700, shellSpeed: 80, terrain: 1.8,
    radius: 4.5, damage: 70, structureDamage: 1400, hullRadius: 4, hullDamage: 250,
  }),
  salvo: Object.freeze({
    pivot: Object.freeze([0, 12.7, 5.3]), barrel: 4.2,
    firstMs: 8000, everyMs: 13500, retryMs: 1500, windupMs: 1500, shells: 6, gapMs: 420, minRange: 30, maxRange: 230,
    flightMs: 2900, radius: 5.5, damage: 72, structureDamage: 820, terrain: 1.8, jitter: 2.2,
  }),
  gate: Object.freeze({
    firstMs: 7000, everyMs: 15000, openMs: 6600, doorMs: 1300, closeMs: 1400, slamMs: 800, capShare: 0.25, reach: 230,
    rolls: Object.freeze([2000, 3500, 5000]), maxOwn: 16, out: 12.6,
    /** What walks out, one row per roll, in turn. */
    loads: Object.freeze([
      Object.freeze(['acolyte', 'acolyte', 'acolyte']),
      Object.freeze(['hound', 'hound']),
      Object.freeze(['acolyte', 'mite', 'mite']),
      Object.freeze(['scythe', 'acolyte']),
    ]),
  }),
  /**
   * Factors on a blast or fire hit on the plating (fire arrives with the siege armour already off it), and the most
   * one shooter's weapon moves per window, as a share of its health.
   */
  splash: Object.freeze({ blast: 0.35, fire: 2, cap: 0.12, windowMs: 6000 }),
  crush: Object.freeze({ structureDps: 4500, reach: 4 }),
  runOver: Object.freeze({ everyMs: 450, halfWidth: 6.9, halfLength: 11, damage: 30, knockback: 15, vehicleDamage: 160 }),
  die: Object.freeze({ ms: 5600, boomMs: 330, gunsAt: Object.freeze([900, 2100, 3400]) }),
});

const C = BASILICA;
const GUNS = [['gunL', -1], ['gunR', 1]];
const PARTS = ['gunL', 'gunR', 'howitzer'];
const round2 = n => Math.round(n * 100) / 100;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const setState = (u, api, state, ms = 0) => { if (u.state !== state) api.setState(u, state, ms); };

/** Where a barrel of length `reach` that turns around `pivot` (world) ends when it points at (x, y, z). */
function muzzleToward(pivot, x, y, z, reach, minPitch, maxPitch) {
  const dx = x - pivot[0], dz = z - pivot[2], h = Math.hypot(dx, dz) || 1;
  const pitch = Math.max(minPitch, Math.min(maxPitch, Math.atan2(y - pivot[1], h))), out = Math.cos(pitch) * reach;
  return [pivot[0] + dx / h * out, pivot[1] + Math.sin(pitch) * reach, pivot[2] + dz / h * out];
}

// --- tower guns -----------------------------------------------------------------------------------------

function pickTarget(u, api, pivot, side) {
  const G = C.guns, fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw), rx = Math.cos(u.yaw), rz = -Math.sin(u.yaw);
  // A gun covers the front and its own flank; the other tower is in the way of the rest.
  const ox = (fx + rx * side) / Math.SQRT2, oz = (fz + rz * side) / Math.SQRT2;
  const reachable = t => {
    const dx = t.x - pivot[0], dz = t.z - pivot[2], d = Math.hypot(dx, dz);
    return flat(t, u) >= G.minRange && d <= G.range && (dx * ox + dz * oz) / (d || 1) > G.arcCos;
  };
  const eye = { x: pivot[0], y: pivot[1], z: pivot[2], def: { height: 0 } };
  const near = api.enemiesNear(u.x, u.y, u.z, G.range + 8).filter(reachable)
    .sort((a, b) => (a.kind === 'vehicle' ? 0 : 1) - (b.kind === 'vehicle' ? 0 : 1) || flat(a, u) - flat(b, u));
  for (let i = 0; i < near.length && i < 3; i++) {
    const t = near[i];
    if (api.canSee(eye, t.x, t.y + (t.kind === 'vehicle' ? 1.4 : 1.1), t.z)) return t;
  }
  let wall = null, best = G.wallRange;
  for (const s of api.structuresNear(u.x, u.z, G.wallRange)) {
    if (s.stage >= 3) continue;
    const t = { kind: 'structure', id: String(s.id), x: s.x + 0.5, y: s.y, z: s.z + 0.5, ref: s }, d = flat(t, u);
    if (d < best && reachable(t)) { best = d; wall = t; }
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
      const t = pickTarget(u, api, pivot, side);
      if (!t) { g.nextAt = now + G.retryMs; continue; }
      // The point is locked now: stepping out of the ring is the answer.
      const hull = t.kind === 'vehicle', y = t.kind === 'structure' ? t.y + 0.8 : t.y + (hull ? 0.8 : 0.3);
      const flight = Math.round(Math.hypot(t.x - pivot[0], y - pivot[1], t.z - pivot[2]) / G.shellSpeed * 1000);
      g.shot = { at: now + G.aimMs, x: t.x, y, z: t.z, hull, flight };
      api.telegraph(t.x, t.y + 0.05, t.z, hull ? G.hullRadius : G.radius, G.aimMs + flight, 'shell');
      api.custom(u, 'aim', i, round2(t.x), round2(y), round2(t.z), G.aimMs);
      continue;
    }
    if (now < g.shot.at) continue;
    const s = g.shot, m = muzzleToward(pivot, s.x, s.y, s.z, G.barrel, -0.55, 0.5);
    g.shot = null;
    g.nextAt = now + G.intervalMs - G.aimMs;
    api.fx('shot', u.n, round2(m[0]), round2(m[1]), round2(m[2]), round2(s.x), round2(s.y), round2(s.z), 'shell');
    api.custom(u, 'fire', i);
    u.body.shotSeq++;
    api.explode(s.x, s.y, s.z, { radius: s.hull ? G.hullRadius : G.radius, damage: s.hull ? G.hullDamage : G.damage,
      structureDamage: G.structureDamage, terrain: G.terrain, style: 'shell', owner: u, delayMs: s.flight });
  }
}

// --- howitzer -------------------------------------------------------------------------------------------

/** Impact points of one salvo as [x, y, z]: defenders first, then their guns and walls, then the post. */
function planSalvo(u, api) {
  const Z = C.salvo, goal = api.objective();
  const inRange = p => { const r = flat(p, u); return r >= Z.minRange && r <= Z.maxRange; };
  const marks = [];
  const add = (x, z, gap) => {
    if (marks.length < Z.shells && inRange({ x, z }) && !marks.some(m => Math.hypot(m.x - x, m.z - z) < gap)) marks.push({ x, z });
  };
  for (const t of api.enemiesNear(u.x, u.y, u.z, Z.maxRange)) if (marks.length < Z.shells - 2) add(t.x, t.z, 7);
  const works = api.structuresNear(u.x, u.z, Z.maxRange).filter(s => s.stage < 3)
    .sort((a, b) => (String(b.kind).includes('turret') ? 1 : 0) - (String(a.kind).includes('turret') ? 1 : 0) || flat(a, u) - flat(b, u));
  for (const s of works.slice(0, 12)) add(s.x + 0.5, s.z + 0.5, 6);
  if (!marks.length) {
    if (!inRange(goal)) return [];
    add(goal.x, goal.z, 0);
  }
  // What is left of the salvo lands around the first mark.
  const first = marks[0];
  while (marks.length < Z.shells) {
    const a = api.rand() * Math.PI * 2, r = 5 + api.rand() * 8;
    marks.push({ x: first.x + Math.cos(a) * r, z: first.z + Math.sin(a) * r });
  }
  return marks.map(m => {
    const x = m.x + (api.rand() * 2 - 1) * Z.jitter, z = m.z + (api.rand() * 2 - 1) * Z.jitter;
    return [x, api.groundY(x, z), z];
  });
}

function howitzer(u, api) {
  const d = u.data, now = api.now, Z = C.salvo;
  if (api.partLost(u, 'howitzer')) { d.salvo = null; return; }
  if (!d.salvo) {
    if (now < d.salvoAt) return;
    const points = planSalvo(u, api);
    if (!points.length) { d.salvoAt = now + Z.retryMs; return; }
    d.salvo = { at: now + Z.windupMs, next: 0, points };
    api.custom(u, 'salvo', ...points[0].map(round2), Z.windupMs);
    return;
  }
  const s = d.salvo;
  while (s.next < s.points.length && now >= s.at) {
    const [x, y, z] = s.points[s.next++];
    const m = muzzleToward(api.localToWorld(u, Z.pivot), x, y + flat({ x, z }, u), z, Z.barrel, 0.7, 1.2);
    api.fx('lob', u.n, round2(m[0]), round2(m[1]), round2(m[2]), round2(x), round2(y), round2(z), Z.flightMs, 'mortar');
    api.strike(u, { x, y, z, radius: Z.radius, ms: Z.flightMs, damage: Z.damage, structureDamage: Z.structureDamage, terrain: Z.terrain, style: 'mortar' });
    api.custom(u, 'lob');
    u.body.shotSeq++;
    s.at += Z.gapMs;
  }
  if (s.next < s.points.length) return;
  d.salvo = null;
  d.salvoAt = now + Z.everyMs;
}

// --- factory --------------------------------------------------------------------------------------------

const coreOpen = (u, api) => u.data.gate?.phase === 'open' && u.state === S.SPECIAL && api.now >= u.data.gate.from + C.gate.doorMs;

function rollOut(u, api, roll) {
  const d = u.data, G = C.gate;
  d.brood = d.brood.filter(child => child.alive);
  const load = G.loads[(d.windows * G.rolls.length + roll) % G.loads.length];
  let made = 0;
  for (let i = 0; i < load.length && d.brood.length < G.maxOwn; i++) {
    const [x, , z] = api.localToWorld(u, [(i - (load.length - 1) / 2) * 1.7, 0, -G.out - (i & 1) * 1.6]);
    const child = api.spawn(load[i], x, api.groundY(x, z), z, { yaw: u.yaw });
    if (!child) continue;
    d.brood.push(child);
    made++;
  }
  if (made) api.custom(u, 'roll');
}

/** The factory works where it can matter: with defenders about, or the post ahead. */
const working = (u, api) => flat(u, api.objective()) < C.gate.reach || api.enemiesNear(u.x, u.y, u.z, C.gate.reach).length > 0;

function factory(u, api) {
  const d = u.data, now = api.now, G = C.gate, g = d.gate;
  if (!g) {
    if (now < d.gateAt) return;
    if (!working(u, api)) { d.gateAt = now + 2000; return; }
    d.gate = { phase: 'open', from: now, until: now + G.openMs, next: 0, damage: 0, cap: u.maxHp * G.capShare, slam: false };
    api.setState(u, S.SPECIAL, G.openMs);
    return;
  }
  if (g.phase === 'open') {
    if (g.slam || now >= g.until) {
      const ms = g.slam ? G.slamMs : G.closeMs;
      g.phase = 'closing';
      g.until = now + ms;
      api.setState(u, S.SPECIAL2, ms);
      if (g.slam) api.custom(u, 'slam');
      return;
    }
    // Something staggered it out of the pose: the gate comes back open for the rest of the window.
    setState(u, api, S.SPECIAL, g.until - now);
    while (g.next < G.rolls.length && now >= g.from + G.rolls[g.next]) rollOut(u, api, g.next++);
    return;
  }
  if (now < g.until) { setState(u, api, S.SPECIAL2, g.until - now); return; }
  d.gateAt = g.from + G.everyMs;
  d.windows++;
  d.gate = null;
  api.setState(u, S.IDLE);
}

// --- walking --------------------------------------------------------------------------------------------

/** Buildings in the way come down as the west front reaches them. */
function smash(u, api) {
  const d = u.data, now = api.now;
  if (now < (d.smashAt ?? 0)) return;
  d.smashAt = now + 450;
  const fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw), k = 11;
  for (const off of [0, -4.5, 4.5]) {
    const x = u.x + fx * k - fz * off, z = u.z + fz * k + fx * off;
    if (![4, 7, 10, 13].some(h => api.solid(x, u.y + h, z))) continue;
    api.breakTerrain(x, u.y + 6, z, 4.5);
    if (api.solid(x, u.y + 11, z) || api.solid(x, u.y + 13, z)) api.breakTerrain(x, u.y + 12, z, 3.5);
    api.fx('boom', round2(x), round2(u.y + 5), round2(z), 4, 'stomp');
    return;
  }
}

function runOver(u, api) {
  const d = u.data, now = api.now, R = C.runOver;
  if (now < (d.runAt ?? 0) || Math.hypot(u.vx, u.vz) < 0.3) return;
  d.runAt = now + R.everyMs;
  const c = Math.cos(u.yaw), s = Math.sin(u.yaw);
  for (const t of api.enemiesNear(u.x, u.y, u.z, 16)) {
    const dx = t.x - u.x, dz = t.z - u.z, lx = dx * c - dz * s, lz = dx * s + dz * c;
    if (Math.abs(lx) > R.halfWidth || Math.abs(lz) > R.halfLength || t.y > u.y + 3.5) continue;
    if (t.kind === 'vehicle') api.damageVehicle(u, t, R.vehicleDamage, { cls: 'he' });
    else api.melee(u, t, { damage: R.damage, range: R.halfLength, knockback: R.knockback });
  }
}

// --- damage ---------------------------------------------------------------------------------------------

/** What the open core takes of `amount`: never more than the rest of this window, and the last of it slams the gate. */
function coreTake(u, amount) {
  const g = u.data.gate, dealt = Math.min(amount, Math.max(0, g.cap - g.damage));
  g.damage += dealt;
  if (dealt > 0 && g.damage >= g.cap - 1e-6) g.slam = true;
  return dealt;
}

/** A blast or fire on the plating, at its share and under the shooter's ceiling. */
function splash(u, hit, api) {
  const P = C.splash, share = hit.explosive ? P.blast : hit.cls === 'fire' ? P.fire : 0;
  if (!share || !(hit.amount > 0)) return 0;
  const d = u.data, now = api.now, key = `${hit.attacker?.id ?? ''}|${hit.weapon}`;
  const calls = d.splash ??= new Map();
  for (const [k, c] of calls) if (now - c.at > P.windowMs) calls.delete(k);
  let call = calls.get(key);
  if (!call) calls.set(key, call = { at: now, used: 0 });
  // A blast nearest to the furnace of an open gate arrives with the weak factor on.
  const raw = hit.zone === 'core' && u.state === S.SPECIAL ? hit.amount / 3 : hit.amount;
  let amount = Math.min(raw * share, u.maxHp * P.cap - call.used);
  if (!(amount > 0)) return 0;
  if (coreOpen(u, api)) amount = coreTake(u, amount);
  call.used += amount;
  return amount;
}

// --- death ----------------------------------------------------------------------------------------------

function dying(u, api, dt) {
  const d = u.data, now = api.now, D = C.die;
  api.moveToward(u, dt, u.x, u.z);
  const t = now - (d.dieAt - D.ms);
  // The guns go one after the other on the way down.
  while (d.blown < D.gunsAt.length && t >= D.gunsAt[d.blown]) api.hurtPart(u, PARTS[d.blown++], Infinity);
  if (now < d.dieAt) {
    if (now >= d.boomAt) {
      d.boomAt = now + D.boomMs;
      const [x, y, z] = api.localToWorld(u, [(api.rand() * 2 - 1) * 5.5, 3 + api.rand() * 9, (api.rand() * 2 - 1) * 9]);
      api.fx('boom', round2(x), round2(y), round2(z), 2.5 + api.rand() * 2.5, 'core');
    }
    return;
  }
  // The last blast finishes it through the damage pipeline, so the killer gets the kill.
  d.finalize = true;
  const credit = d._credit ?? null;
  api.explode(u.x, u.y + 6, u.z, { radius: 16, damage: 0, units: 220, style: 'core',
    credit: credit?.attacker ?? null, weapon: credit?.weapon ?? 'choir_core' });
  if (u.alive) api.kill(u);
}

function init(u, api) {
  const d = u.data, now = api.now;
  d.mode ??= 'roll';
  d.guns ??= GUNS.map((_, i) => ({ nextAt: now + C.guns.firstMs + i * 1600, shot: null }));
  d.salvoAt ??= now + C.salvo.firstMs;
  d.salvo ??= null;
  d.gate ??= null;
  d.gateAt ??= now + C.gate.firstMs;
  d.windows ??= 0;
  d.brood ??= [];
}

export default {
  spawn: init,

  update(u, api, dt) {
    const d = u.data;
    if (d.mode === 'dying') return dying(u, api, dt);
    if (api.staggered(u, dt)) return;
    api.pushOut(u, { radius: 5.5 });
    runOver(u, api);
    guns(u, api);
    // A shell can set off a minefield whose blast kills it right here: the collapse must not be overwritten.
    if (d.mode === 'dying') return;
    howitzer(u, api);
    factory(u, api);

    const enemy = api.findEnemy(u, { range: 120, los: false });
    u.target = enemy?.id ?? null;
    if (enemy) api.aim(u, enemy.x, enemy.y + 1.1, enemy.z);

    api.crush(u, dt, C.crush);
    smash(u, api);
    const move = api.advance(u, dt, { speed: api.pace(u, dt, C.march) });
    if (!d.gate) setState(u, api, move.status === 'arrived' ? S.IDLE : S.MOVE);
  },

  onDamage(u, hit, api) {
    const d = u.data;
    if (d.mode === 'dying') return d.finalize ? u.hp + 1 : 0;
    if (hit.zone && u.hpZones.some(zone => zone.id === hit.zone) && !api.partLost(u, hit.zone)) {
      // The guns soak the hit on their own health; the boss bar belongs to the factory.
      const amount = Math.min(hit.amount, u.partHp[hit.zone]);
      u.hp += amount;
      return amount;
    }
    if (hit.zone === 'core' && coreOpen(u, api)) return coreTake(u, hit.amount);
    return splash(u, hit, api);
  },

  onLethal(u, _hit, api) {
    const d = u.data, D = C.die;
    d.mode = 'dying';
    d.gate = d.salvo = null;
    d.dieAt = api.now + D.ms;
    d.boomAt = api.now;
    d.blown = 0;
    api.stopMotion(u);
    api.setState(u, S.DYING, D.ms);
    api.custom(u, 'collapse');
    return true;
  },

  onPartDestroyed(u, zoneId, api) {
    api.custom(u, 'part', zoneId);
    const zone = u.def.zones.find(z => z.id === zoneId);
    const [x, y, z] = api.localToWorld(u, zone.min.map((v, i) => (v + zone.max[i]) / 2));
    api.fx('boom', round2(x), round2(y), round2(z), 4, 'core');
  },

  onDeath() {},
};
