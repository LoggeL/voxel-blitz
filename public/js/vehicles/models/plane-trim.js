// Close-up trim, aerodynamic fairings, bubble canopy, cockpit interior,
// multi-petal exhaust nozzles, precision ordnance and retracting landing gear
// for the strike jet (`plane.js`). Every hull detail merges into `hull.rounds`
// with its parent's break-away tag (zero extra draw calls, clean wreck/fragment
// decomposition).
import { VoxelPart } from '../voxel-model/dsl.js';
import { lamp, whip } from './round-parts.js';

const TAU = Math.PI * 2;

function pair(side, lo, hi) {
  return side < 0 ? [-hi, -lo] : [lo, hi];
}

function box(set, min, max, material, tag = null) {
  set.box({ min, max, material, bevel: 0, tag });
}

function panel(set, axis, polygon, range, material, tag = null, bevel = 0) {
  set.prism({ axis, polygon, range, material, tag, bevel });
}

/** Compact symmetric aircraft tire profile: bulged rubber tyre, dished steel rim and dark hub. */
function aircraftWheelProfile(radius, width, dish = 'steel', cap = 'dark') {
  const h = width / 2, rr = radius * 0.56, hr = radius * 0.24;
  const side = [
    [-h + 0.015, 0, 1, cap], [-h + 0.015, hr, 0.95, dish], [-h + 0.045, rr * 0.85, 0.82, dish],
    [-h + 0.015, rr, 0.85, 'rubber'], [-h, radius * 0.82, 1, 'rubber'], [-h + 0.025, radius, 1, 'rubber'],
  ];
  const mirrored = side.map(([t, r, ao], i) => [-t, r, ao, side[Math.max(0, i - 1)][3]]).reverse();
  return [...side, ...mirrored];
}

/** Smoothly sample an elliptic arch in the x-y plane at fixed depth `z`. */
function archPoints(z, cx, cy, rx, ry, steps, a0 = 0, a1 = Math.PI) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (a1 - a0) * i / steps;
    pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a), z]);
  }
  return pts;
}

/**
 * Ogive radome nose cone with metallic dielectric collar, pitot needle,
 * forward AoA probes, ventral IFF blade and starboard M61 6-barrel rotary
 * cannon muzzle fairing. Strictly within minZ >= -5.24.
 */
export function dressRadome(hull, detailed) {
  const set = hull.rounds;
  // Ogive radome: tucked smoothly into the beveled voxel nose at z = -3.86, tapering to z = -5.06.
  set.lathe({
    at: [0, 1.15, -3.86], axis: 'z', dir: -1, seg: 14, material: 'radome',
    profile: [
      [0.00, 0.00, 0.8, 'gunmetal'],
      [0.00, 0.435, 0.85, 'gunmetal'],
      [0.12, 0.425, 1.0, 'gunmetal'],
      [0.16, 0.398, 1.0, 'radome'],
      [0.40, 0.345, 1.0, 'radome'],
      [0.68, 0.258, 1.0, 'radome'],
      [0.96, 0.138, 1.0, 'dark'],
      [1.14, 0.036, 1.0, 'dark'],
      [1.20, 0.00, 1.0, 'dark'],
    ],
  });
  // Dielectric collar seam ring and steel pitot probe out to z = -5.23 (within minZ >= -5.25).
  set.torus({ at: [0, 1.15, -4.02], axis: 'z', R: 0.405, r: 0.015, seg: 12, tube: 4, material: 'dark' });
  set.tube({ points: [[0, 1.15, -5.02], [0, 1.15, -5.23]], r: [0.016, 0.006], seg: 6, caps: [false, true], material: 'steel' });
  if (detailed) {
    // 4 radome lightning diverter strips along the ogive cone.
    for (let i = 0; i < 4; i++) {
      const a = (i + 0.5) * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a);
      set.tube({
        points: [[ca * 0.39, 1.15 + sa * 0.39, -4.05], [ca * 0.26, 1.15 + sa * 0.26, -4.54], [ca * 0.13, 1.15 + sa * 0.13, -4.84]],
        r: [0.008, 0.005], seg: 3, caps: false, material: 'steel',
      });
    }
    // Twin AoA / pitot static vanes on the nose cheeks.
    for (const side of [-1, 1]) {
      set.tube({ points: [[side * 0.42, 1.16, -3.55], [side * 0.48, 1.16, -3.72]], r: [0.011, 0.005], seg: 4, caps: [false, true], material: 'steel' });
    }
  }
  // Forward nose chine edge strakes (camo panel coat blends nose smoothly & boosts 150m readability).
  for (const side of [-1, 1]) {
    panel(set, 'y', [[-3.92, side * 0.36], [-3.20, side * 0.53], [-2.40, side * 0.61], [-2.40, side * 0.46], [-3.92, side * 0.28]],
      [1.10, 1.18], 'panel');
  }
  // Ventral IFF blade antenna under forward nose.
  panel(set, 'x', [[0.73, -3.28], [0.85, -3.16], [0.85, -2.96], [0.73, -3.02]], [-0.018, 0.018], 'dark');
  // Starboard integrated M61 6-barrel rotary cannon fairing.
  const gx = 0.50, gy = 1.14;
  panel(set, 'x', [[gy - 0.095, -3.50], [gy + 0.095, -3.38], [gy + 0.105, -2.62], [gy - 0.105, -2.62]], [0.38, 0.60], 'gunmetal');
  box(set, [0.40, gy - 0.055, -3.76], [0.56, gy + 0.055, -3.48], 'exhaust');
  if (detailed) {
    for (let i = 0; i < 3; i++) {
      const vz = -3.18 + i * 0.15;
      box(set, [0.585, gy - 0.04, vz], [0.612, gy + 0.04, vz + 0.08], 'dark');
    }
  }
  const bRing = 0.041;
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6;
    const bx = gx + Math.cos(a) * bRing, by = gy + Math.sin(a) * bRing;
    set.tube({ points: [[bx, by, -3.34], [bx, by, -3.65]], r: 0.013, seg: 4, caps: [false, true], material: 'steel' });
  }
  set.torus({ at: [gx, gy, -3.57], axis: 'z', R: 0.055, r: 0.011, seg: 8, tube: 4, material: 'gunmetal' });
  set.disc({ at: [gx, gy, -3.66], normal: [0, 0, -1], r: 0.046, seg: 8, material: 'exhaust' });
}

