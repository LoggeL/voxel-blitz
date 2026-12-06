// Round geometry for voxel vehicle parts (less-blocky vehicles, plan D9): lathe, torus, tube,
// rounded-bend sweep, bevelled prism and box, sphere and disc primitives generated at build time
// from a few parameters, in the hull frame (metres), with the vertex layout the voxel mesher emits
// (position, normal, colour with baked AO, aPal, aLip, aEdge). They share the vehicle material,
// break-away tags (`tag`), wreck/fragment variants and the pivot of the part they belong to and
// merge with its voxels into one draw call (assemble.js). No shader or program-key change.
// Segment counts (`seg`, `rings`, `tube`, `sides`) are scaled by the geometry profile's detail at
// mesh time (`segmentFactor`, LOW = 0.6), so one blueprint serves every tier.
// Ported from the VMIX study (round.js); `sweep`, `disc` and the wheel dish come from VMESH.
import * as THREE from '../../vendor/three.module.js';

const TAU = Math.PI * 2;
const AXIS_INDEX = Object.freeze({ x: 0, y: 1, z: 2 });
const planeAxes = a => [(a + 1) % 3, (a + 2) % 3];

const newArrays = () => ({ positions: [], normals: [], colors: [], pal: [], lip: [], edge: [], indices: [] });

/** Scaled segment count: `n` times the profile factor, never below `min`. */
const segs = (ctx, n, min) => (ctx.factor === 1 ? Math.max(min, n) : Math.max(min, Math.round(n * ctx.factor)));

/** Emit one triangle (outward-wound against its vertex normals); degenerate triangles are dropped. */
function pushTri(ctx, p, n, entry, ao) {
  const e1x = p[1][0] - p[0][0], e1y = p[1][1] - p[0][1], e1z = p[1][2] - p[0][2];
  const e2x = p[2][0] - p[0][0], e2y = p[2][1] - p[0][1], e2z = p[2][2] - p[0][2];
  const gx = e1y * e2z - e1z * e2y, gy = e1z * e2x - e1x * e2z, gz = e1x * e2y - e1y * e2x;
  if (gx * gx + gy * gy + gz * gz < 1e-14) return;
  const sx = n[0][0] + n[1][0] + n[2][0], sy = n[0][1] + n[1][1] + n[2][1], sz = n[0][2] + n[1][2] + n[2][2];
  const order = gx * sx + gy * sy + gz * sz < 0 ? [0, 2, 1] : [0, 1, 2];
  const out = entry.glass ? ctx.glass : ctx.opaque;
  const base = out.positions.length / 3;
  for (const i of order) {
    out.positions.push(p[i][0] - ctx.pivot[0], p[i][1] - ctx.pivot[1], p[i][2] - ctx.pivot[2]);
    out.normals.push(n[i][0], n[i][1], n[i][2]);
    const shade = entry.glass ? 1 : ao[i];
    out.colors.push(entry.color[0] * shade, entry.color[1] * shade, entry.color[2] * shade);
    out.pal.push(entry.rough, entry.metal, entry.emissive);
    out.lip.push(0, 0, 0, 0);
    out.edge.push(0);
  }
  out.indices.push(base, base + 1, base + 2);
}

/** Signed area normal of a triangle (zero for a degenerate one). */
function triNormal(a, b, c) {
  const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2], e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
  return [e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x];
}

