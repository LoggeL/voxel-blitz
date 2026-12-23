/**
 * Coarser copies of a mesh for the distance. A model part is a heap of pieces (tubes, plates, spheres) that only
 * touch: each piece is clustered on a grid of its own, along its own axes and never coarser than two cells across,
 * so a thin limb turns into a thin box instead of vanishing. Pieces smaller than the cell go. Runs when a unit type
 * is built (field.js picks the copy whose error is about a pixel).
 *
 *   const pieces = piecesOf(mesh);
 *   const coarse = simplify(mesh, pieces, size);      size: metres, roughly the largest error
 *
 * `mesh` and the result: { position, normal, color, surf (rough, metal, glow, kind), index }, plain arrays.
 */

/** Lamps, cores and flames get finer cells: a slit of light is how a far unit is read. */
const GLOW = 0.4;
/** A piece goes when it is shorter than LENGTH cells or thinner than WIDTH; one thinner than FLAT loses its thickness. */
const LENGTH = 0.45, WIDTH = 0.1, FLAT = 0.15;
/** How far the outer cells are pushed out to the piece's edge, against the shrinking of a mean. */
const PUSH = 0.38;
/** A bent wire (a halo, a hoop) fills less than HOLLOW of its box. Its own axes do not follow it: cells BEND of its thickness, until that is under THREAD cells. */
const HOLLOW = 0.2, BEND = 0.7, THREAD = 0.1;
const WELD = 2000;             // cells per metre in which two vertices are the same point

const tableFor = n => { let size = 64; while (size < n * 2) size *= 2; return new Int32Array(size).fill(-1); };
const mix = h => { h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d); return h ^ h >>> 12; };
const hash = (a, b, c) => mix(a * 73856093 ^ b * 19349663 ^ c * 83492791);

/** Corners of one cell stay apart when they face different ways or wear different paint. */
function faceOf(x, y, z) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  return ax >= ay && ax >= az ? (x < 0 ? 0 : 1) : ay >= az ? (y < 0 ? 2 : 3) : z < 0 ? 4 : 5;
}

/** Eigenvectors of the symmetric matrix `m` (xx, xy, xz, yy, yz, zz) as rows of `out` (Jacobi). */
function axesOf(m, out) {
  const a = [m[0], m[1], m[2], m[1], m[3], m[4], m[2], m[4], m[5]];
  out.fill(0); out[0] = out[4] = out[8] = 1;
  for (let sweep = 0; sweep < 8; sweep++) {
    for (let p = 0; p < 2; p++) for (let q = p + 1; q < 3; q++) {
      const apq = a[p * 3 + q];
      if (Math.abs(apq) < 1e-12) continue;
      const theta = (a[q * 3 + q] - a[p * 3 + p]) / (2 * apq), t = (theta < 0 ? -1 : 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const x = a[k * 3 + p], y = a[k * 3 + q]; a[k * 3 + p] = c * x - s * y; a[k * 3 + q] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = a[p * 3 + k], y = a[q * 3 + k]; a[p * 3 + k] = c * x - s * y; a[q * 3 + k] = s * x + c * y; }
      for (let k = 0; k < 3; k++) { const x = out[p * 3 + k], y = out[q * 3 + k]; out[p * 3 + k] = c * x - s * y; out[q * 3 + k] = s * x + c * y; }
    }
  }
}

