import * as THREE from '../../vendor/three.module.js';
import { VoxelPart } from '../voxel-model/dsl.js';
import { VEHICLE_DEFS } from '../../../../shared/vehicle-defs.js';
import { blueprint, createKit, buildSeatAnchors, buildMounts, lightAnchor, finishModel, vehicleGeometryProfile } from './common.js';
import { barrel, dishWheelProfile, wheelProfile, whip } from './round-parts.js';
import { JEEP_WHEEL } from '../jeep-cockpit.js';

export const JEEP_WHEELS = Object.freeze([
  { x: -0.94, z: -1.18, front: true }, { x: 0.94, z: -1.18, front: true },
  { x: -0.94, z: 1.16, front: false }, { x: 0.94, z: 1.16, front: false },
]);
export const JEEP_WHEEL_RADIUS = 0.45;

/**
 * The AT jeep's TOW launcher on the pintle (pitch part) and the missile nose
 * that shows in the tube mouth while the box holds a round. The tube mouth is
 * the def's muzzle; the optical sight hangs on its left, the traverse unit
 * and grips under its breech.
 */
function towLauncher(pintle) {
  const [px, py, pz] = pintle.pivot, front = pz - pintle.muzzle;
  const launcher = new VoxelPart('jeep-at-launcher', { pivot: pintle.pivot, grid: [px - 0.2, py - 0.2, pz] });
  launcher.box([px - 0.2, py - 0.2, front + 0.2], [px + 0.2, py + 0.2, pz + 0.6], 'drab', { tag: 'pintle' });
  launcher.box([px - 0.2, py - 0.2, front + 0.2], [px + 0.2, py + 0.2, front + 0.4], 'dark', { tag: 'pintle' });
  launcher.box([px - 0.2, py - 0.2, pz + 0.6], [px + 0.2, py + 0.2, pz + 0.8], 'gunmetal', { tag: 'pintle' });
  launcher.box([px - 0.4, py - 0.2, pz - 0.4], [px - 0.2, py + 0.2, pz + 0.4], 'gunmetal', { tag: 'pintle' });
  launcher.box([px - 0.4, py, pz - 0.6], [px - 0.2, py + 0.2, pz - 0.4], 'screen', { tag: 'pintle' });
  launcher.box([px - 0.2, py - 0.4, pz + 0.2], [px + 0.2, py - 0.2, pz + 0.6], 'dark', { tag: 'pintle' });
  launcher.userData.priority = { pintle: 85 };
  const round = new VoxelPart('jeep-at-round', { pivot: pintle.pivot, grid: [px - 0.2, py - 0.2, pz] });
  round.box([px - 0.2, py - 0.2, front], [px + 0.2, py + 0.2, front + 0.2], 'warhead', { tag: 'pintle' });
  round.userData.breaks = true;
  return { launcher, round };
}

