// TITHE, the Choir's collection box. It keeps to the edge of a push, waddles up to something that holds your supply
// (a lying core, an ammo crate, else the command post), scoops it into its belly and runs home with it.
//
//   MOVE      on its way, there or back
//   SPECIAL   scooping: it stands still for `rob.ms`
//   JUMP      a hop aside when it is hit, as long as it has its whistle (part `pipe`)
//   STAGGER   the lid or the legs are gone
// Every hit knocks coins out of it, a missing lid lets them out by itself, and killed it gives everything back with
// interest (extras/bestiary/coins.js). At home it is gone, and the loot with it.
import { MARK_A } from '../../../../../../shared/invasion/extras/bestiary.js';
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { hold, show } from './_common.js';
import { clamp, flat, round2 } from '../util.js';

export const TITHE = Object.freeze({
  /** m/s on the way in, and on the way out with an empty and with a full belly (a soldier sprints 6.2). */
  speed: Object.freeze({ in: 5.4, empty: 6.3, full: 5.3 }),
  /** Supply out of the team's purse per grab: base + perWave, times 1 + perHuman for each further player. */
  rob: Object.freeze({ ms: 1700, reach: 1.5, base: 60, perWave: 10, perHuman: 0.3, max: 220, crateEmptyMs: 20000 }),
  /** What a lying core of each tier is worth to it. */
  cores: Object.freeze([0, 75, 200, 320]),
  grabs: 2, lookMs: 700, sight: 75,
  /** It gives up on loot it cannot get at, and goes home with what it has. */
  patienceMs: 80000,
  /** It stays this far from the middle of the push on its way in. */
  shy: 24,
  dodge: Object.freeze({ everyMs: 1500, metres: 3.4, ms: 560 }),
  weave: Object.freeze({ metres: 1.2, hz: 0.45 }),
  leakMs: 900, leak: 0.05,
  crumb: 1.6, home: 3,
  stuckMs: 1100,
});

const T = TITHE;
const purse = api => api.policy.extras?.get('bestiary') ?? null;
const dist2 = (u, p) => Math.hypot(p.x - u.x, p.z - u.z);

function edge(s, u) {
  const b = s.bounds;
  return { x: clamp(u.x, b.x0, b.x1), z: clamp(u.z, b.z0, b.z1) };
}

/** The best thing to steal from here: a core, a filled ammo crate, else the front post. */
function lookForLoot(u, api) {
  const { policy, now } = api, tried = u.data.tried;
  let best = null, least = Infinity;
  const offer = (loot, d) => { if (d < least) { least = d; best = loot; } };
  for (const core of policy.pickups?.near(u, T.sight) ?? []) {
    if (now >= core.armedAt && core.expiresAt - now > 4000) offer({ kind: 'core', id: core.id, x: core.x, z: core.z }, dist2(u, core) * 0.6);
  }
  if (policy.economy.supply >= 10) {
    for (const s of api.structuresNear(u.x, u.z, T.sight)) {
      if (s.kind !== 'ammo' || s.stage >= 3 || s.building || now < (s.data.robbedUntil ?? 0) || tried.has(s.id)) continue;
      offer({ kind: 'crate', id: s.id, ...edge(s, u) }, dist2(u, s));
    }
  }
  if (best) return best;
  const post = api.objective();
  if (u.data.grabs > 0 || policy.economy.supply < 10) return null;
  const a = (u.n * 2.399) % (Math.PI * 2);
  return { kind: 'post', id: `post:${Math.round(post.x)}`, x: post.x + Math.cos(a) * 3, z: post.z + Math.sin(a) * 3 };
}

const stillThere = (loot, api) => (loot.kind === 'core' ? api.policy.pickups.list().some(c => c.id === loot.id)
  : loot.kind === 'crate' ? (api.policy.structures.get(loot.id)?.stage ?? 3) < 3 : true);

