// Ironfjord battlefield dressing between the 7 flag sites and 6 intermediate
// places (1024 x 112 x 1024). Fills the open 1.05 km² valleys, flank paths,
// and alpine ridges with grounded tactical storytelling:
//   - 10 smoking battlefield wrecks (tanks, trucks, downed arctic helicopters,
//     and beached coastal patrol boats) publishing `'wreck'` smoke anchors for
//     ConquestAmbience across all major approaches.
//   - 26 forward skirmish pockets (sandbag fireteam posts, mortar/AA dugouts,
//     downed log & Jersey barricades, airdropped supply caches, and shallow
//     artillery shell crater clusters) eliminating open-lane dead zones.
//   - Grounded Nordic granite trail cairns (`varde`) and windward alpine
//     snowdrifts along ridges and overlooks.
//
// Strict invariants:
//   - Zero writes inside any of the 15 SITE_BOXES, any road (roadClearance >= 4),
//     any runway glide corridor, or the navigable fjord boat-lane / water.
//   - Block IDs imported ONLY from `../blocks.js` (zero circular imports).
//   - Every voxel is 6-connected and cleanly grounded on solid terrain (0 pins).

import {
  AIR, STONE, SAND, BB_SAND, WOOD, CONCRETE, METAL, ACCENT, PLANK, GLASS,
  RUST, TEAL_SIDING, DUST_ROCK, DUST_CRATE, BARRICADE, MUD, SCORCHED_EARTH,
  GRAVEL, COBBLE_WALL, TIMBER, MC_WATER,
} from '../blocks.js';
import { FJORD_PLAN } from '../fjord-plan.js';
import {
  SITE_BOXES, FJORD_RUNWAYS, FJORD_CRATERS, FJORD_CELL_KIND as KIND,
  fjordTerrain, fjordTopY, fjordCentreX, insideCombatArea,
} from '../fjord-terrain.js';
import { seededRandom } from './kit.js';
import { roadClearance } from './plan.js';
import {
  wreckTank, wreckTruck, wreckHeli, wreckBoat,
  timberStack, concreteBarrier, supplyCrates,
} from './props.js';

const { sx: SX, sz: SZ } = FJORD_PLAN.dimensions;
const SITE_BOX_LIST = Object.freeze(Object.values(SITE_BOXES));

// ------------------------------------------------------------ spatial guards

function inAnySiteBox(x, z, margin = 0) {
  for (let i = 0; i < SITE_BOX_LIST.length; i++) {
    const b = SITE_BOX_LIST[i];
    if (x >= b.minX - margin && x <= b.maxX + margin && z >= b.minZ - margin && z <= b.maxZ + margin) {
      return true;
    }
  }
  return false;
}

function inRunwayCorridor(x, margin = 38) {
  const px = x + 0.5;
  for (let i = 0; i < FJORD_RUNWAYS.length; i++) {
    if (Math.abs(px - FJORD_RUNWAYS[i].x) < margin) return true;
  }
  return false;
}

/** Distance from (x, z) to the central navigable fjord boat-lane centreline. */
function boatLaneOffset(x, z) {
  const w = Math.max(0, Math.min(1, 1 - Math.abs(z - 512) / 172));
  const sw = w * w * (3 - 2 * w);
  const lx = fjordCentreX(z) * (1 - sw) + 434 * sw;
  return Math.abs(x - lx);
}

/** True when integer cell (x, z) is dry, outside every SITE_BOX, road, runway and boat-lane. */
function cellAllowed(kit, x, z, { roadMargin = 4 } = {}) {
  const ix = Math.floor(x), iz = Math.floor(z);
  if (ix < 30 || iz < 30 || ix >= SX - 30 || iz >= SZ - 30) return false;
  if (!insideCombatArea(ix + 0.5, iz + 0.5)) return false;
  if (inAnySiteBox(ix, iz, 0)) return false;
  if (inRunwayCorridor(ix, 38)) return false;
  const { water, kind, roadIndex } = kit.terrain;
  const idx = iz * SX + ix;
  if (water[idx] || kind[idx] !== KIND.GROUND || roadIndex[idx]) return false;
  if (boatLaneOffset(ix + 0.5, iz + 0.5) < 16) return false;
  if (roadMargin > 0 && roadClearance(ix + 0.5, iz + 0.5) < roadMargin) return false;
  return true;
}

/**
 * Guarded view of `kit`: guarantees NO prop helper can ever spill a single
 * voxel into a SITE_BOX, a road corridor, water, a runway, or the boat-lane.
 */
