// CENSER. Mortar carrier: keeps its distance from the front post and lobs shells over the walls.
//
//   WINDUP   it hauls the censer back for 1.9 s. Enough damage now cancels the salvo (core hits count double).
//   ATTACK   three shells in a row across the line of fire. Each has its own ring that fills for 2.5 s:
//            step out and it only costs you the cover. Shells leave small craters.
//   SPECIAL  it turns its back on the target to stoke the coal for 3.2 s: the core is open to fire.
// Barrel shot off: no more shells, it marches on the post and goes for soldiers it can see to stamp them.
// Core shot out: one shell per salvo, no stoking.
// Legs shot off: one slows it; two on a side or three in all and it stands where it is, still shelling and stamping.
// Inside 30 m it gives ground for a while; inside stomp range it rears up (SPECIAL2) and stamps (ringed).
// A wall in its way gets the same stamp.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';

export const CENSER = Object.freeze({
  minRange: 18, maxRange: 115,
  /** Distance to the front post: it walks in to `standoff` and backs out below `nearest`. */
  standoff: 88, nearest: 60,
  flee: 30, fleeMs: 5000, fleeRestMs: 9000,
  /** Disarmed, it walks at a soldier it sees this close. */
  hunt: 24,
  firstMs: 2500, firstJitterMs: 2000,
  windupMs: 1900, interrupt: 220, interruptMs: 2600,
  shells: 3, shellGapMs: 550, attackMs: 1700, spacing: 6, jitter: 1.2,
  flightMs: 2500, radius: 4.5, damage: 72, structureDamage: 520, terrain: 1.6,
  stokeMs: 3200, stokeTurn: 2.6,
  cooldownMs: 2600, cooldownJitterMs: 1400,
  /** Every n-th salvo goes at the defences even while soldiers are in range. */
  wallEvery: 3,
  /** windupMs is also the moment the model's hooves hit the ground (SLAM in the model file). */
  stomp: Object.freeze({ range: 4.6, windupMs: 1100, radius: 4.8, damage: 38, knockback: 10, structureDamage: 250, cooldownMs: 4000, recoverMs: 700 }),
  /** One stamp at a wall per this interval, worth wallDps for all of it. */
  bashMs: 2000,
  /** Mouth of the braced mortar, where the model draws it when a shell leaves. */
  muzzle: Object.freeze([0, 2.73, -0.32]),
  coal: Object.freeze([0, 1.4, 1.38]),
});

const C = CENSER;
const LEGS = ['legFL', 'legFR', 'legRL', 'legRR'];
const SIDES = [['legFL', 'legRL'], ['legFR', 'legRR']];
/** Two legs gone on one side, or three in all: it cannot walk any more. */
const grounded = (u, api) => api.partsLost(u, LEGS) >= 3 || SIDES.some(side => api.partsLost(u, side) === 2);
const round2 = n => Math.round(n * 100) / 100;
const flat = (u, t) => Math.hypot(t.x - u.x, t.z - u.z);
const inRange = (u, t) => { const r = flat(u, t); return r >= C.minRange && r <= C.maxRange; };
const standing = t => (t.kind === 'vehicle' ? t.ref.hp > 0 : t.ref.state === 'alive');

function show(u, api, state) {
  if (u.stateUntil > api.now) return;
  if (u.state !== state) api.setState(u, state);
}
const hold = (u, api, dt) => api.moveToward(u, dt, u.x, u.z);

function structureAim(api, s) {
  let x = 0, z = 0;
  for (const cell of s.cells) { x += cell[0] + 0.5; z += cell[2] + 0.5; }
  x /= s.cells.length; z /= s.cells.length;
  return { id: String(s.id), x, y: api.groundY(x, z), z };
}

