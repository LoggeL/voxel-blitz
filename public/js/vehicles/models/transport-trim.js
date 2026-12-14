// Close-up trim, sculpted greenhouse canopy, turbine nacelles, troop cabin
// interior, heavy wheeled landing gear, tail empennage and twin M134 6-barrel
// rotary door miniguns for the upgraded Transport Helicopter (`geo.round`).
// Every detail on a break-away section carries its parent's fragment tag so
// wreck decomposition and fragment recentring stay spotless.
import { VoxelPart } from '../voxel-model/dsl.js';
import { boltedHub, grabHandle, lamp, roadWheel, rotaryBarrelBundle, whip } from './round-parts.js';

function box(set, min, max, material, tag = null) {
  set.box({ min, max, material, bevel: 0, tag });
}

function pair(side, lo, hi) {
  return side < 0 ? [-hi, -lo] : [lo, hi];
}

/**
 * Sculpted armored nose cowling, slanted multi-pane greenhouse glass & slim
 * canopy pillars (zero bulky voxel mullions in 1P!), wipers, wire-strike
 * cutters, pitot probes and under-nose gimbal searchlight.
 */
function dressCockpitCanopy(set, detailed) {
  // Wide sloped armoured nose cowling flowing seamlessly from the radome up to the windshield sill
  // (completely shrouds the lower voxel tub so zero voxel steps poke through!).
  // Prism along X takes polygon in (y, z).
  set.prism({
    axis: 'x',
    polygon: [[0.84, -3.66], [1.16, -3.70], [1.44, -3.26], [1.56, -2.76], [1.56, -2.44], [0.76, -2.44], [0.76, -3.44]],
    range: [-0.88, 0.88],
    bevel: 0.045,
    material: 'paint',
  });
  // Nose avionics radome cap & weather-radar dome (z >= -3.82).
  set.lathe({
    at: [0, 1.02, -3.62], axis: 'z', dir: -1, seg: 10, material: 'dark',
    profile: [[0, 0], [0, 0.30], [0.10, 0.26], [0.18, 0.14], [0.20, 0]],
  });
  // Twin nose cheek fairings, forward pitot probes and lower chin observation windows.
  for (const side of [-1, 1]) {
    set.tube({
      points: [[side * 0.56, 1.12, -3.32], [side * 0.60, 1.12, -3.68]],
      r: [0.016, 0.008], seg: 4, material: 'steel',
    });
    // Tapered armoured nose cheek starting cleanly behind the curved nose cone (zero protruding corner!).
    set.prism({
      axis: 'y',
      polygon: [[-3.26, side * 0.62], [-2.70, side * 1.04], [-1.80, side * 1.14], [-1.80, side * 0.82], [-3.26, side * 0.48]],
      range: [0.66, 1.48],
      bevel: 0.025,
      material: 'paint',
    });
    // Lower chin observation window frame & glass pane.
    const [cx0, cx1] = pair(side, 0.96, 1.12);
    box(set, [cx0, 1.06, -2.68], [cx1, 1.38, -2.16], 'dark');
    box(set, [side < 0 ? -1.14 : 1.11, 1.11, -2.62], [side < 0 ? -1.11 : 1.14, 1.33, -2.22], 'glass');
  }

  // Under-nose articulated gimbal searchlight aligned with `head` emitter ([0, 0.45, -3.25]).
  for (const x of [-0.12, 0.12]) set.tube({ points: [[x, 0.66, -3.14], [x, 0.48, -3.20]], r: 0.020, seg: 5, material: 'gunmetal' });
  set.lathe({
    at: [0, 0.49, -3.02], axis: 'z', dir: -1, seg: 10, material: 'gunmetal',
    profile: [
      [0.00, 0.00, 0.7, 'dark'], [0.00, 0.11, 0.85, 'gunmetal'], [0.19, 0.11, 1.0, 'gunmetal'],
      [0.21, 0.115, 1.0, 'dark'], [0.22, 0.095, 1.0, 'head'], [0.245, 0, 1.0, 'head'],
    ],
  });

  // Slanted twin armoured forward windshield panes (`glass`, merged into the single
  // hull glass mesh; never skinned). Clean edge-to-edge fit with zero overhanging corners!
  const wsPoly = [[1.56, -2.76], [2.46, -2.14], [2.445, -2.118], [1.545, -2.738]];
  set.prism({ axis: 'x', polygon: wsPoly, range: [-0.90, -0.032], material: 'glass' });
  set.prism({ axis: 'x', polygon: wsPoly, range: [0.032, 0.90], material: 'glass' });

  // Side cockpit glazing panes (between slanted A-pillar and cabin flank wall at z = -1.80)
  // plus side cockpit door windows recessed into the armored side wall (`z = -1.62..-1.04`).
  for (const side of [-1, 1]) {
    // Slanted wrap-around corner glazing following the exact A-pillar slope (no rectangular seam!).
    const [kx0, kx1] = pair(side, 0.90, 1.12);
    set.prism({ axis: 'x', polygon: wsPoly, range: [kx0, kx1], material: 'glass' });
    // Side cockpit window panel flush along the cockpit door frame (`z = -2.18..-1.78`).
    const [gx0, gx1] = pair(side, 1.11, 1.14);
    box(set, [gx0, 1.56, -2.18], [gx1, 2.44, -1.78], 'glass');
    // Framed pilot side-door window inside the solid cabin flank (`z = -1.62..-1.04`, `y = 1.56..2.22`).
    const [px0, px1] = pair(side, 1.10, 1.16);
    box(set, [px0, 1.56, -1.62], [px1, 2.22, -1.04], 'glass');
    const [fx0, fx1] = pair(side, 1.16, 1.21);
    box(set, [fx0, 1.52, -1.64], [fx1, 1.58, -1.02], 'dark');
    box(set, [fx0, 2.20, -1.64], [fx1, 2.25, -1.02], 'dark');
  }

  // Crisp tubular greenhouse frame pillars (3-4 cm radius: panoramic 1P visibility!).
  set.tube({ points: [[0, 1.54, -2.76], [0, 2.48, -2.14]], r: 0.028, seg: 5, material: 'dark' });
  set.tube({ points: [[-1.12, 2.46, -2.16], [-0.90, 2.48, -2.14], [0.90, 2.48, -2.14], [1.12, 2.46, -2.16]], r: 0.036, seg: 5, material: 'dark' });
  set.tube({ points: [[-1.12, 1.54, -2.18], [-0.90, 1.54, -2.76], [0.90, 1.54, -2.76], [1.12, 1.54, -2.18]], r: 0.032, seg: 5, material: 'dark' });
  for (const side of [-1, 1]) {
    set.tube({ points: [[side * 0.90, 1.54, -2.76], [side * 0.90, 2.48, -2.14]], r: 0.032, seg: 5, material: 'dark' });
    set.tube({ points: [[side * 1.12, 1.54, -2.18], [side * 1.12, 2.46, -2.16]], r: 0.034, seg: 5, material: 'dark' });
    set.tube({ points: [[side * 1.12, 1.54, -1.80], [side * 1.12, 2.48, -1.80]], r: 0.032, seg: 5, material: 'dark' });
    // Twin parked windshield wipers aligned low along the sill (matching transport-cockpit.js!).
    if (detailed) {
      set.tube({ points: [[side * 0.22, 1.60, -2.74], [side * 0.64, 1.67, -2.71]], r: 0.010, seg: 4, material: 'gunmetal' });
    }
  }

  // Upper & lower WSPS wire-strike cutter blades (thin 3.6 cm blade: ignored by TIP_AREA).
  set.prism({ axis: 'x', polygon: [[2.56, -2.02], [2.82, -1.84], [2.80, -1.78], [2.56, -1.78]], range: [-0.018, 0.018], material: 'gunmetal' });
  set.prism({ axis: 'x', polygon: [[0.64, -3.50], [0.42, -3.32], [0.44, -3.26], [0.66, -3.26]], range: [-0.018, 0.018], material: 'gunmetal' });
}

