// Where the squad stands: firing positions surveyed behind the front line's walls
// and terrain, the soldiers' places in them by kit, the guards sent behind a fresh
// hole in the wall, and free spots around an ordered point.
import { raycastVoxels } from '../../../../../shared/raycast.js';
import { flat } from './rules.js';

export function createPositions(squad) {
  const { policy, rules, solid } = squad;
  let slots = [], slotFront = null, slotVersion = -1, surveyedAt = -Infinity;
  /** bot id -> { slot, since, arrived } */
  const posts = new Map();
  /** Fresh holes: { x, y, z, side, line, until, called } */
  let breaches = [];
  const crowd = [];

  /** True when a standing wall lies between `u` and the ground at (x, z). */
  function walledOff(u, x, z) {
    const dx = x - u.x, dz = z - u.z, steps = Math.ceil(Math.hypot(dx, dz) / 0.4);
    for (let i = 1; i < steps; i++) if (policy.structures.blockingAt(u.x + dx * i / steps, u.z + dz * i / steps)) return true;
    return false;
  }

  function feetAt(cx, cz, ref, range) {
    for (let k = 0; k <= range * 2; k++) {
      const y = ref + (k & 1 ? (k + 1) >> 1 : -(k >> 1));
      if (y > 0 && solid(cx, y - 1, cz) && !solid(cx, y, cz) && !solid(cx, y + 1, cz)) return y;
    }
    return null;
  }

  /** Firing positions of a line: behind its structures, behind waist-high terrain, then an open arc. */
  function survey(line, now) {
    const post = line.def.post, ref = Math.floor(post.y);
    const zone = line.def.buildZone ?? { x0: post.x - 20, x1: post.x + 50, z0: post.z - 60, z1: post.z + 60 };
    const found = [], seen = new Set();
    const add = (cx, cz, at, score, crouch, minOpen = 5, extra = null) => {
      const key = cx * 4096 + cz;
      if (seen.has(key)) return;
      const y = feetAt(cx, cz, at, 6);
      if (y === null) return;
      const hit = raycastVoxels(solid, cx + 0.5, y + 1.6, cz + 0.5, 1, 0, 0, 16);
      const open = hit ? hit.t : 16;
      if (open < minOpen) return;
      seen.add(key);
      // On a firing step the last half metre decides between looking over the wall and staring at it.
      const step = (feetAt(cx - 2, cz, y, 3) ?? y) < y;
      found.push({ key, step, x: cx + 0.5, y: y + 0.02, z: cz + 0.5, score: score + open / 32, crouch, bot: null, overrunUntil: 0, turret: false, breach: false, ...extra });
    };
    const guns = policy.structures.list().filter(s => s.stage < 3 && (s.kind === 'mgturret' || s.kind === 'atturret' || s.kind === 'railgun'));
    for (const s of policy.structures.list()) {
      if (s.stage >= 3 || !s.def.blocksNav || s.kind === 'mgturret' || s.kind === 'atturret' || s.kind === 'railgun' || s.kind === 'traps') continue;
      if (s.line !== line.n && (s.x < zone.x0 || s.x > zone.x1)) continue;
      if (s.x < post.x - 40 || Math.abs(s.z - post.z) > 140) continue;
      const low = s.kind === 'sandbags' || s.kind === 'ammo';
      const turret = guns.some(g => flat(g, s) < 9) ? { turret: true } : null;
      for (const [x, y, z] of s.cells) {
        if (y !== s.y) continue;
        add(x - 1, z, s.y, low ? 6.5 : 6, low, low ? 5 : 2.5, turret);
        add(x - 2, z, s.y, 4.5, false, 5, turret);
      }
    }
    // Once walls stand, the line is the walls: no soldier digs in east of them.
    const frontX = found.length >= 3 ? Math.max(...found.map(slot => slot.x)) : Infinity;
    // Back from a hole and to both sides of it: a crossfire on whatever comes through.
    for (const b of breaches) {
      if (b.until <= now || b.line !== line.n) continue;
      for (const dz of [-4, 4, 0]) add(Math.floor(b.x - rules.breachBack), Math.floor(b.z + dz), Math.floor(b.y), 5.5, false, 3, { breach: true });
    }
    const x0 = Math.floor(Math.max(zone.x0, post.x - 8)), x1 = Math.floor(Math.min(zone.x1, post.x + 40, frontX));
    const z0 = Math.floor(Math.max(zone.z0, post.z - 70)), z1 = Math.floor(Math.min(zone.z1, post.z + 70));
    for (let cz = z0; cz <= z1; cz += 3) {
      for (let cx = x0; cx <= x1; cx += 2) {
        const y = feetAt(cx, cz, ref, 6);
        if (y === null || !solid(cx + 1, y, cz) || solid(cx + 1, y + 1, cz)) continue;
        add(cx, cz, y, 3 - Math.max(0, cx - post.x - 26) / 6, true);
      }
    }
    for (let i = 0; i < 14; i++) {
      const off = i - 6.5;
      add(Math.floor(post.x + 15 - Math.abs(off) * 1.2), Math.floor(post.z + off * 6.5), ref, 0.5, false, 2);
    }
    found.sort((a, b) => b.score - a.score);
    const out = [], gap = rules.slotSpacing ** 2;
    for (const slot of found) {
      if (out.length >= rules.maxSlots) break;
      if (out.every(o => (o.x - slot.x) ** 2 + (o.z - slot.z) ** 2 >= gap)) out.push(slot);
    }
    return out;
  }

  /** What a kit prefers about a position, small against the wall itself. */
  function kitBias(kit, slot, post) {
    switch (kit) {
      // The medic stays central and a step back, so the aura and the walk to a body are short.
      case 'medic': return -Math.abs(slot.z - post.z) / 9 - (slot.breach ? 3 : 0);
      case 'support': return -Math.abs(slot.z - post.z) / 14;
      case 'engineer': return slot.turret ? 1.6 : 0;
      case 'recon': return (slot.y - post.y) * 0.25 - (slot.breach ? 2 : 0);
      default: return slot.breach ? 1 : 0;
    }
  }

  function chooseSlot(p, rank, count, now, avoid = null) {
    const post = policy.lines.frontLine().def.post, kit = squad.kitOf(p);
    const zWant = post.z + ((rank + 0.5) / Math.max(1, count) - 0.5) * Math.min(110, count * 16);
    let best = null, bestScore = -Infinity;
    for (const slot of slots) {
      if (slot.bot !== null || slot.overrunUntil > now || slot === avoid) continue;
      let score = slot.score + kitBias(kit, slot, post) - Math.abs(slot.z - zWant) / 7 - Math.max(0, post.x - slot.x) / 6;
      // Giving ground goes west.
      if (avoid && slot.x > avoid.x - 3) score -= 8;
      if (score > bestScore) { bestScore = score; best = slot; }
    }
    if (best) best.bot = String(p.id);
    return best;
  }

  function release(id) {
    const held = posts.get(id);
    if (held?.slot && held.slot.bot === id) held.slot.bot = null;
    posts.delete(id);
  }

  function take(id, slot, now) {
    release(id);
    if (slot) { slot.bot = id; posts.set(id, { slot, since: now, arrived: false }); }
  }

  /** Resurvey after a new front or changed walls; soldiers keep a position that survived. */
  function refresh(line, now) {
    const version = policy.structures.version;
    const live = breaches.filter(b => b.until > now);
    const stale = live.length !== breaches.length;
    breaches = live;
    if (slotFront === line.n && !stale && (version === slotVersion || now - surveyedAt < rules.surveyMs)) return;
    slotFront = line.n; slotVersion = version; surveyedAt = now;
    slots = survey(line, now);
    // A position that survived the change keeps its soldier, unless walls now offer better ones.
    const byKey = new Map(slots.map(slot => [slot.key, slot]));
    let walled = slots.filter(slot => slot.score >= 4.5).length;
    for (const [id, held] of posts) {
      const same = byKey.get(held.slot.key);
      const good = same?.score >= 4.5;
      if (same && same.bot === null && (good || walled <= 0)) {
        same.bot = id; held.slot = same;
        if (good) walled--;
      } else posts.delete(id);
    }
  }

  /** The nearest free soldiers go behind each fresh hole. */
  function manBreaches(bots, busy, now) {
    for (const b of breaches) {
      if (b.line !== slotFront) continue;
      const open = slots.filter(slot => slot.breach && Math.abs(slot.x - b.x) < rules.breachBack + 3 && Math.abs(slot.z - b.z) < 7);
      let guards = open.filter(slot => slot.bot !== null).length;
      while (guards < rules.breachGuards) {
        const slot = open.find(s => s.bot === null && s.overrunUntil <= now);
        if (!slot) break;
        let best = null, bestD = 55;
        for (const p of bots) {
          const id = String(p.id), kit = squad.kitOf(p);
          if (busy(id) || kit === 'medic' || kit === 'recon' || posts.get(id)?.slot.breach) continue;
          const d = flat(p, slot);
          if (d < bestD) { bestD = d; best = p; }
        }
        if (!best) break;
        take(String(best.id), slot, now);
        guards++;
        if (!b.called) { b.called = true; squad.voice.say(best, 'breach', { args: [b.side] }); }
      }
    }
  }

  return {
    posts, walledOff, feetAt, chooseSlot, release, take, refresh, manBreaches,
    list: () => slots,
    slotOf: id => posts.get(String(id))?.slot ?? null,

    onBreach(line, side, x, y, z, now) {
      if (breaches.some(b => Math.hypot(b.x - x, b.z - z) < 8)) return;
      breaches.push({ line, side, x, y, z, until: now + rules.breachMs, called: false });
      if (breaches.length > 4) breaches.shift();
      surveyedAt = -Infinity; slotVersion = -1;
    },

    /** Is a soldier's position given up: overrun by ground units, or never reached? */
    lost(slot, held, now) {
      crowd.length = 0;
      policy.units.grid.query(slot.x, slot.z, rules.overrunRadius, crowd);
      let ground = 0;
      for (const u of crowd) if (u.alive && u.def.nav !== 'air' && !walledOff(u, slot.x, slot.z)) ground++;
      const late = !held.arrived && now - held.since > rules.slotTimeoutMs;
      if (ground < rules.overrunUnits && !late) return false;
      slot.overrunUntil = now + (late ? 60000 : rules.overrunMs);
      return true;
    },

    /** Up to `count` standing places around an ordered point: surveyed positions first, then open ground. */
    spotsAround(at, count) {
      const out = [], far = s => out.every(o => flat(o, s) >= rules.slotSpacing);
      const near = slots.filter(s => flat(s, at) < 9 && Math.abs(s.y - at.y) < 5).sort((a, b) => flat(a, at) - flat(b, at));
      for (const s of near) if (out.length < count && far(s)) out.push({ x: s.x, y: s.y, z: s.z, crouch: s.crouch });
      for (let ring = 0; ring < 4 && out.length < count; ring++) {
        const n = ring ? 6 + ring * 2 : 1;
        for (let k = 0; k < n && out.length < count; k++) {
          // West of the point first: the ping is where the squad looks from, not where it blocks the view.
          const a = Math.PI + (k & 1 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI * 2 / n);
          const cx = Math.floor(at.x + Math.cos(a) * ring * 2.8), cz = Math.floor(at.z + Math.sin(a) * ring * 2.8);
          const y = feetAt(cx, cz, Math.floor(at.y + 0.1), 3);
          if (y === null) continue;
          const spot = { x: cx + 0.5, y: y + 0.02, z: cz + 0.5, crouch: false };
          if (far(spot)) out.push(spot);
        }
      }
      return out;
    },

    reset() {
      slots = []; slotFront = null; slotVersion = -1; surveyedAt = -Infinity;
      posts.clear(); breaches = [];
    },
  };
}