/**
 * Twin supersonic side engine intakes with boundary-layer splitter plates,
 * raked cowl lips, deep dark ducts, visible jet compressor fans, and danger
 * chevrons clear of the side roundels ([±1.0, 1.2, -1.0]).
 */
export function dressIntakes(hull, detailed) {
  const set = hull.rounds;
  for (const side of [-1, 1]) {
    const [inX, outX] = pair(side, 0.60, 1.00);
    const midX = side * 0.805;
    // Boundary-layer splitter plate standing proud of fuselage wall.
    const [sp0, sp1] = pair(side, 0.56, 0.61);
    panel(set, 'x', [[0.82, -2.40], [1.56, -2.46], [1.58, -1.78], [0.80, -1.78]], [sp0, sp1], 'gunmetal');
    // Raked outer intake wall (camo paint coat matching v0-air-reference.jpg & 150m team share).
    const [ow0, ow1] = pair(side, 0.96, 1.02);
    panel(set, 'x', [[0.82, -2.26], [1.58, -2.44], [1.58, -1.76], [0.80, -1.76]], [ow0, ow1], 'paint');
    // Upper intake lip & angled supersonic ramp ceiling in camo panel coat (keeps 150m readability & authentic F-15/Su-27 ramp!).
    panel(set, 'y', [[-2.45, side * 0.60], [-2.44, side * 1.02], [-1.76, side * 1.02], [-1.76, side * 0.60]], [1.52, 1.60], 'panel');
    panel(set, 'x', [[1.38, -1.84], [1.54, -2.42], [1.54, -1.84]], [inX, outX], 'panel');
    panel(set, 'y', [[-2.27, side * 0.60], [-2.26, side * 1.02], [-1.76, side * 1.02], [-1.76, side * 0.60]], [0.80, 0.87], 'gunmetal');
    // Deep dark backing inside duct (zero daylight leak!).
    box(set, [inX, 0.86, -1.86], [outX, 1.42, -1.76], 'exhaust');
    // Recessed turbine inlet shroud + compressor spinner cone + radial fan blades.
    set.lathe({
      at: [midX, 1.15, -1.84], axis: 'z', dir: -1, seg: 10, material: 'dark',
      profile: [[0, 0.215, 0.5, 'exhaust'], [0.15, 0.215, 0.6, 'exhaust'], [0.15, 0.25, 0.9, 'gunmetal'], [0.02, 0.25, 0.9, 'gunmetal'], [0, 0.215, 0.5, 'exhaust']],
    });
    set.lathe({
      at: [midX, 1.15, -1.85], axis: 'z', dir: -1, seg: 8, material: 'steel',
      profile: [[0, 0], [0, 0.08, 0.7, 'gunmetal'], [0.08, 0.058, 0.9, 'steel'], [0.15, 0.012, 1, 'steel'], [0.17, 0, 1, 'steel']],
    });
    const blades = detailed ? 6 : 4;
    for (let i = 0; i < blades; i++) {
      const a = i * TAU / blades;
      set.tube({
        points: [[midX + Math.cos(a) * 0.06, 1.15 + Math.sin(a) * 0.06, -1.90], [midX + Math.cos(a) * 0.20, 1.15 + Math.sin(a) * 0.20, -1.90]],
        r: 0.013, seg: 3, caps: false, material: 'steel',
      });
    }
    // Red "DANGER JET INTAKE" warning chevron ahead of the side roundel ([±1.0, 1.2, -1.0]).
    const [ch0, ch1] = pair(side, 0.995, 1.022);
    panel(set, 'x', [[1.10, -1.52], [1.30, -1.52], [1.20, -1.74]], [ch0, ch1], 'marking');
    if (detailed) {
      for (const z of [-0.52, -0.36]) {
        box(set, [side < 0 ? -1.015 : 0.985, 1.40, z], [side < 0 ? -0.985 : 1.015, 1.50, z + 0.065], 'dark');
      }
    }
  }
}

/**
 * Single continuous curved teardrop bubble canopy (crystal-clear `rounds`
 * glass — zero blocky cubes, zero bow step, zero forward sightline seam!),
 * sleek exterior bow/sills/aft hoop aligned with `@cockpits`
 * (`plane-cockpit.js`), and detailed 3D cockpit interior (ACES-II ejection
 * seat, pull handles, front MFD panel <= y 1.60 / z <= -2.20, angled side
 * consoles, HOTAS stick & throttle).
 */
