import * as THREE from '../../vendor/three.module.js';
import { VoxelPart } from '../voxel-model/dsl.js';
import { VEHICLE_DEFS, VEHICLE_WEAPONS } from '../../../../shared/vehicle-defs.js';
import { blueprint, createKit, buildSeatAnchors, buildMounts, lightAnchor, finishModel, vehicleGeometryProfile } from './common.js';
import { buildMainRotor, buildTailRotor } from './helicopter-rotors.js';
import {
  dressCanopyAndCockpit, dressFuselageAndNose, dressEngines, dressWingsAndPods,
  dressLandingGear, dressTail, buildChinYaw, buildChinGun, buildMissile,
} from './helicopter-trim.js';

export const HELICOPTER_ROTOR = Object.freeze({ hub: [0, 3.1, -0.35], radius: 5.4, tail: [0.3, 2.1, 3.3], tailRadius: 0.8 });
/** Rail missiles drawn: two on the wingtip rails, a third (EXTRA MISSILE) `stackDrop` m under the left one. */
export const HELICOPTER_RACK = Object.freeze({ stackDrop: -0.45 });

const PAINT = material => material === 'paint' || material === 'panel';
// Crisp armor edge bevel matching the 0.4.0 Tank; sloped trim panels supply the sculpted faces.
const HELICOPTER_SKIN = Object.freeze({ clamp: 0.22, sigma: 0.48 });

/** Rocket pod face: a ring of tube mouths (dark) on the front cells of a pod. */
function podFace(part, [px, py, pz], tag) {
  const front = part.ci(pz + 0.15, 2);
  for (let i = part.ci(px - 0.4, 0); i <= part.ci(px + 0.4, 0); i++)
    for (let j = part.ci(py - 0.4, 1); j <= part.ci(py + 0.4, 1); j++) {
      if (!part.getCell(i, j, front) || (i + j) % 2) continue;
      part.setCell(i, j, front, 'dark', tag);
    }
}

/** Main rotor: hub with pitch links and four 0.4 m chord blades with painted tips. */
export function rotorPart(name, hub, radius) {
  const [hx, hy, hz] = hub;
  const rotor = new VoxelPart(name, { pivot: hub, grid: [hx - 0.1, hy - 0.1, hz - 0.1] });
  rotor.box([hx - 0.3, hy - 0.1, hz - 0.3], [hx + 0.3, hy + 0.1, hz + 0.3], 'gunmetal', { tag: 'rotor' });
  rotor.box([hx - 0.1, hy + 0.1, hz - 0.1], [hx + 0.1, hy + 0.3, hz + 0.1], 'gunmetal', { tag: 'rotor' });
  // Each blade's chord trails to the same rotational side, so the four read as one rotor.
  const blades = [
    [[hx + 0.3, hz - 0.1], [hx + radius, hz + 0.3]], [[hx - radius, hz - 0.3], [hx - 0.3, hz + 0.1]],
    [[hx - 0.3, hz + 0.3], [hx + 0.1, hz + radius]], [[hx - 0.1, hz - radius], [hx + 0.3, hz - 0.3]],
  ];
  for (const [[x0, z0], [x1, z1]] of blades) {
    rotor.box([x0, hy - 0.1, z0], [x1, hy + 0.1, z1], 'rotor', { tag: 'rotor' });
    // Painted tip: the outer 0.4 m of the blade.
    const alongX = x1 - x0 > z1 - z0, outer = alongX ? (x0 > hx ? x1 : x0) : (z0 > hz ? z1 : z0);
    if (alongX) rotor.paint([Math.min(outer, outer - Math.sign(outer - hx) * 0.4), hy - 0.1, z0], [Math.max(outer, outer - Math.sign(outer - hx) * 0.4), hy + 0.1, z1], 'tip');
    else rotor.paint([x0, hy - 0.1, Math.min(outer, outer - Math.sign(outer - hz) * 0.4)], [x1, hy + 0.1, Math.max(outer, outer - Math.sign(outer - hz) * 0.4)], 'tip');
  }
  rotor.userData.priority = { rotor: 95 };
  return rotor;
}