/** Quad p = 00 10 01 11 (step a, step b): four shared vertices, two triangles; a collapsed triangle is dropped. */
function pushQuad(ctx, p, n, material, ao = [1, 1, 1, 1]) {
  const entry = ctx.resolve(material, (p[0][0] + p[1][0] + p[2][0] + p[3][0]) / 4, (p[0][1] + p[1][1] + p[2][1] + p[3][1]) / 4, (p[0][2] + p[1][2] + p[2][2] + p[3][2]) / 4);
  const tris = [[0, 1, 3], [0, 3, 2]].filter(([a, b, c]) => { const g = triNormal(p[a], p[b], p[c]); return g[0] * g[0] + g[1] * g[1] + g[2] * g[2] >= 1e-14; });
  if (!tris.length) return;
  const out = entry.glass ? ctx.glass : ctx.opaque;
  const base = out.positions.length / 3;
  for (let i = 0; i < 4; i++) {
    out.positions.push(p[i][0] - ctx.pivot[0], p[i][1] - ctx.pivot[1], p[i][2] - ctx.pivot[2]);
    out.normals.push(n[i][0], n[i][1], n[i][2]);
    const shade = entry.glass ? 1 : ao[i];
    out.colors.push(entry.color[0] * shade, entry.color[1] * shade, entry.color[2] * shade);
    out.pal.push(entry.rough, entry.metal, entry.emissive);
    out.lip.push(0, 0, 0, 0);
    out.edge.push(0);
  }
  for (const [a, b, c] of tris) {
    const g = triNormal(p[a], p[b], p[c]);
    const s = [n[a][0] + n[b][0] + n[c][0], n[a][1] + n[b][1] + n[c][1], n[a][2] + n[b][2] + n[c][2]];
    if (g[0] * s[0] + g[1] * s[1] + g[2] * s[2] < 0) out.indices.push(base + a, base + c, base + b);
    else out.indices.push(base + a, base + b, base + c);
  }
}

const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/**
 * Surface of revolution: profile = [[t, r, ao?, material?], ...] along `axis` (`dir` ±1) from `at`;
 * the material of a point colours the segment that starts there. `from`/`to` limit the sweep angle.
 */
function buildLathe(item, ctx) {
  const { at, axis = 'z', dir = 1, seg = 14, material, from = 0, to = TAU, crease = 0.55 } = item;
  const profile = item.torus ? torusProfile(item.torus, segs(ctx, item.torus.tube, 4)) : item.sphere ? sphereProfile(item.sphere, segs(ctx, item.sphere.rings, 3)) : item.profile;
  const a = AXIS_INDEX[axis], [u, v] = planeAxes(a);
  const n = profile.length;
  const steps = segs(ctx, seg, 4);
  const segN = [];
  for (let j = 0; j < n - 1; j++) {
    const dt = profile[j + 1][0] - profile[j][0], dr = profile[j + 1][1] - profile[j][1], len = Math.hypot(dt, dr) || 1;
    segN.push([-dr / len, dt / len]);
  }
  const vertexNormal = (j, end) => {
    const own = segN[j], nb = segN[end === 0 ? j - 1 : j + 1];
    if (!nb || own[0] * nb[0] + own[1] * nb[1] < crease) return own;
    const m = [own[0] + nb[0], own[1] + nb[1]], l = Math.hypot(m[0], m[1]) || 1;
    return [m[0] / l, m[1] / l];
  };
  const point = (t, r, phi) => {
    const p = [at[0], at[1], at[2]];
    p[a] += dir * t; p[u] += Math.cos(phi) * r; p[v] += Math.sin(phi) * r;
    return p;
  };
  const normal = (nt, nr, phi) => {
    const out = [0, 0, 0];
    out[a] = dir * nt; out[u] = Math.cos(phi) * nr; out[v] = Math.sin(phi) * nr;
    return out;
  };
  const full = Math.abs(to - from - TAU) < 1e-9;
  const angle = k => (full && k === steps ? from : from + (to - from) * k / steps);
  for (let j = 0; j < n - 1; j++) {
    const p0 = profile[j], p1 = profile[j + 1];
    if (p0[1] <= 1e-6 && p1[1] <= 1e-6) continue;
    const n0 = vertexNormal(j, 0), n1 = vertexNormal(j, 1);
    const mat = p0[3] || material;
    const ao0 = p0[2] ?? 1, ao1 = p1[2] ?? 1;
    for (let k = 0; k < steps; k++) {
      const f0 = angle(k), f1 = angle(k + 1);
      pushQuad(ctx,
        [point(p0[0], p0[1], f0), point(p0[0], p0[1], f1), point(p1[0], p1[1], f0), point(p1[0], p1[1], f1)],
        [normal(n0[0], n0[1], f0), normal(n0[0], n0[1], f1), normal(n1[0], n1[1], f0), normal(n1[0], n1[1], f1)],
        mat, [ao0, ao0, ao1, ao1]);
    }
  }
}

