// MG TURRET, and the gun logic both turrets share (atturret.js builds on turretKind).
// The voxels are a solid plinth that stays whole until the collapse; the head, gun
// and damage look are meshes of public/js/invasion/fx/defences.js, which follows
// ['turret_aim', id, unitNumber] and ['turret_shot', id, fx, fy, fz, tx, ty, tz, hitUnit, flightMs].
import { nearestCombatPoint, rayPlayerHitboxes } from '../../../../../../shared/player-hitboxes.js';
import { raycastVoxels } from '../../../../../../shared/raycast.js';
import { towerSpecs } from '../../../../../../shared/invasion/tower-mods.js';
import { losCandidates, voxelKind } from './_voxel.js';

const SCAN_MS = 220;
const AIM_RESEND_MS = 1000;
const LOS_CANDIDATES = 6;
/** A ruined turret cycles its gun this much slower. */
const RUINED_SLOWDOWN = 1.35;
/** A unit with nobody else to fight turns on the turret that hits it, for this long. */
const PROVOKE_MS = 1600;

const round2 = n => Math.round(n * 100) / 100;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const yawToward = (dx, dz) => Math.atan2(-dx, -dz);
const FACING_YAW = [-Math.PI / 2, Math.PI, Math.PI / 2, 0];

/** The soldier a structure's kills are credited to, or null once its builder has left. */
export function builderOf(s, ctx) {
  return s.by ? ctx.engine.entities.get(s.by) ?? null : null;
}

/** Owner of a defence's explosions: the builder, else a nameless alpha body (an ownerless blast would hurt soldiers). */
export function blastOwner(s, ctx) {
  return builderOf(s, ctx) ?? { id: '', team: 'alpha' };
}

/** Make `u` fight `s` if it has found nobody else (the unit api's own target cache, structure kind). */
export function provoke(u, s, now) {
  if (u.data) u.data._turret = { s, until: now + PROVOKE_MS * 2 };
  const cache = u.data?._enemy;
  if (!u.alive || !cache || cache.target) return;
  const mx = s.bounds ? (s.bounds.x0 + s.bounds.x1) / 2 : s.x + 0.5;
  const mz = s.bounds ? (s.bounds.z0 + s.bounds.z1) / 2 : s.z + 0.5;
  // Behaviors that aim at a wall read its point from here; without one they threw on every tick.
  u.data.wallPoint = [mx, s.y + 1.2, mz];
  u.data._enemy = { ...cache, until: now + PROVOKE_MS,
    target: { kind: 'structure', id: String(s.id), x: mx, y: s.y, z: mz, ref: s } };
}

/** World points worth aiming at, best first: intact weak points (AT only), the largest plate, the upper body. */
function aimPoints(u, weakFirst) {
  const def = u.def, c = Math.cos(u.yaw), s = Math.sin(u.yaw);
  const world = zone => {
    const x = (zone.min[0] + zone.max[0]) / 2, y = (zone.min[1] + zone.max[1]) / 2, z = (zone.min[2] + zone.max[2]) / 2;
    return [u.x + x * c + z * s, u.y + y, u.z - x * s + z * c];
  };
  const out = [];
  let main = null, volume = -1;
  for (const zone of def.zones) {
    const v = (zone.max[0] - zone.min[0]) * (zone.max[1] - zone.min[1]) * (zone.max[2] - zone.min[2]);
    if (!zone.weak && v > volume) { volume = v; main = zone; }
    if (weakFirst && zone.weak) {
      const part = zone.hp ? u.hpZones.indexOf(zone) : -1;
      if (part < 0 || !((u.parts >> part) & 1)) out.push(world(zone));
    }
  }
  if (main) out.push(world(main));
  out.push([u.x, u.y + def.height * 0.85, u.z]);
  return out;
}

