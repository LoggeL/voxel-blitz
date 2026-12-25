// Whom the squad shoots: a line-of-sight picker over the unit grid on a fixed ray
// budget per tick, scored by a fire plan the whole squad shares (what threatens the
// players or the post, what a player pinged, how many guns are on it already, whose
// rocket is on its way), and the gun or launcher to do it with.
import { ARMOR_FACTOR, UNIT_STATE, isUnitId } from '../../../../../shared/invasion/wire.js';
import { DEFENDER_TEAM } from '../../../../../shared/invasion/rules.js';
import { combatHitboxes, rayPlayerHitboxes } from '../../../../../shared/player-hitboxes.js';
import { raycastVoxels } from '../../../../../shared/raycast.js';
import { WEAPON_IDS, WEAPONS } from '../../../../../shared/combatmath.js';
import { ROCKET_RULES } from '../../../../../shared/rocket-rules.js';
import { ALLY_RULES, KEEP_AWAY, THREAT, allyProfile, flat, hashOf, isHeavy, isHuman, isLauncher, isLight, rocketTarget } from './rules.js';

function partDestroyed(u, zoneId) {
  const i = u.hpZones.findIndex(zone => zone.id === zoneId);
  return i >= 0 && ((u.parts >> i) & 1) === 1;
}

/** A weak zone can be closed: by the unit's state (a shut gate, a standing Cathedral) or by parts that still stand in front of it. */
function weakOpen(u, zoneId) {
  const zone = u.def.zones.find(z => z.weak && z.id === zoneId);
  if (!zone || partDestroyed(u, zoneId)) return false;
  if (Array.isArray(zone.states) && !zone.states.includes(u.state)) return false;
  return !zone.requires || zone.requires.every(id => partDestroyed(u, id));
}

/** Zones of a unit type a rifle can shoot off although they are no weak point (tracks, drill arms), or null. */
const partsOf = new WeakMap();
function breakables(def) {
  let ids = partsOf.get(def);
  if (ids === undefined) {
    const list = isHeavy(def) ? def.zones.filter(z => z.hp > 0 && !z.weak && z.bullets >= 1).map(z => z.id) : [];
    partsOf.set(def, ids = list.length ? new Set(list) : null);
  }
  return ids;
}

/** Score of one unit for a shooter `d` metres away, before line of sight. */
export function threatScore(u, d, observer, { explosive = false, structures = null, post = null } = {}) {
  const def = u.def;
  let weight = THREAT[u.type] ?? 2;
  // A boss on its knees shows its heart for a few seconds: every gun goes there.
  if (def.boss && u.state === UNIT_STATE.SPECIAL) weight = 30;
  // A bellringer matters most before it reaches what it wants to blow up.
  if (u.type === 'bellringer' && structures && (structures.anyNear ? structures.anyNear(u.x, u.z, 32) : structures.near(u.x, u.z, 32).length)) weight += 4;
  // With the dome under it standing nothing gets through (units/behaviors/gravitor.js).
  if (u.type === 'gravitor') { if (u.state === UNIT_STATE.SPECIAL) return 0; weight = 5; }
  // It has the team's supply on board and is on its way out.
  if (u.type === 'tithe' && u.data?.loot > 0) weight = 6;
  const near = Math.max(0, d - def.radius);
  let score = weight / (1 + near / 28);
  if (near < (KEEP_AWAY[u.type] ?? 5) + 4) score *= 2.5;
  if (post) {
    // Whoever stands on the command post is taking the line.
    const off = flat(u, post) - def.radius - (post.radius ?? 12);
    if (off <= 1) score *= ALLY_RULES.onPost;
    else if (off <= ALLY_RULES.postApproach) score *= ALLY_RULES.nearPost;
  }
  if (explosive) {
    if (rocketTarget(def, u.type) && d >= ALLY_RULES.rocketMin && d <= ALLY_RULES.rocketMax) score *= ALLY_RULES.rocketTarget;
    else if (isHeavy(def)) score *= 1.5;
  } else {
    const weak = def.zones.some(zone => zone.weak && weakOpen(u, zone.id));
    score *= Math.max(ARMOR_FACTOR[def.armor] ?? 1, weak ? 0.55 : 0.2);
    // A shield turned this way eats the burst.
    if (u.type === 'warden' || (u.type === 'templar' && !partDestroyed(u, 'shield'))) {
      const dx = observer.x - u.x, dz = observer.z - u.z, l = Math.hypot(dx, dz) || 1;
      if ((-Math.sin(u.yaw) * dx - Math.cos(u.yaw) * dz) / l > 0.5) score *= 0.35;
    }
  }
  return score;
}

