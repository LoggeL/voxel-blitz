// What the big fights share: windows on a weak point, a ceiling on splash, turning at a rate, walking through
// buildings and the last blast.
//
// A window is { from, opensAt, until, cap, dealt, shut }. It takes at most `cap` damage and is `shut` from then on.
// A behavior may export `phase(u, api)`; UnitSystem.bossSnapshot sends it as `phase`:
//   { id, ms left, of ms, share? of the window's damage still to take (0..1) }
import { LESSONS } from '../../lessons.js';
import { clamp, flat, round2, wrap } from '../util.js';

/** What the towers do counts as one shooter, whoever built them, and moves this share of what a soldier's weapon may. */
const TOWER_SHARE = 0.5;

export const openWindow = (now, { ms, opensIn = 0, cap = Infinity }) =>
  ({ from: now, opensAt: now + opensIn, until: now + ms, cap, dealt: 0, shut: false });

export const windowOpen = (w, now) => !!w && !w.shut && now >= w.opensAt;

/** What the window lets through of `amount`; the last of it shuts it. */
export function takeWindow(w, amount) {
  if (w.shut) return 0;
  const dealt = Math.min(amount, Math.max(0, w.cap - w.dealt));
  w.dealt += dealt;
  if (dealt > 0 && w.dealt >= w.cap - 1e-6) w.shut = true;
  return dealt;
}

/** The `phase` row of a window for the boss bar. */
export function windowPhase(id, w, now) {
  const row = countdown(id, w.from, w.until, now);
  if (Number.isFinite(w.cap) && w.cap > 0) row.share = round2(clamp(1 - w.dealt / w.cap, 0, 1));
  return row;
}
export const countdown = (id, from, until, now) =>
  ({ id, ms: Math.max(0, Math.round(until - now)), of: Math.round(until - from) });

/** What one shooter's weapon may still do with splash hits in this window, as a running call { at, used, left }. */
export function splashCall(u, hit, now, most, windowMs) {
  const towers = Object.hasOwn(LESSONS.weapons, hit.weapon);
  if (towers) most *= TOWER_SHARE;
  const calls = u.data.splash ??= new Map(), key = towers ? 'towers' : `${hit.attacker?.id ?? ''}|${hit.weapon}`;
  for (const [k, c] of calls) if (now - c.at > windowMs) calls.delete(k);
  let call = calls.get(key);
  if (!call) calls.set(key, call = { at: now, used: 0, left: 0 });
  call.left = Math.max(0, most - call.used);
  return call;
}

/** How far (radians) the front of `u` is off the direction to (x, z). */
export const offFront = (u, x, z) => Math.abs(wrap(Math.atan2(u.x - x, u.z - z) - u.yaw));

/** Turn toward (x, z) at `rate` rad/s, whatever the def's turnRate, unless it is within `slack` already. Returns the error left. */
export function turnTo(u, x, z, rate, dt, slack = 0) {
  const delta = wrap(Math.atan2(u.x - x, u.z - z) - u.yaw), off = Math.abs(delta);
  if (off <= slack) return off;
  const step = Math.min(rate * dt, off - slack);
  u.yaw = wrap(u.yaw + Math.sign(delta) * step);
  return off - step;
}

/** After something else turned `u` from `before`: no further than `rate` allows. */
export function limitTurn(u, before, rate, dt) {
  u.yaw = wrap(before + clamp(wrap(u.yaw - before), -rate * dt, rate * dt));
}

/** The enemy nearest to `u` within `range`, or null. */
export function nearestFoe(u, api, range) {
  let best = null, dist = Infinity;
  for (const t of api.enemiesNear(u.x, u.y, u.z, range)) {
    const d = flat(t, u);
    if (d < dist) { dist = d; best = t; }
  }
  return best;
}

/**
 * Buildings in the way of a giant come down as it walks into them: one bite every 450 ms.
 * reach: metres ahead of its centre; side: how far its flanks are out; probe: heights that count as in the way;
 * low / high: [height, radius] of the two bites, the high one only where `over` (heights) is solid too; boom: its height.
 */
export function smashThrough(u, api, { reach, side, probe, low, high, over, boom }) {
  const d = u.data, now = api.now;
  if (now < (d.smashAt ?? 0)) return;
  d.smashAt = now + 450;
  const fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw);
  for (const off of [0, -side, side]) {
    const x = u.x + fx * reach - fz * off, z = u.z + fz * reach + fx * off;
    if (!probe.some(h => api.solid(x, u.y + h, z))) continue;
    api.breakTerrain(x, u.y + low[0], z, low[1]);
    if (over.some(h => api.solid(x, u.y + h, z))) api.breakTerrain(x, u.y + high[0], z, high[1]);
    api.fx('boom', round2(x), round2(u.y + boom), round2(z), 4, 'stomp');
    return;
  }
}

/** The end of a staged death: a last blast through the damage pipeline, so that the killer gets the kill. */
export function finalBlast(u, api, { height, radius, units }) {
  u.data.finalize = true;
  const credit = u.data._credit ?? null;
  api.explode(u.x, u.y + height, u.z, { radius, damage: 0, units, style: 'core',
    credit: credit?.attacker ?? null, weapon: credit?.weapon ?? 'choir_core' });
  if (u.alive) api.kill(u);
}

/** A hit on a part that is still on: it soaks it on its own health, off the boss bar. Returns the damage, or null. */
export function soakPart(u, hit, api) {
  if (!hit.zone || !u.hpZones.some(zone => zone.id === hit.zone) || api.partLost(u, hit.zone)) return null;
  const amount = Math.min(hit.amount, u.partHp[hit.zone]);
  u.hp += amount;
  return amount;
}

/** Centre of a zone of the def in world space. */
export function zoneCentre(u, api, id) {
  const zone = u.def.zones.find(z => z.id === id);
  return api.localToWorld(u, zone.min.map((v, i) => (v + zone.max[i]) / 2));
}
