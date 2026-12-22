// THE CLAPPER: the clapper of a great bell on what is left of its chain. Sweep: whatever is small enough leaves the
// ground, big things lose what the blow meets. Toll: into the ground, and a wave runs out from there.
import { RELICS } from '../../../../../../shared/invasion/extras/relics.js';
import { wrap } from '../../units/util.js';

const R = RELICS.clapper;

export function createClapper(kit, toss) {
  let waves = [];

  function sweep(c) {
    const S = R.sweep, p = c.player, aim = kit.aim(p), chest = p.y + 1.1, side = c.data.side;
    const hit = [];
    for (const u of kit.around(p.x, p.z, S.reach)) {
      const dx = u.x - p.x, dz = u.z - p.z, d = Math.hypot(dx, dz);
      const off = d > 0.4 ? wrap(Math.atan2(-dx, -dz) - p.yaw) : 0;
      if (Math.abs(off) > S.halfArc + Math.min(0.6, u.def.radius / Math.max(0.5, d))) continue;
      if (u.y > p.y + 3.4 || u.y + u.def.height < p.y - 1.6 || !kit.sees(p.x, chest, p.z, u, 0.5)) continue;
      hit.push({ u, off, d });
    }
    // Big machines stop the clapper: they are struck last.
    hit.sort((a, b) => a.u.def.radius - b.u.def.radius);
    const flat = Math.hypot(aim.dx, aim.dz) || 1, fx = aim.dx / flat, fz = aim.dz / flat;
    for (const { u, off, d } of hit) {
      if (!u.alive) continue;
      if (kit.small(u) && toss.canToss(u)) {
        const full = Math.abs(off) < S.farCone;
        kit.graze(u, S.damage * 0.3, p, R.key, { from: [p.x, chest, p.z] });
        // Along the view, a little along the swing, never straight into the one who swings.
        const rx = d > 0.4 ? (u.x - p.x) / d : fx, rz = d > 0.4 ? (u.z - p.z) / d : fz;
        let x = fx * 0.8 + rx * 0.3 - fz * side * 0.22, z = fz * 0.8 + rz * 0.3 + fx * side * 0.22;
        const n = Math.hypot(x, z) || 1, v = (full ? S.farSpeed : S.speed) * (0.94 + kit.rand() * 0.12);
        x *= v / n; z *= v / n;
        const up = (full ? S.farLift : S.lift) + Math.max(-3, Math.min(8, aim.dy * 14));
        toss.toss(u, x, up, z, { owner: p, key: R.key, load: S.damage * 0.8 });
      } else {
        kit.cut(u, S.heavy, S.part, p, R.key, [aim.x + aim.dx, aim.y + aim.dy, aim.z + aim.dz]);
        if (u.alive && !toss.toss(u, fx * S.speed, 8, fz * S.speed, { owner: p, key: R.key, far: false })) kit.stagger(u, S.staggerMs, S.staggerEveryMs);
      }
    }
    c.data.side = -side;
  }

  function toll(c) {
    const T = R.toll, p = c.player, aim = kit.aim(p), flat = Math.hypot(aim.dx, aim.dz) || 1;
    const x = p.x + aim.dx / flat * T.ahead, z = p.z + aim.dz / flat * T.ahead;
    waves.push({ x, y: p.y, z, r: 0, owner: p, hit: new Set() });
    kit.push('toll', String(p.id), x, p.y, z);
  }

  function spread(w, dt) {
    const T = R.toll;
    w.r = Math.min(T.radius, w.r + T.speed * dt);
    for (const u of [...kit.around(w.x, w.z, w.r)]) {
      if (w.hit.has(u.n) || !u.alive) continue;
      w.hit.add(u.n);
      if (u.y > w.y + 5 || u.y + u.def.height < w.y - 4) continue;
      const dx = u.x - w.x, dz = u.z - w.z, d = Math.hypot(dx, dz) || 1, near = 1 - 0.55 * Math.min(1, d / T.radius);
      const from = [w.x, w.y + 0.4, w.z];
      if (kit.small(u) && toss.canToss(u)) {
        kit.graze(u, T.damage * near * 0.4, w.owner, R.key, { from });
        toss.toss(u, dx / d * T.push, T.lift * (0.7 + near * 0.4), dz / d * T.push, { owner: w.owner, key: R.key, load: T.damage * near * 0.8, far: false });
      } else {
        // First the stagger: it is what opens them for the blow.
        kit.stagger(u, T.staggerMs, T.staggerEveryMs);
        kit.cut(u, T.heavy * near, T.part * near, w.owner, R.key, from);
      }
    }
    return w.r < T.radius;
  }

  return {
    reset() { waves = []; },
    begin(c) { c.data.side = 1; },
    use(c, what) {
      const rule = what === 'b' ? R.toll : what === 'a' ? R.sweep : null;
      if (!rule) return 'use';
      c.busyUntil = kit.now + rule.everyMs;
      c.blow = { at: kit.now + rule.hitMs, strike: what === 'b' ? toll : sweep };
      return { cost: rule.cost };
    },
    hold(c) {
      if (!c.blow || kit.now < c.blow.at) return;
      const { strike } = c.blow;
      c.blow = null;
      strike(c);
    },
    tick(dt) { if (waves.length) waves = waves.filter(w => spread(w, dt)); },
  };
}