// Legacy voxel blueprint (?vehgeo=0): kept verbatim so the kill-switch hashes identically to base.
function buildVoxelParts() {
  const def = VEHICLE_DEFS.helicopter, chin = def.mounts.chin;
  const hull = new VoxelPart('helicopter-hull');
  // Narrow gunship fuselage: sensor nose, deep cockpit section, tapering aft.
  hull.loft([[-3.4, 0.3, 0.9, 1.3, 2], [-2.8, 0.55, 0.65, 1.6, 2.5], [-2.0, 0.75, 0.55, 1.8, 4],
    [-1.0, 0.85, 0.55, 2.0, 6], [0.2, 0.85, 0.6, 2.3, 6], [1.0, 0.8, 0.7, 2.3, 6], [1.6, 0.55, 1.0, 2.2, 4]], 'paint');
  // Stepped canopy: a low front section and a taller rear section with dark frames.
  hull.loft([[-2.6, 0.45, 1.0, 1.7, 2], [-2.2, 0.7, 1.0, 2.1, 3], [-1.5, 0.8, 1.0, 2.15, 5],
    [-1.4, 0.8, 1.0, 2.55, 5], [-0.2, 0.8, 1.0, 2.55, 5]], 'glass', { shell: 0.2 });
  hull.paint([-1, 0, -3], [1, 1.6, 0], 'paint', { where: material => material === 'glass' });
  hull.carve([-0.6, 1.0, -2.2], [0.6, 2.2, -0.2]);
  hull.paint([-1, 1.6, -1.6], [1, 2.8, -1.4], 'dark', { where: material => material === 'glass' });
  hull.paint([-1, 1.6, -0.4], [1, 2.8, -0.2], 'dark', { where: material => material === 'glass' });
  hull.paint([-1, 1.6, -2.4], [1, 2.8, -2.2], 'dark', { where: material => material === 'glass' });
  hull.box([-0.6, 0.8, -2.2], [0.6, 1.0, -0.2], 'interior');
  hull.box([-0.6, 1.0, -2.4], [0.6, 1.6, -2.2], 'dark');
  hull.box([-0.4, 1.4, -2.2], [0.4, 1.6, -2.0], 'interior');
  for (const seat of def.seats) {
    const [x, y, z] = seat.position;
    hull.box([x - 0.2, 1.0, z - 0.2], [x + 0.2, y - 0.15, z + 0.2], 'seat');
    hull.box([x - 0.2, y - 0.15, z + 0.2], [x + 0.2, y + 0.65, z + 0.4], 'seat');
  }
  // Engine nacelles hung either side of the spine, dark intakes and
  // exhausts, and the rotor mast fairing between them.
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'engine-left' : 'engine-right';
    hull.loft([[-0.2, 0.26, 1.9, 2.5, 3], [0.2, 0.32, 1.85, 2.6, 4], [1.4, 0.32, 1.85, 2.6, 4], [1.8, 0.24, 1.95, 2.5, 3]], 'panel', { xOffset: side * 0.8, tag });
    hull.box([side < 0 ? -1.0 : 0.6, 2.0, -0.2], [side < 0 ? -0.6 : 1.0, 2.4, 0.0], 'dark', { tag });
    hull.box([side < 0 ? -1.2 : 0.8, 2.0, 1.4], [side < 0 ? -0.8 : 1.2, 2.4, 1.8], 'exhaust', { tag });
  }
  hull.box([-0.4, 2.2, -0.8], [0.4, 2.8, 0.4], 'panel');
  hull.box([-0.2, 2.8, -0.6], [0.2, 3.0, -0.2], 'gunmetal');
  // Tail boom, fin, stabilizer, tail-rotor gearbox and strobe.
  hull.loft([[1.4, 0.45, 1.2, 2.2, 4], [2.6, 0.3, 1.55, 2.2, 4], [3.8, 0.22, 1.7, 2.25, 4]], 'paint', { tag: 'tail' });
  hull.prism('x', [[3.0, 1.8], [3.5, 3.1], [3.9, 3.1], [3.9, 1.8]], [-0.2, 0.2], 'paint', { tag: 'tail' });
  hull.box([-0.8, 1.8, 3.2], [0.8, 2.0, 3.6], 'paint', { tag: 'tail' });
  hull.box([0.0, 2.0, 3.2], [0.2, 2.2, 3.4], 'gunmetal', { tag: 'tail' });
  hull.box([-0.2, 3.0, 3.6], [0.2, 3.2, 3.8], 'strobe', { tag: 'tail' });
  // Stub wings with rocket pods (front faces at the def's pod sides) and
  // wingtip launch rails; their guided missiles are the instanced `missile`.
  for (const [index, pod] of def.mounts.pods.sides.entries()) {
    const side = index === 0 ? -1 : 1, tag = side < 0 ? 'wing-left' : 'wing-right';
    hull.box([side < 0 ? -1.6 : 0.8, 1.4, -1.0], [side < 0 ? -0.8 : 1.6, 1.6, 0.2], 'paint', { tag });
    hull.cyl([pod[0], pod[1], pod[2] + 0.55], 0.3, 1.1, 'z', 'panel', { tag });
    podFace(hull, pod, tag);
    hull.box([side < 0 ? -1.8 : 1.6, 1.4, -0.6], [side < 0 ? -1.6 : 1.8, 1.6, 0.4], 'gunmetal', { tag });
    hull.box([side < 0 ? -1.8 : 1.6, 1.4, 0.4], [side < 0 ? -1.6 : 1.8, 1.6, 0.6], side < 0 ? 'navRed' : 'navGreen', { tag });
  }
  // Wheeled gear: trailing-arm mains under the cockpit, a tail wheel aft.
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'gear-left' : 'gear-right';
    hull.box([side < 0 ? -1.2 : 0.8, 0.0, -1.8], [side < 0 ? -0.8 : 1.2, 0.4, -1.4], 'rubber', { tag });
    hull.box([side < 0 ? -1.2 : 1.0, 0.2, -1.6], [side < 0 ? -1.0 : 1.2, 0.4, -1.4], 'drab', { tag });
    hull.box([side < 0 ? -1.0 : 0.8, 0.4, -1.6], [side < 0 ? -0.8 : 1.0, 0.8, -1.4], 'gunmetal', { tag });
    hull.box([side < 0 ? -0.8 : 0.6, 0.6, -1.6], [side < 0 ? -0.6 : 0.8, 0.8, -1.0], 'gunmetal', { tag });
  }
  hull.box([-0.2, 0.0, 3.2], [0.2, 0.4, 3.6], 'rubber', { tag: 'tail' });
  hull.box([-0.2, 0.4, 3.2], [0.0, 1.8, 3.4], 'gunmetal', { tag: 'tail' });
  // Sensor nose: a dark turret with a lit lens above the chin gun.
  hull.box([-0.4, 0.6, -2.8], [0.4, 0.8, -2.0], 'dark');
  hull.box([-0.4, 0.8, -3.6], [0.4, 1.4, -3.2], 'gunmetal');
  hull.box([-0.2, 0.8, -3.8], [0.2, 1.2, -3.6], 'dark');
  hull.box([-0.2, 1.0, -3.8], [0.0, 1.2, -3.6], 'head');
  hull.box([0.0, 0.8, -3.8], [0.2, 1.0, -3.6], 'screen');
  // Team markings: a wide recognition band behind the cockpit, roundels on
  // the nacelles and the boom, the fin, stabilizer and nacelle tops in the
  // recognition colour for crews looking up or down at it.
  for (const side of [-1, 1]) {
    hull.skin([side < 0 ? -1.4 : 0.0, 0.4, 0.0], [side < 0 ? 0.0 : 1.4, 2.8, 1.0], 'recog', { normal: [side, 0, 0], where: PAINT });
    hull.roundel([side * 1.1, 2.2, 1.25], 0.3, [side, 0, 0], { depth: 0.2, ring: 0.14 });
    hull.roundel([side * 0.4, 1.85, 2.3], 0.3, [side, 0, 0], { depth: 0.3, ring: 0.14 });
  }
  hull.paint([-0.2, 2.4, 3.0], [0.2, 3.2, 4.0], 'recog', { where: PAINT });
  hull.paint([-0.8, 1.8, 3.2], [0.8, 2.0, 3.6], 'recog', { where: PAINT });
  hull.skin([-1.2, 2.4, 0.0], [1.2, 2.8, 1.6], 'recog', { normal: [0, 1, 0], where: PAINT });
  hull.userData.priority = { tail: 100, 'wing-left': 70, 'wing-right': 70, 'engine-left': 60, 'engine-right': 60, 'gear-left': 40, 'gear-right': 40 };

  const rotor = rotorPart('helicopter-rotor', HELICOPTER_ROTOR.hub, HELICOPTER_ROTOR.radius);
  const [tx, ty, tz] = HELICOPTER_ROTOR.tail;
  const tail = new VoxelPart('helicopter-tail-rotor', { pivot: HELICOPTER_ROTOR.tail, grid: [tx - 0.1, ty - 0.1, tz - 0.1] });
  const tr = HELICOPTER_ROTOR.tailRadius;
  tail.box([tx - 0.1, ty - tr, tz - 0.1], [tx + 0.1, ty + tr, tz + 0.1], 'rotor', { tag: 'tail-rotor' });
  tail.box([tx - 0.1, ty - 0.1, tz - tr], [tx + 0.1, ty + 0.1, tz + tr], 'rotor', { tag: 'tail-rotor' });
  tail.box([tx - 0.1, ty - 0.1, tz - 0.1], [tx + 0.3, ty + 0.1, tz + 0.1], 'gunmetal', { tag: 'tail-rotor' });
  tail.userData.priority = { 'tail-rotor': 65 };

  // Chin turret: yaw housing and the 25 mm cannon with a flash hider (pitch).
  const [cx, cy, cz] = chin.pivot;
  const chinYaw = new VoxelPart('helicopter-chin-yaw', { pivot: chin.pivot, grid: [cx - 0.1, cy - 0.1, cz - 0.1] });
  chinYaw.box([cx - 0.3, cy - 0.1, cz - 0.3], [cx + 0.3, cy + 0.3, cz + 0.3], 'gunmetal', { tag: 'chin' });
  chinYaw.box([cx - 0.1, cy + 0.1, cz - 0.1], [cx + 0.1, cy + 0.5, cz + 0.1], 'dark', { tag: 'chin' });
  const chinGun = new VoxelPart('helicopter-chin-gun', { pivot: chin.pivot, grid: [cx - 0.1, cy - 0.1, cz] });
  chinGun.box([cx - 0.1, cy - 0.1, cz - chin.muzzle + 0.2], [cx + 0.1, cy + 0.1, cz - 0.2], 'gunmetal', { tag: 'chin' });
  chinGun.box([cx - 0.1, cy - 0.1, cz - chin.muzzle], [cx + 0.1, cy + 0.1, cz - chin.muzzle + 0.2], 'dark', { tag: 'chin' });
  chinGun.box([cx - 0.3, cy - 0.3, cz - 0.4], [cx + 0.3, cy + 0.1, cz + 0.2], 'dark', { tag: 'chin' });
  chinGun.userData.priority = { chin: 60 };
  // Guided missile under each wingtip rail (gunner's atgm mount; nose at the
  // def's rail side): body, warhead and tail fins below the rail.
  const missile = new VoxelPart('helicopter-missile', { grid: [-0.1, -0.1, 0] });
  missile.box([-0.1, -0.1, 0.0], [0.1, 0.1, 1.0], 'missile');
  missile.box([-0.1, -0.1, -0.2], [0.1, 0.1, 0.0], 'warhead');
  missile.box([-0.3, -0.1, 0.8], [0.3, 0.1, 1.0], 'missile');
  missile.box([-0.1, -0.3, 0.8], [0.1, -0.1, 1.0], 'missile');
  missile.userData.breaks = true;
  return { hull, rotor, tail, chinYaw, chinGun, missile, round: false };
}

