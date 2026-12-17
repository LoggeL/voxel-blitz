// Invasion's single-seat gunship: the attack helicopter's airframe in a dark armed
// livery, with a three-barrel 30 mm chin gun, a mast radome, cockpit side armour,
// loaded inboard racks and a belly gun for a second crewman.
import { VoxelPart } from '../voxel-model/dsl.js';
import { VEHICLE_DEFS } from '../../../../shared/vehicle-defs.js';
import { makeHelicopterModel, HELICOPTER_ROTOR } from './helicopter.js';

const TYPE = 'gunship';

function chinGun(chin, round) {
  const [cx, cy, cz] = chin.pivot, tag = 'chin';
  const part = new VoxelPart('gunship-chin-gun', { pivot: chin.pivot, grid: [cx - 0.1, cy - 0.1, cz] });
  if (!round) {
    part.box([cx - 0.3, cy - 0.3, cz - 0.4], [cx + 0.3, cy + 0.1, cz + 0.2], 'dark', { tag });
    part.box([cx - 0.1, cy - 0.1, cz - chin.muzzle], [cx + 0.1, cy + 0.1, cz - 0.4], 'gunmetal', { tag });
  } else {
    const r = part.rounds;
    r.box({ min: [cx - 0.21, cy - 0.19, cz - 0.42], max: [cx + 0.21, cy + 0.15, cz + 0.26], material: 'dark', bevel: 0.03, tag });
    r.box({ min: [cx - 0.16, cy + 0.11, cz - 0.34], max: [cx + 0.16, cy + 0.19, cz + 0.18], material: 'gunmetal', bevel: 0, tag });
    for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 + i * Math.PI * 2 / 3, x = cx + Math.cos(a) * 0.075, y = cy - 0.01 + Math.sin(a) * 0.075;
      r.lathe({ at: [x, y, cz - 0.4], axis: 'z', dir: -1, seg: 7, tag, material: 'gunmetal',
        profile: [[0, 0], [0, 0.038], [chin.muzzle - 0.52, 0.036, 1, 'steel'], [chin.muzzle - 0.5, 0.048, 1, 'dark'], [chin.muzzle - 0.4, 0.048, 1, 'dark'], [chin.muzzle - 0.4, 0]] });
    }
    for (const z of [0.72, 1.3]) {
      r.lathe({ at: [cx, cy - 0.01, cz - z], axis: 'z', dir: -1, seg: 10, tag, material: 'steel', profile: [[0, 0], [0, 0.135], [0.07, 0.135], [0.07, 0]] });
    }
  }
  part.userData.priority = { chin: 60 };
  return part;
}

/** Fixed armament and armour that rides the hull: everything that tells the gunship from the attack helicopter. */
function armament(round) {
  const part = new VoxelPart('gunship-armament');
  const [hx, hy, hz] = HELICOPTER_ROTOR.hub;
  if (!round) {
    part.box([hx - 0.6, hy + 0.3, hz - 0.6], [hx + 0.6, hy + 0.7, hz + 0.6], 'dark', { tag: 'radome' });
    for (const side of [-1, 1]) {
      const tag = side < 0 ? 'wing-left' : 'wing-right';
      part.box([side < 0 ? -1.0 : 0.8, 1.0, -2.0], [side < 0 ? -0.8 : 1.0, 1.6, -0.2], 'dark');
      part.box([side < 0 ? -1.0 : 0.6, 0.8, -0.6], [side < 0 ? -0.6 : 1.0, 1.2, 0.6], 'gunmetal', { tag });
    }
    return part;
  }
  const s = part.rounds;
  // Fire-control radome on the mast, above the blades.
  s.lathe({ at: [hx, hy + 0.22, hz], axis: 'y', seg: 16, tag: 'radome', material: 'dark',
    profile: [[0, 0], [0, 0.1], [0.2, 0.1], [0.24, 0.52], [0.34, 0.62], [0.52, 0.6], [0.66, 0.42], [0.72, 0]] });
  s.lathe({ at: [hx, hy + 0.56, hz], axis: 'y', seg: 16, tag: 'radome', material: 'hazard', profile: [[0, 0.615], [0.05, 0.62], [0.05, 0.6], [0, 0.6]] });
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'wing-left' : 'wing-right';
    // Bolt-on cockpit armour with a hazard stripe.
    const x0 = side < 0 ? -0.93 : 0.79, x1 = side < 0 ? -0.79 : 0.93;
    s.box({ min: [x0, 0.78, -2.05], max: [x1, 1.5, -0.25], material: 'gunmetal', bevel: 0.03 });
    s.box({ min: [side < 0 ? -0.95 : 0.93, 1.06, -1.9], max: [side < 0 ? -0.93 : 0.95, 1.16, -0.4], material: 'hazard', bevel: 0 });
    // Inboard rack under the wing root: two more loaded tubes of rockets.
    const px = side * 0.98;
    for (const [dx, dy] of [[0, 0], [side * 0.02, -0.3]]) {
      s.lathe({ at: [px + dx, 1.02 + dy, 0.62], axis: 'z', dir: -1, seg: 10, tag, material: 'dark',
        profile: [[0, 0], [0, 0.11], [0.1, 0.145], [1.2, 0.145], [1.26, 0.13], [1.26, 0.04, 1, 'warhead'], [1.42, 0, 1, 'steel']] });
    }
    s.box({ min: [px - 0.05, 1.1, -0.35], max: [px + 0.05, 1.42, 0.3], material: 'gunmetal', bevel: 0, tag });
    // Ammunition chute from the fuselage to the chin mount.
    s.tube({ points: [[side * 0.5, 0.62, -1.2], [side * 0.34, 0.5, -1.75], [side * 0.2, 0.5, -2.25]], r: 0.075, seg: 6, material: 'gunmetal' });
  }
  return part;
}