export function dressCanopyAndCockpit(hull, detailed) {
  const set = hull.rounds;

  // Forward nose-to-windscreen fairing deck in camo panel coat with subtle dark anti-glare strip.
  panel(set, 'x', [[1.62, -3.12], [1.80, -2.74], [1.80, -2.48], [1.56, -2.48], [1.56, -3.12]], [-0.34, 0.34], 'panel', null, 0.025);
  box(set, [-0.18, 1.795, -2.74], [0.18, 1.812, -2.48], 'dark');

  // --- Single Seamless Ellipsoidal Teardrop Bubble Canopy Glass ---
  // Revolving about `axis: 'x'` sweeps a true continuous longitudinal arc from
  // the nose fairing (z = -2.81, y = 1.80) smoothly through the bow arch top
  // (z = -2.02, y = 2.48) over the pilot's helmet (z = -1.48, y = 2.57) and
  // back down into the dorsal clamshell (z = -0.26, y = 1.98) — ZERO step in
  // side view and ZERO seam across the pilot's forward 1P view!
  set.lathe({
    at: [0, 1.00, -1.48], axis: 'x', dir: 1, from: -1.01, to: 0.89, seg: 14, material: 'glass',
    profile: [
      [-0.46, 0.96],
      [-0.42, 1.24],
      [-0.33, 1.42],
      [-0.20, 1.53],
      [0.00, 1.57],
      [0.20, 1.53],
      [0.33, 1.42],
      [0.42, 1.24],
      [0.46, 0.96],
    ],
  });

  // --- Exterior Canopy Structural Framing (exact @cockpits #21/#22 alignment) ---
  // Front bow hoop: z = -2.02, center [0, 1.78], rx = 0.455, ry = 0.72 (top 2.50, flush on teardrop glass!).
  set.tube({ points: archPoints(-2.02, 0, 1.78, 0.455, 0.72, 10, -0.04, Math.PI + 0.04), r: 0.026, seg: 5, caps: false, material: 'dark' });
  // Aft canopy hoop: z = -0.48, hugs the sloping teardrop crown cleanly (top 2.22).
  set.tube({ points: archPoints(-0.48, 0, 1.78, 0.45, 0.46, 8, -0.04, Math.PI + 0.04), r: 0.032, seg: 5, caps: false, material: 'dark' });
  // Canopy side sills & curved forward windscreen base rails.
  for (const side of [-1, 1]) {
    set.tube({ points: [[side * 0.46, 1.76, -2.02], [side * 0.46, 1.76, -0.48]], r: 0.030, seg: 5, caps: false, material: 'dark' });
    set.tube({ points: [[side * 0.46, 1.76, -2.02], [side * 0.34, 1.76, -2.46], [side * 0.14, 1.77, -2.76]], r: 0.024, seg: 5, caps: false, material: 'dark' });
  }
  // Compact rear canopy clamshell fairing carrying the team recog band color seamlessly across z = -0.4..-0.24!
  panel(set, 'x', [[1.74, -0.50], [2.22, -0.48], [2.00, -0.32], [1.78, -0.24], [1.74, -0.24]], [-0.34, 0.34], 'recog', null, 0.03);

  // --- Detailed 3D Cockpit Interior (visible through bubble canopy; >= 0.35m from eye [0, 2.14, -1.27]) ---
  // Ejection seat pan, yellow center pull-handle, armored back & tall parachute headrest.
  box(set, [-0.21, 1.18, -1.36], [0.21, 1.32, -0.94], 'seat');
  set.torus({ at: [0, 1.29, -1.40], axis: 'z', R: 0.040, r: 0.012, seg: 6, tube: 4, material: 'hazard' });
  box(set, [-0.23, 1.30, -0.92], [0.23, 2.08, -0.78], 'dark');
  box(set, [-0.18, 1.36, -0.96], [0.18, 2.02, -0.90], 'seat');
  panel(set, 'x', [[2.06, -0.91], [2.35, -0.86], [2.35, -0.72], [2.06, -0.74]], [-0.16, 0.16], 'gunmetal');
  box(set, [-0.12, 2.13, -0.92], [0.12, 2.29, -0.87], 'seat');
  for (const side of [-1, 1]) {
    set.torus({ at: [side * 0.085, 2.36, -0.81], axis: 'x', R: 0.030, r: 0.010, seg: 6, tube: 4, material: 'hazard' });
    set.tube({ points: [[side * 0.19, 1.24, -0.73], [side * 0.19, 2.28, -0.70]], r: 0.016, seg: 4, caps: false, material: 'steel' });
  }
  // Front instrument panel & 3 glowing MFD screens (strictly y <= 1.60, z <= -2.20 per @cockpits #19!).
  box(set, [-0.36, 1.32, -2.42], [0.36, 1.59, -2.21], 'dark');
  for (const [mx, mw] of [[-0.21, 0.14], [0, 0.10], [0.21, 0.14]]) {
    box(set, [mx - mw / 2, 1.40, -2.215], [mx + mw / 2, 1.55, -2.202], 'screen');
  }
  // Angled side avionics consoles + HOTAS stick (right) & throttle (left) aligned to cockpitControls.
  for (const side of [-1, 1]) {
    const [cx0, cx1] = pair(side, 0.28, 0.40);
    box(set, [cx0, 1.20, -2.18], [cx1, 1.46, -0.96], 'dark');
    if (detailed) {
      box(set, [side < 0 ? -0.37 : 0.31, 1.46, -1.96], [side < 0 ? -0.31 : 0.37, 1.475, -1.40], 'gunmetal');
    }
  }
  set.tube({ points: [[0.27, 1.38, -1.58], [0.27, 1.55, -1.62], [0.27, 1.61, -1.64]], r: [0.020, 0.016], seg: 5, caps: [false, true], material: 'dark' });
  set.tube({ points: [[-0.32, 1.45, -1.54], [-0.28, 1.54, -1.62]], r: 0.020, seg: 5, caps: false, material: 'gunmetal' });
  box(set, [-0.33, 1.53, -1.66], [-0.22, 1.58, -1.58], 'dark');
}

