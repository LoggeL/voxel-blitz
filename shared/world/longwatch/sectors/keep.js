// LONGWATCH KEEP, line 5: the home fortress and the last stand.
//
// An old curtain wall rings the post. Its east front is a real rampart: a 4 m
// terre-plein behind a crenellated face over a dry ditch, three gates on the
// lanes (the middle one under a gate bridge), round gate towers and two
// breached flanks that ask for a WALL. West of that the ring is a ruin. To steer
// by: the radar on its hill (north-west), the Long Watch beacon tower
// (south-west) and the bermed bastion bunker. Motor pool in the south-west,
// helipads in the north-west. See paint.js for the sector contract and api.
import * as B from '../../blocks.js';
import { clamp, fbm, hash2i, inRect, lerp, smoothstep, YAW_EAST } from '../util.js';

const bounds = { x0: 0, x1: 222 };

const POST = { x: 135.5, z: 160.5 };
const R = 66;                          // curtain wall radius
const IN = 42, OUT = 40, TP = 46;      // top voxel: bailey, approach, rampart walk
const FRONT = 1.32;                    // the rampart covers |bearing| <= FRONT (0 = east, + = south)
/** Openings in the wall: bearing and half width in metres along the ring. */
const GATES = [{ a: -0.75, half: 10 }, { a: 0, half: 9.5 }, { a: 0.75, half: 10 }];
const WEST_GATES = [{ a: Math.PI, half: 10 }];
const BREACHES = [{ a: -1.13, half: 3.5 }, { a: 1.13, half: 3.5 }];

const HILL = { x: 74, z: 99, top: 52, r0: 11, r1: 30 };
const MOTOR = { x0: 24, z0: 206, x1: 94, z1: 291 };
const PADS = [[60.5, 64.5], [38.5, 112.5]];
const HQ_YARD = { x: 40, z: 161, r: 27 };
const BUNKER = { x0: 104, z0: 118, x1: 123, z1: 132, roof: IN + 5, cut: 3 };
const BEACON = { x: 102, z: 206, r: 5, top: IN + 20 };
const DECK = 50;                       // gate bridge deck, clear of the lane guard

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
function polar(x, z) {
  const dx = x + 0.5 - POST.x, dz = z + 0.5 - POST.z;
  return { d: Math.hypot(dx, dz), a: Math.atan2(dz, dx) };
}
/** Metres along the ring from bearing `a` to the nearest opening of `list`; <= 0 inside one. */
function opening(list, a) {
  let best = Infinity;
  for (const o of list) best = Math.min(best, Math.abs(wrap(a - o.a)) * R - o.half);
  return best;
}
const onRing = (a, r = R) => [Math.round(POST.x - 0.5 + Math.cos(a) * r), Math.round(POST.z - 0.5 + Math.sin(a) * r)];

const GATE_TOWERS = GATES.flatMap((g, k) => [-1, 1].map(side => {
  const [x, z] = onRing(g.a + side * (g.half + 4) / R);
  return { x, z, top: k === 1 ? 56 : 53 };
}));
const LADDER_TOWER = GATE_TOWERS[2];   // north tower of the middle gate

const line = {
  n: 5, name: 'LONGWATCH KEEP', title: 'Longwatch Keep', flag: 'A',
  post: { x: POST.x, z: POST.z, radius: 12 },
  buildZone: { x0: 70, z0: 60, x1: 212, z1: 262 },
  // Enemy entries lie about one line further east than the post's own sector: the Choir marches in.
  spawns: [
    { side: 'north', x: 266, z: 44, w: 14, d: 24 },
    { side: 'center', x: 289, z: 146, w: 14, d: 24 },
    { side: 'south', x: 268, z: 252, w: 14, d: 24 },
  ],
  deploy: [[96, 156], [94, 166], [96, 176], [100, 186], [100, 148], [110, 190]].map(([x, z]) => [x + 0.5, z + 0.5, YAW_EAST]),
  airEntry: [[322, 58, 40], [332, 160, 46], [322, 262, 40]],
  vehiclePads: [
    { type: 'tank', x: 62.5, z: 228.5, yaw: YAW_EAST },
    { type: 'jeep', x: 50.5, z: 244.5, yaw: YAW_EAST },
    { type: 'jeep_at', x: 70.5, z: 252.5, yaw: YAW_EAST },
    { type: 'helicopter', x: 60.5, z: 64.5, yaw: YAW_EAST },
  ],
};

/** The alpha Conquest base: HQ spawns and its hull pads. */
const base = {
  team: 'alpha', name: 'Longwatch Command', x: 44.5, z: 160.5, radius: 34,
  spawns: [[34, 140], [34, 148], [34, 156], [34, 166], [34, 174], [34, 182], [44, 146], [44, 176]].map(([x, z]) => [x + 0.5, z + 0.5]),
  vehiclePads: [
    { type: 'tank', x: 44.5, z: 214.5, yaw: YAW_EAST },
    { type: 'jeep', x: 34.5, z: 232.5, yaw: YAW_EAST },
    { type: 'jeep_at', x: 42.5, z: 262.5, yaw: YAW_EAST },
    { type: 'helicopter', x: 38.5, z: 112.5, yaw: YAW_EAST },
  ],
};

