// DORNFELD, line 1: open farmland in front of the Forge, where the Choir is met
// first. The crossroads post lies under a chapel tower; a windmill hill closes
// the north flank and a farmstead with a silo the south. East of the post the
// Landwehr, an old earth bank with a thorn hedge, a revetted enemy face and a
// ditch before it, leaves three wide gaps for the lanes and two sally ports.
// Ditches and shell craters are part of the heightfield, so they stay smooth.
// The sector owns its ground, its line of the invasion layout (post, spawns,
// pads ...) and its set pieces; see paint.js for the sector contract and api.
import * as B from '../../blocks.js';
import { bump, fbm, hash2i, mulberry32, nearPath, smoothstep, YAW_EAST } from '../util.js';

const bounds = { x0: 722, x1: 882 };

const line = {
  n: 1, name: 'DORNFELD', title: 'Dornfeld', flag: 'E',
  post: { x: 800.5, z: 160.5, radius: 12 },
  buildZone: { x0: 752, z0: 40, x1: 846, z1: 280 },
  // Enemy entries lie about one line further east than the post's own sector: the Choir marches in.
  spawns: [
    { side: 'north', x: 908, z: 44, w: 14, d: 24 },
    { side: 'center', x: 928, z: 152, w: 12, d: 18 },
    { side: 'south', x: 918, z: 246, w: 14, d: 24 },
  ],
  // [x, z, yaw], west of the post.
  deploy: [[760, 140], [756, 150], [754, 160], [756, 170], [760, 180], [766, 188]].map(([x, z]) => [x + 0.5, z + 0.5, YAW_EAST]),
  // [x, z, height over the ground]
  airEntry: [[975, 64, 38], [985, 160, 42], [975, 256, 38]],
  vehiclePads: [
    { type: 'tank', x: 764.5, z: 131.5, yaw: YAW_EAST },
    { type: 'jeep', x: 756.5, z: 195.5, yaw: YAW_EAST },
    { type: 'jeep_at', x: 768.5, z: 206.5, yaw: YAW_EAST },
    { type: 'helicopter', x: 741.5, z: 127.5, yaw: YAW_EAST },
  ],
};

const lanes = [
  { id: 'north', points: [[882, 64], [852, 66], [834, 71], [818, 82], [808, 102], [802, 128], [800, 160]] },
  { id: 'center', points: [[882, 160], [800, 160], [722, 160]] },
  { id: 'south', points: [[882, 256], [852, 254], [834, 249], [818, 238], [808, 218], [802, 192], [800, 160]] },
];

const roads = [
  { id: 'dornfeld-main', kind: 'dirt', width: 7, points: [[882, 160], [846, 157], [812, 163], [780, 159], [750, 162], [722, 160]] },
  { id: 'dornfeld-north-track', kind: 'dirt', width: 4, points: [[882, 64], [852, 67], [834, 72], [819, 83], [809, 103], [803, 128], [800, 150]] },
  { id: 'dornfeld-south-track', kind: 'dirt', width: 4, points: [[882, 256], [852, 253], [834, 248], [819, 237], [809, 217], [803, 192], [800, 170]] },
  // The farm road makes the crossroads: windmill hill to farmyard over the post.
  { id: 'dornfeld-farm-road', kind: 'dirt', width: 3, points: [[763, 93], [772, 104], [784, 118], [797, 130], [798, 150], [797, 174], [793, 205], [784, 226]] },
];

// ----------------------------------------------------------------- ground

/** 1 inside `flat` metres of (cx, cz), a smooth fall to 0 at `r`. */
const mound = (x, z, cx, cz, flat, r) => 1 - smoothstep(flat, r, Math.hypot(x - cx, z - cz));

/** The Landwehr: z ranges of the bank; between them the lane gaps and two sally ports. */
const BANK = [[28, 58], [89, 110], [116, 147], [173, 204], [210, 231], [263, 292]];
const bankX = (z) => 830 + 3.5 * Math.sin(z / 34 + 0.6);
function bankAmount(z) {
  for (const [a, b] of BANK) if (z >= a && z <= b) return Math.min(1, (Math.min(z - a, b - z) + 1) / 4);
  return 0;
}

const laneDistance = (x, z) => Math.min(...lanes.map(l => nearPath(l.points, x + 0.5, z + 0.5).d));
const inSpawn = (x, z, pad) => line.spawns.some(s => x >= s.x - pad && x < s.x + s.w + pad && z >= s.z - pad && z < s.z + s.d + pad);

/** Drainage ditches of the east fields, 0..2 m deep, filled in where a lane crosses. */
function ditchDepth(x, z) {
  if (x < 838 || x > 881) return 0;
  const a = Math.abs(z - (114 + 4 * Math.sin(x / 13))), b = Math.abs(z - (206 + 4 * Math.sin(x / 11 + 1)));
  const d = Math.min(a, b);
  if (d > 4) return 0;
  return 2.2 * (1 - smoothstep(1, 3.8, d)) * smoothstep(838, 845, x) * smoothstep(8, 12, laneDistance(x, z));
}

