// Reusable Nordic Alpine, Maritime, Military & Industrial props for Ironfjord
// (`fjord`). Every helper grounds cleanly to terrain (`kit.top`) or an explicit
// `floorY`, respects road clearances, satisfies structural-integrity spans, and
// records cover / wreck (ConquestAmbience smoke anchor) / prop metadata.
//
// Import ONLY from `../blocks.js` and `./kit.js` (zero circular imports).

import {
  AIR, STONE, SAND, BB_SAND, WOOD, LEAVES, CONCRETE, METAL, ACCENT, PLANK, GLASS, PALE,
  RUST, BRICK, YELLOW_SIDING, TEAL_SIDING, ASPHALT, ROOF, BUS_YELLOW, TRUCK_RED, DUST_SANDSTONE,
  DUST_ROCK, DUST_CRATE, DUST_WOOD, BARRICADE, MOLTEN, GRAVEL, SCORCHED_EARTH,
  PINE_LEAVES, BIRCH_LOG, COBBLE_WALL, TIMBER, CORRUGATED_STEEL, SOOT_BRICK,
  MC_CLAY, MC_GLOWSTONE, MC_WATER, MC_WOOL_WHITE, MC_WOOL_RED,
} from '../blocks.js';
import { FJORD_PALETTE } from './kit.js';

// ------------------------------------------------------- geometry & line cover

/** 4-connected integer cells along a line, so walls never leak at diagonals. */
export function lineCells(ax, az, bx, bz) {
  let x = Math.floor(ax), z = Math.floor(az);
  const x1 = Math.floor(bx), z1 = Math.floor(bz);
  const cells = [[x, z]];
  const dx = Math.abs(x1 - x), dz = Math.abs(z1 - z);
  const sx = Math.sign(x1 - x), sz = Math.sign(z1 - z);
  let err = dx - dz;
  while (x !== x1 || z !== z1) {
    if (2 * err > -dz && (2 * err < dx ? Math.abs(err - dz) <= Math.abs(err + dx) : true) && x !== x1) {
      err -= dz; x += sx;
    } else {
      err += dx; z += sz;
    }
    cells.push([x, z]);
  }
  return cells;
}

/**
 * A grounded wall of `height` voxels along a polyline with optional periodic
 * gaps, top coping cap, and automatic road/water breaks.
 */
