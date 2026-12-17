// BRÜCKENAU, line 3: a river town. The command post is the market square on the
// west bank; three 16 m bridges cross the river to the east bank, where the
// Choir comes in. High ground: the church tower on the Kirchberg (north-west),
// the Brückentor towers and their wall walk over the centre bridge head, the
// inn's roof terrace south of the square and the timber watchtower on the
// Schanze (south-west). Houses have stairs and firing windows; everything is
// ordinary voxels and comes down under fire. See paint.js for the contract.
import * as B from '../../blocks.js';
import { bump, fbm, hash2i, lerp, smoothstep, YAW_EAST } from '../util.js';

const bounds = { x0: 392, x1: 562 };

const RIVER = { x: 524, half: 14, bed: 21, surface: 26 };
const DECK_Y = 30;
const bridge = (id, z0) => ({ id, x0: RIVER.x - 16, x1: RIVER.x + 16, z0, z1: z0 + 15, deckY: DECK_Y });
const bridges = [bridge('brueckenau-north', 57), bridge('brueckenau-center', 153), bridge('brueckenau-south', 249)];

const SQUARE = { x: 472, z: 160, r: 21, top: 31 };
const KIRCHBERG = { x: 430, z: 100, top: 37 };
const SCHANZE = { x: 419, z: 250, top: 35 };

const line = {
  n: 3, name: 'BRÜCKENAU', title: 'Brückenau', flag: 'C',
  post: { x: 472.5, z: 160.5, radius: 12 },
  buildZone: { x0: 420, z0: 36, x1: 512, z1: 288 },
  // Enemy entries lie about one line further east than the post's own sector: the Choir marches in.
  spawns: [
    { side: 'north', x: 564, z: 36, w: 10, d: 14 },
    { side: 'center', x: 608, z: 146, w: 14, d: 24 },
    { side: 'south', x: 553, z: 277, w: 10, d: 14 },
  ],
  deploy: [[428, 140], [424, 150], [422, 160], [424, 170], [428, 180], [432, 190]].map(([x, z]) => [x + 0.5, z + 0.5, YAW_EAST]),
  airEntry: [[658, 64, 40], [668, 160, 44], [658, 256, 40]],
  vehiclePads: [
    { type: 'tank', x: 420.5, z: 129.5, yaw: YAW_EAST },
    { type: 'jeep', x: 428.5, z: 202.5, yaw: YAW_EAST },
    { type: 'jeep_at', x: 432.5, z: 217.5, yaw: YAW_EAST },
    { type: 'helicopter', x: 406.5, z: 189.5, yaw: YAW_EAST },
  ],
};

const lanes = [
  { id: 'north', points: [[562, 65], [500, 65], [476, 76], [472, 160]] },
  { id: 'center', points: [[562, 161], [472, 160], [392, 160]] },
  { id: 'south', points: [[562, 257], [500, 257], [476, 244], [472, 160]] },
];

const roads = [
  { id: 'brueckenau-main', kind: 'paved', width: 9, points: [[562, 161], [472, 160], [392, 160]] },
  { id: 'brueckenau-north-street', kind: 'paved', width: 6, points: [[562, 65], [500, 65], [476, 76], [474, 150]] },
  { id: 'brueckenau-south-street', kind: 'paved', width: 6, points: [[562, 257], [500, 257], [476, 244], [474, 170]] },
  { id: 'brueckenau-west-street', kind: 'paved', width: 5, points: [[413, 28], [413, 90], [414, 114], [437, 130], [439, 160], [439, 292]] },
  { id: 'brueckenau-quay', kind: 'paved', width: 5, points: [[501, 30], [501, 290]] },
];

const bank = x => Math.abs(x + 0.5 - RIVER.x);

// ------------------------------------------------------------- building kit
// Every storey is 4 m: feet at y + 4k, a plank slab at y + 4k - 1.

/** Switchback stairs inside x ix0..ix1 (6 cells or more), flights alternating between rows zA and zB. */
function stairs(api, ix0, ix1, zA, zB, y, flights) {
  for (let k = 0; k < flights; k++) {
    const z = k & 1 ? zB : zA, base = y + 4 * k;
    for (let i = 0; i < 4; i++) {
      const x = k & 1 ? ix1 - 1 - i : ix0 + 1 + i;
      api.box(x, base, z, x, base + i, z, B.TIMBER);
      api.clear(x, base + i + 1, z, x, base + i + 3, z);
    }
  }
}

function relief(api, x0, z0, x1, z1) {
  let lo = Infinity, hi = -Infinity;
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    const g = api.heightAt(x, z);
    if (g < lo) lo = g;
    if (g > hi) hi = g;
  }
  return { lo, hi };
}

/** A 2 m door in side 'n' | 's' | 'e' | 'w' with steps down (or a cut up) to the street. */
function door(api, x0, z0, x1, z1, y, side, at) {
  const flat = side === 'n' || side === 's';
  const a = at ?? (flat ? (x0 + x1) >> 1 : (z0 + z1) >> 1);
  const edge = { n: z0, s: z1, w: x0, e: x1 }[side], out = side === 'n' || side === 'w' ? -1 : 1;
  for (let u = a; u <= a + 1; u++) {
    for (let j = 0; j <= 4; j++) {
      const v = edge + out * j, [x, z] = flat ? [u, v] : [v, u];
      if (j === 0) { api.clear(x, y, z, x, y + 2, z); continue; }
      const g = api.heightAt(x, z), step = y - j;
      if (g < step) api.box(x, g + 1, z, x, step, z, B.COBBLE_WALL);
      else if (g >= y + j - 1) api.clear(x, y + j - 1, z, x, y + j + 2, z);
    }
  }
}

