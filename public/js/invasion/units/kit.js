/**
 * Iron Choir model kit: geometry helpers, the one shared unit material and animation helpers.
 *
 * MODEL FILES (public/js/invasion/units/models/<id>.js) export
 *   { id, build(kit), pose(p, u, t), custom?(name, args, ctx), frame?(u, dt, ctx), breaks?, motion?, deathTime? }
 *   breaks: optional { [zoneId]: [partName, ...] }. When that `hp` zone of the def is destroyed, the view
 *   throws those parts (and their children) off as debris and stops drawing them. Without an entry the
 *   part named like the zone breaks off, if there is one.
 *   motion: optional tuning of the layer on top of the pose (weight, hits, planted feet, cross-fades): motion.js. Name
 *   the legs there and the feet stay on the ground; rig.js has the solvers for legs and arms.
 *   flash: optional strength of the hit flash (default 0.8).
 *   shatters: optional names of parts that leave no wreck of their own.
 *   deathTime: seconds the DYING pose plays before the unit breaks apart (default: view.js).
 *
 * Model space: metres, origin at ground contact under the unit's centre, +Y up, forward -Z,
 * the unit's right hand is +X (left -X). Everything a part draws is authored in model space at rest.
 *
 * ---- build(kit) -> { parts } -------------------------------------------------------------------
 *   parts: [{ name, parent, pivot: [x, y, z], geometry, shadow? }]
 *     name     unique string; pose() may address parts by name or index
 *     parent   index of an earlier part, or -1 (the unit root)
 *     pivot    rest pivot in model space; pose rotations/scales turn around it
 *     geometry one BufferGeometry or an array of them (merged automatically)
 *     shadow   optional: force this part to cast (true) or not cast (false) the sun shadow.
 *              Default: the large parts of units taller than 1.5 m cast.
 *   Budget: <= 16 parts, a few heavies more (client-test.mjs; cathedral <= 40). One part = one draw call per unit type, so merge
 *   everything that moves together. Keep a model under ~12k triangles (cathedral ~40k).
 *
 * ---- pose(p, u, t) -----------------------------------------------------------------------------
 *   Called every frame for each visible unit; p starts at rest (no rotation, no offset, scale 1,
 *   glow 1, nothing hidden). t = presented server time in seconds (shared by all units; add
 *   u.seed for variety). `i` below is a part index or a part name.
 *     p.rot(i, rx, ry, rz)   Euler radians, order YXZ (yaw ry, then pitch rx, then roll rz), around the
 *                            part's pivot in its parent's frame. +rx swings a hanging limb forward
 *                            (toward -Z) and tips a forward barrel up.
 *     p.move(i, dx, dy, dz)  offset in the parent's frame, metres
 *     p.scale(i, s)          uniform scale around the pivot
 *     p.hide(i)              hide the part and its children (destroyed pieces, spent charges)
 *     p.glow(i, k)           emissive multiplier of the part's amber/core/flame vertices (1 = normal)
 *     p.glowAll(k)           emissive multiplier for every part
 *   u (read only, reused between calls):
 *     state      UNIT_STATE value (import { UNIT_STATE } from '../kit.js')
 *     stateTime  seconds since the unit entered `state`
 *     speed      smoothed horizontal speed, m/s; vy vertical speed, m/s
 *     walk       metres walked since the unit appeared (use for gait phase, no foot sliding)
 *     aimYaw     aim yaw relative to the body yaw, radians (+ left); aimPitch radians (+ up)
 *     hp         0..1; parts bitmask of destroyed zones; u.lost('kneeL') tests one zone by id
 *     seed       0..1, stable per unit
 *     yaw        world yaw; x, y, z world position of the origin
 *     shotTime   seconds since this unit's last `shot` fx (Infinity before the first)
 *     hitTime    seconds since the unit was last hit
 *     age        seconds since the unit appeared on this client
 *     dist       metres to the camera
 *     flags      the marks of its row (shared/invasion/wire.js encodeUnit)
 *     def        the shared unit def; n unit number; id 'choir:<n>'
 *     mot        the unit's motion record (motion.js), or undefined where a unit is only posed (tests, bounds)
 *     data       a plain object kept per unit (free for the model, e.g. spin accumulators)
 *   pose must not allocate much and must not touch anything but p and u.data.
 *
 * ---- custom(name, args, ctx) -------------------------------------------------------------------
 *   Runs for ['custom', n, code, name, ...args] inv_fx entries. ctx: see fx/router.js (modelContext).
 * ---- frame(u, dt, ctx) -------------------------------------------------------------------------
 *   Optional, per visible unit per frame after pose: continuous effects (thruster smoke, sparks).
 *   ctx is the same object as for custom(); ctx.partPoint(i, [x,y,z]) gives world points.
 *
 * ---- kit ---------------------------------------------------------------------------------------
 *   kit.THREE, kit.MAT, kit.geo, kit.merge(list), kit.mirror(geometry), kit.anim
 *
 * Materials (opt `mat`, baked per vertex into one shared material):
 *   ceramic  bone-white armour plates      shade  darker bone plates / undersides
 *   steel    dark gunmetal frame           dark   near-black joints, hoses, rubber
 *   brass    burnt brass joints and trim   cloth  oxblood banner cloth
 *   amber    emissive sensor slits, lamps  core   bright orange emissive weak points (slow pulse)
 *   flame    emissive exhaust plumes (flicker)
 *   violet   emissive like amber: what holds the ground up (GRAVITY ENGINE) and nothing else
 *
 * Every geo helper returns a BufferGeometry placed in model space with position, normal, color
 * (linear albedo) and surf (roughness, metalness, glow, kind) attributes. Common options:
 *   mat (default 'ceramic'), at [x, y, z], rot [rx, ry, rz] (YXZ), scale number | [sx, sy, sz],
 *   tint (albedo multiplier). Applied as shape -> scale -> rot -> at.
 *
 *   geo.box(w, h, d, o)       rounded box, centred. o.bevel radius (default 18% of the thinnest side),
 *                             o.seg bevel segments (default 1; 2 for large close-up plates)
 *   geo.cyl(r, h, o)          cylinder along o.axis ('y' default, 'x', 'z'), centred. o.r2 top radius,
 *                             o.seg (14), o.bevel rounded rim radius, o.open no caps
 *   geo.cone(r, h, o)         cone, centred, tip toward +axis. o.seg, o.axis
 *   geo.capsule(r, len, o)    capsule along o.axis, centred, len = straight section. o.seg
 *   geo.tube(a, b, r, o)      cylinder from point a to point b. o.r2 radius at b, o.seg (10)
 *   geo.limb(a, b, r, o)      capsule from a to b (round ends centred on a and b). o.r2, o.seg
 *   geo.sphere(r, o)          o.seg [around, down], o.phi [start, length], o.theta [start, length]
 *   geo.dome(r, o)            upper hemisphere with a closed base at y 0. o.seg
 *   geo.lathe(points, o)      revolve [[radius, y], ...] around Y (bells, censers, domes). o.seg (20)
 *   geo.torus(R, r, o)        ring lying in the XZ plane (o.axis 'y'); 'z' stands it up facing Z,
 *                             'x' facing X. o.seg (28), o.tubeSeg (6), o.arc radians
 *   geo.arch(w, h, d, o)      gothic arch slab standing on y 0, centred in x, depth d along Z.
 *                             o.point 0 (round) .. 1 (sharp, default 0.6), o.frame t (hollow frame of
 *                             thickness t), o.bevel
 *   geo.plate(w, h, t, o)     armour plate bent around Y, bulging toward -Z. o.bend radians (0.7)
 *   geo.cross(size, o)        Latin cross emblem in the XY plane. o.d thickness, o.bevel (0: 24 triangles instead of 216)
 *   geo.slit(w, h, o)         thin amber sensor slit (mat defaults to 'amber'). o.d depth
 *
 * kit.merge(list)   flatten nested arrays of kit geometries (or plain THREE geometries with
 *                   userData.mat) into one indexed geometry
 * kit.deepen(g, k)  darken the albedo of an emissive geometry, so that a large one glows orange instead of white
 * kit.mirror(g)     X-mirrored copy with fixed winding (build the left arm from the right one)
 */
