// Local, single-player demolition range. No match state or network input.
// Metres, seconds, fixed 60 Hz. Visuals are observers of simulation events.
import R from '../vendor/rapier.mjs';
import { Vector3, Quaternion, Euler } from '../vendor/three.module.js';
import { mulberry32 } from '../../../shared/noise.js';
import { fracture, clearUnsupported, area } from './fracture.js';

// Rapier packs 16 bits of membership followed by 16 bits of filters.
// The ungrouped dock has bit 1. Loose fragments briefly collide only
// with that surface, then with stationary geometry and other fragments.
const STATIC = 0x0008ffff,
  HEAVY = 0x0004fffd,
  FRESH = 0x00020001,
  SETTLED = 0x0002fffb;
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const vec = obj => v().copy(obj);
const rotation = r => new Quaternion().setFromEuler(new Euler(...r));
const density = { stone: 1700, wood: 510, glass: 1300, metal: 2200 };
const DT = 1 / 60;
export const MAX_SHARDS = 260;
let loading;
export const initPhysics = () => (loading ??= R.init());

export class Yard {
  constructor(view) {
    this.view = view;
    this.world = new R.World({ x: 0, y: -12, z: 0 });
    this.world.timestep = DT;
    this.events = new R.EventQueue(true);
    this.rng = mulberry32(1783);
    this.parts = new Set();
    this.moving = new Set();
    this.debris = new Set();
    this.waiting = [];
    this.clock = this.nextId = this.breaks = this.falls = this.cascades = 0;
    this.world.createCollider(R.ColliderDesc.cuboid(24, 0.5, 20).setTranslation(0, -0.5, 0).setFriction(0.87));
    this.capsule = this.world.createCollider(R.ColliderDesc.capsule(0.57, 0.29).setSensor(true));
    this.controller = this.world.createCharacterController(0.012);
    this.controller.enableAutostep(0.38, 0.17, true);
    this.controller.enableSnapToGround(0.24);
    this.teleport(0, 0, 2);
  }

  teleport(x, y, z) {
    this.eye = v(x, y + 1.63, z);
    this.capsule.setTranslation(v(x, y + 0.88, z));
    this.vy = 0;
    this.grounded = false;
  }

  walk(dx, dz, jump) {
    this.vy = jump && this.grounded ? 5.85 : Math.max(-18, this.vy - 16 * DT);
    const p = this.capsule.translation();
    this.controller.computeColliderMovement(
      this.capsule,
      v(dx * DT, this.vy * DT, dz * DT),
      R.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      c => !c.parent()?.userData?.shard
    );
    const delta = this.controller.computedMovement();
    this.grounded = this.controller.computedGrounded();
    if (this.grounded || (this.vy > 0 && delta.y < this.vy * DT - 0.001)) this.vy = 0;
    const pos = vec(p).add(delta);
    pos.x = Math.min(23.55, Math.max(-23.55, pos.x));
    pos.z = Math.min(19.55, Math.max(-19.55, pos.z));
    this.capsule.setTranslation(pos);
    this.eye.copy(pos);
    this.eye.y += 0.75;
    if (pos.y < -3) this.teleport(0, 0, 3);
  }

  // A part is either one breakable panel or a compound assembly of beams.
  // Local boxes list [centre, size, finish, optional Euler rotation].
  add(spec, collider) {
    const { pos, q = rotation(spec.rot || [0, 0, 0]) } = spec;
    const part = { id: ++this.nextId, ...spec, q, moving: false, removed: false };
    const body = (part.body = this.world.createRigidBody(
      R.RigidBodyDesc.fixed()
        .setTranslation(...pos)
        .setRotation(q)
    ));
    body.userData = part;
    const attach = (desc, scale = 1) =>
      this.world.createCollider(
        desc
          .setCollisionGroups(STATIC)
          .setDensity(density[part.kind] * scale)
          .setFriction(part.kind === 'glass' ? 0.43 : 0.78)
          .setRestitution(part.kind === 'metal' ? 0.14 : 0.085),
        body
      );
    if (collider) attach(collider);
    else if (part.boxes) {
      for (const [center, size, , r, detail] of part.boxes) {
        if (detail) continue;
        const desc = R.ColliderDesc.cuboid(size[0] / 2, size[1] / 2, size[2] / 2).setTranslation(...center);
        if (r) desc.setRotation(rotation(r));
        attach(desc, part.cabin && center[1] > 4.94 ? 0.1 : 1);
      }
    } else {
      const [w, h, d] = part.size;
      attach(R.ColliderDesc.cuboid(w / 2, h / 2, d / 2));
    }
    this.parts.add(part);
    this.view?.create(part);
    return part;
  }