/**
 * Leading-Edge Root Extensions (LERX) kept above the side roundel, razor-sharp
 * swept wing leading edges (team `recog` on outer wingtips!), trailing-edge
 * flap/aileron hinge seams, under-wing flap actuator canoes, wingtip missile
 * rails + glowing nav lamps (strictly |x| <= 4.62!), and 4 sculpted pylons.
 * Outer wing trim carries `wing-left`/`wing-right` so wreck drops it cleanly.
 */
export function dressWingsAndPylons(hull, def, detailed) {
  const set = hull.rounds;
  for (const side of [-1, 1]) {
    const wingTag = side < 0 ? 'wing-left' : 'wing-right';
    const sx = x => side * x;

    // --- LERX strake positioned flush along intake top (y = 1.52..1.61, 100% clear of side roundel!) ---
    panel(set, 'y', [
      [-1.96, sx(0.60)], [-1.92, sx(1.02)], [-1.36, sx(1.12)], [-0.84, sx(1.16)], [-0.80, sx(0.62)],
    ], [1.52, 1.61], 'panel');

    // --- Razor-sharp swept wing leading edge (eliminates stair-steps!) ---
    // Split at |x| = 2.2 (wreck boundary) and |x| = 3.6 (wingtip recog color boundary!).
    panel(set, 'y', [
      [-0.92, sx(0.84)], [-0.10, sx(2.20)], [0.20, sx(2.20)], [-0.56, sx(0.84)],
    ], [1.22, 1.38], 'paint');
    panel(set, 'y', [
      [-0.10, sx(2.20)], [0.74, sx(3.60)], [1.02, sx(3.60)], [0.20, sx(2.20)],
    ], [1.22, 1.38], 'paint', wingTag);
    panel(set, 'y', [
      [0.74, sx(3.60)], [1.26, sx(4.46)], [1.54, sx(4.46)], [1.02, sx(3.60)],
    ], [1.22, 1.38], 'recog', wingTag);
    // Metallic anti-erosion leading-edge slat strip rounding the swept wing nose (stops before recog tip).
    set.tube({ points: [[sx(0.92), 1.30, -0.89], [sx(2.18), 1.30, -0.13]], r: 0.020, seg: 5, caps: false, material: 'gunmetal' });
    set.tube({ points: [[sx(2.22), 1.30, -0.10], [sx(3.56), 1.30, 0.72]], r: 0.020, seg: 5, caps: false, material: 'gunmetal', tag: wingTag });

    // --- Trailing-edge flap & aileron dark hinge seams ---
    const [fi0, fi1] = pair(side, 1.02, 2.18);
    box(set, [fi0, 1.392, 1.74], [fi1, 1.412, 1.79], 'dark');
    box(set, [fi0, 1.188, 1.74], [fi1, 1.208, 1.79], 'dark');
    const [fo0, fo1] = pair(side, 2.22, 3.58);
    box(set, [fo0, 1.392, 1.74], [fo1, 1.412, 1.79], 'dark', wingTag);
    box(set, [fo0, 1.188, 1.74], [fo1, 1.208, 1.79], 'dark', wingTag);
    const [fs0, fs1] = pair(side, 2.52, 2.57);
    box(set, [fs0, 1.19, 1.76], [fs1, 1.412, 2.16], 'dark', wingTag);

    // --- 3 Under-Wing Flap Track Actuator Canoes per wing ---
    for (const ax of [1.38, 2.42, 3.32]) {
      const canoeTag = ax >= 2.2 ? wingTag : null;
      set.lathe({
        at: [sx(ax), 1.155, 1.50], axis: 'z', dir: 1, seg: 6, material: 'gunmetal', tag: canoeTag,
        profile: [[0, 0], [0.06, 0.046], [0.46, 0.050], [0.64, 0.030], [0.72, 0]],
      });
    }

    // --- Wingtip Missile Launch Rail & Recessed Nav Lamp (strictly |x| <= 4.62 for 3cm box margin!) ---
    const [wt0, wt1] = pair(side, 4.44, 4.58);
    panel(set, 'x', [[1.21, 1.08], [1.39, 1.16], [1.39, 2.12], [1.21, 2.16]], [wt0, wt1], 'gunmetal', wingTag);
    lamp(set, [sx(4.54), 1.30, 1.60], {
      axis: 'x', dir: side, r: 0.065, lens: side < 0 ? 'navRed' : 'navGreen', bezel: 'dark', tag: wingTag, seg: 8,
    });
    if (detailed) {
      for (const dy of [-0.03, 0.03]) {
        set.tube({ points: [[sx(4.51), 1.30 + dy, 2.14], [sx(4.51), 1.30 + dy, 2.34]], r: [0.009, 0.004], seg: 3, caps: false, material: 'dark', tag: wingTag });
      }
      for (const z of [-0.35, 0.25, 0.85, 1.45]) {
        set.disc({ at: [sx(1.06), 1.408, z], normal: [0, 1, 0], r: 0.025, seg: 5, material: 'steel' });
      }
      for (const x of [1.45, 1.85, 2.25]) {
        set.disc({ at: [sx(x), 1.408, 0.72], normal: [0, 1, 0], r: 0.024, seg: 5, material: 'steel', tag: x >= 2.2 ? wingTag : null });
      }
    }
  }

  // --- Sculpted Aerodynamic Under-Wing Pylons (gunmetal matching legacy plane.js & hue pin!) ---
  for (const [px, py, pz] of def.mounts.rails.sides) {
    const tag = px < 0 ? 'wing-left' : 'wing-right';
    panel(set, 'x', [[0.82, pz - 0.56], [1.22, pz - 0.34], [1.22, pz + 0.82], [0.82, pz + 0.72]], [px - 0.075, px + 0.075], 'gunmetal', tag);
    box(set, [px - 0.055, py + 0.08, pz - 0.68], [px + 0.055, py + 0.16, pz + 0.84], 'dark', tag);
    for (const dz of [-0.35, 0.45]) box(set, [px - 0.08, py + 0.075, pz + dz - 0.06], [px + 0.08, py + 0.145, pz + dz + 0.06], 'steel', tag);
  }
  for (const [px, py, pz] of def.mounts.bombs.sides) {
    const tag = px < 0 ? 'wing-left' : 'wing-right';
    panel(set, 'x', [[0.98, pz - 0.46], [1.22, pz - 0.28], [1.22, pz + 0.64], [0.98, pz + 0.54]], [px - 0.095, px + 0.095], 'gunmetal', tag);
    box(set, [px - 0.085, py + 0.16, pz - 0.48], [px + 0.085, py + 0.24, pz + 0.54], 'dark', tag);
    for (const dz of [-0.22, 0.22]) {
      for (const s of [-1, 1]) {
        set.tube({ points: [[px + s * 0.06, py + 0.20, pz + dz], [px + s * 0.16, py + 0.10, pz + dz]], r: 0.016, seg: 4, caps: false, material: 'steel', tag });
      }
    }
  }
}

