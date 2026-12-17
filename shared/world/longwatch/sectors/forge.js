// THE FORGE: the Choir's foundry at the east end and the skyline of the mode.
// West to east: scorched spillover with dead trees and wrecks, two belfry
// pylons on slag shoulders, assembly gantries and two landing fields, two
// bell-shaped smelters, the great gate and behind it the organ of smokestacks.
// No command post; the bravo Conquest base lives here. See paint.js for the
// sector contract and api.
import * as B from '../../blocks.js';
import { clamp, fbm, hash2i, inRect, nearPath, smoothstep, YAW_EAST } from '../util.js';

const bounds = { x0: 882, x1: 1024 };

const YAW_WEST = -YAW_EAST;
const FIELDS = [
  { x0: 908, x1: 960, z0: 30, z1: 104 },
  { x0: 908, x1: 960, z0: 218, z1: 288 },
];
/** Slag heaps [x, z, radiusX, radiusZ, height], rounded and walkable. */
const HEAPS = [
  [893, 111, 18, 23, 9], [893, 210, 17, 22, 8], [982, 34, 28, 22, 10], [978, 294, 30, 20, 10],
  [924, 146, 9, 6, 2], [951, 185, 9, 6, 2], [875, 113, 11, 17, 3], [874, 214, 11, 15, 3],
];
/** Slag ponds [x, z, radiusX, radiusZ], shallow and glowing. */
const PONDS = [[906, 133, 6.5, 4.5], [904, 188, 6.5, 4], [899, 229, 6, 4.5], [979, 82, 4.5, 3]];
/** Glowing fissures running out of the works to the west. */
const FISSURES = [
  [[976, 149], [958, 144], [947, 136], [932, 138], [919, 131], [906, 133]],
  [[976, 172], [958, 179], [946, 186], [929, 184], [917, 188], [904, 188]],
  [[953, 117], [946, 108], [930, 107], [915, 100], [901, 108], [886, 101], [874, 104]],
  [[953, 205], [944, 213], [928, 214], [913, 222], [899, 229], [884, 222], [872, 226]],
  [[906, 133], [896, 142], [884, 145], [872, 138]],
  [[904, 188], [893, 181], [882, 187], [871, 182]],
  [[932, 138], [926, 149]], [[929, 184], [923, 172]], [[915, 100], [911, 91]], [[913, 222], [909, 236]],
];

const ellipse = (x, z, cx, cz, rx, rz) => Math.hypot((x - cx) / rx, (z - cz) / rz);
const pondAt = (x, z) => {
  let d = Infinity;
  for (const [cx, cz, rx, rz] of PONDS) {
    if (Math.abs(x - cx) > rx * 2 || Math.abs(z - cz) > rz * 2) continue;
    d = Math.min(d, ellipse(x, z, cx, cz, rx, rz) + 0.3 * fbm(x / 5, z / 5, 2, 611));
  }
  return d;
};
const fissureAt = (x, z) => {
  const wx = x + 2.4 * fbm(x / 7, z / 7, 2, 612), wz = z + 2.4 * fbm(x / 7, z / 7, 2, 613);
  return FISSURES.some(p => nearPath(p, wx + 0.5, wz + 0.5).d < 0.72);
};
function fieldTop(x, z, f) {
  const cx = (f.x0 + f.x1) / 2, cz = (f.z0 + f.z1) / 2, d = Math.hypot(x - cx, z - cz);
  if (Math.abs(d - 21) < 0.75) return B.MOLTEN;
  if (Math.abs(d - 14) < 0.6) return B.PALE;
  if (d < 11 && (Math.abs(x - cx) < 1.1 || Math.abs(z - cz) < 1.1)) return B.PALE;
  if (x === f.x0 || x === f.x1 || z === f.z0 || z === f.z1) return ((x + z) >> 1) & 1 ? B.BUS_YELLOW : B.ASPHALT;
  if ((x - f.x0) % 9 === 0 || (z - f.z0) % 9 === 0) return B.CONCRETE;
  return fbm(x / 9, z / 9, 2, 614) > 0.34 ? B.SCORCHED_EARTH : B.ASPHALT;
}

/** The bravo Conquest base: HQ spawns and its hull pads. */
const base = {
  team: 'bravo', name: 'The Forge', x: 966.5, z: 160.5, radius: 34,
  spawns: [[972, 146], [972, 152], [972, 158], [972, 164], [972, 170], [972, 176], [962, 150], [962, 172]].map(([x, z]) => [x + 0.5, z + 0.5]),
  vehiclePads: [
    { type: 'tank', x: 940.5, z: 146.5, yaw: YAW_WEST },
    { type: 'jeep', x: 940.5, z: 175.5, yaw: YAW_WEST },
    { type: 'jeep_at', x: 918.5, z: 177.5, yaw: YAW_WEST },
    { type: 'helicopter', x: 932.5, z: 68.5, yaw: YAW_WEST },
  ],
};

const lanes = [
  { id: 'north', points: [[882, 64], [986, 92]] },
  { id: 'center', points: [[882, 160], [970, 160]] },
  { id: 'south', points: [[882, 256], [966, 250]] },
];

