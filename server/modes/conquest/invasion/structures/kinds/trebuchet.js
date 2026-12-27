// JUNK TREBUCHET: hauls wrecks and loose rubble from around it onto a pile and throws them, one piece at a time, at the
// thickest crowd it can reach. No scrap, no throw. The piece flies for seconds and lands where it lands; what is left of
// something big bounces on. A light machine that gets to the arm is the next load.
// Client: x_contraptions_pick [id, x, y, z, load], _throw [id, load, tx, ty, tz, ms], _land [x, y, z, load, dx, dz, bounces
// left], _sender [id, unit], _empty [id]; state row [ready | aiming | hauling, ms, aim x, aim z, load in the sling, ...pile].
import { AIR } from '../../../../../../shared/world/blocks.js';
import { raycastVoxels } from '../../../../../../shared/raycast.js';
import { MODE, TREBUCHET as J, offsetOf, throwMs } from '../../../../../../shared/invasion/extras/contraptions.js';
import { RUINED_SLOWDOWN, hurtUnit, poweredKind } from './_powered.js';
import { fx, resting, setRow, soldiers, throwUnit, trick } from './_contraption.js';

const FAR = 70, CELLS_PER_TICK = 24;

const post = (s, t, ctx, mode, load = -1) => setRow(s, ctx, mode, Math.round(t.aim[0] * 10) / 10, Math.round(t.aim[2] * 10) / 10, load, ...t.pile);

function openSky(s, t, ctx) {
  const at = ctx.engine.solidAt, own = ctx.system;
  return !raycastVoxels((x, y, z) => at(x, y, z) && own.atCell(x, y, z) !== s, t.x, t.y, t.z, 0, 1, 0, J.skyClear);
}

const crowded = (ctx, x, z, r) => { for (const _ of soldiers(ctx, p => (p.x - x) ** 2 + (p.z - z) ** 2 < r * r)) return true; return false; };

/** Middle of the most valuable crowd in reach, where it will be when the piece comes down; null without one. */
function crowdAt(s, t, ctx) {
  let best = null, most = J.minValue - 1e-6;
  for (const u of ctx.units.grid.query(t.x, t.z, J.range)) {
    if (!u.alive || u.def.nav === 'air' || ctx.system.arriving(u)) continue;
    const d = Math.hypot(u.x - t.x, u.z - t.z);
    if (d < J.minRange || d > J.range) continue;
    let value = 0, x = 0, z = 0;
    for (const o of ctx.units.grid.query(u.x, u.z, 3.6)) {
      if (!o.alive || o.def.nav === 'air') continue;
      const v = J.value[o.def.armor] ?? 1;
      value += v; x += o.x * v; z += o.z * v;
    }
    if (value <= most) continue;
    const sec = (J.windMs + throwMs(d)) / 1000 * 0.85, px = x / value + (u.vx || 0) * sec, pz = z / value + (u.vz || 0) * sec;
    if (crowded(ctx, px, pz, J.safety) || Math.hypot(px - t.x, pz - t.z) < J.minRange * 0.8) continue;
    most = value; best = [px, u.y, pz];
  }
  return best;
}

/** Everything of the Choir within `radius` of the impact, thrown aside or knocked about. */
function crash(s, ctx, at, dir, damage, radius) {
  let hits = 0;
  for (const u of ctx.units.grid.query(at[0], at[2], radius)) {
    if (!u.alive || u.def.nav === 'air' || Math.abs(u.y - at[1]) > 4) continue;
    const d = Math.max(0, Math.hypot(u.x - at[0], u.z - at[2]) - u.def.radius);
    if (d > radius) continue;
    hits++;
    const amount = damage * (1 - 0.55 * d / radius);
    if (hurtUnit(s, ctx, u, amount, [at[0] - dir[0], at[1] + 0.6, at[2] - dir[1]], 'he', J.weapon)) continue;
    if (u.def.armor === 'light' || u.def.armor === 'medium') ctx.api.stagger(u, 900);
  }
  return hits;
}

function land(s, ctx, p) {
  const api = ctx.api, spec = J.loads[p.load];
  // The ground it finds, not the roof far above it.
  const top = api.topY(p.x, p.z), y = Math.abs(top - p.y) < 10 ? top : p.y;
  fx(ctx, 'land', p.x, y, p.z, p.load, p.dir[0], p.dir[1], p.left);
  p.hits += crash(s, ctx, [p.x, y, p.z], p.dir, spec.damage * p.share, spec.radius * (p.share < 1 ? 0.8 : 1));
  if (p.left <= 0) { if (p.hits >= 4 || (p.far && p.hits >= 2)) trick(s, ctx); return null; }
  return { ...p, x: p.x + p.dir[0] * J.bounce.step, z: p.z + p.dir[1] * J.bounce.step, y, share: p.share * J.bounce.share + 0.1, left: p.left - 1, at: p.at + J.bounce.ms };
}

/** One block of loose rubble from around the machine becomes a load: searched a few columns at a time. */
function rake(s, t, ctx, now) {
  const debris = ctx.policy.destruction?.debris, r = J.rubbleReach, w = 2 * r + 1;
  if (!debris || now < t.rakeAt || t.pile.length >= J.rubbleBelow) return;
  for (let n = 0; n < CELLS_PER_TICK; n++) {
    // A stride that shares no factor with the number of cells visits all of them, near and far in turn.
    t.cursor = (t.cursor + 37 * w + 11) % (w * w);
    const x = Math.floor(t.x) - r + t.cursor % w, z = Math.floor(t.z) - r + Math.floor(t.cursor / w);
    for (let y = s.y + 3; y >= s.y - 2; y--) {
      if (!debris.loose(x, y, z) || debris.loose(x, y + 1, z) || ctx.system.atCell(x, y, z)) continue;
      if (ctx.engine.solidAt(x, y + 1, z)) break;
      ctx.setBlock(x, y, z, AIR);
      stock(s, t, ctx, 0, x + 0.5, y + 0.5, z + 0.5);
      t.rakeAt = now + J.rubbleMs;
      return;
    }
  }
}

