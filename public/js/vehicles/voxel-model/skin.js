// Surface skin for vehicle parts (plan D3, package K2). The 0.2 m voxel surface keeps its topology (one quad per
// exposed voxel face; plate interiors stay greedy-merged and crisp) but its lattice vertices move at mesh time,
// dual-contouring style: every lattice vertex on an edge or corner of the voxel surface is placed by a small QEF
// over the crossing points of its dual cell, with normals from a Gaussian-blurred occupancy field. A stepped
// diagonal sees diagonal normals and its corners land on one plane (a ramp); a real box edge sees nearly
// axis-aligned normals and only pulls in by a few cm. Ported from the VSKIN study lane (vm-skin), study flags removed.
//
// Opt-in per part: `part.skin(mode, options)` stores a spec from skinSpec(); the mesher skins only when it is given
// one (assemble.js passes it when the geometry profile allows the skin).
//   'smooth'  full QEF plus Laplacian relax on soft vertices, clamp 0.45 voxel (rounded hulls: hood, fenders, fuselages)
//   'bevel'   QEF without relax, clamp 0.15 voxel (3 cm), creases kept: box edges get a small fase, steps stay steps
// Guards in code (not only authoring discipline):
//   - 'smooth' is demoted to 'bevel' for every 26-connected component of skinned voxels that is thinner than
//     `guard` voxels (default 4 = 0.8 m) on any axis: 2-3 voxel shapes give the QEF too little to work with (crumple);
//   - glass is never skinned, and lattice vertices that touch glass or an unskinned voxel (rods, specks) stay on the
//     lattice, so panes and greebles meet the skin without cracks;
//   - rods and specks (voxels that belong to no full 2x2 block in any axis plane) keep the voxel look.
// Every moved vertex stays inside its dual cell (|offset| <= clamp voxels per axis), so the skin never leaves the voxel
// body by more than clamp * 0.2 m per axis.
// This module has no imports on purpose (dsl.js may import skinSpec from here).

export const SKIN_MODES = Object.freeze(['smooth', 'bevel']);

const COMMON = Object.freeze({
  sigma: 1.0,        // blur of the occupancy field for the crossing normals (voxels)
  lambda: 0.08,      // QEF pull toward the mass point (keeps flat directions stable)
  strength: 1,       // QEF strength (0 = voxel lattice, 1 = full dual-contouring position)
  relaxLambda: 0.5,  // step of each Laplacian pass
  feature: 45,       // degrees: crossing normals spread wider than this mark an edge/corner (never relaxed)
  crease: 38,        // degrees: quad normals further apart than this stay split (hard edge)
  fine: true,        // rods and specks (no 2x2 block) stay voxels
  lip: true,         // the material's highlight lip on hard convex edges of the skin
  softLip: 0.2,      // vertex-colour lift on soft convex vertices (the lip that rounded edges lose)
  guard: 4,          // 'smooth' needs components at least this many voxels thick on every axis
});

/** Per-mode defaults (voxels). Callers only pass overrides. */
export const SKIN_MODE_DEFAULTS = Object.freeze({
  smooth: Object.freeze({ ...COMMON, mode: 'smooth', clamp: 0.45, relax: 2 }),
  bevel: Object.freeze({ ...COMMON, mode: 'bevel', clamp: 0.15, relax: 0 }),
});

/** Normalise `part.skin(mode, options)` input: null for off / unknown modes. */
export function skinSpec(mode, options = {}) {
  if (!mode || !SKIN_MODES.includes(mode)) return null;
  const spec = { ...SKIN_MODE_DEFAULTS[mode] };
  for (const [k, v] of Object.entries(options || {})) if (v !== undefined) spec[k] = v;
  spec.mode = mode;
  return Object.freeze(spec);
}

/** Any accepted skin value ('smooth', { mode, ... }, a skinSpec, null/false) to a full spec or null. */
export function resolveSkin(skin) {
  if (!skin) return null;
  if (typeof skin === 'string') return skinSpec(skin);
  if (typeof skin === 'object') return skinSpec(skin.mode, skin);
  return null;
}

