// DORNFELD (line 1) falls to the Choir and its demolition charge goes up under the horde that took it:
// after three seconds of warning the fuel store at the crossroads and the two grain silos of the
// farmstead explode, and the village burns for 30 seconds. The horde holds the post for a while and
// then has to march west through the fire towards line 2.
// Only Choir units are hurt. The voxel work is three capped craters, each left out while a defender
// structure (or, for the silos, a soldier who could be under the falling shell) is next to it.
import { groundUnder, hurtUnit, round2 } from '../support/blast.js';

export const DORNFELD = Object.freeze({
  telegraphS: 3,
  /** x/z: offsets from the post (800.5, 160.5). lift: the crater's centre above the ground there. */
  charges: Object.freeze([
    Object.freeze({ id: 'fuel', at: 0, x: -9, z: 10, ring: 34, radius: 36, damage: 520, minShare: 0.35,
      crater: 3.4, lift: 1.6, blocks: 120, keepOff: 9 }),
    Object.freeze({ id: 'silo', at: 0.45, x: -14.5, z: 79.5, ring: 16, radius: 28, damage: 460, minShare: 0.3,
      crater: 5.4, lift: 5.5, blocks: 260, keepOff: 28 }),
    Object.freeze({ id: 'silo-small', at: 0.85, x: -7.5, z: 92.5, ring: 12, radius: 22, damage: 360, minShare: 0.3,
      crater: 4.3, lift: 3.5, blocks: 160, keepOff: 22 }),
  ]),
  fire: Object.freeze({
    at: 0.5, burnS: 30, dps: 70, tickS: 0.5,
    /** Bosses wade through at this share of the damage. */
    bossShare: 0.35,
    patches: 8, spacing: 5.5, halfWidth: 5.5, below: 3.5, above: 3.2,
    /** Burning strips as offsets from the post: [x, z, yaw256]. Six make the village, one the farmyard. */
    strips: Object.freeze([
      [-30.5, -22.5, 0], [-30.5, 21.5, 0], [-15, -22.5, 0], [-15, 21.5, 0], [0.5, -22.5, 0], [0.5, 21.5, 0],
      [-10, 80, 64],
    ].map(Object.freeze)),
    /** The client's napalm strip draws for at most 24 s: it is sent twice, each time past the jet's flyover. */
    resendS: 15, skipMs: 6000,
  }),
});

let serial = 7_100_000;

/**
 * As the support calls dig theirs (support/blast.js: a damage-free engine blast that spares defender cells),
 * but with the power of a demolition charge: a silo's concrete shell resists an ordinary shell.
 */
function crater(ctx, x, y, z, radius, blocks) {
  const base = ctx.units.blastContext();
  if (typeof base?.destroyBlock !== 'function') return;
  const scoped = Object.create(base), destroy = base.destroyBlock, structures = ctx.policy.structures;
  scoped.destroyBlock = (bx, by, bz, cause) => (structures.atCell(bx, by, bz) ? false : destroy.call(base, bx, by, bz, cause));
  const id = `setpiece${++serial}`;
  const projectile = { id, type: 'rocket', eventType: 'choir', weaponKey: 'airstrike', child: true,
    owner: null, ownerId: '', x, y, z, vx: 0, vy: 0, vz: 0, chaosLevel: 0,
    blastRules: { damage: 0, damageRadius: radius, damageFalloffExponent: 1, terrainRadius: radius, terrainPower: 420,
      maxDestroyedBlocks: blocks, knockback: 0, selfDamage: 0, selfKnockback: 0 } };
  ctx.engine.projectiles.active.set(id, projectile);
  ctx.engine.projectiles.explode(projectile, scoped);
}

function stripsFor(post, api) {
  const F = DORNFELD.fire;
  return F.strips.map(([dx, dz, yaw256]) => {
    const x = post.x + dx, z = post.z + dz, yaw = yaw256 / 256 * Math.PI * 2;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), patches = [];
    for (let i = 0; i < F.patches; i++) {
      const along = (i - (F.patches - 1) / 2) * F.spacing, px = x + fx * along, pz = z + fz * along;
      patches.push([round2(px), groundUnder(api, px, post.y + 7, pz), round2(pz), Math.round(i * 900 / (F.patches - 1))]);
    }
    return { x: round2(x), y: groundUnder(api, x, post.y + 7, z), z: round2(z), yaw256, fx, fz, patches };
  });
}