const roads = [
  { id: 'forge-main', kind: 'paved', width: 9, points: [[882, 160], [984, 160]] },
  { id: 'forge-north', kind: 'dirt', width: 6, points: [[882, 64], [916, 79], [946, 98], [952, 134], [960, 152]] },
  { id: 'forge-south', kind: 'dirt', width: 6, points: [[882, 256], [916, 242], [946, 224], [952, 188], [960, 168]] },
];

// ---------------------------------------------------------------- set pieces
// Everything stands on the ground or on something that does: overhangs stay
// inside the material spans (masonry 6, heavy 10), so a hit brings down what
// it should and nothing hangs in the air.

const PIPES = [22, 27, 32, 38, 44, 49, 54, 49, 44, 38, 32, 27, 22].map((h, k) => ({
  h,
  x: Math.round(1002 - 6 * ((k - 6) / 6) ** 2),
  z: Math.round(96 + k * 128 / 12),
  r: [3.2, 3.2, 3.4, 3.6, 3.8, 4, 4.6, 4, 3.8, 3.6, 3.4, 3.2, 3.2][k],
}));
const COOLING = [{ x: 989, z: 240, r: 10, h: 31 }, { x: 999, z: 270, r: 8, h: 24 }];

/** Cells of a ring of radius r (one voxel thick) around (cx, cz): fn(x, z, dx, dz). */
function ring(cx, cz, r, fn, thick = 1) {
  for (let z = Math.floor(cz - r - 1); z <= Math.ceil(cz + r + 1); z++) {
    for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
      const d = Math.hypot(x - cx, z - cz);
      if (d > r + 0.3 || d < r + 0.3 - thick) continue;
      fn(x, z, x - cx, z - cz);
    }
  }
}

/** One organ pipe: plinth, conical foot, glowing mouth, bone body with brass collars, scooped top. */
function organPipe(api, { x: cx, z: cz, r, h }) {
  const y0 = api.floorY(cx, cz), top = Math.min(93, y0 + h);
  api.cylinder(cx, cz, r + 1, y0 - 3, y0 + 2, B.SOOT_BRICK);
  const foot = Math.round(r * 2);
  for (let k = 0; k <= foot; k++) {
    const rr = r * (0.6 + 0.4 * k / foot), y = y0 + 3 + k;
    ring(cx, cz, rr, (x, z) => api.set(x, y, z, B.CORRUGATED_STEEL), 1.8);
  }
  // The mouths sit above the screen wall, so the whole row glows toward Dornfeld.
  const mouthH = r >= 4 ? 6 : 5, mouth = Math.max(y0 + 5 + foot, Math.min(53, top - mouthH - 6));
  for (let y = y0 + 4 + foot; y <= top; y++) {
    const collar = (top - y) % 11 === 5, dark = top - y < 4;
    ring(cx, cz, r, (x, z, dx, dz) => {
      // The top is cut on a slant toward the west, showing the glowing throat.
      if (y > top - Math.round(3.5 * clamp(-dx / r, 0, 1))) return;
      const west = -dx / (Math.hypot(dx, dz) || 1);
      if (y >= mouth && y < mouth + mouthH && west > (y - mouth < mouthH - 1 ? 0.8 : 0.92)) return;
      const lip = y === mouth + mouthH && west > 0.8;
      api.set(x, y, z, lip || collar ? B.MC_GOLD : dark ? B.ROOF : B.PALE);
    }, 1.5);
  }
  // Fire behind the mouth and in the throat.
  api.cylinder(cx, cz, r - 1.3, y0, mouth + mouthH, B.MOLTEN);
  api.cylinder(cx, cz, r - 1, top - 5, top - 4, B.MOLTEN);
  api.cylinder(cx, cz, 1, mouth + mouthH, top - 6, B.SOOT_BRICK);
}

/** The screen wall in front of the organ: pointed windows with fire behind them. */
function choirScreen(api) {
  for (let z = 94; z <= 226; z++) {
    if (z >= 144 && z <= 176) continue;
    const y0 = api.floorY(990, z), phase = (z - 94) % 11;
    const top = 48 + (phase < 2 ? 3 : phase < 3 || phase > 9 ? 1 : 0);
    const half = Math.abs(phase - 6);
    for (let y = y0 - 1; y <= top; y++) {
      const window = y >= 41 && half <= 2 && y <= 46 - half;
      api.set(990, y, z, window ? B.AIR : B.SOOT_BRICK);
      api.set(991, y, z, window ? (y === 41 ? B.MC_GLOWSTONE : B.MOLTEN) : B.SOOT_BRICK);
    }
  }
}

