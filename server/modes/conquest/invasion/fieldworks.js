// Standard issue: the light belt every line comes with. Sandbags, wire and a few tank traps flank the three lanes
// in front of the command post, with the middle of each lane left open for hulls. It costs nothing, sells for
// nothing and has less health than what the soldiers build (`strength`). At the start of every build phase the
// engineers put back what is missing, wherever the soldiers have not built something else or cleared it away.
// The lines further back were dug in long ago: they come with a few guns as well (`redoubt`). Those are laid once
// and blown up when the line falls.
//
// The Choir hates it: during an assault a few units of the column leave the march as wrecking parties and tear
// down the belt, and any sandbags, wire and traps of the soldiers near it. The wrecker's order is
// u.data.wreck = { id, until }; units/api/march.js walks it there and reports the piece as what blocks the way,
// so every behavior breaks it the way it breaks a wall.
//
//   reset(), tick(), onFront(line)      InvasionPolicy
//   onSold(structure)                   a soldier cleared a piece away: it stays away
import { SQUAD_WRECKERS } from './wreckers.js';

export const FIELDWORKS = Object.freeze({
  /** Share of the catalog health. */
  strength: Object.freeze({ sandbags: 0.6, wire: 0.7, traps: 0.35, mgturret: 0.8, atturret: 0.8 }),
  stepMs: 110,
  /** [kind, metres from the post along the lane, metres beside the middle of the lane]; laid on both sides. */
  belt: Object.freeze([['sandbags', 21, 6], ['wire', 32, 5.5], ['wire', 32, 10], ['traps', 44, 7.5]]),
  /** [from line, kind, metres along, metres beside, lanes]: one gun per lane named, for a team that had to run. */
  redoubt: Object.freeze([[2, 'mgturret', 15, 7, ['north', 'center', 'south']], [3, 'atturret', 12, 9, ['center']], [4, 'atturret', 13, 10, ['north', 'south']]]),
  shifts: Object.freeze([0, 2, -2, 4, -4]), aside: Object.freeze([0, 1, 2, 3]),
  /** Metres that stay free around posts, deploy points and vehicle pads; half the width of the open lane. */
  clear: Object.freeze({ post: 9, deploy: 7, pad: 9, lane: 3.2 }),
});
export const WRECKING = Object.freeze({
  scanMs: 900, kinds: Object.freeze(['sandbags', 'wire', 'traps']),
  /** Wreckers at once: this share of the marching units that could, at least `min`, at most `max`; per piece `each`. */
  share: 0.3, min: 2, max: 10, each: 2,
  /** They notice a piece this near, give up after `orderMs`, and leave it be for `restMs`. */
  reach: 16, orderMs: 20000, restMs: 5000,
});
const F = FIELDWORKS, W = WRECKING;

/** Facing 0..3 (shared/invasion/build.js) closest to the direction (dx, dz). */
const facingOf = (dx, dz) => (Math.abs(dx) >= Math.abs(dz) ? (dx >= 0 ? 0 : 2) : dz >= 0 ? 1 : 3);

/** The lane from the post toward the enemy: at(s) = { x, z, dx, dz } at `s` metres from the post. */
export function laneFrom(points, post) {
  let best = Infinity, k = 0, px = 0, pz = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], ex = bx - ax, ez = bz - az, len = ex * ex + ez * ez || 1;
    const t = Math.max(0, Math.min(1, ((post.x - ax) * ex + (post.z - az) * ez) / len)), x = ax + ex * t, z = az + ez * t;
    const d = (x - post.x) ** 2 + (z - post.z) ** 2;
    if (d < best) { best = d; k = i; px = x; pz = z; }
  }
  const path = [[px, pz], ...points.slice(0, k).reverse()];
  return { path, at(s) {
    for (let i = 1; i < path.length; i++) {
      const [ax, az] = path[i - 1], [bx, bz] = path[i], len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      if (s <= len) return { x: ax + (bx - ax) * s / len, z: az + (bz - az) * s / len, dx: (bx - ax) / len, dz: (bz - az) / len };
      s -= len;
    }
    return null;
  } };
}