// Hull-frame boxes snap to the 0.2 m grid: symmetric pairs use even tenths.
// Today's voxel jeep: the geometry profile's kill-switch branch (`?vehgeo=0`, round parts off).
function buildVoxelParts(type = 'jeep') {
  const pintle = VEHICLE_DEFS[type].mounts.pintle;
  const seats = Object.fromEntries(VEHICLE_DEFS[type].seats.map(seat => [seat.id, seat.position]));
  const hull = new VoxelPart('jeep-hull');
  // Chassis rails and the cabin floor (floorTop 0.8).
  hull.box([-0.6, 0.4, -2.0], [0.6, 0.6, 2.0], 'dark');
  hull.box([-0.8, 0.6, -0.6], [0.8, 0.8, 2.0], 'dark');
  // Wide flat bonnet over the engine bay, stepped back from the grille.
  hull.box([-0.8, 0.6, -2.0], [0.8, 1.2, -0.6], 'paint', { tag: 'hood' });
  hull.box([-0.8, 1.2, -1.8], [0.8, 1.4, -0.6], 'panel', { tag: 'hood' });
  // Slotted grille (recessed slots) with round lamps in its corners.
  for (const x of [-0.6, -0.2, 0.0, 0.4]) hull.carve([x, 0.6, -2.0], [x + 0.2, 1.0, -1.8]);
  hull.box([-0.6, 0.6, -1.8], [0.6, 1.0, -1.6], 'dark');
  // Bumper with tow hooks.
  hull.box([-1.0, 0.4, -2.2], [1.0, 0.6, -2.0], 'dark');
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'fender-front-left' : 'fender-front-right';
    hull.box([side < 0 ? -0.8 : 0.6, 0.8, -2.0], [side < 0 ? -0.6 : 0.8, 1.0, -1.8], 'head');
    hull.box([side < 0 ? -0.6 : 0.4, 0.4, -2.4], [side < 0 ? -0.4 : 0.6, 0.6, -2.2], 'steel');
    // Flared fenders over the front wheels.
    hull.box([side < 0 ? -1.2 : 0.8, 1.0, -1.8], [side < 0 ? -0.8 : 1.2, 1.2, -0.6], 'paint', { tag });
    hull.wedge([side < 0 ? -1.2 : 0.8, 0.8, -2.0], [side < 0 ? -0.8 : 1.2, 1.2, -1.8], 'paint', { along: 'z', slope: 'y', from: 0.5, to: 1, anchor: 1, tag });
    // Half doors with a running board, then the wide rear quarters over the back wheels.
    hull.box([side < 0 ? -1.0 : 0.8, 0.6, -0.6], [side < 0 ? -0.8 : 1.0, 1.2, 0.6], 'paint');
    hull.box([side < 0 ? -1.2 : 1.0, 0.6, -0.6], [side < 0 ? -1.0 : 1.2, 0.8, 0.6], 'dark');
    // Rubber trim along the half door's top edge.
    hull.rounds.box({ min: [side < 0 ? -1.01 : 0.79, 1.2, -0.6], max: [side < 0 ? -0.79 : 1.01, 1.25, 0.6], bevel: 0.02, axis: 'z', material: 'dark' });
    hull.box([side < 0 ? -1.2 : 0.8, 1.0, 0.6], [side < 0 ? -0.8 : 1.2, 1.4, 2.0], 'paint', { tag: side < 0 ? 'fender-rear-left' : 'fender-rear-right' });
    hull.box([side < 0 ? -1.2 : 1.0, 1.0, 1.8], [side < 0 ? -1.0 : 1.2, 1.2, 2.0], 'tail', { tag: side < 0 ? 'fender-rear-left' : 'fender-rear-right' });
    // Recognition panel on each door and on top of each rear quarter, roundel on its flank.
    hull.skin([side < 0 ? -1.2 : 0.8, 0.6, -0.6], [side < 0 ? -0.8 : 1.2, 1.2, 0.6], 'recog', { normal: [side, 0, 0], where: material => material === 'paint' });
    hull.skin([side < 0 ? -1.2 : 0.8, 1.2, 0.6], [side < 0 ? -0.8 : 1.2, 1.4, 1.8], 'recog', { normal: [0, 1, 0], where: material => material === 'paint' });
    hull.roundel([side * 1.2, 1.2, 1.3], 0.3, [side, 0, 0], { depth: 0.2 });
  }
  // Tailgate, spare wheel and jerrycan on the back.
  hull.box([-0.8, 0.6, 1.8], [0.8, 1.4, 2.0], 'paint', { tag: 'tailgate' });
  hull.cyl([0.4, 1.1, 2.1], 0.36, 0.2, 'z', 'rubber', { tag: 'spare' });
  hull.cyl([0.4, 1.1, 2.1], 0.18, 0.4, 'z', 'drab', { tag: 'spare' });
  hull.box([-0.6, 0.8, 2.0], [-0.2, 1.4, 2.2], 'canvas', { tag: 'jerrycan' });
  // Windscreen: cowl, outer posts, top rail and a centre post between two
  // panes. The frame is its own part: from the local driver's first-person
  // seat it folds away (VehicleView hides model.firstPersonHidden).
  hull.box([-1.0, 1.2, -0.6], [1.0, 1.4, -0.4], 'dark');
  const windscreen = new VoxelPart('jeep-windscreen');
  windscreen.box([-1.0, 1.4, -0.6], [-0.8, 2.0, -0.4], 'paint', { tag: 'windscreen' });
  windscreen.box([0.8, 1.4, -0.6], [1.0, 2.0, -0.4], 'paint', { tag: 'windscreen' });
  windscreen.box([-1.0, 2.0, -0.6], [1.0, 2.2, -0.4], 'paint', { tag: 'windscreen' });
  windscreen.box([-0.2, 1.4, -0.6], [0.2, 2.0, -0.4], 'dark', { tag: 'windscreen' });
  windscreen.box([-0.8, 1.4, -0.6], [-0.2, 2.0, -0.4], 'glass', { tag: 'windscreen' });
  windscreen.box([0.2, 1.4, -0.6], [0.8, 2.0, -0.4], 'glass', { tag: 'windscreen' });
  windscreen.userData.priority = { windscreen: 75 };
  // Seats from the def hips (cushion below, back behind).
  const cushion = (position, width = 0.4) => {
    const [x, y, z] = position;
    hull.box([x - width / 2, 0.8, z - 0.2], [x + width / 2, y - 0.15, z + 0.2], 'seat');
    hull.box([x - width / 2, y - 0.15, z + 0.2], [x + width / 2, y + 0.45, z + 0.4], 'seat');
  };
  cushion([-0.4, seats.driver[1], 0.0]);
  cushion([0.4, seats['front-passenger'][1], 0.0]);
  hull.box([-0.8, 0.8, 1.2], [-0.2, seats['rear-left'][1] - 0.15, 1.6], 'seat');
  hull.box([-0.8, seats['rear-left'][1] - 0.15, 1.6], [-0.2, seats['rear-left'][1] + 0.35, 1.8], 'seat');
  // Roll cage: a hoop behind the front seats, a rear hoop and side rails, and
  // the two antenna posts at the rear corners. Its own part: the side rails run
  // at seated eye height and the posts stand beside the rear seats' heads, so
  // from the local first-person seats it folds away like the windscreen.
  const rollcage = new VoxelPart('jeep-rollcage');
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? -1.0 : 0.8, x1 = side < 0 ? -0.8 : 1.0;
    rollcage.box([x0, 1.2, 0.4], [x1, 2.0, 0.6], 'gunmetal', { tag: 'rollbar' });
    rollcage.box([x0, 1.4, 1.6], [x1, 2.0, 1.8], 'gunmetal', { tag: 'rollbar' });
    rollcage.box([x0, 1.8, -0.4], [x1, 2.0, 1.8], 'gunmetal', { tag: 'rollbar' });
  }
  rollcage.box([-0.8, 1.8, 0.4], [0.8, 2.0, 0.6], 'gunmetal', { tag: 'rollbar' });
  for (const side of [-1, 1]) {
    for (let y = 1.4; y < 2.4; y += 0.2) rollcage.box([side < 0 ? -1.0 : 0.8, y, 1.8], [side < 0 ? -0.8 : 1.0, y + 0.2, 2.0], 'dark', { tag: 'antenna' });
  }
  rollcage.userData.priority = { rollbar: 60, antenna: 20 };
  // The pintle post on the rear bed and the gunner's standing plate behind it.
  hull.box([pintle.pivot[0] - 0.2, 0.8, pintle.pivot[2] - 0.2], [pintle.pivot[0] + 0.2, 1.0, pintle.pivot[2] + 0.2], 'gunmetal');
  hull.box([pintle.pivot[0] - 0.1, 1.0, pintle.pivot[2] - 0.1], [pintle.pivot[0] + 0.1, 1.9, pintle.pivot[2] + 0.1], 'gunmetal');
  hull.box([-0.2, 0.8, 0.8], [0.2, 0.9, 1.4], 'dark');
  // Radio set (its antennas stand with the roll cage below).
  hull.box([0.4, 0.8, 1.4], [0.8, 1.2, 1.8], 'drab');
  // AT jeep: two spare TOW rounds stowed in a rack beside the gunner.
  if (type === 'jeep_at') {
    hull.box([0.4, 0.8, 0.4], [0.8, 1.0, 1.4], 'drab');
    hull.box([0.4, 1.0, 0.4], [0.8, 1.2, 0.6], 'warhead');
  }
  // Air recognition: the whole bonnet top in the team colour, roundel on it.
  hull.skin([-0.8, 1.2, -1.8], [0.8, 1.4, -0.6], 'recog', { normal: [0, 1, 0], where: material => material === 'panel' });
  hull.roundel([0, 1.4, -1.2], 0.42, [0, 1, 0]);
  hull.userData.priority = { hood: 80, tailgate: 50, spare: 70, jerrycan: 40,
    'fender-front-left': 45, 'fender-front-right': 45, 'fender-rear-left': 45, 'fender-rear-right': 45 };

  // Steering wheel (spins with the steer input).
  const [sx, sy, sz] = JEEP_WHEEL.pivot;
  const steering = new VoxelPart('jeep-steering', { pivot: [sx, sy, sz], grid: [0, sy - 0.1, sz - 0.1] });
  steering.box([sx - 0.2, sy - 0.1, sz - 0.1], [sx + 0.2, sy + 0.1, sz + 0.1], 'dark');

  // Pintle: swivel ring (yaw) and the .50 HMG with its gun shield, ammo can
  // and spade grips (pitch).
  const [px, py, pz] = pintle.pivot;
  const swivel = new VoxelPart('jeep-pintle-swivel', { pivot: [px, 1.9, pz], grid: [px - 0.1, 0, pz - 0.1] });
  swivel.box([px - 0.1, 1.9, pz - 0.1], [px + 0.1, 2.1, pz + 0.1], 'steel', { tag: 'pintle' });
  swivel.box([px - 0.3, 1.9, pz - 0.3], [px + 0.3, 2.0, pz + 0.3], 'gunmetal', { tag: 'pintle' });
  const hmg = new VoxelPart('jeep-pintle-hmg', { pivot: pintle.pivot, grid: [px - 0.1, py - 0.1, pz] });
  hmg.box([px - 0.1, py - 0.1, pz - 0.4], [px + 0.1, py + 0.1, pz + 0.2], 'dark', { tag: 'pintle' });
  hmg.box([px - 0.1, py + 0.1, pz - 0.2], [px + 0.1, py + 0.2, pz + 0.2], 'gunmetal', { tag: 'pintle' });
  hmg.box([px - 0.1, py - 0.1, pz - pintle.muzzle + 0.2], [px + 0.1, py + 0.1, pz - 0.4], 'gunmetal', { tag: 'pintle' });
  hmg.box([px - 0.1, py - 0.1, pz - pintle.muzzle], [px + 0.1, py + 0.1, pz - pintle.muzzle + 0.2], 'dark', { tag: 'pintle' });
  // Gun shield: a tall plate with a side wing and a vision slot, the barrel through it.
  hmg.box([px - 0.3, py - 0.3, pz - 0.6], [px + 0.5, py + 0.5, pz - 0.4], 'paint', { tag: 'pintle' });
  hmg.box([px + 0.3, py - 0.3, pz - 0.4], [px + 0.5, py + 0.5, pz - 0.2], 'paint', { tag: 'pintle' });
  hmg.box([px - 0.1, py - 0.1, pz - 0.6], [px + 0.1, py + 0.1, pz - 0.4], 'gunmetal', { tag: 'pintle' });
  hmg.box([px + 0.1, py + 0.1, pz - 0.6], [px + 0.3, py + 0.3, pz - 0.4], 'dark', { tag: 'pintle' });
  hmg.box([px - 0.5, py - 0.3, pz - 0.2], [px - 0.1, py + 0.1, pz + 0.2], 'drab', { tag: 'pintle' });
  hmg.box([px - 0.3, py - 0.1, pz + 0.2], [px + 0.3, py + 0.1, pz + 0.4], 'dark', { tag: 'pintle' });
  hmg.userData.priority = { pintle: 85 };
  const tow = type === 'jeep_at' ? towLauncher(pintle) : null;

  // Wheels are authored at twice their size and meshed at half scale:
  // 0.1 m voxels give a round tyre, a painted rim and a hub (flush
  // faces keep the instanced wheel cheap).
  const wheel = new VoxelPart('jeep-wheel', { grid: [0, 0.1, 0.1] });
  wheel.userData.scale = 0.5;
  const r = JEEP_WHEEL_RADIUS * 2;
  wheel.cyl([0, 0, 0], r, 0.8, 'x', 'rubber', { hollow: 0.56 });
  wheel.cyl([0, 0, 0], 0.62, 0.8, 'x', 'drab');
  wheel.cyl([0, 0, 0], 0.24, 0.8, 'x', 'dark');
  // Charred tyres stay on the wreck: the hull settles onto them.
  wheel.userData.breaks = false;
  return { hull, windscreen, rollcage, steering, swivel, hmg: tow?.launcher ?? hmg, round: tow?.round ?? null, wheel };
}

