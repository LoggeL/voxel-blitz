// Staying alive: soldiers step out of telegraphed shell rings and the lanes of
// charging units (after a human reaction time), and give ground to melee units on a
// leash from what they hold.
import { FLEE, KEEP_AWAY, flat, hashOf } from './rules.js';

export function createSurvival(squad) {
  const { policy, rules, solid, positions } = squad;
  /** bot id -> { wish, until } */
  const kites = new Map();
  /** Telegraphed impacts: { x, y, z, r, seenAt, until } */
  let hazards = [];
  const close = [];

  function onTelegraph(x, y, z, r, ms, now) {
    if (!(r > 0) || !Number.isFinite(x) || !Number.isFinite(z)) return;
    if (hazards.length >= 48) hazards.shift();
    hazards.push({ x, y, z, r, seenAt: now, until: now + ms + 250 });
  }

  const reactionOf = id => rules.dodgeMs + (hashOf(id) % 100) / 100 * rules.dodgeSpreadMs;

  /** The impact ring that covers (x, z) and that a soldier with this reaction has noticed, or null. */
  function hazardAt(pos, now, margin = rules.dodgeMargin, reaction = 0) {
    for (const h of hazards) {
      if (h.until <= now || now - h.seenAt < reaction || Math.abs((pos.y ?? h.y) - h.y) > 7) continue;
      if (flat(h, pos) < h.r + margin) return h;
    }
    return null;
  }

  function walkable(p, dx, dz) {
    const x = Math.floor(p.x + dx * 1.3), z = Math.floor(p.z + dz * 1.3), y = Math.floor(p.y + 0.05);
    if (solid(x, y + 1, z) || solid(x, y + 2, z)) return false;
    for (let by = y; by >= y - 3; by--) if (solid(x, by, z)) return true;
    return false;
  }

  const TURNS = [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8, 2.4, -2.4];

  /** Out of a ring by the shortest open way, not deeper into another one; no leash, a shell does not negotiate. */
  function dodge(p, now) {
    const id = String(p.id), h = hazardAt(p, now, rules.dodgeMargin, reactionOf(id));
    if (h) {
      const dx = p.x - h.x, dz = p.z - h.z, base = Math.hypot(dx, dz) > 0.3 ? Math.atan2(dz, dx) : Math.PI;
      let second = null;
      for (const turn of TURNS) {
        const wx = Math.cos(base + turn), wz = Math.sin(base + turn);
        if (!walkable(p, wx, wz)) continue;
        const to = { x: p.x + wx * 4, y: p.y, z: p.z + wz * 4 };
        const other = hazardAt(to, now);
        if (!other || other === h) return { x: wx, z: wz };
        second ??= { x: wx, z: wz };
      }
      return second;
    }
    // A unit lined up for a charge: off its lane, to the nearer side.
    close.length = 0;
    for (const u of policy.units.grid.query(p.x, p.z, 45, close)) {
      if (u.motion?.kind !== 'charge') continue;
      const fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw), dx = p.x - u.x, dz = p.z - u.z;
      const ahead = dx * fx + dz * fz, side = dx * -fz + dz * fx, width = u.def.radius + rules.laneMargin;
      if (ahead < -1 || ahead > 45 || Math.abs(side) > width) continue;
      const s = side >= 0 ? 1 : -1;
      for (const k of [s, -s]) if (walkable(p, -fz * k, fx * k)) return { x: -fz * k, z: fx * k };
    }
    return null;
  }

  function giveGround(p) {
    close.length = 0;
    policy.units.grid.query(p.x, p.z, 24, close);
    let x = 0, z = 0, n = 0, flee = false;
    for (const u of close) {
      const keep = KEEP_AWAY[u.type];
      if (!keep || !u.alive || u.def.nav === 'air') continue;
      const dx = p.x - u.x, dz = p.z - u.z, centre = Math.hypot(dx, dz) || 0.1, d = centre - u.def.radius;
      if (d > keep || Math.abs(u.y - p.y) > u.def.height + 3) continue;
      // A standing wall between the two is what the soldier is there for.
      if (u.type !== 'bellringer' && d > 1 && positions.walledOff(u, p.x, p.z)) continue;
      if (FLEE.has(u.type)) flee = true;
      const w = (keep - d + 1) / keep;
      x += dx / centre * w; z += dz / centre * w; n++;
    }
    if (!n) return null;
    x -= 0.35; // homeward
    const base = Math.atan2(z, x);
    const home = squad.anchorOf(p), from = home ? flat(p, home) : 0;
    const leash = home ? Math.max(home.leash, flee ? rules.fleeLeash : 0) : Infinity;
    for (const turn of [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1]) {
      const wx = Math.cos(base + turn), wz = Math.sin(base + turn);
      // Past the leash only steps back towards the position count: no kiting off the line or the post.
      if (home) {
        const to = Math.hypot(p.x + wx - home.x, p.z + wz - home.z);
        if (to > leash && to > from - 0.3) continue;
      }
      if (walkable(p, wx, wz)) return { x: wx, z: wz };
    }
    return null;
  }

  return {
    onTelegraph, hazardAt,
    /** World direction `{x, z}` out of a danger zone or away from the units closing in, or null. */
    kite(p, now) {
      const id = String(p.id), cached = kites.get(id);
      if (cached && now < cached.until) return cached.wish;
      const wish = dodge(p, now) ?? giveGround(p);
      kites.set(id, { wish, until: now + 120 });
      return wish;
    },
    expire(now) { if (hazards.length) hazards = hazards.filter(h => h.until > now); },
    clearKites() { kites.clear(); },
    forget(id) { kites.delete(id); },
    reset() { kites.clear(); hazards = []; },
  };
}
