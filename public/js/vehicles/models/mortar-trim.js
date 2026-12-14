// Close-up round hardware and surface trim for the Support mortar (mortar.js).
// Authored in hull metres into each part's RoundSet so every assembly merges
// into its parent's single draw call. Fine fasteners/bolts gate on `detailed`
// (`geo.roundDetail === 'full'`) so LOW/touch stays fast.
const TAU = Math.PI * 2;

/** Crisp flat-sided box (12 tris, zero bevel bloat on small mechanical trim). */
function box(set, min, max, material) {
  set.box({ min, max, bevel: 0, material });
}

/** Closed round strut along a 3D segment a -> b. */
function strut(set, a, b, r, material, seg = 8, caps = true) {
  set.tube({ points: [a, b], r, seg, material, caps });
}

/** Rotated horizontal beam in XZ from r0 to r1 at angle `a`, extruded over [y0, y1] (12 tris). */
function radialBar(set, cz, a, r0, r1, halfW, y0, y1, material) {
  const ca = Math.cos(a), sa = Math.sin(a), tx = -sa * halfW, tz = ca * halfW;
  // round.js prisms along 'y' take polygon in (z, x).
  const pt = (r, s) => [cz + sa * r + tz * s, ca * r + tx * s];
  set.prism({ axis: 'y', polygon: [pt(r0, -1), pt(r1, -1), pt(r1, 1), pt(r0, 1)], range: [y0, y1], bevel: 0, material });
}

