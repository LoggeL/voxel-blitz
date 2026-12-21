// What a soldier does besides shooting: answers the comm rose (CommSystem requests),
// fetches the fallen under a second soldier's cover, looks after hurt and dry
// players, gets its own ammunition, and repairs by hand what the Choir chewed on.
import { DEFENDER_TEAM, INVASION_RULES } from '../../../../../shared/invasion/rules.js';
import { COMM_RESPONDER_ABILITY } from '../../../../../shared/conquest-comms.js';
import { KITS } from '../../../../../shared/conquest-contract.js';
import { KIT_ROLE_RULES } from '../../../../../shared/conquest-kits.js';
import { VEHICLE_RULES, vehicleMaxHp } from '../../../../../shared/vehicles.js';
import { WEAPON_IDS, WEAPONS } from '../../../../../shared/combatmath.js';
import { primaryReserveFraction } from '../../../../../shared/ammo-pouches.js';
import { commGoal } from '../../../../bot-comms.js';
import { YAW_EAST, flat, isHuman, isLauncher } from './rules.js';

const STRUCTURE = 'wall:';
/** Hulls slower than this can be worked on (m/s). */
const PARKED = 1;

export function createJobs(squad) {
  const { policy, engine, rules, positions } = squad;
  /** body id -> { id: medic, until } and bot id -> body id covered, body ids smoked. */
  const revives = new Map(), covers = new Map(), smoked = new Set();
  /** Answered requests: bot id -> { seq, kind, by } (the shape bot-comms.js commGoal reads), and those nobody could take. */
  const calls = new Map(), refused = new Set();
  /** bot id -> { id, kind: 'heal' | 'ammo' } a player or mate looked after unasked. */
  const care = new Map();
  /** bot id -> { x, y, z, reach } of ammunition being fetched; bot id -> since when it has nothing at all. */
  const fetch = new Map(), bare = new Map();
  /** bot id -> { id, x, y, z, hull, hp, restored, pauseUntil, weldAt } */
  const works = new Map();
  const close = [];
  let workAt = 0;

  const abilityOf = p => KITS[squad.kitOf(p)]?.ability ?? null;
  const reserveOf = p => primaryReserveFraction(p, policy.roles?.loadoutOf?.(p));
  const share = s => s.hp / s.maxHp;
  const busy = id => calls.has(id) || covers.has(id) || [...revives.values()].some(r => r.id === id && r.until > engine.now);

  // The commander's face commGoal() expects; Invasion has no BotCommander plan.
  const teamState = { team: DEFENDER_TEAM, commAssign: calls };
  const desk = {
    game: { mode: { policy }, get entities() { return engine.entities; }, get vehicles() { return engine.vehicles; } },
    repairGoal: (p, v) => hullGoal(p, v),
    walkablePoint: at => {
      const y = positions.feetAt(Math.floor(at.x), Math.floor(at.z), Math.floor(at.y + 0.1), 4);
      return y === null ? null : { x: at.x, y: y + 0.02, z: at.z };
    },
  };

  // --- calls --------------------------------------------------------------------

  function answerCalls(bots) {
    const requests = policy.comms?.list(DEFENDER_TEAM) ?? [];
    const bySeq = new Map(requests.map(r => [r.seq, r]));
    for (const [id, call] of calls) if (!bySeq.has(call.seq) || engine.entities.get(id)?.state !== 'alive') calls.delete(id);
    for (const seq of refused) if (!bySeq.has(seq)) refused.delete(seq);
    for (const r of requests) {
      if (r.kind === 'ride' || refused.has(r.seq) || [...calls.values()].some(c => c.seq === r.seq)) continue;
      const at = policy.comms.position(r);
      if (!at) continue;
      const want = COMM_RESPONDER_ABILITY[r.kind];
      let best = null, bestD = isHuman(engine.entities.get(r.by)) ? rules.callRange : rules.careRange;
      for (const p of bots) {
        const id = String(p.id);
        if (id === r.by || p.vehicleId || calls.has(id) || abilityOf(p) !== want) continue;
        const d = flat(p, at) + (revives.size && [...revives.values()].some(x => x.id === id) ? 40 : 0);
        if (d < bestD) { bestD = d; best = p; }
      }
      if (best) {
        if (r.kind !== 'repair') care.set(String(best.id), r.by);
        calls.set(String(best.id), { seq: r.seq, kind: r.kind, by: r.by, vehicleId: r.vehicleId });
        policy.comms.answer(r.seq, best.id);
        continue;
      }
      // Nobody of that trade is near: say so instead of leaving the player waiting.
      refused.add(r.seq);
      const near = bots.filter(p => flat(p, at) < 90).sort((a, b) => flat(a, at) - flat(b, at))[0];
      if (near && isHuman(engine.entities.get(r.by))) squad.voice.say(near, `none.${r.kind}`, { to: r.by });
    }
  }

  function callGoal(p, now) {
    const call = calls.get(String(p.id));
    if (!call) return null;
    let goal;
    if (call.vehicleId?.startsWith(STRUCTURE)) {
      const s = policy.structures.get(call.vehicleId.slice(STRUCTURE.length));
      goal = s ? workGoal(p, startWork(p, s)) : null;
    } else goal = commGoal(desk, p, squad.kitOf(p), teamState, now);
    if (!goal) return null;
    // On the way to a player there are no duels.
    if (!goal.support && goal.point && flat(p, goal.point) > (goal.arrive ?? 2)) { goal.fallback = true; goal.run = squad.mayRun(p, goal.point); }
    return goal;
  }

  // --- the fallen -----------------------------------------------------------------

  const unitsAt = (at, r) => { close.length = 0; return policy.units.grid.query(at.x, at.z, r, close).length; };

  function reviveGoal(p, now) {
    const roles = policy.roles, id = String(p.id);
    if (!roles?.downedBodies || abilityOf(p) !== 'revive') return null;
    let best = null, bestScore = Infinity;
    const home = squad.anchorOf(p);
    for (const body of roles.downedBodies(DEFENDER_TEAM) ?? []) {
      const bodyId = String(body.id);
      if (bodyId === id || !(body.until > now + 1500)) continue;
      const player = engine.entities.get(body.id)?.bot === false;
      // Not off the line for it, and not back east into a lost one. A player is worth a longer walk.
      if (home && flat(body, home) > (player ? rules.revivePlayerLeash : rules.reviveLeash)) continue;
      const claim = revives.get(bodyId);
      if (claim && claim.id !== id && claim.until > now) continue;
      const d = flat(body, p), score = d * (player ? 0.35 : 1);
      if (d >= (player ? rules.revivePlayerRange : rules.reviveRange) || score >= bestScore) continue;
      const covered = [...covers.values()].includes(bodyId);
      if (unitsAt(body, 6) > (player ? (covered ? rules.reviveCrowdCovered : rules.reviveCrowd) : 2)) continue;
      best = body; bestScore = score;
    }
    if (!best) return null;
    const bestId = String(best.id), player = isHuman(engine.entities.get(best.id));
    if (revives.get(bestId)?.id !== id && player) {
      const request = policy.comms?.requests.get(bestId);
      if (request?.kind === 'medic') policy.comms.answer(request.seq, id);
      else squad.voice.say(p, 'coming', { to: bestId });
    }
    revives.set(bestId, { id, until: now + 1500 });
    const point = { x: best.x, y: best.y, z: best.z };
    return { kind: 'revive', target: point, point, interact: false, role: 'support', arrive: 0.9,
      run: squad.mayRun(p, point),
      support: { type: 'support', support: 'revive', targetId: bestId },
      reach: 1.8, reach3: KIT_ROLE_RULES.reviveRange - 0.3 };
  }

  /** A second soldier goes with the medic who fetches a player, or anyone from under the Choir's guns. */
  function planCover(bots, now) {
    for (const [id, body] of covers) if (!(revives.get(body)?.until > now) || engine.entities.get(id)?.state !== 'alive') covers.delete(id);
    for (const [body, row] of revives) {
      if (row.until <= now) { revives.delete(body); smoked.delete(body); continue; }
      if ([...covers.values()].includes(body)) continue;
      const at = policy.roles.downedBodies(DEFENDER_TEAM)?.find(b => String(b.id) === body);
      if (!at || (!isHuman(engine.entities.get(body)) && unitsAt(at, 25) < 2)) continue;
      let best = null, bestD = 40;
      for (const p of bots) {
        const id = String(p.id);
        if (id === row.id || busy(id) || p.hp <= rules.holdHp || abilityOf(p) === 'revive') continue;
        const d = flat(p, at);
        if (d < bestD) { bestD = d; best = id; }
      }
      if (best) covers.set(best, body);
    }
  }

  function coverGoal(p) {
    const body = covers.get(String(p.id));
    const at = body && policy.roles.downedBodies(DEFENDER_TEAM)?.find(b => String(b.id) === body);
    if (!at) return null;
    // Between the body and the Choir, a step to the side of the medic's walk.
    const side = p.z >= at.z ? 2.2 : -2.2;
    const point = desk.walkablePoint({ x: at.x + 1.8, y: at.y, z: at.z + side }) ?? { x: at.x, y: at.y, z: at.z + side };
    return { kind: 'defend', stance: 'defend', interact: false, target: { id: `cover:${body}`, ...point }, point, arrive: 1.6,
      lookYaw: YAW_EAST, run: squad.mayRun(p, point), ...(flat(p, point) > 1.6 ? { fallback: true } : {}) };
  }

  // --- looking after players and mates -----------------------------------------------

  function planCare(bots) {
    const prior = new Map(care);
    care.clear();
    const taken = new Set([...calls.values()].map(c => c.by));
    for (const p of bots) {
      const ability = abilityOf(p), id = String(p.id);
      if (calls.has(id) && prior.has(id)) { care.set(id, prior.get(id)); continue; }
      if ((ability !== 'revive' && ability !== 'resupply') || busy(id) || squad.orders.spotOf(id)) continue;
      const home = squad.anchorOf(p) ?? p;
      let best = null, bestScore = Infinity;
      for (const e of engine.entities.values()) {
        const eid = String(e.id);
        if (e === p || e.state !== 'alive' || e.npcRole || e.vehicleId || taken.has(eid)) continue;
        // Started, it is finished.
        const on = prior.get(id) === eid;
        const need = ability === 'revive' ? e.hp / (e.maxHp || 100) < (on ? 0.95 : rules.healAt) : reserveOf(e) < (on ? 0.8 : rules.ammoAt);
        const reach = isHuman(e) ? rules.careRange : 20;
        if (!need || flat(e, home) > reach || Math.abs(e.y - p.y) > 8) continue;
        const score = flat(e, p) * (isHuman(e) ? 0.4 : 1) * (on ? 0.5 : 1);
        if (score < bestScore) { bestScore = score; best = eid; }
      }
      if (best) { care.set(id, best); taken.add(best); }
    }
  }

  function careGoal(p) {
    const e = care.size ? engine.entities.get(care.get(String(p.id))) : null;
    if (e?.state !== 'alive') return null;
    const d = flat(p, e), dist = 3;
    const point = d <= dist + 1 ? { x: p.x, y: p.y, z: p.z }
      : { x: e.x + (p.x - e.x) / d * dist, y: e.y, z: e.z + (p.z - e.z) / d * dist };
    return { kind: 'heal', target: point, point, interact: false, role: 'support', arrive: 1.5, healId: String(e.id),
      ...(d > dist + 2 ? { fallback: true } : {}) };
  }

  // --- ammunition ----------------------------------------------------------------------

  function planAmmo(p, now) {
    const id = String(p.id);
    const armed = WEAPON_IDS.some((w, slot) => p.owned?.includes?.(w) && !isLauncher(slot) && WEAPONS[w].mode !== 'melee' && WEAPONS[w].projectile !== 'stinger'
      && (p.mag[slot] > 0 || p.reserve[slot] > 0));
    if (armed) bare.delete(id);
    else if (!bare.has(id)) bare.set(id, now);
    else if (now - bare.get(id) > rules.bareMs) {
      bare.delete(id);
      const slot = primarySlot(p);
      if (slot >= 0) p.reserve[slot] = Math.max(p.reserve[slot], 1); // reserves count magazines
    }
    const left = reserveOf(p), going = fetch.get(id);
    if (left >= (going ? 0.8 : rules.dryAt) || (going && now > going.until)) { fetch.delete(id); return; }
    if (going && now < going.checkAt) return;
    const post = policy.lines.frontLine()?.def.post;
    let best = null, bestD = rules.dryRange;
    const offer = (x, y, z, reach) => {
      const d = Math.hypot(x - p.x, z - p.z);
      // Not east past the wall for a magazine.
      if (d < bestD && Math.abs(y - p.y) < 9 && !(post && x > post.x + 45)) { bestD = d; best = { x, y, z, reach }; }
    };
    for (const s of policy.structures.list()) if (s.kind === 'ammo' && s.stage < 3 && !s.building) offer(s.bounds.x0 - 0.9, s.y, s.z + 0.5, 1.2);
    for (const c of policy.supplyCrates?.crates.values() ?? []) if (c.kind === 'ammocrate') offer(c.x, c.y, c.z, 2);
    for (const c of policy.pickups?.near(p, 25) ?? []) if (now >= c.armedAt) offer(c.x, c.y, c.z, 0.5);
    for (const e of engine.entities.values()) if (e !== p && e.state === 'alive' && !e.vehicleId && !e.npcRole && abilityOf(e) === 'resupply') offer(e.x, e.y, e.z, 4);
    if (!best) { fetch.delete(id); return; }
    if (!going) squad.voice.say(p, 'dry', { every: 90000 });
    fetch.set(id, { ...best, checkAt: now + 1000, until: going?.until ?? now + 25000 });
  }

  function primarySlot(p) {
    let best = -1;
    WEAPON_IDS.forEach((w, slot) => {
      const def = WEAPONS[w];
      if (!p.owned?.includes?.(w) || isLauncher(slot) || def.mode === 'melee' || def.projectile === 'stinger') return;
      if (best < 0 || (def.magSize | 0) > (WEAPONS[WEAPON_IDS[best]].magSize | 0)) best = slot;
    });
    return best;
  }

  function ammoGoal(p) {
    const at = fetch.get(String(p.id));
    if (!at) return null;
    const point = { x: at.x, y: at.y, z: at.z };
    return { kind: 'restock', target: point, point, interact: false, role: 'support', arrive: at.reach, lookYaw: YAW_EAST,
      ...(flat(p, point) > at.reach ? { fallback: true } : {}) };
  }

  // --- repairs --------------------------------------------------------------------------

  const damagedHull = v => v.hp > 0 && v.team === DEFENDER_TEAM && v.hp < (vehicleMaxHp(v.type) || v.maxHp || 0) * 0.98
    && Math.hypot(v.vx || 0, v.vz || 0) < PARKED && v.grounded !== false;

  function hullGoal(p, v) {
    const r = (VEHICLE_RULES[v.type]?.radius ?? 2.5) + 1, d = flat(p, v) || 1;
    const at = { x: v.x + (p.x - v.x) / d * r, y: v.y, z: v.z + (p.z - v.z) / d * r };
    const point = desk.walkablePoint(at) ?? { ...at, y: p.y };
    return { kind: 'repair', target: { x: v.x, y: v.y, z: v.z, id: v.id }, interact: false, role: 'support', point, arrive: 1.2,
      support: { type: 'support', support: 'repair', targetId: String(v.id) }, reach: 3.2 };
  }

  /** Where to stand at a structure: its west side, in the wall's own cover. */
  function standAt(p, s) {
    const b = s.bounds, z = Math.max(b.z0 + 0.5, Math.min(b.z1 - 0.5, p.z));
    for (const [x, at] of [[b.x0 - 1.3, z], [b.x0 - 1.3, (b.z0 + b.z1) / 2], [b.x0 - 2.2, z], [(b.x0 + b.x1) / 2, b.z0 - 1.3], [(b.x0 + b.x1) / 2, b.z1 + 1.3]]) {
      const y = positions.feetAt(Math.floor(x), Math.floor(at), s.y, 4);
      if (y !== null) return { x, y: y + 0.02, z: at };
    }
    return null;
  }

  function startWork(p, s) {
    const id = String(p.id), prior = works.get(id);
    if (prior?.id === s.id) return prior;
    const at = standAt(p, s);
    if (!at) return null;
    const work = { id: s.id, ...at, hp: s.hp, restored: 0, pauseUntil: 0, weldAt: 0 };
    works.set(id, work);
    return work;
  }

  function planRepairs(bots, now, line) {
    for (const [id, work] of works) {
      const s = policy.structures.get(work.id);
      if (engine.entities.get(id)?.state !== 'alive' || (work.hull ? !damagedHull(engine.vehicles?.vehicles?.get(work.hull) ?? { hp: 0 }) : !s || share(s) >= 1)) works.delete(id);
    }
    const build = policy.waves.phase === 'build', ends = policy.waves.phaseEndsAt - now;
    const post = line.def.post, limit = build ? 0.97 : rules.repairAssaultAt;
    // Errands end before the wave: nothing new, and nothing far from the line.
    const soon = build && ends < rules.gatherMs;
    for (const p of bots) {
      const id = String(p.id);
      if (abilityOf(p) !== 'repair') continue;
      if (busy(id) || squad.inRing(id) || squad.orders.spotOf(id)) { if (!calls.has(id)) works.delete(id); continue; }
      const work = works.get(id);
      if (work) {
        // Shot away under his hands, or the wave is about to start: back to the rifle.
        if (soon && flat(p, work) > 6) works.delete(id);
        if (!build && !work.hull && unitsAt(work, rules.repairClear) > 2) works.delete(id);
        continue;
      }
      if (soon || works.size >= rules.repairers) continue;
      let best = null, bestScore = 0;
      for (const s of policy.structures.list()) {
        if (s.building || s.stage >= 3 || share(s) >= limit || (s.kind === 'traps' && !build)) continue;
        if (flat(s, p) > rules.repairRange || (s.line !== line.n && flat(s, post) > 60)) continue;
        if ([...works.values()].some(w => w.id === s.id)) continue;
        if (!build && unitsAt(s, rules.repairClear) > 0) continue;
        const gun = s.kind === 'mgturret' || s.kind === 'atturret' || s.kind === 'railgun';
        const score = (1.1 - share(s)) * (gun ? 2 : 1) / (12 + flat(s, p));
        if (score > bestScore) { bestScore = score; best = s; }
      }
      if (best) { if (startWork(p, best)) positions.release(id); continue; }
      if (!build) continue;
      for (const v of engine.vehicles?.vehicles?.values() ?? []) {
        if (!damagedHull(v) || flat(v, p) > rules.repairRange || [...works.values()].some(w => w.hull === v.id)) continue;
        works.set(id, { hull: v.id, x: v.x, y: v.y, z: v.z });
        positions.release(id);
        break;
      }
    }
  }

  function workGoal(p, work) {
    if (!work) return null;
    if (work.hull) {
      const v = engine.vehicles?.vehicles?.get(work.hull);
      return v ? hullGoal(p, v) : null;
    }
    const s = policy.structures.get(work.id);
    if (!s) return null;
    const point = { x: work.x, y: work.y, z: work.z };
    const at = { x: (s.bounds.x0 + s.bounds.x1) / 2, z: (s.bounds.z0 + s.bounds.z1) / 2 };
    return { kind: 'repair', stance: 'defend', target: { id: `work:${s.id}`, ...point }, point, interact: false, role: 'support', arrive: 0.9, crouch: true,
      lookYaw: Math.atan2(-(at.x - p.x), -(at.z - p.z)), ...(flat(p, point) > 0.9 ? { fallback: true } : {}) };
  }

  /** The hammering itself, once per squad plan. Free for the team's supply, at repairBuild / repairAssault supply worth a second. */
  function work(now) {
    const seconds = Math.min(1, (now - workAt) / 1000);
    workAt = now;
    if (!works.size) return;
    const build = policy.waves.phase === 'build', rate = build ? rules.repairBuild : rules.repairAssault;
    for (const [id, job] of works) {
      if (job.hull) continue;
      const p = engine.entities.get(id), s = policy.structures.get(job.id);
      if (!p || !s || s.building) continue;
      if (s.hp < job.hp - 1) job.pauseUntil = now + rules.repairPauseMs;
      job.hp = s.hp;
      if (now < job.pauseUntil || p.input?.wantFire || !atWork(p, s)) continue;
      const perSupply = s.maxHp / Math.max(1, s.def.cost * INVASION_RULES.repairCostScale);
      const got = policy.structures.repair(s.id, Math.min(rate * perSupply, s.maxHp * rules.repairCap) * seconds, p);
      if (!policy.structures.get(s.id)) { works.delete(id); continue; }
      job.hp = s.hp; job.restored += got;
      if (now >= job.weldAt) {
        job.weldAt = now + 500;
        const b = s.bounds, r = v => Math.round(v * 10) / 10;
        policy.fx.push(['weld', r(Math.max(b.x0, Math.min(b.x1, p.x))), r(p.y + 0.9), r(Math.max(b.z0, Math.min(b.z1, p.z))), id]);
      }
      if (s.hp >= s.maxHp) {
        if (job.restored > s.maxHp * 0.35) squad.voice.say(p, 'patched');
        works.delete(id);
      }
    }
  }

  const atWork = (p, s) => {
    const b = s.bounds;
    return Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.z0 - p.z, 0, p.z - b.z1)) <= rules.repairReach && Math.abs(p.y - s.y) < 5;
  };

  return {
    reviveGoal, coverGoal, callGoal, careGoal, ammoGoal,
    repairGoal: p => workGoal(p, works.get(String(p.id))),
    plan(bots, now, line) {
      answerCalls(bots);
      planCover(bots, now);
      planCare(bots);
      for (const p of bots) planAmmo(p, now);
      planRepairs(bots, now, line);
      work(now);
    },
    /** Hammering right now: such a soldier looks up only for what is close. */
    working(id) {
      const job = works.size ? works.get(String(id)) : null;
      if (!job || job.hull) return false;
      const p = engine.entities.get(String(id));
      return !!p && flat(p, job) < 2;
    },
    /** On a revive, its cover or a player's call: an order for the nearest half passes him by. */
    saving: id => busy(String(id)),
    onErrand: id => calls.has(id) || covers.has(id) || care.has(id) || fetch.has(id) || works.has(id),
    /** Where the medic should put smoke: over a fallen player with machines around him, once. */
    smokeFor(p) {
      const id = String(p.id);
      for (const [body, row] of revives) {
        if (row.id !== id || row.until <= engine.now || smoked.has(body) || !isHuman(engine.entities.get(body))) continue;
        const at = policy.roles.downedBodies(DEFENDER_TEAM)?.find(b => String(b.id) === body);
        const d = at ? flat(at, p) : 0;
        if (d < 6 || d > 26 || unitsAt(at, 24) < 2) continue;
        smoked.add(body);
        return { x: at.x + 3, y: at.y, z: at.z };
      }
      return null;
    },
    /** NEED REPAIR near no hull: the most damaged structure close by, as the `vehicleId` of the request. */
    repairTarget(p) {
      let best = null, bestScore = 0;
      for (const s of policy.structures.near(p.x, p.z, 18)) {
        if (s.building || s.stage >= 3 || share(s) >= 0.98) continue;
        const score = (1.05 - share(s)) / (4 + flat(s, p));
        if (score > bestScore) { bestScore = score; best = s; }
      }
      return best ? STRUCTURE + best.id : null;
    },
    /** A structure named by a repair request: { x, y, z, done }, or null for anything else. */
    structureOf(ref) {
      if (typeof ref !== 'string' || !ref.startsWith(STRUCTURE)) return null;
      const s = policy.structures.get(ref.slice(STRUCTURE.length));
      return s ? { x: (s.bounds.x0 + s.bounds.x1) / 2, y: s.y, z: (s.bounds.z0 + s.bounds.z1) / 2, done: s.hp >= s.maxHp } : { done: true };
    },
    clearRevives() { revives.clear(); covers.clear(); works.clear(); fetch.clear(); },
    reset() {
      for (const map of [revives, covers, smoked, calls, refused, care, fetch, bare, works]) map.clear();
      workAt = 0;
    },
  };
}
