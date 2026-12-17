// Painting api of the Long Watch sectors (shared/world/longwatch/sectors/*.js).
//
// A sector file default-exports:
//   id                  'dornfeld' | 'kalkbruch' | 'brueckenau' | 'staustufe' | 'keep' | 'forge'
//   bounds              { x0, x1 } world x range, x0 inclusive, x1 exclusive
//   height(x, z, base)  top terrain voxel y (float, rounded later) of cell (x, z); `base` is
//                       the open valley floor (~30). Called up to 14 m past the bounds for
//                       the cross-fade with the neighbours.
//   cliffs?(x, z)       true where a step of 2 m or more may stay a cliff; elsewhere the
//                       terrain lowers ground until neighbours differ by at most 1 voxel
//   water?(x, z)        top water voxel y of the cell, 0 when dry
//   surface?(x, z, h)   block id of the top terrain voxel (0/undefined: meadow)
//   rock?(x, y, z)      block id of cliff columns
//   bridges             [{ id, x0, x1, z0, z1, deckY }] inclusive decks, built by the generator
//   roads               [{ id, kind: 'paved' | 'dirt', width, points: [[x, z], ...] }]
//   lanes               [{ id, points: [[x, z], ...] }] the three 12 m ground lanes
//   line                the sector's defence line or null (see plan.js; points are
//                       [x, z, yaw] / [x, z, heightOverGround], y is resolved from the terrain)
//   base?               Conquest HQ of the keep and the Forge
//   landmarks           [{ id, kind, x, z, rise, primary? }] (ids with "chimney" smoke)
//   dressing            [{ id, type, x, z, rise }] burning wrecks (smoke columns)
//   signs?              wall signs, [title, subtitle, x, y, z, width, height, '+z' | '-z', glow?]:
//                       centred on a solid wall face at plane z with air in front of every cell
//   paint(api)          voxel set pieces, after terrain and bridges exist
//
// The api writes only inside the sector's bounds +- PAINT_MARGIN. It also guards
// what play needs, so a set piece cannot close the map (writes there are dropped):
//   lanes and the post core (7 m)    nothing solid from 2 m to 7 m over the ground
//   spawn rects, deploy points,      nothing solid from 1 m to 7 m over the ground
//   vehicle pads, HQ spawns
// and nothing digs terrain out of a guarded cell. tools/invasion/map-test.mjs
// checks walkability; tools/invasion/map-preview.mjs renders the result.
//
// Coordinates are integer voxel cells (x east, y up, z south); box ranges are
// inclusive. `floorY(x, z)` is the first free voxel over the terrain.
//
//   api.B                        every block id from shared/world/blocks.js
//   api.sector, api.bounds, api.dims
//   api.heightAt(x, z)           top terrain voxel y (before any painting)
//   api.floorY(x, z)             heightAt + 1
//   api.topAt(x, z)              highest solid voxel y right now
//   api.kindAt(x, z)             terrain kind (LONGWATCH_CELL_KIND)
//   api.get / api.set(x,y,z,id)  one voxel; set returns false when dropped
//   api.box(x0,y0,z0,x1,y1,z1,id)        solid box
//   api.hollow(x0,y0,z0,x1,y1,z1,id)     walls and floor/ceiling shell
//   api.clear(x0,y0,z0,x1,y1,z1)         air box
//   api.pillar(x, z, yTop, id)           column from the ground up to yTop
//   api.line([x,y,z], [x,y,z], id)       3D voxel line (6-connected)
//   api.cylinder(cx, cz, r, y0, y1, id, { hollow })
//   api.disc(cx, cz, r, y, id)
//   api.dome(cx, cy, cz, r, id, { from, to })   shell of a sphere between unit heights
//   api.paintTop(x, z, id)               recolour the top terrain voxel
//   api.patch(x0, z0, x1, z1, id | fn)   recolour terrain tops in a rect
//   api.road(points, { width, id })      recolour terrain tops along a polyline
//   api.trench(points, { width, parapet })   1 m deep trench, parapet on its east side
//   api.crater(cx, cz, r, { depth })     scorched bowl, walkable
//   api.tree(x, z, { kind, h, seed })    'oak' | 'birch' | 'pine' | 'dead'
//   api.rock(x, z, r, { id })            boulder sitting on the ground
//   api.hedge(points, { h, seed })       leaf hedge, skips lanes and reservations
//   api.wall(points, { h, id, gapEvery })    wall following the ground
//   api.ruinWall(points, { h, id, seed })    ragged, broken wall
//   api.house(x0, z0, w, d, { floors, wall, roof, floor, door, ruin })
//   api.building(x0, z0, w, d, { h, wall, roof, door, doorWidth, doorHeight })  flat roof
//   api.roofPyramid(x0, y, z0, size, id)
//   api.chimney(cx, cz, r, h, { id, band, cap })
//   api.lattice(x, z, h, id)             4-leg steel mast, 4 x 4 m
//   api.antenna(x, z, h)                 thin mast with a light on top
//   api.lamp(x, z, h)                    post with a glowing head
//   api.padMark(cx, cz, r, { ring })     flush landing ring and cross on the ground
//   api.wreck(x, z, { type, along })     burnt 'tank' or 'truck' hull
//   api.scatter(n, salt, fn, { x0, z0, x1, z1, pad })  fn(x, z, rand) on free spots
//   api.canPlace(x0, z0, x1, z1)         no lane, reservation, road, water or cliff in the rect
//   api.isLane(x, z), api.isReserved(x, z), api.rng(salt), api.noise(x, z, scale, salt)

