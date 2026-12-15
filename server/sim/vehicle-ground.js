/**
 * Hulls on smooth ground (shared/world/ground-field.js, docs/smooth-ground.md).
 * Hulls keep reading whole cells; where smooth columns lie under one, it also
 * rests on their surface:
 * - wheeled and tracked hulls as a box tilted with their pitch and roll, so
 *   ground rising to the nose is no wall and falling ground no gap,
 * - aircraft on the undersides of their hull boxes.
 * Boats float; walkers (shared/vehicle-handling/titan.js) and the mortar
 * (server/sim/mortars.js) keep their own rules. Off smooth ground the vehicle
 * system behaves as before. Heights are in metres, planes are
 * h(x, z) = a x + b z + c in world coordinates.
 */
import { vehicleDef, vehicleLocalPoint } from '../../shared/vehicle-defs.js';

export const SMOOTH_HULL_RULES = Object.freeze({
  /** m of surface a ground hull may dig into (the tolerance of its voxel test). */
  overlap: 0.03,
  /** The same for an aircraft's boxes. */
  airOverlap: 0.02,
  /** Contact patches this far under the highest one still bear: at least this slope over half the hull width. */
  balanceSlope: 0.45,
  /** m a standing hull may be moved by the slope (turning, tilting) instead of losing the move or falling. */
  rideUp: 0.35,
  /** rad a parked aircraft leans with the ground, and how fast (rad/s). */
  aircraftTilt: 0.3,
  aircraftEase: 0.8,
});

/** Wheeled and tracked hulls: the ones that tilt with the ground they stand on. */
export function tiltsOnGround(v) {
  const handling = vehicleDef(v)?.handling;
  return handling === 'wheeled' || handling === 'tracked';
}

/** True when a smooth column lies in the flat [bx, bz, ...] cell list. */
export function smoothUnder(field, cells) {
  for (let i = 0; i < cells.length; i += 2) if (field.topY(cells[i], cells[i + 1]) >= 0) return true;
  return false;
}

/**
 * The floor of a hull whose root is at (x, y, z), turned as vehicleLocalPoint
 * does (pitch raises the nose, roll the right side): its plane, and the outline
 * `floor` it covers on the ground (smaller and sheared when tilted), corners in
 * the order of a footprint (shared/vehicle-collision.js).
 */
export function hullFloor(type, x, y, z, yaw, pitch = 0, roll = 0) {
  const { halfWidth, halfLength } = vehicleDef(type).collider;
  const tp = Math.tan(pitch || 0), tr = Math.tan(roll || 0) / Math.cos(pitch || 0), s = Math.sin(yaw), c = Math.cos(yaw);
  const a = c * tr - s * tp, b = -c * tp - s * tr;
  const at = { x, y: 0, z, yaw, pitch: pitch || 0, roll: roll || 0 };
  const corners = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([w, l]) => {
    const p = vehicleLocalPoint(at, w * halfWidth, 0, l * halfLength);
    return [p[0], p[2]];
  });
  return { a, b, c: y - a * x - b * z, floor: { corners } };
}

const floorShapes = new WeakMap();
/**
 * hullFloor plus the field, for the flat footprint `hull` of `count` cells turned
 * by `yaw`. All but the height c depends only on that pose and pitch, roll, so it
 * is kept per footprint together with its sampled cells: one pose is probed
 * several times (placement, then clearHull), often at different heights.
 */
export function tiltedFloor(field, hull, count, type, y, yaw, pitch, roll) {
  pitch = pitch || 0;
  roll = roll || 0;
  let shape = floorShapes.get(hull);
  if (!shape || shape.pitch !== pitch || shape.roll !== roll || shape.template !== field.template) {
    const { a, b, floor } = hullFloor(type, hull.x, 0, hull.z, yaw, pitch, roll);
    floorShapes.set(hull, shape = { pitch, roll, template: field.template, a, b, floor, cells: new Array(count).fill(null) });
  }
  const { a, b, floor, cells } = shape;
  return { a, b, c: y - a * hull.x - b * hull.z, floor, field, cells };
}

// Scratch outlines [x0, z0, x1, z1, ...] for floorCell: a quad cut to a cell has at most 8 corners.
const quad = new Float64Array(8), column = new Float64Array(64);
const scratch = new Float64Array(64), cutFrom = new Float64Array(64);
let lastCorners = null, lastX, columnSize;

/** The footprint list is x-major. Keep the two x cuts for the whole column,
 * then clip that same outline against each pair of z boundaries. */