/** A circle profile as a lathe (tyres, rings, handwheels): centre radius R, tube radius r. */
function torusProfile({ R, r, ao = null }, steps) {
  const profile = [];
  for (let i = 0; i <= steps; i++) {
    const th = TAU * (i === steps ? 0 : i / steps);
    const point = [r * Math.sin(th), R + r * Math.cos(th)];
    profile.push(ao != null ? [...point, ao] : point);
  }
  return profile;
}

/** Sphere (or a band of it between `from` and `to`, fractions of the radius along the axis). */
function sphereProfile({ r, from = -1, to = 1 }, rings) {
  const profile = [];
  const lo = Math.asin(Math.max(-1, from)), hi = Math.asin(Math.min(1, to));
  for (let i = 0; i <= rings; i++) {
    const th = lo + (hi - lo) * i / rings;
    // Exact poles (r = 0) close the surface.
    const radius = Math.abs(Math.abs(th) - Math.PI / 2) < 1e-9 ? 0 : r * Math.cos(th);
    profile.push([r * Math.sin(th), radius]);
  }
  return profile;
}

/** Polyline with rounded corners: each interior point becomes a quadratic arc of `steps` pieces. */
function bentPath(points, bend, steps = 4) {
  if (!bend || points.length < 3) return points.map(p => new THREE.Vector3(...p));
  const out = [new THREE.Vector3(...points[0])];
  for (let i = 1; i < points.length - 1; i++) {
    const p = new THREE.Vector3(...points[i]), a = new THREE.Vector3(...points[i - 1]), b = new THREE.Vector3(...points[i + 1]);
    const da = a.clone().sub(p), db = b.clone().sub(p);
    const r = Math.min(bend, da.length() * 0.45, db.length() * 0.45);
    const s = p.clone().add(da.normalize().multiplyScalar(r)), e = p.clone().add(db.normalize().multiplyScalar(r));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, w0 = (1 - t) * (1 - t), w1 = 2 * t * (1 - t), w2 = t * t;
      out.push(s.clone().multiplyScalar(w0).addScaledVector(p, w1).addScaledVector(e, w2));
    }
  }
  out.push(new THREE.Vector3(...points.at(-1)));
  // Drop coincident points (a bend radius clamped to zero) so tangents stay defined.
  return out.filter((p, i) => i === 0 || p.distanceToSquared(out[i - 1]) > 1e-12);
}

/** Rotation-minimising frames along a path; `across` pins the section's first axis for planar paths. */
function pathFrames(path, across = null) {
  const count = path.length;
  const tangents = path.map((p, i) => path[Math.min(count - 1, i + 1)].clone().sub(path[Math.max(0, i - 1)]).normalize());
  const frames = [];
  const pin = across ? new THREE.Vector3(...across) : null;
  let side = Math.abs(tangents[0].y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  for (let i = 0; i < count; i++) {
    const t = tangents[i];
    if (pin) side = pin.clone();
    side = side.clone().sub(t.clone().multiplyScalar(side.dot(t)));
    if (side.lengthSq() < 1e-12) side = Math.abs(t.y) < 0.9 ? new THREE.Vector3(0, 1, 0).sub(t.clone().multiplyScalar(t.y)) : new THREE.Vector3(1, 0, 0).sub(t.clone().multiplyScalar(t.x));
    side.normalize();
    frames.push([side, t.clone().cross(side).normalize()]);
  }
  return { tangents, frames };
}

/** Section points and normals (2-D) of a sweep: a circle, or a rectangle with rounded corners. */
function sweepSection({ round, w, h, r, sides, cornerSegs }) {
  const pts = [], nrm = [];
  if (round) {
    for (let i = 0; i < sides; i++) {
      const a = TAU * i / sides, c = Math.cos(a), s = Math.sin(a);
      pts.push([c * w / 2, s * h / 2]);
      const nx = c / (w / 2), ny = s / (h / 2), l = Math.hypot(nx, ny) || 1;
      nrm.push([nx / l, ny / l]);
    }
    return { pts, nrm };
  }
  const rr = Math.max(0.001, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4));
  const corners = [[w / 2 - rr, h / 2 - rr, 0], [-w / 2 + rr, h / 2 - rr, Math.PI / 2], [-w / 2 + rr, -h / 2 + rr, Math.PI], [w / 2 - rr, -h / 2 + rr, Math.PI * 1.5]];
  for (const [cx, cy, a0] of corners) for (let k = 0; k <= cornerSegs; k++) {
    const a = a0 + (Math.PI / 2) * k / cornerSegs, c = Math.cos(a), s = Math.sin(a);
    pts.push([cx + c * rr, cy + s * rr]); nrm.push([c, s]);
  }
  return { pts, nrm };
}

