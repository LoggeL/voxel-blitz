// Scripted motions that replace a unit's update: climb, leap, hop, charge, fling, crash.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { findFloor, fluid } from '../nav.js';
import { round2, smooth, wrap, yawToward } from '../util.js';

const FLING_GRAVITY = 20;
/** Where a thrown body may come down when the straight line is no good: [turn, share of the distance]. */
const FLING_TRIES = [[0, 1], [0, 0.8], [0.3, 0.9], [-0.3, 0.9], [0, 0.6], [0.5, 0.65], [-0.5, 0.65], [0, 0.4]];

export function installMotions(kit) {
  const { system, policy, engine, api, solidAt, structures, clearanceOf, footing, settle, topAt, landingNear, step, headingFor, speedFactor, hurtSoldier, throwSoldier, weaponKey, scanHeadroom } = kit;

  /** Arc motion from the unit's feet to `to`, high enough to clear what lies between; false when it is too high. */
  function arcMotion(u, to, { kind, maxHeight, durationMs, speed, shape, clearance, onLand, thrown = false }) {
    if (u.motion || !u.alive) return false;
    const land = landingNear(u, to[0], to[1], to[2]);
    if (!land) return false;
    const x0 = u.x, y0 = u.y, z0 = u.z, [x1, y1, z1] = land;
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const curve = thrown ? t => 4 * t * (1 - t) : t => Math.pow(Math.sin(Math.PI * t), shape), ease = thrown ? t => t : smooth;
    let h = clearance, peak = Math.max(y0, y1);
    const samples = Math.max(2, Math.ceil(dist / 0.5));
    for (let i = 1; i < samples; i++) {
      const t = i / samples, base = y0 + (y1 - y0) * t;
      const top = topAt(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, Math.max(y0, y1) + maxHeight + scanHeadroom);
      peak = Math.max(peak, top);
      if (top > base) h = Math.max(h, (top + 0.3 - base) / Math.max(0.25, curve(ease(t))));
    }
    if (peak - y0 > maxHeight + 0.05) return false;
    const dur = durationMs ? durationMs / 1000 : Math.min(2.6, Math.max(0.7, dist / speed + 0.35));
    api.setState(u, UNIT_STATE.JUMP, dur * 1000);
    const turn = headingFor(u, dist > 0.1 ? yawToward(x1 - x0, z1 - z0) : u.yaw);
    u.motion = { kind, t: 0, onLand, step(unit, dt) {
      this.t = Math.min(1, this.t + dt / dur);
      turn(unit, dt);
      const k = ease(this.t);
      const nx = x0 + (x1 - x0) * k, nz = z0 + (z1 - z0) * k, ny = y0 + (y1 - y0) * k + h * curve(k);
      unit.vx = (nx - unit.x) / dt; unit.vy = (ny - unit.y) / dt; unit.vz = (nz - unit.z) / dt;
      unit.x = nx; unit.y = ny; unit.z = nz;
      return this.t >= 1;
    } };
    return true;
  }

  /** The first standable point beyond the blocking structure in front of the unit, or null. */
  function beyondObstacle(u, range) {
    const goal = api.objective();
    const fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw);
    const gd = Math.hypot(goal.x - u.x, goal.z - u.z) || 1;
    for (const [dx, dz] of [[fx, fz], [(goal.x - u.x) / gd, (goal.z - u.z) / gd]]) {
      let seen = false;
      for (let k = 0.3; k <= range; k += 0.4) {
        if (structures().blockingAt(u.x + dx * k, u.z + dz * k)) { seen = true; continue; }
        if (!seen) { if (k > u.def.radius + 3.5) break; continue; }
        const x = u.x + dx * (k + u.def.radius + 0.6), z = u.z + dz * (k + u.def.radius + 0.6);
        if (structures().blockingAt(x, z)) continue;
        return [x, u.y, z];
      }
    }
    return null;
  }

  /** Metres from a wall or a floor edge a thrown body comes down in front of. */
  const SLAM_GAP = 0.6;
  /** Can `u` go on from the floor (x, y, z), or is it dead there anyway (water)? A field that is still missing answers no question. */
  function canLand(u, x, y, z) {
    if (y < 1 || structures().blockingAt(x, z)) return false;
    if (isWet(x, y, z)) return true;
    const field = system.nav.field(u.def.nav);
    if (!field) return true;
    // Off the field, or in a cell nothing reached, there is no way back.
    const i = field.index(x, z);
    return i >= 0 && field.cost[i] < 1e8 && Math.abs(field.height[i] - y) <= 2;
  }
  const isWet = (x, y, z) => fluid(engine.world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z)));

  /**
   * The arc of a body thrown from its feet along (dx, dz): it flies `dist` metres and `apex` high unless masonry stops
   * it (`slam`: it drops at the foot of the wall). Null when it would come down where it can neither walk nor die.
   */
  function flight(u, dx, dz, dist, apex) {
    const x0 = u.x, y0 = u.y, z0 = u.z, r = Math.min(u.def.radius, 0.9), clear = clearanceOf(u);
    const up = Math.sqrt(2 * apex / FLING_GRAVITY), vy = up * FLING_GRAVITY, speed = dist / (2 * up);
    let run = 0, slam = false, t = 0, y = y0;
    // Follow the parabola until it meets something: a wall, a roof or the ground.
    for (const h = 0.05; t < 6; t += h) {
      const ny = y0 + vy * (t + h) - FLING_GRAVITY * (t + h) ** 2 / 2, next = speed * (t + h);
      const px = x0 + dx * (next + r), pz = z0 + dz * (next + r), falling = ny < y;
      let hit = false;
      for (let k = 0; k < clear && !hit; k++) hit = solidAt(Math.floor(px), Math.floor(Math.max(ny, 0) + 0.3 + k), Math.floor(pz));
      if (hit) {
        // Going down onto a floor is a landing, anything else a wall.
        slam = !(falling && !solidAt(Math.floor(px), Math.floor(ny + 1.4), Math.floor(pz)));
        if (slam) run = Math.max(0, run - SLAM_GAP);
        break;
      }
      run = next; y = ny;
      if (falling && solidAt(Math.floor(x0 + dx * run), Math.floor(y - 0.3), Math.floor(z0 + dz * run))) break;
      if (y < 1) break;
    }
    const x = x0 + dx * run, z = z0 + dz * run;
    const floor = findFloor(solidAt, Math.floor(x), Math.floor(z), Math.floor(Math.max(1, y) + 0.5), 1, 24, clear);
    return floor >= 0 && canLand(u, x, floor, z) ? { x, y: floor, z, slam, wet: isWet(x, floor, z) } : null;
  }

  Object.assign(api, {
    /**
     * Throw a machine: from where it stands along (dx, dz), `dist` metres far and `apex` high. It lands on ground it can
     * walk back from, in water, or at the foot of the wall it hits; when there is none in reach it goes straight up and
     * comes down where it stood. onLand(u, { drop, slam, wet, flown }) deals out what the fall costs. Returns the flight
     * { ms, x, y, z, slam, wet } or null: emplacements, flyers, bosses and bodies that crash or power down are not thrown.
     */
    fling(u, { dx, dz, dist, apex, onLand = null }) {
      if (!u.alive || u.def.static || u.def.boss || u.def.nav === 'air' || u.motion?.invulnerable || u.motion?.kind === 'crash') return null;
      const n = Math.hypot(dx, dz) || 1;
      let to = null, high = apex;
      for (const [turn, share] of FLING_TRIES) {
        const c = Math.cos(turn), s = Math.sin(turn);
        to = flight(u, (dx * c - dz * s) / n, (dx * s + dz * c) / n, dist * share, apex);
        if (to) break;
      }
      const x0 = u.x, y0 = u.y, z0 = u.z;
      if (!to) {
        // Under a roof it only gets as high as the roof.
        const top = Math.floor(y0 + u.def.height), cx = Math.floor(x0), cz = Math.floor(z0);
        for (high = 0.4; high < apex && !solidAt(cx, Math.floor(top + high), cz);) high += 0.5;
        to = { x: x0, y: y0, z: z0, slam: false, wet: false };
      }
      const peak = Math.max(y0, to.y) + Math.max(0.4, high - Math.max(0, to.y - y0));
      const rise = Math.sqrt(2 * (peak - y0) / FLING_GRAVITY), fall = Math.sqrt(2 * (peak - to.y) / FLING_GRAVITY), dur = rise + fall;
      const flown = Math.hypot(to.x - x0, to.z - z0), spin = (u.n & 1 ? 1 : -1) * 7;
      u.motion = null;
      api.setState(u, UNIT_STATE.JUMP, dur * 1000);
      u.motion = { kind: 'fling', t: 0, onLand: (unit, own) => onLand?.(unit, { drop: peak - to.y, slam: to.slam, wet: to.wet, flown }, own), step(unit, dt) {
        this.t = Math.min(dur, this.t + dt);
        const k = this.t / dur, at = this.t - rise;
        const nx = x0 + (to.x - x0) * k, nz = z0 + (to.z - z0) * k, ny = this.t >= dur ? to.y : peak - FLING_GRAVITY * at * at / 2;
        unit.yaw = wrap(unit.yaw + spin * dt);
        unit.vx = (nx - unit.x) / dt; unit.vy = (ny - unit.y) / dt; unit.vz = (nz - unit.z) / dt;
        unit.x = nx; unit.y = ny; unit.z = nz;
        return this.t >= dur;
      } };
      return { ms: Math.round(dur * 1000), ...to };
    },

    /** Climb over the obstacle in front (or toward {x, z}) if it is at most maxHeight tall and maxDepth deep. */
    tryClimb(u, { maxHeight = 2.2, maxDepth = 6, speed = 2.2, toward = null } = {}) {
      if (u.motion || !u.alive) return false;
      let dx = -Math.sin(u.yaw), dz = -Math.cos(u.yaw);
      if (toward) { const d = Math.hypot(toward.x - u.x, toward.z - u.z) || 1; dx = (toward.x - u.x) / d; dz = (toward.z - u.z) / d; }
      const clear = clearanceOf(u), base = Math.floor(u.y + 0.01);
      let first = -1, top = u.y, land = null;
      for (let k = 0.2; k <= u.def.radius + maxDepth + 2.5; k += 0.3) {
        const x = u.x + dx * k, z = u.z + dz * k;
        const surface = topAt(x, z, u.y + maxHeight + scanHeadroom);
        if (surface > u.y + 1.05 || structures().blockingAt(x, z)) {
          if (first < 0) { if (k > u.def.radius + 2.4) return false; first = k; }
          top = Math.max(top, surface);
          if (top - u.y > maxHeight + 0.05) return false;
          continue;
        }
        if (first < 0) { if (k > u.def.radius + 2.4) return false; continue; }
        const px = u.x + dx * (k + 0.5), pz = u.z + dz * (k + 0.5);
        const floor = findFloor(solidAt, Math.floor(px), Math.floor(pz), base, 1, 8, clear);
        if (floor >= 0 && !structures().blockingAt(px, pz)) { land = [px, floor, pz]; break; }
      }
      if (!land || first < 0) return false;
      const x0 = u.x, y0 = u.y, z0 = u.z, [x1, y1, z1] = land, high = top + 0.05;
      const pace = speed * speedFactor(u);
      const up = (high - y0) / pace, over = Math.hypot(x1 - x0, z1 - z0) / (pace * 1.3), down = (high - y1) / (pace * 1.8);
      const dur = up + over + down;
      api.setState(u, UNIT_STATE.CLIMB, dur * 1000);
      const turn = headingFor(u, yawToward(dx, dz));
      u.motion = { kind: 'climb', t: 0, step(unit, step) {
        this.t = Math.min(dur, this.t + step);
        turn(unit, step);
        let nx, ny, nz;
        if (this.t < up) { nx = x0; nz = z0; ny = y0 + (high - y0) * (this.t / up); }
        else if (this.t < up + over) { const k = (this.t - up) / over; nx = x0 + (x1 - x0) * k; nz = z0 + (z1 - z0) * k; ny = high; }
        else { const k = down > 0 ? (this.t - up - over) / down : 1; nx = x1; nz = z1; ny = high + (y1 - high) * k; }
        unit.vx = (nx - unit.x) / step; unit.vy = (ny - unit.y) / step; unit.vz = (nz - unit.z) / step;
        unit.x = nx; unit.y = ny; unit.z = nz;
        return this.t >= dur;
      } };
      return true;
    },

    /** Ballistic jump onto (or next to) `to`, at least `rise` metres high; `thrown`: a true parabola. False when no landing spot exists or the way is higher than maxHeight. */
    leap(u, to, { maxHeight = 5, durationMs = 0, speed = 11, rise = 1.2, thrown = false, onLand = null } = {}) {
      return arcMotion(u, to, { kind: 'leap', maxHeight, durationMs, speed, shape: 0.75, clearance: rise, onLand, thrown });
    },
    /** Jetpack hop: rises fast, crosses flat, drops. */
    hop(u, to, { maxHeight = 9, durationMs = 0, speed = 7, onLand = null } = {}) {
      return arcMotion(u, to, { kind: 'hop', maxHeight, durationMs, speed, shape: 0.4, clearance: 2.5, onLand });
    },
    leapOver(u, { range = 12, ...opts } = {}) {
      const to = beyondObstacle(u, range);
      return to ? api.leap(u, to, opts) : false;
    },
    hopOver(u, { range = 16, ...opts } = {}) {
      const to = beyondObstacle(u, range);
      return to ? api.hop(u, to, opts) : false;
    },

    /**
     * Charge toward (x, z): windupMs of WINDUP, then SPECIAL at `speed`. The first wall contact hits every
     * structure within `width` at once; soldiers and hulls in the way are hit once. Ends in STAGGER.
     */
    charge(u, { x, z, windupMs = 900, speed = 14, maxDist = 40, width = u.def.radius * 2 + 3, structureDamage = 2000,
      damage = 90, vehicleDamage = damage * 3, knockback = 16, stunMs = 3000, through = false, style = 'stomp', onEnd = null }) {
      if (u.motion || !u.alive || u.state === UNIT_STATE.STAGGER) return false;
      const len = Math.hypot(x - u.x, z - u.z);
      if (!(len > 0.5)) return false;
      const dx = (x - u.x) / len, dz = (z - u.z) / len;
      const turn = headingFor(u, yawToward(dx, dz));
      api.setState(u, UNIT_STATE.WINDUP, windupMs);
      const reach = Math.min(len, maxDist);
      api.telegraph(u.x + dx * reach, api.groundY(u.x + dx * reach, u.z + dz * reach), u.z + dz * reach, width / 2, windupMs, style);
      const hitSet = new Set();
      u.motion = { kind: 'charge', wait: windupMs / 1000, run: 0, step(unit, step) {
        turn(unit, step);
        if (this.wait > 0) {
          this.wait -= step;
          settle(unit, step);
          unit.vx = unit.vz = 0;
          if (this.wait <= 0) api.setState(unit, UNIT_STATE.SPECIAL);
          return false;
        }
        const nose = unit.def.radius + 0.8;
        let walls = 0, stood = 0;
        for (const s of structures().near(unit.x + dx * nose, unit.z + dz * nose, width / 2 + 2)) {
          if (hitSet.has(s.id) || s.stage >= 3) continue;
          const inside = s.cells.some(([cx, cy, cz]) => {
            const rx = cx + 0.5 - unit.x, rz = cz + 0.5 - unit.z, along = rx * dx + rz * dz, side = Math.abs(rx * dz - rz * dx);
            return along > -0.5 && along < nose + 2 && side <= width / 2 && cy < unit.y + unit.def.height;
          });
          if (!inside) continue;
          hitSet.add(s.id);
          walls++;
          structures().damage(s.id, structureDamage, unit);
          if (structures().get(s.id) === s) stood++;
        }
        if (walls) api.fx('boom', round2(unit.x + dx * nose), round2(unit.y + 1.2), round2(unit.z + dz * nose), round2(width / 2), style);
        for (const t of api.enemiesNear(unit.x + dx * nose * 0.6, unit.y, unit.z + dz * nose * 0.6, unit.def.radius + 1.8)) {
          if (hitSet.has(t.id)) continue;
          hitSet.add(t.id);
          if (t.kind === 'vehicle') { api.damageVehicle(unit, t, vehicleDamage, { cls: 'he' }); continue; }
          if (!policy.canDamage(unit.body, t.ref)) continue;
          if (!hurtSoldier(unit, t.ref, damage, weaponKey('melee'), [t.x, t.y + 1, t.z])) throwSoldier(t.ref, dx, dz, knockback, knockback * 0.35);
        }
        let done = stood > 0 || (walls > 0 && !through);
        if (!done) {
          const x0 = unit.x, z0 = unit.z;
          const moved = step > 0 && this.step_(unit, step);
          this.run += Math.hypot(unit.x - x0, unit.z - z0);
          done = !moved || this.run >= maxDist;
        }
        if (done) {
          unit.motion = null;
          api.stagger(unit, stunMs);
          onEnd?.(unit, api);
        }
        return false;
      }, step_(unit, step) {
        const pace = speed * speedFactor(unit) * step, nx = unit.x + dx * pace, nz = unit.z + dz * pace;
        const ground = footing(unit, nx + dx * 0.6, nz + dz * 0.6);
        if (ground === null) return false;
        unit.x = nx; unit.z = nz;
        if (ground > unit.y) unit.y = Math.min(ground, unit.y + 10 * step);
        settle(unit, step);
        unit.vx = dx * speed; unit.vz = dz * speed;
        return true;
      } };
      return true;
    },

    /** Fall out of the sky: spins, explodes on impact with `opts` (as api.explode), then dies. */
    crash(u, opts = {}) {
      if (!u.alive || u.motion?.kind === 'crash') return false;
      api.setState(u, UNIT_STATE.DYING);
      const spin = opts.spin ?? (u.n & 1 ? 3 : -3);
      let vx = u.vx * 0.7, vz = u.vz * 0.7, vy = Math.min(0, u.vy), age = 0;
      u.motion = { kind: 'crash', invulnerable: true, step(unit, step) {
        age += step;
        vy = Math.max(-38, vy - 16 * step);
        unit.x += vx * step; unit.y += vy * step; unit.z += vz * step;
        unit.vx = vx; unit.vy = vy; unit.vz = vz;
        unit.yaw = wrap(unit.yaw + spin * step);
        if (age < 7 && !solidAt(Math.floor(unit.x), Math.floor(unit.y), Math.floor(unit.z))) return false;
        unit.y = Math.max(unit.y, topAt(unit.x, unit.z, unit.y + 4));
        const credit = unit.data._credit ?? null, key = credit?.weapon ?? weaponKey('crash');
        api.explode(unit.x, unit.y + 1, unit.z, { radius: 6, damage: 100, structureDamage: 600, style: 'shell', owner: unit,
          credit: credit?.attacker ?? null, ...opts });
        unit.motion = null;
        unit.hp = 0;
        if (unit.alive) engine.killPlayer(unit.body, credit?.attacker ?? null, key, false);
        if (unit.alive) system.kill(unit);
        return false;
      } };
      return true;
    },
  });
}