export function groundWall(kit, points, height, material, {
  gapEvery = 0,
  gapWidth = 3,
  cap = null,
  kind = 'wall',
  roadMargin = 1.5,
} = {}) {
  let n = 0;
  for (let i = 1; i < points.length; i++) {
    const cells = lineCells(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
    for (const [x, z] of cells) {
      n++;
      if (gapEvery && n % gapEvery < gapWidth) continue;
      if (roadMargin > 0 && kit.isRoad(x, z, roadMargin)) continue;
      if (kit.isWater(x, z)) continue;
      const g = kit.top(x, z);
      kit.box(x, g + 1, z, x, g + height, z, material);
      if (cap) kit.set(x, g + height + 1, z, cap);
    }
  }
  return kit.feature('cover', { cover: kind, points: points.map((p) => [p[0], p[1]]), height });
}

export const stoneWall = (kit, points, opts = {}) => groundWall(
  kit, points, opts.height ?? 2, FJORD_PALETTE.cobble,
  { gapEvery: opts.gapEvery ?? 0, gapWidth: opts.gapWidth ?? 3, cap: opts.snowCap ? FJORD_PALETTE.snow : opts.cap ?? null, kind: 'stone wall', roadMargin: opts.roadMargin ?? 1.5 },
);

export const sandbagLine = (kit, points, opts = {}) => groundWall(
  kit, points, opts.height ?? 2, BARRICADE,
  { gapEvery: opts.gapEvery ?? 0, gapWidth: opts.gapWidth ?? 2, cap: opts.snowCap ? FJORD_PALETTE.snow : null, kind: 'sandbags', roadMargin: opts.roadMargin ?? 1.5 },
);

export const snowBerm = (kit, points, opts = {}) => groundWall(
  kit, points, opts.height ?? 2, opts.packed ? BB_SAND : SAND,
  { gapEvery: opts.gapEvery ?? 0, gapWidth: 4, kind: 'snow berm', roadMargin: opts.roadMargin ?? 2 },
);

/** Post-and-rail Nordic timber fence along a polyline. */
export function timberFence(kit, points, {
  postMat = FJORD_PALETTE.timber,
  railMat = PLANK,
  postEvery = 3,
  roadMargin = 1.5,
} = {}) {
  for (let i = 1; i < points.length; i++) {
    const cells = lineCells(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
    cells.forEach(([x, z], k) => {
      if ((roadMargin > 0 && kit.isRoad(x, z, roadMargin)) || kit.isWater(x, z)) return;
      const g = kit.top(x, z);
      if (k % postEvery === 0) kit.box(x, g + 1, z, x, g + 2, z, postMat);
      else kit.set(x, g + 2, z, railMat);
    });
  }
  return kit.feature('cover', { cover: 'fence', points: points.map((p) => [p[0], p[1]]), height: 2 });
}

/** Czech anti-tank steel hedgehog (crossed X beams on splayed feet). */
export function czechHedgehog(kit, x, z, { acrossX = true, floorY = null } = {}) {
  const g = floorY ?? kit.top(x, z);
  const [ux, uz] = acrossX ? [1, 0] : [0, 1];
  for (const k of [-1, 1]) {
    kit.set(x + ux * k, g + 1, z + uz * k, RUST);
    kit.set(x - ux * k, g + 3, z - uz * k, RUST);
    kit.set(x + uz * k, g + 1, z + ux * k, RUST);
  }
  kit.set(x, g + 2, z, METAL);
  return kit.feature('cover', { cover: 'hedgehog', x, z, height: 3 });
}

/** Heavy concrete Jersey road barrier (3-5 m long, 1-2 m tall). */
export function concreteBarrier(kit, x, z, { alongX = true, length = 4, height = 2, floorY = null, hazardEnds = true } = {}) {
  const g = floorY ?? kit.top(x, z);
  const half = Math.floor(length / 2);
  const x0 = alongX ? x - half : x, x1 = alongX ? x0 + length - 1 : x;
  const z0 = alongX ? z : z - half, z1 = alongX ? z : z0 + length - 1;
  kit.box(x0, g + 1, z0, x1, g + height, z1, CONCRETE);
  if (hazardEnds && height >= 2) {
    kit.set(x0, g + height, z0, ACCENT);
    kit.set(x1, g + height, z1, ACCENT);
  }
  return kit.feature('cover', { cover: 'barrier', x, z, height });
}

// -------------------------------------------------- alpine flora & ice outcrops

function squareTier(kit, x, z, half, y0, y1, m) {
  if (y1 >= y0) kit.fillAir(x - half, y0, z - half, x + half, y1, z + half, m);
}

/**
 * Boreal Nordic spruce/pine: square tiers for 3x cheaper greedy meshing in
 * near chunks and distant shell, trunk (`WOOD` — chamfered spruce bark on fjord)
 * ending inside the lower skirt so it doesn't split distant crown faces.
 * `PINE_LEAVES` automatically receives snow-dusted tops + 3D snow tufts on fjord.
 */
export function nordicPine(kit, x, z, height, rng, { snowCap = false } = {}) {
  if (kit.isWater(x, z) || kit.isRoad(x, z, 1.5)) return;
  const g = kit.top(x, z);
  const trunk = Math.max(3, Math.round(height * 0.28));
  kit.fillAir(x, g + 1, z, x, g + trunk, z, FJORD_PALETTE.spruceLog);
  const crown = Math.max(4, height - trunk);
  const halves = height >= 14 ? [3, 2, 1, 0] : [2, 1, 0];
  const shares = height >= 14 ? [0.28, 0.30, 0.24, 0.18] : [0.40, 0.35, 0.25];
  let y = g + trunk;
  halves.forEach((half, k) => {
    const layers = k === halves.length - 1 ? Math.max(1, g + height - y + 1) : Math.max(1, Math.round(crown * shares[k]));
    squareTier(kit, x, z, half, y, y + layers - 1, PINE_LEAVES);
    y += layers;
  });
  if (snowCap && (!rng || rng() < 0.65)) {
    kit.fillStrictAir(x, g + height + 1, z, x, g + height + 1, z, SAND);
  }
}

/** Pale white-bark Nordic birch (`BIRCH_LOG` + frosted `LEAVES`). */
export function alpineBirch(kit, x, z, height, rng) {
  if (kit.isWater(x, z) || kit.isRoad(x, z, 1.5)) return;
  const g = kit.top(x, z);
  const top = g + height;
  kit.fillAir(x, g + 1, z, x, Math.max(g + 2, top - 4), z, BIRCH_LOG);
  const half = rng && rng() < 0.45 ? 2 : 1;
  squareTier(kit, x, z, half, Math.max(g + 3, top - 4), top - 1, LEAVES);
  squareTier(kit, x, z, 0, top, top, LEAVES);
}

/** Organic granite/gneiss boulder outcrop with optional snow crust. */
export function graniteBoulder(kit, x, z, rng, { radius = null, snow = true } = {}) {
  if (kit.isWater(x, z) || kit.isRoad(x, z, 2)) return null;
  const g = kit.top(x, z);
  const r = radius ?? (1.4 + (rng ? rng() * 1.4 : 0.7));
  const mat = rng && rng() < 0.45 ? DUST_ROCK : STONE;
  kit.ellipsoid(x + 0.5, g + 0.6, z + 0.5, r, r * 0.78, r * 0.92, mat, true);
  if (snow) {
    const capY = g + Math.round(r * 0.78) + 1;
    kit.cylinderLayer(x + 0.5, z + 0.5, Math.max(0.7, r * 0.55), capY, SAND);
  }
  return kit.feature('cover', { cover: 'boulder', x, z, height: Math.ceil(r) });
}

/** Pack-ice / frozen shoreline shelf floating cleanly at `waterY` (`MC_CLAY` = glacial blue ice on fjord). */
export function iceShelf(kit, cx, cz, rx, rz, { waterY = null, snowTop = true } = {}) {
  const wy = waterY ?? kit.waterSurface ?? 22;
  for (let z = Math.floor(cz - rz); z <= Math.ceil(cz + rz); z++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const q = ((x + 0.5 - cx) / rx) ** 2 + ((z + 0.5 - cz) / rz) ** 2;
      if (q > 1) continue;
      // Anchor ice slab to bed where shallow or keep a 2-voxel thick grounded floe at water edge
      const b = kit.bed(x, z);
      kit.box(x, Math.max(b + 1, wy - 1), z, x, wy, z, FJORD_PALETTE.ice);
      if (snowTop && q < 0.55) kit.set(x, wy + 1, z, BB_SAND);
    }
  }
}

// ------------------------------------------------ industrial & harbor yard props

const CONTAINER_COLOURS = Object.freeze([TEAL_SIDING, TRUCK_RED, YELLOW_SIDING, CORRUGATED_STEEL, RUST]);

/**
 * Arctic maritime shipping container (3 x 3 x 7 or 3 x 3 x 9) with heavy steel
 * corner posts, optional open walk-through ends, and stackable 1-2 high.
 */
export function shippingContainer(kit, x, z, {
  alongX = true,
  length = 8,
  colour = null,
  openEnds = false,
  stack = 1,
  floorY = null,
  snowTop = true,
} = {}) {
  const half = Math.floor(length / 2);
  const x0 = alongX ? x - half : x - 1, x1 = alongX ? x0 + length - 1 : x + 1;
  const z0 = alongX ? z - 1 : z - half, z1 = alongX ? z + 1 : z0 + length - 1;
  const g = floorY ?? kit.maxTop(x0, z0, x1, z1);
  const body = colour ?? CONTAINER_COLOURS[Math.abs(x * 7 + z * 13) % CONTAINER_COLOURS.length];

  // Ground foundation pad underneath so containers sit flush on slopes
  kit.foundation(x0, z0, x1, z1, g, CONCRETE, CONCRETE);
  for (let s = 0; s < stack; s++) {
    const y0 = g + 1 + s * 3;
    const y1 = y0 + 2;
    const mat = s === 0 ? body : CONTAINER_COLOURS[(CONTAINER_COLOURS.indexOf(body) + 1) % CONTAINER_COLOURS.length];
    kit.walls(x0, z0, x1, z1, y0, y1, mat);
    kit.box(x0, y1, z0, x1, y1, z1, mat);
    kit.clear(x0 + 1, y0, z0 + 1, x1 - 1, y1 - 1, z1 - 1);
    // Steel corner frame posts
    for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
      kit.box(cx, y0, cz, cx, y1, cz, METAL);
    }
    if (openEnds && s === 0) {
      if (alongX) {
        kit.clear(x0, y0, z0 + 1, x0, y0 + 1, z1 - 1);
        kit.clear(x1, y0, z0 + 1, x1, y0 + 1, z1 - 1);
      } else {
        kit.clear(x0 + 1, y0, z0, x1 - 1, y0 + 1, z0);
        kit.clear(x0 + 1, y0, z1, x1 - 1, y0 + 1, z1);
      }
    }
  }
  const topY = g + stack * 3;
  if (snowTop) kit.box(x0 + 1, topY + 1, z0 + 1, x1 - 1, topY + 1, z1 - 1, BB_SAND);
  return kit.feature('cover', { cover: 'container', minX: x0, minZ: z0, maxX: x1, maxZ: z1, x, z, height: stack * 3 });
}

