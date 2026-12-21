// Falling masonry as a weapon. The structure sim knows what a falling chunk touches; this module says what that
// does in Invasion, and lets player walls fall over instead of vanishing.
//
// The rule: masonry has no friends among machines, but soldiers get a chance.
// - A Choir unit takes the full weight, whoever brought it down: damage, a stagger, broken parts. The soldier
//   who cut the footing gets the kill (`collapse` in the feed). One collapse takes at most `share` of a
//   heavy unit, so a tower cripples an ABBOT and does not delete it.
// - What a soldier brings down spares every other soldier; he himself is only bruised.
// - What the Choir brings down hurts soldiers under it, at most `soldier.max` per collapse, and dazes them.
// - A unit that drives through a wall is not hurt by the stones it breaks loose.
import { evHit } from '../../../../protocol/events.js';
import { markLaunched } from '../../../../sim/player.js';
import { hurtUnit } from '../support/blast.js';
import { BUILD_FACINGS } from '../../../../../shared/invasion/build.js';

export const FALLING_RULES = Object.freeze({
  /** Times the engine's crush damage (0..250 per chunk). */
  unit: 5,
  /** Most one collapse takes off a unit, as a share of its full health. */
  share: Object.freeze({ light: 1, medium: 1, heavy: 0.75, siege: 0.45, boss: 0.08 }),
  /** Hits within this time belong to one collapse. */
  windowMs: 5000,
  part: 0.6, parts: 2,
  staggerMs: Object.freeze({ light: 1500, medium: 1500, heavy: 1700, siege: 1400, boss: 500 }), staggerGapMs: 3500,
  soldier: Object.freeze({ own: 30, max: 45, dazeMs: 1100 }),
  /** A tower going over: when it lies on the ground, and what it does to a body its chunks fell past (engine figure). */
  tower: Object.freeze({ landMs: 1350, damage: 170, over: 5 }),
  /** A player wall going over: damage to a unit under it, per metre of height, and what the breach does to soldiers. */
  wall: Object.freeze({ perMetre: 95, minHeight: 3, behind: 1.9, behindShare: 0.55, touchMs: 1600, soldier: 10, dazeMs: 1000, push: 4.2 }),
});
const RULES = FALLING_RULES;
export const COLLAPSE_KEY = 'collapse';