function guardedKit(kit, roadMargin = 4) {
  const view = Object.create(kit);
  view.set = (x, y, z, m) => {
    const ix = Math.floor(x), iz = Math.floor(z);
    if (!cellAllowed(kit, ix, iz, { roadMargin })) return;
    kit.set(ix, Math.floor(y), iz, m);
  };
  view.box = (x0, y0, z0, x1, y1, z1, m) => {
    const ax = Math.floor(Math.min(x0, x1)), bx = Math.floor(Math.max(x0, x1));
    const ay = Math.floor(Math.min(y0, y1)), by = Math.floor(Math.max(y0, y1));
    const az = Math.floor(Math.min(z0, z1)), bz = Math.floor(Math.max(z0, z1));
    for (let z = az; z <= bz; z++) {
      for (let x = ax; x <= bx; x++) {
        if (!cellAllowed(kit, x, z, { roadMargin })) continue;
        kit.box(x, ay, z, x, by, z, m);
      }
    }
  };
  view.fillAir = (x0, y0, z0, x1, y1, z1, m) => {
    const ax = Math.floor(Math.min(x0, x1)), bx = Math.floor(Math.max(x0, x1));
    const ay = Math.floor(Math.min(y0, y1)), by = Math.floor(Math.max(y0, y1));
    const az = Math.floor(Math.min(z0, z1)), bz = Math.floor(Math.max(z0, z1));
    for (let z = az; z <= bz; z++) {
      for (let x = ax; x <= bx; x++) {
        if (!cellAllowed(kit, x, z, { roadMargin })) continue;
        kit.fillAir(x, ay, z, x, by, z, m);
      }
    }
  };
  view.fillStrictAir = (x0, y0, z0, x1, y1, z1, m) => {
    const ax = Math.floor(Math.min(x0, x1)), bx = Math.floor(Math.max(x0, x1));
    const ay = Math.floor(Math.min(y0, y1)), by = Math.floor(Math.max(y0, y1));
    const az = Math.floor(Math.min(z0, z1)), bz = Math.floor(Math.max(z0, z1));
    for (let z = az; z <= bz; z++) {
      for (let x = ax; x <= bx; x++) {
        if (!cellAllowed(kit, x, z, { roadMargin })) continue;
        kit.fillStrictAir(x, ay, z, x, by, z, m);
      }
    }
  };
  view.paint = (x, z, m) => {
    const ix = Math.floor(x), iz = Math.floor(z);
    if (!cellAllowed(kit, ix, iz, { roadMargin })) return;
    kit.paint(ix, iz, m);
  };
  view.clear = (x0, y0, z0, x1, y1, z1) => view.box(x0, y0, z0, x1, y1, z1, AIR);
  return view;
}

/** Ground a flat level earth/scorch bed beneath [x0..x1] x [z0..z1] up to `floorY`. */
function groundBed(safe, kit, x0, z0, x1, z1, floorY, mat = SCORCHED_EARTH) {
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      if (!cellAllowed(kit, x, z, { roadMargin: 4 })) continue;
      const g = kit.top(x, z);
      if (g < floorY) kit.box(x, g + 1, z, x, floorY, z, mat);
      else kit.set(x, g, z, mat);
    }
  }
}

// --------------------------------------------------- 10 smoking wrecks

/**
 * Ten smoking battlefield wrecks strategically framing all major lanes between
 * flags across the 1024 x 1024 valley. Every spot is pre-verified dry, flat
 * (span <= 1 m), >= 10 m outside SITE_BOXES, >= 11 m off road edges, and far
 * clear of the navigable fjord boat-lane.
 */
