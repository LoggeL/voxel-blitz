import { pronePose } from './player-stance.js';
import { leanBodyPoint, leanRoll } from './player-lean.js';
import { HANDS } from './avatar-hands.js';
import { WEAPON_IDS } from './combatmath.js';
import { BASTION_HULLS } from './bastion-hulls.js';

// Combat volumes follow the avatar's proportions, independently of the movement
// collider. Cosmetic gait/flinch uses small limb margins, never a full-body box.
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const rotate = (v, basis) => [
  v[0] * basis[0][0] + v[1] * basis[1][0] + v[2] * basis[2][0],
  v[0] * basis[0][1] + v[1] * basis[1][1] + v[2] * basis[2][1],
  v[0] * basis[0][2] + v[1] * basis[1][2] + v[2] * basis[2][2],
];
const IDENTITY_BASIS = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const ZERO = [0, 0, 0];
export const SIGHT_HEIGHT = { rifle: 0.145, smg: 0.112, shotgun: 0.100, sniper: 0.205, minigun: 0.24, lmg: 0.155,
  revolver: 0.105, longarc: 0.155, rocket: 0.175, lance: 0.155, knife: 0.02, flamethrower: 0.158,
  glaive: 0.150, bubble: 0.140, stinger: 0.178, chargerifle: 0.165, archer: 0.19, thunderbolt: 0.17, kraber: 0.21,
  doppler: 0.142, quarry: 0.158 };
const clamp01 = v => Math.max(0, Math.min(1, v));
function basisFor(x = 0, y = 0, z = 0) {
  const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y);
  const e = Math.cos(z), f = Math.sin(z);
  // THREE.Euler's default XYZ order, columns of the rotation matrix.
  return [[c*e, a*f+b*d*e, b*f-a*d*e], [-c*f, a*e-b*d*f, b*e+a*d*f], [d, -b*c, a*c]];
}

// Zone sizes trace the delivered RIVET operator (public/assets/blender/rivet.gltf)
// in the avatar's joint frames: helmet with visor and headset, chest with the
// backpack, the wide pelvis, thigh/shin/boot segments and armored arms.
// tools/hitbox-model-test.mjs checks them against the exported vertices.
// The helmet core stays centred on the head joint (the animation target);
// face, visor and brow peak reach 0.235 m forward of it.
const HELMET = { size: [0.36, 0.39, 0.37] };
const FACE = { size: [0.30, 0.36, 0.20], offset: [0, -0.005, -0.14] };
const HEADSET = { size: [0.42, 0.15, 0.15], offset: [0, -0.012, 0.016] };
const NECK = { size: [0.19, 0.13, 0.19] };
const TORSO = { size: [0.50, 0.50, 0.62], offset: [0, 0, 0.035] };
const HIPS = { size: [0.66, 0.24, 0.37], offset: [0, -0.005, -0.025] };
const SEGMENT = 0.325;
// The knee cap rides 0.085 m above the knee joint, on the outside of the fold.
// `stride` widens each segment for the gait fan the boots sweep while running.
const THIGH = { size: [0.30, SEGMENT + 0.05, 0.28], offset: [0.014, -SEGMENT / 2, 0], stride: [0, 0, 0.55] };
const SHIN = { size: [0.22, SEGMENT + 0.12, 0.28], offset: [0, -SEGMENT / 2 + 0.035, -0.025], stride: [0, 0, 1] };
const BOOT = { size: [0.24, 0.22, 0.34], offset: [0, 0.035, -0.072], stride: [0, 0.5, 1.2], lift: 0.2 };
// The pauldron rises 0.12 m above the shoulder joint; the glove hangs past the wrist.
const UPPER_ARM = { width: 0.32, margin: 0.18, shift: -0.05 };
const FOREARM = { width: 0.27, margin: 0.12, shift: 0.03 };

export function playerHitboxes(p) {
  return buildHitboxes(p, false);
}

/**
 * The head (helmet), torso, neck and hips boxes only, bit-identical to the
 * first six boxes of playerHitboxes: bot perception samples these every tick
 * and needs no limbs.
 */
export function playerCoreHitboxes(p) {
  const unit = unitKind(p);
  return unit ? unitCoreBoxes(p, unit) : buildHitboxes(p, true);
}