/** Point on segment a -> b at fraction t. */
function lerp3(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * One 81 mm HE mortar shell stood upright along +Y from `baseY` at `(x, z)`:
 * tail boom, 4 brass stabilizing fins, aerodynamic teardrop warhead with yellow
 * HE hazard band, brass obturator ring and point-detonating fuze.
 */
function uprightShell(set, x, baseY, z, detailed) {
  set.lathe({
    at: [x, baseY, z], axis: 'y', seg: 10, material: 'warhead', profile: [
      [0.000, 0.000, 0.7, 'gunmetal'],
      [0.000, 0.015, 0.85, 'gunmetal'],
      [0.082, 0.015, 0.85, 'gunmetal'],
      [0.122, 0.041, 1.0, 'warhead'],
      [0.178, 0.042, 1.0, 'warhead'],
      [0.180, 0.044, 1.0, 'hazard'],
      [0.206, 0.044, 1.0, 'hazard'],
      [0.208, 0.040, 1.0, 'warhead'],
      [0.236, 0.034, 1.0, 'brass'],
      [0.268, 0.021, 1.0, 'brass'],
      [0.308, 0.008, 1.0, 'brass'],
      [0.316, 0.000, 1.0, 'steel'],
    ],
  });
  const finSpan = 0.036, finThick = 0.004;
  box(set, [x - finSpan, baseY + 0.006, z - finThick], [x + finSpan, baseY + 0.068, z + finThick], 'brass');
  box(set, [x - finThick, baseY + 0.006, z - finSpan], [x + finThick, baseY + 0.068, z + finSpan], 'brass');
  if (detailed) {
    set.torus({ at: [x, baseY + 0.082, z], axis: 'y', R: 0.019, r: 0.005, seg: 8, tube: 4, material: 'canvas' });
  }
}

/**
 * One ready-to-load brass-finned mortar bomb resting horizontally along -Z
 * beside the open ammo crate, displaying the 4 brass tail fins, propellant
 * increment rings, teardrop HE body, yellow band and brass nose fuze.
 */
function readyShell(set, cx, cy, cz, detailed) {
  set.lathe({
    at: [cx, cy, cz + 0.14], axis: 'z', dir: -1, seg: 10, material: 'warhead', profile: [
      [0.000, 0.000, 0.8, 'brass'],
      [0.000, 0.014, 0.9, 'brass'],
      [0.010, 0.014, 0.9, 'gunmetal'],
      [0.076, 0.014, 0.9, 'gunmetal'],
      [0.124, 0.040, 1.0, 'warhead'],
      [0.176, 0.041, 1.0, 'warhead'],
      [0.178, 0.043, 1.0, 'hazard'],
      [0.200, 0.043, 1.0, 'hazard'],
      [0.202, 0.039, 1.0, 'warhead'],
      [0.232, 0.032, 1.0, 'brass'],
      [0.264, 0.019, 1.0, 'brass'],
      [0.294, 0.008, 1.0, 'brass'],
      [0.300, 0.000, 1.0, 'steel'],
    ],
  });
  const fz0 = cz + 0.076, fz1 = cz + 0.136;
  set.prism({ axis: 'x', polygon: [[cy - 0.039, fz1], [cy - 0.039, fz0 + 0.014], [cy - 0.013, fz0], [cy + 0.013, fz0], [cy + 0.039, fz0 + 0.014], [cy + 0.039, fz1]], range: [cx - 0.0035, cx + 0.0035], bevel: 0, material: 'brass' });
  set.prism({ axis: 'y', polygon: [[fz1, cx - 0.039], [fz0 + 0.014, cx - 0.039], [fz0, cx - 0.013], [fz0, cx + 0.013], [fz0 + 0.014, cx + 0.039], [fz1, cx + 0.039]], range: [cy - 0.0035, cy + 0.0035], bevel: 0, material: 'brass' });
  if (detailed) {
    for (const dz of [0.052, 0.068]) {
      set.torus({ at: [cx, cy, cz + dz], axis: 'z', R: 0.019, r: 0.0055, seg: 8, tube: 4, material: 'canvas' });
    }
  }
}

/** Heavy stamped/ribbed circular steel baseplate with ground spades, ball-and-socket swivel cup and carry handles. */
export function dressBaseplate(part, bz, detailed) {
  const set = part.rounds;
  // Main stamped circular baseplate with raised outer rim, dished interior and central turret boss.
  set.lathe({
    at: [0, 0, bz], axis: 'y', seg: 20, material: 'drab', profile: [
      [0.000, 0.000, 0.6, 'gunmetal'],
      [0.000, 0.344, 0.7, 'gunmetal'],
      [0.026, 0.344, 0.9, 'gunmetal'],
      [0.034, 0.338, 1.0, 'drab'],
      [0.068, 0.334, 1.0, 'drab'],
      [0.072, 0.320, 1.0, 'drab'],
      [0.070, 0.285, 0.95, 'drab'],
      [0.044, 0.270, 0.76, 'drab'],
      [0.044, 0.145, 0.78, 'drab'],
      [0.082, 0.132, 0.95, 'drab'],
      [0.095, 0.118, 1.0, 'gunmetal'],
      [0.095, 0.000, 1.0, 'gunmetal'],
    ],
  });

  // Eight stamped radial stiffening ribs + eight perimeter ground anchor spades.
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    radialBar(set, bz, a, 0.115, 0.292, 0.015, 0.044, 0.080, 'drab');
    radialBar(set, bz, a + Math.PI / 8, 0.324, 0.354, 0.030, 0.002, 0.046, 'gunmetal');
  }

  // Ball-and-socket swivel cup cradling the breech ball at P[1] = 0.22.
  set.lathe({
    at: [0, 0.090, bz], axis: 'y', seg: 16, material: 'gunmetal', profile: [
      [0.000, 0.000, 0.8, 'gunmetal'],
      [0.000, 0.116, 0.85, 'gunmetal'],
      [0.020, 0.116, 0.95, 'gunmetal'],
      [0.024, 0.096, 1.0, 'gunmetal'],
      [0.066, 0.094, 1.0, 'gunmetal'],
      [0.070, 0.088, 1.0, 'steel'],
      [0.086, 0.082, 1.0, 'steel'],
      [0.086, 0.060, 0.85, 'dark'],
      [0.044, 0.052, 0.55, 'exhaust'],
      [0.030, 0.000, 0.50, 'exhaust'],
    ],
  });
  set.torus({ at: [0, 0.166, bz], axis: 'y', R: 0.084, r: 0.010, seg: 14, tube: 5, material: 'steel' });

  // Twin side carry handles mounted on reinforced rim clevis lugs (x stays <= 0.39).
  for (const side of [-1, 1]) {
    for (const dz of [-0.072, 0.072]) {
      box(set, [side < 0 ? -0.358 : 0.318, 0.030, bz + dz - 0.014], [side < 0 ? -0.318 : 0.358, 0.092, bz + dz + 0.014], 'gunmetal');
    }
    set.tube({
      points: [
        [side * 0.344, 0.078, bz - 0.072],
        [side * 0.382, 0.094, bz - 0.072],
        [side * 0.382, 0.094, bz + 0.072],
        [side * 0.344, 0.078, bz + 0.072],
      ],
      r: 0.0125, seg: 5, bend: 0.020, material: 'steel',
    });
  }

  if (detailed) {
    for (let i = 0; i < 12; i++) {
      const a = i * TAU / 12 + 0.13;
      set.disc({ at: [Math.cos(a) * 0.308, 0.0725, bz + Math.sin(a) * 0.308], normal: [0, 1, 0], r: 0.010, seg: 6, material: 'steel' });
    }
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4;
      set.disc({ at: [Math.cos(a) * 0.104, 0.111, bz + Math.sin(a) * 0.104], normal: [0, 1, 0], r: 0.009, seg: 6, material: 'steel' });
    }
  }
}

