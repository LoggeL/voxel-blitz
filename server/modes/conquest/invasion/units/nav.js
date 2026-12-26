// Flow-field navigation for Iron Choir ground units. One Dijkstra field per nav
// class on a 2 m grid, grown outward from the front command post. Blocking
// structures are passable at the cost of breaking them. Rebuilds are
// time-sliced: the old field serves until the new one is finished, and a class is
// only rebuilt when blocks changed at the height its bodies walk at. Open-air pits
// (shell craters) cost extra per block of depth: units walk around them, not
// into them, where a way around exists. Breaking through costs at most `breach`,
// so a long maze is broken open instead of walked. Heavy hulls may also cross thin
// map masonry (houses, stone walls) for `ram`: destruction/trample.js opens it.
import { FLUID_BLOCKS } from '../../../../../shared/worlddata.js';
import { isRammable } from '../destruction/materials.js';
import { BUILD_CATALOG } from '../../../../../shared/invasion/build.js';

// `breach`: most (tenths of a 2 m cell) that breaking through one structure may cost; 300 is a detour of 60 m.
// `rubble`: extra cost of a cell of loose rubble.
export const NAV_CLASSES = Object.freeze({
  small: Object.freeze({ clear: 1, stepUp: 1, drop: 8, wallDps: 15, speed: 6, wade: false, breach: 320, rubble: 8 }),
  infantry: Object.freeze({ clear: 2, stepUp: 1, drop: 6, wallDps: 30, speed: 4, wade: false, breach: 300, rubble: 7 }),
  heavy: Object.freeze({ clear: 3, stepUp: 1, drop: 5, wallDps: 300, speed: 3, wade: false, breach: 130, ram: 70 }),
  giant: Object.freeze({ clear: 4, stepUp: 3, drop: 12, wallDps: 900, speed: 1.6, wade: true, breach: 60, ram: 40 }),
  // Units that get over walls (api.tryClimb / leapOver / hopOver): a wall costs them at most `over`.
  // With `overKinds` only those kinds are that cheap (climbed, or small and soft enough to chew);
  // anything else (steel walls, gates) costs its full chewing time.
  climber: Object.freeze({ clear: 1, stepUp: 1, drop: 8, wallDps: 15, speed: 6, wade: false, breach: 320, rubble: 4, over: 110, overKinds: Object.freeze(['sandbags', 'wall', 'mgturret', 'atturret', 'ammo', 'tesla', 'flame', 'mortar', 'railgun']) }),
  leaper: Object.freeze({ clear: 2, stepUp: 1, drop: 10, wallDps: 40, speed: 8, wade: false, breach: 320, rubble: 4, over: 90 }),
  jetpack: Object.freeze({ clear: 2, stepUp: 1, drop: 14, wallDps: 30, speed: 4, wade: false, breach: 300, rubble: 7, over: 90 }),
});

export const NAV_CELL = 2;
/** Tenths of a cell a pit cell costs per level of depth (a bowl 4 blocks deep: each cell crossed costs 3.6 flat ones). */
export const PIT_COST = 12;
/** Extra cost of scrambling onto a heap of loose rubble higher than a step, and how high that goes. */
const SCRAMBLE_COST = 60, SCRAMBLE_UP = 3;
const UNREACHED = 1e9;
/** A field with places to cover ends this far (share, and tenths of a cell) past the dearest of them. */
const COVER_SHARE = 1.1, COVER_MARGIN = 60;
// dx, dz, cost in tenths of a cell.
const NEIGHBOURS = Object.freeze([[1, 0, 10], [-1, 0, 10], [0, 1, 10], [0, -1, 10], [1, 1, 14], [1, -1, 14], [-1, 1, 14], [-1, -1, 14]]);
// The same, flat: the field expansion runs hundreds of times a tick.
const NX = Int8Array.from(NEIGHBOURS, n => n[0]), NZ = Int8Array.from(NEIGHBOURS, n => n[1]), NC = Int8Array.from(NEIGHBOURS, n => n[2]);
const FLUID = Uint8Array.from({ length: 256 }, (_, id) => (FLUID_BLOCKS.has(id) ? 1 : 0));
export const fluid = id => FLUID[id] === 1;

