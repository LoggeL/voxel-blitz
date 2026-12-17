// The Choir's smoke grenades, shared by ACOLYTE, CANTOR and WARDEN: a unit that is shot at from a distance, or
// that walks with a group toward the defenders, throws a canister between itself and them. The cloud is the
// game's own smoke (api.smoke): it blinds the defenders and the Choir alike, so the line walks through it.
// Every unit keeps its own cooldown; all units together keep at most `maxClouds` in the air or on the ground
// and a pause between two throws, so a front line smokes itself in, but never out of sight of everything.
//
//   if (throwVeil(u, api, enemy)) return stand(u, api, dt);   // true: thrown this tick
export const VEIL = Object.freeze({
  cooldownMs: 14000,
  /** The first throw is not available right at the spawn. */
  firstMs: Object.freeze([3000, 11000]),
  maxClouds: 2,
  gapMs: 3500,
  radius: 5,
  durationMs: 9000,
  flightMs: 1100,
  /** Flat distance (m) to the enemy within which a cloud is worth it. */
  range: Object.freeze([20, 60]),
  /** How far in front of the unit the cloud lands, as a share of the distance to the enemy, within these bounds (m). */
  lead: Object.freeze({ share: 0.4, min: 9, max: 16 }),
  /** Under fire: hit within this long. */
  hurtMs: 3000,
  /** An advancing group: this many Choir ground units around the thrower, and how often (and how likely) it checks. */
  group: Object.freeze({ size: 3, radius: 12, range: Object.freeze([24, 55]), chance: 0.4, scanMs: 1200 }),
});

// Per unit system (an ascended unit has an api of its own over the shared one): expiry times of the clouds.
const books = new WeakMap();

function bookOf(api) {
  const shared = api.base ?? api;
  let book = books.get(shared);
  if (!book) books.set(shared, book = { clouds: [], gapUntil: 0 });
  return book;
}

const flat = (u, p) => Math.hypot(p.x - u.x, p.z - u.z);

/** The body that last hurt `u` while it is still recent and alive. */
function attackerOf(u, now) {
  const hit = u.lastHit;
  const who = hit?.attacker;
  return who && !who.unitBody && who.state === 'alive' && now - u.body.lastDamagedAt <= VEIL.hurtMs ? who : null;
}

function inGroup(u, api, now) {
  const d = u.data, g = VEIL.group;
  if (now < d.veilScanAt) return d.veilGroup;
  d.veilScanAt = now + g.scanMs;
  let n = 0;
  for (const o of api.unitsNear(u.x, u.z, g.radius)) if (o.alive && o.def.nav !== 'air' && ++n >= g.size) break;
  return d.veilGroup = n >= g.size && api.rand() < g.chance;
}

/** Where the cloud goes: on the line to the enemy, short of him, on open ground; null when there is no such spot. */
function landing(u, api, foe, dist) {
  const L = VEIL.lead, ux = (foe.x - u.x) / dist, uz = (foe.z - u.z) / dist;
  const want = Math.min(L.max, Math.max(L.min, dist * L.share));
  for (const lead of [want, want * 0.7, 6]) {
    const x = u.x + ux * lead, z = u.z + uz * lead, y = api.groundY(x, z) + 1.3;
    if (Math.abs(y - u.y) <= 8 && !api.solid(x, y, z)) return [x, y, z];
  }
  return null;
}

/**
 * Throws a smoke canister at the enemy `u` faces (a findEnemy result, or null) when the unit is under fire
 * from range or walks in a group toward him. Returns true on the tick it throws.
 */
export function throwVeil(u, api, enemy) {
  const d = u.data, now = api.now;
  d.veilAt ??= now + VEIL.firstMs[0] + (VEIL.firstMs[1] - VEIL.firstMs[0]) * api.rand();
  if (now < d.veilAt) return false;
  const book = bookOf(api);
  if (now < book.gapUntil) return false;
  const shooter = attackerOf(u, now), foe = enemy && enemy.kind !== 'structure' ? enemy.ref : shooter;
  if (!foe) return false;
  const dist = flat(u, foe), [near, far] = VEIL.range;
  if (dist < near || dist > far) return false;
  if (!shooter && !(dist <= VEIL.group.range[1] && dist >= VEIL.group.range[0] && inGroup(u, api, now))) return false;
  book.clouds = book.clouds.filter(until => until > now);
  if (book.clouds.length >= VEIL.maxClouds) return false;
  const to = landing(u, api, foe, dist);
  if (!to) return false;
  api.smoke(u, { to, flightMs: VEIL.flightMs, radius: VEIL.radius, durationMs: VEIL.durationMs });
  book.clouds.push(now + VEIL.flightMs + VEIL.durationMs);
  book.gapUntil = now + VEIL.gapMs;
  d.veilAt = now + VEIL.cooldownMs * (0.85 + 0.3 * api.rand());
  return true;
}