/** Fill the belly. Returns what it got. */
function take(u, api, loot) {
  const { policy, now } = api, R = T.rob;
  let got = 0;
  if (loot.kind === 'core') {
    const core = policy.pickups.steal(loot.id);
    got = core ? T.cores[core.tier] ?? 75 : 0;
  } else {
    const crate = loot.kind === 'crate' ? policy.structures.get(loot.id) : null;
    if (crate) crate.data.robbedUntil = now + R.crateEmptyMs;
    const team = 1 + R.perHuman * Math.max(0, (policy.humanCount?.() ?? 1) - 1);
    const want = Math.min(R.max * team, (R.base + R.perWave * (policy.waves?.wave ?? 1)) * team);
    got = Math.min(policy.economy.supply, Math.round(want));
    // Moved, not spent: what comes back is no income either.
    policy.economy.set(policy.economy.supply - got);
  }
  u.data.loot += got;
  if (got > 0) api.fx('x_bestiary_rob', u.n, got, round2(loot.x), round2(u.y), round2(loot.z), loot.kind === 'post' ? 1 : 0);
  return got;
}

/** Follow `path` ([[x, z], ...]) of a finished search; false once it is walked. */
function followPath(u, api, dt, speed) {
  const d = u.data;
  while (d.path.length > 1 && Math.hypot(d.path[0][0] - u.x, d.path[0][1] - u.z) < 1.5) d.path.shift();
  const [x, z] = d.path[0];
  if (d.path.length === 1 && Math.hypot(x - u.x, z - u.z) < 1.5) return false;
  api.moveToward(u, dt, x, z, { speed });
  return true;
}

/** No headway for a while: over whatever it is, toward `to`. */
function unwedge(u, api, to) {
  const d = u.data, now = api.now;
  if (!d.at || flat(d.at, u) > 0.9) { d.at = { x: u.x, z: u.z, t: now }; d.wedged = 0; return false; }
  if (now - d.at.t < T.stuckMs) return false;
  d.at.t = now;
  d.wedged = (d.wedged ?? 0) + 1;
  if (api.tryClimb(u, { maxHeight: 4.2, speed: 3.4, toward: to })) return true;
  const far = Math.hypot(to.x - u.x, to.z - u.z) || 1, reach = Math.min(far, 5 + d.wedged * 2);
  return api.leap(u, [u.x + (to.x - u.x) / far * reach, u.y, u.z + (to.z - u.z) / far * reach], { maxHeight: 4 + d.wedged * 3, speed: 9 });
}

function goIn(u, api, dt) {
  const d = u.data, now = api.now, loot = d.target;
  // Its own way round the middle of the push; the field of the wave until that is found.
  if (d.job?.done) { d.path = d.job.path; d.job = null; }
  if (!d.path && !d.job && now >= d.routeAt) {
    d.routeAt = now + 4000;
    const field = api.policy.units.nav.field(u.def.nav);
    const mid = { x: (d.home.x + loot.x) / 2, z: (d.home.z + loot.z) / 2, r: T.shy };
    if (field) d.job = api.policy.units.squads.paths.request(field, u, loot, mid);
  }
  const speed = T.speed.in;
  if (d.path?.length && followPath(u, api, dt, speed)) { show(u, api, S.MOVE); return unwedge(u, api, loot); }
  if (dist2(u, loot) < 14 || d.path) api.moveToward(u, dt, loot.x, loot.z, { speed });
  else {
    const m = api.advance(u, dt, { speed, stopRange: 2 });
    if (m.status === 'blocked' && m.structure && api.tryClimb(u, { maxHeight: 4.2, speed: 3 })) return undefined;
  }
  show(u, api, S.MOVE);
  return unwedge(u, api, loot);
}

function goHome(u, api, dt) {
  const d = u.data, trail = d.trail;
  if (dist2(u, d.home) < T.home) { escape(u, api); return; }
  // The next crumb of its way in; hops and falls may have carried it past some.
  while (d.crumb > 0 && (dist2(u, trail[d.crumb]) < T.crumb || dist2(u, trail[d.crumb - 1]) < dist2(u, trail[d.crumb]))) d.crumb--;
  const to = trail[d.crumb], far = dist2(u, to) || 1;
  const full = clamp(d.loot / 260, 0, 1), speed = T.speed.empty + (T.speed.full - T.speed.empty) * full;
  const side = far > 2 || d.crumb > 0 ? Math.sin(api.now / 1000 * T.weave.hz * Math.PI * 2 + u.n) * T.weave.metres : 0;
  api.moveToward(u, dt, to.x - (to.z - u.z) / far * side, to.z + (to.x - u.x) / far * side, { speed });
  api.pushOut(u, { strength: 7 });
  show(u, api, S.MOVE);
  if (unwedge(u, api, to)) return;
  if ((d.wedged ?? 0) > 3 && d.crumb > 0) { d.crumb--; d.wedged = 1; }
  if (d.loot > 0 && api.partLost(u, 'lid') && api.now >= (d.leakAt ?? 0)) {
    d.leakAt = api.now + T.leakMs;
    purse(api)?.spill(u, Math.max(4, d.loot * T.leak));
  }
}