function gableRoof(api, x0, z0, x1, z1, eave, roof, wall) {
  const alongX = x1 - x0 >= z1 - z0, s0 = alongX ? z0 : x0, s1 = alongX ? z1 : x1;
  const u0 = alongX ? x0 : z0, u1 = alongX ? x1 : z1;
  const put = (u, y, v, id) => (alongX ? api.set(u, y, v, id) : api.set(v, y, u, id));
  let top = eave;
  for (let k = -1; s0 + k <= s1 - k; k++) {
    const a0 = s0 + k, a1 = s1 - k, yy = eave + k;
    top = yy;
    for (let u = u0; u <= u1; u++) {
      for (const v of [a0, a1, Math.min(a0 + 1, a1), Math.max(a1 - 1, a0)]) put(u, yy, v, roof);
      if ((u === u0 || u === u1) && k >= 0) {
        for (let v = a0 + 1; v < a1; v++) put(u, yy, v, k === 1 && v === (s0 + s1) >> 1 ? B.GLASS : wall);
      }
    }
  }
  return top;
}

function hipRoof(api, x0, z0, x1, z1, eave, roof) {
  let top = eave;
  for (let k = 0; x0 - 1 + k <= x1 + 1 - k && z0 - 1 + k <= z1 + 1 - k; k++) {
    const a = x0 - 1 + k, b = x1 + 1 - k, c = z0 - 1 + k, e = z1 + 1 - k, yy = eave - 1 + k;
    top = yy;
    for (let z = c; z <= e; z++) for (let x = a; x <= b; x++) {
      if (x <= a + 1 || x >= b - 1 || z <= c + 1 || z >= e - 1) api.set(x, yy, z, roof);
    }
  }
  return top;
}

/**
 * A town house: plinth, storeys with stairs (w >= 8), windows (open on the
 * east side, where the enemy is) and a gable, hip or walkable flat roof.
 * `frame` draws half-timbering; `ruin` 0..1 leaves broken walls and rubble.
 */
function townhouse(api, x0, z0, w, d, o = {}) {
  const { floors = 2, wall = B.WHITE_PLASTER, frame = 0, roof = B.TERRACOTTA_ROOF, kind = 'gable',
    doors = 's', ruin = 0, smoke = true } = o;
  const x1 = x0 + w - 1, z1 = z0 + d - 1, { lo, hi } = relief(api, x0, z0, x1, z1);
  const y = o.base ?? hi + 1, eave = y + floors * 4, seed = x0 * 7 + z0;
  api.box(x0, Math.min(lo, y - 1), z0, x1, y - 1, z1, B.COBBLE_WALL);
  api.clear(x0, y, z0, x1, Math.max(eave + 8, hi), z1);
  const perimeter = (x, z) => x === x0 || x === x1 || z === z0 || z === z1;
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    if (!perimeter(x, z)) continue;
    const ns = z === z0 || z === z1, run = ns ? x - x0 : z - z0, len = ns ? w : d;
    const corner = (x === x0 || x === x1) && ns;
    let top = eave;
    if (ruin > 0) top = y + Math.max(1, Math.round((eave - y) * (1 - ruin * (0.35 + 0.95 * hash2i(x >> 1, z >> 1, seed)))));
    for (let yy = y; yy < top; yy++) {
      const row = (yy - y) & 3, upper = yy - y >= 4;
      let id = wall;
      if (frame && (corner || row === 3 || run % 4 === 0)) id = frame;
      else if (!corner && run < len - 1 && (row === 1 || row === 2)
        && (x === x1 && upper ? (frame ? run % 4 >= 2 : run % 3 >= 1) : frame ? run % 4 === 2 : run % 3 === 2)) {
        id = (x === x1 && upper) || hash2i(x + ((yy - y) >> 2) * 17, z, 61) < 0.55 ? B.AIR : B.GLASS;
      }
      api.set(x, yy, z, id);
    }
  }
  for (let z = z0 + 1; z < z1; z++) for (let x = x0 + 1; x < x1; x++) api.set(x, y - 1, z, B.PLANK);
  if (ruin > 0) {
    // Rubble heap on the ground floor.
    for (let z = z0 + 1; z < z1; z++) for (let x = x0 + 1; x < x1; x++) {
      const f = 1 - Math.hypot((x - (x0 + x1) / 2) / w, (z - (z0 + z1) / 2) / d) * 2.2;
      const h = Math.round(3.2 * f * (0.4 + hash2i(x, z, seed + 1)));
      if (h > 0) api.box(x, y, z, x, y + h - 1, z, hash2i(x, z, seed + 2) < 0.5 ? B.BRICK : B.COBBLE_WALL);
    }
    for (const s of doors) door(api, x0, z0, x1, z1, y, s);
    return { y, eave };
  }
  const slabs = kind === 'flat' ? floors : floors - 1;
  for (let k = 1; k <= slabs; k++) {
    const sy = y + 4 * k - 1;
    api.box(x0 + 1, sy, z0 + 1, x1 - 1, sy, z1 - 1, k === floors ? B.CONCRETE : B.PLANK);
    if (w > 10 && d > 9) {
      for (let z = z0 + 4; z < z1 - 1; z += 4) for (let x = x0 + 4; x < x1 - 1; x += 4) api.box(x, sy - 3, z, x, sy - 1, z, B.TIMBER);
    }
  }
  for (const s of doors) {
    // North doors open east of the first flight.
    door(api, x0, z0, x1, z1, y, s, s === 'n' && floors > 1 ? Math.min(x0 + 6, x1 - 2) : null);
  }
  if (w >= 8 && slabs > 0) stairs(api, x0 + 1, x1 - 1, z0 + 1, z1 - 1, y, slabs);
  let top = eave;
  if (kind !== 'flat' && Math.min(w, d) > 11) {
    // King posts, so the upper courses of a deep roof stand on something.
    const from = floors > 1 ? eave - 4 : y;
    for (let z = z0 + 3; z < z1 - 1; z += 4) for (let x = x0 + 3; x < x1 - 1; x += 4) {
      const k = kind === 'hip' ? Math.min(x - x0, x1 - x, z - z0, z1 - z) + 1 : w >= d ? Math.min(z - z0, z1 - z) : Math.min(x - x0, x1 - x);
      api.box(x, from, z, x, eave + k - (kind === 'hip' ? 2 : 1), z, B.TIMBER);
    }
  }
  if (kind === 'flat') {
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      if (perimeter(x, z) && (x + z) % 3 !== 0) api.set(x, eave, z, wall);
      if (perimeter(x, z)) api.set(x, eave - 1, z, wall);
    }
  } else if (kind === 'hip') top = hipRoof(api, x0, z0, x1, z1, eave, roof);
  else top = gableRoof(api, x0, z0, x1, z1, eave, roof, frame || wall);
  if (smoke && kind !== 'flat') api.box(x0 + 2, eave - 1, z0, x0 + 2, top + 1, z0, B.BRICK);
  return { y, eave, top };
}

