import { combatDamage } from '../../shared/combat-balance.js';
import { chaosLevel } from '../../shared/chaos.js';
import { WEAPONS } from '../../shared/combatmath.js';
import { FLAME_RULES } from '../../shared/flame-rules.js';
import { raycastVoxels } from '../../shared/raycast.js';
import { evHit, evShoot, hitFrom } from '../protocol/events.js';
import { markLaunched } from './player.js';

/** Chaos side projectiles credit their kills to the weapon `id` that spawned them. */
function fan(p, id, ctx, dir, count, rocket = false, circle = false) {
  for (let i = 0; i < count; i++) {
    const a = circle ? i / count * Math.PI * 2 : (i - (count - 1) / 2) * 0.2;
    const d = { x: dir.x * Math.cos(a) - dir.z * Math.sin(a),
      y: dir.y, z: dir.x * Math.sin(a) + dir.z * Math.cos(a) };
    const length = Math.hypot(d.x, d.y, d.z) || 1;
    d.x /= length; d.y /= length; d.z /= length;
    if (rocket) ctx.launchRocket?.(p, d, { weaponKey: id, secondary: true });
    else ctx.launchBolt?.(p, d, 1, { weaponKey: id, secondary: true });
  }
}

function flameJets(p, ctx, dir) {
  if (!ctx.flames) return;
  const origin = [p.eyeX ?? p.x, p.eyeY, p.eyeZ ?? p.z];
  for (const angle of [-0.2, 0.2]) {
    // The normal center packet launches after this hook. Reserve its slot.
    if (ctx.flames.active?.length >= FLAME_RULES.maxProjectiles - 1) break;
    const d = { x: dir.x * Math.cos(angle) - dir.z * Math.sin(angle),
      y: dir.y, z: dir.x * Math.sin(angle) + dir.z * Math.cos(angle) };
    ctx.flames.launch(p, origin, d, ctx);
    const direction = [d.x, d.y, d.z];
    ctx.pushEvent?.({ ...evShoot(p.id, origin, direction, 'flamethrower', direction), chaosFlame: true });
  }
}

export function chaosShot(p, ctx, dir, def = p.def) {
  const id = WEAPONS[def.id].id, level = chaosLevel(p, id);
  if (!level) return;
  if (id === 'rifle' && level >= 3 && p.shotSeq % 3 === 0) fan(p, id, ctx, dir, 1);
  if (id === 'smg') {
    if (p.shotSeq % 3 === 0) fan(p, id, ctx, dir, level >= 2 ? 2 : 1);
    if (level >= 3 && p.shotSeq % 6 === 0) fan(p, id, ctx, dir, 1, true);
  }
  if (id === 'shotgun') {
    if (level >= 2) fan(p, id, ctx, dir, 3);
    if (level >= 3) ctx.chaosBlast?.(p, [p.x + dir.x * 4, p.eyeY + dir.y * 4, p.z + dir.z * 4], 'pulse', 5, 25, 25, id);
  }
  if (id === 'sniper' && level >= 3) fan(p, id, ctx, { ...dir, y: Math.min(0.8, dir.y + 0.22) }, 3, true);
  if (id === 'lmg' && p.shotSeq % (level >= 2 ? 3 : 5) === 0) fan(p, id, ctx, dir, level >= 3 ? 3 : 1, true);
  if (id === 'minigun') {
    if (level >= 2 && p.shotSeq % 10 === 0) fan(p, id, ctx, dir, 3);
    if (level >= 3 && p.shotSeq % 20 === 0) fan(p, id, ctx, dir, 8, false, true);
  }
  if (id === 'flamethrower') {
    flameJets(p, ctx, dir);
    if (level >= 2 && p.shotSeq % 10 === 0) {
      // Keep the backdraft on the shooter's side of cover, just like the fire.
      const eye = [p.eyeX ?? p.x, p.eyeY, p.eyeZ ?? p.z];
      const wall = raycastVoxels(ctx.solidAt, eye[0], eye[1], eye[2], dir.x, dir.y, dir.z, 6);
      const reach = wall ? Math.max(0, wall.t - 0.1) : 6;
      ctx.chaosBlast?.(p, [eye[0] + dir.x * reach, eye[1] + dir.y * reach, eye[2] + dir.z * reach], 'pulse', 4, 18, 20, id);
    }
    if (level >= 3 && p.shotSeq % 20 === 0) fan(p, id, ctx, dir, 1, true);
  }
  if (id === 'doppler') {
    if (level >= 2) fan(p, id, ctx, dir, 2);
    if (level >= 3 && p.shotSeq % 3 === 0) ctx.chaosBlast?.(p, [p.x + dir.x * 5, p.eyeY + dir.y * 5, p.z + dir.z * 5], 'pulse', 5, 25, 25, id);
  }
  if (id === 'revolver' && level >= 3) fan(p, id, ctx, dir, 6, false, true);
  if (id === 'lance' && level >= 3) fan(p, id, ctx, dir, 8, false, true);
  if (id === 'knife') {
    ctx.chaosBlast?.(p, level >= 2 ? [p.x, p.y + 0.2, p.z] : [p.x + dir.x * 3, p.eyeY, p.z + dir.z * 3], 'pulse', level >= 2 ? 6 : 3, 45, level >= 2 ? 30 : 12, id);
    if (level >= 3) fan(p, id, ctx, dir, 3);
  }
}

