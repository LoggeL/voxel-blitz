// KALKBRUCH, line 2: a limestone quarry. Stratified benches step up into both
// rims in the west (crane and office north, crusher plant and silos south). In
// the east a rock ridge closes the pit; it is cut by the haul road (north) and
// by two narrows. The ridge tops and the bench edges are firing positions,
// reached by ramps and by the switchback on the central rock (the Altar), and a
// conveyor gallery crosses the south narrows. See paint.js for the contract.
import * as B from '../../blocks.js';
import { clamp, fbm, hash2i, inRect, nearPath, YAW_EAST } from '../util.js';

const bounds = { x0: 562, x1: 722 };

/** Level of the pit floor before noise. */
const FLOOR = 31;

/**
 * Rock masses: a polygon whose edge wobbles with noise, `top` is its plateau.
 * Within `ledge` metres of the edge the face steps down by `drop`, so a tall
 * face reads as two benches. `talus` piles scree against the foot.
 */
const MASSES = [
  // North-west: three benches up into the rim.
  { top: 47, ledge: 2.6, drop: 3, wob: 2.2, seed: 221, pts: [[566, 8], [668, 8], [676, 26], [660, 34], [628, 37], [598, 32], [566, 36]] },
  { top: 41, ledge: 2.2, drop: 2, wob: 1.9, seed: 222, talus: true, pts: [[580, 39], [600, 35], [640, 37], [654, 44], [651, 64], [632, 73], [582, 76], [577, 70], [577, 50]] },
  { top: 36, ledge: 0, drop: 0, wob: 1.5, seed: 223, talus: true, pts: [[577, 73], [630, 72], [640, 80], [640, 97], [632, 105], [596, 106], [575, 102], [573, 84]] },
  // Shoulder north of the haul road.
  { top: 46, ledge: 2.6, drop: 4, wob: 1.8, seed: 224, talus: true, pts: [[660, 6], [736, 6], [736, 27], [708, 33], [694, 34], [676, 32], [664, 25]] },
  // The ridge: north spur, the Altar between the narrows, south spur.
  { top: 42, ledge: 2.2, drop: 4, wob: 1.6, seed: 225, talus: true, pts: [[678, 75], [688, 72], [696, 75], [699, 84], [698, 100], [693, 109], [681, 110], [677, 100]] },
  { top: 45, ledge: 2.4, drop: 4, wob: 1.6, seed: 226, talus: true, pts: [[678, 136], [687, 134], [695, 143], [699, 158], [699, 182], [697, 198], [690, 204], [683, 203], [678, 196]] },
  { top: 42, ledge: 2.2, drop: 4, wob: 1.6, seed: 227, talus: true, pts: [[678, 228], [690, 228], [696, 240], [698, 262], [700, 284], [694, 312], [678, 312], [676, 262]] },
  // South-west: three benches up into the rim.
  { top: 37, ledge: 0, drop: 0, wob: 1.5, seed: 228, talus: true, pts: [[590, 225], [640, 223], [652, 229], [652, 247], [640, 254], [600, 254], [588, 245]] },
  { top: 43, ledge: 2.2, drop: 2, wob: 1.8, seed: 229, talus: true, pts: [[580, 252], [600, 250], [654, 251], [665, 261], [665, 279], [640, 282], [578, 282], [576, 266]] },
  { top: 49, ledge: 2.6, drop: 3, wob: 2.2, seed: 230, pts: [[566, 279], [672, 281], [674, 316], [566, 316]] },
].map(m => ({
  ...m,
  box: {
    x0: Math.min(...m.pts.map(p => p[0])) - 8, x1: Math.max(...m.pts.map(p => p[0])) + 8,
    z0: Math.min(...m.pts.map(p => p[1])) - 8, z1: Math.max(...m.pts.map(p => p[1])) + 8,
  },
}));

/** Flat footings under the buildings on the benches. */
const PADS = [
  { x0: 596, x1: 616, z0: 230, z1: 247, top: 37 },  // crusher house
  { x0: 619, x1: 628, z0: 231, z1: 241, top: 37 },  // screening tower
  { x0: 605, x1: 634, z0: 257, z1: 268, top: 43 },  // silos
  { x0: 596, x1: 602, z0: 48, z1: 54, top: 41 },    // crane footing
  { x0: 618, x1: 633, z0: 45, z1: 56, top: 41 },    // site office
  { x0: 605, x1: 620, z0: 23, z1: 32, top: 47 },    // workers' shed
];