function escape(u, api) {
  const loot = Math.round(u.data.loot);
  api.fx('x_bestiary_away', u.n, loot, round2(u.x), round2(u.y), round2(u.z));
  u.data.loot = 0;
  api.kill(u, { silent: true });
}

function turnBack(u) {
  const d = u.data;
  d.phase = 'out';
  d.target = d.job = d.path = d.at = null;
  d.crumb = d.trail.length - 1;
}

export default {
  spawn(u, api) {
    const d = u.data;
    d.home ??= { x: u.x, z: u.z };
    d.trail = [{ ...d.home }];
    if (dist2(u, d.home) > T.crumb) d.trail.push({ x: u.x, z: u.z });
    d.loot ??= 0;
    d.grabs = 0;
    d.tried = new Set();
    d.phase = 'in';
    d.lookAt = 0;
    d.routeAt = 0;
    d.until = api.now + T.patienceMs;
  },

  update(u, api, dt) {
    const d = u.data, now = api.now;
    d.mark = d.loot > 0 ? MARK_A : 0;
    if (api.staggered(u, dt)) { d.at = null; return; }
    if (d.phase === 'out') { goHome(u, api, dt); return; }
    const last = d.trail[d.trail.length - 1];
    if (dist2(u, last) > T.crumb) d.trail.push({ x: u.x, z: u.z });

    if (d.phase === 'rob') {
      hold(u, api, dt);
      if (now < u.stateUntil) return;
      const got = stillThere(d.target, api) ? take(u, api, d.target) : 0;
      d.tried.add(d.target.id);
      d.target = d.at = null;
      d.phase = 'in';
      api.setState(u, S.IDLE);
      if (got > 0) d.grabs++;
      if (d.grabs >= T.grabs) turnBack(u);
      return;
    }

    if (now >= d.lookAt || !d.target) {
      d.lookAt = now + T.lookMs;
      const loot = lookForLoot(u, api);
      if (loot?.id !== d.target?.id) { d.path = d.job = null; d.routeAt = 0; }
      d.target = loot;
      // With something in its belly it only takes along what lies on the way.
      if (!loot || now > d.until || (d.loot > 0 && dist2(u, loot) > 26)) { turnBack(u); return; }
    }
    if (dist2(u, d.target) <= T.rob.reach + u.def.radius) {
      api.face(u, d.target.x, d.target.z, 12, dt);
      d.phase = 'rob';
      api.setState(u, S.SPECIAL, T.rob.ms);
      hold(u, api, dt);
      return;
    }
    goIn(u, api, dt);
  },

  onDamage(u, hit, api) {
    const d = u.data, now = api.now;
    // The hit that kills it leaves the belly full: it bursts (onDeath).
    if (hit.amount >= u.hp) return;
    if (d.loot > 0) purse(api)?.knock(u, hit.amount);
    if (d.phase === 'rob' || u.motion || u.state === S.STAGGER || now < (d.dodgeAt ?? 0) || api.partLost(u, 'pipe')) return;
    const from = hit.attacker;
    if (!from || !Number.isFinite(from.x)) return;
    d.dodgeAt = now + T.dodge.everyMs;
    const dx = u.x - from.x, dz = u.z - from.z, far = Math.hypot(dx, dz) || 1, side = api.rand() < 0.5 ? 1 : -1, m = T.dodge.metres;
    // Sideways off the line of fire, a little onward.
    const go = s => api.leap(u, [u.x - dz / far * m * s + u.vx * 0.25, u.y, u.z + dx / far * m * s + u.vz * 0.25], { maxHeight: 1.6, durationMs: T.dodge.ms });
    if (go(side) || go(-side)) api.custom(u, 'squeal');
  },

  onPartDestroyed(u, id, api) {
    if (id === 'pipe') api.custom(u, 'mute');
    if (id === 'lid' && u.data.loot > 0) purse(api)?.spill(u, u.data.loot * 0.25);
  },

  onDeath(u, api) { purse(api)?.burst(u); },
};
