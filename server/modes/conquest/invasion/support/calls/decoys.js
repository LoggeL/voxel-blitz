// DECOY REGIMENT: ten inflatable soldiers and one inflatable tank. The machines take them for real and for nearer than
// they are (units/api/targets.js, `system.bait`). A few punctures and a soldier takes off, squealing; the tank carries
// a real charge that goes off as soon as enough machines crowd around it, or fizzles when it is shot flat first.
// fx: ['sup_decoyw', serial, x, y, z, ms until the pallet lands], ['sup_decoys', serial, x, y, z, yaw256],
//     ['sup_poke', serial, index], ['sup_pop', serial, index, dir256], ['sup_fuse', serial, ms],
//     ['sup_decoytank', serial, x, y, z], ['sup_sag', serial].
// match.conquest.invasion.calls.decoys.active: [[serial, x, y, z, yaw256, until, bits of what is gone]].
import { DECOYS, DECOY_LAYOUT, DECOY_TANK, decoySpot } from '../../../../../../shared/invasion/extras/calls.js';
import { blast, callerOf, groundUnder, round2 } from '../blast.js';
import { dir256 } from '../knock.js';

const KEY = 'decoytank', SCAN_MS = 250;
const yaw256 = yaw => Math.round(yaw / (Math.PI * 2) * 256) & 255;

/** What a unit sees of one inflatable: enough of a soldier for the target queries, the shots and the blows. */
class Bait {
  constructor(call, ctx, index, x, y, z) {
    Object.assign(this, { call, ctx, index, x, y, z, vx: 0, vy: 0, vz: 0, id: `decoy:${call.serial}:${index}`, team: 'alpha',
      decoy: true, bot: true, vehicleId: null, crouch: false, proneT: 0, hp: 1, lure: DECOYS.lure, state: 'alive',
      left: index === DECOY_TANK ? DECOYS.tankPatches : DECOYS.patches, hitAt: -Infinity });
    this.tank = index === DECOY_TANK;
    this.yaw = call.yaw;
  }
  get eyeY() { return this.y + 1.6; }
  /** Every blow of a machine on it lands here; the amount does not matter to rubber. */
  puncture(from, k = 1) {
    if (this.state !== 'alive') return;
    const now = this.ctx.engine.now;
    if (now - this.hitAt < DECOYS.hitGapMs) return;
    this.hitAt = now;
    this.left -= k;
    if (this.left > 0) this.ctx.fx('sup_poke', this.call.serial, this.index);
    else this.pop(from ? this.x - from.x : this.call.serial % 2 ? 1 : -1, from ? this.z - from.z : 0);
  }
  takeDamage() { this.puncture(null); return false; }
  pop(dx, dz) {
    if (this.state !== 'alive') return;
    this.state = 'dead';
    this.hp = 0;
    this.call.data.gone |= 1 << this.index;
    this.ctx.fx('sup_pop', this.call.serial, this.index, dir256(dx, dz));
  }
  /** Where a bolt from `o` along (dx, dy, dz) meets it before `max`, or -1. */
  ray(o, dx, dy, dz, max) {
    const r = this.tank ? 1.5 : 0.42;
    let best = -1;
    for (let h = this.tank ? 1.1 : 0.45; h < (this.tank ? 1.2 : 1.8); h += 0.55) {
      const cx = this.x - o[0], cy = this.y + h - o[1], cz = this.z - o[2], k = cx * dx + cy * dy + cz * dz;
      if (k < 0 || k > max + r || cx * cx + cy * cy + cz * cz - k * k > r * r) continue;
      if (best < 0 || k - r < best) best = Math.max(0, k - r);
    }
    return best >= 0 && best < max ? best : -1;
  }
}

function crowd(tank, ctx) {
  const T = DECOYS.tank;
  let n = 0;
  for (const u of ctx.units.grid.query(tank.x, tank.z, T.reach, [])) if (Math.abs(u.y - tank.y) < 6) n += T.weight[u.def.armor] ?? 1;
  return n;
}

