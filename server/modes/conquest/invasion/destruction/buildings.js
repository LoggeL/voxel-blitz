// Map buildings that lose their footing. A house whose walls are shot or driven away comes down where it stands.
// Anything tall and slim falls over instead, always toward the side whose feet are gone: the same rule as the
// engine's own load check, so a tower is felled like a tree, by cutting it on the side it should fall to.
import { AIR } from '../../../../../shared/world/blocks.js';
import { KeySet } from '../../../../sim/key-set.js';
import { pack } from '../../../../sim/structure-field.js';
import { clamp, isBuilding, isGround, round1, solid } from './materials.js';

export const BUILDING_RULES = Object.freeze({
  queue: 16, everyMs: 90, delayMs: 180, againMs: 750, maxCells: 7000, maxSide: 48, standing: 0.58, minBase: 8, gutted: 0.45,
  tower: Object.freeze({ height: 12, width: 12, slim: 1.5, minBase: 3, standing: 0.62, lean: 0.3, minRise: 2 }), chunkCap: 12, gapMs: 900,
  /** A mortar shell on a roof: reach, thickest shell it breaks, cells, chunks and the pause between two roofs. */
  roof: Object.freeze({ radius: 3.4, thick: 4, air: 2, cells: 110, chunks: 4, gapMs: 600 }),
});