function buildHitboxes(p, coreOnly) {
  const prone = pronePose(p.proneT);
  const mix = (a, b) => a + (b - a) * prone;
  const crouch = p.crouch ? 1 : 0;
  const armCrouch = crouch * (1 - prone);
  const pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, p.pitch || 0));
  const hands = HANDS[WEAPON_IDS[p.weapon || 0]] || HANDS.rifle;
  const yaw = basisFor(0, p.yaw || 0, 0);
  const feet = [p.x, p.y, p.z];
  // Uniform body scale (Bastion tiers): every joint is feet-relative, so scaling
  // the centre and the half extents scales the whole skeleton. Default 1.
  const s = Number.isFinite(p.bodyScale) && p.bodyScale > 0 ? p.bodyScale : 1;
  const boxes = [];
  // Peek lean rolls the upper body about the hips; legs and hips stay planted.
  const lean = (p.leanT || 0) * (1 - prone);
  const leanBasis = lean ? basisFor(0, 0, leanRoll(lean)) : null;
  // Each zone box sits at a joint plus an offset in the joint's own frame.
  function box(zone, joint, { size, offset = ZERO }, basis = IDENTITY_BASIS, upper = false) {
    let center = add(joint, rotate(offset, basis));
    if (upper && leanBasis) {
      center = leanBodyPoint(center, lean, crouch);
      basis = [rotate(basis[0], leanBasis), rotate(basis[1], leanBasis), rotate(basis[2], leanBasis)];
    }
    boxes.push({ zone, center: add(feet, rotate([center[0] * s, center[1] * s, center[2] * s], yaw)),
      half: [size[0] / 2 * s, size[1] / 2 * s, size[2] / 2 * s],
      basis: [rotate(basis[0], yaw), rotate(basis[1], yaw), rotate(basis[2], yaw)] });
  }
  const headBasis = basisFor(pitch * 0.7);
  const head = [0, mix(1.66 - crouch * 0.34, 0.48), 0];
  box('head', head, HELMET, headBasis, true);
  box('head', head, FACE, headBasis, true);
  box('head', head, HEADSET, headBasis, true);
  box('torso', [0, mix(1.18 - crouch * 0.27, 0.3), prone * 0.4], TORSO, basisFor(mix(crouch * 0.12, -Math.PI / 2)), true);
  box('torso', [0, mix(1.43 - crouch * 0.34, 0.36), prone * 0.1], NECK, IDENTITY_BASIS, true);
  box('hips', [0, mix(0.84 - crouch * 0.20, 0.25), prone * 0.8], HIPS, basisFor(-prone * Math.PI / 2));
  if (coreOnly) return boxes;
  // Legs fold exactly like poseOperatorLeg for a still stance: crouching bends
  // the knees forward and prone lays the leg out behind the hips. The cosmetic
  // running stride only widens each segment's depth, so the empty space between
  // the legs never becomes a target.
  const speed = Math.min(1, (p.moveSpeed ?? Math.hypot(p.vx || 0, p.vz || 0)) / 5.8);
  const stride = speed * 0.78 * (1 - crouch * 0.6) * (1 - prone);
  const legY = mix(0.73 - crouch * 0.26, 0.25), legZ = prone * 0.85;
  const legAngle = -prone * Math.PI / 2;
  const compression = 1 - crouch * 0.35 * (1 - prone);
  const vertical = Math.max(0.001, Math.cos(legAngle));
  const floorBend = Math.acos(clamp01((legY - 0.075) / (0.65 * vertical)));
  const tuck = Math.max(floorBend, Math.acos(compression) * (1 - prone) + Math.sin(Math.PI * prone) * 0.65);
  const releaseT = clamp01((prone - 0.65) / 0.35);
  const release = releaseT * releaseT * (3 - 2 * releaseT);
  const bend = tuck * (1 - release) - 0.12 * release;
  const thighAngle = legAngle + bend, shinAngle = legAngle - bend;
  const thighBasis = basisFor(thighAngle), shinBasis = basisFor(shinAngle), bootBasis = basisFor(legAngle);
  const ads = p.ads && !p.reloading ? 1 : 0;
  const reload = p.reloading ? 1 : 0;
  const sight = SIGHT_HEIGHT[WEAPON_IDS[p.weapon || 0]] || 0.12;
  const hip = [0.1995 - hands.grip.x * 1.1, 1.3165 - hands.grip.y * 1.1, -0.309 - hands.grip.z * 1.1];
  const mount = [ads ? 0.055 : hip[0], ads ? 1.62 - sight * 1.1 : hip[1], hip[2] - ads * 0.045];
  mount[0] -= reload * 0.02; mount[1] -= armCrouch * 0.29 + prone * 1.14 + reload * 0.07; mount[2] += reload * 0.03;
  const aim = Math.max(-(80 * Math.PI) / 180, Math.min((80 * Math.PI) / 180, p.pitch || 0));
  const armBasis = basisFor(aim * (1 - reload * 0.6) - reload * 0.42, reload * 0.18, reload * 0.28);
  for (const side of [-1, 1]) {
    const hipJoint = [side * 0.16, legY, legZ];
    const knee = add(hipJoint, [0, -Math.cos(thighAngle) * SEGMENT, -Math.sin(thighAngle) * SEGMENT]);
    const ankle = add(knee, [0, -Math.cos(shinAngle) * SEGMENT, -Math.sin(shinAngle) * SEGMENT]);
    const swept = ({ size, offset, stride: growth, lift = 0 }, mirror = 1) => ({
      size: size.map((v, i) => v + growth[i] * stride),
      offset: [offset[0] * mirror, offset[1] + lift * stride, offset[2]] });
    box('leg', hipJoint, swept(THIGH, side), thighBasis);
    box('leg', knee, swept(SHIN), shinBasis);
    box('leg', ankle, swept(BOOT), bootBasis);
    const shoulder = [side * 0.32, 1.43 - armCrouch * 0.29 - prone * 1.08, prone * 0.14];
    const anchor = side < 0 ? hands.support : hands.grip;
    let target = [side * 0.34, 0.82 - armCrouch * 0.29 - prone * 0.5, -0.08];
    if (anchor) {
      // Settled weapon mount from AvatarWeaponModel. Recoil/reload animation
      // is cosmetic and covered by the small margins around each arm segment.
      target = add(mount, rotate([anchor.x * 1.1, anchor.y * 1.1, anchor.z * 1.1], armBasis));
      if (reload && side < 0) target = target.map((v, i) => v * 0.35 + [0.08, 1.08 - armCrouch * 0.29 - prone * 0.7, -0.33][i] * 0.65);
    }
    const delta = target.map((v, i) => v - shoulder[i]);
    const distance = Math.max(0.001, Math.hypot(...delta));
    const direction = delta.map(v => v / distance);
    const length = Math.max(0.34, distance / 1.98);
    const pole = [side * 0.8, -1, 0.25];
    const projection = dot(pole, direction);
    const normal = pole.map((v, i) => v - projection * direction[i]);
    const bend = Math.sqrt(Math.max(0, length * length - distance * distance / 4));
    const norm = Math.hypot(...normal) || 1;
    const elbow = shoulder.map((v, i) => v + delta[i] / 2 + normal[i] / norm * bend);
    for (const [start, end, segment] of [[shoulder, elbow, UPPER_ARM], [elbow, target, FOREARM]]) {
      const axis = end.map((v, i) => (v - start[i]) / length);
      const ref = Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      const cross = [axis[1]*ref[2]-axis[2]*ref[1], axis[2]*ref[0]-axis[0]*ref[2], axis[0]*ref[1]-axis[1]*ref[0]];
      const n = Math.hypot(...cross);
      const x = cross.map(v => v / n);
      const z = [x[1]*axis[2]-x[2]*axis[1], x[2]*axis[0]-x[0]*axis[2], x[0]*axis[1]-x[1]*axis[0]];
      const shift = segment.shift;
      box('arm', start.map((v, i) => (v + end[i]) / 2 + axis[i] * shift),
        { size: [segment.width, length + segment.margin, segment.width] }, [x, axis, z], true);
    }
  }
  return boxes;
}