const WRECK_SPECS = Object.freeze([
  Object.freeze({ id: 'wreck-tank-axis-west',   type: 'tank',       x: 316, z: 494, alongX: true,  near: 'D', rise: 4 }),
  Object.freeze({ id: 'wreck-tank-axis-east',   type: 'tank',       x: 708, z: 530, alongX: true,  near: 'D', rise: 4 }),
  Object.freeze({ id: 'wreck-truck-a-c',        type: 'truck',      x: 392, z: 240, alongX: true,  near: 'A', rise: 4 }),
  Object.freeze({ id: 'wreck-heli-c-f',         type: 'helicopter', x: 612, z: 206, alongX: true,  near: 'F', rise: 5 }),
  Object.freeze({ id: 'wreck-truck-b-e',        type: 'truck',      x: 398, z: 768, alongX: true,  near: 'B', rise: 4 }),
  Object.freeze({ id: 'wreck-tank-e-g',         type: 'tank',       x: 624, z: 768, alongX: true,  near: 'G', rise: 4 }),
  Object.freeze({ id: 'wreck-heli-west-flank',  type: 'helicopter', x: 298, z: 616, alongX: true,  near: 'B', rise: 5 }),
  Object.freeze({ id: 'wreck-tank-east-flank',  type: 'tank',       x: 724, z: 394, alongX: false, near: 'F', rise: 4 }),
  Object.freeze({ id: 'wreck-boat-fjord-north', type: 'boat',       x: 554, z: 326, alongX: false, near: 'C', rise: 5 }),
  Object.freeze({ id: 'wreck-boat-fjord-south', type: 'boat',       x: 468, z: 702, alongX: false, near: 'E', rise: 5 }),
]);

let cachedWrecks = null;
/** Smoke anchors & metadata for all 10 Ironfjord smoking wrecks (ConquestAmbience contract). */
export function fjordWrecks() {
  cachedWrecks ??= Object.freeze(WRECK_SPECS.map((w) => Object.freeze({
    ...w,
    kind: 'wreck',
    y: fjordTopY(w.x, w.z) + w.rise,
    smokeX: w.x + 0.5,
    smokeZ: w.z + 0.5,
  })));
  return cachedWrecks;
}

function buildSmokingWreck(safe, kit, w) {
  const { x, z, type, alongX, id } = w;
  if (type === 'tank') {
    const [hx, hz] = alongX ? [4, 2] : [2, 4];
    const floorY = kit.maxTop(x - hx, z - hz, x + hx, z + hz);
    groundBed(safe, kit, x - hx - 1, z - hz - 1, x + hx + 1, z + hz + 1, floorY, SCORCHED_EARTH);
    wreckTank(safe, x, z, { alongX, smoking: true, id, floorY });
    // Clear any floating overhang below barrel tip (barrel extends 5 m from turret, METAL span=10 -> grounded!)
    return;
  }
  if (type === 'truck') {
    const [hx, hz] = alongX ? [4, 1] : [1, 4];
    const floorY = kit.maxTop(x - hx, z - hz, x + hx, z + hz);
    groundBed(safe, kit, x - hx - 1, z - hz - 1, x + hx + 1, z + hz + 1, floorY, SCORCHED_EARTH);
    wreckTruck(safe, x, z, { alongX, smoking: true, id, floorY });
    return;
  }
  if (type === 'helicopter') {
    const floorY = kit.maxTop(x - 3, z - 2, x + 3, z + 2);
    groundBed(safe, kit, x - 3, z - 2, x + 3, z + 2, floorY, SCORCHED_EARTH);
    wreckHeli(safe, x, z, { smoking: true, id, floorY });
    // Ensure 100% 6-connected face adjacency on tail fin & bent rotor blades (zero structural pins):
    // 1) Bridge tail fin base at (x-8, floorY+2, z) to tail boom (x-7, floorY+2, z).
    safe.set(x - 8, floorY + 2, z, RUST);
    // 2) Replace diagonal rotor line with 6-connected orthoLine through the rotor hub at (x, floorY+4, z).
    safe.clear(x - 5, floorY + 4, z - 5, x + 5, floorY + 4, z + 5);
    safe.set(x, floorY + 4, z, METAL);
    safe.orthoLine(x, floorY + 4, z, x - 4, floorY + 4, z - 4, METAL);
    safe.orthoLine(x, floorY + 4, z, x + 4, floorY + 4, z + 4, METAL);
    // 3) Ground cockpit windshield base cell (x+3, floorY, z) solidly so span-0 GLASS is anchored.
    groundBed(safe, kit, x + 3, z, x + 3, z, floorY, SCORCHED_EARTH);
    return;
  }
  if (type === 'boat') {
    const [hx, hz] = alongX ? [5, 2] : [2, 5];
    const floorY = kit.maxTop(x - hx, z - hz, x + hx, z + hz);
    groundBed(safe, kit, x - hx, z - hz, x + hx, z + hz, floorY, GRAVEL);
    wreckBoat(safe, x, z, { alongX, smoking: true, id, floorY });
    // Scorched engine housing deck beside wheelhouse
    safe.set(x, floorY + 2, z, SCORCHED_EARTH);
    safe.set(x, floorY + 2, z + (alongX ? 1 : 0), RUST);
  }
}

// ------------------------------------------------- 26 forward skirmish pockets