/**
 * Twin upper turbine engine nacelles: round recessed compressor intakes with
 * nose cones, angled IR-suppressed exhaust diffusers aligned to `emitters.exhaust`,
 * side cooling louvers, hazard danger stripes, and central rotor transmission deck.
 */
function dressEngines(set, detailed) {
  // Central main-rotor transmission doghouse & mast boot collar (untagged).
  box(set, [-0.36, 2.54, -0.62], [0.36, 3.00, 0.44], 'panel');
  box(set, [-0.24, 2.66, -0.65], [0.24, 2.90, -0.60], 'dark');
  for (const y of [2.71, 2.81]) box(set, [-0.22, y, -0.665], [0.22, y + 0.025, -0.64], 'gunmetal');
  // Stationary rotor mast boot, shaft, lower swashplate & nested hub core rising
  // cleanly to y = 3.38 (strictly inside `mainRotor`'s outer mast/hub radii so zero
  // z-fighting when parked, while solidly anchoring the y = 3.30 blur disc at full RPM!).
  set.lathe({
    at: [0, 2.94, -0.2], axis: 'y', seg: 10, material: 'dark',
    profile: [
      [0.00, 0.00, 0.7, 'dark'],
      [0.00, 0.24, 0.85, 'dark'],
      [0.06, 0.24, 0.9, 'dark'],
      [0.09, 0.095, 0.9, 'steel'],
      [0.11, 0.095, 0.9, 'steel'],
      [0.12, 0.21, 0.95, 'dark'],
      [0.15, 0.21, 0.95, 'gunmetal'],
      [0.17, 0.095, 0.9, 'steel'],
      [0.32, 0.095, 0.9, 'steel'],
      [0.34, 0.25, 1.0, 'gunmetal'],
      [0.39, 0.25, 1.0, 'panel'],
      [0.43, 0.18, 1.0, 'gunmetal'],
      [0.45, 0.00, 1.0, 'steel'],
    ],
  });

  // Twin turbine pods (`engine-left`, `engine-right`).
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'engine-left' : 'engine-right';
    const cx = side * 0.56;

    // Front circular turbine intake bellmouth with steel lip, dark throat and compressor cone.
    set.lathe({
      at: [cx, 2.76, -0.76], axis: 'z', dir: -1, seg: 10, tag, material: 'gunmetal',
      profile: [
        [0.00, 0.00, 0.6, 'exhaust'], [0.00, 0.24, 0.85, 'panel'],
        [0.14, 0.24, 1.0, 'gunmetal'], [0.20, 0.22, 1.0, 'steel'],
        [0.20, 0.18, 0.9, 'dark'], [0.06, 0.16, 0.5, 'exhaust'],
        [0.06, 0.075, 0.7, 'steel'], [0.18, 0, 1.0, 'steel'],
      ],
    });

    // Angled IR-suppressed turbine exhaust diffuser ending at `[±0.8, 2.72, 1.60]`
    // (exact alignment with `emitters.exhaust` at `[±0.8, 2.7, 1.65]`).
    const exA = [cx, 2.76, 1.24];
    const exB = [side * 0.80, 2.72, 1.60];
    set.tube({ points: [exA, exB], r: [0.185, 0.155], seg: 8, material: 'gunmetal', tag });
    const dx = exB[0] - exA[0], dy = exB[1] - exA[1], dz = exB[2] - exA[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const n = [dx / len, dy / len, dz / len];
    set.disc({
      at: [exB[0] + n[0] * 0.004, exB[1] + n[1] * 0.004, exB[2] + n[2] * 0.004],
      normal: n, r: 0.125, seg: 8, material: 'exhaust', tag,
    });
    // Outer IR heat-shield cheek wrapping the exhaust duct.
    box(set, [side < 0 ? -0.96 : 0.72, 2.56, 1.18], [side < 0 ? -0.72 : 0.96, 2.90, 1.54], 'dark', tag);

    // Recessed engine-bay cooling louvers & turbine intake danger stripe.
    const [lx0, lx1] = pair(side, 0.86, 0.92);
    box(set, [lx0, 2.62, -0.34], [lx1, 2.90, 0.84], 'dark', tag);
    for (const z of [-0.18, 0.16, 0.50]) {
      box(set, [side < 0 ? -0.935 : 0.89, 2.65, z], [side < 0 ? -0.89 : 0.935, 2.87, z + 0.06], 'gunmetal', tag);
    }
    box(set, [side < 0 ? -0.91 : 0.85, 2.66, -0.74], [side < 0 ? -0.85 : 0.91, 2.86, -0.66], 'hazard', tag);

    if (detailed) {
      grabHandle(set, [cx - side * 0.06, 3.04, -0.18], [cx - side * 0.06, 3.04, 0.42], {
        standoff: [0, 0.05, 0], r: 0.014, seg: 4, bend: 0, material: 'steel', tag,
      });
    }
  }
}

