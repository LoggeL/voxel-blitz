// Lattice parts: the one list that thin steelwork (bridge arch, head frame, water tower legs, gantries, wheels, ropes,
// rails, platforms) is authored from, so its collision twin and its drawn picture can never drift apart (plan
// D2/D3, package R3: _meta/bldg-study/plan.md). Pure data and maths, no three.js: the server, the generators, node
// tools and the client import it.
//
//   writeParts(pass, parts)   the TWIN: carves the solid cells under the parts into shapes (0.25 m sub-voxels) through
//                             the Conquest shape pass (replace-only: pass.get / pass.solid / pass.put). Called by a
//                             site's shape file (shared/world/<map>-sites/shapes/<site>.js).
//   twinCells(world, parts)   the picture side's view of the twin: which cells hold it (and may be covered).
//   drawParts(b, parts)       the PICTURE: public/js/engine/mesh-pieces/lattice.js draws the same normalised parts as
//                             bars and tubes, clipped to the cells that hold the twin, and covers exactly those.
//
// Both read `normalizeParts(parts)` and `primitivesOf(part)`: the same snapped numbers, the same bars and tubes. A
// list is plain data (JSON-able). Coordinates are world metres. A part may be any of:
//
//   { kind: 'member' | 'brace', a, b, w, h, up, id }       a straight bar a -> b, section w x h metres (w across,
//                                                          h along `up`, default [0, 1, 0]); 'brace' is a member
//                                                          named for what it does (a diagonal web)
//   { kind: 'tube', a, b, r, id }                          a round bar (pipe, post, cable) of radius r
//   { kind: 'rope', a, b, r, sag, segments, id }           a tube polyline hanging `sag` m under the chord (default 0)
//   { kind: 'wheel', c, axis: 'x'|'y'|'z', R, r, spokes, spokeW, hubR, hubL, phase, id }
//                                                          rim (tube polygon of radius R, tube radius r), spokes,
//                                                          hub; `phase` in degrees
//   { kind: 'rail', path: [[x, y, z], ...], closed, rails: [heights], w, postEvery, postH, id }
//                                                          hand rails over a floor-level path, posts on it
//   { kind: 'platform', min: [x, y, z], max: [x, y, z], id }   an axis-aligned plate or box
//   { kind: 'revolve', axis: [x, z], y0, profile: [[r, y], ...], thickness, grain, section, id }
//                                                          a body of revolution about the vertical axis: `profile`
//                                                          is the outline (radius, height above y0, y ascending);
//                                                          thickness 0 = solid, > 0 = a shell of that thickness
//                                                          hugging the outline from inside; `section` 'round'
//                                                          (default) or 'square' (r is the half width: a square
//                                                          spire, a pyramid roof). The twin only: its picture is
//                                                          drawn by mesh-pieces/revolve.js. `grain` 1 (default) or
//                                                          2 (0.5 m blocks: fewer distinct shapes, but outside G1
//                                                          on wide shells)
//
// Every kind also takes `id` (block id, or an array: the cells a part may carve; the picture's material is the first
// unless `mat` says otherwise), `tone` (picture brightness, default 1), `group` (deviation group of the picture) and,
// for bars, `caps` (false drops the end caps; by default they are drawn and vanish where buried in another part).
//
// Quantisation, so that the twin repeats instead of using the shape budget up (docs/voxel-shapes.md, 600 distinct per
// map): endpoints, centres, radii and profile points snap to eighths of a metre, bar sections to quarters of a
// metre (min 0.25: a member is never thinner than one sub-voxel), tube radii to eighths (min 0.125; a tube is a prism
// of flats at that radius, 8 by default). A section side that lies along a world axis (a truss plane, a wheel's plane,
// an axis-aligned bar) sits on the 0.25 m grid, so its faces ARE sub-voxel faces. The angle of a bar is the one
// between its snapped ends (eighths of a metre): shapes repeat along a bar whose run is a few eighths per metre.
// The twin is the RASTER of the parts: a sub-voxel is solid when its centre lies inside a part, which keeps every
// exposed sub-voxel face within 0.125 m of the drawn surface (gate G1). The picture is drawn from the same snapped
// numbers, so it never strays from the collision by more than the 0.25 m staircase.
// writeParts reports the distinct shapes it adds; the Iron Bridge arch below adds about 150 (the map budget is 600):
// a site that needs fewer authors straighter runs (fewer different slopes), not looser shapes.
//
// The twin is REPLACE-ONLY like every pass brush: a part carves cells that are solid already (a block of its `id`
// list); it never writes into air. It adds matter to an empty cell grid (a cell becomes the union of the parts in it,
// in the cell's own material), so the voxel skeleton under a part decides where it can exist. Calls through one
// pass merge in a cell they share; draw lists that share cells in one drawParts call.

import { isSolidBlock } from './blocks.js';
import { createShape } from './voxel-shapes.js';

export const LATTICE_PARTS_VERSION = 1;
/** Sub-voxels per metre: the shape resolution the twin writes. */
export const SUB = 4;
/** Endpoints, centres, radii and profile points snap to this many metres. */
export const SNAP = 0.125;
/** Bar sections snap to this step, with the same minimum (one sub-voxel). */
export const SECTION_STEP = 0.25;
export const MIN_RADIUS = 0.125;
export const KINDS = Object.freeze(['member', 'brace', 'tube', 'rope', 'wheel', 'rail', 'platform', 'revolve']);