/** A round headlamp bucket sunk into the bonnet face at `at` (its back inside the body), facing -Z. */
function headlamp(rounds, at, { r = 0.1, tag = null } = {}) {
  rounds.lathe({ at, axis: 'z', dir: -1, seg: 14, material: 'dark', tag, profile: [
    [0, 0, 0.6, 'dark'], [0, r, 0.7, 'dark'], [0.15, r, 1, 'dark'], [0.16, r * 1.02, 1, 'steel'], [0.19, r * 0.92, 1, 'steel'],
    [0.19, r * 0.8, 1, 'head'], [0.205, r * 0.55, 1, 'head'], [0.215, 0, 1, 'head']] });
}

/**
 * Tread blocks round a tyre (axle along X): two staggered rows of `count` flat-shaded blocks between
 * radius `inner` and `outer`, each row `half` metres wide from the centre line. An even count keeps the
 * wheel's bounds centred on its axle (no wobble).
 */
function tread(rounds, { inner, outer, count, half, gap = 0.02, material = 'rubber' }) {
  const pitch = Math.PI * 2 / count, w = outer * pitch * 0.27;
  for (const [row, x0, x1] of [[0, -half, -gap / 2], [1, gap / 2, half]]) {
    for (let i = 0; i < count; i++) {
      const a = (i + row * 0.5) * pitch, c = Math.cos(a), s = Math.sin(a);
      // round.js prisms along x take the polygon in (y, z).
      const p = (r, o) => [c * r - s * o, s * r + c * o];
      rounds.prism({ axis: 'x', polygon: [p(inner, -w), p(outer, -w * 0.8), p(outer, w * 0.8), p(inner, w)], range: [x0, x1], material });
    }
  }
}