/** What the next salvo goes at: the thickest knot of defenders, a defence, or the post. */
function pickAim(u, api) {
  const d = u.data;
  const enemies = api.enemiesNear(u.x, u.y, u.z, C.maxRange + 15);
  const targets = enemies.filter(t => inRange(u, t));
  const works = api.structuresNear(u.x, u.z, C.maxRange)
    .filter(s => s.stage < 3 && s.cells?.length)
    .map(s => ({ s, at: structureAim(api, s) }))
    .filter(w => inRange(u, w.at));
  if (works.length && (!targets.length || (d.salvos ?? 0) % C.wallEvery === C.wallEvery - 1)) {
    const guns = works.filter(w => String(w.s.kind).includes('turret'));
    const pool = guns.length ? guns : works.sort((a, b) => flat(u, a.at) - flat(u, b.at)).slice(0, 6);
    return pool[Math.floor(api.rand() * pool.length)].at;
  }
  let best = null, bestScore = -Infinity;
  for (const t of targets) {
    let score = api.rand() * 0.9;
    for (const o of targets) if (Math.hypot(o.x - t.x, o.z - t.z) < 6) score++;
    if (score > bestScore) { bestScore = score; best = t; }
  }
  if (best) return { id: best.id, x: best.x, y: best.y, z: best.z };
  const goal = api.objective();
  // With nobody and nothing to shell on the way, it walks up to its standoff before it opens on the post.
  return inRange(u, goal) && flat(u, goal) <= C.standoff + 6 ? { id: null, x: goal.x, y: goal.y, z: goal.z } : null;
}

/** Impact points: the aim point first, then one to each side of it, across the line of fire. */
function impactPoints(u, api, aim, count) {
  const len = flat(u, aim) || 1, px = -(aim.z - u.z) / len, pz = (aim.x - u.x) / len;
  const out = [[aim.x, aim.y, aim.z]];
  let side = api.rand() < 0.5 ? -1 : 1;
  for (let i = 1; i < count; i++) {
    const k = C.spacing * Math.ceil(i / 2) * side;
    const x = aim.x + px * k + (api.rand() * 2 - 1) * C.jitter, z = aim.z + pz * k + (api.rand() * 2 - 1) * C.jitter;
    out.push([x, api.groundY(x, z), z]);
    side = -side;
  }
  return out;
}

function launch(u, api, [x, y, z]) {
  const [fx, fy, fz] = api.localToWorld(u, C.muzzle);
  api.fx('lob', u.n, round2(fx), round2(fy), round2(fz), round2(x), round2(y), round2(z), C.flightMs, 'mortar');
  api.strike(u, { x, y, z, radius: C.radius, ms: C.flightMs, damage: C.damage,
    structureDamage: C.structureDamage, terrain: C.terrain, style: 'mortar' });
  u.body.shotSeq++;
}

function rest(u, api) {
  const d = u.data;
  d.salvo = null;
  d.salvos = (d.salvos ?? 0) + 1;
  d.nextAt = api.now + C.cooldownMs + api.rand() * C.cooldownJitterMs;
  api.setState(u, UNIT_STATE.IDLE);
}

function runSalvo(u, api, dt, s) {
  const now = api.now, aim = s.aim;
  hold(u, api, dt);
  if (s.phase === 'windup') {
    api.face(u, aim.x, aim.z, 3, dt);
    api.aim(u, aim.x, aim.y + 14, aim.z);
    if (now < u.stateUntil) return;
    s.phase = 'attack';
    s.points = impactPoints(u, api, aim, api.partLost(u, 'core') ? 1 : C.shells);
    s.fired = 0;
    s.shellAt = now;
    api.setState(u, UNIT_STATE.ATTACK, C.attackMs);
  }
  if (s.phase === 'attack') {
    api.face(u, aim.x, aim.z, 3, dt);
    while (s.fired < s.points.length && now >= s.shellAt) {
      launch(u, api, s.points[s.fired++]);
      s.shellAt += C.shellGapMs;
    }
    if (s.fired < s.points.length || now < u.stateUntil) return;
    if (api.partLost(u, 'core')) { rest(u, api); return; }
    s.phase = 'stoke';
    api.setState(u, UNIT_STATE.SPECIAL, C.stokeMs);
  }
  api.face(u, u.x * 2 - aim.x, u.z * 2 - aim.z, C.stokeTurn, dt);
  u.aimYaw = u.yaw;
  u.aimPitch = 0;
  if (now >= u.stateUntil) rest(u, api);
}