const EPS = 1e-9;
const CELL = SUB ** 3;

// ---------------------------------------------------------------- vectors

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = length(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** The frame of a bar a -> b, the way geometry.js beam() builds it: d along, s across (w), u up (h). */
export function barFrame(a, b, up = [0, 1, 0]) {
  const delta = sub(b, a), L = length(delta), d = mul(delta, 1 / L);
  let s = cross(up, d);
  if (length(s) < 1e-3) s = cross([1, 0, 0], d);
  s = norm(s);
  return { d, s, u: norm(cross(d, s)), L };
}

/** Distance of a point from the segment a -> b. */
function segmentDistance(p, a, b) {
  const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1)));
  return length(sub(p, add(a, mul(ab, t))));
}

// ---------------------------------------------------------------- normalisation

const snapTo = (v, step) => Math.round(v / step) * step + 0;
const fail = (what) => { throw new RangeError(`lattice part: ${what}`); };
const finite = (v, what) => { if (!Number.isFinite(v)) fail(`${what} must be a finite number`); return v; };
const point = (p, what) => {
  if (!Array.isArray(p) || p.length !== 3) fail(`${what} must be [x, y, z]`);
  return Object.freeze(p.map((v) => snapTo(finite(v, what), SNAP)));
};
const section = (v, what) => Math.max(SECTION_STEP, snapTo(finite(v, what), SECTION_STEP));
const radius = (v, what) => Math.max(MIN_RADIUS, snapTo(finite(v, what), SNAP));
const sameAs = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
const unit = (v, what) => {
  if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite) || !length(v)) fail(`${what} must be a direction [x, y, z]`);
  return Object.freeze(norm(v).map((c) => Math.round(c * 1e6) / 1e6 + 0));
};
const whole = (v, lo, hi, what) => {
  if (!Number.isInteger(v) || v < lo || v > hi) fail(`${what} must be an integer from ${lo} to ${hi}`);
  return v;
};

function common(part) {
  const list = [part.id ?? part.ids].flat();                          // `ids`: a normalised part read back (JSON)
  if (!list.length || !list.every((id) => Number.isInteger(id) && id > 0 && id < 256)) fail('id must be a block id (or a list of them)');
  const mat = part.mat ?? list[0];
  if (!Number.isInteger(mat) || mat <= 0 || mat >= 256) fail('mat must be a block id');
  const tone = finite(part.tone ?? 1, 'tone');
  return { ids: Object.freeze([...new Set(list)]), mat, tone, group: part.group === undefined ? '' : String(part.group) };
}

/**
 * A bar's numbers. An axis-aligned bar also puts its section on the 0.25 m grid (an even number of quarters centres on
 * a quarter line, an odd one on a sub-voxel's middle), so its faces meet the twin's sub-voxel faces exactly.
 */
function bar(part) {
  let a = point(part.a, 'a'), b = point(part.b, 'b');
  if (sameAs(a, b)) fail('a and b are the same point (after snapping)');
  const w = section(part.w ?? 0.5, 'w'), h = section(part.h ?? w, 'h'), up = unit(part.up ?? [0, 1, 0], 'up');
  const delta = sub(b, a), along = [0, 1, 2].filter((i) => delta[i] !== 0);
  if (along.length === 1) {
    const { s, u } = barFrame(a, b, up);
    a = [...a]; b = [...b];
    for (const i of [0, 1, 2]) {
      if (i === along[0]) continue;
      const thickness = Math.abs(s[i]) > 0.5 ? w : Math.abs(u[i]) > 0.5 ? h : 0;
      if (!thickness) continue;
      const odd = Math.round(thickness / SECTION_STEP) % 2 === 1;
      a[i] = b[i] = (odd ? Math.round((a[i] - SNAP) / SECTION_STEP) * SECTION_STEP + SNAP : Math.round(a[i] / SECTION_STEP) * SECTION_STEP) + 0;
    }
    a = Object.freeze(a); b = Object.freeze(b);
  }
  return { a, b, w, h, up, caps: part.caps == null ? null : !!part.caps };
}