import * as THREE from '../../vendor/three.module.js';
import { patchCharacterMaterial } from '../../engine/character-light.js';
import { UNIT_STATE } from '../../../../shared/invasion/wire.js';

export { UNIT_STATE };

const KIND = Object.freeze({ plain: 0, amber: 1, core: 2, flame: 3 });

/** Material table: sRGB albedo, roughness, metalness, glow strength, kind. */
export const MAT = Object.freeze({
  ceramic: Object.freeze({ color: 0xe2dac8, rough: 0.5, metal: 0.04, glow: 0, kind: KIND.plain }),
  shade: Object.freeze({ color: 0xbdb29c, rough: 0.6, metal: 0.04, glow: 0, kind: KIND.plain }),
  steel: Object.freeze({ color: 0x41464e, rough: 0.42, metal: 0.5, glow: 0, kind: KIND.plain }),
  dark: Object.freeze({ color: 0x1f2126, rough: 0.76, metal: 0.22, glow: 0, kind: KIND.plain }),
  brass: Object.freeze({ color: 0xa8803e, rough: 0.34, metal: 0.66, glow: 0, kind: KIND.plain }),
  cloth: Object.freeze({ color: 0x643129, rough: 0.92, metal: 0, glow: 0, kind: KIND.plain }),
  amber: Object.freeze({ color: 0xff9716, rough: 0.35, metal: 0, glow: 1.5, kind: KIND.amber }),
  core: Object.freeze({ color: 0xff3d02, rough: 0.35, metal: 0, glow: 1.9, kind: KIND.core }),
  violet: Object.freeze({ color: 0x8a4dff, rough: 0.35, metal: 0, glow: 2, kind: KIND.amber }),
  flame: Object.freeze({ color: 0xff7210, rough: 0.6, metal: 0, glow: 2.6, kind: KIND.flame }),
});