/** The nearest defender close enough to matter for stomping or giving ground; rescanned a few times a second. */
function nearest(u, api) {
  const d = u.data, now = api.now;
  if (now >= (d.scanAt ?? 0)) {
    d.scanAt = now + 300 + (u.n % 5) * 40;
    d.close = null;
    let best = Infinity;
    for (const t of api.enemiesNear(u.x, u.y, u.z, C.flee + 15)) {
      const r = flat(u, t);
      if (r < best) { best = r; d.close = t; }
    }
  }
  const t = d.close;
  if (!t) return null;
  if (!standing(t)) { d.close = null; return null; }
  t.x = t.ref.x; t.y = t.ref.y; t.z = t.ref.z;
  return t;
}

/** Rear up, then both hooves come down: on the soldiers around it, or on `structure`. */
function startSlam(u, api, structure = null) {
  u.data.slam = { at: api.now + C.stomp.windupMs, done: false, structure };
  api.setState(u, UNIT_STATE.SPECIAL2, C.stomp.windupMs + C.stomp.recoverMs);
  if (!structure) api.telegraph(u.x, u.y, u.z, C.stomp.radius, C.stomp.windupMs, 'stomp');
}

function runSlam(u, api, dt, s) {
  hold(u, api, dt);
  if (!s.done && api.now >= s.at) {
    s.done = true;
    if (s.structure) api.damageStructure(s.structure, u.def.wallDps * C.bashMs / 1000, u);
    else api.stomp(u, { radius: C.stomp.radius, damage: C.stomp.damage, knockback: C.stomp.knockback, structureDamage: C.stomp.structureDamage });
  }
  if (api.now < u.stateUntil) return;
  u.data.slam = null;
  api.setState(u, UNIT_STATE.IDLE);
}

function march(u, api, dt, opts) {
  const d = u.data, now = api.now;
  const move = api.advance(u, dt, opts);
  if (move.status === 'blocked' && move.structure) {
    if (now >= (d.bashAt ?? 0)) {
      d.bashAt = now + C.bashMs;
      startSlam(u, api, move.structure);
    } else show(u, api, UNIT_STATE.IDLE);
    return;
  }
  show(u, api, move.status === 'arrived' ? UNIT_STATE.IDLE : UNIT_STATE.MOVE);
}

/** Disarmed: close in on a soldier in sight until the stamp reaches. False when there is nobody to go for. */
function hunt(u, api, dt, close) {
  if (close?.kind !== 'soldier' || flat(u, close) > C.hunt || Math.abs(close.y - u.y) > 4) return false;
  if (api.structureAhead(u, 1.2) || !api.canSee(u, close.x, close.y + 1, close.z)) return false;
  if (flat(u, close) < C.stomp.range - 0.6) {
    hold(u, api, dt);
    api.face(u, close.x, close.z, 2, dt);
    show(u, api, UNIT_STATE.IDLE);
    return true;
  }
  if (!api.moveToward(u, dt, close.x, close.z)) return false;
  show(u, api, UNIT_STATE.MOVE);
  return true;
}

/** Grounded: it turns toward whoever is at its feet, else the post. */
function plant(u, api, dt, close) {
  const at = close ?? api.objective();
  hold(u, api, dt);
  api.face(u, at.x, at.z, 2, dt);
  show(u, api, UNIT_STATE.IDLE);
}

