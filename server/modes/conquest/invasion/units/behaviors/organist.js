// ORGANIST. Six-legged siege artillery: it stops far out, plants, and shells the walls and the post.
//
//   MOVE     it walks to `standoff` metres from the front post (or to the first wall it can shell);
//            if it entered closer than `nearest`, it first backs out.
//   WINDUP   it plants its legs for 2.6 s. Nothing flies yet.
//   SPECIAL  it opens its pipes and charges: the pipe core is weak, and only now. Enough core damage
//            in one window makes the volley misfire (STAGGER, a cook-off, no shells).
//   ATTACK   the volley: the fan shuts, then shells leave the pipes one by one, every impact has its own ring that fills
//            for 3.6 s. Most go at walls and guns, the rest at the command post.
//            Then the pipes open again, shorter, for a second volley.
//   SPECIAL2 it packs up, sidesteps to a new spot on the same radius and starts over.
// Pipe core destroyed: no more shells, it walks in and kicks the walls down.
// Soldiers under it get a ringed leg stomp in any phase but a stagger.
// Its two cheek cannons cover the ground the pipes barely reach (around `minRange`): each lobs a shell at the
// nearest defender in front of it, in every phase but a stagger, pipes or no pipes. A cannon shot off is silent.
import DEF from '../../../../../../shared/invasion/units/organist.js';
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';

export const ORGANIST = Object.freeze({
  /** Distance to the front post at which it plants; shells reach from minRange to maxRange. */
  standoff: 135, nearest: 120, minRange: 22, maxRange: 240,
  firstMs: 1500, backMs: 30000,
  plantMs: 2600, openMs: 4200, reopenMs: 3000, packMs: 2200,
  volleys: 2,
  shells: DEF.volley.shells, postShells: 2, leadMs: DEF.volley.leadMs, shellGapMs: DEF.volley.gapMs, tailMs: 700,
  flightMs: 3600, radius: 6, damage: 80, structureDamage: 620, terrain: 2,
  spacing: 5.5, jitter: 1.2,
  /** Structures this far outside the post ring count as the line it shells. */
  wallScan: 80,
  /** Damage to the open core (after the weak multiplier) that makes one volley misfire. */
  interrupt: 850, misfireMs: 3500,
  cookoff: Object.freeze({ radius: 5, damage: 30, units: 180, delayMs: 150 }),
  shift: Object.freeze({ min: 12, max: 20, ms: 10000 }),
  stomp: Object.freeze({ range: 4.5, windupMs: 1100, radius: 6, damage: 40, knockback: 14, structureDamage: 400, cooldownMs: 6000 }),
  death: Object.freeze({ radius: 7, damage: 90, structureDamage: 500, units: 350, delayMs: 1300 }),
  core: Object.freeze([0, 4.65, 0.2]),
  turn: 1.2,
  /** Cheek cannons: `arc` is the half-angle of the cone ahead of the body they can lay on; muzzles as models/organist.js draws them. */
  cannon: Object.freeze({ range: 32, minRange: 6, arc: 0.8, flightMs: 1000, cooldownMs: 3800, firstMs: 3000, offsetMs: 1900,
    radius: 3.5, damage: 45, structureDamage: 150, scanMs: 400,
    guns: Object.freeze([{ id: 'cannonL', muzzle: Object.freeze([-1.24, 3.5, -4.95]) }, { id: 'cannonR', muzzle: Object.freeze([1.24, 3.5, -4.95]) }]) }),
});

const C = ORGANIST;
const WEIGHTS = { railgun: 3, mgturret: 3, atturret: 3, wall: 2, steelwall: 2, gate: 2, ammo: 1.5 };
const round2 = n => Math.round(n * 100) / 100;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const flat = (u, t) => Math.hypot(t.x - u.x, t.z - u.z);
const inRange = (u, t) => { const r = flat(u, t); return r >= C.minRange && r <= C.maxRange; };
const hold = (u, api, dt) => api.moveToward(u, dt, u.x, u.z);
const soldierCredit = attacker => (attacker && !attacker.unitBody ? attacker : null);

function show(u, api, state) {
  if (u.stateUntil > api.now) return;
  if (u.state !== state) api.setState(u, state);
}

function centreOf(api, s) {
  let x = 0, z = 0;
  for (const cell of s.cells) { x += cell[0] + 0.5; z += cell[2] + 0.5; }
  x /= s.cells.length; z /= s.cells.length;
  return { id: String(s.id), kind: s.kind, x, y: api.groundY(x, z), z };
}

