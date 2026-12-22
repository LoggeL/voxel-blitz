// VIGIL. The lights go out. The Choir sees no better than the soldiers do: a machine takes notice of a man who is very
// near, who fired a moment ago, who hit it, or who stands in the light of a flare. So hold your fire, move after shooting,
// and stay out of the light; their own eyes give them away. Bosses and hulls are none of this: both are heard for miles.
// fx: ['x_litany_flare', x, y, z, ms, radius] it lights up there and sinks to the ground within ms.
export function create({ policy, units, engine, api, between, rand, fx }, def) {
  /** Soldier -> { seq, at }: when he last fired. */
  let shots = new WeakMap(), flares = [], flareAt = 0;

  const lit = (x, z) => flares.some(f => (f.x - x) ** 2 + (f.z - z) ** 2 < def.flare.radius ** 2);

  function notices(u, target, distance) {
    if (u.def.boss || target.kind !== 'soldier') return true;
    if (distance <= def.near + u.def.radius) return true;
    const now = policy.now, p = target.ref;
    if (now - (shots.get(p)?.at ?? -Infinity) < def.flashMs) return true;
    if (u.lastHit?.attacker === p && now - u.body.lastDamagedAt < def.flashMs) return true;
    return lit(p.x, p.z);
  }

  /** Over the ground between the post and the machines: whoever stands there will be seen, on either side. */
  function flare(now) {
    const post = api.objective();
    let x = 0, z = 0, n = 0;
    for (const u of units.units.values()) if (u.alive && !u.def.static && u.def.nav !== 'air' && (u.n & 3) === 0) { x += u.x; z += u.z; n++; }
    const k = 0.25 + rand() * 0.6, spread = 9;
    x = n ? post.x + (x / n - post.x) * k : post.x + 35;
    z = n ? post.z + (z / n - post.z) * k : post.z;
    const d = Math.hypot(x - post.x, z - post.z), far = Math.min(1, 75 / Math.max(1, d));
    x = post.x + (x - post.x) * far + (rand() * 2 - 1) * spread;
    z = post.z + (z - post.z) * far + (rand() * 2 - 1) * spread;
    flares.push({ x, z, until: now + def.flare.ms });
    fx('flare', x, api.groundY(x, z) + def.flare.height, z, def.flare.ms, def.flare.radius);
  }

  return {
    start() { flares = []; flareAt = policy.now + 6000; units.notices = notices; },
    stop() { flares = []; units.notices = null; },
    tick() {
      const now = policy.now;
      for (const p of engine.entities.values()) {
        const seq = p.shotSeq | 0, seen = shots.get(p);
        if (!seen) shots.set(p, { seq, at: -Infinity });
        else if (seen.seq !== seq) { seen.seq = seq; seen.at = now; }
      }
      if (flares.length && flares[0].until <= now) flares.shift();
      if (now < flareAt) return;
      flareAt = now + between(def.flare.everyMs);
      flare(now);
    },
    toll() { flare(policy.now); },
    notices,
  };
}