/**
 * Sliding troop doors on upper/lower tracks, boarding steps, grab handles,
 * streamlined nav-light pods, chaff/flare dispensers, and articulated door-gun
 * pintle swing-arm pedestals on both sills.
 */
function dressDoorsAndExterior(set, detailed) {
  for (const side of [-1, 1]) {
    const doorTag = side < 0 ? 'door-left' : 'door-right';

    // Upper & lower sliding-door guide rails (untagged, bolted to fuselage).
    const [ru0, ru1] = pair(side, 1.14, 1.28);
    box(set, [ru0, 2.23, -0.66], [ru1, 2.35, 1.84], 'gunmetal');
    box(set, [pair(side, 1.24, 1.30)[0], 2.26, -0.64], [pair(side, 1.24, 1.30)[1], 2.32, 1.82], 'dark');
    const [rl0, rl1] = pair(side, 1.12, 1.26);
    box(set, [rl0, 0.68, 1.16], [rl1, 0.76, 1.84], 'gunmetal');

    // Doorway sill threshold scuff plate & lower fuselage chine rail (open bay z = -0.6..1.2).
    const [st0, st1] = pair(side, 0.96, 1.20);
    box(set, [st0, 0.695, -0.60], [st1, 0.73, 1.20], 'gunmetal');

    // Exterior tubular boarding step / stirrup hanging neatly below the doorway sill.
    const stepX = side * 1.24;
    set.tube({
      points: [[side * 1.12, 0.60, -0.24], [stepX, 0.38, -0.24], [stepX, 0.38, 0.56], [side * 1.12, 0.60, 0.56]],
      r: 0.022, seg: 4, bend: 0, material: 'gunmetal',
    });
    box(set, [pair(side, 1.18, 1.29)[0], 0.37, -0.22], [pair(side, 1.18, 1.29)[1], 0.405, 0.54], 'steel');

    // Crew boarding grab handle beside doorway.
    grabHandle(set, [side * 1.18, 1.16, -0.68], [side * 1.18, 1.72, -0.68], {
      standoff: [side * 0.06, 0, 0], r: 0.016, seg: 4, bend: 0, material: 'steel',
    });

    // Retracted sliding door trim (`door-left` / `door-right`, z = 1.2..1.8, outer face x = ±1.4).
    // Preserves the crisp team roundel centered at `[±1.4, 1.1, 1.5]`!
    const [dx0, dx1] = pair(side, 1.37, 1.425);
    box(set, [dx0, 1.38, 1.36], [dx1, 1.43, 1.64], 'dark', doorTag);
    box(set, [dx0, 1.97, 1.36], [dx1, 2.02, 1.64], 'dark', doorTag);
    box(set, [pair(side, 1.30, 1.35)[0], 1.42, 1.41], [pair(side, 1.30, 1.35)[1], 1.98, 1.59], 'glass', doorTag);
    for (const z of [1.28, 1.72]) {
      box(set, [pair(side, 1.20, 1.38)[0], 2.18, z - 0.04], [pair(side, 1.20, 1.38)[1], 2.30, z + 0.04], 'steel', doorTag);
    }
    box(set, [pair(side, 1.39, 1.435)[0], 1.22, 1.24], [pair(side, 1.39, 1.435)[1], 1.26, 1.35], 'steel', doorTag);

    // Aerodynamic navigation light fairing mounted solidly on the armored cabin flank
    // (aligned with `navRed`/`navGreen` emitters at `[±1.45, 1.1, -0.9]`).
    box(set, [pair(side, 1.16, 1.38)[0], 1.01, -1.04], [pair(side, 1.16, 1.38)[1], 1.19, -0.76], 'gunmetal');
    lamp(set, [side * 1.36, 1.10, -0.90], {
      axis: 'x', dir: side, r: 0.072, lens: side < 0 ? 'navRed' : 'navGreen', bezel: 'dark', seg: 8,
    });

    // Chaff / Flare countermeasure dispenser pods aligned with `emitters.flares` ([±1.0, 1.4, 1.9]).
    box(set, [pair(side, 0.80, 1.08)[0], 1.26, 1.70], [pair(side, 0.80, 1.08)[1], 1.54, 2.08], 'gunmetal');
    box(set, [pair(side, 1.06, 1.10)[0], 1.31, 1.76], [pair(side, 1.06, 1.10)[1], 1.49, 2.02], 'exhaust');
    box(set, [pair(side, 1.05, 1.095)[0], 1.50, 1.74], [pair(side, 1.05, 1.095)[1], 1.545, 2.04], 'hazard');

    // Articulated Door-Gun Pintle Swing-Arm Pedestal bolted to the sill under `mount.pivot = [±1.25, 1.55, 0.1]`.
    box(set, [pair(side, 1.02, 1.22)[0], 0.65, -0.03], [pair(side, 1.02, 1.22)[1], 0.75, 0.23], 'dark');
    set.tube({ points: [[side * 1.12, 0.72, 0.10], [side * 1.25, 1.02, 0.10]], r: 0.044, seg: 6, material: 'gunmetal' });
    set.tube({ points: [[side * 1.11, 0.72, -0.06], [side * 1.23, 1.04, 0.08]], r: 0.022, seg: 5, material: 'dark' });
    set.lathe({
      at: [side * 1.25, 0.98, 0.10], axis: 'y', seg: 8, material: 'gunmetal',
      profile: [
        [0.00, 0.00, 0.7, 'dark'], [0.00, 0.062, 0.85, 'dark'], [0.07, 0.042, 0.95, 'gunmetal'],
        [0.36, 0.042, 1.0, 'steel'], [0.38, 0.062, 1.0, 'brass'], [0.44, 0.052, 1.0, 'dark'], [0.44, 0, 1.0, 'dark'],
      ],
    });

    // Lower hull chine armor rail & structural inspection rivets on full detail.
    if (detailed) {
      box(set, [pair(side, 1.15, 1.21)[0], 0.54, -2.00], [pair(side, 1.15, 1.21)[1], 0.63, 1.84], 'gunmetal');
      for (const z of [-1.70, -1.35, -0.82, 1.88]) {
        set.disc({ at: [side * 1.212, 0.84, z], normal: [side, 0, 0], r: 0.024, seg: 6, material: 'steel' });
      }
    }
  }
}