/** The defences a volley may go at: everything standing around the front post, plus the wall in its way. */
function worksFor(u, api) {
  const goal = api.objective();
  const list = api.structuresNear(goal.x, goal.z, goal.radius + C.wallScan);
  const extra = u.data.wall ? api.structuresNear(u.x, u.z, 12).filter(s => String(s.id) === u.data.wall && !list.includes(s)) : [];
  return [...list, ...extra]
    .filter(s => s.stage < 3 && s.cells?.length && s.kind !== 'mines')
    .map(s => centreOf(api, s))
    .filter(w => inRange(u, w));
}

/** Impact points of one volley as [x, y, z]: along the defences first, then onto the post ring. */
function planVolley(u, api) {
  const goal = api.objective(), works = worksFor(u, api);
  const postOk = inRange(u, goal);
  const onPost = postOk ? (works.length ? C.postShells : C.shells) : 0;
  const onWalls = works.length ? C.shells - onPost : 0;
  const points = [];
  if (onWalls) {
    let anchor = works.find(w => w.id === u.data.wall) ?? null;
    if (!anchor) {
      let total = 0;
      for (const w of works) total += WEIGHTS[w.kind] ?? 0.5;
      let pick = api.rand() * total;
      anchor = works[works.length - 1];
      for (const w of works) { pick -= WEIGHTS[w.kind] ?? 0.5; if (pick <= 0) { anchor = w; break; } }
    }
    // The barrage walks outward from the anchor, one ring per stretch of wall.
    works.sort((a, b) => Math.hypot(a.x - anchor.x, a.z - anchor.z) - Math.hypot(b.x - anchor.x, b.z - anchor.z));
    for (const w of works) {
      if (points.length >= onWalls) break;
      if (points.some(p => Math.hypot(p[0] - w.x, p[2] - w.z) < C.spacing)) continue;
      points.push([w.x, w.y, w.z]);
    }
    // Fewer targets than shells: the rest brackets the anchor across the line of fire.
    const len = flat(u, anchor) || 1, px = -(anchor.z - u.z) / len, pz = (anchor.x - u.x) / len;
    for (let k = 1; points.length < onWalls; k++) {
      const side = (k & 1 ? 1 : -1) * C.spacing * Math.ceil(k / 2) * 0.6;
      const x = anchor.x + px * side + (api.rand() * 2 - 1) * C.jitter, z = anchor.z + pz * side + (api.rand() * 2 - 1) * C.jitter;
      points.push([x, api.groundY(x, z), z]);
    }
  }
  const turn = api.rand() * Math.PI * 2;
  for (let i = 0; i < onPost; i++) {
    const a = turn + i / onPost * Math.PI * 2, r = onPost > 2 ? goal.radius * (i % 2 ? 0.45 : 0.8) : goal.radius * 0.5;
    const x = goal.x + Math.cos(a) * r, z = goal.z + Math.sin(a) * r;
    points.push([x, api.groundY(x, z), z]);
  }
  return points;
}

function canShell(u, api) {
  return inRange(u, api.objective()) || worksFor(u, api).length > 0;
}

function launch(u, api, [x, y, z], i) {
  const [fx, fy, fz] = api.localToWorld(u, DEF.volley.muzzles[i % DEF.volley.muzzles.length]);
  api.fx('lob', u.n, round2(fx), round2(fy), round2(fz), round2(x), round2(y), round2(z), C.flightMs, 'mortar');
  api.strike(u, { x, y, z, radius: C.radius, ms: C.flightMs, damage: C.damage,
    structureDamage: C.structureDamage, terrain: C.terrain, style: 'mortar' });
  u.body.shotSeq++;
}

function enter(u, api, phase) {
  const d = u.data, now = api.now;
  d.phase = phase;
  if (phase === 'plant') {
    d.volleys = 0;
    api.setState(u, S.WINDUP, C.plantMs);
    api.custom(u, 'plant', C.plantMs);
  } else if (phase === 'open') {
    const ms = d.volleys ? C.reopenMs : C.openMs;
    d.coreDamage = 0;
    api.setState(u, S.SPECIAL, ms);
    api.custom(u, 'open', ms);
  } else if (phase === 'fire') {
    d.points = planVolley(u, api);
    if (!d.points.length) { enter(u, api, 'pack'); return; }
    d.fired = 0;
    d.shellAt = now + C.leadMs;
    api.setState(u, S.ATTACK, C.leadMs + d.points.length * C.shellGapMs + C.tailMs);
  } else if (phase === 'pack') {
    api.setState(u, S.SPECIAL2, C.packMs);
    api.custom(u, 'pack', C.packMs);
  } else if (phase === 'shift') {
    const goal = api.objective(), r = Math.max(flat(u, goal), 1);
    d.dir = -(d.dir || 1);
    const step = C.shift.min + api.rand() * (C.shift.max - C.shift.min);
    const a = Math.atan2(u.z - goal.z, u.x - goal.x) + d.dir * step / r;
    d.spot = { x: goal.x + Math.cos(a) * r, z: goal.z + Math.sin(a) * r };
    d.shiftUntil = now + C.shift.ms;
    d.wall = null;
    api.setState(u, S.MOVE);
  }
}

