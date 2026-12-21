// Allied soldier bots of an Invasion match (docs/pve-invasion.md): where they
// stand (defensive slots of the front line, the post ring while it is being
// taken, a lost post in the build phase), whom they shoot (a line-of-sight
// picker over the unit grid with a fixed ray budget per tick) and how far they
// give ground (melee units, overrun slots: always on a leash from their firing
// position or the post). server/bots.js and
// server/bot-vehicle-combat.js call in through their Invasion branches.
import { DEFENDER_TEAM } from '../../../../shared/invasion/rules.js';
import { ARMOR_FACTOR, UNIT_STATE, isUnitId } from '../../../../shared/invasion/wire.js';
import { combatHitboxes, rayPlayerHitboxes } from '../../../../shared/player-hitboxes.js';
import { raycastVoxels } from '../../../../shared/raycast.js';
import { botDifficulty } from '../../../../shared/bot-difficulty.js';
import { WEAPON_IDS, WEAPONS } from '../../../../shared/combatmath.js';
import { KITS } from '../../../../shared/conquest-contract.js';
import { KIT_ROLE_RULES } from '../../../../shared/conquest-kits.js';

export const ALLY_RULES = Object.freeze({
  /** Allied bots of a new lobby (the client's INVASION_DEFAULT_BOTS). */
  defaultAllies: 4,
  /** m a soldier gives ground from its firing position; from a charge or a giant it may run `fleeLeash`. */
  leash: 4.5,
  fleeLeash: 16,
  /** At or below this health, or with an empty magazine, a soldier stays on the line instead of running for cover. */
  holdHp: 45,
  /** m from its position a soldier still goes to revive someone. */
  reviveLeash: 18,
  /** Score factors: a unit standing on the front post, one closing in on it, one showing a weak point. */
  onPost: 3,
  nearPost: 1.6,
  postApproach: 16,
  weakShown: 1.8,
  /** m: units this close to a soldier are target candidates (mounted guns: mountSight). */
  sight: 95,
  mountSight: 150,
  /** Full target sweep and held-target recheck, per bot. */
  scanMs: 250,
  recheckMs: 120,
  /** Best-scored candidates a sweep may raycast, and how long a hidden one is skipped. */
  candidates: 6,
  hiddenMs: 700,
  /** Sight rays of all bots and gunners in one server tick. */
  raysPerTick: 120,
  /** Squad plan cadence; slots are resurveyed at most this often after walls change. */
  planMs: 250,
  surveyMs: 2000,
  maxSlots: 48,
  slotSpacing: 2.6,
  /** A slot with this many ground units within overrunRadius, not held off by a wall, is given up for a while. */
  overrunUnits: 3,
  overrunRadius: 8,
  overrunMs: 5000,
  /** A slot its bot has not reached after this long is unreachable for it. */
  slotTimeoutMs: 40000,
  /** Capture progress at which the nearest half of the squad goes into the ring, and at which everyone does. */
  ringAt: 0.03,
  ringAllAt: 0.55,
  ringReach: 110,
  /** Rockets: no closer (splash), no farther (flight time), and how much a carrier prefers armour in that band. */
  rocketMin: 14,
  rocketMax: 130,
  rocketTarget: 5,
  /** ms per rocket a carrier gets back, up to what its kit deployed with. */
  rocketEveryMs: 8000,
  reviveRange: 32,
  /** A fallen player is fetched from further away, and from further off the line. */
  revivePlayerRange: 60,
  revivePlayerLeash: 55,
  /**
   * A player on foot more than `escortFrom` metres off the front post (and no more
   * than `escortTo`) has half the squad with it, at `escortBack` metres behind
   * and `escortSide` to the flanks. It lets them go again inside `escortFrom - 6`.
   */
  escortFrom: 28,
  escortTo: 210,
  escortBack: 5,
  escortSide: 4.5,
  /** A lost post a player has walked to this closely is taken back with it, wave or not. */
  pushReach: 60,
});

/**
 * How an allied soldier handles its gun, over the lobby's bot difficulty. The PvP
 * values are a handicap for the sake of human opponents (a new lobby is `easy`);
 * against machines the squad reacts, turns and holds its trigger like a player.
 */
const PROFILES = Object.freeze(Object.fromEntries(Object.entries({
  easy: { reactionMs: 200, recognition: 1.6, aimError: 0.8, turnRate: 4.8, skillCeiling: 0.95, burstPauseMs: 130, burstScale: 3 },
  normal: { reactionMs: 160, recognition: 1.9, aimError: 0.68, turnRate: 5.4, skillCeiling: 1, burstPauseMs: 110, burstScale: 3 },
  hard: { reactionMs: 130, recognition: 2.2, aimError: 0.58, turnRate: 6, skillCeiling: 1, burstPauseMs: 90, burstScale: 3 },
}).map(([id, tune]) => [id, Object.freeze({ ...botDifficulty(id), ...tune })])));
export const allyProfile = difficulty => PROFILES[difficulty] ?? PROFILES.easy;

