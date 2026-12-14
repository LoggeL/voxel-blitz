// Detailed attack-helicopter rotor assemblies (main 4-blade articulated rotor +
// Apache-style scissored 4-blade tail rotor). Authored into each part's RoundSet
// so every rotor merges into one draw call and breaks away cleanly on wreck.
import { VoxelPart } from '../voxel-model/dsl.js';
import { rotorBlade } from './round-parts.js';

/**
 * Articulated 4-blade attack-helicopter main rotor: splined mast, dual swashplates,
 * scissor drive links, 4 pitch-control rods, aerodynamic hub beanie cap, blade
 * grips with lead-lag dampers, and 4 swept airfoil blades with team-coloured tips.
 */
export function buildMainRotor(name, hub, radius, detailed = true) {
  const [hx, hy, hz] = hub;
  const rotor = new VoxelPart(name, { pivot: hub, grid: [hx - 0.1, hy - 0.1, hz - 0.1] });
  const r = rotor.rounds, tag = 'rotor';

  // Vertical rotor mast shaft + lower stationary & upper rotating swashplates + hub beanie cap.
  r.lathe({
    at: [hx, hy - 0.36, hz], axis: 'y', seg: 10, tag, material: 'gunmetal',
    profile: [
      [0.00, 0.00, 0.7, 'dark'],
      [0.00, 0.125, 0.85, 'dark'],
      [0.07, 0.095, 0.95, 'steel'],
      [0.14, 0.095, 0.95, 'steel'],
      [0.15, 0.23, 0.85, 'dark'],      // lower stationary swashplate
      [0.185, 0.23, 1.0, 'gunmetal'],
      [0.195, 0.115, 0.8, 'steel'],    // swashplate gimbal bearing
      [0.215, 0.21, 0.9, 'gunmetal'],  // upper rotating swashplate
      [0.245, 0.21, 1.0, 'steel'],
      [0.255, 0.105, 0.9, 'gunmetal'],
      [0.32, 0.105, 0.95, 'gunmetal'],
      [0.33, 0.30, 0.88, 'dark'],      // central rotor yoke flange
      [0.43, 0.30, 1.0, 'gunmetal'],   // central rotor yoke body
      [0.45, 0.27, 1.0, 'dark'],       // aerodynamic hub beanie cap
      [0.53, 0.23, 1.0, 'gunmetal'],
      [0.575, 0.12, 1.0, 'gunmetal'],
      [0.59, 0.00, 1.0, 'steel'],      // top cap bolt
    ],
  });

  // Twin rotating scissor links bridging mast collar and upper swashplate.
  for (const side of [-1, 1]) {
    const a = side * 0.14, b = side * 0.22;
    r.tube({
      points: [[hx + a, hy - 0.12, hz + side * 0.12], [hx + b, hy - 0.07, hz + side * 0.15], [hx + a, hy - 0.02, hz + side * 0.10]],
      r: 0.017, seg: 4, material: 'steel', tag,
    });
  }

  // Four blade stations (+X, -X, +Z, -Z).
  const stations = [
    { axis: 'x', sign: 1, dx: 1, dz: 0, px: 0, pz: 1 },
    { axis: 'x', sign: -1, dx: -1, dz: 0, px: 0, pz: -1 },
    { axis: 'z', sign: 1, dx: 0, dz: 1, px: -1, pz: 0 },
    { axis: 'z', sign: -1, dx: 0, dz: -1, px: 1, pz: 0 },
  ];

  for (const st of stations) {
    const { axis, sign, dx, dz, px, pz } = st;
    // Articulated blade-grip clevis from hub yoke (r=0.25) to blade root (r=0.68).
    r.box({
      min: [hx + Math.min(dx * 0.25, dx * 0.68) - Math.abs(px) * 0.105, hy - 0.055, hz + Math.min(dz * 0.25, dz * 0.68) - Math.abs(pz) * 0.105],
      max: [hx + Math.max(dx * 0.25, dx * 0.68) + Math.abs(px) * 0.105, hy + 0.055, hz + Math.max(dz * 0.25, dz * 0.68) + Math.abs(pz) * 0.105],
      bevel: 0, axis, material: 'gunmetal', tag,
    });

    // Blade root cuff collar wrapping the transition into the composite blade.
    r.box({
      min: [hx + Math.min(dx * 0.62, dx * 0.84) - Math.abs(px) * 0.145, hy - 0.044, hz + Math.min(dz * 0.62, dz * 0.84) - Math.abs(pz) * 0.145],
      max: [hx + Math.max(dx * 0.62, dx * 0.84) + Math.abs(px) * 0.145, hy + 0.044, hz + Math.max(dz * 0.62, dz * 0.84) + Math.abs(pz) * 0.145],
      bevel: 0, axis, material: 'dark', tag,
    });

    // Pitch-control rod from rotating swashplate rim up to the blade pitch horn.
    const hornX = hx + dx * 0.36 + px * 0.135;
    const hornZ = hz + dz * 0.36 + pz * 0.135;
    r.tube({
      points: [[hx + dx * 0.17 + px * 0.11, hy - 0.13, hz + dz * 0.17 + pz * 0.11], [hornX, hy - 0.01, hornZ]],
      r: 0.016, seg: 4, material: 'steel', tag,
    });
    r.tube({
      points: [[hx + dx * 0.36, hy, hz + dz * 0.36], [hornX, hy, hornZ]],
      r: 0.022, seg: 4, material: 'gunmetal', tag,
    });

    if (detailed) {
      // Hydraulic lead-lag damper strut on trailing side of each grip.
      r.tube({
        points: [
          [hx + dx * 0.24 - px * 0.16, hy - 0.01, hz + dz * 0.24 - pz * 0.16],
          [hx + dx * 0.56 - px * 0.11, hy - 0.01, hz + dz * 0.56 - pz * 0.11],
        ],
        r: 0.021, seg: 4, material: 'dark', tag,
      });
      // Twin steel blade-retention bolt heads on top of each grip clevis.
      for (const dist of [0.46, 0.60]) {
        r.disc({ at: [hx + dx * dist, hy + 0.057, hz + dz * dist], normal: [0, 1, 0], r: 0.032, seg: 6, material: 'steel', tag });
      }
      r.disc({ at: [hx + dx * 0.14, hy + 0.205, hz + dz * 0.14], normal: [0, 1, 0], r: 0.022, seg: 6, material: 'steel', tag });
    }

    // Main composite airfoil blade: 0.38 m chord, crisp team-coloured outer tip (0.72 m).
    rotorBlade(r, hub, {
      axis, sign, y: hy, root: 0.66, tip: radius - 0.03, tipLength: 0.72,
      scale: 1.06, material: 'rotor', tipMaterial: 'tip', bevel: 0.008, tag,
    });

    // Swept blade-tip cap closing out cleanly to exact radius.
    r.box({
      min: [hx + Math.min(dx * (radius - 0.05), dx * radius) - Math.abs(px) * 0.14, hy - 0.018, hz + Math.min(dz * (radius - 0.05), dz * radius) - Math.abs(pz) * 0.14],
      max: [hx + Math.max(dx * (radius - 0.05), dx * radius) + Math.abs(px) * 0.14, hy + 0.018, hz + Math.max(dz * (radius - 0.05), dz * radius) + Math.abs(pz) * 0.14],
      bevel: 0, axis, material: 'tip', tag,
    });

    // Metallic leading-edge erosion strip along the outer blade span.
    if (detailed) {
      const leadOffset = 0.17;
      r.box({
        min: [
          hx + Math.min(dx * 0.90, dx * (radius - 0.74)) + (axis === 'z' ? sign * leadOffset - 0.022 : 0),
          hy - 0.016,
          hz + Math.min(dz * 0.90, dz * (radius - 0.74)) + (axis === 'x' ? -sign * leadOffset - 0.022 : 0),
        ],
        max: [
          hx + Math.max(dx * 0.90, dx * (radius - 0.74)) + (axis === 'z' ? sign * leadOffset + 0.022 : 0),
          hy + 0.016,
          hz + Math.max(dz * 0.90, dz * (radius - 0.74)) + (axis === 'x' ? -sign * leadOffset + 0.022 : 0),
        ],
        bevel: 0, axis, material: 'gunmetal', tag,
      });
    }
  }

  rotor.userData.priority = { rotor: 95 };
  return rotor;
}