/**
 * The AT jeep's TOW launcher with round parts: a lathed tube with a breech cap, a flared mouth and
 * a deep dark bore, clamp bands and a hazard band, a bevelled sight box with a recessed lens beside
 * it and the traverse drum under the breech. The missile nose sits in the bore (tip at the muzzle).
 */
function towLauncherRound(pintle) {
  const [px, py, pz] = pintle.pivot, front = pz - pintle.muzzle, rear = pz + 0.8, L = rear - front;
  const launcher = new VoxelPart('jeep-at-launcher', { pivot: pintle.pivot, grid: [px - 0.2, py - 0.2, pz] });
  const g = launcher.rounds, tag = 'pintle';
  g.lathe({ at: [px, py, rear], axis: 'z', dir: -1, seg: 16, tag, material: 'drab', profile: [
    [0, 0, 0.8, 'gunmetal'], [0, 0.12, 0.85, 'gunmetal'], [0.03, 0.165, 1, 'gunmetal'], [0.2, 0.165, 1, 'gunmetal'], [0.22, 0.15, 1],
    [L - 0.24, 0.15, 1, 'dark'], [L - 0.2, 0.175, 1, 'dark'], [L, 0.185, 1, 'dark'], [L, 0.14, 1, 'exhaust'],
    [L - 0.27, 0.135, 0.5, 'exhaust'], [L - 0.27, 0, 0.5, 'exhaust']] });
  for (const z of [pz + 0.38, pz - 0.12]) g.torus({ at: [px, py, z], axis: 'z', R: 0.152, r: 0.02, seg: 16, tube: 5, material: 'dark', tag });
  g.torus({ at: [px, py, front + 0.36], axis: 'z', R: 0.151, r: 0.012, seg: 16, tube: 4, material: 'hazard', tag });
  // Sight on the left, on a bracket; its lens looks down the bore.
  g.box({ min: [px - 0.42, py - 0.12, pz - 0.36], max: [px - 0.2, py + 0.14, pz + 0.3], bevel: 0.03, axis: 'z', material: 'gunmetal', tag });
  g.lathe({ at: [px - 0.31, py + 0.02, pz - 0.36], axis: 'z', dir: -1, seg: 12, tag, material: 'dark', profile: [
    [0, 0.085, 1, 'dark'], [0.07, 0.085, 1, 'dark'], [0.07, 0.065, 0.7, 'screen'], [0.03, 0, 0.7, 'screen']] });
  g.box({ min: [px - 0.21, py - 0.06, pz - 0.1], max: [px - 0.13, py + 0.06, pz + 0.12], bevel: 0.015, axis: 'z', material: 'gunmetal', tag });
  // Traverse drum and grips under the breech.
  g.lathe({ at: [px, py - 0.42, pz + 0.4], axis: 'y', seg: 12, tag, material: 'dark', profile: [[0, 0], [0, 0.12], [0.24, 0.12], [0.27, 0.07], [0.27, 0]] });
  for (const side of [-1, 1]) g.tube({ points: [[px + side * 0.14, py - 0.3, pz + 0.5], [px + side * 0.2, py - 0.3, pz + 0.62]], r: 0.022, seg: 6, material: 'dark', tag });
  launcher.userData.priority = { pintle: 85 };
  const round = new VoxelPart('jeep-at-round', { pivot: pintle.pivot, grid: [px - 0.2, py - 0.2, pz] });
  round.rounds.lathe({ at: [px, py, front + 0.22], axis: 'z', dir: -1, seg: 12, tag: 'pintle', material: 'warhead',
    profile: [[0, 0], [0, 0.12], [0.1, 0.12], [0.19, 0.045], [0.22, 0]] });
  round.userData.breaks = true;
  return { launcher, round };
}

/**
 * The jeep with round parts (geometry profile `round`): a smooth-skinned bonnet with flared front
 * fenders (swept arches), a grille of slats and round lamps; the tub stays crisp voxel plates (it
 * carries the recognition plates); treaded wheels with a wide drab dish; a tube roll cage with whips; a framed windscreen with thin panes, wipers and mirrors; a round HMG with a
 * thin shield (or the lathed TOW). Same nodes, anchors, tags and draw calls as the voxel jeep: the
 * bonnet is its own part (the skin mode is per part) and the windscreen and roll cage share one, so
 * the count stays at today's 8 (9 with the TOW round).
 */
