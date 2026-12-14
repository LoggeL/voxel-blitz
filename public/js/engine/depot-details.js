// DEPOT 07's finer-than-block detail: rails, sleepers and ballast stones,
// road paint, container corrugation and lock bars, wagon wheels and buffers,
// window sills, railings, ladders, braces, crane cables and lamp lenses.
// Instanced boxes and discs (a few draws), voxel-lit, presentation only:
// nothing collides. Which parts exist is read from the pristine map; each part
// stands on one voxel and shows only while the live world holds that pristine
// block, so a late joiner gets everything back after a round restore. LOW keeps
// the track, paint, wheels, signal box, crane and lamps and drops the rest.
import * as THREE from '../vendor/three.module.js';
import {
  BEDROCK, BUS_YELLOW, CORRUGATED_STEEL, DUST_CRATE, DUST_FLOOR, GLASS, GROUND, SY, TEAL_SIDING, TRUCK_RED, WOOD,
} from '../../../shared/world/blocks.js';
import { mulberry32 } from '../../../shared/noise.js';
import { generateDepotInto } from '../../../shared/world/flatmap-depot.js';
import { createStateApi } from '../../../shared/world/state.js';
import { DEPOT_LAYOUT } from '../../../shared/world/setpiece-depot.js';
import { patchVoxelLitMaterial } from './voxel-light.js';

const SX = 128, SZ = 96;
/** Top face of the yard floor. */
const FLOOR = GROUND + 1;

const CONTAINER_TINT = Object.freeze({
  [TRUCK_RED]: 0x7f261e, [BUS_YELLOW]: 0xc08c19, [CORRUGATED_STEEL]: 0x6f7374, [TEAL_SIDING]: 0x468a79,
});
const RAIL_HEAD = 0xaeb2b4, RAIL_WEB = 0x6d4c3c, SLEEPER = 0x56402f;
const PAINT_WHITE = 0xd9d3bd, PAINT_YELLOW = 0xd9a72a;
const DARK = 0x2f3236, STEEL = 0x7e858a, YELLOW = 0xd89c1e, STONE_TRIM = 0xc4c0b4;

/** Lowest course of a decorative ladder (3 m of bare leg below it). */
const LADDER_FOOT = 4;

const columnKey = (x, y, z) => x + z * SX + y * SX * SZ;

class Builder {
  /** @param {Function} pristine the template's getBlock */
  constructor(pristine) {
    this.getBlock = pristine;
    /** `${shape}|${finish}|${half}` -> rows */
    this.rows = new Map();
    this.matrix = new THREE.Matrix4();
    this.position = new THREE.Vector3();
    this.scale = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.euler = new THREE.Euler();
    this.half = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
  }

  /** One part: centre, size, colour and the voxel it stands on. */
  add(shape, finish, [x, y, z], [sx, sy, sz], color, support, rotation = null, turned = false) {
    this.quat.identity();
    if (rotation) this.quat.setFromEuler(this.euler.set(...rotation));
    if (turned) this.quat.premultiply(this.half);
    const matrix = new THREE.Matrix4().compose(
      this.position.set(x, y, z), this.quat, this.scale.set(sx, sy, sz));
    const key = `${shape}|${finish}|${x < SX / 2 ? 0 : 1}`;
    let list = this.rows.get(key);
    if (!list) this.rows.set(key, list = []);
    list.push({ matrix, color, support });
  }

  box(centre, size, color, support, rotation) {
    this.add('box', 'matte', centre, size, color, support, rotation);
  }

  /** A west-half part plus its point-symmetric twin in the east half. */
  pair(shape, finish, [x, y, z], size, color, [bx, by, bz], rotation = null) {
    this.add(shape, finish, [x, y, z], size, color, [bx, by, bz], rotation);
    this.add(shape, finish, [SX - x, y, SZ - z], size, color, [SX - 1 - bx, by, SZ - 1 - bz], rotation, true);
  }

  twin(centre, size, color, support, rotation) {
    this.pair('box', 'matte', centre, size, color, support, rotation);
  }

  /** A thin bar from `a` to `b` (west half, mirrored). */
  strut(a, b, thickness, color, support) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const length = Math.hypot(dx, dy, dz);
    const yaw = Math.atan2(-dz, dx), pitch = Math.asin(dy / length);
    this.twin([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [length, thickness, thickness],
      color, support, [0, yaw, pitch, 'YZX']);
  }

  /** A disc whose axis runs along z (`axis` 'x' turns it along x). */
  disc(centre, radius, depth, color, support, axis = 'z') {
    const rotation = axis === 'x' ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0];
    this.pair('disc', 'matte', centre, [radius * 2, depth, radius * 2], color, support, rotation);
  }
}

// ---------------------------------------------------------------- ground