/**
 * 26 tactical mid-route infantry cover clusters bridging every flag-to-flag
 * and depot-to-flag corridor across Ironfjord.
 */
export const FJORD_SKIRMISH_POCKETS = Object.freeze([
  // West valley & Alpha flanks (HQ <-> Warden <-> A/B/Skald)
  { id: 'pocket-hq-w-north',     kind: 'log-barricade', x: 184, z: 444, facing: '+x' },
  { id: 'pocket-hq-w-south',     kind: 'sandbag-post',  x: 190, z: 588, facing: '+x' },
  { id: 'pocket-warden-a',       kind: 'supply-drop',   x: 268, z: 394, facing: '+x' },
  { id: 'pocket-warden-b',       kind: 'mortar-pit',    x: 274, z: 632, facing: '+x' },
  { id: 'pocket-axis-w-north',   kind: 'shell-crater',  x: 320, z: 466, facing: '+x' },
  { id: 'pocket-axis-w-south',   kind: 'sandbag-post',  x: 336, z: 560, facing: '+x' },
  // Northern corridor (A <-> C <-> F & north-loop)
  { id: 'pocket-a-c-west',       kind: 'sandbag-post',  x: 376, z: 198, facing: '+x' },
  { id: 'pocket-a-c-ridge',      kind: 'mortar-pit',    x: 404, z: 202, facing: '+x' },
  { id: 'pocket-a-c-south',      kind: 'log-barricade', x: 414, z: 278, facing: '+x' },
  { id: 'pocket-north-loop-w',   kind: 'supply-drop',   x: 346, z: 134, facing: '+x' },
  { id: 'pocket-c-f-north',      kind: 'mortar-pit',    x: 636, z: 184, facing: '-x' },
  { id: 'pocket-c-f-south',      kind: 'log-barricade', x: 614, z: 278, facing: '-x' },
  { id: 'pocket-north-loop-e',   kind: 'supply-drop',   x: 676, z: 130, facing: '-x' },
  // Southern corridor (B <-> E <-> G & south-loop)
  { id: 'pocket-skald-b',        kind: 'log-barricade', x: 330, z: 656, facing: '+x' },
  { id: 'pocket-b-e-north',      kind: 'shell-crater',  x: 392, z: 736, facing: '+x' },
  { id: 'pocket-b-e-south',      kind: 'sandbag-post',  x: 416, z: 826, facing: '+x' },
  { id: 'pocket-south-loop-w',   kind: 'supply-drop',   x: 354, z: 884, facing: '+x' },
  { id: 'pocket-e-g-north',      kind: 'shell-crater',  x: 616, z: 742, facing: '-x' },
  { id: 'pocket-e-g-south',      kind: 'sandbag-post',  x: 606, z: 830, facing: '-x' },
  { id: 'pocket-south-loop-e',   kind: 'supply-drop',   x: 674, z: 890, facing: '-x' },
  // East valley & Bravo flanks (Avalanche <-> Krag <-> F/G/HQ)
  { id: 'pocket-avalanche-f',    kind: 'sandbag-post',  x: 666, z: 392, facing: '-x' },
  { id: 'pocket-axis-e-north',   kind: 'shell-crater',  x: 706, z: 468, facing: '-x' },
  { id: 'pocket-axis-e-south',   kind: 'sandbag-post',  x: 690, z: 574, facing: '-x' },
  { id: 'pocket-krag-g',         kind: 'mortar-pit',    x: 728, z: 636, facing: '-x' },
  { id: 'pocket-hq-e-north',     kind: 'log-barricade', x: 800, z: 412, facing: '-x' },
  { id: 'pocket-hq-e-south',     kind: 'sandbag-post',  x: 804, z: 612, facing: '-x' },
].map((p) => Object.freeze(p)));

function dirVec(facing) {
  if (facing === '+x') return [1, 0];
  if (facing === '-x') return [-1, 0];
  if (facing === '+z') return [0, 1];
  return [0, -1];
}

