// Set piece of line 4, STAUSTUFE (loader: ./index.js). When the Choir takes the dam, the
// demolition charge blows the spillway gates: three seconds of warning, then a surge runs
// east over the dam apron, down the chute and across the basin. Light and medium machines
// are carried back and destroyed, heavy and siege ones are pushed, battered and stunned and
// limp afterwards, and reinforcements wait until the approach has drained. Soldiers and
// their hulls take no damage and get no water near them. The water is a short-lived band
// of voxels behind the front; what stays is mud. Both flank serpentines stay dry.
import {
  AIR, BAILEY_GRAVEL, BAILEY_TURF, DIRT, DRY_GRASS, GRASS, GRAVEL, MC_GLOWSTONE, MC_WATER, MEADOW,
  MUD, PINE_NEEDLES, RUST, SAND, SCORCHED_EARTH,
} from '../../../../../shared/world/blocks.js';
import { UNIT_STATE } from '../../../../../shared/invasion/wire.js';

export const STAUSTUFE_RULES = Object.freeze({
  warnS: 3,
  /** The front starts at x `from` and runs east to `to` at `speed` m/s. */
  front: Object.freeze({ from: 266, to: 399, speed: 26 }),
  /** Low ground: cell bounds, and the highest feet level the water reaches there. */
  zones: Object.freeze([
    Object.freeze({ id: 'apron', x0: 268, x1: 326, z0: 112, z1: 208, maxY: 50 }),
    Object.freeze({ id: 'chute', x0: 318, x1: 370, z0: 149, z1: 171, maxY: 50 }),
    Object.freeze({ id: 'basin', x0: 356, x1: 398, z0: 100, z1: 220, maxY: 38 }),
  ]),
  /** Light and medium: carried this long at this speed, then destroyed. */
  sweep: Object.freeze({ seconds: 0.9, speed: 17, arc: 1.3 }),
  /** Heavier machines survive: stun, push (metres) and health lost (share of the maximum, never lethal). */
  stun: Object.freeze({
    heavy: Object.freeze({ ms: 9000, push: 7, damage: 0.25 }),
    siege: Object.freeze({ ms: 6000, push: 3, damage: 0.12 }),
    boss: Object.freeze({ ms: 2500, push: 0, damage: 0.03 }),
  }),
  /** After the stun: speed factor, for this long. */
  limp: Object.freeze({ factor: 0.6, ms: 20000 }),
  /** Reinforcements wait this long from the fall of the line. */
  holdMs: 26000,
  /** Surge voxels over the whole run, spread evenly along the channel (`half` m either side of z 160). */
  water: Object.freeze({ trail: 9, half: 26, basinHalf: 34, maxBlocks: 2400, clear: 5, hullClear: 8 }),
  mud: Object.freeze({ maxBlocks: 450 }),
});
const RULES = STAUSTUFE_RULES;

/** The sluice hoists on the crest bridge (shared/world/longwatch/sectors/staustufe.js). */
const HOISTS = Object.freeze([155, 165].map(z => Object.freeze({ x0: 339, x1: 340, y0: 55, y1: 58, z0: z - 1, z1: z + 1 })));
const HOIST_BLOCKS = new Set([RUST, MC_GLOWSTONE]);
/** Warning rings along the water's path: [x, feet, z, radius]. */
const RINGS = Object.freeze([
  [296, 47, 160, 14], [296, 47, 131, 8], [296, 47, 190, 10], [320, 47, 160, 9], [345, 39, 160, 8],
  [366, 31, 160, 9], [383, 31, 131, 12], [383, 31, 189, 12],
]);
const SILT = new Set([GRASS, MEADOW, DRY_GRASS, DIRT, GRAVEL, BAILEY_TURF, BAILEY_GRAVEL, SAND, PINE_NEEDLES, SCORCHED_EARTH]);

const hash01 = (x, z, salt) => {
  let h = (Math.imul(x, 0x9E3779B1) ^ Math.imul(z, 0x85EBCA6B) ^ salt) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x27D4EB2F) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

/** Is a body with its feet at (x, y, z) on ground the surge covers? */
export function inFlood(x, y, z) {
  for (const zone of RULES.zones) {
    if (x >= zone.x0 && x < zone.x1 + 1 && z >= zone.z0 && z < zone.z1 + 1 && y < zone.maxY + 1.5) return true;
  }
  return false;
}

function fateOf(def) {
  if (def.boss) return RULES.stun.boss;
  if (def.armor === 'light' || def.armor === 'medium') return null;
  return def.armor === 'siege' ? RULES.stun.siege : RULES.stun.heavy;
}