/**
 * Detailed troop cabin & pilot flight-deck interior:
 * - Ribbed ceiling/wall bulkhead arches (y >= 2.40 for 1P clearance!)
 * - Tactical red/amber overhead cabin light strip
 * - Floor tie-down tracks & steel cargo plates
 * - Armored pilot/co-pilot bucket seats, compact low-back door gunner jump seats,
 *   and padded rear troop bench with harnesses
 * - Pilot glare shield strictly `y <= 1.58, z <= -2.42` (zero z-fight with `@cockpits`)
 */
function dressCabinInterior(set, def, detailed) {
  // Structural ribbed cabin bulkhead arches aligned to transport-cockpit.js ribs (y >= 2.40).
  for (const z of [-0.56, 0.35, 1.18]) box(set, [-0.98, 2.40, z - 0.035], [0.98, 2.46, z + 0.035], 'dark');
  for (const x of [-0.66, 0.66]) box(set, [x - 0.04, 0.72, 1.66], [x + 0.04, 2.40, 1.74], 'dark');
  box(set, [-0.96, 1.60, 1.66], [0.96, 1.68, 1.74], 'gunmetal');

  // Overhead tactical cabin light fixtures (aligned cleanly with transport-cockpit.js at z=-0.12 & 0.76).
  for (const [z, mat] of [[-0.12, 'tail'], [0.76, 'hazard']]) {
    box(set, [-0.24, 2.405, z - 0.045], [0.24, 2.455, z + 0.045], 'dark');
    box(set, [-0.20, 2.396, z - 0.02], [0.20, 2.408, z + 0.02], mat);
  }

  // Cabin floor cargo tie-down tracks & steel tie-down anchor discs.
  for (const x of [-0.62, 0.62]) box(set, [x - 0.045, 0.70, -0.56], [x + 0.045, 0.722, 1.00], 'gunmetal');
  if (detailed) {
    for (const side of [-1, 1]) {
      for (const z of [-0.25, 0.55]) {
        set.disc({ at: [side * 0.84, 0.706, z], normal: [0, 1, 0], r: 0.045, seg: 6, material: 'steel' });
      }
    }
  }

  // Contoured armored pilot & co-pilot bucket seats (hips at [±0.36, 1.40, -0.95]).
  // Backrest stays behind z = -0.74 (0.31 m behind driver eye at z = -1.05).
  const [, py, pz] = def.seats[0].position;
  for (const x of [-0.36, 0.36]) {
    box(set, [x - 0.16, 0.70, pz - 0.14], [x + 0.16, py - 0.24, pz + 0.14], 'gunmetal');
    box(set, [x - 0.21, py - 0.26, pz - 0.18], [x + 0.21, py - 0.14, pz + 0.18], 'seat');
    box(set, [x - 0.22, py - 0.14, pz + 0.20], [x + 0.22, py + 0.46, pz + 0.34], 'seat');
    box(set, [x - 0.14, py + 0.46, pz + 0.21], [x + 0.14, py + 0.62, pz + 0.33], 'dark');
  }

  // Compact low-back door gunner jump seats (`y <= 1.60` for clear 1P door-gunner view!).
  for (const seat of def.seats) {
    if (!seat.id.startsWith('door')) continue;
    const [sx, sy, sz] = seat.position;
    const facing = Math.sign(sx);
    box(set, [sx - facing * 0.18 - 0.03, 0.70, sz - 0.12], [sx - facing * 0.18 + 0.03, sy - 0.22, sz + 0.12], 'gunmetal');
    const xLo = Math.min(sx - 0.18, sx + 0.14), xHi = Math.max(sx - 0.14, sx + 0.18);
    box(set, [xLo, sy - 0.24, sz - 0.18], [xHi, sy - 0.14, sz + 0.18], 'canvas');
    const bx0 = facing < 0 ? sx + 0.16 : sx - 0.30;
    const bx1 = facing < 0 ? sx + 0.30 : sx - 0.16;
    box(set, [bx0, sy - 0.16, sz - 0.16], [bx1, sy + 0.25, sz + 0.16], 'seat');
  }

  // Rear troop bench (hips [±0.45, 1.40, 1.20]; backrest strictly behind z = 1.42!).
  const rearY = def.seats.find(s => s.id === 'rear-left').position[1];
  for (const x of [-0.72, 0.72]) box(set, [x - 0.025, 0.70, 1.02], [x + 0.025, rearY - 0.24, 1.08], 'gunmetal');
  box(set, [-0.84, rearY - 0.24, 1.00], [0.84, rearY - 0.14, 1.40], 'canvas');
  box(set, [-0.84, rearY - 0.14, 1.42], [-0.14, rearY + 0.56, 1.56], 'seat');
  box(set, [0.14, rearY - 0.14, 1.42], [0.84, rearY + 0.56, 1.56], 'seat');
  box(set, [-0.14, 0.72, 1.44], [0.14, rearY + 0.54, 1.58], 'dark');

  // Pilot cockpit interior: front instrument console strictly `y <= 1.58, z <= -2.42`
  // (per `@cockpits` contract), recessed MFD panels (zero peek past 1P displays),
  // center avionics pedestal & rudder pedals (overhead console owned by transport-cockpit.js in 1P).
  box(set, [-0.84, 1.18, -2.74], [0.84, 1.56, -2.42], 'dark');
  for (const x of [-0.38, 0.38]) box(set, [x - 0.20, 1.35, -2.45], [x + 0.20, 1.47, -2.435], 'screen');
  box(set, [-0.17, 0.70, -2.42], [0.17, 1.16, -1.52], 'dark');
  box(set, [-0.13, 1.16, -2.30], [0.13, 1.20, -1.68], 'gunmetal');
  for (const x of [-0.36, 0.36]) box(set, [x - 0.16, 0.76, -2.20], [x + 0.16, 0.94, -2.14], 'gunmetal');
}