/** East is +X: the yaw every defender watches by default (forward = -sin, -cos). */
export const YAW_EAST = -Math.PI / 2;

/** How dangerous a unit type is before distance and armour. */
const THREAT = Object.freeze({
  mite: 1.6, acolyte: 1.8, scythe: 3, moth: 2.2, bellringer: 6, warden: 1.8, hound: 3.2, cantor: 3, deacon: 2.8,
  sexton: 3.4, stilt: 3.2, ark: 2.4, censer: 3, seraph: 2.8, plowshare: 3.6, abbot: 3.4, organist: 3.4, cathedral: 3, templar: 3.3,
});

/** m beyond the unit's radius a soldier on foot wants between itself and the unit. */
const KEEP_AWAY = Object.freeze({
  mite: 6, scythe: 9, hound: 10, bellringer: 13, warden: 8, sexton: 11, plowshare: 15, stilt: 9, abbot: 9,
  cathedral: 22, deacon: 6, templar: 9,
});

/** Units nobody holds a position against: they explode or crush it. */
const FLEE = new Set(['bellringer', 'plowshare', 'cathedral']);

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const isHeavy = def => def.armor === 'heavy' || def.armor === 'siege';
const isLauncher = slot => WEAPONS[WEAPON_IDS[slot]]?.projectile === 'rocket';
/** Armour a shoulder rocket can be trusted to hit: nothing that flies, but the ARK hangs still enough. */
const rocketTarget = (def, type) => isHeavy(def) && (def.nav !== 'air' || type === 'ark');
function hashOf(id) {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

function partDestroyed(u, zoneId) {
  const i = u.hpZones.findIndex(zone => zone.id === zoneId);
  return i >= 0 && ((u.parts >> i) & 1) === 1;
}

/** Score of one unit for a shooter `d` metres away, before line of sight. */
/** A weak zone can be closed: by the unit's state (a shut gate, a standing Cathedral) or by parts that still stand in front of it. */
function weakOpen(u, zoneId) {
  const zone = u.def.zones.find(z => z.weak && z.id === zoneId);
  if (!zone || partDestroyed(u, zoneId)) return false;
  if (Array.isArray(zone.states) && !zone.states.includes(u.state)) return false;
  return !zone.requires || zone.requires.every(id => partDestroyed(u, id));
}

export function threatScore(u, d, observer, { explosive = false, structures = null, post = null } = {}) {
  const def = u.def;
  let weight = THREAT[u.type] ?? 2;
  // A boss on its knees shows its heart for a few seconds: every gun goes there.
  if (def.boss && u.state === UNIT_STATE.SPECIAL) weight = 30;
  // A bellringer matters most before it reaches what it wants to blow up.
  if (u.type === 'bellringer' && structures && (structures.anyNear ? structures.anyNear(u.x, u.z, 32) : structures.near(u.x, u.z, 32).length)) weight += 4;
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
    // A tower shield turned this way eats the burst.
    if (u.type === 'warden') {
      const dx = observer.x - u.x, dz = observer.z - u.z, l = Math.hypot(dx, dz) || 1;
      if ((-Math.sin(u.yaw) * dx - Math.cos(u.yaw) * dz) / l > 0.5) score *= 0.35;
    }
  }
  return score;
}