function stock(s, t, ctx, load, x, y, z) {
  t.pile.push(load);
  fx(ctx, 'pick', s.id, x, y, z, load);
  post(s, t, ctx, s.data.row[0], t.sling);
}

function release(s, t, ctx) {
  const api = ctx.api, now = ctx.engine.now, load = t.sling, dx = t.aim[0] - t.x, dz = t.aim[2] - t.z, d = Math.hypot(dx, dz) || 1;
  const a = api.rand() * Math.PI * 2, off = (J.scatter + d * 0.012) * Math.sqrt(api.rand());
  const x = t.aim[0] + Math.cos(a) * off, z = t.aim[2] + Math.sin(a) * off, ms = throwMs(d);
  const top = api.topY(x, z), y = Math.abs(top - t.aim[1]) < 10 ? top : t.aim[1];
  haul(s, t, ctx, now);
  fx(ctx, 'throw', s.id, load, x, y, z, ms);
  ctx.policy.extras?.get('contraptions')?.airborne({ s, x, y, z, load, dir: [dx / d, dz / d], share: 1, left: J.loads[load].bounces, at: now + ms, hits: 0, far: d > FAR });
}

function haul(s, t, ctx, now) {
  t.sling = -1;
  t.until = now + J.haulMs * (s.stage === 2 ? RUINED_SLOWDOWN : 1);
  post(s, t, ctx, MODE.hauling);
  if (!t.pile.length) fx(ctx, 'empty', s.id);
}

/** The nearest light machine at the foot of a wound arm. */
function returnToSender(s, t, ctx) {
  let best = null, near = Infinity;
  for (const u of ctx.units.grid.query(t.x, t.z, J.sender.radius)) {
    const d = (u.x - t.x) ** 2 + (u.z - t.z) ** 2;
    if (u.alive && u.def.armor === 'light' && u.def.nav !== 'air' && !u.def.static && !u.motion && Math.abs(u.y - s.y) < 3.5 && d < near) { near = d; best = u; }
  }
  if (!best) return false;
  const at = crowdAt(s, t, ctx) ?? (() => { const [x, z] = offsetOf(s.facing, t.x, t.z, 60, 0); return [x, s.y, z]; })();
  const dx = at[0] - best.x, dz = at[2] - best.z;
  if (!throwUnit(s, ctx, best, { dx, dz, dist: Math.min(J.sender.dist, Math.hypot(dx, dz)), apex: J.sender.apex, weapon: J.weapon })) return false;
  t.aim = at;
  fx(ctx, 'sender', s.id, best.n);
  haul(s, t, ctx, ctx.engine.now);
  return true;
}

export default poweredKind('trebuchet', {
  originY: J.axle,
  init(s, ctx) {
    const [x, z] = offsetOf(s.facing, s.x + 0.5, s.z + 0.5, 60, 0);
    const t = { aim: [x, s.y, z], pile: [...J.first], sling: -1, scrap: 0, until: 0, scanAt: 0, rakeAt: 0, cursor: 0 };
    post(s, t, ctx, MODE.ready);
    return t;
  },
  tick(s, t, dt, ctx) {
    const now = ctx.engine.now, mode = s.data.row[0];
    if (mode === MODE.hauling && now >= t.until) post(s, t, ctx, MODE.ready);
    if (resting(ctx)) return;
    rake(s, t, ctx, now);
    if (mode === MODE.aiming) { if (now >= t.until) release(s, t, ctx); return; }
    if (mode !== MODE.ready || now < t.scanAt) return;
    t.scanAt = now + J.scanMs;
    if (returnToSender(s, t, ctx) || !t.pile.length || !openSky(s, t, ctx)) return;
    const at = crowdAt(s, t, ctx);
    if (!at) return;
    t.aim = at;
    t.sling = t.pile.pop();
    t.until = now + J.windMs;
    post(s, t, ctx, MODE.aiming, t.sling);
  },
});

/** A machine went down at `u`: every trebuchet in reach drags its share home. `rich`: it came out of a thresher. */
export function salvage(ctx, u, rich) {
  for (const s of ctx.system.items.values()) {
    if (s.kind !== 'trebuchet' || s.building || s.stage >= 3) continue;
    const t = s.data.gun;
    if ((u.x - t.x) ** 2 + (u.z - t.z) ** 2 > J.gather ** 2 || t.pile.length >= J.pile) continue;
    // A disarmed MATINS bell is already a complete heavy load.
    if (u.type === 'clapper' && u.lastHit?.zone === 'fuse' && !u.data.spent) {
      stock(s, t, ctx, 2, u.x, u.y + .5, u.z);
      return;
    }
    const big = u.def.armor === 'heavy' || u.def.armor === 'siege';
    t.scrap += (J.worth[u.def.armor] ?? 0.34) * (rich ? J.thresherFactor : 1);
    if (t.scrap < 1 - 1e-6) continue;
    t.scrap = Math.max(0, t.scrap - 1);
    stock(s, t, ctx, big ? 2 : 1, u.x, u.y + 0.5, u.z);
  }
}
export { land };
