// Close-up round hardware and surface trim for the Engineer FPV combat drone (fpv.js).
// Authored in hull metres into `frame.rounds` (single draw call for airframe +
// motors + battery + camera + VTX + warhead) and `prop.rounds` (single instanced
// draw call for all 4 spinning curved 3-blade propellers). Fine leads/bolts gate on
// `detailed` (`geo.roundDetail === 'full'`) so LOW/touch stays fast.
const TAU = Math.PI * 2;

/** Crisp flat-sided box (12 tris, zero bevel bloat on small mechanical fittings). */
function box(set, min, max, material) {
  set.box({ min, max, bevel: 0, material });
}

/** Carbon-fiber X-frame plates, bevelled standoffs, ESC/FC stack and 4 copper-wound brushless motors. */
export function dressAirframe(part, motors, detailed) {
  const set = part.rounds;

  // Sculpted chamfered octagonal bottom and top carbon-fiber frame plates (no team recog panel).
  const bottomPoly = [
    [-0.095, -0.042], [-0.095, 0.042], [-0.068, 0.056], [0.075, 0.056],
    [0.104, 0.040], [0.104, -0.040], [0.075, -0.056], [-0.068, -0.056],
  ];
  const topPoly = [
    [-0.086, -0.040], [-0.086, 0.040], [-0.058, 0.051], [0.072, 0.051],
    [0.098, 0.036], [0.098, -0.036], [0.072, -0.051], [-0.058, -0.051],
  ];
  set.prism({ axis: 'y', polygon: bottomPoly, range: [0.100, 0.112], bevel: 0.002, material: 'dark' });
  set.prism({ axis: 'y', polygon: topPoly, range: [0.152, 0.162], bevel: 0.002, material: 'gunmetal' });

  // Six machined standoff columns (4 corner anodized brass + 2 mid steel) with top M3 cap bolts.
  for (const x of [-0.041, 0.041]) {
    for (const z of [-0.074, 0.008, 0.084]) {
      const mat = z === 0.008 ? 'steel' : 'brass';
      set.lathe({
        at: [x, 0.112, z], axis: 'y', seg: 6, material: mat, profile: [
          [0.000, 0.000], [0.000, 0.008, 0.9], [0.009, 0.008, 1.0],
          [0.020, 0.0062, 0.85], [0.031, 0.008, 1.0], [0.040, 0.008, 0.9], [0.040, 0.000],
        ],
      });
      if (detailed) {
        set.disc({ at: [x, 0.1626, z], normal: [0, 1, 0], r: 0.006, seg: 6, material: 'steel' });
      }
    }
  }

  // Central flight controller & 4-in-1 ESC electronics stack + glowing green telemetry LED + rear filter cap.
  box(set, [-0.030, 0.114, -0.034], [0.030, 0.126, 0.046], 'interior');
  box(set, [-0.028, 0.129, -0.030], [0.028, 0.141, 0.042], 'dark');
  box(set, [-0.022, 0.141, -0.020], [0.022, 0.149, 0.028], 'gunmetal');
  box(set, [0.027, 0.127, 0.004], [0.036, 0.138, 0.024], 'screen');
  set.lathe({
    at: [-0.024, 0.132, 0.054], axis: 'z', seg: 7, material: 'dark', profile: [
      [0.000, 0.000], [0.000, 0.009, 0.9], [0.024, 0.009, 1.0], [0.027, 0.006, 1.0, 'steel'], [0.028, 0.000, 1.0, 'steel'],
    ],
  });

  // Four carbon-fiber X-frame arms, motor mount pads, rubber landing skids and copper-wound brushless motors.
  for (const [mx, _my, mz] of motors) {
    const len = Math.hypot(mx, mz) || 1;
    const ux = mx / len, uz = mz / len;
    const tx = -uz * 0.0125, tz = ux * 0.0125;
    // Flat-profiled carbon arm blade (12 tris, sharp CNC-cut carbon edge).
    const a0 = [mz * 0.18, mx * 0.18], a1 = [mz, mx];
    set.prism({
      axis: 'y',
      polygon: [[a0[0] - tz, a0[1] - tx], [a1[0] - tz, a1[1] - tx], [a1[0] + tz, a1[1] + tx], [a0[0] + tz, a0[1] + tx]],
      range: [0.100, 0.112], bevel: 0, material: 'dark',
    });
    // Flared circular motor mount guard pad & tapered rubber landing skid foot underneath.
    set.lathe({
      at: [mx, 0.099, mz], axis: 'y', seg: 12, material: 'dark', profile: [
        [0.000, 0.000, 0.75], [0.000, 0.033, 0.9], [0.014, 0.033, 1.0], [0.014, 0.000, 1.0],
      ],
    });
    set.lathe({
      at: [mx, 0.072, mz], axis: 'y', seg: 8, material: 'rubber', profile: [
        [0.000, 0.000, 0.7], [0.000, 0.012, 0.85], [0.006, 0.014, 1.0], [0.027, 0.016, 0.9], [0.027, 0.000, 0.8],
      ],
    });

    // Brushless 2207 outrunner motor bell: stator base, exposed gleaming copper (brass) windings,
    // vented gunmetal/steel bell crown and motor shaft collar.
    set.lathe({
      at: [mx, 0.113, mz], axis: 'y', seg: 14, material: 'gunmetal', profile: [
        [0.000, 0.000, 0.8, 'dark'],
        [0.000, 0.028, 0.85, 'dark'],
        [0.011, 0.030, 1.0, 'gunmetal'],
        // Exposed copper stator windings visible between stator base and upper bell rotor.
        [0.013, 0.0265, 0.88, 'brass'],
        [0.019, 0.0282, 1.0, 'brass'],
        [0.024, 0.0265, 0.88, 'brass'],
        // Upper machined outrunner bell housing with chamfered steel crown.
        [0.025, 0.031, 1.0, 'gunmetal'],
        [0.039, 0.031, 1.0, 'gunmetal'],
        [0.045, 0.025, 1.0, 'steel'],
        [0.046, 0.008, 0.9, 'steel'],
        [0.056, 0.007, 1.0, 'steel'],
        [0.056, 0.000, 1.0, 'steel'],
      ],
    });

    if (detailed) {
      // Three-wire motor phase lead taped neatly along each carbon arm.
      const sx = -uz * 0.010, sz = ux * 0.010;
      set.tube({
        points: [[mx * 0.25 + sx, 0.114, mz * 0.25 + sz], [mx * 0.86 + sx, 0.114, mz * 0.86 + sz]],
        r: 0.0042, seg: 4, material: 'rubber',
      });
      set.tube({
        points: [[mx * 0.56 - sx * 1.1, 0.106, mz * 0.56 - sz * 1.1], [mx * 0.56 + sx * 1.3, 0.106, mz * 0.56 + sz * 1.3]],
        r: 0.008, seg: 5, material: 'dark',
      });
    }
  }
}

