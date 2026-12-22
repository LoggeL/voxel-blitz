// Applies the staged war damage of shared/invasion/wardamage/ to the live map, plus generic wear:
// after every wave the front line's approach (and, lighter, its base) gets shell craters, burnt
// ground and debris, more of each as the match goes on. The voxel work lives in wardamage/ops.js.
// InvasionPolicy calls reset() per match and tick(dt) in seconds while the match is live.
import { WAR_SECTORS } from '../../../../shared/invasion/wardamage/index.js';
import { mulberry32 } from '../../../../shared/noise.js';
import { PROJECTILE_RULES } from '../../../sim/projectiles.js';
import * as airstrike from './support/calls/airstrike.js';
import * as lance from './support/calls/lance.js';
import { createWarOps } from './wardamage/ops.js';

export const WAR_DAMAGE_RULES = Object.freeze({
  /** Hard cap on voxel writes per tick. Collapses run under the collapse system's own budget. */
  editsPerTick: 80,
  /** Cells an op may look at per tick; with the edits this keeps a tick of war damage near half a millisecond. */
  scanPerTick: 900,
  resendS: 5,
  /** A lost line does not go up at once: its pieces follow each other, the first after `lostFirstS`, the last `lostSpreadS` later. */
  lostFirstS: 2, lostSpreadS: 32,
  /** A blast this far outside a piece's box still counts as inside it (shells burst on the wall). */
  blastMargin: 2,
  /** A structure with more cells than this after a cut counts as standing. */
  maxComponent: 16000,
  chunkCap: 16, toppleChunkCap: 24, collapseGapMs: 700, maxDooms: 48, toppleWaitMs: 3500,
  /** Radii kept free of craters and heaps. */
  clear: Object.freeze({ post: 6, deploy: 2.5, pad: 4 }),
  /** Wear after wave w: `count + perWave * w` of each kind on the approach, `baseShare` of that in the base. */
  wear: Object.freeze({
    craters: Object.freeze({ count: 6, perWave: 2.5, radius: 1.6, spread: 1.2, spreadPerWave: 0.25, maxRadius: 5.5 }),
    patches: Object.freeze({ count: 5, perWave: 2, radius: 2, spread: 2, spreadPerWave: 0.3, maxRadius: 7 }),
    heapsPerWave: 0.6, baseShare: 0.4, laneShare: 0.6, laneWidth: 16, margin: 10,
  }),
});

/** Blast types that are no explosive charge. */
const SOFT = new Set(['smoke', 'molotov', 'sensor', 'pulse', 'bubble', 'bolt', 'glaive', 'quarry']);

/** Support calls dig their crater with a damage-free blast and deal the damage themselves. */
function supportDamage(key) {
  if (key === 'airstrike') return airstrike.AIRSTRIKE?.damage ?? 420;
  if (key === 'lance') return lance.LANCE?.damage ?? 4000;
  return 0;
}

/** Explosion damage a projectile carries when it goes off. */
export function blastDamageOf(projectile) {
  if (!projectile || SOFT.has(projectile.type)) return 0;
  const damage = projectile.blastRules ? projectile.blastRules.damage : PROJECTILE_RULES[projectile.type]?.damage;
  return damage > 0 ? damage : supportDamage(projectile.weaponKey);
}