const _color = new THREE.Color();
const _matrix = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

let jitterSeed = 0;
/** Small deterministic albedo jitter so neighbouring plates read as separate panels. */
function jitter() {
  jitterSeed = (jitterSeed + 0.61803398875) % 1;
  return 0.94 + jitterSeed * 0.12;
}

/** Write `color` and `surf` for every vertex of `geometry` from a material id. */
function bake(geometry, mat = 'ceramic', tint = null) {
  const spec = MAT[mat];
  if (!spec) throw new Error(`unknown kit material '${mat}'`);
  const n = geometry.getAttribute('position').count;
  const k = tint ?? (spec.kind === KIND.plain ? jitter() : 1);
  _color.setHex(spec.color);
  const color = new Float32Array(n * 3), surf = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    color[i * 3] = _color.r * k; color[i * 3 + 1] = _color.g * k; color[i * 3 + 2] = _color.b * k;
    surf[i * 4] = spec.rough; surf[i * 4 + 1] = spec.metal; surf[i * 4 + 2] = spec.glow; surf[i * 4 + 3] = spec.kind;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.setAttribute('surf', new THREE.BufferAttribute(surf, 4));
  return geometry;
}

function place(geometry, o = {}) {
  const s = o.scale;
  if (s !== undefined) {
    if (typeof s === 'number') geometry.scale(s, s, s);
    else geometry.scale(s[0], s[1], s[2]);
    if (typeof s !== 'number' && s[0] * s[1] * s[2] < 0) flipWinding(geometry);
  }
  if (o.rot) {
    _euler.set(o.rot[0] || 0, o.rot[1] || 0, o.rot[2] || 0, 'YXZ');
    geometry.applyMatrix4(_matrix.makeRotationFromEuler(_euler));
  }
  if (o.at) geometry.translate(o.at[0], o.at[1], o.at[2]);
  return geometry;
}

function finish(geometry, o, mat = 'ceramic') {
  geometry.deleteAttribute('uv');
  geometry.deleteAttribute('uv1');
  geometry.clearGroups();
  bake(geometry, o.mat || mat, o.tint ?? null);
  return place(geometry, o);
}

function alongAxis(geometry, axis) {
  if (axis === 'x') geometry.rotateZ(-Math.PI / 2);
  else if (axis === 'z') geometry.rotateX(Math.PI / 2);
  return geometry;
}

/** Orient a Y-aligned geometry (centred) onto the segment a -> b. */
function onSegment(geometry, a, b) {
  _pos.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const length = _pos.length();
  if (length > 1e-9) {
    _quat.setFromUnitVectors(UP, _pos.multiplyScalar(1 / length));
    geometry.applyQuaternion(_quat);
  }
  geometry.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return geometry;
}

