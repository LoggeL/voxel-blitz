// FREIGHT 404: 112 m of rails unfold along the aimed heading, a horn sounds, and an armoured freight train crosses the
// field. It is late, sometimes later than that, and it does not brake. Light machines are thrown, wide ones shoved
// aside, and only a giant on the line stops it: the train derails into it, car after car. Whatever is not ground is
// cut out of the loading gauge, the defenders' own walls on the line lose half their health, and soldiers on the
// track are thrown clear with a bruise.
// fx: ['sup_rails', serial, x0, z0, x1, z1, ms, [rail heights every 4 m]], ['sup_late', serial, ms],
//     ['sup_bonk', serial, soldier id], ['sup_derail', serial, metres along the line].
// match.conquest.invasion.calls.freight.active: [[serial, x0, z0, x1, z1, departAt, derailAt | 0, derail metres, heights]].
import { AIR } from '../../../../../../shared/world/blocks.js';
import { FREIGHT, freightLength, freightRunMs } from '../../../../../../shared/invasion/extras/calls.js';
import { evHit } from '../../../../../protocol/events.js';
import { FOLIAGE, TRUNK, isGround, solid } from '../../destruction/materials.js';
import { fluid } from '../../units/nav.js';
import { blast, callerOf, hurtUnit, round2 } from '../blast.js';
import { fling, throwBody } from '../knock.js';
import bell from './bell.js';

const KEY = 'freight', PILE_MS = 260;

/** The ground under the rails: the top of the column without houses, trees and the defenders' structures. */
function bed(ctx, x, z) {
  const { world } = ctx.engine, cx = Math.floor(x), cz = Math.floor(z);
  for (let y = (world.dimensions?.sy ?? 96) - 1; y > 0; y--) {
    const id = world.getBlock(cx, y, cz);
    if (id === AIR) continue;
    if (fluid(id) || isGround(id) && !ctx.policy.structures.atCell(cx, y, cz)) return y + 1;
  }
  return 1;
}

/** Rail heights every `step` metres: on the ground, and on trestles where it falls away faster than the grade allows. */
export function railHeights(ctx, x0, z0, dx, dz, length) {
  const n = Math.round(length / FREIGHT.step), out = [];
  for (let i = 0; i <= n; i++) {
    let top = 0;
    for (const along of [-2, 0, 2]) for (const side of [-1.5, 0, 1.5]) {
      const k = Math.min(length, Math.max(0, i * FREIGHT.step + along));
      top = Math.max(top, bed(ctx, x0 + dx * k - dz * side, z0 + dz * k + dx * side));
    }
    out.push(top);
  }
  const rise = FREIGHT.grade * FREIGHT.step;
  for (let i = 1; i <= n; i++) out[i] = Math.max(out[i], out[i - 1] - rise);
  for (let i = n - 1; i >= 0; i--) out[i] = Math.max(out[i], out[i + 1] - rise);
  return out.map(round2);
}

export function railAt(heights, k) {
  const s = Math.max(0, Math.min(heights.length - 1.001, k / FREIGHT.step)), i = Math.floor(s);
  return heights[i] + (heights[i + 1] - heights[i]) * (s - i);
}

/** The line through the aimed point, cut off at the edge of the map. */
function lay(call, ctx) {
  const dx = -Math.sin(call.yaw), dz = -Math.cos(call.yaw), size = ctx.engine.world.dimensions ?? { sx: 1e4, sz: 1e4 };
  const inside = k => { const x = call.x + dx * k, z = call.z + dz * k; return x > 3 && z > 3 && x < size.sx - 3 && z < size.sz - 3; };
  let a = 0, b = 0;
  while (a < FREIGHT.half && inside(-(a + FREIGHT.step))) a += FREIGHT.step;
  while (b < FREIGHT.half && inside(b + FREIGHT.step)) b += FREIGHT.step;
  if (!b) b = FREIGHT.step;
  const x0 = call.x - dx * a, z0 = call.z - dz * a, length = a + b;
  return { x0, z0, dx, dz, length, heights: railHeights(ctx, x0, z0, dx, dz, length) };
}

