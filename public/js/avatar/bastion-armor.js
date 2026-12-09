// Armour kits of the five Bastion infantry tiers (docs/design/wave-2026-12-05/
// modes-2-bastion/infantry-reference.jpg). Plates sit in the avatar's joint
// frames: curved shells fitted to the operator's helmet, torso and limbs, with
// harness, packs and trim on top. They stay within a few centimetres of the
// shared body zones (shared/player-hitboxes.js);
// tools/bastion-model-test.mjs checks both that and that nothing floats.
// One merged mesh per joint and layer, geometry shared by every enemy of a role.
import { HardSurface, paint, plateRings, wrapPoint } from './bastion-geometry.js';
import { BASTION_ENEMIES } from '../../../shared/bastion.js';

/** Joint keys and where they hang on the operator. */
export const ARMOR_JOINTS = Object.freeze({
  head: av => av.head, torso: av => av.torso, hips: av => av.hips,
  lArm: av => av.lArm, rArm: av => av.rArm, lElbow: av => av.lElbow, rElbow: av => av.rElbow,
  lThigh: av => av.lLeg.userData.joints?.thigh ?? av.lLeg, rThigh: av => av.rLeg.userData.joints?.thigh ?? av.rLeg,
  lKnee: av => av.lLeg.userData.joints?.knee ?? av.lLeg, rKnee: av => av.rLeg.userData.joints?.knee ?? av.rLeg,
});

const SIDES = [[-1, 'l'], [1, 'r']];
const gunmetal = 'gunmetal', dark = 'dark', steel = 'steel';

// Fit surfaces around the delivered operator, per joint frame:
// [height, side radius, front radius, back radius] from bottom to top.
const CROWN = [[0.07, 0.146, 0.176, 0.166], [0.12, 0.125, 0.155, 0.14], [0.165, 0.085, 0.105, 0.097], [0.19, 0.035, 0.045, 0.042]];
const FACE = [[-0.15, 0.098, 0.154, 0.1], [-0.095, 0.112, 0.173, 0.11], [0.002, 0.166, 0.202, 0.17], [0.07, 0.152, 0.196, 0.166]];
const NAPE = [[-0.09, 0.14, 0.15, 0.132], [-0.055, 0.17, 0.18, 0.17], [-0.025, 0.172, 0.19, 0.19], [0.025, 0.17, 0.2, 0.182], [0.075, 0.15, 0.19, 0.168]];
const CHEST = [[-0.14, 0.2, 0.162, 0.14], [-0.04, 0.214, 0.19, 0.15], [-0.02, 0.218, 0.208, 0.15], [0.05, 0.218, 0.214, 0.15],
  [0.12, 0.232, 0.208, 0.15], [0.18, 0.23, 0.17, 0.14], [0.22, 0.215, 0.132, 0.12], [0.25, 0.19, 0.115, 0.11]];
const BACK = [[-0.12, 0.205, 0.145, 0.146], [0.02, 0.212, 0.15, 0.143], [0.18, 0.218, 0.15, 0.146], [0.23, 0.2, 0.12, 0.12]];
const HIPS = [[-0.13, 0.224, 0.15, 0.142], [-0.02, 0.23, 0.167, 0.15], [0.025, 0.222, 0.174, 0.16], [0.095, 0.212, 0.167, 0.156]];
const SHOULDER = [[-0.14, 0.09, 0.106, 0.098], [-0.1, 0.088, 0.108, 0.1], [-0.04, 0.072, 0.112, 0.102], [0.01, 0.044, 0.092, 0.084], [0.045, 0.026, 0.056, 0.05]];
const FOREARM = [[-0.3, 0.056, 0.056, 0.06], [-0.27, 0.06, 0.058, 0.062], [-0.2, 0.066, 0.073, 0.064], [-0.11, 0.082, 0.095, 0.076]];
const THIGH = [[-0.27, 0.099, 0.101, 0.09], [-0.16, 0.112, 0.126, 0.11], [-0.04, 0.126, 0.132, 0.126]];
const POUCH = [[-0.24, 0.138, 0.11, 0.11], [-0.19, 0.148, 0.118, 0.115], [-0.08, 0.136, 0.13, 0.126]];
const KNEE = [[-0.082, 0.097, 0.138, 0.1], [-0.045, 0.1, 0.153, 0.1], [0.025, 0.098, 0.152, 0.1], [0.048, 0.092, 0.128, 0.092]];
const SHIN = [[-0.29, 0.074, 0.08, 0.08], [-0.2, 0.086, 0.092, 0.09], [-0.1, 0.092, 0.108, 0.104]];