function localRay(o, d, box) {
  const offset = [o[0] - box.center[0], o[1] - box.center[1], o[2] - box.center[2]];
  const basis = box.basis;
  return { o: [dot(offset, basis[0]), dot(offset, basis[1]), dot(offset, basis[2])],
    d: [dot(d, basis[0]), dot(d, basis[1]), dot(d, basis[2])] };
}
function interval(o, d, half, radius, min, max) {
  let lo = min, hi = max;
  for (let i = 0; i < 3; i++) {
    const h = half[i] + radius;
    if (Math.abs(d[i]) < 1e-9) { if (Math.abs(o[i]) > h) return null; }
    else {
      let a = (-h - o[i]) / d[i], b = (h - o[i]) / d[i];
      if (a > b) [a, b] = [b, a];
      lo = Math.max(lo, a); hi = Math.min(hi, b);
      if (lo > hi) return null;
    }
  }
  return [lo, hi];
}
// Swept-radius searches evaluate this up to 96 times per box. Keep each sample
// scalar so a contact query creates no temporary points inside the search.
function distanceSqAt(o, d, at, half) {
  const x = Math.max(0, Math.abs(o[0] + d[0] * at) - half[0]);
  const y = Math.max(0, Math.abs(o[1] + d[1] * at) - half[1]);
  const z = Math.max(0, Math.abs(o[2] + d[2] * at) - half[2]);
  return x * x + y * y + z * z;
}

