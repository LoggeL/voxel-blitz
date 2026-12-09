// Support mortar (shared/mortar-rules.js): a ribbed baseplate with its open
// ammunition box, a bipod that traverses with the azimuth (the mount's yaw
// node), the finned tube that elevates in it (the pitch node) and the elevating
// screw between them, which follows the lay. Small hardware, so it is meshed in
// 2.5 cm voxels (finePart). The tube pivot and length come from
// VEHICLE_DEFS.mortar.mounts.tube, so the drawn muzzle is the server's. The HUD
// icon is rendered from this model (tools/render-hud-icon.mjs).
import { VEHICLE_DEFS } from '../../../../shared/vehicle-defs.js';
import { MORTAR_RULES } from '../../../../shared/mortar-rules.js';
import { blueprint, createKit, buildSeatAnchors, buildMounts, finePart, finishModel } from './common.js';

const V = 0.025;
/** Clamp distance up the tube from its pivot, where the elevating screw takes it. */
const CLAMP = 0.5;
/** Head of the bipod, from the tube pivot: under the clamp at the rest lay. */
const HEAD = Object.freeze([0, 0.33, -0.23]);
/** The screw is authored this long and stretched to the clamp. */
const SCREW = 0.2;

function buildParts() {
  const tube = VEHICLE_DEFS.mortar.mounts.tube, P = tube.pivot, length = tube.muzzle;
  const bz = P[2];

  // Baseplate: drab disc, raised rim, spokes, the socket for the breech ball and two carry handles.
  const base = finePart('mortar-base', V);
  base.cyl([0, 0.025, bz], 0.34, 0.05, 'y', 'gunmetal');
  base.cyl([0, 0.0625, bz], 0.34, 0.025, 'y', 'drab', 0.27);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, at = r => [Math.cos(a) * r, 0.0625, bz + Math.sin(a) * r];
    base.rod(at(0.1), at(0.29), 0.022, 'drab');
  }
  base.cyl([0, 0.0875, bz], 0.1, 0.075, 'y', 'gunmetal');
  base.cyl([0, 0.1375, bz], 0.075, 0.025, 'y', 'steel', 0.04);
  for (const side of [-1, 1]) {
    for (const z of [-0.075, 0.075]) base.box([side * 0.35 - 0.025, 0.025, bz + z - 0.0125], [side * 0.35 + 0.025, 0.1, bz + z + 0.0125], 'steel');
    base.box([side * 0.375 - 0.0125, 0.075, bz - 0.075], [side * 0.375 + 0.0125, 0.1, bz + 0.075], 'steel');
  }
  // Open ammunition box beside it: stencil band, latches, the lid leaning back and four bombs.
  const x0 = -0.7, x1 = -0.4, z0 = bz + 0.15, z1 = bz + 0.65;
  base.box([x0, 0, z0], [x1, 0.2, z1], 'drab');
  base.box([x0 + 0.025, 0.075, z0 + 0.025], [x1 - 0.025, 0.2, z1 - 0.025], null);
  base.box([x0, 0.175, z0], [x0 + 0.025, 0.2, z1], 'dark');
  base.box([x1 - 0.025, 0.175, z0], [x1, 0.2, z1], 'dark');
  base.box([x0, 0.1, z0], [x1, 0.125, z0 + 0.025], 'hazard');
  base.box([x0, 0.1, z1 - 0.025], [x1, 0.125, z1], 'hazard');
  base.box([x0 - 0.05, 0, z0], [x0, 0.35, z1], 'drab');
  for (const z of [z0 + 0.1, z1 - 0.1]) {
    base.box([x1, 0.1, z - 0.025], [x1 + 0.025, 0.2, z + 0.025], 'steel');
    base.box([x0 - 0.075, 0.075, z - 0.025], [x0 - 0.05, 0.3, z + 0.025], 'dark');
  }
  for (let i = 0; i < 4; i++) {
    const x = (x0 + x1) / 2, z = z0 + 0.1 + i * 0.1;
    base.cyl([x, 0.18, z], 0.04, 0.2, 'y', 'warhead');
    base.cyl([x, 0.245, z], 0.045, 0.025, 'y', 'hazard');
    base.cyl([x, 0.3, z], 0.028, 0.05, 'y', 'warhead');
    base.cyl([x, 0.337, z], 0.018, 0.025, 'y', 'brass');
  }

  // Bipod: A-frame legs on spiked feet, a cross brace, the head under the tube and the two handwheels
  // the operator's hands hold (the grips follow the traverse).
  const bipod = finePart('mortar-bipod', V, P);
  const head = [...HEAD];
  for (const side of [-1, 1]) {
    const foot = [side * 0.31, -0.19, -0.62], top = [side * 0.07, head[1], head[2]];
    bipod.rod(foot, top, 0.029, 'gunmetal');
    bipod.box([foot[0] - 0.06, -0.22, -0.69], [foot[0] + 0.06, -0.19, -0.55], 'dark');
    bipod.rod([foot[0], -0.2, -0.62], [foot[0], -0.15, -0.62], 0.03, 'steel');
    // Handwheel: a steel ring on its shaft, with a hub and a spoke.
    const wheel = [side * 0.16, 0.3, 0.05];
    bipod.cyl(wheel, 0.065, 0.025, 'x', 'steel', 0.042);
    bipod.rod([wheel[0], 0.3, 0.0], [wheel[0], 0.3, 0.1], 0.015, 'steel');
    bipod.cyl(wheel, 0.025, 0.05, 'x', 'dark');
    bipod.rod([side * 0.145, 0.3, 0.05], [side * 0.05, head[1] - 0.04, head[2] + 0.02], 0.018, 'dark');
  }
  bipod.rod([-0.2, 0.02, -0.46], [0.2, 0.02, -0.46], 0.018, 'dark');
  bipod.rod([0, 0.02, -0.46], head, 0.026, 'dark');
  bipod.box([-0.1, head[1] - 0.04, head[2] - 0.04], [0.1, head[1] + 0.02, head[2] + 0.04], 'drab');

  // The tube along -Z of the pitch node: breech ball and cap, cooling fins, clamp collar,
  // muzzle swell with its bore and the sight unit on the left, screen to the operator.
  const barrel = finePart('mortar-tube', V, P);
  const along = (d, radius, depth, material, inner = 0) => barrel.cyl([0, 0, -d], radius, depth, 'z', material, inner);
  along(length / 2, 0.064, length, 'gunmetal');
  along(-0.0875, 0.045, 0.075, 'steel');
  along(0.0125, 0.088, 0.125, 'dark');
  for (let i = 0; i < 6; i++) along(0.1125 + i * 0.05, 0.09, 0.025, 'dark');
  along(CLAMP, 0.096, 0.1, 'drab');
  along(CLAMP, 0.107, 0.025, 'steel');
  along(length - 0.1875, 0.073, 0.025, 'hazard');
  along(length - 0.0375, 0.086, 0.075, 'dark');
  along(length - 0.0125, 0.048, 0.025, 'exhaust');
  barrel.box([-0.125, 0.0, -CLAMP + 0.025], [-0.075, 0.05, -CLAMP + 0.075], 'steel');
  barrel.box([-0.2, 0.0, -CLAMP + 0.025], [-0.1, 0.1, -CLAMP + 0.1], 'dark');
  barrel.box([-0.175, 0.025, -CLAMP + 0.1], [-0.125, 0.075, -CLAMP + 0.125], 'screen');
  barrel.box([-0.175, 0.1, -CLAMP + 0.025], [-0.125, 0.15, -CLAMP + 0.075], 'gunmetal');

  // The elevating screw, authored upright from its foot.
  const foot = P.map((n, i) => n + HEAD[i]);
  const screw = finePart('mortar-screw', V, foot);
  screw.cyl([0, SCREW / 2, 0], 0.028, SCREW, 'y', 'steel');
  screw.cyl([0, 0.0375, 0], 0.045, 0.075, 'y', 'dark');
  return { base: base.part, bipod: bipod.part, barrel: barrel.part, screw: screw.part };
}

