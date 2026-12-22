// PROCESSION. The whole wave comes down one lane as one column: ranks of five in step behind a banner, answering no fire.
// It forms up where it enters, marches until the post is near or a wall bars the way, then breaks ranks all at once.
// Shoot the bearer and the column stands still until the next one has picked the banner up.
// fx: ['x_litany_halt', x, y, z] the banner is down, ['x_litany_break', x, y, z, units] they break ranks.
// State: b = the numbers of the units that carry a banner.
import { INVASION_RULES } from '../../../../../../../shared/invasion/rules.js';
import { UNIT_STATE } from '../../../../../../../shared/invasion/wire.js';

/** Metres between the banner and the first rank; a unit wider than this has a rank to itself. */
const AHEAD = 2.6, WIDE = 0.8;
/** Columns that are on the march or forming. */
const COLUMNS = 3;

/** Motions of units that did not come down the lane. */
const ELSEWHERE = new Set(['rope', 'crew', 'tray', 'pod', 'ramp']);

export function create({ policy, units, api, act, common, loner, fx }, def) {
  let columns = [];
  const joins = u => common(u) && !loner(u) && u.def.nav !== 'air' && u.def.nav !== 'giant' && u.type !== INVASION_RULES.director.miniboss;

  // --- the way ---------------------------------------------------------------------------

  /** The way of the flow field from (x, z) to the post as [{ x, z, dx, dz }], one every metre. */
  function trace(x, y, z) {
    const field = units.nav.field('infantry');
    if (!field) return null;
    const raw = [[x, z]];
    for (let k = 0; k < 500; k++) {
      const n = field.next(x, y, z), i = n && !n.arrived ? field.index(n.x, n.z) : -1;
      if (i < 0) break;
      x = n.x; z = n.z; y = field.height[i];
      raw.push([x, z]);
    }
    if (raw.length < 6) return null;
    // The field turns in eighths: a column wants curves.
    const soft = raw.map((_, i) => {
      let sx = 0, sz = 0, n = 0;
      for (let k = Math.max(0, i - 4); k <= Math.min(raw.length - 1, i + 4); k++) { sx += raw[k][0]; sz += raw[k][1]; n++; }
      return [sx / n, sz / n];
    });
    const path = [];
    let left = 0;
    for (let i = 1; i < soft.length; i++) {
      const [ax, az] = soft[i - 1], [bx, bz] = soft[i], d = Math.hypot(bx - ax, bz - az);
      if (d < 1e-3) continue;
      for (; left < d; left += 1) path.push({ x: ax + (bx - ax) * left / d, z: az + (bz - az) * left / d, dx: (bx - ax) / d, dz: (bz - az) / d });
      left -= d;
    }
    return path;
  }

  const at = { x: 0, z: 0, dx: 1, dz: 0 };
  function point(path, s) {
    const k = Math.max(0, Math.min(path.length - 1.001, s)), i = Math.floor(k), f = k - i, a = path[i], b = path[i + 1];
    at.x = a.x + (b.x - a.x) * f; at.z = a.z + (b.z - a.z) * f;
    at.dx = a.dx + (b.dx - a.dx) * f; at.dz = a.dz + (b.dz - a.dz) * f;
    return at;
  }

  // --- the column ------------------------------------------------------------------------

  const bears = u => u.alive && u.def.radius <= WIDE && u.def.height > 1.5;

  /** Everybody's place: the banner alone in front, then ranks. The dead leave no gap. */
  function order(c) {
    c.units = c.units.filter(u => u.alive && !u.data._left);
    c.orderAt = policy.now + 450;
    let back = AHEAD, file = 0;
    const rank = [];
    const close = () => { rank.forEach((u, i) => { u.data._place.side = (i - (rank.length - 1) / 2) * def.lateral; }); if (rank.length) back += def.rank; rank.length = 0; file = 0; };
    for (const u of c.units) {
      const p = u.data._place ??= { back: 0, side: 0, off: 0, squeeze: 0 };
      if (u === c.bearer) { p.back = 0; p.side = 0; continue; }
      if (u.def.radius > WIDE) {
        close();
        p.back = back + u.def.radius - 0.4; p.side = 0;
        back = p.back + u.def.radius + 1;
        continue;
      }
      p.back = back;
      rank.push(u);
      if (++file >= def.files) close();
    }
    close();
    c.depth = back;
  }

  function raise(c) {
    c.bearer = c.units.find(bears) ?? null;
    if (c.bearer) {
      // The banner is worth a few shots more.
      const u = c.bearer;
      u.hp *= 2; u.maxHp *= 2;
    }
    order(c);
  }

  function release(u) {
    u.data._column = null;
    u.data._left = true;
    if (u.motion?.kind === 'march') u.motion = null;
    act(u, false);
  }

  function disband(c, now) {
    c.phase = 'broken';
    const n = c.units.filter(u => u.alive).length, head = c.path && point(c.path, c.s);
    for (const u of c.units) {
      if (!u.alive) continue;
      release(u);
      api.speedMul(u, 'litany', 1.3, 6000);
    }
    if (head && n) fx('break', head.x, api.groundY(head.x, head.z), head.z, n);
    c.units = [];
    c.until = now;
  }

  /** One unit's step to its place. Replaces its behavior (UnitSystem runs motions instead of update). */
  function march(u, c) {
    const place = u.data._place;
    let held = 0;
    api.setState(u, UNIT_STATE.MOVE);
    act(u, true);
    u.motion = { kind: 'march', quiet: true, step(unit, dt) {
      if (c.phase === 'broken' || !c.path) return true;
      held += dt;
      // Far from everybody they need no more than every other tick, like any unit.
      if (unit.data._far && (units.tick + unit.n) % 2) return false;
      const step = Math.min(0.1, held), way = point(c.path, c.s - place.back);
      held = 0;
      const side = place.squeeze > policy.now ? place.side * 0.25 : place.side;
      const x = way.x - way.dz * side, z = way.z + way.dx * side, hx = way.dx, hz = way.dz;
      const off = Math.hypot(x - unit.x, z - unit.z), m = unit.motion;
      if (off > 0.04) {
        unit.motion = null;
        api.moveToward(unit, step, x, z, { speed: def.pace * def.catchUp });
        if (!unit.alive) return false;
        unit.motion = m;
      } else {
        // In its place, and the ground under it may have gone.
        unit.motion = null;
        api.moveToward(unit, step, unit.x, unit.z);
        if (!unit.alive) return false;
        unit.motion = m;
        unit.vx = unit.vz = 0;
      }
      if (off < 1.2) api.face(unit, unit.x + hx * 4, unit.z + hz * 4, 6, step);
      // A place on a ledge or in a wall: closer to the middle for a while. No way there at all: on its own.
      place.off = off > 2.2 ? place.off + step : 0;
      if (place.off > 1 && place.squeeze < policy.now) place.squeeze = policy.now + 2500;
      if (place.off > 9 && c.phase !== 'gather') { release(unit); return true; }
      return false;
    } };
  }

  function step(c, now, dt) {
    // Whoever joined the wave out on the field (a cable, a tray, a roof) fights there and does not walk back to the lane.
    if (c.units.some(u => ELSEWHERE.has(u.motion?.kind))) {
      for (const u of c.units) if (ELSEWHERE.has(u.motion?.kind)) release(u);
      order(c);
    }
    if (now >= c.orderAt && c.units.some(u => !u.alive)) order(c);
    if (!c.path) {
      const first = c.units.find(u => u.alive);
      if (!first) { c.phase = 'broken'; return; }
      if (now >= c.traceAt) { c.traceAt = now + 400; c.path = trace(first.x, first.y, first.z); }
      if (!c.path) { if (now - c.since > 6000) disband(c, now); return; }
      c.goal = api.objective();
    }
    if (!c.units.length) { c.phase = 'broken'; return; }
    if (c.bearer && !c.bearer.alive && c.phase !== 'gather') {
      const head = point(c.path, c.s);
      fx('halt', head.x, api.groundY(head.x, head.z), head.z);
      c.bearer = null;
      c.haltUntil = now + def.haltMs;
    }
    if (c.phase === 'gather') {
      c.bearer ??= null;
      if (!c.bearer?.alive) raise(c);
      // The head waits as far down the lane as the column is long.
      const want = Math.min(c.depth, 30);
      c.s += Math.min(def.pace * dt, Math.max(0, want - c.s));
      if (c.units.length >= def.gather || now - c.since >= def.gatherMs) c.phase = 'march';
    } else if (now >= c.haltUntil) {
      if (!c.bearer) raise(c);
      c.s += def.pace * dt;
    }
    for (const u of c.units) if (u.alive && !u.motion && !u.data._emp && u.data._column === c && u.state !== UNIT_STATE.STAGGER) march(u, c);
    if (c.phase !== 'march' || now < c.checkAt) return;
    c.checkAt = now + 200;
    const goal = api.objective(), head = point(c.path, c.s + 1.6);
    const barred = policy.structures?.blockingAt(head.x, head.z);
    if (barred || goal.x !== c.goal.x || goal.z !== c.goal.z || c.units.length < 4 || c.s >= c.path.length - 2
      || Math.hypot(head.x - goal.x, head.z - goal.z) <= def.breakAt) disband(c, now);
  }

  return {
    reset() { columns = []; },
    start() { columns = []; },
    stop() {
      for (const c of columns) for (const u of c.units) if (u.alive) release(u);
      columns = [];
    },
    plan(plan) {
      // One lane: the first push's first side. No pods, everybody walks.
      const side = plan.pushes[0]?.sides[0];
      for (const push of plan.pushes) if (side) push.sides = [side];
      plan.pods = false;
    },
    spawn(u) {
      if (!joins(u)) return;
      // Too near the post for a column already: that one is where it wants to be.
      const goal = api.objective();
      if (Math.hypot(u.x - goal.x, u.z - goal.z) <= def.breakAt) return;
      const now = policy.now;
      let c = columns.find(o => o.phase === 'gather' || (o.phase === 'march' && o.s < o.depth + 12 && o.units.length < 60));
      if (!c) {
        if (columns.length >= COLUMNS) return;
        columns.push(c = { phase: 'gather', since: now, units: [], bearer: null, depth: 0, s: 0, path: null, goal: null,
          traceAt: 0, haltUntil: 0, checkAt: 0, orderAt: 0 });
      }
      c.units.push(u);
      u.data._column = c;
      order(c);
    },
    tick(dt) {
      if (!columns.length) return;
      const now = policy.now;
      for (const c of columns) step(c, now, dt);
      if (columns.some(c => c.phase === 'broken')) columns = columns.filter(c => c.phase !== 'broken');
    },
    snapshot: () => ({ b: columns.filter(c => c.bearer?.alive).map(c => c.bearer.n) }),
    get columns() { return columns; },
  };
}
