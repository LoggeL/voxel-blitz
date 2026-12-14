// Close-up gunship trim, watertight faceted armored canopy, 3D cockpit interior,
// twin turbine intakes & IR-suppressed exhausts, wheeled trailing-arm landing
// gear, TADS/FLIR nose sensor turret, stub wings & Hydra rocket pods, 30mm M230
// chin autocannon, and finned AGM-114 guided AT missiles. Every detail shares
// its parent's fragment tag so wreck swaps and tumbling debris stay clean.
import { VoxelPart } from '../voxel-model/dsl.js';
import { barrel, lamp, whip } from './round-parts.js';

const TAU = Math.PI * 2;

function pair(side, lo, hi) {
  return side < 0 ? [-hi, -lo] : [lo, hi];
}

function box(set, min, max, material, tag = null) {
  set.box({ min, max, material, bevel: 0, tag });
}

/** Compact multi-material aircraft tire lathe (9 stations, ~160 tris at seg=10). */
function aircraftWheel(set, at, { radius, width, seg = 10, tag = null, dish = 'drab', cap = 'gunmetal' }) {
  const h = width / 2, rr = radius * 0.56, hr = radius * 0.22;
  set.lathe({
    at, axis: 'x', seg, tag, material: 'rubber',
    profile: [
      [-h + 0.015, 0, 1, cap],
      [-h + 0.015, hr, 0.9, dish],
      [-h + 0.045, rr * 0.85, 0.8, dish],
      [-h + 0.01, rr, 0.85, 'rubber'],
      [-h, radius - 0.028, 1, 'rubber'],
      [-h + 0.025, radius, 1, 'rubber'],
      [h - 0.025, radius, 1, 'rubber'],
      [h, radius - 0.028, 1, 'rubber'],
      [h - 0.01, rr, 0.85, dish],
      [h - 0.045, rr * 0.85, 0.8, dish],
      [h - 0.015, hr, 0.9, cap],
      [h - 0.015, 0, 1, cap],
    ],
  });
}

/**
 * Watertight faceted armored glass canopy & slender structural struts, plus 3D
 * exterior-visible cockpit interior (armored seats, consoles, pedals, glare
 * deck). Strictly honours 1P clearance (>= 0.30 m from driver/gunner eyes
 * [±0.36, 2.14, -1.05]) and keeps exterior dash <= y=1.74, z<=-2.04 so the
 * 1P cockpit overlay renders cleanly in front with zero z-fighting.
 */
