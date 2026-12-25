// The Choir's answer to an aircraft in the air, shared by CANTOR and SERAPH: a lock the pilot is warned
// of, then homing seekers (how they fly: api/seeker.js). All units together keep to one budget per aircraft, so a gunship over
// the fight is contested but never buried: at most `inFlight` seekers chase it, and after `burst` of
// them there is a quiet `windowMs` to attack in. A seeker is faster than the aircraft and leads it, so a
// steady course does not shake it: a feint and a late break does, more often than not, and flares take
// over every seeker in the air and break the locks being held.
import { isAircraftType } from '../../../../../../shared/vehicle-defs.js';
import { SEEKER } from '../api/seeker.js';

export const ANTI_AIR = Object.freeze({
  inFlight: 3,
  burst: 6,
  windowMs: 4500,
  scanMs: 400,
  /** m an aircraft may drift past a unit's range before the lock is dropped. */
  slack: 15,
  /** Out of sight this long and the lock is gone. */
  breakMs: 450,
  /** A seeker stops steering after this long and flies at where the aircraft was. */
  homeMs: 4200,
  flare: Object.freeze({ drop: 8, fall: 9 }),
});

const A = ANTI_AIR;

/** True for a hull (or a findEnemy result holding one) that is an aircraft off the ground. */
export function airborne(target) {
  const v = target?.kind === 'vehicle' ? target.ref : target;
  return !!v && isAircraftType(v) && !v.grounded;
}

// Per unit system (an ascended unit has an api of its own over the shared one): hull id -> book.
const books = new WeakMap();

function bookFor(api, v) {
  const shared = api.base ?? api;
  let hulls = books.get(shared);
  if (!hulls) books.set(shared, hulls = new Map());
  let book = hulls.get(v.id);
  if (!book || book.hull !== v) hulls.set(v.id, book = { hull: v, holders: new Map(), flying: [], spent: 0, quietUntil: 0, firedAt: -Infinity });
  const now = api.now;
  for (const [id, hold] of book.holders) if (!hold.u.alive || hold.until <= now) book.holders.delete(id);
  book.flying = book.flying.filter(seeker => seeker.flying(now));
  if (now - book.firedAt > A.windowMs && book.quietUntil <= now && !book.holders.size) book.spent = 0;
  return book;
}

/** The nearest crewed enemy aircraft in the air that `u` can see within `range`, or null. */
export function findAircraft(u, api, range) {
  let best = null, bestD = range;
  for (const t of api.vehiclesNear(u.x, u.z, range)) {
    if (!airborne(t) || t.ref.flaresUntil > api.now) continue;
    const d = Math.hypot(t.x - u.x, t.z - u.z);
    if (d < bestD) { best = t; bestD = d; }
  }
  return best && api.canSee(u, best.x, best.y + 1.4, best.z) ? best.ref : null;
}

/** Reserve up to `want` seekers against hull `v` for `u`. Returns how many it may fire; 0 means hold. */
export function claim(api, u, v, want, ms) {
  const now = api.now, book = bookFor(api, v);
  if (v.flaresUntil > now || book.quietUntil > now) return 0;
  let held = 0;
  for (const hold of book.holders.values()) held += hold.left;
  const n = Math.min(want, A.inFlight - book.flying.length - held, A.burst - book.spent - held);
  if (n <= 0) return 0;
  book.holders.set(u.id, { u, left: n, until: now + ms });
  return n;
}

export function release(api, u, v) {
  if (v) bookFor(api, v).holders.delete(u.id);
}

/** Lock warning on the hull for this tick: 1 locking, 2 locked, 3 missile in the air. */
export function warn(v, level) {
  v.lk = Math.max(v.lk ?? 0, level);
}

/**
 * The homing point of one seeker, shaped like the hull the unit api steers a missile at.
 * It is read once per tick while the missile flies, which is also when the pilot is warned.
 */
function seekerFor(api, v, from, speed) {
  const born = api.now;
  let readAt = -Infinity, decoy = null, last = null, missile = null;
  const point = () => {
    const now = api.now;
    if (now === readAt) return last;
    readAt = now;
    if (!decoy && v.flaresUntil > now) {
      decoy = { x: v.x - (v.vx || 0) * 0.4, y: v.y - A.flare.drop, z: v.z - (v.vz || 0) * 0.4, at: now };
    }
    if (decoy) return (last = { x: decoy.x, y: decoy.y - (now - decoy.at) / 1000 * A.flare.fall, z: decoy.z });
    if (last && now - born > A.homeMs) return last;
    last = { x: v.x, y: v.y, z: v.z };
    warn(v, 3);
    // Feeds the pilot's missile arrow and gauge.
    const dx = v.x - from[0], dz = v.z - from[2], span = Math.hypot(dx, v.y - from[1], dz) || 1;
    const flown = Math.min(1, speed * (now - born) / 1000 / span);
    const at = missile ?? { x: from[0] + dx * flown, y: v.y, z: from[2] + dz * flown };
    const distance = missile ? Math.hypot(v.x - at.x, v.y - at.y, v.z - at.z) : span * (1 - flown);
    if (!v.msl || v.msl.tti > distance / speed) v.msl = { pid: null, distance, tti: distance / speed, x: at.x, z: at.z, jammed: false };
    return last;
  };
  return {
    id: v.id,
    get hp() { return v.hp > 0 ? 1 : 0; },
    get x() { return point().x; },
    get y() { return point().y; },
    get z() { return point().z; },
    get vx() { return decoy ? 0 : v.vx || 0; },
    get vy() { return decoy ? -A.flare.fall : v.vy || 0; },
    get vz() { return decoy ? 0 : v.vz || 0; },
    /** The missile it guides, for the pilot's gauge. */
    set missile(m) { missile = m; },
    get decoyed() { return !!decoy; },
    flying: now => now - Math.max(born, readAt) < 250,
  };
}

/** Fire one of the seekers `u` has claimed against hull `v`. */
export function launch(u, api, v, { from, speed, damage, radius }) {
  const book = bookFor(api, v), hold = book.holders.get(u.id);
  if (hold && --hold.left <= 0) book.holders.delete(u.id);
  const seeker = seekerFor(api, v, from, speed);
  seeker.missile = api.missile(u, { from, target: { kind: 'vehicle', id: v.id, x: v.x, y: v.y, z: v.z, ref: seeker },
    speed, damage, radius, structureDamage: 0, seek: SEEKER, style: 'seeker' });
  book.flying.push(seeker);
  book.firedAt = api.now;
  if (++book.spent >= A.burst) { book.spent = 0; book.quietUntil = api.now + A.windowMs; }
}

/**
 * One tick of a lock `{ hull, seeAt, hidden }` held by `u` from `range`: warns the pilot and returns
 * false once the lock is broken (the hull landed, left, hid, died or threw flares).
 */
export function holdLock(u, api, dt, lock, range, level) {
  const v = lock.hull, now = api.now;
  if (!(v.hp > 0) || !airborne(v) || v.flaresUntil > now) return false;
  if (Math.hypot(v.x - u.x, v.z - u.z) > range + A.slack) return false;
  if (now >= (lock.seeAt ?? 0)) {
    lock.seeAt = now + 150;
    lock.seen = api.canSee(u, v.x, v.y + 1.4, v.z);
  }
  lock.hidden = lock.seen ? 0 : (lock.hidden ?? 0) + dt * 1000;
  if (lock.hidden >= A.breakMs) return false;
  warn(v, level);
  return true;
}
