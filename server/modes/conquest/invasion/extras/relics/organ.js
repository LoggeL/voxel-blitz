// THE PIPE ORGAN: six rocket pipes on the shoulder. Holding the trigger climbs the scale, letting go plays it: one
// rocket a note, spread over what is in front, or all on one machine while the aim is held. Six notes are a chord.
import { RELICS, launchPipe, notesFor, steerPipe } from '../../../../../../shared/invasion/extras/relics.js';
import { blast } from '../../support/blast.js';

const R = RELICS.organ;
/** Rockets a machine is worth before the next one gets its first. */
const WORTH = Object.freeze({ light: 1, medium: 1, heavy: 2, siege: 3 });

export function createOrgan(kit, toss) {
  let rockets = [], serial = 0;
  // Explosions go out as this relic's own `pop`: the client flies the same rocket and must know which one it was.
  let popped = null;
  const ctx = Object.create(kit, { fx: { value: (kind, x, y, z) => { if (popped) kit.push('pop', popped.id, x, y, z, popped.note); } } });

  /** What the rockets go for, best first; the same machine may stand in it more than once. */
  function targets(p, n, focus) {
    const a = kit.aim(p), found = [];
    for (const u of kit.units.units.values()) {
      if (!u.alive) continue;
      const dx = u.x - a.x, dy = u.y + u.def.height * 0.55 - a.y, dz = u.z - a.z, d = Math.hypot(dx, dy, dz);
      if (d > R.range + u.def.radius) continue;
      const off = Math.acos(Math.min(1, (dx * a.dx + dy * a.dy + dz * a.dz) / (d || 1)));
      if (off > (focus ? R.focusCone : R.cone) + Math.atan2(u.def.radius, d)) continue;
      found.push({ u, score: off * (focus ? 3 : 1) + d * 0.004 });
    }
    found.sort((x, y) => x.score - y.score);
    const seen = [];
    // The view is checked from well above the head: they climb first and fly over what the soldier stands behind.
    for (const { u } of found.slice(0, 14)) if (kit.sees(a.x, a.y + 3.5, a.z, u, 0.9)) { seen.push(u); if (focus || seen.length >= n) break; }
    if (!seen.length) return [];
    const out = [];
    for (let round = 0; out.length < n; round++) {
      let any = false;
      for (const u of seen) if (out.length < n && round < (WORTH[u.def.armor] ?? 1)) { out.push(u); any = true; }
      if (!any) for (let i = 0; out.length < n; i++) out.push(seen[i % seen.length]);
    }
    return out;
  }

  function play(c) {
    const p = c.player, afford = Math.max(1, Math.floor(c.charge / R.cost));
    const n = Math.min(notesFor(kit.now - c.data.since), afford), focus = c.data.focus;
    c.data.since = 0;
    c.busyUntil = kit.now + R.everyMs;
    const list = targets(p, n, focus), first = serial + 1;
    const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
    const x = p.eyeX + rx * 0.3, y = p.eyeY + 0.28, z = p.eyeZ + rz * 0.3;
    const volley = { left: n, full: n === R.notes, x: 0, y: 0, z: 0, landed: 0 };
    for (let i = 0; i < n; i++) {
      const r = launchPipe({ x, y, z }, i, n, p.yaw, p.pitch);
      Object.assign(r, { id: ++serial, note: i, owner: p, target: list[i] ?? null, volley });
      rockets.push(r);
    }
    kit.push('volley', String(p.id), first, x, y, z, p.yaw, p.pitch, n, ...list.map(u => u.n));
    return { cost: n * R.cost };
  }

  function pop(r, struck) {
    popped = r;
    if (struck) kit.cut(struck, R.rocket.damage * 0.5, R.rocket.part, r.owner, R.key, [r.x, r.y, r.z]);
    blast(ctx, r.owner, r.x, r.y, r.z, { radius: R.rocket.radius, damage: R.rocket.damage, key: R.key, style: 'rocket', minShare: 0.25 });
    popped = null;
    const v = r.volley;
    v.x += r.x; v.y += r.y; v.z += r.z; v.landed++;
    if (--v.left > 0 || !v.full) return;
    // The last of six: the chord, in the middle of where they came down (or on the last one, if they are far apart).
    let x = v.x / v.landed, y = v.y / v.landed, z = v.z / v.landed;
    if (Math.hypot(x - r.x, z - r.z) > 9 || kit.solid(x, y, z)) ({ x, y, z } = r);
    kit.push('chord', x, y, z);
    blast(kit, r.owner, x, y, z, { radius: R.chord.radius, damage: R.chord.damage, key: R.key, style: 'rocket', los: false, minShare: 0.2 });
    for (const u of [...kit.around(x, z, R.chord.radius)]) {
      if (!u.alive || Math.abs(u.y - y) > 7) continue;
      const dx = u.x - x, dz = u.z - z, d = Math.hypot(dx, dz) || 1;
      if (!toss.toss(u, dx / d * R.chord.toss, 9, dz / d * R.chord.toss, { owner: r.owner, key: R.key, load: 30, far: false })) kit.stagger(u, R.chord.staggerMs, 5000);
    }
  }

  function fly(r, dt) {
    const u = r.target?.alive ? r.target : null, x = r.x, y = r.y, z = r.z;
    steerPipe(r, u?.x, u ? u.y + u.def.height * 0.55 : 0, u?.z, dt);
    const dx = r.x - x, dy = r.y - y, dz = r.z - z, d = Math.hypot(dx, dy, dz) || 1e-6;
    const wall = kit.ray(x, y, z, dx, dy, dz, d);
    if (wall) {
      const t = Math.max(0, wall.t - 0.15) / d;
      r.x = x + dx * t; r.y = y + dy * t; r.z = z + dz * t;
      pop(r, null);
      return false;
    }
    for (const other of [...kit.around(r.x, r.z, 0.7)]) {
      if (r.y < other.y - 0.4 || r.y > other.y + other.def.height + 0.4) continue;
      pop(r, other);
      return false;
    }
    if (r.age * 1000 > R.rocket.lifeMs || !kit.inBounds(r.x, r.z, 1)) { pop(r, null); return false; }
    return true;
  }

  return {
    reset() { rockets = []; },
    begin(c) { c.data.since = 0; c.data.focus = false; },
    use(c, what, on) {
      if (what === 'b') { c.data.focus = on !== '0'; return { quiet: true }; }
      if (what === 'a') {
        if (c.data.since) return 'busy';
        c.data.since = kit.now;
        return {};
      }
      return what === 'r' && c.data.since ? play(c) : 'use';
    },
    idle: (c, what) => what !== 'a',
    hold() {},
    tick(dt) {
      if (!rockets.length) return;
      const flying = rockets;
      rockets = [];
      for (const r of flying) if (fly(r, dt)) rockets.push(r);
    },
  };
}