/** Stacked Nordic timber logs held between upright steel/timber rack stakes. */
export function timberStack(kit, x, z, { alongX = true, length = 6, rows = 2, floorY = null, logMat = WOOD } = {}) {
  const half = Math.floor(length / 2);
  const x0 = alongX ? x - half : x - 1, x1 = alongX ? x0 + length - 1 : x + 1;
  const z0 = alongX ? z - 1 : z - half, z1 = alongX ? z + 1 : z0 + length - 1;
  const g = floorY ?? kit.maxTop(x0, z0, x1, z1);
  kit.box(x0, g + 1, z0, x1, g + 1, z1, logMat);
  if (rows >= 2) {
    if (alongX) kit.box(x0, g + 2, z, x1, g + 2, z, logMat);
    else kit.box(x, g + 2, z0, x, g + 2, z1, logMat);
  }
  // End rack stakes
  if (alongX) {
    for (const sx of [x0 + 1, x1 - 1]) {
      kit.box(sx, g + 1, z0 - 1, sx, g + rows + 1, z0 - 1, TIMBER);
      kit.box(sx, g + 1, z1 + 1, sx, g + rows + 1, z1 + 1, TIMBER);
    }
  } else {
    for (const sz of [z0 + 1, z1 - 1]) {
      kit.box(x0 - 1, g + 1, sz, x0 - 1, g + rows + 1, sz, TIMBER);
      kit.box(x1 + 1, g + 1, sz, x1 + 1, g + rows + 1, sz, TIMBER);
    }
  }
  return kit.feature('cover', { cover: 'timber', x, z, height: rows });
}

/** Alpine supply crate cluster (optional canvas/tarp snow cover). */
export function supplyCrates(kit, x, z, { w = 2, d = 2, h = 2, floorY = null, mat = DUST_CRATE, tarp = false } = {}) {
  const g = floorY ?? kit.maxTop(x, z, x + w - 1, z + d - 1);
  kit.box(x, g + 1, z, x + w - 1, g + h, z + d - 1, mat);
  if (tarp) kit.box(x, g + h + 1, z, x + w - 1, g + h + 1, z + d - 1, BARRICADE);
  return kit.feature('cover', { cover: 'crates', x: x + w / 2, z: z + d / 2, height: h });
}

/** Horizontal cylindrical arctic fuel/heating tank on concrete saddle cradles. */
export function fuelTankHoriz(kit, x, z, { alongX = true, length = 8, r = 1.6, floorY = null, mat = PALE } = {}) {
  const half = Math.floor(length / 2);
  const g = floorY ?? kit.top(x, z);
  const cy = g + Math.ceil(r) + 1.5;
  if (alongX) {
    const x0 = x - half, x1 = x0 + length - 1;
    // Two grounded concrete saddle cradles
    for (const cx of [x0 + 1, x1 - 1]) kit.box(cx, g + 1, z - 1, cx, g + 2, z + 1, CONCRETE);
    for (let xx = x0; xx <= x1; xx++) {
      const m = (xx === x0 + 1 || xx === x1 - 1) ? RUST : mat;
      kit.cylinderAlongX(xx, cy, z + 0.5, r, m);
    }
    kit.set(x, Math.floor(cy + r), z, ACCENT); // pressure relief valve flush on crown
  } else {
    const z0 = z - half, z1 = z0 + length - 1;
    for (const cz of [z0 + 1, z1 - 1]) kit.box(x - 1, g + 1, cz, x + 1, g + 2, cz, CONCRETE);
    for (let zz = z0; zz <= z1; zz++) {
      const m = (zz === z0 + 1 || zz === z1 - 1) ? RUST : mat;
      kit.cylinderAlongZ(zz, x + 0.5, cy, r, m);
    }
    kit.set(x, Math.floor(cy + r), z, ACCENT);
  }
  return kit.feature('cover', { cover: 'fuel tank', x, z, height: Math.ceil(r * 2) + 2 });
}