function cutQuad(corners, bx, bz) {
  const reuse = corners === lastCorners && lastX === bx;
  if (!reuse) {
    for (let i = 0; i < 4; i++) {
      const corner = corners[i < 2 ? i : 5 - i];   // 0, 1, 3, 2
      quad[2 * i] = corner[0];
      quad[2 * i + 1] = corner[1];
    }
    lastCorners = corners;
    lastX = bx;
    columnSize = 0;
  }
  let n = reuse ? columnSize : 4;
  for (let k = reuse ? 2 : 0; k < 4 && n; k++) {
    const source = k === 0 ? quad : k === 2 ? column : scratch;
    const cutTo = k === 1 ? column : k === 3 ? cutFrom : scratch;
    const axis = k < 2 ? 0 : 1, edge = (axis ? bz : bx) + (k & 1), sign = k & 1 ? -1 : 1;
    let m = 0;
    for (let i = 0; i < n; i++) {
      const j = i + 1 === n ? 0 : i + 1;
      const ax = source[2 * i], az = source[2 * i + 1], qx = source[2 * j], qz = source[2 * j + 1];
      const da = ((axis ? az : ax) - edge) * sign, db = ((axis ? qz : qx) - edge) * sign;
      if (da >= 0) { cutTo[2 * m] = ax; cutTo[2 * m + 1] = az; m++; }
      if ((da >= 0) !== (db >= 0)) {
        const t = da / (da - db);
        cutTo[2 * m] = ax + (qx - ax) * t; cutTo[2 * m + 1] = az + (qz - az) * t; m++;
      }
    }
    if (k === 1) columnSize = m;
    n = m;
  }
  return n;
}

/**
 * One footprint cell (cx, cz) under the floor outline `corners` with slopes a, b.
 * `samples` pairs, for every point surfaceOver would look at in the cut outline,
 * the lattice height there with a x + b z; `low` and `high` are the range of
 * a x + b z over the cut outline, or over `fallback()` where the outline misses
 * the cell (add c for the plane's heights). Only the lattice is read: whether the
 * column is still smooth is the caller's question.
 */
export function floorCell(field, cx, cz, corners, a, b, fallback) {
  const n = cutQuad(corners, cx, cz);
  let low = Infinity, high = -Infinity;
  if (!n) {
    for (const point of fallback()) {
      const h = a * point[0] + b * point[1];
      if (h < low) low = h;
      if (h > high) high = h;
    }
    return { samples: [], low, high };
  }
  const y00 = field.cornerY(cx, cz), y10 = field.cornerY(cx + 1, cz);
  const y01 = field.cornerY(cx, cz + 1), y11 = field.cornerY(cx + 1, cz + 1);
  const samples = [];
  for (let i = 0; i < n; i++) {
    const j = i + 1 === n ? 0 : i + 1;
    const px = cutFrom[2 * i], pz = cutFrom[2 * i + 1], qx = cutFrom[2 * j], qz = cutFrom[2 * j + 1];
    const fx = px - cx, fz = pz - cz, h = a * px + b * pz;
    if (h < low) low = h;
    if (h > high) high = h;
    samples.push(fx + fz <= 1 ? y00 + (y10 - y00) * fx + (y01 - y00) * fz : y11 + (y01 - y11) * (1 - fx) + (y10 - y11) * (1 - fz), h);
    // Where this edge crosses the column's diagonal.
    const d0 = px - cx + pz - cz - 1, d1 = qx - cx + qz - cz - 1;
    if (d0 * d1 < 0) {
      const t = d0 / (d0 - d1), x = px + (qx - px) * t, z = pz + (qz - pz) * t, gx = x - cx, gz = z - cz;
      samples.push(gx + gz <= 1 ? y00 + (y10 - y00) * gx + (y01 - y00) * gz : y11 + (y01 - y11) * (1 - gx) + (y10 - y11) * (1 - gz),
        a * x + b * z);
    }
  }
  return { samples, low, high };
}

/** surfaceOver of a floorCell on a smooth column, for the floor at height c. */
export function floorOver({ samples }, c) {
  let best = -Infinity;
  for (let i = 0; i < samples.length; i += 2) {
    const over = samples[i] - (samples[i + 1] + c);
    if (over > best) best = over;
  }
  return best;
}

/**
 * The most the surface of column (cx, cz) stands over `plane` inside `polygon`
 * (which lies in that column); negative is clearance, -Infinity a column that
 * is not smooth. Both are linear on each of the column's two triangles, so the
 * polygon corners and the crossings of the diagonal are enough.
 */