/**
 * Tank-standard Attack Helicopter blueprint (geometry profile `round`):
 * bevel-skinned armored voxel fuselage & nacelles carrying all team markings,
 * paired with faceted armored glass canopy & 3D cockpit interior, twin turbine
 * intakes/IR exhausts, wheeled trailing-arm oleo gear, TADS/FLIR nose turret,
 * swept stub wings with Hydra rocket pods & Hellfire ATGMs, M230 30mm chin
 * autocannon, and articulated 4-blade main + scissored 4-blade tail rotors.
 * Exact 8 draw calls; zero 1P camera clipping.
 */
function buildRoundParts(geo) {
  const detailed = geo.roundDetail === 'full';
  const def = VEHICLE_DEFS.helicopter, chin = def.mounts.chin;
  const hull = new VoxelPart('helicopter-hull');

  // Core armored voxel fuselage (continuous hull-frame camo): nose ends cleanly
  // at z=-2.10 where the sculpted tapered camo nose cone & EFABS cheeks take
  // over (eliminates doubled hidden camo faces and keeps chin turret exposed).
  hull.loft([
    [-2.1, 0.62, 0.66, 1.56, 4], [-1.0, 0.68, 0.62, 1.58, 6],
    [-0.2, 0.82, 0.60, 2.35, 6], [0.2, 0.85, 0.60, 2.35, 6],
    [1.0, 0.80, 0.70, 2.30, 6], [1.6, 0.55, 1.00, 2.20, 4],
  ], 'paint');
  // Open cockpit tub cleanly carved above y=1.00 (exterior trim fills sleek sill/canopy).
  hull.carve([-0.6, 1.0, -2.0], [0.6, 2.4, -0.2]);
  hull.box([-0.6, 0.8, -2.0], [0.6, 1.0, -0.2], 'interior');

  // Twin turbine engine nacelle armor shells (intakes & IR exhaust ducts are round trim).
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'engine-left' : 'engine-right';
    hull.loft([
      [0.0, 0.30, 1.90, 2.55, 4], [0.3, 0.34, 1.85, 2.60, 4],
      [1.4, 0.34, 1.85, 2.60, 4], [1.6, 0.28, 1.92, 2.55, 4],
    ], 'panel', { xOffset: side * 0.8, tag });
  }
  // Central rotor transmission housing core (top cowling & mast boot added in dressEngines).
  hull.box([-0.4, 2.2, -0.6], [0.4, 2.6, 0.4], 'panel');

  // Tapered armored tail boom and swept vertical tail fin.
  hull.loft([[1.4, 0.45, 1.2, 2.2, 4], [2.6, 0.3, 1.55, 2.2, 4], [3.8, 0.22, 1.7, 2.25, 4]], 'paint', { tag: 'tail' });
  hull.prism('x', [[3.0, 1.8], [3.5, 3.1], [3.9, 3.1], [3.9, 1.8]], [-0.2, 0.2], 'paint', { tag: 'tail' });

  // Team markings strictly preserved: wide recognition band behind cockpit,
  // roundels on nacelles and tail boom, fin and nacelle tops in recog colour.
  for (const side of [-1, 1]) {
    hull.skin([side < 0 ? -1.4 : 0.0, 0.4, 0.0], [side < 0 ? 0.0 : 1.4, 2.8, 1.0], 'recog', { normal: [side, 0, 0], where: PAINT });
    hull.roundel([side * 1.1, 2.2, 1.25], 0.3, [side, 0, 0], { depth: 0.2, ring: 0.14 });
    hull.roundel([side * 0.4, 1.85, 2.3], 0.3, [side, 0, 0], { depth: 0.3, ring: 0.14 });
  }
  hull.paint([-0.2, 2.4, 3.0], [0.2, 3.2, 4.0], 'recog', { where: PAINT });
  hull.skin([-1.2, 2.4, 0.0], [1.2, 2.8, 1.6], 'recog', { normal: [0, 1, 0], where: PAINT });

  // Close-up round/planar trim authored into hull.rounds (0 extra draw calls).
  dressCanopyAndCockpit(hull, def.seats, detailed);
  dressFuselageAndNose(hull, detailed);
  dressEngines(hull, detailed);
  dressWingsAndPods(hull, def.mounts.pods, detailed);
  dressLandingGear(hull, detailed);
  dressTail(hull, detailed);

  hull.userData.priority = { tail: 100, 'wing-left': 70, 'wing-right': 70, 'engine-left': 60, 'engine-right': 60, 'gear-left': 40, 'gear-right': 40 };
  hull.skin('bevel', HELICOPTER_SKIN);

  const rotor = buildMainRotor('helicopter-rotor', HELICOPTER_ROTOR.hub, HELICOPTER_ROTOR.radius, detailed);
  const tail = buildTailRotor('helicopter-tail-rotor', HELICOPTER_ROTOR.tail, HELICOPTER_ROTOR.tailRadius, detailed);
  const chinYaw = buildChinYaw(chin, detailed);
  const chinGun = buildChinGun(chin, detailed);
  const missile = buildMissile(detailed);
  return { hull, rotor, tail, chinYaw, chinGun, missile, round: true };
}