/**
 * Dorsal avionics spine, NACA cooling vents, speedbrake panel, UHF/IFF & whip
 * antennas, razor-sharp twin vertical stabilizer leading edges + RWR pods +
 * strobe, beveled horizontal tailplanes, ventral stability strakes, carrier
 * arrestor tailhook, flare buckets and dark wheel-well recesses.
 */
export function dressTailAndSpine(hull, detailed) {
  const set = hull.rounds;

  // --- Sculpted Dorsal Spine Fairing (camo panel coat blends organically & centers WEST hue!) ---
  panel(set, 'x', [[1.74, 0.62], [1.94, 0.80], [1.90, 2.68], [1.76, 2.74], [1.72, 0.62]], [-0.34, 0.34], 'panel', null, 0.035);
  // Crisp double diagonal team stripe ticks on fuselage recog flanks (z = -0.4..0.6, Tank style!).
  for (const side of [-1, 1]) {
    const [sx0, sx1] = pair(side, 0.99, 1.022);
    for (const z of [-0.14, 0.10]) {
      panel(set, 'x', [[0.88, z], [0.88, z + 0.09], [1.26, z - 0.06], [1.26, z - 0.15]], [sx0, sx1], 'stripe');
    }
  }
  // Recessed dorsal avionics louver vents along spine.
  box(set, [-0.24, 1.88, 1.06], [0.24, 1.955, 1.54], 'dark');
  for (let z = 1.12; z <= 1.48; z += 0.12) box(set, [-0.22, 1.93, z], [0.22, 1.965, z + 0.035], 'steel');
  // Dorsal Airbrake / Speedbrake panel (z = 2.76..3.54) with recessed actuator bay & steel linkage.
  box(set, [-0.30, 1.72, 2.74], [0.30, 1.80, 3.56], 'dark');
  panel(set, 'x', [[1.78, 2.76], [1.88, 3.52], [1.83, 3.54], [1.74, 2.78]], [-0.28, 0.28], 'panel');
  set.tube({ points: [[0, 1.75, 3.05], [0, 1.83, 3.36]], r: 0.020, seg: 5, caps: false, material: 'steel' });

  // Dorsal shark-fin UHF blade antenna + slender dorsal whip antenna (matches v0-air-reference.jpg!).
  panel(set, 'x', [[1.88, 1.66], [2.26, 1.82], [2.26, 2.00], [1.88, 2.04]], [-0.020, 0.020], 'dark');
  whip(set, [0, 1.82, 0.24], 1.15, { lean: [0, 0.10], r: [0.022, 0.008], seg: 4 });

  // --- Twin Swept Vertical Stabilizers (Fins) ---
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'fin-left' : 'fin-right';
    const [fx0, fx1] = pair(side, 0.61, 0.79);
    // Razor-sharp swept leading edge (lower camo y=1.6..2.2, upper recog y=2.2..3.24).
    panel(set, 'x', [[1.58, 2.18], [2.20, 2.60], [2.20, 2.86], [1.58, 2.48]], [fx0, fx1], 'paint', tag);
    panel(set, 'x', [[2.20, 2.60], [3.24, 3.30], [3.24, 3.54], [2.20, 2.86]], [fx0, fx1], 'recog', tag);
    set.tube({ points: [[side * 0.70, 1.62, 2.19], [side * 0.70, 3.24, 3.30]], r: 0.020, seg: 5, caps: false, material: 'gunmetal', tag });
    // Vertical rudder hinge line seam & base actuator blister.
    const [rh0, rh1] = pair(side, 0.59, 0.81);
    box(set, [rh0, 1.72, 3.82], [rh1, 3.16, 3.87], 'dark', tag);
    set.lathe({
      at: [side * 0.79, 1.82, 3.62], axis: 'z', dir: 1, seg: 6, material: 'gunmetal', tag,
      profile: [[0, 0], [0.08, 0.040], [0.36, 0.042], [0.46, 0]],
    });
    // Sleek RWR / ECM fin-tip sensor fairing cap (strictly maxY <= 3.41!).
    panel(set, 'x', [[3.22, 3.18], [3.41, 3.28], [3.41, 4.04], [3.22, 4.08]], pair(side, 0.61, 0.79), 'dark', tag);
    set.lathe({
      at: [side * 0.70, 3.31, 3.24], axis: 'z', dir: -1, seg: 8, material: 'gunmetal', tag,
      profile: [[0, 0], [0, 0.066], [0.16, 0.054], [0.24, 0.020], [0.27, 0]],
    });
  }
  // Glowing white anti-collision strobe lens on left fin trailing tip (matches strobe emitter [-0.7, 3.25, 3.9]).
  lamp(set, [-0.70, 3.12, 4.02], { axis: 'z', dir: 1, r: 0.060, lens: 'strobe', bezel: 'dark', tag: 'fin-left', seg: 8 });

  // --- Swept Horizontal Tailplanes (Stabilators, tagged 'tailplane') ---
  for (const side of [-1, 1]) {
    const sx = x => side * x;
    panel(set, 'y', [
      [2.78, sx(0.62)], [3.60, sx(2.00)], [3.84, sx(2.00)], [3.08, sx(0.62)],
    ], [1.42, 1.58], 'paint', 'tailplane');
    const [e0, e1] = pair(side, 0.76, 1.96);
    box(set, [e0, 1.59, 4.02], [e1, 1.612, 4.06], 'dark', 'tailplane');
    box(set, [sx(1.96) - 0.04, 1.43, 3.60], [sx(1.96) + 0.04, 1.57, 4.40], 'gunmetal', 'tailplane');
  }

  // --- Ventral Stability Strakes, Carrier Arrestor Hook, Flare Buckets & Wheel Wells ---
  for (const side of [-1, 1]) {
    const [vs0, vs1] = pair(side, 0.56, 0.62);
    panel(set, 'x', [[0.72, 3.06], [0.94, 2.86], [0.96, 4.18], [0.74, 4.08]], [vs0, vs1], 'dark');
    const [fl0, fl1] = pair(side, 0.62, 0.78);
    box(set, [fl0, 0.84, 3.24], [fl1, 0.94, 3.56], 'gunmetal');
    box(set, [fl0 + 0.02, 0.832, 3.27], [fl1 - 0.02, 0.85, 3.53], 'brass');
    if (detailed) {
      const [mw0, mw1] = pair(side, 0.68, 1.10);
      box(set, [mw0, 0.84, 0.52], [mw1, 0.96, 1.28], 'exhaust');
    }
  }
  box(set, [-0.18, 0.78, -2.92], [0.18, 0.92, -2.28], 'exhaust');

  // Carrier Arrestor Tailhook along aft belly centerline (y = 0.76..0.94, z = 2.65..4.36).
  box(set, [-0.09, 0.84, 2.62], [0.09, 0.96, 2.94], 'gunmetal');
  set.tube({ points: [[0, 0.88, 2.86], [0, 0.81, 4.24]], r: [0.030, 0.024], seg: 6, caps: false, material: 'gunmetal' });
  set.torus({ at: [0, 0.82, 3.96], axis: 'z', R: 0.028, r: 0.010, seg: 6, tube: 4, material: 'hazard' });
  set.torus({ at: [0, 0.815, 4.10], axis: 'z', R: 0.027, r: 0.010, seg: 6, tube: 4, material: 'hazard' });
  panel(set, 'x', [[0.73, 4.22], [0.85, 4.20], [0.85, 4.38], [0.76, 4.38], [0.73, 4.30]], [-0.042, 0.042], 'steel');
}