/** Crescent sandbag fireteam post with packed snow berm & ammo crates (0 pins). */
function buildSandbagPost(safe, kit, p) {
  const { x, z, facing } = p;
  const [dx, dz] = dirVec(facing);
  const [px, pz] = [-dz, dx];
  const arc = [
    [x + dx * 2, z + dz * 2, 1],
    [x + dx * 2 + px, z + dz * 2 + pz, 2],
    [x + dx * 2 - px, z + dz * 2 - pz, 2],
    [x + dx + px * 2, z + dz + pz * 2, 2],
    [x + dx - px * 2, z + dz - pz * 2, 2],
    [x + px * 2, z + pz * 2, 2],
    [x - px * 2, z - pz * 2, 2],
    [x - dx + px * 2, z - dz + pz * 2, 1],
    [x - dx - px * 2, z - dz - pz * 2, 1],
  ];
  for (const [ax, az, h] of arc) {
    if (!cellAllowed(kit, ax, az)) continue;
    const g = kit.top(ax, az);
    safe.box(ax, g + 1, az, ax, g + h, az, BARRICADE);
    if (h === 2 && ((ax + az) & 1) === 0) safe.set(ax, g + 3, az, SAND);
  }
  // Low windward snow berm flanking the side
  for (let k = -2; k <= 2; k++) {
    const bx = x + dx * 3 + px * k, bz = z + dz * 3 + pz * k;
    if (!cellAllowed(kit, bx, bz)) continue;
    safe.set(bx, kit.top(bx, bz) + 1, bz, Math.abs(k) <= 1 ? BB_SAND : SAND);
  }
  // Grounded ammo crates & scorched firing ground
  if (cellAllowed(kit, x - dx, z - dz)) {
    const cg = kit.top(x - dx, z - dz);
    safe.box(x - dx, cg + 1, z - dz, x - dx, cg + 1, z - dz, DUST_CRATE);
  }
  if (cellAllowed(kit, x - dx + px, z - dz + pz)) {
    const cg = kit.top(x - dx + px, z - dz + pz);
    safe.box(x - dx + px, cg + 1, z - dz + pz, x - dx + px, cg + 2, z - dz + pz, DUST_CRATE);
  }
  safe.paint(x, z, SCORCHED_EARTH);
  kit.feature('cover', { cover: 'skirmish-sandbag', x: x + 0.5, z: z + 0.5, height: 2 });
}

/** Abandoned octagonal mortar / light AA pit with 6-connected barrel (0 pins). */
function buildMortarPit(safe, kit, p) {
  const { x, z, facing } = p;
  const [dx, dz] = dirVec(facing);
  const [px, pz] = [-dz, dx];
  const floorY = kit.maxTop(x - 3, z - 3, x + 3, z + 3);
  // Grounded circular gravel/concrete apron
  for (let oz = -3; oz <= 3; oz++) {
    for (let ox = -3; ox <= 3; ox++) {
      const d = Math.hypot(ox, oz);
      if (d > 3.6) continue;
      const cx = x + ox, cz = z + oz;
      if (!cellAllowed(kit, cx, cz)) continue;
      const g = kit.top(cx, cz);
      const padMat = d <= 2.3 ? CONCRETE : GRAVEL;
      if (g < floorY) kit.box(cx, g + 1, cz, cx, floorY, cz, padMat);
      else kit.set(cx, g, cz, padMat);
      // Revetment ring (open at the rear -dx/-dz entry!)
      if (d >= 2.4 && d <= 3.5) {
        const rearDot = ox * -dx + oz * -dz;
        const sideDot = Math.abs(ox * px + oz * pz);
        if (rearDot > 1.5 && sideDot <= 1.2) continue;
        const wallH = ((ox + oz) & 3) === 0 ? 1 : 2;
        safe.box(cx, floorY + 1, cz, cx, floorY + wallH, cz, wallH === 2 ? BARRICADE : COBBLE_WALL);
      }
    }
  }
  // Central mortar baseplate + 6-connected angled tube (`orthoLine` -> 0 pins!)
  safe.box(x - 1, floorY + 1, z - 1, x + 1, floorY + 1, z + 1, METAL);
  safe.orthoLine(x, floorY + 2, z, x + dx * 2, floorY + 3, z + dz * 2, RUST);
  // Stacked ordnance crates tucked inside the rim
  const ax = x + px * 2, az = z + pz * 2;
  if (cellAllowed(kit, ax, az)) safe.box(ax, floorY + 1, az, ax, floorY + 2, az, DUST_CRATE);
  kit.feature('cover', { cover: 'skirmish-mortar', x: x + 0.5, z: z + 0.5, height: 3 });
}