function addTracks(b, low) {
  const rng = mulberry32(0x07de907);
  const [cross0, cross1] = DEPOT_LAYOUT.crossing;
  for (const z0 of DEPOT_LAYOUT.tracks) {
    for (let x = 3; x < SX - 3; x++) {
      const crossing = x >= cross0 && x <= cross1;
      for (const offset of [0.16, 2.84]) {
        const z = z0 + offset, support = [x, GROUND, Math.floor(z)];
        if (crossing) {
          b.add('box', 'paint', [x + 0.5, FLOOR + 0.012, z], [1, 0.024, 0.09], RAIL_HEAD, support);
        } else {
          b.box([x + 0.5, FLOOR + 0.085, z], [1, 0.07, 0.07], RAIL_WEB, support);
          b.box([x + 0.5, FLOOR + 0.135, z], [1, 0.035, 0.11], RAIL_HEAD, support);
        }
      }
      if (crossing) continue;
      const shade = rng() < 0.3 ? 0x4a3729 : SLEEPER;
      b.box([x + 0.5, FLOOR + 0.028, z0 + 1.5], [0.34, 0.056, 2.98], shade, [x, GROUND, z0 + 1]);
      if (low) continue;
      for (let i = 0; i < 5; i++) {
        const size = 0.07 + rng() * 0.09;
        const px = x + rng(), pz = z0 + 0.3 + rng() * 2.4;
        b.box([px, FLOOR + size * 0.3, pz], [size, size * 0.7, size * (0.8 + rng() * 0.5)],
          [0x85817a, 0x969188, 0x5f5c57][Math.floor(rng() * 3)], [x, GROUND, Math.floor(pz)],
          [0, rng() * 3, 0]);
      }
    }
  }
  if (low) return;
  // Loose gravel on the open yard.
  for (let i = 0; i < 760; i++) {
    const x = 3.2 + rng() * (SX - 6.4), z = 3.2 + rng() * (SZ - 6.4);
    const cell = [Math.floor(x), GROUND, Math.floor(z)];
    const size = 0.05 + rng() * 0.08;
    const color = [0x8d8272, 0xbcb09a, 0x716a60][Math.floor(rng() * 3)];
    if (b.getBlock(...cell) !== DUST_FLOOR || b.getBlock(cell[0], FLOOR, cell[2])) continue;
    b.box([x, FLOOR + size * 0.25, z], [size, size * 0.55, size], color, cell, [0, rng() * 3, 0]);
  }
}

/** Flat paint on the floor, one piece per cell; pieces under a wall stay hidden inside it. */
function paintStrip(b, x0, z0, x1, z1, color) {
  for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
    for (let z = Math.floor(z0); z < Math.ceil(z1); z++) {
      const ax = Math.max(x0, x), bx = Math.min(x1, x + 1), az = Math.max(z0, z), bz = Math.min(z1, z + 1);
      if (bx - ax < 0.01 || bz - az < 0.01) continue;
      b.pair('box', 'paint', [(ax + bx) / 2, FLOOR + 0.006, (az + bz) / 2], [bx - ax, 0.012, bz - az],
        color, [x, GROUND, z]);
    }
  }
}

function addRoadPaint(b) {
  const { haul, connector, crossing, tracks } = DEPOT_LAYOUT;
  const midZ = (haul[0] + haul[1] + 1) / 2, midX = (connector[0] + connector[1] + 1) / 2;
  for (let x = 4; x < midX - 5; x += 4) paintStrip(b, x, midZ - 0.08, x + 2, midZ + 0.08, PAINT_WHITE);
  for (let z = 4; z < haul[0] - 4; z += 4) paintStrip(b, midX - 0.08, z, midX + 0.08, z + 2, PAINT_WHITE);
  paintStrip(b, 3, haul[0] + 0.2, connector[0], haul[0] + 0.32, PAINT_YELLOW);
  paintStrip(b, 3, haul[1] + 0.68, connector[0], haul[1] + 0.8, PAINT_YELLOW);
  // Stop lines either side of the level crossing.
  // (The mirrored pieces mark the southern track.)
  for (const z of [tracks[0] - 0.8, tracks[0] + 3.5]) {
    paintStrip(b, crossing[0] + 0.3, z, midX, z + 0.3, PAINT_WHITE);
    paintStrip(b, midX, z, crossing[1] + 0.7, z + 0.3, PAINT_WHITE);
  }
  // Hatched safety edge of the loading apron and the station platform.
  for (let x = 23; x < 47; x += 1.2) paintStrip(b, x, 16.55, x + 0.6, 16.85, PAINT_YELLOW);
  paintStrip(b, 31.6, 27, 31.8, 37, PAINT_YELLOW);
  // Marked bays on the concrete hardstand under the gantry.
  paintStrip(b, 19, 60.2, 56, 60.36, PAINT_YELLOW);
  paintStrip(b, 19, 89.6, 56, 89.76, PAINT_YELLOW);
  for (const x of [19, 26, 38, 50]) paintStrip(b, x, 60.36, x + 0.16, 65, PAINT_YELLOW);
}