import * as B from '../blocks.js';
import { LONGWATCH_CELL_KIND as KIND } from './terrain.js';
import { LONGWATCH_BASES, LONGWATCH_LINES, LONGWATCH_SECTORS } from './plan.js';
import { clamp, fbm, hash2i, mulberry32, nearPath } from './util.js';

export const PAINT_MARGIN = 12;
/** Guard levels per column: 0 free, else the first height over the ground that stays clear. */
export const GUARD_CLEAR = 1, GUARD_LOW = 2;
const GUARD_TOP = 7;
const LANE_HALF = 7, POST_CORE = 7;

/** Per-column guard levels of the whole map (see the header). */
export function longwatchGuard(dimensions) {
  const { sx, sz } = dimensions, guard = new Uint8Array(sx * sz);
  const mark = (x0, z0, x1, z1, level, test = null) => {
    for (let z = Math.max(0, Math.floor(z0)); z <= Math.min(sz - 1, Math.floor(z1)); z++) {
      for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(sx - 1, Math.floor(x1)); x++) {
        if (test && !test(x + 0.5, z + 0.5)) continue;
        const i = z * sx + x;
        if (!guard[i] || guard[i] > level) guard[i] = level;
      }
    }
  };
  for (const s of LONGWATCH_SECTORS) {
    for (const lane of s.lanes) {
      const xs = lane.points.map(p => p[0]), zs = lane.points.map(p => p[1]);
      mark(Math.min(...xs) - LANE_HALF, Math.min(...zs) - LANE_HALF, Math.max(...xs) + LANE_HALF, Math.max(...zs) + LANE_HALF,
        GUARD_LOW, (x, z) => nearPath(lane.points, x, z).d <= LANE_HALF);
    }
  }
  const pad = (p) => {
    const r = p.type === 'helicopter' ? 7 : 4.5;
    mark(p.x - r, p.z - r, p.x + r, p.z + r, GUARD_CLEAR);
  };
  for (const l of LONGWATCH_LINES) {
    const { post } = l;
    mark(post.x - POST_CORE, post.z - POST_CORE, post.x + POST_CORE, post.z + POST_CORE, GUARD_LOW,
      (x, z) => Math.hypot(x - post.x, z - post.z) <= POST_CORE);
    mark(post.x - 1, post.z - 1, post.x + 1, post.z + 1, GUARD_CLEAR);
    for (const r of l.spawns) mark(r.x - 1, r.z - 1, r.x + r.w, r.z + r.d, GUARD_CLEAR);
    for (const [x, z] of l.deploy) mark(x - 1.5, z - 1.5, x + 1.5, z + 1.5, GUARD_CLEAR);
    l.vehiclePads.forEach(pad);
  }
  for (const b of Object.values(LONGWATCH_BASES)) {
    for (const [x, z] of b.spawns) mark(x - 1.5, z - 1.5, x + 1.5, z + 1.5, GUARD_CLEAR);
    b.vehiclePads.forEach(pad);
  }
  return guard;
}

const SIDES = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] };

