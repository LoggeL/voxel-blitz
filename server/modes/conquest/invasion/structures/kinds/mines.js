// MINES: five pressure mines in a 3 x 3 m field, no voxels and no nav blocking.
// One detonates under the first ground unit that steps on it; soldiers are safe.
// The structure's health is the field: every mine is a fifth of it, so blasts set mines off.
// Client: ['mine_boom', id, index, x, y, z].
import { blastOwner } from './mgturret.js';

export const MINE_SPEC = Object.freeze({
  hpPerMine: 40, armMs: 1500, relockMs: 280, checkMs: 50,
  trigger: 0.55, maxBodyReach: 1.7,
  damage: 260, radius: 4.2,
  // [across, along] offsets from the field's centre in metres: the five of a die.
  layout: Object.freeze([[0, 0], [-0.95, -0.95], [0.95, -0.95], [-0.95, 0.95], [0.95, 0.95]].map(Object.freeze)),
});

const round2 = n => Math.round(n * 100) / 100;

/** Where `mine` lies now: craters drop it to the new floor, rubble lifts it. */
function groundAt(ctx, mine) {
  const at = ctx.engine.solidAt, x = Math.floor(mine.x), z = Math.floor(mine.z);
  let y = Math.floor(mine.y + 0.01);
  if (at(x, y, z)) { for (let i = 0; i < 3 && at(x, y, z); i++) y++; return y; }
  while (y > 1 && !at(x, y - 1, z)) y--;
  return y;
}

/** ['mine_set', id, armed bit mask, [y per mine]]: re-armed mines and mines that changed height. */
function announce(s, ctx) {
  let mask = 0;
  for (const mine of s.data.mines) if (mine.alive) mask |= 1 << mine.i;
  ctx.fx('mine_set', s.id, mask, s.data.mines.map(mine => mine.y));
}

function detonate(s, mine, ctx) {
  mine.alive = false;
  ctx.fx('mine_boom', s.id, mine.i, round2(mine.x), round2(mine.y), round2(mine.z));
  ctx.api.explode(mine.x, mine.y + 0.35, mine.z, { radius: MINE_SPEC.radius, damage: MINE_SPEC.damage, style: 'shell',
    owner: blastOwner(s, ctx), weapon: 'mines' });
}

export default {
  id: 'mines',
  build(s) {
    const b = s.bounds, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const { hpPerMine, layout } = MINE_SPEC;
    s.maxHp = hpPerMine * layout.length;
    s.hp = s.building ? Math.ceil(s.maxHp * 0.25) : s.maxHp;
    s.data.mines = layout.map(([dx, dz], i) => ({ i, x: cx + dx, y: s.y, z: cz + dz, alive: true }));
    s.data.readyAt = null;
    s.data.checkAt = 0;
    s.data.groundAt = 0;
    s.data.announceAt = 0;
  },
  /** A paid repair re-arms what the restored health stands for. */
  repair(s, ctx) {
    let missing = Math.ceil(s.hp / MINE_SPEC.hpPerMine - 1e-6);
    for (const mine of s.data.mines) if (mine.alive) missing--;
    if (missing <= 0) return;
    for (const mine of s.data.mines) {
      if (missing <= 0) break;
      if (mine.alive) continue;
      mine.alive = true;
      missing--;
    }
    s.data.readyAt = null;
    announce(s, ctx);
  },
  stage(s, stage, ctx) {
    if (stage < 3) return;
    for (const mine of s.data.mines) if (mine.alive) detonate(s, mine, ctx);
  },
  remove() {},
  tick(s, dt, ctx) {
    const d = s.data, now = ctx.engine.now;
    if (now < d.checkAt) return;
    d.checkAt = now + MINE_SPEC.checkMs;
    if (now >= d.groundAt) {
      d.groundAt = now + 500;
      let moved = false, displaced = false;
      for (const mine of d.mines) {
        if (!mine.alive) continue;
        const y = groundAt(ctx, mine);
        if (y !== mine.y) { mine.y = y; moved = true; }
        displaced ||= y !== s.y;
      }
      // Events are not replayed: a field that left its placement height repeats itself for late joiners,
      // and often until it is armed, because a client that has not seen the structure yet drops the event.
      if (moved || (displaced && now >= d.announceAt)) {
        d.announceAt = now + (d.readyAt === null || now < d.readyAt ? 400 : 3000);
        announce(s, ctx);
      }
    }
    if (s.building) return;
    if (d.readyAt === null) { d.readyAt = now + MINE_SPEC.armMs; return; }
    // Health lost to blasts and fire takes mines with it.
    let alive = 0;
    for (const mine of d.mines) if (mine.alive) alive++;
    const keep = Math.ceil(s.hp / MINE_SPEC.hpPerMine - 1e-6);
    for (const mine of d.mines) {
      if (alive <= keep) break;
      if (!mine.alive) continue;
      detonate(s, mine, ctx);
      alive--;
    }
    if (now < d.readyAt) return;
    for (const mine of d.mines) {
      if (!mine.alive) continue;
      let stepped = false;
      for (const u of ctx.units.grid.query(mine.x, mine.z, MINE_SPEC.trigger)) {
        if (u.def.nav === 'air' || Math.abs(u.y - mine.y) > 1.6) continue;
        // The grid query already adds the unit's radius; giants do not trigger from metres away.
        if (Math.hypot(u.x - mine.x, u.z - mine.z) > MINE_SPEC.trigger + Math.min(u.def.radius, MINE_SPEC.maxBodyReach)) continue;
        stepped = true;
        break;
      }
      if (!stepped) continue;
      detonate(s, mine, ctx);
      d.readyAt = now + MINE_SPEC.relockMs;
      // The last mine takes the empty field with it.
      if (alive <= 1) ctx.system.remove(s.id);
      else ctx.system.damage(s.id, s.hp - (alive - 1) * MINE_SPEC.hpPerMine, null);
      return;
    }
  },
};
