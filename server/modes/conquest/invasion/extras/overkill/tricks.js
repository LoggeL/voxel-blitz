// What the machines died of, read as tricks. Everything here comes from the damage pipeline (units/system.js lastHit,
// the kill's weapon key) and from where the soldier stood; what cannot be told apart for certain is no trick.
import { OVERKILL, TRICKS, TRICK_INDEX } from '../../../../../../shared/invasion/extras/overkill.js';
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { WEAPONS } from '../../../../../../shared/combatmath.js';
import { nearestCombatPoint } from '../../../../../../shared/player-hitboxes.js';
import { STRUCTURE_WEAPONS } from '../../units/body.js';

const R = OVERKILL;
/** Built defences and the sentry pod do their own shooting. */
export const DEFENCE = new Set([...STRUCTURE_WEAPONS, 'sentry']);
/** Support calls, by kill key (support/blast.js). */
export const CALLS = new Set(['airstrike', 'orbital', 'napalm', 'emp']);
/** What takes machines away without anybody pulling a trigger (setpieces/). */
const WATER = new Set(['flood', 'demolition']);
/** Nobody issued these against aircraft. */
const NOT_FOR_FLYERS = new Set(['tankAP', 'tankHE', 'tankRail', 'frag', 'limpet', 'pulse', 'molotov', 'atmine', 'claymore', 'rocket', 'archer',
  'glaive', 'knife', 'bubble', 'quarry', 'flamethrower', 'mortarHE', 'artyRocket', 'artyBomblet', 'jetBomb', 'fpv', 'collapse']);
/** Thrown, lobbed or flown in one piece. */
const ONE_PIECE = new Set(['tankAP', 'tankHE', 'frag', 'limpet', 'pulse', 'rocket', 'archer', 'thunderbolt', 'mortarHE', 'artyRocket', 'towMissile', 'fpv']);
/** One shot that goes through bodies. */
const PIERCING = new Set(['tankRail', ...Object.values(WEAPONS).filter(w => w.pierce?.players > 1).map(w => w.id)]);

const isBig = def => def.boss || def.armor === 'heavy' || def.armor === 'siege';
const allPartsLost = u => u.hpZones.length >= 2 && u.hpZones.every((_, i) => (u.parts >> i) & 1);
const steps = id => TRICKS[TRICK_INDEX[id]].steps;

/**
 * True when this blast went off on an open weak point of a machine with more than light plating, and hurt.
 * Asked before the damage is applied, while the pose is still the one that was hit.
 */
export function isHoleInOne(u, info, value) {
  if (!info.explosive || !info.point || !info.zone || u.def.armor === 'light' || !ONE_PIECE.has(info.key)) return false;
  const bit = u.hpZones.findIndex(z => z.id === info.zone);
  if (bit >= 0 && (u.parts >> bit) & 1) return false;
  const open = u.def.zones.some(z => z.id === info.zone && z.weak && (!z.states || z.states.includes(info.state))
    && (!z.requires || z.requires.every(id => u.api.partLost(u, id))));
  if (!open || value < Math.min(u.hp, u.maxHp * R.holeShare)) return false;
  const contact = nearestCombatPoint([info.point.x, info.point.y, info.point.z], u.body);
  return contact?.zone === info.zone && contact.distance <= R.holeM;
}

/** One death as the reader below wants it. Taken when the unit dies: its pose and its killer's are of that moment. */
export function recordKill(u, soldier, weapon, { now, hurtAt }) {
  const hit = u.lastHit, def = u.def;
  // The kill's weapon is the feed's; the hit knows better which shell of a tank, or whose blast it was.
  const key = hit?.weapon === weapon ? hit.key ?? weapon : weapon, cls = hit?.cls ?? null, choir = /^choir_/.test(key);
  // It fell for a while after the last hit: a wreck that came down. Where its killer stands by now says nothing.
  const crashed = def.nav === 'air' && now - hurtAt > 120;
  const dead = soldier.state !== 'alive', seated = !!soldier.vehicleId;
  return {
    u, def, key, cls, choir, crashed, dead, seated,
    own: !choir && !DEFENCE.has(key) && !CALLS.has(key),
    point: hit?.point ?? null, state: hit?.state, explosive: !!hit?.explosive,
    air: def.nav === 'air' && !def.static,
    stripped: def.nav !== 'air' && allPartsLost(u),
    hp: soldier.hp, distance: Math.hypot(u.x - soldier.x, u.y - soldier.y, u.z - soldier.z),
    falling: !dead && !seated && !soldier.grounded && !soldier.vault && (soldier.vy <= -R.diveSpeed || soldier.chute > 0),
  };
}