function buildRoundParts(type = 'jeep') {
  const pintle = VEHICLE_DEFS[type].mounts.pintle;
  const seats = Object.fromEntries(VEHICLE_DEFS[type].seats.map(seat => [seat.id, seat.position]));
  const [px, py, pz] = pintle.pivot;

  // Tub, chassis, bumper, rear quarters, seats and stowage: today's voxels plus round hardware.
  const hull = new VoxelPart('jeep-hull');
  hull.box([-0.6, 0.4, -2.0], [0.6, 0.6, 2.0], 'dark');
  hull.box([-0.8, 0.6, -0.6], [0.8, 0.8, 2.0], 'dark');
  hull.box([-1.0, 0.4, -2.2], [1.0, 0.6, -2.0], 'dark');
  for (const side of [-1, 1]) {
    // Shackles on the bumper face instead of the steel tow-hook blocks.
    hull.rounds.box({ min: [side * 0.5 - 0.05, 0.43, -2.24], max: [side * 0.5 + 0.05, 0.57, -2.2], bevel: 0.015, axis: 'z', material: 'gunmetal' });
    hull.rounds.torus({ at: [side * 0.5, 0.45, -2.27], axis: 'x', R: 0.05, r: 0.016, seg: 10, tube: 5, material: 'steel' });
    const rearTag = side < 0 ? 'fender-rear-left' : 'fender-rear-right';
    hull.box([side < 0 ? -1.0 : 0.8, 0.6, -0.6], [side < 0 ? -0.8 : 1.0, 1.2, 0.6], 'paint');
    hull.box([side < 0 ? -1.2 : 1.0, 0.6, -0.6], [side < 0 ? -1.0 : 1.2, 0.8, 0.6], 'dark');
    // Rubber trim along the half door's top edge.
    hull.rounds.box({ min: [side < 0 ? -1.01 : 0.79, 1.2, -0.6], max: [side < 0 ? -0.79 : 1.01, 1.25, 0.6], bevel: 0.02, axis: 'z', material: 'dark' });
    hull.box([side < 0 ? -1.2 : 0.8, 1.0, 0.6], [side < 0 ? -0.8 : 1.2, 1.4, 2.0], 'paint', { tag: rearTag });
    // Square tail-lamp cluster as today (it is also part of the EAST side's orange read at range).
    hull.box([side < 0 ? -1.2 : 1.0, 1.0, 1.8], [side < 0 ? -1.0 : 1.2, 1.2, 2.0], 'tail', { tag: rearTag });
    hull.skin([side < 0 ? -1.2 : 0.8, 0.6, -0.6], [side < 0 ? -0.8 : 1.2, 1.2, 0.6], 'recog', { normal: [side, 0, 0], where: material => material === 'paint' });
    hull.skin([side < 0 ? -1.2 : 0.8, 1.2, 0.6], [side < 0 ? -0.8 : 1.2, 1.4, 1.8], 'recog', { normal: [0, 1, 0], where: material => material === 'paint' });
    hull.roundel([side * 1.2, 1.2, 1.3], 0.3, [side, 0, 0], { depth: 0.2 });
  }
  // Tailgate, dish spare wheel on its carrier, jerrycan, exhaust pipe.
  hull.box([-0.8, 0.6, 1.8], [0.8, 1.4, 2.0], 'paint', { tag: 'tailgate' });
  hull.rounds.lathe({ at: [0.4, 1.1, 2.12], axis: 'z', seg: 16, tag: 'spare', material: 'rubber', profile: dishWheelProfile({ radius: 0.36, width: 0.2, dish: 'gunmetal' }) });
  hull.rounds.tube({ points: [[0.4, 1.1, 1.99], [0.4, 1.1, 2.03]], r: 0.07, seg: 8, material: 'gunmetal', tag: 'spare' });
  hull.rounds.box({ min: [-0.6, 0.8, 2.0], max: [-0.2, 1.34, 2.2], bevel: 0.035, axis: 'z', material: 'canvas', tag: 'jerrycan' });
  hull.rounds.tube({ points: [[-0.5, 1.34, 2.1], [-0.5, 1.4, 2.1], [-0.3, 1.4, 2.1], [-0.3, 1.34, 2.1]], r: 0.014, seg: 5, bend: 0.03, material: 'dark', tag: 'jerrycan' });
  hull.rounds.tube({ points: [[0.72, 0.5, 1.5], [0.72, 0.5, 2.06]], r: 0.045, seg: 8, material: 'gunmetal' });
  hull.rounds.lathe({ at: [0.72, 0.5, 2.06], axis: 'z', seg: 8, material: 'exhaust', profile: [[0, 0.035], [-0.04, 0.035], [-0.04, 0]] });
  // Cowl under the windscreen.
  hull.box([-1.0, 1.2, -0.6], [1.0, 1.4, -0.4], 'dark');
  // Seats from the def hips (cushion below, back behind).
  const cushion = (position, width = 0.4) => {
    const [x, y, z] = position;
    hull.box([x - width / 2, 0.8, z - 0.2], [x + width / 2, y - 0.15, z + 0.2], 'seat');
    hull.box([x - width / 2, y - 0.15, z + 0.2], [x + width / 2, y + 0.45, z + 0.4], 'seat');
  };
  cushion([-0.4, seats.driver[1], 0.0]);
  cushion([0.4, seats['front-passenger'][1], 0.0]);
  hull.box([-0.8, 0.8, 1.2], [-0.2, seats['rear-left'][1] - 0.15, 1.6], 'seat');
  hull.box([-0.8, seats['rear-left'][1] - 0.15, 1.6], [-0.2, seats['rear-left'][1] + 0.35, 1.8], 'seat');
  // Pintle base plate and a round post up to the swivel; the gunner's standing plate behind it.
  hull.box([px - 0.2, 0.8, pz - 0.2], [px + 0.2, 1.0, pz + 0.2], 'gunmetal');
  hull.rounds.lathe({ at: [px, 1.0, pz], axis: 'y', seg: 10, material: 'gunmetal', profile: [[0, 0], [0, 0.11], [0.05, 0.11], [0.09, 0.065], [0.9, 0.065], [0.9, 0]] });
  hull.box([-0.2, 0.8, 0.8], [0.2, 0.9, 1.4], 'dark');
  // Radio set (its whips stand on the rear quarters, with the roll cage).
  hull.box([0.4, 0.8, 1.4], [0.8, 1.2, 1.8], 'drab');
  // AT jeep: two spare TOW rounds (grey sealed canisters) in a tray beside the gunner, noses forward.
  if (type === 'jeep_at') {
    hull.box([0.4, 0.8, 0.4], [0.8, 1.0, 1.4], 'drab');
    for (const x of [0.5, 0.7]) hull.rounds.lathe({ at: [x, 1.09, 1.38], axis: 'z', dir: -1, seg: 10, material: 'warhead', profile: [
      [0, 0, 0.8, 'gunmetal'], [0, 0.085, 1, 'gunmetal'], [0.05, 0.09, 1], [0.7, 0.09, 1, 'dark'], [0.74, 0.09, 1, 'gunmetal'], [0.8, 0.085, 1, 'gunmetal'], [0.82, 0, 1, 'gunmetal']] });
  }
  hull.userData.priority = { tailgate: 50, spare: 70, jerrycan: 40, 'fender-rear-left': 45, 'fender-rear-right': 45 };
  // No skin on the tub: it carries the recognition plates (doors, rear-quarter tops, roundels), and the
  // bevel's shading cost a tenth of the WEST team-colour pixels at 150 m (V2). It stays crisp voxel plates.

  // Bonnet: smooth skin over the solid engine block (rounded nose and hood edges); the team
  // recognition plate on the hood top stays one flat plate (skinned plate interiors never move).
  // The front fenders are swept arches over the wheels (a 1-voxel fender slab crumples under the skin).
  const bonnet = new VoxelPart('jeep-bonnet');
  bonnet.box([-0.8, 0.6, -2.0], [0.8, 1.2, -0.6], 'paint', { tag: 'hood' });
  bonnet.box([-0.8, 1.2, -2.0], [0.8, 1.4, -0.6], 'panel', { tag: 'hood' });
  // The engine bay floor over the rails: dark (its faces are hidden on the rails and behind the tub floor).
  bonnet.box([-0.6, 0.6, -1.6], [0.6, 0.8, -0.6], 'dark', { tag: 'hood' });
  // Grille: a recess with vertical slats in front of the dark radiator, round headlamps beside it. Slats
  // and lamps fly with the hood (the wreck keeps the radiator on the rails, nothing floating).
  bonnet.carve([-0.4, 0.6, -2.0], [0.4, 1.0, -1.8]);
  bonnet.box([-0.4, 0.6, -1.8], [0.4, 1.0, -1.6], 'dark');
  for (let i = 0; i < 5; i++) {
    const x = -0.32 + i * 0.16;
    bonnet.rounds.box({ min: [x - 0.028, 0.6, -1.96], max: [x + 0.028, 1.0, -1.86], bevel: 0.012, axis: 'y', material: 'gunmetal', tag: 'hood' });
  }
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'fender-front-left' : 'fender-front-right';
    headlamp(bonnet.rounds, [side * 0.7, 0.9, -1.9], { tag: 'hood' });
    const x = side * 1.0;
    bonnet.rounds.sweep({ points: [[x, 0.8, -1.99], [x, 1.13, -1.72], [x, 1.13, -0.8], [x, 0.8, -0.6]], w: 0.4, h: 0.12, r: 0.03, bend: 0.14, across: [1, 0, 0], material: 'paint', tag });
  }
  bonnet.skin([-0.8, 1.2, -1.8], [0.8, 1.4, -0.6], 'recog', { normal: [0, 1, 0], where: material => material === 'panel' });
  bonnet.roundel([0, 1.4, -1.2], 0.42, [0, 1, 0]);
  bonnet.userData.priority = { hood: 80, 'fender-front-left': 45, 'fender-front-right': 45 };
  bonnet.skin('smooth');

  // Windscreen and roll cage in one part (both fold away in first person): bevelled frame round two
  // thin panes with wipers, wing mirrors, a bent tube cage and two whip antennas on the rear quarters.
  const frame = new VoxelPart('jeep-frame');
  const fr = frame.rounds;
  {
    const tag = 'windscreen';
    // Posts and top rail as wide as today's voxel frame (it carries camo pixels at range), bevelled.
    for (const x of [-0.9, 0.9]) fr.box({ min: [x - 0.1, 1.4, -0.58], max: [x + 0.1, 2.1, -0.42], bevel: 0.04, material: 'paint', tag });
    fr.box({ min: [-1.0, 2.0, -0.58], max: [1.0, 2.2, -0.42], bevel: 0.04, axis: 'x', material: 'paint', tag });
    fr.box({ min: [-0.06, 1.4, -0.55], max: [0.06, 2.0, -0.45], bevel: 0.02, material: 'dark', tag });
    for (const [x0, x1] of [[-0.8, -0.06], [0.06, 0.8]]) {
      fr.box({ min: [x0, 1.4, -0.51], max: [x1, 2.0, -0.49], bevel: 0, axis: 'z', material: 'glass', tag });
      fr.tube({ points: [[(x0 + x1) / 2 - 0.25, 1.46, -0.53], [(x0 + x1) / 2 + 0.2, 1.62, -0.53]], r: 0.012, seg: 4, material: 'dark', tag });
    }
    for (const side of [-1, 1]) {
      fr.tube({ points: [[side * 0.99, 1.74, -0.5], [side * 1.08, 1.8, -0.52]], r: 0.014, seg: 5, material: 'dark', tag });
      fr.box({ min: [side * 1.155 - 0.045, 1.72, -0.55], max: [side * 1.155 + 0.045, 1.93, -0.51], bevel: 0.015, axis: 'z', material: 'dark', tag });
    }
  }
  {
    const tag = 'rollbar', sweep = points => fr.sweep({ points, round: true, w: 0.13, h: 0.13, sides: 8, bend: 0.16, material: 'gunmetal', tag });
    sweep([[-0.9, 1.2, 0.5], [-0.9, 1.95, 0.5], [0.9, 1.95, 0.5], [0.9, 1.2, 0.5]]);
    for (const side of [-1, 1]) {
      // Side rails: an oval 0.2 m wide like today's rail, so from above they still cover the inner edge of the
      // rear-quarter plates exactly as now (a round tube bares an extra sliver and changes the air-recognition shape).
      fr.sweep({ points: [[side * 0.9, 2.05, -0.45], [side * 0.9, 1.95, 1.7], [side * 0.9, 1.3, 1.7]], w: 0.2, h: 0.13, r: 0.06, bend: 0.16, across: [1, 0, 0], material: 'gunmetal', tag });
      whip(fr, [side * 0.9, 1.4, 1.9], 1.5, { tag: 'antenna', lean: [0, 0.12] });
      // Matching unit and spring at the whip's foot: the part of the antenna that still reads at range.
      fr.lathe({ at: [side * 0.9, 1.46, 1.9], axis: 'y', seg: 8, tag: 'antenna', material: 'dark', profile: [[0, 0], [0, 0.05], [0.3, 0.045], [0.34, 0.03], [0.5, 0.024], [0.5, 0]] });
    }
  }
  frame.userData.priority = { windscreen: 75, rollbar: 60, antenna: 20 };

  // Steering wheel: rim, three spokes and a hub (centred on its pivot; spins with the steer input).
  const [sx, sy, sz] = JEEP_WHEEL.pivot;
  const steering = new VoxelPart('jeep-steering', { pivot: [sx, sy, sz], grid: [0, sy - 0.1, sz - 0.1] });
  steering.rounds.torus({ at: [sx, sy, sz], axis: 'z', R: 0.18, r: 0.022, seg: 16, tube: 6, material: 'dark' });
  for (const a of [0, 2.1, 4.2]) steering.rounds.tube({ points: [[sx, sy, sz], [sx + Math.cos(a) * 0.17, sy + Math.sin(a) * 0.17, sz]], r: 0.014, seg: 4, caps: false, material: 'dark' });
  steering.rounds.lathe({ at: [sx, sy, sz], axis: 'z', dir: -1, seg: 8, material: 'gunmetal', profile: [[-0.03, 0], [-0.03, 0.04], [0.03, 0.04], [0.03, 0]] });

  // Pintle: a lathed swivel ring (yaw) and the round .50 HMG with its thin shield (pitch).
  const swivel = new VoxelPart('jeep-pintle-swivel', { pivot: [px, 1.9, pz], grid: [px - 0.1, 0, pz - 0.1] });
  swivel.rounds.lathe({ at: [px, 1.9, pz], axis: 'y', seg: 16, tag: 'pintle', material: 'gunmetal', profile: [
    [0, 0.07], [0, 0.29], [0.03, 0.31], [0.07, 0.29], [0.07, 0.07], [0.2, 0.07], [0.2, 0]] });
  const hmg = new VoxelPart('jeep-pintle-hmg', { pivot: pintle.pivot, grid: [px - 0.1, py - 0.1, pz] });
  {
    const g = hmg.rounds, tag = 'pintle';
    g.box({ min: [px - 0.08, py - 0.09, pz - 0.42], max: [px + 0.08, py + 0.1, pz + 0.22], bevel: 0.025, axis: 'z', material: 'dark', tag });
    g.box({ min: [px - 0.085, py + 0.1, pz - 0.2], max: [px + 0.085, py + 0.16, pz + 0.2], bevel: 0.015, axis: 'z', material: 'gunmetal', tag });
    barrel(g, [px, py, pz - 0.38], [[0.0, 0.065], [0.22, 0.065], [0.24, 0.04], [pintle.muzzle - 0.7, 0.035], [pintle.muzzle - 0.68, 0.05, 'dark'], [pintle.muzzle - 0.38, 0.055, 'dark']], { tag, seg: 10, bore: 0.55 });
    g.prism({ axis: 'z', polygon: [[px - 0.3, py - 0.3], [px + 0.48, py - 0.3], [px + 0.48, py + 0.42], [px + 0.4, py + 0.5], [px - 0.22, py + 0.5], [px - 0.3, py + 0.42]], range: [pz - 0.58, pz - 0.52], bevel: 0.015, material: 'paint', tag });
    g.prism({ axis: 'x', polygon: [[py - 0.3, pz - 0.52], [py + 0.42, pz - 0.52], [py + 0.34, pz - 0.22], [py - 0.3, pz - 0.22]], range: [px + 0.42, px + 0.48], bevel: 0.015, material: 'paint', tag });
    g.box({ min: [px + 0.12, py + 0.14, pz - 0.6], max: [px + 0.3, py + 0.22, pz - 0.5], bevel: 0, axis: 'z', material: 'dark', tag });
    // Ammo can on the left with its feed chute, spade grips behind the receiver.
    g.box({ min: [px - 0.44, py - 0.27, pz - 0.17], max: [px - 0.12, py + 0.07, pz + 0.17], bevel: 0.02, axis: 'x', material: 'drab', tag });
    g.tube({ points: [[px - 0.34, py + 0.07, pz], [px - 0.34, py + 0.12, pz], [px - 0.22, py + 0.12, pz], [px - 0.22, py + 0.07, pz]], r: 0.012, seg: 4, bend: 0.025, material: 'dark', tag });
    g.box({ min: [px - 0.13, py - 0.01, pz - 0.12], max: [px - 0.07, py + 0.07, pz + 0.08], bevel: 0.01, axis: 'x', material: 'gunmetal', tag });
    g.box({ min: [px - 0.15, py - 0.06, pz + 0.22], max: [px + 0.15, py + 0.03, pz + 0.27], bevel: 0.012, axis: 'x', material: 'dark', tag });
    for (const side of [-1, 1]) g.tube({ points: [[px + side * 0.13, py - 0.13, pz + 0.3], [px + side * 0.13, py + 0.03, pz + 0.3]], r: 0.022, seg: 6, material: 'dark', tag });
  }
  hmg.userData.priority = { pintle: 85 };
  const tow = type === 'jeep_at' ? towLauncherRound(pintle) : null;

  // Road wheel in true metres: tyre with bulged sidewalls, a wide recessed drab dish (as wide as today's
  // voxel rim: it carries team drab at range) and a dark hub.
  const wheel = new VoxelPart('jeep-wheel', { grid: [0, 0.1, 0.1] });
  const lugs = vehicleGeometryProfile(type).roundDetail !== 'low';
  wheel.rounds.lathe({ at: [0, 0, 0], axis: 'x', seg: lugs ? 16 : 20, material: 'rubber', profile: wheelProfile({ radius: lugs ? JEEP_WHEEL_RADIUS - 0.025 : JEEP_WHEEL_RADIUS, width: 0.4, rim: 0.7, hub: 0.2 }) });
  // Staggered tread blocks out to the def radius (full detail only; LOW keeps the slick tyre).
  if (lugs) tread(wheel.rounds, { inner: JEEP_WHEEL_RADIUS - 0.04, outer: JEEP_WHEEL_RADIUS, count: 12, half: 0.17 });
  // Charred tyres stay on the wreck: the hull settles onto them.
  wheel.userData.breaks = false;
  return { hull, bonnet, frame, steering, swivel, hmg: tow?.launcher ?? hmg, round: tow?.round ?? null, wheel };
}