export function createAllies(policy) {
  const engine = policy.engine;
  const rules = ALLY_RULES;
  const solid = (x, y, z) => engine.solidAt(x, y, z);
  let poolAt = -Infinity, pool = [];

  // --- line of sight -------------------------------------------------------

  let raysAt = NaN, rays = 0;
  function raysLeft(now) {
    if (now !== raysAt) { raysAt = now; rays = rules.raysPerTick; }
    return rays;
  }

  /**
   * The first clear aim point on `u` from `eye`: its exposed weak points, then
   * the middle and the top of its largest plate. At most three voxel rays.
   */
  function sight(eye, u, now) {
    const boxes = combatHitboxes(u.body);
    const points = [];
    let main = null, volume = -1;
    for (const box of boxes) {
      if (box.weak && weakOpen(u, box.zone) && points.length < 2) points.push({ at: box.center, weak: box.zone });
      const v = box.half[0] * box.half[1] * box.half[2];
      if (v > volume) { volume = v; main = box; }
    }
    if (!main) return null;
    points.push({ at: main.center, weak: null }, { at: [main.center[0], main.center[1] + main.half[1] * 0.8, main.center[2]], weak: null });
    let used = 0;
    for (const point of points) {
      const dx = point.at[0] - eye[0], dy = point.at[1] - eye[1], dz = point.at[2] - eye[2];
      const d = Math.hypot(dx, dy, dz);
      if (point.weak) {
        // The unit's own plates cover a weak point on its far side.
        const hit = rayPlayerHitboxes(eye, { x: dx / d, y: dy / d, z: dz / d }, u.body, d + 2);
        if (!hit || hit.zone !== point.weak) continue;
      }
      if (used >= 3 || rays <= 0) break;
      used++; rays--;
      if (engine.projectiles?.smoke?.blocksSight?.(eye, point.at, now)) continue;
      if (raycastVoxels(solid, eye[0], eye[1], eye[2], dx, dy, dz, d)) continue;
      return { aimPoint: [point.at[0], point.at[1], point.at[2]], weak: !!point.weak, distance: d };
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

  /** Per shooter: held target, its sighting, sweep clock and recently hidden units. */
  const eyes = new Map();
  const found = [];

  function pickThreat(p, br, { observer = p, heldId = br?.enemyId, exclude = null, explosive = false, sightRange = null } = {}) {
    const now = engine.now;
    raysLeft(now);
    const mounted = observer !== p;
    const key = mounted ? `${p.id}:m` : String(p.id);
    let st = eyes.get(key);
    if (!st) eyes.set(key, st = { scanAt: now + (hashOf(key) % 120), checkAt: 0, id: null, sighting: null, x: 0, y: 0, z: 0, hidden: new Map() });
    const eye = [observer.x, observer.eyeY ?? observer.y + 1.6, observer.z];
    let held = heldId != null && isUnitId(heldId) ? policy.units.get(heldId) : null;
    if (held && (!held.alive || exclude?.(held.id))) held = null;
    if (!held || st.id !== heldId) { held = st.id === heldId ? held : null; }
    if (held && st.sighting && now >= st.checkAt && rays > 0) {
      st.checkAt = now + rules.recheckMs;
      const seen = sight(eye, held, now);
      if (seen) { st.sighting = sightingFor(seen, held, br?.difficulty); st.x = held.x; st.y = held.y; st.z = held.z; }
      else { st.hidden.set(held.id, now + rules.hiddenMs); held = null; }
    }
    if (!held) {
      // A target that died or slipped away is replaced at once, an empty view waits for its turn.
      if (st.id !== null) st.scanAt = Math.min(st.scanAt, now);
      st.id = null; st.sighting = null;
    }
    if (now >= st.scanAt && rays > 0) {
      st.scanAt = now + rules.scanMs;
      for (const [id, until] of st.hidden) if (until <= now) st.hidden.delete(id);
      const range = sightRange ?? (mounted ? rules.mountSight : rules.sight);
      found.length = 0;
      policy.units.grid.query(observer.x, observer.z, range, found);
      // Keep the best few by score: no rays are spent on the rest.
      const best = [];
      const opts = { explosive, structures: policy.structures, post: policy.lines.frontLine()?.def.post ?? null };
      const keep = rules.candidates + (explosive ? 0 : 4);
      for (const u of found) {
        if (!u.alive || st.hidden.has(u.id) || exclude?.(u.id)) continue;
        const d = Math.hypot(u.x - observer.x, u.z - observer.z);
        const score = threatScore(u, d, observer, opts) * (held === u ? 1.5 : 1);
        let i = best.length;
        while (i > 0 && best[i - 1].score < score) i--;
        if (i >= keep) continue;
        best.splice(i, 0, { u, score });
        if (best.length > keep) best.pop();
      }
      if (!explosive) {
        // A rifle goes for whoever shows it a weak point.
        for (const row of best) if (showsWeak(eye, row.u)) row.score *= rules.weakShown;
        best.sort((a, b) => b.score - a.score);
        best.length = Math.min(best.length, rules.candidates);
      }
      for (const { u } of best) {
        if (u === held) break;
        if (rays <= 0) break;
        const seen = sight(eye, u, now);
        if (!seen) { if (rays > 0) st.hidden.set(u.id, now + rules.hiddenMs); continue; }
        held = u;
        st.id = u.id; st.sighting = sightingFor(seen, u, br?.difficulty);
        st.x = u.x; st.y = u.y; st.z = u.z;
        st.checkAt = now + rules.recheckMs;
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

  /** The weapon slot to change to for `enemy`, or null to keep the one in hand. */
  function weaponFor(p, ownedSlots, enemy, sighting, dist) {
    const def = enemy?.unitDef;
    if (!def) return null;
    const loaded = slot => p.mag[slot] > 0 || p.reserve[slot] > 0;
    let worth = rocketTarget(def, enemy.unit.type) && dist >= rules.rocketMin && dist <= rules.rocketMax;
    if (worth) {
      // No rocket into the squad.
      for (const o of engine.entities.values()) {
        if (o !== p && o.state === 'alive' && flat(o, enemy) < def.radius + 6) { worth = false; break; }
      }
    }
    if (isLauncher(p.weapon)) {
      if (worth && loaded(p.weapon)) return null;
      const gun = ownedSlots.find(s => !isLauncher(s) && WEAPONS[WEAPON_IDS[s]]?.mode !== 'melee'
        && WEAPONS[WEAPON_IDS[s]]?.projectile !== 'stinger' && loaded(s));
      return gun ?? null;
    }
    // An exposed weak point is the gun's job.
    if (!worth || sighting?.weak) return null;
    const launcher = ownedSlots.find(s => isLauncher(s) && loaded(s));
    return launcher ?? null;
  }

  // --- giving ground -------------------------------------------------------

  const kites = new Map();
  const close = [];

  /** True when a standing wall lies between `u` and the ground at (x, z). */
  function walledOff(u, x, z) {
    const dx = x - u.x, dz = z - u.z, steps = Math.ceil(Math.hypot(dx, dz) / 0.4);
    for (let i = 1; i < steps; i++) if (policy.structures.blockingAt(u.x + dx * i / steps, u.z + dz * i / steps)) return true;
    return false;
  }

  /** What a soldier is holding: `{ x, z, leash }`, its firing position or the post it was called into. */
  function anchorOf(p) {
    const id = String(p.id), front = policy.lines.frontLine();
    let line = task === 'retake' ? taskLine : task === 'ring' && ring.has(id) ? front : null;
    if (!line) {
      const beside = escortPoint(p);
      if (beside) return { x: beside.x, z: beside.z, leash: 9 };
      const slot = posts.get(id)?.slot;
      if (slot) return { x: slot.x, z: slot.z, leash: rules.leash };
      line = front;
    }
    const post = line?.def.post;
    return post ? { x: post.x, z: post.z, leash: (post.radius ?? 12) - 2.5 } : null;
  }

  /** Deploy choice of a respawning bot: the front line's deploy points (the policy's HQ pool), with the kit of its squad slot. */
  const deployDirector = {
    deployFor: entity => ({ ...policy.deploy._frontlineChoice(entity), spawn: 'hq' }),
  };
  policy.director = deployDirector;
  function walkable(p, dx, dz) {
    const x = Math.floor(p.x + dx * 1.3), z = Math.floor(p.z + dz * 1.3), y = Math.floor(p.y + 0.05);
    if (solid(x, y + 1, z) || solid(x, y + 2, z)) return false;
    for (let by = y; by >= y - 3; by--) if (solid(x, by, z)) return true;
    return false;
  }

  /** World direction `{x, z}` away from the units closing in on a soldier, or null. */
  function kite(p, now) {
    const id = String(p.id), cached = kites.get(id);
    if (cached && now < cached.until) return cached.wish;
    close.length = 0;
    policy.units.grid.query(p.x, p.z, 24, close);
    let x = 0, z = 0, n = 0, flee = false;
    for (const u of close) {
      const keep = KEEP_AWAY[u.type];
      if (!keep || !u.alive || u.def.nav === 'air') continue;
      const dx = p.x - u.x, dz = p.z - u.z, centre = Math.hypot(dx, dz) || 0.1, d = centre - u.def.radius;
      if (d > keep || Math.abs(u.y - p.y) > u.def.height + 3) continue;
      // A standing wall between the two is what the soldier is there for.
      if (u.type !== 'bellringer' && d > 1 && walledOff(u, p.x, p.z)) continue;
      if (FLEE.has(u.type)) flee = true;
      const w = (keep - d + 1) / keep;
      x += dx / centre * w; z += dz / centre * w; n++;
    }
    let wish = null;
    if (n) {
      x -= 0.35; // homeward
      const base = Math.atan2(z, x);
      const home = anchorOf(p), from = home ? flat(p, home) : 0;
      const leash = home ? Math.max(home.leash, flee ? rules.fleeLeash : 0) : Infinity;
      for (const turn of [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1]) {
        const wx = Math.cos(base + turn), wz = Math.sin(base + turn);
        // Past the leash only steps back towards the position count: no kiting off the line or the post.
        if (home) {
          const to = Math.hypot(p.x + wx - home.x, p.z + wz - home.z);
          if (to > leash && to > from - 0.3) continue;
        }
        if (walkable(p, wx, wz)) { wish = { x: wx, z: wz }; break; }
      }
    }
    kites.set(id, { wish, until: now + 120 });
    return wish;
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

  // --- defensive slots -----------------------------------------------------

  let slots = [], slotFront = null, slotVersion = -1, surveyedAt = -Infinity;

  function feetAt(cx, cz, ref, range) {
    for (let k = 0; k <= range * 2; k++) {
      const y = ref + (k & 1 ? (k + 1) >> 1 : -(k >> 1));
      if (y > 0 && solid(cx, y - 1, cz) && !solid(cx, y, cz) && !solid(cx, y + 1, cz)) return y;
    }
    return null;
  }

  /** Firing positions of a line: behind its structures, behind waist-high terrain, then an open arc. */
  function survey(line) {
    const post = line.def.post, ref = Math.floor(post.y);
    const zone = line.def.buildZone ?? { x0: post.x - 20, x1: post.x + 50, z0: post.z - 60, z1: post.z + 60 };
    const found = [], seen = new Set();
    const add = (cx, cz, at, score, crouch, minOpen = 5) => {
      const key = cx * 4096 + cz;
      if (seen.has(key)) return;
      const y = feetAt(cx, cz, at, 6);
      if (y === null) return;
      const hit = raycastVoxels(solid, cx + 0.5, y + 1.6, cz + 0.5, 1, 0, 0, 16);
      const open = hit ? hit.t : 16;
      if (open < minOpen) return;
      seen.add(key);
      found.push({ key, x: cx + 0.5, y: y + 0.02, z: cz + 0.5, score: score + open / 32, crouch, bot: null, overrunUntil: 0 });
    };
    for (const s of policy.structures.list()) {
      if (s.stage >= 3 || !s.def.blocksNav || s.kind === 'mgturret' || s.kind === 'atturret' || s.kind === 'railgun' || s.kind === 'traps') continue;
      if (s.line !== line.n && (s.x < zone.x0 || s.x > zone.x1)) continue;
      if (s.x < post.x - 40 || Math.abs(s.z - post.z) > 140) continue;
      const low = s.kind === 'sandbags' || s.kind === 'ammo';
      for (const [x, y, z] of s.cells) {
        if (y !== s.y) continue;
        add(x - 1, z, s.y, low ? 6.5 : 6, low, low ? 5 : 2.5);
        add(x - 2, z, s.y, 4.5, false);
      }
    }
    // Once walls stand, the line is the walls: no soldier digs in east of them.
    const frontX = found.length >= 3 ? Math.max(...found.map(slot => slot.x)) : Infinity;
    const x0 = Math.floor(Math.max(zone.x0, post.x - 8)), x1 = Math.floor(Math.min(zone.x1, post.x + 40, frontX));
    const z0 = Math.floor(Math.max(zone.z0, post.z - 70)), z1 = Math.floor(Math.min(zone.z1, post.z + 70));
    for (let cz = z0; cz <= z1; cz += 3) {
      for (let cx = x0; cx <= x1; cx += 2) {
        const y = feetAt(cx, cz, ref, 6);
        if (y === null || !solid(cx + 1, y, cz) || solid(cx + 1, y + 1, cz)) continue;
        add(cx, cz, y, 3 - Math.max(0, cx - post.x - 26) / 6, true);
      }
    }
    for (let i = 0; i < 14; i++) {
      const off = i - 6.5;
      add(Math.floor(post.x + 15 - Math.abs(off) * 1.2), Math.floor(post.z + off * 6.5), ref, 0.5, false, 2);
    }
    found.sort((a, b) => b.score - a.score);
    const out = [], gap = rules.slotSpacing ** 2;
    for (const slot of found) {
      if (out.length >= rules.maxSlots) break;
      if (out.every(o => (o.x - slot.x) ** 2 + (o.z - slot.z) ** 2 >= gap)) out.push(slot);
    }
    return out;
  }

  // --- the squad plan ------------------------------------------------------

  /** bot id -> { slot, since, arrived } */
  const posts = new Map();
  const revives = new Map();
  /** Bots sent into the ring of a post that is being taken. */
  const ring = new Set();

  function muster(line, bots) {
    if (task !== 'ring') { ring.clear(); return; }
    const post = line.def.post;
    const near = bots.filter(p => flat(p, post) < rules.ringReach);
    const want = line.capture >= rules.ringAllAt ? near.length : Math.max(2, Math.ceil(bots.length / 2));
    const ids = new Set(near.map(p => String(p.id)));
    for (const id of ring) if (!ids.has(id)) ring.delete(id);
    near.sort((a, b) => flat(a, post) - flat(b, post));
    for (const p of near) {
      if (ring.size >= want) break;
      ring.add(String(p.id));
    }
  }
  let planAt = -Infinity, front = null, task = 'hold', taskLine = null;

  // --- at a player's side --------------------------------------------------

  /** bot id -> { id: the player's id, side: -1 | 1 } */
  const escorts = new Map();

  function assignEscorts(line, bots) {
    const post = line.def.post, players = [];
    for (const e of engine.entities.values()) {
      if (e.bot || e.npcRole || e.state !== 'alive' || e.vehicleId) continue;
      const off = flat(e, post), followed = [...escorts.values()].some(row => row.id === String(e.id));
      if (off > rules.escortFrom - (followed ? 6 : 0) && off < rules.escortTo) players.push(e);
    }
    const free = new Map();
    for (const p of bots) if (!ring.has(String(p.id))) free.set(String(p.id), p);
    const want = task === 'retake' || !players.length ? 0 : Math.ceil(bots.length / 2);
    for (const [id, row] of escorts) {
      if (!free.has(id) || escorts.size > want || !players.some(e => String(e.id) === row.id)) escorts.delete(id);
    }
    while (escorts.size < want) {
      let best = null, bestD = Infinity, whom = null;
      for (const e of players) {
        for (const [id, p] of free) {
          if (escorts.has(id)) continue;
          const d = flat(p, e);
          if (d < bestD) { bestD = d; best = id; whom = String(e.id); }
        }
      }
      if (best === null) break;
      let side = 1;
      for (const row of escorts.values()) if (row.id === whom && row.side === 1) side = -1;
      escorts.set(best, { id: whom, side });
      release(best);
    }
  }

  /** Where an escorting soldier wants to stand: behind and beside its player, or null. */
  function escortPoint(p) {
    const row = escorts.get(String(p.id));
    const who = row && engine.entities.get(row.id);
    if (!who || who.state !== 'alive') return null;
    return { x: who.x - rules.escortBack, y: who.y, z: who.z + row.side * rules.escortSide, player: row.id };
  }

  /** bot id -> { at, cap: { slot: rockets it deployed with } } */
  const stores = new Map();

  function resupply(p, now) {
    if (!p.owned) return;
    const id = String(p.id);
    let row = stores.get(id);
    if (!row || row.lives !== p.lives) {
      row = { lives: p.lives, at: now, cap: null, slot: WEAPON_IDS.findIndex((w, slot) => isLauncher(slot) && p.owned.includes(w)) };
      if (row.slot >= 0) row.cap = p.reserve[row.slot];
      stores.set(id, row);
    }
    if (row.slot < 0) return;
    if (p.reserve[row.slot] >= row.cap) { row.at = now; return; }
    if (now - row.at < rules.rocketEveryMs) return;
    row.at = now;
    p.reserve[row.slot]++;
  }

  function chooseSlot(p, rank, count, now, avoid = null) {
    const post = policy.lines.frontLine().def.post;
    const zWant = post.z + ((rank + 0.5) / Math.max(1, count) - 0.5) * Math.min(110, count * 16);
    let best = null, bestScore = -Infinity;
    for (const slot of slots) {
      if (slot.bot !== null || slot.overrunUntil > now || slot === avoid) continue;
      let score = slot.score - Math.abs(slot.z - zWant) / 7 - Math.max(0, post.x - slot.x) / 6;
      // Giving ground goes west.
      if (avoid && slot.x > avoid.x - 3) score -= 8;
      if (score > bestScore) { bestScore = score; best = slot; }
    }
    if (best) best.bot = String(p.id);
    return best;
  }

  function release(id) {
    const held = posts.get(id);
    if (held?.slot && held.slot.bot === id) held.slot.bot = null;
    posts.delete(id);
  }

  function chooseTask() {
    const lines = policy.lines, line = lines.frontLine();
    if (!line) return { task: 'hold', line: null };
    if (policy.waves.phase !== 'build') {
      // The front also moves east during a wave: the squad goes along with a player who takes a post back.
      const lost = lines.get(lines.front - 1);
      if (lost && lost.state === 'lost' && line.state !== 'contested') {
        for (const e of engine.entities.values()) {
          if (e.bot || e.npcRole || e.state !== 'alive' || e.vehicleId) continue;
          if (flat(e, lost.def.post) < rules.pushReach) return { task: 'retake', line: lost };
        }
      }
    }
    if (policy.waves.phase === 'build') {
      const lost = lines.get(lines.front - 1);
      if (lost && lost.state === 'lost') {
        // Help with the counterattack: a soldier is going, or nobody else is left to start it.
        const post = lost.def.post;
        let humans = 0, going = lost.capture < 0.98;
        for (const e of engine.entities.values()) {
          if (e.bot || e.npcRole || e.state !== 'alive') continue;
          humans++;
          if (flat(e, post) < 85) going = true;
        }
        if (going || !humans) return { task: 'retake', line: lost };
      }
      return { task: 'hold', line };
    }
    // Once called in, the ring is held until the post is clean again.
    if (line.state === 'contested' && (line.capture >= rules.ringAt || (task === 'ring' && taskLine === line && line.capture > 0))) return { task: 'ring', line };
    return { task: 'hold', line };
  }

  function plan(now) {
    planAt = now;
    const line = policy.lines.frontLine();
    if (!line) return;
    if (front !== line.n) {
      // The line fell (or was retaken): the whole squad drops its old positions and errands at once.
      if (front !== null) {
        for (const id of [...posts.keys()]) release(id);
        ring.clear(); kites.clear(); revives.clear(); escorts.clear();
      }
      front = line.n;
    }
    const version = policy.structures.version;
    if (slotFront !== front || (version !== slotVersion && now - surveyedAt >= rules.surveyMs)) {
      slotFront = front; slotVersion = version; surveyedAt = now;
      slots = survey(line);
      // A position that survived the change keeps its soldier, unless walls now offer better ones.
      const byKey = new Map(slots.map(slot => [slot.key, slot]));
      let walled = slots.filter(slot => slot.score >= 4.5).length;
      for (const [id, held] of posts) {
        const same = byKey.get(held.slot.key);
        const good = same?.score >= 4.5;
        if (same && same.bot === null && (good || walled <= 0)) {
          same.bot = id; held.slot = same;
          if (good) walled--;
        } else posts.delete(id);
      }
    }
    const next = chooseTask();
    task = next.task; taskLine = next.line;
    const bots = [];
    for (const e of engine.entities.values()) if (e.bot && e.state === 'alive') bots.push(e);
    bots.sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1));
    muster(line, bots);
    assignEscorts(line, bots);
    for (const p of bots) resupply(p, now);
    const alive = new Set(bots.map(e => String(e.id)));
    for (const id of posts.keys()) if (!alive.has(id)) release(id);
    const crowd = [];
    bots.forEach((p, rank) => {
      const id = String(p.id);
      if (escorts.has(id)) return;
      let held = posts.get(id);
      if (held?.slot) {
        const slot = held.slot;
        crowd.length = 0;
        policy.units.grid.query(slot.x, slot.z, rules.overrunRadius, crowd);
        let ground = 0;
        for (const u of crowd) if (u.alive && u.def.nav !== 'air' && !walledOff(u, slot.x, slot.z)) ground++;
        const there = flat(p, slot) < 2.5;
        if (there) held.arrived = true;
        if (task === 'retake' || ring.has(id)) held.since = now;
        const late = !held.arrived && now - held.since > rules.slotTimeoutMs;
        if (ground >= rules.overrunUnits || late) {
          slot.overrunUntil = now + (late ? 60000 : rules.overrunMs);
          release(id);
          const fallback = chooseSlot(p, rank, bots.length, now, slot);
          if (fallback) posts.set(id, { slot: fallback, since: now, arrived: false });
          return;
        }
        return;
      }
      const slot = chooseSlot(p, rank, bots.length, now);
      if (slot) posts.set(id, { slot, since: now, arrived: false });
    });
  }

  function reviveGoal(p, now) {
    const roles = policy.roles, id = String(p.id);
    if (!roles?.downedBodies || KITS[roles.kitOf?.(p)]?.ability !== 'revive') return null;
    let best = null, bestScore = Infinity;
    const home = anchorOf(p);
    for (const body of roles.downedBodies(DEFENDER_TEAM) ?? []) {
      if (String(body.id) === id || !(body.until > now + 1500)) continue;
      const player = engine.entities.get(body.id)?.bot === false;
      // Not off the line for it, and not back east into a lost one. A player is worth a longer walk.
      if (home && flat(body, home) > (player ? rules.revivePlayerLeash : rules.reviveLeash)) continue;
      const claim = revives.get(String(body.id));
      if (claim && claim.id !== id && claim.until > now) continue;
      const d = flat(body, p), score = d * (player ? 0.35 : 1);
      if (d >= (player ? rules.revivePlayerRange : rules.reviveRange) || score >= bestScore) continue;
      close.length = 0;
      if (policy.units.grid.query(body.x, body.z, 6, close).length > (player ? 5 : 2)) continue;
      best = body; bestScore = score;
    }
    if (!best) return null;
    revives.set(String(best.id), { id, until: now + 1500 });
    const point = { x: best.x, y: best.y, z: best.z };
    return { kind: 'revive', target: point, point, interact: false, role: 'support', arrive: 0.9,
      support: { type: 'support', support: 'revive', targetId: String(best.id) },
      reach: 1.8, reach3: KIT_ROLE_RULES.reviveRange - 0.3 };
  }

  /** Hurt or reloading: the states in which bots.js would otherwise run for cover. */
  const wouldRun = p => p.hp <= rules.holdHp || p.mag?.[p.weapon] === 0;

  function ringGoal(p, line) {
    const post = line.def.post, h = hashOf(p.id);
    const angle = (h % 628) / 100, radius = 2.5 + (h % 5);
    return { kind: 'capture', stance: 'defend', interact: false,
      target: { id: line.flag, x: post.x, y: post.y, z: post.z, radius: post.radius ?? 12, owner: DEFENDER_TEAM, state: line.state },
      point: { x: post.x + Math.cos(angle) * radius, y: post.y, z: post.z + Math.sin(angle) * radius },
      arrive: 2.5, lookYaw: YAW_EAST,
      // Outside the ring, or hurt in it: walk in with the gun up, no duels and no cover runs off the post.
      ...(flat(p, post) > (post.radius ?? 12) * 0.75 || wouldRun(p) ? { fallback: true } : {}) };
  }

  return {
    reset() {
      policy.director = deployDirector;
      poolAt = -Infinity;
      pool = [];
      eyes.clear(); kites.clear(); posts.clear(); revives.clear(); ring.clear(); escorts.clear(); stores.clear();
      slots = []; slotFront = null; slotVersion = -1; surveyedAt = -Infinity;
      planAt = -Infinity; front = null; task = 'hold'; taskLine = null;
    },
    tick() {
      const now = engine.now;
      if (now - planAt < rules.planMs && now >= planAt) return;
      let bots = false;
      for (const e of engine.entities.values()) if (e.bot) { bots = true; break; }
      if (!bots) { planAt = now; return; }
      plan(now);
    },
    snapshot() { return null; },
    onAction() { return null; },

    pickThreat, weaponFor, kite, attackerFor, profileFor: allyProfile,
    /** Replan now (tests). */
    replan() { plan(engine.now); },
    /** Sight rays spent in the current tick (tests, profiling). */
    raysUsed: () => rules.raysPerTick - raysLeft(engine.now),
    /** The surveyed firing positions of the front line. */
    slots: () => slots,
    task: () => task,
    /** The player this bot is escorting, or null. */
    escorting: id => escorts.get(String(id))?.id ?? null,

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

    /** Where a bot wants to be, in the goal shape of server/bots.js. */
    goalFor(player) {
      const now = engine.now, line = policy.lines.frontLine();
      if (!line) return { kind: 'spectate', target: null, interact: false };
      if (front !== line.n || planAt === -Infinity) plan(now);
      const revive = reviveGoal(player, now);
      if (revive) return revive;
      if (task === 'retake' && taskLine) return ringGoal(player, taskLine);
      if (task === 'ring' && ring.has(String(player.id))) return ringGoal(player, line);
      const beside = escortPoint(player);
      if (beside) {
        const point = { x: beside.x, y: beside.y, z: beside.z };
        return { kind: 'defend', stance: 'defend', escort: true, interact: false, target: { id: `escort:${beside.player}`, ...point }, point,
          arrive: 3.5, lookYaw: YAW_EAST, ...(flat(player, point) > 9 || wouldRun(player) ? { fallback: true } : {}) };
      }
      const slot = posts.get(String(player.id))?.slot;
      if (!slot) return ringGoal(player, line);
      const point = { x: slot.x, y: slot.y, z: slot.z };
      // Off its position (pulled back after a lost line, pushed off, respawned) a soldier walks there with
      // the gun up instead of duelling; hurt on it, it stays behind its wall.
      const arrive = 1.1, fallback = flat(player, slot) > arrive || wouldRun(player);
      return { kind: 'defend', stance: 'defend', interact: false, target: { id: `line${line.n}`, ...point }, point,
        arrive, lookYaw: YAW_EAST, crouch: slot.crouch, ...(fallback ? { fallback: true } : {}) };
    },

    isUnitId,
  };
}