function standable(solid, x, y, z, clear) {
  if (y < 1 || !solid(x, y - 1, z)) return false;
  for (let i = 0; i < clear; i++) if (solid(x, y + i, z)) return false;
  return true;
}

/** At least `n` levels of an integer column from y0 up as bits: `columns` is the world's SolidColumns, or null for a plain `solid`. */
function levels(columns, solid, x, z, y0, n) {
  if (columns) return columns.window(x, z, y0);
  let bits = 0;
  for (let i = 0; i < n; i++) if (solid(x, y0 + i, z)) bits |= 1 << i;
  return bits;
}

/** findFloor over `levels` from `ref - down - 1` up; up + down + clear stays below 32. */
function floorIn(bits, ref, up, down, clear) {
  let floors = (bits << 1) & ~bits;
  for (let i = 1; i < clear; i++) floors &= ~(bits >>> i);
  // Nothing stands on or below bedrock's own level.
  const low = down + 1 - ref;
  if (low >= 0) floors &= low > 30 ? 0 : -2 << low;
  const above = (floors >>> (down + 1)) & ((2 << up) - 1), below = floors & ((2 << down) - 1);
  const rise = above ? 31 - Math.clz32(above & -above) : 64, fall = below ? down - 30 + Math.clz32(below) : 64;
  return rise <= fall ? (above ? ref + rise : -1) : ref - fall;
}

/** Standable floor level of column (x, z) closest to `ref`, within [ref - down, ref + up]; -1 for none. */
export function findFloor(solid, x, z, ref, up, down, clear) {
  const columns = up >= 0 && up + down + clear < 32 ? solid.columns?.() : null;
  if (columns) return floorIn(columns.window(x, z, ref - down - 1), ref, up, down, clear);
  for (let k = 0, max = Math.max(up, down); k <= max; k++) {
    if (k <= up && standable(solid, x, ref + k, z, clear)) return ref + k;
    if (k > 0 && k <= down && standable(solid, x, ref - k, z, clear)) return ref - k;
  }
  return -1;
}

class Heap {
  constructor() { this.ids = new Int32Array(1024); this.keys = new Float64Array(1024); this.size = 0; }
  push(id, key) {
    if (this.size === this.ids.length) {
      const ids = new Int32Array(this.size * 2), keys = new Float64Array(this.size * 2);
      ids.set(this.ids); keys.set(this.keys);
      this.ids = ids; this.keys = keys;
    }
    const ids = this.ids, keys = this.keys;
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      ids[i] = ids[p]; keys[i] = keys[p]; i = p;
    }
    ids[i] = id; keys[i] = key;
  }
  pop() {
    const ids = this.ids, keys = this.keys, top = ids[0], n = --this.size;
    const id = ids[n], key = keys[n];
    let i = 0;
    for (;;) {
      let c = i * 2 + 1;
      if (c >= n) break;
      if (c + 1 < n && keys[c + 1] < keys[c]) c++;
      if (keys[c] >= key) break;
      ids[i] = ids[c]; keys[i] = keys[c]; i = c;
    }
    ids[i] = id; keys[i] = key;
    return top;
  }
}

/**
 * One class's cost field toward `goal` {x, y, z, radius} over `region` {x0, z0, x1, z1}. With `cover` (points {x, z})
 * it ends once it has reached all of them and a margin beyond: half the region lies behind the entries.
 */