// Tools, captures and fixtures only (never set in a match): an override for every part the mesher builds.
//   setSkinOverride('smooth' | 'bevel' | { mode, ...options })  force that skin onto every part (rods, glass still guarded)
//   setSkinOverride({ mode: null, clamp, sigma, ... })          keep each part's own mode, override these options
//   setSkinOverride('off' | false)                               force the skin off everywhere
//   setSkinOverride(null | undefined)                            remove the override
let override = null;
let overrideKey = '';
export function setSkinOverride(value) {
  if (value == null) override = null;
  else if (value === false || value === 'off' || value === '0') override = { kind: 'off' };
  else if (typeof value === 'string') override = SKIN_MODES.includes(value) ? { kind: 'force', spec: skinSpec(value) } : null;
  else if (typeof value === 'object') {
    const patch = {};
    for (const [k, v] of Object.entries(value)) if (k !== 'mode' && v !== undefined && v !== null) patch[k] = v;
    if (value.mode === false || value.mode === 'off') override = { kind: 'off' };
    else if (SKIN_MODES.includes(value.mode)) override = { kind: 'force', spec: skinSpec(value.mode, patch) };
    else override = Object.keys(patch).length ? { kind: 'tweak', patch } : null;
  } else override = null;
  overrideKey = override ? JSON.stringify(override) : '';
  return skinOverride();
}
/** Cache-key suffix of the override ('' without one): assemble.js keys its geometry cache on it, so a
 * tool that toggles the override never reads geometry meshed under another override. */
export const skinOverrideKey = () => overrideKey;
/** The current override ({ kind: 'force' | 'off' | 'tweak', spec?, patch? }) or null. */
export const skinOverride = () => (override ? { ...override } : null);
/** Mesher hook: the part's skin (any accepted value) with the override applied, as a full spec or null. */
export function effectiveSkin(skin) {
  if (!override) return resolveSkin(skin);
  if (override.kind === 'off') return null;
  if (override.kind === 'force') return override.spec;
  const own = resolveSkin(skin);
  return own ? skinSpec(own.mode, { ...own, ...override.patch }) : null;
}

const stats = { parts: 0, verticesMoved: 0, demoted: 0, components: 0, pinned: 0 };
/** Counters of the skin pass since the last reset (tests, geo stats). */
export const skinStats = () => ({ ...stats });
export function resetSkinStats() { for (const key of Object.keys(stats)) stats[key] = 0; }
/** Mesher hook: add one skinned part's counters. */
export function recordSkinStats(lat) {
  stats.parts++;
  stats.verticesMoved += lat.moved;
  stats.demoted += lat.demoted;
  stats.components += lat.components;
  stats.pinned += lat.pinned;
}

/**
 * Which voxels can be skinned: solid voxels that belong to at least one full 2x2 block in an axis plane
 * (with `fine` false: every solid voxel). `solid` is a Uint8Array over the padded grid `dims` (x-major, z fastest).
 */
export function smoothMask(dims, solid, fine = true) {
  const [dx, dy, dz] = dims;
  const sx = dy * dz, sy = dz;
  const out = new Uint8Array(solid.length);
  if (!fine) { out.set(solid); return out; }
  const at = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < dx && y < dy && z < dz && solid[x * sx + y * sy + z] === 1;
  for (let x = 0; x < dx; x++) for (let y = 0; y < dy; y++) for (let z = 0; z < dz; z++) {
    const i = x * sx + y * sy + z;
    if (!solid[i]) continue;
    let ok = false;
    for (let a = -1; a <= 0 && !ok; a++) for (let b = -1; b <= 0 && !ok; b++) {
      if (at(x + a, y + b, z) && at(x + a + 1, y + b, z) && at(x + a, y + b + 1, z) && at(x + a + 1, y + b + 1, z)) ok = true;
      else if (at(x, y + a, z + b) && at(x, y + a + 1, z + b) && at(x, y + a, z + b + 1) && at(x, y + a + 1, z + b + 1)) ok = true;
      else if (at(x + a, y, z + b) && at(x + a + 1, y, z + b) && at(x + a, y, z + b + 1) && at(x + a + 1, y, z + b + 1)) ok = true;
    }
    if (ok) out[i] = 1;
  }
  return out;
}