/** The great gate: two bone towers with spires, a brass pointed arch and a furnace behind it. */
function greatGate(api) {
  const y0 = api.floorY(987, 160);
  for (const z0 of [144, 170]) {
    const x0 = 984, x1 = 990, z1 = z0 + 6, top = y0 + 31;
    api.box(x0, y0 - 6, z0, x1, y0 + 3, z1, B.SOOT_BRICK);
    for (let y = y0 + 4; y <= top; y++) {
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        if (x !== x0 && x !== x1 && z !== z0 && z !== z1) continue;
        const corner = (x === x0 || x === x1) && (z === z0 || z === z1), band = (y - y0) % 10 === 0;
        const slit = x === x0 && z === z0 + 3 && (y - y0) % 10 >= 2 && (y - y0) % 10 <= 7;
        api.set(x, y, z, slit ? B.MC_GLOWSTONE : band ? B.MC_GOLD : corner ? B.SOOT_BRICK : B.PALE);
      }
    }
    api.box(x0 + 3, y0 + 4, z0 + 3, x0 + 3, top + 4, z0 + 3, B.RUST);
    for (let k = 0; k < 4; k++) {
      api.box(x0 + k, top + 1 + 2 * k, z0 + k, x1 - k, top + 2 + 2 * k, z1 - k, B.ROOF);
    }
    api.box(x0 + 3, top + 9, z0 + 3, x0 + 3, Math.min(94, top + 12), z0 + 3, B.MOLTEN);
  }
  // Pointed arch between the towers, z 151..169, with the fire wall behind it.
  const spring = y0 + 10;
  for (let z = 151; z <= 169; z++) {
    const u = Math.abs(z - 160);
    const open = u <= 7 ? spring + Math.floor(Math.sqrt(Math.max(0, 196 - (u + 7) ** 2)) * 0.75) : -1;
    for (let y = y0 - 6; y <= y0 + 25; y++) {
      const solid = y < y0 || y > open;
      for (let x = 986; x <= 988; x++) {
        if (!solid) continue;
        const d = y - open;
        let id = B.SOOT_BRICK;
        if (y >= y0 && d <= 2) id = x === 986 ? B.MC_GOLD : B.RUST;
        const rose = Math.hypot(u, y - (y0 + 21));
        if (x === 986 && (Math.abs(rose - 3.1) < 0.55 || rose < 1.2)) id = B.MC_GLOWSTONE;
        api.set(x, y, z, id);
      }
      api.set(990, y, z, y < y0 || y > spring + 11 ? B.SOOT_BRICK : (hash2i(z, y, 615) < 0.82 ? B.MOLTEN : B.SOOT_BRICK));
      api.set(991, y, z, B.SOOT_BRICK);
    }
  }
}

/** A smelter in the shape of a bell: glowing seams, a furnace mouth to the west, a stack on the crown. */
function bellSmelter(api, cx, cz) {
  const y0 = api.floorY(cx, cz), H = 28;
  const profile = [[0, 13], [0.06, 11.6], [0.25, 10.3], [0.5, 9.3], [0.68, 8.2], [0.82, 6.6], [0.92, 4.6], [1, 3]];
  const radiusAt = (t) => {
    for (let k = 1; k < profile.length; k++) {
      if (t > profile[k][0]) continue;
      const [a, ra] = profile[k - 1], [b, rb] = profile[k];
      return ra + (rb - ra) * (t - a) / (b - a);
    }
    return profile.at(-1)[1];
  };
  api.cylinder(cx, cz, 13, y0 - 4, y0 - 1, B.SOOT_BRICK);
  let above = 13;
  for (let k = 0; k <= H; k++) {
    const t = k / H, R = radiusAt(t), y = y0 + k;
    ring(cx, cz, R, (x, z, dx, dz) => {
      const a = Math.atan2(dz, dx), west = -dx / (Math.hypot(dx, dz) || 1);
      // Arched furnace mouth facing the players.
      const u = Math.abs(dz);
      if (dx < 0 && west > 0.7 && k < 9 - 0.55 * u * u / 2 && u <= 4) return;
      const seamAt = (a + Math.PI) / (Math.PI / 4) + 0.5 + 0.16 * Math.sin(k * 0.7);
      const seam = t > 0.09 && t < 0.72 && Math.abs(seamAt - Math.round(seamAt)) < 0.55 / R;
      let id = t < 0.55 && !(dx < 0 && u <= 5 && k < 12) ? B.SOOT_BRICK : B.CORRUGATED_STEEL;
      if (k < 2 || k === 17) id = B.MC_GOLD;
      else if (seam) id = B.MOLTEN;
      api.set(x, y, z, id);
    }, Math.max(1.5, above - R + 1.2));
    above = R;
  }
  api.cylinder(cx, cz, 2.6, y0, y0 + H, B.RUST);
  api.cylinder(cx, cz, 5.5, y0, y0 + 1, B.MOLTEN);
  api.cylinder(cx, cz, 3.2, y0 + 2, y0 + 6, B.MOLTEN);
  const top = y0 + H + 14;
  for (let y = y0 + H + 1; y <= top; y++) {
    api.cylinder(cx, cz, 2.6, y, y, y === top ? B.MOLTEN : (top - y) % 6 === 3 ? B.MC_GOLD : B.PALE, { hollow: true });
  }
  // Molten runner out of the mouth.
  api.road([[cx - 27, cz], [cx - 7, cz]], { width: 2.4, id: B.MOLTEN });
  for (let x = cx - 27; x <= cx - 14; x++) for (const z of [cz - 2, cz + 2]) {
    if (hash2i(x >> 1, z, 616) < 0.75) api.set(x, api.floorY(x, z), z, B.SOOT_BRICK);
  }
}

