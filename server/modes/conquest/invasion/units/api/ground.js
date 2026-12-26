// Where a unit body can stand and how it gets there: floors, steps, falls, separation.
import { findFloor, fluid, NAV_CLASSES } from '../nav.js';
import { clamp, wrap } from '../util.js';

const GRAVITY = 24;
const MAX_FALL = 40;
/** Units at least this wide rise onto steps smoothly instead of snapping. */
const LARGE_RADIUS = 1.4;

export function installGround(kit) {
  const { system, engine, solidAt, structures, api } = kit;

  const clearanceOf = u => Math.max(1, Math.min(NAV_CLASSES[u.def.nav]?.clear ?? 2, Math.ceil(u.def.height)));

  /** Feet level under (x, z) at or below y, within `depth`; null over a longer drop. */
  function groundBelow(x, y, z, depth = 48) {
    const cx = Math.floor(x), cz = Math.floor(z), from = Math.floor(y + 0.01), end = Math.max(0, from - depth);
    const columns = solidAt.columns();
    if (columns) {
      const by = columns.topBelow(cx, cz, from - 1) + 1;
      return by > end ? by : null;
    }
    for (let by = from; by > end; by--) if (solidAt(cx, by - 1, cz)) return by;
    return null;
  }

  /** Feet level a ground unit would stand at after moving onto (x, z) from height `refY`, or null when it cannot. */
  function footing(u, x, z, refY = u.y) {
    const cls = NAV_CLASSES[u.def.nav] ?? NAV_CLASSES.infantry;
    const cx = Math.floor(x), cz = Math.floor(z), base = Math.floor(refY + 0.01), clear = clearanceOf(u);
    let free = true;
    for (let i = 0; i < clear && free; i++) if (solidAt(cx, base + i, cz)) free = false;
    const at = free ? refY : findFloor(solidAt, cx, cz, base + 1, cls.stepUp - 1, 0, clear);
    if (at < 0) return null;
    // Only waders step into water; a body that is in it already may still move.
    if (!cls.wade && wetAt(x, at, z) && !wetAt(u.x, u.y, u.z)) return null;
    return at;
  }

  /** Would a body at (x, y, z) come to stand in water? */
  function wetAt(x, y, z) {
    if (!engine.world?.getBlock) return false;
    const floor = groundBelow(x, y + 0.6, z);
    return floor !== null && fluid(engine.world.getBlock(Math.floor(x), floor, Math.floor(z)));
  }

  /** The yaw of a scripted motion: set at once, or swung over the motion by a body with a turn rate. */
  function headingFor(u, yaw) {
    if (!u.def.turnRate) { u.yaw = yaw; return () => {}; }
    return (unit, dt) => {
      const max = unit.def.turnRate * dt;
      unit.yaw = wrap(unit.yaw + clamp(wrap(yaw - unit.yaw), -max, max));
    };
  }

  function settle(u, dt) {
    const large = u.def.radius >= LARGE_RADIUS;
    let ground = groundBelow(u.x, u.y + (large ? 1.05 : 0.6), u.z);
    if (large && ground !== null && ground > u.y + 0.02) {
      u.y = Math.min(ground, u.y + 7 * dt);
      u.vy = 0;
      return;
    }
    if (ground === null || u.y > ground + 0.02) {
      u.vy = Math.max(-MAX_FALL, u.vy - GRAVITY * system.gravityScale * dt);
      u.y += u.vy * dt;
      if (ground !== null && u.y <= ground) { u.y = ground; u.vy = 0; }
    } else {
      u.y = ground;
      u.vy = 0;
    }
  }

  const neighbours = [];
  /** Push away from overlapping units (soft, bounded). */
  function separation(u) {
    neighbours.length = 0;
    system.grid.query(u.x, u.z, u.def.radius, neighbours);
    let px = 0, pz = 0;
    for (const o of neighbours) {
      if (o === u || o.def.nav === 'air') continue;
      const dx = u.x - o.x, dz = u.z - o.z, d = Math.hypot(dx, dz), min = u.def.radius + o.def.radius;
      if (d >= min) continue;
      // Heavier units barely yield to lighter ones.
      const share = o.def.radius / min, overlap = (min - d) * share;
      if (d < 1e-4) { px += (u.n & 1 ? 1 : -1) * overlap * 0.5; pz += (u.n & 2 ? 1 : -1) * overlap * 0.5; }
      else { px += dx / d * overlap; pz += dz / d * overlap; }
    }
    return [px * 4, pz * 4];
  }

  /** One horizontal step with step-up, sliding and gravity. Returns true when the body got anywhere. */
  function step(u, dt, dx, dz, speed) {
    const dist = Math.hypot(dx, dz);
    const length = Math.min(speed * dt, dist);
    let mx = dist > 1e-6 ? dx / dist * length : 0, mz = dist > 1e-6 ? dz / dist * length : 0;
    const [px, pz] = separation(u);
    mx += Math.max(-speed, Math.min(speed, px)) * dt;
    mz += Math.max(-speed, Math.min(speed, pz)) * dt;
    const probe = Math.min(u.def.radius, 1.2) * 0.8;
    const x0 = u.x, z0 = u.z;
    const attempt = (ax, az) => {
      if (Math.abs(ax) < 1e-6 && Math.abs(az) < 1e-6) return false;
      const l = Math.hypot(ax, az);
      const here = footing(u, u.x + ax, u.z + az, u.y);
      if (here === null) return false;
      // Probe the leading edge relative to the stepped floor at `here`, not the lagged `u.y`,
      // so wide/large bodies climb legal 1:1 slopes instead of failing `stepUp` across two columns.
      const cls = NAV_CLASSES[u.def.nav] ?? NAV_CLASSES.infantry;
      const leadRef = here > u.y ? here : (groundBelow(u.x + ax, here + 0.01, u.z + az, cls.drop) ?? here);
      const lead = footing(u, u.x + ax + ax / l * probe, u.z + az + az / l * probe, leadRef);
      if (lead === null) return false;
      u.x += ax; u.z += az;
      let rise = Math.max(here, Math.min(lead, here + cls.stepUp));
      // Large bodies climb a slope at a limited rate, but never sink more than a step below it.
      if (rise > u.y && u.def.radius >= LARGE_RADIUS) rise = Math.min(rise, Math.max(u.y + 7 * dt, rise - 0.95));
      if (rise > u.y) { u.y = rise; u.vy = 0; }
      return true;
    };
    const moved = attempt(mx, mz) || attempt(mx, 0) || attempt(0, mz);
    settle(u, dt);
    u.vx = (u.x - x0) / dt; u.vz = (u.z - z0) / dt;
    return moved;
  }

  function speedFactor(u) {
    const mods = u.data._speed;
    if (!mods) return 1;
    let k = 1;
    for (const key in mods) {
      if (mods[key].until && mods[key].until <= engine.now) delete mods[key];
      else k *= mods[key].factor;
    }
    return k;
  }

  /** Highest standing surface of column (x, z), looking down from `from`. */
  function topAt(x, z, from) {
    const top = (engine.world.dimensions?.sy ?? 96) - 1;
    const start = Math.min(top, Math.floor(from));
    return groundBelow(x, start, z, start) ?? 0;
  }

  /** A standable spot at or near (x, z), closest to height y, free of blocking structures; [x, y, z] or null. */
  function landingNear(u, x, y, z) {
    const clear = clearanceOf(u);
    for (let ring = 0; ring <= 3; ring++) {
      for (let k = 0, n = ring ? ring * 6 : 1; k < n; k++) {
        const px = x + Math.cos(k / n * Math.PI * 2) * ring, pz = z + Math.sin(k / n * Math.PI * 2) * ring;
        if (structures().blockingAt(px, pz)) continue;
        const floor = findFloor(solidAt, Math.floor(px), Math.floor(pz), Math.floor(y + 0.01), 4, 12, clear);
        if (floor >= 0) return [px, floor, pz];
      }
    }
    return null;
  }

  const scanHeadroom = 2.5;

  /** Does structure `s`, met in the column at (x, z), bar `u`? Also one left hanging over a crater; not one on a deck above. */
  function bars(s, u, x, z) {
    if (!(s.y + 4 > u.y)) return false;
    // cells[0] is the deepest foundation cell: a wall anchored up on its foundation still blocks.
    const bottom = Math.min(s.y, s.cells[0][1]), head = u.y + u.def.height;
    if (bottom < head) return true;
    if (bottom - head > 6) return false;
    const cx = Math.floor(x), cz = Math.floor(z);
    for (let y = Math.floor(head); y < bottom; y++) if (engine.solidAt(cx, y, cz)) return false;
    return true;
  }

  Object.assign(kit, { clearanceOf, groundBelow, footing, wetAt, headingFor, settle, step, speedFactor, topAt, landingNear, scanHeadroom, bars, LARGE_RADIUS });

  Object.assign(api, {
    stopMotion(u) { u.motion = null; },

    /** Highest solid surface of column (x, z), walls and roofs included. */
    topY(x, z) { return topAt(x, z, 4096); },

    groundY(x, z) {
      const top = (engine.world.dimensions?.sy ?? 96) - 1;
      return groundBelow(x, top, z, top) ?? 0;
    },
    solid: (x, y, z) => solidAt(Math.floor(x), Math.floor(y), Math.floor(z)),
  });
}