/**
 * Heavy wheeled landing gear with muscular deep-dish lathed rubber tires,
 * bolted hubs, angled hydraulic oleo shock struts, chrome pistons, scissor
 * torque links, trailing drag braces and armoured gear-root sponsons
 * (main: `gear-left`/`gear-right`, tail: `tail` — all drop cleanly on wreck!).
 */
function dressLandingGear(set, detailed) {
  // Beefy main aircraft tires (`radius = 0.27 m, width = 0.26 m`, bottom at y = 0.00!).
  const mainR = 0.27;
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'gear-left' : 'gear-right';
    const wx = side * 1.24, wy = mainR, wz = -2.00;

    roadWheel(set, [wx, wy, wz], { radius: mainR, width: 0.26, seg: 10, tag });
    boltedHub(set, [wx + side * 0.125, wy, wz], {
      side, radius: 0.165, bolts: 6, boltRadius: 0.020, boltRing: 0.68, hubRadius: 0.34, accentBolt: true, tag,
    });

    // Aerodynamic gear-root sponson fairing pod bolted to lower fuselage.
    const [fx0, fx1] = pair(side, 0.92, 1.18);
    box(set, [fx0, 0.62, -2.04], [fx1, 1.02, -1.32], 'panel', tag);

    // Main angled oleo shock strut: gunmetal upper cylinder + steel chrome piston.
    const top = [side * 0.98, 0.90, -1.80];
    const mid = [side * 1.12, 0.50, -1.94];
    const bot = [side * 1.13, wy, wz];
    set.tube({ points: [top, mid], r: 0.060, seg: 7, material: 'gunmetal', tag });
    set.tube({ points: [mid, bot], r: 0.042, seg: 7, material: 'steel', tag });
    set.tube({ points: [[side * 1.06, wy, wz], [wx, wy, wz]], r: 0.048, seg: 7, material: 'dark', tag });
    // Trailing drag-brace strut back to rear of sponson fairing.
    set.tube({ points: [[side * 1.00, 0.74, -1.40], [side * 1.12, 0.42, -1.92]], r: 0.034, seg: 6, material: 'gunmetal', tag });

    if (detailed) {
      // Scissor torque link behind oleo strut.
      set.tube({
        points: [[side * 1.12, 0.54, -1.90], [side * 1.13, 0.42, -1.80], [side * 1.13, 0.31, -1.94]],
        r: 0.015, seg: 4, bend: 0, material: 'dark', tag,
      });
    }
  }

  // Heavy tail wheel & angled oleo shock strut under tail boom (`radius = 0.21 m`, bottom at y = 0.00!).
  const tailR = 0.21;
  const tailTag = 'tail';
  roadWheel(set, [0, tailR, 3.60], { radius: tailR, width: 0.20, seg: 8, tag: tailTag });
  for (const side of [-1, 1]) {
    set.tube({
      points: [[side * 0.12, tailR, 3.60], [side * 0.10, 0.46, 3.55], [0, 0.50, 3.54]],
      r: 0.025, seg: 4, bend: 0, material: 'gunmetal', tag: tailTag,
    });
  }
  box(set, [-0.08, 1.92, 3.36], [0.08, 2.08, 3.56], 'gunmetal', tailTag);
  set.tube({ points: [[0, 2.02, 3.44], [0, 0.94, 3.52]], r: 0.062, seg: 6, material: 'gunmetal', tag: tailTag });
  set.tube({ points: [[0, 0.94, 3.52], [0, 0.48, 3.54]], r: 0.038, seg: 6, material: 'steel', tag: tailTag });
  set.tube({ points: [[0, 2.04, 3.88], [0, 0.98, 3.52]], r: 0.030, seg: 4, material: 'dark', tag: tailTag });
}

