// Bots demolishing a levolution with AT mines (docs/conquest.md "Levolutions").
//
// A bot booked on a `demolish` task (server/bot-map-events.js) that has no
// launcher round walks its pouch mines in: it lays them on the floor beside a
// support until they cover what is left of the pool (three at most, on one
// spot so one blast sets them all off), backs off past the blast and shoots
// one. Every step reads authoritative state (the pouch, the live mines, the
// pool), mines go down through the human throw path (`throwGrenade` with a
// downward aim) and are set off by its gun. Only bots' own mines count: a
// human teammate's mine is theirs to keep. A bot that gets no mine down and
// none off in its time budget gives the structure up for a while, so a blocked
// walk or a hidden mine never parks it there.
import { AT_MINE_RULES, placeAtMine } from '../shared/at-mine-rules.js';
import { GRENADE_TYPES, GRENADE_TYPE_IDS } from '../shared/grenade-rules.js';
import { IRON_BRIDGE_RULES } from '../shared/conquest-bridge.js';
import { integrityBlastDamage } from '../shared/map-events/geometry.js';
import { raycastVoxels } from '../shared/raycast.js';
import { WEAPON_IDS, WEAPONS } from '../shared/combatmath.js';
import { surfaceNavigation } from './bot-surface-nav.js';

const ATMINE_SLOT = GRENADE_TYPE_IDS.indexOf('atmine');

export const MINE_DEMOLISH = Object.freeze({
  /** A mine must take at least this much off the pool (150 on a support, linear to the 5.5 m blast edge). */
  minDamage: 100,
  /** Flat metres from the lay spot within which the bot lays (the placement reach is 3 m from the eye). */
  reach: 2.6,
  /** Between two mines of one bot (ms; the throw cooldown drops a faster edge). */
  layMs: 900,
  /** Metres from the mine before it is shot (blast radius 5.5 m), and the farthest a shot is taken from. */
  clear: 7,
  fireMax: 25,
  /** A lay or firing spot is kept this long before it is looked up again. */
  cacheMs: 5000,
  /** A firing spot that has not set the mine off after this long is given up for the next one. */
  shootMs: 5000,
  /** No team mine nearer than this to the shooter (blast 5.5 m): a shot can chain mines lying apart. */
  safe: 6,
  /** Time for each step (a mine down, or off): the walk to it at `walkMps` plus `stepMs`; past it the bot gives up for `giveUpMs`. */
  walkMps: 3.5,
  stepMs: 20000,
  giveUpMs: 60000,
});

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const bearing = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const EYE = 1.6;

const SPOTS = new WeakMap(), FIRE = new WeakMap(), REACH = new WeakMap();
const cacheOf = (map, game) => { let c = map.get(game); if (!c) map.set(game, c = new Map()); return c; };
/** Stand offsets around a lay spot, nearest first (none on the spot itself: the bot lays ahead of its feet). */
const STANDS = [];
for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
  const d = Math.hypot(dx, dz);
  if (d >= 1 && d <= MINE_DEMOLISH.reach - 0.5) STANDS.push([dx, dz, d]);
}
STANDS.sort((a, b) => a[2] - b[2]);

/** Graph nodes a bot can walk to from the side's HQ (kept for cacheMs). */
function reachableNodes(game, nav, team, base) {
  const cache = cacheOf(REACH, game), now = game.now ?? 0;
  let hit = cache.get(team);
  if (!hit || now - hit.at >= MINE_DEMOLISH.cacheMs || now < hit.at) cache.set(team, hit = { at: now, seen: nav.reachableFrom(base) });
  return hit.seen;
}

/**
 * A floor cell on `spot`'s level to lay it from: walkable straight from a graph
 * node the side's bots can reach (a sluice walkway has no node of its own),
 * with the placement the authority would make still worth it. Returns the cell
 * and where the mine would lie, or null.
 */
function standFor(game, nav, seen, view, spot) {
  const [x, , z] = spot.cell, y = spot.floorY;
  for (const [dx, dz] of STANDS) {
    const cx = x + dx, cz = z + dz;
    if (!game.solidAt(cx, y - 1, cz) || game.solidAt(cx, y, cz) || game.solidAt(cx, y + 1, cz) || game.fluidAt?.(cx, y, cz)) continue;
    const stand = { x: cx + 0.5, y: y + 0.02, z: cz + 0.5 };
    const node = nav.nodeAt(stand, 1);
    if (node < 0 || !seen[node] || !nav.segmentWalkable(nav.nodePoint(node), stand)) continue;
    const placement = placementFrom(game, stand, y + EYE, spot);
    if (placement && mineDamage(view, placement.placed) >= MINE_DEMOLISH.minDamage) return { stand, placed: placement.placed };
  }
  return null;
}