/**
 * 26-connected components of `mask`. Returns { label (Int32Array, -1 outside), thin (Uint8Array per component:
 * 1 when the component's bounding box is thinner than `guard` voxels on any axis), count }.
 * 26-connectivity matters: two components never share a lattice vertex, so every vertex has one mode.
 */
export function maskComponents(dims, mask, guard) {
  const [dx, dy, dz] = dims;
  const sx = dy * dz, sy = dz;
  const label = new Int32Array(mask.length).fill(-1);
  const queue = new Int32Array(mask.length);
  const thin = [];
  let count = 0;
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || label[start] >= 0) continue;
    let head = 0, tail = 0;
    queue[tail++] = start; label[start] = count;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    while (head < tail) {
      const i = queue[head++];
      const x = (i / sx) | 0, y = ((i - x * sx) / sy) | 0, z = i - x * sx - y * sy;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
      for (let a = -1; a <= 1; a++) {
        const nx = x + a; if (nx < 0 || nx >= dx) continue;
        for (let b = -1; b <= 1; b++) {
          const ny = y + b; if (ny < 0 || ny >= dy) continue;
          for (let c = -1; c <= 1; c++) {
            const nz = z + c; if (nz < 0 || nz >= dz) continue;
            const j = nx * sx + ny * sy + nz;
            if (mask[j] && label[j] < 0) { label[j] = count; queue[tail++] = j; }
          }
        }
      }
    }
    thin.push(Math.min(x1 - x0, y1 - y0, z1 - z0) + 1 < guard ? 1 : 0);
    count++;
  }
  return { label, thin: Uint8Array.from(thin), count };
}

/** Separable Gaussian blur (radius 2) of a 0/1 grid; outside the grid counts as empty. */
function blurField(dims, field, sigma) {
  const [dx, dy, dz] = dims;
  const w = [0, 1, 2].map(k => Math.exp(-(k * k) / (2 * sigma * sigma)));
  const norm = w[0] + 2 * (w[1] + w[2]);
  const k = [w[2] / norm, w[1] / norm, w[0] / norm, w[1] / norm, w[2] / norm];
  let src = Float32Array.from(field), dst = new Float32Array(field.length);
  const strides = [dy * dz, dz, 1], sizes = [dx, dy, dz];
  for (let axis = 0; axis < 3; axis++) {
    const stride = strides[axis], n = sizes[axis];
    for (let x = 0; x < dx; x++) for (let y = 0; y < dy; y++) for (let z = 0; z < dz; z++) {
      const i = x * strides[0] + y * strides[1] + z;
      const c = axis === 0 ? x : axis === 1 ? y : z;
      let sum = 0;
      if (c >= 2 && c < n - 2) {
        sum += k[0] * src[i - 2 * stride]; sum += k[1] * src[i - stride]; sum += k[2] * src[i];
        sum += k[3] * src[i + stride]; sum += k[4] * src[i + 2 * stride];
      } else for (let o = -2; o <= 2; o++) { const t = c + o; if (t >= 0 && t < n) sum += k[o + 2] * src[i + o * stride]; }
      dst[i] = sum;
    }
    [src, dst] = [dst, src];
  }
  return src;
}