export function createBuildings(site) {
  const { engine, block, templateBlock, owned, edit, fx } = site;
  const rules = BUILDING_RULES;
  /** Packed cell -> its house in the template, null where the masonry is too large to be one. */
  const houses = new Map(), walked = new KeySet(12);
  let checks = [], fallen = new Set(), checkAt = 0, collapseAt = 0, roofAt = 0;

  /** Look at the buildings around (x, y, z) in a moment. `by` gets the credit when one comes down. */
  function queue(x, y, z, radius, by = null) {
    const known = checks.find(c => Math.abs(c.x - x) < 3 && Math.abs(c.z - z) < 3);
    if (known) {
      if (!known.first) Object.assign(known, { by, at: Math.min(known.at, engine.now + rules.delayMs), first: true });
      return;
    }
    if (checks.length >= rules.queue) return;
    checks.push({ x, y, z, radius, by, at: engine.now + rules.delayMs, first: true });
  }

  /**
   * The template's connected building through (x, y, z), or null when it is too large to be a house. The template
   * never changes, so every house is walked once: `cells` are packed keys, `feet` those that stand on the ground
   * and carry something (a floor slab holds nothing up), `box` is [x0, y0, z0, x1, y1, z1].
   */
  function houseAt(key) {
    const known = houses.get(key);
    if (known !== undefined) return known;
    const cells = walked.clear(), feet = [], box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    cells.add(key);
    let big = false, id = key;
    for (let i = 0; i < cells.size && !big; i++) {
      const at = cells.list[i], x = at & 1023, y = at >> 20, z = (at >> 10) & 1023;
      if (at < id) id = at;
      box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.min(box[2], z);
      box[3] = Math.max(box[3], x); box[4] = Math.max(box[4], y); box[5] = Math.max(box[5], z);
      if (isGround(templateBlock(x, y - 1, z)) && isBuilding(templateBlock(x, y + 1, z)) && isBuilding(templateBlock(x, y + 2, z))) feet.push(at);
      for (let k = 0; k < 6; k++) {
        const nx = x + (k === 0) - (k === 1), ny = y + (k === 2) - (k === 3), nz = z + (k === 4) - (k === 5);
        if (nx < 0 || ny < 1 || nz < 0 || nx > 1023 || nz > 1023 || !isBuilding(templateBlock(nx, ny, nz))) continue;
        const next = pack(nx, ny, nz);
        // Joined to one that was too large already.
        if (houses.get(next) === null) { big = true; break; }
        cells.add(next);
        if (cells.size > rules.maxCells) { big = true; break; }
      }
    }
    const house = big ? null : { id, cells: cells.list.slice(0, cells.size), feet, box };
    for (let i = 0; i < cells.size; i++) houses.set(cells.list[i], house);
    return house;
  }

  /** Which way a tower goes over: from what still stands under it toward what is gone, else toward the hit. */
  function fallDirection(cx, cz, gone, left, job) {
    let dx = 0, dz = 0;
    if (gone.n) { dx += gone.x / gone.n - cx; dz += gone.z / gone.n - cz; }
    if (left.n) { dx -= left.x / left.n - cx; dz -= left.z / left.n - cz; }
    if (Math.hypot(dx, dz) < 0.6) { dx = job.x - cx; dz = job.z - cz; }
    return Math.abs(dx) >= Math.abs(dz) ? [dx < 0 ? -1 : 1, 0] : [0, dz < 0 ? -1 : 1];
  }

  function assess({ id, cells, feet, box: [x0, y0, z0, x1, y1, z1] }, job) {
    if (fallen.has(id)) return false;
    const base = feet.length;
    // Width of the foot: mill sails and masts far up do not count.
    let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
    const gone = { n: 0, x: 0, z: 0 }, left = { n: 0, x: 0, z: 0 };
    for (const key of feet) {
      const x = key & 1023, y = key >> 20, z = (key >> 10) & 1023;
      bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z);
      // A foot is cut when any of its lowest three blocks is.
      const stands = solid(block(x, y, z)) && solid(block(x, y - 1, z)) && solid(block(x, y + 1, z)) && solid(block(x, y + 2, z));
      const side = stands ? left : gone;
      side.n++; side.x += x + 0.5; side.z += z + 0.5;
    }
    const intact = left.n;
    const height = y1 - y0 + 1, width = Math.max(bx1 - bx0, bz1 - bz0) + 1;
    const tower = height >= rules.tower.height && width <= rules.tower.width && height >= width * rules.tower.slim;
    // Bridges and long ramparts are not houses: the lanes over them must survive shelling.
    if (!tower && (x1 - x0 >= rules.maxSide || z1 - z0 >= rules.maxSide)) return false;
    if (base < (tower ? rules.tower.minBase : rules.minBase)) return false;
    const keys = [];
    for (const key of cells) {
      const x = key & 1023, y = key >> 20, z = (key >> 10) & 1023;
      if (isBuilding(block(x, y, z)) && !owned(x, y, z)) keys.push(key);
    }
    if (keys.length < 12) return false;
    // It falls when its footing is gone, or when so little of it is left that the shell gives way.
    // A tower also goes when one side of it is cut away: what is left stands too far off its middle.
    const cx = tower ? (bx0 + bx1 + 1) / 2 : (x0 + x1 + 1) / 2, cz = tower ? (bz0 + bz1 + 1) / 2 : (z0 + z1 + 1) / 2;
    const lean = tower && left.n ? Math.hypot(left.x / left.n - cx, left.z / left.n - cz) / (width / 2) : 0;
    if (intact / base >= (tower ? rules.tower.standing : rules.standing) && lean < rules.tower.lean && keys.length >= cells.length * rules.gutted) return false;
    fallen.add(id);
    let fall = null;
    if (tower) {
      const dir = fallDirection(cx, cz, gone, left, job);
      fall = { hinge: [cx + dir[0] * width / 2, y0, cz + dir[1] * width / 2], dir, minRise: rules.tower.minRise };
      site.falling.towerFall({ x: cx, y: y0, z: cz, dir, height, width, by: job.by });
      fx(['topple', round1(cx), y0, round1(cz), dir[0], dir[1], height, width]);
    }
    const sim = engine.structure;
    if (sim?.active && typeof sim.bringDown === 'function') {
      sim.bringDown(keys, { cause: job.by, origin: [Math.floor(cx), y0, Math.floor(cz)], chunkCap: rules.chunkCap, fall });
    } else {
      for (const key of keys) edit(key & 1023, key >> 20, (key >> 10) & 1023, AIR);
    }
    site.stats.collapses++;
    collapseAt = engine.now + rules.gapMs;
    fx(['collapse', round1(cx), y0, round1(cz), Math.round(clamp(Math.cbrt(keys.length) * 0.8, 2, 14))]);
    return true;
  }

  function check(job) {
    // Without a template the live world stands in for it, and that one changes.
    if (!engine.world.templateBlocks) houses.clear();
    const visited = new Set(), reach = Math.ceil(job.radius + 2);
    const cx = Math.floor(job.x), cy = Math.floor(job.y), cz = Math.floor(job.z);
    let seen = 0;
    for (let y = Math.max(1, cy - 3); y <= cy + 6; y++) {
      for (let z = Math.max(0, cz - reach); z <= cz + reach; z++) {
        for (let x = Math.max(0, cx - reach); x <= cx + reach; x++) {
          if (!isBuilding(templateBlock(x, y, z))) continue;
          const house = houseAt(pack(x, y, z));
          if (visited.has(house)) continue;
          visited.add(house);
          if (house && assess(house, job)) return true;
          if (++seen >= 8) return false;
        }
      }
    }
    return false;
  }

  /** The roof shell of column (x, z) around height y: [lowest, highest] block with a room under it, or null. */
  function shellAt(x, y, z) {
    let top = y + 3;
    while (top > y - 4 && !isBuilding(block(x, top, z))) top--;
    if (top <= y - 4 || solid(block(x, top + 1, z))) return null;
    let low = top;
    while (top - low < rules.roof.thick && isBuilding(block(x, low - 1, z))) low--;
    for (let k = 1; k <= rules.roof.air; k++) if (solid(block(x, low - k, z))) return null;
    return [low, top];
  }

  /** A mortar shell on a roof brings the part it hit down into the room below. */
  function dropRoof(x, y, z, by) {
    const sim = engine.structure, r = rules.roof.radius;
    if (engine.now < roofAt || !sim?.active || typeof sim.bringDown !== 'function') return false;
    const cx = Math.floor(x), cy = Math.floor(y), cz = Math.floor(z);
    const keys = [];
    for (let bz = Math.floor(cz - r); bz <= cz + r; bz++) {
      for (let bx = Math.floor(cx - r); bx <= cx + r; bx++) {
        if ((bx - cx) ** 2 + (bz - cz) ** 2 > r * r) continue;
        const shell = shellAt(bx, cy, bz);
        if (!shell) continue;
        for (let by = shell[0]; by <= shell[1] && keys.length < rules.roof.cells; by++) {
          if (!owned(bx, by, bz) && isBuilding(templateBlock(bx, by, bz))) keys.push(pack(bx, by, bz));
        }
      }
    }
    if (keys.length < 8) return false;
    roofAt = engine.now + rules.roof.gapMs;
    sim.bringDown(keys, { cause: by, origin: [cx, cy, cz], chunkCap: rules.roof.chunks });
    site.stats.roofs++;
    return true;
  }

  return {
    queue, dropRoof,
    reset() { houses.clear(); checks = []; fallen = new Set(); checkAt = 0; collapseAt = 0; roofAt = 0; },
    tick(now) {
      if (!checks.length || now < checkAt || now < collapseAt || site.budget <= 0) return;
      const due = checks.findIndex(c => c.at <= now);
      if (due < 0) return;
      checkAt = now + rules.everyMs;
      const [job] = checks.splice(due, 1);
      const down = site.as(job.by, () => check(job));
      // Craters and shells chew on for a moment after the bang: look a second time.
      if (!down && job.first) checks.push({ ...job, first: false, at: now + rules.againMs });
    },
  };
}