const lanes = [
  { id: 'north', points: [[222, 58], [212, 72], [186, 112], [160, 140], [135, 160]] },
  { id: 'center', points: [[222, 160], [135, 160], [44, 160]] },
  { id: 'south', points: [[222, 262], [212, 248], [186, 208], [160, 180], [135, 160]] },
];

const roads = [
  { id: 'keep-main', kind: 'paved', width: 9, points: [[222, 160], [135, 160], [44, 160], [30, 160]] },
  { id: 'keep-north', kind: 'paved', width: 6, points: [[222, 58], [212, 72], [186, 112], [142, 154]] },
  { id: 'keep-south', kind: 'paved', width: 6, points: [[222, 262], [212, 248], [186, 208], [142, 166]] },
  { id: 'keep-motor', kind: 'paved', width: 6, points: [[52, 166], [52, 222], [62, 240]] },
  { id: 'keep-helipad', kind: 'dirt', width: 4, points: [[50, 158], [48, 132], [39, 120]] },
  { id: 'keep-radar', kind: 'dirt', width: 4, points: [[100, 154], [86, 142], [76, 128], [72, 110]] },
];

/** 1 at t = 0, smooth fall to 0 at |t| = w. */
const dip = (t, w) => 1 - smoothstep(0, w, Math.abs(t));

function height(x, z, base_) {
  const { d, a } = polar(x, z), aa = Math.abs(a);
  const outer = OUT + 1.1 * fbm(x / 38, z / 38, 3, 501) + 0.3 * (base_ - 30);
  let h = lerp(IN, outer, smoothstep(R - 2, R + 20, d));
  if (aa <= FRONT + 0.12) {
    const gate = opening(GATES, a), gap = opening(BREACHES, a);
    const path = lerp(IN, OUT + 1, smoothstep(R - 12, R + 8, d));
    let f;
    if (gate <= 0) f = path;
    else if (d > R + 1.6) {
      // Glacis with a dry ditch in front of the wall; the gates keep causeways.
      f = lerp(OUT + 1, outer, smoothstep(R + 2, R + 18, d)) - 1.7 * dip(d - (R + 9), 7) * smoothstep(0, 4, gate);
    } else if (gap <= 0) f = path + 1.4 * smoothstep(R - 7, R - 1, d);
    else f = IN + (TP - IN) * clamp((d - (R - 11)) / 5, 0, 1);
    h = aa > FRONT ? lerp(f, h, smoothstep(FRONT, FRONT + 0.12, aa)) : f;
  }
  // Radar hill: a rounded knoll with a flat crown.
  const hd = Math.hypot(x - HILL.x, z - HILL.z);
  if (hd < HILL.r1) {
    const rough = 1.1 * fbm(x / 11, z / 11, 2, 505) * smoothstep(HILL.r0, HILL.r0 + 5, hd);
    h = Math.max(h, lerp(HILL.top, h, smoothstep(HILL.r0, HILL.r1, hd)) + rough);
  }
  // Earth berm up to the bunker roof.
  if (x >= 84 && x < BUNKER.x0 && z >= 106 && z <= 145) {
    const berm = IN + (BUNKER.roof - IN) * smoothstep(85, 101, x) * smoothstep(16, 7, Math.abs(z - 125));
    h = Math.max(h, berm);
  }
  // Flat yards: motor pool, helipads, HQ.
  const out = Math.hypot(Math.max(MOTOR.x0 - x, 0, x - MOTOR.x1), Math.max(MOTOR.z0 - z, 0, z - MOTOR.z1));
  h = lerp(IN - 1, h, smoothstep(0, 11, out));
  for (const [px, pz] of PADS) h = lerp(IN - 1, h, smoothstep(13, 24, Math.hypot(x + 0.5 - px, z + 0.5 - pz)));
  h = lerp(IN - 1, h, smoothstep(HQ_YARD.r, HQ_YARD.r + 12, Math.hypot(x - HQ_YARD.x, z - HQ_YARD.z)));
  return h;
}

function cliffs(x, z) {
  if (x >= BUNKER.x0 - 2 && x <= BUNKER.x0 + 1 && z >= BUNKER.z0 && z <= BUNKER.z1) return true;
  const { d, a } = polar(x, z);
  return d > R - 2.5 && d < R + 2.6 && Math.abs(a) <= FRONT && opening(GATES, a) > 0 && opening(BREACHES, a) > 0;
}

// ------------------------------------------------------------ set pieces

