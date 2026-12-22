/**
 * Extra 'strider': the REFECTORY as a place. Its fight is units/behaviors/refectory.js; here is everything that comes of
 * soldiers standing on it, and when it comes at all.
 *
 *   plan      one wave of the match (8, 9 or 11, by the match seed) has it in a push up the middle instead of heavies of
 *             the same worth. Never in the finale: nothing new starts there, and that stage is the CATHEDRAL's.
 *   deck()    the moving deck of this tick for the movement code (server/sim/deck-ride.js, shared/moving-deck.js)
 *   covers()  the hall is solid for what is shot through it at riders, or by the guard at the trench
 *   guard     four riflemen on the roof; they ride where they stand
 *   boiler    an explosion in the open hatch, or `VALVE.seconds` beside the valve, sets it off
 *   wreck     where it lies, for whoever joins later
 */
import { BODY, DECK, GUARD_POSTS, HATCH, REFECTORY_ID, STRIDER_DECK, STRIDER_WAVES, VALVE } from '../../../../../../shared/invasion/extras/strider.js';
import { UNIT_DEFS, unitDef } from '../../../../../../shared/invasion/units/index.js';
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { deckHolds, deckToWorld, worldToDeck } from '../../../../../../shared/moving-deck.js';
import { boil } from '../../units/behaviors/refectory.js';

/** Share of a wave's points it takes the place of (the BASILICA's wave gives up as much). */
const WORTH = 0.2;
const GUARD = Object.freeze({ type: 'acolyte', range: 42, everyMs: 1700, aimMs: 600, shots: 3, gapMs: 150, damage: 7, spread: 0.035 });
const round2 = n => Math.round(n * 100) / 100;
const costOf = id => unitDef(id)?.cost ?? 0;