/** Ring of a section placed on a path frame. */
function placeSection(path, frames, i, section, radiusScale = 1) {
  const [side, up] = frames[i], p = path[i];
  const out = [];
  for (let j = 0; j < section.pts.length; j++) {
    const [su, sv] = section.pts[j], [nu, nv] = section.nrm[j];
    out.push({
      p: [p.x + (side.x * su + up.x * sv) * radiusScale, p.y + (side.y * su + up.y * sv) * radiusScale, p.z + (side.z * su + up.z * sv) * radiusScale],
      n: norm([side.x * nu + up.x * nv, side.y * nu + up.y * nv, side.z * nu + up.z * nv]),
    });
  }
  return out;
}

/** Skin between consecutive rings plus flat end caps (fans from the path end points). */
function emitRings(ctx, path, tangents, rings, material, caps) {
  const count = rings.length, m = rings[0].length;
  for (let i = 0; i < count - 1; i++) for (let j = 0; j < m; j++) {
    const k = (j + 1) % m;
    const q = [rings[i][j], rings[i][k], rings[i + 1][j], rings[i + 1][k]];
    pushQuad(ctx, q.map(x => x.p), q.map(x => x.n), material);
  }
  for (const [i, sign, on] of [[0, -1, caps[0]], [count - 1, 1, caps[1]]]) {
    if (!on) continue;
    const t = tangents[i], n = [t.x * sign, t.y * sign, t.z * sign];
    const centre = [path[i].x, path[i].y, path[i].z];
    const entry = ctx.resolve(material, ...centre);
    for (let j = 0; j < m; j++) pushTri(ctx, [centre, rings[i][j].p, rings[i][(j + 1) % m].p], [n, n, n], entry, [1, 1, 1]);
  }
}

/** Round bar along a polyline; `r` or [r0, r1] tapers; `bend` rounds the corners. */
function buildTube(item, ctx) {
  const { points, r = 0.05, seg = 6, material, caps = true, bend = 0 } = item;
  const path = bentPath(points, bend, segs(ctx, 4, 2));
  if (path.length < 2) return;
  const sides = segs(ctx, seg, 3);
  const { tangents, frames } = pathFrames(path);
  const total = path.reduce((sum, p, i) => sum + (i ? p.distanceTo(path[i - 1]) : 0), 0) || 1;
  const section = sweepSection({ round: true, w: 2, h: 2, sides });
  let walked = 0;
  const rings = path.map((p, i) => {
    if (i) walked += p.distanceTo(path[i - 1]);
    const radius = Array.isArray(r) ? r[0] + (r[1] - r[0]) * walked / total : r;
    return placeSection(path, frames, i, section, radius);
  });
  const capFlags = Array.isArray(caps) ? caps : [caps, caps];
  emitRings(ctx, path, tangents, rings, material, capFlags);
}

/**
 * Sweep (VMESH): a round (`round: true`, `sides`) or rounded-rectangle (`w` x `h`, corner radius `r`,
 * `segs` per corner) section along a polyline whose interior corners bend with radius `bend`.
 * `across` fixes the section's width axis for planar paths (arches, hoops, roll bars).
 */