function along(d, x, z) {
  const rx = x - d.x0, rz = z - d.z0;
  return { k: rx * d.dx + rz * d.dz, side: rz * d.dx - rx * d.dz };
}

/** Clear the loading gauge up to `to` metres. */
function cut(call, ctx, to) {
  const d = call.data, { engine, policy } = ctx, sim = engine.structure, by = call.by?.id ?? null;
  let budget = Math.min(FREIGHT.cutsPerTick, FREIGHT.cutsTotal - d.cuts);
  if (budget <= 0) return;
  const work = () => {
    for (; d.cutAt < to && budget > 0; d.cutAt += 0.5) {
      const base = railAt(d.heights, d.cutAt);
      for (let side = -FREIGHT.gauge.half; side <= FREIGHT.gauge.half + 0.01; side += FREIGHT.gauge.half / 4) {
        const x = Math.floor(d.x0 + d.dx * d.cutAt - d.dz * side), z = Math.floor(d.z0 + d.dz * d.cutAt + d.dx * side);
        for (let y = Math.floor(base); y < base + FREIGHT.gauge.height; y++) {
          const id = engine.world.getBlock(x, y, z);
          if (id === AIR || !solid(id) && !FOLIAGE.has(id) || isGround(id) && y < base + 0.5 || policy.structures.atCell(x, y, z)) continue;
          if (engine.world.setBlock(x, y, z, AIR) === false) continue;
          engine.pushBlockDelta(x, y, z, AIR);
          budget--;
          if (d.cuts++ % 7 === 0) ctx.fx('crush', x, y, z, FOLIAGE.has(id) ? 0 : TRUNK.has(id) ? 1 : 2);
        }
      }
    }
  };
  // What the hole held up comes down on the caller's account.
  const before = sim?.cause ?? null;
  sim?.attribute?.(by === null ? null : String(by));
  try { work(); } finally { sim?.attribute?.(before); }
}

function derail(call, ctx, u, k) {
  const d = call.data, owner = callerOf(call, ctx), y = railAt(d.heights, k);
  d.derailAt = ctx.engine.now;
  d.derailK = k;
  d.piled = 0;
  ctx.fx('sup_derail', call.serial, round2(k));
  if (hurtUnit(ctx, u, FREIGHT.blockDamage, owner, KEY, { point: [d.x0 + d.dx * k, y + 2, d.z0 + d.dz * k], from: [d.x0, y, d.z0] })) d.kills++;
  d.kills += blast(ctx, owner, d.x0 + d.dx * k, y + 2, d.z0 + d.dz * k, { radius: FREIGHT.derail.radius, damage: FREIGHT.derail.damage, key: KEY, style: 'freight', terrain: 3.5 });
  if (u.alive) ctx.api.stagger(u, FREIGHT.derail.staggerMs);
}

/** One machine meets the train. */
function ram(call, ctx, u, side) {
  const d = call.data, { units } = ctx, owner = callerOf(call, ctx), def = u.def, light = def.radius <= FREIGHT.light;
  const out = Math.abs(side) > 0.25 ? Math.sign(side) : units.rand() < 0.5 ? -1 : 1;
  const ox = -d.dz * out, oz = d.dx * out;
  const hit = { point: [u.x - d.dx * 2 - ox * 1.2, u.y + 0.4, u.z - d.dz * 2 - oz * 1.2], from: [u.x - d.dx * 3, u.y, u.z - d.dz * 3] };
  ctx.fx('sup_slap', call.serial, u.n, round2(u.x), round2(u.y + def.height * 0.4), round2(u.z), light ? 0 : 1);
  // Some die on the buffer beam, the others where they come down.
  const alive = light && !def.static && units.rand() < 0.55;
  if (!alive && hurtUnit(ctx, u, light ? FREIGHT.damage : FREIGHT.heavyDamage, owner, KEY, hit)) { d.kills++; return; }
  if (def.nav === 'air' && !light) return;
  const speed = light ? 8 + units.rand() * 6 : 6, up = light ? 9 + units.rand() * 5 : 4.5, on = light ? 9 + units.rand() * 6 : 3;
  const thrown = fling(ctx, u, ox * speed + d.dx * on, up, oz * speed + d.dz * on, { owner, key: KEY, staggerMs: 2000,
    damage: alive ? FREIGHT.damage : FREIGHT.landing });
  if (thrown) { d.thrown++; if (alive && u.hp <= FREIGHT.damage * 0.8) d.kills++; } else if (alive && hurtUnit(ctx, u, FREIGHT.damage, owner, KEY, hit)) d.kills++;
}

