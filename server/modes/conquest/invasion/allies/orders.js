// Orders from the players. Y (spot) on a machine marks it for every gun, Y on the
// ground sends the nearest half of the crew there; the comm rose orders the whole
// crew to a place or a command post (ORDER), has it follow (the NEED RIDE segment,
// FOLLOW ME in Invasion) and calls it off (NEGATIVE). Any player may order: the bots
// of the own squad and those in squads without a player.
import { DEFENDER_TEAM } from '../../../../../shared/invasion/rules.js';
import { flagInSight, viewDirection } from '../../../../../shared/conquest-comms.js';
import { raycastVoxels } from '../../../../../shared/raycast.js';
import { YAW_EAST, flat, isHuman } from './rules.js';

export function createOrders(squad) {
  const { policy, engine, rules, solid } = squad;
  /** player id -> { kind: 'hold' | 'all' | 'follow', x, y, z, line, until, bots: Map(bot id -> spot | side) } */
  const orders = new Map();
  /** unit id -> { until, factor, by } */
  const marks = new Map();
  const pingAt = new Map();
  const near = [];

  const eyeOf = p => ({ x: p.x, y: Number.isFinite(p.eyeY) ? p.eyeY : p.y + 1.6, z: p.z });

  /** Living bots this player may order, nearest to `at` first. Another player's crew stays his. */
  function crewOf(player, at) {
    const id = String(player.id), squads = policy.squads, own = squads.squadOf(id), out = [];
    for (const p of engine.entities.values()) {
      if (!p.bot || p.npcRole || p.state !== 'alive' || p.vehicleId) continue;
      const s = squads.squadOf(p.id);
      if (s !== own) {
        if (squads.membersOf(DEFENDER_TEAM, s).some(m => isHuman(engine.entities.get(m)))) continue;
        const other = orderOf(String(p.id));
        if (other && other.by !== id) continue;
      }
      out.push(p);
    }
    return out.sort((a, b) => flat(a, at) - flat(b, at));
  }

  function orderOf(botId) {
    for (const [by, order] of orders) if (order.bots.has(botId)) return { by, order };
    return null;
  }

  /** Is any of it to be seen from here: its middle, or its top over a wall or a crop. */
  function seen(eye, u, dx, dz) {
    for (const part of [0.55, 0.95]) {
      const dy = u.y + u.def.height * part - eye.y, l = Math.hypot(dx, dy, dz);
      if (!raycastVoxels(solid, eye.x, eye.y, eye.z, dx / l, dy / l, dz / l, Math.max(0.1, l - u.def.radius))) return true;
    }
    return false;
  }

  /** The machine under the crosshair: in a cone of `cone` radians (wider for big ones) and in sight. */
  function unitInSight(eye, view, cone) {
    near.length = 0;
    let best = null, bestScore = Infinity;
    for (const u of policy.units.grid.query(eye.x, eye.z, rules.pingRange, near)) {
      if (!u.alive) continue;
      const h = u.def.height;
      const dx = u.x - eye.x, dz = u.z - eye.z, flatD = Math.hypot(dx, dz) || 0.01;
      // Compare against the nearest point of its height, so a tall one counts from foot to top.
      const lookY = eye.y + view.y / Math.max(0.05, Math.hypot(view.x, view.z)) * flatD;
      const dy = Math.max(u.y, Math.min(u.y + h, lookY)) - eye.y, d = Math.hypot(dx, dy, dz);
      const angle = Math.acos(Math.max(-1, Math.min(1, (dx * view.x + dy * view.y + dz * view.z) / d)));
      const reach = cone + Math.atan2(u.def.radius, d);
      if (angle > reach) continue;
      const score = angle / reach + d / rules.pingRange * 0.4;
      if (score >= bestScore) continue;
      if (!seen(eye, u, dx, dz)) continue;
      best = u; bestScore = score;
    }
    return best;
  }

  /** Standable ground under the crosshair within `range`, or null (sky, a wall face with nothing behind it). */
  function groundInSight(eye, view, range) {
    const hit = raycastVoxels(solid, eye.x, eye.y, eye.z, view.x, view.y, view.z, range);
    if (!hit) return null;
    const t = Math.max(0, hit.t - 0.35), x = eye.x + view.x * t, z = eye.z + view.z * t;
    const y = squad.positions.feetAt(Math.floor(x), Math.floor(z), Math.floor(eye.y + view.y * t + 0.3), 5);
    return y === null ? null : { x, y: y + 0.02, z };
  }

  function hold(player, at, all, line = null) {
    const id = String(player.id), crew = crewOf(player, at);
    if (!crew.length) return false;
    const spare = all ? crew : crew.filter(p => !squad.jobs.saving(p.id));
    const count = all ? spare.length : Math.max(1, Math.ceil(crew.length / 2));
    const sent = spare.slice(0, count), spots = squad.positions.spotsAround(at, sent.length);
    if (!spots.length || !sent.length) return false;
    const bots = new Map();
    sent.forEach((p, i) => {
      const other = orderOf(String(p.id));
      if (other && other.by !== id) other.order.bots.delete(String(p.id));
      squad.positions.release(String(p.id));
      bots.set(String(p.id), spots[Math.min(i, spots.length - 1)]);
    });
    orders.set(id, { kind: all ? 'all' : 'hold', x: at.x, y: at.y, z: at.z, line, until: engine.now + (all ? rules.orderMs : rules.holdMs), bots });
    squad.voice.say(sent[0], line ? 'order.post' : all ? 'order.all' : 'order.hold', { to: id });
    return true;
  }

  const api = {
    orderOf,
    markFactor(u, now) {
      const mark = marks.size ? marks.get(u.id) : null;
      return mark && mark.until > now ? mark.factor : 1;
    },
    marked: id => (marks.get(id)?.until ?? 0) > engine.now,

    /** The spot key of any soldier. A bot's own calls count only for the Recon, whose target is marked for the squad. */
    onSpot(player) {
      const now = engine.now, id = String(player.id);
      if (player.bot) {
        const u = squad.kitOf(player) === 'recon' ? squad.targeting.targetOf(id) : null;
        if (!u) return false;
        if (!((marks.get(u.id)?.factor ?? 0) > rules.reconMark && marks.get(u.id).until > now)) marks.set(u.id, { until: now + rules.reconMarkMs, factor: rules.reconMark, by: id });
        return true;
      }
      if (player.state !== 'alive' || now - (pingAt.get(id) ?? -Infinity) < rules.pingEveryMs) return false;
      const eye = eyeOf(player), view = viewDirection(player.yaw, player.pitch);
      // A near miss still means the machine: it must not send half the crew out in front of the wall.
      const u = unitInSight(eye, view, rules.pingCone) ?? unitInSight(eye, view, rules.pingCone * 2.5);
      if (u) {
        pingAt.set(id, now);
        // One focus per player: the squad cannot concentrate on everything.
        for (const [key, mark] of marks) if (mark.by === id) marks.delete(key);
        marks.set(u.id, { until: now + rules.focusMs, factor: rules.focusMark, by: id });
        policy._emit('spot', { team: DEFENDER_TEAM, by: id, ids: [u.id] });
        const crew = crewOf(player, u);
        if (crew.length) squad.voice.say(crew[0], 'order.focus', { to: id, args: [u.type] });
        return true;
      }
      const at = player.vehicleId ? null : groundInSight(eye, view, rules.orderRange);
      if (!at) return false;
      pingAt.set(id, now);
      return hold(player, at, false);
    },

    /** ORDER: a lost or held command post under the crosshair, else the ground there. */
    orderHere(player) {
      const eye = eyeOf(player), at = groundInSight(eye, viewDirection(player.yaw, player.pitch), rules.orderRange);
      const flag = at ? null : flagInSight(eye, player.yaw, player.pitch, policy.capture.flags);
      if (at) return hold(player, at, true);
      return flag ? api.onFlag(player, flag.id) : false;
    },

    /** An order on a command post (the rose from afar, or the full map). */
    onFlag(player, flagId) {
      if (flagId == null || flagId === '') return api.cancel(player);
      const line = policy.lines.lines.find(l => l.flag === flagId), front = policy.lines.front;
      // The front post, one already held behind it, or the post lost last: not a march through the Choir.
      if (!line || line.n < front - 1) return false;
      return hold(player, line.def.post, true, line.n);
    },

    /** FOLLOW ME, and again to let them go. */
    follow(player) {
      const id = String(player.id), standing = orders.get(id);
      if (standing?.kind === 'follow') return api.cancel(player);
      const crew = crewOf(player, player);
      if (!crew.length) return false;
      const bots = new Map();
      crew.forEach((p, i) => {
        const other = orderOf(String(p.id));
        if (other && other.by !== id) other.order.bots.delete(String(p.id));
        squad.positions.release(String(p.id));
        bots.set(String(p.id), i);
      });
      orders.set(id, { kind: 'follow', x: player.x, y: player.y, z: player.z, line: null, until: engine.now + rules.followMs, bots });
      squad.voice.say(crew[0], 'order.follow', { to: id });
      return true;
    },

    cancel(player) {
      const id = String(player.id), standing = orders.get(id);
      if (!standing) return false;
      orders.delete(id);
      const first = [...standing.bots.keys()].map(b => engine.entities.get(b)).find(p => p?.state === 'alive');
      if (first) squad.voice.say(first, 'order.stop', { to: id });
      return true;
    },

    /** Where an ordered soldier has to be: `{ x, y, z, crouch, follow }`, or null. */
    spotOf(botId) {
      const row = orders.size ? orderOf(String(botId)) : null;
      if (!row) return null;
      const place = row.order.bots.get(String(botId));
      if (row.order.kind !== 'follow') return place;
      const who = engine.entities.get(row.by);
      if (who?.state !== 'alive') return null;
      // Two files behind the player, seen from where he is looking; in a hull, behind the hull.
      const back = (who.vehicleId ? 7 : 3.5) + Math.floor(place / 2) * 2.6, side = (place % 2 ? 1 : -1) * 2.6;
      const yaw = row.order.yaw ?? YAW_EAST, sin = Math.sin(yaw), cos = Math.cos(yaw);
      return { x: who.x + sin * back + cos * side, y: who.y, z: who.z + cos * back - sin * side, crouch: false, follow: row.by };
    },

    /** Per squad plan: orders end with their time, their player or their line. */
    refresh(now, front) {
      for (const [key, mark] of marks) if (mark.until <= now || !policy.units.get(key)?.alive) marks.delete(key);
      for (const [id, order] of orders) {
        const who = engine.entities.get(id);
        const gone = !who || !isHuman(who) || order.until <= now || (order.line !== null && order.line < front - 1);
        for (const bot of [...order.bots.keys()]) if (engine.entities.get(bot)?.state !== 'alive') order.bots.delete(bot);
        if (gone || !order.bots.size || (order.kind === 'follow' && who.state !== 'alive')) { orders.delete(id); continue; }
        // The files behind a player turn with his walk, not with every look around.
        if (order.kind === 'follow') {
          order.x = who.x; order.y = who.y; order.z = who.z;
          if (Math.hypot(who.vx || 0, who.vz || 0) > 1.5) order.yaw = Math.atan2(-who.vx, -who.vz);
        }
      }
    },
    /** The line fell: whoever was told to hold a place on it is free. */
    lineLost() { for (const [id, order] of orders) if (order.kind !== 'follow') orders.delete(id); },

    /** Additive fields of match.conquest.invasion: standing orders and the players' focus marks. */
    wire() {
      if (!orders.size && !marks.size) return null;
      const r1 = v => Math.round(v * 10) / 10, out = {}, now = engine.now;
      if (orders.size) out.orders = [...orders].map(([id, o]) => [id, o.kind, r1(o.x), r1(o.y), r1(o.z), o.bots.size]);
      const rows = [];
      for (const [id, mark] of marks) {
        const u = mark.factor === rules.focusMark && mark.until > now ? policy.units.get(id) : null;
        if (u) rows.push([u.n, mark.by]);
      }
      if (rows.length) out.marks = rows;
      return out.orders || out.marks ? out : null;
    },
    rename(prior, next) { const o = orders.get(prior); if (o) { orders.delete(prior); orders.set(next, o); } },
    reset() { orders.clear(); marks.clear(); pingAt.clear(); },
  };
  return api;
}