/** A square stone tower with stairs to a crenellated roof deck at y + 4 * levels. */
function stoneTower(api, x0, z0, x1, z1, y, levels, doorSide) {
  const top = y + 4 * levels, { lo } = relief(api, x0, z0, x1, z1);
  api.box(x0, Math.min(lo, y - 1), z0, x1, y - 1, z1, B.COBBLE_WALL);
  api.clear(x0, y, z0, x1, top + 4, z1);
  for (let yy = y; yy < top; yy++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    if (x !== x0 && x !== x1 && z !== z0 && z !== z1) continue;
    const slit = (yy - y) % 4 === 2 && (x === (x0 + x1) >> 1 || z === (z0 + z1) >> 1);
    api.set(x, yy, z, slit ? B.AIR : B.COBBLE_WALL);
  }
  for (let k = 1; k <= levels; k++) api.box(x0 + 1, y + 4 * k - 1, z0 + 1, x1 - 1, y + 4 * k - 1, z1 - 1, k === levels ? B.CONCRETE : B.PLANK);
  stairs(api, x0 + 1, x1 - 1, z0 + 1, z1 - 1, y, levels);
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    if (x !== x0 && x !== x1 && z !== z0 && z !== z1) continue;
    api.set(x, top, z, B.COBBLE_WALL);
    if (((x - x0) + (z - z0)) % 3 !== 1) api.set(x, top + 1, z, B.COBBLE_WALL);
  }
  door(api, x0, z0, x1, z1, y, doorSide);
  return top;
}

// ------------------------------------------------------- vegetation, dressing

function blob(api, cx, cy, cz, r, ry, id, seed) {
  for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy++) for (let dz = -Math.ceil(r); dz <= Math.ceil(r); dz++) for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
    if ((dx * dx + dz * dz) / (r * r) + (dy * dy) / (ry * ry) > 0.9 + 0.35 * hash2i(cx + dx + dy * 7, cz + dz, seed)) continue;
    if (api.get(cx + dx, cy + dy, cz + dz) === B.AIR) api.set(cx + dx, cy + dy, cz + dz, id);
  }
}

function linden(api, x, z, h, r) {
  const y = api.floorY(x, z);
  api.box(x, y, z, x, y + h, z, B.WOOD);
  blob(api, x, y + h, z, r, 2.1, B.LEAVES, x + z);
}

function willow(api, x, z) {
  if (api.kindAt(x, z) !== 0) return;
  const y = api.floorY(x, z), h = 4 + (hash2i(x, z, 9) * 2 | 0);
  api.box(x, y, z, x, y + h, z, B.WOOD);
  blob(api, x, y + h, z, 2.8, 1.8, B.LEAVES, x * 3 + z);
  for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
    if (api.get(x + dx, y + h, z + dz) !== B.LEAVES) continue;
    const drop = 1 + (hash2i(x + dx, z + dz, 10) * 2 | 0);
    for (let k = 1; k <= drop; k++) if (api.get(x + dx, y + h - k, z + dz) === B.AIR) api.set(x + dx, y + h - k, z + dz, B.LEAVES);
  }
}

/** Nothing built or planted stands within r of (x, z), so vegetation does not grow into a house. */
function open(api, x, z, r) {
  for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    if (api.topAt(x + dx, z + dz) > api.heightAt(x + dx, z + dz)) return false;
  }
  return true;
}

function bush(api, x, z, r) {
  const y = api.floorY(x, z);
  if (!api.canPlace(x - 1, z - 1, x + 1, z + 1) || !open(api, x, z, 1)) return;
  blob(api, x, y, z, r, r * 0.8, B.LEAVES, x * 5 + z);
}

/** Rounded heap following the ground: rubble, earth, hay. */
function heap(api, cx, cz, r, h, ids) {
  for (let z = Math.floor(cz - r); z <= Math.ceil(cz + r); z++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
    const t = 1 - ((x - cx) ** 2 + (z - cz) ** 2) / (r * r);
    const n = Math.round(h * t + hash2i(x, z, 71) * 0.7 - 0.2);
    const y = api.floorY(x, z);
    for (let k = 0; k < n; k++) api.set(x, y + k, z, ids[hash2i(x + k, z, 72) * ids.length | 0]);
  }
}

function stall(api, x0, z0, awning) {
  const y = api.floorY(x0 + 1, z0 + 1);
  for (const [dx, dz] of [[0, 0], [3, 0], [0, 2], [3, 2]]) api.box(x0 + dx, api.floorY(x0 + dx, z0 + dz), z0 + dz, x0 + dx, y + 2, z0 + dz, B.TIMBER);
  api.box(x0, y + 3, z0, x0 + 3, y + 3, z0 + 2, awning);
  api.box(x0, y + 4, z0 + 1, x0 + 3, y + 4, z0 + 1, awning);
  api.box(x0 + 1, y, z0 + 2, x0 + 2, y, z0 + 2, B.DUST_CRATE);
}

function fence(api, points) {
  for (let k = 1; k < points.length; k++) {
    const [ax, az] = points[k - 1], [bx, bz] = points[k], n = Math.max(Math.abs(bx - ax), Math.abs(bz - az));
    for (let j = 0; j <= n; j++) {
      const x = Math.round(ax + (bx - ax) * j / n), z = Math.round(az + (bz - az) * j / n);
      if (api.isLane(x, z) || api.kindAt(x, z) !== 0 || hash2i(x >> 2, z >> 2, 81) < 0.18) continue;
      const y = api.floorY(x, z);
      api.set(x, y, z, B.PLANK);
      if (j % 3 === 0) api.set(x, y + 1, z, B.PLANK);
    }
  }
}

/** Waist-high sandbags; one voxel, so they are legal cover inside a lane. */
function sandbags(api, points) {
  for (let k = 1; k < points.length; k++) {
    const [ax, az] = points[k - 1], [bx, bz] = points[k], n = Math.max(Math.abs(bx - ax), Math.abs(bz - az), 1);
    for (let j = 0; j <= n; j++) {
      const x = Math.round(ax + (bx - ax) * j / n), z = Math.round(az + (bz - az) * j / n);
      api.set(x, api.floorY(x, z), z, B.SAND);
    }
  }
}