/** `hooks.fire(s, ctx, t, { spec, solid, owner, credit })` replaces the round (the railgun's beam). */
export function turretKind(id, base, hooks = {}) {
  // The numbers of the bare gun and of its two field modules (shared/invasion/tower-mods.js).
  const specs = towerSpecs(id, base), specOf = s => specs[s.data.mod ?? 0];

  const solid = (s, ctx) => {
    const at = ctx.engine.solidAt, own = ctx.system;
    // The gun sits on its own plinth; its cells never block its sight.
    return (x, y, z) => at(x, y, z) && own.atCell(x, y, z) !== s;
  };

  function sees(s, ctx, p) {
    const spec = specOf(s), t = s.data.turret, ox = t.x, oy = t.y, oz = t.z;
    const dx = p[0] - ox, dy = p[1] - oy, dz = p[2] - oz, d = Math.hypot(dx, dy, dz);
    const pitch = Math.atan2(dy, Math.hypot(dx, dz));
    if (d < spec.minRange || pitch < spec.pitch[0] || pitch > spec.pitch[1]) return false;
    if (ctx.engine.projectiles?.smoke?.blocksSight?.([ox, oy, oz], p, ctx.engine.now)) return false;
    return !raycastVoxels(solid(s, ctx), ox, oy, oz, dx / d, dy / d, dz / d, Math.max(0, d - 0.4));
  }

  function acquire(s, ctx) {
    const spec = specOf(s), t = s.data.turret, found = [];
    for (const u of ctx.units.grid.query(t.x, t.z, spec.range * (ctx.sight ?? 1))) {
      if (ctx.system.arriving(u)) continue;
      const d = Math.hypot(u.x - t.x, u.y - t.y, u.z - t.z);
      let score = d * (u.def.boss ? spec.bossWeight : spec.weight[u.def.armor] ?? 1);
      if (spec.airWeight && u.def.nav === 'air') score *= spec.airWeight;
      if (u.id === t.target) score *= 0.8;
      found.push({ u, score });
    }
    found.sort((a, b) => a.score - b.score);
    const los = losCandidates(t, found, ctx.engine.now, LOS_CANDIDATES);
    for (const { u } of los.rows) {
      for (const p of aimPoints(u, spec.weakFirst)) if (sees(s, ctx, p)) return { u, p };
      los.blocked(u);
    }
    return null;
  }

  /** First unit or voxel along the barrel line toward `dir`: { end, unit, zone }. */
  function trace(s, ctx, o, dir) {
    const reach = specOf(s).range + 12;
    const wall = raycastVoxels(solid(s, ctx), o[0], o[1], o[2], dir.x, dir.y, dir.z, reach);
    let t = wall ? wall.t : reach, unit = null, zone = null;
    for (const u of ctx.units.grid.query(o[0], o[2], t)) {
      const h = u.def.height, rx = u.x - o[0], rz = u.z - o[2];
      const flat = Math.hypot(dir.x, dir.z) || 1, side = Math.abs(rx * dir.z - rz * dir.x) / flat;
      if (side > u.def.radius + h * 0.5 + 1 || rx * dir.x + rz * dir.z < -u.def.radius - 1) continue;
      const hit = rayPlayerHitboxes(o, dir, u.body, t);
      if (hit && hit.t < t) { t = hit.t; unit = u; zone = hit.zone; }
    }
    return { end: [o[0] + dir.x * t, o[1] + dir.y * t, o[2] + dir.z * t], unit, zone, wall: !unit && !!wall };
  }

  function hurt(s, ctx, u, zone, point, amount) {
    if (!u.alive) return;
    const spec = specOf(s), killer = builderOf(s, ctx), body = u.body;
    body.markHit(zone, point, spec.cls);
    if (body.takeDamage(amount, false, killer, spec.weapon)) ctx.engine.killPlayer(body, killer, spec.weapon, false);
    else provoke(u, s, ctx.engine.now);
  }

  function land(s, ctx, shot) {
    const spec = specOf(s);
    if (shot.unit?.alive) {
      const contact = nearestCombatPoint(shot.end, shot.unit.body);
      hurt(s, ctx, shot.unit, shot.zone ?? contact?.zone ?? null, shot.end, spec.damage);
    }
    const e = spec.splash;
    if (e) ctx.api.explode(shot.end[0], shot.end[1], shot.end[2], { radius: e.radius, damage: e.damage, style: e.style, owner: blastOwner(s, ctx), weapon: spec.weapon });
  }

  function fire(s, ctx, t) {
    const spec = specOf(s);
    if (hooks.fire) { hooks.fire(s, ctx, t, { spec, solid: solid(s, ctx), owner: blastOwner(s, ctx), credit: builderOf(s, ctx) }); return; }
    const cp = Math.cos(t.pitch), api = ctx.api;
    let dx = -Math.sin(t.yaw) * cp, dy = Math.sin(t.pitch), dz = -Math.cos(t.yaw) * cp;
    if (spec.spread > 0) {
      dx += (api.rand() * 2 - 1) * spec.spread; dy += (api.rand() * 2 - 1) * spec.spread; dz += (api.rand() * 2 - 1) * spec.spread;
    }
    const n = Math.hypot(dx, dy, dz), dir = { x: dx / n, y: dy / n, z: dz / n };
    const hit = trace(s, ctx, [t.x, t.y, t.z], dir);
    const m = spec.muzzle, from = [t.x + dir.x * m, t.y + dir.y * m, t.z + dir.z * m];
    const dist = Math.hypot(hit.end[0] - t.x, hit.end[1] - t.y, hit.end[2] - t.z);
    const flight = spec.speed ? Math.round(dist / spec.speed * 1000) : 0;
    const shot = { ...hit, at: ctx.engine.now + flight };
    ctx.fx('turret_shot', s.id, round2(from[0]), round2(from[1]), round2(from[2]),
      round2(hit.end[0]), round2(hit.end[1]), round2(hit.end[2]), hit.unit ? hit.unit.n : 0, flight);
    if (flight > 0) t.rounds.push(shot); else land(s, ctx, shot);
  }

  function tick(s, dt, ctx) {
    const spec = specOf(s), t = s.data.turret, now = ctx.engine.now;
    if (t.rounds.length) {
      const due = t.rounds.filter(r => r.at <= now);
      if (due.length) {
        t.rounds = t.rounds.filter(r => r.at > now);
        for (const r of due) land(s, ctx, r);
      }
    }
    if (s.building || s.stage >= 3 || s.data.gargoyle) return;
    let u = t.target ? ctx.units.get(t.target) : null;
    if (t.chargeUntil && !u?.alive) { t.chargeUntil = 0; ctx.fx('rail_charge', s.id, 0); }
    // A charging gun holds its target until the shot.
    if ((now >= t.scanAt && !t.chargeUntil) || (t.target && !u)) {
      t.scanAt = now + SCAN_MS;
      const found = acquire(s, ctx);
      u = found?.u ?? null;
      const id = u?.id ?? null;
      if (id !== t.target || (u && now >= t.aimSentAt)) {
        ctx.fx('turret_aim', s.id, u ? u.n : 0);
        t.aimSentAt = now + AIM_RESEND_MS;
      }
      t.target = id;
      if (u) { t.offset[0] = found.p[0] - u.x; t.offset[1] = found.p[1] - u.y; t.offset[2] = found.p[2] - u.z; }
    }
    if (!u) { t.burstLeft = 0; return; }
    // Track the chosen point between scans, leading by the round's flight time.
    let px = u.x + t.offset[0], py = u.y + t.offset[1], pz = u.z + t.offset[2];
    if (spec.speed) {
      const lead = Math.hypot(px - t.x, py - t.y, pz - t.z) / spec.speed;
      px += (u.vx || 0) * lead; pz += (u.vz || 0) * lead;
      if (u.def.nav === 'air') py += (u.vy || 0) * lead;
    }
    const dx = px - t.x, dy = py - t.y, dz = pz - t.z;
    const dyaw = wrap(yawToward(dx, dz) - t.yaw), max = spec.turn * dt;
    t.yaw = wrap(t.yaw + Math.max(-max, Math.min(max, dyaw)));
    const wantPitch = Math.max(spec.pitch[0], Math.min(spec.pitch[1], Math.atan2(dy, Math.hypot(dx, dz))));
    const dpitch = wantPitch - t.pitch;
    t.pitch += Math.max(-max, Math.min(max, dpitch));
    if (Math.abs(dyaw) > spec.aligned || Math.abs(dpitch) > spec.aligned) return;
    if (now < t.fireAt) return;
    if (spec.chargeMs) {
      if (!t.chargeUntil) { t.chargeUntil = now + spec.chargeMs; ctx.fx('rail_charge', s.id, spec.chargeMs); return; }
      if (now < t.chargeUntil) return;
      t.chargeUntil = 0;
      if (!sees(s, ctx, [px, py, pz])) { t.target = null; t.scanAt = now; ctx.fx('rail_charge', s.id, 0); return; }
    }
    const slow = s.stage === 2 ? RUINED_SLOWDOWN : 1;
    if (!(t.burstLeft > 0)) t.burstLeft = spec.burst;
    t.burstLeft--;
    t.fireAt = now + (t.burstLeft > 0 ? spec.burstGapMs : spec.intervalMs) * slow;
    // Aligned: the shot goes exactly at the point, the lag of the servo does not count.
    t.yaw = yawToward(dx, dz);
    t.pitch = wantPitch;
    fire(s, ctx, t);
  }

  return voxelKind(id, {
    look(s, i, stage) {
      const [x, y, z] = s.cells[i];
      // Foundation over a dip survives the collapse, or the rubble would hang in the air.
      return stage < 3 || y < s.y || (y === s.y && ((x * 7 + z * 13) & 3) < 2) ? s.def.block : 0;
    },
    build(s, ctx) {
      for (const [x, y, z] of s.cells) ctx.setBlock(x, y, z, s.def.block);
      const b = s.bounds, yaw = FACING_YAW[s.facing] ?? 0;
      s.data.turret = { x: (b.x0 + b.x1) / 2, y: s.y + base.pivotY, z: (b.z0 + b.z1) / 2, yaw, pitch: 0,
        target: null, offset: [0, 0, 0], scanAt: ctx.engine.now + (Number(String(s.id).replace(/\D/g, "")) * 53) % SCAN_MS, aimSentAt: 0, fireAt: 0, burstLeft: 0, chargeUntil: 0, rounds: [] };
    },
    stage(s, stage, ctx) {
      // Damage shows on the mesh; only the collapse takes the plinth apart. Through sync(): a cell somebody stands in waits.
      if (stage < 3) { ctx.system.sync(s); return; }
      for (let i = 0; i < s.cells.length; i++) {
        const [x, y, z] = s.cells[i], id = this.look(s, i, stage);
        if (id && ctx.engine.world.getBlock(x, y, z) === 0 && ctx.system.bodyIn(x, y, z)) continue;
        ctx.setBlock(x, y, z, id);
      }
    },
    tick,
  });
}

export const MG_SPEC = Object.freeze({
  weapon: 'mgturret', cls: 'small', range: 46, minRange: 0.9, pivotY: 3.55, muzzle: 1.25,
  // Depresses far enough to reach a mite or an acolyte chewing on its own plinth.
  pitch: Object.freeze([-1.4, 0.95]), turn: 4.6, aligned: 0.16,
  damage: 13, spread: 0.018, burst: 6, burstGapMs: 95, intervalMs: 850, speed: 0,
  weakFirst: false, splash: null, bossWeight: 8,
  weight: Object.freeze({ light: 1, medium: 1.6, heavy: 6, siege: 10 }),
});

export default turretKind('mgturret', MG_SPEC);