// ---------------------------------------------------------------- containers and wagons

/** Corrugation ribs on the long faces, frame rails and lock bars on one end. */
function containerDetail(b, { x0, z0, x1, z1, h0, h1, type }) {
  const tint = CONTAINER_TINT[type] ?? 0x666666;
  const alongX = x1 - x0 >= z1 - z0;
  const [a0, a1, c0, c1] = alongX ? [x0, x1 + 1, z0, z1 + 1] : [z0, z1 + 1, x0, x1 + 1];
  const at = (along, y, across) => (alongX ? [along, y, across] : [across, y, along]);
  const size = (w, h, d) => (alongX ? [w, h, d] : [d, h, w]);
  const cell = (along, h, across) => (alongX
    ? [Math.floor(along), GROUND + h, across] : [across, GROUND + h, Math.floor(along)]);
  for (const [face, out, edge] of [[c0, -1, c0], [c1, 1, c1 - 1]]) {
    for (let h = h0; h <= h1; h++) {
      const y = GROUND + h + 0.5;
      for (let along = a0 + 0.55; along < a1 - 0.4; along += 0.62) {
        b.twin(at(along, y, face + out * 0.025), size(0.16, 0.86, 0.05), tint, cell(along, h, edge));
      }
    }
    for (let along = a0; along < a1; along++) {
      b.twin(at(along + 0.5, GROUND + h0 + 0.05, face + out * 0.04), size(1, 0.1, 0.08), DARK, cell(along, h0, edge));
      b.twin(at(along + 0.5, GROUND + h1 + 0.95, face + out * 0.04), size(1, 0.1, 0.08), DARK, cell(along, h1, edge));
    }
  }
  // Corner posts and their castings.
  for (const along of [a0, a1]) {
    for (const across of [c0, c1]) {
      const support = (h) => cell(along === a0 ? a0 : a1 - 1, h, across === c0 ? c0 : c1 - 1);
      for (let h = h0; h <= h1; h++) {
        b.twin(at(along, GROUND + h + 0.5, across), [0.13, 1, 0.13], DARK, support(h));
      }
      b.twin(at(along, GROUND + h0 + 0.09, across), [0.18, 0.18, 0.18], STEEL, support(h0));
      b.twin(at(along, GROUND + h1 + 0.91, across), [0.18, 0.18, 0.18], STEEL, support(h1));
    }
  }
  for (const across of [c0 + 0.9, c0 + 1.35, c1 - 1.35, c1 - 0.9]) {
    for (let h = h0; h <= h1; h++) {
      b.twin(at(a1 + 0.03, GROUND + h + 0.5, across), size(0.06, 0.94, 0.06), STEEL,
        cell(a1 - 1, h, Math.floor(across)));
    }
  }
}

/** Two axles per bogie on both sides, buffers at both ends. */
function wagonRunningGear(b, { x0, x1, z }) {
  for (const bogie of [x0 + 1, x1 - 2]) {
    for (const cx of [bogie + 0.5, bogie + 1.5]) {
      for (const [face, out, edge] of [[z, -1, z], [z + 3, 1, z + 2]]) {
        const support = [Math.floor(cx), GROUND + 1, edge];
        b.disc([cx, FLOOR + 0.52, face + out * 0.05], 0.44, 0.1, DARK, support);
        b.disc([cx, FLOOR + 0.52, face + out * 0.11], 0.15, 0.04, STEEL, support);
      }
    }
  }
  for (const [end, out, edge] of [[x0, -1, x0], [x1 + 1, 1, x1]]) {
    for (const bz of [z + 0.6, z + 2.4]) {
      const support = [edge, GROUND + 2, Math.floor(bz)];
      b.disc([end + out * 0.18, GROUND + 2.5, bz], 0.11, 0.36, STEEL, support, 'x');
      b.disc([end + out * 0.37, GROUND + 2.5, bz], 0.26, 0.06, DARK, support, 'x');
    }
  }
}