/** Pool units an AT mine lying at `point` takes off the structure. */
export function mineDamage(view, point) {
  return integrityBlastDamage([point.x, point.y, point.z], 'atmine', GRENADE_TYPES.atmine.damageRadius,
    IRON_BRIDGE_RULES, view.supports ?? []).damage;
}

/** Live AT mines laid by `team`'s bots that would wear the structure down. */
function structureMines(game, view, team) {
  const out = [];
  for (const m of game.projectiles?.active?.values?.() ?? []) {
    if (m.type === 'atmine' && m.team === team && m.owner?.bot && mineDamage(view, m) >= MINE_DEMOLISH.minDamage) out.push(m);
  }
  return out;
}

const pouch = p => (ATMINE_SLOT < 0 ? 0 : p.grenades?.[ATMINE_SLOT] ?? 0);
const teamOf = (game, p) => game.mode.teamFor?.(p) ?? p.team;

const STEPS = new WeakMap();
const gaveUp = (game, p, view) => {
  const step = STEPS.get(p);
  return !!step && step.structure === view.id && (game.now ?? 0) < step.barredUntil;
};

/**
 * True while `p` can take part in blowing `view` with mines now: some in the
 * pouch or its own lying there, a step to take (mineDemolishPlan; a bot booked
 * without one would only stand at the standoff) and not just given up.
 */
export function canDemolishWithMines(game, p, view) {
  if (!view || gaveUp(game, p, view)) return false;
  if (!(pouch(p) > 0) && !structureMines(game, view, teamOf(game, p)).some(m => m.ownerId === String(p.id))) return false;
  return !!mineDemolishPlan(game, p, view);
}

/**
 * The time budget of a booked demolisher's current step. A mine laid or gone,
 * or damage on the pool, opens a new one; so does a booking that lapsed. False
 * once the budget ran out (the bot then gives the structure up for giveUpMs).
 */
function inBudget(game, p, view, plan) {
  const now = game.now ?? 0, mark = `${pouch(p)}|${structureMines(game, view, teamOf(game, p)).length}|${view.integrity}`;
  let step = STEPS.get(p);
  if (step?.structure === view.id && now < step.barredUntil) return false;
  if (!step || step.structure !== view.id || step.mark !== mark || now - step.seen > 2000 || now < step.seen) {
    const walk = flat(p, plan.phase === 'lay' ? plan.spot : plan.from) / MINE_DEMOLISH.walkMps * 1000;
    STEPS.set(p, step = { structure: view.id, mark, until: now + walk + MINE_DEMOLISH.stepMs, barredUntil: 0, seen: now });
  }
  step.seen = now;
  if (now <= step.until) return true;
  step.barredUntil = now + MINE_DEMOLISH.giveUpMs;
  return false;
}

/** The placement the authority would make for `p` aiming at floor point `spot` from `at` (eye height over it). */
function placementFrom(game, at, eyeY, spot) {
  const dir = { x: spot.x - at.x, y: spot.floorY - eyeY, z: spot.z - at.z };
  const placed = placeAtMine({ x: at.x, eyeY, z: at.z, dir }, game.solidAt);
  return placed ? { placed, dir } : null;
}

/**
 * A graph node past the blast, off the span, with a clear line to `mine`,
 * tried from the HQ side round and `skip` such nodes further on; or null.
 */
function lineOn(game, nav, seen, view, base, mine, skip = 0) {
  const home = Math.atan2(base.z - mine.z, base.x - mine.x), s = view.span;
  let point = null;
  for (const off of [0, 0.5, -0.5, 1, -1, 1.7, -1.7, Math.PI]) for (const r of [11, 15, 9, 20]) {
    const node = nav.nodeAt({ x: mine.x + Math.cos(home + off) * r, y: mine.y, z: mine.z + Math.sin(home + off) * r }, 1);
    if (node < 0 || !seen[node]) continue;
    const stand = nav.nodePoint(node), d = flat(stand, mine);
    if (d < MINE_DEMOLISH.clear + 0.5 || d > MINE_DEMOLISH.fireMax) continue;
    if (s && stand.x >= s.x0 && stand.x < s.x1 && stand.z >= s.z0 && stand.z < s.z1) continue;
    if (!sees(game, [stand.x, stand.y + EYE, stand.z], mine)) continue;
    point = { x: stand.x, y: stand.y, z: stand.z };
    if (skip-- <= 0) break;
  }
  return point;
}

