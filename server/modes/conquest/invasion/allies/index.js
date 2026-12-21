// Allied soldier bots of an Invasion match (docs/pve-invasion.md): one squad with a
// plan. This file composes it and decides who goes where; the parts are
//   rules.js      ALLY_RULES (every tuning value), gun handling, threat tables
//   targeting.js  whom to shoot and with what: line of sight, fire plan, rockets
//   positions.js  firing positions of the front line, guards behind a breach
//   survival.js   out of shell rings and charge lanes, giving ground to melee units
//   jobs.js       calls, revives under cover, care, ammunition, hand repairs
//   orders.js     Y pings, ORDER and FOLLOW ME from the players
//   grenades.js   frags into a crowd, smoke over a fallen player
//   voice.js      the radio lines
// server/bots.js, server/bot-vehicle-combat.js and comms.js call in through their
// Invasion branches; goals have the shape of server/bots.js.
import { DEFENDER_TEAM } from '../../../../../shared/invasion/rules.js';
import { isUnitId } from '../../../../../shared/invasion/wire.js';
import { ALLY_RULES, YAW_EAST, allyProfile, flat, hashOf, isHuman, isLauncher } from './rules.js';
import { WEAPON_IDS } from '../../../../../shared/combatmath.js';
import { createTargeting } from './targeting.js';
import { createPositions } from './positions.js';
import { createSurvival } from './survival.js';
import { createJobs } from './jobs.js';
import { createOrders } from './orders.js';
import { createGrenades } from './grenades.js';
import { createVoice } from './voice.js';

export { ALLY_RULES, YAW_EAST, allyProfile } from './rules.js';
export { threatScore } from './targeting.js';

