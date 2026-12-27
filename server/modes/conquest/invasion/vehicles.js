// The defenders' motor pool: Conquest hulls on pads at every defence line.
// It grows with the waves (jeeps from the start, a tank, a gunship, anti-air
// with the first heavy flyers, a rocket truck late). A pad belongs to its line:
// it goes quiet when the line is lost and serves again once it is reclaimed.
// Light transport jeeps stand at every held line (including the active front),
// while stronger vehicles spawn further back at the rear lines so fetching heavy
// armour or air support requires a real drive/flight forward. Contact between
// hulls and units lives in server/sim/vehicles-invasion.js.
import { FALKE_PADS } from '../../../../shared/invasion/flight.js';
import { SPECIAL_HULLS, SPECIAL_IDS, isHomeMap } from '../../../../shared/invasion/extras/sortie.js';
import { DEFENDER_TEAM } from '../../../../shared/invasion/rules.js';
import { UNIT_DEFS } from '../../../../shared/invasion/units/index.js';
import { isSolidBlock } from '../../../../shared/worlddata.js';
import { hullAtPad, retireHull, setPadServing } from '../../../sim/vehicles-invasion.js';
import { hasInvasionLayout, resolveLayout } from './layout.js';

/** First wave the first armoured or heavy flyer attacks in. */
function heavyFlyerWave() {
  const waves = UNIT_DEFS.filter(def => def.nav === 'air' && def.armor !== 'light' && !def.boss).map(def => def.unlockWave);
  return waves.length ? Math.min(...waves) : 6;
}

/**
 * `wave`: the pad serves from the build phase before this wave.
 * `rear`: how many held defence lines behind the active front the single active pad sits
 * (0 = serves every held line, including the front; > 0 = single pad clamped to the rear-most
 * held line, e.g. on 5-line Longwatch at front Line 1: jeep_at -> Line 2 Kalkbruch,
 * aa -> Line 3 Brückenau, tank -> Line 4 Staustufe, gunship & artillery -> Line 5 Longwatch Keep).
 * `extra`: the map has no authored pad for it, so one is placed on open ground next to the tank pad.
 */
export const MOTOR_POOL = Object.freeze({
  jeep: Object.freeze({ wave: 1, rear: 0 }),
  jeep_at: Object.freeze({ wave: 1, rear: 1 }),
  tank: Object.freeze({ wave: 3, rear: 3 }),
  gunship: Object.freeze({ wave: 5, rear: 4 }),
  aa: Object.freeze({ wave: heavyFlyerWave(), rear: 2, extra: true }),
  artillery: Object.freeze({ wave: 9, rear: 4, extra: true }),
});

const MOTOR_LABELS = Object.freeze({
  jeep: 'JEEP',
  jeep_at: 'AT JEEP',
  tank: 'TANK',
  gunship: 'GUNSHIP',
  aa: 'MOBILE AA',
  artillery: 'ROCKET TRUCK',
});

/** Hulls the pool puts on a map pad instead of the pad's own type: a helipad serves the single-seat gunship. */
const PAD_HULLS = Object.freeze({ helicopter: 'gunship' });

/** A crewless hull whose pad stopped serving leaves after this long at the pad, or out in the field. */
export const RETIRE_SECONDS = Object.freeze({ atPad: 15, stray: 60 });
const POLICY_SECONDS = 0.25;

/** The wave a pad is judged by: the one being fought, or the one the build phase prepares. */
export function poolWave(waves) {
  return waves.phase === 'build' ? waves.wave + 1 : Math.max(1, waves.wave);
}

/**
 * The defence line number a rear-spawning vehicle (`rear > 0`) serves on right now,
 * clamped to the rear-most held line. Returns null for `rear === 0` (serves all held lines).
 * `lines` may be the policy's line list (`[{ n, state }]`), a numeric rear-most line number, or null.
 */