/** Between salvos: give ground to anyone close, otherwise keep the standoff to the post. */
function position(u, api, dt, close) {
  const d = u.data, now = api.now;
  if (close && !d.fleeUntil && now >= (d.fleeRest ?? 0) && flat(u, close) < C.flee) d.fleeUntil = now + C.fleeMs;
  if (d.fleeUntil) {
    if (now < d.fleeUntil && close) {
      const r = flat(u, close) || 1;
      api.moveToward(u, dt, u.x + (u.x - close.x) / r * 6, u.z + (u.z - close.z) / r * 6);
      api.face(u, close.x, close.z, 20, dt);
      show(u, api, UNIT_STATE.MOVE);
      return;
    }
    d.fleeUntil = 0;
    d.fleeRest = now + C.fleeRestMs;
  }
  const goal = api.objective(), dist = flat(u, goal);
  if (dist > C.standoff) { march(u, api, dt, { stopRange: C.standoff }); return; }
  if (dist < C.nearest && dist > 0.5) {
    api.moveToward(u, dt, u.x + (u.x - goal.x) / dist * 6, u.z + (u.z - goal.z) / dist * 6);
    api.face(u, goal.x, goal.z, 20, dt);
    show(u, api, UNIT_STATE.MOVE);
    return;
  }
  hold(u, api, dt);
  api.face(u, goal.x, goal.z, 2, dt);
  show(u, api, UNIT_STATE.IDLE);
}

export default {
  spawn(u, api) {
    u.data.nextAt = api.now + C.firstMs + api.rand() * C.firstJitterMs;
  },

  update(u, api, dt) {
    const d = u.data, now = api.now;
    if (api.staggered(u, dt)) {
      // A stagger breaks whatever it was doing, including a salvo half fired.
      if (d.salvo || d.slam) { d.salvo = null; d.slam = null; d.nextAt = Math.max(d.nextAt ?? 0, u.stateUntil + 1500); }
      return;
    }
    if (d.salvo) { u.target = d.salvo.aim.id; runSalvo(u, api, dt, d.salvo); return; }

    if (d.slam) { runSlam(u, api, dt, d.slam); return; }
    u.aimYaw = u.yaw;
    u.aimPitch = 0;

    const close = nearest(u, api);
    u.target = close?.id ?? null;
    if (close && flat(u, close) <= C.stomp.range && Math.abs(close.y - u.y) < 4 && now >= (d.stompAt ?? 0)) {
      d.stompAt = now + C.stomp.windupMs + C.stomp.cooldownMs;
      startSlam(u, api);
      return;
    }
    const stuck = grounded(u, api);
    if (api.partLost(u, 'barrel')) {
      if (stuck) plant(u, api, dt, close);
      else if (!hunt(u, api, dt, close)) march(u, api, dt);
      return;
    }
    if (now >= (d.nextAt ?? 0)) {
      const aim = pickAim(u, api);
      if (aim) {
        d.salvo = { phase: 'windup', aim, hurt: 0 };
        d.fleeUntil = 0;
        api.setState(u, UNIT_STATE.WINDUP, C.windupMs);
        return;
      }
      d.nextAt = now + 700;
    }
    if (stuck) plant(u, api, dt, close);
    else position(u, api, dt, close);
  },

  onDamage(u, hit, api) {
    const d = u.data, s = d.salvo;
    if (s?.phase === 'windup' && hit.amount > 0 && hit.amount < u.hp) {
      s.hurt += hit.amount * (hit.zone === 'core' && !api.partLost(u, 'core') ? 2 : 1);
      if (s.hurt >= C.interrupt) {
        d.salvo = null;
        d.nextAt = api.now + C.interruptMs + 2500;
        api.custom(u, 'interrupt');
        api.stagger(u, C.interruptMs);
      }
    }
    return hit.amount;
  },

  onPartDestroyed(u, zoneId, api) {
    api.custom(u, 'part', zoneId);
    if (zoneId !== 'core') return;
    // The burning coal spills: it hurts whoever stands at its back, friend of the machine or not.
    const [x, y, z] = api.localToWorld(u, C.coal);
    api.explode(x, y, z, { radius: 4, damage: 25, units: 150, credit: u.data._credit?.attacker ?? null, style: 'shell', owner: u, delayMs: 180 });
  },

  onDeath() {},
};
