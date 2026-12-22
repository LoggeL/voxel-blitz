// BELL DROP: a forty-ton bell of the Choir comes back from orbit. It flattens what it lands on (the defenders' own
// walls too), its toll staggers every machine around it and opens their weak points, and what is left of it stays as
// cover for 75 s. Whatever knocks hard on it makes it ring again with a smaller wave; after seven of those it bursts.
// Soldiers under it are swept aside unharmed.
// fx: ['sup_bellw', serial, x, y, z, ms until impact, toll radius], ['sup_bell', serial, x, y, z, yaw256],
//     ['sup_toll', ...] (support/knock.js), ['sup_bellx', serial, x, y, z].
// match.conquest.invasion.calls.bell.active: [[serial, x, y, z, yaw256, rings, until]].
import { AIR, METAL } from '../../../../../../shared/world/blocks.js';
import { BELL, BELL_CELLS } from '../../../../../../shared/invasion/extras/calls.js';
import { blast, callerOf, groundUnder, round2 } from '../blast.js';
import { fling, isGiant, sweepSoldiers, toll } from '../knock.js';

const KEY = 'belldrop', FILL_MS = 400;
const yaw256 = yaw => Math.round(yaw / (Math.PI * 2) * 256) & 255;

/** The cover: voxels hidden inside the bell. Shot-out cells come back as long as the bell stands. */
function fill(call, ctx) {
  const d = call.data, { structures } = ctx.policy, world = ctx.engine.world;
  for (const [dx, dy, dz] of BELL_CELLS) {
    const x = Math.floor(call.x) + dx, y = d.y + dy, z = Math.floor(call.z) + dz;
    if (world.getBlock(x, y, z) !== AIR || structures.bodyIn(x, y, z)) continue;
    structures.setBlock(x, y, z, METAL);
    d.cells.set(`${x},${y},${z}`, [x, y, z]);
  }
}

function clear(call, ctx) {
  for (const [x, y, z] of call.data.cells?.values() ?? []) {
    if (ctx.engine.world.getBlock(x, y, z) === METAL) ctx.policy.structures.setBlock(x, y, z, AIR);
  }
  call.data.cells?.clear();
}

function burst(call, ctx) {
  const d = call.data;
  clear(call, ctx);
  ctx.fx('sup_bellx', call.serial, round2(call.x), d.y, round2(call.z));
  blast(ctx, callerOf(call, ctx), call.x, d.y + 1.5, call.z, { ...BELL.burst, key: KEY, style: 'bell' });
  sweepSoldiers(ctx, call.x, d.y, call.z, 4, 9, 5);
  return false;
}

function ring(call, ctx) {
  const d = call.data, now = ctx.engine.now;
  d.knocked = false;
  if (now < d.ringAt) return;
  d.ringAt = now + BELL.ring.gapMs;
  d.rings++;
  const owner = callerOf(call, ctx);
  toll(ctx, call, call.x, d.y, call.z, BELL.ring);
  for (const u of ctx.units.grid.query(call.x, call.z, 5.5, [])) {
    if (u.def.radius > 0.7 || isGiant(u.def)) continue;
    const dx = u.x - call.x, dz = u.z - call.z, k = BELL.ring.hurl / (Math.hypot(dx, dz) || 1);
    fling(ctx, u, dx * k, 7, dz * k, { owner, key: KEY, damage: 90 });
  }
}

export default {
  id: 'bell',
  announce(call, { engine, fx }) {
    fx('sup_bellw', call.serial, round2(call.x), call.y, round2(call.z), Math.round(call.at - engine.now), BELL.toll.radius);
  },
  execute(call, ctx) {
    const { engine, policy } = ctx, y = groundUnder(ctx.api, call.x, call.y, call.z), now = engine.now, owner = callerOf(call, ctx);
    Object.assign(call.data, { y, cells: new Map(), rings: 0, ringAt: now + BELL.ring.gapMs, until: now + BELL.lifeMs, fillAt: now + 250, knocked: false });
    ctx.fx('sup_bell', call.serial, round2(call.x), y, round2(call.z), yaw256(call.yaw));
    // It comes from straight above: nothing overhead is cover.
    const kills = blast(ctx, owner, call.x, y + 0.5, call.z, { radius: BELL.radius, damage: BELL.damage, key: KEY, style: 'bell', falloff: 0.8, minShare: 0.2, los: false });
    policy.structures.blast(call.x, y + 1, call.z, BELL.crush, BELL.structureDamage, null);
    for (const v of engine.vehicles?.vehicles?.values?.() ?? []) {
      if (v.hp > 0 && Math.hypot(v.x - call.x, v.z - call.z) < BELL.crush + 1) engine.vehicles.damage(v.id, 420, null, { cls: 'he' });
    }
    sweepSoldiers(ctx, call.x, y, call.z, 5, 13, 8);
    toll(ctx, call, call.x, y, call.z, BELL.toll, true);
    if (kills >= 5 && owner) policy.extras?.get('overkill')?.trick?.(owner.id, 'bellhop');
    return true;
  },
  tick(call, dt, ctx) {
    const d = call.data, now = ctx.engine.now;
    if (now >= d.until || d.rings >= BELL.ring.max && now >= d.ringAt - BELL.ring.gapMs + 700) return burst(call, ctx);
    if (now >= d.fillAt) {
      d.fillAt = now + FILL_MS;
      fill(call, ctx);
      if (!d.knocked && now >= d.ringAt) {
        for (const u of ctx.units.grid.query(call.x, call.z, BELL.shape.lip + 0.4, [])) {
          if (u.def.radius >= BELL.knock.hull && u.def.nav !== 'air' && Math.hypot(u.vx, u.vz) > 0.4) { d.knocked = true; break; }
        }
      }
    }
    if (d.knocked) ring(call, ctx);
    return true;
  },
  /** Every blast on the map passes here (support/index.js). */
  onBlast(call, [x, y, z], b) {
    const d = call.data;
    if (!d.cells || b.bullet || !(b.radius >= BELL.knock.blast) || b.key === KEY) return;
    if (Math.hypot(x - call.x, y - d.y - 2, z - call.z) <= BELL.shape.lip + b.radius * 0.7) d.knocked = true;
  },
  /** Something drove right through it: the full toll, and that was the bell. */
  smash(call, ctx) {
    toll(ctx, call, call.x, call.data.y, call.z, BELL.toll, true);
    call.data.until = 0;
    clear(call, ctx);
  },
  end: clear,
  row(call) {
    const d = call.data;
    return [call.serial, round2(call.x), d.y, round2(call.z), yaw256(call.yaw), d.rings, Math.round(d.until)];
  },
};