/** Belfry pylon at the entrance: tapering shaft, an open bell chamber and a spire. */
function belfry(api, cx, cz) {
  let lo = Infinity, hi = -Infinity;
  for (let z = cz - 3; z <= cz + 3; z++) for (let x = cx - 3; x <= cx + 3; x++) {
    lo = Math.min(lo, api.heightAt(x, z)); hi = Math.max(hi, api.heightAt(x, z));
  }
  const y0 = hi + 1;
  api.box(cx - 3, lo, cz - 3, cx + 3, y0 + 2, cz + 3, B.SOOT_BRICK);
  for (let y = y0 + 3; y <= y0 + 20; y++) {
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      if (Math.abs(dx) !== 2 && Math.abs(dz) !== 2) continue;
      const corner = Math.abs(dx) === 2 && Math.abs(dz) === 2;
      const slit = (dx === -2 && dz === 0 || dz !== 0 && dx === 0) && (y - y0) % 7 >= 2 && (y - y0) % 7 <= 5;
      api.set(cx + dx, y, cz + dz, slit ? B.MC_GLOWSTONE : (y - y0) % 7 === 0 ? B.MC_GOLD : corner ? B.SOOT_BRICK : B.PALE);
    }
  }
  const deck = y0 + 21;
  api.box(cx - 3, deck, cz - 3, cx + 3, deck, cz + 3, B.CORRUGATED_STEEL);
  for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) api.box(cx + dx, deck + 1, cz + dz, cx + dx, deck + 7, cz + dz, B.PALE);
  // The bell rests on a yoke in the middle of the chamber.
  api.box(cx, deck + 1, cz, cx, deck + 1, cz, B.MC_GLOWSTONE);
  for (const [dy, r] of [[2, 2.3], [3, 1.9], [4, 1.6], [5, 1.1]]) api.cylinder(cx, cz, r, deck + dy, deck + dy, B.MC_GOLD);
  api.box(cx - 3, deck + 8, cz - 3, cx + 3, deck + 8, cz + 3, B.CORRUGATED_STEEL);
  for (let k = 0; k < 4; k++) api.box(cx - 3 + k, deck + 9 + 2 * k, cz - 3 + k, cx + 3 - k, deck + 10 + 2 * k, cz + 3 - k, k < 3 ? B.PALE : B.MC_GOLD);
  api.box(cx, deck + 17, cz, cx, deck + 20, cz, B.MOLTEN);
}

/** One walker on the assembly line. stage 1: legs, 2: torso, 3: complete. */
function walkerFrame(api, cx, cz, stage) {
  const y = api.floorY(cx, cz);
  for (const dz of [-2, 2]) {
    api.box(cx - 1, y, cz + dz, cx + 1, y, cz + dz, B.ROOF);
    api.box(cx, api.floorY(cx, cz + dz), cz + dz, cx, y + 4, cz + dz, B.SOOT_BRICK);
    api.set(cx, y + 2, cz + dz, B.MC_GOLD);
  }
  api.box(cx - 1, y + 5, cz - 2, cx + 1, y + 5, cz + 2, B.RUST);
  if (stage < 2) return;
  api.box(cx - 2, y + 6, cz - 2, cx + 1, y + 9, cz + 2, B.PALE);
  api.box(cx - 2, y + 7, cz, cx - 2, y + 8, cz, B.MOLTEN);
  if (stage < 3) return;
  api.box(cx - 1, y + 10, cz - 1, cx, y + 11, cz + 1, B.PALE);
  api.box(cx - 1, y + 11, cz - 1, cx - 1, y + 11, cz + 1, B.MC_GLOWSTONE);
  for (const dz of [-3, 3]) {
    api.box(cx - 1, y + 8, cz + dz, cx, y + 9, cz + dz, B.MC_GOLD);
    api.box(cx - 3, y + 8, cz + dz, cx - 2, y + 8, cz + dz, B.ROOF);
  }
}