function march(u, api, dt) {
  const d = u.data, now = api.now, goal = api.objective(), dist = flat(u, goal);
  if (now < d.backUntil) {
    if (dist < C.nearest && dist > 0.5) {
      const moved = api.moveToward(u, dt, u.x + (u.x - goal.x) / dist * 6, u.z + (u.z - goal.z) / dist * 6);
      api.face(u, goal.x, goal.z, 20, dt);
      d.backStuck = moved ? 0 : (d.backStuck ?? 0) + dt;
      if (d.backStuck > 1.5) d.backUntil = 0;
      show(u, api, S.MOVE);
      return;
    }
    d.backUntil = 0;
  }
  if (dist <= C.standoff) {
    if (now >= d.readyAt) {
      if (canShell(u, api)) { enter(u, api, 'plant'); return; }
      // Nothing in range (it is inside minRange of the post): it walks in until the next look.
      d.readyAt = d.walkUntil = now + 800;
    } else if (now >= (d.walkUntil ?? 0)) { hold(u, api, dt); api.face(u, goal.x, goal.z, C.turn, dt); show(u, api, S.IDLE); return; }
  }
  const move = api.advance(u, dt);
  if (move.status === 'blocked' && move.structure) {
    d.wall = String(move.structure.id);
    if (now >= d.readyAt && canShell(u, api)) { enter(u, api, 'plant'); return; }
    api.crush(u, dt);
    show(u, api, S.MOVE);
    return;
  }
  show(u, api, move.status === 'arrived' ? S.IDLE : S.MOVE);
}

function shift(u, api, dt) {
  const d = u.data;
  if (api.now >= d.shiftUntil || Math.hypot(d.spot.x - u.x, d.spot.z - u.z) < 1.5 || api.structureAhead(u, 1.5)) {
    d.phase = 'march';
    d.readyAt = api.now;
    return;
  }
  api.moveToward(u, dt, d.spot.x, d.spot.z);
  show(u, api, S.MOVE);
}

function faceTargets(u, api, dt) {
  const d = u.data, p = d.points?.[0], at = d.phase === 'fire' && p ? { x: p[0], y: p[1], z: p[2] } : api.objective();
  api.face(u, at.x, at.z, C.turn, dt);
  api.aim(u, at.x, at.y + flat(u, at) * 0.6, at.z);
}

/** Silenced: the pipe core is gone, it is a slow ram on six legs. */
function walk(u, api, dt) {
  const move = api.advance(u, dt);
  api.crush(u, dt);
  if (move.status === 'blocked' && move.structure) { show(u, api, S.ATTACK); return; }
  show(u, api, move.status === 'arrived' ? S.IDLE : S.MOVE);
}

/** The nearest defender in the cannons' cone ahead of the body and in sight, or null. Rescanned a few times a second. */
function cannonTarget(u, api) {
  const d = u.data, now = api.now, K = C.cannon;
  if (now >= d.cannonScan) {
    d.cannonScan = now + K.scanMs;
    d.cannonTarget = null;
    let best = Infinity;
    for (const t of api.enemiesNear(u.x, u.y, u.z, K.range)) {
      const r = flat(u, t);
      if (r < K.minRange || r >= best || Math.abs(wrap(Math.atan2(u.x - t.x, u.z - t.z) - u.yaw)) > K.arc) continue;
      if (!api.canSee(u, t.x, t.y + 1.1, t.z)) continue;
      best = r;
      d.cannonTarget = t;
    }
  }
  const t = d.cannonTarget;
  if (!t) return null;
  if (t.kind === 'soldier' ? t.ref.state !== 'alive' : !(t.ref.hp > 0)) return (d.cannonTarget = null);
  t.x = t.ref.x; t.y = t.ref.y; t.z = t.ref.z;
  return t;
}

/** One cannon at a time fires: the first that is intact and reloaded lobs a shell onto where the target stands. */
function cannons(u, api) {
  const d = u.data, now = api.now, K = C.cannon;
  const i = K.guns.findIndex((gun, n) => now >= d.cannonAt[n] && !api.partLost(u, gun.id));
  if (i < 0) return;
  const t = cannonTarget(u, api);
  if (!t) return;
  d.cannonAt[i] = now + K.cooldownMs;
  const [fx, fy, fz] = api.localToWorld(u, K.guns[i].muzzle);
  api.lob(u, { from: [fx, fy, fz], to: [t.x, api.groundY(t.x, t.z), t.z], flightMs: K.flightMs, damage: K.damage, radius: K.radius,
    structureDamage: K.structureDamage, style: 'mortar' });
  api.custom(u, 'cannon', i);
}