function plough(call, ctx, tail, head) {
  const d = call.data, { engine, policy } = ctx, now = engine.now, w = FREIGHT.gauge.half;
  for (const u of ctx.units.units.values()) {
    if (!u.alive || d.hit.has(u.n)) continue;
    const { k, side } = along(d, u.x, u.z), r = u.def.radius;
    if (k > head + r || k < tail - r || Math.abs(side) > w - 0.2 + r * 0.8) continue;
    const y = railAt(d.heights, k);
    if (u.y > y + FREIGHT.gauge.height || u.y + u.def.height < y - 1) continue;
    d.hit.add(u.n);
    if (r >= FREIGHT.block && u.def.nav !== 'air' && !u.def.static) {
      // Only what stands before the engine stops the train; a giant that walks into its side is merely hit by it.
      if (head - (k - r) < FREIGHT.carLength) { derail(call, ctx, u, Math.max(6, Math.min(head, k - r))); return; }
      ctx.fx('sup_slap', call.serial, u.n, round2(u.x), round2(u.y + 2), round2(u.z), 1);
      if (hurtUnit(ctx, u, FREIGHT.heavyDamage, callerOf(call, ctx), KEY, { point: [u.x, u.y + 2, u.z], from: [d.x0, y, d.z0] })) d.kills++;
      else ctx.api.stagger(u, FREIGHT.derail.staggerMs);
      continue;
    }
    ram(call, ctx, u, side);
  }
  for (const p of engine.entities.values()) {
    if (p.state !== 'alive' || p.vehicleId || (d.bonked.get(p.id) ?? 0) > now) continue;
    const { k, side } = along(d, p.x, p.z);
    if (k > head + 0.6 || k < tail || Math.abs(side) > w + 0.3) continue;
    const y = railAt(d.heights, k);
    if (p.y > y + FREIGHT.gauge.height || p.y < y - 2) continue;
    d.bonked.set(p.id, now + 2500);
    const out = side < 0 ? -1 : 1, S = FREIGHT.soldier;
    throwBody(p, (-d.dz * out + d.dx * 0.5) / 1.12, (d.dx * out + d.dz * 0.5) / 1.12, S.side, S.up);
    // A bruise and a long flight. It never kills.
    const hurt = Math.min(S.damage, p.hp - 1);
    if (hurt > 0) {
      p.takeDamage(hurt, false, null, KEY);
      engine.tickEvents.push(evHit('', p.id, hurt, false, [p.x, p.y + 1, p.z], p.lastDamage));
    }
    ctx.fx('sup_bonk', call.serial, String(p.id));
  }
  for (const v of engine.vehicles?.vehicles?.values?.() ?? []) {
    if (!(v.hp > 0) || d.hit.has(`v${v.id}`)) continue;
    const { k, side } = along(d, v.x, v.z);
    if (k > head + 2 || k < tail || Math.abs(side) > w + 1.4 || Math.abs(v.y - railAt(d.heights, k)) > FREIGHT.gauge.height) continue;
    d.hit.add(`v${v.id}`);
    engine.vehicles.damage(v.id, FREIGHT.hull, null, { cls: 'he' });
  }
  const at = [d.x0 + d.dx * head, d.z0 + d.dz * head];
  for (const s of policy.structures.near(at[0], at[1], 3)) {
    if (d.hit.has(`s${s.id}`) || s.stage >= 3) continue;
    if (!s.cells.some(([x, , z]) => { const a = along(d, x + 0.5, z + 0.5); return a.k <= head + 1 && Math.abs(a.side) <= w + 0.5; })) continue;
    d.hit.add(`s${s.id}`);
    policy.structures.damage(s.id, s.maxHp * FREIGHT.structureShare, null, { x: at[0], z: at[1] });
  }
  for (const other of ctx.running('bell')) {
    const a = along(d, other.x, other.z);
    if (d.hit.has(`bell${other.serial}`) || a.k > head + 2 || a.k < tail || Math.abs(a.side) > w + 2.4) continue;
    d.hit.add(`bell${other.serial}`);
    bell.smash(other, ctx);
  }
  for (const other of ctx.running('decoys')) other.data.sweep?.(p => { const a = along(d, p.x, p.z); return a.k <= head + 1 && a.k >= tail && Math.abs(a.side) <= w + 0.6; }, d.dx, d.dz);
}

