// Riding the REFECTORY: the predicted side of shared/moving-deck.js (server: server/sim/deck-ride.js).
//
// LocalPlayer asks `player.deckRide` for its movement step while a deck is about. The step sees the deck where it is
// drawn this frame (UnitView.poseAt at the presented server time; `unit.pin` makes the view draw exactly that pose), so
// roof and rider move as one picture. What the authority says about a rider comes in the deck's space (`me.ride`) and
// is put onto the drawn deck, so the correction does not see the time that lies between the two.
import { STRIDER_DECK } from '../../../../../shared/invasion/extras/strider.js';
import { deckHolds, deckToWorld, stepNearDeck } from '../../../../../shared/moving-deck.js';

const noFluid = () => false;
const NO_HULLS = Object.freeze([]);
/** Further away than this nobody touches it. */
const NEAR = 40;

export function createRide(ctx) {
  const deck = { n: -1, space: STRIDER_DECK, pose: {}, last: {}, ladders: 0 };
  const held = { x: 0, y: 0, z: 0 }, wish = { x: 0, z: 0 };
  let unit = null, stamp = -1, body = null, physics = null;

  function bodyOf(p) {
    if (body && physics === p) return body;
    physics = p;
    return body = {
      pos: p.pos, vel: p.vel, ride: null,
      get grounded() { return p.grounded; }, set grounded(v) { p.grounded = v; },
      reset() { p.vault = null; p.slide = null; p.jumpGroundY = null; },
    };
  }

  /** The deck of this frame; false while there is none within reach. */
  function sync(p) {
    if (!unit || ctx.units.get(unit.n) !== unit || !unit.present) return false;
    if (!body?.ride && Math.hypot(unit.x - p.pos.x, unit.z - p.pos.z) > NEAR) return false;
    const rt = ctx.serverTime();
    if (rt === null) return false;
    const spare = deck.last;
    deck.last = deck.pose; deck.pose = spare;
    if (!ctx.units.poseAt(unit, rt, deck.pose)) return false;
    unit.pin = rt;
    if (deck.n !== unit.n || rt - stamp > 250) Object.assign(deck.last, deck.pose);
    deck.n = unit.n;
    stamp = rt;
    return true;
  }

  const ride = {
    get riding() { return !!body?.ride; },
    /** Local position on the deck, or null. */
    get at() { return body?.ride ?? null; },
    get deck() { return deck; },

    /** The unit that is the deck, or null, and the ladders that hang down (bit mask). */
    set(next, ladders) {
      if (next !== unit) { unit = next; stamp = -1; if (body && !next) body.ride = null; }
      deck.ladders = ladders;
    },

    /** In place of physics.step(...), with its arguments. */
    step(p, dt, wanted, speed, jump, climb, yaw) {
      const b = bodyOf(p);
      if (!sync(p)) { b.ride = null; return p.step(dt, wanted, speed, jump, climb, yaw); }
      return stepNearDeck(deck, b, {
        up: jump || climb > 0,
        worldSolid: p._solidAt,
        world: () => p.step(dt, wanted, speed, jump, climb, yaw),
        local(space, meta, turn) {
          const { _solidAt, _voxelAt, _fluidAt, mapMeta, vehicleColliders, chuteDrift } = p;
          const c = Math.cos(turn), s = Math.sin(turn);
          wish.x = wanted.x * c - wanted.z * s; wish.z = wanted.x * s + wanted.z * c;
          p._solidAt = p._voxelAt = space.solidAt; p._fluidAt = noFluid; p.mapMeta = meta; p.vehicleColliders = NO_HULLS; p.chuteDrift = null;
          try { return p.step(dt, wish, speed, jump, climb, yaw - turn); } finally {
            Object.assign(p, { _solidAt, _voxelAt, _fluidAt, mapMeta, vehicleColliders, chuteDrift });
            p.leanYaw = yaw;
          }
        },
      }, dt);
    },

    /** Where the authority has the player, on the deck as it is drawn here. */
    authority(me) {
      const r = me.ride;
      if (!r || !unit || r[0] !== unit.n || stamp < 0) return me;
      return deckToWorld(STRIDER_DECK, deck.pose, r[1] / 100, r[2] / 100, r[3] / 100, held);
    },

    holds: (x, y, z) => !!unit?.present && stamp >= 0 && deckHolds(deck, x, y, z),

    dispose() { unit = null; if (body) body.ride = null; },
  };
  return ride;
}