// Bastion enemy vehicles: several oriented boxes in the hull frame
// (shared/bastion-hulls.js), turned by the hull yaw. Built once per kind.
const localHulls = new Map();
function localHull(kind) {
  let hull = localHulls.get(kind);
  if (hull) return hull;
  const parts = BASTION_HULLS[kind].map(part => {
    if (!part.from) return { center: part.center, half: part.half, basis: IDENTITY_BASIS };
    // Limb segments: y runs joint to joint, z stays as fore/aft as possible.
    const delta = part.to.map((v, i) => v - part.from[i]);
    const length = Math.hypot(...delta);
    const y = delta.map(v => v / length);
    const zr = [-y[0] * y[2], -y[1] * y[2], 1 - y[2] * y[2]];
    const zl = Math.hypot(...zr);
    const z = zr.map(v => v / zl);
    const x = [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]];
    return { center: part.from.map((v, i) => (v + part.to[i]) / 2),
      half: [part.half[0], length / 2 + part.pad, part.half[1] + part.swing], basis: [x, y, z] };
  });
  // Yaw-invariant bounds for the broad phases.
  let radius = 0, minY = Infinity, maxY = -Infinity;
  const corners = [];
  for (const { center, half, basis } of parts) {
    for (let i = 0; i < 8; i++) {
      const corner = add(center, rotate([i & 1 ? half[0] : -half[0], i & 2 ? half[1] : -half[1], i & 4 ? half[2] : -half[2]], basis));
      corners.push(corner);
      radius = Math.max(radius, Math.hypot(corner[0], corner[2]));
      minY = Math.min(minY, corner[1]); maxY = Math.max(maxY, corner[1]);
    }
  }
  const cy = (minY + maxY) / 2;
  let reach = 0, fromFeet = 0;
  for (const [x, y, z] of corners) {
    reach = Math.max(reach, Math.hypot(x, y - cy, z));
    fromFeet = Math.max(fromFeet, Math.hypot(x, y, z));
  }
  hull = { parts, bounds: Object.freeze({ radius, minY, maxY, cy, reach, fromFeet }) };
  localHulls.set(kind, hull);
  return hull;
}
const hullKind = p => (p.npcVehicle && Object.hasOwn(BASTION_HULLS, p.npcRole) ? p.npcRole : null);

/** Yaw-invariant envelope of a vehicle hull around its feet, or null for bodies and objectives. */
export function vehicleBounds(p) {
  const kind = hullKind(p);
  return kind ? localHull(kind).bounds : null;
}

function vehicleHitboxes(p, kind) {
  const yaw = basisFor(0, p.yaw || 0, 0);
  const feet = [p.x, p.y, p.z];
  return localHull(kind).parts.map(({ center, half, basis }) => ({ zone: 'object',
    center: add(feet, rotate(center, yaw)), half,
    basis: [rotate(basis[0], yaw), rotate(basis[1], yaw), rotate(basis[2], yaw)] }));
}

// Invasion units (shared/invasion/units/<id>.js): the def's zones, turned by the body yaw.
// Zones marked `weak` win a ray that reaches them within UNIT_WEAK_SLACK of the first plate.
const UNIT_WEAK_SLACK = 0.25;
const localUnits = new WeakMap();
// An ascended unit's body and history samples carry `unitScale`; whatever pose def is swapped in is scaled here.
const unitKind = p => (p.unitDef && Array.isArray(p.unitDef.zones) ? scaledUnitDef(p.unitDef, p.unitScale) : null);
const scaledDefs = new WeakMap();
/**
 * `def` with name, size, zones and stances of a unit of that scale (cached): an ascended one, or with `ascended` false
 * one that is only larger or smaller (Invasion's litanies). `def` itself at scale 1 or when already scaled.
 */
