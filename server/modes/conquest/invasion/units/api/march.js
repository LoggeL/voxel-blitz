// Ground movement of behaviors: the march along the flow field, direct steps, turning, pace.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { findFloor } from '../nav.js';
import { clamp, smooth, wrap, yawToward } from '../util.js';

/** A body with a turn rate starts to come round once its heading is this far off (rad), and settles this close. */
const TURN_START = 0.1, TURN_STOP = 0.015;

export function installMarch(kit) {
  const { system, engine, api, solidAt, structures, clearanceOf, wetAt, settle, topAt, step, headingFor, speedFactor, bars, hostiles, scanHeadroom } = kit;

  /**
   * True when the body can rise from (x0, y0, z0) to `high` and glide horizontally to (x1, y1, z1)
   * without clipping a blocking structure or solid wall — while ignoring disconnected roofs/bridges/canopies above.
   */
  function climbClear(x0, y0, z0, x1, y1, z1, clear) {
    const high = Math.max(y0, y1) + 0.3, hy = Math.floor(high);
    const sx0 = Math.floor(x0), sz0 = Math.floor(z0);
    for (let y = Math.floor(y0 + 0.01) + clear; y < hy + clear; y++) {
      if (solidAt(sx0, y, sz0)) return false;
    }
    const dx = x1 - x0, dz = z1 - z0, dist = Math.hypot(dx, dz) || 1;
    for (let t = 0.3; t <= dist; t += 0.35) {
      const px = x0 + dx / dist * t, pz = z0 + dz / dist * t;
      if (structures().blockingAt(px, pz)) return false;
      const cx = Math.floor(px), cz = Math.floor(pz);
      for (let k = 0; k < clear; k++) if (solidAt(cx, hy + k, cz)) return false;
    }
    return true;
  }

  /**
   * A body that has not got anywhere for 3 s while marching is wedged (a ledge the field
   * cut a corner over, a crater, rubble): it scrambles to a cheaper spot nearby, at most 3 m up,
   * never across a structure or into water. True when the scramble started.
   */
  function scramble(u, dt, field = system.nav.field(u.def.nav)) {
    const here = field ? field.index(u.x, u.z) : -1;
    const ownCost = here < 0 ? Infinity : field.cost[here];
    const s = u.data._wedge ??= { x: u.x, z: u.z, t: 0, tries: 0, best: ownCost };
    const madeProgress = ownCost < s.best - 8 || (u.x - s.x) ** 2 + (u.z - s.z) ** 2 > 6.25;
    if (madeProgress) { s.x = u.x; s.z = u.z; s.t = 0; s.tries = 0; s.best = ownCost; return false; }
    if (ownCost < s.best) s.best = ownCost;
    if ((s.t += dt) < 3) return false;
    s.t = 1.5;
    s.tries++;
    if (!field) return false;
    let bestCost = ownCost, best = null;
    const clear = clearanceOf(u), base = Math.floor(u.y + 0.01);
    const maxR = (ownCost >= 1e8 || s.tries >= 2 ? 6.5 : 4.5) + u.def.radius;
    for (let r = 1.5; r <= maxR && !best; r += 1) {
      for (let k = 0; k < 12; k++) {
        const dx = Math.cos(k / 6 * Math.PI), dz = Math.sin(k / 6 * Math.PI);
        const x = u.x + dx * r, z = u.z + dz * r, id = field.index(x, z);
        if (id < 0 || !(field.cost[id] < bestCost)) continue;
        const floor = findFloor(solidAt, Math.floor(x), Math.floor(z), base, 3, 6, clear);
        if (floor < 0 || wetAt(x, floor, z)) continue;
        if (!climbClear(u.x, u.y, u.z, x, floor, z, clear)) continue;
        bestCost = field.cost[id];
        best = [x, floor, z];
      }
    }
    // Second try in a tight pocket where every nearby reachable cell is lateral (slightly higher cost):
    // hop sideways onto open ground so the unit can go around the obstacle instead of freezing forever.
    if (!best && s.tries >= 2 && ownCost < 1e8) {
      let sideCost = ownCost + 25;
      for (let r = 2.5; r <= maxR && !best; r += 1) {
        for (let k = 0; k < 12; k++) {
          const dx = Math.cos(k / 6 * Math.PI), dz = Math.sin(k / 6 * Math.PI);
          const x = u.x + dx * r, z = u.z + dz * r, id = field.index(x, z);
          if (id < 0 || !(field.cost[id] < sideCost)) continue;
          const floor = findFloor(solidAt, Math.floor(x), Math.floor(z), base, 3, 6, clear);
          if (floor < 0 || wetAt(x, floor, z)) continue;
          if (!climbClear(u.x, u.y, u.z, x, floor, z, clear)) continue;
          sideCost = field.cost[id];
          best = [x, floor, z];
        }
      }
    }
    if (!best) return false;
    const x0 = u.x, y0 = u.y, z0 = u.z, [x1, y1, z1] = best, high = Math.max(y0, y1) + 0.3, dur = 1.2;
    api.setState(u, UNIT_STATE.CLIMB, dur * 1000);
    const turn = headingFor(u, yawToward(x1 - x0, z1 - z0));
    u.motion = { kind: 'climb', t: 0, step(unit, step) {
      this.t = Math.min(dur, this.t + step);
      turn(unit, step);
      const k = this.t / dur, run = smooth(Math.max(0, (k - 0.35) / 0.65));
      const nx = x0 + (x1 - x0) * run, nz = z0 + (z1 - z0) * run;
      const ny = k < 0.4 ? y0 + (high - y0) * smooth(k / 0.4) : high + (y1 - high) * smooth(Math.max(0, (k - 0.8) / 0.2));
      unit.vx = (nx - unit.x) / step; unit.vy = (ny - unit.y) / step; unit.vz = (nz - unit.z) / step;
      unit.x = nx; unit.y = ny; unit.z = nz;
      return this.t >= dur;
    } };
    return true;
  }

  /**
   * The march heading of a body with a turn rate: toward where the field leads over the next several metres
   * (the next 2 m cell flips between its eight neighbours), low-passed, and left alone while it is within a few
   * degrees. Returns the share of its speed it makes while it is still coming round.
   */
  function steer(u, dt, tx, tz, field = system.nav.field(u.def.nav)) {
    const reach = 6 + u.def.radius * 2;
    let px = tx, pz = tz;
    for (let k = 0; field && k < 12 && Math.hypot(px - u.x, pz - u.z) < reach; k++) {
      const i = field.index(px, pz), n = i < 0 ? null : field.next(px, field.height[i], pz);
      if (!n || n.arrived) break;
      px = n.x; pz = n.z;
    }
    if (Math.hypot(px - u.x, pz - u.z) < 0.5) return 1;
    const want = yawToward(px - u.x, pz - u.z), now = engine.now;
    const s = u.data._steer ??= { yaw: u.yaw, on: false, at: now };
    if (now - s.at > 500) s.yaw = u.yaw;
    s.at = now;
    s.yaw = wrap(s.yaw + wrap(want - s.yaw) * Math.min(1, dt / 0.5));
    const off = Math.abs(wrap(s.yaw - u.yaw));
    if (off > TURN_START) s.on = true;
    else if (off < TURN_STOP) s.on = false;
    if (s.on) api.face(u, u.x - Math.sin(s.yaw), u.z - Math.cos(s.yaw), 8, dt);
    return 1 - 0.55 * clamp((Math.abs(wrap(want - u.yaw)) - 0.6) / 1.2, 0, 1);
  }

  const side = { x: 0, z: 0 };
  /** The waypoint of a unit that keeps a lane of its band: off to the side where the field is open there, else null. */
  function lane(u, field, tx, tz, squad) {
    const dx = tx - u.x, dz = tz - u.z, d = Math.hypot(dx, dz);
    if (d < 0.3) return null;
    // The share of the push that lies across the way.
    const k = (squad.px * -dz + squad.pz * dx) / d, x = u.x + dx / d * 2 - dz / d * 2 * k, z = u.z + dz / d * 2 + dx / d * 2 * k;
    const id = Math.abs(k) < 0.1 ? -1 : field.index(x, z), here = field.index(u.x, u.z);
    if (id < 0 || !(field.cost[id] < 1e8) || Math.abs(field.height[id] - u.y) > 1.2 || structures().blockingAt(x, z)) return null;
    // Never shove a squad member laterally into a deep pit/crater or water off a narrow lane or bridge.
    if (here >= 0 && field.cost[here] < 1e8 && field.cost[id] > field.cost[here] + 25) return null;
    if (!field.cls.wade && wetAt(x, field.height[id], z)) return null;
    side.x = x; side.z = z;
    return side;
  }

  /** Pick a safe lateral sidestep direction (+1 or -1), preferring lower flow-field cost and avoiding drops/water. */
  function detourSide(u, field, dx, dz, d) {
    const fallback = (u.n + Math.floor(engine.now / 2500)) & 1 ? 1 : -1;
    if (!field) return fallback;
    const reach = Math.max(2, u.def.radius + 1.2);
    const lx = u.x - dz / d * reach, lz = u.z + dx / d * reach;
    const rx = u.x + dz / d * reach, rz = u.z - dx / d * reach;
    const li = field.index(lx, lz), ri = field.index(rx, rz);
    const ok = (id, x, z) => id >= 0 && field.cost[id] < 1e8 && Math.abs(field.height[id] - u.y) <= field.cls.stepUp + 1 && (field.cls.wade || !wetAt(x, field.height[id], z));
    const lOk = ok(li, lx, lz), rOk = ok(ri, rx, rz);
    if (!lOk && !rOk) return 0;
    if (lOk && !rOk) return 1;
    if (rOk && !lOk) return -1;
    if (field.cost[li] < field.cost[ri] - 2) return 1;
    if (field.cost[ri] < field.cost[li] - 2) return -1;
    return fallback;
  }

  /**
   * A wrecker (fieldworks.js) walks up to the piece it was sent at; beside it the piece counts as what blocks the way.
   * Null without an order, or once the piece is gone or cannot be reached.
   */
  function wreckStep(u, dt, speed) {
    const order = u.data.wreck, s = order && structures().get(order.id);
    if (!s || engine.now >= order.until) { if (order) u.data.wreck = null; return null; }
    const b = s.bounds, x = clamp(u.x, b.x0 + 0.3, b.x1 - 0.3), z = clamp(u.z, b.z0 + 0.3, b.z1 - 0.3), d = Math.hypot(x - u.x, z - u.z);
    if (d <= Math.min(u.def.radius, 2) + 1) {
      if (d > 0.05) api.face(u, x, z, 8, dt);
      settle(u, dt);
      u.vx = u.vz = 0;
      return { status: 'blocked', structure: s };
    }
    const x0 = u.x, z0 = u.z;
    const moved = api.moveToward(u, dt, x, z, { speed });
    order.stuck = moved && (u.x - x0) ** 2 + (u.z - z0) ** 2 > (speed * dt * 0.2) ** 2 ? 0 : (order.stuck ?? 0) + dt;
    if (order.stuck > 1.5) { u.data.wreck = null; u.data.wreckAt = engine.now + 9000; }
    return { status: 'moving', structure: null };
  }

  Object.assign(api, {
    /** The light work this unit was sent to tear down, or null. */
    wreckTarget: u => (u.data.wreck && engine.now < u.data.wreck.until ? structures().get(u.data.wreck.id) : null),

    advance(u, dt, { speed = u.def.speed, stopRange = null, field: customField = null, goal: customGoal = null } = {}) {
      if (u.motion) return { status: 'moving', structure: null };
      if (!customField && !customGoal && u.data.wreck) {
        const wrecking = wreckStep(u, dt, speed);
        if (wrecking) return wrecking;
      }
      speed *= speedFactor(u);
      const goal = customGoal ?? api.objective();
      const stop = stopRange ?? (goal.radius ?? 12) * 0.5;
      const squad = customField || customGoal ? null : u.squad;
      if (squad?.hold || (Math.hypot(u.x - goal.x, u.z - goal.z) <= stop && Math.abs(u.y - goal.y) < 8)) {
        const x0 = u.x, z0 = u.z;
        step(u, dt, 0, 0, speed);
        u.vx = (u.x - x0) / dt; u.vz = (u.z - z0) / dt;
        return { status: 'arrived', structure: null };
      }
      let tx = goal.x, tz = goal.z;
      const field = customField ?? system.nav.field(u.def.nav);
      if (!customField) {
        const idx = field ? field.index(u.x, u.z) : -1;
        if (!field || idx < 0 || field.cost[idx] >= 1e9) system.nav.ensureCovers(u.x, u.z, u.def.nav);
      }
      const next = field?.next(u.x, u.y, u.z);
      if (next && !next.arrived) {
        tx = next.x; tz = next.z;
        if (squad && (squad.px || squad.pz)) {
          const beside = lane(u, field, tx, tz, squad);
          if (beside) { tx = beside.x; tz = beside.z; }
        }
      }
      if (squad) speed *= squad.pace;
      const dx = tx - u.x, dz = tz - u.z, d = Math.hypot(dx, dz) || 1;
      // A blocking structure between here and the waypoint stops the unit: it has to break it.
      const r = Math.min(u.def.radius, 2);
      for (let k = 0.4; k <= r + 1.1; k += 0.35) {
        const wx = u.x + dx / d * k, wz = u.z + dz / d * k, s = structures().blockingAt(wx, wz);
        if (s && bars(s, u, wx, wz)) {
          api.face(u, s.x + 0.5, s.z + 0.5, 8, dt);
          settle(u, dt);
          u.vx = u.vz = 0;
          return { status: 'blocked', structure: s };
        }
      }
      if (u.def.nav !== 'giant' && speed > 1 && scramble(u, dt, field)) return { status: 'moving', structure: null };
      if (u.def.turnRate) speed *= steer(u, dt, tx, tz, field);
      else api.face(u, tx, tz, 8, dt);
      const x0 = u.x, z0 = u.z;
      let moved = step(u, dt, dx, dz, speed);
      // A few centimetres of slide along a ledge is not headway.
      if (!moved || (u.x - x0) * dx + (u.z - z0) * dz < 0.2 * Math.min(speed * dt, d) * d) {
        // Wedged: sidestep toward the safer/lower-cost side (never off a narrow bridge/ramp), giants break what is in the way.
        u.data._stuck = (u.data._stuck ?? 0) + dt;
        if (u.def.nav === 'giant' && u.data._stuck > 0.5) {
          u.data._stuck = 0;
          api.breakTerrain(u.x + dx / d * (r + 1), u.y + 1.5, u.z + dz / d * (r + 1), 2.5);
        } else if (u.data._stuck > 0.6) {
          const pick = detourSide(u, field, dx, dz, d);
          if (pick) moved = step(u, dt, -dz * pick, dx * pick, speed);
        }
      } else u.data._stuck = 0;
      return { status: moved ? 'moving' : 'blocked', structure: null };
    },

    /**
     * m/s for a body that marches at `speed` while no soldier or crewed hull is within `far` metres and is down
     * to its own def.speed by the time one is `near`. Feed it to advance; it changes by at most `rate` per second.
     */
    pace(u, dt, { speed, near = 140, far = 185, rate = 0.5 }) {
      const d = u.data, now = engine.now;
      if (now >= (d._paceAt ?? 0)) {
        d._paceAt = now + 400;
        let sq = far * far;
        for (const t of hostiles()) sq = Math.min(sq, (t.x - u.x) ** 2 + (t.z - u.z) ** 2);
        const k = clamp((Math.sqrt(sq) - near) / (far - near), 0, 1);
        d._paceWant = u.def.speed + (speed - u.def.speed) * k * k * (3 - 2 * k);
      }
      d._pace ??= d._paceWant;
      d._pace += clamp(d._paceWant - d._pace, -rate * dt, rate * dt);
      return d._pace;
    },

    moveToward(u, dt, x, z, { speed = u.def.speed } = {}) {
      if (u.motion) return false;
      const dx = x - u.x, dz = z - u.z;
      if (dx * dx + dz * dz > 0.01) api.face(u, x, z, 10, dt);
      // Standing walls stop a unit by their voxels; one left hanging over a crater has none at body height.
      const d = Math.hypot(dx, dz) || 1, wx = u.x + dx / d * (u.def.radius + 0.5), wz = u.z + dz / d * (u.def.radius + 0.5);
      const s = structures().blockingAt(wx, wz);
      if (s && Math.min(s.y, s.cells[0][1]) >= u.y + u.def.height && bars(s, u, wx, wz)) return false;
      return step(u, dt, dx, dz, speed * speedFactor(u));
    },

    face(u, x, z, turnRate = 8, dt = 1 / 60) {
      const want = yawToward(x - u.x, z - u.z);
      const delta = wrap(want - u.yaw), max = Math.min(turnRate, u.def.turnRate ?? Infinity) * dt;
      u.yaw = wrap(u.yaw + Math.max(-max, Math.min(max, delta)));
      return Math.abs(delta) <= max + 1e-6;
    },

    aim(u, x, y, z) {
      const dx = x - u.x, dy = y - (u.y + u.def.height * 0.75), dz = z - u.z;
      u.aimYaw = yawToward(dx, dz);
      u.aimPitch = Math.atan2(dy, Math.hypot(dx, dz));
    },

    localToWorld(u, [lx, ly, lz]) {
      const c = Math.cos(u.yaw), s = Math.sin(u.yaw);
      return [u.x + lx * c + lz * s, u.y + ly, u.z - lx * s + lz * c];
    },

    /** Named speed multiplier for advance / moveToward / fly / hover. factor 1 removes it; ms > 0 expires it. */
    speedMul(u, key, factor, ms = 0) {
      const mods = u.data._speed ??= {};
      if (factor === 1) delete mods[key];
      else mods[key] = { factor, until: ms > 0 ? engine.now + ms : 0 };
    },
    speedOf: u => u.def.speed * speedFactor(u),
  });
}