export function createAllies(policy) {
  const engine = policy.engine, rules = ALLY_RULES;
  let planAt = -Infinity, front = null, task = 'hold', taskLine = null;
  /** Bots sent into the ring of a post that is being taken. */
  const ring = new Set();
  /** bot id -> { id: the player's id, side: -1 | 1 } */
  const escorts = new Map();
  /** After a lost line: { startedAt, until, seen }, or null. */
  let retreat = null, lostAt = -Infinity;
  /** bot id -> { at, cap, slot, lives }: rockets coming back. */
  const stores = new Map();
  let ranks = new Map();
  const close = [];

  const squad = { policy, engine, rules, solid: (x, y, z) => engine.solidAt(x, y, z),
    kitOf: p => policy.roles?.kitOf?.(p) ?? null, anchorOf, inRing: id => ring.has(String(id)) };
  const voice = squad.voice = createVoice(squad);
  const positions = squad.positions = createPositions(squad);
  const targeting = squad.targeting = createTargeting(squad);
  const survival = squad.survival = createSurvival(squad);
  const orders = squad.orders = createOrders(squad);
  const jobs = squad.jobs = createJobs(squad);
  const grenades = squad.grenades = createGrenades(squad);

  /** Deploy choice of a (re)spawning bot: the front line's deploy points (the policy's HQ pool) and the kit of its place in the squad. */
  const deployDirector = {
    deployFor(entity) {
      const bots = [];
      for (const e of engine.entities.values()) if (e.bot && !e.npcRole) bots.push(String(e.id));
      bots.sort();
      const kit = rules.kits[Math.max(0, bots.indexOf(String(entity.id))) % rules.kits.length];
      return { ...policy.deploy._frontlineChoice(entity), spawn: 'hq', kit, variant: 0, gadget: 0 };
    },
  };
  policy.director = deployDirector;

  /** What a soldier is holding: `{ x, z, leash }`, its ordered place, its firing position or the post it was called into. */
  function anchorOf(p) {
    const id = String(p.id), line = policy.lines.frontLine();
    let post = task === 'retake' ? taskLine : task === 'ring' && ring.has(id) ? line : null;
    if (!post) {
      const ordered = orders.spotOf(id);
      if (ordered) return { x: ordered.x, z: ordered.z, leash: ordered.follow ? 9 : rules.leash };
      const beside = escortPoint(p);
      if (beside) return { x: beside.x, z: beside.z, leash: 9 };
      const slot = positions.slotOf(id);
      if (slot) return { x: slot.x, z: slot.z, leash: rules.leash };
      post = line;
    }
    const at = post?.def.post;
    return at ? { x: at.x, z: at.z, leash: (at.radius ?? 12) - 2.5 } : null;
  }

  // --- the squad plan ------------------------------------------------------

  function muster(line, bots) {
    if (task !== 'ring') { ring.clear(); return; }
    const post = line.def.post, all = line.capture >= rules.ringAllAt;
    // Told to be elsewhere by a player, a soldier stays there until the post is about to fall.
    const near = bots.filter(p => flat(p, post) < rules.ringReach && (all || !orders.spotOf(p.id)));
    const want = all ? near.length : Math.max(2, Math.ceil(bots.length / 2));
    const ids = new Set(near.map(p => String(p.id)));
    for (const id of ring) if (!ids.has(id)) ring.delete(id);
    near.sort((a, b) => flat(a, post) - flat(b, post));
    for (const p of near) {
      if (ring.size >= want) break;
      ring.add(String(p.id));
    }
  }

  /** Half the squad goes along with a player who leaves the post, unless he took command himself. */
  function assignEscorts(line, bots) {
    const post = line.def.post, players = [];
    for (const e of engine.entities.values()) {
      if (e.bot || e.npcRole || e.state !== 'alive' || e.vehicleId) continue;
      const off = flat(e, post), followed = [...escorts.values()].some(row => row.id === String(e.id));
      if (off > rules.escortFrom - (followed ? 6 : 0) && off < rules.escortTo) players.push(e);
    }
    const free = new Map();
    for (const p of bots) if (!ring.has(String(p.id)) && !orders.spotOf(p.id)) free.set(String(p.id), p);
    const want = task === 'retake' || !players.length ? 0 : Math.min(free.size, Math.ceil(bots.length / 2));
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
      positions.release(best);
    }
  }

  /** Where an escorting soldier wants to stand: behind and beside its player, or null. */
  function escortPoint(p) {
    const row = escorts.get(String(p.id));
    const who = row && engine.entities.get(row.id);
    if (!who || who.state !== 'alive') return null;
    return { x: who.x - rules.escortBack, y: who.y, z: who.z + row.side * rules.escortSide, player: row.id };
  }

  function resupply(p, now) {
    if (!p.owned) return;
    const id = String(p.id);
    let row = stores.get(id);
    if (!row || row.lives !== p.lives) {
      row = { lives: p.lives, at: now, cap: null, slot: WEAPON_IDS.findIndex((w, slot) => isLauncher(slot) && p.owned.includes(w)) };
      if (row.slot >= 0) row.cap = p.reserve[row.slot];
      stores.set(id, row);
    }
    grenades.trickle(p, now);
    if (row.slot < 0) return;
    if (p.reserve[row.slot] >= row.cap) { row.at = now; return; }
    if (now - row.at < rules.rocketEveryMs) return;
    row.at = now;
    p.reserve[row.slot]++;
  }

  function chooseTask() {
    const lines = policy.lines, line = lines.frontLine();
    if (!line) return { task: 'hold', line: null };
    const lost = lines.get(lines.front - 1);
    if (lost && lost.state === 'lost') {
      const post = lost.def.post;
      if (policy.waves.phase !== 'build') {
        // The front also moves east during a wave: the squad goes along with a player who takes a post back.
        // Not in the first moments after the fall, when every player is still on his way out of it.
        if (line.state !== 'contested' && engine.now - lostAt > rules.boundMaxMs) {
          for (const e of engine.entities.values()) {
            if (isHuman(e) && e.state === 'alive' && !e.vehicleId && flat(e, post) < rules.pushReach) return { task: 'retake', line: lost };
          }
        }
      } else {
        // Help with the counterattack: a soldier is going, or nobody else is left to start it.
        let humans = 0, going = lost.capture < 0.98;
        for (const e of engine.entities.values()) {
          if (!isHuman(e) || e.state !== 'alive') continue;
          humans++;
          if (flat(e, post) < 85) going = true;
        }
        if (going || !humans) return { task: 'retake', line: lost };
      }
    }
    // Once called in, the ring is held until the post is clean again.
    if (policy.waves.phase !== 'build' && line.state === 'contested'
      && (line.capture >= rules.ringAt || (task === 'ring' && taskLine === line && line.capture > 0))) return { task: 'ring', line };
    return { task: 'hold', line };
  }

  function plan(now) {
    planAt = now;
    const line = policy.lines.frontLine();
    if (!line) return;
    if (front !== line.n) {
      // The line fell (or was retaken): the whole squad drops its old positions and errands at once.
      if (front !== null) {
        for (const id of [...positions.posts.keys()]) positions.release(id);
        ring.clear(); escorts.clear(); survival.clearKites(); jobs.clearRevives(); orders.lineLost();
        retreat = line.n > front ? { startedAt: now, until: now + rules.boundMaxMs } : null;
        lostAt = retreat ? now : -Infinity;
      }
      front = line.n;
    }
    positions.refresh(line, now);
    const next = chooseTask();
    task = next.task; taskLine = next.line;
    const bots = [];
    let support = false;
    for (const e of engine.entities.values()) {
      if (!e.bot || e.npcRole) continue;
      if (e.state !== 'alive') { targeting.forget(String(e.id)); survival.forget(String(e.id)); continue; }
      bots.push(e);
      support ||= squad.kitOf(e) === 'support' || e.grenades?.[0] > 0;
    }
    bots.sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1));
    ranks = new Map(bots.map((p, i) => [String(p.id), i]));
    targeting.survey(support);
    survival.expire(now);
    orders.refresh(now, front);
    muster(line, bots);
    assignEscorts(line, bots);
    jobs.plan(bots, now, line);
    for (const p of bots) {
      resupply(p, now);
      // A machine gun out of action is worth a word to the player next to it.
      if (p.reloading && squad.kitOf(p) === 'support' && !isLauncher(p.weapon) && targeting.targetOf(p.id) && voice.humansNear(p, 25)) voice.say(p, 'reload');
    }
    for (const id of positions.posts.keys()) if (!ranks.has(id)) positions.release(id);
    positions.manBreaches(bots, id => ring.has(id) || escorts.has(id) || !!orders.spotOf(id) || jobs.onErrand(id), now);
    bots.forEach((p, rank) => {
      const id = String(p.id);
      if (escorts.has(id) || orders.spotOf(id)) { positions.release(id); return; }
      const held = positions.posts.get(id);
      if (!held) {
        const slot = positions.chooseSlot(p, rank, bots.length, now);
        if (slot) positions.take(id, slot, now);
        return;
      }
      if (flat(p, held.slot) < 2.5) held.arrived = true;
      if (task === 'retake' || ring.has(id) || jobs.onErrand(id)) held.since = now;
      if (!positions.lost(held.slot, held, now)) return;
      const slot = held.slot;
      positions.release(id);
      const back = positions.chooseSlot(p, rank, bots.length, now, slot);
      if (back) positions.take(id, back, now);
    });
    if (retreat && (now > retreat.until || bots.every(p => flat(p, line.def.post) < 45))) retreat = null;
  }

  // --- goals ---------------------------------------------------------------

  /** Far to go and nothing at his heels: gun down and sprint. */
  squad.mayRun = (p, to) => {
    if (flat(p, to) < rules.runFrom) return false;
    close.length = 0;
    for (const u of policy.units.grid.query(p.x, p.z, rules.runClear, close)) if (u.def.nav !== 'air' && !positions.walledOff(u, p.x, p.z)) return false;
    return true;
  };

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

  /** Stand and fight at `at`; more than `drift` off it, or hurt on it, `fallback` walks there gun up instead of duelling. */
  const holdGoal = (p, id, at, arrive, drift = arrive, extra = null) => {
    const point = { x: at.x, y: at.y, z: at.z };
    return { kind: 'defend', stance: 'defend', interact: false, target: { id, ...point }, point, arrive, lookYaw: YAW_EAST,
      crouch: !!at.crouch, ...extra, ...(flat(p, point) > drift || wouldRun(p) ? { fallback: true } : {}) };
  };

  /**
   * Bounding back: the squad's two halves take turns, one stands and shoots while the
   * other runs its leg. True when it is this soldier's turn to stand.
   */
  function coversRetreat(p, now) {
    if (!retreat || p.hp <= rules.holdHp || p.mag?.[p.weapon] === 0 || ranks.size < 2) return false;
    const leg = Math.floor((now - retreat.startedAt) / rules.boundLegMs);
    if (((ranks.get(String(p.id)) ?? 0) + leg) % 2 === 0) return false;
    if (survival.hazardAt(p, now)) return false;
    close.length = 0;
    let threat = false;
    for (const u of policy.units.grid.query(p.x, p.z, rules.boundSight, close)) {
      if (flat(u, p) - u.def.radius < rules.boundNear) return false;
      threat = true;
    }
    return threat;
  }

  function goalFor(player) {
    const now = engine.now, line = policy.lines.frontLine(), id = String(player.id);
    if (!line) return { kind: 'spectate', target: null, interact: false };
    if (front !== line.n || planAt === -Infinity) plan(now);
    const all = task === 'ring' && line.capture >= rules.ringAllAt && ring.has(id);
    let goal = jobs.reviveGoal(player, now) ?? jobs.coverGoal(player);
    if (goal) return goal;
    if (all) return ringGoal(player, line);
    if ((goal = jobs.callGoal(player, now))) return goal;
    const ordered = orders.spotOf(id);
    if (ordered) {
      return settle(player, ordered.follow ? holdGoal(player, `escort:${ordered.follow}`, ordered, 2.5, 6, { escort: true, run: flat(player, ordered) > 14 && squad.mayRun(player, ordered) })
        : holdGoal(player, 'order', ordered, 1.3), now);
    }
    if (task === 'retake' && taskLine) return ringGoal(player, taskLine);
    if (ring.has(id)) return ringGoal(player, line);
    if ((goal = jobs.ammoGoal(player))) return settle(player, goal, now);
    if (coversRetreat(player, now)) {
      return { kind: 'defend', stance: 'defend', interact: false, target: { id: 'bound', x: player.x, y: player.y, z: player.z },
        point: { x: player.x, y: player.y, z: player.z }, arrive: 2, lookYaw: YAW_EAST };
    }
    if ((goal = jobs.repairGoal(player) ?? jobs.careGoal(player))) return settle(player, goal, now);
    const beside = escortPoint(player);
    if (beside) return settle(player, holdGoal(player, `escort:${beside.player}`, beside, 3.5, 9, { escort: true }), now);
    const slot = positions.slotOf(id);
    if (!slot) return ringGoal(player, line);
    goal = holdGoal(player, `line${line.n}`, slot, slot.step ? 0.5 : 1.1, 1.1);
    // The half that does not cover runs its leg.
    if (retreat) goal.run = squad.mayRun(player, goal.point);
    return settle(player, goal, now);
  }

  /** A destination under a telegraphed shell waits outside the ring until it has landed. */
  function settle(p, goal, now) {
    if (goal.point && survival.hazardAt(goal.point, now) && !survival.hazardAt(p, now) && flat(goal.point, p) < 25) {
      return { ...goal, point: { x: p.x, y: p.y, z: p.z }, arrive: 2, support: undefined, fallback: undefined };
    }
    return goal;
  }

  return {
    reset() {
      policy.director = deployDirector;
      for (const part of [voice, positions, targeting, survival, orders, jobs, grenades]) part.reset();
      ring.clear(); escorts.clear(); stores.clear(); ranks.clear();
      planAt = -Infinity; front = null; task = 'hold'; taskLine = null; retreat = null; lostAt = -Infinity;
    },
    tick() {
      const now = engine.now;
      if (now - planAt < rules.planMs && now >= planAt) return;
      let bots = false;
      for (const e of engine.entities.values()) if (e.bot) { bots = true; break; }
      if (!bots) { planAt = now; return; }
      plan(now);
    },
    /** This tick's effects before they go out: shells on their way and holes in the wall. */
    onFx(list) {
      const now = engine.now;
      for (const row of list) {
        if (row[0] === 'telegraph') survival.onTelegraph(row[1], row[2], row[3], row[4], row[5], now);
        else if (row[0] === 'breach' && row[1] === front) positions.onBreach(row[1], row[2], row[3], row[4], row[5], now);
      }
    },
    /** Policy events (comms.js tap). */
    onEvent(kind, fields) {
      if (kind !== 'revive') return;
      const by = engine.entities.get(String(fields?.by)), who = engine.entities.get(String(fields?.id));
      if (by?.bot && isHuman(who)) voice.say(by, 'revived', { to: who.id });
    },
    /** A comm rose pick in Invasion: true / false when it was an order, null for CommSystem's own kinds. */
    onComm(player, kind) {
      if (kind === 'order') return orders.orderHere(player);
      if (kind === 'ride') return orders.follow(player);
      if (kind === 'spot') return orders.onSpot(player);
      if (kind === 'no') orders.cancel(player);
      return null;
    },
    onSpot: player => orders.onSpot(player),
    onFlagOrder: (player, flagId) => orders.onFlag(player, flagId),
    onRename: (prior, next) => orders.rename(prior, next),
    repairTarget: p => jobs.repairTarget(p),
    structureOf: ref => jobs.structureOf(ref),
    grenade: (p, inp, now) => grenades.use(p, inp, now),
    snapshot: () => orders.wire(),
    onAction() { return null; },

    pickThreat: targeting.pickThreat, weaponFor: targeting.weaponFor, attackerFor: targeting.attackerFor, botPool: targeting.botPool,
    kite: survival.kite, profileFor: allyProfile, goalFor, isUnitId,
    /** For tests and profiling. */
    replan() { plan(engine.now); },
    raysUsed: targeting.raysUsed,
    slots: positions.list,
    task: () => task,
    /** The player this bot is escorting, or null. */
    escorting: id => escorts.get(String(id))?.id ?? null,
    squad,
  };
}