/** Downed log barricade + offset concrete Jersey barrier & flank sandbags (0 pins). */
function buildLogBarricade(safe, kit, p) {
  const { x, z, facing } = p;
  const alongX = facing === '+z' || facing === '-z';
  const [dx, dz] = dirVec(facing);
  const [px, pz] = [-dz, dx];
  const g0 = kit.maxTop(x - 4, z - 4, x + 4, z + 4);
  groundBed(safe, kit, x - 4, z - 4, x + 4, z + 4, g0, GRAVEL);
  timberStack(safe, x - px * 2, z - pz * 2, { alongX, length: 5, rows: 2, floorY: g0, logMat: WOOD });
  concreteBarrier(safe, x + dx * 2 + px * 2, z + dz * 2 + pz * 2, { alongX, length: 4, height: 2, floorY: g0, hazardEnds: true });
  // Flank sandbag spur connecting sight-line cover
  for (let k = -1; k <= 1; k++) {
    const sx = x - dx * 2 + px * k, sz = z - dz * 2 + pz * k;
    if (!cellAllowed(kit, sx, sz)) continue;
    const sg = kit.top(sx, sz);
    safe.box(sx, sg + 1, sz, sx, sg + 2, sz, BARRICADE);
  }
  kit.feature('cover', { cover: 'skirmish-barricade', x: x + 0.5, z: z + 0.5, height: 2 });
}

/** Airdropped arctic supply cache: tarped crates, naval container crate, marker stake & snow berm. */
function buildSupplyDrop(safe, kit, p) {
  const { x, z, facing } = p;
  const [dx, dz] = dirVec(facing);
  const [px, pz] = [-dz, dx];
  const floorY = kit.maxTop(x - 2, z - 2, x + 2, z + 2);
  groundBed(safe, kit, x - 2, z - 2, x + 2, z + 2, floorY, BB_SAND);
  supplyCrates(safe, x - 1, z - 1, { w: 2, d: 2, h: 2, floorY, mat: DUST_CRATE, tarp: true });
  // Auxiliary blue arctic supply box + marker stake
  const bx = x + px * 2, bz = z + pz * 2;
  if (cellAllowed(kit, bx, bz)) {
    const bg = kit.top(bx, bz);
    safe.box(bx, bg + 1, bz, bx, bg + 2, bz, TEAL_SIDING);
  }
  const mx = x - px * 2, mz = z - pz * 2;
  if (cellAllowed(kit, mx, mz)) {
    const mg = kit.top(mx, mz);
    safe.box(mx, mg + 1, mz, mx, mg + 2, mz, TIMBER);
    safe.set(mx, mg + 3, mz, ACCENT);
  }
  // Low protective snow berm on threat side
  for (let k = -2; k <= 2; k++) {
    const sx = x + dx * 3 + px * k, sz = z + dz * 3 + pz * k;
    if (!cellAllowed(kit, sx, sz)) continue;
    const sg = kit.top(sx, sz);
    safe.box(sx, sg + 1, sz, sx, sg + (Math.abs(k) <= 1 ? 2 : 1), sz, SAND);
  }
  kit.feature('cover', { cover: 'skirmish-supply', x: x + 0.5, z: z + 0.5, height: 3 });
}

/** Shallow artillery shell crater cluster with scorched/mud rims & splintered battlefield cover. */
function buildShellCrater(safe, kit, p, rng) {
  const { x, z, facing } = p;
  const [dx, dz] = dirVec(facing);
  const [px, pz] = [-dz, dx];
  const centers = [
    [x, z, 3.2],
    [x + px * 4 + dx, z + pz * 4 + dz, 2.3],
  ];
  for (const [cx, cz, r] of centers) {
    const ri = Math.ceil(r + 1.5);
    for (let oz = -ri; oz <= ri; oz++) {
      for (let ox = -ri; ox <= ri; ox++) {
        const bx = cx + ox, bz = cz + oz;
        if (!cellAllowed(kit, bx, bz)) continue;
        const d = Math.hypot(ox, oz);
        const g = kit.top(bx, bz);
        if (d <= r * 0.68) {
          safe.set(bx, g, bz, SCORCHED_EARTH);
        } else if (d <= r) {
          safe.set(bx, g, bz, (ox + oz) & 1 ? MUD : SCORCHED_EARTH);
        } else if (d <= r + 1.2) {
          // Low raised rim mound (1 voxel natural ground — walkable crouch rim, zero potholes!)
          safe.set(bx, g, bz, MUD);
          if (ox * dx + oz * dz > 0 && rng() < 0.72) {
            safe.set(bx, g + 1, bz, rng() < 0.55 ? MUD : GRAVEL);
          }
        }
      }
    }
  }
  // Low rim sandbags & splintered timber/steel debris
  for (let k = -1; k <= 1; k++) {
    const sx = x + dx * 3 + px * k, sz = z + dz * 3 + pz * k;
    if (!cellAllowed(kit, sx, sz)) continue;
    safe.set(sx, kit.top(sx, sz) + 1, sz, BARRICADE);
  }
  const debris = [[x - px * 2, z - pz * 2, RUST], [x + px * 2, z + pz * 2, TIMBER], [x - dx * 2, z - dz * 2, PLANK]];
  for (const [bx, bz, mat] of debris) {
    if (!cellAllowed(kit, bx, bz)) continue;
    safe.set(bx, kit.top(bx, bz) + 1, bz, mat);
  }
  kit.feature('crater', { x: x + 0.5, z: z + 0.5, r: 3.2 });
  kit.feature('cover', { cover: 'skirmish-crater', x: x + 0.5, z: z + 0.5, height: 1 });
}