/** One part in canonical form: snapped numbers, defaults filled, validated. Idempotent. */
export function normalizePart(part) {
  if (!part || typeof part !== 'object' || Array.isArray(part)) fail('a part is an object');
  const kind = part.kind;
  const base = common(part);
  switch (kind) {
    case 'member': case 'brace': return Object.freeze({ kind, ...bar(part), ...base });
    case 'tube': {
      const a = point(part.a, 'a'), b = point(part.b, 'b');
      if (sameAs(a, b)) fail('a and b are the same point (after snapping)');
      return Object.freeze({ kind, a, b, r: radius(part.r ?? 0.125, 'r'), sides: whole(part.sides ?? 8, 4, 16, 'sides'), ...base });
    }
    case 'rope': {
      const a = point(part.a, 'a'), b = point(part.b, 'b');
      if (sameAs(a, b)) fail('a and b are the same point (after snapping)');
      const sag = Math.max(0, snapTo(finite(part.sag ?? 0, 'sag'), SNAP));
      const segments = sag > 0 ? whole(part.segments ?? Math.max(2, Math.ceil(length(sub(b, a)) / 2)), 1, 64, 'segments')
        : 1;
      return Object.freeze({ kind, a, b, r: radius(part.r ?? 0.125, 'r'), sag, segments, sides: whole(part.sides ?? 6, 4, 16, 'sides'), ...base });
    }
    case 'wheel': {
      if (!['x', 'y', 'z'].includes(part.axis)) fail("wheel axis must be 'x', 'y' or 'z'");
      const R = snapTo(finite(part.R, 'R'), SNAP);
      if (R < 0.5) fail('wheel R must be at least 0.5');
      const hubR = radius(part.hubR ?? 0.375, 'hubR');
      if (hubR >= R) fail('wheel hubR must be smaller than R');
      // The spokes are one sub-voxel thick along the axis: the wheel's plane sits in the middle of a sub-voxel row.
      const c = [...point(part.c, 'c')], ai = 'xyz'.indexOf(part.axis);
      c[ai] = Math.round((c[ai] - SNAP) / SECTION_STEP) * SECTION_STEP + SNAP + 0;
      return Object.freeze({
        kind, c: Object.freeze(c), axis: part.axis, R, r: radius(part.r ?? 0.125, 'r'), spokes: whole(part.spokes ?? 8, 0, 24, 'spokes'),
        spokeW: section(part.spokeW ?? 0.25, 'spokeW'), hubR, hubL: Math.max(SECTION_STEP, snapTo(finite(part.hubL ?? 0.75, 'hubL'), SECTION_STEP)),
        phase: Math.round(finite(part.phase ?? 0, 'phase')), ...base,
      });
    }
    case 'rail': {
      if (!Array.isArray(part.path) || part.path.length < 2) fail('rail path needs two points or more');
      const path = Object.freeze(part.path.map((p) => point(p, 'path')));
      const rails = Object.freeze([...(part.rails ?? [0.5, 1])].map((h) => snapTo(finite(h, 'rails'), SNAP)).sort((x, y) => x - y));
      if (!rails.length || rails[0] <= 0) fail('rails are heights above the path');
      return Object.freeze({
        kind, path, closed: !!part.closed, rails, w: section(part.w ?? 0.25, 'w'),
        postEvery: Math.max(0.5, snapTo(finite(part.postEvery ?? 1, 'postEvery'), SECTION_STEP)),
        postH: snapTo(finite(part.postH ?? rails[rails.length - 1], 'postH'), SNAP), ...base,
      });
    }
    case 'platform': {
      const min = point(part.min, 'min'), max = point(part.max, 'max');
      for (let i = 0; i < 3; i++) if (max[i] - min[i] < SECTION_STEP) fail('platform extents must be at least 0.25 (min < max)');
      return Object.freeze({ kind, min, max, ...base });
    }
    case 'revolve': {
      if (!Array.isArray(part.axis) || part.axis.length !== 2) fail('revolve axis must be [x, z]');
      if (!Array.isArray(part.profile) || part.profile.length < 2) fail('revolve profile needs two points or more');
      const profile = Object.freeze(part.profile.map(([r, y]) => Object.freeze([
        Math.max(0, snapTo(finite(r, 'profile r'), SNAP)), snapTo(finite(y, 'profile y'), SNAP)])));
      for (let i = 1; i < profile.length; i++) if (profile[i][1] < profile[i - 1][1]) fail('revolve profile y must ascend');
      if (profile[profile.length - 1][1] === profile[0][1]) fail('revolve profile has no height');
      const widest = Math.max(...profile.map((p) => p[0]));
      const section = part.section ?? 'round';
      if (section !== 'round' && section !== 'square') fail("revolve section must be 'round' or 'square'");
      return Object.freeze({
        kind, axis: Object.freeze(part.axis.map((v) => snapTo(finite(v, 'axis'), SNAP))), y0: snapTo(finite(part.y0 ?? 0, 'y0'), SNAP), profile,
        thickness: Math.max(0, snapTo(finite(part.thickness ?? 0, 'thickness'), SECTION_STEP)),
        // grain 2 (0.5 m blocks) is opt-in only: on a wide shell it fails gate G1 (cooling tower: 24-39 % holes,
        // tools/mesh-pieces-revolve-test.mjs), so the default is the full 0.25 m raster whatever the width.
        grain: whole(part.grain ?? 1, 1, 2, 'grain'),
        // Only a square section is spelled out, so the canonical form (and partsHash) of round parts stays as it was.
        ...(section === 'square' ? { section } : {}), ...base,
      });
    }
    default: return fail(`unknown kind '${String(kind)}' (${KINDS.join(', ')})`);
  }
}

/** A list (arrays may nest) as canonical parts. */
export function normalizeParts(parts) {
  return [parts].flat(Infinity).map((part) => (Object.isFrozen(part) && part.ids ? part : normalizePart(part)));
}

// ---------------------------------------------------------------- primitives

/** FNV-1a of a string, 8 hex digits. */
export function hashString(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** A short fingerprint of a parts list (its canonical form). */
export function partsHash(parts) {
  return hashString(JSON.stringify(normalizeParts(parts)));
}

function bounds(points, pad = 0) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of points) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  return { lo: lo.map((v) => v - pad), hi: hi.map((v) => v + pad) };
}

/**
 * A section side that lies along a world axis the bar does not run along (a chord in a truss plane, a spoke of a
 * wheel, a rail bar) is put on the 0.25 m grid like an axis-aligned bar's: its faces meet the twin's sub-voxel faces
 * exactly instead of cutting through the middle of a row of sub-voxels.
 */