/** The curtain wall: crenellated rampart face in the east, a ruin in the west. */
function curtain(api) {
  for (let x = Math.floor(POST.x - R - 3); x <= POST.x + R + 3; x++) {
    for (let z = Math.floor(POST.z - R - 3); z <= POST.z + R + 3; z++) {
      const { d, a } = polar(x, z);
      if (d < R - 0.6 || d > R + 1.6) continue;
      if (opening(GATES, a) <= 0 || opening(WEST_GATES, a) <= 0) continue;
      const k = Math.round(a * R), y0 = api.floorY(x, z);
      if (Math.abs(a) <= FRONT) {
        const gap = opening(BREACHES, a);
        if (gap <= 0) {
          if (hash2i(x, z, 512) < 0.35) api.set(x, y0, z, B.COBBLE_WALL);
          continue;
        }
        // Full height away from a breach, torn down in steps toward it.
        let top = TP + 1 - Math.max(0, Math.round((3 - gap) * 1.9));
        if (gap > 3 && d > R + 0.3 && ((k >> 1) & 1) === 0) top++;
        for (let y = OUT - 2; y <= top; y++) api.set(x, y, z, y === TP - 1 && d > R + 0.3 ? B.DUST_SANDSTONE : B.COBBLE_WALL);
      } else {
        if (hash2i(Math.floor(k / 9), 7, 513) < 0.3) continue;
        const tall = Math.round(1 + 4.6 * hash2i(Math.floor(k / 3), 3, 514) + 1.4 * hash2i(x, z, 515));
        for (let y = y0; y < y0 + tall; y++) api.set(x, y, z, hash2i(x, y + z, 516) < 0.18 ? B.STONE : B.COBBLE_WALL);
      }
    }
  }
  // Raking buttresses on the outer face.
  for (let k = Math.ceil(-FRONT * R / 10); k * 10 < FRONT * R; k++) {
    const a = (k * 10 + 5) / R;
    if (Math.abs(a) > FRONT - 0.04 || opening(GATES, a) < 4.5 || opening(BREACHES, a) < 3.5) continue;
    for (let step = 0; step < 3; step++) {
      for (const off of [-0.6, 0.6]) {
        const [x, z] = onRing(a + off / R, R + 2 + step);
        api.box(x, OUT - 2, z, x, TP - 1 - step * 2, z, B.COBBLE_WALL);
      }
    }
  }
}

/** Round gate tower: solid plinth to the rampart walk, slit shaft, open gallery, conical roof. */
function gateTower(api, { x, z, top }) {
  const r = 4;
  api.cylinder(x, z, r, OUT - 2, TP, B.COBBLE_WALL);
  api.cylinder(x, z, r, TP + 1, top - 1, B.COBBLE_WALL, { hollow: true });
  api.cylinder(x, z, r + 0.4, top - 2, top - 2, B.DUST_SANDSTONE, { hollow: true });
  api.disc(x, z, r, top, B.COBBLE_WALL);
  for (const [dx, dz] of [[r, 0], [0, r], [0, -r]]) api.clear(x + dx, TP + 3, z + dz, x + dx, TP + 4, z + dz);
  for (const [dx, dz] of [[3, 3], [-3, 3], [3, -3], [-3, -3], [0, 4], [0, -4], [4, 0]]) {
    api.box(x + dx, top + 1, z + dz, x + dx, top + 3, z + dz, B.TIMBER);
  }
  for (let k = 0; k <= r + 1; k++) api.disc(x, z, r + 1 - k, top + 4 + k, B.TERRACOTTA_ROOF);
  api.set(x, top + r + 6, z, B.METAL);
  api.set(x, top + r + 7, z, B.MC_GLOWSTONE);
}

/** Concrete bridge between the two towers of the middle gate. */
function gateBridge(api) {
  const [n, s] = GATE_TOWERS.slice(2, 4);
  const x0 = n.x, x1 = n.x + 3;
  api.box(x0, DECK, n.z, x1, DECK + 1, s.z, B.CONCRETE);
  for (let z = n.z + 4; z <= s.z - 4; z++) {
    if ((z & 3) === 0) continue;
    api.set(x1, DECK + 2, z, B.CONCRETE);
    api.set(x0, DECK + 2, z, B.CONCRETE);
  }
  for (const z of [n.z + 6, s.z - 6]) api.set(x1, DECK + 3, z, B.MC_GLOWSTONE);
  // A landing in both towers, doorways onto the deck and the ladder's window.
  for (const t of [n, s]) {
    api.disc(t.x, t.z, 3, DECK + 1, B.COBBLE_WALL);
    api.clear(x0 + 1, DECK + 2, t.z - 4, x0 + 2, DECK + 4, t.z + 4);
  }
  api.clear(n.x - 4, DECK + 2, n.z, n.x - 4, DECK + 3, n.z);
  api.clear(n.x - 5, TP + 1, n.z, n.x - 5, DECK + 4, n.z);
}