function boom(call, ctx) {
  const d = call.data, tank = d.items[DECOY_TANK];
  tank.state = 'dead';
  d.gone |= 1 << DECOY_TANK;
  ctx.fx('sup_decoytank', call.serial, round2(tank.x), round2(tank.y), round2(tank.z));
  blast(ctx, callerOf(call, ctx), tank.x, tank.y + 1.2, tank.z, { radius: DECOYS.tank.radius, damage: DECOYS.tank.damage, key: KEY, style: 'decoytank', minShare: 0.25, terrain: 3 });
  // The shock takes its own infantry along.
  for (const b of d.items) if (b.state === 'alive') b.pop(b.x - tank.x, b.z - tank.z);
}

function leave(call, ctx) {
  const mine = new Set(call.data.items ?? []);
  if (mine.size) ctx.units.bait = ctx.units.bait.filter(b => !mine.has(b));
}

export default {
  id: 'decoys',
  announce(call, { engine, fx }) {
    fx('sup_decoyw', call.serial, round2(call.x), call.y, round2(call.z), Math.round(call.at - engine.now));
  },
  execute(call, ctx) {
    const now = ctx.engine.now, y = groundUnder(ctx.api, call.x, call.y, call.z), items = [];
    for (let i = 0; i < DECOY_LAYOUT.length; i++) {
      const [x, z] = decoySpot(call.x, call.z, call.yaw, i);
      items.push(new Bait(call, ctx, i, x, groundUnder(ctx.api, x, y, z), z));
    }
    Object.assign(call.data, { y, items, gone: 0, until: now + DECOYS.lifeMs, armAt: now + DECOYS.popMs, scanAt: 0, fuseAt: 0,
      sweep(hit, dx, dz) { for (const b of items) if (b.state === 'alive' && hit(b)) b.pop(dx, dz); } });
    ctx.fx('sup_decoys', call.serial, round2(call.x), y, round2(call.z), yaw256(call.yaw));
    return true;
  },
  tick(call, dt, ctx) {
    const d = call.data, now = ctx.engine.now, tank = d.items[DECOY_TANK];
    if (now < d.armAt) return true;
    if (!d.armed) { d.armed = true; ctx.units.bait.push(...d.items); }
    if (d.fuseAt && now >= d.fuseAt && tank.state === 'alive') { boom(call, ctx); leave(call, ctx); return false; }
    if (now >= d.scanAt) {
      d.scanAt = now + SCAN_MS;
      if (tank.state === 'alive' && !d.fuseAt && crowd(tank, ctx) >= DECOYS.tank.units) {
        d.fuseAt = now + DECOYS.tank.fuseMs;
        ctx.fx('sup_fuse', call.serial, DECOYS.tank.fuseMs);
      }
      // Wide machines walk right over them.
      for (const b of d.items) {
        if (b.state !== 'alive' || b.tank) continue;
        for (const u of ctx.units.grid.query(b.x, b.z, 0.3, [])) if (u.def.radius >= 0.75 && u.def.nav !== 'air' && Math.abs(u.y - b.y) < 2) { b.pop(b.x - u.x, b.z - u.z); break; }
      }
    }
    if (d.items.every(b => b.state !== 'alive')) { leave(call, ctx); return false; }
    if (now < d.until) return true;
    if (tank.state === 'alive' && crowd(tank, ctx) >= 1) boom(call, ctx);
    ctx.fx('sup_sag', call.serial);
    for (const b of d.items) b.state = 'dead';
    leave(call, ctx);
    return false;
  },
  /** Every blast on the map passes here, a soldier's too: rubber does not ask whose it was. */
  onBlast(call, [x, y, z], b) {
    if (!call.data.armed || !(b.radius > 0) || b.key === KEY) return;
    for (const item of call.data.items) {
      const dist = Math.hypot(item.x - x, item.y + 0.9 - y, item.z - z);
      if (item.state !== 'alive' || dist > b.radius) continue;
      if (item.tank) item.puncture({ x, z }, 5); else item.pop(item.x - x, item.z - z);
    }
  },
  end: leave,
  row(call) {
    const d = call.data;
    return [call.serial, round2(call.x), d.y, round2(call.z), yaw256(call.yaw), Math.round(d.until), d.gone];
  },
};