export function motorPoolLine(type, front, lines = null) {
  const rule = MOTOR_POOL[type];
  if (!rule || !rule.rear) return null;
  if (Array.isArray(lines)) {
    const held = lines.filter(l => l && l.state !== 'lost' && l.n >= front).map(l => l.n).sort((a, b) => a - b);
    return held.length ? held[Math.min(held.length - 1, rule.rear)] : null;
  }
  const last = Number.isInteger(lines) ? Math.max(front, lines) : front;
  return Math.min(last, front + rule.rear);
}

/** Whether a pad of `type` on `line` ({ n, state }) serves right now. */
export function padServes(type, line, front, wave, lines = null) {
  const rule = MOTOR_POOL[type];
  if (!line || line.state === 'lost') return false;
  if (!rule) return true;
  if (wave < rule.wave) return false;
  if (!rule.rear) return true;
  const target = motorPoolLine(type, front, lines);
  return target != null && line.n === target;
}

/** Offsets from the tank pad tried for an extra pad (west is behind the line). */
const EXTRA_SPOTS = [[-12, 0], [-12, 10], [-12, -10], [0, 12], [0, -12], [-20, 6], [-20, -6], [-6, 18], [-6, -18],
  [-24, 14], [-24, -14], [8, 16], [8, -16], [-30, 0], [0, 26], [0, -26], [-34, 18], [-34, -18]];

/** Feet height of a flat, open hull footprint at (x, z), or null. */
function openGround(world, x, z, near) {
  const d = world.dimensions, sy = d?.sy ?? 96;
  if (d && (x < 8 || z < 8 || x > d.sx - 8 || z > d.sz - 8)) return null;
  let low = Infinity, high = -Infinity;
  for (let cx = Math.floor(x) - 4; cx <= Math.floor(x) + 4; cx++) {
    for (let cz = Math.floor(z) - 2; cz <= Math.floor(z) + 2; cz++) {
      let top = -1;
      for (let y = Math.min(sy - 1, Math.floor(near) + 12); y >= Math.max(0, Math.floor(near) - 10); y--) {
        if (isSolidBlock(world.getBlock(cx, y, cz))) { top = y; break; }
      }
      if (top < 0) return null;
      low = Math.min(low, top); high = Math.max(high, top);
      if (high - low > 1) return null;
    }
  }
  if (Math.abs(high + 1 - near) > 6) return null;
  return high + 1.02;
}

function extraPads(world, line, pads) {
  const out = [], anchor = pads.find(p => p.type === 'tank') ?? pads[0];
  if (!anchor || typeof world?.getBlock !== 'function') return out;
  for (const [type, rule] of Object.entries(MOTOR_POOL)) {
    if (!rule.extra || pads.some(p => p.type === type)) continue;
    for (const [dx, dz] of EXTRA_SPOTS) {
      const x = anchor.x + dx, z = anchor.z + dz;
      if ([...pads, ...out].some(p => Math.hypot(p.x - x, p.z - z) < 8)) continue;
      if (line.post && Math.hypot(line.post.x - x, line.post.z - z) < 9) continue;
      if ((line.deploy ?? []).some(p => Math.hypot(p.x - x, p.z - z) < 5)) continue;
      const y = openGround(world, x, z, anchor.y);
      if (y == null) continue;
      out.push({ id: `line${line.n}-${type}`, type, x, y, z, yaw: anchor.yaw ?? 0 });
      break;
    }
  }
  return out;
}

// --- flak against flying units ----------------------------------------------

/** A burst's splash on a flying unit; the stock 16 is tuned against aircraft hulls. */
const FLAK_VS_UNITS = 55;

