// Engineer FPV drone (shared/fpv-rules.js): a 5-inch quad frame with its flight
// stack and strapped battery, the camera pod on its nose, a VTX antenna, the
// shaped charge slung under it and a team LED on its tail (the recognition
// colour, unlit by the scene, so it reads at night and against the sky). Meshed
// in 1.25 cm voxels (finePart). The four props are blur discs that spin up while
// it flies; the row's pitch and roll (fpvAttitude) tilt the whole frame. The
// HUD icon is rendered from this model (tools/render-hud-icon.mjs).
import * as THREE from '../../vendor/three.module.js';
import { teamScheme } from '../voxel-model/material.js';
import { blueprint, createKit, finePart, finishModel } from './common.js';

const V = 0.0125;
/** Motor centres (real metres, forward -Z). */
const MOTORS = Object.freeze([[-0.17, 0.13, -0.17], [0.17, 0.13, -0.17], [-0.17, 0.13, 0.17], [0.17, 0.13, 0.17]]);
const PROP_RADIUS = 0.11;
/** One LED material per team, shared by every drone (never disposed). */
const ledMaterials = new Map();
const ledMaterial = team => {
  if (!ledMaterials.has(team)) ledMaterials.set(team, new THREE.MeshBasicMaterial({ color: teamScheme(team).recog, toneMapped: false }));
  return ledMaterials.get(team);
};

function buildParts() {
  const frame = finePart('fpv-frame', V);
  // Two carbon plates on standoffs with the flight stack between them.
  frame.box([-0.05, 0.1, -0.09], [0.05, 0.1125, 0.1], 'dark');
  frame.box([-0.05, 0.15, -0.08], [0.05, 0.1625, 0.1], 'gunmetal');
  for (const x of [-0.04, 0.04]) for (const z of [-0.07, 0.08]) frame.box([x - 0.0125, 0.1125, z - 0.0125], [x + 0.0125, 0.15, z + 0.0125], 'brass');
  frame.box([-0.025, 0.1125, -0.025], [0.025, 0.1375, 0.05], 'interior');
  frame.box([0.025, 0.125, 0.0125], [0.0375, 0.1375, 0.025], 'screen');
  // Arms out to the motor bells, with a rubber skid under each tip.
  for (const [x, y, z] of MOTORS) {
    frame.rod([x * 0.2, 0.10625, z * 0.2], [x, 0.10625, z], 0.017, 'dark');
    frame.cyl([x, 0.10625, z], 0.032, 0.0125, 'y', 'dark');
    frame.cyl([x, 0.13, z], 0.031, 0.035, 'y', 'gunmetal');
    frame.cyl([x, 0.15625, z], 0.027, 0.0125, 'y', 'steel');
    frame.cyl([x, 0.16875, z], 0.01, 0.0125, 'y', 'brass');
    frame.box([x - 0.0125, 0.075, z - 0.0125], [x + 0.0125, 0.1, z + 0.0125], 'rubber');
  }
  // Battery on top: two team-coloured straps, a label and the power lead to the stack.
  frame.box([-0.0375, 0.1625, -0.05], [0.0375, 0.2125, 0.075], 'rotor');
  for (const z of [-0.025, 0.05]) {
    frame.box([-0.05, 0.1625, z - 0.0125], [-0.0375, 0.225, z + 0.0125], 'drab');
    frame.box([0.0375, 0.1625, z - 0.0125], [0.05, 0.225, z + 0.0125], 'drab');
    frame.box([-0.05, 0.2125, z - 0.0125], [0.05, 0.225, z + 0.0125], 'drab');
  }
  frame.box([-0.025, 0.2125, 0.0], [0.025, 0.225, 0.025], 'hazard');
  frame.rod([0.025, 0.1875, 0.08125], [0.03125, 0.15625, 0.09375], 0.00875, 'marking');
  // Camera pod between side plates on the nose, the lens glass forward.
  for (const x of [-0.04375, 0.04375]) frame.box([x - 0.00625, 0.1125, -0.13], [x + 0.00625, 0.175, -0.08], 'drab');
  frame.box([-0.0375, 0.12, -0.125], [0.0375, 0.1625, -0.09], 'dark');
  frame.cyl([0, 0.14375, -0.131], 0.022, 0.0125, 'z', 'steel');
  frame.cyl([0, 0.14375, -0.1438], 0.0125, 0.0125, 'z', 'warhead');
  // VTX antenna with its red cap, angled up off the tail.
  frame.rod([0, 0.16, 0.095], [0, 0.245, 0.15], 0.01, 'dark');
  frame.rod([0, 0.245, 0.15], [0, 0.26, 0.16], 0.0125, 'marking');

  // The charge: an RPG warhead slung under the frame, nose forward, tied on with two bands.
  const charge = finePart('fpv-charge', V);
  const along = (z, radius, depth, material) => charge.cyl([0, 0.05, z], radius, depth, 'z', material);
  along(-0.02, 0.045, 0.15, 'drab');
  along(-0.10625, 0.036, 0.025, 'drab');
  along(-0.13125, 0.027, 0.025, 'warhead');
  along(-0.15625, 0.019, 0.025, 'warhead');
  along(-0.18125, 0.011, 0.025, 'brass');
  along(-0.0625, 0.047, 0.025, 'hazard');
  along(0.08, 0.022, 0.05, 'gunmetal');
  along(0.12, 0.015, 0.05, 'gunmetal');
  charge.box([-0.045, 0.04375, 0.11], [0.045, 0.05625, 0.14], 'steel');
  charge.box([-0.00625, 0.0125, 0.11], [0.00625, 0.0875, 0.14], 'steel');
  for (const z of [-0.0375, 0.0375]) charge.box([-0.0125, 0.0875, z - 0.00625], [0.0125, 0.1, z + 0.00625], 'rubber');
  return { frame: frame.part, charge: charge.part };
}

/** The FPV drone. Options: { team, material, glass, blur }. */
export function makeFpvModel(options = {}) {
  const type = 'fpv';
  const parts = blueprint(type, buildParts);
  const { kit, team } = createKit(type, options);
  const { group } = kit;
  const body = kit.node(group, 'fpv-body', [0, 0, 0]);
  kit.part(body, parts.frame);
  kit.part(body, parts.charge);
  const discs = MOTORS.map((m, i) => {
    const node = kit.node(body, `fpv-prop-${i}`, [m[0], m[1] + 0.045, m[2]]);
    return kit.blurDisc(node, PROP_RADIUS, `fpv-prop-blur-${i}`);
  });
  // Team LED: an unlit cube on the tail, so a drone overhead reads friend or foe.
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.03, 0.035), ledMaterial(team));
  led.name = 'fpv-led';
  led.position.set(0, 0.175, 0.105);
  led.userData.ownedGeometry = true;
  body.add(led);
  kit.extraMeshes.push(led);
  let clock = 0;
  const animate = (dt, { wreck = false } = {}) => {
    clock += Math.max(0, Math.min(0.1, dt || 0));
    for (const disc of discs) {
      disc.visible = !wreck;
      if (disc.material) disc.material.opacity = 0.32;
    }
    // A slow blink (2 Hz) so the eye catches it; a wreck goes dark.
    led.visible = !wreck && (clock * 2) % 1 < 0.7;
  };
  return finishModel(kit, {
    body, mounts: {}, seatAnchors: {}, wheels: [], contacts: [], animate,
    emitters: { exhaust: [], dust: [], tracks: [], lights: [], fire: [], cookoff: [] },
    floorTop: 0,
  });
}
