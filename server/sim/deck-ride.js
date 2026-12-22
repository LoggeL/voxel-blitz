// The authority's side of shared/moving-deck.js: one movement step of a player near a moving deck.
// A rider's row carries `ride` [n, x, y, z] (deck space, cm; server/protocol/snapshot.js) for his own prediction.
import { stepNearDeck } from '../../shared/moving-deck.js';
import { stepMovement } from './movement.js';

const noFluid = () => false;
const bodies = new WeakMap();

function bodyOf(p) {
  let body = bodies.get(p);
  if (body) return body;
  const vel = {
    get x() { return p.vx; }, set x(v) { p.vx = v; },
    get y() { return p.vy; }, set y(v) { p.vy = v; },
    get z() { return p.vz; }, set z(v) { p.vz = v; },
  };
  body = {
    pos: p, vel,
    get grounded() { return p.grounded; }, set grounded(v) { p.grounded = v; },
    get ride() { return p.deckRide ?? null; }, set ride(v) { p.deckRide = v; },
    // What the movement code remembers as places of the space it left.
    reset() { p.vault = null; p.slide = null; p.jumpGroundY = null; },
  };
  bodies.set(p, body);
  return body;
}

export function stepOnDeck(p, dt, ctx, deck) {
  const inp = p.input, keys = inp?.keys;
  const result = stepNearDeck(deck, bodyOf(p), {
    up: !!keys && !ctx.movementLocked && (keys.jump || (keys.f && !keys.b)),
    worldSolid: ctx.solidAt,
    world: () => stepMovement(p, dt, ctx),
    local(space, mapMeta, yaw) {
      if (inp) p.input = { ...inp, yaw: inp.yaw - yaw, ...(Number.isFinite(inp.viewYaw) ? { viewYaw: inp.viewYaw - yaw } : {}) };
      const done = stepMovement(p, dt, { solidAt: space.solidAt, mapMeta, fluidAt: noFluid, vehicles: [], now: ctx.now,
        movementLocked: ctx.movementLocked, airRules: ctx.airRules, bodyRules: ctx.bodyRules, chuteDrift: null, pilotRules: false, onLand: ctx.onLand, onFall: ctx.onFall });
      p.input = inp;
      if (inp) p.yaw = inp.yaw;
      return done;
    },
  }, dt);
  // The lag compensation sample was taken in the deck's space.
  const sample = p.hist?.at(-1);
  if (sample) { sample.x = p.x; sample.y = p.y; sample.z = p.z; sample.yaw = p.yaw; sample.vx = p.vx; sample.vz = p.vz; }
  return result;
}