/** Assembly gantry: two rows of legs, a crane bridge and three walkers in work. */
function gantry(api, x0, z0) {
  const x1 = x0 + 32, z1 = z0 + 13;
  let top = 0;
  for (let x = x0; x <= x1; x++) for (const z of [z0, z1]) top = Math.max(top, api.floorY(x, z) + 15);
  for (let x = x0; x <= x1; x += 8) {
    for (const z of [z0, z1]) {
      api.box(x, api.floorY(x, z) - 1, z, x, top, z, B.RUST);
      api.box(x - 1, api.floorY(x, z), z, x + 1, api.floorY(x, z), z, B.SOOT_BRICK);
    }
    api.box(x, top, z0, x, top, z1, B.RUST);
  }
  for (const z of [z0, z1]) api.box(x0, top, z, x1, top, z, B.RUST);
  api.box(x0 + 20, top + 1, z0 - 1, x0 + 21, top + 1, z1 + 1, B.BUS_YELLOW);
  api.box(x0 + 19, top + 2, z0 + 2, x0 + 22, top + 3, z0 + 5, B.CORRUGATED_STEEL);
  api.box(x0 + 16, top - 3, z0, x0 + 16, top - 1, z0, B.RUST);
  api.box(x0 + 16, top - 3, z0 + 1, x0 + 16, top - 3, z0 + 3, B.MC_GLOWSTONE);
  for (const x of [x0, x1]) api.set(x, top + 1, z0, B.MC_GLOWSTONE);
  [1, 2, 3].forEach((stage, k) => walkerFrame(api, x0 + 5 + k * 11, z0 + 6, stage));
}

/** A landing rib: a bone tine that rises from the field edge and hooks over it. */
function rib(api, x, z, dir) {
  const y = api.floorY(x, z), H = 16, reach = 5;
  api.box(x - 1, y - 2, z - 1, x + 2, y + 1, z + 1, B.SOOT_BRICK);
  let prev = null;
  for (let k = 0; k <= 12; k++) {
    const a = k / 12 * Math.PI / 2, p = [x, Math.round(y + H * Math.sin(a)), z + dir * Math.round(reach * (1 - Math.cos(a)))];
    if (prev) for (const dx of [0, 1]) api.line([prev[0] + dx, prev[1], prev[2]], [p[0] + dx, p[1], p[2]], k === 5 ? B.MC_GOLD : B.PALE);
    prev = p;
  }
  api.box(x, y + H + 1, prev[2], x + 1, y + H + 1, prev[2], B.MC_GLOWSTONE);
}

/** A parked ARK on its struts: a solid bone hull, so every plate is carried. */
function parkedArk(api, cx, cz) {
  const L = 15, y0 = api.floorY(cx, cz) + 3;
  for (const dx of [-9, 0, 9]) for (const dz of [-3, 3]) api.box(cx + dx, api.floorY(cx + dx, cz + dz), cz + dz, cx + dx, y0, cz + dz, B.RUST);
  for (let x = cx - L; x <= cx + L; x++) {
    const taper = Math.sqrt(Math.max(0, 1 - ((x - cx) / (L + 0.8)) ** 4));
    const rz = 4.6 * taper, ry = 3.6 * taper;
    for (let dz = -Math.ceil(rz); dz <= Math.ceil(rz); dz++) {
      const s = 1 - (dz / (rz + 0.3)) ** 2;
      if (s <= 0) continue;
      const lo = y0 + Math.round(3.6 - ry * Math.sqrt(s)), hi = y0 + Math.round(3.6 + ry * Math.sqrt(s));
      for (let y = lo; y <= hi; y++) {
        let id = y <= lo + 1 ? B.CORRUGATED_STEEL : y < y0 + 3 ? B.SOOT_BRICK : B.PALE;
        if ((x - cx + 40) % 7 === 0 && y >= y0 + 3) id = B.MC_GOLD;
        if (x < cx - L + 4 && y === y0 + 5) id = B.MC_GLOWSTONE;
        if (x > cx + L - 3 && Math.abs(dz) >= 2 && y > lo && y < hi) id = B.MOLTEN;
        api.set(x, y, cz + dz, id);
      }
    }
  }
}

/** An ARK that came down short of its field: the hull half buried, broken open and still burning. */
function crashedArk(api, cx, cz) {
  const L = 14, dirX = 0.45, dirZ = 0.89;
  for (let z = cz - L - 6; z <= cz + L + 6; z++) {
    for (let x = cx - L - 6; x <= cx + L + 6; x++) {
      if (api.isLane(x, z)) continue;
      const along = (x - cx) * dirX + (z - cz) * dirZ, across = -(x - cx) * dirZ + (z - cz) * dirX;
      const q = 1 - (along / L) ** 2 - (across / 4.6) ** 2;
      if (q <= 0) continue;
      const g = api.heightAt(x, z);
      let h = Math.round(5.4 * Math.sqrt(q) + along * 0.08);
      const torn = fbm(x / 4, z / 4, 2, 617);
      if (along > -2 && along < 4) h = Math.round(h * (0.35 + torn));
      for (let k = 1; k <= h; k++) {
        const id = k === h && torn > 0.3 ? B.MOLTEN : k >= h - 1 ? (torn > -0.2 ? B.PALE : B.SOOT_BRICK) : B.RUST;
        api.set(x, g + k, z, id);
      }
    }
  }
}

