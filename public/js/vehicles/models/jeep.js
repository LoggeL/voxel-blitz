import * as THREE from '../../vendor/three.module.js';
import { VoxelPart } from '../voxel-model/dsl.js';
import { VEHICLE_DEFS } from '../../../../shared/vehicle-defs.js';
import { blueprint, createKit, buildSeatAnchors, buildMounts, lightAnchor, finishModel, vehicleGeometryProfile } from './common.js';
import { JEEP_WHEEL } from '../jeep-cockpit.js';
import { JEEP_WHEELS, JEEP_WHEEL_RADIUS, buildJeepWheelPart, dressSpareWheel, makeJeepWheelSuspension } from './jeep-wheels.js';
import { dressChassis, dressBonnet, dressBody, dressInterior, dressFrame, dressSteeringWheel, dressSwivel, dressHmg, dressTow } from './jeep-trim.js';

export { JEEP_WHEELS, JEEP_WHEEL_RADIUS };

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

/**
 * The jeep with Tank-grade round parts & trim (geometry profile `round`):
 * crisp voxel tub preserving team recognition plates, smooth-skinned bonnet
 * with 7-slot grille, recessed lamps, side louvers and flared fenders,
 * undercarriage axles/diffs/leaf-springs/coilovers/brakes/skidplate/bullbar/winch,
 * deep-dish beadlock mud-terrain wheels + matching tailgate spare, sculpted 3D
 * interior & dash (auto-hidden in 1P), padded roll cage, tactical stowage, and
 * hyper-detailed pintle M2 HMG or TOW ATGM launcher. Same nodes, anchors, tags
 * and draw calls (8 jeep / 9 jeep_at) as the legacy voxel jeep.
 */