const finite = values => values.every(Number.isFinite);
const isBox = box => Array.isArray(box) && box.length === 6 && finite(box);
function hashText(text) {
  let h = 0x811C9DC5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** Runtime pieces of the sector files; a malformed piece is skipped, not fatal. */
function compile(sectors) {
  const out = [];
  for (const sector of sectors ?? []) {
    const line = Math.trunc(Number(sector?.line)) || 0;
    for (const piece of Array.isArray(sector?.pieces) ? sector.pieces : []) {
      if (!piece || !piece.id || !isBox(piece.box) || !Array.isArray(piece.stages) || !piece.stages.length) {
        console.warn(`[invasion] war damage: skipped a malformed piece in ${sector.sector}`, piece?.id ?? '');
        continue;
      }
      const b = piece.box;
      const box = [0, 1, 2, 3, 4, 5].map(i => Math.floor((i < 3 ? Math.min : Math.max)(b[i % 3], b[i % 3 + 3])));
      const anchor = Array.isArray(piece.anchor) && piece.anchor.length === 3 && finite(piece.anchor)
        ? [...piece.anchor] : [Math.floor((box[0] + box[3]) / 2), box[4] + 1, Math.floor((box[2] + box[5]) / 2)];
      out.push({ key: `${sector.sector}:${piece.id}`, line, box, anchor, stages: piece.stages.slice(0, 3), stage: 0, fire: 0, blaze: 0, lit: 0, lag: 0, damage: 0 });
    }
  }
  const falling = new Map();
  for (const p of out) {
    if (!p.stages.some(stage => stage?.at?.lost === true)) continue;
    if (!falling.has(p.line)) falling.set(p.line, []);
    falling.get(p.line).push(p);
  }
  for (const list of falling.values()) {
    list.sort((a, b) => hashText(a.key) - hashText(b.key));
    list.forEach((p, i) => { p.lag = WAR_DAMAGE_RULES.lostFirstS + (i + 0.5) / list.length * WAR_DAMAGE_RULES.lostSpreadS; });
  }
  return out;
}

export function createWarDamage(policy) {
  const engine = policy.engine;
  const rules = WAR_DAMAGE_RULES;
  const stats = { edits: 0, stages: 0, craters: 0, collapses: 0, waves: 0, errors: 0 };
  const ops = createWarOps({ policy, engine, rules, stats });
  let sectors = WAR_SECTORS;
  // Three queues: stages of the running fight first, then the collapses of fallen lines, then wear.
  let pieces = [], jobs = [], lostJobs = [], wearJobs = [], lostAt = new Map(), front = [];
  let wave = 0, worn = 0, resendT = 0, clock = 0, hooked = null;

  function emit(p) {
    policy.fx.push(['war', p.key, p.stage, p.fire, p.anchor[0], p.anchor[1], p.anchor[2]]);
  }

  function noteBlast(x, y, z, damage) {
    if (!(damage > 0)) return;
    const m = rules.blastMargin;
    for (const p of pieces) {
      const b = p.box;
      if (x >= b[0] - m && x <= b[3] + 1 + m && y >= b[1] - m && y <= b[4] + 1 + m && z >= b[2] - m && z <= b[5] + 1 + m) p.damage += damage;
    }
  }

  /** Every explosion of the match (grenades, shells, unit ordnance, support craters) goes off through here. */
  function hook() {
    const system = engine?.projectiles;
    if (!system || system === hooked || typeof system.explode !== 'function') return;
    hooked = system;
    const base = system.explode;
    system.explode = function (projectile, ...rest) {
      const armed = !!projectile && this.active?.has(projectile.id);
      const x = projectile?.x, y = projectile?.y, z = projectile?.z;
      const result = base.call(this, projectile, ...rest);
      if (armed && !this.active.has(projectile.id) && policy.wardamage === api && policy.phase === 'live') noteBlast(x, y, z, blastDamageOf(projectile));
      return result;
    };
  }

  function holds(p, at) {
    if (!at) return false;
    if (Number.isFinite(at.wave) && wave >= at.wave) return true;
    if (Number.isFinite(at.front) && (p.line ? front[p.line] ?? 0 : wave) >= at.front) return true;
    if (at.lost === true && lostAt.has(p.line) && clock - lostAt.get(p.line) >= p.lag) return true;
    return Number.isFinite(at.damage) && p.damage >= at.damage;
  }

  /** The wave a stage caught fire in; after a debug wave jump, the wave its condition would have held first. */
  function litIn(p, at) {
    let w = wave;
    if (Number.isFinite(at?.wave) && wave >= at.wave) w = Math.min(w, at.wave);
    const f = p.line ? front[p.line] ?? 0 : wave;
    if (Number.isFinite(at?.front) && f >= at.front && !lostAt.has(p.line)) w = Math.min(w, wave - (f - at.front));
    return Math.max(0, w);
  }

  /** A fire loses one level with every wave after its stage, down to a smouldering ruin. */
  const burning = p => Math.max(0, p.blaze - Math.max(0, wave - p.lit));

  function* stageJob(p, index) {
    const list = Array.isArray(p.stages[index].ops) ? p.stages[index].ops : [];
    for (let i = 0; i < list.length; i++) {
      const op = list[i];
      if (!Array.isArray(op)) continue;
      const seed = hashText(`${p.key}:${index}:${i}`);
      switch (op[0]) {
        case 'erode': yield* ops.erode(p.box, op[1], seed); break;
        case 'scorch': yield* ops.scorch(p.box, op[1], seed); break;
        case 'cut': if (isBox(op[1])) yield* ops.cut(op[1], op[2] === 'rock'); break;
        case 'topple': yield* ops.topple(p.box, op[1]); break;
        case 'rubble': if (finite(op.slice(1, 5))) yield* ops.rubble(op[1], op[2], op[3], op[4], p.box[1], seed); break;
        case 'crater': if (finite(op.slice(1, 4))) yield* ops.crater(op[1], op[2], op[3], p.box[1], seed); break;
        default: console.warn(`[invasion] war damage: unknown op ${op[0]} in ${p.key}`);
      }
    }
  }

  function* backgroundJob(p, index) {
    try { yield* stageJob(p, index); } finally { p.background--; }
  }

  /** A stage whose condition holds fires together with the ones before it, in order. */
  function evaluate() {
    for (const p of pieces) {
      let reach = -1;
      for (let i = p.stage; i < p.stages.length; i++) if (holds(p, p.stages[i]?.at)) reach = i;
      if (p.stage > 0 && p.stage > reach && p.fire !== burning(p)) {
        p.fire = burning(p);
        emit(p);
      }
      while (p.stage <= reach) {
        const fire = Math.trunc(p.stages[p.stage]?.fire);
        if (fire >= 0) p.blaze = Math.min(3, fire);
        p.lit = litIn(p, p.stages[p.stage]?.at);
        p.fire = burning(p);
        const at = p.stages[reach]?.at;
        // A piece's stages stay in order: behind a queued collapse of its own, a hit waits too.
        const later = p.background > 0 || (at.lost === true && lostAt.has(p.line) && !(Number.isFinite(at.damage) && p.damage >= at.damage));
        if (later) { p.background = (p.background ?? 0) + 1; lostJobs.push(backgroundJob(p, p.stage)); }
        else jobs.push(stageJob(p, p.stage));
        p.stage++;
        stats.stages++;
        emit(p);
      }
    }
  }

  function* wearJob(wave, line) {
    const def = line.def, post = def.post, W = rules.wear;
    const rand = mulberry32((0x3ea2b1 ^ Math.imul(wave, 2654435761) ^ (line.n << 9)) >>> 0);
    // The encore (extras/encore) digs no deeper than the last wave did.
    const n = Math.min(12, wave);
    const size = engine.world.dimensions ?? policy.mapMeta?.dimensions ?? { sx: 1024, sz: 320 };
    let x0 = post.x + (post.radius ?? 12), x1 = x0 + 90, z0 = post.z - 60, z1 = post.z + 60;
    const rects = def.spawns ?? [];
    if (rects.length) {
      x1 = Math.max(...rects.map(r => r.x + (r.w ?? 0)));
      z0 = Math.min(...rects.map(r => r.z)) - W.margin;
      z1 = Math.max(...rects.map(r => r.z + (r.d ?? 0))) + W.margin;
    }
    x0 = Math.max(4, Math.min(x0, size.sx - 8)); x1 = Math.min(size.sx - 5, Math.max(x1, x0 + 24));
    z0 = Math.max(4, z0); z1 = Math.min(size.sz - 5, Math.max(z1, z0 + 24));
    const lanes = (def.lanes ?? []).filter(l => l?.points?.length > 1);
    const onApproach = () => {
      if (lanes.length && rand() < W.laneShare) {
        for (let tries = 0; tries < 12; tries++) {
          const pts = lanes[Math.floor(rand() * lanes.length)].points, k = Math.floor(rand() * (pts.length - 1)), t = rand();
          const x = pts[k][0] + (pts[k + 1][0] - pts[k][0]) * t + (rand() - 0.5) * W.laneWidth;
          const z = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * t + (rand() - 0.5) * W.laneWidth;
          if (x >= x0 && x <= x1 && z >= 4 && z <= size.sz - 5) return [Math.floor(x), Math.floor(z)];
        }
      }
      return [Math.floor(x0 + rand() * (x1 - x0)), Math.floor(z0 + rand() * (z1 - z0))];
    };
    const zone = def.buildZone;
    const inBase = zone && finite([zone.x0, zone.z0, zone.x1, zone.z1])
      ? () => [Math.floor(zone.x0 + rand() * (zone.x1 - zone.x0 + 1)), Math.floor(zone.z0 + rand() * (zone.z1 - zone.z0 + 1))]
      : () => [Math.floor(post.x + (rand() - 0.5) * 60), Math.floor(post.z + (rand() - 0.5) * 80)];
    const radiusOf = (k, scale) => Math.min(k.maxRadius * scale, (k.radius + rand() * (k.spread + k.spreadPerWave * n)) * scale);
    function* scatter(count, place, work) {
      for (let i = 0, tries = 0; i < count && tries < count * 4; tries++) {
        const [x, z] = place(), y = ops.surfaceY(x, z);
        if (y === null) continue;
        i++;
        yield* work(x, z, y, Math.floor(rand() * 0x7fffffff));
      }
    }
    const craters = Math.round(W.craters.count + W.craters.perWave * n), patches = Math.round(W.patches.count + W.patches.perWave * n);
    const heaps = Math.round(W.heapsPerWave * n), share = W.baseShare;
    yield* scatter(craters, onApproach, (x, z, y, seed) => ops.crater(x, z, radiusOf(W.craters, 1), y, seed));
    yield* scatter(Math.round(craters * share), inBase, (x, z, y, seed) => ops.crater(x, z, radiusOf(W.craters, 0.7), y, seed));
    yield* scatter(patches, onApproach, (x, z, y, seed) => ops.crater(x, z, radiusOf(W.patches, 1), y, seed, false));
    yield* scatter(Math.round(patches * share), inBase, (x, z, y, seed) => ops.crater(x, z, radiusOf(W.patches, 0.8), y, seed, false));
    yield* scatter(heaps, onApproach, (x, z, y, seed) => ops.rubble(x, z, 1.5 + rand() * 1.5, rand() < 0.35 ? 2 : 1, y, seed));
    yield* scatter(Math.round(heaps * share), inBase, (x, z, y, seed) => ops.rubble(x, z, 1 + rand(), 1, y, seed));
    stats.waves++;
  }

  function pump() {
    ops.beginTick();
    for (let guard = 0; guard < 256; guard++) {
      const queue = jobs.length ? jobs : lostJobs.length ? lostJobs : wearJobs;
      if (!queue.length) return;
      try {
        if (!queue[0].next().done) return;
      } catch (error) {
        stats.errors++;
        console.error('[invasion] war damage job failed', error);
      }
      queue.shift();
    }
  }

  function reset() {
    hook();
    pieces = compile(sectors);
    jobs = []; lostJobs = []; wearJobs = []; lostAt = new Map(); front = [];
    wave = 0; worn = 0; resendT = 0; clock = 0;
    ops.reset();
    for (const key of Object.keys(stats)) stats[key] = 0;
  }

  const api = {
    stats,
    noteBlast,
    /** Runtime state of the pieces: [{ key, line, stage, fire, damage, box, anchor }]. */
    get pieces() { return pieces; },
    get busy() { return jobs.length + lostJobs.length + wearJobs.length; },
    /** Tests: run with these sector files instead of the shipped ones. */
    setSectors(list) { sectors = list; reset(); },
    reset,
    tick(dt) {
      if (!engine?.world) return;
      hook();
      clock += dt;
      const waves = policy.waves, lines = policy.lines;
      const now = waves?.wave ?? 0;
      if (now > wave) {
        // A debug jump counts the skipped waves for the line that holds the front.
        if (lines?.front > 0) front[lines.front] = (front[lines.front] ?? 0) + now - wave;
        wave = now;
      }
      for (const line of lines?.lines ?? []) if (line.state === 'lost' && !lostAt.has(line.n)) lostAt.set(line.n, clock);
      evaluate();
      const over = waves?.phase === 'assault' ? wave - 1 : wave;
      while (worn < over) {
        worn++;
        const line = lines?.frontLine?.();
        if (line) wearJobs.push(wearJob(worn, line));
      }
      pump();
      resendT += dt;
      if (resendT >= rules.resendS) {
        resendT = 0;
        for (const p of pieces) if (p.stage > 0) emit(p);
      }
    },
  };
  pieces = compile(sectors);
  return api;
}
