// The behavior api (docs/pve-invasion-contract.md): the only way a unit
// behavior touches the world. One instance per UnitSystem. Unit agents: you do
// not need to touch shared code; everything below is ready to use.
//
// Positions in from/to are [x, y, z]; targets from findEnemy are {kind, id, x, y, z, ref}.
// update(u, api, dt) is NOT called while a scripted motion (climb, leap, hop,
// charge, crash) runs: `u.motion` is set, the engine moves the unit and sets its
// state. An optional hook whileMotion(u, api, dt) runs instead (shooting mid-hop).
//
// CLIMB over sandbags, low walls, rubble (state CLIMB). nav: 'climber' paths over walls.
//   const m = api.advance(u, dt);
//   if (m.status === 'blocked' && api.tryClimb(u, { maxHeight: 3.3, speed: 2.5 })) return;
//   // or: defaultBehavior({ climb: { maxHeight: 2.2 } })
//
// LEAP ballistically over walls up to maxHeight onto a point (state JUMP). nav: 'leaper'.
//   if (api.leap(u, [t.x, t.y, t.z], { maxHeight: 5, onLand: (u, api) => api.melee(u, t, { damage: 40 }) })) return;
//   if (m.status === 'blocked' && m.structure && api.leapOver(u, { maxHeight: 5, range: 12 })) return;
//   // or: defaultBehavior({ leap: { maxHeight: 5, cooldownMs: 3500 } })
//
// JETPACK hop: fast rise, flat top, drop behind the wall (state JUMP). nav: 'jetpack'.
//   if (m.status === 'blocked' && m.structure && !api.partLost(u, 'halo')) api.hopOver(u, { maxHeight: 9, range: 16 });
//   api.hop(u, [x, y, z], { maxHeight: 9, durationMs: 1800 });   // to a chosen point, false if impossible
//   // or: defaultBehavior({ hop: { maxHeight: 9, cooldownMs: 6000 } })
//
// FLYERS hold altitude over terrain AND walls (def.flyHeight unless `altitude` is given).
//   api.hover(u, dt, { x, z, altitude: 9 });   api.orbit(u, dt, { x: t.x, z: t.z, radius: 16, altitude: 8 });
//   const phase = api.strafe(u, dt, { x: t.x, z: t.z, run: 44, altitude: 11 }); // 'approach'|'run'|'exit'|'done'; fire during 'run'
//   if (api.dive(u, dt, { x: t.x, y: t.y + 1, z: t.z, speed: 24 })) api.explode(u.x, u.y, u.z, { owner: u });
//
// TRANSPORT: hover low, then put children on the ground under the hull.
//   const left = api.hover(u, dt, { x: d.dropX, z: d.dropZ, altitude: 7 });
//   if (left < 1.5) d.squad = api.dropUnits(u, 'acolyte', 6, { spread: 4 }); // -> spawned units (caps apply)
//   api.custom(u, 'drop');   // your model's custom() draws ropes / doors
//
// CRASH: fall, spin, explode on impact, then die (kill credit goes to the last attacker).
//   onLethal(u, hit, api) { api.crash(u, { damage: 140, radius: 7, structureDamage: 900, units: 300 }); return true; },
//   onPartDestroyed(u, id, api) { if (api.partsLost(u, ['rotorL', 'rotorR']) >= 2) api.crash(u, { damage: 120, radius: 6 }); },
//   // onLethal returning true keeps the unit at 1 hp (asked once); a crashing unit takes no damage.
//
// LARGE UNITS: footing on slopes is automatic (radius >= 1.4). Call these from update.
//   api.crush(u, dt, { structureDps: 600, reach: 1.5 });       // walls in front take damage, soft blocks break
//   api.stomp(u, { radius: 7, damage: 70, knockback: 14, structureDamage: 500 }); // AoE now, soldiers + hulls + walls
//   api.pushOut(u);                                            // soldiers inside the body are shoved out (every tick is fine)
//
// CHARGE: windup, run, hit every wall segment in `width` at once, then stunned (STAGGER).
//   if (api.charge(u, { x: s.x, z: s.z, windupMs: 1100, speed: 15, width: 9, structureDamage: 2600,
//       damage: 120, stunMs: 3500, maxDist: 45 })) return;
//   // while stunned api.staggered(u, dt) is true; a zone { states: [UNIT_STATE.STAGGER] } opens up then.
//
// CHAIN REACTIONS: `units` makes an explosion hurt other Choir units (true = same damage).
//   onDeath(u, api, hit) { api.explode(u.x, u.y + 1, u.z, { radius: 6, damage: 120, structureDamage: 1400,
//     units: 260, credit: hit?.attacker, delayMs: 180, owner: u }); },
//   // credit = body that gets the kills and supply; delayMs staggers a chain so it ripples.
//
// PARTS: zones with `hp` in the def. { id, hp, stagger: 1200, slow: 0.55 } staggers / slows on loss by itself.
//   if (api.partLost(u, 'kneeL')) ...   api.partsLost(u, ['kneeL', 'kneeR']) -> count   api.partHealth(u, 'kneeL') -> 0..1
//   onPartDestroyed(u, id, api) { api.stagger(u, 1500); api.speedMul(u, id, 0.6); },
//   update(u, api, dt) { if (api.staggered(u, dt)) return; ... }   // speedMul(u, key, 1) removes it; (.., ms) expires
//
// SHIELD ZONES eat bullets but not explosives: `bullets` is the factor for non-explosive hits.
//   { id: 'shield', min: [-0.8, 0.2, -1.0], max: [0.8, 2.1, -0.6], bullets: 0.03 }   // in front (-Z) of the body zones
//   { id: 'shield', ..., bullets: 0.03, hp: 900 }   // breakable: afterwards it is plain plating
//
// STATE-GATED WEAK ZONES: weak only in `states`, and only after all `requires` parts are destroyed.
//   { id: 'core', min, max, weak: 3, states: [UNIT_STATE.ATTACK, UNIT_STATE.STAGGER], closed: 0.2 }
//   { id: 'heart', min, max, weak: 4, requires: ['kneeL', 'kneeR'], closed: 0.1 }
//   // outside the window the zone is plain plating (armor applies), times `closed` (default 1).
//
// ZONES THAT COME AND GO (no empty air that stops bullets; shared/player-hitboxes.js, lag-compensated):
// `states` on a zone that is NOT weak means the box only exists in those UNIT_STATEs (on a weak zone it
// keeps the meaning above: closed, but still there). `dropOnBreak: true` removes the box once the `hp` part
// with its id is destroyed; without it a destroyed part stays as plain plating. Keep one ungated zone.
//   { id: 'torso',     min: [-0.4, 0.9, -0.3], max: [0.4, 1.8, 0.3], states: [UNIT_STATE.IDLE, UNIT_STATE.MOVE] },
//   { id: 'torsoLow',  min: [-0.4, 0.5, -0.5], max: [0.4, 1.2, 0.2], states: [UNIT_STATE.WINDUP] },   // kneeling
//   { id: 'bladeUp',   min: [0.3, 1.8, -0.5], max: [0.6, 2.9, 0.1], states: [UNIT_STATE.ATTACK] },    // raised only
//   { id: 'armL',      min: [-0.9, 0.8, -0.3], max: [-0.4, 1.7, 0.3], hp: 400, dropOnBreak: true },   // shot off
//
// TURNING: a def with `turnRate` (rad/s) never turns faster than that, whatever rate a behavior or the march asks
// for; on the march it also steers by the next several metres of the field and ignores a few degrees of error.
//   api.advance(u, dt, { speed: api.pace(u, dt, { speed: 2.5, near: 140, far: 185 }) });  // fast until defenders are near
//   api.hurtPart(u, 'kneeFL', 300);   // damage into a part's own health (breaks it like a hit would)
//
// VEHICLES: findEnemy returns crewed hulls (kind 'vehicle'); hitscan, melee, explode, lob, missile all damage them.
//   const tank = api.findVehicle(u, { range: 70 });
//   if (tank) api.missile(u, { target: tank, homing: 2.5, damage: 90, style: 'rocket' });
//   api.damageVehicle(u, tank, 180, { cls: 'at' });   for (const v of api.vehiclesNear(u.x, u.z, 10)) ...
//
// SMOKE: a canister that arcs to a point and blooms into a sight-blocking cloud (the shared smoke system,
// so soldiers, bots, turrets and other units are blinded by it alike). Callers keep their own budget.
//   api.smoke(u, { to: [x, y, z], flightMs: 1100, radius: 5, durationMs: 9000 });
//
// TELEGRAPHS and ordnance: rings fill up over `ms`; lobs and missiles are drawn in flight on the client.
//   api.strike(u, { x, y, z, radius: 6, ms: 2200, damage: 90, structureDamage: 900, style: 'mortar' }); // ring, then boom
//   api.lob(u, { from: api.localToWorld(u, [0, 4, 0]), to: [t.x, t.y, t.z], flightMs: 2400, radius: 5 });
//   api.telegraph(x, y, z, radius, ms, 'stomp');   // ring only, for your own windups
//
// ALSO: api.unitsNear(x, z, r), api.countOf(type), api.topY(x, z) (highest solid incl. walls),
// api.speedOf(u), api.stopMotion(u). Client side, a destroyed zone breaks off the model parts
// named in the model's `breaks: { kneeL: ['shinL'] }` (default: the part named like the zone).
import { combatDamage } from '../../../../../shared/combat-balance.js';
import { rayPlayerHitboxes } from '../../../../../shared/player-hitboxes.js';
import { raycastVoxels } from '../../../../../shared/raycast.js';
import { AIR, BEDROCK, BLOCK_HARDNESS, DIRT, GRASS, SAND } from '../../../../../shared/world/blocks.js';
import { nearestCombatPoint } from '../../../../../shared/player-hitboxes.js';
import { UNIT_STATE } from '../../../../../shared/invasion/wire.js';
import { vehicleDef } from '../../../../../shared/vehicle-defs.js';
import { evHit, hitFrom } from '../../../../protocol/events.js';
import { destroyBlockDirect } from '../../../../sim/combat.js';
import { applyNearMisses, collectNearMisses } from '../../../../sim/suppression.js';
import { markLaunched } from '../../../../sim/player.js';
import { occupantHitPose, occupantShielded } from '../../../../sim/vehicle-damage.js';
import { findFloor, fluid, NAV_CLASSES } from './nav.js';