export class FlowField {
  constructor({ solid, blockAt, structures, loose = null }, cls, region, goal, cover = null) {
    this.solid = solid;
    /** Solid levels per column as bits (SolidColumns, shared/world/state.js); null where the world has none. */
    this.columns = solid.columns?.() ?? null;
    this.blockAt = blockAt;
    this.structures = structures;
    this.loose = loose;
    this.cls = NAV_CLASSES[cls] ?? NAV_CLASSES.infantry;
    this.x0 = Math.floor(region.x0 / NAV_CELL) * NAV_CELL;
    this.z0 = Math.floor(region.z0 / NAV_CELL) * NAV_CELL;
    this.w = Math.max(1, Math.ceil((region.x1 - this.x0) / NAV_CELL));
    this.d = Math.max(1, Math.ceil((region.z1 - this.z0) / NAV_CELL));
    const n = this.w * this.d;
    this.cost = new Float32Array(n).fill(UNREACHED);
    this.height = new Int16Array(n).fill(-1);
    this.closed = new Uint8Array(n);
    this.pits = new Uint8Array(n);
    /** Cells whose way on leads through masonry: two in a row would be a tunnel. */
    this.rammed = new Uint8Array(n);
    this.heap = new Heap();
    this.goal = goal;
    this.done = false;
    this.cells = 0;
    /** Cells dearer than this stay out; `short`: a body asked its way from beyond them. */
    this.limit = Infinity;
    this.short = false;
    this.wanted = null;
    this.missing = 0;
    if (cover?.length) this._cover(cover);
    const r = Math.max(2, Math.min(6, (goal.radius ?? 12) * 0.5));
    const gy = Math.floor(goal.y + 0.01);
    for (let x = goal.x - r; x <= goal.x + r; x += NAV_CELL) {
      for (let z = goal.z - r; z <= goal.z + r; z += NAV_CELL) {
        const i = this.index(x, z);
        if (i < 0 || this.cost[i] === 0) continue;
        const [cx, cz] = this.centre(i);
        const h = findFloor(solid, cx, cz, gy, 4, 6, this.cls.clear);
        if (h < 0) continue;
        this.cost[i] = 0;
        this.height[i] = h;
        this.heap.push(i, 0);
      }
    }
  }

  index(x, z) {
    const i = Math.floor((x - this.x0) / NAV_CELL), j = Math.floor((z - this.z0) / NAV_CELL);
    return i < 0 || j < 0 || i >= this.w || j >= this.d ? -1 : j * this.w + i;
  }

