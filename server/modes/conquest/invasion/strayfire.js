// Stray fire: the Choir shoots at the whole front, not at anybody in particular. Every few seconds a burst from the
// Forge side goes past a soldier's ears, or flak opens up over their head. It never hurts and never kills; what
// passes close rattles the soldier through the ordinary suppression rules (shared/suppression-rules.js), so its
// panic is as real, and as capped, as that of a near miss. Cover works: every round is cast through the voxels, and
// one that ends in a wall or in the sandbags frightens nobody behind it.
//
// fx: ['stray', ox, oy, oz, ex, ey, ez, hit]   one round from o to e; hit 1: it struck something there
//     ['flak', x, y, z]                        one burst in the air
import { applySuppression } from '../../../../shared/suppression-rules.js';
import { stanceEye } from '../../../../shared/player-stance.js';
import { PHYSICS } from '../../../../shared/player-movement.js';
import { INVASION_RULES } from '../../../../shared/invasion/rules.js';
import { raycastVoxels } from '../../../../shared/raycast.js';
import { mulberry32 } from '../../../../shared/noise.js';

export const STRAY = Object.freeze({
  /** Seconds between two bursts at one soldier in the first and in the last wave, times a random factor. */
  everyS: Object.freeze([13, 5.5]), jitter: Object.freeze([0.5, 1.6]),
  /** Between the assaults: from this wave on, and that much rarer. */
  build: Object.freeze({ fromWave: 2, factor: 3.5 }),
  /** A soldier is left alone this long after coming back, and this far behind the post. */
  settleMs: 5000, rear: 110,
  /** Bursts under way at once; whoever stands this near to a burst waits for his own. */
  bursts: 5, crowd: 14, crowdMs: 2500,
  /** The gun that nobody sees: metres away, metres up, radians off the enemy's side. */
  range: Object.freeze([80, 150]), height: Object.freeze([5, 20]), arc: 0.8, tries: 6,
  /** m/s; a round that hits nothing flies on this far. */
  speed: 300, past: 60,
  /** Cover may stop it this far in front of the soldier: dirt on the parapet is part of the show. */
  hitWithin: 12,
  /** Closest pass of a round and how much it rattles there; nothing at `radius`. */
  panic: Object.freeze({ radius: 3.4, gain: 0.17 }),
  /** [weight, shots, gap ms, metres past the head]; a rake walks across the soldier. */
  patterns: Object.freeze({
    snap: Object.freeze([2, [1, 2], 300, [0.35, 1.1]]),
    burst: Object.freeze([4, [5, 9], 80, [0.45, 2.2]]),
    rake: Object.freeze([2, [12, 18], 70, [0.5, 1.4]]),
    flak: Object.freeze([2.6, [4, 7], 260, [0, 0]]),
  }),
  rakeWidth: 7,
  flak: Object.freeze({ up: Object.freeze([13, 28]), side: 14, radius: 32, gain: 0.18 }),
});

const round1 = n => Math.round(n * 10) / 10;
export const headOf = p => p.y + stanceEye(PHYSICS.eye, p.crouch, p.proneT);
/** Humans that can be frightened: alive, on foot, not just spawned. */
export const exposed = (policy, now) => policy.humanIds().map(id => policy.engine.entities.get(id))
  .filter(p => p?.state === 'alive' && !p.vehicleId && !(p.spawnProtectedUntil > now));

/** Rattle every exposed soldier within `radius` of (x, y, z) that has a free line to it. */
export function rattle(policy, x, y, z, radius, gain) {
  const now = policy.engine.now;
  for (const p of exposed(policy, now)) {
    const head = headOf(p), dx = x - p.x, dy = y - head, dz = z - p.z, d = Math.hypot(dx, dy, dz);
    if (d >= radius || (d > 1 && raycastVoxels(policy.engine.solidAt, p.x, head, p.z, dx, dy, dz, d - 1))) continue;
    applySuppression(p, gain * (1 - d / radius), now);
  }
}

