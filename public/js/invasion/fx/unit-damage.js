/**
 * Battle damage on the Iron Choir, in three stages of the presented hp fraction (DAMAGE_FX.stages):
 *   1  below 66%  thin smoke wisps
 *   2  below 33%  thick dark smoke and now and then a spray of sparks
 *   3  below 12%  open fire, embers and sparks on top of the smoke
 * Every unit size gets them in proportion; the swarm and the far field are cut down (emitStage) so a
 * crowded wave stays cheap. A part that was shot off keeps smoking and sparking at its break point
 * for as long as the unit lives, whatever its hp. Driven only by the presented hp and parts of the UnitView.
 *
 * Everything is emitted into the shared ParticleField (two pooled draws for the whole game), so a damaged
 * unit adds no mesh and no draw call. Only the damaged units nearest to the camera emit. Leak points lie on
 * the surface of the unit's solid hit zones, seeded per unit, and go quiet with a zone that was shot off.
 */
import { isPosed } from '../../../../shared/invasion/extras/bestiary.js';
import { byLoad } from '../../engine/load-level.js';

export const DAMAGE_FX = Object.freeze({
  stages: Object.freeze([0.66, 0.33, 0.12]),
  maxUnits: 10,                   // emitting units at once, nearest first
  range: 70, rangePerMetre: 6,    // metres from the camera; tall units smoke from further away
  near: 60, nearPerMetre: 2,      // beyond this a unit only shows its last stage, and no stumps
  swarmRange: 30,                 // the swarm shows its last stage only, and only this close
  rescan: 0.25,                   // seconds between nearest-unit scans
  frameBudget: 48,                // particles per frame over all units
});