export function dressCanopyAndCockpit(hull, seats, detailed) {
  const s = hull.rounds;

  // --- Armored canopy roof cap & overhead spine (aligned with helicopter-cockpit.js at x=±0.725, z=-1.48) ---
  s.prism({
    axis: 'x',
    polygon: [[2.50, -1.48], [2.57, -1.42], [2.58, -0.26], [2.50, -0.26]],
    range: [-0.725, 0.725], bevel: 0.018, material: 'dark',
  });
  box(s, [-0.62, 2.555, -1.36], [0.62, 2.59, -0.32], 'gunmetal');
  box(s, [-0.725, 2.48, -1.51], [0.725, 2.53, -1.45], 'dark');
  box(s, [-0.026, 2.48, -1.48], [0.026, 2.53, -0.26], 'dark');

  // --- Front sloped armored windshield (coincident with helicopter-cockpit.js A-pillars & center mullion!) ---
  // Slopes from cowl (y=1.66, z=-2.15) through (y=1.82, z=-2.04) up to roof header (y=2.50, z=-1.48).
  // Exterior pillars sit flush outside the 1P overlay frames -> ZERO doubled mullions in 1P!
  for (const side of [-1, 1]) {
    const [x0, x1] = pair(side, 0.022, 0.71);
    s.prism({
      axis: 'x',
      polygon: [[1.66, -2.16], [2.50, -1.49], [2.50, -1.47], [1.66, -2.14]],
      range: [x0, x1], bevel: 0, material: 'glass',
    });
    // Low-parked exterior wipers tucked below the 1P glare shield (y=1.81) so 1P shows only its own sharp wipers.
    s.tube({
      points: [[side * 0.14, 1.67, -2.16], [side * 0.48, 1.75, -2.10]],
      r: 0.010, seg: 4, material: 'dark',
    });
  }
  // Center windshield mullion coincident with 1P divider [0, 1.82, -2.03] -> [0, 2.50, -1.48].
  s.tube({ points: [[0, 1.66, -2.15], [0, 2.50, -1.48]], r: 0.020, seg: 5, material: 'dark' });
  box(s, [-0.73, 1.60, -2.18], [0.73, 1.67, -2.10], 'dark');

  // --- Watertight trapezoidal side armored windows & crisp A/B/C pillars (x = ±0.725) ---
  // Distance from eyes [±0.36, 2.14, -1.05] to x = ±0.725 is 0.365 m (> 0.22 m everywhere!).
  for (const side of [-1, 1]) {
    const sx = side * 0.725;
    // A-pillar coincident with helicopter-cockpit.js [±0.72, 1.66, -2.00] -> [±0.72, 2.50, -1.48].
    s.tube({ points: [[sx, 1.66, -2.15], [sx, 2.50, -1.48]], r: 0.024, seg: 5, material: 'dark' });
    // Upper roof side rail & lower cockpit sill rail.
    s.tube({ points: [[sx, 2.50, -1.48], [sx, 2.52, -0.26]], r: 0.024, seg: 5, material: 'dark' });
    box(s, [sx - 0.030, 1.56, -2.15], [sx + 0.030, 1.64, -0.26], 'dark');
    // Forward side divider & vertical B-pillar + rear C-pillar.
    s.tube({ points: [[sx, 1.62, -1.52], [sx, 2.50, -1.48]], r: 0.018, seg: 4, material: 'dark' });
    s.tube({ points: [[sx, 1.62, -0.84], [sx, 2.51, -0.84]], r: 0.020, seg: 4, material: 'dark' });
    s.tube({ points: [[sx, 1.60, -0.26], [sx, 2.52, -0.26]], r: 0.028, seg: 5, material: 'dark' });

    // 3 flush watertight side glass panes in the x = ±0.725 plane (zero overhanging edges!).
    const [gx0, gx1] = [sx - 0.008, sx + 0.008];
    s.prism({
      axis: 'x',
      polygon: [[1.64, -2.13], [2.48, -1.48], [1.64, -1.52]],
      range: [gx0, gx1], bevel: 0, material: 'glass',
    });
    s.prism({
      axis: 'x',
      polygon: [[1.64, -1.51], [2.49, -1.47], [2.50, -0.85], [1.64, -0.85]],
      range: [gx0, gx1], bevel: 0, material: 'glass',
    });
    s.prism({
      axis: 'x',
      polygon: [[1.64, -0.83], [2.50, -0.83], [2.50, -0.28], [1.64, -0.28]],
      range: [gx0, gx1], bevel: 0, material: 'glass',
    });
    // Armored cockpit shoulder sill ledge bridging greenhouse x=±0.725 out to EFABS cheek x=±0.86.
    const [lx0, lx1] = pair(side, 0.71, 0.85);
    box(s, [lx0, 1.52, -2.02], [lx1, 1.60, -0.26], 'gunmetal');
  }

  // --- 3D Exterior-Visible Cockpit Interior ---
  // Rear armored firewall bulkhead behind seats (z = -0.34..-0.24).
  box(s, [-0.65, 1.00, -0.34], [0.65, 2.48, -0.24], 'interior');
  for (const x of [-0.42, 0, 0.42]) box(s, [x - 0.025, 1.04, -0.36], [x + 0.025, 2.44, -0.33], 'dark');

  // Forward cockpit instrument deck & glare backing (strictly y<=1.74, z<=-2.04 per @cockpits).
  box(s, [-0.62, 1.00, -2.18], [0.62, 1.73, -2.04], 'dark');
  for (const x of [-0.44, -0.22, 0.22, 0.44]) {
    box(s, [x - 0.08, 1.49, -2.042], [x + 0.08, 1.66, -2.033], 'screen');
  }

  // Center avionics pedestal console & side avionics consoles.
  box(s, [-0.11, 1.00, -1.94], [0.11, 1.37, -0.82], 'dark');
  box(s, [-0.09, 1.37, -1.88], [0.09, 1.40, -0.92], 'gunmetal');
  box(s, [-0.05, 1.398, -1.70], [0.05, 1.408, -1.52], 'screen');
  for (const side of [-1, 1]) {
    const [x0, x1] = pair(side, 0.58, 0.66);
    box(s, [x0, 1.00, -1.90], [x1, 1.46, -0.68], 'dark');
    box(s, [x0 + 0.008, 1.46, -1.84], [x1 - 0.008, 1.485, -0.76], 'gunmetal');
  }

  // Sculpted armored bucket seats for pilot and gunner (hips at [±0.36, 1.40, -0.95]).
  for (const seat of seats) {
    const [sx, sy, sz] = seat.position;
    box(s, [sx - 0.20, 1.01, sz - 0.22], [sx + 0.20, sy - 0.16, sz + 0.22], 'dark');
    box(s, [sx - 0.195, sy - 0.16, sz + 0.21], [sx + 0.195, sy + 0.62, sz + 0.29], 'gunmetal');
    for (const bs of [-1, 1]) {
      const bx = sx + bs * 0.19;
      box(s, [bx - 0.024, 1.12, sz - 0.15], [bx + 0.024, sy + 0.34, sz + 0.24], 'dark');
    }
    box(s, [sx - 0.17, sy - 0.19, sz - 0.19], [sx + 0.17, sy - 0.11, sz + 0.19], 'seat');
    box(s, [sx - 0.165, sy - 0.12, sz + 0.15], [sx + 0.165, sy + 0.48, sz + 0.22], 'seat');
    box(s, [sx - 0.115, sy + 0.50, sz + 0.16], [sx + 0.115, sy + 0.65, sz + 0.23], 'seat');
    if (detailed) {
      for (const hs of [-1, 1]) {
        box(s, [sx + hs * 0.07 - 0.016, sy + 0.02, sz + 0.138], [sx + hs * 0.07 + 0.016, sy + 0.46, sz + 0.152], 'dark');
      }
      for (const ps of [-1, 1]) {
        box(s, [sx + ps * 0.10 - 0.032, 1.03, -1.85], [sx + ps * 0.10 + 0.032, 1.14, -1.81], 'gunmetal');
      }
    }
  }
  s.lathe({
    at: [-0.36, 1.00, -1.33], axis: 'y', seg: 6, material: 'rubber',
    profile: [[0, 0], [0, 0.07], [0.16, 0.03], [0.17, 0]],
  });
}

/**
 * Gunship fuselage trim: tapered camo nose cowling, EFABS armored avionics
 * cheeks, sculpted dual TADS/FLIR nose sensor pods + PNVS turret, wire-strike
 * cutters, pitot probes, antennas, flare dispensers, and Tank-style stripes.
 */
