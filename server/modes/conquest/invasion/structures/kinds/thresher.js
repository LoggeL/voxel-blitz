// THRESHER: the drum of a combine harvester in a gap of the wall. Its posts are the voxels, the gap is open and the
// flow field leads through it. Small machines are eaten, medium ones are held and chewed, anything big chokes the
// drum: it smokes, stands still and lets everybody through until it has run backwards to clear itself. Too many small
// ones at once choke it as well. A soldier in the gap trips a bar and the drum stands still.
// Client: x_contraptions_eat [id, n], _choke [id]; state row [ready | barred | choked | clearing, ms].
import { MODE, THRESHER as T, localOf, offsetOf } from '../../../../../../shared/invasion/extras/contraptions.js';
import { hurtUnit, poweredKind } from './_powered.js';
import { fx, partNear, resting, setRow, soldiers, throwUnit, trick } from './_contraption.js';

const FEAST = 6, FEAST_MS = 8000;

function choke(s, t, ctx, by) {
  t.load = 1;
  t.until = ctx.engine.now + T.chokedMs;
  setRow(s, ctx, MODE.choked);
  fx(ctx, 'choke', s.id);
  if (by) ctx.system.damage(s.id, T.chokeDamage, by);
}

/** The machines in the gap, with their place in the drum's own axes. */
function inside(s, t, ctx, extra) {
  const out = [];
  for (const u of ctx.units.grid.query(t.x, t.z, T.half + 1)) {
    if (!u.alive || u.def.nav === 'air' || u.def.static || u.motion || u.y > s.y + 1.7 || u.y + u.def.height < s.y) continue;
    const at = localOf(s.facing, u.x - t.x, u.z - t.z), r = Math.min(u.def.radius, 1.6);
    if (Math.abs(at.across) < T.half + r * 0.5 && Math.abs(at.along) < T.drumRadius + r + extra) out.push({ u, r, ...at });
  }
  return out;
}

function barred(s, t, ctx) {
  const hit = (x, y, z) => {
    if (Math.abs(y - s.y) > 2) return false;
    const { along, across } = localOf(s.facing, x - t.x, z - t.z);
    return Math.abs(across) < T.half + 0.3 && Math.abs(along) < T.drumRadius + 0.55;
  };
  for (const _ of soldiers(ctx, p => hit(p.x, p.y, p.z))) return true;
  for (const v of ctx.engine.vehicles?.vehicles?.values?.() ?? []) if (v.hp > 0 && hit(v.x, v.y, v.z)) return true;
  return false;
}

function clear(s, t, ctx) {
  // The drum runs backwards: what is stuck in it goes out at the front.
  const [ax, az] = offsetOf(s.facing, 0, 0, 1, 0);
  for (const { u } of inside(s, t, ctx, 0)) {
    if (u.def.armor === 'light' || u.def.armor === 'medium') throwUnit(s, ctx, u, { dx: ax, dz: az, dist: T.spit.dist, apex: T.spit.apex, weapon: T.weapon });
  }
  t.until = ctx.engine.now + T.clearingMs;
  setRow(s, ctx, MODE.clearing);
}

export default poweredKind('thresher', {
  originY: T.axle,
  init(s, ctx) { setRow(s, ctx, MODE.ready); return { load: 0, until: 0, biteAt: 0, held: new Map(), meals: [] }; },
  tick(s, t, dt, ctx) {
    const now = ctx.engine.now, mode = s.data.row[0];
    t.load = Math.max(0, t.load - T.digest * dt);
    if (mode === MODE.choked) { if (now >= t.until) clear(s, t, ctx); return; }
    if (mode === MODE.clearing) { if (now >= t.until) { t.load = 0; setRow(s, ctx, MODE.ready); } return; }
    if (resting(ctx)) return;
    // What the drum holds does not get past it, whatever it does with its legs.
    const food = inside(s, t, ctx, T.reach - 0.45);
    if (mode === MODE.ready) for (const f of food) {
      if (f.u.def.armor !== 'light' && f.u.def.armor !== 'medium') continue;
      const side = t.held.get(f.u.id) ?? (f.along >= 0 ? 1 : -1), hold = 0.7 + f.r * 0.6;
      t.held.set(f.u.id, side);
      if (f.along * side >= hold) continue;
      const [x, z] = offsetOf(s.facing, t.x, t.z, side * hold, f.across);
      f.u.x = x; f.u.z = z;
    }
    if (now < t.biteAt) return;
    t.biteAt = now + T.stepMs;
    if (t.held.size) for (const id of t.held.keys()) if (!food.some(f => f.u.id === id)) t.held.delete(id);
    const bar = barred(s, t, ctx);
    if (bar) { t.until = now + T.barMs; if (mode === MODE.ready) setRow(s, ctx, MODE.barred); return; }
    if (mode === MODE.barred) { if (now >= t.until) setRow(s, ctx, MODE.ready); return; }
    let eaten = 0;
    for (const f of food) {
      const { u } = f, kind = u.def.armor, at = [t.x, t.y, t.z];
      if (kind === 'heavy' || kind === 'siege') {
        const part = partNear(u, at);
        if (part) ctx.api.hurtPart(u, part, T.partBite);
        hurtUnit(s, ctx, u, T.bite[kind], at, 'he', T.weapon);
        choke(s, t, ctx, u);
        return;
      }
      if (hurtUnit(s, ctx, u, T.bite[kind] ?? T.bite.medium, at, 'explosive', T.weapon)) {
        eaten++;
        t.load += T.load[kind] ?? T.load.medium;
        t.meals.push(now);
      } else if (kind === 'medium') t.load += T.load.holding * T.stepMs / 1000;
    }
    if (eaten) {
      fx(ctx, 'eat', s.id, eaten);
      t.meals = t.meals.filter(at => now - at < FEAST_MS);
      if (t.meals.length >= FEAST) { t.meals.length = 0; trick(s, ctx); }
    }
    if (t.load >= (s.stage === 2 ? T.worn : 1)) choke(s, t, ctx, null);
  },
});