/** Ringed leg stomp against whoever walks under it. Runs beside the phases and owns no state. */
function stomp(u, api) {
  const d = u.data, now = api.now, T = C.stomp;
  if (d.stompAt) {
    if (now < d.stompAt) return;
    d.stompAt = 0;
    d.stompReady = now + T.cooldownMs;
    api.stomp(u, { radius: T.radius, damage: T.damage, knockback: T.knockback, structureDamage: T.structureDamage });
    return;
  }
  if (now < (d.stompReady ?? 0) || now < (d.stompScan ?? 0)) return;
  d.stompScan = now + 300;
  const close = api.enemiesNear(u.x, u.y, u.z, u.def.radius + T.range).some(t => Math.abs(t.y - u.y) < 5);
  if (!close) return;
  d.stompAt = now + T.windupMs;
  api.telegraph(u.x, u.y, u.z, T.radius, T.windupMs, 'stomp');
  api.custom(u, 'stomp', T.windupMs);
}

export default {
  spawn(u, api) {
    Object.assign(u.data, { phase: 'march', readyAt: api.now + C.firstMs, backUntil: api.now + C.backMs, volleys: 0, wall: null,
      dir: api.rand() < 0.5 ? -1 : 1, coreDamage: 0, points: null,
      cannonAt: C.cannon.guns.map((gun, i) => api.now + C.cannon.firstMs + i * C.cannon.offsetMs), cannonScan: 0, cannonTarget: null });
  },

  update(u, api, dt) {
    const d = u.data;
    if (api.staggered(u, dt)) {
      // A stagger breaks the volley (even one half fired) and the stomp; afterwards it packs up.
      if (d.phase === 'plant' || d.phase === 'open' || d.phase === 'fire') d.phase = 'recover';
      d.stompAt = 0;
      return;
    }
    api.pushOut(u);
    stomp(u, api);
    cannons(u, api);
    if (api.partLost(u, 'pipes')) { walk(u, api, dt); return; }
    if (d.phase === 'recover') enter(u, api, 'pack');
    u.target = null;
    switch (d.phase) {
      case 'march': march(u, api, dt); return;
      case 'shift': shift(u, api, dt); return;
      case 'plant':
        hold(u, api, dt);
        faceTargets(u, api, dt);
        if (api.now >= u.stateUntil) enter(u, api, 'open');
        return;
      case 'open':
        hold(u, api, dt);
        faceTargets(u, api, dt);
        if (api.now >= u.stateUntil) enter(u, api, 'fire');
        return;
      case 'fire':
        hold(u, api, dt);
        faceTargets(u, api, dt);
        while (d.fired < d.points.length && api.now >= d.shellAt) {
          launch(u, api, d.points[d.fired], d.fired);
          d.fired++;
          d.shellAt += C.shellGapMs;
        }
        if (d.fired < d.points.length || api.now < u.stateUntil) return;
        d.volleys++;
        enter(u, api, d.volleys < C.volleys && canShell(u, api) ? 'open' : 'pack');
        return;
      case 'pack':
        hold(u, api, dt);
        if (api.now >= u.stateUntil) enter(u, api, 'shift');
        return;
    }
  },

  onDamage(u, hit, api) {
    const d = u.data;
    if (d.phase === 'open' && u.state === S.SPECIAL && hit.zone === 'pipes' && hit.amount > 0 && !api.partLost(u, 'pipes')) {
      d.coreDamage += hit.amount;
      if (d.coreDamage >= C.interrupt && hit.amount < u.hp) {
        d.phase = 'recover';
        api.custom(u, 'misfire');
        const [x, y, z] = api.localToWorld(u, C.core), k = C.cookoff;
        api.explode(x, y, z, { radius: k.radius, damage: k.damage, units: k.units, delayMs: k.delayMs,
          credit: soldierCredit(hit.attacker), style: 'shell', owner: u });
        api.stagger(u, C.misfireMs);
      }
    }
    return hit.amount;
  },

  onPartDestroyed(u, zoneId, api) {
    api.custom(u, 'part', zoneId);
    if (zoneId !== 'pipes') return;
    u.data.phase = 'walk';
    api.custom(u, 'silenced');
  },

  onDeath(u, api, hit) {
    const k = C.death;
    // The pipes cook off a moment after it falls: the ring says how far to step back.
    api.telegraph(u.x, u.y, u.z, k.radius, k.delayMs, 'stomp');
    api.explode(u.x, u.y + 3, u.z, { radius: k.radius, damage: k.damage, structureDamage: k.structureDamage, units: k.units,
      credit: soldierCredit(hit?.attacker), delayMs: k.delayMs, style: 'shell', owner: u });
  },
};