function buildRoundParts(type = 'jeep') {
  const geo = vehicleGeometryProfile(type);
  const detailed = geo.roundDetail === 'full';
  const pintle = VEHICLE_DEFS[type].mounts.pintle;
  const seats = Object.fromEntries(VEHICLE_DEFS[type].seats.map(seat => [seat.id, seat.position]));
  const [px, py, pz] = pintle.pivot;

  // Tub, chassis, bumper, rear quarters & recognition plates (unskinned so
  // team recog plates stay razor-crisp at 150 m; mechanical trim merges via rounds).
  const hull = new VoxelPart('jeep-hull');
  hull.box([-0.6, 0.4, -2.0], [0.6, 0.6, 2.0], 'dark');
  hull.box([-0.8, 0.6, -0.6], [0.8, 0.8, 2.0], 'dark');
  hull.box([-1.0, 0.4, -2.2], [1.0, 0.6, -2.0], 'dark');
  for (const side of [-1, 1]) {
    const rearTag = side < 0 ? 'fender-rear-left' : 'fender-rear-right';
    hull.box([side < 0 ? -1.0 : 0.8, 0.6, -0.6], [side < 0 ? -0.8 : 1.0, 1.2, 0.6], 'paint');
    hull.box([side < 0 ? -1.2 : 1.0, 0.6, -0.6], [side < 0 ? -1.0 : 1.2, 0.8, 0.6], 'dark');
    // Rubber trim along the half door's top edge.
    hull.rounds.box({ min: [side < 0 ? -1.01 : 0.79, 1.2, -0.6], max: [side < 0 ? -0.79 : 1.01, 1.25, 0.6], bevel: 0.015, axis: 'z', material: 'dark' });
    hull.box([side < 0 ? -1.2 : 0.8, 1.0, 0.6], [side < 0 ? -0.8 : 1.2, 1.4, 2.0], 'paint', { tag: rearTag });
    // Square tail-lamp cluster preserved for range readability (armored guards added in dressBody).
    hull.box([side < 0 ? -1.2 : 1.0, 1.0, 1.8], [side < 0 ? -1.0 : 1.2, 1.2, 2.0], 'tail', { tag: rearTag });
    hull.skin([side < 0 ? -1.2 : 0.8, 0.6, -0.6], [side < 0 ? -0.8 : 1.2, 1.2, 0.6], 'recog', { normal: [side, 0, 0], where: material => material === 'paint' });
    hull.skin([side < 0 ? -1.2 : 0.8, 1.2, 0.6], [side < 0 ? -0.8 : 1.2, 1.4, 1.8], 'recog', { normal: [0, 1, 0], where: material => material === 'paint' });
    hull.roundel([side * 1.2, 1.2, 1.3], 0.3, [side, 0, 0], { depth: 0.2 });
  }
  // Tailgate & windscreen cowl.
  hull.box([-0.8, 0.6, 1.8], [0.8, 1.4, 2.0], 'paint', { tag: 'tailgate' });
  hull.box([-1.0, 1.2, -0.6], [1.0, 1.4, -0.4], 'dark');
  dressChassis(hull, detailed);
  dressSpareWheel(hull, detailed);
  dressBody(hull, detailed, type);
  hull.userData.priority = { tailgate: 50, spare: 70, jerrycan: 40, 'fender-rear-left': 45, 'fender-rear-right': 45 };

  // Bonnet: smooth skin over the solid engine block; recognition plate & roundel stay crisp.
  const bonnet = new VoxelPart('jeep-bonnet');
  bonnet.box([-0.8, 0.6, -2.0], [0.8, 1.2, -0.6], 'paint', { tag: 'hood' });
  bonnet.box([-0.8, 1.2, -2.0], [0.8, 1.4, -0.6], 'panel', { tag: 'hood' });
  bonnet.box([-0.6, 0.6, -1.6], [0.6, 0.8, -0.6], 'dark', { tag: 'hood' });
  bonnet.carve([-0.4, 0.6, -2.0], [0.4, 1.0, -1.8]);
  bonnet.box([-0.4, 0.6, -1.8], [0.4, 1.0, -1.6], 'dark');
  dressBonnet(bonnet, detailed);
  bonnet.skin([-0.8, 1.2, -1.8], [0.8, 1.4, -0.6], 'recog', { normal: [0, 1, 0], where: material => material === 'panel' });
  bonnet.roundel([0, 1.4, -1.2], 0.42, [0, 1, 0]);
  bonnet.userData.priority = { hood: 80, 'fender-front-left': 45, 'fender-front-right': 45 };
  bonnet.skin('smooth');

  // Windscreen, padded roll cage, whips & exterior 3D dash in one part (folds away cleanly in 1P).
  const frame = new VoxelPart('jeep-frame');
  dressInterior(hull, frame, seats, detailed);
  dressFrame(frame, detailed);
  frame.userData.priority = { windscreen: 75, rollbar: 60, antenna: 20 };

  // Steering wheel (strictly centred on JEEP_WHEEL.pivot; spins with steer input).
  const [sx, sy, sz] = JEEP_WHEEL.pivot;
  const steering = new VoxelPart('jeep-steering', { pivot: [sx, sy, sz], grid: [0, sy - 0.1, sz - 0.1] });
  dressSteeringWheel(steering, detailed);

  // Pintle swivel turntable (yaw) & weapon (M2 HMG or TOW ATGM launcher + warhead).
  const swivel = new VoxelPart('jeep-pintle-swivel', { pivot: [px, 1.9, pz], grid: [px - 0.1, 0, pz - 0.1] });
  dressSwivel(swivel, detailed, pintle);

  let weapon, round = null;
  if (type === 'jeep_at') {
    weapon = new VoxelPart('jeep-at-launcher', { pivot: pintle.pivot, grid: [px - 0.2, py - 0.2, pz] });
    round = new VoxelPart('jeep-at-round', { pivot: pintle.pivot, grid: [px - 0.2, py - 0.2, pz] });
    dressTow(weapon, round, detailed, pintle);
    round.userData.breaks = true;
  } else {
    weapon = new VoxelPart('jeep-pintle-hmg', { pivot: pintle.pivot, grid: [px - 0.1, py - 0.1, pz] });
    dressHmg(weapon, detailed, pintle);
  }
  weapon.userData.priority = { pintle: 85 };

  // Deep-dish military beadlock mud-terrain wheel (instanced x4).
  const wheel = buildJeepWheelPart(detailed);
  return { hull, bonnet, frame, steering, swivel, hmg: weapon, round, wheel };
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
  const wheelSuspension = vehicleGeometryProfile(type).round ? makeJeepWheelSuspension() : null;
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), quaternion = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const unit = new THREE.Vector3(1, 1, 1);
  let spin = 0, steer = 0;
  const write = () => {
    wheelTransforms.forEach((transform, i) => {
      position.fromArray(transform.position);
      if (wheelSuspension) position.y += wheelSuspension.travel[i];
      quaternion.setFromEuler(euler.set(spin, transform.front ? -steer : 0, 0, 'YXZ'));
      matrix.compose(position, quaternion, unit);
      wheels.setMatrixAt(i, matrix);
    });
    wheels.instanceMatrix.needsUpdate = true;
    if (wheelSuspension) wheelSuspension.dirty = false;
  };
  write();
  const animate = (dt, { speed = 0, visualSteer = 0, wreck = false, railAmmo = null, firing = null } = {}) => {
    if (round && Number.isFinite(railAmmo)) round.visible = railAmmo > 0;
    if (wreck) { firstPersonPintle.position.z = 0; return; }
    const kick = Number.isFinite(firing?.pintle) ? Math.max(0, Math.min(1, firing.pintle)) : 0;
    firstPersonPintle.position.z = kick > 0.005 ? kick * (round ? 0.045 : 0.028) : 0;
    const lastSpin = spin, lastSteer = steer;
    if (dt > 0 && Number.isFinite(speed)) spin = (spin - speed * dt / JEEP_WHEEL_RADIUS) % (Math.PI * 2);
    steer = Number.isFinite(visualSteer) ? Math.max(-0.6, Math.min(0.6, visualSteer)) : 0;
    steering.rotation.z = -steer * JEEP_WHEEL.spin;
    // Parked jeeps keep their wheel pose without re-uploading the instances.
    if (spin !== lastSpin || steer !== lastSteer || wheelSuspension?.dirty) write();
  };
  return finishModel(kit, {
    body, mounts, seatAnchors, emitters, contacts, wheels: [wheels], wheelSuspension, animate,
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