/** Old shell craters in no man's land: [x, z, radius, depth]. */
const CRATERS = (() => {
  const rand = mulberry32(1187), out = [];
  for (let tries = 0; out.length < 17 && tries < 900; tries++) {
    const x = 841 + rand() * 36, z = 32 + rand() * 256, r = 3.6 + rand() * 3.4;
    if (inSpawn(x, z, r + 2) || laneDistance(x, z) < r + 5 || ditchDepth(Math.floor(x), Math.floor(z)) > 0) continue;
    if (out.some(([ox, oz, or]) => Math.hypot(ox - x, oz - z) < r + or + 1)) continue;
    out.push([x, z, r, Math.min(2.4, r * 0.4)]);
  }
  return out;
})();
function craterAt(x, z) {
  let dh = 0, scorch = 0;
  if (x < 830) return { dh, scorch };
  for (const [cx, cz, r, depth] of CRATERS) {
    const d = Math.hypot(x - cx, z - cz);
    if (d > r + 2.6) continue;
    if (d < r) dh += -depth * (1 - (d / r) ** 2);
    else dh += 0.9 * Math.sin(Math.PI * (d - r) / 2.6);
    scorch = Math.max(scorch, 1 - d / (r + 2.6));
  }
  return { dh, scorch };
}

function natural(x, z, base) {
  let h = base + 0.8 + 1.5 * fbm(x / 58, z / 58, 3, 101) + 0.6 * fbm(x / 17, z / 17, 2, 102);
  h += 1.7 * (1 - smoothstep(772, 868, x)); // the fields fall toward the enemy
  h += 9 * mound(x, z, 760, 80, 8, 31); // windmill hill
  h += 3.6 * mound(x, z, 770, 252, 26, 50); // farmstead rise
  h += 2.2 * bump(x, z, 800, 160, 48); // crossroads
  return h;
}

// Pads and spawn rectangles lie level with the ground at their centre.
const baseAt = (x, z) => 30 + 2 * fbm(x / 96, z / 96, 3, 11);
const LEVEL = [
  ...line.vehiclePads.map(p => ({ x: p.x, z: p.z, flat: p.type === 'helicopter' ? 10 : 6.5, r: p.type === 'helicopter' ? 17 : 12 })),
  ...line.spawns.map(s => ({ x: s.x + s.w / 2, z: s.z + s.d / 2, flat: 15, r: 25 })),
  { x: 797, z: 100, flat: 12, r: 19 }, // open build ground north of the post (also the capture tools' test field)
].map(p => ({ ...p, h: Math.round(natural(p.x, p.z, baseAt(p.x, p.z))) }));

function height(x, z, base) {
  let h = natural(x, z, base);
  for (const p of LEVEL) {
    const w = mound(x + 0.5, z + 0.5, p.x, p.z, p.flat, p.r);
    if (w > 0) h += (p.h - h) * w;
  }
  const amount = bankAmount(z);
  if (amount > 0) {
    const u = x + 0.5 - bankX(z);
    if (u <= 0.6 && u > -8) h += 3.2 * amount * (u >= -1.6 ? 1 : (u + 8) / 6.4);
    else if (u > 1.5 && u < 8.5) h -= 1.6 * amount * Math.sin(Math.PI * (u - 1.5) / 7); // the ditch before it
  }
  return h - ditchDepth(x, z) + craterAt(x, z).dh;
}

// Fields: patches of about 30 x 36 m with wandering borders, each with its crop and furrow
// direction. Ground materials only: these cover acres and stay anchors for the structures.
function surface(x, z) {
  const n = fbm(x / 11, z / 11, 2, 12);
  if (Math.hypot(x - 800, z - 160) < 15 + 4 * n) return n > 0.15 ? B.GRAVEL : B.DIRT;
  if (x > 748 && x < 798 && z > 226 && z < 279 && Math.hypot((x - 772) / 27, (z - 252) / 28) < 1 + 0.25 * n) return n > 0.05 ? B.GRAVEL : B.DIRT;
  if (ditchDepth(x, z) > 1.1) return B.MUD;
  const { scorch } = craterAt(x, z);
  if (scorch > 0.42 + 0.3 * n) return B.SCORCHED_EARTH;
  if (scorch > 0.16 + 0.2 * n) return B.DIRT;
  if (mound(x, z, 760, 80, 8, 31) > 0.12) return n > 0.22 ? B.DRY_GRASS : n < -0.3 ? B.GRASS : B.MEADOW;
  if (bankAmount(z) > 0 && Math.abs(x - bankX(z)) < 10) return n > 0.2 ? B.DRY_GRASS : B.GRASS;
  const wx = x + 11 * fbm(x / 43, z / 43, 2, 17), wz = z + 11 * fbm(x / 39, z / 39, 2, 19);
  const px = Math.floor((wx - 716) / 30), pz = Math.floor((wz - 4) / 36);
  const r = hash2i(px, pz, 11), turn = hash2i(px, pz, 13);
  const row = Math.floor(turn < 0.4 ? wx : turn < 0.8 ? wz : (wx + wz) * 0.7);
  if (r < 0.3) return (row & 3) === 0 ? B.DRY_GRASS : B.FIELD_WHEAT; // standing wheat
  if (r < 0.48) return (row & 3) < 2 ? B.SAND : B.DRY_GRASS; // stubble
  if (r < 0.8) return n > 0.28 ? B.DRY_GRASS : n < -0.22 ? B.GRASS : B.MEADOW; // pasture
  return (row & 1) ? B.DIRT : B.MUD; // ploughed
}