const GRAVITY = 24;
const MAX_FALL = 40;
/** findEnemy answers are reused this long per unit and query (LOS is the expensive part). */
const TARGET_CACHE_MS = 250;
const LOS_CANDIDATES = 4;
/** Blocks a large unit walks through: glass, leaves, planks, crates. Never the ground itself. */
const SOFT_HARDNESS = 35;
const soft = id => BLOCK_HARDNESS[id] <= SOFT_HARDNESS && id !== AIR && id !== GRASS && id !== DIRT && id !== SAND;
/** Units at least this wide rise onto steps smoothly instead of snapping. */
const LARGE_RADIUS = 1.4;
/**
 * Choir small arms against a hull. Class 'mg' does nothing to heavy plating (x0) and next to nothing to medium
 * (x0.1), which made a tank immune to a whole firing line: there a bolt counts as 'he' (heavy x0.35) or 'hmg'
 * (medium x0.3). One shooter still barely scratches a tank, a dozen wear it down. Jeeps and aircraft keep 'mg'.
 */
const BOLT_CLASS = Object.freeze({ heavy: 'he', medium: 'hmg' });
const boltClass = (hull, cls) => (cls === 'mg' ? BOLT_CLASS[vehicleDef(hull)?.armor] ?? cls : cls);
/**
 * Claws, jaws and blades against heavy plating: the blow lands low on the hull next to the attacker (a tank's
 * tracks or tub, shared/tank-armor.js, so a swarm can wear its running gear down) and counts `HEAVY_MELEE` times.
 */
const HEAVY_MELEE = 1.25;
const round2 = n => Math.round(n * 100) / 100;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const yawToward = (dx, dz) => Math.atan2(-dx, -dz);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** A body with a turn rate starts to come round once its heading is this far off (rad), and settles this close. */
const TURN_START = 0.1, TURN_STOP = 0.015;

