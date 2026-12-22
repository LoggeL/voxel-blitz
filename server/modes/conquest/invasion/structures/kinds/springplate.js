// SPRING PLATE: a steel plate on two truck springs, no voxels and no nav blocking. The first light or medium machine
// that steps on it sets it off, and everything of that size on the plate flies the way it faces: into the river, into
// the mines, back over the wire. A heavy hull stands on it and jams it. A soldier who jumps on it is thrown, too.
// Client: x_contraptions_snap [id, soldiers], _jam [id]; state row [ready | winding | jammed, ms].
import { MODE, SPRINGPLATE as P, localOf, offsetOf } from '../../../../../../shared/invasion/extras/contraptions.js';
import { markLaunched } from '../../../../../sim/player.js';
import { fx, resting, setRow, soldiers, throwUnit } from './_contraption.js';

const CHECK_MS = 50;

export default {
  id: 'springplate',
  build(s, ctx) {
    const b = s.bounds;
    s.data.plate = { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, checkAt: 0, fuseAt: 0, freeAt: 0, jammedBy: new Set() };
    setRow(s, ctx, MODE.ready);
  },
  stage() {},
  remove() {},
  tick(s, dt, ctx) {
    if (s.building) return;
    const t = s.data.plate, now = ctx.engine.now, mode = s.data.row[0];
    if (mode === MODE.ready) this.jumpers(s, t, ctx);
    if (now < t.checkAt) return;
    t.checkAt = now + CHECK_MS;
    if (mode !== MODE.ready && now >= t.freeAt) { setRow(s, ctx, MODE.ready); t.fuseAt = 0; t.jammedBy.clear(); }
    if (s.stage >= 3) return;
    const load = [];
    let hull = null;
    for (const u of ctx.units.grid.query(t.x, t.z, P.half * 1.45)) {
      if (!u.alive || u.def.nav === 'air' || u.def.static || u.motion || Math.abs(u.y - s.y) > 1.3) continue;
      const { along, across } = localOf(s.facing, u.x - t.x, u.z - t.z), big = u.def.armor === 'heavy' || u.def.armor === 'siege';
      // The middle of a small body has to be on it, the edge of a hull is enough.
      const reach = P.half + (big ? u.def.radius * 0.6 : 0.1);
      if (Math.abs(along) > reach || Math.abs(across) > reach) continue;
      if (big) hull = u; else load.push(u);
    }
    if (hull) {
      t.fuseAt = 0;
      if (!t.jammedBy.has(hull.id)) {
        t.jammedBy.add(hull.id);
        fx(ctx, 'jam', s.id);
        setRow(s, ctx, MODE.jammed);
        ctx.system.damage(s.id, P.jamDamage[hull.def.armor] ?? 70, hull);
      } else ctx.system.damage(s.id, P.jamDps * CHECK_MS / 1000, hull);
      t.freeAt = now + P.jamMs;
      return;
    }
    if (s.data.row[0] !== MODE.ready || !load.length || resting(ctx)) { t.fuseAt = 0; return; }
    if (!t.fuseAt) t.fuseAt = now + P.fuseMs;
    if (now < t.fuseAt) return;
    this.snap(s, t, ctx, 0);
    const [ax, az] = offsetOf(s.facing, 0, 0, 1, 0);
    load.sort((a, b) => a.n - b.n);
    for (const u of load.slice(0, P.most)) {
      const how = P.throws[u.def.armor] ?? P.throws.medium, turn = (ctx.api.rand() - 0.5) * 0.24;
      throwUnit(s, ctx, u, { dx: ax - az * turn, dz: az + ax * turn, dist: how.dist * (0.92 + 0.16 * ctx.api.rand()), apex: how.apex, weapon: P.weapon });
    }
  },
  snap(s, t, ctx, bySoldier) {
    t.fuseAt = 0;
    t.freeAt = ctx.engine.now + P.windMs;
    fx(ctx, 'snap', s.id, bySoldier);
    setRow(s, ctx, MODE.winding);
  },
  /** Whoever jumps on the plate goes with it. The jump key is the only control: walking over it does nothing. */
  jumpers(s, t, ctx) {
    let snapped = false;
    const [ax, az] = offsetOf(s.facing, 0, 0, 1, 0), reach = P.half + 0.15;
    for (const p of soldiers(ctx, q => !q.grounded && q.vy > 3.5 && q.y >= s.y - 0.6 && q.y < s.y + 1.4 && Math.abs(q.x - t.x) < reach && Math.abs(q.z - t.z) < reach)) {
      markLaunched(p);
      p.vx = ax * P.soldier.ahead; p.vz = az * P.soldier.ahead; p.vy = P.soldier.up;
      snapped = true;
    }
    if (snapped) this.snap(s, t, ctx, 1);
  },
};
