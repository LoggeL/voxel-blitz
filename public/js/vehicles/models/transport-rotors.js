// Main and tail rotor assemblies for the upgraded Transport Helicopter
// (`geo.round` profile): full rotor mast, stationary & rotating swashplates,
// four pitch-control links, elastomeric blade grips, domed bifilar hub cap,
// swept airfoil blades with leading-edge trim & team tips, and a four-blade
// tail rotor with gearbox shaft, spinner cap and warning tips.
import { VoxelPart } from '../voxel-model/dsl.js';
import { rotorBlade } from './round-parts.js';

const TAU = Math.PI * 2;
// Clean 6-vertex cambered airfoil section for the four-blade tail rotor (chord, thickness).
const TAIL_FOIL = Object.freeze([
  [-0.075, 0], [-0.030, 0.017], [0.035, 0.011], [0.075, 0],
  [0.035, -0.009], [-0.030, -0.012],
]);

/**
 * Main rotor (`transport-rotor`, pivot at `hub`, break-away tag `'rotor'`).
 * Every primitive carries `tag: 'rotor'` so wreck mode drops the whole assembly
 * cleanly and its fragment tumbles as one chunk.
 */
export function buildTransportMainRotor(hub, radius, detailed = true) {
  const [hx, hy, hz] = hub;
  const tag = 'rotor';
  const rotor = new VoxelPart('transport-rotor', { pivot: hub, grid: [hx - 0.1, hy - 0.1, hz - 0.1] });
  const r = rotor.rounds;

  // Main mast shaft descending into the transmission deck collar (y = 2.95)
  // with stationary swashplate, rotating swashplate, hub body and domed bifilar cap.
  r.lathe({
    at: [hx, hy - 0.35, hz], axis: 'y', seg: 10, tag, material: 'gunmetal',
    profile: [
      [0.00, 0.00, 0.7, 'dark'],
      [0.00, 0.11, 0.75, 'dark'],
      [0.09, 0.11, 0.85, 'steel'],
      [0.10, 0.24, 0.9, 'dark'],
      [0.14, 0.24, 0.95, 'steel'],
      [0.16, 0.14, 0.85, 'steel'],
      [0.19, 0.26, 1.0, 'gunmetal'],
      [0.23, 0.26, 1.0, 'gunmetal'],
      [0.24, 0.13, 0.9, 'steel'],
      [0.31, 0.29, 1.0, 'gunmetal'],
      [0.40, 0.36, 1.0, 'panel'],
      [0.45, 0.36, 1.0, 'panel'],
      [0.50, 0.26, 1.0, 'gunmetal'],
      [0.53, 0.00, 1.0, 'steel'],
    ],
  });

  // Four blade grip yokes, elastomeric dampers, pitch-control pushrods,
  // and aerodynamic airfoil blades with team-coloured outer tips.
  const arms = [
    { axis: 'x', sign: 1, dx: 1, dz: 0, leadX: 0, leadZ: -1 },
    { axis: 'x', sign: -1, dx: -1, dz: 0, leadX: 0, leadZ: 1 },
    { axis: 'z', sign: 1, dx: 0, dz: 1, leadX: 1, leadZ: 0 },
    { axis: 'z', sign: -1, dx: 0, dz: -1, leadX: -1, leadZ: 0 },
  ];

  for (const arm of arms) {
    const { axis, sign, dx, dz, leadX, leadZ } = arm;
    // Root blade-grip cuff & elastomeric bearing block bridging hub to airfoil root.
    if (axis === 'x') {
      const x0 = sign > 0 ? hx + 0.24 : hx - 0.56;
      const x1 = sign > 0 ? hx + 0.56 : hx - 0.24;
      r.box({ min: [x0, hy - 0.052, hz - 0.11], max: [x1, hy + 0.052, hz + 0.11], bevel: 0, material: 'gunmetal', tag });
      r.box({ min: [sign > 0 ? hx + 0.44 : hx - 0.62, hy - 0.04, hz - 0.14], max: [sign > 0 ? hx + 0.62 : hx - 0.44, hy + 0.04, hz + 0.14], bevel: 0, material: 'dark', tag });
    } else {
      const z0 = sign > 0 ? hz + 0.24 : hz - 0.56;
      const z1 = sign > 0 ? hz + 0.56 : hz - 0.24;
      r.box({ min: [hx - 0.11, hy - 0.052, z0], max: [hx + 0.11, hy + 0.052, z1], bevel: 0, material: 'gunmetal', tag });
      r.box({ min: [hx - 0.14, hy - 0.04, sign > 0 ? hz + 0.44 : hz - 0.62], max: [hx + 0.14, hy + 0.04, sign > 0 ? hz + 0.62 : hz - 0.44], bevel: 0, material: 'dark', tag });
    }

    // Pitch-control pushrod rising from the rotating swashplate to the blade pitch horn.
    const pBase = [hx + dx * 0.20 + leadX * 0.12, hy - 0.14, hz + dz * 0.20 + leadZ * 0.12];
    const pTop = [hx + dx * 0.36 + leadX * 0.13, hy + 0.01, hz + dz * 0.36 + leadZ * 0.13];
    r.tube({ points: [pBase, pTop], r: 0.016, seg: 5, material: 'steel', tag });
    r.tube({ points: [[hx + dx * 0.36, hy + 0.01, hz + dz * 0.36], pTop], r: 0.018, seg: 4, material: 'dark', tag });

    if (detailed) {
      // Blade retention bolt cap & lead-lag hydraulic damper strut.
      r.disc({
        at: [hx + dx * 0.50, hy + 0.044, hz + dz * 0.50],
        normal: [0, 1, 0], r: 0.032, seg: 6, material: 'steel', tag,
      });
      r.tube({
        points: [
          [hx + dx * 0.22 - leadX * 0.11, hy - 0.02, hz + dz * 0.22 - leadZ * 0.11],
          [hx + dx * 0.44 - leadX * 0.12, hy - 0.02, hz + dz * 0.44 - leadZ * 0.12],
        ],
        r: 0.022, seg: 5, material: 'dark', tag,
      });
    }

    // Swept airfoil blade from root cuff out to full rotor radius with team-colour tip.
    rotorBlade(r, hub, {
      axis, sign, y: hy, root: 0.54, tip: radius, tipLength: 0.40, scale: 1.04,
      material: 'rotor', tipMaterial: 'tip', bevel: 0, tag,
    });

    // Titanium leading-edge erosion strip on full detail.
    if (detailed) {
      const stripLo = 1.4, stripHi = radius - 0.44;
      const leadOff = 0.19 * 1.04;
      r.tube({
        points: [
          [hx + dx * stripLo + leadX * leadOff, hy + 0.002, hz + dz * stripLo + leadZ * leadOff],
          [hx + dx * stripHi + leadX * leadOff, hy + 0.002, hz + dz * stripHi + leadZ * leadOff],
        ],
        r: 0.012, seg: 4, material: 'steel', tag,
      });
    }
  }

  // Bifilar vibration-absorber weights nestled under the hub dome.
  if (detailed) {
    for (let i = 0; i < 4; i++) {
      const a = (i + 0.5) * TAU / 4;
      const wx = hx + Math.cos(a) * 0.28, wz = hz + Math.sin(a) * 0.28;
      r.box({ min: [wx - 0.045, hy + 0.045, wz - 0.045], max: [wx + 0.045, hy + 0.095, wz + 0.045], bevel: 0, material: 'dark', tag });
    }
  }

  rotor.userData.priority = { [tag]: 95 };
  return rotor;
}

