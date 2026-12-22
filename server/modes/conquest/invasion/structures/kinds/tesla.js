// TESLA COIL: one discharge strikes a unit and jumps on through the light and medium units
// around it, weaker with every jump. Heavy plating takes the hit and ends the chain.
// Client: ['tesla_arc', id, [x, y, z, ...] coil then every struck unit, [unitNumber, ...]].
import { RUINED_SLOWDOWN, aimPoint, clearLine, hurtUnit, poweredKind, round1 } from './_powered.js';
import { losCandidates } from './_voxel.js';
import { towerSpecs } from '../../../../../../shared/invasion/tower-mods.js';
import { AIR } from '../../../../../../shared/world/blocks.js';

export const TESLA_SPEC = Object.freeze({
  weapon: 'tesla', cls: 'small', range: 30, originY: 6.3,
  damage: 135, falloff: 0.88, maxTargets: 8, jumpRange: 9,
  intervalMs: 2300, scanMs: 200,
  /** Light units twitch: share of their speed for slowMs. */
  slow: 0.4, slowMs: 900,
  weight: Object.freeze({ light: 1, medium: 1.7, heavy: 6, siege: 10 }), bossWeight: 12,
  conducts: Object.freeze({ light: 1, medium: 1.6 }),
});

const LOS_CANDIDATES = 6;
const SPECS = towerSpecs('tesla', TESLA_SPEC), specOf = s => SPECS[s.data.mod ?? 0];

function firstTarget(s, t, ctx) {
  const S = specOf(s), found = [];
  for (const u of ctx.units.grid.query(t.x, t.z, S.range * (ctx.sight ?? 1))) {
    // A flyer already crashing takes no damage: it would swallow the discharge.
    if (!u.alive || u.motion?.invulnerable) continue;
    const p = aimPoint(u), d = Math.hypot(p[0] - t.x, p[1] - t.y, p[2] - t.z);
    if (d - u.def.radius > S.range) continue;
    found.push({ u, p, score: d * (u.def.boss ? S.bossWeight : S.weight[u.def.armor] ?? 1) });
  }
  // Among the best few, prefer the one standing in a crowd: that is where the chain pays.
  found.sort((a, b) => a.score - b.score);
  let best = null, bestScore = Infinity;
  const los = losCandidates(t, found, ctx.engine.now, LOS_CANDIDATES);
  for (const c of los.rows) {
    if (!clearLine(s, ctx, [t.x, t.y, t.z], c.p)) { los.blocked(c.u); continue; }
    let crowd = 0;
    if (S.conducts[c.u.def.armor]) for (const o of ctx.units.grid.query(c.u.x, c.u.z, S.jumpRange)) if (o !== c.u && o.alive && S.conducts[o.def.armor]) crowd++;
    const score = c.score / (1 + 0.3 * Math.min(6, crowd));
    if (score < bestScore) { bestScore = score; best = c.u; }
  }
  return best;
}

function chainFrom(s, ctx, first) {
  const S = specOf(s), chain = [first], seen = new Set([first.id]);
  if (!S.conducts[first.def.armor] || first.def.boss) return chain;
  let at = aimPoint(first);
  while (chain.length < S.maxTargets) {
    let next = null, point = null, best = Infinity;
    for (const u of ctx.units.grid.query(at[0], at[2], S.jumpRange)) {
      const k = S.conducts[u.def.armor];
      if (!k || !u.alive || u.motion?.invulnerable || u.def.boss || seen.has(u.id)) continue;
      const p = aimPoint(u), d = Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) - u.def.radius;
      if (d > S.jumpRange || d * k >= best || !clearLine(s, ctx, at, p)) continue;
      next = u; point = p; best = d * k;
    }
    if (!next) break;
    chain.push(next);
    seen.add(next.id);
    at = point;
  }
  return chain;
}

const coil = poweredKind('tesla', {
  originY: TESLA_SPEC.originY,
  init: () => ({ readyAt: 0 }),
  tick(s, t, dt, ctx) {
    const S = specOf(s), now = ctx.engine.now;
    if (now < t.readyAt) return;
    t.readyAt = now + S.scanMs;
    const first = firstTarget(s, t, ctx);
    if (!first) return;
    const chain = chainFrom(s, ctx, first);
    const points = [round1(t.x), round1(t.y), round1(t.z)], at = chain.map(u => aimPoint(u));
    for (const p of at) points.push(round1(p[0]), round1(p[1]), round1(p[2]));
    ctx.fx('tesla_arc', s.id, points, chain.map(u => u.n));
    chain.forEach((u, i) => {
      if (!hurtUnit(s, ctx, u, S.damage * S.falloff ** i, at[i], S.cls, S.weapon) && u.alive && (u.def.armor === 'light' || (S.stunsMedium && u.def.armor === 'medium' && !u.def.boss))) {
        ctx.api.speedMul(u, 'tesla', S.slow, S.slowMs);
      }
    });
    t.readyAt = now + S.intervalMs * (s.stage === 2 ? RUINED_SLOWDOWN : 1);
  },
});

export default {
  ...coil,
  /** Rubble and foundation stay only where ground still carries them: after a crater they would hang in the air. */
  collapse(s, ctx) {
    ctx.system.sync(s);
    const world = ctx.engine.world;
    // Bottom up, so what rested on a removed cell goes with it.
    for (const [x, y, z] of [...s.cells].sort((a, b) => a[1] - b[1])) {
      if (world.getBlock(x, y, z) !== AIR && !ctx.engine.solidAt(x, y - 1, z)) ctx.setBlock(x, y, z, AIR);
    }
  },
};