/** Electrical substation transformer bays (for Glacier Hydro, Borealis Foundry & Observatory). */
export function transformerRack(kit, x, z, { alongX = true, bays = 3, floorY = null } = {}) {
  const span = bays * 4;
  const x0 = alongX ? x - Math.floor(span / 2) : x - 2;
  const z0 = alongX ? z - 2 : z - Math.floor(span / 2);
  const x1 = alongX ? x0 + span - 1 : x + 2;
  const z1 = alongX ? z + 2 : z0 + span - 1;
  const g = floorY ?? kit.maxTop(x0, z0, x1, z1);
  kit.foundation(x0, z0, x1, z1, g, CONCRETE, CONCRETE);
  for (let i = 0; i < bays; i++) {
    const bx = alongX ? x0 + 1 + i * 4 : x - 1;
    const bz = alongX ? z - 1 : z0 + 1 + i * 4;
    kit.box(bx, g + 1, bz, bx + 2, g + 3, bz + 2, METAL);
    kit.box(bx + 1, g + 4, bz + 1, bx + 1, g + 5, bz + 1, PALE); // porcelain insulator
    kit.set(bx, g + 2, bz, RUST); // cooling fins
  }
  // Overhead steel busbar portal
  for (const [px, pz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
    kit.box(px, g + 1, pz, px, g + 7, pz, METAL);
  }
  kit.walls(x0, z0, x1, z1, g + 7, g + 7, RUST);
  return kit.feature('cover', { cover: 'transformers', minX: x0, minZ: z0, maxX: x1, maxZ: z1, x, z, height: 7 });
}

/**
 * Tapered alpine steel power / cableway support pylon with cross-arm.
 * Returns `{ x, z, baseY, topY, anchors }` where `anchors` are `[x, y, z]`
 * cable attachment points for `cableSpanParts()` in `shapes/shared.js`.
 */
export function cablePylon(kit, cx, cz, height = 20, { axis = 'x', floorY = null, legMat = METAL, braceMat = RUST } = {}) {
  const fx = Math.floor(cx), fz = Math.floor(cz);
  const baseY = floorY ?? kit.maxTop(fx - 3, fz - 3, fx + 3, fz + 3);
  const topY = baseY + height;
  const baseHalf = 3;

  // Grounded concrete footings at the 4 base corners
  for (const [dx, dz] of [[-baseHalf, -baseHalf], [baseHalf, -baseHalf], [-baseHalf, baseHalf], [baseHalf, baseHalf]]) {
    const g = kit.top(fx + dx, fz + dz);
    kit.box(fx + dx, Math.min(g, baseY), fz + dz, fx + dx, baseY + 1, fz + dz, CONCRETE);
  }
  // Tapered lattice legs + ring girders every 4 m (orthogonal link at every taper step -> zero pins!)
  let prevHalf = baseHalf;
  for (let y = baseY + 1; y <= topY; y++) {
    const t = (y - baseY) / Math.max(1, height);
    const half = Math.max(1, Math.round(baseHalf * (1 - t * 0.68)));
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      kit.set(fx + sx * half, y, fz + sz * half, legMat);
      if (half !== prevHalf) {
        // Face-connected L-step from prevHalf -> half keeps leg 100% structurally linked
        kit.set(fx + sx * prevHalf, y, fz + sz * prevHalf, legMat);
        kit.set(fx + sx * half, y, fz + sz * prevHalf, legMat);
      }
    }
    if ((y - baseY) % 4 === 0 || half !== prevHalf) {
      kit.walls(fx - half, fz - half, fx + half, fz + half, y, y, braceMat);
    }
    prevHalf = half;
  }
  // Overhead cross-arm carrying cables (perpendicular to `axis`)
  const armY = topY - 2;
  const armSpan = 4;
  let anchors;
  if (axis === 'x') {
    kit.box(fx, armY, fz - armSpan, fx, armY, fz + armSpan, legMat);
    kit.set(fx, armY - 1, fz - armSpan, PALE);
    kit.set(fx, armY - 1, fz + armSpan, PALE);
    anchors = [[fx + 0.5, armY - 0.5, fz - armSpan + 0.5], [fx + 0.5, armY - 0.5, fz + armSpan + 0.5]];
  } else {
    kit.box(fx - armSpan, armY, fz, fx + armSpan, armY, fz, legMat);
    kit.set(fx - armSpan, armY - 1, fz, PALE);
    kit.set(fx + armSpan, armY - 1, fz, PALE);
    anchors = [[fx - armSpan + 0.5, armY - 0.5, fz + 0.5], [fx + armSpan + 0.5, armY - 0.5, fz + 0.5]];
  }
  // Cap plate + beacon finial
  kit.box(fx - 1, topY, fz - 1, fx + 1, topY, fz + 1, legMat);
  kit.box(fx, topY + 1, fz, fx, topY + 2, fz, legMat);
  kit.set(fx, topY + 3, fz, TRUCK_RED);
  kit.feature('pylon', { x: fx + 0.5, z: fz + 0.5, baseY, topY, axis, anchors });
  return { x: fx + 0.5, z: fz + 0.5, baseY, topY, anchors };
}

/** Heavy steel harbor mooring bollard on a quay or pier deck. */
export function mooringBollard(kit, x, z, deckY) {
  kit.set(x, deckY + 1, z, METAL);
  kit.set(x, deckY + 2, z, RUST);
}

/** Row of dock mooring bollards / cleats along a quay edge. */
export function dockCleatRow(kit, x0, z0, x1, z1, deckY, step = 6) {
  const cells = lineCells(x0, z0, x1, z1);
  cells.forEach(([x, z], i) => {
    if (i % step === 0) mooringBollard(kit, x, z, deckY);
  });
}

/**
 * Rail-mounted shipyard / foundry portal crane: 4 straddling portal legs,
 * machinery cab (BUS_YELLOW / METAL), counterweight, lattice boom & hoist hook.
 * Returns geometry metadata for `craneParts()` in `shapes/shared.js`.
 */