function alignSection(a, b, w, h, up) {
  const { s, u } = barFrame(a, b, up);
  let out = null;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) continue;
    const thickness = Math.abs(s[i]) > 1 - 1e-6 ? w : Math.abs(u[i]) > 1 - 1e-6 ? h : 0;
    if (!thickness) continue;
    const odd = Math.round(thickness / SECTION_STEP) % 2 === 1;
    const at = (odd ? Math.round((a[i] - SNAP) / SECTION_STEP) * SECTION_STEP + SNAP : Math.round(a[i] / SECTION_STEP) * SECTION_STEP) + 0;
    if (at === a[i]) continue;
    out ??= [[...a], [...b]];
    out[0][i] = out[1][i] = at;
  }
  return out ?? [a, b];
}

function barPrimitive(a0, b0, w, h, up, meta, caps = null) {
  const [a, b] = alignSection(a0, b0, w, h, up);
  const { d, s, u, L } = barFrame(a, b, up);
  const hw = w / 2, hh = h / 2;
  const corners = [];
  for (const end of [a, b]) for (const sx of [-1, 1]) for (const sy of [-1, 1]) corners.push(add(end, add(mul(s, sx * hw), mul(u, sy * hh))));
  return { type: 'bar', a, b, w, h, up, d, s, u, L, hw, hh, caps, thin: Math.min(w, h) < 0.5, reach: Math.hypot(hw, hh), box: bounds(corners), ...meta };
}

/**
 * A tube is a prism of `sides` flats at distance r from its axis (corners at r / cos(pi / sides)): the picture draws
 * exactly that prism and the twin rasterises it, so a round bar is never thinner in the collision than in the picture.
 */
function tubePrimitive(a, b, r, sides, meta) {
  const { d, s, u, L } = barFrame(a, b);
  const R = r / Math.cos(Math.PI / sides);
  const corners = Array.from({ length: sides }, (_, i) => {
    const t = i / sides * Math.PI * 2;
    return [Math.cos(t) * R, Math.sin(t) * R];
  });
  const flats = Array.from({ length: sides }, (_, i) => {
    const t = (i + 0.5) / sides * Math.PI * 2;
    return [Math.cos(t), Math.sin(t)];
  });
  return { type: 'tube', a, b, r, sides, d, s, u, L, corners, flats, thin: r < 0.25, reach: R, box: bounds([a, b], R), ...meta };
}

const snapPoint = (p) => p.map((v) => snapTo(v, SNAP));
const AXES = { x: [[0, 1, 0], [0, 0, 1], [1, 0, 0]], y: [[1, 0, 0], [0, 0, 1], [0, 1, 0]], z: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] };

/**
 * The bars and tubes (and the one revolve) a normalised part is made of: what both the twin rasterises and the
 * picture draws. `n` is the part's index in its list.
 */
export function primitivesOf(part, n = 0) {
  const meta = { ids: part.ids, mat: part.mat, tone: part.tone, group: part.group, n, kind: part.kind };
  switch (part.kind) {
    case 'member': case 'brace': return [barPrimitive(part.a, part.b, part.w, part.h, part.up, meta, part.caps)];
    case 'tube': return [tubePrimitive(part.a, part.b, part.r, part.sides, meta)];
    case 'rope': {
      const points = [];
      for (let i = 0; i <= part.segments; i++) {
        const t = i / part.segments, p = add(mul(part.a, 1 - t), mul(part.b, t));
        points.push(snapPoint([p[0], p[1] - part.sag * 4 * t * (1 - t), p[2]]));
      }
      const out = [];
      for (let i = 0; i < part.segments; i++) if (!sameAs(points[i], points[i + 1])) out.push(tubePrimitive(points[i], points[i + 1], part.r, part.sides, meta));
      return out;
    }
    case 'wheel': {
      const [e1, e2, axis] = AXES[part.axis];
      const at = (angle, rad) => snapPoint(add(part.c, add(mul(e1, Math.cos(angle) * rad), mul(e2, Math.sin(angle) * rad))));
      const phase = part.phase * Math.PI / 180;
      const segments = 4 * Math.max(2, Math.ceil(2 * Math.PI * part.R / 0.6 / 4));
      const out = [];
      for (let i = 0; i < segments; i++) {
        const p = at(phase + i / segments * Math.PI * 2, part.R), q = at(phase + (i + 1) / segments * Math.PI * 2, part.R);
        if (!sameAs(p, q)) out.push(tubePrimitive(p, q, part.r, 6, meta));
      }
      for (let i = 0; i < part.spokes; i++) {
        const angle = phase + i / part.spokes * Math.PI * 2;
        out.push(barPrimitive(at(angle, part.hubR), at(angle, part.R - part.r), part.spokeW, SECTION_STEP, axis, meta));
      }
      const half = mul(axis, part.hubL / 2);
      out.push(tubePrimitive(snapPoint(sub(part.c, half)), snapPoint(add(part.c, half)), part.hubR, 10, meta));
      return out;
    }
    case 'rail': {
      const path = part.closed ? [...part.path, part.path[0]] : part.path;
      const out = [];
      for (let i = 0; i + 1 < path.length; i++) {
        for (const h of part.rails) {
          const a = add(path[i], [0, h, 0]), b = add(path[i + 1], [0, h, 0]);
          if (!sameAs(a, b)) out.push(barPrimitive(a, b, part.w, part.w, [0, 1, 0], meta));
        }
      }
      const posts = new Map();
      path.forEach((p, i) => {
        posts.set(p.join(','), p);
        if (i + 1 >= path.length) return;
        const seg = sub(path[i + 1], p), len = length(seg);
        for (let k = 1; k * part.postEvery < len - 0.25; k++) {
          const q = snapPoint(add(p, mul(seg, k * part.postEvery / len)));
          posts.set(q.join(','), q);
        }
      });
      for (const p of posts.values()) {
        if (part.postH > 0) out.push(barPrimitive(p, add(p, [0, part.postH, 0]), part.w, part.w, [0, 0, 1], meta));
      }
      return out;
    }
    case 'platform': {
      const ext = sub(part.max, part.min), centre = mul(add(part.min, part.max), 0.5);
      const axis = ext[1] > ext[0] && ext[1] > ext[2] ? 1 : ext[0] >= ext[2] ? 0 : 2;
      const a = [...centre], b = [...centre];
      a[axis] = part.min[axis]; b[axis] = part.max[axis];
      const { s, u } = barFrame(a, b, [0, 1, 0]);
      return [barPrimitive(a, b, Math.abs(dot(ext, s)), Math.abs(dot(ext, u)), [0, 1, 0], meta)];
    }
    case 'revolve': {
      const ys = part.profile.map((p) => p[1]), widest = Math.max(...part.profile.map((p) => p[0]));
      return [{
        type: 'revolve', cx: part.axis[0], cz: part.axis[1], y0: part.y0, profile: part.profile, thickness: part.thickness, grain: part.grain,
        square: part.section === 'square',
        yMin: ys[0], yMax: ys[ys.length - 1], thin: part.thickness > 0 && part.thickness < 0.5, reach: 0,
        box: { lo: [part.axis[0] - widest, part.y0 + ys[0], part.axis[1] - widest], hi: [part.axis[0] + widest, part.y0 + ys[ys.length - 1], part.axis[1] + widest] },
        ...meta,
      }];
    }
    default: return fail(`unknown kind '${String(part.kind)}'`);
  }
}