/**
 * Twin convergent-divergent multi-petal "turkey-feather" exhaust nozzles with
 * titanium shroud collars, 8 bold overlapping petals per engine over a dark
 * inner liner, metallic flameholder turbine rings, inner cone hubs and glowing
 * fiery throat cores (lamp-gated: lights up when engine runs!). Strictly maxZ <= 4.82.
 */
export function dressNozzles(hull, nozzles, detailed) {
  const set = hull.rounds;
  const petalCount = detailed ? 8 : 6;
  for (const [nx, ny, nz] of nozzles) {
    // Aft fuselage engine nacelle shroud collar (z = 4.16 .. 4.48).
    set.lathe({
      at: [nx, ny, nz - 0.59], axis: 'z', dir: 1, seg: 14, material: 'steel',
      profile: [
        [0.00, 0.00, 0.7, 'gunmetal'],
        [0.00, 0.415, 0.85, 'gunmetal'],
        [0.10, 0.42, 1.0, 'steel'],
        [0.18, 0.405, 0.9, 'dark'],
        [0.31, 0.40, 1.0, 'gunmetal'],
        [0.33, 0.36, 0.8, 'dark'],
        [0.33, 0.29, 0.5, 'exhaust'],
        [0.05, 0.29, 0.4, 'exhaust'],
        [0.05, 0.00, 0.4, 'exhaust'],
      ],
    });
    // Deep dark afterburner throat & inter-petal seal liner extending into the petals.
    set.lathe({
      at: [nx, ny, nz - 0.46], axis: 'z', dir: 1, seg: 12, material: 'exhaust',
      profile: [
        [0.00, 0.295, 0.4, 'exhaust'],
        [0.44, 0.275, 0.5, 'exhaust'],
        [0.44, 0.315, 0.85, 'dark'],
        [0.00, 0.355, 0.75, 'dark'],
      ],
    });
    // Convergent-divergent "turkey-feather" actuator petals around circumference (z = 4.44 .. 4.81).
    const z0 = nz - 0.31, z1 = nz + 0.06;
    for (let i = 0; i < petalCount; i++) {
      const a = i * TAU / petalCount;
      const ca = Math.cos(a), sa = Math.sin(a);
      set.sweep({
        points: [[nx + ca * 0.388, ny + sa * 0.388, z0], [nx + ca * 0.314, ny + sa * 0.314, z1]],
        w: 0.175, h: 0.036, r: 0.008, segs: 1, bend: 0, caps: [false, true], across: [-sa, ca, 0], material: 'gunmetal',
      });
    }
    // Inner turbine cone hub + metallic brass flameholder ring + glowing fiery throat core!
    set.lathe({
      at: [nx, ny, nz - 0.50], axis: 'z', dir: 1, seg: 8, material: 'gunmetal',
      profile: [[0, 0], [0, 0.115, 0.7], [0.14, 0.085, 0.9, 'steel'], [0.25, 0.020, 1, 'steel'], [0.27, 0, 1, 'steel']],
    });
    set.torus({ at: [nx, ny, nz - 0.34], axis: 'z', R: 0.195, r: 0.022, seg: 10, tube: 4, material: 'brass' });
    set.disc({ at: [nx, ny, nz - 0.38], normal: [0, 0, 1], r: 0.22, inner: 0.105, seg: 12, material: 'tail' });
  }
}

