// Things that arrive later: lobs, missiles, canisters, delayed blasts, and the explosions they end in.
import { raycastVoxels } from '../../../../../../shared/raycast.js';
import { round2 } from '../util.js';
import { leadHeading, passBy, steerSeeker } from './seeker.js';

/** A seeker that has flown past its aircraft burns out this soon (ms). */
const SPENT_MS = 700;

export function installOrdnance(kit) {
  const { system, engine, api, structures, alive, aimHeight, blastUnits, weaponKey } = kit;

  Object.assign(api, {
    /** Indirect fire that lands on `to` after `flightMs` and explodes there. */
    lob(u, { from = null, to, flightMs = 1500, damage = 60, radius = 4, structureDamage = damage * 4, terrain = 0, style = 'mortar', telegraph = true }) {
      const o = from ?? [u.x, u.y + u.def.height, u.z];
      system.ordnance.push({ kind: 'lob', owner: u, at: engine.now + flightMs, x: to[0], y: to[1], z: to[2],
        damage, radius, structureDamage, terrain, style });
      u.body.shotSeq++;
      api.fx('lob', u.n, round2(o[0]), round2(o[1]), round2(o[2]), round2(to[0]), round2(to[1]), round2(to[2]), Math.round(flightMs), style);
      if (telegraph) api.fx('telegraph', round2(to[0]), round2(to[1]), round2(to[2]), radius, Math.round(flightMs), style);
    },

    /** A smoke canister from the unit to `to`: after `flightMs` it blooms into a cloud that blocks sight. */
    smoke(u, { from = null, to, flightMs = 1100, radius = 5, durationMs = 9000 }) {
      const o = from ?? [u.x, u.y + u.def.height, u.z];
      system.ordnance.push({ kind: 'smoke', at: engine.now + flightMs, x: to[0], y: to[1], z: to[2], radius, durationMs });
      u.body.shotSeq++;
      api.fx('lob', u.n, round2(o[0]), round2(o[1]), round2(o[2]), round2(to[0]), round2(to[1]), round2(to[2]), Math.round(flightMs), 'smoke');
    },

    /**
     * A flying charge. `target` is [x,y,z] or a findEnemy result; `homing` is its turn rate in rad/s. With `seek`
     * (seeker.js) it leads a moving target instead and goes off beside it. Returns the missile.
     */
    missile(u, { from = null, target, speed = 30, damage = 70, radius = 3.5, structureDamage = damage * 3, homing = 0, seek = null, style = 'rocket' }) {
      const o = from ?? [u.x, u.y + u.def.height * 0.8, u.z];
      const tracked = !Array.isArray(target) && target?.ref ? target : null;
      const to = Array.isArray(target) ? target : [target.x, target.y + aimHeight(target), target.z];
      const d = Math.hypot(to[0] - o[0], to[1] - o[1], to[2] - o[2]) || 1;
      const mid = ++system.blastSerial;
      const [dx, dy, dz] = seek && tracked ? leadHeading(o, tracked.ref, aimHeight(tracked), speed)
        : [(to[0] - o[0]) / d, (to[1] - o[1]) / d, (to[2] - o[2]) / d];
      const missile = { kind: 'missile', id: mid, sent: engine.now, owner: u, x: o[0], y: o[1], z: o[2], speed, homing, seek, tracked, dx, dy, dz, to,
        expires: engine.now + 8000, damage, radius, structureDamage, style };
      system.ordnance.push(missile);
      u.body.shotSeq++;
      api.fx('missile', u.n, mid, round2(o[0]), round2(o[1]), round2(o[2]), round2(to[0]), round2(to[1]), round2(to[2]), speed, style);
      return missile;
    },

    /** An explosion now. `owner` is the unit (or a soldier body) it is credited to. */
    explode(x, y, z, opts = {}) {
      const { radius = 4, damage = 60, structureDamage = 0, terrain = 0, style = 'shell', owner = null, weapon = null,
        units = 0, credit = null, delayMs = 0 } = opts;
      if (delayMs > 0) {
        system.ordnance.push({ kind: 'blast', at: engine.now + delayMs, x, y, z, opts: { ...opts, delayMs: 0 } });
        return;
      }
      const body = owner?.body ?? owner ?? null;
      const id = `choir${++system.blastSerial}`;
      const projectile = { id, type: 'rocket', eventType: 'choir', weaponKey: weapon ?? weaponKey(style), child: true,
        owner: body, ownerId: body ? String(body.id) : '', x, y, z, vx: 0, vy: 0, vz: 0, chaosLevel: 0,
        blastRules: { damage, damageRadius: radius, damageFalloffExponent: 1.1, terrainRadius: terrain, terrainPower: terrain > 0 ? 90 : 0,
          maxDestroyedBlocks: 24, knockback: Math.min(14, radius * 2), selfDamage: 0, selfKnockback: 0 } };
      engine.projectiles.active.set(id, projectile);
      engine.projectiles.explode(projectile, system.blastContext());
      if (structureDamage > 0 && (!body || body.unitBody)) structures().blast(x, y, z, radius, structureDamage, owner);
      api.fx('boom', round2(x), round2(y), round2(z), radius, style);
      const unitDamage = units === true ? damage : units;
      // A soldier's blast already hit the units as enemies above; `units` would hit them twice.
      if (unitDamage > 0 && (!body || body.unitBody || !(damage > 0))) blastUnits(x, y, z, radius, unitDamage, owner, credit ?? body, weapon ?? weaponKey(style));
    },

    telegraph(x, y, z, radius, ms, style = 'mortar') {
      api.fx('telegraph', round2(x), round2(y), round2(z), round2(radius), Math.round(ms), style);
    },
    /** A ring on the ground that explodes when it has filled up. */
    strike(u, { x, y, z, radius = 5, ms = 2000, damage = 80, structureDamage = damage * 4, terrain = 0, units = 0, style = 'mortar' }) {
      api.telegraph(x, y, z, radius, ms, style);
      system.ordnance.push({ kind: 'lob', owner: u, at: engine.now + ms, x, y, z, damage, radius, structureDamage, terrain, units, style });
    },
  });

  /** Advance lobs and missiles; called by the unit system once per step. */
  system.stepOrdnance = dt => {
    const list = system.ordnance, now = engine.now;
    let keep = 0;
    const count = list.length;
    for (let i = 0; i < count; i++) {
      const o = list[i];
      let boom = false;
      if (o.kind === 'blast') {
        if (now >= o.at) api.explode(o.x, o.y, o.z, o.opts); else list[keep++] = o;
        continue;
      }
      if (o.kind === 'smoke') {
        if (now < o.at) list[keep++] = o;
        else engine.projectiles.smoke.deployField({ id: `veil-${++system.blastSerial}`, x: o.x, y: o.y, z: o.z, radius: o.radius, durationMs: o.durationMs }, now);
        continue;
      }
      if (o.kind === 'lob') boom = now >= o.at;
      else {
        const chased = o.tracked && alive(o.tracked) ? o.tracked : null;
        if (o.seek && chased) {
          steerSeeker(o, chased.ref, aimHeight(chased), dt);
          o.to = [chased.ref.x, chased.ref.y + aimHeight(chased), chased.ref.z];
        } else if (o.homing > 0 && chased) {
          const r = o.tracked.ref;
          const tx = r.x - o.x, ty = r.y + aimHeight(o.tracked) - o.y, tz = r.z - o.z, td = Math.hypot(tx, ty, tz) || 1;
          const k = Math.min(1, o.homing * dt);
          o.dx += (tx / td - o.dx) * k; o.dy += (ty / td - o.dy) * k; o.dz += (tz / td - o.dz) * k;
          const n = Math.hypot(o.dx, o.dy, o.dz) || 1;
          o.dx /= n; o.dy /= n; o.dz /= n;
          o.to = [r.x, r.y + aimHeight(o.tracked), r.z];
        }
        const length = o.speed * dt;
        const hit = raycastVoxels(engine.solidAt, o.x, o.y, o.z, o.dx, o.dy, o.dz, length);
        let t = hit ? hit.t : length;
        // A KEILER is directional cover, including for a missile already
        // in flight when the plates opened. High indirect fire can clear it.
        const shield = kit.policy.extras?.get('sortie')?.covers(o.x,o.y,o.z,
          o.x+o.dx*t,o.y+o.dy*t,o.z+o.dz*t) ?? null;
        if (shield !== null) t *= shield;
        // Closest approach of this step to the aim point; a seeker goes off where it is nearest to the hull.
        const ax = o.to[0] - o.x, ay = o.to[1] - o.y, az = o.to[2] - o.z;
        const along = Math.max(0, Math.min(t, ax * o.dx + ay * o.dy + az * o.dz));
        const pass = o.seek && chased ? passBy(o, chased.ref, aimHeight(chased), t) : null;
        const near = pass ? pass.d <= o.seek.fuse && pass.t < t
          : !o.seek && Math.hypot(ax - o.dx * along, ay - o.dy * along, az - o.dz * along) < 1.1;
        if (pass && !near && pass.t === 0) { o.tracked = null; o.expires = Math.min(o.expires, now + SPENT_MS); }
        const k = near ? along : t;
        o.x += o.dx * k; o.y += o.dy * k; o.z += o.dz * k;
        boom = near || shield !== null || !!hit || now >= o.expires;
        if (hit && !near) { o.x -= o.dx * 0.1; o.y -= o.dy * 0.1; o.z -= o.dz * 0.1; }
        if (boom) api.fx('mend', o.id);
        else if ((o.seek || o.homing > 0) && now - o.sent >= 120) {
          o.sent = now;
          api.fx('mpos', o.id, round2(o.x), round2(o.y), round2(o.z), round2(o.dx), round2(o.dy), round2(o.dz));
        }
      }
      if (boom) api.explode(o.x, o.y + 0.2, o.z, { radius: o.radius, damage: o.damage, structureDamage: o.structureDamage, terrain: o.terrain ?? 0, units: o.units ?? 0, style: o.style, owner: o.owner });
      else list[keep++] = o;
    }
    // Explosions above may have queued chained blasts behind the compacted part.
    for (let i = count; i < list.length; i++) list[keep++] = list[i];
    list.length = keep;
  };
}