/** Octagonal concrete bunker; the berm on its west side walks up to the roof. */
function bunker(api) {
  const { x0, z0, x1, z1, roof, cut } = BUNKER, fy = IN + 1;
  const inOct = (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1
    && Math.min(x - x0, x1 - x) + Math.min(z - z0, z1 - z) >= cut;
  const edge = (x, z) => inOct(x, z) && !(inOct(x - 1, z) && inOct(x + 1, z) && inOct(x, z - 1) && inOct(x, z + 1));
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      if (!inOct(x, z)) continue;
      api.set(x, roof, z, B.CONCRETE);
      if (edge(x, z)) api.box(x, IN - 1, z, x, roof - 1, z, B.CONCRETE);
    }
  }
  for (const [x, z] of [[110, 125], [117, 125]]) api.box(x, fy, z, x, roof - 1, z, B.CONCRETE);
  for (let z = z0 + 4; z <= z1 - 4; z++) if ((z - z0) % 4 !== 1) api.clear(x1, fy + 1, z, x1, fy + 1, z);
  for (let x = x0 + 5; x <= x1 - 4; x++) if ((x - x0) % 4 !== 0) api.clear(x, fy + 1, z0, x, fy + 1, z0);
  api.clear(108, fy, z1, 110, fy + 2, z1);
  for (const [x, z] of [[107, 123], [114, 128], [120, 123]]) api.set(x, roof - 1, z, B.MC_GLOWSTONE);
  api.box(119, fy, 128, 120, fy, 129, B.DUST_CRATE);
  api.set(119, fy + 1, 129, B.DUST_CRATE);
  // Sandbags on the roof edge, open every few metres.
  for (let z = z0; z <= z1; z++) {
    for (let x = x0 + cut; x <= x1; x++) {
      if (edge(x, z) && (x + z) % 5 > 1) api.set(x, roof + 1, z, B.SAND);
    }
  }
  api.box(106, roof + 1, 121, 106, roof + 16, 121, B.METAL);
  api.set(106, roof + 17, 121, B.MC_GLOWSTONE);
  for (const y of [roof + 9, roof + 13]) api.box(105, y, 121, 107, y, 121, B.METAL);
}

/** The radar: equipment house, rust lattice tower and a tilted dish looking east. */
function radar(api) {
  const g = HILL.top, lx = 72, lz = 91, deck = g + 18;
  api.building(64, 100, 10, 7, { h: 4, wall: B.CONCRETE, roof: B.CORRUGATED_STEEL, door: 'e', doorWidth: 2, doorHeight: 3 });
  api.box(66, g + 6, 102, 67, g + 6, 103, B.CORRUGATED_STEEL);
  const legs = [[0, 0], [5, 0], [0, 5], [5, 5]];
  for (const [dx, dz] of legs) api.box(lx + dx, api.floorY(lx + dx, lz + dz), lz + dz, lx + dx, deck, lz + dz, B.RUST);
  for (let y = g + 1, k = 0; y + 5 <= deck; y += 6, k++) {
    // One diagonal per bay on opposite faces, turning a quarter every bay: open enough to see through.
    const t = y + 5;
    if (k & 1) {
      api.line([lx, y, lz], [lx, t, lz + 5], B.RUST);
      api.line([lx + 5, y, lz + 5], [lx + 5, t, lz], B.RUST);
    } else {
      api.line([lx, y, lz], [lx + 5, t, lz], B.RUST);
      api.line([lx + 5, y, lz + 5], [lx, t, lz + 5], B.RUST);
    }
    api.box(lx, t, lz, lx + 5, t, lz, B.RUST); api.box(lx, t, lz + 5, lx + 5, t, lz + 5, B.RUST);
    api.box(lx, t, lz, lx, t, lz + 5, B.RUST); api.box(lx + 5, t, lz, lx + 5, t, lz + 5, B.RUST);
  }
  api.box(lx - 1, deck, lz - 1, lx + 6, deck, lz + 6, B.CONCRETE);
  for (let k = -1; k <= 6; k += 1) {
    if (k & 1) continue;
    for (const [x, z] of [[lx + k, lz - 1], [lx + k, lz + 6], [lx + 6, lz + k]]) api.set(x, deck + 1, z, B.RUST);
  }
  const vx = lx + 3, vy = deck + 6, vz = lz + 3;
  api.box(vx - 1, deck + 1, vz - 1, vx, vy, vz, B.CONCRETE);
  const tilt = 0.62, ca = Math.cos(tilt), sa = Math.sin(tilt), rad = 6.3, f4 = 17;
  for (let y = vy - 8; y <= vy + 10; y++) for (let z = vz - rad; z <= vz + rad; z++) for (let x = vx - 6; x <= vx + 10; x++) {
    const px = x - vx, py = y - vy, pz = z - vz;
    const u = px * ca + py * sa, v = -px * sa + py * ca, r2 = v * v + pz * pz;
    if (r2 > rad * rad || Math.abs(u - r2 / f4) > 0.68) continue;
    api.set(x, y, z, r2 > (rad - 0.9) ** 2 ? B.RUST : B.CONCRETE);
  }
  api.box(vx + 1, vy - 4, vz - 1, vx + 4, vy - 4, vz, B.RUST);   // strut under the lower rim
  api.line([vx, vy, vz], [Math.round(vx + 5 * ca), Math.round(vy + 5 * sa), vz], B.METAL);
  api.set(Math.round(vx + 5 * ca), Math.round(vy + 5 * sa) + 1, vz, B.MC_GLOWSTONE);
}