/** A walker that fell on its way west: torso on its side, legs thrown out. */
function fallenWalker(api, cx, cz) {
  const lay = (x0, z0, x1, z1, h, id) => {
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const y = api.floorY(x, z);
      api.box(x, y, z, x, y + h - 1, z, id);
    }
  };
  lay(cx - 3, cz - 2, cx + 2, cz + 2, 3, B.PALE);
  lay(cx - 2, cz - 1, cx + 1, cz + 1, 4, B.PALE);
  lay(cx - 3, cz, cx - 3, cz, 3, B.MOLTEN);
  lay(cx - 7, cz - 1, cx - 4, cz + 1, 2, B.PALE);
  lay(cx - 7, cz, cx - 7, cz, 2, B.MC_GLOWSTONE);
  lay(cx + 3, cz - 2, cx + 7, cz - 2, 2, B.SOOT_BRICK);
  lay(cx + 7, cz - 6, cx + 7, cz - 3, 1, B.SOOT_BRICK);
  lay(cx + 3, cz + 2, cx + 6, cz + 2, 1, B.SOOT_BRICK);
  lay(cx + 6, cz + 3, cx + 6, cz + 7, 1, B.SOOT_BRICK);
  lay(cx + 2, cz, cx + 3, cz, 2, B.MC_GOLD);
}

function silo(api, cx, cz, r, h) {
  const y0 = api.floorY(cx, cz), top = y0 + h;
  api.cylinder(cx, cz, r, y0 - 6, y0, B.SOOT_BRICK);
  for (let y = y0 + 1; y <= top; y++) {
    api.cylinder(cx, cz, r, y, y, (y - y0) % 7 === 6 ? B.MC_GOLD : B.CORRUGATED_STEEL, { hollow: true });
  }
  let prev = r;
  for (let k = 1, rr = r; rr > 0.5; k++, rr -= 1) {
    ring(cx, cz, rr, (x, z) => api.set(x, top + k, z, k === 1 ? B.CORRUGATED_STEEL : B.PALE), prev - rr + 1);
    prev = rr;
  }
  api.cylinder(cx, cz, 1, y0 + 1, top + Math.ceil(r), B.RUST);
}

/** Hyperbolic cooling tower on arched legs, soot-black at the lip. */
function coolingTower(api, { x: cx, z: cz, r: r0, h }) {
  const y0 = api.floorY(cx, cz);
  api.cylinder(cx, cz, r0, y0 - 8, y0 - 1, B.CONCRETE, { hollow: true });
  let prev = r0;
  for (let k = 0; k <= h; k++) {
    const t = k / h, R = r0 * (t < 0.7 ? 0.68 + 0.32 * ((t - 0.7) / 0.7) ** 2 : 0.68 + 0.13 * ((t - 0.7) / 0.3) ** 2);
    ring(cx, cz, R, (x, z, dx, dz) => {
      const s = (Math.atan2(dz, dx) + Math.PI) / (Math.PI / 6), f = Math.abs(s - Math.round(s));
      if (k < 4 && f > (k < 3 ? 0.17 : 0.34)) return;
      const soot = k > h - 4 || (k > h - 9 && hash2i(x, z + k, 618) < 0.3);
      api.set(x, y0 + k, z, soot ? B.SOOT_BRICK : B.CONCRETE);
    }, Math.abs(prev - R) + 1.25);
    prev = R;
  }
  api.cylinder(cx, cz, r0 - 2.5, y0, y0, B.MOLTEN);
}

/** Coal conveyor over the north lane, from the silos to a transfer tower by the smelter. */
function conveyor(api) {
  const x = 982, z0 = 74, z1 = 106, deck = api.floorY(x, 90) + 17;
  for (const z of [81, 99]) {
    for (const dx of [0, 1]) api.box(x + dx, api.floorY(x + dx, z) - 1, z, x + dx, deck, z, B.RUST);
  }
  api.box(x, deck, z0, x + 1, deck, z1, B.RUST);
  for (let z = z0; z <= z1; z++) {
    api.set(x, deck + 1, z, z % 8 === 2 ? B.MC_GLOWSTONE : B.CORRUGATED_STEEL);
    api.set(x + 1, deck + 1, z, B.CORRUGATED_STEEL);
  }
  for (const z of [72, 106]) {
    let lo = Infinity;
    for (let dz = 0; dz <= 4; dz++) for (let dx = -1; dx <= 3; dx++) lo = Math.min(lo, api.heightAt(x + dx, z + dz));
    api.hollow(x - 1, lo, z, x + 3, deck + 4, z + 4, B.CORRUGATED_STEEL);
    api.box(x - 1, deck + 5, z, x + 3, deck + 5, z + 4, B.ROOF);
    api.box(x - 1, deck + 1, z + 2, x - 1, deck + 2, z + 2, B.MC_GLOWSTONE);
  }
}

/** A tall burnt tree with a few bare branches. */
function deadTree(api, x, z, rand) {
  const y = api.floorY(x, z), h = 4 + Math.floor(rand() * 5);
  if (!api.get(x, y - 1, z)) return; // a crater took the ground
  api.box(x, y, z, x, y + h - 1, z, rand() < 0.25 ? B.TIMBER : B.WOOD);
  const n = 2 + Math.floor(rand() * 3), turn = Math.floor(rand() * 4);
  for (let k = 0; k < n; k++) {
    const [dx, dz] = [[1, 0], [0, 1], [-1, 0], [0, -1]][(k + turn) & 3];
    const from = y + Math.max(2, h - 1 - k - Math.floor(rand() * 2)), len = 1 + Math.floor(rand() * 2);
    api.line([x, from, z], [x + dx * len, from + 1 + Math.floor(rand() * 2), z + dz * len], B.WOOD);
  }
}

