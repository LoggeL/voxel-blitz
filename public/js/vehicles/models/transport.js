import { VoxelPart } from '../voxel-model/dsl.js';
import { VEHICLE_DEFS } from '../../../../shared/vehicle-defs.js';
import { blueprint, createKit, buildSeatAnchors, buildMounts, lightAnchor, finishModel, vehicleGeometryProfile } from './common.js';
import { rotorPart } from './helicopter.js';
import { buildTransportMainRotor, buildTransportTailRotor } from './transport-rotors.js';
import { buildTransportDoorMiniguns, dressTransportHull } from './transport-trim.js';

export const TRANSPORT_ROTOR = Object.freeze({ hub: [0, 3.3, -0.2], radius: 6, tail: [0.3, 2.5, 4.3], tailRadius: 1 });

const PAINT = material => material === 'paint' || material === 'panel';
// Match the 0.4.0 Tank's crisp beveled armour skin (glass stays unskinned in rounds).
const TRANSPORT_SKIN = Object.freeze({ clamp: 0.22, sigma: 0.48 });

// Legacy ?vehgeo=0 fallback: exact original voxel transport helicopter, byte for byte.
function buildVoxelParts() {
  const def = VEHICLE_DEFS.transport;
  const hull = new VoxelPart('transport-hull');
  // Boxy utility fuselage with a rounded glazed nose.
  hull.loft([[-3.8, 0.5, 0.8, 1.6, 2], [-3.2, 0.9, 0.6, 2.1, 3], [-2.4, 1.1, 0.5, 2.5, 6],
    [1.8, 1.1, 0.5, 2.6, 8], [2.4, 0.8, 0.9, 2.5, 5]], 'paint');
  // Cockpit glazing: the outer layer of the nose, framed into panes, over a
  // painted sill.
  // Hollow: the crew sees out through the whole glazed nose.
  hull.loft([[-3.5, 0.6, 1.0, 1.8, 2], [-2.8, 1.0, 1.0, 2.4, 3], [-1.8, 1.1, 1.0, 2.55, 6]], 'glass', { shell: 0.2, hollow: true });
  hull.paint([-2, 0, -4], [2, 1.2, 0], 'paint', { where: material => material === 'glass' });
  for (const z of [-3.0, -2.4]) hull.paint([-2, 1.2, z], [2, 3, z + 0.2], 'dark', { where: material => material === 'glass' });
  hull.paint([-0.2, 1.2, -4], [0.2, 3, -1.8], 'dark', { where: material => material === 'glass' });
  // Cockpit and cabin interior, floor at 0.7.
  hull.carve([-0.8, 0.7, -3.0], [0.8, 2.4, -1.8]);
  hull.carve([-1.0, 0.7, -1.8], [1.0, 2.4, 1.8]);
  hull.box([-1.0, 0.5, -3.0], [1.0, 0.7, 1.8], 'interior');
  hull.box([-0.8, 0.7, -3.0], [0.8, 1.4, -2.8], 'dark');
  hull.box([-0.6, 1.2, -2.8], [0.6, 1.4, -2.6], 'interior');
  // Instrument panel (its displays are CockpitOverlay's) and the centre console.
  hull.box([-0.8, 1.2, -2.6], [0.8, 1.6, -2.4], 'dark');
  hull.box([-0.2, 0.7, -2.4], [0.2, 1.2, -1.6], 'dark');
  // Wide sliding-door openings on both sides; the doors are slid back on rails.
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'door-left' : 'door-right';
    hull.carve([side < 0 ? -1.2 : 1.0, 0.7, -0.6], [side < 0 ? -1.0 : 1.2, 2.2, 1.2]);
    hull.box([side < 0 ? -1.4 : 1.2, 0.8, 1.2], [side < 0 ? -1.2 : 1.4, 2.2, 1.8], 'panel', { tag });
    hull.box([side < 0 ? -1.4 : 1.2, 1.4, 1.4], [side < 0 ? -1.2 : 1.4, 2.0, 1.6], 'glass', { tag });
    hull.box([side < 0 ? -1.4 : 1.2, 2.2, -0.6], [side < 0 ? -1.2 : 1.4, 2.4, 1.8], 'dark');
    hull.roundel([side * 1.4, 1.1, 1.5], 0.28, [side, 0, 0], { depth: 0.2, ring: 0.14 });
    // Door-gun post on the sill and the nav light ahead of the door.
    hull.box([side < 0 ? -1.4 : 1.2, 0.6, 0.0], [side < 0 ? -1.2 : 1.4, 1.2, 0.2], 'gunmetal');
    hull.box([side < 0 ? -1.4 : 1.2, 1.0, -1.0], [side < 0 ? -1.2 : 1.4, 1.2, -0.8], side < 0 ? 'navRed' : 'navGreen');
    // Recognition band behind the cockpit.
    hull.skin([side < 0 ? -1.4 : 0.0, 0.4, -1.8], [side < 0 ? 0.0 : 1.4, 2.8, -1.0], 'recog', { normal: [side, 0, 0], where: PAINT });
  }
  // Pilot and co-pilot seats, door gunners' jump seats, the rear bench.
  for (const x of [-0.36, 0.36]) {
    const [, y, z] = def.seats[0].position;
    hull.box([x - 0.2, 0.7, z - 0.2], [x + 0.2, y - 0.15, z + 0.2], 'seat');
    hull.box([x - 0.2, y - 0.15, z + 0.2], [x + 0.2, y + 0.65, z + 0.4], 'seat');
  }
  for (const seat of def.seats) {
    const [x, y, z] = seat.position;
    if (!seat.id.startsWith('door')) continue;
    const facing = Math.sign(x);
    hull.box([x - 0.2, 0.7, z - 0.2], [x + 0.2, y - 0.15, z + 0.2], 'seat');
    hull.box([x - 0.2 - facing * 0.2, y - 0.15, z - 0.2], [x + 0.2 - facing * 0.4, y + 0.55, z + 0.2], 'seat');
  }
  {
    const y = def.seats.find(seat => seat.id === 'rear-left').position[1];
    hull.box([-0.8, 0.7, 1.0], [0.8, y - 0.15, 1.4], 'seat');
    hull.box([-0.8, y - 0.15, 1.4], [-0.2, y + 0.65, 1.6], 'seat');
    hull.box([0.2, y - 0.15, 1.4], [0.8, y + 0.65, 1.6], 'seat');
    hull.box([-0.2, 0.7, 1.4], [0.2, y + 0.65, 1.6], 'dark');
  }
  // Twin engines on the cabin roof with dark intakes and exhausts, the mast fairing.
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'engine-left' : 'engine-right';
    hull.loft([[-1.0, 0.3, 2.5, 3.0, 4], [-0.6, 0.38, 2.45, 3.05, 5], [1.2, 0.38, 2.45, 3.05, 5], [1.6, 0.26, 2.55, 2.95, 3]], 'panel', { xOffset: side * 0.5, tag });
    hull.box([side < 0 ? -0.8 : 0.4, 2.6, -1.0], [side < 0 ? -0.4 : 0.8, 2.8, -0.8], 'dark', { tag });
    hull.box([side < 0 ? -1.0 : 0.6, 2.6, 1.2], [side < 0 ? -0.6 : 1.0, 2.8, 1.6], 'exhaust', { tag });
  }
  hull.box([-0.4, 2.6, -0.6], [0.4, 3.0, 0.4], 'panel');
  hull.box([-0.2, 3.0, -0.4], [0.2, 3.2, 0.0], 'gunmetal');
  // Tail boom, fin, split stabilizer (clear of the tail rotor), strobe. The
  // boom stays on the wreck; the stabilizer halves tear off.
  hull.loft([[2.0, 0.45, 1.5, 2.4, 4], [3.2, 0.32, 1.85, 2.45, 4], [4.4, 0.22, 2.05, 2.5, 4]], 'paint');
  hull.prism('x', [[3.8, 2.1], [4.2, 3.6], [4.6, 3.6], [4.6, 2.1]], [-0.2, 0.2], 'paint');
  hull.box([-1.2, 2.0, 3.6], [-0.2, 2.2, 4.0], 'paint', { tag: 'tail' });
  hull.box([0.4, 2.0, 3.6], [1.2, 2.2, 4.0], 'paint', { tag: 'tail' });
  hull.box([0.0, 2.4, 4.2], [0.2, 2.6, 4.4], 'gunmetal');
  hull.box([-0.2, 3.6, 4.4], [0.2, 3.8, 4.6], 'strobe');
  for (const side of [-1, 1]) hull.roundel([side * 0.4, 2.15, 2.9], 0.28, [side, 0, 0], { depth: 0.3, ring: 0.14 });
  // Air recognition: the fin, stabilizer halves and the cabin roof ahead of the mast in the team colour.
  hull.paint([-0.2, 2.6, 3.8], [0.2, 3.6, 4.6], 'recog', { where: PAINT });
  hull.paint([-1.2, 2.0, 3.6], [1.2, 2.2, 4.0], 'recog', { where: PAINT });
  hull.skin([-1.2, 2.2, -2.0], [1.2, 2.8, -0.8], 'recog', { normal: [0, 1, 0], where: PAINT });
  // Wheeled gear: mains under the cockpit, tail wheel under the boom.
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'gear-left' : 'gear-right';
    hull.box([side < 0 ? -1.4 : 1.0, 0.0, -2.2], [side < 0 ? -1.0 : 1.4, 0.4, -1.8], 'rubber', { tag });
    hull.box([side < 0 ? -1.4 : 1.2, 0.2, -2.0], [side < 0 ? -1.2 : 1.4, 0.4, -1.8], 'drab', { tag });
    hull.box([side < 0 ? -1.2 : 1.0, 0.4, -2.0], [side < 0 ? -1.0 : 1.2, 0.8, -1.8], 'gunmetal', { tag });
    hull.box([side < 0 ? -1.2 : 1.0, 0.6, -1.8], [side < 0 ? -1.0 : 1.2, 0.8, -1.4], 'gunmetal', { tag });
  }
  hull.box([-0.2, 0.0, 3.4], [0.2, 0.4, 3.8], 'rubber', { tag: 'tail' });
  hull.box([-0.2, 0.4, 3.4], [0.0, 2.0, 3.6], 'gunmetal', { tag: 'tail' });
  hull.box([-0.2, 0.4, -3.2], [0.2, 0.6, -2.8], 'head');
  hull.userData.priority = { tail: 100, 'door-left': 70, 'door-right': 70, 'engine-left': 60, 'engine-right': 60, 'gear-left': 35, 'gear-right': 35 };

  const rotor = rotorPart('transport-rotor', TRANSPORT_ROTOR.hub, TRANSPORT_ROTOR.radius);
  const [tx, ty, tz] = TRANSPORT_ROTOR.tail, tr = TRANSPORT_ROTOR.tailRadius;
  const tail = new VoxelPart('transport-tail-rotor', { pivot: TRANSPORT_ROTOR.tail, grid: [tx - 0.1, ty - 0.1, tz - 0.1] });
  tail.box([tx - 0.1, ty - tr, tz - 0.1], [tx + 0.1, ty + tr, tz + 0.1], 'rotor', { tag: 'tail-rotor' });
  tail.box([tx - 0.1, ty - 0.1, tz - tr], [tx + 0.1, ty + 0.1, tz + tr], 'rotor', { tag: 'tail-rotor' });
  tail.box([tx - 0.1, ty - 0.1, tz - 0.1], [tx + 0.3, ty + 0.1, tz + 0.1], 'gunmetal', { tag: 'tail-rotor' });
  tail.userData.priority = { 'tail-rotor': 65 };

  // Door miniguns: swivel post (yaw) and the six-barrel gun with its barrel
  // clamp, ammo can and spade grips (pitch), authored facing -Z.
  const guns = {};
  for (const mountId of ['door-left', 'door-right']) {
    const mount = def.mounts[mountId], [x, y, z] = mount.pivot, tag = mountId;
    const swivel = new VoxelPart(`transport-${mountId}-swivel`, { pivot: mount.pivot, grid: [x - 0.1, y - 0.1, z - 0.1] });
    swivel.box([x - 0.1, y - 0.3, z - 0.1], [x + 0.1, y, z + 0.1], 'steel', { tag });
    const gun = new VoxelPart(`transport-${mountId}-gun`, { pivot: mount.pivot, grid: [x - 0.1, y - 0.1, z] });
    gun.box([x - 0.1, y - 0.1, z - 0.3], [x + 0.1, y + 0.1, z + 0.3], 'dark', { tag });
    gun.box([x - 0.1, y - 0.1, z - mount.muzzle], [x + 0.1, y + 0.1, z - 0.3], 'gunmetal', { tag });
    gun.box([x - 0.3, y - 0.1, z - mount.muzzle + 0.2], [x + 0.3, y + 0.1, z - mount.muzzle + 0.4], 'dark', { tag });
    gun.box([x - 0.1, y - 0.3, z - mount.muzzle + 0.2], [x + 0.1, y + 0.3, z - mount.muzzle + 0.4], 'dark', { tag });
    gun.box([x - 0.3, y - 0.3, z - 0.1], [x - 0.1, y + 0.1, z + 0.3], 'drab', { tag });
    gun.box([x - 0.1, y - 0.1, z + 0.3], [x + 0.1, y + 0.3, z + 0.5], 'dark', { tag });
    gun.userData.priority = { [tag]: 55 };
    guns[mountId] = { swivel, gun, barrels: null };
  }
  return { hull, rotor, tail, guns };
}