function finish(call, ctx) {
  const d = call.data, owner = callerOf(call, ctx);
  if (owner && d.kills >= 6) ctx.policy.extras?.get('overkill')?.trick?.(owner.id, 'express');
  return false;
}

export default {
  id: 'freight',
  announce(call, ctx) {
    const line = lay(call, ctx);
    Object.assign(call.data, line, { departAt: 0, cutAt: 0, cuts: 0, kills: 0, thrown: 0, hit: new Set(), bonked: new Map(), derailAt: 0, derailK: 0 });
    ctx.fx('sup_rails', call.serial, round2(line.x0), round2(line.z0), round2(line.x0 + line.dx * line.length), round2(line.z0 + line.dz * line.length),
      Math.round(call.at - ctx.engine.now), line.heights);
  },
  execute(call, ctx) {
    const L = FREIGHT.late, late = ctx.units.rand() < L.chance ? Math.round(L.minMs + ctx.units.rand() * (L.maxMs - L.minMs)) : 0;
    call.data.departAt = ctx.engine.now + late;
    if (late) ctx.fx('sup_late', call.serial, late);
    return true;
  },
  tick(call, dt, ctx) {
    const d = call.data, now = ctx.engine.now, t = now - d.departAt;
    if (d.derailAt) {
      // The cars run into each other, one after the other.
      while (d.piled < FREIGHT.cars && now >= d.derailAt + (d.piled + 1) * PILE_MS) {
        const k = Math.max(0, d.derailK - 3 - d.piled * 4.2), side = d.piled % 2 ? 3.4 : -3.4, x = d.x0 + d.dx * k - d.dz * side, z = d.z0 + d.dz * k + d.dx * side;
        d.kills += blast(ctx, callerOf(call, ctx), x, railAt(d.heights, k) + 1.6, z, { radius: 6.5, damage: 520, key: KEY, style: 'freight' });
        d.piled++;
      }
      return d.piled < FREIGHT.cars ? true : finish(call, ctx);
    }
    if (t < 0) return true;
    const head = Math.min(d.length, t / 1000 * FREIGHT.speed), tail = t / 1000 * FREIGHT.speed - freightLength;
    cut(call, ctx, Math.min(d.length, head + 3));
    plough(call, ctx, tail, head);
    return t < freightRunMs(d.length) ? true : finish(call, ctx);
  },
  row(call) {
    const d = call.data;
    return [call.serial, round2(d.x0), round2(d.z0), round2(d.x0 + d.dx * d.length), round2(d.z0 + d.dz * d.length),
      Math.round(d.departAt), Math.round(d.derailAt), round2(d.derailK), d.heights];
  },
};