// ---------------------------------------------------------------- the volume of a primitive

/** The radius of the revolve outline at height `y` (above y0): -1 outside its height; the wider one on a step. */
function outlineRadius(profile, y) {
  let r = -1;
  for (let i = 0; i + 1 < profile.length; i++) {
    const y0 = profile[i][1], y1 = profile[i + 1][1];
    if (y < y0) break; // Profiles ascend, including repeated heights at a step.
    if (y > y1) continue;
    const r0 = profile[i][0], r1 = profile[i + 1][0];
    r = Math.max(r, y1 === y0 ? Math.max(r0, r1) : r0 + (r1 - r0) * (y - y0) / (y1 - y0));
  }
  return r;
}

/** Whether any segment of the revolve outline is within the shell thickness. */
function nearOutline(profile, rho, y, thickness) {
  for (let i = 0; i + 1 < profile.length; i++) {
    const y0 = profile[i][1], y1 = profile[i + 1][1];
    if (y0 - y > thickness) break;
    if (y - y1 > thickness) continue;
    const r0 = profile[i][0], r1 = profile[i + 1][0];
    const dr = r1 - r0, dy = y1 - y0, den = dr * dr + dy * dy;
    const t = den ? Math.max(0, Math.min(1, ((rho - r0) * dr + (y - y0) * dy) / den)) : 0;
    if (Math.hypot(rho - (r0 + dr * t), y - (y0 + dy * t)) <= thickness) return true;
  }
  return false;
}

/** Whether the point (x, y, z) lies inside the primitive. Faces are closed below and open above (parts tile). */
export function insidePrimitive(prim, x, y, z) {
  switch (prim.type) {
    case 'bar': {
      const { a, d, s, u } = prim, vx = x - a[0], vy = y - a[1], vz = z - a[2];
      const t = vx * d[0] + vy * d[1] + vz * d[2];
      if (t < -EPS || t >= prim.L - EPS) return false;
      const ps = vx * s[0] + vy * s[1] + vz * s[2], pu = vx * u[0] + vy * u[1] + vz * u[2];
      return ps >= -prim.hw - EPS && ps < prim.hw - EPS && pu >= -prim.hh - EPS && pu < prim.hh - EPS;
    }
    case 'tube': {
      const { a, d, s, u } = prim, vx = x - a[0], vy = y - a[1], vz = z - a[2];
      const t = vx * d[0] + vy * d[1] + vz * d[2];
      if (t < -EPS || t >= prim.L - EPS) return false;
      const ps = vx * s[0] + vy * s[1] + vz * s[2], pu = vx * u[0] + vy * u[1] + vz * u[2];
      for (const flat of prim.flats) if (ps * flat[0] + pu * flat[1] > prim.r + EPS) return false;
      return true;
    }
    default: {
      const ry = y - prim.y0;
      if (ry < prim.yMin - EPS || ry >= prim.yMax - EPS) return false;
      // A square section measures the radius as the Chebyshev distance (mesh-pieces/revolve.js insideRevolve).
      const dx = x - prim.cx, dz = z - prim.cz;
      const rad = outlineRadius(prim.profile, ry), rho = prim.square ? Math.max(Math.abs(dx), Math.abs(dz)) : Math.hypot(dx, dz);
      if (rad < 0 || rho > rad + EPS) return false;
      return !(prim.thickness > 0) || nearOutline(prim.profile, rho, ry, prim.thickness + EPS);
    }
  }
}