/**
 * The floor beside a support to mine, with the stand to lay it from: the most
 * damaging one a bot can get to and later shoot at from past the blast (a pit
 * hides its floor), nearest the side's HQ; with mines of the team already
 * lying there, next to the first of them. Or null.
 */
export function mineSpot(game, view, team, lying = []) {
  const nav = surfaceNavigation(game.world), base = game.mapMeta?.conquest?.bases?.[team];
  if (!nav || !base) return null;
  const near = lying[0] ?? null;
  const cache = cacheOf(SPOTS, game), id = `${view.id}|${team}|${near?.id ?? ''}`, now = game.now ?? 0;
  const hit = cache.get(id);
  if (hit && now - hit.at < MINE_DEMOLISH.cacheMs && (!hit.spot || game.solidAt(...hit.spot.cell))) return hit.spot;
  const seen = reachableNodes(game, nav, team, base), candidates = [];
  for (const box of view.supports ?? []) {
    for (let x = box.x0 - 2; x <= box.x1 + 2; x++) for (let z = box.z0 - 2; z <= box.z1 + 2; z++) for (let y = box.y0 - 1; y <= box.y1 + 1; y++) {
      if (!game.solidAt(x, y, z) || game.solidAt(x, y + 1, z) || game.solidAt(x, y + 2, z) || game.fluidAt?.(x, y + 1, z)) continue;
      const spot = { x: x + 0.5, y: y + 1 + AT_MINE_RULES.surfaceOffset, z: z + 0.5, floorY: y + 1, cell: [x, y, z] };
      const damage = mineDamage(view, spot);
      if (damage < MINE_DEMOLISH.minDamage) continue;
      const score = (near && flat(spot, near) <= 2 ? 0 : 10000) + (damage >= 0.9 * IRON_BRIDGE_RULES.supportDamage.atmine ? 0 : 1000) + flat(spot, base);
      candidates.push({ ...spot, damage, score });
    }
  }
  let best = null;
  for (const spot of candidates.sort((a, b) => a.score - b.score)) {
    const lay = standFor(game, nav, seen, view, spot);
    if (lay && lineOn(game, nav, seen, view, base, lay.placed)) { best = { ...spot, stand: lay.stand }; break; }
  }
  cache.set(id, { at: now, spot: best });
  if (cache.size > 48) cache.delete(cache.keys().next().value);
  return best;
}

/** True when the eye at `from` sees the mine's disc. */
function sees(game, eye, mine) {
  const d = [mine.x - eye[0], mine.y + 0.03 - eye[1], mine.z - eye[2]], length = Math.hypot(...d);
  const hit = raycastVoxels(game.solidAt, ...eye, ...d, length);
  return !hit || hit.t > length - 0.25;
}

/** Where to shoot a lying mine from (kept for cacheMs; `entry.turn` skips on to the next spot). */
function firingSpot(game, view, team, mine) {
  const nav = surfaceNavigation(game.world), base = game.mapMeta?.conquest?.bases?.[team];
  if (!nav || !base) return null;
  const cache = cacheOf(FIRE, game), now = game.now ?? 0;
  const entry = cache.get(mine.id);
  if (entry && now - entry.at < MINE_DEMOLISH.cacheMs && now >= entry.at) return entry.point;
  const turn = entry?.turn ?? 0, seen = reachableNodes(game, nav, team, base);
  const point = lineOn(game, nav, seen, view, base, mine, turn);
  cache.set(mine.id, { at: now, point, turn });
  if (cache.size > 48) cache.delete(cache.keys().next().value);
  return point;
}

/**
 * The next step of a mine demolition for `p`: {phase: 'lay', spot, supports}
 * while the lying mines do not cover the pool and it has one to add, else
 * {phase: 'shoot', mine, from} for the nearest lying mine it can get a line
 * on; null when neither.
 */
export function mineDemolishPlan(game, p, view) {
  const team = teamOf(game, p);
  const lying = structureMines(game, view, team), own = lying.filter(m => m.ownerId === String(p.id)).length;
  if (pouch(p) > 0 && own < AT_MINE_RULES.maxPerOwner) {
    const spot = mineSpot(game, view, team, lying);
    const covered = lying.reduce((sum, m) => sum + mineDamage(view, m), 0);
    if (spot && covered < view.integrity * view.pool) return { phase: 'lay', spot, supports: view.supports };
  }
  // HQ side first, whatever the bot's own position: picking the nearest mine flipped the goal as it walked.
  const base = game.mapMeta?.conquest?.bases?.[team] ?? p;
  for (const mine of lying.sort((a, b) => flat(a, base) - flat(b, base))) {
    const from = firingSpot(game, view, team, mine);
    if (from) return { phase: 'shoot', mine, from };
  }
  return null;
}