export function createFieldworks(policy) {
  /** Line number -> [{ spec, id, cell, facing, dropped }]: every piece of its belt, standing or not. */
  let belts = new Map();
  let queue = [], nextAt = 0, scanAt = 0, phase = null, front = null;
  const engine = () => policy.engine;
  const structures = () => policy.structures;

  function laneGap(def, x, z) {
    let best = Infinity;
    for (const lane of def.lanes ?? []) for (let i = 1; i < lane.points.length; i++) {
      const [ax, az] = lane.points[i - 1], [bx, bz] = lane.points[i], ex = bx - ax, ez = bz - az, len = ex * ex + ez * ez || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len));
      best = Math.min(best, Math.hypot(ax + ex * t - x, az + ez * t - z));
    }
    return best;
  }

  function open(def, x, z, half) {
    const C = F.clear, off = (p, r) => Math.hypot(p.x - x, p.z - z) >= r + half;
    return off(def.post, C.post) && (def.deploy ?? []).every(p => off(p, C.deploy)) && (def.vehiclePads ?? []).every(p => off(p, C.pad))
      && laneGap(def, x, z) >= C.lane + half * 0.6;
  }

  function lay(piece) {
    const placed = structures().place(piece.kind, piece.cell, piece.facing, null, { free: true, instant: true, standard: true });
    if (!placed.ok) return false;
    const s = placed.structure;
    s.maxHp = Math.round(s.maxHp * F.strength[piece.kind]);
    s.hp = s.maxHp;
    s.line = piece.line;
    piece.id = s.id;
    return true;
  }

  /** Find a spot for one entry of the belt and lay it. */
  function survey(line, lane, [kind, along, beside], side) {
    const def = line.def;
    for (const ds of F.shifts) for (const da of F.aside) {
      const p = lane.at(along + ds);
      if (!p) continue;
      const w = side * (beside + da), x = Math.floor(p.x - p.dz * w), z = Math.floor(p.z + p.dx * w);
      if (!open(def, x + 0.5, z + 0.5, 2)) continue;
      const cell = { x, y: Math.round(policy.units.api.groundY(x + 0.5, z + 0.5)), z };
      const piece = { kind, cell, facing: facingOf(p.dx, p.dz), line: line.n, id: null, dropped: false };
      if (lay(piece)) return piece;
    }
    return null;
  }

  /** What has to be done so that the belt of `line` stands: jobs for the queue. */
  function order(line) {
    let belt = belts.get(line.n);
    if (!belt) {
      belts.set(line.n, belt = []);
      for (const l of line.def.lanes ?? []) {
        const lane = laneFrom(l.points, line.def.post);
        // The guns first: whoever falls back to this line needs them before the wire.
        for (const [from, kind, along, beside, lanes] of F.redoubt) if (line.n >= from && lanes.includes(l.id)) queue.unshift(() => {
          const piece = survey(line, lane, [kind, along, beside], l.id === 'north' ? 1 : -1) ?? survey(line, lane, [kind, along, beside], l.id === 'north' ? -1 : 1);
          if (piece) belt.push(Object.assign(piece, { once: true }));
        });
        for (const spec of F.belt) for (const side of [-1, 1]) queue.push(() => { const piece = survey(line, lane, spec, side); if (piece) belt.push(piece); });
      }
      return;
    }
    for (const piece of belt) {
      if (piece.dropped) continue;
      queue.push(() => {
        const s = piece.id ? structures().get(piece.id) : null;
        if (s) { if (s.hp < s.maxHp || s.gone.size) structures().repair(s.id, s.maxHp); }
        else if (!piece.once) lay(piece);
      });
    }
  }

  /** The guns of the lines before `n` are blown up by their crews: none goes on shooting behind the Choir's back. */
  function spike(n) {
    for (const [m, belt] of belts) for (const piece of belt) {
      const s = m < n && piece.once && piece.id ? structures().get(piece.id) : null;
      if (s) structures().damage(s.id, 1e9, null, { x: s.x + 1, z: s.z });
    }
  }

  // --- wrecking parties ------------------------------------------------------------

  function wreck(now) {
    if (now < scanAt) return;
    scanAt = now + W.scanMs;
    const able = [], busy = new Map();
    for (const u of policy.units.units.values()) {
      if (!u.alive || !SQUAD_WRECKERS.has(u.type) || u.data.guard) continue;
      const order = u.data.wreck;
      // A runner on its way around the flank has better things to do (units/squads/).
      if (order && order.until > now && !u.squad?.kind && structures().get(order.id)) busy.set(order.id, (busy.get(order.id) ?? 0) + 1);
      else {
        if (order) { u.data.wreck = null; u.data.wreckAt = now + W.restMs; }
        if (now >= (u.data.wreckAt ?? 0) && !u.motion && !u.squad?.kind && !structures().arriving(u)) able.push(u);
      }
    }
    let at = 0;
    for (const n of busy.values()) at += n;
    const most = Math.min(W.max, Math.max(W.min, Math.round((able.length + at) * W.share)));
    if (at >= most || !able.length) return;
    const frontN = policy.lines.front, post = policy.lines.choirObjective();
    for (const s of structures().list()) {
      if (at >= most) return;
      if (s.building || !W.kinds.includes(s.kind)) continue;
      // Leave fallen-line belts (e.g. Point 1 sandbags/wire once the front moved west) alone so units don't stall behind the front.
      if (s.standard && s.line && s.line < frontN) continue;
      const free = W.each - (busy.get(s.id) ?? 0);
      if (free <= 0) continue;
      const x = (s.bounds.x0 + s.bounds.x1) / 2, z = (s.bounds.z0 + s.bounds.z1) / 2;
      const sGoal = Math.hypot(x - post.x, z - post.z);
      let best = null, near = W.reach ** 2;
      for (const u of able) {
        const d = (u.x - x) ** 2 + (u.z - z) ** 2;
        if (d < near && !u.data.wreck && Math.abs(u.y - s.y) < 4 && sGoal <= Math.hypot(u.x - post.x, u.z - post.z) + 6) {
          near = d; best = u;
        }
      }
      if (!best) continue;
      best.data.wreck = { id: s.id, until: now + W.orderMs };
      at++;
    }
  }

  return {
    reset() { belts = new Map(); queue = []; nextAt = scanAt = 0; phase = front = null; },
    tick() {
      const now = engine().now, line = policy.lines.frontLine();
      if (!line || line.state === 'lost') return;
      const next = policy.waves.phase;
      // A new front gets its belt at once, whatever the phase; repairs wait for the next build phase.
      if (line.n !== front) { front = line.n; queue = []; spike(front); order(line); }
      else if (next !== phase && next === 'build') order(line);
      phase = next;
      if (queue.length && now >= nextAt) { nextAt = now + F.stepMs; queue.shift()(); }
      if (phase === 'assault') wreck(now);
    },
    onSold(s) {
      for (const belt of belts.values()) for (const piece of belt) if (piece.id === s.id) piece.dropped = true;
    },
    /** The belt of line `n` (tests, captures): [{ kind, cell, facing, id }]. */
    belt: n => belts.get(n) ?? [],
    get pending() { return queue.length; },
  };
}