/** Does `u` stand in one of the burning strips? */
export function burning(strips, u) {
  const F = DORNFELD.fire, r = u.def.radius, n = F.patches, s = F.spacing;
  if (u.def.nav === 'air') return false;
  for (const strip of strips) {
    const dx = u.x - strip.x, dz = u.z - strip.z;
    const along = dx * strip.fx + dz * strip.fz, side = Math.abs(dx * strip.fz - dz * strip.fx);
    if (side > F.halfWidth + r || Math.abs(along) > n * s / 2 + r) continue;
    const p = strip.patches[Math.max(0, Math.min(n - 1, Math.round(along / s + (n - 1) / 2)))];
    if (u.y >= p[1] - F.below && u.y <= p[1] + F.above) return true;
  }
  return false;
}

function craterAllowed(ctx, c, x, z) {
  const reach = c.crater + 3;
  for (const s of ctx.policy.structures.list?.() ?? []) {
    const b = s.bounds;
    if (b && Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.z0 - z, 0, z - b.z1)) < reach) return false;
  }
  for (const p of ctx.soldiers()) if ((p.x - x) ** 2 + (p.z - z) ** 2 < c.keepOff ** 2) return false;
  return true;
}

function detonate(ctx, post, c) {
  const x = post.x + c.x, z = post.z + c.z;
  const ground = groundUnder(ctx.api, x, post.y + 4, z), y = ground + c.lift;
  // The charge is an air burst over the yards: reach is horizontal, walls do not save a unit.
  for (const u of ctx.units.list()) {
    if (!u.alive) continue;
    const d = Math.max(0, Math.hypot(u.x - x, u.z - z) - u.def.radius);
    if (d >= c.radius) continue;
    hurtUnit(ctx, u, c.damage * Math.max(c.minShare, 1 - d / c.radius), null, 'airstrike', { from: [x, y, z] });
  }
  if (craterAllowed(ctx, c, x, z)) crater(ctx, x, y, z, c.crater, c.blocks);
  ctx.fx('boom', round2(x), round2(y), round2(z), c.radius * 0.45, 'napalm');
  // Secondary fireballs: the store does not go up as one puff.
  for (let i = 0; i < 3; i++) {
    const a = ctx.random() * Math.PI * 2, r = 3 + ctx.random() * c.radius * 0.35, delay = 0.2 + i * 0.3 + ctx.random() * 0.15;
    ctx.after(delay, () => {
      const bx = x + Math.cos(a) * r, bz = z + Math.sin(a) * r;
      ctx.fx('boom', round2(bx), groundUnder(ctx.api, bx, post.y + 7, bz) + 1.5, round2(bz), 5 + ctx.random() * 3, 'napalm');
    });
  }
}

function ignite(ctx, post) {
  const F = DORNFELD.fire, strips = stripsFor(post, ctx.api);
  const show = burnMs => {
    for (const s of strips) ctx.fx('sup_napalm', ++serial, s.x, s.y, s.z, s.yaw256, -F.skipMs, burnMs, s.patches);
  };
  show(F.skipMs + (F.resendS + 3) * 1000);
  ctx.after(F.resendS, () => show(F.skipMs + (F.burnS - F.resendS) * 1000));
  let due = F.tickS / 2;
  const alight = new Map();
  ctx.every((dt, t) => {
    while (t >= due && due <= F.burnS) {
      const lit = [];
      for (const u of ctx.units.list()) {
        if (!u.alive || !burning(strips, u)) continue;
        hurtUnit(ctx, u, F.dps * F.tickS * (u.def.boss ? F.bossShare : 1), null, 'napalm', { cls: 'fire' });
        if (u.alive && u.n !== undefined && !(alight.get(u.n) > due)) { alight.set(u.n, due + 1.5); lit.push(u.n); }
      }
      if (lit.length) ctx.fx('flame_burn', 2000, ...lit);
      due += F.tickS;
    }
    return due <= F.burnS;
  });
}

export function fire(ctx) {
  const post = ctx.line.def.post, T = DORNFELD.telegraphS;
  // The charges are laid in Long Watch's village; a test map's line 1 has none.
  if (!(Math.abs(post.x - 800.5) < 30 && Math.abs(post.z - 160.5) < 30)) return;
  const fuel = DORNFELD.charges[0];
  ctx.banner({ key: 'setpiece:1', tone: 'own', stripes: true, title: 'DORNFELD CHARGE ARMED',
    detail: 'FUEL STORE AND SILOS GO UP · THE VILLAGE WILL BURN', ms: T * 1000 + 400,
    x: round2(post.x + fuel.x), z: round2(post.z + fuel.z) });
  for (const c of DORNFELD.charges) {
    const x = post.x + c.x, z = post.z + c.z;
    ctx.fx('telegraph', round2(x), groundUnder(ctx.api, x, post.y + 4, z), round2(z), c.ring, Math.round((T + c.at) * 1000), 'napalm');
    ctx.after(T + c.at, () => detonate(ctx, post, c));
  }
  ctx.after(T + DORNFELD.fire.at, () => ignite(ctx, post));
}

export default { line: 1, fire };