/** One fitted plate: the fit surface between two heights, over an arc of ±`half` degrees round `at`. */
function plate(s, rings, low, high, spec, { half = 55, at = 0, lift = 0, ...options } = {}) {
  const arc = half >= 180 ? {} : { from: at - half, to: at + half };
  s.wrap(plateRings(rings, low, high, lift), spec, { ...arc, ...options });
  return s;
}
/** A chain along `path(u)`, u from 0 to 1: thick and thin links alternating. */
function chain(s, path, links) {
  for (let i = 0; i < links; i++) s.tube(path(i / links), path((i + 1) / links), i % 2 ? 0.008 : 0.014, steel, { segments: 6 });
}
/** Rivet heads on a plate of thickness `thickness` standing `lift` off the fit surface. */
function studs(s, rings, spots, { lift = 0, thickness = 0.016, spec = steel, radius = 0.01 } = {}) {
  s.rivets(plateRings(rings, rings[0][0], rings[rings.length - 1][0], lift), spots, thickness, spec, radius);
}
/** The attack tell: a strip across the chest plate and one on the brow, which
 * the raised weapon arms never hide. */
function tell(signal, y, half, lift, brow, spec, helmet = CROWN) {
  plate(signal('torso'), CHEST, y - 0.017, y + 0.017, spec, { half, lift, thickness: 0.008, bevel: 0.004 });
  plate(signal('head'), helmet, 0.078, 0.104, spec, { half: 50, lift: brow, thickness: 0.008, bevel: 0.004 });
}
/** Pauldron shell on one shoulder (`x` -1 left, 1 right). */
function pauldron(s, x, spec, { low = -0.1, high = 0.045, lift = 0, ...options } = {}) {
  plate(s, SHOULDER, low, high, spec, { at: x * 90, half: 82, lift, cap: high >= 0.045, ...options });
}
const bracer = (s, spec, { low = -0.27, high = -0.12, lift = 0, ...options } = {}) =>
  plate(s, FOREARM, low, high, spec, { half: 180, lift, step: 36, ...options });
const knee = (s, spec, options = {}) => plate(s, KNEE, -0.08, 0.048, spec, { half: 50, thickness: 0.022, ...options });
/** Back of the helmet, so the tier colour also reads from behind. */
const nape = (s, spec, options = {}) => plate(s, NAPE, -0.08, 0.072, spec, { at: 180, half: 66, ...options });
/** Hip guard over a side pouch (the operator's right one is deeper). */
function hipGuard(s, x, spec, thickness = 0.018) {
  const side = x < 0 ? 0.248 : 0.294;
  plate(s, [[-0.1, side, 0.12, 0.12], [-0.02, side + 0.008, 0.135, 0.135], [0.06, side - 0.008, 0.12, 0.12]], -0.1, 0.06, spec,
    { at: x * 90, half: 40, thickness, lines: [-0.02] });
}
const greave = (s, spec, options = {}) => plate(s, SHIN, -0.285, -0.11, spec, { half: 80, ...options });
const cuisse = (s, spec, { low = -0.26, high = -0.05, ...options } = {}) => plate(s, THIGH, low, high, spec, { half: 55, ...options });