/** Czech hedgehog of rusted rail. */
function hedgehog(api, x, z) {
  const y = api.floorY(x, z);
  api.box(x, y, z, x, y + 2, z, B.RUST);
  api.box(x - 1, y, z, x + 1, y, z, B.RUST);
  api.box(x, y, z - 1, x, y, z + 1, B.RUST);
  api.box(x - 1, y + 1, z, x + 1, y + 1, z, B.RUST);
}

/** True where nothing was built yet within `pad` cells. */
function unbuilt(api, x, z, pad) {
  for (let dz = -pad; dz <= pad; dz++) for (let dx = -pad; dx <= pad; dx++) {
    if (api.topAt(x + dx, z + dz) > api.heightAt(x + dx, z + dz)) return false;
  }
  return true;
}

const WRECKS = [
  { id: 'forge-wreck-tank-north', type: 'tank', x: 888, z: 86, along: 'x' },
  { id: 'forge-wreck-truck-north', type: 'truck', x: 877, z: 124, along: 'z' },
  { id: 'forge-wreck-tank-road', type: 'tank', x: 879, z: 147, along: 'x' },
  { id: 'forge-wreck-truck-south', type: 'truck', x: 878, z: 198, along: 'x' },
  { id: 'forge-wreck-tank-south', type: 'tank', x: 908, z: 213, along: 'z' },
];