const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const mix = (a, b, t) => a + (b - a) * t;
const SMOKE_LIGHT = [0.3, 0.29, 0.28], SMOKE_DARK = [0.055, 0.05, 0.048];
const SMOKE_LIGHT_END = [0.46, 0.45, 0.44], SMOKE_DARK_END = [0.22, 0.21, 0.2];
// Outward normal and axis of the faces a leak can sit on: top first, then the four sides.
const FACES = [[1, 1], [0, -1], [0, 1], [2, -1], [2, 1]];

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    let t = (a = (a + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SWARM = new Set(['mite', 'hound']);
/** The units that come in crowds: a MITE or HOUND wave would be all smoke and no game. */
export const isSwarm = def => SWARM.has(def.id) || def.maxAlive >= 40;
const nearRange = def => DAMAGE_FX.near + def.height * DAMAGE_FX.nearPerMetre;

/** How many of the stages the hp fraction is below: 0 (clean) to 3. */
export function damageStage(hp) {
  let stage = 0;
  for (const below of DAMAGE_FX.stages) if (hp < below) stage++;
  return stage;
}

/** The stage a unit shows `dist` metres from the camera: the swarm, light units and the far field keep only the last ones. */
export function emitStage(def, hp, dist) {
  const stage = damageStage(hp), last = DAMAGE_FX.stages.length;
  if (!stage) return 0;
  if (isSwarm(def)) return stage === last && dist <= DAMAGE_FX.swarmRange ? last : 0;
  // A light unit dies before a wisp of smoke matters.
  if (def.armor === 'light' && stage < 2) return 0;
  return stage < last && dist > nearRange(def) ? 0 : stage;
}

/** Whether the break points of lost parts smoke: not for the swarm and not in the far field. */
export const showsStumps = (def, dist) => !isSwarm(def) && dist <= nearRange(def);

/** Break points in model space: the middle of every zone with hp, with its part bit and a size in metres. */
export function stumpPoints(def) {
  const out = [];
  let bit = 0;
  for (const zone of def.zones || []) {
    if (!zone.hp) continue;
    const volume = (zone.max[0] - zone.min[0]) * (zone.max[1] - zone.min[1]) * (zone.max[2] - zone.min[2]);
    out.push({ x: (zone.min[0] + zone.max[0]) / 2, y: (zone.min[1] + zone.max[1]) / 2, z: (zone.min[2] + zone.max[2]) / 2,
      bit: bit++, size: Math.cbrt(Math.max(1e-3, volume)) });
  }
  return out;
}

/**
 * Leak points of one unit in model space: { smoke, fire }, each a list of
 * { x, y, z, nx, ny, nz, bit } where `bit` is the part bit of the zone, or -1 if it cannot break off.
 */
export function leakPoints(def, seed = 0) {
  const rand = mulberry(Math.floor(seed * 0x7fffffff) ^ 0x9e3779b9);
  const bits = new Map();
  let bit = 0;
  for (const zone of def.zones || []) if (zone.hp) bits.set(zone.id, bit++);
  let zones = (def.zones || []).filter(z => !z.weak && !z.bullets && !z.states);
  if (!zones.length) zones = [{ min: [-def.radius / 2, 0, -def.radius / 2], max: [def.radius / 2, def.height, def.radius / 2] }];
  // Big plates high on the body leak most.
  const weights = zones.map(z => {
    const volume = (z.max[0] - z.min[0]) * (z.max[1] - z.min[1]) * (z.max[2] - z.min[2]);
    const high = 0.25 + clamp01((z.min[1] + z.max[1]) / 2 / def.height);
    return Math.cbrt(Math.max(1e-4, volume)) * high * high;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  const point = topOnly => {
    let r = rand() * total, i = 0;
    while (i < zones.length - 1 && r >= weights[i]) r -= weights[i++];
    const zone = zones[i];
    const [axis, side] = FACES[topOnly || rand() < 0.4 ? 0 : 1 + Math.floor(rand() * 4)];
    const p = [0, 0, 0], n = [0, 0, 0];
    for (let k = 0; k < 3; k++) p[k] = mix(zone.min[k], zone.max[k], 0.2 + rand() * 0.6);
    p[axis] = (side > 0 ? zone.max[axis] : zone.min[axis]) + side * 0.05;
    n[axis] = side;
    return { x: p[0], y: p[1], z: p[2], nx: n[0], ny: n[1], nz: n[2], bit: bits.get(zone.id) ?? -1 };
  };
  const h = def.height, count = h >= 15 ? 6 : h >= 4 ? 3 : h >= 2.6 ? 2 : 1;
  const smoke = [], fire = [];
  for (let i = 0; i < count; i++) smoke.push(point(true));
  for (let i = 0; i < count + 1; i++) fire.push(point(false));
  return { smoke, fire };
}

function pick(list, parts) {
  const start = Math.floor(Math.random() * list.length);
  for (let i = 0; i < list.length; i++) {
    const spot = list[(start + i) % list.length];
    if (spot.bit < 0 || !((parts >> spot.bit) & 1)) return spot;
  }
  return null;
}

export function create(ctx) {
  const states = new WeakMap();   // UnitView record -> emitter state
  const nearest = [];             // emitter states, nearest first
  const pos = [0, 0, 0], dir = [0, 1, 0], velocity = [0, 0, 0], color0 = [0, 0, 0], color1 = [0, 0, 0];
  const smokeParams = { count: 1, scale: 1, alpha: 1, speed: 0.8, velocity, color0, color1 };
  const fireParams = { count: 1, scale: 1, speed: 0.45, life: 0.9, jitter: 0.1, velocity };
  const emberParams = { count: 1, scale: 1, speed: 0.6, jitter: 0.1, velocity };
  const sparkParams = { count: 1, scale: 1, speed: 0.45, dir, velocity };
  let scanIn = 0;
  let disposed = false;

  function scan(units, camera) {
    nearest.length = 0;
    const most = byLoad(DAMAGE_FX.maxUnits, 8, 6, 4);
    const eye = camera.position;
    for (const unit of units.units.values()) {
      if (!unit.present || !unit.type || isPosed(unit.def.id, unit.flags)) continue;
      const def = unit.def, h = def.height;
      const dist = Math.max(0, Math.hypot(unit.x - eye.x, unit.y + h / 2 - eye.y, unit.z - eye.z) - def.radius);
      const range = DAMAGE_FX.range + h * DAMAGE_FX.rangePerMetre;
      if (dist > range) continue;
      const stage = emitStage(def, unit.hp, dist);
      // A part shot off keeps its break point smoking, whatever the hp.
      const stumps = unit.parts !== 0 && showsStumps(def, dist);
      if (!stage && !stumps) continue;
      const score = unit.visible ? dist : dist * 1.6 + 8;
      let at = nearest.length;
      while (at > 0 && nearest[at - 1].score > score) at--;
      if (at >= most) continue;
      let state = states.get(unit);
      if (!state) {
        state = { unit, points: leakPoints(def, unit.seed), stumpPoints: stumpPoints(def), score: 0, lod: 1, stage: 0, stumps: false,
          x: unit.x, y: unit.y, z: unit.z, vx: 0, vy: 0, vz: 0,
          smoke: Math.random(), fire: Math.random(), sparkIn: Math.random() * 0.4, stumpSmoke: Math.random(), stumpSparkIn: Math.random() };
        states.set(unit, state);
      }
      state.score = score;
      state.stage = stage;
      state.stumps = stumps;
      state.lod = 1 - 0.55 * clamp01((dist - 30) / (range - 30));
      nearest.splice(at, 0, state);
      if (nearest.length > most) nearest.pop();
    }
  }

  /** Puts the world position of a leak point into `pos` and its outward normal (biased up) into `dir`. */
  function place(unit, spot, c, s) {
    pos[0] = unit.x + spot.x * c + spot.z * s;
    pos[1] = unit.y + spot.y;
    pos[2] = unit.z - spot.x * s + spot.z * c;
    dir[0] = spot.nx * c + spot.nz * s;
    dir[1] = spot.ny + 0.6;
    dir[2] = -spot.nx * s + spot.nz * c;
  }

  function inherit(state, k) {
    velocity[0] = state.vx * k; velocity[1] = state.vy * k * 0.5; velocity[2] = state.vz * k;
  }

  /** Smoke, fire and sparks of the hp stages. */
  function emitStages(state, dt, particles, rate, budget, size) {
    const unit = state.unit, hp = unit.hp, stage = state.stage, points = state.points;
    const c = Math.cos(unit.yaw), s = Math.sin(unit.yaw);
    const stages = DAMAGE_FX.stages;
    const hurt = clamp01((stages[0] - hp) / stages[0]);
    const moving = Math.min(1, Math.hypot(state.vx, state.vz) / 6);
    let used = 0;

    // Wisps in stage 1, the full plume after.
    const thin = stage === 1 ? 0.5 : 1;
    state.smoke += (3 + 6 * hurt) * thin * (1 + moving) * Math.sqrt(points.smoke.length) * rate * dt;
    let count = Math.min(5, Math.floor(state.smoke));
    state.smoke = Math.min(1, state.smoke - count);
    if (count) {
      const dark = stage === 1 ? hurt * 0.5 : hurt;
      for (let i = 0; i < 3; i++) {
        color0[i] = mix(SMOKE_LIGHT[i], SMOKE_DARK[i], dark);
        color1[i] = mix(SMOKE_LIGHT_END[i], SMOKE_DARK_END[i], dark);
      }
      smokeParams.scale = 0.42 * size * (0.8 + 0.5 * hurt) * (stage === 1 ? 0.8 : 1);
      smokeParams.alpha = (0.7 + 0.45 * hurt) * (stage === 1 ? 0.75 : 1);
      inherit(state, 0.15);
      for (; count > 0 && used < budget; count--) {
        const spot = pick(points.smoke, unit.parts);
        if (!spot) break;
        place(unit, spot, c, s);
        // Spread the puffs over the distance covered this frame, so a runner leaves a trail and not beads.
        const back = Math.random() * dt;
        pos[0] -= state.vx * back; pos[2] -= state.vz * back;
        used += particles.emit('smoke', pos, smokeParams);
      }
    }
    if (stage < 2) return used;

    state.sparkIn -= dt;
    if (state.sparkIn <= 0 && used < budget) {
      const crit = stage > 2 ? clamp01((stages[2] - hp) / stages[2]) : 0;
      // A sparking short every second or two in stage 2, a steady spitting in stage 3.
      state.sparkIn = stage > 2 ? (0.25 + Math.random() * 0.75) * (1 - 0.55 * crit) : 1.2 + Math.random() * 1.8;
      const spot = pick(points.fire, unit.parts);
      if (spot) {
        place(unit, spot, c, s);
        inherit(state, 0.6);
        sparkParams.count = Math.max(2, Math.round((stage > 2 ? 4 + 5 * crit : 3) * Math.min(2, size) * rate));
        sparkParams.scale = 0.9 * Math.sqrt(size);
        used += particles.emit('spark', pos, sparkParams);
      }
    }
    if (stage < 3) return used;

    const crit = clamp01((stages[2] - hp) / stages[2]);
    state.fire += (6 + 9 * crit) * Math.sqrt(points.fire.length) * rate * dt;
    count = Math.min(5, Math.floor(state.fire));
    state.fire = Math.min(1, state.fire - count);
    for (; count > 0 && used < budget; count--) {
      const spot = pick(points.fire, unit.parts);
      if (!spot) break;
      place(unit, spot, c, s);
      inherit(state, 0.85);
      fireParams.scale = 0.32 * size * (0.85 + 0.45 * crit);
      fireParams.jitter = 0.09 * size;
      used += particles.emit('fire', pos, fireParams);
      if (Math.random() < 0.18 && used < budget) {
        emberParams.scale = 0.9 * Math.sqrt(size);
        emberParams.jitter = 0.12 * size;
        used += particles.emit('ember', pos, emberParams);
      }
    }
    return used;
  }

  /** The break point of every shot-off part: dark smoke all the time, a spray of sparks now and then. */
  function emitStumps(state, dt, particles, rate, budget) {
    const unit = state.unit, c = Math.cos(unit.yaw), s = Math.sin(unit.yaw);
    const lost = [];
    for (const stump of state.stumpPoints) if ((unit.parts >> stump.bit) & 1) lost.push(stump);
    if (!lost.length) return 0;
    let used = 0;
    const at = stump => {
      pos[0] = unit.x + stump.x * c + stump.z * s;
      pos[1] = unit.y + stump.y;
      pos[2] = unit.z - stump.x * s + stump.z * c;
    };
    state.stumpSmoke += 2.4 * Math.sqrt(lost.length) * rate * dt;
    let count = Math.min(4, Math.floor(state.stumpSmoke));
    state.stumpSmoke = Math.min(1, state.stumpSmoke - count);
    for (let i = 0; i < 3; i++) { color0[i] = mix(SMOKE_LIGHT[i], SMOKE_DARK[i], 0.8); color1[i] = mix(SMOKE_LIGHT_END[i], SMOKE_DARK_END[i], 0.8); }
    smokeParams.alpha = 0.85;
    inherit(state, 0.15);
    for (; count > 0 && used < budget; count--) {
      const stump = lost[Math.floor(Math.random() * lost.length)];
      at(stump);
      smokeParams.scale = 0.3 * Math.min(3, Math.max(0.6, stump.size));
      used += particles.emit('smoke', pos, smokeParams);
    }
    state.stumpSparkIn -= dt;
    if (state.stumpSparkIn <= 0 && used < budget) {
      state.stumpSparkIn = (0.6 + Math.random() * 1.4) / Math.sqrt(lost.length);
      const stump = lost[Math.floor(Math.random() * lost.length)];
      at(stump);
      dir[0] = 0; dir[1] = 1; dir[2] = 0;
      inherit(state, 0.6);
      sparkParams.count = Math.max(2, Math.round(4 * rate));
      sparkParams.scale = 0.9 * Math.sqrt(Math.min(3, Math.max(0.6, stump.size)));
      used += particles.emit('spark', pos, sparkParams);
    }
    return used;
  }

  function emitUnit(state, dt, particles, tier, budget) {
    const unit = state.unit;
    if (dt > 0) {
      const dx = unit.x - state.x, dy = unit.y - state.y, dz = unit.z - state.z;
      // A jump this large is a teleport or a unit that was out of the set for a while.
      if (dx * dx + dy * dy + dz * dz < 16) {
        const blend = 1 - Math.exp(-dt * 10);
        state.vx += (dx / dt - state.vx) * blend; state.vy += (dy / dt - state.vy) * blend; state.vz += (dz / dt - state.vz) * blend;
      } else state.vx = state.vy = state.vz = 0;
    }
    state.x = unit.x; state.y = unit.y; state.z = unit.z;
    const rate = state.lod * tier;
    const size = Math.min(3.4, Math.max(0.9, Math.sqrt(unit.def.height / 2.1)));
    let used = 0;
    if (state.stage) used += emitStages(state, dt, particles, rate, budget, size);
    if (state.stumps && used < budget) used += emitStumps(state, dt, particles, rate, budget - used);
    return used;
  }

  return {
    update(dt) {
      if (disposed) return;
      const units = ctx.units, particles = ctx.particles, camera = ctx.camera;
      if (!units || !particles || !camera || ctx.root?.visible === false) return;
      const step = Math.min(0.1, Math.max(0, dt || 0));
      scanIn -= step;
      if (scanIn <= 0) {
        scanIn = DAMAGE_FX.rescan;
        scan(units, camera);
      }
      // The low tier has half the particle pool.
      const tier = Math.min(1, Math.max(0.5, (particles.capacity || 4096) / 4096));
      let budget = byLoad(DAMAGE_FX.frameBudget, 36, 24, 16);
      for (let i = 0; i < nearest.length && budget > 0; i++) {
        const state = nearest[i];
        if (units.units.get(state.unit.n) !== state.unit) { nearest.splice(i--, 1); continue; }
        budget -= emitUnit(state, step, particles, tier, budget);
      }
    },
    dispose() {
      disposed = true;
      nearest.length = 0;
    },
  };
}