const KITS = {
  // Light rusher: ochre cap, glowing visor bar, slim pack, bracers and knee pads.
  runner({ core, signal }, suit) {
    const h = core('head');
    h.wrap(CROWN, suit, { cap: true, thickness: 0.014, lines: [0.098] });
    plate(h, FACE, 0.004, 0.07, dark, { half: 62, thickness: 0.012 });
    plate(h, FACE, 0.022, 0.052, 'visorOrange', { half: 40, lift: 0.012, thickness: 0.008, bevel: 0.003 });
    plate(h, FACE, -0.15, -0.092, suit, { half: 46, thickness: 0.014 });
    for (const [x] of SIDES) h.cyl(0.042, 0.024, [x * 0.173, -0.05, 0.012], suit, { axis: 'x', segments: 8 });
    nape(h, suit, { thickness: 0.012 });
    const t = core('torso');
    plate(t, CHEST, -0.015, 0.17, suit, { half: 46, lines: [0.062] });
    studs(t, CHEST, [[-36, 0.015], [36, 0.015], [-36, 0.14], [36, 0.14]]);
    for (const [x] of SIDES) {
      plate(t, CHEST, -0.05, 0.22, dark, { at: x * 56, half: 7, lift: 0.002, thickness: 0.012, bevel: 0.004 });
      plate(t, CHEST, 0.15, 0.19, steel, { at: x * 56, half: 9, lift: 0.014, thickness: 0.01, bevel: 0.004 });
    }
    plate(t, CHEST, -0.085, -0.04, 'canvas', { half: 62, lift: 0.002, lines: [-0.062] });
    t.box([0.23, 0.27, 0.086], [0, 0.06, 0.181], suit, { bevel: 0.032 });
    t.box([0.17, 0.12, 0.04], [0, 0.0, 0.236], 'canvas', { bevel: 0.014 });
    t.box([0.05, 0.28, 0.016], [0, 0.06, 0.228], dark, { bevel: 0.005 });
    tell(signal, 0.11, 15, 0.016, 0.012, suit);
    for (const [x, n] of SIDES) {
      bracer(core(`${n}Elbow`), suit, { high: -0.14, low: -0.255 });
      bracer(core(`${n}Elbow`), dark, { high: -0.188, low: -0.214, lift: 0.014, thickness: 0.008 });
      pauldron(core(`${n}Arm`), x, suit, { low: -0.07, thickness: 0.016 });
      knee(core(`${n}Knee`), suit);
      plate(core(`${n}Knee`), SHIN, -0.105, -0.078, dark, { half: 100, lift: 0.006, thickness: 0.012 });
    }
  },
  // Rocket carrier: face shield, striped blast apron and twin fuel tanks.
  breacher({ core, signal }, suit) {
    const canvas = paint(0x5f5040, { rough: 0.95, metal: 0, chips: false });
    const glass = paint(0x8d8268, { rough: 0.16, metal: 0.6, chips: false });
    const h = core('head');
    h.wrap(CROWN, suit, { cap: true, thickness: 0.022, lines: [0.098] });
    plate(h, FACE, 0.058, 0.07, dark, { half: 112, lift: 0.006, thickness: 0.02 });
    plate(h, FACE, -0.115, 0.062, glass, { half: 52, lift: 0.012, thickness: 0.008, bevel: 0.003 });
    plate(h, FACE, -0.15, -0.095, gunmetal, { half: 60, lift: 0.004 });
    nape(h, suit, { thickness: 0.018, lines: [-0.02] });
    for (const [x] of SIDES) h.cyl(0.036, 0.03, [x * 0.17, 0.04, -0.02], gunmetal, { axis: 'x', segments: 8 });
    const t = core('torso');
    plate(t, CHEST, -0.02, 0.2, suit, { half: 58, thickness: 0.02, lines: [0.09] });
    studs(t, CHEST, [[-46, 0.01], [46, 0.01], [-46, 0.165], [46, 0.165]], { thickness: 0.02 });
    // Blast apron with a hazard hem.
    plate(t, CHEST, -0.14, -0.015, canvas, { half: 58, lift: 0.002, lines: [-0.07] });
    for (let i = 0; i < 6; i++) {
      plate(t, CHEST, -0.135, -0.095, i % 2 ? dark : 'hazard', { at: -40 + i * 16, half: 8, lift: 0.018, thickness: 0.006, bevel: 0.002 });
    }
    t.box([0.27, 0.3, 0.03], [0, 0.005, 0.146], gunmetal, { bevel: 0.008 });
    for (const [x] of SIDES) {
      t.cyl(0.084, 0.38, [x * 0.095, 0.01, 0.224], suit, { segments: 12 });
      t.cyl(0.084, 0.035, [x * 0.095, 0.215, 0.224], suit, { segments: 12, r2: 0.05 });
      t.cyl(0.036, 0.03, [x * 0.095, 0.243, 0.224], steel, { segments: 8 });
      t.cyl(0.064, 0.035, [x * 0.095, -0.195, 0.224], gunmetal, { segments: 10 });
      for (const y of [-0.12, 0.07]) t.cyl(0.09, 0.022, [x * 0.095, y, 0.224], gunmetal, { segments: 12 });
      t.cyl(0.0875, 0.045, [x * 0.095, -0.065, 0.224], 'hazard', { segments: 12 });
      t.tube([x * 0.095, 0.255, 0.224], [x * 0.14, 0.27, 0.06], 0.016, dark, { segments: 6 });
      t.tube([x * 0.14, 0.27, 0.06], [x * 0.115, 0.235, -0.1], 0.016, dark, { segments: 6 });
      t.tube([x * 0.115, 0.235, -0.1], wrapPoint(CHEST, x * 30, 0.19, 0.02), 0.016, dark, { segments: 6 });
      signal('torso').cyl(0.0885, 0.028, [x * 0.095, 0.13, 0.224], suit, { segments: 12 });
    }
    tell(signal, 0.12, 20, 0.02, 0.02, suit);
    t.box([0.1, 0.05, 0.08], [0, -0.14, 0.17], gunmetal);
    const hips = core('hips');
    plate(hips, HIPS, -0.125, 0.025, canvas, { half: 50, lines: [-0.05] });
    plate(hips, HIPS, -0.125, -0.098, 'hazard', { half: 48, lift: 0.014, thickness: 0.006, bevel: 0.002 });
    for (const [x, n] of SIDES) {
      pauldron(core(`${n}Arm`), x, suit, { thickness: 0.022, lines: [-0.045] });
      bracer(core(`${n}Elbow`), suit, { high: -0.12 });
      cuisse(core(`${n}Thigh`), suit, { low: -0.23, high: -0.09, at: x * 90, half: 36, lift: 0.026 });
      core(`${n}Thigh`).box([0.04, 0.09, 0.08], [x * 0.124, -0.16, 0], canvas);
      knee(core(`${n}Knee`), suit);
    }
  },
  // Machine gunner: violet segmented plate, pauldrons, ammo box and feed belt.
  heavy({ core, signal, broken }, suit) {
    const h = core('head');
    h.wrap(CROWN, suit, { cap: true, thickness: 0.024, lines: [0.098] });
    nape(h, suit, { lift: 0.004, thickness: 0.022, lines: [-0.02] });
    for (const [x] of SIDES) plate(h, FACE, -0.09, 0.072, suit, { at: x * 90, half: 30, lift: 0.006, thickness: 0.018 });
    plate(h, FACE, 0.0, 0.072, dark, { half: 58, thickness: 0.016 });
    plate(h, FACE, 0.022, 0.052, 'visorViolet', { half: 40, lift: 0.016, thickness: 0.007, bevel: 0.003 });
    plate(h, FACE, -0.15, -0.055, suit, { half: 50, lift: 0.004, thickness: 0.02, lines: [-0.1] });
    const t = core('torso');
    plate(t, CHEST, -0.14, 0.2, dark, { half: 66, thickness: 0.008 });
    plate(t, CHEST, 0.19, 0.25, gunmetal, { half: 52, lift: 0.004 });
    plate(t, CHEST, 0.085, 0.188, suit, { half: 60, lift: 0.008, thickness: 0.026 });
    studs(t, CHEST, [[-48, 0.11], [48, 0.11], [-48, 0.165], [48, 0.165]], { lift: 0.008, thickness: 0.026 });
    plate(broken('torso'), CHEST, -0.015, 0.078, suit, { half: 56, lift: 0.008, thickness: 0.024 });
    plate(t, CHEST, -0.125, -0.025, suit, { half: 52, lift: 0.008, thickness: 0.02 });
    plate(t, BACK, -0.12, 0.23, suit, { at: 180, half: 66, lines: [0.0, 0.12] });
    for (const [x] of SIDES) plate(x < 0 ? broken('torso') : t, CHEST, -0.1, 0.07, suit, { at: x * 90, half: 24, lift: 0.01 });
    const ammo = paint(0x4a4934, { rough: 0.75 });
    t.box([0.27, 0.27, 0.12], [0.05, 0.075, 0.221], ammo, { bevel: 0.016 });
    t.box([0.29, 0.035, 0.13], [0.05, 0.222, 0.219], gunmetal, { bevel: 0.008 });
    t.box([0.05, 0.07, 0.015], [0.05, 0.145, 0.287], steel, { bevel: 0.004 });
    t.box([0.2, 0.025, 0.012], [0.05, 0.03, 0.285], 'hazard', { bevel: 0.003 });
    for (const y of [-0.035, 0.0]) t.box([0.23, 0.012, 0.01], [0.05, y, 0.283], dark, { bevel: 0.003 });
    // Feed belt from the box round the right flank to the front.
    const path = [[0.16, 0.11, 0.22], [0.225, 0.04, 0.13], [0.228, -0.05, 0.04], [0.224, -0.095, -0.07], [0.15, -0.1, -0.15]];
    for (let i = 0; i < path.length - 1; i++) {
      const step = path[i + 1].map((v, a) => v - path[i][a]), length = Math.hypot(...step);
      for (let k = 0; k < 4; k++) {
        const p = path[i].map((v, a) => v + step[a] * (k + 0.5) / 4);
        t.cyl(0.015, 0.062, p, 'brass', { axis: 'x', segments: 6, rotation: [0, Math.atan2(step[0], step[2]), 0] });
      }
      t.tube(path[i], path[i + 1], 0.007, dark, { segments: 5, caps: length > 0 });
    }
    tell(signal, 0.137, 26, 0.033, 0.022, suit);
    const hips = core('hips');
    plate(hips, HIPS, 0.035, 0.095, dark, { half: 180, thickness: 0.018 });
    plate(hips, HIPS, -0.125, 0.025, suit, { half: 36, lift: 0.008, thickness: 0.022 });
    studs(hips, HIPS, [[-26, -0.1], [26, -0.1], [-26, 0.0], [26, 0.0]], { lift: 0.008, thickness: 0.022, radius: 0.008 });
    for (const [x] of SIDES) hipGuard(hips, x, suit);
    for (const [x, n] of SIDES) {
      const arm = x > 0 ? broken(`${n}Arm`) : core(`${n}Arm`);
      pauldron(arm, x, suit, { low: -0.07, lift: 0.014, thickness: 0.026, lines: [-0.025] });
      pauldron(core(`${n}Arm`), x, gunmetal, { low: -0.14, high: -0.03, lift: 0.002 });
      bracer(core(`${n}Elbow`), suit, { thickness: 0.022 });
      bracer(core(`${n}Elbow`), dark, { low: -0.22, high: -0.19, lift: 0.02, thickness: 0.008 });
      cuisse(core(`${n}Thigh`), suit, { thickness: 0.018, lines: [-0.15] });
      studs(core(`${n}Thigh`), THIGH, [[-40, -0.08], [40, -0.08], [-40, -0.22], [40, -0.22]], { thickness: 0.018, radius: 0.008 });
      knee(core(`${n}Knee`), suit);
      greave(core(`${n}Knee`), suit);
    }
  },
  // Slam brute: welded olive scrap, crested great helm, chains and tassets.
  brute({ core, signal, broken }, suit) {
    const rust = paint(0x6e4a33, { rough: 0.9, metal: 0.3 });
    const helm = [[-0.13, 0.178, 0.19, 0.196], [-0.04, 0.18, 0.212, 0.198], [0.06, 0.162, 0.212, 0.183], [0.12, 0.13, 0.165, 0.145], [0.188, 0.05, 0.07, 0.06]];
    tell(signal, 0.14, 28, 0.03, 0.015, suit, helm);
    const h = core('head');
    h.wrap(helm, suit, { cap: true, thickness: 0.016, lines: [-0.082, 0.088] });
    plate(h, helm, 0.016, 0.052, dark, { half: 42, lift: 0.015, thickness: 0.006, bevel: 0.002 });
    for (const [x] of SIDES) plate(h, helm, 0.025, 0.043, 'visorOrange', { at: x * 18, half: 11, lift: 0.02, thickness: 0.005, bevel: 0.002 });
    h.box([0.03, 0.15, 0.018], [0, -0.056, -0.229], gunmetal, { bevel: 0.005 });
    for (const [x] of SIDES) {
      plate(h, helm, -0.12, 0.1, rust, { at: x * 100, half: 24, lift: 0.014, thickness: 0.008 });
      studs(h, helm, [[x * 32, 0.095], [x * 32, -0.1], [x * 82, 0.07], [x * 118, 0.07]], { thickness: 0.016 });
    }
    plate(h, helm, -0.12, 0.08, rust, { at: 180, half: 48, lift: 0.014, thickness: 0.008 });
    for (let i = 0; i < 5; i++) {
      h.box([0.032, 0.044, 0.062], [0, [0.18, 0.206, 0.214, 0.204, 0.178][i], -0.118 + i * 0.058], rust, { bevel: 0.008 });
    }
    const t = core('torso');
    plate(t, CHEST, 0.19, 0.25, gunmetal, { half: 52, lift: 0.006 });
    plate(t, CHEST, -0.14, 0.19, suit, { half: 64, thickness: 0.03 });
    plate(t, CHEST, -0.11, 0.17, steel, { half: 6, lift: 0.03, thickness: 0.016, bevel: 0.006 });
    plate(t, CHEST, -0.115, -0.025, rust, { at: -36, half: 17, lift: 0.028, thickness: 0.008 });
    studs(t, CHEST, [[-52, -0.06], [52, -0.06], [-52, 0.04], [52, 0.04], [-52, 0.14], [52, 0.14]], { thickness: 0.03, radius: 0.012 });
    // Chains slung from both shoulders down to the ram ridge.
    for (const [x] of SIDES) chain(t, u => wrapPoint(CHEST, x * (58 - 54 * u), 0.185 - 0.25 * u - Math.sin(u * Math.PI) * 0.025, 0.04), 11);
    plate(t, BACK, -0.12, 0.23, rust, { at: 180, half: 66, thickness: 0.018, lines: [0.06] });
    t.box([0.36, 0.28, 0.06], [0, 0.04, 0.186], gunmetal);
    broken('torso').box([0.42, 0.33, 0.045], [0, 0.04, 0.236], suit, { bevel: 0.018 });
    broken('torso').box([0.18, 0.13, 0.016], [0.07, 0.08, 0.262], rust, { rotation: [0, 0, -0.24] });
    broken('torso').bolts([[-0.17, 0.17, 0.262], [0.17, 0.17, 0.262], [-0.17, -0.09, 0.262], [0.17, -0.09, 0.262]], 'z', steel, 0.013);
    const hips = core('hips');
    plate(hips, HIPS, 0.035, 0.095, dark, { half: 180, thickness: 0.02 });
    for (const [x] of SIDES) {
      plate(hips, HIPS, -0.13, 0.025, suit, { at: x * 30, half: 21, lift: 0.006, thickness: 0.022 });
      studs(hips, HIPS, [[x * 20, 0.0], [x * 42, 0.0], [x * 31, -0.1]], { lift: 0.006, thickness: 0.022, radius: 0.008 });
    }
    plate(hips, HIPS, -0.12, 0.03, rust, { at: 180, half: 46, lift: 0.008, thickness: 0.018 });
    hips.box([0.09, 0.07, 0.025], [0, 0.066, -0.192], 'brass', { bevel: 0.008 });
    chain(hips, u => wrapPoint(HIPS, 44 - 88 * u, 0.045 - Math.sin(u * Math.PI) * 0.1, 0.036), 11);
    for (const [x, n] of SIDES) {
      const arm = core(`${n}Arm`);
      pauldron(arm, x, suit, { low: -0.06, lift: 0.024, thickness: 0.026 });
      pauldron(x > 0 ? broken(`${n}Arm`) : arm, x, rust, { low: -0.13, high: -0.02, lift: 0.006, thickness: 0.022 });
      for (const angle of [50, 90, 130]) {
        const from = wrapPoint(SHOULDER, x * angle, 0.0, 0.046);
        arm.tube(from, [from[0] * 1.42, from[1] + 0.05, from[2] * 1.28], 0.02, steel, { segments: 6, r2: 0.002 });
      }
      const elbow = core(`${n}Elbow`);
      bracer(elbow, suit, { thickness: 0.028 });
      for (const y of [-0.13, -0.265]) bracer(elbow, gunmetal, { low: y - 0.016, high: y + 0.016, lift: 0.024, thickness: 0.01 });
      cuisse(core(`${n}Thigh`), suit, { thickness: 0.022, half: 62 });
      studs(core(`${n}Thigh`), THIGH, [[-46, -0.08], [46, -0.08], [-46, -0.22], [46, -0.22]], { thickness: 0.022 });
      plate(core(`${n}Thigh`), POUCH, -0.23, -0.08, rust, { at: x * 90, half: 36 });
      knee(core(`${n}Knee`), rust, { thickness: 0.028 });
      greave(core(`${n}Knee`), suit, { thickness: 0.022, lines: [-0.2] });
    }
  },
  // Siege tank: sealed red-and-black plate, tall collar and a glowing rear power unit.
  juggernaut({ core, signal, broken }, suit) {
    const black = paint(0x25211f, { rough: 0.62, metal: 0.4 });
    const helm = [[-0.14, 0.19, 0.2, 0.205], [-0.04, 0.192, 0.222, 0.205], [0.07, 0.172, 0.222, 0.19], [0.13, 0.14, 0.175, 0.15], [0.188, 0.06, 0.08, 0.07]];
    const h = core('head');
    h.wrap(helm, suit, { cap: true, thickness: 0.018, lines: [-0.07, 0.108] });
    plate(h, helm, -0.14, 0.07, black, { half: 56, lift: 0.012, thickness: 0.012 });
    plate(h, helm, 0.072, 0.108, suit, { half: 60, lift: 0.014, thickness: 0.016 });
    plate(h, helm, 0.03, 0.058, 'visorRed', { half: 40, lift: 0.022, thickness: 0.006, bevel: 0.002 });
    for (const [x] of SIDES) {
      plate(h, helm, -0.13, 0.05, black, { at: x * 96, half: 30, lift: 0.014, thickness: 0.012 });
      h.cyl(0.05, 0.03, [x * 0.222, -0.035, 0.015], gunmetal, { axis: 'x', segments: 10 });
    }
    h.box([0.13, 0.07, 0.03], [0, -0.095, -0.24], gunmetal, { bevel: 0.008 });
    for (const x of [-0.035, 0, 0.035]) h.box([0.014, 0.055, 0.012], [x, -0.095, -0.259], dark, { bevel: 0.002 });
    const ridge = [[0, 0.135, -0.185], [0, 0.185, -0.11], [0, 0.208, 0.0], [0, 0.188, 0.095], [0, 0.132, 0.168]];
    for (let i = 0; i < ridge.length - 1; i++) broken('head').tube(ridge[i], ridge[i + 1], 0.022, black, { segments: 6 });
    const t = core('torso');
    // Tall collar round the helmet.
    t.wrap([[0.235, 0.18, 0.13, 0.12], [0.3, 0.14, 0.134, 0.124]], black, { from: 62, to: 298, thickness: 0.026 });
    plate(t, CHEST, 0.2, 0.25, black, { half: 56, lift: 0.008, thickness: 0.026 });
    plate(t, CHEST, -0.14, 0.2, black, { half: 68, thickness: 0.012 });
    plate(t, CHEST, 0.035, 0.19, suit, { half: 62, lift: 0.012, thickness: 0.03 });
    plate(broken('torso'), CHEST, -0.125, 0.028, suit, { half: 54, lift: 0.012, thickness: 0.028, lines: [-0.05] });
    plate(t, CHEST, 0.04, 0.18, steel, { half: 11, lift: 0.04, thickness: 0.012, bevel: 0.006 });
    studs(t, CHEST, [[-50, 0.06], [50, 0.06], [-50, 0.165], [50, 0.165]], { lift: 0.012, thickness: 0.03, radius: 0.012 });
    plate(t, BACK, -0.12, 0.23, black, { at: 180, half: 68 });
    for (const [x] of SIDES) {
      plate(t, CHEST, -0.11, 0.1, black, { at: x * 90, half: 25, lift: 0.01, thickness: 0.026 });
      t.tube([x * 0.16, 0.15, 0.23], [x * 0.2, 0.245, 0.17], 0.026, steel, { segments: 8 });
      t.tube([x * 0.2, 0.245, 0.17], [x * 0.11, 0.245, 0.115], 0.026, steel, { segments: 8 });
      t.cyl(0.044, 0.3, [x * 0.19, -0.02, 0.2], suit, { segments: 10 });
      for (const y of [-0.1, 0.06]) t.cyl(0.048, 0.022, [x * 0.19, y, 0.2], gunmetal, { segments: 10 });
    }
    // Power unit with the vent that marks the rear weak point.
    t.box([0.34, 0.4, 0.12], [0, 0.0, 0.214], gunmetal, { bevel: 0.03 });
    t.box([0.26, 0.27, 0.02], [0, 0.0, 0.278], black, { bevel: 0.008 });
    for (let i = 0; i < 4; i++) t.box([0.032, 0.2, 0.012], [-0.075 + i * 0.05, 0.0, 0.291], 'weakRed', { bevel: 0.003 });
    for (const y of [-0.155, 0.155]) t.box([0.3, 0.03, 0.03], [0, y, 0.278], steel, { bevel: 0.008 });
    tell(signal, 0.145, 34, 0.042, 0.03, suit, helm);
    const hips = core('hips');
    plate(hips, HIPS, 0.03, 0.095, black, { half: 180, thickness: 0.026 });
    plate(hips, HIPS, -0.13, 0.025, suit, { half: 34, lift: 0.01, thickness: 0.026 });
    plate(hips, HIPS, -0.12, 0.03, suit, { at: 180, half: 46, lift: 0.006, thickness: 0.022 });
    for (const [x] of SIDES) {
      hipGuard(hips, x, suit, 0.028);
      plate(hips, HIPS, -0.11, 0.02, black, { at: x * 53, half: 14, lift: 0.01, thickness: 0.02 });
    }
    for (const [x, n] of SIDES) {
      const arm = core(`${n}Arm`);
      pauldron(x > 0 ? broken(`${n}Arm`) : arm, x, suit, { low: -0.06, lift: 0.028, thickness: 0.03, lines: [-0.02] });
      pauldron(arm, x, black, { low: -0.11, high: -0.02, lift: 0.014, thickness: 0.022 });
      plate(arm, SHOULDER, -0.14, -0.1, suit, { half: 180, lift: 0.004, step: 36 });
      const elbow = core(`${n}Elbow`);
      bracer(elbow, suit, { thickness: 0.034, high: -0.11 });
      bracer(elbow, black, { low: -0.295, high: -0.26, lift: 0.02, thickness: 0.016 });
      const thigh = core(`${n}Thigh`);
      cuisse(thigh, suit, { low: -0.145, high: -0.035, thickness: 0.026, half: 62 });
      cuisse(x > 0 ? broken(`${n}Thigh`) : thigh, suit, { low: -0.27, high: -0.152, thickness: 0.03, half: 58 });
      studs(thigh, THIGH, [[-48, -0.07], [48, -0.07]], { thickness: 0.026 });
      plate(thigh, POUCH, -0.24, -0.08, suit, { at: x * 90, half: 38, thickness: 0.02 });
      const joint = core(`${n}Knee`);
      knee(joint, black, { thickness: 0.03 });
      greave(joint, suit, { thickness: 0.028, lines: [-0.19] });
      studs(joint, SHIN, [[-56, -0.14], [56, -0.14], [-56, -0.26], [56, -0.26]], { thickness: 0.028, radius: 0.009 });
      plate(joint, SHIN, -0.27, -0.12, black, { at: 180, half: 50, lift: 0.004 });
    }
  },
};