export function chaosHit(p, victim, point, ctx) {
  const id = p.def.id, level = chaosLevel(p, id);
  if (!level) return;
  if ((id === 'sniper' || id === 'revolver') && level >= 2) ctx.chaosBlast?.(p, point, 'frag', 3.5, 42, 10, id);
  if (id === 'shotgun' && victim.state === 'alive') {
    const dx = victim.x - p.x, dz = victim.z - p.z, len = Math.hypot(dx, dz) || 1;
    victim.vx += dx / len * 3; victim.vz += dz / len * 3; victim.vy = Math.max(9, victim.vy);
    markLaunched(victim);
  }
  const count = id === 'rifle' ? (level >= 2 ? 4 : 2) : id === 'revolver' ? 2 : id === 'lance' && level >= 2 ? 4 : 0;
  if (!count) return;
  const targets = [...ctx.entities.values()].filter(v => v !== p && v !== victim && v.state === 'alive' && ctx.canDamage(p, v))
    .map(v => ({ v, d: Math.hypot(v.x - point[0], v.eyeY - point[1], v.z - point[2]) }))
    .filter(({ d }) => d > 0.1 && d < 9).sort((a, b) => a.d - b.d);
  let hit = 0;
  for (const { v, d } of targets) {
    const dir = [(v.x - point[0]) / d, (v.eyeY - point[1]) / d, (v.z - point[2]) / d];
    if (raycastVoxels(ctx.solidAt, ...point, ...dir, d - 0.1)) continue;
    ctx.pushEvent({ ...evShoot(p.id, point, dir, 'lance', dir), chaosArc: true, reach: d, charge: 0.35 });
    const damage = combatDamage(28);
    const lethal = v.takeDamage(damage, false, p, id);
    // The arc jumps from the struck body, not from the shooter.
    ctx.pushEvent(Object.assign(evHit(p.id, v.id, damage, false, [v.x, v.eyeY, v.z], v.lastDamage),
      { from: hitFrom(point[0], point[2]) }));
    if (lethal) ctx.killPlayer(v, p, id, false);
    else if (id === 'rifle' && level >= 2) { v.vy = Math.max(v.vy, 12); markLaunched(v); }
    if (++hit >= count) break;
  }
}

/** Razor wake: every RIPTIDE wall contact and every catch sheds a small shockwave. */
export function chaosGlaiveContact(p, point, ctx) {
  if (!p || chaosLevel(p, 'glaive') < 2) return;
  ctx.chaosBlast?.(p, point, 'pulse', 2.5, 20, 12, 'glaive');
}
