// Set piece of line 2 (see index.js): the quarry's demolition charges. Three seconds after the Choir
// takes Kalkbruch, the west face of the Altar comes down over the post and the south narrows are
// buried. Units under the slide are crushed, survivors are stunned, and the rock dam in the south
// narrows stays: for the rest of the match the south lane has to come round by the north narrows.
// Only Choir units are hurt, and no rock is moved next to a soldier or a hull.
import { AIR, BEDROCK, DUST_SANDSTONE, FLUID_BLOCKS, GRAVEL, MOLTEN, PALE, STONE, isSolidBlock } from '../../../../../shared/world/blocks.js';
import { longwatchTopY } from '../../../../../shared/world/longwatch/terrain.js';
import { hurtUnit } from '../support/blast.js';

export const KALKBRUCH = Object.freeze({
  fuseS: 3,
  /** Ground units inside one of these boxes are hit. `damage` is before armor and the global scale. */
  crush: Object.freeze([
    Object.freeze({ x0: 678, x1: 694, z0: 199, z1: 232, damage: 2600 }), // under the dam
    Object.freeze({ x0: 672, x1: 702, z0: 195, z1: 236, damage: 1400 }), // the south narrows
    Object.freeze({ x0: 652, x1: 692, z0: 144, z1: 206, damage: 1400 }), // foot of the Altar
    Object.freeze({ x0: 624, x1: 692, z0: 134, z1: 210, damage: 800 }),  // the slide's run-out over the post
  ]),
  /** A boss loses at most this share of its health to the slide. */
  bossShare: 0.08,
  stunMs: 2600,
  /** The dam: top voxel per column from west (x0) to east over a floor at 31. Both faces rise by 2, too steep to walk. */
  dam: Object.freeze({ x0: 682, z0: 199, z1: 231, floor: 31, profile: Object.freeze([2, 4, 5, 6, 6, 6, 5, 4, 2]) }),
  /** Where the dam leans on the Altar it is one block of rock: the face's scree would be a stair over a lower heap. */
  shoulder: Object.freeze({ x0: 682, x1: 692, z0: 199, z1: 205, top: 39 }),
  /** The bite out of the Altar's west face. */
  bite: Object.freeze({ x0: 678, x1: 684, z0: 163, z1: 181, base: 35, slope: 1.5 }),
  /** Loose rock at the foot of the face, walkable. */
  talus: Object.freeze({ x0: 661, x1: 677, z0: 157, z1: 188 }),
  /** Voxel writes in all, per tick, and how long cells blocked by a body are retried. */
  maxEdits: 2400, editsPerTick: 120, retryS: 9,
  /** No rock is placed or taken this close to a soldier or a hull. */
  soldierGap: 2.6, vehicleGap: 5,
  rings: Object.freeze([[646.5, 161.5, 15], [668.5, 174.5, 14], [686.5, 215.5, 14]]),
  fuses: Object.freeze([[676.5, 39, 152.5], [678.5, 41, 164.5], [679.5, 43, 176.5], [682.5, 41, 196.5]]),
  booms: Object.freeze([[677.5, 39, 166.5, 7], [678.5, 41, 177.5, 7], [673.5, 33, 187.5, 6], [686.5, 36, 209.5, 8], [686.5, 36, 222.5, 7]]),
});

const R = KALKBRUCH;
const ROCK = [PALE, PALE, PALE, STONE, DUST_SANDSTONE, GRAVEL];

