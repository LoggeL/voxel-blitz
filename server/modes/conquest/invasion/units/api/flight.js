// Flyers: altitude hold, orbits, strafing runs, dives, and what transports put on the ground.

export function installFlight(kit) {
  const { system, engine, api, solidAt, structures, groundBelow, topAt, landingNear, speedFactor } = kit;

  Object.assign(api, {
    fly(u, dt, { x = u.x, y = u.y, z = u.z, speed = u.def.speed } = {}) {
      if (u.motion) return 'moving';
      speed *= speedFactor(u);
      const dx = x - u.x, dy = y - u.y, dz = z - u.z, d = Math.hypot(dx, dy, dz);
      if (d < 0.05) { u.vx = u.vy = u.vz = 0; return 'arrived'; }
      const k = Math.min(1, speed * dt / d);
      let nx = u.x + dx * k, ny = u.y + dy * k, nz = u.z + dz * k;
      if (solidAt(Math.floor(nx), Math.floor(ny), Math.floor(nz))) { nx = u.x; nz = u.z; ny = u.y + speed * dt; }
      const floor = groundBelow(nx, ny + 2, nz, 80);
      if (floor !== null && ny < floor + 1) ny = floor + 1;
      u.vx = (nx - u.x) / dt; u.vy = (ny - u.y) / dt; u.vz = (nz - u.z) / dt;
      u.x = nx; u.y = ny; u.z = nz;
      if (dx * dx + dz * dz > 0.25) api.face(u, x, z, 6, dt);
      return 'moving';
    },

    /** Move toward (x, z) at `altitude` above the terrain and walls below and just ahead. Returns the horizontal distance left. */
    hover(u, dt, { x = u.x, z = u.z, altitude = u.def.flyHeight || 8, speed = u.def.speed, face = true } = {}) {
      if (u.motion) return Infinity;
      const d = u.data, now = engine.now;
      const dx = x - u.x, dz = z - u.z, dist = Math.hypot(dx, dz);
      if (!(d._hoverAt > now) || d._hoverY === undefined) {
        const ux = dist > 0.1 ? dx / dist : 0, uz = dist > 0.1 ? dz / dist : 0;
        let floor = api.topY(u.x, u.z);
        for (let k = 3; k <= Math.min(12, dist); k += 3) floor = Math.max(floor, api.topY(u.x + ux * k, u.z + uz * k));
        d._hoverY = floor;
        d._hoverAt = now + 200;
      }
      const pace = speed * speedFactor(u);
      const k = dist > 1e-6 ? Math.min(1, pace * dt / dist) : 0;
      const top = (engine.world.dimensions?.sy ?? 96) + 12;
      const want = Math.min(top, d._hoverY + altitude), rate = Math.max(6, pace * 0.8) * dt;
      const ny = u.y + Math.max(-rate, Math.min(rate, want - u.y));
      u.vx = dx * k / dt; u.vz = dz * k / dt; u.vy = (ny - u.y) / dt;
      u.x += dx * k; u.z += dz * k; u.y = ny;
      if (face && dist > 0.5) api.face(u, x, z, 6, dt);
      return dist * (1 - k);
    },

    orbit(u, dt, { x, z, radius = 14, altitude = u.def.flyHeight || 8, speed = u.def.speed, dir = u.n & 1 ? 1 : -1, faceCentre = false }) {
      const angle = Math.atan2(u.z - z, u.x - x) + dir * Math.min(0.6, 3 / radius);
      api.hover(u, dt, { x: x + Math.cos(angle) * radius, z: z + Math.sin(angle) * radius, altitude, speed, face: !faceCentre });
      if (faceCentre) api.face(u, x, z, 6, dt);
    },

    /** One strafing pass over (x, z) per cycle. Returns the phase; 'done' is returned once, then the next call starts over. */
    strafe(u, dt, { x, z, run = 40, altitude = u.def.flyHeight || 10, speed = u.def.speed }) {
      let s = u.data._strafe;
      if (!s) {
        const d = Math.hypot(x - u.x, z - u.z) || 1, dx = (x - u.x) / d, dz = (z - u.z) / d;
        s = u.data._strafe = { phase: 'approach', dx, dz, x, z };
      }
      const k = s.phase === 'approach' ? -0.5 : s.phase === 'run' ? 0.5 : 1.1;
      const left = api.hover(u, dt, { x: s.x + s.dx * run * k, z: s.z + s.dz * run * k, altitude, speed });
      if (left < 2) {
        if (s.phase === 'approach') s.phase = 'run';
        else if (s.phase === 'run') s.phase = 'exit';
        else { u.data._strafe = null; return 'done'; }
      }
      return s.phase;
    },

    /** Straight 3D dive at a point, ignoring the altitude hold. True on arrival or on hitting something solid. */
    dive(u, dt, { x, y, z, speed = u.def.speed * 1.8 }) {
      if (u.motion) return false;
      const dx = x - u.x, dy = y - u.y, dz = z - u.z, d = Math.hypot(dx, dy, dz);
      if (d < Math.max(1.2, u.def.radius)) return true;
      const k = Math.min(1, speed * speedFactor(u) * dt / d);
      const nx = u.x + dx * k, ny = u.y + dy * k, nz = u.z + dz * k;
      if (solidAt(Math.floor(nx), Math.floor(ny), Math.floor(nz))) return true;
      u.vx = dx * k / dt; u.vy = dy * k / dt; u.vz = dz * k / dt;
      u.x = nx; u.y = ny; u.z = nz;
      api.face(u, x, z, 8, dt);
      return false;
    },

    /** Spawn up to `count` units on the ground around (below) `u`. Returns the units that spawned. */
    dropUnits(u, type, count, { spread = 3.5, opts = {} } = {}) {
      const out = [], turn = system.rand() * Math.PI * 2;
      for (let i = 0; i < count; i++) {
        const a = turn + i / count * Math.PI * 2, r = spread * (0.55 + 0.45 * system.rand());
        let x = u.x + Math.cos(a) * r, z = u.z + Math.sin(a) * r;
        let y = topAt(x, z, u.y);
        if (structures().blockingAt(x, z)) {
          const spot = landingNear(u, x, u.def.nav === 'air' ? api.topY(u.x, u.z) : u.y, z);
          if (!spot) continue;
          [x, y, z] = spot;
        }
        const child = api.spawn(type, x, y, z, { yaw: u.yaw, ...opts });
        if (child) out.push(child);
      }
      return out;
    },
  });
}