/**
 * Tail boom dorsal drive-shaft fairing, sculpted vertical fin leading-edge
 * erosion boot, tail-rotor gearbox housing, domed anti-collision strobe beacon,
 * airfoil horizontal stabilizers with tip endplates, tail skid, SATCOM puck,
 * belly HF towel-bar antenna and whip antennas.
 */
function dressTailAndAntennas(set, detailed) {
  // Dorsal tail-rotor drive-shaft tunnel cover running cleanly along top of boom.
  box(set, [-0.16, 2.40, 1.64], [0.16, 2.58, 4.12], 'panel');
  if (detailed) {
    for (const z of [2.15, 2.85, 3.55]) box(set, [-0.17, 2.42, z], [0.17, 2.59, z + 0.045], 'dark');
  }

  // Sculpted vertical tail fin leading-edge erosion strip (inset in X to preserve side recog!).
  set.prism({ axis: 'x', polygon: [[2.10, 3.74], [3.60, 4.16], [3.60, 4.24], [2.10, 3.86]], range: [-0.075, 0.075], bevel: 0, material: 'dark' });

  // Tail-rotor 90-degree gearbox housing on starboard side of vertical fin.
  box(set, [0.02, 2.36, 4.14], [0.23, 2.64, 4.46], 'gunmetal');
  set.lathe({
    at: [0.18, 2.50, 4.30], axis: 'x', seg: 8, material: 'steel',
    profile: [[0, 0], [0, 0.11], [0.06, 0.11], [0.07, 0]],
  });

  // Domed anti-collision white strobe beacon on top of vertical fin (peaking at y = 3.80).
  set.lathe({
    at: [0, 3.60, 4.48], axis: 'y', seg: 8, material: 'gunmetal',
    profile: [
      [0.00, 0.00, 0.8, 'dark'], [0.00, 0.10, 0.9, 'gunmetal'], [0.05, 0.10, 1.0, 'gunmetal'],
      [0.06, 0.085, 1.0, 'strobe'], [0.15, 0.075, 1.0, 'strobe'], [0.20, 0, 1.0, 'strobe'],
    ],
  });

  // Split horizontal stabilizers (`tag: 'tail'`): crisp airfoil cross-section in `recog`
  // (exact v0 chord `z = 3.58..4.02`) plus sleek vertical tip endplate finlets.
  for (const [x0, x1, tipX] of [[-1.20, -0.20, -1.21], [0.40, 1.20, 1.21]]) {
    set.prism({
      axis: 'x',
      polygon: [[2.08, 3.58], [2.18, 3.68], [2.18, 3.96], [2.10, 4.02], [2.02, 3.96], [2.02, 3.68]],
      range: [x0, x1], bevel: 0, material: 'recog', tag: 'tail',
    });
    box(set, [tipX - 0.018, 2.00, 3.70], [tipX + 0.018, 2.24, 4.02], 'dark', 'tail');
  }

  // Aft tail-skid guard loop under rear tail boom.
  set.tube({ points: [[0, 2.02, 4.04], [0, 1.80, 4.26], [0, 2.04, 4.46]], r: 0.022, seg: 5, bend: 0, material: 'gunmetal' });

  // Dorsal SATCOM/GPS dome puck & twin tactical whip antennas (visible at 60 m).
  set.lathe({
    at: [0, 2.55, 1.82], axis: 'y', seg: 8, material: 'radome',
    profile: [[0, 0], [0, 0.14], [0.04, 0.14], [0.09, 0]],
  });
  whip(set, [-0.24, 2.54, 2.18], 1.22, { lean: [-0.05, 0.18], r: [0.024, 0.010] });
  whip(set, [0.18, 2.52, 3.24], 1.05, { lean: [0.04, 0.16], r: [0.022, 0.009] });

  // Port-side HF towel-bar communications antenna under the tail boom.
  set.tube({
    points: [[-0.24, 1.96, 2.36], [-0.38, 1.84, 2.40], [-0.36, 1.98, 3.50], [-0.20, 2.08, 3.52]],
    r: 0.014, seg: 4, bend: 0, material: 'dark',
  });
}