/** The connected pieces of a mesh: which one a vertex belongs to, and per piece its axes, its box along them and, for a bent wire, its thickness. */
export function piecesOf({ position: p, surf: s, index }) {
  const count = p.length / 3, table = tableFor(count), mask = table.length - 1, up = new Int32Array(count);
  const find = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < count; i++) {
    const v = i * 3, x = Math.round(p[v] * WELD), y = Math.round(p[v + 1] * WELD), z = Math.round(p[v + 2] * WELD);
    let h = hash(x, y, z) & mask, j;
    while ((j = table[h]) >= 0 && (Math.round(p[j * 3] * WELD) !== x || Math.round(p[j * 3 + 1] * WELD) !== y || Math.round(p[j * 3 + 2] * WELD) !== z)) h = h + 1 & mask;
    if (j < 0) table[h] = j = i;
    up[i] = j;
  }
  for (let i = 0; i < index.length; i += 3) { const a = find(index[i]); up[find(index[i + 1])] = a; up[find(index[i + 2])] = a; }
  const of = new Int32Array(count), name = new Int32Array(count).fill(-1);
  let n = 0;
  for (let i = 0; i < count; i++) { const r = find(i); if (name[r] < 0) name[r] = n++; of[i] = name[r]; }
  const sum = new Float64Array(n * 10), axes = new Float32Array(n * 9), low = new Float32Array(n * 3).fill(Infinity), high = new Float32Array(n * 3).fill(-Infinity), glows = new Uint8Array(n);
  for (let i = 0; i < count; i++) {
    const v = i * 3, o = of[i] * 10, x = p[v], y = p[v + 1], z = p[v + 2];
    sum[o] += x; sum[o + 1] += y; sum[o + 2] += z; sum[o + 3]++;
    sum[o + 4] += x * x; sum[o + 5] += x * y; sum[o + 6] += x * z; sum[o + 7] += y * y; sum[o + 8] += y * z; sum[o + 9] += z * z;
    if (s[i * 4 + 3] > 0.5) glows[of[i]] = 1;
  }
  const m = new Float64Array(6), own = new Float64Array(9), turned = new Float32Array(n * 6), box = new Float32Array(n * 6);
  for (let k = 0; k < n; k++) {
    const o = k * 10, w = 1 / sum[o + 3], x = sum[o] * w, y = sum[o + 1] * w, z = sum[o + 2] * w;
    m[0] = sum[o + 4] * w - x * x; m[1] = sum[o + 5] * w - x * y; m[2] = sum[o + 6] * w - x * z; m[3] = sum[o + 7] * w - y * y; m[4] = sum[o + 8] * w - y * z; m[5] = sum[o + 9] * w - z * z;
    axesOf(m, own);
    axes.set(own, k * 9);
    for (let e = 0; e < 3; e++) { turned[k * 6 + e] = box[k * 6 + e] = Infinity; turned[k * 6 + 3 + e] = box[k * 6 + 3 + e] = -Infinity; }
  }
  for (let i = 0; i < count; i++) {
    const v = i * 3, k = of[i], a = k * 9, b = k * 6;
    for (let e = 0; e < 3; e++) {
      const d = p[v] * axes[a + e * 3] + p[v + 1] * axes[a + e * 3 + 1] + p[v + 2] * axes[a + e * 3 + 2], c = p[v + e];
      if (d < turned[b + e]) turned[b + e] = d; if (d > turned[b + 3 + e]) turned[b + 3 + e] = d;
      if (c < box[b + e]) box[b + e] = c; if (c > box[b + 3 + e]) box[b + 3 + e] = c;
    }
  }
  const room = (b, k) => (b[k + 3] - b[k] + 0.01) * (b[k + 4] - b[k + 1] + 0.01) * (b[k + 5] - b[k + 2] + 0.01);
  for (let k = 0; k < n; k++) {
    // Its own axes only where they fit clearly better: those of a cube or a ball point anywhere.
    const fits = room(turned, k * 6) < room(box, k * 6) * 0.8, from = fits ? turned : box;
    if (!fits) for (let e = 0; e < 9; e++) axes[k * 9 + e] = e % 4 ? 0 : 1;
    for (let e = 0; e < 3; e++) { low[k * 3 + e] = from[k * 6 + e]; high[k * 3 + e] = from[k * 6 + 3 + e]; }
  }
  // Four times volume over surface is the thickness of a tube.
  const volume = new Float64Array(n), skin = new Float64Array(n), wire = new Float32Array(n);
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3, b = index[i + 1] * 3, d = index[i + 2] * 3, k = of[index[i]];
    const x = p[a], y = p[a + 1], z = p[a + 2], ux = p[b] - x, uy = p[b + 1] - y, uz = p[b + 2] - z, vx = p[d] - x, vy = p[d + 1] - y, vz = p[d + 2] - z;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const cx = (low[k * 3] + high[k * 3]) / 2, cy = (low[k * 3 + 1] + high[k * 3 + 1]) / 2, cz = (low[k * 3 + 2] + high[k * 3 + 2]) / 2, r = k * 9;
    const mx = cx * axes[r] + cy * axes[r + 3] + cz * axes[r + 6], my = cx * axes[r + 1] + cy * axes[r + 4] + cz * axes[r + 7], mz = cx * axes[r + 2] + cy * axes[r + 5] + cz * axes[r + 8];
    volume[k] += ((x - mx) * nx + (y - my) * ny + (z - mz) * nz) / 6;
    skin[k] += Math.sqrt(nx * nx + ny * ny + nz * nz) / 2;
  }
  for (let k = 0; k < n; k++) {
    const o = k * 3, room = (high[o] - low[o]) * (high[o + 1] - low[o + 1]) * (high[o + 2] - low[o + 2]);
    if (volume[k] > 0 && volume[k] < room * HOLLOW) wire[k] = 4 * volume[k] / skin[k];
  }
  return { count: n, of, axes, low, high, glows, wire };
}