/**
 * Displaced lattice over the skinned voxels `mask` (Uint8Array over dims).
 * `anchor` (Uint8Array over dims) marks solid voxels that are not skinned (glass, rods): a lattice vertex touching
 * one stays on the lattice. `spec` is the part's resolved skin; components thinner than spec.guard fall back to
 * 'bevel'. Returns per-vertex lattice coordinates (li/lj/lk), positions (px/py/pz, voxels in the padded grid),
 * `flat` (inside a plate: topologically unmoved), `soft` (relaxed), `clamp` and the counters.
 */
export function buildLattice(dims, mask, anchor, spec) {
  const smooth = spec.mode === 'smooth' ? spec : null;
  const bevel = spec.mode === 'bevel' ? spec : skinSpec('bevel', {
    sigma: spec.sigma, lambda: spec.lambda, strength: spec.strength, feature: spec.feature, crease: spec.crease,
    fine: spec.fine, lip: spec.lip, softLip: spec.softLip, guard: spec.guard,
  });
  const [dx, dy, dz] = dims;
  const sx = dy * dz, sy = dz;
  const lx = dx + 1, ly = dy + 1, lz = dz + 1;
  const lidx = (i, j, k) => (i * ly + j) * lz + k;
  const vidOf = new Int32Array(lx * ly * lz).fill(-1);
  const comps = maskComponents(dims, mask, spec.guard ?? 4);
  let demoted = 0;
  const compSmooth = new Uint8Array(comps.count);
  if (smooth) for (let c = 0; c < comps.count; c++) { if (comps.thin[c]) demoted++; else compSmooth[c] = 1; }
  const blurred = blurField(dims, mask, spec.sigma);
  // Central-difference gradient of the blurred field per cell (outside the grid counts as empty). Float64, so the
  // crossing normals are exactly what per-crossing differences would give.
  const total = mask.length;
  const GX = new Float64Array(total), GY = new Float64Array(total), GZ = new Float64Array(total);
  for (let x = 0; x < dx; x++) for (let y = 0; y < dy; y++) for (let z = 0; z < dz; z++) {
    const i = x * sx + y * sy + z;
    GX[i] = ((x + 1 < dx ? blurred[i + sx] : 0) - (x > 0 ? blurred[i - sx] : 0)) * 0.5;
    GY[i] = ((y + 1 < dy ? blurred[i + sy] : 0) - (y > 0 ? blurred[i - sy] : 0)) * 0.5;
    GZ[i] = ((z + 1 < dz ? blurred[i + 1] : 0) - (z > 0 ? blurred[i - 1] : 0)) * 0.5;
  }
  // Cell offsets of a dual cell's eight corners (bit 2: +x, bit 1: +y, bit 0: +z) from its low corner cell.
  const OFF = new Int32Array(8);
  for (let c = 0; c < 8; c++) OFF[c] = (c >> 2 & 1) * sx + (c >> 1 & 1) * sy + (c & 1);
  const LI = [], LJ = [], LK = [], PX = [], PY = [], PZ = [], FLAT = [], SOFT = [], CLAMP = [];
  const s = new Uint8Array(8);
  const off = [0, 0, 0];
  const pts = new Float32Array(12 * 3), nrm = new Float32Array(12 * 3);
  let pinned = 0;
  for (let i = 1; i < dx; i++) for (let j = 1; j < dy; j++) for (let k = 1; k < dz; k++) {
    // Lattice point (i, j, k) is the shared corner of cells i-1..i, j-1..j, k-1..k (always inside the grid).
    const base = (i - 1) * sx + (j - 1) * sy + (k - 1);
    let n = 0;
    for (let c = 0; c < 8; c++) { const v = mask[base + OFF[c]]; s[c] = v; n += v; }
    if (n === 0 || n === 8) continue;
    let pin = 0, comp = -1;
    for (let c = 0; c < 8; c++) {
      const ci = base + OFF[c];
      if (s[c] && comp < 0) comp = comps.label[ci];
      if (anchor[ci]) pin = 1;
    }
    const o = smooth && compSmooth[comp] ? smooth : bevel;
    let cnt = 0, mx = 0, my = 0, mz = 0, axes = 0, dirs = 0;
    for (let axis = 0; axis < 3; axis++) {
      const bit = 4 >> axis;
      for (let c = 0; c < 8; c++) {
        if (c & bit) continue;
        const a = s[c], b = s[c | bit];
        if (a === b) continue;
        axes |= 1 << axis;
        dirs |= (a ? 1 : 2) << (axis * 2);
        // Crossing point (edge midpoint) relative to the lattice point.
        off[0] = (c >> 2 & 1) - 0.5; off[1] = (c >> 1 & 1) - 0.5; off[2] = (c & 1) - 0.5;
        off[axis] = 0;
        // Outward normal: minus the blurred gradient at the crossing (mean of the two cells' gradients, with the
        // exact difference along the edge axis); the voxel face normal is the fallback and fixes the sign.
        const ia = base + OFF[c], ib = base + OFF[c | bit];
        let g0 = (GX[ia] + GX[ib]) * 0.5, g1 = (GY[ia] + GY[ib]) * 0.5, g2 = (GZ[ia] + GZ[ib]) * 0.5;
        const along = blurred[ib] - blurred[ia];
        if (axis === 0) g0 = along; else if (axis === 1) g1 = along; else g2 = along;
        const g = axis === 0 ? g0 : axis === 1 ? g1 : g2;
        let nx = -g0, ny = -g1, nz = -g2;
        const len = Math.hypot(nx, ny, nz);
        const faceSign = a ? 1 : -1;
        if (len < 1e-6 || -g * faceSign <= 0) { nx = ny = nz = 0; if (axis === 0) nx = faceSign; else if (axis === 1) ny = faceSign; else nz = faceSign; }
        else { nx /= len; ny /= len; nz /= len; }
        pts[cnt * 3] = off[0]; pts[cnt * 3 + 1] = off[1]; pts[cnt * 3 + 2] = off[2];
        nrm[cnt * 3] = nx; nrm[cnt * 3 + 1] = ny; nrm[cnt * 3 + 2] = nz;
        mx += off[0]; my += off[1]; mz += off[2];
        cnt++;
      }
    }
    // Flat: inside a plate (four crossings along one axis, all the same way round). It never moves, and its faces
    // stay greedy-merged.
    const flat = cnt === 4 && (axes === 1 || axes === 2 || axes === 4) && mx === 0 && my === 0 && mz === 0
      && ((dirs & 0x15) === 0 || (dirs & 0x2a) === 0);
    vidOf[lidx(i, j, k)] = LI.length;
    LI.push(i); LJ.push(j); LK.push(k); FLAT.push(flat ? 1 : 0); CLAMP.push(o.clamp);
    if (flat || pin) { PX.push(i); PY.push(j); PZ.push(k); SOFT.push(0); if (pin && !flat) pinned++; continue; }
    let minDot = 1;
    for (let a = 0; a < cnt; a++) for (let b = a + 1; b < cnt; b++) {
      minDot = Math.min(minDot, nrm[a * 3] * nrm[b * 3] + nrm[a * 3 + 1] * nrm[b * 3 + 1] + nrm[a * 3 + 2] * nrm[b * 3 + 2]);
    }
    SOFT.push(o.relax > 0 && minDot >= Math.cos(o.feature * Math.PI / 180) ? 1 : 0);
    // QEF about the mass point m: (sum n n^T + lambda I) y = sum n (n . (p - m)), x = m + y.
    mx /= cnt; my /= cnt; mz /= cnt;
    let a00 = o.lambda, a01 = 0, a02 = 0, a11 = o.lambda, a12 = 0, a22 = o.lambda, b0 = 0, b1 = 0, b2 = 0;
    for (let e = 0; e < cnt; e++) {
      const nx = nrm[e * 3], ny = nrm[e * 3 + 1], nz = nrm[e * 3 + 2];
      const d = nx * (pts[e * 3] - mx) + ny * (pts[e * 3 + 1] - my) + nz * (pts[e * 3 + 2] - mz);
      a00 += nx * nx; a01 += nx * ny; a02 += nx * nz; a11 += ny * ny; a12 += ny * nz; a22 += nz * nz;
      b0 += nx * d; b1 += ny * d; b2 += nz * d;
    }
    const c00 = a11 * a22 - a12 * a12, c01 = a02 * a12 - a01 * a22, c02 = a01 * a12 - a02 * a11;
    const det = a00 * c00 + a01 * c01 + a02 * c02;
    let yx = 0, yy = 0, yz = 0;
    if (Math.abs(det) > 1e-9) {
      const c11 = a00 * a22 - a02 * a02, c12 = a01 * a02 - a00 * a12, c22 = a00 * a11 - a01 * a01;
      yx = (c00 * b0 + c01 * b1 + c02 * b2) / det;
      yy = (c01 * b0 + c11 * b1 + c12 * b2) / det;
      yz = (c02 * b0 + c12 * b1 + c22 * b2) / det;
    }
    const cl = o.clamp, st = o.strength;
    const clamp = v => (v < -cl ? -cl : v > cl ? cl : v);
    PX.push(i + clamp(st * (mx + yx))); PY.push(j + clamp(st * (my + yy))); PZ.push(k + clamp(st * (mz + yz)));
  }
  const count = LI.length;
  const lat = {
    count, vidOf, lidx, li: Int32Array.from(LI), lj: Int32Array.from(LJ), lk: Int32Array.from(LK),
    px: Float32Array.from(PX), py: Float32Array.from(PY), pz: Float32Array.from(PZ), flat: Uint8Array.from(FLAT),
    soft: Uint8Array.from(SOFT), clamp: Float32Array.from(CLAMP), relax: smooth ? smooth.relax : 0,
    relaxLambda: (smooth || bevel).relaxLambda, spec, moved: 0, demoted, components: comps.count, pinned,
  };
  return lat;
}

