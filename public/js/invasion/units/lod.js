/**
 * Coarser copies of a mesh for the distance: the vertices of a cell of `size` metres become one, triangles that
 * collapse go. A rivet or a bevel smaller than the cell disappears, the outline stays within half a cell. Runs when
 * a unit type is built (field.js picks the copy whose error is about a pixel).
 */

/** Lamps, cores and flames keep a finer cell: a slit of light is how a far unit is read. */
const GLOW_CELL = 0.4;

/** Corners of one cell stay apart when they face different ways or wear different paint. */
function faceOf(x, y, z) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  return ax >= ay && ax >= az ? (x < 0 ? 0 : 1) : ay >= az ? (y < 0 ? 2 : 3) : z < 0 ? 4 : 5;
}

const tableFor = n => { let size = 64; while (size < n * 2) size *= 2; return new Int32Array(size).fill(-1); };
const mix = h => { h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d); return h ^ h >>> 12; };

/** `mesh` and the result: { position, normal, color, surf (rough, metal, glow, kind), index }, plain arrays. */
export function simplify({ position: p, normal: n, color: c, surf: s, index }, size) {
  const count = p.length / 3, triangles = index.length / 3;
  // Weight of a vertex: the area around it, so the big plates decide where a cell's point lies and which way it faces.
  const area = new Float32Array(count);
  let x0 = Infinity, y0 = Infinity, z0 = Infinity;
  for (let i = 0; i < p.length; i += 3) { if (p[i] < x0) x0 = p[i]; if (p[i + 1] < y0) y0 = p[i + 1]; if (p[i + 2] < z0) z0 = p[i + 2]; }
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3, b = index[i + 1] * 3, d = index[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[d] - p[a], vy = p[d + 1] - p[a + 1], vz = p[d + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, w = Math.sqrt(x * x + y * y + z * z) + 1e-9;
    area[index[i]] += w; area[index[i + 1]] += w; area[index[i + 2]] += w;
  }
  // Cells: a hash of the grid place. Corners: a list per cell.
  const table = tableFor(count), mask = table.length - 1;
  const place = new Int32Array(count * 4), at = new Float64Array(count * 4), first = new Int32Array(count).fill(-1);
  const look = new Float64Array(count * 11), next = new Int32Array(count), kind = new Int32Array(count), home = new Int32Array(count);
  const cellOf = new Int32Array(count).fill(-1), cornerOf = new Int32Array(count);
  let cells = 0, corners = 0;
  for (let i = 0; i < count; i++) {
    const w = area[i];
    if (!w) continue;
    const v = i * 3, q = i * 4, glows = s[q + 3] > 0.5 ? 1 : 0, k = 1 / (glows ? size * GLOW_CELL : size);
    const gx = Math.floor((p[v] - x0) * k), gy = Math.floor((p[v + 1] - y0) * k), gz = Math.floor((p[v + 2] - z0) * k);
    let h = mix(gx * 73856093 ^ gy * 19349663 ^ gz * 83492791 ^ glows) & mask, cell;
    while ((cell = table[h]) >= 0 && (place[cell * 4] !== gx || place[cell * 4 + 1] !== gy || place[cell * 4 + 2] !== gz || place[cell * 4 + 3] !== glows)) h = h + 1 & mask;
    if (cell < 0) {
      table[h] = cell = cells++;
      place[cell * 4] = gx; place[cell * 4 + 1] = gy; place[cell * 4 + 2] = gz; place[cell * 4 + 3] = glows;
    }
    cellOf[i] = cell;
    const o = cell * 4;
    at[o] += p[v] * w; at[o + 1] += p[v + 1] * w; at[o + 2] += p[v + 2] * w; at[o + 3] += w;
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
    let h = mix(x * 73856093 ^ y * 19349663 ^ z * 83492791) & seenMask, t;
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
    const l = order[i] * 11, o = home[order[i]] * 4, w = 1 / look[l + 10], m = 1 / at[o + 3];
    const k = 1 / (Math.sqrt(look[l] ** 2 + look[l + 1] ** 2 + look[l + 2] ** 2) || 1);
    for (let e = 0; e < 3; e++) { position[i * 3 + e] = at[o + e] * m; normal[i * 3 + e] = look[l + e] * k; color[i * 3 + e] = look[l + 3 + e] * w; }
    surf[i * 4] = look[l + 6] * w; surf[i * 4 + 1] = look[l + 7] * w; surf[i * 4 + 2] = look[l + 8] * w; surf[i * 4 + 3] = Math.round(look[l + 9] * w);
  }
  return { position, normal, color, surf, index: out.subarray(0, kept * 3) };
}