/** Which stock operator gear a kit replaces. */
export const ARMOR_REPLACES = Object.freeze({
  runner: Object.freeze({ pack: true }),
  breacher: Object.freeze({ pack: true, pouches: true }),
  heavy: Object.freeze({ pack: true, pouches: true }),
  brute: Object.freeze({ pack: true, pouches: true }),
  juggernaut: Object.freeze({ pack: true, pouches: true }),
});

const cache = new Map();

/**
 * Cached geometries of one role: `{ core, broken, signal }`, each a
 * `{ joint: BufferGeometry }` map. `broken` plates shear off once the armour
 * pool is gone; `signal` parts light up for the attack tell.
 */
export function armorKit(role) {
  let kit = cache.get(role);
  if (kit) return kit;
  const build = KITS[role];
  if (!build) return null;
  const suit = paint(BASTION_ENEMIES[role].look.suit, { rough: 0.56, metal: 0.28, grime: 0.8 });
  const layers = { core: new Map(), broken: new Map(), signal: new Map() };
  let seed = Object.keys(KITS).indexOf(role) * 17 + 5;
  const layer = name => joint => {
    let surface = layers[name].get(joint);
    if (!surface) layers[name].set(joint, surface = new HardSurface({ cell: 0.055, bevel: 0.012, seed: seed++ }));
    return surface;
  };
  build({ core: layer('core'), broken: layer('broken'), signal: layer('signal') }, suit);
  kit = Object.freeze(Object.fromEntries(Object.entries(layers).map(([name, joints]) =>
    [name, Object.freeze(Object.fromEntries([...joints].map(([joint, surface]) =>
      [joint, surface.build({ name: `bastion-${role}-${joint}-${name}` })])))])));
  cache.set(role, kit);
  return kit;
}