/** Top 6S LiPo battery pack, team-drab Velcro retention straps, buckles, hazard label and XT60 power pigtail. */
export function dressBattery(part, detailed) {
  const set = part.rounds;
  box(set, [-0.036, 0.161, -0.044], [0.036, 0.164, 0.066], 'rubber');
  // Sculpted shrink-wrapped 6S LiPo pack with rounded bevelled corners (compact height keeps hullBox margin).
  set.box({ min: [-0.036, 0.163, -0.046], max: [0.036, 0.205, 0.068], bevel: 0.006, axis: 'z', material: 'rotor' });
  box(set, [-0.021, 0.203, -0.003], [0.021, 0.208, 0.026], 'hazard');

  // Two wrap-around team-drab Velcro straps with steel cinch buckles.
  for (const z of [-0.022, 0.044]) {
    box(set, [-0.044, 0.162, z - 0.012], [-0.035, 0.211, z + 0.012], 'drab');
    box(set, [0.035, 0.162, z - 0.012], [0.044, 0.211, z + 0.012], 'drab');
    box(set, [-0.044, 0.204, z - 0.012], [0.044, 0.212, z + 0.012], 'drab');
    if (detailed) {
      box(set, [-0.048, 0.178, z - 0.013], [-0.042, 0.194, z + 0.013], 'steel');
    }
  }

  // Yellow XT60 plug & curved red/black silicone power leads into the rear stack.
  box(set, [0.018, 0.144, 0.080], [0.038, 0.166, 0.102], 'hazard');
  set.tube({
    points: [[0.020, 0.188, 0.068], [0.026, 0.186, 0.096], [0.028, 0.164, 0.094]],
    r: 0.0050, seg: 5, bend: 0.010, material: 'marking',
  });
  set.tube({
    points: [[0.008, 0.184, 0.068], [0.016, 0.180, 0.092], [0.022, 0.163, 0.088]],
    r: 0.0048, seg: 5, bend: 0.010, material: 'rubber',
  });
}