export function create(policy) {
  const engine = policy.engine;
  let unit = null, deck = null, at = -1, valve = 0, valveBy = null, dropped = null, wreck = null, riders = [];
  const local = { x: 0, y: 0, z: 0 }, world = { x: 0, y: 0, z: 0 };

  const poseOf = (u, out) => Object.assign(out, { x: u.x, y: u.y, z: u.z, yaw: u.yaw, roll: u.lean.roll, pitch: u.lean.pitch });
  const down = u => u.data.body.drop > BODY.drop * 0.85 && u.data.mode !== 'rise';
  const cooking = u => u.data.serve?.phase === 'open';
  const hatchOpen = u => u.alive && u.data.mode !== 'dying' && (down(u) || cooking(u) || policy.units.api.partLost(u, 'hatch'));

  /** Asked by every player's step: the first question of a tick moves the poses on. */
  function currentDeck() {
    if (!unit?.alive) return null;
    const now = policy.now;
    if (now !== at) {
      const fresh = !deck || deck.n !== unit.n;
      if (fresh) deck = { n: unit.n, space: STRIDER_DECK, pose: poseOf(unit, {}), last: poseOf(unit, {}), ladders: 0 };
      const last = deck.last;
      deck.last = now - at > 60 ? poseOf(unit, last) : deck.pose;
      deck.pose = poseOf(unit, deck.last === last ? deck.pose : last);
      deck.ladders = down(unit) ? 3 : 0;
      at = now;
    }
    return deck;
  }

  function toDeck(x, y, z) { return worldToDeck(STRIDER_DECK, currentDeck().pose, x, y, z, local); }

  /** Where the segment enters the hall, 0..1, or null. */
  function covers(x0, y0, z0, x1, y1, z1) {
    if (!unit?.alive || !currentDeck()) return null;
    if (Math.min(x0, x1) > unit.x + 11 || Math.max(x0, x1) < unit.x - 11 || Math.min(z0, z1) > unit.z + 11 || Math.max(z0, z1) < unit.z - 11) return null;
    const a = { ...toDeck(x0, y0, z0) }, b = toDeck(x1, y1, z1);
    let from = 0, to = 1;
    for (const [axis, lo, hi] of [['x', -DECK.halfX, DECK.halfX], ['y', 7, DECK.y - 0.1], ['z', -DECK.halfZ, DECK.halfZ]]) {
      const d = b[axis] - a[axis];
      if (Math.abs(d) < 1e-6) { if (a[axis] < lo || a[axis] > hi) return null; continue; }
      const t0 = (lo - a[axis]) / d, t1 = (hi - a[axis]) / d;
      from = Math.max(from, Math.min(t0, t1)); to = Math.min(to, Math.max(t0, t1));
    }
    // From inside it, or not through it.
    return from > 0 && from < to ? from : null;
  }

  function guardStep(u, post, dt) {
    const d = u.data, api = u.api, now = policy.now;
    if (!unit?.alive || !currentDeck()) return true;
    deckToWorld(STRIDER_DECK, deck.pose, post[0], DECK.y, post[1], world);
    u.vx = (world.x - u.x) / dt; u.vy = 0; u.vz = (world.z - u.z) / dt;
    u.x = world.x; u.y = world.y; u.z = world.z;
    if (now >= (d.lookAt ?? 0)) {
      d.lookAt = now + 300;
      // Whoever is on its roof comes first.
      const near = riders.filter(p => p.state === 'alive').map(p => ({ x: p.x, y: p.y, z: p.z, ref: p }));
      d.mark = near.sort((a, b) => (a.x - u.x) ** 2 + (a.z - u.z) ** 2 - (b.x - u.x) ** 2 - (b.z - u.z) ** 2)
        .find(t => api.canSee(u, t.x, t.y + 1.1, t.z)) ?? api.findEnemy(u, { range: GUARD.range });
    }
    const t = d.mark?.ref;
    if (!t || !(t.state === 'alive' || t.hp > 0)) { d.left = 0; return false; }
    api.aim(u, t.x, t.y + 1.1, t.z);
    api.face(u, t.x, t.z, 6, dt);
    if (d.left > 0) {
      if (now < d.shotAt) return false;
      d.left--;
      d.shotAt = now + GUARD.gapMs;
      api.hitscan(u, { from: [u.x - Math.sin(u.yaw) * 0.6, u.y + 1.45, u.z - Math.cos(u.yaw) * 0.6], to: [t.x, t.y + 1.1, t.z], damage: GUARD.damage, spread: GUARD.spread, range: GUARD.range + 10 });
      if (d.left === 0) { d.nextAt = now + GUARD.everyMs + (u.n % 5) * 130; api.setState(u, UNIT_STATE.IDLE); }
    } else if (now >= (d.nextAt ?? 0)) {
      d.left = GUARD.shots;
      d.shotAt = now + GUARD.aimMs;
      api.setState(u, UNIT_STATE.WINDUP, GUARD.aimMs);
    }
    return false;
  }

  function postGuard(u) {
    for (const post of GUARD_POSTS) {
      deckToWorld(STRIDER_DECK, poseOf(u, {}), post[0], DECK.y, post[1], world);
      const guard = policy.units.spawn(GUARD.type, world.x, world.y, world.z, { yaw: u.yaw, force: true });
      if (guard) guard.motion = { kind: 'crew', step: (g, dt) => guardStep(g, post, dt) };
    }
  }

  function blow(how, player) {
    if (!unit?.alive || !boil(unit, unit.api, how, player)) return false;
    dropped = null;
    valve = 0;
    if (player) {
      policy.fx.push(['x_strider_blow', how, String(player.id)]);
      if (player.deckRide) policy.extras.get('overkill')?.trick?.(String(player.id), 'boarding');
    }
    return true;
  }

  /** A grenade that falls into the open hatch goes off in there. */
  function watchHatch(now) {
    if (dropped) { if (now >= dropped.at) blow(1, dropped.player); return; }
    for (const p of engine.projectiles.active.values()) {
      if (p.child || !Number.isFinite(p.explodeAt) || p.owner?.unitBody || !p.owner) continue;
      if (Math.abs(p.x - unit.x) > 14 || Math.abs(p.z - unit.z) > 14) continue;
      const l = toDeck(p.x, p.y, p.z);
      if (Math.hypot(l.x - HATCH.x, l.z - HATCH.z) > HATCH.r || l.y < 11 || l.y > 13.3) continue;
      p.vx = p.vy = p.vz = 0;
      p.explodeAt = now + 350;
      dropped = { at: now + 500, player: p.owner };
      deckToWorld(STRIDER_DECK, currentDeck().pose, HATCH.x, HATCH.y, HATCH.z, world);
      policy.fx.push(['x_strider_hatch', round2(world.x), round2(world.y), round2(world.z)]);
      return;
    }
  }

  function turnValve(seconds) {
    let hands = 0;
    for (const p of riders) {
      if (p.bot || p.deckRide.y < DECK.y - 0.2 || p.deckRide.y > DECK.y + 2 || Math.hypot(p.deckRide.x - VALVE.x, p.deckRide.z - VALVE.z) > VALVE.r) continue;
      hands++;
      valveBy = p;
    }
    valve = Math.max(0, valve + (hands ? (1 + 0.5 * (hands - 1)) / VALVE.seconds : -0.25) * seconds);
    if (valve >= 1) blow(2, valveBy);
  }

  function waveOf() {
    const seed = policy.waves?.seed ?? 1;
    return STRIDER_WAVES[(Math.imul(seed ^ 0x51ab, 2654435761) >>> 8) % STRIDER_WAVES.length];
  }

  const api = {
    deck: currentDeck,
    covers,
    /** Is the point inside the hall or something on its roof? */
    holds: (x, y, z) => !!unit?.alive && deckHolds(currentDeck(), x, y, z),
    get unit() { return unit?.alive ? unit : null; },
    waveOf,
  };

  return {
    api,
    reset() { unit = deck = dropped = wreck = valveBy = null; at = -1; valve = 0; riders = []; },

    /** The director's plan of a wave (director.js): one of them gets the REFECTORY. */
    onPlan(plan) {
      if (plan.wave !== waveOf()) return;
      // Down the middle, or with the last push wherever that goes: PROCESSION and the fallen bridge close the middle.
      const middle = plan.pushes.findLastIndex(push => push.sides.includes('center')), index = middle < 0 ? plan.pushes.length - 1 : middle;
      if (index < 0) return;
      const all = plan.pushes.flatMap(push => push.units);
      let left = all.reduce((n, id) => n + costOf(id), 0) * WORTH;
      // The dearest go first; what is new in this wave stays.
      const dear = UNIT_DEFS.filter(def => !def.boss && !plan.fresh.includes(def.id)).sort((a, b) => b.cost - a.cost);
      for (const def of dear) {
        for (const push of [plan.pushes[index], ...plan.pushes]) {
          for (let i; left >= def.cost / 2 && push.units.length > 4 && (i = push.units.lastIndexOf(def.id)) >= 0;) { push.units.splice(i, 1); left -= def.cost; }
        }
      }
      plan.pushes[index].units.splice(2, 0, REFECTORY_ID);
      plan.fresh.push(REFECTORY_ID);
    },

    onUnitSpawn(u) {
      if (u.type !== REFECTORY_ID) return;
      unit = u;
      deck = dropped = valveBy = null;
      at = -1;
      valve = 0;
      postGuard(u);
    },

    tick(seconds) {
      riders = [];
      if (!unit) return;
      if (!unit.alive) { unit = deck = null; return; }
      for (const p of engine.entities.values()) if (p.deckRide && p.state === 'alive' && !policy.roles?.isDown?.(p)) riders.push(p);
      if (unit.data.mode === 'dying') { valve = 0; return; }
      turnValve(seconds);
      if (unit.alive && hatchOpen(unit)) watchHatch(policy.now);
      else dropped = null;
    },

    /** A rocket or charge into the open hatch does what a grenade does. */
    onUnitDamage(u, info) {
      if (u !== unit || !info.explosive || !info.point || !info.attacker || info.attacker.unitBody || dropped || !hatchOpen(u)) return undefined;
      const l = toDeck(info.point.x, info.point.y, info.point.z);
      if (Math.hypot(l.x - HATCH.x, l.z - HATCH.z) < HATCH.r && Math.abs(l.y - 12.4) < 1.3) dropped = { at: policy.now + 150, player: info.attacker };
      return undefined;
    },

    onUnitDead(u, { silent }) {
      if (u !== unit) return;
      if (!silent) wreck = [round2(u.x), round2(u.data.foot), round2(u.z), round2(u.yaw)];
      unit = deck = null;
    },

    /** kneel[_<l1..r3>], serve, blow, board (the player), board_bots (the allied soldiers) */
    debug([what, arg], player) {
      if (!unit?.alive) return { ok: false, reason: 'arg' };
      const legs = unit.hpZones.filter(zone => zone.id.startsWith('leg') && !unit.api.partLost(unit, zone.id));
      if (what === 'kneel') { const leg = legs.find(zone => zone.id.toLowerCase() === `leg${arg}`) ?? legs[0]; if (leg) unit.api.hurtPart(unit, leg.id, Infinity); }
      else if (what === 'serve') unit.data.serveAt = 0;
      else if (what === 'blow') blow(0, null);
      else if (what === 'board') {
        const crew = arg === 'bots' ? [...engine.entities.values()].filter(p => p.bot && p.state === 'alive').slice(0, 3) : player ? [player] : [];
        crew.forEach((p, i) => { p.deckRide = null; deckToWorld(STRIDER_DECK, currentDeck().pose, 2.4 - i * 2.2, DECK.y + 0.3, -1.6 - i * 0.9, world); Object.assign(p, world, { vx: 0, vy: 0, vz: 0, grounded: false }); });
      }
      else return { ok: false, reason: 'arg' };
      return { ok: true };
    },

    /** { n: unit, l: ladders are down, h: hatch open, v: valve %, r: soldiers aboard, w: [x, y, z, yaw] of the wreck } */
    snapshot() {
      if (!unit?.alive) return wreck ? { w: wreck } : null;
      const out = { n: unit.n };
      if (currentDeck()?.ladders) out.l = deck.ladders;
      if (hatchOpen(unit)) out.h = 1;
      if (valve > 0) out.v = Math.min(99, Math.round(valve * 100));
      if (riders.length) out.r = riders.length;
      if (wreck) out.w = wreck;
      return out;
    },
  };
}
