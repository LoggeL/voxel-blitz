// ASCENDED PLOWSHARE: BACKFIRE. Getting behind a stunned ram and pouring fire into the open radiator is the
// ordinary kill. On this one that overpressures the boiler: the louvres spit sparks, a lane of flame rings
// fills up behind it, and a moment later the boiler blows out backwards over that lane.
// Answers: burst and step out of the lane; shoot the radiator from a rear quarter or from behind cover;
// let off and the pressure bleeds away; or kill it before the rings are full.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';

export const BACKFIRE = Object.freeze({
  pressure: 450,            // damage into the open radiator that sets it off
  bleedPerSec: 60,          // pressure lost per second
  tellMs: 1400,
  cooldownMs: 3500,         // after the blast, before pressure builds again
  rings: 3, radius: 2.7, spacing: 3.3,
  rear: 3.0,                // m: back of the radiator, unscaled
  damage: 45, vehicleDamage: 220, knockback: 13,
  vehiclePad: 1.5,          // m a hull's centre may be outside a ring and still be caught
});

const open = u => u.state === UNIT_STATE.STAGGER || u.state === UNIT_STATE.SPECIAL2;

function arm(u, api, b) {
  // The lane is fixed now: what the rings show is what burns, wherever the ram has got to by then.
  const bx = Math.sin(u.yaw), bz = Math.cos(u.yaw);
  b.spots = Array.from({ length: BACKFIRE.rings }, (_, k) => {
    const d = BACKFIRE.rear * u.scale + BACKFIRE.radius * 0.7 + k * BACKFIRE.spacing;
    return { x: u.x + bx * d, y: u.y, z: u.z + bz * d };
  });
  b.at = api.now + BACKFIRE.tellMs;
  b.puffAt = api.now + BACKFIRE.tellMs / 2;
  b.pressure = 0;
  for (const p of b.spots) api.telegraph(p.x, p.y, p.z, BACKFIRE.radius, BACKFIRE.tellMs, 'flame');
  // The model's stall effect: sparks, smoke and embers out of the radiator.
  api.custom(u, 'stall');
}

function fire(u, api, b) {
  const { radius } = BACKFIRE, spots = b.spots, mid = spots[spots.length >> 1];
  b.at = 0;
  b.spots = null;
  b.readyAt = api.now + BACKFIRE.cooldownMs;
  for (const p of spots) api.fx('boom', p.x, p.y + 0.9, p.z, radius, 'flame');
  api.custom(u, 'stall');
  const reach = BACKFIRE.spacing * spots.length + radius + BACKFIRE.vehiclePad;
  for (const t of api.enemiesNear(mid.x, mid.y, mid.z, reach)) {
    const vehicle = t.kind === 'vehicle', r = radius + (vehicle ? BACKFIRE.vehiclePad : 0);
    if (Math.abs(t.y - mid.y) > u.def.height + 1) continue;
    if (!spots.some(p => Math.hypot(t.x - p.x, t.z - p.z) <= r)) continue;
    if (!vehicle && !api.canSee(u, t.x, t.y + 1.1, t.z)) continue; // cover holds
    api.melee(u, t, { damage: vehicle ? BACKFIRE.vehicleDamage : BACKFIRE.damage, range: 40, knockback: BACKFIRE.knockback });
  }
}

export default {
  spawn(u) {
    u.data.backfire = { pressure: 0, at: 0, puffAt: 0, readyAt: 0, spots: null };
  },

  step(u, api, dt) {
    const b = u.data.backfire;
    if (!b) return;
    if (!b.at) {
      if (b.pressure > 0) b.pressure = Math.max(0, b.pressure - BACKFIRE.bleedPerSec * dt);
      return;
    }
    if (b.puffAt && api.now >= b.puffAt) { b.puffAt = 0; api.custom(u, 'stall'); }
    if (api.now >= b.at) fire(u, api, b);
  },

  damaged(u, hit, api) {
    const b = u.data.backfire;
    if (!b || b.at || api.now < b.readyAt || hit.zone !== 'radiator' || !open(u)) return;
    b.pressure += hit.amount;
    if (b.pressure >= BACKFIRE.pressure && hit.amount < u.hp) arm(u, api, b);
  },

  death(u) {
    const b = u.data.backfire;
    if (b) { b.at = 0; b.spots = null; }
  },
};