/** Laplacian relaxation of the soft vertices over the quad adjacency `edges` (vertex id pairs); edges and corners stay. */
export function relaxLattice(lat, edges) {
  const { count, px, py, pz, soft, li, lj, lk, clamp } = lat;
  if (!lat.relax || !edges.length) return;
  const sx = new Float32Array(count), sy = new Float32Array(count), sz = new Float32Array(count), n = new Float32Array(count);
  const l = lat.relaxLambda;
  for (let pass = 0; pass < lat.relax; pass++) {
    sx.fill(0); sy.fill(0); sz.fill(0); n.fill(0);
    for (let e = 0; e < edges.length; e += 2) {
      const a = edges[e], b = edges[e + 1];
      sx[a] += px[b]; sy[a] += py[b]; sz[a] += pz[b]; n[a]++;
      sx[b] += px[a]; sy[b] += py[a]; sz[b] += pz[a]; n[b]++;
    }
    for (let v = 0; v < count; v++) {
      if (!soft[v] || !n[v]) continue;
      const c = clamp[v];
      px[v] = Math.max(li[v] - c, Math.min(li[v] + c, px[v] + l * (sx[v] / n[v] - px[v])));
      py[v] = Math.max(lj[v] - c, Math.min(lj[v] + c, py[v] + l * (sy[v] / n[v] - py[v])));
      pz[v] = Math.max(lk[v] - c, Math.min(lk[v] + c, pz[v] + l * (sz[v] / n[v] - pz[v])));
    }
  }
}

/** Count the vertices that left their lattice point (after relax). */
export function countMoved(lat) {
  let moved = 0;
  for (let v = 0; v < lat.count; v++) {
    if (Math.abs(lat.px[v] - lat.li[v]) > 1e-4 || Math.abs(lat.py[v] - lat.lj[v]) > 1e-4 || Math.abs(lat.pz[v] - lat.lk[v]) > 1e-4) moved++;
  }
  lat.moved = moved;
  return moved;
}
