// Machines in the air: the scripted motion of everything a relic knocks off its feet. It flies on a real arc against
// the voxels, breaks what it is carrying (`load`) on the wall or the ground, takes others down with it and comes to
// rest on ground its kind can stand on. What cannot find any is broken there.
import { TOSS_GRAVITY } from '../../../../../../shared/invasion/extras/relics.js';
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { NAV_CLASSES, findFloor, fluid } from '../../units/nav.js';

/** How much of the push arrives, by armour. */
const WEIGHT = Object.freeze({ light: 1, medium: 0.8, heavy: 0.36 });
const LOCKED = new Set(['crash', 'powerdown', 'relicwell']);
const MAX_AIR_S = 6;
/** Speed (m/s) a landing forgives, and the damage of every m/s above it. */
const SOFT = 9, HARD = 6;

export function createToss(kit, { onFar }) {
  const { solid } = kit;
  const clearance = u => (NAV_CLASSES[u.def.nav]?.clear ?? Math.max(1, Math.ceil(u.def.height)));

  /** Standable, dry ground at or near (x, y, z) for this machine: [x, y, z] or null. */
  function floorNear(u, x, y, z) {
    const clear = clearance(u), at = kit.engine.solidAt;
    for (let ring = 0; ring <= 4; ring++) {
      for (let i = 0, n = ring ? ring * 6 : 1; i < n; i++) {
        const px = x + Math.cos(i / n * Math.PI * 2) * ring, pz = z + Math.sin(i / n * Math.PI * 2) * ring;
        if (!kit.inBounds(px, pz) || kit.policy.structures?.blockingAt?.(px, pz)) continue;
        const fx = Math.floor(px), fz = Math.floor(pz), floor = findFloor(at, fx, fz, Math.floor(y + 0.01), 3, 14, clear);
        if (floor >= 0 && !fluid(kit.engine.world.getBlock(fx, floor, fz))) return [px, floor, pz];
      }
    }
    return null;
  }

  const weightOf = u => (u.def.static || u.def.boss || u.def.nav === 'giant' ? 0
    : u.def.nav === 'air' && u.def.armor !== 'light' && u.def.armor !== 'medium' ? 0 : WEIGHT[u.def.armor] ?? 0);

  function canToss(u) {
    return u.alive && weightOf(u) > 0 && !LOCKED.has(u.motion?.kind) && !u.motion?.invulnerable;
  }

  /** opts: { owner, key, load: damage it breaks with on impact, depth, far: may count as a long hit } */
  function toss(u, vx, vy, vz, opts = {}) {
    if (!canToss(u)) return false;
    const w = weightOf(u), before = u.motion;
    // Hit again in the air: the flight goes on from here, and so does the bill.
    const again = before?.kind === 'relictoss' ? before : null;
    // A leap that was knocked out of the air still ends for its behavior.
    const landed = again ? again.landed : before?.onLand ?? null;
    u.api.setState(u, UNIT_STATE.STAGGER, MAX_AIR_S * 1000);
    u.y += 0.08;
    u.motion = {
      kind: 'relictoss', t: 0, vx: vx * w, vy: vy * Math.min(1, w * 1.15), vz: vz * w, landed,
      owner: opts.owner ?? null, key: opts.key, load: (opts.load ?? 0) + (again ? again.load * 0.5 : 0), depth: opts.depth ?? 0,
      x0: again?.x0 ?? u.x, y0: again?.y0 ?? u.y, z0: again?.z0 ?? u.z, far: opts.far !== false, hits: null,
      step(unit, dt) { return fly(unit, this, dt); },
      onLand(unit, api) {
        landed?.(unit, api);
        if (unit.alive && !unit.motion) api.stagger(unit, unit.def.armor === 'heavy' ? 500 : 1500);
      },
    };
    kit.push('toss', u.n, u.motion.vx, u.motion.vy, u.motion.vz);
    return true;
  }

  function fly(u, m, dt) {
    m.t += dt;
    m.vy = Math.max(-34, m.vy - TOSS_GRAVITY * dt);
    const speed = Math.hypot(m.vx, m.vy, m.vz), steps = Math.max(1, Math.ceil(speed * dt / 0.45)), h = dt / steps;
    const tall = Math.max(0.6, Math.min(2.4, u.def.height - 0.2));
    for (let i = 0; i < steps; i++) {
      const nx = u.x + m.vx * h, nz = u.z + m.vz * h;
      if (!kit.inBounds(nx, nz) || solid(nx, u.y + 0.4, nz) || solid(nx, u.y + tall, nz)) {
        // Over a kerb, else flat against the wall: what is left of the arc is a drop down its face.
        if (kit.inBounds(nx, nz) && !solid(nx, u.y + 1.1, nz) && !solid(nx, u.y + 1.1 + tall, nz)) { u.y = Math.floor(u.y + 0.4) + 1.02; continue; }
        const slam = Math.hypot(m.vx, m.vz);
        m.vx *= -0.16; m.vz *= -0.16; m.vy = Math.min(m.vy, 2);
        if (slam > 7) {
          kit.push('land', u.n, u.x, u.y + tall * 0.5, u.z, slam, 1);
          if (kit.hurt(u, m.load * 0.7 + (slam - 6) * HARD, m.owner, m.key)) return true;
          m.load *= 0.3;
        }
        continue;
      }
      u.x = nx; u.z = nz;
      const ny = u.y + m.vy * h;
      if (m.vy > 0) {
        if (solid(nx, ny + tall + 0.15, nz)) m.vy = 0; else u.y = ny;
      } else if (solid(nx, ny, nz) || ny < 1) {
        u.y = Math.floor(ny) + 1;
        return land(u, m, Math.hypot(m.vx, m.vy, m.vz));
      } else u.y = ny;
    }
    u.vx = m.vx; u.vy = m.vy; u.vz = m.vz;
    if (m.depth < 2 && Math.hypot(m.vx, m.vz) > 8) skittle(u, m);
    return m.t > MAX_AIR_S ? land(u, m, 12) : false;
  }

  /** What a flying machine hits goes with it. */
  function skittle(u, m) {
    if ((m.hits?.size ?? 0) >= 5) return;
    for (const other of [...kit.around(u.x, u.z, u.def.radius + 0.5)]) {
      if (other === u || !other.alive || m.hits?.has(other.n) || other.motion?.kind === 'relictoss') continue;
      if (Math.abs(other.y + other.def.height / 2 - u.y - u.def.height / 2) > 1.7) continue;
      (m.hits ??= new Set()).add(other.n);
      if (kit.small(other)) {
        kit.graze(other, 25, m.owner, m.key);
        toss(other, m.vx * 0.72, 5 + kit.rand() * 3, m.vz * 0.72, { owner: m.owner, key: m.key, load: 55, depth: m.depth + 1, far: false });
        m.vx *= 0.86; m.vz *= 0.86;
      } else {
        kit.hurt(other, 45, m.owner, m.key);
        m.vx *= -0.2; m.vz *= -0.2;
        return;
      }
    }
  }

  function land(u, m, speed) {
    const spot = floorNear(u, u.x, u.y, u.z);
    if (spot) [u.x, u.y, u.z] = spot;
    const flown = Math.hypot(u.x - m.x0, u.z - m.z0);
    const broken = kit.hurt(u, m.load + Math.max(0, speed - SOFT) * HARD + (spot ? 0 : 1e6), m.owner, m.key);
    kit.push('land', u.n, u.x, u.y, u.z, speed, broken ? 1 : 0);
    if (m.far && m.owner && flown >= 1) onFar(m.owner, u, flown);
    // Nothing to stand on and still going (it staged its own end): back to where it was hit.
    if (!spot && u.alive) { u.x = m.x0; u.y = m.y0; u.z = m.z0; }
    return true;
  }

  return { toss, canToss, floorNear, weightOf };
}