function bellyYaw(belly, round) {
  const [bx, by, bz] = belly.pivot, tag = 'belly';
  const part = new VoxelPart('gunship-belly-yaw', { pivot: belly.pivot, grid: [bx - 0.1, by - 0.1, bz - 0.1] });
  if (!round) { part.box([bx - 0.3, by - 0.1, bz - 0.3], [bx + 0.3, by + 0.3, bz + 0.3], 'gunmetal', { tag }); return part; }
  part.rounds.lathe({ at: [bx, by - 0.2, bz], axis: 'y', seg: 12, tag, material: 'gunmetal',
    profile: [[0, 0], [0.04, 0.2], [0.18, 0.3], [0.34, 0.27], [0.46, 0.14], [0.5, 0]] });
  return part;
}

function bellyGun(belly, round) {
  const [bx, by, bz] = belly.pivot, tag = 'belly';
  const part = new VoxelPart('gunship-belly-gun', { pivot: belly.pivot, grid: [bx - 0.1, by - 0.1, bz] });
  if (!round) { part.box([bx - 0.1, by - 0.1, bz - belly.muzzle], [bx + 0.1, by + 0.1, bz - 0.2], 'dark', { tag }); return part; }
  part.rounds.lathe({ at: [bx, by, bz - 0.22], axis: 'z', dir: -1, seg: 8, tag, material: 'dark',
    profile: [[0, 0], [0, 0.07], [0.12, 0.07], [0.14, 0.04], [belly.muzzle - 0.34, 0.038], [belly.muzzle - 0.32, 0.055], [belly.muzzle - 0.22, 0.055], [belly.muzzle - 0.22, 0]] });
  return part;
}

const VARIANT = Object.freeze({
  type: TYPE,
  parts(parts) {
    const def = VEHICLE_DEFS[TYPE], round = parts.round === true;
    return { ...parts, chinGun: chinGun(def.mounts.chin, round), armament: armament(round),
      bellyYaw: bellyYaw(def.mounts.belly, round), bellyGun: bellyGun(def.mounts.belly, round) };
  },
  /** Extra nodes and mount rigs on the finished airframe. */
  rig(kit, body, parts) {
    const belly = VEHICLE_DEFS[TYPE].mounts.belly;
    kit.part(body, parts.armament);
    const yawNode = kit.node(body, 'gunship-belly-yaw', belly.pivot);
    kit.part(yawNode, parts.bellyYaw);
    const pitchNode = kit.node(yawNode, 'gunship-belly-pitch', belly.pivot);
    kit.part(pitchNode, parts.bellyGun);
    return { belly: { yawNode, pitchNode } };
  },
});

/** VehicleView factory for `gunship` rows. */
export function makeGunshipModel(options = {}) {
  return makeHelicopterModel(options, VARIANT);
}