/**
 * Upgraded 0.4.0 Tank-standard Transport Helicopter (`geo.round`):
 * beveled armoured utility fuselage, slanted multi-pane greenhouse canopy,
 * twin turbine nacelles with round intakes & angled exhaust diffusers,
 * detailed troop cabin interior & sliding doors, heavy wheeled oleo gear,
 * full main/tail rotor assemblies, and twin spinning 6-barrel M134 door miniguns.
 */
function buildRoundParts(geo) {
  const def = VEHICLE_DEFS.transport;
  const detailed = geo.roundDetail === 'full';
  const hull = new VoxelPart('transport-hull');

  // Lower sculpted nose tub tucked cleanly beneath the sloped round-parts armored
  // nose cowling (so zero voxel steps poke through the smooth hood!).
  hull.loft([
    [-3.6, 0.45, 0.76, 1.18, 2.5],
    [-3.1, 0.82, 0.62, 1.38, 3.5],
    [-2.4, 1.05, 0.5, 1.54, 6],
    [-1.8, 1.1, 0.5, 1.55, 6],
  ], 'paint');
  // Main utility assault fuselage with tumbled-home roofline (`y = 2.4..2.6`)
  // and aft taper into the tail boom.
  hull.loft([
    [-1.8, 1.1, 0.5, 2.6, 8],
    [1.8, 1.1, 0.5, 2.6, 8],
    [2.4, 0.8, 0.9, 2.5, 5],
  ], 'paint');
  // Solid armoured cabin side flanks & upper lintel beam (`x = ±1.0..±1.2, y = 0.5..2.4`)
  // leaving the tumbled-home roof bevel (`y = 2.4..2.6`) crisp and keeping the wide
  // sliding troop doorway (`z = -0.6..1.2, y = 0.7..2.2`) completely open.
  hull.box([-1.2, 0.5, -1.8], [1.2, 2.4, 1.8], 'paint');
  // Forward cockpit brow overhang meeting the slanted windshield header at z = -2.2.
  hull.box([-1.0, 2.4, -2.2], [1.0, 2.6, -1.8], 'paint');

  // Carve cockpit & troop cabin interior, floor slab at y = 0.7.
  hull.carve([-0.8, 0.7, -2.6], [0.8, 2.4, -1.8]);
  hull.carve([-1.0, 0.7, -1.8], [1.0, 2.4, 1.8]);
  hull.box([-1.0, 0.5, -2.8], [1.0, 0.7, 1.8], 'interior');
  hull.box([-0.8, 0.7, -2.8], [0.8, 1.4, -2.6], 'dark');

  // Wide open sliding-door bays (`x = ±1.0..±1.2, y = 0.7..2.2, z = -0.6..1.2`),
  // framed pilot side-door windows (`z = -1.6..-1.0, y = 1.6..2.2`),
  // and retracted sliding troop doors (`z = 1.2..1.8`, preserving door roundels).
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'door-left' : 'door-right';
    hull.carve([side < 0 ? -1.2 : 1.0, 0.7, -0.6], [side < 0 ? -1.0 : 1.2, 2.2, 1.2]);
    hull.carve([side < 0 ? -1.2 : 1.0, 1.6, -1.6], [side < 0 ? -1.0 : 1.2, 2.2, -1.0]);
    hull.box([side < 0 ? -1.4 : 1.2, 0.8, 1.2], [side < 0 ? -1.2 : 1.4, 2.2, 1.8], 'panel', { tag });
    // Carve the door window opening so the recessed rounds frame & thin glass sit cleanly inside.
    hull.carve([side < 0 ? -1.4 : 1.2, 1.4, 1.4], [side < 0 ? -1.2 : 1.4, 2.0, 1.6]);
    hull.roundel([side * 1.4, 1.1, 1.5], 0.28, [side, 0, 0], { depth: 0.2, ring: 0.14 });
  }

  // Twin upper turbine engine nacelles (`z = -0.8..1.4`, leaving the roof recog plate clear!).
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'engine-left' : 'engine-right';
    hull.loft([
      [-0.8, 0.34, 2.48, 3.04, 5],
      [1.2, 0.36, 2.48, 3.04, 5],
      [1.4, 0.28, 2.54, 2.98, 4],
    ], 'panel', { xOffset: side * 0.56, tag });
  }

  // Tapered tail boom & vertical fin (split airfoil stabilizers are authored in transport-trim.js).
  hull.loft([[2.0, 0.45, 1.5, 2.4, 4], [3.2, 0.32, 1.85, 2.45, 4], [4.4, 0.22, 2.05, 2.5, 4]], 'paint');
  hull.prism('x', [[3.8, 2.1], [4.2, 3.6], [4.6, 3.6], [4.6, 2.1]], [-0.2, 0.2], 'paint');
  for (const side of [-1, 1]) hull.roundel([side * 0.4, 2.15, 2.9], 0.28, [side, 0, 0], { depth: 0.3, ring: 0.14 });
  // Air recognition: vertical fin and tumbled-home roof band ahead of mast (exact v0 footprint).
  hull.paint([-0.2, 2.6, 3.8], [0.2, 3.6, 4.6], 'recog', { where: PAINT });
  hull.paint([-1.0, 2.4, -2.0], [1.0, 2.8, -1.0], 'recog', { where: PAINT });

  hull.userData.priority = { tail: 100, 'door-left': 70, 'door-right': 70, 'engine-left': 60, 'engine-right': 60, 'gear-left': 35, 'gear-right': 35 };

  // Dress hull with sculpted greenhouse, turbine intakes/diffusers, cabin interior,
  // wheeled oleo gear, sliding door trim, flare pods, searchlight, wire cutters & antennas.
  dressTransportHull(hull, def, detailed);
  hull.skin('bevel', TRANSPORT_SKIN);

  const rotor = buildTransportMainRotor(TRANSPORT_ROTOR.hub, TRANSPORT_ROTOR.radius, detailed);
  const tail = buildTransportTailRotor(TRANSPORT_ROTOR.tail, TRANSPORT_ROTOR.tailRadius, detailed);
  const guns = buildTransportDoorMiniguns(def, detailed);
  return { hull, rotor, tail, guns };
}