function flipWinding(geometry) {
  const index = geometry.index;
  if (index) {
    const array = index.array;
    for (let i = 0; i < array.length; i += 3) { const t = array[i + 1]; array[i + 1] = array[i + 2]; array[i + 2] = t; }
    index.needsUpdate = true;
  } else {
    for (const name of Object.keys(geometry.attributes)) {
      const attribute = geometry.getAttribute(name), size = attribute.itemSize, array = attribute.array;
      for (let v = 0; v < attribute.count; v += 3) {
        for (let c = 0; c < size; c++) {
          const i1 = (v + 1) * size + c, i2 = (v + 2) * size + c;
          const t = array[i1]; array[i1] = array[i2]; array[i2] = t;
        }
      }
    }
  }
  return geometry;
}

function roundedBox(w, h, d, radius, segments) {
  const r = Math.min(radius, w / 2, h / 2, d / 2);
  if (!(r > 1e-4)) return new THREE.BoxGeometry(w, h, d);
  const s = segments * 2 + 1;
  const geometry = new THREE.BoxGeometry(1, 1, 1, s, s, s);
  const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
  const half = 0.5 / s;
  const bx = w / 2 - r, by = h / 2 - r, bz = d / 2 - r;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    let nx = x - Math.sign(x) * half, ny = y - Math.sign(y) * half, nz = z - Math.sign(z) * half;
    if (Math.abs(nx) < 1e-6) nx = 0;
    if (Math.abs(ny) < 1e-6) ny = 0;
    if (Math.abs(nz) < 1e-6) nz = 0;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    position.setXYZ(i, bx * Math.sign(x) + nx * r, by * Math.sign(y) + ny * r, bz * Math.sign(z) + nz * r);
    normal.setXYZ(i, nx, ny, nz);
  }
  return geometry;
}

function archShape(w, h, point, inset = 0) {
  const hw = w / 2 - inset, top = h - inset, base = inset;
  const spring = Math.max(base, top - hw * (1 + 0.55 * point));
  const shape = new THREE.Shape();
  shape.moveTo(-hw, base);
  shape.lineTo(-hw, spring);
  const apex = top, k = 0.55 - 0.35 * point, rise = apex - spring;
  shape.bezierCurveTo(-hw, spring + rise * (k + 0.2), -hw * (0.55 + 0.1 * point), apex - rise * 0.18 * point, 0, apex);
  shape.bezierCurveTo(hw * (0.55 + 0.1 * point), apex - rise * 0.18 * point, hw, spring + rise * (k + 0.2), hw, spring);
  shape.lineTo(hw, base);
  shape.lineTo(-hw, base);
  return shape;
}

