// THE COLLECTION: a fire pot out of a CENSER, on its chain. Thrown, it hangs in the air and takes everybody small
// enough up to it, round and round and closer; then it shuts, and lets go of what is left in all directions.
import { RELICS } from '../../../../../../shared/invasion/extras/relics.js';
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { smooth } from '../../units/util.js';

const R = RELICS.censer;

export function createCenser(kit, toss) {
  let pots = [], wells = [];

  function launch(c) {
    const p = c.player, a = kit.aim(p);
    const pot = { c, x: a.x + a.dx * 0.6, y: a.y, z: a.z + a.dz * 0.6, vx: a.dx * R.speed, vy: a.dy * R.speed + R.lift, vz: a.dz * R.speed,
      until: kit.now + R.flyMs, crowd: 0 };
    c.data.pot = pot;
    pots.push(pot);
    kit.push('lob', String(p.id), pot.x, pot.y, pot.z, pot.vx, pot.vy, pot.vz);
  }

  function fly(pot, dt) {
    const steps = Math.max(1, Math.ceil(Math.hypot(pot.vx, pot.vy, pot.vz) * dt / 0.5)), h = dt / steps;
    pot.vy -= R.gravity * dt;
    for (let i = 0; i < steps; i++) {
      const x = pot.x + pot.vx * h, y = pot.y + pot.vy * h, z = pot.z + pot.vz * h;
      if (kit.solid(x, y, z) || !kit.inBounds(x, z) || y < 1) return open(pot);
      pot.x = x; pot.y = y; pot.z = z;
      for (const u of kit.around(x, z, 0.5)) if (y > u.y - 0.3 && y < u.y + u.def.height + 0.3) return open(pot);
    }
    if (kit.now >= pot.until) return open(pot);
    // It knows a crowd when it is over one: past the thickest of it, it stops by itself.
    let n = 0;
    for (const u of kit.around(pot.x, pot.z, R.crowdRadius)) if (kit.small(u) && Math.abs(u.y - pot.y) < 9) n++;
    if (n < pot.crowd && pot.crowd >= R.crowd) return open(pot);
    pot.crowd = Math.max(pot.crowd, n);
    return true;
  }

  /** It stops where it is, as high over the ground as the air above allows. */
  function open(pot) {
    let floor = pot.y;
    for (let i = 0; i < 12 && !kit.solid(pot.x, floor - 0.1, pot.z); i++) floor--;
    let y = Math.max(pot.y, Math.floor(floor) + 0.5);
    for (let i = 0; i < 6 && y < Math.floor(floor) + R.height && !kit.solid(pot.x, y + 1.2, pot.z); i++) y += 0.5;
    const c = pot.c, w = { c, x: pot.x, y, z: pot.z, at: kit.now, until: kit.now + R.holdMs, held: new Map(), shut: false };
    c.data.pot = null;
    c.data.well = w;
    wells.push(w);
    kit.push('well', String(c.player.id), w.x, w.y, w.z, R.holdMs);
    return false;
  }

  function take(w) {
    if (w.held.size >= R.held) return;
    for (const u of [...kit.around(w.x, w.z, R.radius)]) {
      if (w.held.size >= R.held) return;
      if (w.held.has(u.n) || !kit.small(u) || !toss.canToss(u) || Math.abs(u.y - w.y) > 9 || !kit.sees(w.x, w.y, w.z, u, 0.8)) continue;
      const dx = u.x - w.x, dz = u.z - w.z, landed = u.motion?.landed ?? u.motion?.onLand ?? null;
      w.held.set(u.n, u);
      u.api.setState(u, UNIT_STATE.STAGGER, R.holdMs + 1500);
      const slot = w.held.size;
      u.motion = {
        kind: 'relicwell', t: 0, landed, x0: u.x, y0: u.y, z0: u.z, r0: Math.max(0.5, Math.hypot(dx, dz)), a0: Math.atan2(dz, dx),
        up: (slot * 0.618 % 1 - 0.5) * 3.2 - u.def.height * 0.5, rim: 1.1 + (slot % 4) * 0.45,
        step(unit, dt) {
          this.t += dt;
          if (w.shut) { release(w, unit, this); return false; }
          const k = smooth(Math.min(1, this.t / 1.15)), r = this.r0 + (this.rim - this.r0) * k;
          const a = this.a0 + (this.t * 1.2 + this.t * this.t * 1.5);
          const x = w.x + Math.cos(a) * r, z = w.z + Math.sin(a) * r;
          const y = this.y0 + (w.y + this.up - this.y0) * smooth(Math.min(1, this.t / 0.6));
          // Not through a wall: it scrapes along until the way is free.
          if (!kit.solid(x, y + 0.5, z)) {
            unit.vx = (x - unit.x) / dt; unit.vy = (y - unit.y) / dt; unit.vz = (z - unit.z) / dt;
            unit.x = x; unit.z = z;
            if (!kit.solid(x, y, z)) unit.y = y;
          }
          return false;
        },
      };
      kit.push('toss', u.n, 0, 0, 0);
    }
  }

  function release(w, u, motion) {
    let dx = u.x - w.x, dz = u.z - w.z;
    const d = Math.hypot(dx, dz) || 1, v = R.toss * (0.75 + kit.rand() * 0.5) * (w.share ?? 0.4);
    dx /= d; dz /= d;
    u.motion = null;
    const live = !w.share || !kit.graze(u, R.damage * w.share * 0.5, w.c.player, R.key, { from: [w.x, w.y, w.z] });
    if (!live) return;
    // From inside the crowd outward; whoever hung in a wall drops down its face.
    if (toss.toss(u, dx * v, 6 + kit.rand() * 4, dz * v, { owner: w.share ? w.c.player : null, key: R.key, load: R.damage * (w.share ?? 0) * 0.7, far: false }) && u.motion) {
      const own = u.motion.onLand;
      u.motion.onLand = (unit, api) => { motion.landed?.(unit, api); own?.(unit, api); };
    }
  }

  function shut(w) {
    w.shut = true;
    w.share = Math.max(0.35, Math.min(1, (kit.now - w.at) / R.holdMs));
    w.c.data.well = null;
    w.c.busyUntil = kit.now + R.everyMs;
    const p = w.c.player, from = [w.x, w.y, w.z];
    kit.push('crush', String(p.id), w.x, w.y, w.z, w.held.size, w.share);
    for (const u of w.held.values()) if (u.alive && u.motion?.kind === 'relicwell') release(w, u, u.motion);
    for (const u of [...kit.around(w.x, w.z, R.radius * 0.6)]) {
      if (u.alive && !w.held.has(u.n) && Math.abs(u.y - w.y) < 8) {
        kit.cut(u, R.heavy * w.share, R.part * w.share, p, R.key, from);
        if (u.alive) kit.stagger(u, 1200, 5000);
      }
    }
  }

  return {
    reset() { pots = []; wells = []; },
    begin(c) { c.data.pot = c.data.well = null; },
    end(c) {
      pots = pots.filter(pot => pot.c !== c);
      if (c.data.well) shut(c.data.well);
    },
    idle: c => !!(c.data.pot || c.data.well),
    use(c, what) {
      if (what !== 'a' && what !== 'b') return 'use';
      if (c.data.pot) { c.data.pot.until = kit.now; return { quiet: true }; }
      if (c.data.well) { shut(c.data.well); return { quiet: true }; }
      if (what === 'b') return 'use';
      c.busyUntil = kit.now + R.throwMs + 60;
      c.blow = kit.now + R.throwMs;
      return { cost: R.cost };
    },
    hold(c) { if (c.blow && kit.now >= c.blow) { c.blow = null; launch(c); } },
    /** Its charge ran out in the air: it still finishes. */
    busy: c => !!(c.blow || c.data.pot || c.data.well),
    tick(dt) {
      if (pots.length) { const flying = pots; pots = []; for (const pot of flying) if (fly(pot, dt)) pots.push(pot); }
      if (!wells.length) return;
      for (const w of wells) {
        if (w.shut) continue;
        if (kit.now >= w.until) shut(w);
        else if (((kit.policy.units.tick + wells.indexOf(w)) & 3) === 0) take(w);
      }
      wells = wells.filter(w => !w.shut);
    },
  };
}