/** The Support mortar. Options: { team, material, glass, blur }. */
export function makeMortarModel(options = {}) {
  const type = 'mortar';
  const parts = blueprint(type, buildParts);
  const { kit } = createKit(type, options);
  const { group } = kit;
  const tube = VEHICLE_DEFS.mortar.mounts.tube, P = tube.pivot;
  const body = kit.node(group, 'mortar-body', [0, 0, 0]);
  kit.part(body, parts.base);
  const traverse = kit.node(body, 'mortar-yaw', P);
  kit.part(traverse, parts.bipod);
  const cradle = kit.node(traverse, 'mortar-pitch', P);
  kit.part(cradle, parts.barrel);
  const screw = kit.node(traverse, 'mortar-screw', P.map((n, i) => n + HEAD[i]));
  kit.part(screw, parts.screw);
  /** Point the screw at the tube's clamp for the cradle's elevation. */
  const follow = () => {
    const pitch = cradle.rotation.x;
    const dy = CLAMP * Math.sin(pitch) - HEAD[1], dz = -CLAMP * Math.cos(pitch) - HEAD[2];
    screw.rotation.x = Math.atan2(dz, dy);
    screw.scale.y = Math.max(0.05, Math.hypot(dy, dz)) / SCREW;
  };
  cradle.rotation.x = MORTAR_RULES.restPitch;
  follow();
  // Traverse handwheels on the yaw node: the crouched operator holds them.
  const grips = {
    left: kit.anchor(traverse, 'mortar-grip-left', [P[0] - 0.16, P[1] + 0.3, P[2] + 0.05]),
    right: kit.anchor(traverse, 'mortar-grip-right', [P[0] + 0.16, P[1] + 0.3, P[2] + 0.05]),
  };
  const seatAnchors = buildSeatAnchors(kit, type, { body });
  const mounts = buildMounts(kit, type, { tube: { yawNode: traverse, pitchNode: cradle, grips } });
  const emitters = {
    exhaust: [], dust: [], tracks: [], lights: [],
    fire: [kit.anchor(body, 'mortar-fire', [-0.55, 0.35, 0.5])],
    cookoff: [kit.anchor(body, 'mortar-cookoff', [-0.55, 0.3, 0.5])],
  };
  return finishModel(kit, {
    body, mounts, seatAnchors, emitters, contacts: [], wheels: [],
    turret: traverse, gun: cradle, animate: follow,
    // The operator crouches on the ground: his hip anchor sits 0.45 m above it.
    floorTop: 0,
  });
}