export function simplify({ position: p, normal: n, color: c, surf: s, index }, pieces, size) {
  const count = p.length / 3, triangles = index.length / 3, { of, axes, low, high } = pieces;
  // The grid of every piece: cells along its three axes, 0 for one that goes.
  const grid = new Int32Array(pieces.count * 3), sorted = [0, 0, 0];
  for (let k = 0; k < pieces.count; k++) {
    let cell = pieces.glows[k] ? size * GLOW : size;
    if (pieces.wire[k] > cell * THREAD) cell = Math.min(cell, pieces.wire[k] * BEND);
    for (let e = 0; e < 3; e++) sorted[e] = high[k * 3 + e] - low[k * 3 + e];
    sorted.sort((a, b) => b - a);
    if (sorted[0] < cell * LENGTH || sorted[1] < cell * WIDTH) continue;
    for (let e = 0; e < 3; e++) {
      const long = high[k * 3 + e] - low[k * 3 + e];
      grid[k * 3 + e] = long < cell * FLAT && long < sorted[1] * 0.5 ? 1 : Math.max(2, Math.round(long / cell));
    }
  }
  // Weight of a vertex: the area around it, so the big plates decide where a cell's point lies and which way it faces.
  const area = new Float32Array(count);
  for (let i = 0; i < index.length; i += 3) {
    if (!grid[of[index[i]] * 3]) continue;
    const a = index[i] * 3, b = index[i + 1] * 3, d = index[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[d] - p[a], vy = p[d + 1] - p[a + 1], vz = p[d + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, w = Math.sqrt(x * x + y * y + z * z) + 1e-9;
    area[index[i]] += w; area[index[i + 1]] += w; area[index[i + 2]] += w;
  }
  // Cells: a hash of piece and place in its grid. Corners: a list per cell.
  const table = tableFor(count), mask = table.length - 1, place = new Int32Array(count * 2), at = new Float64Array(count * 4);
  const first = new Int32Array(count).fill(-1), look = new Float64Array(count * 11), next = new Int32Array(count), kind = new Int32Array(count), home = new Int32Array(count);
  const cellOf = new Int32Array(count).fill(-1), cornerOf = new Int32Array(count), along = [0, 0, 0], step = [0, 0, 0];
  let cells = 0, corners = 0;
  for (let i = 0; i < count; i++) {
    const w = area[i];
    if (!w) continue;
    const v = i * 3, q = i * 4, k = of[i], a = k * 9;
    for (let e = 0; e < 3; e++) {
      const d = along[e] = p[v] * axes[a + e * 3] + p[v + 1] * axes[a + e * 3 + 1] + p[v + 2] * axes[a + e * 3 + 2], l = low[k * 3 + e], g = grid[k * 3 + e];
      step[e] = g < 2 ? 0 : Math.max(0, Math.min(g - 1, Math.floor((d - l) / (high[k * 3 + e] - l) * g + 1e-4)));
    }
    const spot = step[0] | step[1] << 10 | step[2] << 20;
    let h = hash(k, spot, 7) & mask, cell;
    while ((cell = table[h]) >= 0 && (place[cell * 2] !== k || place[cell * 2 + 1] !== spot)) h = h + 1 & mask;
    if (cell < 0) { table[h] = cell = cells++; place[cell * 2] = k; place[cell * 2 + 1] = spot; }
    cellOf[i] = cell;
    const o = cell * 4;
    at[o] += along[0] * w; at[o + 1] += along[1] * w; at[o + 2] += along[2] * w; at[o + 3] += w;
    const own = faceOf(n[v], n[v + 1], n[v + 2]) + 8 * (Math.round(c[v] * 24) + 64 * (Math.round(c[v + 1] * 24) + 64 * Math.round(c[v + 2] * 24)));
    let j = first[cell];
    while (j >= 0 && kind[j] !== own) j = next[j];
    if (j < 0) { j = corners++; next[j] = first[cell]; first[cell] = j; kind[j] = own; home[j] = cell; }
    cornerOf[i] = j;
    const l = j * 11;
    look[l] += n[v] * w; look[l + 1] += n[v + 1] * w; look[l + 2] += n[v + 2] * w;
    look[l + 3] += c[v] * w; look[l + 4] += c[v + 1] * w; look[l + 5] += c[v + 2] * w;
    look[l + 6] += s[q] * w; look[l + 7] += s[q + 1] * w; look[l + 8] += s[q + 2] * w; look[l + 9] += s[q + 3] * w;
    look[l + 10] += w;
  }
  // What is left of the triangles, each once, and only the corners they use.
  const seen = tableFor(triangles), seenMask = seen.length - 1, key = new Int32Array(triangles * 3);
  const used = new Int32Array(corners).fill(-1), order = new Int32Array(corners), out = new Uint32Array(index.length);
  let kept = 0, vertices = 0;
  for (let i = 0; i < index.length; i += 3) {
    let x = cellOf[index[i]], y = cellOf[index[i + 1]], z = cellOf[index[i + 2]];
    if (x === y || y === z || x === z || x < 0 || y < 0 || z < 0) continue;
    if (y < x && y < z) { const t = x; x = y; y = z; z = t; } else if (z < x && z < y) { const t = z; z = y; y = x; x = t; }
    let h = hash(x, y, z) & seenMask, t;
    while ((t = seen[h]) >= 0 && (key[t * 3] !== x || key[t * 3 + 1] !== y || key[t * 3 + 2] !== z)) h = h + 1 & seenMask;
    if (t >= 0) continue;
    seen[h] = kept;
    key[kept * 3] = x; key[kept * 3 + 1] = y; key[kept * 3 + 2] = z;
    for (let e = 0; e < 3; e++) {
      const j = cornerOf[index[i + e]];
      if (used[j] < 0) { used[j] = vertices; order[vertices++] = j; }
      out[kept * 3 + e] = used[j];
    }
    kept++;
  }
  const position = new Float32Array(vertices * 3), normal = new Float32Array(vertices * 3), color = new Float32Array(vertices * 3), surf = new Float32Array(vertices * 4);
  for (let i = 0; i < vertices; i++) {
    const l = order[i] * 11, cell = home[order[i]], o = cell * 4, k = place[cell * 2], spot = place[cell * 2 + 1], a = k * 9, w = 1 / look[l + 10], m = 1 / at[o + 3];
    for (let e = 0; e < 3; e++) {
      const g = grid[k * 3 + e], j = spot >> e * 10 & 1023;
      let d = at[o + e] * m;
      if (g > 1 && j === 0) d += (low[k * 3 + e] - d) * PUSH; else if (g > 1 && j === g - 1) d += (high[k * 3 + e] - d) * PUSH;
      for (let f = 0; f < 3; f++) position[i * 3 + f] += d * axes[a + e * 3 + f];
    }
    const r = 1 / (Math.sqrt(look[l] ** 2 + look[l + 1] ** 2 + look[l + 2] ** 2) || 1);
    for (let e = 0; e < 3; e++) { normal[i * 3 + e] = look[l + e] * r; color[i * 3 + e] = look[l + 3 + e] * w; }
    surf[i * 4] = look[l + 6] * w; surf[i * 4 + 1] = look[l + 7] * w; surf[i * 4 + 2] = look[l + 8] * w; surf[i * 4 + 3] = Math.round(look[l + 9] * w);
  }
  return { position, normal, color, surf, index: out.subarray(0, kept * 3) };
}