export function dressFuselageAndNose(hull, detailed) {
  const s = hull.rounds;

  // --- Sculpted tapered camo nose glacis & sensor shroud (replaces blocky voxel nose!) ---
  s.prism({
    axis: 'x',
    polygon: [[1.28, -3.38], [1.44, -2.92], [1.65, -2.14], [1.34, -2.14], [1.04, -3.38]],
    range: [-0.54, 0.54], bevel: 0.025, material: 'paint',
  });
  // Tapered nose cone sides narrowing cleanly into the TADS/FLIR bay (no black toaster box!).
  s.prism({
    axis: 'y',
    polygon: [[-3.52, -0.34], [-3.52, 0.34], [-2.12, 0.68], [-2.12, -0.68]],
    range: [0.84, 1.32], bevel: 0, material: 'paint',
  });
  // Ventral armored belly keel raised to y=0.78 ahead of z=-2.35 so chin cannon sits proudly exposed!
  s.prism({
    axis: 'x',
    polygon: [[0.56, -2.28], [0.56, -0.60], [0.70, -0.60], [0.84, -3.28], [0.74, -3.28]],
    range: [-0.42, 0.42], bevel: 0, material: 'gunmetal',
  });

  // --- Armored Forward Avionics Bays (EFABS cheeks) & side armor trim ---
  for (const side of [-1, 1]) {
    // Chamfered angular EFABS cheek panel along lower cockpit flank (voxel flank narrowed behind it).
    s.prism({
      axis: 'y',
      polygon: [
        [-2.74, side * 0.54], [-2.26, side * 0.88], [-0.96, side * 0.91],
        [-0.82, side * 0.80], [-0.82, side * 0.64], [-2.74, side * 0.44],
      ],
      range: [0.68, 1.38], bevel: 0.022, material: 'panel',
    });
    // Recessed side avionics cooling louver grille on each cheek.
    const [gx0, gx1] = pair(side, 0.885, 0.928);
    box(s, [gx0, 0.84, -2.02], [gx1, 1.18, -1.44], 'dark');
    for (const y of [0.89, 0.99, 1.09]) {
      box(s, [side < 0 ? -0.935 : 0.90, y, -1.99], [side < 0 ? -0.90 : 0.935, y + 0.026, -1.47], 'gunmetal');
    }
    // Crew boarding footstep stirrup (straight crisp tube segments, low poly!).
    s.tube({
      points: [
        [side * 0.82, 0.72, -1.24], [side * 0.94, 0.72, -1.24],
        [side * 0.94, 0.60, -1.24], [side * 0.94, 0.60, -1.04],
        [side * 0.94, 0.72, -1.04], [side * 0.82, 0.72, -1.04],
      ],
      r: 0.015, seg: 4, material: 'steel', caps: false,
    });
    // Forward Pitot air-data probe jutting cleanly from nose cheek.
    s.tube({
      points: [[side * 0.52, 1.26, -2.62], [side * 0.56, 1.26, -3.06]],
      r: [0.016, 0.009], seg: 4, material: 'steel',
    });
    // Chaff/Flare countermeasure dispenser pod at emitters.flares [±0.80, 1.20, 1.20].
    const [fx0, fx1] = pair(side, 0.68, 0.86);
    box(s, [fx0, 1.06, 1.02], [fx1, 1.32, 1.36], 'gunmetal');
    box(s, [side < 0 ? -0.87 : 0.848, 1.10, 1.06], [side < 0 ? -0.848 : 0.87, 1.28, 1.32], 'exhaust');

    if (detailed) {
      for (const y of [1.14, 1.24]) for (const z of [1.12, 1.20, 1.28]) {
        s.disc({ at: [side * 0.872, y, z], normal: [side, 0, 0], r: 0.022, seg: 6, material: 'hazard' });
      }
      for (const z of [-2.40, -2.12, -1.32, -1.04]) {
        s.disc({ at: [side * 0.914, 1.28, z], normal: [side, 0, 0], r: 0.021, seg: 6, material: 'steel' });
      }
      // Subtle diagonal panel seam line on EFABS cheek.
      s.prism({
        axis: 'x',
        polygon: [[0.72, -1.34], [0.72, -1.31], [1.34, -1.18], [1.34, -1.21]],
        range: pair(side, 0.88, 0.916), bevel: 0, material: 'dark',
      });
      // Crew grab handle above cheek sill.
      s.tube({
        points: [[side * 0.80, 1.48, -0.76], [side * 0.855, 1.48, -0.76], [side * 0.855, 1.48, -0.50], [side * 0.80, 1.48, -0.50]],
        r: 0.014, seg: 4, material: 'steel', caps: false,
      });
    }
  }

  // --- Sculpted Dual TADS/FLIR Optical Turret Pods (z = -3.44..-3.80) ---
  box(s, [-0.34, 0.86, -3.60], [0.34, 1.28, -3.42], 'gunmetal');
  // Port FLIR / Illuminator cylindrical optic shroud facing -Z behind lightAnchor 'head' [-0.1, 1.1, -3.85].
  s.lathe({
    at: [-0.15, 1.08, -3.56], axis: 'z', dir: -1, seg: 10, material: 'gunmetal',
    profile: [
      [0.00, 0.00, 0.8, 'dark'], [0.00, 0.135, 0.9, 'gunmetal'],
      [0.14, 0.135, 1.0, 'dark'], [0.22, 0.125, 1.0, 'dark'],
      [0.23, 0.095, 1.0, 'steel'], [0.225, 0.082, 1.0, 'head'],
      [0.24, 0.00, 1.0, 'head'],
    ],
  });
  // Starboard TADS Day/Thermal spherical gimbal ball with coated green FLIR lens.
  s.sphere({ at: [0.16, 1.04, -3.63], r: 0.152, seg: 10, rings: 6, material: 'dark' });
  s.lathe({
    at: [0.16, 1.02, -3.73], axis: 'z', dir: -1, seg: 8, material: 'steel',
    profile: [[0.00, 0.00], [0.00, 0.078], [0.052, 0.078], [0.06, 0.064, 1, 'screen'], [0.066, 0.00, 1, 'screen']],
  });
  // Upper PNVS (Pilot Night Vision Sensor) mini-turret perched on nose brow (y <= 1.56, clear of 1P view).
  s.lathe({
    at: [0, 1.32, -3.14], axis: 'y', seg: 8, material: 'gunmetal',
    profile: [[0, 0], [0, 0.10], [0.07, 0.095], [0.09, 0.065], [0.09, 0]],
  });
  s.sphere({ at: [0, 1.45, -3.14], r: 0.11, seg: 8, rings: 5, material: 'dark' });
  s.lathe({
    at: [0, 1.45, -3.22], axis: 'z', dir: -1, seg: 8, material: 'steel',
    profile: [[0, 0], [0, 0.058], [0.038, 0.058], [0.044, 0.044, 1, 'screen'], [0.048, 0, 1, 'screen']],
  });

  // --- Wire-Strike Protection Cutters (upper canopy brow + ventral nose) ---
  s.prism({
    axis: 'x',
    polygon: [[2.54, -1.52], [2.84, -1.32], [2.84, -1.26], [2.54, -1.34]],
    range: [-0.016, 0.016], bevel: 0, material: 'gunmetal',
  });
  s.prism({
    axis: 'x',
    polygon: [[0.58, -2.02], [0.38, -1.84], [0.38, -1.78], [0.58, -1.80]],
    range: [-0.016, 0.016], bevel: 0, material: 'gunmetal',
  });

  // --- Dorsal & ventral IFF/RWR blade antennas + aft HF whip antenna ---
  s.prism({
    axis: 'x',
    polygon: [[2.24, 1.94], [2.50, 2.04], [2.50, 2.16], [2.24, 2.18]],
    range: [-0.016, 0.016], bevel: 0, material: 'radome', tag: 'tail',
  });
  s.prism({
    axis: 'x',
    polygon: [[1.32, 1.82], [1.06, 1.94], [1.06, 2.06], [1.32, 2.08]],
    range: [-0.014, 0.014], bevel: 0, material: 'dark', tag: 'tail',
  });
  whip(s, [0.22, 2.26, 1.62], 1.12, { lean: [0.04, 0.14], r: [0.024, 0.010], seg: 4 });
}