export function cranePortal(kit, cx, cz, {
  id = null,
  span = 6,
  portalH = 8,
  cabH = 4,
  boomLen = 14,
  boomDir = '+x', // '+x' | '-x' | '+z' | '-z'
  floorY = null,
  bodyMat = BUS_YELLOW,
} = {}) {
  const fx = Math.floor(cx), fz = Math.floor(cz);
  const half = Math.floor(span / 2);
  const baseY = floorY ?? kit.maxTop(fx - half, fz - half, fx + half, fz + half);
  const deckY = baseY + portalH;
  const cabTop = deckY + cabH;

  // 4 grounded steel portal legs (allow vehicles to drive underneath!)
  for (const [dx, dz] of [[-half, -half], [half, -half], [-half, half], [half, half]]) {
    kit.box(fx + dx, baseY + 1, fz + dz, fx + dx, deckY, fz + dz, METAL);
  }
  // Portal ring beam & machinery platform
  kit.walls(fx - half, fz - half, fx + half, fz + half, deckY, deckY, METAL);
  kit.box(fx - 2, deckY, fz - 2, fx + 2, deckY, fz + 2, METAL);

  // Operator cab (glazed front) & counterweight housing
  kit.walls(fx - 2, fz - 2, fx + 2, fz + 2, deckY + 1, cabTop, bodyMat);
  kit.box(fx - 2, cabTop, fz - 2, fx + 2, cabTop, fz + 2, METAL);
  const [dx, dz] = boomDir === '+x' ? [1, 0] : boomDir === '-x' ? [-1, 0] : boomDir === '+z' ? [0, 1] : [0, -1];
  // Glazed front bay (sits on deckY+1 solid course -> span-0 GLASS is grounded!)
  if (dx !== 0) kit.box(fx + dx * 2, deckY + 2, fz - 1, fx + dx * 2, deckY + 3, fz + 1, GLASS);
  else kit.box(fx - 1, deckY + 2, fz + dz * 2, fx + 1, deckY + 3, fz + dz * 2, GLASS);

  // Counterweight block behind cab
  kit.box(fx - dx * 4 - 1, deckY + 1, fz - dz * 4 - 1, fx - dx * 3 + 1, deckY + 3, fz - dz * 3 + 1, CONCRETE);

  // A-frame apex at front of machinery house + 6-connected lattice boom & backstay
  const mastX = fx + dx * 2, mastZ = fz + dz * 2;
  const apexY = cabTop + 5;
  kit.box(mastX, cabTop + 1, mastZ, mastX, apexY, mastZ, METAL);
  const boomReach = Math.min(boomLen, 8); // keeps tip + hook cleanly inside heavy METAL span 10
  const tipX = fx + dx * boomReach, tipY = cabTop + Math.round(boomReach * 0.7), tipZ = fz + dz * boomReach;
  kit.orthoLine(mastX, cabTop, mastZ, tipX, tipY, tipZ, bodyMat);
  kit.orthoLine(mastX, apexY, mastZ, tipX, tipY, tipZ, RUST); // tension backstay cable
  // Hanging hoist hook block (length stays within remaining span from portal legs)
  const hookDrop = Math.max(1, Math.min(2, 9 - boomReach));
  const hookY = Math.max(baseY + 4, tipY - hookDrop);
  kit.box(tipX, hookY, tipZ, tipX, tipY - 1, tipZ, RUST);
  kit.set(tipX, hookY, tipZ, METAL);

  const info = {
    ...(id ? { id } : {}),
    x: fx + 0.5, z: fz + 0.5, y: tipY,
    baseY, deckY, cabTop, apexY, span, boomDir, boomLen: boomReach,
    mast: [mastX + 0.5, apexY + 0.5, mastZ + 0.5],
    tip: [tipX + 0.5, tipY + 0.5, tipZ + 0.5],
    hookY,
  };
  kit.feature('landmark', { id: id ?? `crane-${fx}-${fz}`, kind: 'crane', ...info });
  return info;
}

// ------------------------------------------- arctic vehicles & smoking wrecks

/** Parked Nordic arctic utility truck / snowplow (solid cover + cab detail). */
export function arcticTruck(kit, x, z, {
  alongX = true,
  snowplow = true,
  colour = BUS_YELLOW,
  floorY = null,
} = {}) {
  const [hx, hz] = alongX ? [4, 1] : [1, 4];
  const g = floorY ?? kit.maxTop(x - hx, z - hz, x + hx, z + hz);
  // Chassis & tyres
  kit.box(x - hx, g + 1, z - hz, x + hx, g + 1, z + hz, ASPHALT);
  kit.box(x - hx + 1, g + 1, z - hz, x + hx - 1, g + 1, z + hz, METAL);
  if (alongX) {
    // Cab at +x, cargo bed at -x
    kit.box(x + 1, g + 2, z - hz, x + hx, g + 3, z + hz, colour);
    kit.box(x + hx, g + 3, z - hz, x + hx, g + 3, z + hz, GLASS);
    kit.box(x - hx, g + 2, z - hz, x, g + 2, z + hz, CORRUGATED_STEEL);
    kit.box(x - hx + 1, g + 2, z, x - 1, g + 2, z, DUST_CRATE);
    if (snowplow) {
      kit.box(x + hx + 1, g + 1, z - hz - 1, x + hx + 1, g + 2, z + hz + 1, ACCENT);
    }
  } else {
    kit.box(x - hx, g + 2, z + 1, x + hx, g + 3, z + hz, colour);
    kit.box(x - hx, g + 3, z + hz, x + hx, g + 3, z + hz, GLASS);
    kit.box(x - hx, g + 2, z - hz, x + hx, g + 2, z, CORRUGATED_STEEL);
    kit.box(x, g + 2, z - hz + 1, x, g + 2, z - 1, DUST_CRATE);
    if (snowplow) {
      kit.box(x - hx - 1, g + 1, z + hz + 1, x + hx + 1, g + 2, z + hz + 1, ACCENT);
    }
  }
  return kit.feature('cover', { cover: 'truck', x, z, height: 3 });
}