/** Tilted front FPV camera lens in anodized side-plate cage + rear lollipop/cloverleaf VTX antenna & RX dipole. */
export function dressOpticsAndVtx(part, detailed) {
  const set = part.rounds;

  // Anodized protective front camera cage side plates (team drab, angled racing profile).
  const cheekPoly = [
    [0.106, -0.078], [0.106, -0.132], [0.144, -0.140], [0.178, -0.122], [0.176, -0.078],
  ];
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? -0.050 : 0.039, x1 = side < 0 ? -0.039 : 0.050;
    set.prism({ axis: 'x', polygon: cheekPoly, range: [x0, x1], bevel: 0, material: 'drab' });
    if (detailed) {
      set.disc({ at: [side * 0.0508, 0.143, -0.108], normal: [side, 0, 0], r: 0.006, seg: 6, material: 'steel' });
    }
  }
  set.tube({ points: [[-0.044, 0.172, -0.112], [0.044, 0.172, -0.112]], r: 0.006, seg: 6, material: 'gunmetal' });

  // Upward-tilted (~20 deg) micro FPV camera housing & multi-element wide-angle lens.
  const tilt = 0.34, ct = Math.cos(tilt), st = Math.sin(tilt);
  const camBody = [
    [0.124, -0.088], [0.114, -0.124], [0.154, -0.138], [0.164, -0.102],
  ];
  set.prism({ axis: 'x', polygon: camBody, range: [-0.036, 0.036], bevel: 0.003, material: 'dark' });

  const camOrigin = [0, 0.140, -0.124];
  const along = d => [camOrigin[0], camOrigin[1] + st * d, camOrigin[2] - ct * d];
  set.tube({ points: [along(0.000), along(0.012)], r: 0.020, seg: 12, material: 'gunmetal' });
  set.tube({ points: [along(0.010), along(0.020)], r: 0.0225, seg: 12, material: 'steel' });
  set.tube({ points: [along(0.018), along(0.030)], r: [0.021, 0.024], seg: 12, material: 'dark' });
  set.disc({ at: along(0.0305), normal: [0, st, -ct], r: 0.0175, seg: 12, material: 'warhead' });
  set.disc({ at: along(0.0312), normal: [0, st, -ct], r: 0.0105, seg: 10, material: 'exhaust' });
  set.disc({ at: [0.005, along(0.0318)[1] + 0.004, along(0.0318)[2]], normal: [0, st, -ct], r: 0.004, seg: 6, material: 'screen' });

  // Rear TPU mast housing the tail status LED seat (offset slightly right) and angled VTX lollipop antenna (left).
  box(set, [-0.028, 0.146, 0.084], [0.028, 0.172, 0.108], 'dark');
  set.tube({ points: [[-0.015, 0.160, 0.096], [-0.016, 0.174, 0.108]], r: 0.0085, seg: 6, material: 'brass' });
  set.tube({ points: [[-0.016, 0.172, 0.106], [-0.018, 0.244, 0.160]], r: 0.0055, seg: 6, material: 'dark' });
  // Signature FPV red-orange cloverleaf / lollipop VTX radome cap with base ferrule.
  set.tube({ points: [[-0.018, 0.236, 0.154], [-0.018, 0.248, 0.163]], r: 0.010, seg: 8, material: 'dark' });
  set.sphere({ at: [-0.018, 0.256, 0.170], r: 0.017, seg: 10, rings: 6, material: 'marking' });
  set.torus({ at: [-0.018, 0.256, 0.170], axis: 'y', R: 0.016, r: 0.003, seg: 10, tube: 4, material: 'dark' });

  if (detailed) {
    // Rear ELRS / Crossfire Immortal-T horizontal dipole receiver antenna.
    set.tube({ points: [[0, 0.132, 0.098], [0, 0.124, 0.124]], r: 0.004, seg: 4, material: 'dark' });
    set.tube({ points: [[-0.068, 0.124, 0.124], [0.068, 0.124, 0.124]], r: 0.0032, seg: 5, material: 'dark' });
    box(set, [-0.012, 0.118, 0.119], [0.012, 0.130, 0.129], 'rubber');
  }
}