export function createFalling(site) {
  const { policy, engine, fx } = site;
  const bruised = new WeakMap();
  let blasts = [], towers = [];

  const classOf = u => (u.def.boss ? 'boss' : u.def.armor in RULES.share ? u.def.armor : 'heavy');

  /** Stagger and broken parts of a unit that something heavy landed on. */
  function batter(u, amount) {
    const api = policy.units.api, now = engine.now, d = u.data;
    let left = RULES.parts;
    for (let i = u.hpZones.length - 1, start = (u.n + Math.floor(now / 50)) % Math.max(1, u.hpZones.length); i >= 0 && left > 0; i--) {
      const zone = u.hpZones[(start + i) % u.hpZones.length];
      if (api.partLost(u, zone.id)) continue;
      api.hurtPart(u, zone.id, amount * RULES.part);
      left--;
    }
    if (u.def.nav === 'air' || now < (d._batteredAt ?? -Infinity) + RULES.staggerGapMs) return;
    d._batteredAt = now;
    api.stagger(u, RULES.staggerMs[classOf(u)]);
  }

  /** The part of `amount` that `body` still takes in this collapse, given the most it may take. */
  function ration(body, amount, most) {
    let row = bruised.get(body);
    if (!row || engine.now - row.at > RULES.windowMs) bruised.set(body, row = { at: engine.now, taken: 0 });
    const value = Math.min(amount, most - row.taken);
    if (!(value > 0)) return 0;
    row.taken += value;
    return value;
  }

  /** Structure sim hook: what a chunk that touched `victim` does to it. `damage` is the engine's own figure. */
  function hit(chunk, victim, damage, killer) {
    const u = victim.unitBody ? victim.unit : null;
    if (!u) {
      const own = killer && killer === victim;
      const value = ration(victim, damage, own ? RULES.soldier.own : RULES.soldier.max);
      if (value > 0) victim.concussedUntil = Math.max(victim.concussedUntil || 0, engine.now + RULES.soldier.dazeMs);
      return value;
    }
    if (chunk.cause === u.id) return 0;
    const value = ration(victim, damage * RULES.unit, u.maxHp * RULES.share[classOf(u)]);
    if (value > 0) {
      site.stats.crushedUnits++;
      batter(u, value);
    }
    return value;
  }

  /** Remember explosions for a moment: a wall falls away from the one that finished it. */
  function note(origin, blast) {
    const now = engine.now;
    blasts = blasts.filter(b => now - b.at < 900);
    if (blasts.length < 24) blasts.push({ x: origin[0], z: origin[2], r: (blast.radius ?? 3) + 1.5, by: blast.ownerId == null ? null : String(blast.ownerId), at: now });
  }

  /** What knocked structure `s` over: { x, z, by, blast } or null. */
  function culprit(s, source) {
    if (source?.def && Number.isFinite(source.x)) return { x: source.x, z: source.z, by: source.id, blast: false };
    for (let i = blasts.length - 1; i >= 0; i--) {
      const b = blasts[i];
      if (engine.now - b.at < 900 && Math.hypot(b.x - s.x, b.z - s.z) < b.r + 2) return { x: b.x, z: b.z, by: b.by, blast: true };
    }
    return null;
  }

  /**
   * A player wall goes over, away from whatever broke it, and onto whoever stands there. The attackers who
   * undermined it stand right under its coping on the other side. Kills go to the soldier who blew it up, or to its builder.
   */
  function wallFall(s, source) {
    const rules = RULES.wall, height = s.def.size[1];
    if (!s.def.breach || height < rules.minHeight || policy.phase !== 'live') return;
    const [ax, az] = BUILD_FACINGS[s.facing].along, [cx, cz] = BUILD_FACINGS[s.facing].across;
    const by = culprit(s, source), mx = (s.bounds.x0 + s.bounds.x1) / 2, mz = (s.bounds.z0 + s.bounds.z1) / 2;
    const side = by && (by.x - mx) * ax + (by.z - mz) * az < 0 ? -1 : 1;
    const dir = by ? -side : 1, half = s.def.size[0] / 2 + 0.4;
    const choir = !!by && (String(by.by ?? '').startsWith('choir:') || !!source?.def);
    const owner = engine.entities.get(String((choir ? s.by : by?.by ?? s.by) ?? '')) ?? null;
    fx(['wallfall', s.id, mx, s.y, mz, ax * dir, az * dir, height, s.def.size[0], choir ? 1 : 0]);
    /** Weight on a body at (x, z) with radius r: 0 outside, 1 under the middle of the fall. */
    const weight = (x, z, r) => {
      const along = ((x - mx) * ax + (z - mz) * az) * dir;
      if (Math.abs((x - mx) * cx + (z - mz) * cz) > half + r) return 0;
      if (along >= 0) return along - r < height ? 1 - 0.4 * Math.min(1, along / height) : 0;
      return -along - r < rules.behind ? rules.behindShare : 0;
    };
    const ctx = { engine };
    for (const u of policy.units.grid.query(mx, mz, height + half + 3)) {
      if (!u.alive || u.def.nav === 'air' || Math.abs(u.y - s.y) > height || u.motion?.plowshare) continue;
      const amount = weight(u.x, u.z, u.def.radius) * rules.perMetre * height;
      if (!(amount > 0)) continue;
      site.stats.crushedUnits++;
      batter(u, amount);
      hurtUnit(ctx, u, amount, owner, COLLAPSE_KEY, { cls: 'he', point: [u.x, u.y + u.def.height, u.z] });
    }
    if (!choir) return;
    for (const p of engine.entities.values()) {
      if (p.state !== 'alive' || p.vehicleId || Math.abs(p.y - s.y) > height || p.spawnProtectedUntil > engine.now) continue;
      const w = weight(p.x, p.z, 0.35);
      if (!(w > 0)) continue;
      p.concussedUntil = Math.max(p.concussedUntil || 0, engine.now + rules.dazeMs);
      markLaunched(p);
      p.vx += ax * dir * rules.push * w; p.vz += az * dir * rules.push * w; p.vy += 1.5;
      const attacker = source?.body ?? null, amount = rules.soldier * w;
      const lethal = p.takeDamage(amount, false, attacker, COLLAPSE_KEY);
      engine.tickEvents.push(Object.assign(evHit(attacker ? attacker.id : '', p.id, amount, false, [p.x, p.y + 1.2, p.z], p.lastDamage), { from: null }));
      if (lethal) engine.killPlayer(p, attacker, COLLAPSE_KEY, false);
    }
  }

  /**
   * A tower falls along `dir` from (x, z): the chunks it breaks into hit what they touch, and once it lies there
   * nobody in the strip it fell on has been missed by standing between two of them.
   */
  function towerFall({ x, y, z, dir, height, width, by }) {
    if (towers.length < 16) towers.push({ x, y, z, dir, reach: height + width / 2, half: width / 2 + 0.4, by, at: engine.now + RULES.tower.landMs });
  }

  function land(t) {
    const sim = engine.structure, rules = RULES.tower;
    if (typeof sim?.hurt !== 'function') return;
    const chunk = { cause: t.by == null ? null : String(t.by) };
    const strike = (body, r, height) => {
      const dx = body.x - t.x, dz = body.z - t.z, along = dx * t.dir[0] + dz * t.dir[1];
      if (along < t.half - r || along > t.reach + r || Math.abs(dx * t.dir[1] - dz * t.dir[0]) > t.half + r || Math.abs(body.y - t.y) > rules.over) return;
      const row = bruised.get(body);
      if (!row || engine.now - row.at > RULES.windowMs) sim.hurt(chunk, body, rules.damage, [body.x, body.y + height, body.z]);
    };
    for (const u of policy.units.grid.query(t.x, t.z, t.reach + 4)) if (u.alive && u.def.nav !== 'air') strike(u.body, u.def.radius, u.def.height);
    for (const p of engine.entities.values()) if (p.state === 'alive' && !p.vehicleId) strike(p, 0.3, 1.6);
  }

  return { hit, note, wallFall, towerFall,
    reset() { blasts = []; towers = []; },
    tick(now) {
      for (let i = towers.length - 1; i >= 0; i--) if (towers[i].at <= now) land(towers.splice(i, 1)[0]);
    } };
}
