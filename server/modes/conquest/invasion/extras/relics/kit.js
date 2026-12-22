// What the relics share: aim, hits that leave a machine alive for its flight, staggers with a rest between them.
import { combatHitboxes } from '../../../../../../shared/player-hitboxes.js';
import { raycastVoxels } from '../../../../../../shared/raycast.js';
import { hurtUnit } from '../../support/blast.js';
import { round2 } from '../../units/util.js';

const SMALL = new Set(['light', 'medium']);

/** The point of an oriented hitbox nearest to `from`, and how far that is. */
function onBox(from, box) {
  const point = [box.center[0], box.center[1], box.center[2]];
  const ox = from[0] - point[0], oy = from[1] - point[1], oz = from[2] - point[2];
  box.basis.forEach((axis, i) => {
    const k = Math.max(-box.half[i], Math.min(box.half[i], axis[0] * ox + axis[1] * oy + axis[2] * oz));
    point[0] += axis[0] * k; point[1] += axis[1] * k; point[2] += axis[2] * k;
  });
  return { point, distance: Math.hypot(from[0] - point[0], from[1] - point[1], from[2] - point[2]) };
}

export function createKit(policy) {
  const engine = policy.engine;
  const near = [];
  /** The machine that must survive the hit being dealt now: it still has a flight in front of it. */
  let spared = null;
  let rested = new WeakMap();

  const kit = {
    policy, engine,
    get now() { return policy.now; },
    get units() { return policy.units; },
    get api() { return policy.units.api; },
    rand: () => policy.units.rand(),
    push: (kind, ...args) => policy.fx.push([`x_relics_${kind}`, ...args.map(v => (typeof v === 'number' ? round2(v) : v))]),
    /** ctx of support/blast.js. */
    fx: () => {},
    solid: (x, y, z) => engine.solidAt(Math.floor(x), Math.floor(y), Math.floor(z)),

    reset() { spared = null; rested = new WeakMap(); near.length = 0; },

    /** Eye and view direction of a player. */
    aim(p, out = {}) {
      out.x = p.eyeX; out.y = p.eyeY; out.z = p.eyeZ;
      const c = Math.cos(p.pitch);
      out.dx = -Math.sin(p.yaw) * c; out.dy = Math.sin(p.pitch); out.dz = -Math.cos(p.yaw) * c;
      return out;
    },
    ray: (x, y, z, dx, dy, dz, max) => raycastVoxels(engine.solidAt, x, y, z, dx, dy, dz, max),
    /** Is the way from a point to the middle of the machine free? */
    sees(x, y, z, u, share = 0.55) {
      const dx = u.x - x, dy = u.y + u.def.height * share - y, dz = u.z - z, d = Math.hypot(dx, dy, dz);
      return d < 1.2 || !raycastVoxels(engine.solidAt, x, y, z, dx, dy, dz, Math.max(0.1, d - u.def.radius - 0.2));
    },
    /** Living machines near (x, z); the array is reused, so copy it before anything that asks again. */
    around(x, z, r) { near.length = 0; return policy.units.grid.query(x, z, r, near); },
    inBounds(x, z, edge = 2.5) {
      const size = engine.world.dimensions;
      return !size || (x > edge && z > edge && x < size.sx - edge && z < size.sz - edge);
    },
    small: u => SMALL.has(u.def.armor) && !u.def.static && !u.def.boss,
    great: u => u.def.boss || u.def.armor === 'siege',

    hurt: (u, amount, owner, key, options = {}) => hurtUnit(kit, u, amount, owner, key, { cls: 'he', ...options }),
    /** A hit that cannot kill. */
    graze(u, amount, owner, key, options) {
      spared = u;
      try { return kit.hurt(u, amount, owner, key, options); } finally { spared = null; }
    },
    onUnitDamage: (u, value) => (u === spared ? Math.min(value, Math.max(0, u.hp - 1)) : value),

    /** A hit where a point is nearest, and `part` more on the part next to it: relics take machines apart. */
    cut(u, amount, part, owner, key, from, cls = 'he') {
      let zone = null, point = null, best = Infinity, limb = null, reach = Infinity;
      for (const box of combatHitboxes(u.body)) {
        const contact = onBox(from, box), d = contact.distance;
        if (d < best) { best = d; zone = box.zone; point = contact.point; }
        if (d < reach && kit.partOn(u, box.zone)) { reach = d; limb = { zone: box.zone, point: contact.point }; }
      }
      // A blow between two plates takes the part beside it, while that is still on.
      if (part > 0 && limb && reach < best + 1.3) {
        ({ zone, point } = limb);
        u.api.hurtPart(u, zone, part * (u.hpScale ?? 1));
      }
      return u.alive ? kit.hurt(u, amount, owner, key, { cls, zone, point, from }) : true;
    },
    partOn: (u, id) => u.hpZones.some((zone, i) => zone.id === id && !((u.parts >> i) & 1)),

    /** Stagger once, then leave it alone for `everyMs`: nobody is held down for ever. Bosses shrug. */
    stagger(u, ms, everyMs) {
      if (u.def.boss || !u.alive || kit.now < (rested.get(u) ?? 0)) return false;
      rested.set(u, kit.now + everyMs);
      u.api.stagger(u, ms);
      return true;
    },
  };
  return kit;
}