export function surfaceOver(field, cx, cz, polygon, plane) {
  if (field.topY(cx, cz) < 0) return -Infinity;
  const y00 = field.cornerY(cx, cz), y10 = field.cornerY(cx + 1, cz);
  const y01 = field.cornerY(cx, cz + 1), y11 = field.cornerY(cx + 1, cz + 1);
  let best = -Infinity;
  const at = (x, z) => {
    const fx = x - cx, fz = z - cz;
    const s = fx + fz <= 1 ? y00 + (y10 - y00) * fx + (y01 - y00) * fz : y11 + (y01 - y11) * (1 - fx) + (y10 - y11) * (1 - fz);
    const over = s - (plane.a * x + plane.b * z + plane.c);
    if (over > best) best = over;
  };
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i], q = polygon[(i + 1) % polygon.length];
    at(p[0], p[1]);
    const d0 = p[0] - cx + p[1] - cz - 1, d1 = q[0] - cx + q[1] - cz - 1;
    if (d0 * d1 < 0) { const t = d0 / (d0 - d1); at(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t); }
  }
  return best;
}

/** A convex polygon of [x, z] points cut to the unit cell (bx, bz). */
function clipToCell(polygon, bx, bz) {
  for (let k = 0; k < 4 && polygon.length; k++) {
    const axis = k < 2 ? 0 : 1, edge = (axis ? bz : bx) + (k & 1), sign = k & 1 ? -1 : 1, next = [];
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length];
      const da = (a[axis] - edge) * sign, db = (b[axis] - edge) * sign;
      if (da >= 0) next.push(a);
      if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); next.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    polygon = next;
  }
  return polygon;
}

const faceLists = new WeakMap();
/** The downward faces of one oriented hull box (shared/vehicle-collision.js): their outline and plane. */
function underFaces(part) {
  let faces = faceLists.get(part);
  if (faces) return faces;
  faces = [];
  // Corner index bits: local x 4, local y 2, local z 1.
  for (let k = 0; k < 3; k++) for (let side = 0; side < 2; side++) {
    const n = part.axes[k];
    if ((side ? n[1] : -n[1]) > -0.05) continue;
    const bit = 4 >> k, [p, q] = [4, 2, 1].filter(other => other !== bit), base = side ? bit : 0;
    const corners = [base, base | p, base | p | q, base | q].map(i => part.corners[i]);
    const a = -n[0] / n[1], b = -n[2] / n[1];
    faces.push({ polygon: corners.map(c => [c[0], c[2]]), a, b, c: corners[0][1] - a * corners[0][0] - b * corners[0][2] });
  }
  faceLists.set(part, faces);
  return faces;
}

const partColumns = new WeakMap();
/**
 * surfaceOver of one hull box's undersides in a smooth column, null where none of
 * them reaches into it. Boxes are fixed per pose (shared/vehicle-collision.js)
 * and only the lattice is read, so a parked aircraft computes each column once.
 */
function boxOver(field, part, bx, bz) {
  let memo = partColumns.get(part);
  if (!memo || memo.template !== field.template) partColumns.set(part, memo = { template: field.template, columns: new Map() });
  const key = bz * field.sx + bx;
  let best = memo.columns.get(key);
  if (best === undefined) {
    best = null;
    for (const face of underFaces(part)) {
      const polygon = clipToCell(face.polygon, bx, bz);
      if (!polygon.length) continue;
      const d = surfaceOver(field, bx, bz, polygon, face);
      if (best === null || d > best) best = d;
    }
    memo.columns.set(key, best);
  }
  return best;
}

/**
 * The most the smooth surface stands over any underside of an aircraft's boxes
 * (m; -Infinity with no smooth column in reach: columns more than `reach` under
 * a box are skipped). `cells`, when given, collects the value per column,
 * keyed bz * field.sx + bx.
 */
export function aircraftOver(field, parts, reach = 0, cells = null) {
  let over = -Infinity;
  for (const part of parts) {
    const hull = part.hull;
    for (let bx = Math.floor(hull.minX); bx < Math.ceil(hull.maxX); bx++) {
      for (let bz = Math.floor(hull.minZ); bz < Math.ceil(hull.maxZ); bz++) {
        // The template first: high over the ground no live voxel is read.
        if (bx < 0 || bz < 0 || bx >= field.sx || bz >= field.sz
            || part.minY >= field.template.top[bz * field.sx + bx] + 2 + reach) continue;
        if (field.topY(bx, bz) < 0) continue;
        const d = boxOver(field, part, bx, bz);
        if (d === null) continue;
        if (d > over) over = d;
        if (cells) { const key = bz * field.sx + bx; if (!(cells.get(key) >= d)) cells.set(key, d); }
      }
    }
  }
  return over;
}