function boxcarDetail(b, { x0, x1, z }) {
  // Centre of the three-wide sliding door.
  const mid = ((x0 + x1) >> 1) + 0.5;
  for (const [face, out, edge] of [[z, -1, z], [z + 3, 1, z + 2]]) {
    for (let h = 3; h <= 5; h++) {
      for (const x of [x0 + 1.2, x0 + 2.4, x1 - 1.4, x1 - 0.2]) {
        b.twin([x, GROUND + h + 0.5, face + out * 0.03], [0.14, 1, 0.06], 0x742219, [Math.floor(x), GROUND + h, edge]);
      }
      for (const x of [mid - 1.5, mid + 1.5]) {
        b.twin([x, GROUND + h + 0.5, face + out * 0.05], [0.12, 1, 0.1], DARK, [Math.floor(x), GROUND + h, edge]);
      }
    }
    for (let x = Math.floor(mid) - 2; x <= Math.floor(mid) + 2; x++) {
      b.twin([x + 0.5, GROUND + 5.94, face + out * 0.09], [1, 0.1, 0.1], STEEL, [x, GROUND + 5, edge]);
    }
  }
  for (let x = x0; x <= x1; x++) {
    b.twin([x + 0.5, GROUND + 7.04, z + 1.5], [0.96, 0.07, 0.8], 0x5a4a3c, [x, GROUND + 6, z + 1]);
  }
}

function locoDetail(b, { x0, x1, z }) {
  // Handrails along the hood on both sides.
  for (const [face, edge] of [[z - 0.13, z], [z + 3.13, z + 2]]) {
    for (let x = x0 + 1; x <= x1 - 6; x++) {
      const support = [x, GROUND + 2, edge];
      b.twin([x + 0.5, GROUND + 3.92, face], [1, 0.06, 0.06], 0xe8e2cf, support);
      if ((x - x0) % 2) b.twin([x + 0.5, GROUND + 3.45, face], [0.06, 0.92, 0.06], 0xe8e2cf, support);
    }
  }
  for (const [end, out, edge] of [[x0 + 1, -1, x0 + 1], [x1 + 1, 1, x1]]) {
    for (const lz of [z + 0.6, z + 2.4]) {
      b.pair('box', 'glow', [end + out * 0.03, GROUND + 3.6, lz], [0.06, 0.24, 0.34], 0xffe9b4,
        [edge, GROUND + 3, Math.floor(lz)]);
    }
  }
  b.twin([x0 + 3.5, GROUND + 7.1, z + 1.5], [0.7, 0.2, 0.7], DARK, [x0 + 3, GROUND + 6, z + 1]);
}

function ladder(b, x, z, h0, h1, axis, support) {
  for (let h = h0; h < h1; h++) {
    const voxel = support(h);
    for (const side of [-0.32, 0.32]) {
      b.twin(axis === 'x' ? [x, GROUND + h + 0.5, z + side] : [x + side, GROUND + h + 0.5, z],
        [0.07, 1, 0.07], DARK, voxel);
    }
    for (const rung of [0.2, 0.55, 0.9]) {
      b.twin([x, GROUND + h + rung, z], axis === 'x' ? [0.05, 0.05, 0.64] : [0.64, 0.05, 0.05], DARK, voxel);
    }
  }
}

function addRollingStockDetail(b, low) {
  for (const wagon of DEPOT_LAYOUT.wagons) {
    wagonRunningGear(b, wagon);
    const { x0, x1, z, kind } = wagon;
    if (kind === 'loco') locoDetail(b, wagon);
    if (low) continue;
    if (kind === 'boxcar') boxcarDetail(b, wagon);
    if (kind === 'tank') {
      ladder(b, (x0 + x1 + 1) / 2, z - 0.08, 3, 5, 'z', (h) => [(x0 + x1 + 1) >> 1, GROUND + h, z]);
    }
  }
}

/** Road wheels on the freight truck, forklift and rail-stock flatbed. */
function addVehicleDetail(b) {
  for (const cx of [31, 38, 43]) {
    for (const [face, out, edge] of [[17, -1, 17], [24, 1, 23]]) {
      const support = [cx - 1, GROUND + 1, edge];
      b.disc([cx, GROUND + 2, face + out * 0.05], 0.94, 0.1, 0x222326, support);
      b.disc([cx, GROUND + 2, face + out * 0.11], 0.42, 0.04, STEEL, support);
      b.disc([cx, GROUND + 2, face + out * 0.14], 0.13, 0.04, DARK, support);
    }
  }
  for (const cz of [81.5, 83.5]) {
    for (const [face, out, edge] of [[44, -1, 44], [47, 1, 46]]) {
      const support = [edge, GROUND + 1, Math.floor(cz)];
      b.disc([face + out * 0.05, GROUND + 1.45, cz], 0.45, 0.1, 0x222326, support, 'x');
      b.disc([face + out * 0.11, GROUND + 1.45, cz], 0.16, 0.04, YELLOW, support, 'x');
    }
  }
  // The forklift's two tines, flat on the floor ahead of its mast.
  for (const x of [45.2, 45.8]) {
    b.twin([x, FLOOR + 0.05, 79.55], [0.14, 0.08, 0.9], STEEL, [45, GROUND, 79]);
    b.twin([x, FLOOR + 0.32, 80.05], [0.14, 0.62, 0.1], STEEL, [45, GROUND, 80]);
  }
  for (const cx of [45.5, 49.5]) {
    for (const [face, out, edge] of [[43, -1, 43], [46, 1, 45]]) {
      b.disc([cx, GROUND + 1.5, face + out * 0.05], 0.48, 0.1, DARK, [Math.floor(cx), GROUND + 1, edge]);
    }
  }
  // Loose rail lengths strapped onto the flatbed.
  for (const z of [43.3, 43.75, 44.2, 44.65, 45.1, 45.6]) {
    for (let x = 45; x <= 49; x++) {
      b.twin([x + 0.5, GROUND + 4.07, z], [1, 0.14, 0.12], 0x8a6a58, [x, GROUND + 3, Math.floor(z)]);
    }
  }
}