/**
 * Burnt-out tank hulk. When `smoking: true`, registers a `'wreck'` feature
 * carrying `{ id, type: 'tank', x, y, z, smokeX, smokeZ }` so `ConquestAmbience`
 * emits a dark smoke column + embers visible across the fjord!
 */
export function wreckTank(kit, x, z, { alongX = true, smoking = true, id = null, floorY = null } = {}) {
  const g = floorY ?? kit.top(x, z);
  const [hx, hz] = alongX ? [4, 2] : [2, 4];
  kit.box(x - hx, g + 1, z - hz, x + hx, g + 1, z + hz, RUST);
  kit.box(x - hx + 1, g + 2, z - hz, x + hx - 1, g + 2, z + hz, METAL);
  kit.box(x - 1, g + 3, z - 1, x + 1, g + 3, z + 1, RUST);
  if (alongX) kit.box(x + 2, g + 3, z, x + 6, g + 3, z, METAL);
  else kit.box(x, g + 3, z + 2, x, g + 3, z + 6, METAL);
  kit.box(x - hx - 1, g, z - hz - 1, x + hx + 1, g, z + hz + 1, SCORCHED_EARTH);
  kit.feature('cover', { cover: 'wreck', x, z, height: 3 });
  return kit.feature(smoking ? 'wreck' : 'hulk', {
    id: id ?? `wreck-tank-${x}-${z}`, type: 'tank',
    x: x + 0.5, y: g + 4, z: z + 0.5, smokeX: x + 0.5, smokeZ: z + 0.5,
  });
}

/** Burnt-out military transport truck (smoking or cold hulk). */
export function wreckTruck(kit, x, z, { alongX = true, smoking = true, id = null, floorY = null } = {}) {
  const g = floorY ?? kit.top(x, z);
  const [hx, hz] = alongX ? [4, 1] : [1, 4];
  kit.box(x - hx, g + 1, z - hz, x + hx, g + 1, z + hz, RUST);
  if (alongX) {
    kit.box(x + 2, g + 2, z - hz, x + hx, g + 3, z + hz, RUST);
    kit.box(x + 3, g + 3, z - hz, x + 3, g + 3, z + hz, GLASS);
    kit.box(x - hx, g + 2, z - hz, x + 1, g + 2, z - hz, CORRUGATED_STEEL);
  } else {
    kit.box(x - hx, g + 2, z + 2, x + hx, g + 3, z + hz, RUST);
    kit.box(x - hx, g + 3, z + 3, x + hx, g + 3, z + 3, GLASS);
    kit.box(x - hx, g + 2, z - hz, x - hx, g + 2, z + 1, CORRUGATED_STEEL);
  }
  kit.box(x - hx - 1, g, z - hz - 1, x + hx + 1, g, z + hz + 1, SCORCHED_EARTH);
  kit.feature('cover', { cover: 'wreck', x, z, height: 3 });
  return kit.feature(smoking ? 'wreck' : 'hulk', {
    id: id ?? `wreck-truck-${x}-${z}`, type: 'truck',
    x: x + 0.5, y: g + 4, z: z + 0.5, smokeX: x + 0.5, smokeZ: z + 0.5,
  });
}

/** Downed arctic helicopter wreck (smoking smoke anchor for ConquestAmbience). */
export function wreckHeli(kit, x, z, { smoking = true, id = null, floorY = null } = {}) {
  const g = floorY ?? kit.top(x, z);
  kit.box(x - 2, g + 1, z - 1, x + 2, g + 2, z + 1, METAL);
  kit.box(x - 1, g + 3, z - 1, x + 1, g + 3, z + 1, METAL);
  kit.box(x + 3, g + 1, z, x + 3, g + 1, z, GLASS);
  kit.box(x - 7, g + 2, z, x - 3, g + 2, z, RUST);
  kit.box(x - 8, g + 3, z, x - 8, g + 4, z, RUST);
  kit.line(x - 4, g + 4, z - 5, x + 4, g + 4, z + 5, METAL);
  kit.box(x - 3, g, z - 2, x + 3, g, z + 2, SCORCHED_EARTH);
  kit.feature('cover', { cover: 'wreck', x, z, height: 3 });
  return kit.feature(smoking ? 'wreck' : 'hulk', {
    id: id ?? `wreck-heli-${x}-${z}`, type: 'helicopter',
    x: x + 0.5, y: g + 5, z: z + 0.5, smokeX: x + 0.5, smokeZ: z + 0.5,
  });
}

/** Beached / half-sunk coastal patrol boat hull along the fjord shoreline. */
export function wreckBoat(kit, x, z, { alongX = true, smoking = false, id = null, floorY = null } = {}) {
  const [hx, hz] = alongX ? [5, 2] : [2, 5];
  const g = floorY ?? kit.top(x, z);
  kit.box(x - hx, g + 1, z - hz, x + hx, g + 1, z + hz, METAL);
  kit.walls(x - hx, z - hz, x + hx, z + hz, g + 2, g + 2, TEAL_SIDING);
  // Wheelhouse stub
  kit.box(x - 1, g + 2, z - 1, x + 1, g + 4, z + 1, RUST);
  kit.set(x + (alongX ? 1 : 0), g + 3, z + (alongX ? 0 : 1), GLASS);
  kit.feature('cover', { cover: 'wreck-boat', x, z, height: 4 });
  return kit.feature(smoking ? 'wreck' : 'hulk', {
    id: id ?? `wreck-boat-${x}-${z}`, type: 'boat',
    x: x + 0.5, y: g + 5, z: z + 0.5, smokeX: x + 0.5, smokeZ: z + 0.5,
  });
}

// ------------------------------------------------------ military emplacements