  remove(part) {
    if (part.removed) return;
    part.removed = true;
    this.view?.remove(part);
    this.parts.delete(part);
    this.moving.delete(part);
    this.debris.delete(part);
    this.world.removeRigidBody(part.body);
  }

  drop(p, velocity, spin) {
    if (p.removed || p.moving) return;
    p.moving = true;
    p.dropped = this.clock;
    this.moving.add(p);
    const b = p.body;
    b.setBodyType(R.RigidBodyType.Dynamic, true);
    // Gravel piles up on the quay and on other gravel. Never let a newly
    // fractured surface sandwich shards inside the body that broke it.
    for (let i = 0; i < b.numColliders(); i++) b.collider(i).setCollisionGroups(p.shard ? FRESH : HEAVY);
    b.setLinvel(velocity, true);
    b.setAngvel(spin, true);
    b.setLinearDamping(0.07);
    b.setAngularDamping(p.shard ? 0.78 : 0.18);
    if (p.shard) {
      this.debris.add(p);
      if (this.debris.size > MAX_SHARDS) this.remove(this.debris.values().next().value);
      if (p.kind === 'glass') b.enableCcd(true);
    } else {
      this.falls++;
      b.enableCcd(true);
      for (let i = 0; i < b.numColliders(); i++) b.collider(i).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
    }
  }

  // Only intact bearings count. Delayed releases propagate up through
  // connected floors and fittings instead of firing one scene-wide timer.
  checkSupports() {
    for (const part of this.parts) {
      if (!part.supports || part.moving || part.pending) continue;
      const count = part.supports.filter(p => !p.removed && !p.moving).length;
      if (count >= (part.minimum ?? 1)) continue;
      part.pending = true;
      part.at = this.clock + (part.delay ?? 0.15);
      this.waiting.push(part);
      if (part.heavy) this.view?.effect('creak', part.kind, vec(part.body.translation()), v(0, -1), 1);
    }
  }

  aim(origin, dir) {
    const ray = new R.Ray(origin, dir);
    const result = this.world.castRayAndGetNormal(
      ray,
      2.95,
      true,
      R.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      this.capsule,
      undefined,
      c => !c.parent()?.userData?.shard
    );
    if (!result) return null;
    return {
      part: result.collider.parent()?.userData,
      point: vec(ray.pointAt(result.timeOfImpact)),
      normal: vec(result.normal),
    };
  }

  hit(origin, dir) {
    const contact = this.aim(origin, dir);
    if (!contact) return null;
    const { part, point, normal } = contact;
    if (!part || part.permanent) {
      this.view?.effect('tap', part?.kind ?? 'stone', point, normal, 0.25);
    } else if (part.boxes) {
      if (part.moving) part.body.applyImpulseAtPoint(vec(dir).multiplyScalar(part.body.mass() * 1.7), point, true);
      this.view?.effect('tap', part.kind, point, normal, 0.52);
    } else {
      this.smash(part, point, dir);
      this.checkSupports();
    }
    return contact;
  }

  smash(part, point, dir, collision = false) {
    if (part.removed) return;
    part.struck = [dir.x, dir.z];
    const normal = vec(dir).negate().normalize();
    const kind = part.kind;
    this.breaks++;
    if (collision) this.cascades++;
    this.view?.effect(collision ? 'crash' : 'hit', kind, point, normal, part.heavy ? 1.5 : 1);
    if (part.patch) {
      const patch = part.patch;
      for (const s of patch) {
        if (s.loose) continue;
        if (
          s.part &&
          (s.part === part || vec(s.part.body.translation()).distanceTo(point) < (kind === 'wood' ? 0.58 : 0.87))
        )
          s.loose = true;
      }
      clearUnsupported(patch);
      for (const s of patch)
        if (s.loose && s.part && !s.part.moving && !s.part.removed) this.eject(s.part, point, dir, v());
      return;
    }
    if (part.boxes) {
      this.remove(part);
      return;
    }
    const [w, h, d] = part.size;
    const pivot = vec(part.body.translation()),
      q = new Quaternion().copy(part.body.rotation());
    const local = vec(point).sub(pivot).applyQuaternion(q.clone().invert());
    const x = Math.max(-w * 0.495, Math.min(w * 0.495, local.x));
    const y = Math.max(-h * 0.495, Math.min(h * 0.495, local.y));
    const velocity = vec(part.body.linvel()).multiplyScalar(0.52);
    const patch = fracture(w, h, x, y, kind, part.id * 19 + 73);
    // A weak strip left under a low opening shears down to the sill.
    if (!part.bearing && kind === 'stone' && y + h / 2 < 1.9 && Math.abs(q.w) > 0.99) {
      for (const s of patch) {
        if (s.v < y + 0.34 && Math.abs(s.u - x) < 0.81) s.loose = true;
      }
      clearUnsupported(patch);
    }
    this.remove(part);
    for (const s of patch) {
      const pos = v(s.u, s.v, 0).applyQuaternion(q).add(pivot).toArray();
      const hull = [];
      const scale = kind === 'glass' ? 0.973 : 0.988;
      for (const [a, b] of s.poly) {
        for (const z of [-d * 0.496, d * 0.496]) hull.push((a - s.u) * scale, (b - s.v) * scale, z);
      }
      const desc = R.ColliderDesc.convexHull(new Float32Array(hull));
      if (!desc) continue;
      s.part = this.add(
        { kind, finish: part.finish, size: part.size, q, pos, cell: s, patch, supports: part.supports },
        desc
      );
      if (part.moving || part.bearing || collision || part.shatter) s.loose = true;
      if (s.loose) this.eject(s.part, point, dir, velocity);
    }
  }