  /** Note the places the field has to reach: any cell of the 3 x 3 around one will do. */
  _cover(points) {
    const wanted = this.wanted = new Uint8Array(this.w * this.d);
    for (const p of points) {
      const id = this.index(p.x, p.z), i = id % this.w, j = (id - i) / this.w;
      if (id < 0 || wanted[id] || this.missing === 255) continue;
      this.missing++;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (i + di < 0 || j + dj < 0 || i + di >= this.w || j + dj >= this.d) continue;
        const nid = id + dj * this.w + di;
        if (!wanted[nid]) wanted[nid] = this.missing;
      }
    }
    this.covered = new Uint8Array(256);
  }

  /** Did the field reach a neighbour of cell `id`? */
  beside(id) {
    const i = id % this.w, j = (id - i) / this.w;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (i + di >= 0 && j + dj >= 0 && i + di < this.w && j + dj < this.d && this.closed[id + dj * this.w + di]) return true;
    }
    return false;
  }

  /** The integer column sampled for cell `id`. */
  centre(id) {
    return [this.x0 + (id % this.w) * NAV_CELL + 1, this.z0 + Math.floor(id / this.w) * NAV_CELL + 1];
  }

  /** Extra cost (tenths of a cell) of breaking through the blocking structure over column (x, z), or -1. */
  _breakCost(structures, x, z) {
    const s = structures.blockingAt(x, z);
    if (!s) return -1;
    if (BUILD_CATALOG[s.kind] && !BUILD_CATALOG[s.kind].blocksNav) return -1;
    const cost = Math.min(this.cls.breach, 10 * (s.hp / this.cls.wallDps) * this.cls.speed / NAV_CELL);
    const { over, overKinds } = this.cls;
    return over && (!overKinds || overKinds.includes(s.kind)) ? Math.min(cost, over) : cost;
  }

  /** Could a ramming hull with its feet on `y` open column (x, z)? 0: solid for good, 1: open anyway, 2: thin masonry. */
  _ramColumn(x, y, z) {
    if (!this.solid(x, y - 1, z)) return 0;
    let wall = 1;
    for (let i = 0; i < this.cls.clear; i++) {
      if (!this.solid(x, y + i, z)) continue;
      if (!isRammable(this.blockAt(x, y + i, z))) return 0;
      wall = 2;
    }
    return wall;
  }

  /** Masonry over (mx, mz) or (nx, nz) that a ramming hull drives through on level ground. */
  _rams(mx, mz, nx, nz, y) {
    if (!this.cls.ram || !this.blockAt) return false;
    const a = this._ramColumn(mx, y, mz);
    return a > 0 && Math.max(a, this._ramColumn(nx, y, nz)) === 2 && this._ramColumn(nx, y, nz) > 0;
  }

  /**
   * How deep, 0 to 3, the open-air bowl is that column (x, z) with its floor at feet height `h` lies in: it counts the
   * levels h+1..h+3 where solid blocks stand within 8 m on at least three of four sides (a 1-deep dip is no pit). A
   * roof over it (a house) makes it no crater; a trench has two sides open. Cached per cell.
   */
  _pit(id, x, z, h) {
    if (this.pits[id]) return this.pits[id] - 1;
    const { columns, solid } = this;
    let depth = 0;
    if (!(levels(columns, solid, x, z, h, 9) & 0b100100000)) {
      // Levels with a wall on every side looked at so far, and on all but one.
      let all = 7, most = 7;
      for (let side = 0; side < 4 && most; side++) {
        const dx = side < 2 ? 2 - side * 4 : 0, dz = side < 2 ? 0 : 10 - side * 4;
        let wall = 0;
        for (let r = 1; r <= 4 && (wall & most) !== most; r++) wall |= levels(columns, solid, x + dx * r, z + dz * r, h + 1, 3);
        most &= all | wall;
        all &= wall;
      }
      depth = most & 1 ? most & 2 ? most & 4 ? 3 : 2 : 1 : 0;
    }
    return (this.pits[id] = depth + 1) - 1;
  }

  /** Expand up to `budget` cells. Returns true once the field is complete. */
  step(budget) {
    if (this.done) return true;
    const { solid, columns, cls, heap } = this, { clear, drop, stepUp } = cls, up = stepUp * 2, span = drop + up + clear + 1;
    const structures = this.structures() ?? null;
    for (let n = 0; n < budget; n++) {
      if (!heap.size) { this.done = true; return true; }
      // The rest stays in the heap: a field that turns out too short goes on from here.
      if (heap.keys[0] > this.limit) return true;
      const id = heap.pop();
      if (this.closed[id]) continue;
      this.closed[id] = 1;
      this.cells++;
      const base = this.cost[id], h = this.height[id];
      if (this.missing) {
        const k = this.wanted[id];
        if (k && !this.covered[k]) {
          this.covered[k] = 1;
          if (--this.missing === 0) this.limit = base * COVER_SHARE + COVER_MARGIN;
        }
      }
      const i = id % this.w, j = (id - i) / this.w;
      const cx = this.x0 + i * NAV_CELL + 1, cz = this.z0 + j * NAV_CELL + 1;
      for (let k = 0; k < 8; k++) {
        const dx = NX[k], dz = NZ[k], move = NC[k];
        const ni = i + dx, nj = j + dz;
        if (ni < 0 || nj < 0 || ni >= this.w || nj >= this.d) continue;
        const nid = nj * this.w + ni;
        if (this.closed[nid] || this.cost[nid] <= base + move) continue;
        const nx = cx + dx * NAV_CELL, nz = cz + dz * NAV_CELL, mx = cx + dx, mz = cz + dz;
        let extra = 0, nh, rammed = 0;
        const wall = structures ? Math.max(this._breakCost(structures, nx, nz), this._breakCost(structures, mx, mz)) : -1;
        if (wall >= 0) {
          nh = h;
          extra = wall;
        } else {
          // The unit walks neighbour -> here: it may drop `drop` and climb `stepUp` per metre.
          nh = floorIn(levels(columns, solid, nx, nz, h - up - 1, span), h, drop, up, clear);
          const mh = nh < 0 ? -1 : floorIn(levels(columns, solid, mx, mz, nh - drop - 1, span), nh, stepUp, drop, clear);
          if (mh < 0) {
            // Another cell behind a rammed one would make it a tunnel.
            if (this.rammed[id] || !this._rams(mx, mz, nx, nz, h)) continue;
            nh = h;
            rammed = 1;
            extra += cls.ram;
          } else if (h - mh > stepUp) {
            // A heap of rubble plugs the way: bodies scramble over it.
            if (h - mh > SCRAMBLE_UP || !this.loose?.(cx, h - 1, cz)) continue;
            extra += SCRAMBLE_COST;
          }
          if (!rammed && this.blockAt && (fluid(this.blockAt(nx, nh, nz)) || fluid(this.blockAt(mx, mh, mz)))) {
            if (!cls.wade) continue;
            extra += 40;
          }
          extra += Math.abs(nh - h) * 3;
          if (cls.rubble && this.loose?.(nx, nh - 1, nz)) extra += cls.rubble;
          if (base + move + extra < this.cost[nid]) extra += this._pit(nid, nx, nz, nh) * PIT_COST;
        }
        const cost = base + move + extra;
        if (cost < this.cost[nid]) {
          this.cost[nid] = cost;
          this.height[nid] = nh;
          this.rammed[nid] = rammed;
          heap.push(nid, cost);
        }
      }
    }
    return false;
  }

  /** Can a body with its feet on `feet` walk onto cell column (nx, nz) over (mx, mz)? Walls count as a way: they get broken. */
  _walks(nx, nz, mx, mz, feet) {
    const structures = this.structures() ?? null;
    if (structures && (this._breakCost(structures, nx, nz) >= 0 || this._breakCost(structures, mx, mz) >= 0)) return true;
    const { stepUp, drop, clear } = this.cls;
    const mh = findFloor(this.solid, mx, mz, feet, stepUp, drop, clear);
    return (mh >= 0 && findFloor(this.solid, nx, nz, mh, stepUp, drop, clear) >= 0) || this._rams(mx, mz, nx, nz, feet);
  }

  /** Do two ledges meet at the corner a diagonal step from column (x, z) would cross? Structures do not count: they get broken. */
  _pinched(x, z, dx, dz, feet, structures) {
    const y = feet + this.cls.stepUp;
    if (!this.solid(x + dx, y, z) || !this.solid(x, y, z + dz)) return false;
    return !structures || (!structures.blockingAt(x + dx, z) && !structures.blockingAt(x, z + dz));
  }

  /**
   * The next waypoint for a body at (x, y, z): `{ x, z, cost }` (centre of the
   * cheapest reachable neighbour cell), `{ arrived: true }` inside the goal
   * cells, or null when the field does not cover the body.
   */
  next(x, y, z) {
    let id = this.index(x, z);
    if (id < 0) return null;
    if (this.cost[id] === 0) return { arrived: true };
    const i = id % this.w, j = (id - i) / this.w;
    const own = this.cost[id], structures = this.structures() ?? null;
    let best = -1, bestCost = own, bestScore = Infinity;
    const climb = y + this.cls.stepUp + 1.2, feet = Math.floor(y + 0.01);
    const [ox, oz] = this.centre(id);
    for (const [dx, dz] of NEIGHBOURS) {
      const ni = i + dx, nj = j + dz;
      if (ni < 0 || nj < 0 || ni >= this.w || nj >= this.d) continue;
      const nid = nj * this.w + ni, c = this.cost[nid];
      if (!(c < own) || this.height[nid] > climb) continue;
      const mx = ox + dx, mz = oz + dz;
      // A wall between the two cells counts: the cell behind a steel wall is cheap, the way through it is not.
      const score = c + (structures ? Math.max(0, this._breakCost(structures, mx, mz)) : 0);
      if (!(score < bestScore)) continue;
      // Only over a real step: a two-block ledge is no way on, whether the cell behind it lies higher or not.
      if ((this.height[nid] > feet || this.solid(mx, feet + this.cls.stepUp, mz)) && !this._walks(ox + dx * NAV_CELL, oz + dz * NAV_CELL, mx, mz, feet)) continue;
      if (dx && dz && (this._pinched(ox, oz, dx, dz, feet, structures) || this._pinched(mx, mz, dx, dz, feet, structures))) continue;
      bestScore = score; bestCost = c; best = nid;
    }
    if (best < 0) {
      // No way on from where the body stands in the cell: the cell's own column has one.
      if (own < UNREACHED && this.height[id] <= feet + this.cls.stepUp) {
        if (Math.hypot(ox + 0.5 - x, oz + 0.5 - z) > 0.3) return { x: ox + 0.5, z: oz + 0.5, cost: bestCost };
        // Already at the cell centre (e.g. facing a rubble heap the field climbed via SCRAMBLE_UP,
        // or a pinched corner): still point at the cheapest lower-cost neighbour so advance() and
        // scramble() stay on the path instead of walking blindly toward the goal.
        for (const [dx, dz] of NEIGHBOURS) {
          const ni = i + dx, nj = j + dz;
          if (ni < 0 || nj < 0 || ni >= this.w || nj >= this.d) continue;
          const nid = nj * this.w + ni, c = this.cost[nid];
          if (c < bestCost && this.height[nid] <= feet + SCRAMBLE_UP + 1) { bestCost = c; best = nid; }
        }
        if (best < 0) return null;
        const [cx, cz] = this.centre(best);
        return { x: cx + 0.5, z: cz + 0.5, cost: bestCost };
      }
      if (own < UNREACHED) {
        // The cell's own column is up on a ledge: back to the cheapest cell on the body's level.
        let back = -1, least = Infinity;
        for (const [dx, dz] of NEIGHBOURS) {
          const ni = i + dx, nj = j + dz;
          if (ni < 0 || nj < 0 || ni >= this.w || nj >= this.d) continue;
          const nid = nj * this.w + ni;
          if (!(this.cost[nid] < least) || Math.abs(this.height[nid] - feet) > this.cls.stepUp) continue;
          least = this.cost[nid]; back = nid;
        }
        if (back < 0) return null;
        const [bx, bz] = this.centre(back);
        return { x: bx + 0.5, z: bz + 0.5, cost: least };
      }
      // Off the field (pushed into a closed cell): head for the cheapest cell within two rings.
      for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= this.w || nj >= this.d) continue;
        const c = this.cost[nj * this.w + ni];
        if (c < bestCost) { bestCost = c; best = nj * this.w + ni; }
      }
      if (best < 0) {
        if (!this.done) { this.short = true; return null; }
        // The field is finished and the body landed in a deeper crater/pocket: widen the search to rescue it.
        for (let dj = -5; dj <= 5; dj++) for (let di = -5; di <= 5; di++) {
          if (Math.abs(di) <= 2 && Math.abs(dj) <= 2) continue;
          const ni = i + di, nj = j + dj;
          if (ni < 0 || nj < 0 || ni >= this.w || nj >= this.d) continue;
          const c = this.cost[nj * this.w + ni];
          if (c < bestCost) { bestCost = c; best = nj * this.w + ni; }
        }
        if (best < 0) return null;
      }
    }
    const [cx, cz] = this.centre(best);
    return { x: cx + 0.5, z: cz + 0.5, cost: bestCost };
  }
}

