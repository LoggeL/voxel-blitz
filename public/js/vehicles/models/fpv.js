// Engineer FPV drone (shared/fpv-rules.js): a 5-inch quad frame with its flight
// stack and strapped battery, the tilted camera pod on its nose, a lollipop VTX
// antenna, the finned shaped charge slung under it and a team LED on its tail
// (the recognition colour, unlit by the scene, so it reads at night and against
// the sky). Under the round geometry profile, the airframe and warhead merge
// into one smooth draw call while 4 curved 3-blade propellers spin as one
// instanced draw call beneath the four blur discs (7 draws total, matching
// `?vehgeo=0`). The row's pitch and roll (fpvAttitude) tilt the whole frame.
// The HUD icon is rendered from this model (tools/render-hud-icon.mjs).
import * as THREE from '../../vendor/three.module.js';
import { VoxelPart } from '../voxel-model/dsl.js';
import { teamScheme } from '../voxel-model/material.js';
import { blueprint, createKit, finePart, finishModel, vehicleGeometryProfile } from './common.js';
import { dressAirframe, dressBattery, dressOpticsAndVtx, dressPropeller, dressWarhead } from './fpv-trim.js';

const V = 0.0125;
/** Motor centres (real metres, forward -Z). */
const MOTORS = Object.freeze([[-0.17, 0.13, -0.17], [0.17, 0.13, -0.17], [-0.17, 0.13, 0.17], [0.17, 0.13, 0.17]]);
/** Quad-X spin directions (CW / CCW alternating diagonal pairs). */
const PROP_DIR = Object.freeze([1, -1, -1, 1]);
const PROP_RADIUS = 0.11;
/** One LED material per team, shared by every drone (never disposed). */
const ledMaterials = new Map();
const ledMaterial = team => {
  if (!ledMaterials.has(team)) ledMaterials.set(team, new THREE.MeshBasicMaterial({ color: teamScheme(team).recog, toneMapped: false }));
  return ledMaterials.get(team);
};

/** Legacy 1.25 cm voxel FPV drone (`?vehgeo=0` kill-switch fallback). */
function buildVoxelParts() {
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
  return { frame: frame.part, charge: charge.part, prop: null };
}

/** Upgraded FPV combat drone under the round geometry profile (exact 7 draws). */
function buildRoundParts(detailed) {
  const frame = new VoxelPart('fpv-frame');
  dressAirframe(frame, MOTORS, detailed);
  dressBattery(frame, detailed);
  dressOpticsAndVtx(frame, detailed);
  dressWarhead(frame, detailed);

  const prop = new VoxelPart('fpv-prop');
  dressPropeller(prop, PROP_RADIUS);
  return { frame, charge: null, prop };
}

function buildParts() {
  const geo = vehicleGeometryProfile('fpv');
  return geo.round ? buildRoundParts(geo.roundDetail === 'full') : buildVoxelParts();
}

/** The FPV drone. Options: { team, material, glass, blur }. */
export function makeFpvModel(options = {}) {
  const type = 'fpv';
  const parts = blueprint(type, buildParts);
  const { kit, team } = createKit(type, options);
  const { group } = kit;
  const body = kit.node(group, 'fpv-body', [0, 0, 0]);
  kit.part(body, parts.frame);
  if (parts.charge) kit.part(body, parts.charge);

  // Instanced curved 3-blade propellers (round profile: 1 draw for all 4 spinning props).
  const propTransforms = parts.prop
    ? MOTORS.map((m, i) => ({ position: [m[0], m[1] + 0.037, m[2]], phase: i * 0.85, dir: PROP_DIR[i] }))
    : null;
  const propsMesh = parts.prop ? kit.instances(body, parts.prop, propTransforms, 'fpv-props') : null;

  const propNodes = [];
  const discs = MOTORS.map((m, i) => {
    const node = kit.node(body, `fpv-prop-${i}`, [m[0], m[1] + 0.045, m[2]]);
    propNodes.push(node);
    return kit.blurDisc(node, PROP_RADIUS, `fpv-prop-blur-${i}`);
  });

  // Team LED: unlit tail beacon so a drone overhead reads friend or foe at night and range.
  const ledGeo = parts.prop ? new THREE.SphereGeometry(0.017, 10, 8) : new THREE.BoxGeometry(0.035, 0.03, 0.035);
  const led = new THREE.Mesh(ledGeo, ledMaterial(team));
  led.name = 'fpv-led';
  led.position.set(parts.prop ? 0.010 : 0, parts.prop ? 0.178 : 0.175, parts.prop ? 0.106 : 0.105);
  led.userData.ownedGeometry = true;
  body.add(led);
  kit.extraMeshes.push(led);

  const matrix = new THREE.Matrix4(), pos = new THREE.Vector3(), quat = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const unit = new THREE.Vector3(1, 1, 1);
  let clock = 0, spinAngle = 0;
  const writeProps = () => {
    if (!propsMesh) return;
    for (let i = 0; i < propTransforms.length; i++) {
      const t = propTransforms[i];
      pos.fromArray(t.position);
      quat.setFromEuler(euler.set(0, t.phase + spinAngle * t.dir, 0));
      matrix.compose(pos, quat, unit);
      propsMesh.setMatrixAt(i, matrix);
    }
    propsMesh.instanceMatrix.needsUpdate = true;
  };
  writeProps();

  const animate = (dt, { wreck = false, speed = 0, rotorSpeed = null } = {}) => {
    const step = Math.max(0, Math.min(0.1, dt || 0));
    clock += step;
    // Always spin while alive (or driven by rotorSpeed / flight speed from VehicleView).
    const thrust = wreck ? 0 : Math.max(0.65, Number.isFinite(rotorSpeed) && rotorSpeed > 0 ? rotorSpeed : 0.85, Math.min(1.4, 0.7 + Math.abs(speed || 0) * 0.03));
    if (propsMesh && !wreck && step > 0) {
      spinAngle = (spinAngle + step * 36 * thrust) % (Math.PI * 2);
      writeProps();
    }
    for (let i = 0; i < discs.length; i++) {
      const disc = discs[i];
      disc.visible = !wreck;
      if (disc.material) disc.material.opacity = propsMesh ? 0.24 : 0.32;
      if (!wreck && step > 0) propNodes[i].rotation.y = (propNodes[i].rotation.y + step * 26 * PROP_DIR[i]) % (Math.PI * 2);
    }
    // A crisp 2 Hz blink so the eye catches it; a wreck goes dark.
    led.visible = !wreck && (clock * 2) % 1 < 0.7;
  };

  return finishModel(kit, {
    body, mounts: {}, seatAnchors: {}, wheels: [], contacts: [], animate,
    propBlades: propsMesh, propBlurs: discs, statusLed: led,
    emitters: { exhaust: [], dust: [], tracks: [], lights: [], fire: [], cookoff: [] },
    floorTop: 0,
  });
}