  eject(piece, point, dir, base) {
    const rng = this.rng;
    const out = vec(piece.body.translation()).sub(point);
    const distance = out.length();
    const power = Math.max(0.22, 1 - distance * 0.54) * (piece.kind === 'glass' ? 1.25 : 1);
    const velocity = out.normalize().multiplyScalar((1.1 + rng() * 2.5) * power);
    velocity.addScaledVector(dir, (rng() < 0.18 ? -1 : 1) * (1.79 + (1.1 + rng() * 3.35) * power));
    velocity.y += rng() * 2 * power;
    velocity.add(base);
    const spin = () => (rng() - 0.5) * Math.min(21, 4 / Math.sqrt(area(piece.cell.poly)));
    piece.shard = true;
    this.drop(piece, velocity, v(spin(), spin(), spin()));
  }

  // Heavy bodies can break a second surface only on actual contact. Gather
  // hits first: mutating Rapier inside the event callback invalidates handles.
  step() {
    this.clock += DT;
    // Leave the fracture plane before enabling contacts with the other
    // tessellating hulls. Otherwise friction jams the pieces like a keystone.
    // Contacts with the quay remain active from the first tick.
    for (const p of this.debris) {
      if (!p.released && this.clock - p.dropped > 0.145) {
        p.body.collider(0).setCollisionGroups(SETTLED);
        p.released = true;
      }
    }
    let changed = false;
    for (let i = this.waiting.length - 1; i >= 0; i--) {
      const p = this.waiting[i];
      if (this.clock < p.at) continue;
      this.waiting.splice(i, 1);
      if (p.removed) continue;
      if (p.cell) {
        p.cell.loose = true;
        this.eject(p, vec(p.body.translation()), v(0, -1), v());
      } else {
        // The tower goes over the way its pedestal was struck.
        const push = p.fell?.(p.supports.find(s => s.struck)?.struck) ?? p;
        this.drop(p, v(...(push.velocity || [0, -0.1, 0])), v(...(push.spin || [0.07, 0, 0.17])));
      }
      changed = true;
    }
    for (const p of this.moving)
      if (!p.shard) {
        p.speed = vec(p.body.linvel()).length() + vec(p.body.angvel()).length() * (p.lever || 1);
      }
    this.world.step(this.events);
    const hits = new Map();
    this.events.drainCollisionEvents((a, b, start) => {
      if (!start) return;
      const ca = this.world.getCollider(a),
        cb = this.world.getCollider(b);
      if (!ca || !cb || ca.isSensor() || cb.isSensor()) return;
      for (const [source, target] of [
        [ca, cb],
        [cb, ca],
      ]) {
        const p = source.parent()?.userData,
          other = target.parent()?.userData;
        if (!p?.moving || p.shard || p.speed < 3 || this.clock - p.dropped < 0.08 || other?.shard) continue;
        let point;
        this.world.contactPair(source, target, m => {
          if (m.numSolverContacts()) point = vec(m.solverContactPoint(0));
        });
        if (!point) continue;
        if (!p.bounced && !hits.has(p)) hits.set(p, { point, destroy: !p.boxes && !p.cell && !p.permanent });
        if (p.heavy && other && !other.permanent && (!other.boxes || other.breakaway) && !other.moving) {
          hits.set(other, { point, destroy: true });
        }
      }
    });
    let count = 0;
    for (const [p, { point, destroy }] of hits) {
      if (p.removed) continue;
      if (destroy && count < 4) {
        this.smash(p, point, v(0, -1), true);
        count++;
        changed = true;
      } else if (!p.bounced) {
        p.bounced = true;
        this.view?.effect('crash', p.kind, point, v(0, 1), p.heavy ? 1.6 : 0.5);
      }
    }
    if (changed) this.checkSupports();
    for (const p of this.moving) if (!p.body.isSleeping()) this.view?.sync(p);
  }

  dispose() {
    this.events.free();
    this.world.free();
    this.view?.clear();
  }
}