/**
 * The fields of a match: one per nav class, rebuilt when the goal, the
 * structures or (every few seconds) the terrain it walks on change. `step` works on one
 * field per call: `budget` cell expansions while that class has no field at
 * all, `refreshBudget` while an older field still serves (a refresh must not
 * show up in the tick time). Stale classes are taken oldest first, so walls
 * that keep changing cannot starve the last ones.
 */
export class NavSystem {
  constructor(deps, { budget = 700, refreshBudget = 160, terrainMs = 4000 } = {}) {
    this.deps = deps;
    this.budget = budget;
    this.refreshBudget = refreshBudget;
    this.terrainMs = terrainMs;
    this.reset();
  }

  reset() {
    this.fields = new Map();   // cls -> { ready, building, key }
    this.region = null;
    this.goal = null;
    /** Pre-built fields for an upcoming goal (during a line fallback window) so switching never leaves units blind. */
    this.nextFields = new Map();
    this.nextRegion = null;
    this.nextGoal = null;
    /** A further way in the Choir may be led from (the back of the map / shut side: director.js), or null. */
    this.entry = null;
    /** True when all nav classes (not just heavy/giant) spawn at `entry` (shut-fabricator backEntry). */
    this.entryAll = false;
    this.epoch = 0;
    this.serial = 0;
    this.terrainAt = 0;
    this.terrainRevision = null;
    this.rebuilds = 0;
  }