export function scaledUnitDef(def, scale, ascended = true) {
  if (!(scale > 0) || scale === 1 || def.eliteScale) return def;
  let byScale = scaledDefs.get(def);
  if (!byScale) scaledDefs.set(def, byScale = new Map());
  const key = ascended ? scale : -scale;
  let out = byScale.get(key);
  if (out) return out;
  const size = v => v * scale;
  const zones = list => Object.freeze(list.map(z => Object.freeze({ ...z, min: Object.freeze(z.min.map(size)), max: Object.freeze(z.max.map(size)) })));
  out = { ...def, name: ascended ? `ASCENDED ${def.name}` : def.name, eliteScale: scale, height: def.height * scale, radius: def.radius * scale, zones: zones(def.zones) };
  if (def.stances) out.stances = Object.freeze(Object.fromEntries(Object.entries(def.stances).map(([id, stance]) =>
    [id, Object.freeze({ ...stance, height: stance.height * scale, zones: zones(stance.zones) })])));
  byScale.set(key, Object.freeze(out));
  return out;
}
function localUnit(def) {
  let entry = localUnits.get(def);
  if (entry) return entry;
  let radius = 0, minY = Infinity, maxY = -Infinity;
  const boxes = def.zones.map(zone => {
    const center = zone.min.map((v, i) => (v + zone.max[i]) / 2), half = zone.min.map((v, i) => (zone.max[i] - v) / 2);
    for (const x of [zone.min[0], zone.max[0]]) for (const z of [zone.min[2], zone.max[2]]) radius = Math.max(radius, Math.hypot(x, z));
    minY = Math.min(minY, zone.min[1]); maxY = Math.max(maxY, zone.max[1]);
    // Outside its `states` a box is gone. A weak zone with a `closed` factor stays as plating, but no longer wins rays.
    const states = Array.isArray(zone.states) ? zone.states : null, plated = !!zone.weak && Number.isFinite(zone.closed);
    return { zone: zone.id, weak: !!zone.weak, center, half,
      states: plated ? null : states, open: plated ? states : null, drop: !!zone.dropOnBreak };
  });
  const cy = (minY + maxY) / 2;
  entry = { boxes, gated: boxes.some(box => box.states || box.drop),
    bounds: Object.freeze({ radius, minY, maxY, cy, reach: Math.hypot(radius, (maxY - minY) / 2),
    fromFeet: Math.hypot(radius, Math.max(Math.abs(minY), Math.abs(maxY))) }) };
  localUnits.set(def, entry);
  return entry;
}

/** Whether a zone box exists for this body or history sample. A pose without state or parts has every box. */
function unitBoxPresent(box, p) {
  if (box.states && p.unitState !== undefined && !box.states.includes(p.unitState)) return false;
  if (box.drop && p.unitParts) {
    const bit = p.unitHpZones?.findIndex(zone => zone.id === box.zone) ?? -1;
    if (bit >= 0 && (p.unitParts >> bit) & 1) return false;
  }
  return true;
}

/** Yaw-invariant envelope of an Invasion unit around its feet, or null for other bodies. */
export function unitBounds(p) {
  const def = unitKind(p);
  return def ? localUnit(def).bounds : null;
}

function unitHitboxes(p, def) {
  const yaw = p.yaw || 0, c = Math.cos(yaw), s = Math.sin(yaw);
  const basis = [[c, 0, -s], [0, 1, 0], [s, 0, c]];
  const entry = localUnit(def);
  let local = entry.boxes;
  if (entry.gated) {
    const present = local.filter(box => unitBoxPresent(box, p));
    // Never empty: contact queries rely on at least one box.
    if (present.length) local = present;
  }
  const shut = box => box.open && p.unitState !== undefined && !box.open.includes(p.unitState);
  return local.map(box => ({ zone: box.zone, weak: box.weak && !shut(box),
    center: [p.x + box.center[0] * c + box.center[2] * s, p.y + box.center[1], p.z - box.center[0] * s + box.center[2] * c],
    half: box.half, basis }));
}