// Clamp the centre samples to the primitive's box. Keep a margin for the
// projected EPS of each face and let insidePrimitive settle boundary cases.
const firstSample = (lo, cell, grain) => Math.max(0, Math.ceil((lo - cell - 4 * EPS) * SUB / grain - 0.5)) * grain;
const lastSample = (hi, cell, grain) => Math.min(SUB - 1, (hi - cell + 4 * EPS) * SUB - grain / 2);

/**
 * The sub-voxels of one cell a primitive fills: a sub-voxel is solid when its centre lies inside (a coarse revolve,
 * `grain` 2: the centre of its 2 x 2 x 2 block). The centre rule keeps every exposed sub-voxel face within 0.125 m of
 * the part's surface (gate G1, B direction); a staircase never pokes out further. Null when empty.
 */
function rasterCell(prim, cx, cy, cz) {
  const g = prim.type === 'revolve' ? prim.grain : 1;
  const { lo, hi } = prim.box;
  const x0 = firstSample(lo[0], cx, g), x1 = lastSample(hi[0], cx, g);
  const y0 = firstSample(lo[1], cy, g), y1 = lastSample(hi[1], cy, g);
  const z0 = firstSample(lo[2], cz, g), z1 = lastSample(hi[2], cz, g);
  let mask = null;
  for (let iz = z0; iz <= z1; iz += g) for (let iy = y0; iy <= y1; iy += g) for (let ix = x0; ix <= x1; ix += g) {
    const px = cx + (ix + g / 2) / SUB, py = cy + (iy + g / 2) / SUB, pz = cz + (iz + g / 2) / SUB;
    if (!insidePrimitive(prim, px, py, pz)) continue;
    mask ??= new Uint8Array(CELL);
    const index = ix + SUB * (iy + SUB * iz);
    if (g === 1) mask[index] = 1;
    else {
      for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) {
        const row = index + SUB * (dy + SUB * dz);
        mask[row] = mask[row + 1] = 1;
      }
    }
  }
  return mask;
}

// ---------------------------------------------------------------- the twin

const cellKey = (x, y, z) => x + 4096 * (z + 4096 * y);

/** Parameters t in [0, 1] where the segment a -> b crosses a whole-metre plane, with 0 and 1, ascending. */
export function cellCuts(a, b) {
  const ts = [0, 1];
  for (let axis = 0; axis < 3; axis++) {
    const delta = b[axis] - a[axis];
    if (Math.abs(delta) < 1e-9) continue;
    const lo = Math.min(a[axis], b[axis]), hi = Math.max(a[axis], b[axis]);
    for (let plane = Math.floor(lo) + 1; plane < hi; plane++) ts.push((plane - a[axis]) / delta);
  }
  return ts.sort((p, q) => p - q);
}

/**
 * Rasterise parts into cells. `idAt(x, y, z)` is the block id of a cell that may be carved (0 for air and anything
 * not solid). Returns { parts, prims, cells, byPrim }: `cells` is a Map key -> { x, y, z, id, mask, count } (the
 * union of the parts in a cell, sub-voxel x + 4 (y + 4 z)), `byPrim[i]` the cells primitive i fills, in (y, z, x)
 * order. A bar or tube keeps at least the sub-voxel under the middle of its axis in every solid cell the axis
 * crosses, so a thin part never leaves a whole cube behind in its skeleton (the picture would show a bead there).
 */
export function rasterizeParts(parts, idAt) {
  const list = normalizeParts(parts);
  const prims = list.flatMap((part, n) => primitivesOf(part, n));
  const cells = new Map();
  const touch = (x, y, z, id) => {
    const key = cellKey(x, y, z);
    let cell = cells.get(key);
    if (!cell) cells.set(key, cell = { x, y, z, id, mask: new Uint8Array(CELL), count: 0 });
    return cell;
  };
  const byPrim = prims.map((prim) => {
    const touched = new Set();
    const { lo, hi } = prim.box;
    const reach = prim.reach + 0.9;                                   // a cell's centre is within this of a hit primitive's axis
    for (let y = Math.floor(lo[1]); y <= Math.floor(hi[1] - EPS); y++) {
      for (let z = Math.floor(lo[2]); z <= Math.floor(hi[2] - EPS); z++) {
        for (let x = Math.floor(lo[0]); x <= Math.floor(hi[0] - EPS); x++) {
          const id = idAt(x, y, z);
          if (!id || !prim.ids.includes(id)) continue;
          if (prim.type !== 'revolve' && segmentDistance([x + 0.5, y + 0.5, z + 0.5], prim.a, prim.b) > reach) continue;
          const mask = rasterCell(prim, x, y, z);
          if (!mask) continue;
          const cell = touch(x, y, z, id);
          for (let i = 0; i < CELL; i++) if (mask[i]) cell.mask[i] = 1;
          touched.add(cell);
        }
      }
    }
    if (prim.type !== 'revolve') {
      const ts = cellCuts(prim.a, prim.b);
      for (let k = 0; k + 1 < ts.length; k++) {
        if (ts[k + 1] - ts[k] < 1e-6) continue;
        const t = (ts[k] + ts[k + 1]) / 2;
        const p = [0, 1, 2].map((i) => prim.a[i] + (prim.b[i] - prim.a[i]) * t);
        const x = Math.floor(p[0]), y = Math.floor(p[1]), z = Math.floor(p[2]);
        const id = idAt(x, y, z);
        if (!id || !prim.ids.includes(id)) continue;
        const cell = touch(x, y, z, id);
        if (touched.has(cell)) continue;
        const ix = Math.min(SUB - 1, Math.floor((p[0] - x) * SUB)), iy = Math.min(SUB - 1, Math.floor((p[1] - y) * SUB));
        const iz = Math.min(SUB - 1, Math.floor((p[2] - z) * SUB));
        cell.mask[ix + SUB * (iy + SUB * iz)] = 1;
        touched.add(cell);
      }
    }
    return [...touched].sort((p, q) => p.y - q.y || p.z - q.z || p.x - q.x);
  });
  for (const cell of cells.values()) cell.count = cell.mask.reduce((sum, v) => sum + v, 0);
  return { parts: list, prims, cells, byPrim };
}