  _sameGoal(a, b) {
    return !!a && !!b && a.line === b.line && a.x === b.x && a.z === b.z;
  }

  _coversRegion(outer, inner) {
    return !!outer && !!inner && outer.x0 <= inner.x0 && outer.z0 <= inner.z0 && outer.x1 >= inner.x1 && outer.z1 >= inner.z1;
  }

  /** Pre-build fields for an upcoming goal while the current goal's fields continue serving. */
  prepare(region, goal) {
    if (!goal || !region) return;
    if (!this._sameGoal(this.nextGoal, goal)) {
      this.nextGoal = goal;
      this.nextRegion = { ...region };
      this.nextFields.clear();
      return;
    }
    if (!this._coversRegion(this.nextRegion, region)) {
      this.nextRegion = {
        x0: Math.min(this.nextRegion.x0, region.x0), z0: Math.min(this.nextRegion.z0, region.z0),
        x1: Math.max(this.nextRegion.x1, region.x1), z1: Math.max(this.nextRegion.z1, region.z1),
      };
      this.nextFields.clear();
    }
  }

  /** Point every field at a new goal; promotes any pre-built fields for that goal instead of leaving units blind. */
  configure(region, goal) {
    this.region = region;
    this.goal = goal;
    this.epoch++;
    const key = this._key(), structVer = this.deps.structures()?.version ?? 0;
    if (this._sameGoal(this.nextGoal, goal) && this.nextFields.size) {
      const fits = this._coversRegion(this.nextRegion, region);
      const promoted = new Map();
      for (const [cls, e] of this.nextFields) {
        if (!e.ready && !e.building) continue;
        const ok = fits && e.structVer === structVer && !e.stale;
        promoted.set(cls, {
          ready: e.ready,
          // Keep an in-flight prebuild going when `ready` isn't finished yet (it can refresh after it lands).
          building: ok || !e.ready ? e.building : null,
          key: ok ? key : null,
          serial: ++this.serial,
          stale: !ok,
          urgent: false,
        });
      }
      this.fields = promoted;
    } else {
      this.fields.clear();
    }
    this.nextGoal = null;
    this.nextRegion = null;
    this.nextFields.clear();
  }