/** Parts for the type under its geometry profile: round parts, or today's voxels. */
const buildParts = type => (vehicleGeometryProfile(type).round ? buildRoundParts(type) : buildVoxelParts(type));

/**
 * Light utility vehicle with an exposed crew and a pintle HMG (the AT jeep,
 * `type` 'jeep_at': a TOW launcher). Options: { team, material, glass, blur }.
 */
export function makeJeepModel(options = {}, type = 'jeep') {
  const parts = blueprint(type, () => buildParts(type));
  const { kit } = createKit(type, options);
  const { group } = kit;
  const body = kit.node(group, 'jeep-body', [0, 0, 0]);
  kit.part(body, parts.hull);
  // Round profile: the smooth-skinned bonnet is a part of its own on the body (skin modes are per part).
  if (parts.bonnet) kit.part(body, parts.bonnet);
  const windscreen = kit.node(body, 'jeep-windscreen', [0, 0, 0]);
  kit.part(windscreen, parts.windscreen ?? parts.frame);
  // Round profile: the roll cage shares the windscreen's part and node (one draw for both).
  let rollcage = windscreen;
  if (parts.rollcage) {
    rollcage = kit.node(body, 'jeep-rollcage', [0, 0, 0]);
    kit.part(rollcage, parts.rollcage);
  }
  const steering = kit.node(body, 'steering-wheel', parts.steering.pivot);
  kit.part(steering, parts.steering);
  steering.rotation.x = JEEP_WHEEL.tilt;
  const pintle = VEHICLE_DEFS[type].mounts.pintle;
  const swivel = kit.node(body, 'jeep-pintle-yaw', parts.swivel.pivot);
  // Ring and weapon have nodes of their own: they sit within arm's length of the
  // seats, so first person swaps them for the cockpit's detailed ones.
  const firstPersonRing = kit.node(swivel, 'jeep-pintle-ring', parts.swivel.pivot);
  kit.part(firstPersonRing, parts.swivel);
  const cradle = kit.node(swivel, 'jeep-pintle-pitch', pintle.pivot);
  const firstPersonPintle = kit.node(cradle, 'jeep-pintle-weapon', pintle.pivot);
  kit.part(firstPersonPintle, parts.hmg);
  // The TOW round in the tube mouth: shown while the box holds one (animate railAmmo).
  // Its shell folds away with the launcher; the node keeps saying whether one is up.
  const round = parts.round ? kit.node(cradle, 'jeep-at-round', pintle.pivot) : null;
  const roundShell = round ? kit.node(round, 'jeep-at-round-shell', pintle.pivot) : null;
  if (roundShell) kit.part(roundShell, parts.round);
  const grips = {
    left: kit.anchor(cradle, 'pintle-grip-left', [pintle.pivot[0] - 0.14, pintle.pivot[1] - 0.05, pintle.pivot[2] + 0.28]),
    right: kit.anchor(cradle, 'pintle-grip-right', [pintle.pivot[0] + 0.14, pintle.pivot[1] - 0.05, pintle.pivot[2] + 0.28]),
  };
  const wheelTransforms = JEEP_WHEELS.map(wheel => ({ position: [wheel.x, JEEP_WHEEL_RADIUS + 0.02, wheel.z], ...wheel }));
  const wheels = kit.instances(group, parts.wheel, wheelTransforms, 'jeep-wheels');
  const seatAnchors = buildSeatAnchors(kit, type, { body });
  const mounts = buildMounts(kit, type, { pintle: { yawNode: swivel, pitchNode: cradle, grips } });
  // Hands at a quarter to three, so the instruments read between them.
  const [wx, wy, wz] = JEEP_WHEEL.pivot, gripX = JEEP_WHEEL.radius * Math.cos(JEEP_WHEEL.grip), gripY = JEEP_WHEEL.radius * Math.sin(JEEP_WHEEL.grip);
  const wheelControls = { left: kit.anchor(steering, 'steering-grip-left', [wx - gripX, wy + gripY, wz]),
    right: kit.anchor(steering, 'steering-grip-right', [wx + gripX, wy + gripY, wz]) };
  const emitters = {
    exhaust: [{ node: kit.anchor(body, 'exhaust', [0.7, 0.5, 2.0]), direction: [0.2, 0, 1] }],
    dust: JEEP_WHEELS.filter(wheel => !wheel.front).map(wheel => kit.anchor(group, 'wheel-contact', [wheel.x, 0.05, wheel.z + 0.3])),
    tracks: JEEP_WHEELS.filter(wheel => !wheel.front).map(wheel => kit.anchor(group, 'tire-decal', [wheel.x, 0.02, wheel.z])),
    lights: [
      lightAnchor(kit, body, 'head', [-0.7, 0.9, -2.05]), lightAnchor(kit, body, 'head', [0.7, 0.9, -2.05]),
      lightAnchor(kit, body, 'tail', [-1.1, 1.1, 2.05], [0, 0, 1]), lightAnchor(kit, body, 'tail', [1.1, 1.1, 2.05], [0, 0, 1]),
    ],
    fire: [kit.anchor(body, 'engine-fire', [0, 1.3, -1.2])],
    cookoff: [kit.anchor(body, 'fuel-cookoff', [-0.4, 1.1, 2.1])],
  };
  const contacts = [-1.17, 1.16].map(z => ({ x: 0, z, radius: 0.6, stretch: 0.62, strength: 0.55, across: true }));
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), quaternion = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const unit = new THREE.Vector3(1, 1, 1);
  let spin = 0, steer = 0;
  const write = () => {
    wheelTransforms.forEach((transform, i) => {
      position.fromArray(transform.position);
      quaternion.setFromEuler(euler.set(spin, transform.front ? -steer : 0, 0, 'YXZ'));
      matrix.compose(position, quaternion, unit);
      wheels.setMatrixAt(i, matrix);
    });
    wheels.instanceMatrix.needsUpdate = true;
  };
  write();
  const animate = (dt, { speed = 0, visualSteer = 0, wreck = false, railAmmo = null } = {}) => {
    if (round && Number.isFinite(railAmmo)) round.visible = railAmmo > 0;
    if (wreck) return;
    const lastSpin = spin, lastSteer = steer;
    if (dt > 0 && Number.isFinite(speed)) spin = (spin - speed * dt / JEEP_WHEEL_RADIUS) % (Math.PI * 2);
    steer = Number.isFinite(visualSteer) ? Math.max(-0.6, Math.min(0.6, visualSteer)) : 0;
    steering.rotation.z = -steer * JEEP_WHEEL.spin;
    // Parked jeeps keep their wheel pose without re-uploading the instances.
    if (spin !== lastSpin || steer !== lastSteer) write();
  };
  return finishModel(kit, {
    body, mounts, seatAnchors, emitters, contacts, wheels: [wheels], animate,
    turret: swivel, gun: cradle, steeringWheel: steering, wheelControls,
    floorTop: 0.8,
    // Folded away from the local first-person seats (see VehicleView), where
    // jeep-cockpit.js draws its own frame, antennas, steering wheel, pintle ring and weapon.
    windscreen, rollcage, firstPersonRing, firstPersonPintle, towRound: round,
    firstPersonHidden: [...new Set([windscreen, rollcage]), steering, firstPersonRing, firstPersonPintle, ...(roundShell ? [roundShell] : [])],
  });
}

/** AT jeep: the jeep hull with a TOW launcher on the pintle. */
export const makeAtJeepModel = (options = {}) => makeJeepModel(options, 'jeep_at');