/**
 * Twin turbine engine nacelles (intake cowlings with turbine spinners & stator
 * vanes, Black-Hole IR-suppressed baffled exhaust ducts, oil-cooler louvers)
 * plus central rotor transmission doghouse & mast boot.
 */
export function dressEngines(hull, detailed) {
  const s = hull.rounds;

  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'engine-left' : 'engine-right';
    const ex = side * 0.80;

    // Cylindrical turbine air intake cowling + recessed dark throat + steel spinner cone.
    s.lathe({
      at: [ex, 2.22, -0.02], axis: 'z', dir: -1, seg: 12, tag, material: 'gunmetal',
      profile: [
        [0.00, 0.00, 0.8, 'dark'],
        [0.00, 0.31, 0.9, 'gunmetal'],
        [0.20, 0.31, 1.0, 'gunmetal'],
        [0.255, 0.295, 1.0, 'dark'],
        [0.24, 0.255, 1.0, 'gunmetal'],  // rounded intake lip
        [0.16, 0.23, 0.7, 'dark'],
        [0.00, 0.235, 0.45, 'exhaust'],
        [0.00, 0.00, 0.4, 'exhaust'],
      ],
    });
    s.lathe({
      at: [ex, 2.22, -0.04], axis: 'z', dir: -1, seg: 8, tag, material: 'steel',
      profile: [[0.00, 0.00], [0.00, 0.09], [0.10, 0.072], [0.20, 0.00]],
    });
    if (detailed) {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU, c = Math.cos(a), sn = Math.sin(a);
        s.tube({
          points: [[ex + c * 0.07, 2.22 + sn * 0.07, -0.11], [ex + c * 0.23, 2.22 + sn * 0.23, -0.11]],
          r: 0.013, seg: 4, material: 'gunmetal', tag,
        });
      }
      for (const z of [0.18, 0.56, 0.94, 1.54]) {
        s.disc({ at: [side * 1.125, 1.94, z], normal: [side, 0, 0], r: 0.021, seg: 6, material: 'steel', tag });
      }
    }

    // IR-suppressed "Black Hole" baffled exhaust duct opening at emitters.exhaust [±1.0, 2.2, 1.85].
    const [dx0, dx1] = pair(side, 0.72, 1.14);
    box(s, [dx0, 1.96, 1.42], [dx1, 2.42, 1.84], 'gunmetal', tag);
    const [cx0, cx1] = pair(side, 0.78, 1.09);
    box(s, [cx0, 2.02, 1.79], [cx1, 2.36, 1.855], 'exhaust', tag);
    for (const y of [2.09, 2.19, 2.29]) {
      box(s, [cx0 - 0.01, y - 0.014, 1.82], [cx1 + 0.01, y + 0.014, 1.875], 'gunmetal', tag);
    }
    const [mx0, mx1] = pair(side, 1.125, 1.155);
    for (const z of [1.50, 1.62, 1.74]) box(s, [mx0, 2.04, z], [mx1, 2.34, z + 0.055], 'dark', tag);
  }

  // --- Central Rotor Transmission Doghouse & Mast Boot ---
  s.prism({
    axis: 'x',
    polygon: [[2.52, -0.84], [2.78, -0.60], [2.78, 0.36], [2.52, 0.42]],
    range: [-0.42, 0.42], bevel: 0.025, material: 'gunmetal',
  });
  box(s, [-0.28, 2.55, -0.81], [0.28, 2.72, -0.68], 'dark');
  for (const y of [2.58, 2.64, 2.70]) box(s, [-0.26, y, -0.828], [0.26, y + 0.018, -0.79], 'steel');
  // Stationary rotor mast, lower swashplate collar & hub core nested inside mainRotor
  // (y=2.74..3.16): zero z-fighting when parked and keeps the spinning blur disc (y=3.10)
  // anchored solidly to the transmission at full RPM when mainRotor hides.
  s.lathe({
    at: [0, 2.74, -0.35], axis: 'y', seg: 10, material: 'dark',
    profile: [
      [0.00, 0.00, 0.8, 'dark'],
      [0.00, 0.25, 0.9, 'dark'],
      [0.06, 0.25, 1.0, 'dark'],
      [0.10, 0.13, 0.95, 'gunmetal'],
      [0.11, 0.082, 0.95, 'steel'],
      [0.155, 0.082, 0.95, 'steel'],
      [0.16, 0.18, 0.88, 'dark'],      // stationary lower swashplate collar
      [0.185, 0.18, 1.0, 'gunmetal'],
      [0.19, 0.082, 0.95, 'steel'],    // upper mast shaft
      [0.33, 0.082, 0.95, 'gunmetal'],
      [0.34, 0.19, 0.92, 'dark'],      // hub core bridging blur disc at y=3.10
      [0.39, 0.19, 1.0, 'gunmetal'],
      [0.415, 0.11, 1.0, 'dark'],      // top hub cap (y=3.16, nested inside beanie)
      [0.425, 0.00, 1.0, 'steel'],
    ],
  });
}