/** Octagonal concrete + sandbag AA / Flak pit with central swivel twin-barrel gun. */
export function aaEmplacement(kit, cx, cz, { floorY = null, snowCap = true } = {}) {
  const fx = Math.floor(cx), fz = Math.floor(cz);
  const g = floorY ?? kit.maxTop(fx - 4, fz - 4, fx + 4, fz + 4);
  kit.foundation(fx - 4, fz - 4, fx + 4, fz + 4, g, CONCRETE, CONCRETE, 5);
  kit.cylinder(fx + 0.5, fz + 0.5, 4.2, g + 1, g + 2, BARRICADE, true);
  // Entry gap on south side
  kit.box(fx - 1, g + 1, fz + 3, fx, g + 2, fz + 5, AIR);
  // Central pedestal & twin angled gun barrels
  kit.box(fx - 1, g + 1, fz - 1, fx + 1, g + 1, fz + 1, METAL);
  kit.box(fx, g + 2, fz, fx, g + 3, fz, METAL);
  kit.line(fx, g + 3, fz, fx + 3, g + 5, fz - 2, RUST);
  kit.box(fx - 3, g + 1, fz - 2, fx - 2, g + 1, fz - 1, DUST_CRATE);
  if (snowCap) kit.set(fx + 3, g + 3, fz - 2, SAND);
  return kit.feature('cover', { cover: 'aa-pit', x: fx + 0.5, z: fz + 0.5, height: 4 });
}

/** Revetted artillery pit with concrete gun apron, ammo niche & timber recoil beams. */
export function artilleryPit(kit, cx, cz, { facing = '+x', floorY = null } = {}) {
  const fx = Math.floor(cx), fz = Math.floor(cz);
  const g = floorY ?? kit.maxTop(fx - 4, fz - 4, fx + 4, fz + 4);
  kit.foundation(fx - 4, fz - 4, fx + 4, fz + 4, g, CONCRETE, CONCRETE, 5);
  // U-shaped sandbag/timber revetment open on rear
  kit.walls(fx - 4, fz - 4, fx + 4, fz + 4, g + 1, g + 2, BARRICADE);
  if (facing === '+x') kit.clear(fx - 4, g + 1, fz - 2, fx - 4, g + 2, fz + 2);
  else if (facing === '-x') kit.clear(fx + 4, g + 1, fz - 2, fx + 4, g + 2, fz + 2);
  else if (facing === '+z') kit.clear(fx - 2, g + 1, fz - 4, fx + 2, g + 2, fz - 4);
  else kit.clear(fx - 2, g + 1, fz + 4, fx + 2, g + 2, fz + 4);
  // Gun carriage & barrel pointing toward `facing`
  const [dx, dz] = facing === '+x' ? [1, 0] : facing === '-x' ? [-1, 0] : facing === '+z' ? [0, 1] : [0, -1];
  kit.box(fx - 1, g + 1, fz - 1, fx + 1, g + 2, fz + 1, METAL);
  kit.line(fx, g + 2, fz, fx + dx * 4, g + 3, fz + dz * 4, METAL);
  kit.box(fx - dz * 3, g + 1, fz + dx * 3, fx - dz * 2, g + 2, fz + dx * 2, DUST_CRATE);
  return kit.feature('cover', { cover: 'artillery-pit', x: fx + 0.5, z: fz + 0.5, height: 3 });
}

/** Crescent snow-draped sandbag MG nest facing `facing` ('+x'|'-x'|'+z'|'-z'). */
export function sandbagNest(kit, cx, cz, { facing = '+x', snowCap = true, floorY = null } = {}) {
  const fx = Math.floor(cx), fz = Math.floor(cz);
  const g = floorY ?? kit.top(fx, fz);
  const [dx, dz] = facing === '+x' ? [1, 0] : facing === '-x' ? [-1, 0] : facing === '+z' ? [0, 1] : [0, -1];
  const [px, pz] = [-dz, dx];
  const arc = [
    [fx + dx * 2, fz + dz * 2],
    [fx + dx * 2 + px, fz + dz * 2 + pz],
    [fx + dx * 2 - px, fz + dz * 2 - pz],
    [fx + dx + px * 2, fz + dz + pz * 2],
    [fx + dx - px * 2, fz + dz - pz * 2],
    [fx + px * 2, fz + pz * 2],
    [fx - px * 2, fz - pz * 2],
  ];
  for (const [ax, az] of arc) {
    const ag = floorY ?? kit.top(ax, az);
    kit.box(ax, ag + 1, az, ax, ag + 2, az, BARRICADE);
  }
  // Low central firing port
  kit.set(fx + dx * 2, g + 2, fz + dz * 2, AIR);
  if (snowCap) {
    kit.set(fx + dx + px * 2, g + 3, fz + dz + pz * 2, SAND);
    kit.set(fx + dx - px * 2, g + 3, fz + dz - pz * 2, SAND);
  }
  kit.set(fx, g + 1, fz, DUST_CRATE);
  return kit.feature('cover', { cover: 'sandbag-nest', x: fx + 0.5, z: fz + 0.5, height: 2 });
}

/** Guarded checkpoint gate beside a road (guard booth + Jersey barriers + raised boom with clearance). */
export function checkpointGate(kit, cx, cz, { axis = 'x', width = 10, floorY = null } = {}) {
  const fx = Math.floor(cx), fz = Math.floor(cz);
  const half = Math.ceil(width / 2);
  const g = floorY ?? kit.top(fx, fz);
  // Guard booth off one shoulder (never blocking the road!)
  const bx = axis === 'x' ? fx : fx + half + 2;
  const bz = axis === 'x' ? fz + half + 2 : fz;
  kit.foundation(bx - 2, bz - 2, bx + 2, bz + 2, g, CONCRETE, CONCRETE, 4);
  kit.walls(bx - 2, bz - 2, bx + 2, bz + 2, g + 1, g + 3, CONCRETE);
  kit.box(bx - 2, g + 4, bz - 2, bx + 2, g + 4, bz + 2, ROOF);
  kit.set(bx, g + 2, bz - 2, GLASS);
  kit.set(bx, g + 2, bz + 2, GLASS);
  kit.box(bx - 2, g + 1, bz, bx - 2, g + 2, bz, AIR);
  kit.set(bx, g + 4, bz, MC_GLOWSTONE);
  // Overhead clearance gantry bar (METAL beam span 10 with ACCENT shoulder markers; y = g+6 leaves 5 m headroom)
  if (axis === 'x') {
    kit.box(fx, g + 1, fz - half - 1, fx, g + 6, fz - half - 1, METAL);
    kit.box(fx, g + 1, fz + half + 1, fx, g + 6, fz + half + 1, METAL);
    kit.box(fx, g + 6, fz - half - 1, fx, g + 6, fz + half + 1, METAL);
    kit.set(fx, g + 5, fz - half - 1, ACCENT);
    kit.set(fx, g + 5, fz + half + 1, ACCENT);
  } else {
    kit.box(fx - half - 1, g + 1, fz, fx - half - 1, g + 6, fz, METAL);
    kit.box(fx + half + 1, g + 1, fz, fx + half + 1, g + 6, fz, METAL);
    kit.box(fx - half - 1, g + 6, fz, fx + half + 1, g + 6, fz, METAL);
    kit.set(fx - half - 1, g + 5, fz, ACCENT);
    kit.set(fx + half + 1, g + 5, fz, ACCENT);
  }
  return kit.feature('checkpoint', { x: fx + 0.5, z: fz + 0.5, axis, width });
}