/** Open military ammunition crate beside the baseplate with hinged lid, latches and brass-finned mortar shells. */
export function dressAmmoCrate(part, bz, detailed) {
  const set = part.rounds;
  const x0 = -0.71, x1 = -0.40, z0 = bz + 0.15, z1 = bz + 0.65;
  const wall = 0.024, h = 0.205;

  // Hollow open crate walls and floor in team drab.
  box(set, [x0, 0.002, z0], [x1, 0.045, z1], 'drab');
  box(set, [x0, 0.040, z0], [x0 + wall, h, z1], 'drab');
  box(set, [x1 - wall, 0.040, z0], [x1, h, z1], 'drab');
  box(set, [x0 + wall - 0.002, 0.040, z0], [x1 - wall + 0.002, h, z0 + wall], 'drab');
  box(set, [x0 + wall - 0.002, 0.040, z1 - wall], [x1 - wall + 0.002, h, z1], 'drab');

  // Dark steel top edge trim rails, corner brackets and internal shell rack dividers.
  box(set, [x0 - 0.003, h - 0.022, z0 - 0.003], [x0 + wall + 0.003, h + 0.004, z1 + 0.003], 'dark');
  box(set, [x1 - wall - 0.003, h - 0.022, z0 - 0.003], [x1 + 0.003, h + 0.004, z1 + 0.003], 'dark');
  for (const z of [z0, z1 - 0.028]) {
    for (const x of [x0 - 0.004, x1 - 0.024]) {
      box(set, [x, 0.002, z - 0.004], [x + 0.028, h, z + 0.032], 'gunmetal');
    }
  }
  // Yellow HE hazard stencil bands on front (-Z) and rear (+Z) faces (matching base markings).
  box(set, [x0 + 0.022, 0.094, z0 - 0.004], [x1 - 0.022, 0.124, z0 + 0.004], 'hazard');
  box(set, [x0 + 0.022, 0.094, z1 - 0.004], [x1 - 0.022, 0.124, z1 + 0.004], 'hazard');

  // Slotted dark interior rack rails holding the 4 shells neatly.
  for (let i = 0; i < 3; i++) {
    const dz = z0 + 0.145 + i * 0.105;
    box(set, [x0 + wall, 0.135, dz - 0.008], [x1 - wall, 0.155, dz + 0.008], 'dark');
  }

  // Open hinged lid leaning along the -X side (kept strictly within x >= -0.775, no blue band).
  set.box({ min: [x0 - 0.056, 0.004, z0], max: [x0 - 0.004, 0.345, z1], bevel: 0.006, axis: 'z', material: 'drab' });
  box(set, [x0 - 0.060, 0.014, z0 + 0.016], [x0 - 0.054, 0.335, z1 - 0.016], 'panel');
  for (const z of [z0 + 0.095, z1 - 0.095]) {
    box(set, [x0 - 0.074, 0.055, z - 0.020], [x0 - 0.054, 0.305, z + 0.020], 'dark');
    box(set, [x1 - 0.002, 0.088, z - 0.020], [x1 + 0.018, 0.195, z + 0.020], 'steel');
    box(set, [x0 - 0.014, 0.165, z - 0.018], [x0 + 0.016, 0.212, z + 0.018], 'steel');
    if (detailed) {
      box(set, [x1 + 0.014, 0.148, z - 0.014], [x1 + 0.026, 0.172, z + 0.014], 'gunmetal');
    }
  }
  for (const [z, dir] of [[z0, -1], [z1, 1]]) {
    set.tube({
      points: [
        [-0.61, 0.148, z - dir * 0.002], [-0.61, 0.144, z + dir * 0.024],
        [-0.50, 0.144, z + dir * 0.024], [-0.50, 0.148, z - dir * 0.002],
      ],
      r: 0.0055, seg: 5, bend: 0.010, material: 'steel',
    });
  }

  // Four upright brass-finned mortar shells in the open crate + one ready shell beside it.
  const cx = (x0 + x1) / 2;
  for (let i = 0; i < 4; i++) {
    uprightShell(set, cx, 0.044 + (i === 0 ? 0.022 : 0), z0 + 0.092 + i * 0.105, detailed);
  }
  readyShell(set, -0.32, 0.045, bz + 0.45, detailed);
}