/** The api of one sector (see the header). `blocks` is the y/z/x voxel array. */
export function createPaintApi({ blocks, dimensions, terrain, sector, guard }) {
  const { sx: SX, sy: SY, sz: SZ } = dimensions, plane = SX * SZ;
  const cx0 = Math.max(0, sector.bounds.x0 - PAINT_MARGIN), cx1 = Math.min(SX, sector.bounds.x1 + PAINT_MARGIN) - 1;
  const inside = (x, z) => x >= cx0 && x <= cx1 && z >= 0 && z < SZ;
  const col = (x, z) => clamp(Math.floor(z), 0, SZ - 1) * SX + clamp(Math.floor(x), 0, SX - 1);
  const heightAt = (x, z) => terrain.heights[col(x, z)];
  const floorY = (x, z) => heightAt(x, z) + 1;
  const get = (x, y, z) => {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return B.AIR;
    return blocks[y * plane + z * SX + x];
  };
  function set(x, y, z, id) {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    if (!inside(x, z) || y < 1 || y >= SY) return false;
    const i = z * SX + x, level = guard[i];
    if (level) {
      const g = terrain.heights[i], solid = B.isSolidBlock(id);
      if (solid && y >= g + level && y <= g + GUARD_TOP) return false;
      if (!solid && y <= g) return false;
    }
    blocks[y * plane + i] = id;
    return true;
  }
  const box = (x0, y0, z0, x1, y1, z1, id) => {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) {
      for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) {
        for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) set(x, y, z, id);
      }
    }
  };
  const hollow = (x0, y0, z0, x1, y1, z1, id) => {
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          const shell = x === x0 || x === x1 || z === z0 || z === z1 || y === y0 || y === y1;
          set(x, y, z, shell ? id : B.AIR);
        }
      }
    }
  };
  const clear = (x0, y0, z0, x1, y1, z1) => box(x0, y0, z0, x1, y1, z1, B.AIR);
  const topAt = (x, z) => {
    for (let y = SY - 1; y > 0; y--) if (B.isSolidBlock(get(x, y, z))) return y;
    return 0;
  };
  const pillar = (x, z, yTop, id) => box(x, floorY(x, z), z, x, yTop, z, id);
  const line = (a, b, id) => {
    let [x, y, z] = a.map(Math.floor);
    const [tx, ty, tz] = b.map(Math.floor);
    const dx = tx - x, dy = ty - y, dz = tz - z, n = Math.abs(dx) + Math.abs(dy) + Math.abs(dz);
    set(x, y, z, id);
    let ix = 0, iy = 0, iz = 0;
    for (let k = 0; k < n; k++) {
      const rx = dx ? (ix + 0.5) / Math.abs(dx) : Infinity, ry = dy ? (iy + 0.5) / Math.abs(dy) : Infinity, rz = dz ? (iz + 0.5) / Math.abs(dz) : Infinity;
      if (rx <= ry && rx <= rz) { x += Math.sign(dx); ix++; }
      else if (ry <= rz) { y += Math.sign(dy); iy++; }
      else { z += Math.sign(dz); iz++; }
      set(x, y, z, id);
    }
  };
  const cylinder = (ccx, ccz, r, y0, y1, id, { hollow: shell = false } = {}) => {
    for (let z = Math.floor(ccz - r); z <= Math.ceil(ccz + r); z++) {
      for (let x = Math.floor(ccx - r); x <= Math.ceil(ccx + r); x++) {
        const d = Math.hypot(x - ccx, z - ccz);
        if (d > r + 0.3 || (shell && d < r - 0.7)) continue;
        for (let y = y0; y <= y1; y++) set(x, y, z, id);
      }
    }
  };
  const disc = (ccx, ccz, r, y, id) => cylinder(ccx, ccz, r, y, y, id);
  const dome = (ccx, ccy, ccz, r, id, { from = 0, to = 1 } = {}) => {
    for (let y = Math.floor(ccy + from * r); y <= Math.ceil(ccy + to * r); y++) {
      for (let z = Math.floor(ccz - r); z <= Math.ceil(ccz + r); z++) {
        for (let x = Math.floor(ccx - r); x <= Math.ceil(ccx + r); x++) {
          const d = Math.hypot(x - ccx, y - ccy, z - ccz);
          if (Math.abs(d - r) <= 0.6 && y - ccy >= from * r && y - ccy <= to * r) set(x, y, z, id);
        }
      }
    }
  };
  const kindAt = (x, z) => terrain.kind[col(x, z)];
  const paintTop = (x, z, id) => {
    x = Math.floor(x); z = Math.floor(z);
    const g = heightAt(x, z);
    if (!inside(x, z) || !B.isSolidBlock(get(x, g, z))) return false;
    blocks[g * plane + z * SX + x] = id;
    return true;
  };
  const patch = (x0, z0, x1, z1, id) => {
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) paintTop(x, z, typeof id === 'function' ? id(x, z) : id);
  };
  const road = (points, { width = 4, id = B.ASPHALT } = {}) => {
    const half = width / 2, xs = points.map(p => p[0]), zs = points.map(p => p[1]);
    for (let z = Math.floor(Math.min(...zs) - half); z <= Math.ceil(Math.max(...zs) + half); z++) {
      for (let x = Math.floor(Math.min(...xs) - half); x <= Math.ceil(Math.max(...xs) + half); x++) {
        if (nearPath(points, x + 0.5, z + 0.5).d <= half) paintTop(x, z, id);
      }
    }
  };

  const reservedAt = (x, z) => inside(x, z) && guard[Math.floor(z) * SX + Math.floor(x)] === GUARD_CLEAR;
  const laneAt = (x, z) => sector.lanes.some(l => nearPath(l.points, x + 0.5, z + 0.5).d <= LANE_HALF);
  const nearPost = (x, z, pad) => LONGWATCH_LINES.some(l => Math.hypot(x - l.post.x, z - l.post.z) < l.post.radius + pad);
  const isReserved = (x, z) => reservedAt(x, z) || nearPost(x, z, 0);
  const free = (x, z) => {
    const i = col(x, z), k = terrain.kind[i];
    return inside(x, z) && k === KIND.GROUND && !terrain.water[i] && guard[i] === 0 && !nearPost(x, z, 2);
  };
  const canPlace = (x0, z0, x1, z1) => {
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (!free(x, z)) return false;
    return true;
  };
  const scatter = (n, salt, fn, { x0 = sector.bounds.x0, z0 = 0, x1 = sector.bounds.x1 - 1, z1 = SZ - 1, pad = 2 } = {}) => {
    const rand = mulberry32(salt);
    let placed = 0;
    for (let tries = 0; placed < n && tries < n * 30; tries++) {
      const x = Math.floor(x0 + rand() * (x1 - x0)), z = Math.floor(z0 + rand() * (z1 - z0));
      if (!canPlace(x - pad, z - pad, x + pad, z + pad)) continue;
      fn(x, z, rand);
      placed++;
    }
    return placed;
  };

  /** The terrain's top voxel is still there (no crater or trench cut it). */
  const solidTop = (x, z) => B.isSolidBlock(get(x, heightAt(x, z), z));
  const trench = (points, { width = 2, parapet = B.SAND } = {}) => {
    const xs = points.map(p => p[0]), zs = points.map(p => p[1]), half = width / 2;
    for (let z = Math.floor(Math.min(...zs) - half - 2); z <= Math.ceil(Math.max(...zs) + half + 2); z++) {
      for (let x = Math.floor(Math.min(...xs) - half - 2); x <= Math.ceil(Math.max(...xs) + half + 2); x++) {
        if (!inside(x, z) || laneAt(x, z) || isReserved(x, z)) continue;
        const i = col(x, z);
        if (terrain.kind[i] !== KIND.GROUND && terrain.kind[i] !== KIND.ROAD) continue;
        const d = nearPath(points, x + 0.5, z + 0.5).d, g = terrain.heights[i];
        if (d <= half) {
          set(x, g, z, B.AIR);
          set(x, g - 1, z, B.MUD);
        } else if (parapet && d <= half + 1 && solidTop(x, z) && nearPath(points, x - 0.5, z + 0.5).d < d) {
          set(x, g + 1, z, parapet);
        }
      }
    }
  };
  const crater = (ccx, ccz, r, { depth = 1 } = {}) => {
    const deep = Math.min(depth, Math.floor(r / 2));
    for (let z = Math.floor(ccz - r - 1); z <= Math.ceil(ccz + r + 1); z++) {
      for (let x = Math.floor(ccx - r - 1); x <= Math.ceil(ccx + r + 1); x++) {
        if (!inside(x, z) || !free(x, z)) continue;
        const d = Math.hypot(x - ccx, z - ccz), g = heightAt(x, z);
        if (d > r + 1) continue;
        const cut = d >= r ? 0 : Math.min(deep, Math.round(deep * (1 - (d / r) ** 2) + 0.2));
        for (let k = 0; k < cut; k++) set(x, g - k, z, B.AIR);
        if (B.isSolidBlock(get(x, g - cut, z))) blocks[(g - cut) * plane + z * SX + x] = hash2i(x, z, 77) < 0.7 ? B.SCORCHED_EARTH : B.DIRT;
      }
    }
  };

  const tree = (x, z, { kind = 'oak', h = 6, seed = 1 } = {}) => {
    if (!solidTop(x, z)) return;
    const y = floorY(x, z), r = mulberry32(seed);
    if (kind === 'pine') {
      box(x, y, z, x, y + h - 1, z, B.WOOD);
      for (let k = 2; k <= h + 1; k++) {
        const rad = Math.max(0, Math.round((h + 1 - k) * 0.38));
        for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
          if (Math.abs(dx) + Math.abs(dz) > rad + (rad > 1 ? 1 : 0)) continue;
          if (dx || dz || k >= h) set(x + dx, y + k, z + dz, B.PINE_LEAVES);
        }
      }
      return;
    }
    const trunk = kind === 'birch' ? B.BIRCH_LOG : B.WOOD;
    box(x, y, z, x, y + h - 1, z, trunk);
    if (kind === 'dead') {
      line([x, y + h - 2, z], [x + (r() < 0.5 ? -2 : 2), y + h, z], trunk);
      return;
    }
    const rad = kind === 'birch' ? 2 : 2 + (r() < 0.5 ? 0 : 1);
    for (let dy = -2; dy <= 2; dy++) for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
      if (dx * dx + dz * dz + dy * dy * 1.6 > rad * rad + 0.8) continue;
      const yy = y + h - 1 + dy;
      if (get(x + dx, yy, z + dz) === B.AIR) set(x + dx, yy, z + dz, B.LEAVES);
    }
  };
  const rock = (x, z, r, { id = B.STONE } = {}) => {
    const g = heightAt(x, z);
    for (let dy = 0; dy <= Math.ceil(r); dy++) for (let dz = -Math.ceil(r); dz <= Math.ceil(r); dz++) for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
      if (dx * dx + dz * dz + (dy * 1.5) ** 2 > r * r) continue;
      for (let y = heightAt(x + dx, z + dz) + 1; y <= g + 1 + dy; y++) set(x + dx, y, z + dz, id);
    }
  };
  const walk = (points, fn) => {
    const seen = new Set();
    let s = 0;
    for (let k = 1; k < points.length; k++) {
      const [ax, az] = points[k - 1], [bx, bz] = points[k], len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len * 2));
      for (let j = 0; j <= n; j++) {
        const x = Math.floor(ax + (bx - ax) * j / n), z = Math.floor(az + (bz - az) * j / n), key = z * SX + x;
        if (seen.has(key)) continue;
        seen.add(key);
        fn(x, z, s++);
      }
    }
  };
  const hedge = (points, { h = 2, seed = 0 } = {}) => walk(points, (x, z) => {
    const i = col(x, z);
    if (!inside(x, z) || guard[i] || nearPost(x, z, 2) || terrain.kind[i] !== KIND.GROUND || !solidTop(x, z)) return;
    if (hash2i(x >> 3, z >> 3, seed) < 0.12) return;
    const y = floorY(x, z), top = h + (hash2i(x, z, seed + 1) < 0.25 ? 1 : 0);
    for (let k = 0; k < top; k++) set(x, y + k, z, B.LEAVES);
  });
  const wall = (points, { h = 3, id = B.COBBLE_WALL, gapEvery = 0 } = {}) => walk(points, (x, z, s) => {
    const i = col(x, z);
    if (terrain.kind[i] === KIND.ROAD || terrain.kind[i] === KIND.BRIDGE || terrain.water[i] || laneAt(x, z) || !solidTop(x, z)) return;
    if (gapEvery && s % gapEvery >= gapEvery - 3) return;
    const y = floorY(x, z);
    for (let k = 0; k < h; k++) set(x, y + k, z, id);
  });
  const ruinWall = (points, { h = 4, id = B.COBBLE_WALL, seed = 1 } = {}) => walk(points, (x, z) => {
    if (laneAt(x, z) || terrain.kind[col(x, z)] === KIND.ROAD) return;
    const keep = Math.round(h * (0.15 + 0.95 * hash2i(x >> 1, z >> 1, seed))), y = floorY(x, z);
    for (let k = 0; k < Math.min(h, keep); k++) set(x, y + k, z, id);
  });

  /** Lowest and highest terrain top in a footprint. */
  const relief = (x0, z0, x1, z1) => {
    let lo = Infinity, hi = -Infinity;
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const g = heightAt(x, z);
      if (g < lo) lo = g;
      if (g > hi) hi = g;
    }
    return { lo, hi };
  };
  const doorway = (x0, z0, x1, z1, y, side, width, height) => {
    const [dx, dz] = SIDES[side] ?? SIDES.s;
    const half = width >> 1;
    if (dx) {
      const x = dx < 0 ? x0 : x1, mz = (z0 + z1) >> 1;
      clear(x, y, mz - half, x, y + height - 1, mz - half + width - 1);
    } else {
      const z = dz < 0 ? z0 : z1, mx = (x0 + x1) >> 1;
      clear(mx - half, y, z, mx - half + width - 1, y + height - 1, z);
    }
  };
  const house = (x0, z0, w, d, { floors = 1, wall: wallId = B.WHITE_PLASTER, roof = B.TERRACOTTA_ROOF, floor = B.PLANK,
    door = 's', ruin = 0 } = {}) => {
    const x1 = x0 + w - 1, z1 = z0 + d - 1, { lo, hi } = relief(x0, z0, x1, z1), y = hi + 1;
    box(x0, lo, z0, x1, y - 1, z1, B.COBBLE_WALL);
    const eave = y + floors * 4, broken = ruin >= 0.45;
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const edge = x === x0 || x === x1 || z === z0 || z === z1;
      if (!edge) {
        if (broken) continue;
        // Upper floors with posts every 4 m, so the boards never hang.
        for (let yy = y + 3; yy < eave - 1; yy += 4) set(x, yy, z, floor);
        if (floors > 1 && (x - x0) % 4 === 2 && (z - z0) % 4 === 2) box(x, y, z, x, eave - 5, z, B.TIMBER);
        continue;
      }
      // A ruin's walls are cut down column by column, so nothing is left floating.
      const top = broken ? y + Math.max(1, Math.round((eave - y) * (1 - ruin * (0.4 + 0.9 * hash2i(x >> 1, z >> 1, 41))))) : eave;
      const run = (x === x0 || x === x1) ? z - z0 : x - x0;
      for (let yy = y; yy < top; yy++) {
        const window = !broken && (yy - y) % 4 === 1 && run % 3 === 2;
        set(x, yy, z, window ? B.AIR : wallId);
      }
    }
    doorway(x0, z0, x1, z1, y, door, 2, 3);
    patch(x0 + 1, z0 + 1, x1 - 1, z1 - 1, floor);
    if (broken) return { y, eave };
    // Gable roof over the long axis; damage takes out whole slices.
    const alongX = w >= d, span = alongX ? d : w, rise = (span + 1) >> 1;
    const u0 = alongX ? x0 : z0, u1 = alongX ? x1 : z1;
    for (let k = 0; k < rise; k++) {
      const a0 = (alongX ? z0 : x0) + k, a1 = (alongX ? z1 : x1) - k;
      for (let u = u0; u <= u1; u++) {
        const end = u === u0 || u === u1;
        if (!end && ruin > 0 && hash2i(u, x0 + z0, 43) < ruin) continue;
        for (const v of [a0, a1, Math.min(a0 + 1, a1), Math.max(a1 - 1, a0)]) {
          const [x, z] = alongX ? [u, v] : [v, u];
          set(x, eave + k, z, roof);
        }
        if (end) {
          for (let v = a0; v <= a1; v++) {
            const [x, z] = alongX ? [u, v] : [v, u];
            set(x, eave + k, z, wallId);
          }
        }
      }
    }
    return { y, eave };
  };
  const building = (x0, z0, w, d, { h = 6, wall: wallId = B.CONCRETE, roof = B.CONCRETE, door = 's', doorWidth = 3, doorHeight = 4 } = {}) => {
    const x1 = x0 + w - 1, z1 = z0 + d - 1, { lo, hi } = relief(x0, z0, x1, z1), y = hi + 1, top = y + h;
    box(x0, lo, z0, x1, y - 1, z1, wallId);
    for (let yy = y; yy < top; yy++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      if (x === x0 || x === x1 || z === z0 || z === z1) set(x, yy, z, wallId);
    }
    box(x0, top, z0, x1, top, z1, roof);
    // Interior columns keep wide roofs inside the material's span.
    for (let z = z0 + 6; z < z1 - 2; z += 7) for (let x = x0 + 6; x < x1 - 2; x += 7) box(x, y, z, x, top - 1, z, B.METAL);
    doorway(x0, z0, x1, z1, y, door, doorWidth, Math.min(doorHeight, h - 1));
    return { y, top };
  };
  const roofPyramid = (x0, y, z0, size, id) => {
    for (let k = 0; k < (size + 1) >> 1; k++) {
      const a = x0 + k, b = x0 + size - 1 - k, c = z0 + k, e = z0 + size - 1 - k;
      box(a, y + k, c, b, y + k, e, id);
    }
  };
  const chimney = (ccx, ccz, r, h, { id = B.SOOT_BRICK, band = B.METAL, cap = B.MOLTEN } = {}) => {
    const y = floorY(ccx, ccz), top = y + h;
    cylinder(ccx, ccz, r + 1, y, y + 2, id);
    cylinder(ccx, ccz, r, y + 3, top, id, { hollow: true });
    for (let yy = y + 10; yy < top; yy += 10) cylinder(ccx, ccz, r, yy, yy, band, { hollow: true });
    cylinder(ccx, ccz, r, top + 1, top + 1, cap, { hollow: true });
    return { y, top };
  };
  const lattice = (x, z, h, id = B.METAL) => {
    const y = floorY(x, z);
    for (const [dx, dz] of [[0, 0], [3, 0], [0, 3], [3, 3]]) box(x + dx, floorY(x + dx, z + dz), z + dz, x + dx, y + h, z + dz, id);
    for (let yy = y + 5; yy <= y + h; yy += 5) hollow(x, yy, z, x + 3, yy, z + 3, id);
    box(x, y + h, z, x + 3, y + h, z + 3, id);
    return y + h;
  };
  const antenna = (x, z, h) => {
    const base = topAt(x, z) + 1;
    box(x, base, z, x, base + h, z, B.METAL);
    set(x, base + h + 1, z, B.MC_GLOWSTONE);
  };
  const lamp = (x, z, h = 4) => {
    const y = topAt(x, z) + 1;
    box(x, y, z, x, y + h - 1, z, B.METAL);
    set(x, y + h, z, B.MC_GLOWSTONE);
  };
  const padMark = (ccx, ccz, r, { ring = B.PALE } = {}) => {
    for (let z = ccz - r; z <= ccz + r; z++) for (let x = ccx - r; x <= ccx + r; x++) {
      const d = Math.hypot(x - ccx, z - ccz);
      if (d > r) continue;
      const cross = (Math.abs(x - ccx) <= 1 || Math.abs(z - ccz) <= 1) && d < r * 0.6;
      paintTop(x, z, d > r - 1.2 || cross ? ring : B.CONCRETE);
    }
  };
  const wreck = (x, z, { type = 'tank', along = 'x' } = {}) => {
    const y = floorY(x, z);
    const b = (a0, y0, b0, a1, y1, b1, id) => (along === 'x'
      ? box(x + a0, y + y0, z + b0, x + a1, y + y1, z + b1, id)
      : box(x + b0, y + y0, z + a0, x + b1, y + y1, z + a1, id));
    if (type === 'tank') {
      b(-3, 0, -1, 3, 1, 1, B.RUST);
      b(-1, 2, -1, 1, 2, 1, B.SOOT_BRICK);
      b(2, 2, 0, 5, 2, 0, B.METAL);
    } else {
      b(-3, 0, -1, 2, 1, 1, B.RUST);
      b(3, 0, -1, 4, 2, 1, B.SOOT_BRICK);
    }
  };

  return Object.freeze({
    B, sector, bounds: sector.bounds, dims: dimensions,
    heightAt, floorY, topAt, kindAt, get, set, box, hollow, clear, pillar, line, cylinder, disc, dome,
    paintTop, patch, road, trench, crater, tree, rock, hedge, wall, ruinWall, house, building, roofPyramid,
    chimney, lattice, antenna, lamp, padMark, wreck, scatter, canPlace, isLane: laneAt, isReserved,
    rng: mulberry32, noise: (x, z, scale = 32, salt = 0) => fbm(x / scale, z / scale, 2, salt),
  });
}