function buildSweep(item, ctx) {
  const { points, w = 0.08, h = w, r = 0.03, round = false, sides = item.seg ?? 8, bend = 0.12, across = null, caps = [true, true], segs: cornerSegs = 2, material } = item;
  const path = bentPath(points, bend, segs(ctx, 4, 2));
  if (path.length < 2) return;
  const { tangents, frames } = pathFrames(path, across);
  const section = sweepSection({ round, w, h, r, sides: segs(ctx, sides, 3), cornerSegs: segs(ctx, cornerSegs, 1) });
  const rings = path.map((p, i) => placeSection(path, frames, i, section));
  emitRings(ctx, path, tangents, rings, material, Array.isArray(caps) ? caps : [caps, caps]);
}

/** Convex (or centroid-star-shaped) polygon extruded along `axis` over `range`, optionally chamfered at its ends: flat shaded. */
function buildPrism(item, ctx) {
  const { polygon, axis = 'y', range, bevel = 0, bevelEnds = [true, true], material } = item;
  const a = AXIS_INDEX[axis], [u, v] = planeAxes(a);
  const cu = polygon.reduce((s, p) => s + p[0], 0) / polygon.length, cv = polygon.reduce((s, p) => s + p[1], 0) / polygon.length;
  const at = (pu, pv, t) => { const p = [0, 0, 0]; p[a] = t; p[u] = pu; p[v] = pv; return p; };
  const inset = (p, d) => {
    const dx = cu - p[0], dy = cv - p[1], l = Math.hypot(dx, dy) || 1, m = Math.min(d, l * 0.45);
    return [p[0] + dx / l * m, p[1] + dy / l * m];
  };
  const [t0, t1] = range, b0 = bevelEnds[0] ? Math.min(bevel, (t1 - t0) * 0.4) : 0, b1 = bevelEnds[1] ? Math.min(bevel, (t1 - t0) * 0.4) : 0;
  const sections = [];
  if (b0 > 0) sections.push({ d: b0, t: t0 });
  sections.push({ d: 0, t: t0 + b0 }, { d: 0, t: t1 - b1 });
  if (b1 > 0) sections.push({ d: b1, t: t1 });
  const rings = sections.map(s => polygon.map(p => { const q = s.d > 0 ? inset(p, s.d) : p; return at(q[0], q[1], s.t); }));
  const centroid = t => at(cu, cv, t);
  const faceNormal = (p0, p1, p2, c) => {
    const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    let n = norm([e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]);
    const mid = [(p0[0] + p1[0] + p2[0]) / 3 - c[0], (p0[1] + p1[1] + p2[1]) / 3 - c[1], (p0[2] + p1[2] + p2[2]) / 3 - c[2]];
    if (n[0] * mid[0] + n[1] * mid[1] + n[2] * mid[2] < 0) n = [-n[0], -n[1], -n[2]];
    return n;
  };
  for (let s = 0; s < rings.length - 1; s++) {
    const lo = rings[s], hi = rings[s + 1];
    for (let i = 0; i < polygon.length; i++) {
      const j = (i + 1) % polygon.length;
      const q = [lo[i], lo[j], hi[i], hi[j]];
      const c = centroid((sections[s].t + sections[s + 1].t) / 2);
      const n = faceNormal(q[0], q[1], q[2], c);
      pushQuad(ctx, q, [n, n, n, n], material);
    }
  }
  for (const [ring, sign, t] of [[rings[0], -1, sections[0].t], [rings.at(-1), 1, sections.at(-1).t]]) {
    const n = [0, 0, 0]; n[a] = sign;
    const c = centroid(t), entry = ctx.resolve(material, c[0], c[1], c[2]);
    for (let i = 0; i < ring.length; i++) pushTri(ctx, [c, ring[i], ring[(i + 1) % ring.length]], [n, n, n], entry, [1, 1, 1]);
  }
}