/** Articulated A-frame bipod legs with spiked feet, telescoping locks, traverse leadscrew and spoked crank handwheels. */
export function dressBipod(part, P, HEAD, detailed) {
  const set = part.rounds;
  const head = [P[0] + HEAD[0], P[1] + HEAD[1], P[2] + HEAD[2]];

  // Central traversing yoke & worm-gear housing at bipod head.
  set.box({
    min: [head[0] - 0.098, head[1] - 0.044, head[2] - 0.042],
    max: [head[0] + 0.098, head[1] + 0.024, head[2] + 0.040],
    bevel: 0.010, axis: 'x', material: 'drab',
  });
  // Horizontal traverse cylinder & exposed threaded leadscrew with brass end caps.
  set.lathe({
    at: [head[0] - 0.118, head[1] - 0.010, head[2] - 0.012], axis: 'x', seg: 10, material: 'gunmetal', profile: [
      [0.000, 0.000, 0.8, 'brass'], [0.000, 0.020, 0.9, 'brass'], [0.014, 0.024, 1.0, 'steel'],
      [0.028, 0.030, 1.0, 'gunmetal'], [0.208, 0.030, 1.0, 'gunmetal'],
      [0.222, 0.024, 1.0, 'steel'], [0.236, 0.020, 0.9, 'brass'], [0.236, 0.000, 0.8, 'brass'],
    ],
  });
  strut(set, [head[0] - 0.115, head[1] + 0.008, head[2] + 0.036], [head[0] + 0.115, head[1] + 0.008, head[2] + 0.036], 0.010, 'steel', 6);
  set.lathe({
    at: [head[0], head[1] - 0.056, head[2]], axis: 'y', seg: 12, material: 'gunmetal', profile: [
      [0.000, 0.000, 0.7], [0.000, 0.038, 0.85], [0.045, 0.042, 1.0],
      [0.068, 0.044, 1.0, 'drab'], [0.080, 0.038, 1.0, 'brass'], [0.088, 0.034, 1.0, 'brass'], [0.088, 0.000, 1.0, 'brass'],
    ],
  });

  // Left and right telescoping A-frame legs, spiked spade feet and spoked crank handwheels.
  const crossY = P[1] + 0.02, crossZ = P[2] - 0.46;
  for (const side of [-1, 1]) {
    const foot = [P[0] + side * 0.31, P[1] - 0.19, P[2] - 0.62];
    const top = [head[0] + side * 0.082, head[1] - 0.015, head[2]];
    const mid = lerp3(top, foot, 0.56);

    box(set, [top[0] - 0.022, top[1] - 0.026, top[2] - 0.026], [top[0] + 0.022, top[1] + 0.026, top[2] + 0.026], 'dark');
    strut(set, top, mid, 0.025, 'gunmetal', 8);
    strut(set, lerp3(top, foot, 0.50), lerp3(top, foot, 0.61), 0.032, 'drab', 8);
    strut(set, mid, foot, 0.019, 'steel', 8);
    if (detailed) {
      strut(set, lerp3(top, foot, 0.54), [mid[0] + side * 0.040, mid[1] + 0.010, mid[2]], 0.008, 'steel', 5);
    }

    // Articulated spiked foot pad & ankle knuckle (y = 0.0..0.065, stays within z >= -0.57).
    set.sphere({ at: [foot[0], foot[1] + 0.014, foot[2]], r: 0.026, seg: 8, rings: 5, material: 'steel' });
    set.lathe({
      at: [foot[0], 0.004, foot[2]], axis: 'y', seg: 12, material: 'dark', profile: [
        [0.000, 0.000, 0.7], [0.000, 0.066, 0.85], [0.018, 0.066, 1.0, 'gunmetal'],
        [0.026, 0.056, 1.0, 'dark'], [0.032, 0.034, 1.0, 'dark'], [0.032, 0.000, 1.0, 'dark'],
      ],
    });
    for (let k = 0; k < 3; k++) {
      const a = k * TAU / 3 + (side < 0 ? 0.3 : -0.3);
      const sx = foot[0] + Math.cos(a) * 0.048, sz = foot[2] + Math.sin(a) * 0.048;
      set.lathe({
        at: [sx, 0.022, sz], axis: 'y', dir: -1, seg: 5, material: 'steel', profile: [
          [0.000, 0.000, 0.9], [0.000, 0.014, 1.0], [0.024, 0.003, 0.8], [0.026, 0.000, 0.7],
        ],
      });
    }

    // Spoked crank handwheel at the exact operator grip anchor [±0.16, P[1]+0.30, P[2]+0.05].
    const wheel = [P[0] + side * 0.16, P[1] + 0.30, P[2] + 0.05];
    const shaftIn = [head[0] + side * 0.072, head[1] - 0.028, head[2] + 0.018];
    const hub = [wheel[0] - side * 0.014, wheel[1], wheel[2]];
    strut(set, shaftIn, hub, 0.013, 'gunmetal', 7);
    set.sphere({ at: lerp3(shaftIn, hub, 0.14), r: 0.020, seg: 8, rings: 4, material: 'steel' });
    set.torus({ at: wheel, axis: 'x', R: 0.062, r: 0.010, seg: 14, tube: 5, material: 'steel' });
    set.lathe({
      at: [wheel[0] - side * 0.022, wheel[1], wheel[2]], axis: 'x', dir: side, seg: 8, material: 'dark', profile: [
        [0.000, 0.000, 0.8], [0.000, 0.020, 0.95], [0.032, 0.020, 1.0],
        [0.036, 0.014, 1.0, 'brass'], [0.044, 0.012, 1.0, 'brass'], [0.044, 0.000, 1.0, 'brass'],
      ],
    });
    for (let k = 0; k < 3; k++) {
      const a = k * TAU / 3 + 0.4;
      strut(set, wheel, [wheel[0], wheel[1] + Math.cos(a) * 0.058, wheel[2] + Math.sin(a) * 0.058], 0.0065, 'steel', 5, false);
    }
    set.lathe({
      at: [wheel[0] + side * 0.004, wheel[1] + 0.058, wheel[2]], axis: 'x', dir: side, seg: 7, material: 'rubber', profile: [
        [0.000, 0.000, 0.8, 'steel'], [0.000, 0.008, 0.9, 'steel'], [0.008, 0.009, 1.0, 'rubber'],
        [0.032, 0.011, 1.0, 'rubber'], [0.038, 0.008, 1.0, 'steel'], [0.038, 0.000, 1.0, 'steel'],
      ],
    });
  }

  // Horizontal cross-brace with central turnbuckle + inclined fine-leveling strut up to the bipod head.
  strut(set, [-0.21, crossY, crossZ], [0.21, crossY, crossZ], 0.014, 'dark', 7);
  set.lathe({
    at: [-0.045, crossY, crossZ], axis: 'x', seg: 8, material: 'drab', profile: [
      [0.000, 0.000, 0.8], [0.000, 0.022, 0.95], [0.090, 0.022, 1.0], [0.090, 0.000, 0.8],
    ],
  });
  strut(set, [0, crossY, crossZ], [head[0], head[1] - 0.038, head[2]], 0.018, 'gunmetal', 7);
  set.lathe({
    at: [0, crossY + 0.015, crossZ + 0.015], axis: 'y', seg: 8, material: 'steel', profile: [
      [0.000, 0.000], [0.000, 0.024], [0.028, 0.024], [0.028, 0.000],
    ],
  });
}