/** The Shape of a rasterised cell in the cell's own material (null when empty). */
export function cellShape(cell) {
  const grid = new Uint8Array(CELL);
  for (let i = 0; i < CELL; i++) if (cell.mask[i]) grid[i] = cell.id;
  return createShape(SUB, grid);
}

/** The solid sub-voxels of a shape on the 0.25 m grid (1 / 0), whatever its resolution; null for no shape. */
export function shapeMask(shape) {
  if (!shape) return null;
  const mask = new Uint8Array(CELL), r = shape.res, c = shape.cells;
  for (let z = 0; z < SUB; z++) for (let y = 0; y < SUB; y++) for (let x = 0; x < SUB; x++) {
    let solid = 0;
    if (r <= SUB) solid = c[((x * r / SUB) | 0) + r * (((y * r / SUB) | 0) + r * ((z * r / SUB) | 0))] ? 1 : 0;
    else {
      const k = r / SUB;
      for (let dz = 0; dz < k && !solid; dz++) for (let dy = 0; dy < k && !solid; dy++) for (let dx = 0; dx < k && !solid; dx++) {
        if (c[x * k + dx + r * (y * k + dy + r * (z * k + dz))]) solid = 1;
      }
    }
    mask[x + SUB * (y + SUB * z)] = solid;
  }
  return mask;
}

/** Cells written by earlier writeParts calls through the same pass (a later call adds to a cell, it never takes away). */
const WRITTEN = new WeakMap();

/**
 * The twin of a parts list: carve the solid cells under it into shapes through `pass` (get, solid, put). A cell that
 * the parts fill completely stays a plain block (nothing to carve); a refused put (a protected cell) leaves the cell
 * as it was, and the picture does not cover it (it only covers cells whose shape lies inside the parts).
 * Several calls through one pass merge in a cell they share (a gantry list and a tank list); the picture then needs
 * the lists that share cells in one drawParts call.
 * Returns the report { parts, primitives, cells, shaped, full, refused, refusedBy, distinct: { own, added, before,
 * after }, perPart }: `own` is the number of distinct shapes among the cells this call shaped, `added` how many
 * shapes the pass did not hold before (budget: docs/voxel-shapes.md); `perPart[n]` = { cells, shaped } of part n.
 */
export function writeParts(pass, parts) {
  const plan = rasterizeParts(parts, (x, y, z) => (pass.solid(x, y, z) ? pass.get(x, y, z) : 0));
  let earlier = WRITTEN.get(pass);
  if (!earlier) WRITTEN.set(pass, earlier = new Map());
  const before = { distinct: pass.distinct, refused: pass.refused ?? 0, reasons: { ...(pass.reasons ?? {}) } };
  const own = new Set(), done = new Map();
  let shaped = 0, full = 0, rejected = 0;
  const ordered = [...plan.cells.entries()].sort(([, p], [, q]) => p.y - q.y || p.z - q.z || p.x - q.x);
  for (const [key, cell] of ordered) {
    const prior = earlier.get(key);
    if (prior && prior.id === cell.id) {
      for (let i = 0; i < CELL; i++) if (prior.mask[i]) cell.mask[i] = 1;
      cell.count = cell.mask.reduce((sum, v) => sum + v, 0);
    }
    if (cell.count === CELL) { full++; done.set(key, 'full'); earlier.set(key, cell); continue; }
    const shape = cellShape(cell);
    if (pass.put(cell.x, cell.y, cell.z, shape)) {
      shaped++; own.add(shape.code); done.set(key, 'shaped'); earlier.set(key, cell);
    } else rejected++;
  }
  const refusedBy = {};
  for (const [reason, n] of Object.entries(pass.reasons ?? {})) if (n > (before.reasons[reason] ?? 0)) refusedBy[reason] = n - (before.reasons[reason] ?? 0);
  const perPart = plan.parts.map(() => ({ cells: 0, shaped: 0 }));
  plan.prims.forEach((prim, i) => {
    for (const cell of plan.byPrim[i]) {
      perPart[prim.n].cells++;
      if (done.get(cellKey(cell.x, cell.y, cell.z))) perPart[prim.n].shaped++;
    }
  });
  return {
    parts: plan.parts.length, primitives: plan.prims.length, cells: plan.cells.size, shaped, full,
    refused: pass.refused === undefined ? rejected : pass.refused - before.refused, refusedBy,
    distinct: { own: own.size, added: pass.distinct === undefined ? null : pass.distinct - before.distinct, before: before.distinct ?? null, after: pass.distinct ?? null },
    perPart,
  };
}