function lampPost(api, x, z, h = 4) {
  const y = api.floorY(x, z);
  api.box(x, y, z, x, y + h - 1, z, B.METAL);
  api.set(x, y + h, z, B.MC_GLOWSTONE);
}

// ------------------------------------------------------------- set pieces

function church(api) {
  const y = KIRCHBERG.top + 1, S = B.COBBLE_WALL;
  // Nave with buttresses, tall windows and a slate roof.
  const nave = { x0: 428, z0: 93, x1: 451, z1: 105 }, eave = y + 10;
  api.box(nave.x0, y - 3, nave.z0, nave.x1, y - 1, nave.z1, S);
  api.clear(nave.x0, y, nave.z0, nave.x1, eave + 9, nave.z1);
  for (let z = nave.z0; z <= nave.z1; z++) for (let x = nave.x0; x <= nave.x1; x++) {
    if (x !== nave.x0 && x !== nave.x1 && z !== nave.z0 && z !== nave.z1) { api.set(x, y - 1, z, B.DUST_TILE); continue; }
    for (let yy = y; yy < eave; yy++) {
      const h = yy - y, glass = (z === nave.z0 || (z === nave.z1 && x !== 441)) && (x - nave.x0) % 4 === 1 && h >= 3 && h <= 7 && x > nave.x0 + 2;
      api.set(x, yy, z, glass ? B.GLASS : S);
    }
  }
  gableRoof(api, nave.x0, nave.z0, nave.x1, nave.z1, eave, B.ROOF, S);
  for (let x = nave.x0 + 3; x < nave.x1; x += 4) {
    for (const [z, out] of [[nave.z0 - 1, -1], [nave.z1 + 1, 1]]) {
      if (z > 100 && x >= 439 && x <= 442) continue;
      api.box(x, api.heightAt(x, z), z, x, y + 6, z, S);
      api.box(x, api.heightAt(x, z + out), z + out, x, y + 2, z + out, S);
    }
  }
  for (let x = nave.x0 + 5; x < nave.x1 - 3; x += 2) {
    api.box(x, y, 95, x, y, 97, B.PLANK);
    api.box(x, y, 101, x, y, 103, B.PLANK);
  }
  door(api, nave.x0, nave.z0, nave.x1, nave.z1, y, 's', 440);
  // Round apse toward the enemy.
  for (let z = 94; z <= 104; z++) for (let x = 452; x <= 458; x++) {
    const d = Math.hypot(x - 451.5, z - 99);
    if (d > 6.3) continue;
    api.box(x, y - 3, z, x, y - 1, z, S);
    if (d > 4.7) for (let yy = y; yy < y + 8; yy++) api.set(x, yy, z, (yy - y >= 3 && yy - y <= 5 && z % 3 === 0) ? B.GLASS : S);
    for (let k = 0; k <= 5; k++) {
      const rr = Math.sqrt(Math.max(0, 40 - (k * 1.25) ** 2));
      if (d <= rr && d > rr - 1.9) api.set(x, y + 8 + k, z, B.ROOF);
    }
  }
  api.clear(nave.x1, y, 97, nave.x1, y + 5, 101);
  // The tower: stairs up to an open belfry at +24, a copper spire and a gold cross.
  const t = { x0: 419, z0: 94, x1: 428, z1: 103 }, top = y + 31, deck = y + 24;
  api.box(t.x0, y - 3, t.z0, t.x1, y - 1, t.z1, S);
  api.clear(t.x0, y, t.z0, t.x1, top + 18, t.z1);
  for (let yy = y; yy < top; yy++) for (let z = t.z0; z <= t.z1; z++) for (let x = t.x0; x <= t.x1; x++) {
    if (x !== t.x0 && x !== t.x1 && z !== t.z0 && z !== t.z1) continue;
    const ns = z === t.z0 || z === t.z1, run = ns ? x - t.x0 : z - t.z0, h = yy - y;
    let id = S;
    if (h >= 25 && h <= 28 && run >= 3 && run <= 6 && !(h === 28 && (run === 3 || run === 6))) id = B.AIR;
    else if (h < 22 && h % 4 === 2 && run === 5) id = B.AIR;
    else if ((h === 19 || h === 20) && (run === 4 || run === 5)) id = B.MC_GLOWSTONE;
    api.set(x, yy, z, id);
  }
  for (let k = 1; k <= 6; k++) api.box(t.x0 + 1, y + 4 * k - 1, t.z0 + 1, t.x1 - 1, y + 4 * k - 1, t.z1 - 1, k === 6 ? B.CONCRETE : B.PLANK);
  stairs(api, t.x0 + 1, t.x1 - 1, t.z0 + 1, t.z1 - 1, y, 6);
  door(api, t.x0, t.z0, t.x1, t.z1, y, 'w');
  api.box(t.x0 + 1, deck + 5, 98, t.x1 - 1, deck + 5, 98, B.TIMBER);
  api.box(423, deck + 4, 98, 424, deck + 4, 98, B.BUS_YELLOW);
  api.box(t.x0, top, t.z0, t.x1, top, t.z1, B.CONCRETE);
  for (let k = 0; k < 15; k++) {
    const inset = Math.min(4, Math.floor(k / 3));
    api.box(t.x0 + inset, top + 1 + k, t.z0 + inset, t.x1 - inset, top + 1 + k, t.z1 - inset, B.TEAL_SIDING);
  }
  api.box(423, top + 16, 98, 424, top + 19, 99, B.BUS_YELLOW);
  api.box(423, top + 18, 97, 424, top + 18, 100, B.BUS_YELLOW);
  // Churchyard wall, graves and yews.
  api.wall([[414, 86], [460, 86], [461, 112], [414, 110], [414, 86]], { h: 1, id: S, gapEvery: 13 });
  for (let x = 432; x <= 456; x += 4) for (const z of [89, 109]) {
    if (!api.canPlace(x, z, x, z) || (z === 109 && x > 436 && x < 445)) continue;
    api.box(x, api.floorY(x, z), z, x, api.floorY(x, z) + (hash2i(x, z, 91) < 0.5 ? 0 : 1), z, B.PALE);
  }
  for (const [x, z] of [[417, 90], [458, 89], [459, 110], [418, 108]]) api.tree(x, z, { kind: 'pine', h: 8, seed: x });
}