/** Aim samples for bot perception: thirds of the unit's largest zone as head, torso and hips. */
function unitCoreBoxes(p, def) {
  const boxes = unitHitboxes(p, def);
  let main = boxes[0], volume = -1;
  for (const box of boxes) {
    const v = box.half[0] * box.half[1] * box.half[2];
    if (v > volume) { volume = v; main = box; }
  }
  const at = (zone, f) => ({ zone, center: [main.center[0], main.center[1] + main.half[1] * f, main.center[2]],
    half: [main.half[0], main.half[1] / 3, main.half[2]], basis: main.basis });
  return [at('head', 2 / 3), at('torso', 0), at('hips', -2 / 3)];
}

/** Vehicles and units use their hull or zone boxes, static objectives an explicit box, combatants their body zones. */
export function combatHitboxes(p) {
  const unit = unitKind(p);
  if (unit) return unitHitboxes(p, unit);
  const kind = hullKind(p);
  if (kind) return vehicleHitboxes(p, kind);
  if (!p.combatBox) return playerHitboxes(p);
  return [{ zone: 'object', center: [p.x, p.y + p.combatBox[1], p.z],
    half: p.combatBox, basis: IDENTITY_BASIS }];
}

/** The point on a body's combat volumes nearest to `point`: {point: [x,y,z], zone, distance}. */
export function nearestCombatPoint(point, p) {
  let best = null, bestSq = Infinity;
  for (const box of combatHitboxes(p)) {
    const offset = [point[0] - box.center[0], point[1] - box.center[1], point[2] - box.center[2]];
    const local = box.basis.map((axis, i) => Math.max(-box.half[i], Math.min(box.half[i], dot(axis, offset))));
    const q = add(box.center, rotate(local, box.basis));
    const sq = (q[0] - point[0]) ** 2 + (q[1] - point[1]) ** 2 + (q[2] - point[2]) ** 2;
    if (sq < bestSq) { bestSq = sq; best = { point: q, zone: box.zone, distance: Math.sqrt(sq) }; }
  }
  return best;
}

export function pointPlayerDistance(point, p) {
  let nearest = Infinity;
  for (const box of combatHitboxes(p)) {
    const { o } = localRay(point, ZERO, box);
    nearest = Math.min(nearest, distanceSqAt(o, ZERO, 0, box.half));
    if (nearest === 0) return 0;
  }
  return Math.sqrt(nearest);
}

/** Unit rays use metres; projectile segment directions use fractions [0,1]. */
export function rayPlayerHitboxes(origin, direction, p, limit, { minT = 0, radius = 0, preferCore = false } = {}) {
  let best = null, core = null, weak = null;
  const ray = [direction.x, direction.y, direction.z];
  for (const box of combatHitboxes(p)) {
    const { o, d } = localRay(origin, ray, box);
    const direct = interval(o, d, box.half, 0, minT, limit);
    if (direct && (!core || direct[0] < core.t)) core = { t: direct[0], zone: box.zone, coreHit: true, radialDistance: 0 };
    if (direct && box.weak && (!weak || direct[0] < weak.t)) weak = { t: direct[0], zone: box.zone, coreHit: true, radialDistance: 0 };
    const bounds = radius === 0 ? direct : interval(o, d, box.half, radius, minT, limit);
    if (!bounds) continue;
    let t = bounds[0], radialDistance = 0;
    if (radius > 0) {
      const distance = at => distanceSqAt(o, d, at, box.half);
      let low = bounds[0], high = bounds[1];
      for (let i = 0; i < 32; i++) {
        const a = low + (high-low)/3, b = high - (high-low)/3;
        if (distance(a) <= distance(b)) high = b; else low = a;
      }
      const closest = (low + high) / 2;
      radialDistance = Math.sqrt(distance(closest));
      if (radialDistance > radius) continue;
      low = bounds[0]; high = closest;
      for (let i = 0; i < 32; i++) {
        const mid = (low + high) / 2;
        if (distance(mid) <= radius * radius) high = mid; else low = mid;
      }
      t = preferCore ? closest : high;
    }
    if (!best || (preferCore && radius > 0 ? radialDistance < best.radialDistance : t < best.t)) best = { t, zone: box.zone, coreHit: !!direct, radialDistance };
  }
  if (weak) {
    // Slack in ray units: segment directions span the whole segment.
    const slack = UNIT_WEAK_SLACK / (Math.hypot(...ray) || 1);
    if (core && weak.t <= core.t + slack) core = weak;
    if (best?.coreHit && weak.t <= best.t + slack) best = weak;
  }
  return preferCore && core ? core : best;
}