function buildParts() {
  const geo = vehicleGeometryProfile('helicopter');
  return geo.round ? buildRoundParts(geo) : buildVoxelParts();
}

/**
 * Attack helicopter: side-by-side crew under faceted armored glass, pilot
 * rocket pods on stub wings, the gunner's 30mm chin autocannon, guided AT
 * missiles on wingtip rails, main and scissored tail rotors with a blur disc.
 */
/** `variant` (models/gunship.js): another type on this airframe, with its own parts and extra rigs. */
export function makeHelicopterModel(options = {}, variant = null) {
  const type = variant?.type ?? 'helicopter';
  const parts = blueprint(type, variant ? () => variant.parts(buildParts()) : buildParts);
  const { kit } = createKit(type, options);
  const { group } = kit;
  const body = kit.node(group, 'helicopter-body', [0, 0, 0]);
  kit.part(body, parts.hull);
  const mainRotor = kit.node(body, 'helicopter-main-rotor', HELICOPTER_ROTOR.hub);
  kit.part(mainRotor, parts.rotor);
  const blur = kit.blurDisc(body, HELICOPTER_ROTOR.radius, 'helicopter-rotor-blur');
  blur.position.copy(mainRotor.position);
  const tailRotor = kit.node(body, 'helicopter-tail-rotor', HELICOPTER_ROTOR.tail);
  kit.part(tailRotor, parts.tail);
  const { chin, pods, atgm } = VEHICLE_DEFS[type].mounts;
  const chinYaw = kit.node(body, 'helicopter-chin-yaw', chin.pivot);
  kit.part(chinYaw, parts.chinYaw);
  const chinPitch = kit.node(chinYaw, 'helicopter-chin-pitch', chin.pivot);
  const chinRecoil = parts.round ? kit.node(chinPitch, 'helicopter-chin-recoil', chin.pivot) : null;
  kit.part(chinRecoil || chinPitch, parts.chinGun);
  const podRig = kit.node(body, 'helicopter-pods', pods.pivot);
  const railRig = kit.node(body, 'helicopter-rails', atgm.pivot);
  // A third round (the EXTRA MISSILE upgrade's rack) hangs stacked under the left rail's missile.
  // The gunship's four-round rack hangs a second missile under each rail.
  const missileTransforms = [...atgm.sides.map(([x, y, z]) => ({ position: [x, y, z + 0.2] })),
    ...atgm.sides.slice(0, variant ? 2 : 1).map(([x, y, z]) => ({ position: [x, y + HELICOPTER_RACK.stackDrop, z + 0.2] }))];
  const missiles = kit.instances(body, parts.missile, missileTransforms, 'helicopter-missiles');
  const seatAnchors = buildSeatAnchors(kit, type, { body });
  const mounts = buildMounts(kit, type, {
    ...variant?.rig(kit, body, parts),
    pods: { yawNode: podRig, pitchNode: podRig },
    chin: chinRecoil
      ? { yawNode: chinYaw, pitchNode: chinPitch, recoilNode: chinRecoil, recoilTravel: 0.1, recoilReturn: 0.1 }
      : { yawNode: chinYaw, pitchNode: chinPitch },
    atgm: { yawNode: railRig, pitchNode: railRig },
  });
  const controlAnchors = {
    left: kit.anchor(body, 'collective', [-0.66, 1.55, -1.0]), right: kit.anchor(body, 'cyclic', [-0.36, 1.6, -1.35]),
  };
  const gunnerAnchors = { left: kit.anchor(body, 'gunner-grip-left', [0.2, 1.65, -1.4]), right: kit.anchor(body, 'gunner-grip-right', [0.52, 1.65, -1.4]) };
  const emitters = {
    exhaust: [-1.0, 1.0].map(x => ({ node: kit.anchor(body, 'exhaust', [x, 2.2, 1.85]), direction: [Math.sign(x) * 0.4, 0.3, 1] })),
    rotor: { node: mainRotor, radius: HELICOPTER_ROTOR.radius },
    lights: [
      lightAnchor(kit, body, 'navRed', [-1.75, 1.5, 0.5], [-1, 0, 0]), lightAnchor(kit, body, 'navGreen', [1.75, 1.5, 0.5], [1, 0, 0]),
      lightAnchor(kit, body, 'strobe', [0, 3.25, 3.7], [0, 1, 0]), lightAnchor(kit, body, 'head', [-0.1, 1.1, -3.85]),
    ],
    flares: [-0.8, 0.8].map(x => ({ node: kit.anchor(body, 'flare-dispenser', [x, 1.2, 1.2]), direction: [Math.sign(x), -0.4, 0.6] })),
    fire: [kit.anchor(body, 'engine-fire', [0, 2.5, 0.8])],
    cookoff: [kit.anchor(body, 'pod-cookoff', [-1.2, 1.2, 0])],
    smokeTrail: kit.anchor(body, 'wreck-trail', [0, 2.2, 1.2]),
  };
  const contacts = [-1.0, 1.0].map(x => ({ x, z: -1.6, radius: 0.45, stretch: 1, strength: 0.45 }))
    .concat([{ x: 0, z: 3.4, radius: 0.3, stretch: 1, strength: 0.35 }]);
  // Rail missiles shown per loaded round (the atgm mount's ammo, animate railAmmo): the left
  // and right rails, then the stacked third, which only an upgraded 3-round rack ever fills.
  // The rails fire left, right, left, so the left rail always holds the last round.
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), quaternion = new THREE.Quaternion();
  const unit = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(0, 0, 0);
  let loaded = missileTransforms.map(() => true);
  const setMissiles = ammo => {
    const next = missileTransforms.map((_, i) => ammo >= i + 1);
    if (next.every((shown, i) => shown === loaded[i])) return;
    loaded = next;
    missileTransforms.forEach((transform, i) => {
      matrix.compose(position.fromArray(transform.position), quaternion.identity(), loaded[i] ? unit : zero);
      missiles.setMatrixAt(i, matrix);
    });
    missiles.instanceMatrix.needsUpdate = true;
  };
  // A fresh hull shows the stock rack until a row says otherwise.
  setMissiles((variant ? VEHICLE_WEAPONS.gunshipMissile : VEHICLE_WEAPONS.guidedMissile).magazine);
  let rotorAngle = 0, tailAngle = 0;
  const animate = (dt, { rotorSpeed = 0, wreck = false, railAmmo = null } = {}) => {
    if (Number.isFinite(railAmmo)) setMissiles(railAmmo);
    const spin = wreck ? 0 : Math.max(0, Math.min(1, rotorSpeed));
    const step = Math.max(0, Math.min(0.1, dt || 0));
    rotorAngle = (rotorAngle + spin * 36 * step) % (Math.PI * 2);
    tailAngle = (tailAngle - spin * 60 * step) % (Math.PI * 2);
    mainRotor.rotation.y = rotorAngle;
    tailRotor.rotation.x = tailAngle;
    // Blades blur into a disc above ~45% rotor speed.
    const blurAmount = Math.max(0, Math.min(1, (spin - 0.35) / 0.4));
    blur.visible = blurAmount > 0.01;
    blur.material.opacity = 0.55 * blurAmount;
    if (blur.visible) blur.rotation.y = (rotorAngle * 0.5) % (Math.PI * 2);
    mainRotor.visible = blurAmount < 0.98;
  };
  return finishModel(kit, {
    body, turret: chinYaw, gun: chinPitch, mainRotor, tailRotor, rotorBlur: blur,
    mounts, seatAnchors, emitters, contacts, animate, wheels: [],
    controlAnchors, gunnerAnchors, cockpitControls: { leftHand: controlAnchors.left, rightHand: controlAnchors.right },
    muzzle: mounts[variant ? 'driver:chin' : 'gunner:chin'].muzzle, floorTop: 1.0, missiles, setMissiles,
    // The wheeled gear breaks away with the wreck: the belly settles this far.
    wreckDrop: 0.5,
  });
}
