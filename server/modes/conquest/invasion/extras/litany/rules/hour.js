// THE HOUR. A bell as large as a house hangs out of the clouds over the field. Every half minute it swings and strikes,
// and every machine on the field drops to its knees with its weak points open; then they rise, and come on faster.
// Bosses do not kneel. fx: ['x_litany_swing', ms] it begins to swing and strikes in ms; ['x_litany_toll', units] it strikes.
// State: t = server time of the next stroke, p = [x, y, z] the bell's mouth.
import { UNIT_STATE } from '../../../../../../../shared/invasion/wire.js';

const DOWN = 0.35, UP = 0.5;
const smooth = k => k * k * (3 - 2 * k);

export function create({ policy, units, api, act, common, fx }, def) {
  let at = 0, swung = false, kneelUntil = 0, place = null;

  function kneel(u, ms) {
    const air = u.def.nav === 'air', y0 = u.y, seconds = ms / 1000;
    // A body cut loose half way down is put back on its feet by the ground code: it reaches this deep and no deeper.
    let drop = Math.min(def.sink * u.def.height, u.def.radius >= 1.4 ? 1 : 0.55);
    if (air) drop = Math.max(0, Math.min(4, y0 - api.topY(u.x, u.z) - 1.5));
    let t = 0;
    api.setState(u, UNIT_STATE.STAGGER, ms);
    u.exposed = true;
    act(u, true);
    u.vx = u.vy = u.vz = 0;
    u.motion = { kind: 'kneel', quiet: true, step(unit, dt) {
      t = Math.min(seconds, t + dt);
      const k = t < DOWN ? smooth(t / DOWN) : t > seconds - UP ? smooth(Math.max(0, (seconds - t) / UP)) : 1;
      unit.y = y0 - drop * k;
      return t >= seconds;
    } };
  }

  function strike(now) {
    kneelUntil = now + def.kneelMs;
    let n = 0;
    for (const u of units.units.values()) if (common(u)) n++;
    fx('toll', n);
  }

  function release(u) {
    u.exposed = false;
    act(u, false);
    api.speedMul(u, 'litany', def.fury.pace, def.fury.ms);
  }

  function hang() {
    const post = api.objective(), x = post.x + 40, z = post.z;
    if (place && place.post === post.x) return;
    place = { post: post.x, at: [Math.round(x), Math.round(api.groundY(x, z) + 30), Math.round(z)] };
  }

  return {
    start() { at = policy.now + def.firstMs; swung = false; kneelUntil = 0; place = null; hang(); },
    stop() { kneelUntil = 0; for (const u of units.units.values()) u.exposed = false; },
    tick() {
      const now = policy.now;
      if (!swung && now >= at - def.swingMs) { swung = true; hang(); fx('swing', Math.max(0, at - now)); }
      if (now >= at) { strike(now); at = now + def.everyMs; swung = false; }
      const left = kneelUntil - now;
      for (const u of units.units.values()) {
        if (u.exposed) { if (u.motion?.kind !== 'kneel') release(u); }
        // One that was in the air when the bell struck kneels when it has landed.
        else if (left > 900 && !u.motion && common(u) && !(u.data._knelt === kneelUntil)) { u.data._knelt = kneelUntil; kneel(u, left); }
      }
    },
    damage: (u, info, value) => (u.motion?.kind === 'kneel' ? value * def.open : value),
    toll() { at = policy.now + def.swingMs; swung = false; },
    snapshot: () => ({ t: Math.round(at), p: place?.at ?? null }),
  };
}
