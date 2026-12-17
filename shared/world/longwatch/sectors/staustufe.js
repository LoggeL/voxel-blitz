// STAUSTUFE, line 4: the dam. A 24 m arch dam closes the valley, split by the
// spillway chute that carries the centre lane up to the command post. Both
// rock flanks are climbed on a serpentine the whole crest can see. Defenders
// hold the crest, the galleries inside the dam, the intake tower in the lake
// and the two knolls over the upper switchbacks.
// See paint.js for the sector contract and api.
import * as B from '../../blocks.js';
import { bump, clamp, fbm, hash2i, inRect, lerp, nearPath, smoothstep, YAW_EAST } from '../util.js';

const bounds = { x0: 222, x1: 392 };

const LOW = 30, PLATEAU = 46, CREST = 54;
/** North-side z of a mirrored cell: the flanks share one plan. */
const north = z => (z < 160 ? z : 320 - z);

// The dam: a crest road on an arc bowing upstream (west), the downstream face battered.
const DAM = { z0: 88, z1: 232 };
const damAxis = z => Math.round(345 - 8 * (1 - ((z - 160) / 72) ** 2));
const damWest = z => damAxis(z) - 6;
const damLip = z => damAxis(z) + 6;
const faceAt = (x, z) => CREST - (x - damLip(z)) * 2.2;

const CHUTE = { z0: 151, z1: 169, top: 322, foot: 366 };
const inChuteZ = z => z >= CHUTE.z0 && z <= CHUTE.z1;
const chuteY = x => Math.round(lerp(PLATEAU, LOW, clamp((x - CHUTE.top) / (CHUTE.foot - CHUTE.top), 0, 1)));
/** Training walls either side of the chute, running out past the foot of the dam. */
const wallY = x => lerp(chuteY(x) + 6, LOW + 3, smoothstep(353, 369, x));
const inTrainingWall = (x, z) => !inChuteZ(z) && north(z) >= 147 && north(z) <= 150 && x >= damWest(z) && x <= 369;
const inDamZ = z => z >= DAM.z0 && z <= DAM.z1;
const inCrest = (x, z) => inDamZ(z) && !inChuteZ(z) && x >= damWest(z) && x <= damLip(z);

const TURBINE = { x0: 358, x1: 376, z0: 184, z1: 216 };
const TOWER = { x: 310, z: 118 };