/**
 * The picture side's view of the twin: the cells of a parts list in a finished world and whether the picture may
 * cover each one. `cell.state` is 'shaped' (its shape lies inside the parts: the twin), 'full' (the parts fill it
 * whole and it is a plain block), 'unshaped' (a plain block the parts only cross: refused by the pass, a protected
 * cell) or 'mismatch' (a shape with matter outside the parts: changed by something else). `cell.accepted` is true
 * for 'shaped' and 'full'. The world needs getBlock and shapeAt. Same raster as writeParts, so the same cells.
 */
export function twinCells(world, parts) {
  const plan = rasterizeParts(parts, (x, y, z) => {
    const id = world.getBlock(x, y, z);
    return isSolidBlock(id) ? id : 0;
  });
  for (const cell of plan.cells.values()) {
    const actual = shapeMask(world.shapeAt?.(cell.x, cell.y, cell.z) ?? null);
    if (!actual) cell.state = cell.count === CELL ? 'full' : 'unshaped';
    else {
      let inside = true;
      for (let i = 0; i < CELL && inside; i++) if (actual[i] && !cell.mask[i]) inside = false;
      cell.state = inside ? 'shaped' : 'mismatch';
    }
    cell.accepted = cell.state === 'shaped' || cell.state === 'full';
  }
  return plan;
}

// ---------------------------------------------------------------- a worked list: the Iron Bridge arch

/**
 * The bowstring truss over the Iron Bridge deck (shared/world/frontier-sites/bridge.js ironTruss()) as a parts
 * list, laid along its voxel skeleton: per truss plane the top chord (a polyline of 0.5 m bars through the middle of
 * each column's cube run), posts where the chord climbs two cubes in one column (the feet), verticals every 3 m,
 * the alternating diagonals (cell centre to cell centre of their voxel line), the lateral bracing across the planes
 * (on its cube row) and the X brace on top. The skeleton is plain 1 m cubes (METAL chord and posts, RUST diagonals
 * and X); the bottom chord (deck rail, y0) stays full and is not listed. `arch` is IRON_ARCH { x0, x1, zs, rise },
 * `deckY` the deck's y, `centreX` the arch's middle (IRON_BRIDGE.x). The bridge package (S-FC) may take this list as
 * it is or author its own: it is the R3 fixture (tools/lattice-parts-test.mjs).
 */
export function archTrussParts({ x0, x1, zs, rise }, deckY, { centreX = (x0 + x1 + 1) / 2, metal = 8, rust = 13 } = {}) {
  const y0 = deckY + 1, L = (x1 - x0) / 2 + 0.5;
  const arch = (x) => rise * Math.max(0, 1 - ((x + 0.5 - centreX) / L) ** 2);
  const cellTop = (x) => y0 + Math.round(arch(x));
  // The chord runs through the middle of each column's cube run, so it touches every cube of the run (a lower line
  // left the riser cube of each step standing as a plain block next to the bar).
  const centre = (x) => (cellTop(x) + cellTop(Math.min(x1, x + 1)) + 1) / 2;
  const parts = [];
  const WEB = 0.25;
  const chord = { id: [metal, rust], mat: metal, group: 'arch' }, web = { id: [rust, metal], mat: rust, group: 'arch', tone: 0.95 };
  const Z = zs.map((z) => z + 0.5);
  for (const z of Z) {
    for (let x = x0; x < x1; x++) {
      parts.push({ kind: 'member', a: [x + 0.5, centre(x), z], b: [x + 1.5, centre(x + 1), z], w: 0.5, h: 0.5, up: [0, 0, 1], ...chord });
    }
    for (let x = x0; x <= x1; x++) {
      const a = cellTop(x), c = cellTop(Math.min(x1, x + 1));
      if (Math.abs(a - c) >= 2) parts.push({ kind: 'member', a: [x + 0.5, Math.min(a, c) + 0.25, z], b: [x + 0.5, Math.max(a, c) + 0.75, z], w: 0.5, h: 0.5, up: [0, 0, 1], ...chord, tone: 0.95 });
    }
    for (let x = x0; x <= x1; x += 3) {
      if (centre(x) - y0 > 0.9) parts.push({ kind: 'member', a: [x + 0.5, y0 + 1, z], b: [x + 0.5, centre(x), z], w: 0.5, h: 0.5, up: [0, 0, 1], ...chord, tone: 0.95 });
    }
    for (let x = x0; x + 3 <= x1; x += 3) {
      const rising = ((x - x0) / 3) % 2 === 0;
      const a = [x + 0.5, (rising ? y0 : cellTop(x)) + 0.5, z], b = [x + 3.5, (rising ? cellTop(x + 3) : y0) + 0.5, z];
      parts.push({ kind: 'brace', a, b, w: WEB, h: 0.5, up: [0, 0, 1], ...web });
    }
  }
  for (let x = x0; x <= x1; x += 3) {
    if (cellTop(x) < y0 + 7) continue;
    parts.push({ kind: 'member', a: [x + 0.5, cellTop(x) + 0.5, Z[0]], b: [x + 0.5, cellTop(x) + 0.5, Z[1]], w: 0.5, h: 0.5, up: [1, 0, 0], ...chord, tone: 0.95 });
  }
  const xa = x0 + 9, xb = x1 - 9;
  for (const [za, zb] of [[Z[0], Z[1]], [Z[1], Z[0]]]) {
    parts.push({ kind: 'brace', a: [xa + 0.5, cellTop(xa) + 0.5, za], b: [xb + 0.5, cellTop(xb) + 0.5, zb], w: 0.5, h: 0.5, up: [0, 1, 0], ...web });
  }
  return parts;
}