/** A trick that grows with every unit: { n, worth } while the run lasts, and whether this reached the next step. */
function grow(meter, id, kills, windowMs, now) {
  let run = meter.runs.get(id);
  if (!run || now - run.at > windowMs) meter.runs.set(id, run = { n: 0, worth: 0, step: 0, at: now });
  run.at = now;
  run.n += kills.length;
  for (const k of kills) run.worth += k.worth;
  let reached = false;
  while (run.step < steps(id).length && run.n >= steps(id)[run.step]) { run.step++; reached = true; }
  return reached ? { id, n: run.n, worth: run.worth, more: run.step > 1 } : null;
}

/** One blast after the other, each set off by the last: counts the blasts that killed something. */
function domino(meter, kills, now) {
  let run = meter.domino;
  if (!run || now - run.at > R.dominoMs) run = meter.domino = { at: -Infinity, n: 0, worth: 0, step: 0, x: 0, z: 0 };
  let reached = false;
  for (const k of kills) {
    run.worth += k.worth;
    if (!k.point) continue;
    // Several machines in the same blast are one stone.
    if (now - run.at < 60 && Math.hypot(k.point.x - run.x, k.point.z - run.z) < 1) continue;
    Object.assign(run, { at: now, x: k.point.x, z: k.point.z });
    run.n++;
    if (run.step < steps('domino').length && run.n >= steps('domino')[run.step]) { run.step++; reached = true; }
  }
  return reached ? { id: 'domino', n: run.n, worth: run.worth, more: run.step > 1 } : null;
}

/** Four different weapons within one breath. */
function toolbox(meter, kills, now) {
  for (const k of kills) if (k.own || k.key === 'vehicle') meter.tools.set(k.key, now);
  for (const [key, at] of meter.tools) if (now - at > R.toolboxMs) meter.tools.delete(key);
  if (meter.tools.size < R.toolbox) return null;
  meter.tools.clear();
  return { id: 'toolbox', n: 0, worth: kills.reduce((sum, k) => sum + k.worth, 0) * 2 };
}

/** The tricks in what one soldier killed this tick: [{ id, n, worth, more }], worth = what the machines paid. */
export function readTricks(meter, kills, now) {
  const out = [], one = (id, k, n = 0) => { if (!out.some(t => t.id === id)) out.push({ id, n, worth: k.worth }); };
  const many = (id, list, windowMs) => { const t = list.length ? grow(meter, id, list, windowMs, now) : null; if (t) out.push(t); };
  for (const k of kills) {
    if (k.crashed) {
      const under = kills.filter(o => o !== k && o.choir && o.point && Math.hypot(o.point.x - k.u.x, o.point.z - k.u.z) <= R.deliveryM);
      if (under.length) out.push({ id: 'delivery', n: under.length, worth: k.worth + under.reduce((sum, o) => sum + o.worth, 0) });
      for (const o of under) o.taken = true;
    }
  }
  for (const k of kills) {
    if (k.choir && !k.taken) one(k.key === 'choir_arc' ? 'lightning' : 'sender', k);
    if (k.air && NOT_FOR_FLYERS.has(k.key)) one('skeet', k);
    if (k.stripped && k.own) one('leftovers', k);
    if (WEAPONS[k.key]?.mode === 'melee' && isBig(k.def)) one('opener', k);
    if (k.state === UNIT_STATE.WINDUP && isBig(k.def) && (k.own || k.key === 'vehicle')) one('cutshort', k);
    if (!k.own || k.crashed) continue;
    if (k.falling) one('highdive', k);
    if (k.dead) one('gravedigger', k);
    else if (!k.seated && k.hp > 0 && k.hp <= R.shaveHp) one('shave', k);
    if (!k.seated && !k.explosive && k.distance >= R.farM && WEAPONS[k.key] && WEAPONS[k.key].mode !== 'melee') one('distance', k);
  }
  many('bowling', kills.filter(k => k.key === 'vehicle' && k.cls === 'collision'), R.bowlMs);
  many('timber', kills.filter(k => k.key === 'collapse'), R.collapseMs);
  // One blast, one shot: everything of the same kind in the same tick.
  for (const key of new Set(kills.map(k => k.key))) {
    const same = kills.filter(k => k.key === key && !DEFENCE.has(key) && !CALLS.has(key));
    if (PIERCING.has(key)) { if (same.length >= steps('needlework')[0]) many('needlework', same, 50); }
    else if (same.length >= steps('congregation')[0] && same.every(k => k.explosive && !k.crashed)) many('congregation', same, 50);
  }
  const chain = domino(meter, kills.filter(k => k.choir), now), tools = toolbox(meter, kills, now);
  if (chain) out.push(chain);
  if (tools) out.push(tools);
  return out;
}

/** Machines a soldier had wounded and the water finished. */
export const isWater = weapon => WATER.has(weapon);