function fire(ctx) {
  const { policy, engine, api } = ctx;
  const world = engine.world, units = ctx.units;
  const solid = (x, y, z) => api.solid(x, y, z);
  const stats = { swept: 0, stunned: 0, water: 0, mud: 0, edits: 0, done: false };
  policy.staustufeStats = stats;
  const startAt = ctx.now;

  const edit = (x, y, z, id) => {
    if (world.setBlock(x, y, z, id) === false) return false;
    engine.pushBlockDelta(x, y, z, id);
    stats.edits++;
    return true;
  };

  /** One step downstream for a body the water has hold of. Walls stop it; drops are fallen down. */
  function drift(u, dt, speed, lift = 0) {
    // Off the apron the water funnels into the chute.
    const pull = u.x < 332 ? Math.max(-0.6, Math.min(0.6, (160.5 - u.z) / 14)) : 0;
    const nx = u.x + speed * dt, nz = u.z + pull * speed * dt;
    if (speed > 0) {
      if (!solid(nx, u.y + 0.1, nz)) { u.x = nx; u.z = nz; }
      else if (!solid(nx, u.y + 1.1, nz) && !solid(nx, u.y + 2.1, nz)) { u.x = nx; u.z = nz; u.y = Math.floor(u.y + 0.1) + 1; }
    }
    let floor = Math.floor(u.y + 0.05);
    while (floor > 1 && !solid(u.x, floor - 1, u.z)) floor--;
    u.y = Math.max(floor + lift, u.y - 16 * dt);
    u.vx = speed; u.vy = 0; u.vz = pull * speed;
  }

  function destroy(u) {
    if (!u.alive) return;
    // No death effects of the machine's own (bell charges, chain blasts): they could reach soldiers.
    u.behavior = Object.create(u.behavior ?? null, { onDeath: { value: null }, onLethal: { value: null } });
    u.elite = null;
    if (units.kill(u, { weapon: 'flood' })) stats.swept++;
  }

  const doomed = [];
  function catchUnit(u) {
    const fate = fateOf(u.def);
    api.stopMotion(u);
    if (!fate) {
      api.setState(u, UNIT_STATE.STAGGER, 5000);
      let t = 0;
      u.motion = { kind: 'flood', step(unit, dt) {
        t += dt;
        const k = Math.min(1, t / RULES.sweep.seconds);
        unit.yaw += 7 * dt;
        drift(unit, dt, RULES.sweep.speed, Math.sin(k * Math.PI) * RULES.sweep.arc);
        return false;
      } };
      doomed.push({ u, at: ctx.now + RULES.sweep.seconds * 1000 });
      return;
    }
    stats.stunned++;
    u.hp = Math.max(1, u.hp - u.maxHp * fate.damage);
    api.setState(u, UNIT_STATE.STAGGER, fate.ms);
    api.speedMul(u, 'flood:limp', RULES.limp.factor, fate.ms + RULES.limp.ms);
    // A motion keeps update() from running: whatever its behavior does, the machine is out.
    let t = 0;
    u.motion = { kind: 'flood', step(unit, dt) {
      t += dt;
      drift(unit, dt, t < 0.8 ? fate.push / 0.8 : 0);
      return t * 1000 >= fate.ms;
    } };
  }

  // --- the water -------------------------------------------------------------

  const columns = [];
  let waterShare = 0, mudShare = 0;
  const inChannel = col => Math.abs(col.z - 160) <= (col.x > 366 ? RULES.water.basinHalf : RULES.water.half);
  function survey() {
    const seen = new Set();
    for (const zone of RULES.zones) {
      for (let x = zone.x0; x <= zone.x1; x++) for (let z = zone.z0; z <= zone.z1; z++) {
        const key = x + z * 4096;
        if (seen.has(key) || solid(x, zone.maxY + 1, z)) continue;
        let y = zone.maxY + 1;
        while (y > 1 && !solid(x, y - 1, z)) y--;
        seen.add(key);
        columns.push({ x, y, z });
      }
    }
    columns.sort((a, b) => a.x - b.x);
    // Shares chosen so that both caps last to the end of the run, not just over the apron.
    waterShare = Math.min(0.6, RULES.water.maxBlocks / (1.3 * Math.max(1, columns.filter(inChannel).length)));
    mudShare = Math.min(0.2, 1.6 * RULES.mud.maxBlocks / Math.max(1, columns.length));
  }

  let wet = [];
  function keepDry() {
    const out = ctx.soldiers().map(p => [p.x, p.z, RULES.water.clear]);
    for (const v of engine.vehicles?.vehicles?.values?.() ?? []) {
      if (v.hp > 0 && v.team === 'alpha') out.push([v.x, v.z, RULES.water.hullClear]);
    }
    return out;
  }

  function pour(col, dry) {
    const { x, y, z } = col;
    if (policy.structures.atCell(x, y - 1, z) || policy.structures.atCell(x, y, z)) return;
    const top = world.getBlock(x, y - 1, z);
    if (stats.mud < RULES.mud.maxBlocks && SILT.has(top) && hash01(x, z, 0x3d0d) < mudShare && edit(x, y - 1, z, MUD)) stats.mud++;
    if (stats.water >= RULES.water.maxBlocks || !inChannel(col) || hash01(x, z, 0x57a0) > waterShare) return;
    for (const [px, pz, r] of dry) if ((x + 0.5 - px) ** 2 + (z + 0.5 - pz) ** 2 < r * r) return;
    const height = hash01(z, x, 0x9e1) < 0.3 ? 2 : 1;
    for (let k = 0; k < height && stats.water < RULES.water.maxBlocks; k++) {
      if (world.getBlock(x, y + k, z) !== AIR || !edit(x, y + k, z, MC_WATER)) break;
      wet.push([x, y + k, z]);
      stats.water++;
    }
  }

  function drain(behind) {
    if (!wet.length) return;
    let keep = 0;
    for (const cell of wet) {
      if (cell[0] >= behind) { wet[keep++] = cell; continue; }
      if (world.getBlock(cell[0], cell[1], cell[2]) === MC_WATER) edit(cell[0], cell[1], cell[2], AIR);
    }
    wet.length = keep;
  }

  function blowGates() {
    for (const h of HOISTS) {
      for (let x = h.x0; x <= h.x1; x++) for (let y = h.y0; y <= h.y1; y++) for (let z = h.z0; z <= h.z1; z++) {
        if (HOIST_BLOCKS.has(world.getBlock(x, y, z))) edit(x, y, z, AIR);
      }
      ctx.fx('boom', 339.5, 57, (h.z0 + h.z1 + 1) / 2, 7, 'shell');
    }
    ctx.fx('boom', 322.5, 48, 160.5, 9, 'arc');
  }

  // --- the sequence ----------------------------------------------------------

  ctx.banner({ key: 'setpiece:4', title: 'SPILLWAY CHARGE ARMED', detail: 'THE SPILLWAY OPENS IN 3 SECONDS',
    tone: 'warn', ms: RULES.warnS * 1000, x: 322.5, z: 160.5, stripes: true, priority: 8 });
  for (const [x, y, z, r] of RINGS) api.telegraph(x, y, z, r, RULES.warnS * 1000, 'arc');

  // After onLineLost has set the director's own, shorter fallback hold.
  ctx.after(0, () => {
    const waves = policy.waves;
    if (!waves || waves.phase !== 'assault') return;
    waves.holdUntil = Math.max(waves.holdUntil, startAt + RULES.holdMs);
    if (waves.pushLeft > 0) waves.pushAt = Math.max(waves.pushAt, waves.holdUntil);
    waves.nextGroupAt = Math.max(waves.nextGroupAt, waves.holdUntil);
  });

  ctx.after(RULES.warnS, () => {
    blowGates();
    survey();
    const caught = new Set();
    let next = 0, splashAt = RULES.front.from;
    ctx.every((dt, t) => {
      const front = RULES.front.from + RULES.front.speed * t;
      const running = front < RULES.front.to;
      if (running) {
        for (const u of units.list()) {
          if (!u.alive || caught.has(u.id) || u.def.nav === 'air' || u.motion?.kind === 'crash' || u.motion?.invulnerable) continue;
          if (u.x > front || !inFlood(u.x, u.y, u.z)) continue;
          caught.add(u.id);
          catchUnit(u);
        }
        while (splashAt <= front) {
          let col = null;
          for (let i = next; i < columns.length && columns[i].x <= splashAt; i++) if (columns[i].z === 160) col = columns[i];
          ctx.fx('boom', splashAt + 0.5, (col?.y ?? (splashAt < 325 ? 47 : splashAt < 366 ? 46 - (splashAt - 322) * 16 / 44 : 31)) + 1, 160.5, 5, 'arc');
          splashAt += 22;
        }
      }
      if (next < columns.length && columns[next].x <= front) {
        const dry = keepDry();
        for (; next < columns.length && columns[next].x <= front; next++) pour(columns[next], dry);
      }
      drain(running ? front - RULES.water.trail : front - RULES.water.trail * 2);
      const now = ctx.now;
      let keep = 0;
      for (const d of doomed) {
        if (now >= d.at || !running) destroy(d.u);
        else doomed[keep++] = d;
      }
      doomed.length = keep;
      if (running || wet.length) return true;
      stats.done = true;
      // Below FALL BACK (priority 5): the retreat order is shown first.
      ctx.banner({ key: 'setpiece:4:done', title: 'SPILLWAY SWEPT', tone: 'own', ms: 4200, priority: 4,
        detail: stats.stunned ? `${stats.swept} MACHINES WASHED OUT · ${stats.stunned} STUNNED` : `${stats.swept} MACHINES WASHED OUT` });
      return false;
    });
  });
}

export default { line: 4, fire };
export { fire };
export const line = 4;