export function createTargeting(squad) {
  const { policy, engine, rules, solid } = squad;
  let poolAt = -Infinity, pool = [];
  let raysAt = NaN, rays = 0;
  function raysLeft(now) {
    if (now !== raysAt) { raysAt = now; rays = rules.raysPerTick; }
    return rays;
  }

  /**
   * The first clear aim point on `u` from `eye`: its exposed weak points, a part
   * that can be shot off, then the middle and the top of its largest plate. At
   * most three voxel rays.
   */
  function sight(eye, u, now) {
    const boxes = combatHitboxes(u.body), parts = breakables(u.def);
    const points = [];
    let main = null, volume = -1, part = null, partD = Infinity;
    for (const box of boxes) {
      if (box.weak && weakOpen(u, box.zone) && points.length < 2) points.push({ at: box.center, zone: box.zone, weak: true });
      if (parts?.has(box.zone) && !partDestroyed(u, box.zone)) {
        const d = (box.center[0] - eye[0]) ** 2 + (box.center[2] - eye[2]) ** 2;
        if (d < partD) { partD = d; part = box; }
      }
      const v = box.half[0] * box.half[1] * box.half[2];
      if (v > volume) { volume = v; main = box; }
    }
    if (!main) return null;
    if (part) points.push({ at: part.center, zone: part.zone, weak: false });
    points.push({ at: main.center, zone: null, weak: false }, { at: [main.center[0], main.center[1] + main.half[1] * 0.8, main.center[2]], zone: null, weak: false });
    let used = 0;
    for (const point of points) {
      const dx = point.at[0] - eye[0], dy = point.at[1] - eye[1], dz = point.at[2] - eye[2];
      const d = Math.hypot(dx, dy, dz);
      if (point.zone) {
        // The unit's own plates cover a weak point on its far side.
        const hit = rayPlayerHitboxes(eye, { x: dx / d, y: dy / d, z: dz / d }, u.body, d + 2);
        if (!hit || hit.zone !== point.zone) continue;
      }
      if (used >= 3 || rays <= 0) break;
      used++; rays--;
      if (engine.projectiles?.smoke?.blocksSight?.(eye, point.at, now)) continue;
      if (raycastVoxels(solid, eye[0], eye[1], eye[2], dx, dy, dz, d)) continue;
      return { aimPoint: [point.at[0], point.at[1], point.at[2]], weak: point.weak, distance: d };
    }
    return null;
  }

  /** True when a live weak point of `u` is the first plate a shot from `eye` meets (no voxel ray). */
  function showsWeak(eye, u) {
    if (!u.def.zones.some(zone => zone.weak)) return false;
    for (const box of combatHitboxes(u.body)) {
      if (!box.weak || !weakOpen(u, box.zone)) continue;
      const dx = box.center[0] - eye[0], dy = box.center[1] - eye[1], dz = box.center[2] - eye[2];
      const d = Math.hypot(dx, dy, dz);
      const hit = rayPlayerHitboxes(eye, { x: dx / d, y: dy / d, z: dz / d }, u.body, d + 2);
      if (hit && hit.zone === box.zone) return true;
    }
    return false;
  }

  function sightingFor(found, u, difficulty) {
    const profile = allyProfile(difficulty);
    const rate = Math.max(1.2, Math.min(5, 45 * u.def.height / Math.max(8, found.distance))) * profile.recognition;
    return { aimPoint: found.aimPoint, weak: found.weak, distance: found.distance, exposure: 1,
      detectionRate: rate, reactionMs: profile.reactionMs * 0.8, recognitionMs: profile.reactionMs * 0.8 + 1000 / rate };
  }

  // --- the fire plan --------------------------------------------------------

  /** unit id -> soldiers shooting at it. */
  const guns = new Map();
  /** Units after a player, and how many machines stand together (both refreshed with the squad plan). */
  const menace = new Set();
  const group = new Map();
  const close = [];

  function hold(st, id) {
    if (st.id === id) return;
    if (st.id !== null && !st.mounted) {
      const n = (guns.get(st.id) ?? 1) - 1;
      if (n > 0) guns.set(st.id, n); else guns.delete(st.id);
    }
    st.id = id;
    if (id !== null && !st.mounted) guns.set(id, (guns.get(id) ?? 0) + 1);
  }

  /** Once per squad plan: who is after a player, and where the machines bunch up. */
  function survey(groups) {
    menace.clear(); group.clear();
    if (!policy.units.aliveCount) return;
    const humans = new Set();
    const around = pos => {
      close.length = 0;
      for (const u of policy.units.grid.query(pos.x, pos.z, rules.menaceRadius, close)) menace.add(u.id);
    };
    for (const e of engine.entities.values()) if (isHuman(e) && e.state === 'alive') { humans.add(String(e.id)); if (!e.vehicleId) around(e); }
    for (const body of policy.roles?.downedBodies?.(DEFENDER_TEAM) ?? []) if (isHuman(engine.entities.get(body.id))) around(body);
    for (const u of policy.units.units.values()) {
      if (!u.alive) continue;
      const after = u.data?._enemy?.target?.id ?? u.target?.id;
      if (after !== undefined && humans.has(String(after))) menace.add(u.id);
      if (!groups || u.def.nav === 'air') continue;
      close.length = 0;
      group.set(u.id, policy.units.grid.query(u.x, u.z, rules.groupRadius, close).length);
    }
  }

  /** The squad's factor on a threat score: orders first, then the players, then who else is on it. */
  function firePlan(u, st, kit, now) {
    let f = squad.orders.markFactor(u, now);
    if (menace.has(u.id)) f *= rules.menace;
    if (kit === 'support') f *= 1 + rules.groupStep * Math.min(rules.groupMax, (group.get(u.id) ?? 1) - 1);
    if (u.hp < u.maxHp * rules.finishAt) f *= rules.finish;
    if (isLight(u.def) && f < rules.focusMark) {
      const others = (guns.get(u.id) ?? 0) - (st.id === u.id ? 1 : 0);
      if (others >= rules.gunsPerLight) f *= rules.crowded;
    }
    return f;
  }

  /** Per shooter: held target, its sighting, sweep clock and recently hidden units. */
  const eyes = new Map();
  const found = [];

  function pickThreat(p, br, { observer = p, heldId = br?.enemyId, exclude = null, explosive = false, sightRange = null } = {}) {
    const now = engine.now;
    raysLeft(now);
    const mounted = observer !== p;
    const key = mounted ? `${p.id}:m` : String(p.id);
    let st = eyes.get(key);
    if (!st) eyes.set(key, st = { mounted, scanAt: now + (hashOf(key) % 120), checkAt: 0, id: null, sighting: null, x: 0, y: 0, z: 0, hidden: new Map() });
    // A working engineer minds the work until something comes close.
    if (!mounted && squad.jobs.working(p.id)) sightRange = Math.min(sightRange ?? rules.sight, rules.repairGuard);
    // On foot the standing eye counts: ducking behind the wall between two bursts must not lose the target.
    const eye = [observer.x, mounted ? observer.eyeY ?? observer.y + 1.6 : Math.max(observer.eyeY ?? 0, observer.y + 1.6), observer.z];
    let held = heldId != null && isUnitId(heldId) ? policy.units.get(heldId) : null;
    if (held && (!held.alive || exclude?.(held.id) || (sightRange !== null && flat(held, observer) > sightRange + held.def.radius + 6))) held = null;
    if (st.id !== heldId) held = null;
    if (held && st.sighting && now >= st.checkAt && rays > 0) {
      st.checkAt = now + rules.recheckMs;
      const seen = sight(eye, held, now);
      if (seen) { st.sighting = sightingFor(seen, held, br?.difficulty); st.x = held.x; st.y = held.y; st.z = held.z; }
      else { st.hidden.set(held.id, now + rules.hiddenMs); held = null; }
    }
    if (!held) {
      // A target that died or slipped away is replaced at once, an empty view waits for its turn.
      if (st.id !== null) st.scanAt = Math.min(st.scanAt, now);
      hold(st, null); st.sighting = null;
    }
    if (now >= st.scanAt && rays > 0) {
      st.scanAt = now + rules.scanMs;
      for (const [id, until] of st.hidden) if (until <= now) st.hidden.delete(id);
      const range = sightRange ?? (mounted ? rules.mountSight : rules.sight);
      const kit = mounted ? null : squad.kitOf(p);
      found.length = 0;
      policy.units.grid.query(observer.x, observer.z, range, found);
      // Keep the best few by score: no rays are spent on the rest.
      const best = [];
      const opts = { explosive, structures: policy.structures, post: policy.lines.frontLine()?.def.post ?? null };
      const keep = rules.candidates + (explosive ? 0 : 4);
      for (const u of found) {
        if (!u.alive || st.hidden.has(u.id) || exclude?.(u.id)) continue;
        // Nothing goes through a fabricator's dome from outside.
        if (policy.outposts?.covers?.(u, observer)) continue;
        const d = Math.hypot(u.x - observer.x, u.z - observer.z);
        const score = threatScore(u, d, observer, opts) * firePlan(u, st, kit, now) * (held === u ? 1.5 : 1);
        if (!(score > 0)) continue;
        let i = best.length;
        while (i > 0 && best[i - 1].score < score) i--;
        if (i >= keep) continue;
        best.splice(i, 0, { u, score });
        if (best.length > keep) best.pop();
      }
      if (!explosive) {
        // A rifle goes for whoever shows it a weak point, a sniper lives on them.
        const factor = kit === 'recon' ? rules.reconWeak : rules.weakShown;
        for (const row of best) if (showsWeak(eye, row.u)) row.score *= factor;
        best.sort((a, b) => b.score - a.score);
        best.length = Math.min(best.length, rules.candidates);
      }
      for (const { u } of best) {
        if (u === held) break;
        if (rays <= 0) break;
        const seen = sight(eye, u, now);
        if (!seen) { if (rays > 0) st.hidden.set(u.id, now + rules.hiddenMs); continue; }
        held = u;
        hold(st, u.id); st.sighting = sightingFor(seen, u, br?.difficulty);
        st.x = u.x; st.y = u.y; st.z = u.z;
        st.checkAt = now + rules.recheckMs;
        if (!mounted) squad.voice.sighted(p, u);
        break;
      }
    }
    if (!held || !st.sighting || st.id !== held.id) return null;
    // Between checks the aim point rides along with the unit.
    const s = st.sighting, dx = held.x - st.x, dy = held.y - st.y, dz = held.z - st.z;
    if (dx || dy || dz) {
      s.aimPoint = [s.aimPoint[0] + dx, s.aimPoint[1] + dy, s.aimPoint[2] + dz];
      st.x = held.x; st.y = held.y; st.z = held.z;
    }
    s.distance = Math.hypot(s.aimPoint[0] - eye[0], s.aimPoint[1] - eye[1], s.aimPoint[2] - eye[2]);
    return { target: held.body, sighting: s, kind: 'infantry' };
  }

  // --- guns and rockets -------------------------------------------------------

  /** bot id -> { unit, until }: the rocket a carrier is about to send, or has in the air. */
  const rockets = new Map();

  /** Is `u` still worth a rocket after those the others have on it? */
  function needsRocket(id, u, now) {
    let coming = 0;
    for (const [bot, row] of rockets) {
      if (row.until <= now) rockets.delete(bot);
      else if (bot !== id && row.unit === u.id) coming++;
    }
    return u.hp - coming * rules.rocketWorth >= rules.rocketLeft;
  }

  /** The weapon slot to change to for `enemy`, or null to keep the one in hand. */
  function weaponFor(p, ownedSlots, enemy, sighting, dist) {
    const def = enemy?.unitDef;
    if (!def) return null;
    const now = engine.now, id = String(p.id), u = enemy.unit;
    const loaded = slot => p.mag[slot] > 0 || p.reserve[slot] > 0;
    let worth = rocketTarget(def, u.type) && dist >= rules.rocketMin && dist <= rules.rocketMax && needsRocket(id, u, now)
      && !policy.outposts?.rocketWasted?.([p.x, p.eyeY ?? p.y + 1.6, p.z], [enemy.x, enemy.y + def.height / 2, enemy.z]);
    if (worth) {
      // No rocket into the squad.
      for (const o of engine.entities.values()) {
        if (o !== p && o.state === 'alive' && flat(o, enemy) < def.radius + 6) { worth = false; break; }
      }
    }
    const reserve = () => { rockets.set(id, { unit: u.id, until: now + 900 + dist / ROCKET_RULES.speed * 1000 }); };
    if (isLauncher(p.weapon)) {
      if (worth && loaded(p.weapon)) { reserve(); return null; }
      const gun = ownedSlots.find(s => !isLauncher(s) && WEAPONS[WEAPON_IDS[s]]?.mode !== 'melee'
        && WEAPONS[WEAPON_IDS[s]]?.projectile !== 'stinger' && loaded(s));
      return gun ?? null;
    }
    // An exposed weak point is the gun's job.
    if (!worth || sighting?.weak) return null;
    const launcher = ownedSlots.find(s => isLauncher(s) && loaded(s));
    if (launcher === undefined) return null;
    reserve();
    return launcher;
  }

  /** `{id, x, y, z}` of the unit most likely hurting `p`, or null. */
  function attackerFor(p) {
    close.length = 0;
    policy.units.grid.query(p.x, p.z, 90, close);
    const id = String(p.id);
    let best = null, bestScore = Infinity;
    for (const u of close) {
      if (!u.alive) continue;
      const d = flat(u, p), aimed = u.data?._enemy?.target?.id === id || u.target?.id === id;
      if (!aimed && d > 9) continue;
      const score = d * (aimed ? 1 : 3);
      if (score < bestScore) { bestScore = score; best = u; }
    }
    return best ? { id: best.id, x: best.x, y: best.y, z: best.z } : null;
  }

  return {
    pickThreat, weaponFor, attackerFor, survey,
    /** Machines within groupRadius of `u`, itself included. */
    groupAt: u => group.get(u.id) ?? 1,
    /** Soldiers on `u`, and rockets reserved for it (tests). */
    gunsOn: id => guns.get(id) ?? 0,
    rocketsOn: id => { let n = 0; for (const row of rockets.values()) if (row.unit === id && row.until > engine.now) n++; return n; },
    /** The unit a soldier is shooting at, or null. */
    targetOf: id => { const held = eyes.get(String(id))?.id; return held ? policy.units.get(held) : null; },
    raysUsed: () => rules.raysPerTick - raysLeft(engine.now),
    forget(id) {
      for (const key of [id, `${id}:m`]) { const st = eyes.get(key); if (st) { hold(st, null); eyes.delete(key); } }
      rockets.delete(id);
    },
    reset() {
      poolAt = -Infinity; pool = [];
      eyes.clear(); guns.clear(); menace.clear(); group.clear(); rockets.clear();
    },
    /** Target candidates for bot code without an Invasion branch: every soldier, plus the units anywhere near one. */
    botPool() {
      const now = engine.now;
      if (now - poolAt < 200 && now >= poolAt) return pool;
      poolAt = now;
      const bots = [], out = new Map();
      for (const p of engine.entities.values()) {
        out.set(String(p.id), p);
        if (p.bot && p.state === 'alive') bots.push(p);
      }
      if (bots.length) {
        const near = [];
        for (const bot of bots) {
          near.length = 0;
          for (const u of policy.units.grid.query(bot.x, bot.z, 85, near)) out.set(u.id, u.body);
        }
      }
      return pool = out;
    },
  };
}