function hash01(x, y, z) {
  let h = (Math.imul(x, 0x9E3779B1) ^ Math.imul(y, 0xC2B2AE35) ^ Math.imul(z, 0x85EBCA6B)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x27D4EB2F) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
const rock = (x, y, z) => ROCK[Math.floor(hash01(x, y, z) * ROCK.length)];
const solid = id => id !== AIR && isSolidBlock(id);

/** The slide's voxel edits `[x, y, z, id]` in the order they happen: the dam first, so the cap never cuts it. */
export function planEdits(world) {
  const out = [], block = (x, y, z) => world.getBlock(x, y, z);
  const d = R.dam, dam = [];
  d.profile.forEach((h, i) => {
    const x = d.x0 + i;
    for (let z = d.z0; z <= d.z1; z++) {
      // The crest is ragged; the outer columns are not, they are what stops a unit.
      const ragged = i > 1 && i < d.profile.length - 2 && hash01(x, 7, z) < 0.3 ? 1 : 0;
      const top = d.floor + h + ragged;
      for (let y = longwatchTopY(x, z) + 1; y <= top; y++) if (!solid(block(x, y, z))) dam.push([x, y, z, rock(x, y, z)]);
    }
  });
  const s = R.shoulder;
  for (let x = s.x0; x <= s.x1; x++) {
    for (let z = s.z0; z <= s.z1; z++) {
      const heaped = x < d.x0 + d.profile.length ? d.floor + d.profile[x - d.x0] + 1 : 0;
      for (let y = longwatchTopY(x, z) + 1; y <= s.top; y++) {
        if (!solid(block(x, y, z)) && !(y <= heaped && dam.some(c => c[0] === x && c[1] === y && c[2] === z))) dam.push([x, y, z, rock(x, y, z)]);
      }
    }
  }
  // It piles up from the bottom.
  dam.sort((a, b) => a[1] - b[1]);
  out.push(...dam);

  const b = R.bite;
  const cut = [];
  for (let x = b.x0; x <= b.x1; x++) {
    for (let z = b.z0; z <= b.z1; z++) {
      const edge = Math.min(z - b.z0, b.z1 - z, 4);
      const keep = Math.round(b.base + (x - b.x0) * b.slope + (4 - edge) * 1.6 + hash01(x, 3, z) * 1.4);
      for (let y = Math.min(52, longwatchTopY(x, z) + 4); y > keep; y--) if (solid(block(x, y, z))) cut.push([x, y, z, AIR]);
    }
  }
  cut.sort((a, c) => c[1] - a[1]);
  out.push(...cut);

  const t = R.talus, mx = t.x1, mz = (t.z0 + t.z1) / 2, rx = t.x1 - t.x0 + 1, rz = (t.z1 - t.z0) / 2 + 1;
  for (let x = t.x0; x <= t.x1; x++) {
    for (let z = t.z0; z <= t.z1; z++) {
      const k = 1 - Math.hypot((x - mx) / rx, (z - mz) / rz);
      const floor = longwatchTopY(x, z);
      // Only on the flat pit floor, one voxel high and in patches: it must not wall anything off.
      if (k <= 0 || floor > 32 || hash01(x, 11, z) > 0.25 + k * 0.6) continue;
      if (!solid(block(x, floor + 1, z))) out.push([x, floor + 1, z, rock(x, floor + 1, z)]);
    }
  }
  return out;
}

function crush(ctx, stun) {
  let kills = 0;
  for (const u of ctx.units.list()) {
    if (!u.alive || u.def.nav === 'air') continue;
    let damage = 0;
    for (const zone of R.crush) {
      if (u.x >= zone.x0 && u.x <= zone.x1 && u.z >= zone.z0 && u.z <= zone.z1) { damage = zone.damage; break; }
    }
    // Up on the Altar and the gallery is over the slide.
    if (!damage || u.y > 41) continue;
    if (u.def.boss) damage = Math.min(damage, u.maxHp * R.bossShare);
    if (hurtUnit(ctx, u, damage, null, 'rockslide', { from: [u.x + 6, u.y + 6, u.z] })) kills++;
    else if (stun && u.alive && !u.def.boss) ctx.api.stagger(u, R.stunMs);
  }
  return kills;
}

/** Writes the planned edits over a few ticks. Cells next to a soldier, a hull, a unit or a defence wait, then are dropped. */
function pour(ctx) {
  const { engine, policy } = ctx, world = engine.world;
  let queue = planEdits(world), edits = 0;
  ctx.every((dt, t) => {
    const soldiers = ctx.soldiers();
    const hulls = [...(engine.vehicles?.vehicles?.values?.() ?? [])];
    const units = ctx.units.list().filter(u => u.alive && u.x > 650 && u.x < 700 && u.z > 150 && u.z < 240);
    const blocked = (x, y, z) => {
      const px = x + 0.5, pz = z + 0.5;
      for (const p of soldiers) if ((p.x - px) ** 2 + (p.z - pz) ** 2 < R.soldierGap ** 2 && y > p.y - 4 && y < p.y + 12) return true;
      for (const v of hulls) if ((v.x - px) ** 2 + (v.z - pz) ** 2 < R.vehicleGap ** 2 && Math.abs(v.y - y) < 6) return true;
      for (const u of units) {
        const r = u.def.radius + 0.6;
        if (Math.abs(u.x - px) < r && Math.abs(u.z - pz) < r && y + 1 > u.y - 1 && y < u.y + u.def.height) return true;
      }
      return !!policy.structures?.atCell(x, y, z);
    };
    const waiting = [];
    let wrote = 0, i = 0;
    for (; i < queue.length && wrote < R.editsPerTick && edits < R.maxEdits; i++) {
      const [x, y, z, id] = queue[i], now = world.getBlock(x, y, z);
      if (id === AIR ? !solid(now) : solid(now)) continue;
      if (now === BEDROCK || now === MOLTEN || (id !== AIR && FLUID_BLOCKS.has(now))) continue;
      if (blocked(x, y, z)) { waiting.push(queue[i]); continue; }
      if (world.setBlock(x, y, z, id) === false) continue;
      engine.pushBlockDelta(x, y, z, id);
      wrote++; edits++;
    }
    // Untried cells keep their order; blocked ones go to the back.
    queue = queue.slice(i).concat(waiting);
    if (!queue.length || edits >= R.maxEdits || t >= R.retryS) {
      policy.units.nav?.markDirty?.();
      return false;
    }
    return true;
  });
}

function detonate(ctx) {
  for (const [x, y, z, radius] of R.booms) ctx.fx('boom', x, y, z, radius, 'shell');
  const kills = crush(ctx, true);
  pour(ctx);
  // Whatever ran into the narrows while the rock was still falling.
  ctx.after(0.6, () => crush(ctx, false));
  // Short: LINE LOST and FALL BACK are waiting behind it in the HUD's queue.
  ctx.banner({ key: 'setpiece:2:slide', title: 'ROCKSLIDE', tone: 'own', ms: 2600, x: 686, z: 215, priority: 7,
    detail: kills ? `${kills} CRUSHED · SOUTH NARROWS BURIED` : 'SOUTH NARROWS BURIED' });
}

function fire(ctx) {
  const post = ctx.line?.def?.post, world = ctx.engine?.world;
  // Placed by hand for Longwatch's quarry; any other ground gets nothing.
  if (!post || Math.abs(post.x - 645.5) > 4 || Math.abs(post.z - 160.5) > 4) return;
  if (typeof world?.setBlock !== 'function' || (world.dimensions?.sx ?? 0) < 722) return;
  ctx.banner({ key: 'setpiece:2', title: 'QUARRY CHARGES LIT', detail: 'ROCKSLIDE IN 3 · FALL BACK WEST', tone: 'warn',
    ms: R.fuseS * 1000, x: 668, z: 178, stripes: true, priority: 8 });
  for (const [x, z, radius] of R.rings) ctx.fx('telegraph', x, longwatchTopY(Math.floor(x), Math.floor(z)) + 1.02, z, radius, R.fuseS * 1000, 'stomp');
  R.fuses.forEach(([x, y, z], i) => ctx.after(0.4 + i * 0.65, () => ctx.fx('boom', x, y, z, 1.6, 'shell')));
  ctx.after(R.fuseS, () => detonate(ctx));
}

export default { line: 2, fire };