/**
 * Precision AA missile (AIM-9X / AIM-120 style) for the outer wing rails:
 * lathed aerodynamic fuselage, seeker dome, yellow HE & red motor bands,
 * cruciform forward canards, swept cruciform tail fins and rocket nozzle.
 */
export function buildRoundMissile() {
  const missile = new VoxelPart('plane-missile', { grid: [-0.1, -0.1, 0] });
  const r = missile.rounds;
  r.lathe({
    at: [0, 0, -1.20], axis: 'z', dir: 1, seg: 8, material: 'missile',
    profile: [
      [0.00, 0.00, 1.0, 'dark'],
      [0.03, 0.042, 1.0, 'dark'],
      [0.08, 0.072, 1.0, 'radome'],
      [0.15, 0.082, 1.0, 'missile'],
      [0.46, 0.082, 1.0, 'hazard'],
      [0.54, 0.082, 1.0, 'missile'],
      [0.74, 0.082, 1.0, 'marking'],
      [0.82, 0.082, 1.0, 'missile'],
      [1.86, 0.082, 1.0, 'gunmetal'],
      [2.00, 0.062, 0.85, 'exhaust'],
      [1.92, 0.044, 0.5, 'exhaust'],
      [1.92, 0.00, 0.5, 'exhaust'],
    ],
  });
  panel(r, 'y', [[-0.94, -0.08], [-0.74, -0.22], [-0.66, -0.22], [-0.66, 0.22], [-0.74, 0.22], [-0.94, 0.08]], [-0.011, 0.011], 'warhead');
  panel(r, 'x', [[-0.08, -0.94], [-0.22, -0.74], [-0.22, -0.66], [0.22, -0.66], [0.22, -0.74], [0.08, -0.94]], [-0.011, 0.011], 'warhead');
  panel(r, 'y', [[0.36, -0.08], [0.64, -0.26], [0.78, -0.26], [0.78, 0.26], [0.64, 0.26], [0.36, 0.08]], [-0.013, 0.013], 'missile');
  panel(r, 'x', [[-0.08, 0.36], [-0.26, 0.64], [-0.26, 0.78], [0.26, 0.78], [0.26, 0.64], [0.08, 0.36]], [-0.013, 0.013], 'missile');
  missile.userData.breaks = true;
  return missile;
}

/**
 * Heavy free-fall tactical iron bomb (Mk-83/Mk-84 style) for the inner wing
 * pylons: steel nose impact fuse, streamlined ogive drab casing, twin yellow
 * HE bands, suspension lugs, conical tail section, cruciform box-tail fins
 * and circumferential tail shroud ring.
 */
export function buildRoundBomb() {
  const bomb = new VoxelPart('plane-bomb', { grid: [-0.2, -0.2, 0] });
  const r = bomb.rounds;
  r.lathe({
    at: [0, 0, -1.00], axis: 'z', dir: 1, seg: 8, material: 'drab',
    profile: [
      [0.00, 0.00, 1.0, 'steel'],
      [0.00, 0.038, 1.0, 'steel'],
      [0.09, 0.048, 1.0, 'gunmetal'],
      [0.16, 0.11, 1.0, 'drab'],
      [0.32, 0.172, 1.0, 'hazard'],
      [0.42, 0.188, 1.0, 'drab'],
      [0.48, 0.192, 1.0, 'hazard'],
      [0.54, 0.194, 1.0, 'drab'],
      [1.16, 0.194, 1.0, 'drab'],
      [1.42, 0.158, 1.0, 'gunmetal'],
      [1.76, 0.095, 0.85, 'dark'],
      [1.76, 0.00, 0.7, 'dark'],
    ],
  });
  for (const lz of [-0.18, 0.18]) box(r, [-0.025, 0.19, lz - 0.025], [0.025, 0.23, lz + 0.025], 'steel');
  panel(r, 'y', [[0.34, -0.14], [0.56, -0.27], [0.79, -0.27], [0.79, 0.27], [0.56, 0.27], [0.34, 0.14]], [-0.015, 0.015], 'dark');
  panel(r, 'x', [[-0.14, 0.34], [-0.27, 0.56], [-0.27, 0.79], [0.27, 0.79], [0.27, 0.56], [0.14, 0.34]], [-0.015, 0.015], 'dark');
  r.torus({ at: [0, 0, 0.74], axis: 'z', R: 0.255, r: 0.015, seg: 8, tube: 4, material: 'gunmetal' });
  bomb.userData.breaks = true;
  return bomb;
}