// -------------------------------------------------------------- set pieces

function setPieces(api) {
  /** No lane, pad, spawn or deploy point within r: tall props there would lose their lower half to the guard. */
  const clearOf = (x, z, r) => {
    if (laneDistance(x, z) < 7.5 + r) return false;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (api.isReserved(x + dx, z + dz)) return false;
    return true;
  };
  const sound = (x, z) => B.isSolidBlock(api.get(x, api.heightAt(x, z), z));
  const relief = (x0, z0, x1, z1) => {
    let lo = Infinity, hi = -Infinity;
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const g = api.heightAt(x, z);
      lo = Math.min(lo, g); hi = Math.max(hi, g);
    }
    return { lo, hi };
  };
  const plinth = (x0, z0, x1, z1, y, id) => {
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (api.heightAt(x, z) < y - 1) api.box(x, api.floorY(x, z), z, x, y - 1, z, id);
  };
  /** Cells of a polyline, once each. */
  const walk = (points, fn) => {
    const seen = new Set();
    let s = 0;
    for (let k = 1; k < points.length; k++) {
      const [ax, az] = points[k - 1], [bx, bz] = points[k], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
      for (let j = 0; j <= n; j++) {
        const x = Math.round(ax + (bx - ax) * j / n), z = Math.round(az + (bz - az) * j / n), key = z * 4096 + x;
        if (seen.has(key)) continue;
        seen.add(key);
        fn(x, z, s++);
      }
    }
  };
  const open = (x, z) => !api.isLane(x, z) && !api.isReserved(x, z) && api.kindAt(x, z) === 0 && sound(x, z);
  /** A shell hit: opens a building from `yMin` up, whole columns at a time, so nothing hangs. */
  const breach = (cx, cz, r, yMin, yMax, seed) => {
    for (let z = cz - r; z <= cz + r; z++) for (let x = cx - r; x <= cx + r; x++) {
      const d = Math.hypot(x - cx, z - cz) / r;
      if (d > 1) continue;
      const from = Math.round(yMin + (yMax - yMin) * d * d + 2 * hash2i(x, z, seed));
      for (let y = from; y <= yMax + 12; y++) api.set(x, y, z, B.AIR);
    }
  };

  const poplar = (x, z, h = 12) => {
    if (!clearOf(x, z, 2) || !sound(x, z)) return;
    const y = api.floorY(x, z);
    api.box(x, y, z, x, y + h - 3, z, B.WOOD);
    for (let k = 2; k <= h; k++) {
      const r = k < 4 || k > h - 3 ? 1 : 1.5;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (dx * dx + dz * dz > r * r || (!dx && !dz && k <= h - 3)) continue;
        api.set(x + dx, y + k, z + dz, B.LEAVES);
      }
    }
  };
  const apple = (x, z, seed) => {
    if (!clearOf(x, z, 2) || !open(x, z)) return;
    const y = api.floorY(x, z), t = hash2i(x, z, seed) < 0.4 ? 1 : 0;
    api.box(x, y, z, x, y + 3 + t, z, B.WOOD);
    for (let dy = -1; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      if (dx * dx + dz * dz + dy * dy * 1.8 > 5.6 || (!dx && !dz && dy <= 0)) continue;
      api.set(x + dx, y + 3 + t + dy, z + dz, B.LEAVES);
    }
  };
  const linden = (x, z) => {
    const { hi } = relief(x, z, x + 1, z + 1), y = hi + 1;
    plinth(x, z, x + 1, z + 1, y, B.WOOD);
    api.box(x, y, z, x + 1, y + 9, z + 1, B.WOOD);
    api.box(x - 2, y + 7, z, x + 3, y + 8, z + 1, B.WOOD);
    api.box(x, y + 7, z - 2, x + 1, y + 8, z + 3, B.WOOD);
    for (let dy = -2; dy <= 3; dy++) for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
      const q = (dx / 4.1) ** 2 + (dz / 4.1) ** 2 + (dy / 3.3) ** 2;
      if (q > 1 + 0.2 * (hash2i(x + dx, z + dz + dy * 7, 5) - 0.5)) continue;
      if (Math.abs(dx) + Math.abs(dz) > (dy < 0 ? 3 : 4)) continue;
      const px = x + dx + (dx < 0 ? 0 : 1), pz = z + dz + (dz < 0 ? 0 : 1);
      if (api.get(px, y + 9 + dy, pz) === B.AIR) api.set(px, y + 9 + dy, pz, B.LEAVES);
    }
  };
  /** Heuschober: a rounded cone of hay around a pole. */
  const haycock = (x, z) => {
    if (!clearOf(x, z, 3)) return;
    const y = api.floorY(x, z);
    [2.6, 2.5, 2.1, 1.6, 1.1].forEach((r, k) => {
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
        if (Math.hypot(dx, dz) > r) continue;
        const from = k ? y + k : api.floorY(x + dx, z + dz);
        for (let yy = Math.min(from, y + k); yy <= y + k; yy++) api.set(x + dx, yy, z + dz, hash2i(x + dx, z + dz + yy, 9) < 0.3 ? B.FIELD_WHEAT : B.BAILEY_STRAW);
      }
    });
    api.box(x, y + 5, z, x, y + 6, z, B.TIMBER);
  };
  /** A low rounded bush. */
  const bush = (x, z, rand) => {
    if (!clearOf(x, z, 2)) return;
    const r = 1.2 + rand() * 0.9;
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const d = Math.hypot(dx, dz);
      if (d > r || !sound(x + dx, z + dz)) continue;
      const y = api.floorY(x + dx, z + dz);
      api.box(x + dx, y, z + dz, x + dx, y + (d < r - 0.9 ? 1 : 0), z + dz, B.LEAVES);
    }
  };
  /** The village sign on the high road. */
  const villageSign = () => {
    const y = VILLAGE_SIGN.y;
    for (const x of [738, 743]) api.box(x, api.floorY(x, 168), 168, x, y - 1, 168, B.TIMBER);
    api.box(738, y, 168, 743, y + 1, 168, B.BUS_YELLOW);
  };
  /** A rolled bale or two, hip-high cover. */
  const bales = (x, z, rand) => {
    if (!clearOf(x, z, 2)) return;
    const alongX = rand() < 0.5, n = 1 + (rand() * 2 | 0);
    for (let b = 0; b < n; b++) {
      const ox = x + (alongX ? 0 : b * 3), oz = z + (alongX ? b * 3 : 0);
      const [w, d] = alongX ? [3, 2] : [2, 3], { hi } = relief(ox, oz, ox + w - 1, oz + d - 1);
      plinth(ox, oz, ox + w - 1, oz + d - 1, hi + 1, B.BAILEY_STRAW);
      api.box(ox, hi + 1, oz, ox + w - 1, hi + 1, oz + d - 1, B.BAILEY_STRAW);
      if (b === 0 && rand() < 0.45) api.box(ox, hi + 2, oz, ox + (alongX ? 2 : 0), hi + 2, oz + (alongX ? 0 : 2), B.FIELD_WHEAT);
    }
  };
  const fence = (points) => walk(points, (x, z, s) => {
    if (!open(x, z) || hash2i(x, z, 23) < 0.1) return;
    const y = api.floorY(x, z);
    api.box(x, y, z, x, y + (s % 3 ? 0 : 1), z, s % 3 ? B.PLANK : B.TIMBER);
  });
  const sandbags = (points) => walk(points, (x, z, s) => {
    if (!open(x, z)) return;
    const y = api.floorY(x, z);
    api.set(x, y, z, B.SAND);
    if (s % 4 === 0) api.set(x, y + 1, z, B.SAND);
  });
  const pole = (x, z, alongX) => {
    if (!clearOf(x, z, 1) || !sound(x, z)) return;
    const y = api.floorY(x, z);
    api.box(x, y, z, x, y + 7, z, B.TIMBER);
    api.box(x - (alongX ? 1 : 0), y + 7, z - (alongX ? 0 : 1), x + (alongX ? 1 : 0), y + 7, z + (alongX ? 0 : 1), B.TIMBER);
  };

  // --- the chapel at the crossroads: tower standing, choir shot open
  const chapel = () => {
    const { hi } = relief(778, 131, 793, 141), y = hi + 1;
    plinth(778, 134, 782, 138, y, B.COBBLE_WALL);
    plinth(784, 131, 793, 141, y, B.COBBLE_WALL);
    // The nave stands a metre off the tower, so a cut tower falls on its own.
    for (let z = 131; z <= 141; z++) for (let x = 784; x <= 793; x++) {
      const edge = x === 784 || x === 793 || z === 131 || z === 141;
      if (x === 788 && !edge) {
        // Chancel arch: carries the broken end of the roof.
        api.set(x, y - 1, z, B.MC_COBBLE);
        api.box(x, Math.abs(z - 136) <= 2 ? y + 4 : y, z, x, y + 5, z, B.WHITE_PLASTER);
        continue;
      }
      if (!edge) {
        api.set(x, y - 1, z, hash2i(x, z, 3) < 0.25 ? B.GRAVEL : B.MC_COBBLE);
        if (x >= 789 && hash2i(x, z, 4) < 0.45) api.box(x, y, z, x, y + (hash2i(x, z, 6) < 0.3 ? 1 : 0), z, hash2i(x, z, 7) < 0.4 ? B.TERRACOTTA_ROOF : B.COBBLE_WALL);
        else if (x < 788 && x > 784 && x % 2 && z !== 136) api.set(x, y, z, B.PLANK);
        continue;
      }
      const top = x < 789 ? y + 6 : y + 1 + Math.round(4 * hash2i(x >> 1, z >> 1, 8));
      for (let yy = y; yy < top; yy++) {
        const window = x === 786 && yy >= y + 2 && yy <= y + 4;
        api.set(x, yy, z, window ? B.AIR : yy === y ? B.COBBLE_WALL : B.WHITE_PLASTER);
      }
    }
    api.clear(786, y, 141, 787, y + 2, 141);
    for (let k = 0; k < 6; k++) {
      const a0 = 131 + k, a1 = 141 - k;
      for (let x = 784; x <= 788; x++) {
        if (x === 787 && k > 2 && hash2i(x, k, 10) < 0.5) continue;
        for (const v of [a0, a1, Math.min(a0 + 1, a1), Math.max(a1 - 1, a0)]) api.set(x, y + 6 + k, v, B.TERRACOTTA_ROOF);
        if (x === 784 || x === 788) api.box(x, y + 6 + k, a0, x, y + 6 + k, a1, B.WHITE_PLASTER);
      }
    }
    // Tower: belfry openings, a bell and a slate spire with a cross.
    for (let z = 134; z <= 138; z++) for (let x = 778; x <= 782; x++) {
      if (x > 778 && x < 782 && z > 134 && z < 138) continue;
      for (let yy = y; yy <= y + 17; yy++) {
        const mid = x === 780 || z === 136;
        const open_ = mid && ((yy >= y + 13 && yy <= y + 15) || yy === y + 8);
        api.set(x, yy, z, open_ ? B.AIR : yy === y + 11 || yy === y + 17 ? B.BRICK : B.COBBLE_WALL);
      }
    }
    api.clear(780, y, 138, 780, y + 1, 138);
    api.box(779, y + 11, 135, 781, y + 11, 137, B.PLANK);
    api.box(779, y + 16, 136, 781, y + 16, 136, B.METAL);
    api.box(780, y + 14, 136, 780, y + 15, 136, B.METAL);
    api.roofPyramid(777, y + 18, 133, 7, B.ROOF);
    api.box(780, y + 22, 136, 780, y + 25, 136, B.METAL);
    api.box(780, y + 24, 135, 780, y + 24, 137, B.METAL);
    // Churchyard: headstones and a low wall toward the road.
    for (let x = 777; x <= 792; x += 3) for (const z of [144, 147]) {
      if (open(x, z) && hash2i(x, z, 12) < 0.75) api.box(x, api.floorY(x, z), z, x, api.floorY(x, z) + (hash2i(x, z, 14) < 0.35 ? 1 : 0), z, B.STONE);
    }
    api.wall([[775, 143], [775, 150], [792, 150]], { h: 1, id: B.COBBLE_WALL, gapEvery: 8 });
    linden(784, 127);
  };

  // --- windmill on the north hill
  const windmill = () => {
    const cx = 760, cz = 80, { hi } = relief(cx - 4, cz - 4, cx + 4, cz + 4), y = hi + 1;
    for (let z = cz - 4; z <= cz + 4; z++) for (let x = cx - 4; x <= cx + 4; x++) {
      if (Math.hypot(x - cx, z - cz) <= 4.5) plinth(x, z, x, z, y, B.COBBLE_WALL);
    }
    for (let k = 0; k <= 14; k++) {
      const r = k < 6 ? 4.1 : k < 11 ? 3.5 : 3.0;
      api.cylinder(cx, cz, r, y + k, y + k, k < 3 ? B.COBBLE_WALL : B.WHITE_PLASTER, { hollow: k !== 6 && k !== 11 && k !== 14 });
      if (k === 6) api.cylinder(cx, cz, r, y + k, y + k, B.TIMBER, { hollow: true });
    }
    api.clear(cx - 4, y, cz, cx - 3, y + 2, cz);
    for (const [dx, dz, k] of [[4, 0, 3], [0, 4, 3], [0, -4, 3], [0, 3, 8], [0, -3, 8], [-3, 0, 9]]) api.set(cx + dx, y + k, cz + dz, B.AIR);
    api.roofPyramid(cx - 3, y + 15, cz - 3, 7, B.ROOF);
    // Sails face east; the arms are steel, the cloth lies on or beside them.
    const hx = cx + 5, hy = y + 12;
    api.box(cx + 3, hy, cz, hx, hy, cz, B.METAL);
    api.box(hx, hy + 1, cz, hx, hy + 9, cz, B.METAL);
    api.box(hx, hy + 3, cz + 1, hx, hy + 9, cz + 2, B.PLANK);
    api.box(hx, hy, cz - 7, hx, hy, cz - 1, B.METAL);
    api.box(hx, hy + 1, cz - 7, hx, hy + 2, cz - 3, B.PLANK);
    api.box(hx, hy, cz + 1, hx, hy, cz + 7, B.METAL);
    api.box(hx, hy + 1, cz + 4, hx, hy + 2, cz + 7, B.PLANK);
    api.box(hx, hy - 7, cz, hx, hy - 1, cz, B.METAL);
    // Breastwork on the brow of the hill, toward the enemy and the north lane.
    for (const [a0, a1] of [[-1.25, -0.55], [-0.3, 0.45], [0.7, 1.4]]) {
      const pts = [];
      for (let a = a0; a <= a1 + 0.01; a += 0.12) pts.push([cx + Math.cos(a) * 17, cz + Math.sin(a) * 17]);
      api.wall(pts, { h: 1, id: B.COBBLE_WALL });
    }
    sandbags([[774, 94], [771, 98], [766, 100]]);
  };

  // --- the farmstead on the south rise
  const farm = () => {
    const barn = api.house(752, 229, 19, 11, { floors: 2, wall: B.TIMBER, roof: B.ROOF, door: 'e', ruin: 0.18 });
    api.clear(770, barn.y, 232, 770, barn.y + 3, 236);
    // Farmhouse, two floors, its north-east corner shot away.
    const home = api.house(752, 263, 15, 11, { floors: 2, wall: B.WHITE_PLASTER, roof: B.TERRACOTTA_ROOF, door: 'n', ruin: 0.12 });
    breach(766, 263, 6, home.y + 1, home.eave + 2, 31);
    api.box(753, relief(753, 274, 754, 275).lo + 1, 274, 754, home.eave + 9, 275, B.BRICK);
    // Silos: the tall concrete one is the landmark of the south flank.
    const silo = (cx, cz, r, h, id, band, cap) => {
      const s = relief(cx - r, cz - r, cx + r, cz + r), y = s.hi + 1;
      for (let z = cz - r; z <= cz + r; z++) for (let x = cx - r; x <= cx + r; x++) {
        if (Math.hypot(x - cx, z - cz) <= r + 0.3) plinth(x, z, x, z, y, B.CONCRETE);
      }
      api.cylinder(cx, cz, r, y, y + h, id, { hollow: true });
      for (let k = 4; k < h; k += 5) api.cylinder(cx, cz, r, y + k, y + k, band, { hollow: true });
      api.disc(cx, cz, r, y + h, cap);
      api.dome(cx, y + h, cz, r, cap);
      api.clear(cx - r, y, cz, cx - r + 1, y + 2, cz);
      return y + h;
    };
    const top = silo(786, 240, 4, 21, B.CONCRETE, B.RUST, B.METAL);
    api.box(786, top + 4, 240, 786, top + 7, 240, B.METAL);
    api.set(786, top + 8, 240, B.MC_GLOWSTONE);
    silo(793, 253, 3, 13, B.CORRUGATED_STEEL, B.METAL, B.ROOF);
    // Hay mow: climbable in 1 m steps, a perch over the yard wall.
    const m = relief(775, 264, 785, 274);
    for (let k = 0; k < 4; k++) {
      for (let z = 264 + k; z <= 274 - k; z++) for (let x = 775 + k; x <= 785 - k; x++) {
        api.box(x, k ? m.hi + 1 + k : api.floorY(x, z), z, x, m.hi + 1 + k, z, hash2i(x, z + k, 27) < 0.25 ? B.FIELD_WHEAT : B.BAILEY_STRAW);
      }
    }
    // Yard wall, open to the north and with gaps to the east.
    api.ruinWall([[799, 228], [799, 244]], { h: 3, seed: 41, id: B.COBBLE_WALL });
    api.ruinWall([[799, 250], [799, 266], [797, 279], [786, 281]], { h: 3, seed: 43, id: B.COBBLE_WALL });
    api.wall([[751, 222], [762, 222]], { h: 2, id: B.COBBLE_WALL });
    api.wall([[776, 222], [790, 222]], { h: 2, id: B.COBBLE_WALL, gapEvery: 9 });
    // Hay wagon in the yard.
    const wy = relief(776, 250, 781, 252).hi + 1;
    plinth(776, 250, 781, 252, wy, B.SOOT_BRICK);
    api.box(776, wy, 250, 781, wy, 252, B.PLANK);
    api.box(777, wy + 1, 250, 780, wy + 1, 252, B.BAILEY_STRAW);
    api.box(778, wy + 2, 251, 779, wy + 2, 251, B.FIELD_WHEAT);
    for (let z = 254; z <= 282; z += 6) for (let x = 729; x <= 747; x += 6) apple(x + (hash2i(x, z, 51) < 0.5 ? 0 : 1), z, 53);
    fence([[725, 250], [749, 250], [749, 287], [727, 288]]);
  };

  // --- the Landwehr: thorn hedge on the crest, two hunting stands behind it
  const landwehr = () => {
    for (let z = 28; z <= 292; z++) {
      const amount = bankAmount(z);
      if (amount <= 0) continue;
      const bx = bankX(z);
      for (let x = Math.floor(bx - 3); x <= Math.floor(bx + 1); x++) {
        if (api.heightAt(x, z) > api.heightAt(Math.floor(bx + 3), z) + 1) api.paintTop(x, z, hash2i(x, z, 61) < 0.3 ? B.DRY_GRASS : B.GRASS);
      }
      if (amount < 0.75) continue;
      const hx = Math.floor(bx);
      if (!open(hx, z) && api.kindAt(hx, z) !== 4) continue;
      if (api.isLane(hx, z) || !sound(hx, z)) continue;
      const y = api.floorY(hx, z);
      if (z % 19 === 7 && clearOf(hx, z, 2)) {
        api.box(hx, y, z, hx, y + 3, z, B.WOOD);
        api.box(hx, y + 3, z - 1, hx, y + 4, z - 1, B.WOOD);
        api.box(hx, y + 2, z + 1, hx, y + 3, z + 1, B.WOOD);
      } else if (hash2i(z >> 1, 3, 63) < 0.62) api.set(hx, y, z, B.LEAVES);
    }
    for (const zc of [98, 216]) {
      const x0 = Math.floor(bankX(zc)) - 5, z0 = zc, { hi } = relief(x0, z0, x0 + 3, z0 + 3), py = hi + 4;
      for (const [x, z] of [[x0, z0], [x0 + 3, z0], [x0, z0 + 3], [x0 + 3, z0 + 3]]) api.box(x, api.floorY(x, z), z, x, py + 3, z, B.TIMBER);
      api.box(x0, py, z0, x0 + 3, py, z0 + 3, B.PLANK);
      api.box(x0 + 3, py + 1, z0 + 1, x0 + 3, py + 1, z0 + 2, B.PLANK);
      api.box(x0 + 1, py + 1, z0, x0 + 2, py + 1, z0, B.PLANK);
      api.box(x0 + 1, py + 1, z0 + 3, x0 + 2, py + 1, z0 + 3, B.PLANK);
      api.box(x0, py + 4, z0, x0 + 3, py + 4, z0 + 3, B.ROOF);
      for (let k = 1; k < 16; k++) {
        const x = x0 - k;
        if (py - k < api.floorY(x, z0 + 1) && py - k < api.floorY(x, z0 + 2)) break;
        for (const z of [z0 + 1, z0 + 2]) if (py - k >= api.floorY(x, z)) api.box(x, api.floorY(x, z), z, x, py - k, z, B.PLANK);
      }
    }
    // Sandbag shoulders beside the three lane gaps.
    for (const pts of [[[825, 53], [820, 57], [818, 62]], [[825, 93], [820, 92]], [[823, 146], [818, 148], [816, 151]], [[823, 175], [818, 173], [816, 169]], [[825, 228], [820, 228]], [[825, 267], [820, 263], [818, 259]]]) sandbags(pts);
  };

  chapel();
  windmill();
  farm();
  landwehr();
  villageSign();

  // Sandbag arcs round the post, open on the roads.
  for (const [a0, a1] of [[-0.95, -0.35], [0.35, 0.95], [1.9, 2.55], [-2.5, -1.95]]) {
    const pts = [];
    for (let a = a0; a <= a1 + 0.01; a += 0.08) pts.push([800.5 + Math.cos(a) * 15, 160.5 + Math.sin(a) * 15]);
    sandbags(pts);
  }
  // Signpost and wayside cross at the crossroads.
  for (const [x, z, h, arm] of [[811, 148, 4, 3], [789, 171, 5, 4]]) {
    if (!sound(x, z) || api.isReserved(x, z)) continue;
    const y = api.floorY(x, z);
    api.box(x, y, z, x, y + h - 1, z, B.TIMBER);
    api.box(x - 1, y + arm - 1, z, x + 1, y + arm - 1, z, B.TIMBER);
  }

  // Poplars along the high road, telegraph poles along the farm road.
  for (let x = 727; x <= 747; x += 10) for (const z of [149, 172]) poplar(x, z, 11 + (hash2i(x, z, 71) * 3 | 0));
  for (let x = 841; x <= 878; x += 12) for (const z of [148, 173]) { if (x < 860) poplar(x, z, 11 + (hash2i(x, z, 73) * 3 | 0)); }
  for (const [x, z] of [[777, 115], [787, 126], [793, 182], [790, 196], [786, 212]]) pole(x, z, true);
  // Chapel orchard on the foot of the hill.
  for (let z = 108; z <= 120; z += 6) for (let x = 751; x <= 781; x += 6) apple(x, z + (hash2i(x, z, 57) < 0.5 ? 0 : 1), 59);

  // Hedgerows on the field borders: they run with the view, not across it.
  for (const [seed, pts] of [
    [801, [[839, 94], [850, 91], [862, 95], [880, 90]]], [802, [[840, 137], [852, 133], [868, 137], [881, 135]]],
    [803, [[840, 184], [854, 188], [868, 183], [881, 187]]], [804, [[842, 229], [856, 233], [880, 228]]],
    [805, [[842, 36], [858, 41], [880, 37]]], [806, [[845, 281], [860, 286], [880, 283]]],
    [807, [[724, 104], [738, 108], [750, 101]]], [808, [[724, 214], [738, 220], [748, 213]]],
    [809, [[786, 48], [800, 52], [818, 45]]], [810, [[724, 52], [740, 57], [752, 50]]],
  ]) api.hedge(pts, { seed });

  // Pasture fences behind the bank.
  fence([[806, 272], [824, 268], [826, 289], [805, 291], [806, 272]]);
  fence([[791, 34], [822, 32], [824, 41]]);
  fence([[726, 66], [746, 63], [748, 45]]);

  // Haycocks, bales and field stones: cover for both sides, sparse on the open build ground.
  api.scatter(11, 81, (x, z) => haycock(x, z), { x0: 838, z0: 34, x1: 862, z1: 288, pad: 3 });
  api.scatter(7, 82, (x, z) => haycock(x, z), { x0: 724, z0: 34, x1: 756, z1: 290, pad: 3 });
  api.scatter(6, 83, bales, { x0: 808, z0: 34, x1: 824, z1: 84, pad: 4 });
  api.scatter(8, 91, bales, { x0: 806, z0: 116, x1: 824, z1: 284, pad: 4 });
  api.scatter(12, 84, bales, { x0: 840, z0: 34, x1: 862, z1: 290, pad: 4 });
  api.scatter(8, 85, bales, { x0: 726, z0: 40, x1: 790, z1: 222, pad: 4 });
  api.scatter(14, 86, (x, z, rand) => { if (clearOf(x, z, 3) && !(x > 780 && x < 812 && z > 84 && z < 115)) api.rock(x, z, 1.5 + rand() * 1.3, { id: rand() < 0.5 ? B.MC_COBBLE : B.STONE }); },
    { x0: 726, z0: 30, x1: 878, z1: 292, pad: 3 });

  // Trees: copses on the flanks, pines under the ridges, a few burnt ones in no man's land.
  api.scatter(16, 87, (x, z, rand) => { if (clearOf(x, z, 3)) api.tree(x, z, { kind: rand() < 0.3 ? 'birch' : 'oak', h: 5 + (rand() * 3 | 0), seed: x * 7 + z }); },
    { x0: 724, z0: 34, x1: 758, z1: 290, pad: 3 });
  api.scatter(22, 88, (x, z, rand) => { if (clearOf(x, z, 3)) api.tree(x, z, { kind: 'pine', h: 7 + (rand() * 4 | 0), seed: x * 5 + z }); },
    { x0: 724, z0: 24, x1: 878, z1: 38, pad: 2 });
  api.scatter(22, 89, (x, z, rand) => { if (clearOf(x, z, 3)) api.tree(x, z, { kind: 'pine', h: 7 + (rand() * 4 | 0), seed: x * 3 + z }); },
    { x0: 724, z0: 283, x1: 878, z1: 296, pad: 2 });
  api.scatter(14, 90, (x, z, rand) => { if (clearOf(x, z, 2)) api.tree(x, z, { kind: 'dead', h: 3 + (rand() * 3 | 0), seed: x + z }); },
    { x0: 842, z0: 42, x1: 862, z1: 280, pad: 2 });

  api.scatter(34, 92, bush, { x0: 836, z0: 32, x1: 880, z1: 290, pad: 2 });
  api.scatter(18, 93, bush, { x0: 724, z0: 30, x1: 780, z1: 292, pad: 2 });

  // Wrecks: a tank in the north fields, a truck in the south, a tractor by the high road.
  api.wreck(853, 126, { type: 'tank', along: 'x' });
  api.wreck(842, 219, { type: 'truck', along: 'z' });
  const ty = relief(851, 176, 856, 178).hi + 1;
  plinth(851, 176, 856, 178, ty, B.SOOT_BRICK);
  api.box(851, ty, 176, 856, ty, 178, B.SOOT_BRICK);
  api.box(852, ty + 1, 177, 856, ty + 1, 177, B.RUST);
  api.box(851, ty + 1, 176, 852, ty + 2, 178, B.RUST);
  api.box(855, ty + 2, 177, 855, ty + 3, 177, B.METAL);
}

