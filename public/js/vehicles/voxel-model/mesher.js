// Greedy voxel mesher for vehicle parts. Faces merge when they share the
// resolved palette entry and the same four ambient-occlusion corners, so AO
// stays exact while flat camo blots collapse into a few quads. Each quad also
// carries its local metre coordinates and a 4-bit mask of convex edges; the
// vehicle material draws a thin highlight "lip" along those edges so voxel
// silhouettes read at range without extra geometry.
// With a surface skin (skin.js, opt-in per part) the edge and corner vertices
// of the skinned voxels move dual-contouring style; plate interiors, glass,
// rods and specks keep today's voxel quads. Without a skin the output is
// today's mesh, vertex for vertex.
import * as THREE from '../../vendor/three.module.js';
import { VOXEL } from './dsl.js';
import { buildLattice, countMoved, effectiveSkin, recordSkinStats, relaxLattice, smoothMask } from './skin.js';

const AO_LEVELS = [0.52, 0.7, 0.86, 1];
const DIRECTIONS = Object.freeze([
  { d: 0, s: 1 }, { d: 0, s: -1 }, { d: 1, s: 1 }, { d: 1, s: -1 }, { d: 2, s: 1 }, { d: 2, s: -1 },
]);
// Greedy-merge key bit for flat skinned faces (never set without a skin).
const FLAT_BIT = 1 << 24;
// Lip sides (emitQuad's edge mask: 0 u-low, 1 u-high, 2 v-low, 3 v-high) and their corner pairs.
const SIDE_CORNERS = [[0, 2], [1, 3], [0, 1], [2, 3]];

/**
 * Mesh one part. `resolve(name, x, y, z)` returns a palette entry for a voxel
 * centre in hull metres. `include(tag)` filters voxels (wreck hulls drop the
 * tags that broke away; a fragment keeps only its own tag). `skin` is null
 * (today's mesh) or a skin spec / mode (skin.js); glass is never skinned.
 * Returns { opaque, glass, triangles } with null geometries when empty.
 */