/**
 * Articulated retracting nose landing gear: round rubber tire sitting flush at
 * y = 0, steel rim & hub, dual yoke fork, chrome-steel oleo shock strut,
 * V-shaped torque scissor links, diagonal drag brace, recessed round taxi
 * headlamp and hinged open bay door.
 */
export function buildRoundNoseGear(top, detailed) {
  const [x, y, z] = top;
  const tag = 'gear-nose';
  const part = new VoxelPart('plane-nose-gear', { pivot: top, grid: [x - 0.1, 0, z - 0.1] });
  const r = part.rounds;
  const wheelR = 0.21, wy = wheelR, wz = z - 0.02;
  r.lathe({
    at: [x, wy, wz], axis: 'x', seg: 10, tag, material: 'rubber',
    profile: aircraftWheelProfile(wheelR, 0.16),
  });
  r.tube({ points: [[x - 0.105, wy, wz], [x + 0.105, wy, wz]], r: 0.025, seg: 5, material: 'steel', tag });
  r.sweep({
    points: [[x - 0.10, wy, wz], [x - 0.10, 0.43, z], [x + 0.10, 0.43, z], [x + 0.10, wy, wz]],
    round: true, w: 0.042, h: 0.042, sides: 5, bend: 0.055, caps: false, material: 'gunmetal', tag,
  });
  r.lathe({
    at: [x, 0.43, z], axis: 'y', seg: 8, tag, material: 'gunmetal',
    profile: [
      [0.00, 0.00], [0.00, 0.050, 0.9, 'steel'], [0.20, 0.042, 1.0, 'steel'],
      [0.21, 0.062, 1.0, 'gunmetal'], [0.46, 0.062, 1.0, 'gunmetal'],
      [0.50, 0.075, 0.9, 'dark'], [y - 0.42, 0.070, 0.8, 'dark'], [y - 0.42, 0.00],
    ],
  });
  r.tube({ points: [[x, 0.44, z + 0.04], [x, 0.56, z + 0.15], [x, 0.68, z + 0.05]], r: 0.016, seg: 4, bend: 0.025, caps: false, material: 'steel', tag });
  r.tube({ points: [[x, 0.60, z + 0.02], [x, y - 0.04, z + 0.28]], r: 0.022, seg: 5, caps: false, material: 'gunmetal', tag });
  lamp(r, [x, 0.60, z - 0.075], { axis: 'z', dir: -1, r: 0.070, lens: 'head', bezel: 'dark', tag, seg: 8 });
  if (detailed) {
    box(r, [x + 0.15, 0.54, z - 0.24], [x + 0.19, y - 0.02, z + 0.22], 'gunmetal', tag);
  }
  part.userData.priority = { [tag]: 30 };
  return part;
}

/**
 * Articulated retracting main landing gear: beefy round rubber tire sitting
 * flush at y = 0, dished steel rim with hub bolts, heavy oleo shock strut,
 * trailing torque scissor links, inboard diagonal side-stay brace and open
 * hinged bay door (folds neatly with the gear leg!).
 */
export function buildRoundMainGear(top, index, detailed) {
  const [x, y, z] = top;
  const side = index ? 1 : -1;
  const tag = index ? 'gear-right' : 'gear-left';
  const part = new VoxelPart(`plane-main-gear-${index}`, { pivot: top, grid: [x - 0.1, 0, z - 0.1] });
  const r = part.rounds;
  const wheelR = 0.28, wy = wheelR, wx = x + side * 0.08, sx = x - side * 0.06;
  r.lathe({
    at: [wx, wy, z], axis: 'x', seg: 12, tag, material: 'rubber',
    profile: aircraftWheelProfile(wheelR, 0.22),
  });
  if (detailed) {
    for (let i = 0; i < 4; i++) {
      const a = i * TAU / 4;
      r.disc({ at: [wx + side * 0.098, wy + Math.cos(a) * 0.11, z + Math.sin(a) * 0.11], normal: [side, 0, 0], r: 0.021, seg: 4, material: 'dark', tag });
    }
  }
  r.tube({ points: [[sx, wy, z], [wx, wy, z]], r: 0.040, seg: 6, caps: false, material: 'steel', tag });
  r.lathe({
    at: [sx, wy, z], axis: 'y', seg: 8, tag, material: 'gunmetal',
    profile: [
      [0.00, 0.00], [0.00, 0.054, 0.9, 'steel'], [0.24, 0.046, 1.0, 'steel'],
      [0.25, 0.070, 1.0, 'gunmetal'], [0.58, 0.072, 1.0, 'gunmetal'],
      [0.64, 0.086, 0.9, 'dark'], [y - wy + 0.02, 0.080, 0.8, 'dark'], [y - wy + 0.02, 0.00],
    ],
  });
  r.tube({ points: [[sx, wy + 0.08, z + 0.05], [sx, wy + 0.22, z + 0.17], [sx, wy + 0.36, z + 0.06]], r: 0.017, seg: 4, bend: 0.025, caps: false, material: 'steel', tag });
  r.tube({ points: [[sx, 0.50, z], [sx - side * 0.24, y - 0.03, z]], r: 0.024, seg: 5, caps: false, material: 'gunmetal', tag });
  r.tube({ points: [[sx, 0.56, z], [sx, y - 0.04, z - 0.26]], r: 0.020, seg: 5, caps: false, material: 'dark', tag });
  const [d0, d1] = pair(side, Math.abs(wx) + 0.13, Math.abs(wx) + 0.17);
  panel(r, 'x', [[0.52, z - 0.26], [y - 0.02, z - 0.30], [y - 0.02, z + 0.30], [0.56, z + 0.26]], [d0, d1], 'gunmetal', tag);
  part.userData.priority = { [tag]: 30 };
  return part;
}