/** The same path with a level landing either side of every bend, so the inside of a turn has no step. */
function withLandings(points, land = 7) {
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
/** North serpentine: three legs and two hairpins from the valley to the plateau, [x, z, top height]. */
const ROAD_N = [
  [392, 65, LOW], [379, 67, LOW], [366, 72, 31], [364, 40, 35], [343, 38, 35.6], [341, 74, 40],
  [320, 76, 41], [317, 44, 45], [298, 42, PLATEAU], [284, 57, PLATEAU], [281, 84, PLATEAU],
];
const SURFACE_N = withLandings(ROAD_N);
const ROAD_HALF = 13;

// Knolls over the top switchback and the ramps up to them and to the crest.
const KNOLL = { x0: 296, x1: 306, z0: 76, z1: 86, top: 50 };
const inKnollRamp = (x, zn) => x >= 296 && x <= 302 && zn >= 87 && zn <= 91;
/** Haul ramps off the second hairpins onto the plateau: the short way up for the horde. */
const inHaul = (x, zn) => x >= 306 && x <= 315 && zn >= 80 && zn <= 92;
const inCrestRampN = (x, z) => z >= 89 && z <= 95 && x >= 318 && x < damWest(z);
const inCrestRampS = (x, z) => z >= 195 && z <= 215 && x >= 326 && x < damWest(z);

/** Around the open stair cuts into the galleries: nothing is scattered here. */
const inCut = (x, z) => x >= 316 && x <= 336 && north(z) >= 140 && north(z) <= 153;

const lakeR = (x, z) => Math.hypot((x - 313) / 20, (z - 119) / 22) - 0.16 * fbm(x / 9, z / 9, 2, 406);
const inLake = (x, z) => x >= 291 && x < damWest(z) && z >= 98 && z <= 141 && lakeR(x, z) < 1;

function groundAt(x, z, base) {
  const zn = north(z);
  if (inChuteZ(z) && x >= CHUTE.top && x <= CHUTE.foot) return chuteY(x);
  if (inCrest(x, z)) return CREST;
  if (inCrestRampN(x, z)) return clamp(PLATEAU + (x - 320) * 0.55, PLATEAU, CREST);
  if (inCrestRampS(x, z)) return clamp(PLATEAU + (214 - z) * 0.62, PLATEAU, CREST);
  if (x >= KNOLL.x0 && x <= KNOLL.x1 && zn >= KNOLL.z0 && zn <= KNOLL.z1) return KNOLL.top;
  if (inKnollRamp(x, zn)) return KNOLL.top - (zn - 87);
  if (inHaul(x, zn)) return clamp(41 + Math.round((zn - 82) * 0.6), 41, PLATEAU);
  if (inLake(x, z)) return 44 - Math.round(5 * (1 - smoothstep(0.35, 1, lakeR(x, z))));
  // Open basin under the dam; flat under the turbine hall.
  let h = inRect(x, z, { x0: 350, x1: 382, z0: 179, z1: 221 }) ? LOW : LOW + 0.6 * (base - 30);
  if (x < 290) {
    // West: the plateau falls gently to the keep, with two rounded hills.
    return lerp(40.5, PLATEAU, smoothstep(232, 290, x)) + 8 * bump(x, z, 242, 44, 38) + 7 * bump(x, z, 236, 288, 38)
      + 2.4 * fbm(x / 21, z / 21, 2, 401) * (1 - smoothstep(256, 278, x));
  }
  if (zn <= 87) {
    const road = nearPath(SURFACE_N, x + 0.5, zn + 0.5);
    if (road.d <= ROAD_HALF) return road.h;
    const rock = 47 + 9 * fbm(x / 17, z / 17, 2, 403) + 7 * smoothstep(36, 16, zn);
    return lerp(rock, 37 + 4 * fbm(x / 13, z / 13, 2, 407), smoothstep(372, 392, x));
  }
  if (inDamZ(z) && !inChuteZ(z) && x > damLip(z)) h = Math.max(h, faceAt(x, z));
  if (inTrainingWall(x, z)) h = Math.max(h, wallY(x));
  // Rock spurs from the abutments to the sector's east edge wall off the flank valleys.
  if (zn <= 102 && x >= 341) {
    const ridge = (16 - 0.28 * Math.max(0, x - 360)) * (1 - smoothstep(3.5, 9.5, Math.abs(zn - 93)));
    h = Math.max(h, LOW + ridge + 3 * fbm(x / 11, z / 11, 2, 408));
  }
  if (x < damWest(z) && zn > 87) return PLATEAU;
  return h;
}

const line = {
  n: 4, name: 'STAUSTUFE', title: 'Staustufe', flag: 'B',
  post: { x: 310.5, z: 160.5, radius: 12 },
  buildZone: { x0: 252, z0: 40, x1: 334, z1: 284 },
  // Enemy entries lie about one line further east than the post's own sector: the Choir marches in.
  spawns: [
    { side: 'north', x: 470, z: 52, w: 14, d: 24 },
    { side: 'center', x: 438, z: 152, w: 12, d: 18 },
    { side: 'south', x: 470, z: 244, w: 14, d: 24 },
  ],
  deploy: [[268, 140], [264, 150], [262, 160], [264, 170], [268, 180], [272, 190]].map(([x, z]) => [x + 0.5, z + 0.5, YAW_EAST]),
  airEntry: [[494, 64, 42], [504, 160, 46], [494, 256, 42]],
  vehiclePads: [
    { type: 'tank', x: 248.5, z: 160.5, yaw: YAW_EAST },
    { type: 'jeep', x: 262.5, z: 206.5, yaw: YAW_EAST },
    { type: 'jeep_at', x: 270.5, z: 220.5, yaw: YAW_EAST },
    { type: 'helicopter', x: 252.5, z: 118.5, yaw: YAW_EAST },
  ],
};

const serpentine = ROAD_N.map(([x, z]) => [x, z]);
const lanes = [
  { id: 'north', points: [...serpentine, [281, 100], [284, 140], [296, 152], [310, 160]] },
  { id: 'center', points: [[392, 160], [366, 160], [322, 160], [310, 160], [222, 160]] },
  { id: 'south', points: [...serpentine.map(([x, z]) => [x, 320 - z]), [281, 220], [284, 180], [296, 168], [310, 160]] },
];

const roads = [
  { id: 'staustufe-spillway', kind: 'paved', width: 9, points: [[392, 160], [310, 160], [262, 160], [222, 160]] },
  { id: 'staustufe-north', kind: 'paved', width: 7, points: lanes[0].points },
  { id: 'staustufe-south', kind: 'paved', width: 7, points: lanes[2].points },
];

const dam = (x, z) => (inDamZ(z) && !inChuteZ(z) && x >= damWest(z) && x <= damLip(z) + 12 && north(z) >= 88)
  || (inChuteZ(z) && x >= CHUTE.top && x <= CHUTE.foot + 2) || inTrainingWall(x, z);

export default {
  id: 'staustufe',
  bounds,
  line,
  lanes,
  roads,
  bridges: [],
  landmarks: [
    { id: 'staustufe-dam', kind: 'dam', x: 337, z: 145, rise: 14, primary: true },
    { id: 'staustufe-intake', kind: 'tower', x: TOWER.x, z: TOWER.z, rise: 34 },
    { id: 'staustufe-powerhouse', kind: 'works', x: 367, z: 200, rise: 17 },
    { id: 'staustufe-silos', kind: 'silo', x: 365, z: 138, rise: 19 },
  ],
  dressing: [
    { id: 'staustufe-wreck-tank', type: 'tank', x: 383, z: 124, rise: 4 },
    { id: 'staustufe-wreck-truck', type: 'truck', x: 384, z: 196, rise: 4 },
  ],
  signs: [['STAUSTUFE IV', 'TURBINE HALL', 367.5, 40, TURBINE.z0, 10, 2, '-z', 'amber']],
  cliffs(x, z) {
    if (x < 290) return false;
    const zn = north(z);
    if (zn <= 87 || inKnollRamp(x, zn) || inHaul(x, zn) || inCrestRampN(x, z) || inCrestRampS(x, z)) return true;
    if (x < damWest(z) - 1) return false;
    if (zn <= 103 || inTrainingWall(x, z) || (inChuteZ(z) && x <= CHUTE.foot)) return true;
    return x <= damLip(z) + 13;
  },
  height: groundAt,
  water(x, z) {
    return inLake(x, z) ? 45 : 0;
  },
  surface(x, z, h) {
    if (dam(x, z) && h > LOW + 1) return (x + h) % 7 === 0 ? B.PALE : B.CONCRETE;
    if (inCrestRampN(x, z) || inCrestRampS(x, z)) return B.CONCRETE;
    const n = fbm(x / 15, z / 15, 2, 405);
    if (x > 341 && north(z) > 101) {
      if (h > 34) return n > 0 ? B.STONE : B.DRY_GRASS;
      return n > 0.28 ? B.SCORCHED_EARTH : n > 0.02 ? B.GRAVEL : n > -0.25 ? B.BAILEY_GRAVEL : B.MUD;
    }
    if (x > 288 && x < damWest(z) && lakeR(x, z) < 1.14 && z > 94 && z < 146) return n > 0 ? B.GRAVEL : B.SAND;
    if (h > 49) return n > 0.18 ? B.STONE : n > -0.15 ? B.DRY_GRASS : B.PINE_NEEDLES;
    if (x < 270 && h > 44) return n > 0 ? B.PINE_NEEDLES : B.MEADOW;
    return n > 0.22 ? B.DRY_GRASS : n > -0.2 ? B.MEADOW : B.BAILEY_TURF;
  },
  rock(x, y, z) {
    if (dam(x, z)) return y % 6 === 0 ? B.PALE : B.CONCRETE;
    const band = (y + Math.round(2.5 * fbm(x / 21, z / 21, 2, 409))) % 9;
    return band < 2 ? B.DUST_ROCK : band === 5 ? B.DUST_SANDSTONE : B.STONE;
  },
  paint(api) {
    const concrete = (x, y, z) => {
      if (y % 6 === 0) return B.PALE;
      if (((z % 12) + 12) % 12 === 4) return B.STONE;
      return api.noise(x * 3 + z, y * 2, 9, 411) > 0.34 ? B.DUST_ROCK : B.CONCRETE;
    };

    // --- The dam shell: every exposed face down to its lowest neighbour is concrete.
    for (let z = DAM.z0 - 1; z <= DAM.z1 + 1; z++) for (let x = 318; x <= 372; x++) {
      if (!dam(x, z) && !inCrestRampN(x, z) && !inCrestRampS(x, z)) continue;
      const g = api.heightAt(x, z);
      if (g <= LOW + 1) continue;
      let low = g;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) low = Math.min(low, api.heightAt(x + dx, z + dz));
      for (let y = Math.max(LOW - 2, Math.min(low, g - 1)); y <= g; y++) api.set(x, y, z, concrete(x, y, z));
    }
    // Buttress ribs standing 1 m proud of the downstream face.
    for (let rz = DAM.z0 + 9; rz < DAM.z1 - 4; rz += 12) {
      if (north(rz) > 139 || (rz > 182 && rz < 218)) continue;
      for (let z = rz; z <= rz + 1; z++) for (let x = damLip(z) + 1; x <= damLip(z) + 12; x++) {
        const g = api.heightAt(x, z);
        if (g <= LOW + 2) break;
        api.box(x, g + 1, z, x, g + 2, z, B.PALE);
      }
    }

    // --- Crest road: asphalt, a firing parapet with merlons downstream, lamps upstream.
    for (let z = DAM.z0; z <= DAM.z1; z++) {
      if (inChuteZ(z)) continue;
      const lip = damLip(z), west = damWest(z);
      for (let x = west + 3; x <= lip - 3; x++) api.paintTop(x, z, x === damAxis(z) && z % 6 < 3 ? B.BUS_YELLOW : B.ASPHALT);
      if (north(z) < 98) continue;
      api.set(lip, CREST + 1, z, B.CONCRETE);
      if (z % 4 < 2) api.set(lip, CREST + 2, z, B.CONCRETE);
      const ramp = inCrestRampS(west - 1, z) && api.heightAt(west - 1, z) >= CREST - 1;
      if (!ramp && !(z >= TOWER.z - 2 && z <= TOWER.z + 2) && z % 5 < 3) api.set(west, CREST + 1, z, B.COBBLE_WALL);
      if (z % 18 === 9) api.lamp(west + 1, z, 5);
    }
    // Sandbag bays on the crest.
    for (const z of [112, 130, 190, 210]) {
      const x = damLip(z) - 4;
      api.box(x, CREST + 1, z, x + 1, CREST + 1, z, B.SAND);
      api.box(x + 1, CREST + 1, z, x + 1, CREST + 1, z + 3, B.SAND);
    }

    // --- Crest bridge over the spillway, with haunches under both ends.
    const bx0 = 333, bx1 = 341;
    api.box(bx0, CREST - 1, CHUTE.z0, bx1, CREST, CHUTE.z1, B.CONCRETE);
    for (let k = 0; k < 5; k++) {
      for (const [a, b] of [[CHUTE.z0, CHUTE.z0 + 4 - k], [CHUTE.z1 - 4 + k, CHUTE.z1]]) {
        api.box(bx0, CREST - 2 - k, a, bx0 + 1, CREST - 2 - k, b, B.PALE);
        api.box(bx1 - 1, CREST - 2 - k, a, bx1, CREST - 2 - k, b, B.PALE);
      }
    }
    for (let z = CHUTE.z0; z <= CHUTE.z1; z++) {
      for (let x = bx0 + 2; x <= bx1 - 2; x++) api.set(x, CREST, z, x === 337 && z % 6 < 3 ? B.BUS_YELLOW : B.ASPHALT);
      api.set(bx0, CREST + 1, z, B.CONCRETE);
      api.set(bx1, CREST + 1, z, B.CONCRETE);
      if (z % 4 < 2) api.set(bx1, CREST + 2, z, B.CONCRETE);
    }
    // Sluice hoists on the bridge.
    for (const z of [155, 165]) {
      api.box(339, CREST + 1, z - 1, 340, CREST + 3, z + 1, B.RUST);
      api.set(339, CREST + 4, z, B.MC_GLOWSTONE);
    }

    // --- Gate towers flanking the spillway, open to the crest road.
    for (const z0 of [141, 170]) {
      const x0 = 332, x1 = 342, z1 = z0 + 9, roof = CREST + 12;
      for (let y = CREST + 1; y <= roof; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const edge = x === x0 || x === x1 || z === z0 || z === z1;
        if (y === roof) { api.set(x, y, z, B.CONCRETE); continue; }
        if (!edge) continue;
        const gate = (z === z0 || z === z1) && x >= x0 + 3 && x <= x1 - 3 && y <= CREST + 4 + (x > x0 + 3 && x < x1 - 3 ? 1 : 0);
        if (gate) continue;
        const slit = y >= CREST + 8 && y <= CREST + 9 && ((x + z) % 3 === 0) && !((x === x0 || x === x1) && (z === z0 || z === z1));
        if (slit) continue;
        const corner = (x === x0 || x === x1) && (z === z0 || z === z1);
        api.set(x, y, z, corner || y === CREST + 6 ? B.PALE : B.CONCRETE);
      }
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const edge = x === x0 || x === x1 || z === z0 || z === z1;
        if (edge && (x + z) % 3 !== 1) api.set(x, roof + 1, z, B.CONCRETE);
      }
      // Stair head and beacon.
      api.box(x0 + 3, roof + 1, z0 + 3, x1 - 3, roof + 5, z1 - 3, B.WHITE_PLASTER);
      api.roofPyramid(x0 + 2, roof + 6, z0 + 2, 7, B.TERRACOTTA_ROOF);
      api.box(x0 + 5, roof + 10, z0 + 5, x0 + 5, roof + 13, z0 + 5, B.METAL);
      api.set(x0 + 5, roof + 14, z0 + 5, B.MC_GLOWSTONE);
      api.box(x0 + 5, roof + 3, z0 + 2, x0 + 5, roof + 3, z0 + 2, B.MC_GLOWSTONE);
    }

    // --- Galleries inside the dam: a stair cut from the plateau, a passage
    // behind the face and embrasures over the basin and into the chute.
    const floor = 41;
    for (const side of [-1, 1]) {
      const zi = k => (side < 0 ? 148 - k : 172 + k);
      // Stair cut and cross passage.
      for (let x = 322; x <= damAxis(zi(1)) + 7; x++) for (let k = 0; k <= 2; k++) {
        const z = zi(k), step = clamp(PLATEAU - (x - 322), floor, PLATEAU);
        api.clear(x, step + 1, z, x, x < damWest(z) ? PLATEAU + 6 : floor + 3, z);
        api.set(x, step, z, B.CONCRETE);
      }
      // Passage behind the downstream face.
      for (let k = 0; k <= 38; k++) {
        const z = zi(k), gx = damAxis(z) + 5;
        api.clear(gx, floor + 1, z, gx + 2, floor + 3, z);
        api.box(gx, floor, z, gx + 2, floor, z, B.CONCRETE);
        if (k % 8 === 4) api.set(gx + 1, floor + 4, z, B.MC_GLOWSTONE);
        if (k % 7 < 2 && k > 5) {
          for (let d = 1; d <= 6; d++) api.clear(gx + 2 + d, floor + 2 - (d >> 1), z, gx + 2 + d, floor + 3, z);
        }
      }
      // Chute-side embrasures.
      for (const wx of [334, 335, 339, 340, 344]) {
        for (let d = 1; d <= 3; d++) {
          const z = side < 0 ? 148 + d : 172 - d;
          api.clear(wx, floor + 2 - (d > 2 ? 1 : 0), z, wx, floor + 3, z);
        }
      }
      api.set(331, floor + 4, zi(1), B.MC_GLOWSTONE);
    }

    // --- Spillway chute: joint lines, baffle blocks as cover along both walls.
    for (let x = CHUTE.top; x <= CHUTE.foot; x++) for (let z = CHUTE.z0; z <= CHUTE.z1; z++) {
      if (api.kindAt(x, z) === 1) continue;
      api.paintTop(x, z, x % 7 === 0 ? B.STONE : B.CONCRETE);
    }
    for (let x = 328; x <= 372; x += 6) for (const z of [152, 168]) {
      const y = api.floorY(x, z);
      api.box(x, y, z, x + 1, y + 1, z, B.PALE);
    }
    for (const z of [149, 171]) api.lamp(365, z, 5);

    // --- Turbine hall: brick piers, tall windows, a barrel roof, three generator sets.
    {
      const { x0, x1, z0, z1 } = TURBINE, y0 = LOW + 1, eave = y0 + 8, cx = (x0 + x1) / 2, R = (x1 - x0) / 2;
      const arc = x => eave + Math.round(7 * Math.sqrt(Math.max(0, 1 - ((x - cx) / (R + 0.6)) ** 2)));
      api.box(x0, LOW - 1, z0, x1, LOW, z1, B.CONCRETE);
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const side = x === x0 || x === x1, gable = z === z0 || z === z1;
        if (side) {
          const pier = (z - z0) % 4 === 0;
          for (let y = y0; y <= eave; y++) {
            api.set(x, y, z, pier ? B.WHITE_PLASTER : y >= y0 + 2 && y <= y0 + 6 ? B.GLASS : B.BRICK);
          }
        } else if (gable) {
          for (let y = y0; y <= arc(x); y++) {
            const win = y >= y0 + 5 && y <= y0 + 6 && (x - x0) % 3 === 1;
            api.set(x, y, z, win ? B.GLASS : B.BRICK);
          }
        }
        const top = arc(x), next = Math.min(arc(x - 1), arc(x + 1));
        for (let y = Math.min(top, next + 1); y <= top; y++) api.set(x, y + 1, z, (z - z0) % 8 === 4 ? B.METAL : B.CORRUGATED_STEEL);
      }
      const mz = (z0 + z1) >> 1;
      api.clear(x1, y0, mz - 2, x1, y0 + 5, mz + 2);
      api.clear(x0, y0, mz - 1, x0, y0 + 3, mz + 1);
      api.clear(cx - 1, y0, z0, cx + 1, y0 + 3, z0);
      for (const gz of [z0 + 7, mz, z1 - 7]) {
        api.cylinder(cx - 3, gz, 2.6, y0, y0 + 2, B.METAL);
        api.cylinder(cx - 3, gz, 1.4, y0 + 3, y0 + 4, B.BUS_YELLOW);
        api.box(cx + 3, y0, gz - 1, cx + 5, y0 + 2, gz + 1, B.RUST);
      }
      for (let z = z0 + 6; z < z1; z += 10) api.box(cx, y0, z, cx, arc(cx), z, B.METAL);
      // Penstocks from the dam face down into the west wall.
      for (const pz of [191, 200, 209]) {
        let sx = damLip(pz) + 2;
        while (api.heightAt(sx, pz) > 47) sx++;
        const sy = api.heightAt(sx, pz) + 1, ex = x0, ey = y0 + 5;
        for (let x = sx; x < ex; x++) {
          const t = (x - sx) / Math.max(1, ex - sx), y = Math.round(lerp(sy, ey, t)), yn = Math.round(lerp(sy, ey, (x + 1 - sx) / Math.max(1, ex - sx)));
          api.box(x, Math.min(y, yn), pz - 1, x, y + 1, pz + 1, B.RUST);
          if ((x - sx) % 3 === 1 && api.floorY(x, pz) < yn) api.box(x, api.floorY(x, pz), pz, x, yn - 1, pz, B.CONCRETE);
        }
      }
    }

    // --- Intake tower in the lake, with a balcony and a footbridge to the crest.
    {
      const { x, z } = TOWER, deck = CREST;
      api.cylinder(x, z, 4, api.floorY(x, z), deck - 1, B.CONCRETE, { hollow: true });
      api.box(x, api.floorY(x, z), z, x, deck - 1, z, B.CONCRETE);
      api.disc(x, z, 6.2, deck, B.PALE);
      api.cylinder(x, z, 6.2, deck + 1, deck + 1, B.COBBLE_WALL, { hollow: true });
      api.clear(x + 5, deck + 1, z - 1, x + 7, deck + 1, z + 1);
      api.cylinder(x, z, 4, deck + 1, deck + 13, B.WHITE_PLASTER, { hollow: true });
      api.clear(x + 3, deck + 1, z, x + 5, deck + 3, z);
      for (const [dx, dz] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) {
        api.box(x + dx, deck + 8, z + dz, x + dx, deck + 10, z + dz, B.GLASS);
      }
      api.cylinder(x, z, 4.6, deck + 6, deck + 6, B.CONCRETE, { hollow: true });
      api.disc(x, z, 4, deck + 14, B.CONCRETE);
      for (let k = 0; k <= 6; k++) api.disc(x, z, 5.4 - k * 0.85, deck + 14 + k, B.TERRACOTTA_ROOF);
      api.box(x, deck + 21, z, x, deck + 26, z, B.METAL);
      api.set(x, deck + 27, z, B.MC_GLOWSTONE);
      const end = damWest(z);
      api.box(x + 6, deck, z - 2, end - 1, deck, z + 2, B.CONCRETE);
      for (let bx = x + 7; bx < end; bx++) for (const dz of [-2, 2]) api.set(bx, deck + 1, z + dz, B.COBBLE_WALL);
      for (const px of [x + 11, x + 18]) {
        if (px < end) api.box(px, api.floorY(px, z), z - 1, px, deck - 1, z + 1, B.STONE);
      }
      // Birches and reeds on the shore.
      const rand = api.rng(421);
      for (let k = 0; k < 90; k++) {
        const tx = 290 + Math.floor(rand() * 40), tz = 94 + Math.floor(rand() * 52), r = lakeR(tx, tz);
        if (r < 1.02 || r > 1.3 || tx >= damWest(tz) - 1 || api.isLane(tx, tz) || api.isReserved(tx, tz) || (tx >= 316 && tz > 138)) continue;
        if (k % 5 === 0 && tz > 97) api.tree(tx, tz, { kind: 'birch', h: 5 + (k % 3), seed: k });
        else api.box(tx, api.floorY(tx, tz), tz, tx, api.floorY(tx, tz) + (k & 1), tz, B.LEAVES);
      }
    }

    // --- Cement silos by the chute foot.
    for (const [cx, cz, h] of [[361, 139, 15], [370, 136, 18]]) {
      const y = api.floorY(cx, cz);
      api.cylinder(cx, cz, 3.2, y, y + h, B.WHITE_PLASTER, { hollow: true });
      for (let yy = y + 4; yy < y + h; yy += 5) api.cylinder(cx, cz, 3.2, yy, yy, B.RUST, { hollow: true });
      api.disc(cx, cz, 3.2, y + h, B.METAL);
      api.dome(cx, y + h, cz, 3.2, B.METAL, { from: 0, to: 1 });
      api.box(cx, y + h + 4, cz, cx, y + h + 6, cz, B.METAL);
    }

    // --- Switchyard in the north basin: transformers, gantries, a broken fence.
    {
      const post = (x, z, h, id) => api.box(x, api.floorY(x, z), z, x, api.floorY(x, z) + h - 1, z, id);
      for (const z of [110, 119, 128]) {
        const x = 366, y = api.floorY(x, z);
        api.box(x, y, z, x + 3, y + 2, z + 3, B.METAL);
        api.box(x - 1, y, z + 1, x - 1, y + 1, z + 2, B.RUST);
        for (const dx of [0, 3]) { api.box(x + dx, y + 3, z + 1, x + dx, y + 4, z + 1, B.ACCENT); api.set(x + dx, y + 5, z + 1, B.PALE); }
      }
      for (const x of [361, 376]) {
        for (const z of [106, 118, 130]) post(x, z, 9, B.METAL);
        const y = api.floorY(x, 118) + 9;
        api.box(x, y, 106, x, y, 130, B.METAL);
      }
      for (let z = 103; z <= 134; z++) for (const x of [357, 380]) {
        if (hash2i(x, z >> 2, 431) < 0.28) continue;
        if (z % 3 === 0) post(x, z, 2, B.TIMBER);
        else api.set(x, api.floorY(x, z) + 1, z, B.PLANK);
      }
    }

    // --- Pylons: tapered lattice masts with two cross arms, seen from far away.
    const pylon = (cx, cz, h) => {
      let y0 = 0, lo = 96;
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
        y0 = Math.max(y0, api.floorY(cx + dx, cz + dz));
        lo = Math.min(lo, api.heightAt(cx + dx, cz + dz));
      }
      const at = t => Math.round(lerp(3, 1, t));
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        api.pillar(cx + sx * 3, cz + sz * 3, y0, B.CONCRETE);
        api.line([cx + sx * 3, y0, cz + sz * 3], [cx + sx, y0 + h, cz + sz], B.METAL);
      }
      for (let y = 5; y < h; y += 6) {
        const r = at(y / h);
        api.hollow(cx - r, y0 + y, cz - r, cx + r, y0 + y, cz + r, B.METAL);
      }
      api.box(cx - 1, y0 + h, cz - 1, cx + 1, y0 + h, cz + 1, B.METAL);
      for (const [dy, arm] of [[h - 3, 7], [h - 9, 5]]) {
        // A deck across the legs carries the arm.
        const r = Math.ceil(lerp(3, 1, dy / h));
        api.box(cx - r, y0 + dy, cz - r, cx + r, y0 + dy, cz + r, B.METAL);
        api.box(cx, y0 + dy, cz - arm, cx, y0 + dy, cz + arm, B.METAL);
        api.box(cx - 2, y0 + dy, cz, cx + 2, y0 + dy, cz, B.METAL);
        for (const s of [-1, 1]) api.box(cx, y0 + dy - 2, cz + s * arm, cx, y0 + dy - 1, cz + s * arm, B.ACCENT);
      }
      api.box(cx, y0 + h + 1, cz, cx, y0 + h + 4, cz, B.METAL);
      api.set(cx, y0 + h + 5, cz, B.MC_GLOWSTONE);
    };
    pylon(366, 93, 30);
    pylon(366, 227, 30);
    pylon(244, 54, 27);
    pylon(240, 112, 25);
    pylon(318, 224, 24);

    // --- Serpentines: guard stones along every drop, lamps on the hairpins.
    for (let z = 24; z <= 296; z++) for (let x = 292; x <= 390; x++) {
      const zn = north(z);
      if (zn > 87) continue;
      const d = nearPath(SURFACE_N, x + 0.5, zn + 0.5).d;
      if (d < 9 || d > ROAD_HALF) continue;
      const g = api.heightAt(x, z);
      let drop = 0;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) drop = Math.max(drop, g - api.heightAt(x + dx, z + dz));
      if (drop >= 2 && (x + z) % 5 < 3 && !api.isLane(x, z) && !inHaul(x, zn)) api.set(x, g + 1, z, B.COBBLE_WALL);
    }
    for (const [x, z] of [[373, 30], [333, 84], [308, 33]]) {
      api.lamp(x, z, 5);
      api.lamp(x, 320 - z, 5);
    }

    // --- Knolls: sandbags facing down the switchbacks.
    for (const zk of [KNOLL.z0, 320 - KNOLL.z0]) {
      const dir = zk < 160 ? 1 : -1;
      for (let k = 0; k <= 10; k++) {
        if (k % 4 === 3) continue;
        api.set(KNOLL.x1, KNOLL.top + 1, zk + dir * k, B.SAND);
      }
      for (let x = KNOLL.x0 + 2; x < KNOLL.x1; x++) if (x % 3) api.set(x, KNOLL.top + 1, zk, B.SAND);
    }

    // --- Exit bunkers where the serpentines reach the plateau.
    for (const [z0, door] of [[29, 's'], [284, 'n']]) {
      const b = api.building(264, z0, 10, 7, { h: 4, wall: B.CONCRETE, roof: B.CONCRETE, door });
      for (let z = z0 + 1; z < z0 + 6; z += 2) api.set(273, b.y + 1, z, B.AIR);
      for (let x = 266; x < 273; x += 2) api.set(x, b.y + 1, door === 's' ? z0 : z0 + 6, B.AIR);
    }

    // --- Dam keeper's house on the plateau and the workers' cottages below.
    api.house(296, 199, 12, 9, { floors: 2, door: 'n', wall: B.WHITE_PLASTER });
    api.wall([[294, 195], [310, 195]], { h: 1, id: B.PLANK, gapEvery: 6 });
    api.house(229, 232, 9, 7, { door: 'e', wall: B.DUST_PLASTER });
    api.house(233, 248, 10, 7, { floors: 2, door: 'e' });
    api.house(240, 272, 9, 7, { door: 'n', wall: B.DUST_PLASTER, ruin: 0.55 });
    api.house(230, 82, 9, 7, { door: 'e', ruin: 0.6 });
    api.hedge([[228, 228], [246, 228], [247, 244]], { h: 2, seed: 7 });
    api.padMark(252, 118, 8);

    // --- Field works around the post: sandbag arcs on the spillway mouth and both road exits.
    for (const pts of [
      [[316, 143], [321, 145], [324, 149]], [[316, 177], [321, 175], [324, 171]],
      [[292, 98], [294, 104], [294, 111]], [[292, 222], [294, 216], [294, 209]],
      [[300, 134], [306, 144]], [[300, 186], [306, 176]],
    ]) api.wall(pts, { h: 1, id: B.SAND });
    for (const [x, z] of [[299, 147], [299, 174], [322, 184], [272, 100], [272, 236]]) {
      const y = api.floorY(x, z);
      api.box(x, y, z, x + 1, y, z + 1, B.DUST_CRATE);
      api.set(x, y + 1, z, B.DUST_CRATE);
    }

    // --- The basin: craters, boulders, tank traps and dead trees under the dam.
    for (const [x, z, r] of [[378, 143, 4], [374, 178, 5], [384, 104, 4], [382, 216, 4], [353, 178, 3]]) api.crater(x, z, r);
    api.scatter(16, 441, (x, z) => {
      const y = api.floorY(x, z);
      api.box(x - 1, y, z, x + 1, y, z, B.RUST);
      api.box(x, y, z - 1, x, y, z + 1, B.RUST);
      api.box(x, y + 1, z, x, y + 2, z, B.RUST);
    }, { x0: 356, z0: 102, x1: 390, z1: 220, pad: 2 });
    api.scatter(26, 442, (x, z, rand) => api.rock(x, z, 1.3 + rand() * 2, { id: rand() < 0.5 ? B.DUST_ROCK : B.STONE }),
      { x0: 350, z0: 100, x1: 390, z1: 220, pad: 2 });
    api.scatter(12, 443, (x, z, rand) => api.tree(x, z, { kind: 'dead', h: 4 + (rand() * 3 | 0), seed: x + z }),
      { x0: 352, z0: 100, x1: 390, z1: 220, pad: 2 });
    api.wreck(383, 124, { type: 'tank', along: 'z' });
    api.wreck(384, 196, { type: 'truck', along: 'z' });

    // --- Rockfalls close the valley mouths, so the flank waves take the serpentines.
    for (const flip of [false, true]) for (let x = 383; x < bounds.x1 + 12; x++) for (let zn = 83; zn <= 130; zn++) {
      // A broad heap at the spur's end, narrowing to a bank along the sector edge.
      const west = zn <= 103 ? 382 : 392 + ((zn - 103) >> 3);
      const z = flip ? 320 - zn : zn, edge = Math.min(zn - 82, 131 - zn, (x - west) * 2, bounds.x1 + 12 - x);
      if (edge <= 0) continue;
      const top = LOW + Math.min(5 + edge * 2, 12) + Math.round(3 * api.noise(x, z, 6, 412));
      const g = api.heightAt(x, z);
      for (let y = g + 1; y <= top; y++) api.set(x, y, z, (y + (x >> 2)) % 5 < 2 ? B.DUST_ROCK : B.STONE);
    }

    // --- Vegetation: pines on the hills and the spurs, bushes and boulders on the plateau.
    const bush = (x, z, rand) => {
      if (inCut(x, z) || inHaul(x, north(z))) return;
      const y = api.floorY(x, z), r = 1 + (rand() < 0.4 ? 1 : 0);
      for (let dy = 0; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dz * dz + dy * dy * 1.8 > r * r + 0.5) continue;
        for (let yy = api.floorY(x + dx, z + dz); yy <= y + dy; yy++) api.set(x + dx, yy, z + dz, B.LEAVES);
      }
    };
    const pine = (x, z, rand) => { if (!inCrest(x, z)) api.tree(x, z, { kind: 'pine', h: 6 + (rand() * 5 | 0), seed: x * 5 + z }); };
    api.scatter(70, 444, pine, { x0: 224, z0: 24, x1: 266, z1: 296, pad: 2 });
    api.scatter(18, 445, pine, { x0: 342, z0: 84, x1: 390, z1: 101, pad: 1 });
    api.scatter(18, 446, pine, { x0: 342, z0: 219, x1: 390, z1: 236, pad: 1 });
    api.scatter(26, 447, bush, { x0: 226, z0: 30, x1: 330, z1: 290, pad: 3 });
    api.scatter(16, 448, (x, z, rand) => { if (!inCut(x, z) && !inHaul(x, north(z))) api.rock(x, z, 1.4 + rand() * 1.8, { id: B.STONE }); },
      { x0: 270, z0: 62, x1: 328, z1: 258, pad: 3 });
    // Pines clinging to the flank rock, above the roads.
    const rand = api.rng(449);
    for (let k = 0, placed = 0; k < 900 && placed < 46; k++) {
      const x = 292 + Math.floor(rand() * 98), zn = 24 + Math.floor(rand() * 60), z = rand() < 0.5 ? zn : 320 - zn;
      if (nearPath(SURFACE_N, x + 0.5, north(z) + 0.5).d < ROAD_HALF + 1.5 || api.isLane(x, z)) continue;
      if (inRect(x, north(z), KNOLL) || inKnollRamp(x, north(z)) || inHaul(x, north(z)) || inCrestRampN(x, z) || inDamZ(z)) continue;
      pine(x, z, rand);
      placed++;
    }
  },
};