/**
 * Apache-style 4-blade scissored tail rotor (60°/120° quiet-blade offset pairs):
 * drive shaft collar, hub drums, pitch spider with links, spinner cap, and 4
 * airfoil blades with team-coloured tips. Spins about local X.
 */
export function buildTailRotor(name, tailHub, tailRadius, detailed = true) {
  const [tx, ty, tz] = tailHub;
  const tail = new VoxelPart(name, { pivot: tailHub, grid: [tx - 0.1, ty - 0.1, tz - 0.1] });
  const r = tail.rounds, tag = 'tail-rotor';

  r.lathe({
    at: [tx - 0.18, ty, tz], axis: 'x', seg: 8, tag, material: 'gunmetal',
    profile: [
      [0.00, 0.00, 0.7, 'dark'],
      [0.00, 0.065, 0.85, 'dark'],
      [0.09, 0.065, 0.9, 'gunmetal'],
      [0.10, 0.115, 0.95, 'gunmetal'],  // inner blade pair hub
      [0.19, 0.115, 0.95, 'dark'],
      [0.21, 0.105, 0.95, 'gunmetal'],  // outer blade pair hub
      [0.29, 0.105, 1.0, 'steel'],      // pitch spider flange
      [0.33, 0.065, 1.0, 'dark'],       // spinner cone
      [0.39, 0.00, 1.0, 'steel'],
    ],
  });

  // Two blade pairs offset along X and scissored at 60° / 120° (quiet AH-64 signature).
  const blades = [
    { angle: 0, x: tx - 0.035 },
    { angle: Math.PI, x: tx - 0.035 },
    { angle: Math.PI / 3, x: tx + 0.045 },
    { angle: Math.PI + Math.PI / 3, x: tx + 0.045 },
  ];

  const bladePrism = (xCentre, angle, r0, r1, halfChord0, halfChord1, halfThick, material) => {
    const c = Math.cos(angle), s = Math.sin(angle);
    const pt = (rad, chord) => [ty + c * rad - s * chord, tz + s * rad + c * chord];
    r.prism({
      axis: 'x',
      polygon: [pt(r0, -halfChord0), pt(r1, -halfChord1), pt(r1, halfChord1), pt(r0, halfChord0)],
      range: [xCentre - halfThick, xCentre + halfThick],
      bevel: 0, material, tag,
    });
  };

  for (const { angle, x } of blades) {
    bladePrism(x, angle, 0.07, 0.19, 0.048, 0.055, 0.025, 'gunmetal');
    bladePrism(x, angle, 0.18, tailRadius - 0.20, 0.068, 0.062, 0.017, 'rotor');
    bladePrism(x, angle, tailRadius - 0.20, tailRadius, 0.062, 0.052, 0.016, 'tip');

    if (detailed) {
      const c = Math.cos(angle + 0.35), s = Math.sin(angle + 0.35);
      r.tube({
        points: [
          [tx + 0.11, ty + c * 0.06, tz + s * 0.06],
          [x + 0.02, ty + c * 0.14, tz + s * 0.14],
        ],
        r: 0.011, seg: 4, material: 'steel', tag,
      });
    }
  }

  tail.userData.priority = { 'tail-rotor': 65 };
  return tail;
}