/** Flat disc (lens, hub cap) facing `normal`, radius `r`; `inner` > 0 makes it a ring. One-sided. */
function buildDisc(item, ctx) {
  const { at, normal = [0, 0, -1], r, inner = 0, seg = 20, material, ao = 1 } = item;
  const n = norm(normal);
  let s = [-n[2], 0, n[0]]; // n x (0, 1, 0)
  if (Math.hypot(...s) < 1e-3) s = [0, n[2], -n[1]]; // n x (1, 0, 0)
  s = norm(s);
  const t = [n[1] * s[2] - n[2] * s[1], n[2] * s[0] - n[0] * s[2], n[0] * s[1] - n[1] * s[0]];
  const steps = segs(ctx, seg, 6);
  const ring = (radius, k) => {
    const a = k === steps ? 0 : TAU * k / steps, c = Math.cos(a) * radius, d = Math.sin(a) * radius;
    return [at[0] + s[0] * c + t[0] * d, at[1] + s[1] * c + t[1] * d, at[2] + s[2] * c + t[2] * d];
  };
  if (inner > 0) {
    for (let k = 0; k < steps; k++) pushQuad(ctx, [ring(inner, k), ring(inner, k + 1), ring(r, k), ring(r, k + 1)], [n, n, n, n], material, [ao, ao, ao, ao]);
    return;
  }
  const entry = ctx.resolve(material, at[0], at[1], at[2]);
  for (let k = 0; k < steps; k++) pushTri(ctx, [at, ring(r, k), ring(r, k + 1)], [n, n, n], entry, [ao, ao, ao]);
}

const BUILDERS = { lathe: buildLathe, tube: buildTube, sweep: buildSweep, prism: buildPrism, disc: buildDisc };

/**
 * A part's round primitives (`part.rounds`). Specs are plain objects in hull metres; `tag` marks
 * break-away pieces like voxel tags, `seg` is the base segment count (scaled by the profile).
 */
export class RoundSet {
  constructor() { this.items = []; }
  get size() { return this.items.length; }
  add(kind, spec) { this.items.push(Object.freeze({ kind, ...spec })); return this; }
  tags() { return [...new Set(this.items.map(item => item.tag).filter(Boolean))]; }

  /** Surface of revolution about `axis` through `at`: `profile` = [[t, r, ao?, material?], ...]. */
  lathe(spec) { return this.add('lathe', spec); }
  /** Ring (tyre, handwheel, rim lip): major radius R, minor radius r; `tube` = steps round the minor circle. */
  torus({ at, axis = 'x', R, r, seg = 16, tube = 8, material, tag = null, ao = null }) {
    return this.add('lathe', { at, axis, torus: { R, r, tube, ao }, seg, material, tag, crease: 0 });
  }
  /** Round bar along a polyline (whips, pipes, struts); `r` or [r0, r1] tapers; `bend` rounds the corners. */
  tube(spec) { return this.add('tube', spec); }
  /** Rounded-bend sweep with a round or rounded-rectangle section (roll bars, arches, rails). */
  sweep(spec) { return this.add('sweep', spec); }
  /** Flat-shaded extruded polygon with optional chamfered ends (blades, fins, plates). Polygon in the two other axes: x→(y,z), y→(z,x), z→(x,y). */
  prism(spec) { return this.add('prism', spec); }
  /** Axis-aligned box with chamfered long edges and ends (`bevel` metres). */
  box({ min, max, bevel = 0.04, axis = 'y', material, tag = null }) {
    const a = AXIS_INDEX[axis], [u, v] = planeAxes(a);
    const c = Math.min(bevel, (max[u] - min[u]) * 0.3, (max[v] - min[v]) * 0.3);
    const polygon = c > 0
      ? [[min[u] + c, min[v]], [max[u] - c, min[v]], [max[u], min[v] + c], [max[u], max[v] - c], [max[u] - c, max[v]], [min[u] + c, max[v]], [min[u], max[v] - c], [min[u], min[v] + c]]
      : [[min[u], min[v]], [max[u], min[v]], [max[u], max[v]], [min[u], max[v]]];
    return this.prism({ polygon, axis, range: [min[a], max[a]], bevel, material, tag });
  }
  /** Sphere, or the band between `from` and `to` (fractions of r along +axis; a dome is from 0). */
  sphere({ at, r, axis = 'y', seg = 14, rings = 8, from = -1, to = 1, material, tag = null }) {
    return this.add('lathe', { at, axis, sphere: { r, rings, from, to }, seg, material, tag, crease: 0 });
  }
  /** Flat one-sided disc or ring (`inner`) facing `normal` (lenses, hub caps, gauge faces). */
  disc(spec) { return this.add('disc', spec); }