/** The goal of a booked demolisher without a launcher round (a mine plan on `goal.mine`), or null. */
export function mineDemolishGoal(game, p, task, view) {
  const plan = view && !gaveUp(game, p, view) ? mineDemolishPlan(game, p, view) : null;
  if (!plan || !inBudget(game, p, view, plan)) return null;
  const point = plan.phase === 'lay' ? plan.spot.stand : plan.from;
  return { kind: 'capture', target: null, interact: false, stance: 'attack', point: { ...point }, event: task.id,
    arrive: plan.phase === 'lay' ? 0.4 : 1, lookYaw: bearing(p, plan.phase === 'lay' ? plan.spot : plan.mine), mine: plan };
}

/** BotManager hook, with no enemy in sight: lay the next mine once in reach of the spot. True on the throw tick. */
export function mineLay(game, br, p, goal, inp, now) {
  const plan = goal?.mine;
  if (plan?.phase !== 'lay' || p.vehicleId || !p.grounded || now < (br.mineLayAt ?? 0)) return false;
  const spot = plan.spot;
  if (flat(p, spot) > MINE_DEMOLISH.reach || Math.abs(p.y - spot.floorY) > 1.5) return false;
  const at = { x: p.eyeX ?? p.x, z: p.eyeZ ?? p.z };
  const placement = placementFrom(game, at, p.eyeY ?? p.y + EYE, spot);
  if (!placement || mineDamage({ supports: plan.supports }, placement.placed) < MINE_DEMOLISH.minDamage) return false;
  br.mineLayAt = now + MINE_DEMOLISH.layMs;
  const { x, y, z } = placement.dir;
  Object.assign(inp, { throwGrenade: true, grenadeType: ATMINE_SLOT, grenadeCharge: 0, grenadeCook: 0,
    grenadeAim: { yaw: Math.atan2(-x, -z), pitch: Math.atan2(y, Math.hypot(x, z)) } });
  return true;
}

/**
 * BotManager hook, with nobody to fight: past the blast and with a clear line,
 * shoot the planned mine with a bullet gun. Returns true while engaged; the
 * caller then holds the legs still.
 */
export function mineShoot(game, br, p, goal, inp, now, dtS, ownedSlots, turnRate, pitchTurnRate) {
  const plan = goal?.mine;
  const mine = plan?.phase === 'shoot' && !p.vehicleId ? game.projectiles?.active?.get(plan.mine.id) : null;
  const eye = [p.x, p.eyeY ?? p.y + EYE, p.z];
  const away = mine ? flat(p, mine) : 0;
  const clearLine = !!mine && away >= MINE_DEMOLISH.clear && away <= MINE_DEMOLISH.fireMax && sees(game, eye, mine)
    && [...game.projectiles.active.values()].every(m => m.type !== 'atmine' || m.team !== mine.team || flat(p, m) >= MINE_DEMOLISH.safe);
  // Still walking up to the firing spot with no line yet: nothing to time.
  if (!mine || (!clearLine && flat(p, plan.from) > 1.5)) { br.mineShot = null; return false; }
  if (br.mineShot?.id !== mine.id) br.mineShot = { id: mine.id, since: now };
  else if (now - br.mineShot.since > MINE_DEMOLISH.shootMs) {
    const entry = FIRE.get(game)?.get(mine.id);
    if (entry) { entry.turn++; entry.at = -Infinity; }
    br.mineShot.since = now;
  }
  if (!clearLine) return false;
  const gun = slot => {
    const def = WEAPONS[WEAPON_IDS[slot]];
    return !!def && !def.projectile && def.mode !== 'melee' && (p.mag[slot] > 0 || p.reserve[slot] > 0);
  };
  if (!gun(p.weapon)) {
    const slot = ownedSlots.find(gun);
    if (slot === undefined) return false;
    if (inp.switchTo === undefined) inp.switchTo = slot;
    return true;
  }
  const dx = mine.x - eye[0], dy = mine.y + 0.03 - eye[1], dz = mine.z - eye[2], range = Math.hypot(dx, dz);
  const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, range);
  inp.yaw = br.aim.steer('yaw', p.yaw, yaw, turnRate, dtS);
  inp.pitch = br.aim.steer('pitch', p.pitch, pitch, pitchTurnRate, dtS);
  inp.wantAds = true;
  if (!(p.mag[p.weapon] > 0)) { inp.reload = true; return true; }
  const error = Math.hypot(wrap(inp.yaw - yaw), inp.pitch - pitch);
  inp.wantFire = error < Math.max(0.008, Math.atan(0.15 / Math.max(1, range))) && !p.triggerPrev && !p.reloading;
  return true;
}