/** The Long Watch: the old beacon tower, broken open at the top, its fire still lit. */
function beacon(api) {
  const { x, z, r, top } = BEACON;
  // Two courses thick, so the shell stays face-connected over the door and slits.
  api.cylinder(x, z, r, IN - 1, top, B.COBBLE_WALL, { hollow: true });
  api.cylinder(x, z, r - 1, IN - 1, top, B.COBBLE_WALL, { hollow: true });
  api.cylinder(x, z, r + 1, IN - 1, IN + 2, B.COBBLE_WALL, { hollow: true });
  for (const y of [IN + 8, IN + 15]) api.cylinder(x, z, r, y, y, B.DUST_SANDSTONE, { hollow: true });
  api.disc(x, z, r, IN + 10, B.COBBLE_WALL);
  api.clear(x - 2, IN + 10, z + 1, x - 1, IN + 10, z + 2);
  api.disc(x, z, r, top, B.COBBLE_WALL);
  for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    const dd = Math.hypot(dx, dz);
    if (dd > r + 0.3 || dd < r - 0.7 || (dx <= -r + 1 && Math.abs(dz) <= 1)) continue;
    const torn = dx > 0 && dz < 1;
    const merlon = !torn && ((dx + dz) & 2) === 0;
    api.set(x + dx, top + 1, z + dz, B.COBBLE_WALL);
    if (merlon || (torn && hash2i(dx, dz, 521) < 0.3)) api.set(x + dx, top + 2, z + dz, B.COBBLE_WALL);
  }
  api.clear(x + r - 2, IN + 1, z - 1, x + r + 1, IN + 3, z + 1);
  for (const y of [IN + 6, IN + 13, IN + 18]) {
    api.clear(x, y, z - r, x, y + 1, z - r + 2); api.clear(x, y, z + r - 2, x, y + 1, z + r); api.clear(x + r - 2, y, z, x + r, y + 1, z);
  }
  api.clear(x - r - 1, IN + 1, z, x - r - 1, IN + 3, z);
  api.box(x, top + 1, z, x + 1, top + 1, z + 1, B.MOLTEN);
  api.box(x, top + 2, z, x + 1, top + 2, z + 1, B.MC_GLOWSTONE);
  api.set(x, top + 3, z, B.MC_GLOWSTONE);
}

/** Corrugated Nissen hut along z, open at its north end. */
function hut(api, cx, z0, z1, r) {
  const fy = api.floorY(cx, z0);
  for (let z = z0; z <= z1; z++) {
    for (let dx = -r; dx <= r; dx++) for (let dy = 0; dy <= r; dy++) {
      const q = Math.hypot(dx, dy);
      if (Math.abs(q - r + 0.2) <= 0.62 || (z === z1 && q < r)) api.set(cx + dx, fy + dy, z, (z - z0) % 6 === 0 ? B.RUST : B.CORRUGATED_STEEL);
    }
  }
  api.box(cx - 3, fy, z1 - 3, cx - 2, fy + 1, z1 - 2, B.DUST_CRATE);
  api.set(cx + 3, fy, z1 - 2, B.RUST);
}

function silo(api, cx, cz, r, h) {
  const fy = api.floorY(cx, cz);
  api.cylinder(cx, cz, r, fy, fy + h, B.CORRUGATED_STEEL, { hollow: true });
  for (const y of [fy + 2, fy + h - 1]) api.cylinder(cx, cz, r, y, y, B.RUST, { hollow: true });
  api.dome(cx, fy + h, cz, r, B.CORRUGATED_STEEL);
}

function waterTower(api, x0, z0) {
  const fy = api.floorY(x0, z0), deck = fy + 10;
  for (const [dx, dz] of [[0, 0], [5, 0], [0, 5], [5, 5]]) api.box(x0 + dx, api.floorY(x0 + dx, z0 + dz), z0 + dz, x0 + dx, deck - 1, z0 + dz, B.TIMBER);
  for (const y of [fy + 4]) {
    api.box(x0 + 1, y, z0, x0 + 4, y, z0, B.TIMBER); api.box(x0 + 1, y, z0 + 5, x0 + 4, y, z0 + 5, B.TIMBER);
    api.box(x0, y, z0 + 1, x0, y, z0 + 4, B.TIMBER); api.box(x0 + 5, y, z0 + 1, x0 + 5, y, z0 + 4, B.TIMBER);
  }
  api.box(x0, deck, z0, x0 + 5, deck, z0 + 5, B.PLANK);
  api.cylinder(x0 + 2.5, z0 + 2.5, 2.9, deck + 1, deck + 4, B.RUST);
  api.dome(x0 + 2.5, deck + 4, z0 + 2.5, 3, B.CORRUGATED_STEEL);
}