  /**
   * Build opaque and glass vertex arrays about `pivot`; `include(tag)` filters like the voxel mesher,
   * `segmentFactor` scales every segment count (geometry profile detail).
   */
  mesh(resolve, { include = null, pivot = [0, 0, 0], segmentFactor = 1 } = {}) {
    const ctx = { resolve, pivot, factor: segmentFactor, opaque: newArrays(), glass: newArrays() };
    for (const item of this.items) {
      if (include && !include(item.tag ?? null)) continue;
      BUILDERS[item.kind](item, ctx);
    }
    return { opaque: ctx.opaque.indices.length ? ctx.opaque : null, glass: ctx.glass.indices.length ? ctx.glass : null };
  }
}

/** Vertex arrays as a BufferGeometry with the vehicle attribute layout. */
export function arraysToGeometry(arrays) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(arrays.positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(arrays.normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(arrays.colors, 3));
  geometry.setAttribute('aPal', new THREE.Float32BufferAttribute(arrays.pal, 3));
  geometry.setAttribute('aLip', new THREE.Float32BufferAttribute(arrays.lip, 4));
  geometry.setAttribute('aEdge', new THREE.Float32BufferAttribute(arrays.edge, 1));
  geometry.setIndex(arrays.positions.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(arrays.indices, 1) : new THREE.Uint16BufferAttribute(arrays.indices, 1));
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  geometry.userData.triangles = arrays.indices.length / 3;
  geometry.userData.vehicleVoxel = true;
  return geometry;
}

/**
 * Merge vehicle geometries into one (one draw call per part). `scale` shrinks a layer about the
 * part pivot (fine parts authored at 1/scale, like the wheels); aLip is a length in metres, so it
 * scales with the positions. Inputs are disposed; a single unscaled layer is returned as is.
 */
export function mergeVehicleGeometries(layers) {
  const live = layers.filter(layer => layer.geometry);
  if (!live.length) return null;
  if (live.length === 1 && (live[0].scale ?? 1) === 1) return live[0].geometry;
  const attributes = { position: 3, normal: 3, color: 3, aPal: 3, aLip: 4, aEdge: 1 };
  let vertices = 0, indices = 0;
  for (const { geometry } of live) { vertices += geometry.attributes.position.count; indices += geometry.index.count; }
  const arrays = Object.fromEntries(Object.entries(attributes).map(([name, size]) => [name, new Float32Array(vertices * size)]));
  const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  let vo = 0, io = 0, triangles = 0;
  for (const { geometry, scale = 1 } of live) {
    for (const [name, size] of Object.entries(attributes)) {
      const source = geometry.attributes[name].array, target = arrays[name], k = name === 'position' || name === 'aLip' ? scale : 1;
      for (let i = 0; i < source.length; i++) target[vo * size + i] = source[i] * k;
    }
    for (let i = 0; i < geometry.index.count; i++) index[io + i] = geometry.index.array[i] + vo;
    vo += geometry.attributes.position.count; io += geometry.index.count;
    triangles += geometry.userData.triangles || geometry.index.count / 3;
    geometry.dispose();
  }
  const merged = new THREE.BufferGeometry();
  for (const [name, size] of Object.entries(attributes)) merged.setAttribute(name, new THREE.BufferAttribute(arrays[name], size));
  merged.setIndex(new THREE.BufferAttribute(index, 1));
  merged.computeBoundingBox(); merged.computeBoundingSphere();
  merged.userData.triangles = triangles;
  merged.userData.vehicleVoxel = true;
  return merged;
}
