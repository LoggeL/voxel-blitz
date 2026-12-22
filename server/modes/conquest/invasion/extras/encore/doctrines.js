// The doctrines that change more than a number. What is only a number (prices, pay, sight, build phases) rides on
// policy.terms and is read where it matters; see DOCTRINES in shared/invasion/extras/encore.js.
import { isGun } from '../../../../../../shared/invasion/build.js';
import { GLASS, SCORCH } from '../../../../../../shared/invasion/extras/encore.js';
import { TOWER_MODS } from '../../../../../../shared/invasion/tower-mods.js';

/** The nameless owner of a blast that is on our side: an ownerless one hurts soldiers. */
const OURS = Object.freeze({ id: '', team: 'alpha' });
const round1 = n => Math.round(n * 10) / 10;

export function createDoctrines(policy) {
  let id = null, known = new WeakSet(), guns = new Map(), charges = [], scorched = null;
  const { structures, lines, waves } = policy;

  /** LAST STAND: the keep is gone from the plan before the first machine is seen. */
  function strikeKeep() {
    const keep = lines.lines.at(-1);
    if (!keep || keep.n === lines.front || lines.lines.length < 2) return;
    keep.state = 'lost';
    keep.capture = 1;
    policy.onLinesChanged();
  }

  const oneLane = plan => (plan && id === 'openhouse'
    ? { ...plan, pushes: plan.pushes.map(push => ({ ...push, sides: ['center'] })) } : plan);
  const basePlan = waves._plan.bind(waves);
  waves._plan = wave => oneLane(basePlan(wave));

  // NIGHT SHIFT: what a machine cannot see it does not shoot at. Walls it still finds by feel.
  const api = policy.units.api, baseFind = api.findEnemy;
  api.findEnemy = (u, opts = {}) => {
    const sight = policy.terms?.unitSight;
    return baseFind.call(api, u, sight && opts.prefer !== 'structure' ? { ...opts, range: (opts.range ?? 40) * sight } : opts);
  };

  // GLASS CANNONS: a tower that goes takes its neighbours along, one after the other.
  const baseLost = policy.onStructureLost?.bind(policy);
  policy.onStructureLost = (s, source) => {
    baseLost?.(s, source);
    if (id !== 'glass' || policy.phase !== 'live' || !isGun(s.kind)) return;
    const b = s.bounds, x = (b.x0 + b.x1) / 2, y = s.y + 1.6, z = (b.z0 + b.z1) / 2;
    policy.fx.push(['x_encore_glass', round1(x), round1(y), round1(z)]);
    api.explode(x, y, z, { ...GLASS.burst, style: 'shell' });
  };

  // SCORCHED EARTH: charges under the post that just fell, and the pay for it.
  const baseLine = policy.onLineLost.bind(policy);
  policy.onLineLost = (line, next) => {
    baseLine(line, next);
    if (id !== 'scorched' || !next) return;
    const post = line.def.post, now = policy.now;
    policy.fx.push(['x_encore_scorch', Math.round(post.x), Math.round(post.y), Math.round(post.z), SCORCH.afterMs]);
    for (let i = 0; i < SCORCH.charges; i++) {
      // The first one under the post itself, the rest in a widening spiral, so the field goes from the inside out.
      const r = SCORCH.spread * Math.sqrt(i / SCORCH.charges), a = i * 2.4 + line.n;
      charges.push({ at: now + SCORCH.afterMs + i * SCORCH.everyMs, x: post.x + Math.cos(a) * r, z: post.z + Math.sin(a) * r });
    }
    scorched = line.n;
    const paid = policy.economy.income(SCORCH.pay);
    if (paid) policy.fx.push(['supply', paid, 'fallback']);
  };

  function burn(now) {
    while (charges.length && now >= charges[0].at) {
      const { x, z } = charges.shift(), y = api.groundY(x, z);
      if (y > 0) api.explode(x, y + 0.6, z, { radius: SCORCH.radius, damage: SCORCH.damage, terrain: 1.8, style: 'shell', owner: OURS });
      for (const s of structures.near(x, z, SCORCH.radius)) if (s.line === scorched) structures.damage(s.id, s.maxHp * 2, null, { x, z });
    }
    // Nobody comes back to that line: its plans are waste paper.
    if (charges.length) return;
    const upkeep = structures.upkeep;
    for (const [key, plan] of upkeep.plans) if (plan.line === scorched) upkeep.plans.delete(key);
    upkeep.revision++;
    scorched = null;
  }

  /** A gun tower the doctrine sees for the first time. */
  function meet(s) {
    if (id === 'glass') {
      s.maxHp = Math.round(s.maxHp * GLASS.hp);
      s.hp = Math.min(s.hp, s.maxHp);
    } else if (id === 'laststand' && !s.data.mod && TOWER_MODS[s.kind]) {
      if (s.building) return false;
      s.data.mod = 1;
      s.data.modGift = true;
      policy.fx.push(['tower_mod', s.id, 1]);
    }
    structures.revision++;
    return true;
  }

  /** The wait of `gun[key]` that just began ends early. */
  function hurry(gun, key, now, seen) {
    const at = gun[key];
    if (!(at > now) || seen[key] === at) return;
    gun[key] = seen[key] = now + (at - now) * GLASS.wait;
  }

  return {
    reset() {
      id = scorched = null;
      known = new WeakSet();
      guns = new Map();
      charges = [];
    },

    begin(next) {
      id = next;
      if (id === 'laststand') strikeKeep();
      // The forecast on the screen was drawn before anybody voted.
      if (waves.phase === 'build' && waves.plan) waves.plan = waves._plan(waves.wave + 1);
    },

    tick(now) {
      if (charges.length) burn(now);
      if (id !== 'glass' && id !== 'laststand') return;
      for (const s of structures.items.values()) {
        if (!isGun(s.kind)) continue;
        if (!known.has(s)) { if (!meet(s)) continue; known.add(s); }
        if (id !== 'glass') continue;
        let seen = guns.get(s.id);
        if (!seen) guns.set(s.id, seen = {});
        if (s.data.turret) hurry(s.data.turret, 'fireAt', now, seen);
        else if (s.data.gun) { hurry(s.data.gun, 'readyAt', now, seen); hurry(s.data.gun, 'dryUntil', now, seen); }
      }
      if (guns.size > structures.items.size + 40) for (const key of guns.keys()) if (!structures.items.has(key)) guns.delete(key);
    },
  };
}