/**
 * Aerodynamic swept stub wings, underwing ordnance pylons with sway braces,
 * multi-tube cylindrical Hydra rocket pods (with 7 visible rocket noses),
 * wingtip ATGM launch rails, and streamlined red/green nav light pods.
 */
export function dressWingsAndPods(hull, pods, detailed) {
  const s = hull.rounds;

  for (const [index, podPos] of pods.sides.entries()) {
    const side = index === 0 ? -1 : 1;
    const tag = side < 0 ? 'wing-left' : 'wing-right';
    const [wx0, wx1] = pair(side, 0.76, 1.72);

    // Cambered aerodynamic stub wing airfoil prism along X.
    s.prism({
      axis: 'x',
      polygon: [
        [1.46, -0.98], [1.56, -0.84], [1.59, -0.44], [1.54, 0.08],
        [1.47, 0.24], [1.43, 0.22], [1.41, -0.78],
      ],
      range: [wx0, wx1], bevel: 0.018, material: 'paint', tag,
    });
    const [rx0, rx1] = pair(side, 0.72, 0.94);
    box(s, [rx0, 1.39, -0.92], [rx1, 1.61, 0.18], 'gunmetal', tag);
    box(s, [wx0 + 0.04, 1.44, -1.00], [wx1 - 0.04, 1.52, -0.92], 'dark', tag);

    // Underwing ordnance pylon strut + sway-brace arms gripping the rocket pod.
    const px = podPos[0], py = podPos[1], pz = podPos[2];
    s.prism({
      axis: 'x',
      polygon: [[1.44, -0.66], [1.44, 0.22], [1.34, 0.16], [1.34, -0.60]],
      range: [px - 0.065, px + 0.065], bevel: 0, material: 'gunmetal', tag,
    });
    if (detailed) {
      for (const z of [-0.44, -0.02]) for (const sb of [-1, 1]) {
        s.tube({ points: [[px + sb * 0.06, 1.40, z], [px + sb * 0.19, 1.32, z]], r: 0.014, seg: 4, material: 'steel', tag });
      }
    }

    // M261-style multi-tube cylindrical Hydra rocket pod (ordnance gunmetal, face flush at podPos).
    const L = 1.16, R = 0.275;
    s.lathe({
      at: [px, py, pz + L], axis: 'z', dir: -1, seg: 12, tag, material: 'gunmetal',
      profile: [
        [0.00, 0.00, 0.5, 'exhaust'],
        [0.00, 0.17, 0.5, 'exhaust'],
        [0.04, 0.19, 0.8, 'dark'],
        [0.14, R, 1.0, 'gunmetal'],
        [L - 0.08, R, 1.0, 'gunmetal'],
        [L - 0.05, R + 0.015, 1.0, 'dark'],
        [L, R, 1.0, 'gunmetal'],
        [L, R - 0.032, 1.0, 'dark'],
        [L - 0.07, R - 0.038, 0.45, 'exhaust'],
        [L - 0.07, 0.00, 0.45, 'exhaust'],
      ],
    });
    for (const bz of [pz + 0.28, pz + 0.78]) {
      s.torus({ at: [px, py, bz], axis: 'z', R: R + 0.006, r: 0.014, seg: 10, tube: 3, material: 'dark', tag });
    }
    // 7 visible rocket warhead nose cones (1 center + 6 outer ring).
    for (let i = 0; i < 7; i++) {
      const a = i < 6 ? (i / 6) * TAU : 0;
      const rr = i < 6 ? 0.145 : 0;
      const rx = px + Math.cos(a) * rr, ry = py + Math.sin(a) * rr;
      s.lathe({
        at: [rx, ry, pz + 0.065], axis: 'z', dir: -1, seg: 5, tag, material: 'warhead',
        profile: [[0.00, 0.00], [0.00, 0.046], [0.035, 0.046, 1, 'marking'], [0.085, 0.00, 1, 'steel']],
      });
    }

    // Symmetric wingtip ATGM launcher beam + clean lower rail shoe track.
    const [tx0, tx1] = pair(side, 1.66, 1.81);
    box(s, [tx0, 1.40, -0.84], [tx1, 1.56, 0.44], 'gunmetal', tag);
    const railX = side * 1.70;
    box(s, [railX - 0.04, 1.35, -0.78], [railX + 0.04, 1.41, 0.24], 'dark', tag);

    // Streamlined wingtip Navigation Light Pod at [±1.75, 1.50, 0.50].
    box(s, [tx0 + 0.01, 1.42, 0.42], [tx1 - 0.01, 1.56, 0.56], 'dark', tag);
    lamp(s, [side * 1.78, 1.49, 0.50], {
      axis: 'x', dir: side, r: 0.055, lens: side < 0 ? 'navRed' : 'navGreen', bezel: 'dark', tag, seg: 8,
    });
    lamp(s, [side * 1.735, 1.49, 0.55], {
      axis: 'z', dir: 1, r: 0.048, lens: side < 0 ? 'navRed' : 'navGreen', bezel: 'dark', tag, seg: 8,
    });
  }
}

