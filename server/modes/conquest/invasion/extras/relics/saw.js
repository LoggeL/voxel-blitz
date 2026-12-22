// THE HALO SAW: a blade as wide as a door. Thrown, it goes from machine to machine, off walls and armour, takes parts
// off and comes back. FIRE just before it is home catches it clean: the next throw is faster. Held, it cuts.
import { RELICS, sawSpeed } from '../../../../../../shared/invasion/extras/relics.js';

const R = RELICS.saw;

export function createSaw(kit, toss) {
  /** One saw per carrier: it is in the hands or in here. */
  let saws = [];

  function launch(c) {
    const p = c.player, a = kit.aim(p), level = c.level;
    // Close walls: it starts where the eye can see.
    const s = { c, x: a.x + a.dx * 0.5, y: a.y - 0.12, z: a.z + a.dz * 0.5, dx: a.dx, dy: a.dy, dz: a.dz, level,
      speed: sawSpeed(level), until: kit.now + R.outMs, back: false, bounces: R.bounces + level, met: new Map() };
    c.data.saw = s;
    c.data.grind = false;
    saws.push(s);
    kit.push('saw', String(p.id), s.x, s.y, s.z, s.dx, s.dy, s.dz, level);
  }

  const say = (s, what) => kit.push('ping', String(s.c.player.id), s.x, s.y, s.z, s.dx, s.dy, s.dz, what);

  function turnBack(s) {
    if (s.back) return;
    s.back = true;
    s.met.clear();
    say(s, 3);
  }

  /** On to the nearest machine it has not just met, on the side of the normal if there is one. */
  function seek(s, nx = 0, ny = 0, nz = 0) {
    let best = null, near = Infinity;
    for (const u of kit.around(s.x, s.z, R.seek)) {
      if (!u.alive || kit.now - (s.met.get(u.n) ?? -1e9) < 900) continue;
      const x = u.x - s.x, y = u.y + Math.min(2.4, u.def.height * 0.6) - s.y, z = u.z - s.z, d = Math.hypot(x, y, z) || 1;
      if ((nx || ny || nz) && (x * nx + y * ny + z * nz) / d < 0.05) continue;
      if (d >= near || !kit.sees(s.x, s.y, s.z, u, 0.6)) continue;
      near = d;
      best = [x / d, y / d, z / d];
    }
    if (best) [s.dx, s.dy, s.dz] = best;
  }

  /** Off something at a normal. */
  function bounce(s, nx, ny, nz, what) {
    const dot = s.dx * nx + s.dy * ny + s.dz * nz;
    if (dot < 0) { s.dx -= 2 * dot * nx; s.dy -= 2 * dot * ny; s.dz -= 2 * dot * nz; }
    if (--s.bounces < 0) { turnBack(s); return; }
    seek(s, nx, ny, nz);
    say(s, what);
  }

  function bite(s, u) {
    if (kit.now - (s.met.get(u.n) ?? -1e9) < R.againMs) return false;
    s.met.set(u.n, kit.now);
    const p = s.c.player, k = 1 + R.levelDamage * s.level, from = [s.x, s.y, s.z];
    if (kit.small(u)) {
      // Straight through and on to the next; what is not in two pieces is thrown aside.
      if (!kit.hurt(u, R.damage * k, p, R.key, { cls: 'autocannon', from, point: from }) && u.alive) {
        toss.toss(u, s.dx * 9 - s.dz * 5, 7, s.dz * 9 + s.dx * 5, { owner: p, key: R.key, load: 35, far: false });
      }
      if (!s.back && --s.bounces >= 0) seek(s);
      say(s, 2);
      return true;
    }
    kit.cut(u, R.heavy * k, R.part * k, p, R.key, from, 'autocannon');
    const nx = s.x - u.x, nz = s.z - u.z, n = Math.hypot(nx, nz) || 1;
    if (s.back) { say(s, 2); return false; }
    bounce(s, nx / n, 0.12, nz / n, 1);
    return true;
  }

  function fly(s, dt) {
    const p = s.c.player;
    if (s.c.gone) return false;
    if (!s.back && kit.now >= s.until) turnBack(s);
    let left = s.speed * (s.back ? 1.12 : 1) * dt;
    for (let guard = 0; left > 1e-3 && guard < 24; guard++) {
      if (s.back) {
        // Home, through whatever is in the way.
        const x = p.eyeX - s.x, y = p.eyeY - 0.25 - s.y, z = p.eyeZ - s.z, d = Math.hypot(x, y, z) || 1e-6;
        s.dx = x / d; s.dy = y / d; s.dz = z / d;
        if (d <= R.catchAt + left) { caught(s); return false; }
      }
      const step = Math.min(left, 0.5);
      left -= step;
      const wall = s.back ? null : kit.ray(s.x, s.y, s.z, s.dx, s.dy, s.dz, step + 0.3);
      if (wall) {
        const t = Math.max(0, wall.t - 0.32);
        s.x += s.dx * t; s.y += s.dy * t; s.z += s.dz * t;
        bounce(s, wall.nx, wall.ny, wall.nz, 0);
        continue;
      }
      s.x += s.dx * step; s.y += s.dy * step; s.z += s.dz * step;
      if (!kit.inBounds(s.x, s.z)) turnBack(s);
      for (const u of [...kit.around(s.x, s.z, R.width)]) {
        if (!u.alive || s.y < u.y - 0.5 || s.y > u.y + u.def.height + 0.5) continue;
        if (bite(s, u)) break;
      }
    }
    return true;
  }

  function caught(s) {
    const c = s.c, clean = kit.now - (c.data.reach ?? -1e9) <= R.catchMs;
    c.data.saw = null;
    c.data.reach = null;
    c.level = clean ? Math.min(R.levels, s.level + 1) : 0;
    c.busyUntil = kit.now + (clean ? 60 : R.fumbleMs);
    kit.push('catch', String(c.player.id), clean ? 1 : 0, c.level);
  }

  function grind(c) {
    const G = R.grind, p = c.player, a = kit.aim(p);
    let best = null, near = Infinity;
    for (const u of kit.around(a.x + a.dx * 1.4, a.z + a.dz * 1.4, G.reach)) {
      const y = Math.max(u.y + 0.2, Math.min(u.y + u.def.height, a.y + a.dy * 1.6));
      const dx = u.x - a.x, dy = y - a.y, dz = u.z - a.z, d = Math.hypot(dx, dy, dz) || 1;
      if (d - u.def.radius > G.reach || (dx * a.dx + dy * a.dy + dz * a.dz) / d < G.dot - Math.min(0.5, u.def.radius / d) || d >= near) continue;
      near = d; best = u;
    }
    if (!best || !kit.sees(a.x, a.y, a.z, best)) return;
    const d = Math.max(0.6, near - best.def.radius);
    kit.cut(best, G.damage, G.part, p, R.key, [a.x + a.dx * d, a.y + a.dy * d, a.z + a.dz * d], 'autocannon');
  }

  return {
    reset() { saws = []; },
    begin(c) { c.level = 0; c.data.saw = null; c.data.grind = false; c.data.next = 0; },
    end(c) { saws = saws.filter(s => s.c !== c); },
    /** In the air the hands are free to catch, whatever the clock of the last throw says. */
    idle: (c, what) => !!c.data.saw || what !== 'a',
    use(c, what, on) {
      const s = c.data.saw;
      if (what === 'b') { c.data.grind = on !== '0' && !s; return {}; }
      if (what !== 'a') return 'use';
      if (s) {
        // Out: come back. On its way: the hand goes up, once; too early and it closes on air.
        if (!s.back) turnBack(s); else c.data.reach ??= kit.now;
        return { quiet: true };
      }
      c.busyUntil = kit.now + R.throwMs + 60;
      c.blow = kit.now + R.throwMs;
      return { cost: R.cost };
    },
    hold(c) {
      if (c.blow && kit.now >= c.blow) { c.blow = null; launch(c); }
      if (!c.data.grind || kit.now < c.data.next || c.data.saw) return;
      c.data.next = kit.now + R.grind.everyMs;
      c.charge -= R.grind.cost;
      grind(c);
    },
    tick(dt) {
      if (!saws.length) return;
      const flying = saws;
      saws = [];
      for (const s of flying) if (fly(s, dt)) saws.push(s);
    },
  };
}