/**
 * Dress the upgraded Transport Helicopter's main hull `RoundSet`.
 */
export function dressTransportHull(hull, def, detailed = true) {
  const set = hull.rounds;
  dressCockpitCanopy(set, detailed);
  dressEngines(set, detailed);
  dressDoorsAndExterior(set, detailed);
  dressCabinInterior(set, def, detailed);
  dressLandingGear(set, detailed);
  dressTailAndAntennas(set, detailed);
}

/**
 * Twin M134 6-barrel rotary door miniguns (`door-left`, `door-right`).
 * Each mount returns `{ gun, barrels }`:
 *  - `gun` rides `pitchNode` (trunnion yoke, cylindrical rotor housing, top
 *    electric drive motor, delinker feeder, ammo box + brass-belted feed chute,
 *    rear spade grips aligned to `grips`, butterfly trigger, compact iron sight).
 *  - `barrels` rides `spinNode` (child of `pitchNode` at `mount.pivot`):
 *    6-barrel `rotaryBarrelBundle` ending cleanly at `z - mount.muzzle` (`muzzleTip = 0`),
 *    driven by `VehicleView` via `model.anim.spinners`!
 */
export function buildTransportDoorMiniguns(def, detailed = true) {
  const guns = {};
  for (const mountId of ['door-left', 'door-right']) {
    const mount = def.mounts[mountId];
    const [x, y, z] = mount.pivot;
    const side = mountId === 'door-left' ? -1 : 1;
    const tag = mountId;

    const gun = new VoxelPart(`transport-${mountId}-gun`, { pivot: mount.pivot, grid: [x - 0.1, y - 0.1, z] });
    const g = gun.rounds;

    // Pintle trunnion cradle yoke meeting the hull's swivel collar at y - 0.13.
    g.lathe({
      at: [x, y - 0.15, z], axis: 'y', seg: 8, tag, material: 'gunmetal',
      profile: [[0, 0], [0, 0.056], [0.055, 0.052], [0.06, 0]],
    });
    for (const dx of [-0.095, 0.095]) {
      g.tube({ points: [[x, y - 0.12, z], [x + dx, y - 0.10, z], [x + dx, y + 0.01, z]], r: 0.020, seg: 5, bend: 0, material: 'gunmetal', tag });
      g.disc({ at: [x + dx + Math.sign(dx) * 0.022, y, z], normal: [Math.sign(dx), 0, 0], r: 0.022, seg: 6, material: 'steel', tag });
    }

    // Main M134 cylindrical rotor housing (`z + 0.09` forward to `z - 0.29`).
    g.lathe({
      at: [x, y, z + 0.09], axis: 'z', dir: -1, seg: 8, tag, material: 'gunmetal',
      profile: [
        [0.00, 0.00, 0.75, 'dark'], [0.00, 0.075, 0.85, 'dark'], [0.05, 0.088, 0.95, 'gunmetal'],
        [0.15, 0.098, 1.0, 'dark'], [0.25, 0.098, 1.0, 'dark'],
        [0.27, 0.084, 1.0, 'gunmetal'], [0.37, 0.084, 1.0, 'steel'], [0.38, 0, 0.8, 'dark'],
      ],
    });

    // Top electric drive motor cylinder & rear gearbox housing.
    g.lathe({
      at: [x, y + 0.105, z + 0.16], axis: 'z', dir: -1, seg: 7, tag, material: 'dark',
      profile: [
        [0.00, 0.00, 0.75, 'steel'], [0.00, 0.048, 0.9, 'steel'],
        [0.27, 0.050, 1.0, 'dark'], [0.30, 0, 1.0, 'gunmetal'],
      ],
    });

    // Delinker feeder housing, olive-drab ammo box & curved brass-belted feed chute.
    const ax = x + side * 0.175;
    box(g, [Math.min(x + side * 0.06, x + side * 0.15), y - 0.065, z - 0.14],
      [Math.max(x + side * 0.06, x + side * 0.15), y + 0.055, z + 0.08], 'dark', tag);
    box(g, [ax - 0.085, y - 0.28, z - 0.10], [ax + 0.085, y - 0.07, z + 0.22], 'drab', tag);
    box(g, [ax - 0.09, y - 0.09, z - 0.105], [ax + 0.09, y - 0.062, z + 0.225], 'gunmetal', tag);
    box(g, [ax - 0.088, y - 0.20, z + 0.02], [ax + 0.088, y - 0.15, z + 0.16], 'hazard', tag);
    g.tube({
      points: [[ax, y - 0.07, z - 0.02], [ax - side * 0.03, y + 0.02, z - 0.03], [x + side * 0.10, y + 0.01, z - 0.04]],
      r: 0.032, seg: 5, bend: 0, material: 'gunmetal', tag,
    });
    if (detailed) {
      for (const t of [0.25, 0.75]) {
        const bx = ax * (1 - t) + (x + side * 0.10) * t;
        const by = (y - 0.06) * (1 - t) + (y + 0.02) * t + 0.028;
        box(g, [bx - 0.012, by - 0.012, z - 0.055], [bx + 0.012, by + 0.012, z + 0.005], 'brass', tag);
      }
    }

    // Rear spade grips aligned precisely with `grips.left` / `grips.right` ([x ± 0.14, y - 0.05, z + 0.35]).
    for (const gx of [-0.14, 0.14]) {
      g.tube({ points: [[x + gx * 0.42, y - 0.02, z + 0.09], [x + gx, y - 0.04, z + 0.34]], r: 0.016, seg: 4, material: 'gunmetal', tag });
      g.tube({ points: [[x + gx, y - 0.13, z + 0.35], [x + gx, y + 0.045, z + 0.35]], r: 0.022, seg: 5, material: 'rubber', tag });
    }
    g.tube({ points: [[x - 0.14, y + 0.04, z + 0.35], [x + 0.14, y + 0.04, z + 0.35]], r: 0.011, seg: 4, material: 'gunmetal', tag });
    box(g, [x - 0.05, y - 0.04, z + 0.18], [x + 0.05, y - 0.005, z + 0.24], 'steel', tag);

    // Top dovetail optic rail atop the drive motor (transport-cockpit.js perches its 1P reflex ring sight cleanly above it!).
    box(g, [x - 0.024, y + 0.148, z - 0.20], [x + 0.024, y + 0.166, z - 0.04], 'gunmetal', tag);
    box(g, [x - 0.018, y + 0.166, z - 0.08], [x + 0.018, y + 0.180, z - 0.05], 'steel', tag);

    gun.userData.priority = { [tag]: 55 };

    // Dedicated spinning 6-barrel cluster (`spinNode` child of `pitchNode`, rotates around local Z!).
    // Breech at z - 0.28 + length 0.72 => barrel tips land at z - 1.00 = exact `mount.muzzle`!
    const barrels = new VoxelPart(`transport-${mountId}-barrels`, { pivot: mount.pivot, grid: [x - 0.1, y - 0.1, z] });
    const b = barrels.rounds;
    const barrelLen = mount.muzzle - 0.28;
    rotaryBarrelBundle(b, [x, y, z - 0.28], {
      length: barrelLen, bundleRadius: 0.046, barrelRadius: 0.014, barrels: 6, clamps: 2,
      seg: 6, material: 'gunmetal', clampMaterial: 'dark', tag,
    });
    b.lathe({
      at: [x, y, z - 0.28], axis: 'z', dir: -1, seg: 10, tag, material: 'steel',
      profile: [[0, 0], [0, 0.072], [0.035, 0.072], [0.035, 0]],
    });
    b.lathe({
      at: [x, y, z - mount.muzzle + 0.06], axis: 'z', dir: -1, seg: 10, tag, material: 'dark',
      profile: [[0, 0], [0, 0.068], [0.042, 0.068], [0.042, 0]],
    });
    barrels.userData.priority = { [tag]: 55 };

    guns[mountId] = { swivel: null, gun, barrels };
  }
  return guns;
}