function buildParts() {
  const geo = vehicleGeometryProfile('transport');
  return geo.round ? buildRoundParts(geo) : buildVoxelParts();
}

/**
 * Transport helicopter: glazed cockpit, open cabin with two door miniguns,
 * rear passenger seats, fixed gear, main and tail rotors with a blur disc.
 */
export function makeTransportModel(options = {}) {
  const parts = blueprint('transport', buildParts);
  const { kit } = createKit('transport', options);
  const { group } = kit;
  const body = kit.node(group, 'transport-body', [0, 0, 0]);
  kit.part(body, parts.hull);
  const mainRotor = kit.node(body, 'transport-main-rotor', TRANSPORT_ROTOR.hub);
  kit.part(mainRotor, parts.rotor);
  const blur = kit.blurDisc(body, TRANSPORT_ROTOR.radius, 'transport-rotor-blur');
  blur.position.copy(mainRotor.position);
  const tailRotor = kit.node(body, 'transport-tail-rotor', TRANSPORT_ROTOR.tail);
  kit.part(tailRotor, parts.tail);
  const rigs = {};
  const spinners = [];
  for (const mountId of ['door-left', 'door-right']) {
    const mount = VEHICLE_DEFS.transport.mounts[mountId];
    const yawNode = kit.node(body, `transport-${mountId}-yaw`, mount.pivot);
    if (parts.guns[mountId].swivel) kit.part(yawNode, parts.guns[mountId].swivel);
    const pitchNode = kit.node(yawNode, `transport-${mountId}-pitch`, mount.pivot);
    kit.part(pitchNode, parts.guns[mountId].gun);
    let spinNode = null;
    if (parts.guns[mountId].barrels) {
      spinNode = kit.node(pitchNode, `transport-${mountId}-barrels`, mount.pivot);
      kit.part(spinNode, parts.guns[mountId].barrels);
      spinners.push({ node: spinNode, mountId, axis: 'z', maxRate: 52 });
    }
    // Rest pose points the gun out of its door.
    yawNode.rotation.y = mount.yawLimit ? mount.yawLimit[0] : 0;
    const [x, y, z] = mount.pivot;
    const grips = { left: kit.anchor(pitchNode, `${mountId}-grip-left`, [x - 0.14, y - 0.05, z + 0.35]),
      right: kit.anchor(pitchNode, `${mountId}-grip-right`, [x + 0.14, y - 0.05, z + 0.35]) };
    rigs[mountId] = { yawNode, pitchNode, ...(spinNode ? { spinNode } : {}), grips };
  }
  const seatAnchors = buildSeatAnchors(kit, 'transport', { body });
  const mounts = buildMounts(kit, 'transport', rigs);
  const controlAnchors = {
    left: kit.anchor(body, 'collective', [-0.66, 1.55, -1.0]), right: kit.anchor(body, 'cyclic', [-0.36, 1.6, -1.35]),
  };
  const emitters = {
    exhaust: [-0.8, 0.8].map(x => ({ node: kit.anchor(body, 'exhaust', [x, 2.7, 1.65]), direction: [Math.sign(x) * 0.5, 0.2, 1] })),
    rotor: { node: mainRotor, radius: TRANSPORT_ROTOR.radius },
    lights: [
      lightAnchor(kit, body, 'navRed', [-1.45, 1.1, -0.9], [-1, 0, 0]), lightAnchor(kit, body, 'navGreen', [1.45, 1.1, -0.9], [1, 0, 0]),
      lightAnchor(kit, body, 'strobe', [0, 3.85, 4.5], [0, 1, 0]), lightAnchor(kit, body, 'head', [0, 0.45, -3.25], [0, -0.3, -1]),
    ],
    flares: [-1.0, 1.0].map(x => ({ node: kit.anchor(body, 'flare-dispenser', [x, 1.4, 1.9]), direction: [Math.sign(x), -0.3, 0.7] })),
    fire: [kit.anchor(body, 'engine-fire', [0, 2.8, 0.6])],
    cookoff: [kit.anchor(body, 'fuel-cookoff', [0, 0.9, 0.6])],
    smokeTrail: kit.anchor(body, 'wreck-trail', [0, 2.6, 1.2]),
  };
  const contacts = [-1.2, 1.2].map(x => ({ x, z: -2.0, radius: 0.5, strength: 0.45, stretch: 1 }))
    .concat([{ x: 0, z: 3.6, radius: 0.35, strength: 0.35, stretch: 1 }]);
  let rotorAngle = 0, tailAngle = 0;
  const animate = (dt, { rotorSpeed = 0, wreck = false } = {}) => {
    const spin = wreck ? 0 : Math.max(0, Math.min(1, rotorSpeed));
    const step = Math.max(0, Math.min(0.1, dt || 0));
    rotorAngle = (rotorAngle + spin * 30 * step) % (Math.PI * 2);
    tailAngle = (tailAngle - spin * 55 * step) % (Math.PI * 2);
    mainRotor.rotation.y = rotorAngle;
    tailRotor.rotation.x = tailAngle;
    const blurAmount = Math.max(0, Math.min(1, (spin - 0.35) / 0.4));
    blur.visible = blurAmount > 0.01;
    blur.material.opacity = 0.55 * blurAmount;
    mainRotor.visible = blurAmount < 0.98;
  };
  return finishModel(kit, {
    body, mainRotor, tailRotor, rotorBlur: blur, mounts, seatAnchors, emitters, contacts, animate, wheels: [],
    controlAnchors, cockpitControls: { leftHand: controlAnchors.left, rightHand: controlAnchors.right },
    turret: rigs['door-left'].yawNode, gun: rigs['door-left'].pitchNode,
    muzzle: mounts['door-left:door-left'].muzzle, floorTop: 0.7,
    ...(spinners.length ? { anim: { spinners } } : {}),
    // Gear breaks away with the wreck: the belly settles this far.
    wreckDrop: 0.45,
  });
}