/** The same path with a level landing either side of every bend, so the inside of a turn has no step. */
function withLandings(points, land = 4) {
  const out = [points[0]];
  for (let k = 1; k < points.length - 1; k++) {
    const [ax, az] = points[k - 1], [x, z, h] = points[k], [bx, bz] = points[k + 1];
    const la = Math.hypot(x - ax, z - az), lb = Math.hypot(bx - x, bz - z);
    const ta = Math.min(land, la / 2) / la, tb = Math.min(land, lb / 2) / lb;
    out.push([x + (ax - x) * ta, z + (az - z) * ta, h], [x, z, h], [x + (bx - x) * tb, z + (bz - z) * tb, h]);
  }
  out.push(points.at(-1));
  return out;
}

/** Ramps, [x, z, top voxel y]; they cut into the masses and bank up from the floor. */
const RAMPS = [
  { half: 3.2, pts: [[579, 112, 31], [603, 112, 36], [603, 101, 36]] },           // floor to north bench
  { half: 3.2, pts: [[582, 98, 36], [582, 78, 41], [582, 69, 41]] },              // north bench to office bench
  { half: 3, pts: [[647, 63, 41], [647, 42, 47], [644, 28, 47]] },                // office bench to north rim
  { half: 3.3, pts: [[673, 114, 31], [673, 106, 32], [673, 84, 42], [685, 82, 42]] }, // north spur
  // The Altar: a switchback with two legs stacked against its west face.
  { half: 3.55, pts: [[673, 199, 31], [673, 151, 39], [680, 151, 39], [680, 186, 45], [690, 190, 45]] },
  { half: 3.3, pts: [[673, 225, 31], [673, 233, 32], [673, 255, 42], [686, 258, 42]] }, // south spur
  { half: 3.2, pts: [[569, 232, 31], [592, 232, 37], [599, 237, 37]] },           // floor to crusher bench
  { half: 2.8, pts: [[617, 219, 31], [636, 219, 37], [636, 229, 37]] },           // pit to crusher bench
  { half: 3, pts: [[646, 230, 37], [646, 254, 43], [644, 264, 43]] },             // crusher bench to silos
  { half: 3, pts: [[580, 262, 43], [580, 284, 49], [580, 291, 49]] },             // silos to south rim
].map(r => {
  const pts = withLandings(r.pts);
  return {
    half: r.half, pts,
    box: {
      x0: Math.min(...pts.map(p => p[0])) - r.half - 1, x1: Math.max(...pts.map(p => p[0])) + r.half + 1,
      z0: Math.min(...pts.map(p => p[1])) - r.half - 1, z1: Math.max(...pts.map(p => p[1])) + r.half + 1,
    },
  };
});

/** Stockpiles of crushed stone: smooth cones on the floor. */
const CONES = [
  { x: 713, z: 103, r: 9, h: 5.5, id: B.GRAVEL },
  { x: 714, z: 197, r: 8, h: 4.5, id: B.SAND },
  { x: 575, z: 202, r: 9, h: 5.5, id: B.GRAVEL },
  { x: 653, z: 216, r: 6, h: 3.2, id: B.SAND },
  { x: 655, z: 98, r: 6, h: 2.6, id: B.GRAVEL },
];

/** Flooded sump in the west of the pit. */
const POND = { x: 578, z: 134, rx: 9.5, rz: 10.5, bed: 26, surface: 29 };
const pondAt = (x, z) => Math.hypot((x + 0.5 - POND.x) / POND.rx, (z + 0.5 - POND.z) / POND.rz) + 0.12 * fbm(x / 7, z / 7, 2, 209);

const line = {
  n: 2, name: 'KALKBRUCH', title: 'Kalkbruch', flag: 'D',
  post: { x: 645.5, z: 160.5, radius: 12 },
  buildZone: { x0: 594, z0: 40, x1: 680, z1: 284 },
  // Enemy entries lie about one line further east than the post's own sector: the Choir marches in.
  spawns: [
    { side: 'north', x: 756, z: 36, w: 14, d: 24 },
    { side: 'center', x: 773, z: 152, w: 14, d: 20 },
    { side: 'south', x: 761, z: 242, w: 12, d: 20 },
  ],
  deploy: [[602, 140], [598, 150], [596, 160], [598, 170], [602, 180], [608, 188]].map(([x, z]) => [x + 0.5, z + 0.5, YAW_EAST]),
  airEntry: [[826, 58, 40], [834, 160, 44], [826, 256, 40]],
  vehiclePads: [
    { type: 'tank', x: 592.5, z: 126.5, yaw: YAW_EAST },
    { type: 'jeep', x: 600.5, z: 198.5, yaw: YAW_EAST },
    { type: 'jeep_at', x: 610.5, z: 210.5, yaw: YAW_EAST },
    { type: 'helicopter', x: 578.5, z: 160.5, yaw: YAW_EAST },
  ],
};