function rathaus(api) {
  const x0 = 444, z0 = 130, w = 18, d = 19, x1 = x0 + w - 1, z1 = z0 + d - 1;
  const { y, eave, top } = townhouse(api, x0, z0, w, d,
    { base: SQUARE.top + 1, floors: 3, wall: B.DUST_PLASTER, frame: B.BRICK, kind: 'hip', doors: 'e', smoke: false });
  // Arcade on the square side and a balcony over it.
  for (let x = x0 + 2; x < x1 - 1; x += 4) {
    api.clear(x, y, z1, x + 1, y + 1, z1);
    api.set(x, y + 2, z1, B.AIR);
  }
  api.box(x0 + 2, y + 3, z1 + 1, x1 - 2, y + 3, z1 + 2, B.PLANK);
  for (let x = x0 + 2; x <= x1 - 2; x++) api.set(x, y + 4, z1 + 2, B.COBBLE_WALL);
  api.set(x0 + 2, y + 4, z1 + 1, B.COBBLE_WALL);
  api.set(x1 - 2, y + 4, z1 + 1, B.COBBLE_WALL);
  api.clear(x0 + 8, y + 4, z1, x0 + 9, y + 6, z1);
  api.box(x0 + 2, y + 7, z1, x1 - 2, y + 8, z1, B.DUST_PLASTER);
  // Clock turret through the roof, carried by the top floor.
  const cx = x0 + 7, cz = z0 + 7;
  api.box(cx, eave - 4, cz, cx + 4, top + 5, cz + 4, B.DUST_PLASTER);
  for (const [fx, fz] of [[cx + 2, cz + 4], [cx + 2, cz], [cx + 4, cz + 2], [cx, cz + 2]]) api.box(fx, top + 2, fz, fx, top + 3, fz, B.MC_GLOWSTONE);
  for (let k = 0; k < 9; k++) {
    const inset = k / 3 | 0;
    api.box(cx + inset, top + 6 + k, cz + inset, cx + 4 - inset, top + 6 + k, cz + 4 - inset, B.TEAL_SIDING);
  }
  api.box(cx + 2, top + 15, cz + 2, cx + 2, top + 17, cz + 2, B.BUS_YELLOW);
}

function brueckentor(api) {
  const y = DECK_Y + 1, S = B.COBBLE_WALL;
  const top = stoneTower(api, 500, 143, 508, 151, y, 3, 'w');
  stoneTower(api, 500, 171, 508, 179, y, 3, 'w');
  // Gate arch and wall walk between the two roofs; 8 m clear over the lane.
  api.box(502, top - 2, 152, 506, top - 1, 170, B.CONCRETE);
  for (let z = 152; z <= 170; z++) {
    const edge = Math.min(z - 152, 170 - z);
    const under = edge < 2 ? y + 5 : edge < 4 ? y + 8 : edge < 7 ? y + 9 : top - 2;
    if (under < top - 2) api.box(502, under, z, 506, top - 3, z, S);
    for (const x of [502, 506]) {
      api.set(x, top, z, S);
      if (z % 3) api.set(x, top + 1, z, S);
    }
  }
  api.clear(503, top, 151, 505, top + 2, 151);
  api.clear(503, top, 171, 505, top + 2, 171);
  for (const z of [156, 166]) {
    api.set(501, top - 1, z, B.MC_GLOWSTONE);
    api.set(507, top - 1, z, B.MC_GLOWSTONE);
  }
  // Banners down the arch faces.
  for (const x of [501, 507]) api.box(x, top - 2, 160, x, top - 1, 161, B.ACCENT);
}

function brewery(api) {
  townhouse(api, 478, 270, 19, 16, { floors: 2, wall: B.BRICK, roof: B.ROOF, kind: 'gable', doors: 'nw', smoke: false });
  // Grain silos: steel drums with conical caps.
  for (const [cx, cz] of [[461, 285], [470, 285]]) {
    const y = api.floorY(cx, cz), h = 14, r = 3.6;
    api.cylinder(cx, cz, r + 0.6, y - 2, y, B.CONCRETE);
    api.cylinder(cx, cz, r, y + 1, y + h, B.CORRUGATED_STEEL, { hollow: true });
    for (const yy of [y + 5, y + 10]) api.cylinder(cx, cz, r, yy, yy, B.RUST, { hollow: true });
    for (let k = 0; k < 4; k++) api.disc(cx, cz, r + 0.4 - k, y + h + 1 + k, B.ROOF);
  }
  // Round brick stack with a sooty crown.
  const cx = 500, cz = 287, y = api.floorY(cx, cz);
  api.cylinder(cx, cz, 2.8, y - 2, y + 3, B.BRICK);
  api.cylinder(cx, cz, 2, y + 4, y + 27, B.BRICK, { hollow: true });
  api.cylinder(cx, cz, 2, y + 28, y + 31, B.SOOT_BRICK, { hollow: true });
}

function granary(api) {
  const { eave } = townhouse(api, 481, 28, 17, 21, { floors: 4, wall: B.BRICK, frame: B.TIMBER, roof: B.ROOF, doors: 'sw', smoke: false });
  // Hoist beam over the quay.
  api.box(498, eave - 2, 38, 500, eave - 2, 38, B.TIMBER);
  api.set(500, eave - 3, 38, B.METAL);
}