/** Seamless cylindrical mortar tube with finned cooling rings, shock-absorber collar, flared blast cap and panoramic sight. */
export function dressTube(part, P, length, CLAMP, detailed) {
  const set = part.rounds;
  const [px, py, pz] = P;

  // Spherical machined breech ball seated inside the baseplate swivel cup + firing cap boss.
  set.sphere({ at: [px, py, pz + 0.056], r: 0.050, seg: 12, rings: 6, material: 'steel' });
  set.lathe({
    at: [px, py, pz + 0.042], axis: 'z', dir: 1, seg: 12, material: 'gunmetal', profile: [
      [0.000, 0.000, 0.8], [0.000, 0.068, 0.9], [0.028, 0.054, 1.0, 'steel'], [0.028, 0.000, 1.0, 'steel'],
    ],
  });

  // Main continuous mortar barrel along -Z from P (d = 0..length, exact muzzle tip at d = length).
  // Six crisp machined cooling fins, smooth tube, yellow hazard ring, flared muzzle blast cap, deep dark bore.
  const profile = [
    [-0.048, 0.000, 0.75, 'dark'],
    [-0.048, 0.084, 0.85, 'dark'],
    [-0.032, 0.090, 1.0, 'dark'],
    [0.072, 0.090, 1.0, 'dark'],
    [0.084, 0.070, 0.80, 'dark'],
  ];
  for (let i = 0; i < 6; i++) {
    const d0 = 0.100 + i * 0.050;
    profile.push(
      [d0, 0.070, 0.76, 'dark'],
      [d0 + 0.006, 0.092, 1.0, 'gunmetal'],
      [d0 + 0.026, 0.092, 1.0, 'gunmetal'],
      [d0 + 0.032, 0.070, 0.76, 'dark'],
    );
  }
  profile.push(
    [0.420, 0.066, 0.95, 'gunmetal'],
    [0.835, 0.064, 1.0, 'gunmetal'],
    [0.840, 0.069, 1.0, 'hazard'],
    [0.876, 0.069, 1.0, 'hazard'],
    [0.881, 0.064, 1.0, 'gunmetal'],
    [0.950, 0.066, 1.0, 'gunmetal'],
    [0.968, 0.085, 1.0, 'dark'],
    [length - 0.024, 0.088, 1.0, 'dark'],
    [length - 0.008, 0.092, 1.0, 'gunmetal'],
    [length, 0.086, 1.0, 'steel'],
    [length, 0.052, 1.0, 'exhaust'],
    [length - 0.20, 0.048, 0.45, 'exhaust'],
    [length - 0.20, 0.000, 0.45, 'exhaust'],
  );
  set.lathe({ at: [px, py, pz], axis: 'z', dir: -1, seg: 16, material: 'gunmetal', profile });

  // Heavy shock-absorber clamp collar around d = CLAMP (z = pz - CLAMP).
  const cz = pz - CLAMP;
  set.lathe({
    at: [px, py, cz + 0.058], axis: 'z', dir: -1, seg: 14, material: 'drab', profile: [
      [0.000, 0.064, 0.85, 'drab'],
      [0.006, 0.094, 1.0, 'drab'],
      [0.042, 0.096, 1.0, 'drab'],
      [0.045, 0.106, 1.0, 'steel'],
      [0.071, 0.106, 1.0, 'steel'],
      [0.074, 0.096, 1.0, 'drab'],
      [0.110, 0.094, 1.0, 'drab'],
      [0.116, 0.064, 0.85, 'drab'],
    ],
  });
  set.box({ min: [px - 0.082, py - 0.106, cz - 0.056], max: [px + 0.082, py - 0.056, cz + 0.056], bevel: 0.008, axis: 'z', material: 'drab' });
  for (const side of [-1, 1]) {
    set.lathe({
      at: [px + side * 0.066, py - 0.072, cz + 0.115], axis: 'z', dir: -1, seg: 8, material: 'gunmetal', profile: [
        [0.000, 0.000, 0.8], [0.000, 0.022, 0.95], [0.018, 0.025, 1.0, 'drab'],
        [0.145, 0.025, 1.0, 'gunmetal'], [0.155, 0.015, 1.0, 'steel'], [0.220, 0.015, 1.0, 'steel'],
        [0.228, 0.022, 1.0, 'drab'], [0.242, 0.022, 1.0, 'drab'], [0.242, 0.000, 0.8, 'drab'],
      ],
    });
  }
  set.torus({ at: [px, py, cz - 0.122], axis: 'z', R: 0.069, r: 0.012, seg: 14, tube: 5, material: 'drab' });
  // Forward crosshead yoke uniting both recoil piston rods with the forward barrel ring.
  box(set, [px - 0.084, py - 0.090, cz - 0.134], [px + 0.084, py - 0.054, cz - 0.108], 'drab');
  if (detailed) {
    for (const side of [-1, 1]) {
      set.disc({ at: [px + side * 0.0845, py - 0.072, cz], normal: [side, 0, 0], r: 0.010, seg: 6, material: 'steel' });
    }
  }

  // Folded carry handle on the right flank of the barrel.
  set.tube({
    points: [
      [px + 0.064, py + 0.020, cz - 0.065],
      [px + 0.116, py + 0.036, cz - 0.080],
      [px + 0.116, py + 0.036, cz - 0.235],
      [px + 0.064, py + 0.020, cz - 0.250],
    ],
    r: 0.010, seg: 5, bend: 0.018, material: 'steel',
  });
  strut(set, [px + 0.116, py + 0.036, cz - 0.105], [px + 0.116, py + 0.036, cz - 0.210], 0.014, 'rubber', 6);

  // Optical panoramic collimator sight unit on left dovetail bracket (screen faces +Z toward operator).
  const sx = px - 0.158, sy = py + 0.050, sz = cz + 0.050;
  box(set, [px - 0.145, py - 0.012, cz + 0.016], [px - 0.080, py + 0.044, cz + 0.072], 'steel');
  set.box({ min: [sx - 0.042, sy - 0.048, sz - 0.040], max: [sx + 0.042, sy + 0.050, sz + 0.042], bevel: 0.008, axis: 'z', material: 'dark' });
  box(set, [sx - 0.030, sy - 0.028, sz + 0.038], [sx + 0.030, sy + 0.032, sz + 0.050], 'screen');
  // Cross-level illuminated spirit vial mounted on the upper sight bracket.
  box(set, [sx + 0.034, sy + 0.046, sz - 0.018], [sx + 0.054, sy + 0.058, sz + 0.018], 'screen');
  set.lathe({
    at: [sx, sy + 0.048, sz - 0.006], axis: 'y', seg: 10, material: 'gunmetal', profile: [
      [0.000, 0.000], [0.000, 0.030, 0.9], [0.016, 0.030, 1.0, 'brass'], [0.026, 0.028, 1.0, 'gunmetal'],
      [0.048, 0.026, 1.0, 'gunmetal'], [0.056, 0.031, 1.0, 'dark'], [0.070, 0.031, 1.0, 'dark'], [0.070, 0.000, 1.0, 'dark'],
    ],
  });
  set.lathe({
    at: [sx, sy + 0.104, sz + 0.044], axis: 'z', dir: -1, seg: 10, material: 'gunmetal', profile: [
      [0.000, 0.000, 0.8, 'rubber'], [0.000, 0.018, 0.9, 'rubber'], [0.020, 0.022, 1.0, 'rubber'],
      [0.024, 0.026, 1.0, 'gunmetal'], [0.088, 0.026, 1.0, 'gunmetal'], [0.094, 0.031, 1.0, 'dark'],
      [0.118, 0.032, 1.0, 'dark'], [0.118, 0.023, 0.8, 'exhaust'], [0.102, 0.020, 0.6, 'steel'], [0.102, 0.000, 0.6, 'steel'],
    ],
  });
  set.lathe({
    at: [sx - 0.040, sy + 0.008, sz - 0.002], axis: 'x', dir: -1, seg: 8, material: 'steel', profile: [
      [0.000, 0.000], [0.000, 0.018, 0.9], [0.016, 0.018, 1.0, 'brass'], [0.024, 0.016, 1.0, 'dark'], [0.024, 0.000, 1.0, 'dark'],
    ],
  });

  if (detailed) {
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4;
      const rx = px + Math.cos(a) * 0.086, ry = py + Math.sin(a) * 0.086;
      strut(set, [rx, ry, pz - 0.968], [rx, ry, pz - length + 0.014], 0.008, 'gunmetal', 5);
    }
    strut(set, [px + 0.086, py, pz - 0.015], [px + 0.114, py + 0.020, pz - 0.015], 0.008, 'steel', 5);
  }
}