const lanes = [
  { id: 'north', points: [[722, 55], [686, 55], [664, 62], [656, 100], [650, 140], [645, 160]] },
  { id: 'center', points: [[722, 160], [710, 152], [699, 121], [672, 121], [658, 142], [645, 160], [562, 160]] },
  { id: 'south', points: [[722, 256], [710, 246], [699, 216], [672, 216], [660, 192], [645, 160]] },
];

const roads = [
  { id: 'kalkbruch-main', kind: 'dirt', width: 8, points: [[722, 160], [710, 152], [699, 120], [672, 120], [645, 160], [600, 160], [562, 160]] },
  { id: 'kalkbruch-haul', kind: 'dirt', width: 7, points: [[722, 55], [660, 56], [654, 120], [645, 156]] },
  { id: 'kalkbruch-south', kind: 'dirt', width: 6, points: [[722, 256], [699, 216], [672, 216], [648, 168]] },
];

/** Signed distance to a polygon, positive inside. */
function sdPoly(pts, x, z) {
  let d = Infinity, inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, az] = pts[j], [bx, bz] = pts[i];
    const ex = bx - ax, ez = bz - az, wx = x - ax, wz = z - az;
    const t = clamp((wx * ex + wz * ez) / (ex * ex + ez * ez), 0, 1);
    d = Math.min(d, (wx - ex * t) ** 2 + (wz - ez * t) ** 2);
    if ((az > z) !== (bz > z) && x < ax + ex * (z - az) / ez) inside = !inside;
  }
  return (inside ? 1 : -1) * Math.sqrt(d);
}

const nearLane = (x, z, d) => lanes.some(l => nearPath(l.points, x, z).d < d);

function rampAt(x, z) {
  let best = null, bd = Infinity;
  for (const r of RAMPS) {
    if (!inRect(x, z, r.box)) continue;
    const n = nearPath(r.pts, x, z);
    if (n.d <= r.half && n.d < bd) { bd = n.d; best = n.h; }
  }
  return best;
}

function terrainHeight(x, z, base) {
  const cx = x + 0.5, cz = z + 0.5;
  for (const p of PADS) if (inRect(x, z, p)) return p.top;
  const ramp = rampAt(cx, cz);
  if (ramp != null) return ramp;
  const floor = FLOOR + 0.3 * (base - 30) + 0.9 * fbm(x / 38, z / 38, 3, 201);
  const pond = pondAt(x, z);
  if (pond < 1) return POND.bed + 2.4 * pond * pond;
  let h = pond < 1.4 ? Math.min(floor, 30) : floor;
  for (const c of CONES) {
    const d = Math.hypot(cx - c.x, cz - c.z) / c.r;
    if (d < 1) h = Math.max(h, floor + c.h * (1 - d) ** 1.15);
  }
  let talus = -Infinity;
  for (const m of MASSES) {
    if (!inRect(x, z, m.box)) continue;
    const d = sdPoly(m.pts, cx, cz) + m.wob * fbm(x / 9, z / 9, 2, m.seed);
    if (d >= 0) h = Math.max(h, d < m.ledge ? m.top - m.drop : m.top + 0.8 * fbm(x / 21, z / 21, 2, m.seed + 40));
    else if (m.talus && d > -4.5) talus = Math.max(talus, floor + 1.5 + 4 * fbm(x / 13, z / 13, 2, m.seed + 80) + d);
  }
  if (talus > h && h < 35 && !nearLane(cx, cz, 11)) h = talus;
  return h;
}

/** Limestone strata: the beds dip a little across the pit. */
function strata(x, y, z) {
  const bed = Math.floor(y + 0.035 * (x - 640) + 2.4 * fbm(x / 29, z / 29, 2, 207));
  switch (((bed % 9) + 9) % 9) {
    case 0: return B.STONE;
    case 3: return B.DUST_SANDSTONE;
    case 4: return B.DUST_ROCK;
    case 7: return B.DUST_SANDSTONE;
    case 8: return B.GRAVEL;
    default: return B.PALE;
  }
}