/**
 * Battens round every crate stack face: corner posts, lid and base rails,
 * read off the voxels so the frames follow each stack's own outline.
 */
function addCrateFrames(b) {
  const crate = (x, y, z) => {
    const type = b.getBlock(x, y, z);
    return type === DUST_CRATE || (type === WOOD && y === GROUND + 1);
  };
  const BATTEN = 0x5a4a2c;
  for (let x = 4; x < SX - 4; x++) {
    for (let z = 4; z < SZ - 4; z++) {
      for (let y = GROUND + 1; y <= GROUND + 6; y++) {
        if (!crate(x, y, z)) continue;
        const support = [x, y, z];
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (b.getBlock(x + dx, y, z + dz)) continue;
          // Face centre just outside the voxel; `u` runs along the face.
          const fx = x + 0.5 + dx * 0.52, fz = z + 0.5 + dz * 0.52;
          const flat = (w, h) => (dx ? [0.05, h, w] : [w, h, 0.05]);
          for (const u of [-1, 1]) {
            const ux = dx ? 0 : u, uz = dx ? u : 0;
            if (crate(x + ux, y, z + uz)) continue;
            b.box([fx + ux * 0.45, y + 0.5, fz + uz * 0.45], flat(0.1, 1), BATTEN, support);
          }
          if (!crate(x, y + 1, z)) b.box([fx, y + 0.95, fz], flat(1, 0.1), BATTEN, support);
          if (!crate(x, y - 1, z) || b.getBlock(x, y - 1, z) !== b.getBlock(x, y, z)) {
            b.box([fx, y + 0.05, fz], flat(1, 0.1), BATTEN, support);
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------- walls and towers

/** Sills, lintels and mullions on the wall windows; slats on the roller doors. */
function addWallRelief(b) {
  const faces = [
    { count: SX, cell: (a) => [a, 2], at: (a, out) => [a, 3 + out], x: true },
    { count: SX, cell: (a) => [a, SZ - 3], at: (a, out) => [a, SZ - 3 - out], x: true },
    { count: SZ, cell: (a) => [2, a], at: (a, out) => [3 + out, a], x: false },
    { count: SZ, cell: (a) => [SX - 3, a], at: (a, out) => [SX - 3 - out, a], x: false },
  ];
  for (const face of faces) {
    const place = (a, y, out, w, h, d, color, support) => {
      const [x, z] = face.at(a, out);
      b.box([x, y, z], face.x ? [w, h, d] : [d, h, w], color, support);
    };
    for (let a = 3; a < face.count - 3; a++) {
      const [cx, cz] = face.cell(a);
      const sill = [cx, GROUND + 3, cz], head = [cx, GROUND + 4, cz];
      if (b.getBlock(...sill) === GLASS) {
        place(a + 0.5, GROUND + 2.94, 0.07, 1.04, 0.12, 0.14, STONE_TRIM, sill);
        place(a + 0.5, GROUND + 5.06, 0.05, 1.04, 0.12, 0.1, STONE_TRIM, head);
        place(a + 0.5, GROUND + 4, 0.02, 1, 0.07, 0.04, DARK, sill);
        place(a + 0.5, GROUND + 3.5, 0.02, 0.07, 1, 0.04, DARK, sill);
        place(a + 0.5, GROUND + 4.5, 0.02, 0.07, 1, 0.04, DARK, head);
      }
      for (let h = 1; h <= 4; h++) {
        if (b.getBlock(cx, GROUND + h, cz) !== CORRUGATED_STEEL) continue;
        for (const rise of [0.25, 0.75]) {
          place(a + 0.5, GROUND + h + rise, 0.02, 1, 0.08, 0.04, 0x676b6c, [cx, GROUND + h, cz]);
        }
      }
    }
  }
}

function addShedDetail(b) {
  // Door tracks and downpipes on the goods shed front (z = 13 face).
  for (let x = 28; x <= 42; x++) b.twin([x + 0.5, GROUND + 4.1, 13.07], [1, 0.12, 0.1], DARK, [x, GROUND + 4, 12]);
  for (let x = 24; x <= 45; x++) b.twin([x + 0.5, GROUND + 6.95, 14.02], [1, 0.12, 0.16], DARK, [x, GROUND + 7, 13]);
  for (const x of [24.2, 45.8]) {
    for (let h = 1; h <= 6; h++) b.twin([x, GROUND + h + 0.5, 13.09], [0.16, 1, 0.16], DARK, [Math.floor(x), GROUND + h, 12]);
  }
  // Gatehouse doors (west and east faces): frame, handle and a lamp above.
  for (const [x, out, edge] of [[28, -1, 28], [33, 1, 32]]) {
    for (const z of [47.04, 48.96]) {
      for (let h = 1; h <= 3; h++) b.twin([x + out * 0.04, GROUND + h + 0.5, z], [0.08, 1, 0.1], DARK, [edge, GROUND + h, Math.floor(z)]);
    }
    for (const z of [47.5, 48.5]) b.twin([x + out * 0.04, GROUND + 3.96, z], [0.08, 0.1, 1], DARK, [edge, GROUND + 4, Math.floor(z)]);
    b.twin([x + out * 0.05, GROUND + 2.1, 48.35], [0.08, 0.1, 0.28], STEEL, [edge, GROUND + 2, 48]);
    b.pair('box', 'glow', [x + out * 0.09, GROUND + 4.35, 48], [0.18, 0.2, 0.5], 0xffe2a6, [edge, GROUND + 4, 48]);
  }
  // Station canopy posts at the platform edge.
  for (const z of [29.15, 33.85]) {
    for (let h = 1; h <= 3; h++) b.twin([28.85, GROUND + h + 0.5, z], [0.12, 1, 0.12], 0x5d4328, [28, GROUND + 4, Math.floor(z)]);
  }
}

function railing(b, x0, z0, x1, z1, y, color, support) {
  const run = (from, to, point, alongX) => {
    for (let a = from; a < to; a++) {
      const [x, z] = point(a + 0.5);
      const voxel = support(Math.floor(x), Math.floor(z));
      const size = (w) => (alongX ? [w, 0.07, 0.07] : [0.07, 0.07, w]);
      b.box([x, y + 0.95, z], size(1), color, voxel);
      b.box([x, y + 0.5, z], size(1), color, voxel);
      b.box([x, y + 0.5, z], [0.07, 0.95, 0.07], color, voxel);
    }
  };
  run(x0, x1, (a) => [a, z0 + 0.06], true);
  run(x0, x1, (a) => [a, z1 - 0.06], true);
  run(z0, z1, (a) => [x0 + 0.06, a], false);
  run(z0, z1, (a) => [x1 - 0.06, a], false);
}

function clamp(value, low, high) { return Math.max(low, Math.min(high, value)); }

function addSignalBoxDetail(b) {
  const { x0, x1, z0, z1, cabin, roof } = DEPOT_LAYOUT.signalBox;
  const gallery = 6;
  railing(b, x0 - 1, z0 - 1, x1 + 2, z1 + 2, GROUND + gallery + 1, DARK,
    (x, z) => [clamp(x, x0 - 1, x1 + 1), GROUND + gallery, clamp(z, z0 - 1, z1 + 1)]);
  // Glazing bars round the cabin.
  for (let h = cabin; h <= cabin + 1; h++) {
    const y = GROUND + h + 0.5;
    for (let x = x0; x <= x1; x++) {
      for (const [z, edge] of [[z0 - 1.015, z0 - 1], [z1 + 2.015, z1 + 1]]) {
        b.box([x, y, z], [0.08, 1, 0.04], DARK, [x, GROUND + h, edge]);
      }
    }
    for (let z = z0; z <= z1; z++) {
      for (const [x, edge] of [[x0 - 1.015, x0 - 1], [x1 + 2.015, x1 + 1]]) {
        b.box([x, y, z], [0.04, 1, 0.08], DARK, [edge, GROUND + h, z]);
      }
    }
  }
  // Station clocks on the north and south faces of the brick base.
  for (const [z, out, edge] of [[z0, -1, z0], [z1 + 1, 1, z1]]) {
    const support = [64, GROUND + 4, edge], y = GROUND + 4.2;
    b.add('disc', 'matte', [64, y, z + out * 0.06], [1.5, 0.12, 1.5], DARK, support, [Math.PI / 2, 0, 0]);
    b.add('disc', 'matte', [64, y, z + out * 0.13], [1.26, 0.04, 1.26], 0xf1ead4, support, [Math.PI / 2, 0, 0]);
    b.box([64, y + 0.2, z + out * 0.165], [0.08, 0.46, 0.02], DARK, support);
    b.box([64 + out * 0.15, y, z + out * 0.165], [0.36, 0.09, 0.02], DARK, support);
  }
  // Radio mast and its crossbars standing on the brick roof cap.
  const cap = [63, GROUND + roof + 1, 47], foot = GROUND + roof + 2;
  b.box([64, foot + 2.4, 48], [0.16, 4.8, 0.16], DARK, cap);
  for (const [rise, span] of [[2.2, 1.7], [3.4, 1.2], [4.5, 0.7]]) {
    b.box([64, foot + rise, 48], [span, 0.08, 0.08], STEEL, cap);
  }
  b.add('box', 'glow', [64, foot + 4.9, 48], [0.18, 0.18, 0.18], 0xff6a4a, cap);
  // Lamps under the gallery corners.
  for (const [x, z] of [[x0 - 0.6, z0 - 0.6], [x1 + 1.6, z0 - 0.6]]) {
    const support = [Math.floor(x), GROUND + gallery, Math.floor(z)];
    b.pair('box', 'glow', [x, GROUND + gallery - 0.03, z], [0.4, 0.06, 0.4], 0xffe2a6, support);
  }
}

function addTowerDetail(b) {
  const { x0, z0, size } = DEPOT_LAYOUT.waterTower;
  const x1 = x0 + size - 1, z1 = z0 + size - 1;
  // Cross braces between the water tower's legs.
  for (const [lo, hi] of [[1, 5], [5, 9]]) {
    const y0 = GROUND + lo + 0.1, y1 = GROUND + hi - 0.1;
    for (const z of [z0 + 0.5, z1 + 0.5]) {
      b.strut([x0 + 1, y0, z], [x1, y1, z], 0.14, 0x6b4d2d, [x0, GROUND + lo + 1, Math.floor(z)]);
      b.strut([x0 + 1, y1, z], [x1, y0, z], 0.14, 0x6b4d2d, [x1, GROUND + lo + 1, Math.floor(z)]);
    }
    for (const x of [x0 + 0.5, x1 + 0.5]) {
      b.strut([x, y0, z0 + 1], [x, y1, z1], 0.14, 0x6b4d2d, [Math.floor(x), GROUND + lo + 1, z0]);
      b.strut([x, y1, z0 + 1], [x, y0, z1], 0.14, 0x6b4d2d, [Math.floor(x), GROUND + lo + 1, z1]);
    }
  }
  // Service ladders start above reach: nothing on Depot is climbable.
  ladder(b, x1 + 1.1, z0 + 1.5, LADDER_FOOT, 16, 'x',
    (h) => (h <= 9 ? [x1, GROUND + Math.min(h, 8), z0] : [x1, GROUND + h, z0 + 1]));
  const silo = DEPOT_LAYOUT.silo;
  ladder(b, silo.x0 + silo.size + 0.1, silo.z0 + 2.5, LADDER_FOOT, silo.h + 1, 'x',
    (h) => [silo.x0 + silo.size - 1, GROUND + h, silo.z0 + 2]);
}

function addCraneDetail(b) {
  const { x0, x1, z0, z1, h } = DEPOT_LAYOUT.crane;
  const beam = GROUND + h;
  for (const z of [z0, z1]) {
    // Knee braces under the beam and a zigzag lattice on its yard face.
    b.strut([x0 + 2, beam - 3, z + 0.5], [x0 + 4.6, beam, z + 0.5], 0.22, YELLOW, [x0, beam - 3, z]);
    b.strut([x1, beam - 3, z + 0.5], [x1 - 2.6, beam, z + 0.5], 0.22, YELLOW, [x1, beam - 3, z]);
    for (const face of [z - 0.04, z + 1.04]) {
      for (let x = x0; x <= x1; x += 2) {
        b.strut([x, beam + 0.06, face], [x + 1, beam + 0.94, face], 0.08, DARK, [x, beam, z]);
        b.strut([x + 1, beam + 0.94, face], [x + 2, beam + 0.06, face], 0.08, DARK, [x + 1, beam, z]);
      }
    }
  }
  // Trolley, cables and hook block hung high under the far beam.
  const support = [40, beam, z1];
  b.twin([40.5, beam - 0.18, z1 + 0.5], [1.5, 0.36, 1.2], DARK, support);
  for (const x of [40.15, 40.85]) b.twin([x, beam - 3.1, z1 + 0.5], [0.05, 5.5, 0.05], DARK, support);
  b.twin([40.5, beam - 6.05, z1 + 0.5], [0.95, 0.5, 0.45], YELLOW, support);
  b.twin([40.5, beam - 6.5, z1 + 0.5], [0.16, 0.44, 0.16], STEEL, support);
  b.twin([40.65, beam - 6.74, z1 + 0.5], [0.42, 0.14, 0.14], STEEL, support);
}

function addMastLamps(b) {
  for (const { x, z, h } of DEPOT_LAYOUT.masts) {
    for (let dx = -1; dx <= 1; dx++) {
      const support = [x + dx, GROUND + h + 1, z];
      b.pair('box', 'glow', [x + dx + 0.5, GROUND + h + 0.97, z + 0.5], [0.7, 0.06, 0.5], 0xffedc4, support);
      b.twin([x + dx + 0.5, GROUND + h + 2.05, z + 0.5], [0.8, 0.1, 0.8], DARK, support);
    }
  }
}

// ---------------------------------------------------------------- assembly

let depotPristineGetter = null;
function depotPristineGetBlock() {
  if (!depotPristineGetter) {
    const blocks = new Uint8Array(SX * SY * SZ);
    const heights = new Int16Array(SX * SZ);
    const world = createStateApi(blocks, heights, null, 'depot');
    generateDepotInto(world, blocks, heights);
    blocks.fill(BEDROCK, 0, SX * SZ);
    depotPristineGetter = world.getBlock;
  }
  return depotPristineGetter;
}

export function buildDepotDetails(getBlock, { lightUniforms = null, tier = 'medium' } = {}) {
  const low = tier === 'low';
  const pristine = depotPristineGetBlock();
  const b = new Builder(pristine);
  /** A part shows while the live voxel under it is still the pristine block. */
  const standing = ([x, y, z]) => getBlock(x, y, z) === pristine(x, y, z);
  addTracks(b, low);
  addRoadPaint(b);
  addRollingStockDetail(b, low);
  addVehicleDetail(b);
  addSignalBoxDetail(b);
  addCraneDetail(b);
  addMastLamps(b);
  if (!low) {
    for (const spec of DEPOT_LAYOUT.containers) containerDetail(b, spec);
    addCrateFrames(b);
    addWallRelief(b);
    addShedDetail(b);
    addTowerDetail(b);
  }

  const group = new THREE.Group();
  group.name = 'depot-details';
  const shapes = {
    box: new THREE.BoxGeometry(1, 1, 1),
    disc: new THREE.CylinderGeometry(0.5, 0.5, 1, 14),
  };
  const lit = (material) => (lightUniforms ? patchVoxelLitMaterial(material, lightUniforms, 'voxel-lit') : material);
  const materials = {
    matte: lit(new THREE.MeshLambertMaterial()),
    // Floor paint wins the depth test against the voxel floor at range.
    paint: lit(new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 })),
    glow: new THREE.MeshBasicMaterial(),
  };

  /** voxel key -> [{ mesh, slot, matrix, shown }] */
  const supports = new Map();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const color = new THREE.Color();
  const meshes = [];
  for (const [key, rows] of b.rows) {
    const [shape, finish] = key.split('|');
    const mesh = new THREE.InstancedMesh(shapes[shape], materials[finish], rows.length);
    mesh.name = `depot-${key}`;
    mesh.receiveShadow = finish !== 'glow';
    rows.forEach((row, slot) => {
      const [x, y, z] = row.support;
      const shown = standing(row.support);
      mesh.setMatrixAt(slot, shown ? row.matrix : hidden);
      mesh.setColorAt(slot, color.setHex(row.color));
      const voxel = columnKey(x, y, z);
      let list = supports.get(voxel);
      if (!list) supports.set(voxel, list = []);
      list.push({ mesh, slot, matrix: row.matrix, shown });
    });
    // Bounds over every row, so a part restored later is not culled away.
    const box = new THREE.Box3();
    const point = new THREE.Vector3();
    for (const row of rows) box.expandByPoint(point.setFromMatrixPosition(row.matrix));
    mesh.boundingSphere = box.expandByScalar(4).getBoundingSphere(new THREE.Sphere());
    meshes.push(mesh);
    group.add(mesh);
  }

  return {
    group,
    /** Block deltas hide the parts standing on a destroyed voxel and restore them. */
    applyDeltas(deltas) {
      for (const d of deltas) {
        const list = supports.get(columnKey(d.x, d.y, d.z));
        if (!list) continue;
        const shown = standing([d.x, d.y, d.z]);
        for (const part of list) {
          if (part.shown === shown) continue;
          part.shown = shown;
          part.mesh.setMatrixAt(part.slot, shown ? part.matrix : hidden);
          part.mesh.instanceMatrix.needsUpdate = true;
        }
      }
    },
    dispose() {
      for (const mesh of meshes) mesh.dispose();
      for (const geometry of Object.values(shapes)) geometry.dispose();
      for (const material of Object.values(materials)) material.dispose();
      supports.clear();
      group.clear();
    },
  };
}