export const geo = Object.freeze({
  box(w, h, d, o = {}) {
    const bevel = o.bevel ?? Math.min(w, h, d) * 0.18;
    return finish(roundedBox(w, h, d, bevel, o.seg ?? 1), o);
  },
  cyl(r, h, o = {}) {
    const seg = o.seg ?? 14, r2 = o.r2 ?? r;
    let geometry;
    if (o.bevel > 0 && !o.open) {
      const b = Math.min(o.bevel, h / 2, r, r2);
      const points = [new THREE.Vector2(0, -h / 2), new THREE.Vector2(r - b, -h / 2),
        new THREE.Vector2(r - b * 0.3, -h / 2 + b * 0.3), new THREE.Vector2(r, -h / 2 + b),
        new THREE.Vector2(r2, h / 2 - b), new THREE.Vector2(r2 - b * 0.3, h / 2 - b * 0.3),
        new THREE.Vector2(r2 - b, h / 2), new THREE.Vector2(0, h / 2)];
      geometry = new THREE.LatheGeometry(points, seg);
    } else {
      geometry = new THREE.CylinderGeometry(r2, r, h, seg, 1, !!o.open);
    }
    return finish(alongAxis(geometry, o.axis), o, 'steel');
  },
  cone(r, h, o = {}) {
    return finish(alongAxis(new THREE.ConeGeometry(r, h, o.seg ?? 12), o.axis), o, 'brass');
  },
  capsule(r, len, o = {}) {
    return finish(alongAxis(new THREE.CapsuleGeometry(r, Math.max(0, len), 3, o.seg ?? 10), o.axis), o);
  },
  tube(a, b, r, o = {}) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    return finish(onSegment(new THREE.CylinderGeometry(o.r2 ?? r, r, length, o.seg ?? 10), a, b), o, 'steel');
  },
  limb(a, b, r, o = {}) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (o.r2 !== undefined && Math.abs(o.r2 - r) > 1e-4) {
      const seg = o.seg ?? 10, points = [], r2 = o.r2;
      for (let i = 0; i <= 3; i++) { const t = -Math.PI / 2 + i / 3 * Math.PI / 2; points.push(new THREE.Vector2(Math.cos(t) * r, -length / 2 + Math.sin(t) * r)); }
      for (let i = 0; i <= 3; i++) { const t = i / 3 * Math.PI / 2; points.push(new THREE.Vector2(Math.cos(t) * r2, length / 2 + Math.sin(t) * r2)); }
      return finish(onSegment(new THREE.LatheGeometry(points, seg), a, b), o, 'steel');
    }
    return finish(onSegment(new THREE.CapsuleGeometry(r, length, 3, o.seg ?? 10), a, b), o, 'steel');
  },
  sphere(r, o = {}) {
    const [ws, hs] = o.seg ?? [14, 10];
    const [ps, pl] = o.phi ?? [0, Math.PI * 2], [ts, tl] = o.theta ?? [0, Math.PI];
    return finish(new THREE.SphereGeometry(r, ws, hs, ps, pl, ts, tl), o, 'brass');
  },
  dome(r, o = {}) {
    const seg = o.seg ?? 16, points = [new THREE.Vector2(0, 0), new THREE.Vector2(r, 0)];
    for (let i = 1; i <= 6; i++) { const t = i / 6 * Math.PI / 2; points.push(new THREE.Vector2(Math.cos(t) * r, Math.sin(t) * r)); }
    return finish(new THREE.LatheGeometry(points, seg), o);
  },
  lathe(points, o = {}) {
    return finish(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), o.seg ?? 20), o);
  },
  torus(R, r, o = {}) {
    const geometry = new THREE.TorusGeometry(R, r, o.tubeSeg ?? 6, o.seg ?? 28, o.arc ?? Math.PI * 2);
    if ((o.axis ?? 'y') === 'y') geometry.rotateX(Math.PI / 2);
    else if (o.axis === 'x') geometry.rotateY(Math.PI / 2);
    return finish(geometry, o, 'brass');
  },
  arch(w, h, d, o = {}) {
    const point = o.point ?? 0.6, bevel = o.bevel ?? Math.min(w, d) * 0.08;
    const shape = archShape(w, h, point, bevel);
    if (o.frame) {
      const inner = archShape(w, h, point, bevel + o.frame);
      shape.holes.push(new THREE.Path(inner.getPoints(12).reverse()));
    }
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: Math.max(1e-3, d - bevel * 2), curveSegments: 6,
      bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1 });
    geometry.translate(0, 0, -(d - bevel * 2) / 2);
    return finish(geometry, o);
  },
  plate(w, h, t, o = {}) {
    const bend = o.bend ?? 0.7, geometry = new THREE.BoxGeometry(w, h, t, 8, 1, 1);
    if (Math.abs(bend) > 1e-4) {
      const R = w / bend, position = geometry.getAttribute('position');
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i), z = position.getZ(i), a = x / R, rr = R - z;
        position.setXYZ(i, Math.sin(a) * rr, position.getY(i), R - Math.cos(a) * rr);
      }
      geometry.computeVertexNormals();
    }
    return finish(geometry, o);
  },
  cross(size, o = {}) {
    const t = size * 0.2, d = o.d ?? size * 0.12, r = o.bevel ?? t * 0.25;
    const parts = [roundedBox(t, size, d, r, 1), roundedBox(size * 0.64, t, d, r, 1)];
    parts[1].translate(0, size * 0.16, 0);
    const merged = merge(parts.map(g => finish(g, { mat: o.mat ?? 'brass' })));
    return place(merged, o);
  },
  slit(w, h, o = {}) {
    return finish(roundedBox(w, h, o.d ?? Math.min(w, h) * 0.6, Math.min(w, h) * 0.3, 1), o, 'amber');
  },
});