/** The radar fuse of the AA's shells (server/sim/flak-fuse.js) only knows aircraft hulls: this is the same for flyers. */
function stepFlak(policy, track) {
  const engine = policy.engine, projectiles = engine.projectiles;
  if (!projectiles?.active) return;
  let flyers = null;
  for (const u of policy.units.units.values()) if (u.alive && u.def.nav === 'air') (flyers ??= []).push(u);
  if (!flyers) { track.clear(); return; }
  for (const id of track.keys()) if (!projectiles.active.has(id)) track.delete(id);
  for (const p of projectiles.active.values()) {
    if (!p.flak || !p.flakOrigin || p.flakTeam !== DEFENDER_TEAM) continue;
    const from = track.get(p.id) ?? p.flakOrigin, to = [p.x, p.y, p.z];
    track.set(p.id, to);
    if (Math.hypot(to[0] - p.flakOrigin[0], to[1] - p.flakOrigin[1], to[2] - p.flakOrigin[2]) < Math.min(12, p.flak.armDistance)) continue;
    const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2], len2 = dx * dx + dy * dy + dz * dz;
    let best = null;
    for (const u of flyers) {
      const cx = u.x, cy = u.y + u.def.height / 2, cz = u.z;
      const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((cx - from[0]) * dx + (cy - from[1]) * dy + (cz - from[2]) * dz) / len2)) : 1;
      const point = [from[0] + dx * t, from[1] + dy * t, from[2] + dz * t];
      const gap = Math.hypot(point[0] - cx, point[1] - cy, point[2] - cz) - u.def.radius;
      if (gap > p.flak.proximity || (best && gap >= best.gap)) continue;
      best = { u, point, gap };
    }
    if (!best) continue;
    [p.x, p.y, p.z] = best.point;
    p.directVictim = best.gap <= 0 ? best.u.body : null;
    p.blastRules = { ...p.blastRules, damage: FLAK_VS_UNITS, damageRadius: p.flak.proximity + best.u.def.radius + 2 };
    projectiles.explode(p, engine.contexts.projectiles);
    track.delete(p.id);
  }
}

// Clear, east-facing motor positions on Longwatch, by front. These are
// independent of the captured flag pads. Occupied hulls always drive back.
const FIELD_PADS = [
  [[753,34,179],[765,33,135],[738,34,179]],
  [[607,32,185],[607,32,135],[625,32,149]],
  [[437,33,185],[452,32,160],[419,33,215]],
  [[290,47,171],[290,47,149],[284,47,135]],
  [[103,43,194],[109,43,141],[106,43,171]],
];
function fieldPad(id, n) {
  const [x,y,z] = FIELD_PADS[n-1][SPECIAL_IDS.indexOf(id)];
  return { x:x+.5, y:y+.02, z:z+.5, yaw:-Math.PI/2 };
}
function serveSpecials(policy, system, front, wave) {
  if (!FIELD_PADS[front-1]) return;
  for (const id of SPECIAL_IDS) {
    const v = system.vehicles.get(id);
    if (!v) continue;
    const dest = fieldPad(id,front);
    if (v.spawn.x !== dest.x || v.spawn.z !== dest.z) {
      const idle = hullAtPad(system,v) && !system.crew(v).length && !v.sortieCargo;
      Object.assign(v.spawn,dest);
      if (idle) retireHull(system,id);
    }
    const serve = wave >= SPECIAL_HULLS[id].wave;
    if (v.padHeld === serve || (serve && v.padInactive)) setPadServing(system,id,serve);
  }
}

// --- the pool -----------------------------------------------------------------