function truck(api, x0, z0) {
  const fy = api.floorY(x0, z0);
  api.box(x0, fy, z0, x0 + 6, fy, z0 + 2, B.RUST);
  api.box(x0 + 5, fy + 1, z0, x0 + 6, fy + 2, z0 + 2, B.ROOF);
  api.box(x0, fy + 1, z0, x0 + 4, fy + 2, z0 + 2, B.PINE_LEAVES);
}

function controlTower(api, x0, z0) {
  const fy = api.floorY(x0, z0), deck = fy + 12;
  for (let y = fy; y < deck; y++) for (let z = 0; z < 5; z++) for (let x = 0; x < 5; x++) {
    if (x && x < 4 && z && z < 4) continue;
    if (z === 2 && x === 4 && y < fy + 3) continue;
    const slit = (y - fy) % 4 === 2 && (x === 2 || z === 2);
    if (!slit) api.set(x0 + x, y, z0 + z, B.CONCRETE);
  }
  api.box(x0 - 1, deck, z0 - 1, x0 + 5, deck, z0 + 5, B.CONCRETE);
  for (let z = -1; z <= 5; z++) for (let x = -1; x <= 5; x++) {
    if (x > -1 && x < 5 && z > -1 && z < 5) continue;
    const post = (x === -1 || x === 5) && (z === -1 || z === 5);
    api.set(x0 + x, deck + 1, z0 + z, B.CONCRETE);
    api.set(x0 + x, deck + 2, z0 + z, post ? B.CONCRETE : B.GLASS);
    api.set(x0 + x, deck + 3, z0 + z, B.CONCRETE);
  }
  api.box(x0 - 2, deck + 4, z0 - 2, x0 + 6, deck + 4, z0 + 6, B.CORRUGATED_STEEL);
  api.antenna(x0 + 2, z0 + 2, 6);
}

/** Low sandbag arc around (cx, cz), bowed toward bearing `a`. */
function sandbags(api, a, r, span, cx = POST.x, cz = POST.z) {
  const n = Math.ceil(span * r);
  for (let k = 0; k <= n; k++) {
    const b = a - span / 2 + span * k / n;
    const x = Math.floor(cx + Math.cos(b) * r), z = Math.floor(cz + Math.sin(b) * r);
    if (api.isLane(x, z) || k % 8 === 7) continue;
    api.set(x, api.floorY(x, z), z, B.SAND);
  }
}

function crates(api, x, z, along = 'x') {
  const [dx, dz] = along === 'x' ? [1, 0] : [0, 1];
  for (let k = 0; k < 3; k++) api.set(x + dx * k, api.floorY(x + dx * k, z + dz * k), z + dz * k, B.DUST_CRATE);
  api.set(x, api.floorY(x, z) + 1, z, B.DUST_CRATE);
}

function bush(api, x, z, rand) {
  const r = rand() < 0.4 ? 2 : 1;
  for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    const q = dx * dx + dz * dz;
    if (q > r * r + 0.5 || rand() < 0.18) continue;
    const y = api.floorY(x + dx, z + dz), tall = q === 0 && r === 2 ? 2 : 1;
    for (let k = 0; k < tall; k++) api.set(x + dx, y + k, z + dz, B.LEAVES);
  }
}

function flagpole(api, x, z) {
  const fy = api.floorY(x, z);
  api.box(x, fy, z, x, fy + 15, z, B.METAL);
  api.box(x, fy + 12, z + 1, x, fy + 15, z + 2, B.ACCENT);
  api.box(x, fy + 13, z + 3, x, fy + 14, z + 3, B.ACCENT);
}

function fence(api, points) {
  for (let s = 1; s < points.length; s++) {
    const [ax, az] = points[s - 1], [bx, bz] = points[s], n = Math.abs(bx - ax) + Math.abs(bz - az);
    for (let k = 0; k <= n; k++) {
      const x = ax + Math.sign(bx - ax) * k, z = az + Math.sign(bz - az) * k;
      if (api.isLane(x, z)) continue;
      const y = api.floorY(x, z);
      if (k % 3 === 0) api.box(x, y, z, x, y + 1, z, B.TIMBER);
      else api.set(x, y, z, B.PLANK);
    }
  }
}

const ladderX = LADDER_TOWER.x - 5;
const ladders = [
  { minX: BEACON.x - BEACON.r - 1, maxX: BEACON.x - BEACON.r, minY: IN + 1, maxY: BEACON.top + 2.2, minZ: BEACON.z, maxZ: BEACON.z + 1, face: 'x+',
    support: { x: BEACON.x - BEACON.r, z: BEACON.z, y0: IN + 1, y1: BEACON.top } },
  { minX: ladderX, maxX: ladderX + 1, minY: TP + 1, maxY: DECK + 3.2, minZ: LADDER_TOWER.z, maxZ: LADDER_TOWER.z + 1, face: 'x+',
    support: { x: ladderX + 1, z: LADDER_TOWER.z, y0: TP + 1, y1: DECK + 1 } },
];

