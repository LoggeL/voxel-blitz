/**
 * Dust under the feet of units close to the camera, on the frame a foot comes down (`u.mot.plants`, feet.js).
 *
 * Light and medium units: every step of a run, a puff where the foot is. Heavy and siege walkers get their walking
 * steps from fx/titan-weight.js; what is added here are the steps they take on the spot, turning or catching themselves.
 * Presentation only. A shared budget keeps a horde from filling the particle field.
 */
import { footAt } from './feet.js';

const REACH_M = 26;
/** Puffs per second for all units together, and how many may come at once. */
const RATE = 40, BURST = 10;
let budget = BURST, clock = 0;

const at = [0, 0, 0];
const puff = { count: 1, scale: 0.5, speed: 0.5 };

function take() {
  const now = performance.now();
  budget = Math.min(BURST, budget + (now - clock) * 0.001 * RATE);
  clock = now;
  if (budget < 1) return false;
  budget -= 1;
  return true;
}

export function footfall(u, ctx) {
  const m = u.mot, plants = m ? m.plants : 0;
  if (!plants || !ctx?.fx) return;
  const def = u.def, big = def.armor === 'heavy' || def.armor === 'siege', size = Math.sqrt(def.height * def.radius) * m.scale;
  if (u.dist > REACH_M * (big ? 1 + size * 0.5 : 1) || (big ? u.speed > 0.35 : u.speed < 2.2)) return;
  for (let n = 0; plants >> n; n++) {
    if (!(plants >> n & 1) || !take()) continue;
    footAt(m, n, at);
    at[1] = u.y + 0.08;
    puff.count = big ? Math.round(2 + size) : 1;
    puff.scale = big ? 0.4 + 0.3 * size : 0.32 + 0.22 * size;
    puff.speed = big ? 0.8 : 0.35 + 0.05 * u.speed;
    ctx.fx.emit('dust', at, puff);
    if (big) ctx.fx.shakeAt?.(at[0], at[1], at[2], 3 + 3 * size);
  }
}

/** Adds the dust to a model that has feet; keeps the model object itself. */
export function withFootfall(model) {
  if (!model.motion?.legs || model.footfall) return model;
  const own = model.frame;
  model.footfall = true;
  model.frame = own ? function frame(u, dt, ctx) { footfall(u, ctx); own.call(this, u, dt, ctx); } : (u, dt, ctx) => footfall(u, ctx);
  return model;
}