function waterTower(api) {
  const x0 = 549, z0 = 203, { hi } = relief(api, x0, z0, x0 + 5, z0 + 5), deck = hi + 11;
  for (const [dx, dz] of [[0, 0], [5, 0], [0, 5], [5, 5]]) api.pillar(x0 + dx, z0 + dz, deck, B.TIMBER);
  for (const yy of [hi + 5, deck]) {
    api.box(x0, yy, z0, x0 + 5, yy, z0, B.TIMBER);
    api.box(x0, yy, z0 + 5, x0 + 5, yy, z0 + 5, B.TIMBER);
    api.box(x0, yy, z0, x0, yy, z0 + 5, B.TIMBER);
    api.box(x0 + 5, yy, z0, x0 + 5, yy, z0 + 5, B.TIMBER);
  }
  api.box(x0, deck, z0, x0 + 5, deck, z0 + 5, B.PLANK);
  api.cylinder(x0 + 2.5, z0 + 2.5, 4, deck + 1, deck + 6, B.CORRUGATED_STEEL, { hollow: true });
  api.disc(x0 + 2.5, z0 + 2.5, 3.6, deck + 1, B.CORRUGATED_STEEL);
  for (let k = 0; k < 4; k++) api.disc(x0 + 2.5, z0 + 2.5, 4.4 - k * 1.2, deck + 7 + k, B.ROOF);
}

function watchtower(api) {
  const x0 = 413, z0 = 246, x1 = 420, z1 = 253, y = SCHANZE.top + 1;
  api.box(x0, y - 3, z0, x1, y - 1, z1, B.COBBLE_WALL);
  api.clear(x0, y, z0, x1, y + 20, z1);
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) api.box(x, y, z, x, y + 15, z, B.TIMBER);
  for (const [x, z] of [[416, 246], [417, 253], [413, 249], [420, 250], [416, 249]]) api.box(x, y, z, x, y + 11, z, B.TIMBER);
  for (let k = 1; k <= 3; k++) api.box(x0, y + 4 * k - 1, z0, x1, y + 4 * k - 1, z1, B.PLANK);
  stairs(api, x0 + 1, x1 - 1, z0 + 1, z1 - 1, y, 3);
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    if ((x === x0 || x === x1 || z === z0 || z === z1)) api.set(x, y + 12, z, B.PLANK);
  }
  hipRoof(api, x0, z0, x1, z1, y + 16, B.TERRACOTTA_ROOF);
  api.wall([[428, 230], [435, 238], [437, 250], [434, 261], [427, 270]], { h: 2, id: B.COBBLE_WALL, gapEvery: 10 });
}

function barge(api, x0, z0, len) {
  const x1 = x0 + 4, z1 = z0 + len;
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    const bow = Math.min(z - z0, z1 - z);
    if ((x === x0 || x === x1) && bow < 2) continue;
    const rim = x === x0 || x === x1 || bow === 0 || ((x === x0 + 1 || x === x1 - 1) && bow === 1);
    api.box(x, api.heightAt(x, z) + 1, z, x, rim ? 28 : 27, z, rim ? B.TIMBER : B.PLANK);
  }
  api.box(x0 + 1, 28, z0 + 3, x0 + 2, 29, z0 + 5, B.DUST_CRATE);
  api.box(x0 + 2, 28, z1 - 5, x0 + 3, 28, z1 - 3, B.DUST_CRATE);
}

/** Cobbled street over a road's asphalt. */
function cobble(api, road) {
  api.road(road.points, { width: road.width, id: B.MC_COBBLE });
}

// [x0, z0, w, d, options] of the ordinary houses.
const P = B.WHITE_PLASTER, D = B.DUST_PLASTER, K = B.BRICK, T = B.TIMBER, R = B.ROOF;
const HOUSES = [
  // West edge, north of the main street.
  [396, 29, 12, 10, { floors: 1, wall: K, doors: 'e' }],
  [417, 29, 12, 10, { wall: P, frame: T, doors: 'w' }],
  [399, 44, 11, 10, { wall: D, roof: R, kind: 'hip', doors: 'e' }],
  [418, 43, 12, 11, { floors: 3, wall: K, doors: 'w' }],
  [400, 60, 10, 10, { wall: P, frame: T, doors: 'e' }],
  [418, 59, 11, 10, { floors: 1, wall: D, ruin: 0.6, doors: 'w' }],
  [397, 122, 11, 9, { floors: 1, wall: T, roof: R, doors: 's' }],
  [396, 136, 12, 10, { wall: D, frame: T, doors: 's' }],
  // Above the church yard, west of the north street.
  [441, 31, 12, 10, { wall: D, kind: 'hip', doors: 's' }],
  [442, 46, 13, 10, { floors: 3, wall: P, frame: T, doors: 'e' }],
  [443, 61, 12, 10, { wall: K, roof: R, doors: 'e' }],
  [446, 74, 11, 9, { floors: 1, wall: P, ruin: 0.55, doors: 'e' }],
  // Between church and Rathaus.
  [446, 115, 15, 10, { wall: P, frame: T, doors: 'en' }],
  // Quay row north, firing windows over the river.
  [483, 84, 15, 12, { floors: 3, wall: P, frame: T, doors: 'we' }],
  [482, 100, 15, 11, { wall: K, roof: R, kind: 'flat', doors: 'we' }],
  [482, 115, 15, 12, { floors: 3, wall: D, kind: 'hip', doors: 'we' }],
  // Quay row south.
  [482, 193, 15, 12, { floors: 3, wall: D, frame: K, kind: 'hip', doors: 'we' }],
  [482, 209, 15, 11, { wall: P, frame: T, kind: 'flat', doors: 'we' }],
  [483, 224, 14, 12, { floors: 3, wall: K, kind: 'flat', doors: 'we' }],
  // South of the inn, west of the south street.
  [445, 190, 14, 10, { floors: 1, wall: T, roof: R, doors: 'e' }],
  [445, 205, 15, 11, { floors: 3, wall: P, frame: T, doors: 'e' }],
  [446, 221, 14, 10, { wall: K, ruin: 0.68, doors: 'e' }],
  [444, 236, 15, 10, { wall: D, frame: T, kind: 'hip', doors: 'e' }],
  [444, 252, 14, 11, { floors: 3, wall: K, roof: R, doors: 'e' }],
  [443, 268, 12, 10, { floors: 1, wall: P, doors: 'e' }],
  // West edge, south.
  [395, 169, 12, 10, { wall: K, roof: R, doors: 'n' }],
  [396, 206, 12, 10, { wall: P, frame: T, kind: 'hip', doors: 'e' }],
  [397, 222, 11, 10, { floors: 1, wall: D, ruin: 0.5, doors: 'e' }],
  [396, 273, 12, 11, { wall: D, frame: T, doors: 'e' }],
  [418, 277, 14, 10, { floors: 1, wall: T, roof: R, doors: 'e' }],
  // Toll huts either side of the north and south bridge heads.
  [500, 49, 7, 6, { floors: 1, wall: B.COBBLE_WALL, kind: 'hip', doors: 's', smoke: false }],
  [500, 75, 7, 6, { floors: 1, wall: B.COBBLE_WALL, kind: 'hip', doors: 'n', smoke: false }],
  [500, 241, 7, 6, { floors: 1, wall: B.COBBLE_WALL, kind: 'hip', doors: 's', smoke: false }],
  [500, 267, 7, 6, { floors: 1, wall: B.COBBLE_WALL, kind: 'hip', doors: 'n', smoke: false }],
  // East bank: low farmsteads, so the horde stays visible.
  [547, 116, 12, 10, { floors: 1, wall: P, ruin: 0.7, doors: 'w' }],
  [548, 130, 10, 9, { floors: 1, wall: T, roof: R, doors: 'w' }],
  [547, 182, 12, 10, { floors: 1, wall: K, ruin: 0.6, doors: 'w' }],
  [547, 222, 11, 10, { floors: 1, wall: D, ruin: 0.45, doors: 'w' }],
];