/**
 * Heavy AH-64 Apache-style wheeled trailing-arm main landing gear (with oleo
 * shock absorbers, scissor links, and multi-material lathed rubber tires
 * touching y=0.00) plus an aft-raked trailing tailwheel & tail-strike skid.
 */
export function dressLandingGear(hull, detailed) {
  const s = hull.rounds;

  // --- Main Trailing-Arm Wheeled Gear (x = ±1.00, z = -1.60, ground y = 0.00) ---
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'gear-left' : 'gear-right';
    // Heavy angled trailing-arm leg sweeping from sponson root to wheel axle.
    s.tube({
      points: [[side * 0.64, 0.78, -1.04], [side * 0.84, 0.50, -1.36], [side * 0.92, 0.24, -1.60]],
      r: [0.068, 0.052], seg: 6, material: 'gunmetal', tag,
    });
    const [bx0, bx1] = pair(side, 0.58, 0.78);
    box(s, [bx0, 0.68, -1.16], [bx1, 0.88, -0.94], 'gunmetal', tag);

    // Telescoping hydraulic oleo shock absorber (upper dark barrel + bright steel chrome piston).
    s.tube({ points: [[side * 0.78, 0.84, -1.56], [side * 0.86, 0.52, -1.58]], r: 0.044, seg: 6, material: 'dark', tag });
    s.tube({ points: [[side * 0.86, 0.52, -1.58], [side * 0.92, 0.28, -1.60]], r: 0.028, seg: 6, material: 'steel', tag });
    s.tube({ points: [[side * 0.86, 0.24, -1.60], [side * 1.02, 0.24, -1.60]], r: 0.042, seg: 6, material: 'dark', tag });

    // Multi-material lathed rubber aircraft tire (radius 0.24 m -> bottom exact at y=0.00).
    aircraftWheel(s, [side * 1.00, 0.24, -1.60], { radius: 0.24, width: 0.24, seg: 10, tag });
    if (detailed) {
      s.disc({ at: [side * 1.106, 0.24, -1.60], normal: [side, 0, 0], r: 0.036, seg: 6, material: 'steel', tag });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU;
        s.disc({
          at: [side * 1.098, 0.24 + Math.cos(a) * 0.072, -1.60 + Math.sin(a) * 0.072],
          normal: [side, 0, 0], r: 0.013, seg: 5, material: 'dark', tag,
        });
      }
      s.tube({
        points: [[side * 0.85, 0.54, -1.62], [side * 0.88, 0.44, -1.70], [side * 0.91, 0.34, -1.62]],
        r: 0.013, seg: 4, material: 'gunmetal', tag,
      });
    }
  }

  // --- Aft Raked Trailing Tailwheel & Tail-Strike Skid (z = 3.40, ground y = 0.00) ---
  const tailTag = 'tail';
  s.prism({
    axis: 'x',
    polygon: [[1.48, 2.72], [1.74, 2.72], [1.76, 3.60], [1.52, 3.58]],
    range: [-0.15, 0.15], bevel: 0.02, material: 'gunmetal', tag: tailTag,
  });
  s.tube({ points: [[0, 1.56, 2.92], [0, 0.68, 3.28]], r: 0.052, seg: 6, material: 'gunmetal', tag: tailTag });
  s.tube({ points: [[0, 0.68, 3.28], [0, 0.26, 3.40]], r: 0.032, seg: 6, material: 'steel', tag: tailTag });
  s.tube({ points: [[0, 1.62, 3.54], [0, 0.72, 3.27]], r: 0.030, seg: 5, material: 'gunmetal', tag: tailTag });
  for (const side of [-1, 1]) {
    s.tube({
      points: [[0, 0.30, 3.39], [side * 0.095, 0.24, 3.40], [side * 0.095, 0.19, 3.40]],
      r: 0.021, seg: 4, material: 'dark', tag: tailTag,
    });
  }
  aircraftWheel(s, [0, 0.19, 3.40], { radius: 0.19, width: 0.15, seg: 10, tag: tailTag, cap: 'steel' });
  s.tube({ points: [[0, 1.54, 3.44], [0, 1.38, 3.68], [0, 1.62, 3.74]], r: 0.017, seg: 4, material: 'steel', tag: tailTag });
}