/** One indexed geometry from kit geometries (nested arrays allowed). */
export function merge(list) {
  const items = [];
  const collect = value => {
    if (!value) return;
    if (Array.isArray(value)) { for (const v of value) collect(v); return; }
    items.push(value);
  };
  collect(list);
  let vertices = 0, indices = 0;
  for (const g of items) {
    if (!g.getAttribute('color') || !g.getAttribute('surf')) bake(g, g.userData?.mat || 'ceramic');
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    vertices += g.getAttribute('position').count;
    indices += g.index ? g.index.count : g.getAttribute('position').count;
  }
  const position = new Float32Array(vertices * 3), normal = new Float32Array(vertices * 3);
  const color = new Float32Array(vertices * 3), surf = new Float32Array(vertices * 4);
  const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  let v = 0, o = 0;
  for (const g of items) {
    const p = g.getAttribute('position'), count = p.count;
    position.set(p.array.subarray(0, count * 3), v * 3);
    normal.set(g.getAttribute('normal').array.subarray(0, count * 3), v * 3);
    color.set(g.getAttribute('color').array.subarray(0, count * 3), v * 3);
    surf.set(g.getAttribute('surf').array.subarray(0, count * 4), v * 4);
    if (g.index) { const a = g.index.array; for (let i = 0; i < g.index.count; i++) index[o++] = a[i] + v; }
    else for (let i = 0; i < count; i++) index[o++] = i + v;
    v += count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(position, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  out.setAttribute('color', new THREE.BufferAttribute(color, 3));
  out.setAttribute('surf', new THREE.BufferAttribute(surf, 4));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/** X-mirrored copy with outward-facing triangles. */
export function mirror(geometry) {
  const clone = geometry.clone();
  clone.scale(-1, 1, 1);
  return flipWinding(clone);
}

/** Emissive geometry (or a list of it) at a lower albedo (k), so its glow stays orange under tone mapping. */
export function deepen(source, k) {
  const geometry = merge([source]), color = geometry.getAttribute('color');
  for (let i = 0; i < color.count; i++) color.setXYZ(i, color.getX(i) * k, color.getY(i) * k * 0.72, color.getZ(i) * k * 0.5);
  return geometry;
}

// ---- animation helpers ----------------------------------------------------------------------------

const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const gaitOut = { k: 0, ph: 0, s: 0, c: 1 };

export const anim = Object.freeze({
  STATE: UNIT_STATE,
  clamp01,
  lerp: (a, b, t) => a + (b - a) * t,
  smooth: x => { const t = clamp01(x); return t * t * (3 - 2 * t); },
  easeOut: x => 1 - (1 - clamp01(x)) ** 3,
  /** 0 at 0, 1 at 0.5, 0 at 1: one bump over x in 0..1. */
  bump: x => Math.sin(clamp01(x) * Math.PI),
  /**
   * Gait phase from the walked distance. Returns a shared object { k, go, ph, s, c }:
   * k = 0 standing .. 1 at the def's full speed, ph = phase in radians, s/c = sin/cos(ph).
   * go = 0 standing .. 1 as soon as it walks at all. Scale the travel of the feet with `go` (a planted foot must pass
   * back exactly as fast as the unit walks, also when slowed) and only lift, bob and lean with k.
   * `stride` is the distance of one full cycle (two steps) in metres.
   */
  gait(u, stride = 1.6) {
    const top = Math.max(0.5, u.def?.speed ?? 3);
    gaitOut.k = clamp01(u.speed / (top * 0.8));
    const go = clamp01(u.speed / (top * 0.14));
    gaitOut.go = go * go * (3 - 2 * go);
    gaitOut.ph = (u.walk / stride + u.seed) * Math.PI * 2;
    gaitOut.s = Math.sin(gaitOut.ph);
    gaitOut.c = Math.cos(gaitOut.ph);
    return gaitOut;
  },
  /** Recoil impulse 1 -> 0 after the unit's last shot fx. */
  recoil: (u, decay = 14) => (u.shotTime < 1 ? Math.exp(-u.shotTime * decay) : 0),
  /** Hit flinch 1 -> 0 after the last hit. Small where motion.js already pushes the body the way the shot went. */
  flinch: (u, decay = 12) => (u.hitTime < 1 ? Math.exp(-u.hitTime * decay) * (u.mot ? 0.4 : 1) : 0),
  /**
   * Which side a dying unit tips over to: -1 left, 1 right. Away from the blow that killed it if it came from the side,
   * otherwise by seed.
   */
  fallSide(u) {
    const m = u.mot;
    if (m && m.death && Math.abs(m.dirX) > 0.35) return m.dirX < 0 ? -1 : 1;
    return u.seed < 0.5 ? -1 : 1;
  },
  /** 0..1 progress of a state that was entered `u.stateTime` seconds ago and lasts `seconds`. */
  phase: (u, seconds) => clamp01(u.stateTime / seconds),
  /** 0..1 collapse while DYING. */
  dying: (u, seconds = 0.9) => (u.state === UNIT_STATE.DYING ? clamp01(u.stateTime / seconds) : 0),
});

// ---- shared material ------------------------------------------------------------------------------

/**
 * The one material every Iron Choir part renders with. Vertex colours carry the albedo, `surf` the
 * roughness / metalness / glow / kind, and the per-instance `instanceFx` vec4 carries
 * x hit flash, y glow multiplier, z dissolve (0 solid .. 1 gone), w scorch (0 .. 1), plus 2 for an
 * ascended unit: ember-gold trim on the brass, warmer plates, same draw call.
 * In a match it also takes the character light patch (voxel light volume + rim).
 */
export function createUnitMaterial() {
  const uniforms = { unitTime: { value: 0 } };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 });
  material.name = 'invasion-unit';
  patchCharacterMaterial(material);
  const base = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    base?.call(this, shader, renderer);
    shader.uniforms.unitTime = uniforms.unitTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 surf;
attribute vec4 instanceFx;
varying vec4 vSurf;
varying vec4 vUnitFx;
varying vec3 vUnitLocal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vSurf = surf; vUnitFx = instanceFx; vUnitLocal = position;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float unitTime;
varying vec4 vSurf;
varying vec4 vUnitFx;
varying vec3 vUnitLocal;
float unitHash( vec3 p ) {
  p = fract( p * 0.3183099 + vec3( 0.71, 0.113, 0.419 ) );
  p *= 17.0;
  return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  float unitBurn = 0.0;
  if ( vUnitFx.z > 0.001 ) {
    float n = unitHash( floor( vUnitLocal * 7.0 ) );
    if ( n < vUnitFx.z ) discard;
    unitBurn = smoothstep( vUnitFx.z + 0.12, vUnitFx.z, n );
  }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float unitElite = step( 1.5, vUnitFx.w );
  float unitScorch = vUnitFx.w - 2.0 * unitElite;
  float unitPlain = unitElite * step( vSurf.w, 0.5 );
  float unitTrim = unitPlain * step( 0.6, vSurf.y );
  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 1.06, 0.88, 0.66 ), unitPlain );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 1.0, 0.46, 0.07 ), unitTrim * 0.8 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.035, 0.03, 0.027 ), unitScorch * ( vSurf.w > 0.5 ? 0.9 : 0.72 ) );`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix( vSurf.x, 0.92, unitScorch );`)
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = vSurf.y * ( 1.0 - 0.6 * unitScorch );`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    float glowK = vSurf.z * vUnitFx.y;
    if ( vSurf.w > 2.5 ) glowK *= 0.78 + 0.22 * sin( unitTime * 31.0 + vUnitLocal.y * 9.0 ) * sin( unitTime * 17.0 + vUnitLocal.x * 5.0 );
    else if ( vSurf.w > 1.5 ) glowK *= 0.84 + 0.16 * sin( unitTime * 3.1 + vUnitLocal.x + vUnitLocal.z );
    totalEmissiveRadiance += diffuseColor.rgb * glowK;
    totalEmissiveRadiance += vec3( 1.0, 0.36, 0.04 ) * unitTrim * ( 1.0 - unitScorch ) * min( vUnitFx.y, 1.0 ) * ( 0.6 + 0.2 * sin( unitTime * 2.3 + vUnitLocal.y * 3.0 ) );
    totalEmissiveRadiance += vec3( 1.0, 0.72, 0.42 ) * ( vUnitFx.x * 0.55 + unitBurn * 2.5 );
  }`);
  };
  material.customProgramCacheKey = () => 'invasion-unit-v2';
  return { material, uniforms };
}

/** The object handed to model.build(). */
export const kit = Object.freeze({ THREE, MAT, geo, merge, mirror, deepen, anim });