export function createApi(system) {
  const policy = system.policy;
  const engine = policy.engine;
  const solidAt = (x, y, z) => engine.solidAt(x, y, z);
  const structures = () => policy.structures;
  const weaponKey = style => `choir_${style}`;

  const clearanceOf = u => Math.max(1, Math.min(NAV_CLASSES[u.def.nav]?.clear ?? 2, Math.ceil(u.def.height)));

  /** Feet level under (x, z) at or below y, within `depth`; null over a longer drop. */
  function groundBelow(x, y, z, depth = 48) {
    const cx = Math.floor(x), cz = Math.floor(z);
    for (let by = Math.floor(y + 0.01), end = Math.max(0, by - depth); by > end; by--) if (solidAt(cx, by - 1, cz)) return by;
    return null;
  }

  /** Feet level a ground unit would stand at after moving onto (x, z), or null when it cannot. */
  function footing(u, x, z) {
    const cls = NAV_CLASSES[u.def.nav] ?? NAV_CLASSES.infantry;
    const cx = Math.floor(x), cz = Math.floor(z), base = Math.floor(u.y + 0.01), clear = clearanceOf(u);
    let free = true;
    for (let i = 0; i < clear && free; i++) if (solidAt(cx, base + i, cz)) free = false;
    const at = free ? u.y : findFloor(solidAt, cx, cz, base + 1, cls.stepUp - 1, 0, clear);
    if (at < 0) return null;
    // Only waders step into water; a body that is in it already may still move.
    if (!cls.wade && wetAt(x, at, z) && !wetAt(u.x, u.y, u.z)) return null;
    return at;
  }

  /** Would a body at (x, y, z) come to stand in water? */
  function wetAt(x, y, z) {
    if (!engine.world?.getBlock) return false;
    const floor = groundBelow(x, y + 0.6, z);
    return floor !== null && fluid(engine.world.getBlock(Math.floor(x), floor, Math.floor(z)));
  }

  /**
   * A body that has not got anywhere for 3 s while marching is wedged (a ledge the field
   * cut a corner over, a crater): it scrambles to a cheaper spot nearby, at most 3 m up,
   * never across a structure or into water. True when the scramble started.
   */
  function scramble(u, dt) {
    const s = u.data._wedge ??= { x: u.x, z: u.z, t: 0 };
    if ((u.x - s.x) ** 2 + (u.z - s.z) ** 2 > 2.25) { s.x = u.x; s.z = u.z; s.t = 0; return false; }
    if ((s.t += dt) < 3) return false;
    s.t = 1.5;
    const field = system.nav.field(u.def.nav);
    if (!field) return false;
    const here = field.index(u.x, u.z);
    let bestCost = here < 0 ? Infinity : field.cost[here], best = null;
    const clear = clearanceOf(u), base = Math.floor(u.y + 0.01);
    for (let r = 1.5; r <= 4.5 + u.def.radius && !best; r += 1) {
      for (let k = 0; k < 12; k++) {
        const dx = Math.cos(k / 6 * Math.PI), dz = Math.sin(k / 6 * Math.PI);
        const x = u.x + dx * r, z = u.z + dz * r, id = field.index(x, z);
        if (id < 0 || !(field.cost[id] < bestCost)) continue;
        const floor = findFloor(solidAt, Math.floor(x), Math.floor(z), base, 3, 6, clear);
        if (floor < 0 || wetAt(x, floor, z)) continue;
        let open = true;
        for (let t = 0.3; t <= r && open; t += 0.3) {
          const px = u.x + dx * t, pz = u.z + dz * t;
          if (structures().blockingAt(px, pz) || topAt(px, pz, u.y + 3.2 + scanHeadroom) > u.y + 3.2) open = false;
        }
        if (!open) continue;
        bestCost = field.cost[id];
        best = [x, floor, z];
      }
    }
    if (!best) return false;
    const x0 = u.x, y0 = u.y, z0 = u.z, [x1, y1, z1] = best, high = Math.max(y0, y1) + 0.3, dur = 1.2;
    api.setState(u, UNIT_STATE.CLIMB, dur * 1000);
    const turn = headingFor(u, yawToward(x1 - x0, z1 - z0));
    u.motion = { kind: 'climb', t: 0, step(unit, step) {
      this.t = Math.min(dur, this.t + step);
      turn(unit, step);
      const k = this.t / dur, run = smooth(Math.max(0, (k - 0.35) / 0.65));
      const nx = x0 + (x1 - x0) * run, nz = z0 + (z1 - z0) * run;
      const ny = k < 0.4 ? y0 + (high - y0) * smooth(k / 0.4) : high + (y1 - high) * smooth(Math.max(0, (k - 0.8) / 0.2));
      unit.vx = (nx - unit.x) / step; unit.vy = (ny - unit.y) / step; unit.vz = (nz - unit.z) / step;
      unit.x = nx; unit.y = ny; unit.z = nz;
      return this.t >= dur;
    } };
    return true;
  }

  /** The yaw of a scripted motion: set at once, or swung over the motion by a body with a turn rate. */
  function headingFor(u, yaw) {
    if (!u.def.turnRate) { u.yaw = yaw; return () => {}; }
    return (unit, dt) => {
      const max = unit.def.turnRate * dt;
      unit.yaw = wrap(unit.yaw + clamp(wrap(yaw - unit.yaw), -max, max));
    };
  }

  /**
   * The march heading of a body with a turn rate: toward where the field leads over the next several metres
   * (the next 2 m cell flips between its eight neighbours), low-passed, and left alone while it is within a few
   * degrees. Returns the share of its speed it makes while it is still coming round.
   */
  function steer(u, dt, tx, tz) {
    const field = system.nav.field(u.def.nav), reach = 6 + u.def.radius * 2;
    let px = tx, pz = tz;
    for (let k = 0; field && k < 12 && Math.hypot(px - u.x, pz - u.z) < reach; k++) {
      const i = field.index(px, pz), n = i < 0 ? null : field.next(px, field.height[i], pz);
      if (!n || n.arrived) break;
      px = n.x; pz = n.z;
    }
    if (Math.hypot(px - u.x, pz - u.z) < 0.5) return 1;
    const want = yawToward(px - u.x, pz - u.z), now = engine.now;
    const s = u.data._steer ??= { yaw: u.yaw, on: false, at: now };
    if (now - s.at > 500) s.yaw = u.yaw;
    s.at = now;
    s.yaw = wrap(s.yaw + wrap(want - s.yaw) * Math.min(1, dt / 0.5));
    const off = Math.abs(wrap(s.yaw - u.yaw));
    if (off > TURN_START) s.on = true;
    else if (off < TURN_STOP) s.on = false;
    if (s.on) api.face(u, u.x - Math.sin(s.yaw), u.z - Math.cos(s.yaw), 8, dt);
    return 1 - 0.55 * clamp((Math.abs(wrap(want - u.yaw)) - 0.6) / 1.2, 0, 1);
  }

  function settle(u, dt) {
    const large = u.def.radius >= LARGE_RADIUS;
    let ground = groundBelow(u.x, u.y + (large ? 1.05 : 0.6), u.z);
    if (large && ground !== null && ground > u.y + 0.02) {
      u.y = Math.min(ground, u.y + 7 * dt);
      u.vy = 0;
      return;
    }
    if (ground === null || u.y > ground + 0.02) {
      u.vy = Math.max(-MAX_FALL, u.vy - GRAVITY * dt);
      u.y += u.vy * dt;
      if (ground !== null && u.y <= ground) { u.y = ground; u.vy = 0; }
    } else {
      u.y = ground;
      u.vy = 0;
    }
  }

  const neighbours = [];
  /** Push away from overlapping units (soft, bounded). */
  function separation(u) {
    neighbours.length = 0;
    system.grid.query(u.x, u.z, u.def.radius, neighbours);
    let px = 0, pz = 0;
    for (const o of neighbours) {
      if (o === u || o.def.nav === 'air') continue;
      const dx = u.x - o.x, dz = u.z - o.z, d = Math.hypot(dx, dz), min = u.def.radius + o.def.radius;
      if (d >= min) continue;
      // Heavier units barely yield to lighter ones.
      const share = o.def.radius / min, overlap = (min - d) * share;
      if (d < 1e-4) { px += (u.n & 1 ? 1 : -1) * overlap * 0.5; pz += (u.n & 2 ? 1 : -1) * overlap * 0.5; }
      else { px += dx / d * overlap; pz += dz / d * overlap; }
    }
    return [px * 4, pz * 4];
  }

  /** One horizontal step with step-up, sliding and gravity. Returns true when the body got anywhere. */
  function step(u, dt, dx, dz, speed) {
    const dist = Math.hypot(dx, dz);
    const length = Math.min(speed * dt, dist);
    let mx = dist > 1e-6 ? dx / dist * length : 0, mz = dist > 1e-6 ? dz / dist * length : 0;
    const [px, pz] = separation(u);
    mx += Math.max(-speed, Math.min(speed, px)) * dt;
    mz += Math.max(-speed, Math.min(speed, pz)) * dt;
    const probe = Math.min(u.def.radius, 1.2) * 0.8;
    const x0 = u.x, z0 = u.z;
    const attempt = (ax, az) => {
      if (Math.abs(ax) < 1e-6 && Math.abs(az) < 1e-6) return false;
      const l = Math.hypot(ax, az);
      const lead = footing(u, u.x + ax + ax / l * probe, u.z + az + az / l * probe);
      if (lead === null) return false;
      const here = footing(u, u.x + ax, u.z + az);
      if (here === null) return false;
      u.x += ax; u.z += az;
      let rise = Math.max(here, lead);
      // Large bodies climb a slope at a limited rate, but never sink more than a step below it.
      if (rise > u.y && u.def.radius >= LARGE_RADIUS) rise = Math.min(rise, Math.max(u.y + 7 * dt, rise - 0.95));
      if (rise > u.y) { u.y = rise; u.vy = 0; }
      return true;
    };
    const moved = attempt(mx, mz) || attempt(mx, 0) || attempt(0, mz);
    settle(u, dt);
    u.vx = (u.x - x0) / dt; u.vz = (u.z - z0) / dt;
    return moved;
  }

  function soldierTarget(p) {
    return { kind: 'soldier', id: String(p.id), x: p.x, y: p.y, z: p.z, ref: p };
  }
  function vehicleTarget(v) {
    return { kind: 'vehicle', id: String(v.id), x: v.x, y: v.y, z: v.z, ref: v };
  }
  function structureTarget(s) {
    return { kind: 'structure', id: String(s.id), x: s.x + 0.5, y: s.y, z: s.z + 0.5, ref: s };
  }

  function* hostiles() {
    for (const p of engine.entities.values()) {
      if (p.state !== 'alive' || occupantShielded(p) || policy.teamFor(p) !== 'alpha') continue;
      if (p.spawnProtectedUntil > engine.now || policy.roles?.isDown?.(p) === true) continue;
      yield soldierTarget(p);
    }
    for (const v of engine.vehicles?.vehicles?.values?.() ?? []) {
      if (!(v.hp > 0) || v.team !== 'alpha') continue;
      if (!v.occupantId && !Object.values(v.seatOccupants ?? {}).some(id => id != null)) continue;
      yield vehicleTarget(v);
    }
  }

  const aimHeight = target => (target.kind === 'vehicle' ? 1.4 : target.kind === 'structure' ? 1.5 : 1.1);
  const alive = target => (target.kind === 'soldier' ? target.ref.state === 'alive'
    : target.kind === 'vehicle' ? target.ref.hp > 0 : target.ref.stage < 3 && structures().get(target.id) === target.ref);

  /** A hit on a soldier body: damage, hit event with its direction, and the kill. */
  function hurtSoldier(u, p, damage, key, point) {
    const amount = combatDamage(damage);
    const lethal = p.takeDamage(amount, false, u.body, key);
    const event = evHit(u.id, p.id, amount, false, point, p.lastDamage);
    event.from = hitFrom(u.x, u.z);
    engine.tickEvents.push(event);
    if (lethal) engine.killPlayer(p, u.body, key, false);
    return lethal;
  }

  function speedFactor(u) {
    const mods = u.data._speed;
    if (!mods) return 1;
    let k = 1;
    for (const key in mods) {
      if (mods[key].until && mods[key].until <= engine.now) delete mods[key];
      else k *= mods[key].factor;
    }
    return k;
  }

  function blastUnits(x, y, z, radius, amount, owner, credit, key) {
    const source = owner?.unit ?? owner;
    for (const o of system.grid.query(x, z, radius)) {
      if (!o.alive || o === source) continue;
      const contact = nearestCombatPoint([x, y, z], o.body);
      const at = contact?.point ?? [o.x, o.y + o.def.height / 2, o.z];
      const d = Math.hypot(at[0] - x, at[1] - y, at[2] - z);
      if (d >= radius) continue;
      o.body.markHit(contact?.zone ?? null, [x, y, z], 'explosive');
      if (o.body.takeDamage(amount * (1 - 0.6 * d / radius), false, credit, key)) engine.killPlayer(o.body, credit, key, false);
    }
  }

  function throwSoldier(p, dx, dz, speed, up) {
    if (p.vehicleId || p.state !== 'alive') return;
    markLaunched(p);
    const d = Math.hypot(dx, dz) || 1;
    p.vx += dx / d * speed; p.vz += dz / d * speed; p.vy += up;
  }

  /** Highest standing surface of column (x, z), looking down from `from`. */
  function topAt(x, z, from) {
    const top = (engine.world.dimensions?.sy ?? 96) - 1;
    const start = Math.min(top, Math.floor(from));
    return groundBelow(x, start, z, start) ?? 0;
  }

  /** A standable spot at or near (x, z), closest to height y, free of blocking structures; [x, y, z] or null. */
  function landingNear(u, x, y, z) {
    const clear = clearanceOf(u);
    for (let ring = 0; ring <= 3; ring++) {
      for (let k = 0, n = ring ? ring * 6 : 1; k < n; k++) {
        const px = x + Math.cos(k / n * Math.PI * 2) * ring, pz = z + Math.sin(k / n * Math.PI * 2) * ring;
        if (structures().blockingAt(px, pz)) continue;
        const floor = findFloor(solidAt, Math.floor(px), Math.floor(pz), Math.floor(y + 0.01), 4, 12, clear);
        if (floor >= 0) return [px, floor, pz];
      }
    }
    return null;
  }

  const smooth = t => t * t * (3 - 2 * t);
  const scanHeadroom = 2.5;

  /** Arc motion from the unit's feet to `to`, high enough to clear what lies between; false when it is too high. */
  function arcMotion(u, to, { kind, maxHeight, durationMs, speed, shape, clearance, onLand }) {
    if (u.motion || !u.alive) return false;
    const land = landingNear(u, to[0], to[1], to[2]);
    if (!land) return false;
    const x0 = u.x, y0 = u.y, z0 = u.z, [x1, y1, z1] = land;
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const curve = t => Math.pow(Math.sin(Math.PI * t), shape);
    let h = clearance, peak = Math.max(y0, y1);
    const samples = Math.max(2, Math.ceil(dist / 0.5));
    for (let i = 1; i < samples; i++) {
      const t = i / samples, base = y0 + (y1 - y0) * t;
      const top = topAt(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, Math.max(y0, y1) + maxHeight + scanHeadroom);
      peak = Math.max(peak, top);
      if (top > base) h = Math.max(h, (top + 0.3 - base) / Math.max(0.25, curve(smooth(t))));
    }
    if (peak - y0 > maxHeight + 0.05) return false;
    const dur = durationMs ? durationMs / 1000 : Math.min(2.6, Math.max(0.7, dist / speed + 0.35));
    api.setState(u, UNIT_STATE.JUMP, dur * 1000);
    const turn = headingFor(u, dist > 0.1 ? yawToward(x1 - x0, z1 - z0) : u.yaw);
    u.motion = { kind, t: 0, onLand, step(unit, dt) {
      this.t = Math.min(1, this.t + dt / dur);
      turn(unit, dt);
      const k = smooth(this.t);
      const nx = x0 + (x1 - x0) * k, nz = z0 + (z1 - z0) * k, ny = y0 + (y1 - y0) * k + h * curve(k);
      unit.vx = (nx - unit.x) / dt; unit.vy = (ny - unit.y) / dt; unit.vz = (nz - unit.z) / dt;
      unit.x = nx; unit.y = ny; unit.z = nz;
      return this.t >= 1;
    } };
    return true;
  }

  /** The first standable point beyond the blocking structure in front of the unit, or null. */
  function beyondObstacle(u, range) {
    const goal = api.objective();
    const fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw);
    const gd = Math.hypot(goal.x - u.x, goal.z - u.z) || 1;
    for (const [dx, dz] of [[fx, fz], [(goal.x - u.x) / gd, (goal.z - u.z) / gd]]) {
      let seen = false;
      for (let k = 0.3; k <= range; k += 0.4) {
        if (structures().blockingAt(u.x + dx * k, u.z + dz * k)) { seen = true; continue; }
        if (!seen) { if (k > u.def.radius + 3.5) break; continue; }
        const x = u.x + dx * (k + u.def.radius + 0.6), z = u.z + dz * (k + u.def.radius + 0.6);
        if (structures().blockingAt(x, z)) continue;
        return [x, u.y, z];
      }
    }
    return null;
  }

  const pushedAt = new WeakMap();

  /** Does structure `s`, met in the column at (x, z), bar `u`? Also one left hanging over a crater; not one on a deck above. */
  function bars(s, u, x, z) {
    if (!(s.y + 4 > u.y)) return false;
    // cells[0] is the deepest foundation cell: a wall anchored up on its foundation still blocks.
    const bottom = Math.min(s.y, s.cells[0][1]), head = u.y + u.def.height;
    if (bottom < head) return true;
    if (bottom - head > 6) return false;
    const cx = Math.floor(x), cz = Math.floor(z);
    for (let y = Math.floor(head); y < bottom; y++) if (engine.solidAt(cx, y, cz)) return false;
    return true;
  }

  const api = {
    get now() { return engine.now; },
    rand: () => system.rand(),

    objective() { return policy.lines.objective(); },

    findEnemy(u, { range = 40, los = true, prefer = null } = {}) {
      const cache = u.data._enemy, now = engine.now;
      if (cache && now < cache.until && cache.range === range && cache.prefer === prefer) {
        const t = cache.target;
        if (!t) return null;
        if (alive(t)) {
          t.x = t.kind === 'structure' ? t.x : t.ref.x; t.y = t.ref.y; t.z = t.kind === 'structure' ? t.z : t.ref.z;
          return t;
        }
      }
      const found = [];
      for (const t of hostiles()) {
        const d = Math.hypot(t.x - u.x, t.y - u.y, t.z - u.z);
        if (d <= range) found.push({ t, score: d * (prefer && t.kind !== prefer ? 2.5 : 1) });
      }
      if (prefer === 'structure') for (const s of structures().near(u.x, u.z, range)) {
        if (s.stage < 3) found.push({ t: structureTarget(s), score: Math.hypot(s.x - u.x, s.z - u.z) });
      }
      found.sort((a, b) => a.score - b.score);
      let target = null;
      for (let i = 0; i < found.length && i < LOS_CANDIDATES; i++) {
        const t = found[i].t;
        if (!los || t.kind === 'structure' || api.canSee(u, t.x, t.y + aimHeight(t), t.z)) { target = t; break; }
      }
      // Staggered by unit number, so a wave does not rescan on the same tick.
      u.data._enemy = { until: now + TARGET_CACHE_MS + (u.n % 8) * 30, range, prefer, target };
      return target;
    },

    enemiesNear(x, y, z, r) {
      const out = [];
      for (const t of hostiles()) if (Math.hypot(t.x - x, t.y - y, t.z - z) <= r) out.push(t);
      return out;
    },

    canSee(u, x, y, z) {
      const ex = u.x, ey = u.y + u.def.height * 0.8, ez = u.z;
      const dx = x - ex, dy = y - ey, dz = z - ez, d = Math.hypot(dx, dy, dz);
      if (d < 0.5) return true;
      if (engine.projectiles?.smoke?.blocksSight?.([ex, ey, ez], [x, y, z], engine.now)) return false;
      return !raycastVoxels(engine.solidAt, ex, ey, ez, dx / d, dy / d, dz / d, d - 0.3);
    },

    advance(u, dt, { speed = u.def.speed, stopRange = null } = {}) {
      if (u.motion) return { status: 'moving', structure: null };
      speed *= speedFactor(u);
      const goal = api.objective();
      const stop = stopRange ?? goal.radius * 0.5;
      if (Math.hypot(u.x - goal.x, u.z - goal.z) <= stop && Math.abs(u.y - goal.y) < 8) {
        const x0 = u.x, z0 = u.z;
        step(u, dt, 0, 0, speed);
        u.vx = (u.x - x0) / dt; u.vz = (u.z - z0) / dt;
        return { status: 'arrived', structure: null };
      }
      let tx = goal.x, tz = goal.z;
      const next = system.nav.field(u.def.nav)?.next(u.x, u.y, u.z);
      if (next && !next.arrived) { tx = next.x; tz = next.z; }
      const dx = tx - u.x, dz = tz - u.z, d = Math.hypot(dx, dz) || 1;
      // A blocking structure between here and the waypoint stops the unit: it has to break it.
      const r = Math.min(u.def.radius, 2);
      for (let k = 0.4; k <= r + 1.1; k += 0.35) {
        const wx = u.x + dx / d * k, wz = u.z + dz / d * k, s = structures().blockingAt(wx, wz);
        if (s && bars(s, u, wx, wz)) {
          api.face(u, s.x + 0.5, s.z + 0.5, 8, dt);
          settle(u, dt);
          u.vx = u.vz = 0;
          return { status: 'blocked', structure: s };
        }
      }
      if (u.def.nav !== 'giant' && speed > 1 && scramble(u, dt)) return { status: 'moving', structure: null };
      if (u.def.turnRate) speed *= steer(u, dt, tx, tz);
      else api.face(u, tx, tz, 8, dt);
      const x0 = u.x, z0 = u.z;
      let moved = step(u, dt, dx, dz, speed);
      // A few centimetres of slide along a ledge is not headway.
      if (!moved || (u.x - x0) * dx + (u.z - z0) * dz < 0.2 * Math.min(speed * dt, d) * d) {
        // Wedged: sidestep for a moment, giants break what is in the way.
        u.data._stuck = (u.data._stuck ?? 0) + dt;
        if (u.def.nav === 'giant' && u.data._stuck > 0.5) {
          u.data._stuck = 0;
          api.breakTerrain(u.x + dx / d * (r + 1), u.y + 1.5, u.z + dz / d * (r + 1), 2.5);
        } else if (u.data._stuck > 0.6) {
          const side = (u.n + Math.floor(engine.now / 2500)) & 1 ? 1 : -1;
          moved = step(u, dt, -dz * side, dx * side, speed);
        }
      } else u.data._stuck = 0;
      return { status: moved ? 'moving' : 'blocked', structure: null };
    },

    /**
     * m/s for a body that marches at `speed` while no soldier or crewed hull is within `far` metres and is down
     * to its own def.speed by the time one is `near`. Feed it to advance; it changes by at most `rate` per second.
     */
    pace(u, dt, { speed, near = 140, far = 185, rate = 0.5 }) {
      const d = u.data, now = engine.now;
      if (now >= (d._paceAt ?? 0)) {
        d._paceAt = now + 400;
        let sq = far * far;
        for (const t of hostiles()) sq = Math.min(sq, (t.x - u.x) ** 2 + (t.z - u.z) ** 2);
        const k = clamp((Math.sqrt(sq) - near) / (far - near), 0, 1);
        d._paceWant = u.def.speed + (speed - u.def.speed) * k * k * (3 - 2 * k);
      }
      d._pace ??= d._paceWant;
      d._pace += clamp(d._paceWant - d._pace, -rate * dt, rate * dt);
      return d._pace;
    },

    moveToward(u, dt, x, z, { speed = u.def.speed } = {}) {
      if (u.motion) return false;
      const dx = x - u.x, dz = z - u.z;
      if (dx * dx + dz * dz > 0.01) api.face(u, x, z, 10, dt);
      // Standing walls stop a unit by their voxels; one left hanging over a crater has none at body height.
      const d = Math.hypot(dx, dz) || 1, wx = u.x + dx / d * (u.def.radius + 0.5), wz = u.z + dz / d * (u.def.radius + 0.5);
      const s = structures().blockingAt(wx, wz);
      if (s && Math.min(s.y, s.cells[0][1]) >= u.y + u.def.height && bars(s, u, wx, wz)) return false;
      return step(u, dt, dx, dz, speed * speedFactor(u));
    },

    fly(u, dt, { x = u.x, y = u.y, z = u.z, speed = u.def.speed } = {}) {
      if (u.motion) return 'moving';
      speed *= speedFactor(u);
      const dx = x - u.x, dy = y - u.y, dz = z - u.z, d = Math.hypot(dx, dy, dz);
      if (d < 0.05) { u.vx = u.vy = u.vz = 0; return 'arrived'; }
      const k = Math.min(1, speed * dt / d);
      let nx = u.x + dx * k, ny = u.y + dy * k, nz = u.z + dz * k;
      if (solidAt(Math.floor(nx), Math.floor(ny), Math.floor(nz))) { nx = u.x; nz = u.z; ny = u.y + speed * dt; }
      const floor = groundBelow(nx, ny + 2, nz, 80);
      if (floor !== null && ny < floor + 1) ny = floor + 1;
      u.vx = (nx - u.x) / dt; u.vy = (ny - u.y) / dt; u.vz = (nz - u.z) / dt;
      u.x = nx; u.y = ny; u.z = nz;
      if (dx * dx + dz * dz > 0.25) api.face(u, x, z, 6, dt);
      return 'moving';
    },

    face(u, x, z, turnRate = 8, dt = 1 / 60) {
      const want = yawToward(x - u.x, z - u.z);
      const delta = wrap(want - u.yaw), max = Math.min(turnRate, u.def.turnRate ?? Infinity) * dt;
      u.yaw = wrap(u.yaw + Math.max(-max, Math.min(max, delta)));
      return Math.abs(delta) <= max + 1e-6;
    },

    /** Damage into the health of part `id`, breaking it like a hit on its zone does. Returns what the part took. */
    hurtPart(u, id, amount) {
      const i = u.hpZones.findIndex(zone => zone.id === id);
      if (i < 0 || (u.parts >> i) & 1 || !(amount > 0)) return 0;
      const zone = u.hpZones[i], dealt = Math.min(amount, u.partHp[id]);
      u.partHp[id] -= dealt;
      if (u.partHp[id] <= 1e-6) {
        u.partHp[id] = 0;
        u.parts |= 1 << i;
        u.behavior?.onPartDestroyed?.(u, id, u.api ?? api);
        if (zone.stagger > 0) api.stagger(u, zone.stagger);
        if (zone.slow > 0) api.speedMul(u, `part:${id}`, zone.slow);
      }
      return dealt;
    },

    aim(u, x, y, z) {
      const dx = x - u.x, dy = y - (u.y + u.def.height * 0.75), dz = z - u.z;
      u.aimYaw = yawToward(dx, dz);
      u.aimPitch = Math.atan2(dy, Math.hypot(dx, dz));
    },

    localToWorld(u, [lx, ly, lz]) {
      const c = Math.cos(u.yaw), s = Math.sin(u.yaw);
      return [u.x + lx * c + lz * s, u.y + ly, u.z - lx * s + lz * c];
    },

    /** One bullet or bolt from the unit: soldiers, then hulls, then walls. Returns { end, victim }. */
    hitscan(u, { from = null, to, damage = 10, spread = 0, style = 'bolt', range = 120, suppress = false }) {
      const o = from ?? [u.x, u.y + u.def.height * 0.75, u.z];
      let dx = to[0] - o[0], dy = to[1] - o[1], dz = to[2] - o[2];
      let d = Math.hypot(dx, dy, dz) || 1;
      dx /= d; dy /= d; dz /= d;
      if (spread > 0) {
        dx += (system.rand() * 2 - 1) * spread; dy += (system.rand() * 2 - 1) * spread; dz += (system.rand() * 2 - 1) * spread;
        const n = Math.hypot(dx, dy, dz); dx /= n; dy /= n; dz /= n;
      }
      const reach = Math.min(range, d + 40);
      const wall = raycastVoxels(engine.solidAt, o[0], o[1], o[2], dx, dy, dz, reach);
      const wallT = wall ? wall.t : reach;
      const hull = engine.vehicles?.rayHit?.(o, [dx, dy, dz], wallT, null) ?? null;
      const limit = hull ? Math.max(hull.distance, Math.min(hull.exit ?? hull.distance, wallT)) : wallT;
      let victim = null, t = limit;
      for (const p of engine.entities.values()) {
        if (p.state !== 'alive' || occupantShielded(p) || !policy.canDamage(u.body, p)) continue;
        const cx = p.x - o[0], cy = p.y + 1 - o[1], cz = p.z - o[2], along = cx * dx + cy * dy + cz * dz;
        if (along < -2.5 || along > t + 2.5 || cx * cx + cy * cy + cz * cz - along * along > 6.25) continue;
        const hit = rayPlayerHitboxes(o, { x: dx, y: dy, z: dz }, occupantHitPose(p), t, { preferCore: true });
        if (hit && hit.t < t && (!hull || hit.t <= hull.distance || p.vehicleId === hull.id)) { t = hit.t; victim = p; }
      }
      const at = k => [o[0] + dx * k, o[1] + dy * k, o[2] + dz * k];
      let end;
      if (victim) {
        end = at(t);
        hurtSoldier(u, victim, damage, weaponKey(style), end);
      } else if (hull && hull.vehicle.team === 'alpha') {
        end = at(hull.distance);
        engine.vehicles.damage(hull.id, damage, u.body, { cls: boltClass(hull.vehicle, 'mg'), point: end });
      } else {
        end = at(wallT);
        const s = wall ? structures().atCell(wall.x, wall.y, wall.z) : null;
        if (s) structures().damage(s.id, damage, u);
      }
      // Opt in: a spray that misses still rattles the soldiers it passes (shared with player fire).
      if (suppress) {
        const ctx = engine.contexts.combat;
        applyNearMisses(collectNearMisses(u.body, o, end, ctx), victim ? new Set([victim]) : null, ctx);
      }
      u.body.shotSeq++;
      api.fx('shot', u.n, round2(o[0]), round2(o[1]), round2(o[2]), round2(end[0]), round2(end[1]), round2(end[2]), style);
      return { end, victim: victim ? String(victim.id) : null };
    },

    /** Indirect fire that lands on `to` after `flightMs` and explodes there. */
    lob(u, { from = null, to, flightMs = 1500, damage = 60, radius = 4, structureDamage = damage * 4, style = 'mortar', telegraph = true }) {
      const o = from ?? [u.x, u.y + u.def.height, u.z];
      system.ordnance.push({ kind: 'lob', owner: u, at: engine.now + flightMs, x: to[0], y: to[1], z: to[2],
        damage, radius, structureDamage, style });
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

    /** A flying charge. `target` is [x,y,z] or a findEnemy result; `homing` is its turn rate in rad/s. */
    missile(u, { from = null, target, speed = 30, damage = 70, radius = 3.5, structureDamage = damage * 3, homing = 0, style = 'rocket' }) {
      const o = from ?? [u.x, u.y + u.def.height * 0.8, u.z];
      const tracked = !Array.isArray(target) && target?.ref ? target : null;
      const to = Array.isArray(target) ? target : [target.x, target.y + aimHeight(target), target.z];
      const d = Math.hypot(to[0] - o[0], to[1] - o[1], to[2] - o[2]) || 1;
      const mid = ++system.blastSerial;
      system.ordnance.push({ kind: 'missile', id: mid, sent: engine.now, owner: u, x: o[0], y: o[1], z: o[2], speed, homing, tracked,
        dx: (to[0] - o[0]) / d, dy: (to[1] - o[1]) / d, dz: (to[2] - o[2]) / d, to,
        expires: engine.now + 8000, damage, radius, structureDamage, style });
      u.body.shotSeq++;
      api.fx('missile', u.n, mid, round2(o[0]), round2(o[1]), round2(o[2]), round2(to[0]), round2(to[1]), round2(to[2]), speed, style);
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

    /** One melee blow at a findEnemy result. Returns false when it is out of reach. */
    melee(u, target, { damage = 30, range = 2, knockback = 6 } = {}) {
      if (!target || !alive(target)) return false;
      const reach = u.def.radius + range;
      if (target.kind === 'structure') {
        const s = target.ref;
        if (!s.cells.some(([x, , z]) => Math.hypot(x + 0.5 - u.x, z + 0.5 - u.z) <= reach + 0.9)) return false;
        structures().damage(s.id, damage, u);
        return true;
      }
      const t = target.ref, dx = t.x - u.x, dz = t.z - u.z, d = Math.hypot(dx, dz);
      if (target.kind === 'vehicle') {
        if (d > reach + 2.5) return false;
        const heavy = vehicleDef(t)?.armor === 'heavy';
        engine.vehicles.damage(t.id, heavy ? damage * HEAVY_MELEE : damage, u.body,
          { cls: 'he', ...(heavy && { origin: [u.x, u.y + Math.min(0.7, u.def.height * 0.4), u.z] }) });
        return true;
      }
      if (d > reach + 0.5 || Math.abs(t.y - u.y) > u.def.height + 1 || !policy.canDamage(u.body, t)) return false;
      const lethal = hurtSoldier(u, t, damage, weaponKey('melee'), [t.x, t.y + 1, t.z]);
      if (!lethal && knockback > 0 && !t.vehicleId) {
        markLaunched(t);
        const k = knockback / (d || 1);
        t.vx += dx * k; t.vz += dz * k; t.vy += knockback * 0.3;
      }
      return true;
    },

    structureAhead(u, range = 2.5) {
      const fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw);
      for (let k = 0.2; k <= u.def.radius + range; k += 0.4) {
        const s = structures().blockingAt(u.x + fx * k, u.z + fz * k);
        if (s) return s;
      }
      return null;
    },
    structuresNear: (x, z, r) => structures().near(x, z, r),
    damageStructure: (structure, amount, u) => structures().damage(structure.id, amount, u),

    spawn: (type, x, y, z, opts) => system.spawn(type, x, y, z, opts),
    kill: (u, opts = {}) => system.kill(u, opts),

    setState(u, state, ms = 0) {
      u.state = state;
      u.stateSince = engine.now;
      u.stateUntil = ms > 0 ? engine.now + ms : 0;
    },

    policy,
    fx(kind, ...args) { policy.fx.push([kind, ...args]); },
    custom(u, name, ...args) { policy.fx.push(['custom', u.n, u.code, name, ...args]); },

    // --- parts, stagger, speed ---------------------------------------------------

    partLost(u, zoneId) {
      const bit = u.hpZones.findIndex(zone => zone.id === zoneId);
      return bit >= 0 && ((u.parts >> bit) & 1) === 1;
    },
    partsLost(u, ids = null) {
      let n = 0;
      u.hpZones.forEach((zone, bit) => { if ((u.parts >> bit) & 1 && (!ids || ids.includes(zone.id))) n++; });
      return n;
    },
    partHealth(u, zoneId) {
      const zone = u.hpZones.find(z => z.id === zoneId);
      return zone ? u.partHp[zoneId] / (zone.hp * (u.hpScale ?? 1)) : 0;
    },

    /** STAGGER for `ms` (a longer running stagger is kept). Cancels a charge or climb. */
    stagger(u, ms) {
      if (!u.alive || u.motion?.kind === 'crash' || u.motion?.kind === 'leap' || u.motion?.kind === 'hop') return;
      u.motion = null;
      const until = u.state === UNIT_STATE.STAGGER ? Math.max(u.stateUntil, engine.now + ms) : engine.now + ms;
      api.setState(u, UNIT_STATE.STAGGER, until - engine.now);
    },
    /** True while the unit is staggered (it then only falls); returns it to IDLE afterwards. */
    staggered(u, dt) {
      if (u.state !== UNIT_STATE.STAGGER) return false;
      if (engine.now >= u.stateUntil) { api.setState(u, UNIT_STATE.IDLE); return false; }
      if (u.def.nav !== 'air') { settle(u, dt); u.vx = u.vz = 0; }
      return true;
    },

    /** Named speed multiplier for advance / moveToward / fly / hover. factor 1 removes it; ms > 0 expires it. */
    speedMul(u, key, factor, ms = 0) {
      const mods = u.data._speed ??= {};
      if (factor === 1) delete mods[key];
      else mods[key] = { factor, until: ms > 0 ? engine.now + ms : 0 };
    },
    speedOf: u => u.def.speed * speedFactor(u),

    // --- scripted motion: climb, leap, hop, charge, crash --------------------------

    stopMotion(u) { u.motion = null; },

    /** Climb over the obstacle in front (or toward {x, z}) if it is at most maxHeight tall and maxDepth deep. */
    tryClimb(u, { maxHeight = 2.2, maxDepth = 6, speed = 2.2, toward = null } = {}) {
      if (u.motion || !u.alive) return false;
      let dx = -Math.sin(u.yaw), dz = -Math.cos(u.yaw);
      if (toward) { const d = Math.hypot(toward.x - u.x, toward.z - u.z) || 1; dx = (toward.x - u.x) / d; dz = (toward.z - u.z) / d; }
      const clear = clearanceOf(u), base = Math.floor(u.y + 0.01);
      let first = -1, top = u.y, land = null;
      for (let k = 0.2; k <= u.def.radius + maxDepth + 2.5; k += 0.3) {
        const x = u.x + dx * k, z = u.z + dz * k;
        const surface = topAt(x, z, u.y + maxHeight + scanHeadroom);
        if (surface > u.y + 1.05 || structures().blockingAt(x, z)) {
          if (first < 0) { if (k > u.def.radius + 2.4) return false; first = k; }
          top = Math.max(top, surface);
          if (top - u.y > maxHeight + 0.05) return false;
          continue;
        }
        if (first < 0) { if (k > u.def.radius + 2.4) return false; continue; }
        const px = u.x + dx * (k + 0.5), pz = u.z + dz * (k + 0.5);
        const floor = findFloor(solidAt, Math.floor(px), Math.floor(pz), base, 1, 8, clear);
        if (floor >= 0 && !structures().blockingAt(px, pz)) { land = [px, floor, pz]; break; }
      }
      if (!land || first < 0) return false;
      const x0 = u.x, y0 = u.y, z0 = u.z, [x1, y1, z1] = land, high = top + 0.05;
      const pace = speed * speedFactor(u);
      const up = (high - y0) / pace, over = Math.hypot(x1 - x0, z1 - z0) / (pace * 1.3), down = (high - y1) / (pace * 1.8);
      const dur = up + over + down;
      api.setState(u, UNIT_STATE.CLIMB, dur * 1000);
      const turn = headingFor(u, yawToward(dx, dz));
      u.motion = { kind: 'climb', t: 0, step(unit, step) {
        this.t = Math.min(dur, this.t + step);
        turn(unit, step);
        let nx, ny, nz;
        if (this.t < up) { nx = x0; nz = z0; ny = y0 + (high - y0) * (this.t / up); }
        else if (this.t < up + over) { const k = (this.t - up) / over; nx = x0 + (x1 - x0) * k; nz = z0 + (z1 - z0) * k; ny = high; }
        else { const k = down > 0 ? (this.t - up - over) / down : 1; nx = x1; nz = z1; ny = high + (y1 - high) * k; }
        unit.vx = (nx - unit.x) / step; unit.vy = (ny - unit.y) / step; unit.vz = (nz - unit.z) / step;
        unit.x = nx; unit.y = ny; unit.z = nz;
        return this.t >= dur;
      } };
      return true;
    },

    /** Ballistic jump onto (or next to) `to`. False when no landing spot exists or the way is higher than maxHeight. */
    leap(u, to, { maxHeight = 5, durationMs = 0, speed = 11, onLand = null } = {}) {
      return arcMotion(u, to, { kind: 'leap', maxHeight, durationMs, speed, shape: 0.75, clearance: 1.2, onLand });
    },
    /** Jetpack hop: rises fast, crosses flat, drops. */
    hop(u, to, { maxHeight = 9, durationMs = 0, speed = 7, onLand = null } = {}) {
      return arcMotion(u, to, { kind: 'hop', maxHeight, durationMs, speed, shape: 0.4, clearance: 2.5, onLand });
    },
    leapOver(u, { range = 12, ...opts } = {}) {
      const to = beyondObstacle(u, range);
      return to ? api.leap(u, to, opts) : false;
    },
    hopOver(u, { range = 16, ...opts } = {}) {
      const to = beyondObstacle(u, range);
      return to ? api.hop(u, to, opts) : false;
    },

    /**
     * Charge toward (x, z): windupMs of WINDUP, then SPECIAL at `speed`. The first wall contact hits every
     * structure within `width` at once; soldiers and hulls in the way are hit once. Ends in STAGGER.
     */
    charge(u, { x, z, windupMs = 900, speed = 14, maxDist = 40, width = u.def.radius * 2 + 3, structureDamage = 2000,
      damage = 90, vehicleDamage = damage * 3, knockback = 16, stunMs = 3000, through = false, style = 'stomp', onEnd = null }) {
      if (u.motion || !u.alive || u.state === UNIT_STATE.STAGGER) return false;
      const len = Math.hypot(x - u.x, z - u.z);
      if (!(len > 0.5)) return false;
      const dx = (x - u.x) / len, dz = (z - u.z) / len;
      const turn = headingFor(u, yawToward(dx, dz));
      api.setState(u, UNIT_STATE.WINDUP, windupMs);
      const reach = Math.min(len, maxDist);
      api.telegraph(u.x + dx * reach, api.groundY(u.x + dx * reach, u.z + dz * reach), u.z + dz * reach, width / 2, windupMs, style);
      const hitSet = new Set();
      u.motion = { kind: 'charge', wait: windupMs / 1000, run: 0, step(unit, step) {
        turn(unit, step);
        if (this.wait > 0) {
          this.wait -= step;
          settle(unit, step);
          unit.vx = unit.vz = 0;
          if (this.wait <= 0) api.setState(unit, UNIT_STATE.SPECIAL);
          return false;
        }
        const nose = unit.def.radius + 0.8;
        let walls = 0, stood = 0;
        for (const s of structures().near(unit.x + dx * nose, unit.z + dz * nose, width / 2 + 2)) {
          if (hitSet.has(s.id) || s.stage >= 3) continue;
          const inside = s.cells.some(([cx, cy, cz]) => {
            const rx = cx + 0.5 - unit.x, rz = cz + 0.5 - unit.z, along = rx * dx + rz * dz, side = Math.abs(rx * dz - rz * dx);
            return along > -0.5 && along < nose + 2 && side <= width / 2 && cy < unit.y + unit.def.height;
          });
          if (!inside) continue;
          hitSet.add(s.id);
          walls++;
          structures().damage(s.id, structureDamage, unit);
          if (structures().get(s.id) === s) stood++;
        }
        if (walls) api.fx('boom', round2(unit.x + dx * nose), round2(unit.y + 1.2), round2(unit.z + dz * nose), round2(width / 2), style);
        for (const t of api.enemiesNear(unit.x + dx * nose * 0.6, unit.y, unit.z + dz * nose * 0.6, unit.def.radius + 1.8)) {
          if (hitSet.has(t.id)) continue;
          hitSet.add(t.id);
          if (t.kind === 'vehicle') { api.damageVehicle(unit, t, vehicleDamage, { cls: 'he' }); continue; }
          if (!policy.canDamage(unit.body, t.ref)) continue;
          if (!hurtSoldier(unit, t.ref, damage, weaponKey('melee'), [t.x, t.y + 1, t.z])) throwSoldier(t.ref, dx, dz, knockback, knockback * 0.35);
        }
        let done = stood > 0 || (walls > 0 && !through);
        if (!done) {
          const x0 = unit.x, z0 = unit.z;
          const moved = step > 0 && this.step_(unit, step);
          this.run += Math.hypot(unit.x - x0, unit.z - z0);
          done = !moved || this.run >= maxDist;
        }
        if (done) {
          unit.motion = null;
          api.stagger(unit, stunMs);
          onEnd?.(unit, api);
        }
        return false;
      }, step_(unit, step) {
        const pace = speed * speedFactor(unit) * step, nx = unit.x + dx * pace, nz = unit.z + dz * pace;
        const ground = footing(unit, nx + dx * 0.6, nz + dz * 0.6);
        if (ground === null) return false;
        unit.x = nx; unit.z = nz;
        if (ground > unit.y) unit.y = Math.min(ground, unit.y + 10 * step);
        settle(unit, step);
        unit.vx = dx * speed; unit.vz = dz * speed;
        return true;
      } };
      return true;
    },

    /** Fall out of the sky: spins, explodes on impact with `opts` (as api.explode), then dies. */
    crash(u, opts = {}) {
      if (!u.alive || u.motion?.kind === 'crash') return false;
      api.setState(u, UNIT_STATE.DYING);
      const spin = opts.spin ?? (u.n & 1 ? 3 : -3);
      let vx = u.vx * 0.7, vz = u.vz * 0.7, vy = Math.min(0, u.vy), age = 0;
      u.motion = { kind: 'crash', invulnerable: true, step(unit, step) {
        age += step;
        vy = Math.max(-38, vy - 16 * step);
        unit.x += vx * step; unit.y += vy * step; unit.z += vz * step;
        unit.vx = vx; unit.vy = vy; unit.vz = vz;
        unit.yaw = wrap(unit.yaw + spin * step);
        if (age < 7 && !solidAt(Math.floor(unit.x), Math.floor(unit.y), Math.floor(unit.z))) return false;
        unit.y = Math.max(unit.y, topAt(unit.x, unit.z, unit.y + 4));
        const credit = unit.data._credit ?? null, key = credit?.weapon ?? weaponKey('crash');
        api.explode(unit.x, unit.y + 1, unit.z, { radius: 6, damage: 100, structureDamage: 600, style: 'shell', owner: unit,
          credit: credit?.attacker ?? null, ...opts });
        unit.motion = null;
        unit.hp = 0;
        if (unit.alive) engine.killPlayer(unit.body, credit?.attacker ?? null, key, false);
        if (unit.alive) system.kill(unit);
        return false;
      } };
      return true;
    },

    // --- flyers ---------------------------------------------------------------------

    /** Highest solid surface of column (x, z), walls and roofs included. */
    topY(x, z) { return topAt(x, z, 4096); },

    /** Move toward (x, z) at `altitude` above the terrain and walls below and just ahead. Returns the horizontal distance left. */
    hover(u, dt, { x = u.x, z = u.z, altitude = u.def.flyHeight || 8, speed = u.def.speed, face = true } = {}) {
      if (u.motion) return Infinity;
      const d = u.data, now = engine.now;
      const dx = x - u.x, dz = z - u.z, dist = Math.hypot(dx, dz);
      if (!(d._hoverAt > now) || d._hoverY === undefined) {
        const ux = dist > 0.1 ? dx / dist : 0, uz = dist > 0.1 ? dz / dist : 0;
        let floor = api.topY(u.x, u.z);
        for (let k = 3; k <= Math.min(12, dist); k += 3) floor = Math.max(floor, api.topY(u.x + ux * k, u.z + uz * k));
        d._hoverY = floor;
        d._hoverAt = now + 200;
      }
      const pace = speed * speedFactor(u);
      const k = dist > 1e-6 ? Math.min(1, pace * dt / dist) : 0;
      const top = (engine.world.dimensions?.sy ?? 96) + 12;
      const want = Math.min(top, d._hoverY + altitude), rate = Math.max(6, pace * 0.8) * dt;
      const ny = u.y + Math.max(-rate, Math.min(rate, want - u.y));
      u.vx = dx * k / dt; u.vz = dz * k / dt; u.vy = (ny - u.y) / dt;
      u.x += dx * k; u.z += dz * k; u.y = ny;
      if (face && dist > 0.5) api.face(u, x, z, 6, dt);
      return dist * (1 - k);
    },

    orbit(u, dt, { x, z, radius = 14, altitude = u.def.flyHeight || 8, speed = u.def.speed, dir = u.n & 1 ? 1 : -1, faceCentre = false }) {
      const angle = Math.atan2(u.z - z, u.x - x) + dir * Math.min(0.6, 3 / radius);
      api.hover(u, dt, { x: x + Math.cos(angle) * radius, z: z + Math.sin(angle) * radius, altitude, speed, face: !faceCentre });
      if (faceCentre) api.face(u, x, z, 6, dt);
    },

    /** One strafing pass over (x, z) per cycle. Returns the phase; 'done' is returned once, then the next call starts over. */
    strafe(u, dt, { x, z, run = 40, altitude = u.def.flyHeight || 10, speed = u.def.speed }) {
      let s = u.data._strafe;
      if (!s) {
        const d = Math.hypot(x - u.x, z - u.z) || 1, dx = (x - u.x) / d, dz = (z - u.z) / d;
        s = u.data._strafe = { phase: 'approach', dx, dz, x, z };
      }
      const k = s.phase === 'approach' ? -0.5 : s.phase === 'run' ? 0.5 : 1.1;
      const left = api.hover(u, dt, { x: s.x + s.dx * run * k, z: s.z + s.dz * run * k, altitude, speed });
      if (left < 2) {
        if (s.phase === 'approach') s.phase = 'run';
        else if (s.phase === 'run') s.phase = 'exit';
        else { u.data._strafe = null; return 'done'; }
      }
      return s.phase;
    },

    /** Straight 3D dive at a point, ignoring the altitude hold. True on arrival or on hitting something solid. */
    dive(u, dt, { x, y, z, speed = u.def.speed * 1.8 }) {
      if (u.motion) return false;
      const dx = x - u.x, dy = y - u.y, dz = z - u.z, d = Math.hypot(dx, dy, dz);
      if (d < Math.max(1.2, u.def.radius)) return true;
      const k = Math.min(1, speed * speedFactor(u) * dt / d);
      const nx = u.x + dx * k, ny = u.y + dy * k, nz = u.z + dz * k;
      if (solidAt(Math.floor(nx), Math.floor(ny), Math.floor(nz))) return true;
      u.vx = dx * k / dt; u.vy = dy * k / dt; u.vz = dz * k / dt;
      u.x = nx; u.y = ny; u.z = nz;
      api.face(u, x, z, 8, dt);
      return false;
    },

    /** Spawn up to `count` units on the ground around (below) `u`. Returns the units that spawned. */
    dropUnits(u, type, count, { spread = 3.5, opts = {} } = {}) {
      const out = [], turn = system.rand() * Math.PI * 2;
      for (let i = 0; i < count; i++) {
        const a = turn + i / count * Math.PI * 2, r = spread * (0.55 + 0.45 * system.rand());
        let x = u.x + Math.cos(a) * r, z = u.z + Math.sin(a) * r;
        let y = topAt(x, z, u.y);
        if (structures().blockingAt(x, z)) {
          const spot = landingNear(u, x, u.def.nav === 'air' ? api.topY(u.x, u.z) : u.y, z);
          if (!spot) continue;
          [x, y, z] = spot;
        }
        const child = api.spawn(type, x, y, z, { yaw: u.yaw, ...opts });
        if (child) out.push(child);
      }
      return out;
    },

    // --- large units ------------------------------------------------------------------

    /** Call every update while walking: blocking walls within reach take `structureDps`, soft blocks in the body break. */
    crush(u, dt, { structureDps = u.def.wallDps, reach = 1.2, blocks = true } = {}) {
      const d = u.data;
      d._crushDt = (d._crushDt ?? 0) + dt;
      if (d._crushDt < 0.25) return 0;
      const span = d._crushDt, r = u.def.radius + reach;
      d._crushDt = 0;
      const fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw);
      let hits = 0;
      for (const s of structures().near(u.x, u.z, r)) {
        if (s.stage >= 3 || Math.min(s.y, s.cells[0][1]) > u.y + u.def.height) continue;
        if (!s.cells.some(([cx, , cz]) => {
          const rx = cx + 0.5 - u.x, rz = cz + 0.5 - u.z;
          return rx * rx + rz * rz <= (r + 0.7) ** 2 && rx * fx + rz * fz > -0.5;
        })) continue;
        structures().damage(s.id, structureDps * span, u);
        hits++;
      }
      if (blocks) {
        let budget = 40;
        const br = u.def.radius + 0.6, ctx = engine.contexts.combat;
        const y1 = Math.floor(u.y + Math.min(u.def.height, 8));
        for (let by = Math.floor(u.y + 0.01); by <= y1 && budget > 0; by++) {
          for (let bz = Math.floor(u.z - br); bz <= Math.floor(u.z + br) && budget > 0; bz++) {
            for (let bx = Math.floor(u.x - br); bx <= Math.floor(u.x + br) && budget > 0; bx++) {
              if (by < 1 || (bx + 0.5 - u.x) ** 2 + (bz + 0.5 - u.z) ** 2 > br * br) continue;
              if (!soft(engine.world.getBlock(bx, by, bz)) || structures().atCell(bx, by, bz)) continue;
              if (destroyBlockDirect(bx, by, bz, null, ctx)) { budget--; hits++; }
            }
          }
        }
      }
      return hits;
    },

    /** Area blow on the ground: soldiers take falloff damage and are thrown, hulls and walls are hit, `units` hurts the Choir. */
    stomp(u, { x = u.x, y = u.y, z = u.z, radius = 6, damage = 60, knockback = 12, structureDamage = 0,
      vehicleDamage = damage * 2, units = 0, style = 'stomp' } = {}) {
      let hits = 0;
      for (const t of api.enemiesNear(x, y, z, radius)) {
        const k = 1 - 0.6 * Math.hypot(t.x - x, t.y - y, t.z - z) / radius;
        if (t.kind === 'vehicle') { api.damageVehicle(u, t, vehicleDamage * k, { cls: 'he' }); hits++; continue; }
        if (!policy.canDamage(u.body, t.ref)) continue;
        hits++;
        if (!hurtSoldier(u, t.ref, damage * k, weaponKey(style), [t.x, t.y + 1, t.z])) throwSoldier(t.ref, t.x - x, t.z - z, knockback * k, knockback * k * 0.45);
      }
      if (structureDamage > 0) structures().blast(x, y + 1, z, radius, structureDamage, u);
      if (units > 0) blastUnits(x, y + 1, z, radius, units, u, null, weaponKey(style));
      api.fx('boom', round2(x), round2(y + 0.3), round2(z), radius, style);
      return hits;
    },

    /** Shove soldiers out of the unit's body. Cheap; safe to call every update. */
    pushOut(u, { radius = u.def.radius, strength = 6 } = {}) {
      const now = engine.now;
      for (const p of engine.entities.values()) {
        if (p.state !== 'alive' || p.vehicleId || policy.teamFor(p) !== 'alpha') continue;
        const dx = p.x - u.x, dz = p.z - u.z, min = radius + 0.35;
        if (dx * dx + dz * dz > min * min || p.y > u.y + u.def.height || p.y + 1.7 < u.y) continue;
        if ((pushedAt.get(p) ?? -Infinity) > now - 250) continue;
        pushedAt.set(p, now);
        const none = dx * dx + dz * dz < 1e-4;
        throwSoldier(p, none ? -Math.sin(u.yaw) : dx, none ? -Math.cos(u.yaw) : dz, strength, 1.5);
      }
    },

    // --- vehicles, telegraphs, unit queries --------------------------------------------

    vehiclesNear(x, z, r) {
      const out = [];
      for (const t of hostiles()) if (t.kind === 'vehicle' && Math.hypot(t.x - x, t.z - z) <= r) out.push(t);
      return out;
    },
    /** The nearest crewed defender hull in range (and in sight unless los is false), or null. */
    findVehicle(u, { range = 60, los = true } = {}) {
      const list = api.vehiclesNear(u.x, u.z, range).sort((a, b) => Math.hypot(a.x - u.x, a.z - u.z) - Math.hypot(b.x - u.x, b.z - u.z));
      for (const t of list.slice(0, LOS_CANDIDATES)) if (!los || api.canSee(u, t.x, t.y + aimHeight(t), t.z)) return t;
      return null;
    },
    /** `target` is a findEnemy result of kind 'vehicle' or the vehicle itself. cls: small | mg | autocannon | he | at */
    damageVehicle(u, target, amount, { cls = 'he', point = null } = {}) {
      const v = target?.ref ?? target;
      if (!v || !(v.hp > 0)) return false;
      return engine.vehicles.damage(v.id, amount, u.body, { cls: boltClass(v, cls), point, origin: [u.x, u.y + 1, u.z] });
    },

    telegraph(x, y, z, radius, ms, style = 'mortar') {
      api.fx('telegraph', round2(x), round2(y), round2(z), round2(radius), Math.round(ms), style);
    },
    /** A ring on the ground that explodes when it has filled up. */
    strike(u, { x, y, z, radius = 5, ms = 2000, damage = 80, structureDamage = damage * 4, terrain = 0, units = 0, style = 'mortar' }) {
      api.telegraph(x, y, z, radius, ms, style);
      system.ordnance.push({ kind: 'lob', owner: u, at: engine.now + ms, x, y, z, damage, radius, structureDamage, terrain, units, style });
    },

    unitsNear(x, z, r) { return system.grid.query(x, z, r, []); },
    countOf: type => system.countOf(type),

    groundY(x, z) {
      const top = (engine.world.dimensions?.sy ?? 96) - 1;
      return groundBelow(x, top, z, top) ?? 0;
    },
    solid: (x, y, z) => solidAt(Math.floor(x), Math.floor(y), Math.floor(z)),

    /** Remove the blocks within `radius` of a point (giants crushing terrain); structures take damage instead. */
    breakTerrain(x, y, z, radius) {
      const ctx = engine.contexts.combat, hit = new Set();
      const r = Math.min(6, radius);
      let budget = 120;
      for (let by = Math.floor(y - r); by <= Math.floor(y + r) && budget > 0; by++) {
        for (let bz = Math.floor(z - r); bz <= Math.floor(z + r) && budget > 0; bz++) {
          for (let bx = Math.floor(x - r); bx <= Math.floor(x + r) && budget > 0; bx++) {
            if (by < 1 || (bx + 0.5 - x) ** 2 + (by + 0.5 - y) ** 2 + (bz + 0.5 - z) ** 2 > r * r) continue;
            const id = engine.world.getBlock(bx, by, bz);
            if (id === AIR || id === BEDROCK) continue;
            const s = structures().atCell(bx, by, bz);
            if (s) { hit.add(s.id); continue; }
            if (destroyBlockDirect(bx, by, bz, null, ctx)) budget--;
          }
        }
      }
      for (const id of hit) structures().damage(id, 900, null);
    },
  };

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
        if (o.homing > 0 && o.tracked && alive(o.tracked)) {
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
        const t = hit ? hit.t : length;
        // Closest approach of this step to the aim point.
        const ax = o.to[0] - o.x, ay = o.to[1] - o.y, az = o.to[2] - o.z;
        const along = Math.max(0, Math.min(t, ax * o.dx + ay * o.dy + az * o.dz));
        const near = Math.hypot(ax - o.dx * along, ay - o.dy * along, az - o.dz * along) < 1.1;
        const k = near ? along : t;
        o.x += o.dx * k; o.y += o.dy * k; o.z += o.dz * k;
        boom = near || !!hit || now >= o.expires;
        if (hit && !near) { o.x -= o.dx * 0.1; o.y -= o.dy * 0.1; o.z -= o.dz * 0.1; }
        if (boom) api.fx('mend', o.id);
        else if (o.homing > 0 && now - o.sent >= 120) {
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

  return api;
}