  markDirty() {
    this.epoch++;
    for (const e of this.nextFields.values()) e.stale = true;
  }

  /** Ensure `region` and class `cls` cover a live unit at `(x, z)` so no unit stays stranded OOB or past a short limit. */
  ensureCovers(x, z, cls = null) {
    if (!this.region || !this.goal || !Number.isFinite(x) || !Number.isFinite(z)) return;
    const size = this.deps.size?.(), sx = size?.sx ?? Infinity;
    if ((x < this.region.x0 + 2 && this.region.x0 > 0) || (x > this.region.x1 - 2 && this.region.x1 < sx)) {
      this.region = {
        x0: Math.max(0, Math.min(this.region.x0, Math.floor(x) - 32)),
        z0: this.region.z0,
        x1: Math.min(sx, Math.max(this.region.x1, Math.ceil(x) + 32)),
        z1: this.region.z1,
      };
      this.markDirty();
    }
    if (!cls || !NAV_CLASSES[cls]) return;
    const e = this.fields.get(cls);
    if (!e) return;
    const key = this._key(), f = e.ready;
    if (!f) { e.urgent = true; return; }
    const id = f.index(x, z);
    if (id < 0) { e.urgent = true; return; }
    if (f.cost[id] >= UNREACHED && (!f.done || e.stale || e.key !== key)) e.urgent = true;
  }

  field(cls) {
    let entry = this.fields.get(cls);
    if (!entry) this.fields.set(cls, entry = { ready: null, building: null, key: null, serial: 0, stale: false, urgent: false });
    return entry.ready;
  }

  _key() { return `${this.epoch}|${this.deps.structures()?.version ?? 0}`; }

  /**
   * Mark the classes whose walking level changed since block revision `since`: a roof that comes down or a tower
   * top that breaks off changes no path. Without a change journal, or when it no longer reaches back, all of them are.
   */
  _noteTerrain(since) {
    const journal = this.deps.journal?.(), size = this.deps.size?.();
    let open = 0;
    for (const entry of this.fields.values()) if (!entry.stale) open++;
    if (!journal?.length || !size || journal[0] > since + 1) {
      for (const entry of this.fields.values()) entry.stale = true;
      for (const entry of this.nextFields.values()) entry.stale = true;
      return;
    }
    const { sx, sz } = size, layer = sx * sz;
    for (let k = journal.length - 2; k >= 0 && open > 0 && journal[k] > since; k -= 2) {
      const i = journal[k + 1], y = Math.floor(i / layer), rest = i - y * layer, z = Math.floor(rest / sx), x = rest - z * sx;
      for (const entry of this.fields.values()) {
        if (entry.stale) continue;
        const field = entry.ready ?? entry.building, id = field ? field.index(x, z) : -1;
        if (id < 0) continue;
        const h = field.height[id], { clear, stepUp } = field.cls;
        // A cell nothing reached may just have been opened, unless the field ends before it.
        if (h >= 0 ? y < h - 1 - stepUp || y > h + clear + stepUp : !field.done && !field.beside(id)) continue;
        entry.stale = true;
        open--;
      }
      for (const entry of this.nextFields.values()) {
        if (entry.stale) continue;
        const field = entry.ready ?? entry.building, id = field ? field.index(x, z) : -1;
        if (id < 0) continue;
        const h = field.height[id], { clear, stepUp } = field.cls;
        if (h >= 0 ? y < h - 1 - stepUp || y > h + clear + stepUp : !field.done && !field.beside(id)) continue;
        entry.stale = true;
      }
    }
  }