// ----------------------------------------- granite cairns & ridge snowdrifts

/**
 * Stacked Nordic stone trail cairn (`varde`): 100% vertically stacked on
 * solid alpine ground (zero pins).
 */
function buildMilestoneCairn(safe, kit, x, z, tall, blaze) {
  if (!cellAllowed(kit, x, z, { roadMargin: 4 })) return false;
  const g = kit.top(x, z);
  if (kit.solid(x, g + 1, z) || kit.solid(x, g + 2, z)) return false;
  // Check base cross fits cleanly on level-ish open ground
  for (const [ox, oz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (!cellAllowed(kit, x + ox, z + oz, { roadMargin: 3.5 })) continue;
    const ng = kit.top(x + ox, z + oz);
    if (Math.abs(ng - g) > 1) continue;
    if ((ox !== 0 || oz !== 0) && kit.solid(x + ox, ng + 1, z + oz)) continue;
    safe.set(x + ox, ng + 1, z + oz, (ox === 0 && oz === 0) ? COBBLE_WALL : STONE);
  }
  const h = tall ? 4 : 3;
  for (let y = g + 2; y <= g + h - 1; y++) {
    safe.set(x, y, z, y === g + 2 ? COBBLE_WALL : STONE);
  }
  safe.set(x, g + h, z, blaze ? ACCENT : SAND);
  kit.feature('cover', { cover: 'cairn', x: x + 0.5, z: z + 0.5, height: h });
  return true;
}

/** Natural tapered windward alpine snowdrift ridge (0 pins, natural ground blocks). */
function buildRidgeSnowdrift(safe, kit, cx, cz, len, alongX) {
  const half = Math.floor(len / 2);
  let placed = 0;
  for (let k = -half; k <= half; k++) {
    const t = 1 - Math.abs(k) / (half + 0.5);
    const maxW = t > 0.5 ? 2 : 1;
    for (let w = -maxW; w <= maxW; w++) {
      const x = alongX ? cx + k : cx + w;
      const z = alongX ? cz + w : cz + k;
      if (!cellAllowed(kit, x, z, { roadMargin: 4.5 })) continue;
      const g = kit.top(x, z);
      if (kit.solid(x, g + 1, z)) continue;
      const h = (t > 0.45 && Math.abs(w) <= 0) ? 2 : 1;
      const mat = Math.abs(w) === maxW ? BB_SAND : SAND;
      safe.box(x, g + 1, z, x, g + h, z, mat);
      placed++;
    }
  }
  return placed > 0;
}

// --------------------------------------------------- keep-out circles for flora

/** Keep-out circles exported for `flora.js` so trees/boulders never crowd wrecks or pockets. */
export const FJORD_DRESSING_KEEP_OUT = Object.freeze([
  ...WRECK_SPECS.map((w) => Object.freeze({ x: w.x + 0.5, z: w.z + 0.5, r: w.type === 'helicopter' ? 11 : 9 })),
  ...FJORD_SKIRMISH_POCKETS.map((p) => Object.freeze({ x: p.x + 0.5, z: p.z + 0.5, r: 8 })),
]);

// ---------------------------------------------------------------- main entry

/**
 * Author all battlefield dressing outside SITE_BOXES:
 *   - 10 smoking wrecks (`wreckTank`, `wreckTruck`, `wreckHeli`, `wreckBoat`)
 *   - 26 tactical forward skirmish pockets between flags
 *   - Pre-recorded artillery crater rim dressing
 *   - Grounded Nordic stone milestone cairns & alpine ridge snowdrifts
 * Returns detailed stats for tests and verification.
 */
export function buildFjordDressing(kit) {
  const safe = guardedKit(kit, 4);
  const rng = seededRandom(0xf10d0e55);
  const stats = { wrecks: 0, pockets: 0, craters: 0, cairns: 0, snowdrifts: 0 };

  // 1. Ten smoking battlefield wrecks across valley lanes & fjord shores
  for (const w of fjordWrecks()) {
    buildSmokingWreck(safe, kit, w);
    stats.wrecks++;
  }

  // 2. 26 tactical mid-route forward skirmish pockets
  for (const p of FJORD_SKIRMISH_POCKETS) {
    if (p.kind === 'sandbag-post') buildSandbagPost(safe, kit, p);
    else if (p.kind === 'mortar-pit') buildMortarPit(safe, kit, p);
    else if (p.kind === 'log-barricade') buildLogBarricade(safe, kit, p);
    else if (p.kind === 'supply-drop') buildSupplyDrop(safe, kit, p);
    else buildShellCrater(safe, kit, p, rng);
    stats.pockets++;
  }

  // 3. Pre-authored terrain craters outside SITE_BOXES: publish feature + rim debris
  for (const c of FJORD_CRATERS) {
    if (inAnySiteBox(c.x, c.z, 4)) continue;
    kit.feature('crater', { x: c.x, z: c.z, r: c.r });
    stats.craters++;
    for (let k = 0; k < 4; k++) {
      const a = k * 1.57 + rng() * 0.8;
      const rx = Math.round(c.x + Math.cos(a) * (c.r + 0.6));
      const rz = Math.round(c.z + Math.sin(a) * (c.r + 0.6));
      if (!cellAllowed(kit, rx, rz, { roadMargin: 4 })) continue;
      const g = kit.top(rx, rz);
      safe.set(rx, g + 1, rz, k % 2 === 0 ? MUD : RUST);
    }
  }

  // 4. Grounded Nordic milestone cairns (`varde`) along high ridges, passes & overlooks
  const { heights, kind, water } = kit.terrain;
  const cairnPlaced = [];
  for (let z = 56; z < SZ - 56; z += 32) {
    for (let x = 144; x < SX - 144; x += 32) {
      const cx = x + Math.floor(rng() * 18) - 9;
      const cz = z + Math.floor(rng() * 18) - 9;
      if (!cellAllowed(kit, cx, cz, { roadMargin: 5 })) continue;
      const idx = cz * SX + cx;
      const h = heights[idx];
      // Prefer elevated alpine ridges, passes, and scenic overlooks (y >= 34)
      if (h < 34 || h > 68 || water[idx] || kind[idx] !== KIND.GROUND) continue;
      if (FJORD_DRESSING_KEEP_OUT.some((k) => Math.hypot(cx - k.x, cz - k.z) < k.r + 6)) continue;
      if (cairnPlaced.some(([px, pz]) => Math.hypot(cx - px, cz - pz) < 48)) continue;
      if (rng() > 0.45) continue;
      if (buildMilestoneCairn(safe, kit, cx, cz, h >= 42, rng() < 0.55)) {
        cairnPlaced.push([cx, cz]);
        stats.cairns++;
        if (stats.cairns >= 28) break;
      }
    }
    if (stats.cairns >= 28) break;
  }

  // 5. Windward alpine ridge snowdrifts (natural mid-lane prone/crouch cover on high snow slopes)
  const driftPlaced = [];
  for (let z = 60; z < SZ - 60; z += 32) {
    for (let x = 148; x < SX - 148; x += 32) {
      const cx = x + Math.floor(rng() * 16) - 8;
      const cz = z + Math.floor(rng() * 16) - 8;
      if (!cellAllowed(kit, cx, cz, { roadMargin: 7 })) continue;
      const h = heights[cz * SX + cx];
      if (h < 35 || h > 66) continue;
      if (FJORD_DRESSING_KEEP_OUT.some((k) => Math.hypot(cx - k.x, cz - k.z) < k.r + 8)) continue;
      if (driftPlaced.some(([px, pz]) => Math.hypot(cx - px, cz - pz) < 40)) continue;
      if (rng() > 0.42) continue;
      const len = 6 + Math.floor(rng() * 6);
      if (buildRidgeSnowdrift(safe, kit, cx, cz, len, rng() < 0.5)) {
        driftPlaced.push([cx, cz]);
        stats.snowdrifts++;
        if (stats.snowdrifts >= 34) break;
      }
    }
    if (stats.snowdrifts >= 34) break;
  }

  kit.feature('dressing-summary', { ...stats });
  return stats;
}