/**
 * Tail boom dorsal drive-shaft fairing, aerodynamic swept horizontal stabilator
 * (preserving team recog colour), 90° tail-rotor gearbox housing, tailcone RWR
 * blister, and top anti-collision strobe pod.
 */
export function dressTail(hull, detailed) {
  const s = hull.rounds, tag = 'tail';

  // Dorsal tail-rotor drive-shaft fairing running cleanly along boom spine.
  s.prism({
    axis: 'x',
    polygon: [[2.16, 1.54], [2.32, 1.62], [2.30, 3.24], [2.16, 3.28]],
    range: [-0.14, 0.14], bevel: 0.018, material: 'gunmetal', tag,
  });
  // Swept cambered horizontal stabilator (preserves recog top/side footprint).
  s.prism({
    axis: 'x',
    polygon: [[1.85, 3.16], [1.97, 3.24], [1.97, 3.52], [1.89, 3.62], [1.84, 3.58], [1.83, 3.22]],
    range: [-0.82, 0.82], bevel: 0.015, material: 'recog', tag,
  });
  for (const side of [-1, 1]) {
    const [ex0, ex1] = pair(side, 0.80, 0.845);
    box(s, [ex0, 1.80, 3.16], [ex1, 2.01, 3.62], 'dark', tag);
  }
  // 90° tail-rotor gearbox housing drum on +X side of vertical fin.
  s.lathe({
    at: [0.06, 2.10, 3.30], axis: 'x', seg: 10, tag, material: 'gunmetal',
    profile: [
      [0.00, 0.00, 0.8], [0.00, 0.165, 0.9], [0.07, 0.165, 1.0, 'dark'],
      [0.10, 0.14, 1.0, 'gunmetal'], [0.16, 0.115, 1.0, 'gunmetal'], [0.16, 0.00, 1.0],
    ],
  });
  s.tube({ points: [[0, 2.18, 3.12], [0, 3.06, 3.46]], r: 0.030, seg: 5, material: 'dark', tag });
  s.lathe({
    at: [0, 1.98, 3.66], axis: 'z', dir: 1, seg: 8, tag, material: 'radome',
    profile: [[0, 0], [0, 0.095], [0.09, 0.085], [0.16, 0, 1, 'dark']],
  });
  // Top anti-collision strobe beacon pod (y <= 3.20, directly below strobe anchor [0, 3.25, 3.7]).
  s.lathe({
    at: [0, 3.06, 3.70], axis: 'y', seg: 8, tag, material: 'dark',
    profile: [[0, 0], [0, 0.09], [0.055, 0.09], [0.065, 0.065, 1, 'strobe'], [0.125, 0.04, 1, 'strobe'], [0.135, 0, 1, 'strobe']],
  });

  if (detailed) {
    for (const z of [1.90, 2.55, 2.98]) box(s, [-0.146, 2.20, z], [0.146, 2.33, z + 0.025], 'dark', tag);
    for (const side of [-1, 1]) {
      s.disc({ at: [side * 0.34, 1.88, 1.80], normal: [side, 0, 0], r: 0.021, seg: 6, material: 'steel', tag });
      s.disc({ at: [side * 0.26, 1.92, 2.86], normal: [side, 0, 0], r: 0.021, seg: 6, material: 'steel', tag });
    }
  }
}

/**
 * Under-nose chin turret azimuth gimbal yoke & flexible 30mm ammo feed chute.
 */
export function buildChinYaw(chin, detailed) {
  const [cx, cy, cz] = chin.pivot;
  const part = new VoxelPart('helicopter-chin-yaw', { pivot: chin.pivot, grid: [cx - 0.1, cy - 0.1, cz - 0.1] });
  const r = part.rounds, tag = 'chin';

  r.lathe({
    at: [cx, cy + 0.18, cz], axis: 'y', seg: 10, tag, material: 'gunmetal',
    profile: [
      [0.00, 0.00, 0.7, 'dark'], [0.00, 0.24, 0.85, 'dark'],
      [0.07, 0.26, 1.0, 'gunmetal'], [0.18, 0.26, 1.0, 'gunmetal'],
      [0.24, 0.20, 0.9, 'dark'], [0.25, 0.00, 0.8, 'dark'],
    ],
  });
  for (const side of [-1, 1]) {
    const [ax0, ax1] = pair(side, 0.16, 0.24);
    box(r, [ax0, cy - 0.06, cz - 0.11], [ax1, cy + 0.22, cz + 0.11], 'gunmetal', tag);
    r.lathe({
      at: [cx + side * 0.23, cy, cz], axis: 'x', dir: side, seg: 6, tag, material: 'steel',
      profile: [[0, 0], [0, 0.055], [0.032, 0.055], [0.04, 0]],
    });
  }
  r.tube({
    points: [[cx - 0.10, cy + 0.34, cz + 0.24], [cx - 0.14, cy + 0.16, cz + 0.26], [cx - 0.14, cy + 0.02, cz + 0.12]],
    r: 0.042, seg: 5, material: 'dark', tag,
  });
  if (detailed) {
    box(r, [cx - 0.165, cy + 0.06, cz + 0.14], [cx - 0.115, cy + 0.14, cz + 0.23], 'brass', tag);
  }
  part.userData.priority = { chin: 60 };
  return part;
}