// --------------------------------------------------------- interior furniture

/** Two-tier Nordic barracks bunk bed (`TIMBER` frame + `MC_WOOL_WHITE`/`RED` bedding). */
export function furnishBunk(kit, x, floorY, z, { alongX = true, blanket = MC_WOOL_RED } = {}) {
  const x1 = alongX ? x + 2 : x, z1 = alongX ? z : z + 2;
  kit.box(x, floorY + 1, z, x1, floorY + 1, z1, PLANK);
  kit.set(x, floorY + 1, z, MC_WOOL_WHITE);
  kit.set(x1, floorY + 1, z1, blanket);
  // Corner posts & upper bunk
  kit.box(x, floorY + 1, z, x, floorY + 3, z, TIMBER);
  kit.box(x1, floorY + 1, z1, x1, floorY + 3, z1, TIMBER);
  kit.box(x, floorY + 3, z, x1, floorY + 3, z1, PLANK);
}

/** Industrial workshop bench with vice & steel tool backing. */
export function furnishWorkbench(kit, x, floorY, z, { alongX = true, length = 4 } = {}) {
  const x1 = alongX ? x + length - 1 : x, z1 = alongX ? z : z + length - 1;
  kit.box(x, floorY + 1, z, x1, floorY + 1, z1, PLANK);
  kit.set(x, floorY + 1, z, TIMBER);
  kit.set(x1, floorY + 1, z1, TIMBER);
  kit.set(x + (alongX ? 1 : 0), floorY + 2, z + (alongX ? 0 : 1), METAL);
}

/** Control-room console desk with glowing instrument strip (`MC_GLOWSTONE` or `ACCENT`). */
export function furnishConsole(kit, x, floorY, z, { alongX = true, length = 4, lit = true } = {}) {
  const x1 = alongX ? x + length - 1 : x, z1 = alongX ? z : z + length - 1;
  kit.box(x, floorY + 1, z, x1, floorY + 1, z1, METAL);
  const midX = (x + x1) >> 1, midZ = (z + z1) >> 1;
  kit.box(x, floorY + 2, z, x1, floorY + 2, z1, RUST);
  kit.set(midX, floorY + 2, midZ, lit ? MC_GLOWSTONE : ACCENT);
}

/**
 * Glowing foundry / lodge hearth inside a soot-brick chimney breast.
 * Uses solid `MOLTEN` (level-8 warm orange glow, zero contact damage) for rich
 * interior firelight.
 */
export function furnishFurnaceHearth(kit, x, floorY, z, { face = '-z', height = 4, molten = true } = {}) {
  const x0 = x - 1, x1 = x + 1, z0 = z - 1, z1 = z + 1;
  kit.box(x0, floorY + 1, z0, x1, floorY + height, z1, SOOT_BRICK);
  kit.set(x, floorY + 2, z, molten ? MOLTEN : SCORCHED_EARTH);
  if (face === '-z') kit.set(x, floorY + 2, z0, molten ? MOLTEN : AIR);
  else if (face === '+z') kit.set(x, floorY + 2, z1, molten ? MOLTEN : AIR);
  else if (face === '-x') kit.set(x0, floorY + 2, z, molten ? MOLTEN : AIR);
  else if (face === '+x') kit.set(x1, floorY + 2, z, molten ? MOLTEN : AIR);
  kit.feature('hearth', { x, y: floorY + 2, z, face, molten });
}

/** Wooden barracks / mess-hall table. */
export function furnishTable(kit, x, floorY, z, { w = 3, d = 2 } = {}) {
  kit.box(x, floorY + 1, z, x + w - 1, floorY + 1, z + d - 1, PLANK);
}

/** Warehouse crate shelving rack (2 high, heavy steel uprights). */
export function furnishCrateShelf(kit, x, floorY, z, { alongX = true, length = 4 } = {}) {
  const x1 = alongX ? x + length - 1 : x, z1 = alongX ? z : z + length - 1;
  kit.box(x, floorY + 1, z, x1, floorY + 2, z1, DUST_CRATE);
  kit.box(x, floorY + 1, z, x, floorY + 3, z, METAL);
  kit.box(x1, floorY + 1, z1, x1, floorY + 3, z1, METAL);
  kit.box(x, floorY + 3, z, x1, floorY + 3, z1, PLANK);
}

/** Painted helipad / apron marking ring (e.g. `PALE` or `ACCENT` on `ASPHALT`/`CONCRETE`). */
export function paintedRing(kit, cx, cz, r0, r1, y, mat = PALE) {
  for (let z = Math.floor(cz - r1); z <= Math.ceil(cz + r1); z++) {
    for (let x = Math.floor(cx - r1); x <= Math.ceil(cx + r1); x++) {
      const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
      if (d >= r0 && d <= r1) kit.set(x, y, z, mat);
    }
  }
}