export function createVehicles(policy) {
  /** Crewless seconds of hulls whose pad does not serve. */
  const idle = new Map();
  const track = new Map();
  let clock = Infinity, announced = 0;
  return {
    /** Hull spawns of a match (ConquestPolicy.vehicleSpawns). */
    spawns() {
      const meta = policy.mapMeta;
      const layout = resolveLayout(meta);
      const rows = [];
      if (hasInvasionLayout(meta)) {
        const initialLines = layout.lines.map(l => ({ n: l.n, state: 'held' }));
        for (const line of layout.lines) {
          const pads = line.vehiclePads ?? [];
          for (const [i, pad] of [...pads, ...extraPads(policy.engine?.world, line, pads)].entries()) {
            const type = PAD_HULLS[pad.type] ?? pad.type;
            const held = !padServes(type, { n: line.n, state: 'held' }, layout.lines[0].n, 1, initialLines);
            rows.push({ id: pad.id ?? `line${line.n}-${pad.type}-${i}`, type, team: DEFENDER_TEAM,
              // The pool's tanks carry the railgun in their AP slot (server/sim/vehicles-invasion.js).
              ...(type === 'tank' ? { rail: true } : {}),
              ...(line.flag ? { flag: line.flag, invasion: true, held } : {}), x: pad.x, y: pad.y, z: pad.z, yaw: pad.yaw ?? 0 });
          }
        }
      }
      // Keep's two HQ aprons serve the interceptors throughout a siege.
      if (rows.length && isHomeMap(meta)) {
        rows.push({id:'last-haul',type:'jeep',team:DEFENDER_TEAM,held:true,x:546.5,y:31.02,z:156.5,yaw:Math.PI/2});
        for (const id of SPECIAL_IDS) rows.push({ id, type:SPECIAL_HULLS[id].type, team:DEFENDER_TEAM,
          held:SPECIAL_HULLS[id].wave>1, ...fieldPad(id,1) });
        for (const [id,pad] of Object.entries(FALKE_PADS)) rows.push({ id, type:'plane', team:DEFENDER_TEAM, ...pad });
      }
      if (rows.length) return rows;
      return (meta?.conquest?.vehicleSpawns ?? []).filter(s => s.team === DEFENDER_TEAM);
    },
    reset() {
      idle.clear();
      track.clear();
      clock = Infinity;
      announced = 0;
    },
    /** One step while the match is live; dt in seconds. */
    tick(dt) {
      const system = policy.engine?.vehicles;
      if (!system?.vehicles) return;
      stepFlak(policy, track);
      clock += dt;
      if (clock < POLICY_SECONDS) return;
      const step = Number.isFinite(clock) ? clock : 0;
      clock = 0;
      const front = policy.lines.front, wave = poolWave(policy.waves), allLines = policy.lines.lines;
      if (isHomeMap(policy.mapMeta)) serveSpecials(policy, system, front, wave);
      if (wave > announced) {
        // `['motor', type, line]`: a new hull type has arrived at its designated rear (or front) line.
        for (const [type, rule] of Object.entries(MOTOR_POOL)) {
          if (rule.wave > 1 && rule.wave > announced && rule.wave <= wave) {
            const lineNum = motorPoolLine(type, front, allLines) ?? front;
            policy.fx.push(['motor', type, lineNum]);
            const targetLine = policy.lines.get(lineNum);
            if (targetLine) {
              const hull = [...system.vehicles.values()].find(v => v.type === type && v.spawn.flag === targetLine.flag) ?? null;
              const at = hull?.spawn ?? targetLine.def?.post ?? null;
              policy.fx.push(['banner', `motor:${type}`, `${MOTOR_LABELS[type] ?? type.toUpperCase()} READY`,
                `LINE ${targetLine.n} · ${targetLine.name}`, 'own', 4400, at?.x ?? null, at?.z ?? null, 0, 3]);
            }
          }
        }
        announced = wave;
      }
      for (const line of allLines) {
        for (const v of system.vehicles.values()) {
          if (!line.flag || v.spawn.flag !== line.flag) continue;
          if (padServes(v.type, line, front, wave, allLines)) {
            idle.delete(v.id);
            if (v.padHeld) setPadServing(system, v.id, true);
            continue;
          }
          if (!v.padHeld) setPadServing(system, v.id, false);
          if (!(v.hp > 0) || v.padInactive || system.crew(v).length) { idle.delete(v.id); continue; }
          const seconds = (idle.get(v.id) ?? 0) + step;
          idle.set(v.id, seconds);
          if (seconds >= (hullAtPad(system, v) ? RETIRE_SECONDS.atPad : RETIRE_SECONDS.stray) && retireHull(system, v.id)) idle.delete(v.id);
        }
      }
    },
    snapshot() { return null; },
    onAction() { return null; },
  };
}