// Board of the village sign: the lower voxel row (the terrain under it is this sector's own).
const VILLAGE_SIGN = { y: 36 };

export default {
  id: 'dornfeld',
  bounds,
  line,
  lanes,
  roads,
  bridges: [],
  landmarks: [
    { id: 'dornfeld-chapel', kind: 'ruin', x: 780, z: 136, rise: 26 },
    { id: 'dornfeld-windmill', kind: 'mill', x: 760, z: 80, rise: 22 },
    { id: 'dornfeld-silo', kind: 'silo', x: 786, z: 240, rise: 30 },
  ],
  dressing: [
    { id: 'dornfeld-wreck-tank', type: 'tank', x: 853, z: 126, rise: 4 },
    { id: 'dornfeld-wreck-truck', type: 'truck', x: 842, z: 219, rise: 4 },
  ],
  signs: [
    ['DORNFELD', 'LINE 1', 741, VILLAGE_SIGN.y + 1, 168, 6, 2, '-z'],
    ['DORNFELD', 'LINE 1', 741, VILLAGE_SIGN.y + 1, 169, 6, 2, '+z'],
  ],
  height,
  /** The enemy face of the Landwehr stays a revetted step. */
  cliffs(x, z) {
    if (bankAmount(z) <= 0) return false;
    const u = x + 0.5 - bankX(z);
    return u > -2.5 && u < 2.5;
  },
  rock(x, y, z) {
    if (x < 815 || x > 845 || z < 26 || z > 294 || Math.abs(x - bankX(z)) > 5) return undefined;
    return hash2i(x + y * 5, z, 67) < 0.35 ? B.STONE : B.MC_COBBLE;
  },
  surface,
  paint: setPieces,
};