/**
 * Four-blade tail rotor (`transport-tail-rotor`, pivot at `tail`, spins about X).
 * Gearbox drive shaft, pitch spider, domed spinner cap and four cambered airfoil
 * blades with yellow hazard warning tips.
 */
export function buildTransportTailRotor(tail, tailRadius, detailed = true) {
  const [tx, ty, tz] = tail;
  const tag = 'tail-rotor';
  const part = new VoxelPart('transport-tail-rotor', { pivot: tail, grid: [tx - 0.1, ty - 0.1, tz - 0.1] });
  const r = part.rounds;

  // Tail gearbox output shaft, blade hub flange, and domed spinner cap along +X.
  r.lathe({
    at: [tx - 0.14, ty, tz], axis: 'x', seg: 10, tag, material: 'gunmetal',
    profile: [
      [0.00, 0.00, 0.7, 'dark'],
      [0.00, 0.065, 0.75, 'steel'],
      [0.08, 0.065, 0.85, 'steel'],
      [0.09, 0.125, 0.95, 'dark'],
      [0.19, 0.125, 1.0, 'gunmetal'],
      [0.26, 0.085, 1.0, 'panel'],
      [0.31, 0.00, 1.0, 'steel'],
    ],
  });

  // Four airfoil tail blades along ±Y and ±Z (lying in the YZ plane, pitched 12 deg).
  const tilt = 0.22;
  const ct = Math.cos(tilt), st = Math.sin(tilt);
  const tipLen = 0.18;
  const bladeSpan = (axis, sign) => {
    const along = axis === 'y' ? ty : tz;
    const cross = axis === 'y' ? tz : ty;
    const polygon = TAIL_FOIL.map(([c, th]) => {
      const rx = th * ct - c * st;
      const rc = c * ct + th * st;
      return axis === 'y' ? [cross + rc * sign, tx + rx] : [tx + rx, cross - rc * sign];
    });
    const span = (a, b, material) => r.prism({
      axis, polygon,
      range: sign > 0 ? [along + a, along + b] : [along - b, along - a],
      bevel: 0, material, tag,
    });
    span(0.14, tailRadius - tipLen, 'rotor');
    span(tailRadius - tipLen, tailRadius, 'hazard');

    // Root blade grip cuff.
    if (axis === 'y') {
      const y0 = sign > 0 ? ty + 0.09 : ty - 0.18;
      const y1 = sign > 0 ? ty + 0.18 : ty - 0.09;
      r.box({ min: [tx - 0.032, y0, tz - 0.048], max: [tx + 0.042, y1, tz + 0.048], bevel: 0, material: 'dark', tag });
    } else {
      const z0 = sign > 0 ? tz + 0.09 : tz - 0.18;
      const z1 = sign > 0 ? tz + 0.18 : tz - 0.09;
      r.box({ min: [tx - 0.032, ty - 0.048, z0], max: [tx + 0.042, ty + 0.048, z1], bevel: 0, material: 'dark', tag });
    }

    if (detailed) {
      const dy = axis === 'y' ? sign : 0, dz = axis === 'z' ? sign : 0;
      const py = axis === 'y' ? 0 : -sign, pz = axis === 'z' ? 0 : sign;
      r.tube({
        points: [
          [tx + 0.11, ty + dy * 0.07 + py * 0.04, tz + dz * 0.07 + pz * 0.04],
          [tx + 0.02, ty + dy * 0.14 + py * 0.05, tz + dz * 0.14 + pz * 0.05],
        ],
        r: 0.010, seg: 4, material: 'steel', tag,
      });
    }
  };

  bladeSpan('y', 1);
  bladeSpan('y', -1);
  bladeSpan('z', 1);
  bladeSpan('z', -1);

  part.userData.priority = { [tag]: 65 };
  return part;
}