export function meshVoxelPart(part, resolve, { include = null, pivot = part.pivot, skin = null } = {}) {
  const bounds = part.bounds();
  const grid = part.grid || [0, 0, 0];
  if (!bounds) return { opaque: null, glass: null, triangles: 0 };
  const min = bounds.min.map(v => v - 1), max = bounds.max.map(v => v + 1);
  const dims = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const count = dims[0] * dims[1] * dims[2];
  // 0 empty, otherwise palette id + 1; glass flagged separately.
  const cells = new Int32Array(count).fill(-1);
  const glassGrid = new Uint8Array(count);
  const entries = [];
  const entryIndex = new Map();
  let hasGlass = false;
  const index = (x, y, z) => ((x - min[0]) * dims[1] + (y - min[1])) * dims[2] + (z - min[2]);
  for (const [x, y, z, material, tag] of part.voxels()) {
    if (include && !include(tag)) continue;
    const entry = resolve(material, part.cc(x, 0), part.cc(y, 1), part.cc(z, 2));
    let id = entryIndex.get(entry);
    if (id === undefined) { id = entries.length; entries.push(entry); entryIndex.set(entry, id); }
    const i = index(x, y, z);
    cells[i] = id;
    if (entry.glass) { glassGrid[i] = 1; hasGlass = true; }
  }
  const inside = (x, y, z) => x >= min[0] && y >= min[1] && z >= min[2] && x < max[0] && y < max[1] && z < max[2];
  const opaqueAt = (x, y, z) => inside(x, y, z) && cells[index(x, y, z)] >= 0 && !glassGrid[index(x, y, z)];
  const glassAt = (x, y, z) => inside(x, y, z) && glassGrid[index(x, y, z)] === 1;

  // Surface skin over the opaque voxels that belong to a 2x2 block; glass and the remaining solid voxels anchor it.
  const spec = effectiveSkin(skin);
  let skinGrid = null, lat = null;
  if (spec) {
    const solid = new Uint8Array(count), anchor = new Uint8Array(count);
    for (let i = 0; i < count; i++) if (cells[i] >= 0 && !glassGrid[i]) solid[i] = 1;
    skinGrid = smoothMask(dims, solid, spec.fine);
    let any = false;
    for (let i = 0; i < count; i++) {
      if (cells[i] >= 0 && !skinGrid[i]) anchor[i] = 1;
      if (skinGrid[i]) any = true;
    }
    if (any) lat = buildLattice(dims, skinGrid, anchor, spec);
    else skinGrid = null;
  }

  // Flat lookups for the face sweep: every solid voxel sits inside the one-voxel padding, so a face's
  // neighbour and its AO cells are always inside the grid.
  const opaqueGrid = new Uint8Array(count);
  for (let i = 0; i < count; i++) if (cells[i] >= 0 && !glassGrid[i]) opaqueGrid[i] = 1;
  const strides = [dims[1] * dims[2], dims[2], 1];

  const build = glassPass => {
    const positions = [], normals = [], colors = [], pal = [], lip = [], edge = [], indices = [];
    const useSkin = !glassPass && lat !== null;
    const quads = useSkin ? [] : null;
    const solidGrid = glassPass ? glassGrid : opaqueGrid;
    for (const { d, s } of DIRECTIONS) {
      const u = (d + 1) % 3, v = (d + 2) % 3;
      const du = dims[u], dv = dims[v];
      const su = strides[u], sv = strides[v], sd = strides[d] * s;
      const mask = new Int32Array(du * dv);
      for (let layer = min[d]; layer < max[d]; layer++) {
        mask.fill(-1);
        let any = false;
        const layerBase = (layer - min[d]) * strides[d];
        for (let a = 0; a < du; a++) for (let b = 0; b < dv; b++) {
          const i = layerBase + a * su + b * sv;
          if (!solidGrid[i]) continue;
          const qi = i + sd;
          if (opaqueGrid[qi] || (glassPass && glassGrid[qi])) continue;
          // Ambient occlusion from the opaque cells around the face's outer layer.
          let ao = 0;
          for (let corner = 0; corner < 4; corner++) {
            const ou = corner & 1 ? su : -su, ov = corner & 2 ? sv : -sv;
            const side1 = opaqueGrid[qi + ou], side2 = opaqueGrid[qi + ov], diag = opaqueGrid[qi + ou + ov];
            const level = side1 && side2 ? 0 : 3 - (side1 + side2 + diag);
            ao |= level << (corner * 2);
          }
          let key = cells[i] | (ao << 16);
          if (useSkin && skinGrid[i]) {
            // The face's four lattice vertices (padded-grid coordinates); flat ones never move.
            const r = [0, 0, 0];
            r[d] = layer - min[d] + (s > 0 ? 1 : 0); r[u] = a; r[v] = b;
            const ids = [0, 0, 0, 0];
            let flat = true;
            for (let c = 0; c < 4; c++) {
              const id = lat.vidOf[lat.lidx(r[0] + (u === 0 ? c & 1 : v === 0 ? (c >> 1) & 1 : 0),
                r[1] + (u === 1 ? c & 1 : v === 1 ? (c >> 1) & 1 : 0), r[2] + (u === 2 ? c & 1 : v === 2 ? (c >> 1) & 1 : 0))];
              ids[c] = id;
              if (id < 0 || !lat.flat[id]) flat = false;
            }
            if (!flat) {
              quads.push({ d, s, u, v, layer, ua: min[u] + a, va: min[v] + b, ids, entry: cells[i], ao });
              continue;
            }
            key |= FLAT_BIT;
          }
          mask[a * dv + b] = key;
          any = true;
        }
        if (!any) continue;
        for (let a = 0; a < du; a++) for (let b = 0; b < dv;) {
          const keyValue = mask[a * dv + b];
          if (keyValue < 0) { b++; continue; }
          let h = 1;
          while (b + h < dv && mask[a * dv + b + h] === keyValue) h++;
          let w = 1;
          grow: while (a + w < du) {
            for (let k = 0; k < h; k++) if (mask[(a + w) * dv + b + k] !== keyValue) break grow;
            w++;
          }
          for (let i = 0; i < w; i++) for (let k = 0; k < h; k++) mask[(a + i) * dv + b + k] = -1;
          emitQuad(d, s, u, v, layer, min[u] + a, min[v] + b, w, h, keyValue);
          b += h;
        }
      }
    }

    function convex(d, s, u, v, layer, ua, va, w, h, side) {
      // An edge is convex when the voxel beyond it (same layer) is empty.
      const r = [0, 0, 0];
      let open = 0, total = 0;
      const along = side < 2 ? h : w;
      for (let i = 0; i < along; i++) {
        r[d] = layer;
        if (side < 2) { r[u] = side === 0 ? ua - 1 : ua + w; r[v] = va + i; }
        else { r[v] = side === 2 ? va - 1 : va + h; r[u] = ua + i; }
        total++;
        const filled = glassPass ? glassAt(r[0], r[1], r[2]) || opaqueAt(r[0], r[1], r[2]) : opaqueAt(r[0], r[1], r[2]);
        if (!filled) open++;
      }
      return open * 2 > total;
    }

    function emitQuad(d, s, u, v, layer, ua, va, w, h, keyValue) {
      const entry = entries[keyValue & 0xffff];
      const ao = (keyValue >>> 16) & 0xff;
      const plane = (s > 0 ? layer + 1 : layer) * VOXEL;
      const base = positions.length / 3;
      const n = [0, 0, 0]; n[d] = s;
      let edges = 0;
      for (let side = 0; side < 4; side++) if (convex(d, s, u, v, layer, ua, va, w, h, side)) edges |= 1 << side;
      for (let corner = 0; corner < 4; corner++) {
        const cu = corner & 1, cv = (corner >> 1) & 1;
        const pos = [0, 0, 0];
        pos[d] = plane + grid[d] - pivot[d];
        pos[u] = (ua + cu * w) * VOXEL + grid[u] - pivot[u];
        pos[v] = (va + cv * h) * VOXEL + grid[v] - pivot[v];
        positions.push(pos[0], pos[1], pos[2]);
        normals.push(n[0], n[1], n[2]);
        const shade = glassPass ? 1 : AO_LEVELS[(ao >> (corner * 2)) & 3];
        colors.push(entry.color[0] * shade, entry.color[1] * shade, entry.color[2] * shade);
        pal.push(entry.rough, entry.metal, entry.emissive);
        lip.push(cu * w * VOXEL, cv * h * VOXEL, w * VOXEL, h * VOXEL);
        edge.push(edges);
      }
      const a0 = (ao) & 3, a1 = (ao >> 2) & 3, a2 = (ao >> 4) & 3, a3 = (ao >> 6) & 3;
      // Flip the diagonal toward the brighter pair so AO gradients stay symmetric.
      let tris = a0 + a3 > a1 + a2
        ? [base, base + 1, base + 3, base, base + 3, base + 2]
        : [base, base + 1, base + 2, base + 1, base + 3, base + 2];
      // Orient outward: compare the first triangle's winding to the normal.
      const at = i => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
      const [p0, p1, p2] = [at(tris[0]), at(tris[1]), at(tris[2])];
      const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
      const cross = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      if (cross[0] * n[0] + cross[1] * n[1] + cross[2] * n[2] < 0) tris = [tris[0], tris[2], tris[1], tris[3], tris[5], tris[4]];
      indices.push(...tris);
    }

    if (useSkin) {
      if (quads.length) emitSkin(quads);
      else countMoved(lat);
      recordSkinStats(lat);
    }

    // Skinned faces: one quad per voxel face over the displaced lattice. Normals average the incident skin quads
    // within the crease angle (hard edges stay split); hard convex edges keep the material's lip, soft convex
    // vertices get a small colour lift instead (rounded edges would otherwise lose the lip and read darker).
    function emitSkin(quads) {
      const spec = lat.spec;
      const edgesList = [];
      for (const quad of quads) {
        const [a, b, c, d2] = quad.ids;
        edgesList.push(a, b, b, d2, d2, c, c, a);
      }
      relaxLattice(lat, edgesList);
      countMoved(lat);
      const { px, py, pz } = lat;
      // Quad normals from the displaced corners (area weighted), oriented along the face axis.
      const qn = new Float32Array(quads.length * 4);
      quads.forEach((quad, qi) => {
        const [i00, i10, i01, i11] = quad.ids;
        const dgx = px[i11] - px[i00], dgy = py[i11] - py[i00], dgz = pz[i11] - pz[i00];
        const ex = px[i01] - px[i10], ey = py[i01] - py[i10], ez = pz[i01] - pz[i10];
        let nx = dgy * ez - dgz * ey, ny = dgz * ex - dgx * ez, nz = dgx * ey - dgy * ex;
        const axis = (quad.d === 0 ? nx : quad.d === 1 ? ny : nz) * quad.s;
        if (axis < 0) { nx = -nx; ny = -ny; nz = -nz; }
        const len = Math.hypot(nx, ny, nz) || 1;
        qn[qi * 4] = nx / len; qn[qi * 4 + 1] = ny / len; qn[qi * 4 + 2] = nz / len; qn[qi * 4 + 3] = len;
      });
      // Incident quads per vertex (CSR).
      const n = lat.count;
      const start = new Int32Array(n + 1);
      for (const quad of quads) for (const id of quad.ids) start[id + 1]++;
      for (let i = 0; i < n; i++) start[i + 1] += start[i];
      const fill = start.slice(0, n), incident = new Int32Array(start[n]);
      quads.forEach((quad, qi) => { for (const id of quad.ids) incident[fill[id]++] = qi; });
      const cosCrease = Math.cos(spec.crease * Math.PI / 180);
      // Hard vertices: two incident skin quads meet beyond the crease angle (a real edge, not a smoothed step).
      const hard = new Uint8Array(n);
      for (let id = 0; id < n; id++) {
        for (let k = start[id]; k < start[id + 1] && !hard[id]; k++) for (let m = k + 1; m < start[id + 1]; m++) {
          const a = incident[k] * 4, b = incident[m] * 4;
          if (qn[a] * qn[b] + qn[a + 1] * qn[b + 1] + qn[a + 2] * qn[b + 2] < cosCrease) { hard[id] = 1; break; }
        }
      }
      // Soft convexity: mean slope of the quad edges away from the vertex normal (0 on a plane or a smoothed
      // stair, positive on a rounded convex edge). Hard vertices keep the lip instead.
      const lift = new Float32Array(n);
      if (spec.softLip > 0) {
        const vn = new Float32Array(n * 3), slope = new Float32Array(n), links = new Float32Array(n);
        for (let id = 0; id < n; id++) {
          let nx = 0, ny = 0, nz = 0;
          for (let k = start[id]; k < start[id + 1]; k++) { const a = incident[k] * 4; nx += qn[a]; ny += qn[a + 1]; nz += qn[a + 2]; }
          const nl = Math.hypot(nx, ny, nz) || 1;
          vn[id * 3] = nx / nl; vn[id * 3 + 1] = ny / nl; vn[id * 3 + 2] = nz / nl;
        }
        for (let e = 0; e < edgesList.length; e += 2) {
          const a = edgesList[e], b = edgesList[e + 1];
          const ex = px[b] - px[a], ey = py[b] - py[a], ez = pz[b] - pz[a];
          const len = Math.hypot(ex, ey, ez) || 1;
          slope[a] += (vn[a * 3] * ex + vn[a * 3 + 1] * ey + vn[a * 3 + 2] * ez) / len; links[a]++;
          slope[b] -= (vn[b * 3] * ex + vn[b * 3 + 1] * ey + vn[b * 3 + 2] * ez) / len; links[b]++;
        }
        for (let id = 0; id < n; id++) {
          if (hard[id] || lat.flat[id] || !links[id]) continue;
          const convexity = Math.max(0, Math.min(1, -slope[id] / links[id] / 0.25));
          lift[id] = spec.softLip * convexity;
        }
      }
      const ox = min[0] * VOXEL + grid[0] - pivot[0], oy = min[1] * VOXEL + grid[1] - pivot[1], oz = min[2] * VOXEL + grid[2] - pivot[2];
      for (let qi = 0; qi < quads.length; qi++) {
        const quad = quads[qi], entry = entries[quad.entry];
        const base = positions.length / 3;
        const mx = qn[qi * 4], my = qn[qi * 4 + 1], mz = qn[qi * 4 + 2];
        let edgeMask = 0;
        if (spec.lip) for (let side = 0; side < 4; side++) {
          const [c0, c1] = SIDE_CORNERS[side];
          if (hard[quad.ids[c0]] && hard[quad.ids[c1]] && convex(quad.d, quad.s, quad.u, quad.v, quad.layer, quad.ua, quad.va, 1, 1, side)) edgeMask |= 1 << side;
        }
        for (let corner = 0; corner < 4; corner++) {
          const id = quad.ids[corner];
          let nx = 0, ny = 0, nz = 0;
          if (lat.flat[id]) {
            // Inside a plate: the plate's own normal, so the skin shades seamlessly into the merged plate quads.
            if (quad.d === 0) nx = quad.s; else if (quad.d === 1) ny = quad.s; else nz = quad.s;
          } else for (let k = start[id]; k < start[id + 1]; k++) {
            const o = incident[k] * 4;
            if (qn[o] * mx + qn[o + 1] * my + qn[o + 2] * mz >= cosCrease) { nx += qn[o] * qn[o + 3]; ny += qn[o + 1] * qn[o + 3]; nz += qn[o + 2] * qn[o + 3]; }
          }
          const nl = Math.hypot(nx, ny, nz) || 1;
          positions.push(ox + px[id] * VOXEL, oy + py[id] * VOXEL, oz + pz[id] * VOXEL);
          normals.push(nx / nl, ny / nl, nz / nl);
          const shade = AO_LEVELS[(quad.ao >> (corner * 2)) & 3] * (1 + lift[id]);
          colors.push(entry.color[0] * shade, entry.color[1] * shade, entry.color[2] * shade);
          pal.push(entry.rough, entry.metal, entry.emissive);
          lip.push((corner & 1) * VOXEL, ((corner >> 1) & 1) * VOXEL, VOXEL, VOXEL);
          edge.push(edgeMask);
        }
        const ao = quad.ao;
        const a0 = ao & 3, a1 = (ao >> 2) & 3, a2 = (ao >> 4) & 3, a3 = (ao >> 6) & 3;
        let tris = a0 + a3 > a1 + a2
          ? [base, base + 1, base + 3, base, base + 3, base + 2]
          : [base, base + 1, base + 2, base + 1, base + 3, base + 2];
        // Orient outward against the quad normal.
        const i0 = tris[0] * 3, i1 = tris[1] * 3, i2 = tris[2] * 3;
        const e1x = positions[i1] - positions[i0], e1y = positions[i1 + 1] - positions[i0 + 1], e1z = positions[i1 + 2] - positions[i0 + 2];
        const e2x = positions[i2] - positions[i0], e2y = positions[i2 + 1] - positions[i0 + 1], e2z = positions[i2 + 2] - positions[i0 + 2];
        const cx = e1y * e2z - e1z * e2y, cy = e1z * e2x - e1x * e2z, cz = e1x * e2y - e1y * e2x;
        if (cx * mx + cy * my + cz * mz < 0) tris = [tris[0], tris[2], tris[1], tris[3], tris[5], tris[4]];
        indices.push(...tris);
      }
    }

    if (!indices.length) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('aPal', new THREE.Float32BufferAttribute(pal, 3));
    geometry.setAttribute('aLip', new THREE.Float32BufferAttribute(lip, 4));
    geometry.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1));
    geometry.setIndex(positions.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(indices, 1) : new THREE.Uint16BufferAttribute(indices, 1));
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    geometry.userData.triangles = indices.length / 3;
    geometry.userData.vehicleVoxel = true;
    if (useSkin) geometry.userData.skin = lat.spec.mode;
    return geometry;
  };

  // Most parts have no glass: their second sweep over the whole grid would find nothing.
  const opaque = build(false), glass = hasGlass ? build(true) : null;
  return { opaque, glass, triangles: (opaque?.userData.triangles || 0) + (glass?.userData.triangles || 0) };
}
