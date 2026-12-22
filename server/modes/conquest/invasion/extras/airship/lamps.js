// The two searchlights. Each sweeps the trench with a pool of light; whoever it settles on is marked after a moment,
// and the Choir's guns fire a salvo at him. Out of the light, a roof, a wall, smoke, or a shot into the lamp end it.
import { AIRSHIP, PARTS, PHASE } from '../../../../../../shared/invasion/extras/airship.js';
import { raycastVoxels } from '../../../../../../shared/raycast.js';

const L = AIRSHIP.lamp, M = AIRSHIP.mark;

export function createLamps(ship) {
  const { engine, api, policy, u, post, rand } = ship;
  const lamps = PARTS.lamps.map((part, i) => ({ id: part.id, spot: [part.x, part.y, part.z], x: post.x + 40, z: ship.u.z, held: 0,
    target: null, seenAt: 0, seen: false, scanAt: 0, restUntil: 0, phase: rand() * 6 + i * 3 }));
  let salvos = [], marked = new Map(), stopped = false;
  /** Read by the units' target search (units/api/targets.js). */
  const seenByGuns = ship.units.marked ??= new Map();
  seenByGuns.clear();

  /** Is the way from the lamp to the head of `p` free? */
  function shines(from, p) {
    const to = [p.x, p.y + 1.5, p.z], dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2], d = Math.hypot(dx, dy, dz) || 1;
    if (d > L.reach) return false;
    if (engine.projectiles?.smoke?.blocksSight?.(from, to, engine.now)) return false;
    return !raycastVoxels(engine.solidAt, from[0], from[1], from[2], dx / d, dy / d, dz / d, d - 0.3);
  }
  const valid = p => p?.state === 'alive' && !p.vehicleId && !(p.spawnProtectedUntil > engine.now) && policy.roles?.isDown?.(p) !== true;

  function mark(lamp, p) {
    const now = engine.now;
    lamp.held = 0; lamp.target = null; lamp.restUntil = now + L.restMs;
    marked.set(String(p.id), now + M.ms);
    seenByGuns.set(String(p.id), M.nearer);
    ship.fx('mark', String(p.id), M.ms);
    for (let i = 0; i < M.shells; i++) salvos.push({ at: now + i * M.gapMs, id: p.id, n: i });
  }

  function shell({ id, n }) {
    const p = engine.entities.get(id);
    if (p?.state !== 'alive') return;
    // The first one comes down where he was seen, the others where he has run to.
    const a = rand() * Math.PI * 2, r = n ? rand() * M.scatter : 0, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
    api.lob(u, { from: [post.x + 120, post.y + 24, post.z + (rand() - 0.5) * 90], to: [x, api.topY(x, z), z], flightMs: M.flightMs,
      damage: M.damage, radius: M.radius, structureDamage: M.structureDamage, style: 'howitzer' });
  }

  function look(lamp, from, now) {
    if (now < lamp.scanAt) return;
    lamp.scanAt = now + L.scanMs;
    if (lamp.target) {
      const p = engine.entities.get(lamp.target);
      const near = valid(p) && Math.hypot(p.x - lamp.x, p.z - lamp.z) < L.notice * 1.4;
      lamp.seen = near && shines(from, p);
      if (lamp.seen) lamp.seenAt = now;
      else if (!near || now - lamp.seenAt > L.lostMs) lamp.target = null;
      return;
    }
    if (now < lamp.restUntil) return;
    let best = null, bestD = L.notice;
    for (const p of engine.entities.values()) {
      if (!valid(p) || marked.has(String(p.id)) || lamps.some(o => o.target === p.id)) continue;
      const d = Math.hypot(p.x - lamp.x, p.z - lamp.z);
      if (d < bestD) { best = p; bestD = d; }
    }
    if (best && shines(from, best)) { lamp.target = best.id; lamp.seen = true; lamp.seenAt = now; }
  }

  function sweep(lamp, i, dt, now) {
    const from = ship.at(lamp.spot), blind = !ship.alive('gondola');
    // Nobody at the wheel, nobody at the lamps: they only swing.
    if (!blind) look(lamp, from, now); else lamp.target = null;
    const p = lamp.target ? engine.entities.get(lamp.target) : null;
    const t = now / 1000 + lamp.phase;
    const wide = blind ? 26 : 15;
    const tx = p ? p.x : post.x + 7 + wide * Math.sin(t * 0.43), tz = p ? p.z : from[2] + (i ? 7 : -7) + 13 * Math.sin(t * 0.61 + 1);
    const dx = tx - lamp.x, dz = tz - lamp.z, d = Math.hypot(dx, dz), step = (p ? L.chase : L.roam) * dt;
    if (d > 60) { lamp.x = tx; lamp.z = tz; } else if (d > 1e-3) { const k = Math.min(1, step / d); lamp.x += dx * k; lamp.z += dz * k; }
    const lit = p && lamp.seen && Math.hypot(p.x - lamp.x, p.z - lamp.z) < L.radius;
    lamp.held = Math.max(0, lamp.held + (lit ? dt / L.holdS : -dt * L.decay));
    if (lit && lamp.held >= 1) mark(lamp, p);
  }

  return {
    lamps,
    tick(dt, dark) {
      const now = engine.now;
      if (marked.size) for (const [id, until] of marked) if (now >= until) { marked.delete(id); seenByGuns.delete(id); }
      if (salvos.length) { for (const s of salvos) if (now >= s.at) shell(s); salvos = salvos.filter(s => now < s.at); }
      if (dark || stopped || ship.phase === PHASE.LEAVE) { for (const lamp of lamps) { lamp.held = 0; lamp.target = null; } return; }
      if (Math.abs(u.x - post.x) > 95) return;
      lamps.forEach((lamp, i) => { if (ship.alive(lamp.id)) sweep(lamp, i, dt, now); });
    },
    stop() { stopped = true; salvos = []; marked.clear(); seenByGuns.clear(); },
    /** [x, z, held %] of the bow and the stern light, or null while neither burns. */
    snapshot() {
      if (stopped || engine.now < ship.emp || Math.abs(u.x - post.x) > 95 || ship.phase === PHASE.LEAVE) return null;
      const out = [];
      for (const lamp of lamps) out.push(Math.round(lamp.x * 10) / 10, Math.round(lamp.z * 10) / 10, ship.alive(lamp.id) ? Math.round(Math.min(1, lamp.held) * 100) : -1);
      return out;
    },
  };
}