export default {
  id: 'brueckenau',
  bounds,
  line,
  lanes,
  roads,
  bridges,
  landmarks: [
    { id: 'brueckenau-church', kind: 'church', x: 423, z: 98, rise: 48, primary: true },
    { id: 'brueckenau-rathaus', kind: 'hall', x: 453, z: 139, rise: 28 },
    { id: 'brueckenau-brueckentor', kind: 'gate', x: 504, z: 161, rise: 15 },
    { id: 'brueckenau-brewery-chimney', kind: 'works', x: 500, z: 287, rise: 33 },
    { id: 'brueckenau-granary', kind: 'works', x: 489, z: 38, rise: 25 },
    { id: 'brueckenau-water-tower', kind: 'tower', x: 551, z: 205, rise: 21 },
    { id: 'brueckenau-center-bridge', kind: 'bridge', x: 524, z: 160, rise: 4 },
  ],
  dressing: [
    { id: 'brueckenau-wreck-truck', type: 'truck', x: 501, z: 190, rise: 4 },
    { id: 'brueckenau-wreck-tank', type: 'tank', x: 543, z: 101, rise: 4 },
  ],
  // [title, subtitle, x, y, z, width, height, face]
  signs: [
    ['BRÜCKENAU', 'RATHAUS', 453, SQUARE.top + 1 + 7.95, 149, 8, 1.6, '+z'],
  ],
  height(x, z, base) {
    const d = bank(x);
    if (d <= RIVER.half) return RIVER.bed + 3 * smoothstep(6, RIVER.half, d);
    if (x > RIVER.x) return DECK_Y + smoothstep(16, 30, d) * (0.6 + 1.6 * fbm(x / 15, z / 27, 2, 306)) + (base - 30) * 0.35 * smoothstep(30, 48, d);
    // The town climbs gently to the west, onto the Kirchberg and the Schanze.
    let h = DECK_Y + 2.6 * (1 - smoothstep(428, 492, x)) + 1.1 * fbm(x / 23, z / 23, 2, 305);
    h += 6.5 * bump(x, z, KIRCHBERG.x, KIRCHBERG.z, 48) + 5 * bump(x, z, SCHANZE.x, SCHANZE.z, 36);
    const yard = Math.hypot(Math.max(Math.abs(x - 439) - 21, 0), Math.max(Math.abs(z - 99) - 8, 0));
    h = lerp(h, KIRCHBERG.top, smoothstep(9, 0, yard));
    h = lerp(h, SCHANZE.top, smoothstep(12, 5, Math.hypot(x - 417, z - 250)));
    h = lerp(h, SQUARE.top, smoothstep(42, 29, Math.hypot(x - SQUARE.x, z - SQUARE.z)));
    return lerp(DECK_Y, h, smoothstep(27, 40, d));
  },
  water(x) {
    return bank(x) <= RIVER.half ? RIVER.surface : 0;
  },
  surface(x, z, h) {
    if (h < DECK_Y - 1) return h < RIVER.surface - 1 ? B.GRAVEL : B.MUD;
    const n = fbm(x / 19, z / 19, 2, 302);
    if (x > RIVER.x) {
      if (bank(x) < 17) return B.MUD;
      return n > 0.2 ? B.DRY_GRASS : n < -0.3 ? B.DIRT : B.MEADOW;
    }
    if (bank(x) < 27) return B.MC_COBBLE;
    const r = Math.hypot(x - SQUARE.x, z - SQUARE.z);
    if (r < SQUARE.r) {
      const ring = Math.floor(r);
      return ring === 9 || ring === 16 || ((Math.abs(x - SQUARE.x) === Math.abs(z - SQUARE.z)) && ring > 9) ? B.DUST_SANDSTONE : B.MC_COBBLE;
    }
    if (Math.hypot(x - SCHANZE.x, z - SCHANZE.z) < 30 || Math.hypot(x - KIRCHBERG.x, z - KIRCHBERG.z) < 38) return n > 0.3 ? B.BAILEY_TURF : B.MEADOW;
    return n > 0.18 ? B.MEADOW : n < -0.32 ? B.BAILEY_EARTH : B.BAILEY_GRAVEL;
  },
  paint(api) {
    roads.forEach(road => cobble(api, road));
    for (const [x, z, r] of [[512, 62, 3.5], [545, 98, 4], [543, 214, 3.5], [556, 190, 4], [494, 182, 2.5], [554, 90, 3]]) api.crater(x, z, r);

    for (const [x0, z0, w, d, o] of HOUSES) townhouse(api, x0, z0, w, d, o);
    church(api);
    rathaus(api);
    // The inn "Zum Anker": a roof terrace over the square for riflemen.
    townhouse(api, 445, 170, 17, 15, { base: SQUARE.top + 1, floors: 2, wall: P, frame: T, kind: 'flat', doors: 'ne' });
    brueckentor(api);
    brewery(api);
    granary(api);
    waterTower(api);
    watchtower(api);

    // Market square: fountain, stalls, lindens, lamps.
    const fy = api.floorY(487, 182);
    api.cylinder(487, 182, 4, fy - 2, fy, B.DUST_TRIM, { hollow: true });
    api.cylinder(487, 182, 1, fy, fy + 2, B.DUST_TRIM);
    api.disc(487, 182, 2.2, fy + 3, B.DUST_TRIM);
    api.set(487, fy + 4, 182, B.MC_GLOWSTONE);
    stall(api, 482, 133, B.ACCENT);
    stall(api, 489, 138, B.YELLOW_SIDING);
    stall(api, 482, 144, B.TEAL_SIDING);
    stall(api, 491, 187, B.YELLOW_SIDING);
    stall(api, 482, 188, B.ACCENT);
    for (const [x, z] of [[490, 130], [463, 151], [462, 169], [495, 175]]) linden(api, x, z, 5, 3.4);
    for (const [x, z] of [[481, 152], [481, 169], [464, 140], [464, 180], [497, 153], [497, 169], [464, 98], [464, 222], [482, 80], [482, 241]]) lampPost(api, x, z);
    for (const b of bridges) for (const [x, z] of [[b.x0 - 2, b.z0 - 1], [b.x0 - 2, b.z1 + 1], [b.x1 + 1, b.z0 - 1], [b.x1 + 1, b.z1 + 1]]) lampPost(api, x, z);

    // Barricades: waist-high sandbags with gaps at the bridge exits and round the square.
    for (const z of [58, 250]) {
      sandbags(api, [[498, z + 1], [496, z + 4]]);
      sandbags(api, [[496, z + 9], [498, z + 12]]);
    }
    sandbags(api, [[495, 154], [497, 157]]);
    sandbags(api, [[497, 164], [495, 167]]);
    sandbags(api, [[484, 148], [486, 153]]);
    sandbags(api, [[486, 168], [484, 173]]);
    sandbags(api, [[466, 137], [470, 135]]);
    sandbags(api, [[475, 135], [479, 137]]);
    for (const [x, z] of [[480, 146], [481, 146], [480, 147], [463, 186], [464, 186], [504, 56], [504, 74], [505, 247], [504, 266]]) {
      const y = api.floorY(x, z);
      api.box(x, y, z, x, y + (hash2i(x, z, 95) < 0.4 ? 1 : 0), z, B.DUST_CRATE);
    }
    heap(api, 464, 84, 4, 2.4, [B.BRICK, B.COBBLE_WALL]);
    heap(api, 463, 230, 3.5, 2.2, [B.BRICK, B.COBBLE_WALL, B.DUST_PLASTER]);
    heap(api, 496, 239, 3, 2, [B.BRICK, B.COBBLE_WALL]);
    heap(api, 433, 66, 4, 2.6, [B.DUST_PLASTER, B.COBBLE_WALL]);

    // Quays: parapets with gaps, moored barges, a bus in the river.
    for (const x of [RIVER.x - RIVER.half - 1, RIVER.x + RIVER.half]) api.wall([[x, 28], [x, 292]], { h: 1, id: B.COBBLE_WALL, gapEvery: 17 });
    barge(api, 511, 92, 17);
    barge(api, 532, 206, 15);
    api.box(517, 22, 216, 519, 27, 224, B.BUS_YELLOW);
    api.clear(517, 27, 218, 519, 27, 218);
    api.clear(517, 27, 221, 519, 27, 221);

    // Gardens behind the houses, fields east of the river.
    fence(api, [[395, 41], [409, 41]]);
    fence(api, [[395, 72], [409, 72], [409, 84]]);
    fence(api, [[417, 73], [432, 73], [432, 84]]);
    fence(api, [[395, 219], [409, 219]]);
    fence(api, [[395, 271], [411, 271]]);
    fence(api, [[420, 291], [458, 291]]);
    fence(api, [[543, 82], [561, 82], [561, 98]]);
    fence(api, [[542, 142], [542, 114]]);
    fence(api, [[542, 178], [542, 199]]);
    fence(api, [[544, 237], [561, 237]]);
    heap(api, 555, 143, 2.8, 2.6, [B.FIELD_WHEAT, B.BAILEY_STRAW]);
    heap(api, 545, 234, 2.6, 2.4, [B.FIELD_WHEAT, B.BAILEY_STRAW]);
    heap(api, 558, 178, 2.4, 2.2, [B.FIELD_WHEAT, B.BAILEY_STRAW]);

    for (const z of [33, 86, 112, 139, 181, 199, 229, 280]) willow(api, 540 + (hash2i(z, 1, 12) * 3 | 0), z);
    for (const z of [42, 86, 130, 206, 234, 278]) willow(api, 506, z);
    for (const [x, z] of [[409, 54], [409, 96], [410, 112], [433, 172], [433, 232], [433, 273], [398, 116], [401, 236]]) api.tree(x, z, { kind: 'birch', h: 6, seed: x + z });
    api.scatter(14, 311, (x, z, rand) => open(api, x, z, 2) && api.tree(x, z, { kind: 'pine', h: 7 + (rand() * 4 | 0), seed: x * 3 + z }), { x0: 395, z0: 80, x1: 428, z1: 122, pad: 2 });
    api.scatter(12, 312, (x, z, rand) => open(api, x, z, 2) && api.tree(x, z, { kind: rand() < 0.5 ? 'oak' : 'pine', h: 6 + (rand() * 3 | 0), seed: x + z * 3 }), { x0: 395, z0: 230, x1: 440, z1: 294, pad: 2 });
    api.scatter(10, 313, (x, z, rand) => open(api, x, z, 2) && api.tree(x, z, { kind: rand() < 0.6 ? 'birch' : 'oak', h: 5 + (rand() * 2 | 0), seed: x + z * 5 }), { x0: 540, z0: 26, x1: 561, z1: 294, pad: 2 });
    api.scatter(70, 314, (x, z, rand) => bush(api, x, z, 1 + rand() * 1.1), { x0: 394, z0: 26, x1: 561, z1: 294, pad: 1 });

    api.wreck(501, 190, { type: 'truck', along: 'z' });
    api.wreck(543, 101, { type: 'tank', along: 'z' });
  },
};