export function createStrayFire(policy) {
  const S = STRAY, engine = policy.engine;
  let rand = mulberry32(0x57a7), next = new Map(), bursts = [], arrivals = [];
  const between = ([a, b]) => a + (b - a) * rand();
  const cast = (o, d, length) => raycastVoxels(engine.solidAt, o[0], o[1], o[2], d[0], d[1], d[2], length);

  function wait(phase) {
    const k = Math.min(1, Math.max(0, (policy.waves.wave - 1) / (INVASION_RULES.waves - 1)));
    return (S.everyS[0] + (S.everyS[1] - S.everyS[0]) * k) * between(S.jitter) * 1000 * (phase === 'build' ? S.build.factor : 1);
  }

  /** The firing line of one round at a point beside the head of `p`: { from, to, dir, dist, hit, end }. */
  function trace(from, to) {
    const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2], dist = Math.hypot(dx, dy, dz) || 1;
    const dir = [dx / dist, dy / dist, dz / dist], hit = cast(from, dir, dist + S.past), t = hit ? hit.t : dist + S.past;
    return { from, dist, t, hit: !!hit, end: [from[0] + dir[0] * t, from[1] + dir[1] * t, from[2] + dir[2] * t] };
  }

  /** A spot on the enemy's side from which the rounds reach the soldier, or the cover right in front of them. */
  function gunFor(p) {
    const size = engine.dimensions ?? engine.world.dimensions, head = headOf(p);
    for (let i = 0; i < S.tries; i++) {
      const angle = (rand() * 2 - 1) * S.arc, range = between(S.range);
      const x = Math.min(size.sx - 3, p.x + Math.cos(angle) * range), z = Math.min(size.sz - 3, Math.max(3, p.z + Math.sin(angle) * range));
      if (x - p.x < 35) continue;
      const from = [x, policy.units.api.topY(x, z) + between(S.height), z], line = trace(from, [p.x, head + 0.4, p.z]);
      if (line.t >= line.dist - S.hitWithin) return from;
    }
    return null;
  }

  function open(p) {
    let pick = rand() * Object.values(S.patterns).reduce((sum, row) => sum + row[0], 0), kind = 'burst';
    for (const [id, row] of Object.entries(S.patterns)) if ((pick -= row[0]) <= 0) { kind = id; break; }
    const [, shots, gapMs, miss] = S.patterns[kind], count = Math.round(between(shots));
    if (kind === 'flak') {
      // Nobody sees flak through a roof.
      if (cast([p.x, headOf(p), p.z], [0, 1, 0], 12)) return false;
      bursts.push({ kind, id: p.id, at: engine.now, left: count, gapMs, x: p.x, z: p.z, y: headOf(p) });
      return true;
    }
    const from = gunFor(p);
    if (!from) return false;
    bursts.push({ kind, id: p.id, at: engine.now, left: count, count, gapMs, from, side: rand() < 0.5 ? -1 : 1, off: between(miss), up: 0.1 + rand() * 0.9 });
    return true;
  }

  function round(b) {
    if (b.kind === 'flak') {
      const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * S.flak.side;
      const x = b.x + Math.cos(a) * r, y = b.y + between(S.flak.up), z = b.z + Math.sin(a) * r;
      if (engine.solidAt(Math.floor(x), Math.floor(y), Math.floor(z))) return;
      policy.fx.push(['flak', round1(x), round1(y), round1(z)]);
      rattle(policy, x, y, z, S.flak.radius, S.flak.gain);
      return;
    }
    const p = engine.entities.get(b.id);
    if (p?.state !== 'alive') { b.left = 0; return; }
    const o = b.from, flight = Math.hypot(p.x - o[0], p.z - o[2]) / S.speed;
    const x = p.x + (p.vx || 0) * flight, z = p.z + (p.vz || 0) * flight, d = Math.hypot(x - o[0], z - o[2]) || 1;
    // Sideways metres past the head: a rake walks from one side to the other, over the head in the middle.
    const across = b.kind === 'rake' ? b.side * S.rakeWidth * (2 * (b.count - b.left) / Math.max(1, b.count - 1) - 1)
      : b.side * b.off * (0.7 + 0.6 * rand());
    const up = Math.max(b.up * (0.6 + 0.8 * rand()), Math.abs(across) < 0.5 ? 0.45 : 0.05);
    const line = trace(o, [x - (z - o[2]) / d * across, headOf(p) + up, z + (x - o[0]) / d * across]);
    policy.fx.push(['stray', ...o.map(round1), ...line.end.map(round1), line.hit ? 1 : 0]);
    arrivals.push({ at: engine.now + Math.min(line.t, line.dist) / S.speed * 1000, from: o, end: line.end });
  }

  /** A round is where it was aimed: whoever it passes is rattled. */
  function pass({ from, end }) {
    const R = S.panic, now = engine.now, dx = end[0] - from[0], dy = end[1] - from[1], dz = end[2] - from[2], len = dx * dx + dy * dy + dz * dz || 1;
    for (const p of exposed(policy, now)) {
      const px = p.x - from[0], py = headOf(p) - from[1], pz = p.z - from[2], t = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / len));
      const gap = Math.hypot(px - dx * t, py - dy * t, pz - dz * t);
      if (gap < R.radius && !(t === 1 && gap > 1.2)) applySuppression(p, R.gain * (1 - gap / R.radius), now);
    }
  }

  return {
    reset() { rand = mulberry32(0x57a7); next = new Map(); bursts = []; arrivals = []; },
    tick() {
      const now = engine.now, phase = policy.waves.phase, front = policy.lines.frontLine()?.def;
      if (!front || policy.finale.locked) { bursts.length = 0; return; }
      for (const b of bursts) while (b.left > 0 && now >= b.at) { round(b); b.left--; b.at += b.gapMs * (b.kind === 'flak' ? 0.5 + rand() : 1); }
      bursts = bursts.filter(b => b.left > 0);
      if (arrivals.length) { for (const a of arrivals) if (now >= a.at) pass(a); arrivals = arrivals.filter(a => now < a.at); }
      if (phase !== 'assault' && !(phase === 'build' && policy.waves.wave >= S.build.fromWave)) return;
      const crowd = exposed(policy, now);
      for (const p of crowd) {
        const due = next.get(p.id);
        if (due === undefined || now - due > 30000) { next.set(p.id, now + S.settleMs + rand() * wait(phase)); continue; }
        if (now < due || bursts.length >= S.bursts || p.x < front.post.x - S.rear) continue;
        if (!open(p)) { next.set(p.id, now + 900); continue; }
        next.set(p.id, now + wait(phase));
        for (const q of crowd) if (q !== p && Math.hypot(q.x - p.x, q.z - p.z) < S.crowd) next.set(q.id, Math.max(next.get(q.id) ?? 0, now + S.crowdMs));
      }
      if (next.size > 64) for (const id of next.keys()) if (!engine.entities.has(id)) next.delete(id);
    },
    /** Open a burst at soldier `id` now (tests, debug). */
    at(id, kind = null) { const p = engine.entities.get(id); if (!p) return false; if (!kind) return open(p); for (let i = 0; i < 60; i++) { const n = bursts.length; if (open(p)) { if (bursts[n].kind === kind) return true; bursts.length = n; } } return false; },
  };
}