/**
 * Articulated 30mm M230-style chain gun: faceted armored receiver, recoil
 * buffers, ribbed cooling sleeve, tapered heavy barrel, and slotted muzzle
 * brake ending flush at chin.pivot[2] - chin.muzzle (-3.30 m).
 */
export function buildChinGun(chin, detailed) {
  const [cx, cy, cz] = chin.pivot;
  const part = new VoxelPart('helicopter-chin-gun', { pivot: chin.pivot, grid: [cx - 0.1, cy - 0.1, cz] });
  const r = part.rounds, tag = 'chin';

  box(r, [cx - 0.145, cy - 0.135, cz - 0.36], [cx + 0.145, cy + 0.125, cz + 0.22], 'dark', tag);
  box(r, [cx - 0.115, cy + 0.09, cz - 0.30], [cx + 0.115, cy + 0.16, cz + 0.16], 'gunmetal', tag);
  r.lathe({
    at: [cx, cy - 0.135, cz + 0.12], axis: 'z', dir: -1, seg: 8, tag, material: 'gunmetal',
    profile: [[0, 0], [0, 0.075], [0.35, 0.075], [0.38, 0, 1, 'dark']],
  });
  for (const side of [-1, 1]) {
    r.tube({ points: [[cx + side * 0.15, cy - 0.02, cz + 0.12], [cx + side * 0.15, cy - 0.02, cz - 0.45]], r: 0.025, seg: 5, material: 'steel', tag });
  }

  // Multi-station lathed 30mm barrel ending right at cz - chin.muzzle (-3.30 m -> 0.000 m offset!).
  const startOffset = 0.34;
  const L = chin.muzzle - startOffset;
  barrel(r, [cx, cy, cz - startOffset], [
    [0.00, 0.072, 'gunmetal'],
    [0.05, 0.072, 'steel'],
    [0.065, 0.054, 'dark'],
    [0.105, 0.066, 'gunmetal'],
    [0.12, 0.052, 'dark'],
    [0.16, 0.060, 'steel'],
    [0.18, 0.044, 'gunmetal'],
    [L - 0.13, 0.038, 'gunmetal'],
    [L - 0.11, 0.056, 'dark'],
    [L, 0.054, 'dark'],
  ], { tag, seg: 10, bore: 0.62 });

  if (detailed) {
    const tipZ = cz - chin.muzzle;
    for (const z of [tipZ + 0.022, tipZ + 0.072]) {
      box(r, [cx - 0.074, cy - 0.034, z], [cx + 0.074, cy + 0.034, z + 0.024], 'steel', tag);
    }
  }

  part.userData.priority = { chin: 60 };
  return part;
}

/**
 * Instanced AGM-114 Hellfire-style guided AT missile: sleek cylindrical body,
 * ogive laser-seeker dome, red/yellow warhead bands, forward guidance strakes,
 * 4 cruciform swept tail fins (span ±0.21 m -> clears stacked rack & hullBox),
 * and recessed rocket motor exhaust nozzle.
 */
export function buildMissile(detailed) {
  const missile = new VoxelPart('helicopter-missile', { grid: [-0.1, -0.1, 0] });
  const r = missile.rounds;

  r.lathe({
    at: [0, 0, 0.98], axis: 'z', dir: -1, seg: 8, material: 'missile',
    profile: [
      [0.00, 0.00, 0.4, 'exhaust'],
      [0.00, 0.044, 0.45, 'exhaust'],
      [0.03, 0.056, 0.85, 'gunmetal'],
      [0.09, 0.072, 1.0, 'missile'],
      [0.72, 0.072, 1.0, 'missile'],
      [0.73, 0.073, 1.0, 'hazard'],
      [0.81, 0.073, 1.0, 'hazard'],
      [0.82, 0.072, 1.0, 'missile'],
      [0.92, 0.073, 1.0, 'marking'],
      [0.98, 0.073, 1.0, 'marking'],
      [0.99, 0.072, 1.0, 'warhead'],
      [1.06, 0.068, 1.0, 'dark'],
      [1.14, 0.044, 1.0, 'dark'],
      [1.20, 0.00, 1.0, 'steel'],
    ],
  });

  const tailFin = [[0.06, 0.62], [0.21, 0.78], [0.21, 0.95], [0.06, 0.96]];
  const fwdFin = [[0.062, -0.02], [0.115, 0.06], [0.115, 0.14], [0.062, 0.14]];
  for (const sgn of [-1, 1]) {
    r.prism({ axis: 'y', polygon: tailFin.map(([rad, z]) => [z, sgn * rad]), range: [-0.012, 0.012], bevel: 0, material: 'dark' });
    r.prism({ axis: 'x', polygon: tailFin.map(([rad, z]) => [sgn * rad, z]), range: [-0.012, 0.012], bevel: 0, material: 'dark' });
    if (detailed) {
      r.prism({ axis: 'y', polygon: fwdFin.map(([rad, z]) => [z, sgn * rad]), range: [-0.009, 0.009], bevel: 0, material: 'gunmetal' });
      r.prism({ axis: 'x', polygon: fwdFin.map(([rad, z]) => [sgn * rad, z]), range: [-0.009, 0.009], bevel: 0, material: 'gunmetal' });
    }
  }

  missile.userData.breaks = true;
  return missile;
}