const rise = (p) => p.h + 1;
export default {
  id: 'forge',
  bounds,
  line: null,
  base,
  lanes,
  roads,
  bridges: [],
  landmarks: [
    // Ids with "chimney" get smoke plumes from the Conquest ambience (four at most).
    { id: 'organ-chimney-center', kind: 'chimney', x: PIPES[6].x, z: PIPES[6].z, rise: 54, primary: true },
    { id: 'organ-chimney-north', kind: 'chimney', x: PIPES[3].x, z: PIPES[3].z, rise: rise(PIPES[3]) },
    { id: 'organ-chimney-south', kind: 'chimney', x: PIPES[9].x, z: PIPES[9].z, rise: rise(PIPES[9]) },
    { id: 'cooling-chimney', kind: 'chimney', x: COOLING[0].x, z: COOLING[0].z, rise: COOLING[0].h },
    { id: 'forge-gate', kind: 'gate', x: 987, z: 160, rise: 26 },
    { id: 'forge-smelter-north', kind: 'smelter', x: 967, z: 116, rise: 42 },
    { id: 'forge-smelter-south', kind: 'smelter', x: 967, z: 205, rise: 42 },
    { id: 'forge-belfry-north', kind: 'tower', x: 897, z: 141, rise: 40 },
    { id: 'forge-belfry-south', kind: 'tower', x: 897, z: 180, rise: 40 },
  ],
  dressing: [
    ...WRECKS.map(({ id, type, x, z }) => ({ id, type, x, z, rise: 4 })),
    { id: 'forge-wreck-ark', type: 'truck', x: 894, z: 99, rise: 6 },
  ],
  height(x, z, base_) {
    if (FIELDS.some(f => inRect(x, z, f))) return 32;
    let h = 32 + (base_ - 30) * 0.4 + 1.2 * fbm(x / 40, z / 40, 2, 601);
    for (const [cx, cz, rx, rz, amp] of HEAPS) {
      const d = ellipse(x, z, cx, cz, rx, rz);
      if (d < 1) h += amp * (1 - smoothstep(0, 1, d)) * (1 + 0.35 * fbm(x / 11, z / 11, 2, 603));
    }
    // The organ stands on a dais over the yard.
    h += 5 * smoothstep(975, 990, x) * (1 - smoothstep(68, 84, Math.abs(z - 160)));
    const pond = pondAt(x, z);
    if (pond < 1.5) h -= 1.2 * (1 - smoothstep(0.7, 1.5, pond));
    return h;
  },
  surface(x, z, h) {
    const f = FIELDS.find(r => inRect(x, z, r));
    if (f) return fieldTop(x, z, f);
    if (fissureAt(x, z)) return B.MOLTEN;
    const pond = pondAt(x, z);
    if (pond < 1) return B.MOLTEN;
    if (pond < 1.3) return B.SOOT_BRICK;
    const n = fbm(x / 17, z / 17, 3, 602);
    if (h > 36 && x < 978) return n > 0.22 ? B.STONE : n > -0.1 ? B.GRAVEL : B.SCORCHED_EARTH;
    return n > 0.26 ? B.GRAVEL : n > -0.3 ? B.SCORCHED_EARTH : B.MUD;
  },
  paint(api) {
    // The burn spills west over Dornfeld's last fields.
    for (let z = 24; z < 297; z++) {
      for (let x = 870; x < 884; x++) {
        const t = smoothstep(866, 884, x) + 0.55 * fbm(x / 8, z / 8, 2, 619);
        if (api.kindAt(x, z) !== 0 && t < 0.95) continue;
        if (fissureAt(x, z)) api.paintTop(x, z, B.MOLTEN);
        else if (t > 0.55) api.paintTop(x, z, B.SCORCHED_EARTH);
        else if (t > 0.32) api.paintTop(x, z, hash2i(x, z, 620) < 0.6 ? B.MUD : B.SCORCHED_EARTH);
      }
    }

    for (const pipe of PIPES) organPipe(api, pipe);
    choirScreen(api);
    greatGate(api);
    bellSmelter(api, 967, 116);
    bellSmelter(api, 967, 205);
    belfry(api, 897, 141);
    belfry(api, 897, 180);
    gantry(api, 910, 113);
    gantry(api, 910, 192);
    for (const f of FIELDS) {
      for (let k = 0; k < 4; k++) {
        rib(api, f.x0 + 5 + k * 14, f.z0 + 3, 1);
        rib(api, f.x0 + 5 + k * 14, f.z1 - 3, -1);
      }
    }
    parkedArk(api, 934, 274);
    crashedArk(api, 894, 98);
    fallenWalker(api, 886, 232);
    silo(api, 988, 49, 5, 21);
    silo(api, 1000, 60, 5, 26);
    silo(api, 994, 72, 4, 17);
    conveyor(api);
    for (const t of COOLING) coolingTower(api, t);
    for (const w of WRECKS) api.wreck(w.x, w.z, { type: w.type, along: w.along });

    // Scrap palisades between the lanes and rail hedgehogs beside the roads.
    api.ruinWall([[887, 77], [889, 92]], { h: 4, id: B.RUST, seed: 621 });
    api.ruinWall([[886, 114], [889, 130]], { h: 4, id: B.RUST, seed: 622 });
    api.ruinWall([[889, 191], [886, 209]], { h: 4, id: B.RUST, seed: 623 });
    api.ruinWall([[888, 214], [886, 224]], { h: 3, id: B.CORRUGATED_STEEL, seed: 624 });
    for (const [x, z] of [[876, 150], [883, 149], [890, 150], [875, 171], [883, 170], [890, 171], [874, 78], [886, 51], [875, 240], [888, 243]]) {
      if (unbuilt(api, x, z, 1)) hedgehog(api, x, z);
    }
    // Amber candles along the main road.
    for (const x of [908, 922, 952]) for (const z of [151, 169]) {
      if (api.isReserved(x, z) || !unbuilt(api, x, z, 0)) continue;
      const y = api.floorY(x, z);
      api.box(x, y, z, x, y + 4, z, B.PALE);
      api.set(x, y + 5, z, B.MC_GLOWSTONE);
    }

    // Cover: slag boulders and ingot stacks; dead trees on the rest.
    api.scatter(34, 625, (x, z, rand) => {
      if (!unbuilt(api, x, z, 2) || pondAt(x, z) < 1.3) return;
      api.rock(x, z, 1.2 + rand() * 2.2, { id: rand() < 0.6 ? B.SOOT_BRICK : B.STONE });
    }, { x0: 884, z0: 28, x1: 986, z1: 292, pad: 3 });
    api.scatter(20, 626, (x, z, rand) => {
      if (!unbuilt(api, x, z, 3)) return;
      const y = api.floorY(x, z), along = rand() < 0.5, id = rand() < 0.5 ? B.RUST : B.CORRUGATED_STEEL;
      const [w, d] = along ? [3, 1] : [1, 3];
      for (let dz = 0; dz <= d; dz++) for (let dx = 0; dx <= w; dx++) {
        api.box(x + dx, api.floorY(x + dx, z + dz), z + dz, x + dx, y + 1, z + dz, id);
      }
      api.box(x, y + 2, z, x + (along ? 1 : 0), y + 2, z + (along ? 0 : 1), id);
    }, { x0: 900, z0: 106, x1: 980, z1: 216, pad: 3 });
    api.scatter(16, 627, (x, z, rand) => {
      if (unbuilt(api, x, z, 3) && pondAt(x, z) > 1.3) api.crater(x, z, 3 + rand() * 3, { depth: 1 });
    }, { x0: 872, z0: 30, x1: 906, z1: 290, pad: 4 });
    api.scatter(46, 629, (x, z, rand) => {
      if (unbuilt(api, x, z, 2) && pondAt(x, z) > 1.3) deadTree(api, x, z, rand);
    }, { x0: 870, z0: 26, x1: 906, z1: 296, pad: 2 });
    api.scatter(40, 628, (x, z, rand) => {
      if (!unbuilt(api, x, z, 3) || pondAt(x, z) < 1.3 || inRect(x, z, FIELDS[0]) || inRect(x, z, FIELDS[1])) return;
      if (x > 930 && rand() < 0.6) return;
      deadTree(api, x, z, rand);
    }, { x0: 870, z0: 26, x1: 984, z1: 296, pad: 3 });
  },
};