export default {
  id: 'kalkbruch',
  bounds,
  line,
  lanes,
  roads,
  bridges: [],
  landmarks: [
    { id: 'kalkbruch-crane', kind: 'crane', x: 599, z: 51, rise: 38 },
    { id: 'kalkbruch-crusher', kind: 'works', x: 606, z: 238, rise: 16 },
    { id: 'kalkbruch-silos', kind: 'silo', x: 619, z: 262, rise: 18 },
    { id: 'kalkbruch-gallery', kind: 'conveyor', x: 688, z: 216, rise: 17 },
    { id: 'kalkbruch-altar', kind: 'rock', x: 690, z: 168, rise: 5 },
  ],
  dressing: [
    { id: 'kalkbruch-wreck-truck', type: 'truck', x: 711, z: 222, rise: 4 },
    { id: 'kalkbruch-wreck-tank', type: 'tank', x: 714, z: 128, rise: 4 },
  ],
  signs: [
    ['KALKWERK II', 'BRECHER / SIEBEREI', 606, 44.5, 231, 10, 2, '-z', 'amber'],
  ],
  /** Auto-detected steps of 2 m or more in here stay cliffs. */
  cliffs: () => true,
  water(x, z) {
    return pondAt(x, z) < 1 ? POND.surface : 0;
  },
  height: terrainHeight,
  surface(x, z, h) {
    if (pondAt(x, z) < 1.4) return hash2i(x, z, 205) < 0.6 ? B.GRAVEL : B.MUD;
    for (const c of CONES) if (Math.hypot(x + 0.5 - c.x, z + 0.5 - c.z) < c.r * 0.92) return c.id;
    const n = fbm(x / 15, z / 15, 2, 204);
    if (h >= 52) return n > -0.05 ? B.DRY_GRASS : B.STONE;
    if (h >= 35) return n > 0.14 ? B.DRY_GRASS : n > -0.14 ? B.PALE : B.DUST_SANDSTONE;
    return n > 0.22 ? B.GRAVEL : n > -0.02 ? B.DUST_SANDSTONE : n > -0.24 ? B.SAND : B.PALE;
  },
  rock: strata,
  paint(api) {
    const at = (x, z) => api.floorY(x, z);

    // Strata on every exposed face, not only the top three voxels.
    const soft = new Set([B.STONE, B.DIRT, B.DUST_ROCK, B.DUST_SANDSTONE, B.PALE, B.GRAVEL]);
    for (let z = 1; z < 319; z++) {
      for (let x = bounds.x0; x < bounds.x1; x++) {
        const h = api.heightAt(x, z);
        const low = Math.min(api.heightAt(x - 1, z), api.heightAt(x + 1, z), api.heightAt(x, z - 1), api.heightAt(x, z + 1));
        if (h - low < 2) continue;
        for (let y = low + 1; y < h; y++) if (soft.has(api.get(x, y, z))) api.set(x, y, z, strata(x, y, z));
      }
    }
    // Wheel ruts on the haul roads.
    for (const r of roads) {
      for (const o of [-1.6, 1.6]) {
        api.road(r.points.map(([x, z], k, a) => {
          const [ax, az] = a[Math.max(0, k - 1)], [bx, bz] = a[Math.min(a.length - 1, k + 1)], len = Math.hypot(bx - ax, bz - az) || 1;
          return [x - (bz - az) / len * o, z + (bx - ax) / len * o];
        }), { width: 1.2, id: B.DUST_ROCK });
      }
    }

    // ---- tower crane on the office bench: the landmark of the north
    {
      const x = 598, z = 50, y0 = at(x, z), top = y0 + 30, Y = B.BUS_YELLOW;
      api.box(x - 1, y0, z - 1, x + 3, y0, z + 3, B.CONCRETE);
      for (let y = y0 + 1; y <= top; y++) {
        const k = (y - y0) % 4;
        for (const [dx, dz] of [[0, 0], [2, 0], [0, 2], [2, 2]]) api.set(x + dx, y, z + dz, Y);
        if (k === 0) api.hollow(x, y, z, x + 2, y, z + 2, Y);
        else if (k === 2) for (const [dx, dz] of [[1, 0], [1, 2], [0, 1], [2, 1]]) api.set(x + dx, y, z + dz, Y);
      }
      api.box(x - 9, top + 1, z + 1, x + 28, top + 1, z + 1, Y);
      for (let u = x + 3; u <= x + 26; u++) if ((u - x) % 3 !== 1) api.set(u, top + 2, z + 1, Y);
      api.box(x, top + 1, z, x + 2, top + 1, z + 2, Y);
      api.box(x - 10, top - 2, z, x - 7, top, z + 2, B.CONCRETE);
      api.box(x - 8, top + 1, z + 1, x - 8, top + 1, z + 1, Y);
      api.box(x + 1, top + 2, z + 1, x + 1, top + 9, z + 1, B.METAL);
      api.set(x + 1, top + 10, z + 1, B.MC_GLOWSTONE);
      for (const u of [x + 15, x + 26, x - 8]) api.line([x + 1, top + 9, z + 1], [u, top + 2, z + 1], B.METAL);
      api.box(x + 3, top - 2, z + 2, x + 5, top, z + 3, Y);
      api.box(x + 5, top - 1, z + 2, x + 5, top - 1, z + 3, B.GLASS);
      api.box(x + 24, top - 7, z + 1, x + 24, top, z + 1, B.METAL);
      api.box(x + 23, top - 9, z, x + 25, top - 8, z + 2, B.PALE);
    }

    // ---- crusher plant on the south bench
    {
      const house = api.building(597, 231, 18, 15, { h: 9, wall: B.CORRUGATED_STEEL, roof: B.ROOF, door: 'n', doorWidth: 4, doorHeight: 4 });
      const t = house.top;
      api.hollow(601, t, 235, 610, t + 4, 242, B.RUST);
      for (let x = 602; x <= 609; x += 2) { api.set(x, t + 2, 235, B.GLASS); api.set(x, t + 2, 242, B.GLASS); }
      for (let x = 599; x <= 613; x += 3) api.box(x, house.y + 5, 245, x + 1, house.y + 6, 245, B.GLASS);
      api.cylinder(612, 243, 1.2, t + 1, t + 12, B.SOOT_BRICK);
      // Screening tower.
      const x0 = 620, z0 = 233, sy = at(x0, z0);
      for (const [dx, dz] of [[0, 0], [5, 0], [0, 5], [5, 5]]) api.pillar(x0 + dx, z0 + dz, sy + 18, B.RUST);
      for (const y of [sy + 5, sy + 10]) api.hollow(x0, y, z0, x0 + 5, y, z0 + 5, B.METAL);
      api.hollow(x0, sy + 11, z0, x0 + 5, sy + 18, z0 + 5, B.CORRUGATED_STEEL);
      api.roofPyramid(x0 - 1, sy + 19, z0 - 1, 8, B.ROOF);
    }

    // ---- silos
    for (const cx of [609, 619, 629]) {
      const cz = 262, y0 = at(cx, cz), top = y0 + 13;
      api.cylinder(cx, cz, 3.2, y0, top, B.WHITE_PLASTER, { hollow: true });
      for (const y of [y0 + 4, y0 + 9]) api.cylinder(cx, cz, 3.2, y, y, B.RUST, { hollow: true });
      api.disc(cx, cz, 3.2, top + 1, B.CORRUGATED_STEEL);
      api.dome(cx, top + 1, cz, 3.2, B.CORRUGATED_STEEL);
    }

    // ---- conveyor belts
    const belt = (a, b, legs) => {
      const [ax, ay, az] = a, [bx, by, bz] = b, len = Math.hypot(bx - ax, bz - az), n = Math.ceil(len * 2);
      const px = -(bz - az) / len, pz = (bx - ax) / len;
      for (let k = 0; k <= n; k++) {
        const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = Math.round(ay + (by - ay) * t);
        for (const o of [-1, 0, 1]) {
          const cx = Math.round(x + px * o), cz = Math.round(z + pz * o);
          api.set(cx, y, cz, o ? B.BUS_YELLOW : B.ASPHALT);
          api.set(cx, y - 1, cz, B.METAL);
        }
      }
      for (const t of legs) {
        api.pillar(Math.round(ax + (bx - ax) * t), Math.round(az + (bz - az) * t), Math.round(ay + (by - ay) * t) - 2, B.RUST);
      }
    };
    belt([585, 39, 214], [599, 48, 232], [0.28, 0.62]);
    belt([624, 51, 240], [619, 60, 258], [0.33, 0.7]);
    belt([615, 45, 238], [620, 50, 236], []);
    {
      // Feed hopper at the foot of the first belt.
      const x = 585, z = 213, y = at(x, z);
      for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) api.pillar(x + dx, z + dz, y + 4, B.RUST);
      api.box(x - 2, y + 5, z - 2, x + 2, y + 5, z + 2, B.RUST);
      api.hollow(x - 3, y + 6, z - 3, x + 3, y + 8, z + 3, B.RUST);
      api.clear(x - 2, y + 8, z - 2, x + 2, y + 8, z + 2);
      api.box(x - 2, y + 6, z - 2, x + 2, y + 6, z + 2, B.PALE);
    }

    // ---- conveyor gallery over the south narrows, walkable from the Altar to the south spur
    {
      const x0 = 686, x1 = 690, deck = z => (z <= 210 ? 45 : z <= 221 ? 44 : 43);
      for (let z = 195; z <= 234; z++) {
        const y = deck(z);
        api.box(x0, y, z, x1, y, z, B.METAL);
        api.clear(x0 + 1, y + 1, z, x1 - 1, y + 3, z);
        for (const x of [x0, x1]) {
          if (z % 4 === 0) api.box(x, y + 1, z, x, y + 3, z, B.RUST);
          else if (z > 200 && z < 231) api.set(x, y + 1, z, B.RUST);
        }
        if (z > 199 && z < 232) api.box(x0, y + 4, z, x1, y + 4, z, B.CORRUGATED_STEEL);
      }
      for (const z of [207, 225]) {
        for (const x of [x0, x1]) api.pillar(x, z, deck(z) - 1, B.RUST);
        api.box(x0, deck(z) - 1, z, x1, deck(z) - 1, z, B.RUST);
        api.box(x0, deck(z) - 6, z, x1, deck(z) - 6, z, B.RUST);
      }
    }

    // ---- light gantry over the north narrows
    {
      const x = 686, y = at(x, 121) + 10;
      for (const z of [111, 131]) api.pillar(x, z, y, B.RUST);
      api.box(x, y, 111, x, y, 131, B.RUST);
      for (const z of [116, 121, 126]) api.set(x, y - 1, z, B.MC_GLOWSTONE);
    }

    // ---- timber watchtowers on the two spurs, with stairs on their west side
    const watchtower = (x, z) => {
      const y = at(x + 2, z + 2), deck = y + 5;
      for (const [dx, dz] of [[0, 0], [4, 0], [0, 4], [4, 4]]) api.pillar(x + dx, z + dz, deck - 1, B.TIMBER);
      api.box(x, deck, z, x + 4, deck, z + 4, B.PLANK);
      for (let k = 0; k <= 4; k++) {
        for (const [px, pz] of [[x + k, z], [x + k, z + 4], [x, z + k], [x + 4, z + k]]) {
          if (px === x && pz > z && pz < z + 3) continue;
          api.set(px, deck + 1, pz, B.PLANK);
        }
      }
      for (const [dx, dz] of [[0, 0], [4, 0], [0, 4], [4, 4]]) api.box(x + dx, deck + 1, z + dz, x + dx, deck + 3, z + dz, B.TIMBER);
      api.box(x - 1, deck + 4, z - 1, x + 5, deck + 4, z + 5, B.ROOF);
      api.box(x + 1, deck + 5, z + 1, x + 3, deck + 5, z + 3, B.ROOF);
      for (let k = 0; k < 5; k++) api.box(x - 2, y, z + 6 - k, x - 1, y + k, z + 6 - k, B.PLANK);
      api.box(x - 2, y, z + 1, x - 1, deck, z + 1, B.PLANK);
    };
    watchtower(687, 88);
    watchtower(687, 274);

    // ---- firing position on the Altar: sandbags toward the enemy, a dugout, mast and light
    api.wall([[694, 146], [695, 158], [695, 182], [693, 193]], { h: 1, id: B.SAND, gapEvery: 7 });
    {
      const x = 686, z = 160, y = at(x + 2, z + 3);
      for (const [dx, dz] of [[0, 0], [5, 0], [0, 7], [5, 7]]) api.pillar(x + dx, z + dz, y + 2, B.TIMBER);
      api.box(x, y + 3, z, x + 5, y + 3, z + 7, B.PLANK);
      api.box(x, y, z, x + 5, y, z, B.SAND);
      api.box(x, y, z + 7, x + 5, y, z + 7, B.SAND);
    }
    api.antenna(690, 177, 9);
    api.lamp(688, 143, 6);
    api.wall([[695, 78], [696, 86], [696, 101]], { h: 1, id: B.SAND, gapEvery: 6 });
    api.wall([[695, 240], [696, 252], [697, 270]], { h: 1, id: B.SAND, gapEvery: 6 });

    // ---- firing walls of cut stone on the two bench edges above the pit
    api.wall([[636, 80], [637, 98]], { h: 1, id: B.PALE, gapEvery: 7 });
    api.wall([[598, 103], [630, 102]], { h: 1, id: B.PALE, gapEvery: 9 });
    api.wall([[592, 226], [616, 226]], { h: 1, id: B.PALE, gapEvery: 8 });
    api.wall([[641, 226], [649, 226]], { h: 1, id: B.PALE, gapEvery: 8 });
    api.wall([[649, 231], [649, 246]], { h: 1, id: B.PALE, gapEvery: 7 });

    // ---- office, workers' shed, powder house, pump house, command shelter
    api.house(620, 46, 12, 9, { wall: B.WHITE_PLASTER, roof: B.TERRACOTTA_ROOF, door: 's' });
    api.house(606, 24, 13, 8, { wall: B.TIMBER, roof: B.ROOF, door: 's', ruin: 0.3 });
    api.building(707, 76, 7, 6, { h: 4, wall: B.SOOT_BRICK, roof: B.TRUCK_RED, door: 'w', doorWidth: 2, doorHeight: 3 });
    api.building(590, 141, 6, 5, { h: 3, wall: B.BRICK, roof: B.CORRUGATED_STEEL, door: 'w', doorWidth: 2, doorHeight: 2 });
    api.house(621, 171, 9, 7, { wall: B.DUST_PLASTER, roof: B.ROOF, door: 'e' });

    // ---- plant on wheels and tracks
    const dumper = (x, z, along) => {
      const y = at(x, z);
      const b = (a0, y0, b0, a1, y1, b1, id) => (along === 'x'
        ? api.box(x + a0, y + y0, z + b0, x + a1, y + y1, z + b1, id)
        : api.box(x + b0, y + y0, z + a0, x + b1, y + y1, z + a1, id));
      for (const u of [0, 1, 5, 6]) for (const v of [0, 3]) b(u, 0, v, u, 1, v, B.SOOT_BRICK);
      b(0, 1, 1, 8, 1, 2, B.METAL);
      b(0, 2, 0, 5, 2, 3, B.BUS_YELLOW);
      b(0, 3, 0, 5, 3, 0, B.BUS_YELLOW); b(0, 3, 3, 5, 3, 3, B.BUS_YELLOW); b(0, 3, 0, 0, 3, 3, B.BUS_YELLOW);
      b(1, 3, 1, 5, 3, 2, B.PALE); b(2, 4, 1, 4, 4, 2, B.PALE);
      b(6, 2, 0, 6, 4, 3, B.BUS_YELLOW);
      b(7, 2, 0, 8, 2, 3, B.BUS_YELLOW);
      b(7, 3, 0, 7, 4, 1, B.BUS_YELLOW); b(8, 3, 0, 8, 3, 1, B.GLASS); b(7, 5, 0, 7, 5, 1, B.BUS_YELLOW);
    };
    dumper(612, 87, 'x');
    dumper(684, 65, 'x');
    dumper(633, 210, 'x');
    {
      // Excavator digging at the crusher bench.
      const x = 658, z = 237, y = at(x, z), Y = B.BUS_YELLOW;
      api.box(x, y, z, x + 6, y, z + 1, B.SOOT_BRICK);
      api.box(x, y, z + 4, x + 6, y, z + 5, B.SOOT_BRICK);
      api.box(x + 1, y + 1, z, x + 5, y + 1, z + 5, B.METAL);
      api.box(x + 2, y + 2, z + 1, x + 6, y + 4, z + 4, Y);
      api.box(x + 2, y + 3, z + 4, x + 3, y + 4, z + 4, B.GLASS);
      for (let k = 0; k < 6; k++) api.box(x + 1 - k, y + 4 + k, z + 2, x + 2 - k, y + 4 + k, z + 2, Y);
      api.box(x - 5, y + 5, z + 2, x - 5, y + 9, z + 2, Y);
      api.box(x - 6, y + 3, z + 1, x - 4, y + 4, z + 3, B.RUST);
    }

    // ---- cover on the floor: stacks of cut stone, crates, cable drums
    const stack = (x, z, w, d, h, id = B.PALE) => {
      if (!api.canPlace(x - 1, z - 1, x + w, z + d)) return;
      const y = at(x, z);
      api.box(x, y, z, x + w - 1, y, z + d - 1, id);
      if (h > 1) api.box(x, y + 1, z, x + Math.max(0, w - 2), y + 1, z + d - 1, id);
    };
    for (const [x, z, w, d, h] of [
      [622, 118, 3, 2, 2], [632, 128, 2, 3, 1], [639, 112, 4, 2, 2], [630, 99, 2, 2, 1], [644, 84, 3, 2, 2],
      [664, 141, 2, 3, 2], [666, 176, 2, 3, 1], [638, 188, 3, 2, 2], [628, 203, 2, 2, 1], [646, 199, 3, 2, 1],
      [658, 228, 3, 2, 2], [640, 218, 2, 2, 1], [703, 90, 2, 3, 2], [703, 134, 3, 2, 1], [705, 182, 2, 3, 2], [703, 232, 2, 2, 1],
      [618, 82, 3, 2, 1], [627, 93, 2, 3, 2], [600, 60, 3, 2, 2], [640, 270, 3, 2, 2], [590, 270, 2, 3, 1],
    ]) stack(x, z, w, d, h);
    for (const [x, z] of [[630, 150], [629, 141], [633, 182], [615, 151], [614, 171]]) stack(x, z, 2, 2, 2, B.DUST_CRATE);
    for (const [x, z] of [[622, 107], [616, 219], [603, 251], [643, 56]]) {
      if (!api.canPlace(x - 2, z - 2, x + 2, z + 2)) continue;
      const y = at(x, z);
      api.cylinder(x, z, 1.6, y, y, B.PLANK);
      api.cylinder(x, z, 0.7, y + 1, y + 1, B.WOOD);
      api.cylinder(x, z, 1.6, y + 2, y + 2, B.PLANK);
    }
    // Sandbag ring segments east of the command post (the lanes stay open).
    for (const [a0, a1] of [[-1.25, -0.55], [-0.35, 0.3], [0.55, 1.2]]) {
      const pts = [];
      for (let k = 0; k <= 6; k++) {
        const a = a0 + (a1 - a0) * k / 6;
        pts.push([645.5 + Math.cos(a) * 18, 160.5 + Math.sin(a) * 18]);
      }
      api.wall(pts, { h: 1, id: B.SAND });
    }

    // ---- boulders at the cliff feet
    api.scatter(26, 212, (x, z, rand) => api.rock(x, z, 1.3 + rand() * 1.8, { id: rand() < 0.5 ? B.STONE : B.DUST_SANDSTONE }),
      { x0: 566, z0: 26, x1: 670, z1: 294, pad: 3 });
    api.scatter(9, 213, (x, z, rand) => api.rock(x, z, 1.5 + rand() * 1.6, { id: B.STONE }),
      { x0: 701, z0: 28, x1: 719, z1: 294, pad: 4 });

    // ---- broken timber fences along the drops (posts every 3 m and at every step, so no rail hangs)
    const fence = (ax, az, bx, bz) => {
      const n = Math.abs(bx - ax) + Math.abs(bz - az);
      let last = null;
      for (let j = 0; j <= n; j++) {
        const x = ax + Math.sign(bx - ax) * j, z = az + Math.sign(bz - az) * j;
        if (hash2i(x >> 3, z >> 3, 231) < 0.22 || api.isLane(x, z)) { last = null; continue; }
        const y = api.topAt(x, z) + 1;
        if (y - api.floorY(x, z) > 0) { last = null; continue; }
        if (j % 3 === 0 || last !== y) api.box(x, y, z, x, Math.max(y + 1, (last ?? y) + 1), z, B.TIMBER);
        else api.set(x, y + 1, z, B.PLANK);
        last = y;
      }
    };
    fence(592, 69, 630, 69);
    fence(588, 255, 640, 255);
    fence(596, 29, 640, 29);
    fence(685, 146, 685, 180);
    fence(682, 76, 682, 80);
    fence(682, 258, 682, 272);

    // ---- vegetation: pines on the rims, birches and dead wood on the benches, scrub in the pit
    api.scatter(46, 214, (x, z, rand) => api.tree(x, z, { kind: 'pine', h: 6 + (rand() * 4 | 0), seed: x * 5 + z }),
      { x0: 566, z0: 17, x1: 720, z1: 39, pad: 1 });
    api.scatter(46, 215, (x, z, rand) => api.tree(x, z, { kind: 'pine', h: 6 + (rand() * 4 | 0), seed: x * 7 + z }),
      { x0: 566, z0: 280, x1: 720, z1: 303, pad: 1 });
    api.scatter(16, 216, (x, z, rand) => api.tree(x, z, { kind: rand() < 0.6 ? 'birch' : 'dead', h: 4 + (rand() * 3 | 0), seed: x + z * 3 }),
      { x0: 566, z0: 40, x1: 642, z1: 106, pad: 2 });
    api.scatter(14, 217, (x, z, rand) => api.tree(x, z, { kind: rand() < 0.6 ? 'birch' : 'pine', h: 4 + (rand() * 3 | 0), seed: x + z * 5 }),
      { x0: 566, z0: 248, x1: 660, z1: 281, pad: 2 });
    api.scatter(8, 218, (x, z, rand) => api.tree(x, z, { kind: 'dead', h: 4 + (rand() * 3 | 0), seed: x + z }),
      { x0: 700, z0: 66, x1: 720, z1: 290, pad: 2 });
    api.scatter(70, 219, (x, z, rand) => {
      const y = at(x, z), r = rand() < 0.4 ? 1 : 0;
      api.box(x - r, y, z, x + r, y, z + (rand() < 0.5 ? 1 : 0), B.LEAVES);
      if (rand() < 0.5) api.set(x, y + 1, z, B.LEAVES);
    }, { x0: 564, z0: 28, x1: 720, z1: 294, pad: 1 });
    // Reeds round the sump.
    for (let z = POND.z - 16; z <= POND.z + 16; z++) {
      for (let x = POND.x - 15; x <= POND.x + 15; x++) {
        const p = pondAt(x, z);
        if (p < 1.02 || p > 1.3 || hash2i(x, z, 206) > 0.3) continue;
        const y = api.topAt(x, z) + 1;
        if (y > 33) continue;
        api.set(x, y, z, B.LEAVES);
        if (hash2i(x, z, 208) < 0.5) api.set(x, y + 1, z, B.LEAVES);
      }
    }

    // ---- work lights and wrecks
    for (const [x, z, h] of [[669, 133, 6], [669, 206, 6], [662, 76, 6], [640, 141, 5], [635, 181, 5], [618, 229, 6], [676, 148, 5], [708, 140, 5], [707, 234, 5]]) api.lamp(x, z, h);
    api.wreck(711, 222, { type: 'truck', along: 'z' });
    api.wreck(714, 128, { type: 'tank', along: 'z' });
  },
};
