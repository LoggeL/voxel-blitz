// Shared parts of the powered defences (tesla, flame, mortar): the armoured plinth,
// sight lines and hits on units. Meshes: public/js/invasion/fx/defences.js.
import { raycastVoxels } from '../../../../../../shared/raycast.js';
import { AIR } from '../../../../../../shared/world/blocks.js';
import { noise, voxelKind } from './_voxel.js';
import { builderOf, provoke } from './mgturret.js';

/** A ruined defence cycles this much slower. */
export const RUINED_SLOWDOWN = 1.35;
export const FACING_YAW = [-Math.PI / 2, Math.PI, Math.PI / 2, 0];
export const round1 = n => Math.round(n * 10) / 10;
export const round2 = n => Math.round(n * 100) / 100;
export const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
export const aimPoint = (u, share = 0.6) => [u.x, u.y + u.def.height * share, u.z];

/** Free line from `a` to `b` ([x, y, z]); the cells of `s` itself never block. */
export function clearLine(s, ctx, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], d = Math.hypot(dx, dy, dz);
  if (d < 0.5) return true;
  if (ctx.engine.projectiles?.smoke?.blocksSight?.(a, b, ctx.engine.now)) return false;
  const at = ctx.engine.solidAt, own = ctx.system;
  return !raycastVoxels((x, y, z) => at(x, y, z) && own.atCell(x, y, z) !== s,
    a[0], a[1], a[2], dx / d, dy / d, dz / d, Math.max(0, d - 0.35));
}

/** One hit of `s` on unit `u`, credited to the builder. True when it killed. */
export function hurtUnit(s, ctx, u, amount, point, cls, weapon) {
  if (!u.alive) return false;
  const killer = builderOf(s, ctx), body = u.body;
  body.markHit(null, point, cls);
  if (body.takeDamage(amount, false, killer, weapon)) {
    ctx.engine.killPlayer(body, killer, weapon, false);
    return true;
  }
  provoke(u, s, ctx.engine.now);
  return false;
}

/**
 * A defence on a voxel plinth that stays whole until the collapse. `originY` is the height of
 * its emitter over the anchor; `tick(s, t, dt, ctx)` runs while it is finished and standing,
 * with t = s.data.gun = { x, y, z (emitter), ...init(s, ctx) }.
 */
export function poweredKind(id, { originY, init, tick }) {
  return voxelKind(id, {
    look(s, i, stage) {
      const [x, y, z] = s.cells[i];
      if (stage < 3 || s.parts[i].level < 0) return s.parts[i].block;
      return y === s.y && noise(x, y, z) < 0.5 ? s.parts[i].block : AIR;
    },
    build(s, ctx) {
      ctx.system.sync(s);
      const b = s.bounds;
      s.data.gun = { x: (b.x0 + b.x1) / 2, y: s.y + originY, z: (b.z0 + b.z1) / 2, ...init(s, ctx) };
    },
    tick(s, dt, ctx) {
      if (s.building || s.stage >= 3) return;
      tick(s, s.data.gun, dt, ctx);
    },
  });
}