  step(now, revision = 0) {
    if (!this.goal) return;
    if (revision !== this.terrainRevision && now >= this.terrainAt) {
      if (this.terrainRevision !== null) this._noteTerrain(this.terrainRevision);
      this.terrainRevision = revision;
      this.terrainAt = now + this.terrainMs;
    }
    const key = this._key();
    // Priority: classes with no field yet, then classes with a stranded/OOB unit (`urgent`),
    // then short-field expansions, then in-flight builds, then the stalest class.
    let entry = null, cls = null, best = Infinity, extendShort = false;
    for (const [name, e] of this.fields) {
      if (!NAV_CLASSES[name]) continue;
      const needRebuild = !!e.building || e.key !== key || e.stale;
      const needShort = !needRebuild && !!e.ready?.short && !e.ready.done;
      if (!needRebuild && !needShort) { e.urgent = false; continue; }
      const rank = !e.ready ? (e.building ? -2e9 : -1e9)
        : e.urgent ? (e.building ? -6e8 : -5e8)
        : needShort ? -2
        : e.building ? -1
        : e.serial;
      if (rank < best) { best = rank; entry = e; cls = name; extendShort = needShort; }
    }
    if (!entry) {
      this._stepPrepared();
      return;
    }
    // During a fallback hold, every active class already has a serving field for the fallen post:
    // prioritize building any missing field for the upcoming front so switching has zero blind gap.
    if (entry.ready && !entry.urgent && this.nextGoal && this._stepPrepared(true)) return;
    if (extendShort) {
      entry.ready.limit = Infinity;
      if (entry.ready.step(entry.urgent ? this.budget : this.refreshBudget)) entry.urgent = false;
      return;
    }
    if (!entry.building) {
      entry.building = new FlowField(this.deps, cls, this.region, this.goal, this.deps.cover?.(cls, this.goal));
      entry.key = key;
      entry.stale = false;
      this.rebuilds++;
      entry.serial = ++this.serial;
    }
    if (entry.building.step(!entry.ready || entry.urgent ? this.budget : this.refreshBudget)) {
      entry.ready = entry.building;
      entry.building = null;
      entry.urgent = false;
    }
  }

  /** Pre-build one active class for `nextGoal`. With `missingOnly`, only advances classes that have no `ready` next-field yet. */
  _stepPrepared(missingOnly = false) {
    if (!this.nextGoal || !this.nextRegion) return false;
    const structVer = this.deps.structures()?.version ?? 0;
    for (const name of this.fields.keys()) {
      if (!NAV_CLASSES[name]) continue;
      let e = this.nextFields.get(name);
      if (!e) this.nextFields.set(name, e = { ready: null, building: null, structVer: -1, stale: false });
      if (missingOnly && e.ready) continue;
      if (!e.building && e.ready && e.structVer === structVer && !e.stale) continue;
      if (!e.building) {
        e.building = new FlowField(this.deps, name, this.nextRegion, this.nextGoal, this.deps.cover?.(name, this.nextGoal));
        e.structVer = structVer;
        e.stale = false;
      }
      if (e.building.step(e.ready ? this.refreshBudget : Math.max(this.refreshBudget, this.budget >> 1))) {
        e.ready = e.building;
        e.building = null;
      }
      return true;
    }
    return false;
  }

  /** True when every requested field exists and none is being rebuilt. */
  settled() {
    const key = this._key();
    for (const entry of this.fields.values()) if (entry.building || entry.stale || entry.key !== key) return false;
    return true;
  }
}