export default {
  id: 'keep',
  bounds,
  line,
  base,
  lanes,
  roads,
  ladders,
  bridges: [],
  landmarks: [
    { id: 'keep-radar', kind: 'radar', x: 75, z: 94, rise: 30, primary: true },
    { id: 'keep-beacon', kind: 'tower', x: BEACON.x, z: BEACON.z, rise: 23 },
    { id: 'keep-bunker', kind: 'bunker', x: 113, z: 125, rise: 7 },
    { id: 'keep-gate', kind: 'gate', x: GATE_TOWERS[2].x, z: 160, rise: 12 },
  ],
  dressing: [
    { id: 'keep-wreck-tank', type: 'tank', x: 214, z: 119, rise: 4 },
    { id: 'keep-wreck-truck', type: 'truck', x: 212, z: 200, rise: 4 },
  ],
  signs: [['LONGWATCH KEEP', 'LAST COMMAND POST', 117, 45.6, 133, 6, 1.5, '+z', 'amber']],
  height,
  cliffs,
  rock(x, y, z) {
    if (x >= BUNKER.x0 - 4 && x <= BUNKER.x0 + 2 && z >= BUNKER.z0 - 2 && z <= BUNKER.z1 + 2) return B.CONCRETE;
    const { d } = polar(x, z);
    if (Math.abs(d - R) < 4) return hash2i(x + y, z, 511) < 0.2 ? B.STONE : B.COBBLE_WALL;
    return (y % 8) < 2 ? B.DUST_ROCK : B.STONE;
  },
  surface(x, z) {
    if (inRect(x, z, MOTOR)) return fbm(x / 9, z / 9, 2, 506) > 0.22 ? B.GRAVEL : B.CONCRETE;
    const { d, a } = polar(x, z), front = Math.abs(a) < FRONT;
    if (d < 16) return B.BAILEY_GRAVEL;
    if (Math.hypot(x - HILL.x, z - HILL.z) < 14) return fbm(x / 7, z / 7, 2, 507) > 0 ? B.GRAVEL : B.DRY_GRASS;
    if (front && d > R - 6 && d < R + 1.6) return opening(BREACHES, a) < 0 ? B.GRAVEL : B.BAILEY_GRAVEL;
    if (d < R) return fbm(x / 15, z / 15, 2, 502) > 0.05 ? B.BAILEY_TURF : B.BAILEY_EARTH;
    if (front && d < R + 17) {
      const n = fbm(x / 8, z / 8, 2, 508);
      if (n > 0.22) return B.SCORCHED_EARTH;
      if (n < -0.25) return B.MUD;
    }
    return fbm(x / 25, z / 25, 2, 503) > 0.2 ? B.DRY_GRASS : B.MEADOW;
  },
  paint(api) {
    curtain(api);
    for (const t of GATE_TOWERS) gateTower(api, t);
    gateBridge(api);
    bunker(api);
    radar(api);
    beacon(api);

    // Bailey: two barracks, a house that already took a hit, and the flag.
    api.house(127, 102, 20, 9, { wall: B.DUST_PLASTER, roof: B.TERRACOTTA_ROOF, door: 's' });
    api.house(120, 212, 20, 9, { wall: B.BRICK, roof: B.TERRACOTTA_ROOF, door: 'n' });
    api.house(139, 188, 9, 8, { wall: B.WHITE_PLASTER, roof: B.TERRACOTTA_ROOF, door: 'n', ruin: 0.55 });
    flagpole(api, 127, 149);
    for (const [a, r] of [[-0.3, 25], [0.3, 25], [-1.25, 21], [1.25, 21], [-2.3, 24], [2.3, 24]]) sandbags(api, a, r, 0.42);
    for (const [x, z, along] of [[150, 133, 'z'], [152, 180, 'x'], [118, 176, 'z'], [124, 142, 'x'], [172, 148, 'z'], [172, 171, 'z'], [112, 116, 'x']]) crates(api, x, z, along);
    for (const [x, z] of [[120, 148], [120, 173], [150, 146], [150, 175], [181, 146], [181, 175], [70, 150], [70, 171], [163, 124], [163, 197]]) api.lamp(x, z, 5);

    // Rampart walk: ready ammunition and sandbagged firing steps.
    for (const a of [-1.27, -0.38, 0.38, 1.27]) {
      const [x, z] = onRing(a, R - 4.8);
      crates(api, x, z, Math.abs(a) < 0.8 ? 'z' : 'x');
      sandbags(api, a + 0.04, R - 2.6, 0.05);
    }
    // Fallen masonry in front of the breaches.
    for (const [k, b] of BREACHES.entries()) {
      const rand = api.rng(530 + k);
      for (let i = 0; i < 16; i++) {
        const [x, z] = onRing(b.a + (rand() - 0.5) * 0.2, R + 2 + rand() * 9);
        if (api.isLane(x, z) || api.isReserved(x, z)) continue;
        api.set(x, api.floorY(x, z), z, rand() < 0.3 ? B.STONE : B.COBBLE_WALL);
      }
    }

    // Approach: trenches behind dragon's teeth, shell holes, two wrecks.
    api.trench([[212, 82], [213, 104], [210, 132]]);
    api.trench([[210, 188], [213, 216], [212, 238]]);
    for (const [z0, z1] of [[78, 142], [179, 243]]) {
      for (let z = z0; z <= z1; z += 3) {
        const x = 218 + ((z / 3) & 1);
        if (api.isLane(x, z) || api.isReserved(x, z)) continue;
        api.set(x, api.floorY(x, z), z, B.CONCRETE);
      }
    }
    for (const [x, z, r] of [[207, 96, 4], [200, 134, 3], [205, 206, 4], [216, 226, 3], [198, 184, 3], [215, 140, 3], [194, 78, 4], [196, 246, 4], [168, 176, 3], [158, 126, 3]]) api.crater(x, z, r);
    api.wreck(214, 119, { type: 'tank', along: 'z' });
    api.wreck(212, 200, { type: 'truck', along: 'z' });

    // Motor pool.
    hut(api, 40, 270, 288, 6);
    hut(api, 57, 270, 288, 6);
    silo(api, 79, 271, 3, 9);
    silo(api, 79, 281, 3, 11);
    silo(api, 88, 276, 3, 7);
    waterTower(api, 24, 246);
    truck(api, 79, 216);
    truck(api, 79, 224);
    fence(api, [[58, 205], [94, 205], [94, 228]]);
    fence(api, [[94, 238], [94, 290]]);
    fence(api, [[26, 205], [44, 205]]);
    crates(api, 86, 242, 'z'); crates(api, 69, 266, 'x');
    for (const [x, z, h] of [[72, 268, 2], [73, 268, 1], [72, 267, 1], [49, 268, 1], [90, 253, 2], [90, 254, 1]]) api.box(x, api.floorY(x, z), z, x, api.floorY(x, z) + h - 1, z, B.RUST);
    api.lamp(48, 207, 6); api.lamp(90, 207, 6);

    // Helipads.
    api.padMark(60, 64, 12);
    api.padMark(38, 112, 10);
    controlTower(api, 28, 77);
    sandbags(api, -Math.PI / 2, 16, 1.5, 60.5, 64.5);
    sandbags(api, Math.PI, 14, 1.3, 38.5, 112.5);
    for (const [x, z] of [[47, 52], [74, 52], [74, 77]]) api.lamp(x, z, 3);
    const wy = api.floorY(79, 66);
    api.box(79, wy, 66, 79, wy + 7, 66, B.METAL);
    api.box(80, wy + 7, 66, 82, wy + 7, 66, B.ACCENT);
    crates(api, 45, 76, 'x');

    // Vegetation: groves outside the wall, pines on the knoll and the rim, a few trees in the bailey.
    const grove = (n, salt, box_, kinds, pad = 2) => api.scatter(n, salt, (x, z, rand) => {
      const q = polar(x, z);
      if (q.d < R + 4 && (q.d > R - 13 || q.d < 48)) return;
      if (inRect(x, z, MOTOR)) return;
      api.tree(x, z, { kind: kinds[rand() * kinds.length | 0], h: 6 + (rand() * 4 | 0), seed: x + 11 * z });
    }, { ...box_, pad });
    grove(26, 540, { x0: 14, z0: 24, x1: 120, z1: 92 }, ['pine', 'pine', 'birch'], 3);
    grove(18, 541, { x0: 40, z0: 68, x1: 112, z1: 136 }, ['pine'], 3);
    grove(14, 542, { x0: 120, z0: 24, x1: 204, z1: 88 }, ['oak', 'birch', 'pine'], 4);
    grove(16, 543, { x0: 98, z0: 232, x1: 204, z1: 296 }, ['oak', 'oak', 'birch'], 4);
    grove(10, 544, { x0: 14, z0: 128, x1: 62, z1: 204 }, ['oak', 'pine'], 3);
    grove(6, 545, { x0: 78, z0: 140, x1: 118, z1: 234 }, ['oak', 'birch'], 3);
    api.scatter(70, 546, (x, z, rand) => bush(api, x, z, rand), { x0: 16, z0: 26, x1: 218, z1: 294, pad: 3 });
    api.scatter(16, 547, (x, z, rand) => {
      if (Math.hypot(x - HILL.x, z - HILL.z) < HILL.r0 + 2) return;
      api.rock(x, z, 1.3 + rand() * 1.8, { id: rand() < 0.5 ? B.DUST_ROCK : B.STONE });
    }, { x0: 44, z0: 66, x1: 106, z1: 130, pad: 2 });
  },
};