/** Underslung finned RPG/HEAT warhead payload with mounting saddle, belly straps and brass contact prongs. */
export function dressWarhead(part, detailed) {
  const set = part.rounds;
  const wy = 0.054;

  // Contoured rubber payload cradle & twin belly zip-tie retention straps tying warhead to bottom plate.
  box(set, [-0.026, 0.092, -0.056], [0.026, 0.103, 0.048], 'rubber');
  for (const z of [-0.036, 0.024]) {
    set.torus({ at: [0, wy, z], axis: 'z', R: 0.047, r: 0.0042, seg: 12, tube: 4, material: 'rubber' });
    box(set, [-0.014, 0.090, z - 0.006], [0.014, 0.103, z + 0.006], 'dark');
  }

  // Contoured PG-7V shaped-charge RPG warhead body along -Z (nose at z = -0.194, tail nozzle at z = +0.150).
  set.lathe({
    at: [0, wy, 0.150], axis: 'z', dir: -1, seg: 14, material: 'drab', profile: [
      [0.000, 0.000, 0.6, 'exhaust'],
      [0.000, 0.015, 0.85, 'gunmetal'],
      [0.046, 0.016, 0.9, 'gunmetal'],
      [0.052, 0.023, 0.95, 'gunmetal'],
      [0.092, 0.024, 0.95, 'gunmetal'],
      [0.112, 0.045, 1.0, 'drab'],
      [0.198, 0.046, 1.0, 'drab'],
      [0.200, 0.048, 1.0, 'hazard'],
      [0.218, 0.048, 1.0, 'hazard'],
      [0.220, 0.045, 1.0, 'drab'],
      [0.258, 0.037, 1.0, 'drab'],
      [0.284, 0.027, 1.0, 'warhead'],
      [0.310, 0.018, 1.0, 'warhead'],
      [0.328, 0.013, 1.0, 'steel'],
      [0.340, 0.010, 1.0, 'brass'],
      [0.344, 0.000, 1.0, 'brass'],
    ],
  });

  // Four swept steel tail stabilizer fins at the rear of the warhead boom.
  const fz0 = 0.098, fz1 = 0.148;
  set.prism({
    axis: 'y',
    polygon: [[fz1, -0.046], [fz0 + 0.012, -0.046], [fz0, -0.016], [fz0, 0.016], [fz0 + 0.012, 0.046], [fz1, 0.046]],
    range: [wy - 0.004, wy + 0.004], bevel: 0, material: 'steel',
  });
  set.prism({
    axis: 'x',
    polygon: [[wy - 0.041, fz1], [wy - 0.041, fz0 + 0.012], [wy - 0.015, fz0], [wy + 0.015, fz0], [wy + 0.041, fz0 + 0.012], [wy + 0.041, fz1]],
    range: [-0.004, 0.004], bevel: 0, material: 'steel',
  });

  // Three-prong copper/brass impact contact whiskers at the nose tip (z >= -0.226).
  for (const side of [-1, 1]) {
    set.tube({
      points: [
        [side * 0.011, wy, -0.172],
        [side * 0.028, wy + 0.006, -0.206],
        [side * 0.022, wy + 0.004, -0.224],
      ],
      r: 0.0036, seg: 5, bend: 0.007, material: 'brass',
    });
  }
  set.tube({
    points: [[0, wy + 0.011, -0.172], [0, wy + 0.026, -0.212], [0, wy + 0.016, -0.224]],
    r: 0.0034, seg: 5, bend: 0.007, material: 'brass',
  });
  if (detailed) {
    set.tube({
      points: [[0.014, wy + 0.012, -0.154], [0.032, wy + 0.040, -0.105], [0.024, 0.116, -0.065]],
      r: 0.0030, seg: 4, bend: 0.012, material: 'marking',
    });
  }
}

/** Curved 3-blade 5-inch racing propeller (shared InstancedMesh for all 4 motors). */
export function dressPropeller(part, radius) {
  const set = part.rounds;
  // Central prop hub boss and machined brass spinner lock nut.
  set.lathe({
    at: [0, -0.004, 0], axis: 'y', seg: 8, material: 'rotor', profile: [
      [0.000, 0.000, 0.8], [0.000, 0.013, 0.9], [0.009, 0.013, 1.0],
      [0.011, 0.009, 1.0, 'brass'], [0.019, 0.006, 1.0, 'brass'], [0.022, 0.000, 1.0, 'brass'],
    ],
  });
  // Three smoothly swept, pitched airfoil blades at 120 deg intervals.
  const pitch = 0.36, cp = Math.cos(pitch), sp = Math.sin(pitch);
  const R = radius - 0.003;
  for (let i = 0; i < 3; i++) {
    const a = i * TAU / 3, ca = Math.cos(a), sa = Math.sin(a);
    const tx = -sa, tz = ca;
    const pt = (r, sweep, dy) => [ca * r + tx * sweep, dy, sa * r + tz * sweep];
    set.sweep({
      points: [pt(0.010, 0.000, 0.001), pt(R * 0.54, 0.006, 0.002), pt(R, 0.001, 0.004)],
      w: 0.022, h: 0.0032, r: 0.0014, segs: 1, bend: 0.032,
      across: [tx * cp, sp, tz * cp],
      material: 'rotor',
    });
  }
}