/** Threaded elevating leadscrew connecting the bipod head to the tube shock-absorber clamp. */
export function dressScrew(part, foot, SCREW, detailed) {
  const set = part.rounds;
  const profile = [
    [0.000, 0.000, 0.75, 'dark'],
    [0.000, 0.042, 0.90, 'dark'],
    [0.068, 0.042, 1.0, 'dark'],
    [0.072, 0.046, 1.0, 'drab'],
    [0.086, 0.046, 1.0, 'drab'],
    [0.090, 0.036, 1.0, 'brass'],
    [0.098, 0.025, 1.0, 'steel'],
  ];
  const threads = detailed ? 4 : 2;
  for (let i = 0; i < threads; i++) {
    const t0 = 0.104 + i * (0.070 / threads);
    const step = 0.070 / threads;
    profile.push(
      [t0, 0.027, 1.0, 'steel'],
      [t0 + step * 0.5, 0.021, 0.8, 'gunmetal'],
      [t0 + step * 0.85, 0.025, 1.0, 'steel'],
    );
  }
  profile.push(
    [SCREW - 0.020, 0.032, 1.0, 'gunmetal'],
    [SCREW, 0.034, 1.0, 'gunmetal'],
    [SCREW, 0.000, 0.9, 'gunmetal'],
  );
  set.lathe({ at: foot, axis: 'y', seg: 10, material: 'steel', profile });
}
