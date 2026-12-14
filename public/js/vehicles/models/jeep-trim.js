// Tank-grade close-up trim, chassis/suspension, 3D interior, stowage and
// weapon assemblies for the Jeep (`jeep`) and AT Jeep (`jeep_at`).
// Every piece merges into its parent VoxelPart's RoundSet (zero extra draw
// calls) and carries its parent fragment tag so wrecks drop break-away trim
// cleanly without floating geometry.
import { barrel, whip } from './round-parts.js';
import { JEEP_WHEEL } from '../jeep-cockpit.js';
import { JEEP_WHEELS, JEEP_WHEEL_RADIUS } from './jeep-wheels.js';

const TAU = Math.PI * 2;

function box(set, min, max, material, tag = null) {
  set.box({ min, max, material, bevel: 0, tag });
}

function pair(side, lo, hi) {
  return side < 0 ? [-hi, -lo] : [lo, hi];
}

/**
 * Undercarriage, axles, differentials, leaf springs, coilover shocks,
 * steering linkages, inboard brake discs/calipers, skid plate, front bullbar
 * + winch + hazard tow shackles, side steps, wheel-well liners, rear fender
 * flares, mudflaps, muffler/exhaust and rear bumperettes + tow hitch.
 */
export function dressChassis(hull, detailed) {
  const s = hull.rounds;

  // --- Front bumper fascia, winch spool, tubular bullbar, skid plate & tow shackles ---
  box(s, [-1.02, 0.57, -2.21], [1.02, 0.61, -2.01], 'gunmetal');
  box(s, [-1.02, 0.39, -2.21], [1.02, 0.43, -2.01], 'gunmetal');
  // Center front winch assembly recessed on the bumper face (z >= -2.38).
  box(s, [-0.28, 0.43, -2.34], [0.28, 0.47, -2.18], 'gunmetal');
  box(s, [-0.27, 0.46, -2.32], [-0.15, 0.61, -2.19], 'dark');
  box(s, [0.15, 0.46, -2.32], [0.27, 0.61, -2.19], 'dark');
  s.lathe({
    at: [-0.15, 0.535, -2.26], axis: 'x', seg: 8, material: 'steel',
    profile: [
      [0, 0], [0, 0.068, 0.9, 'gunmetal'], [0.028, 0.068, 1, 'steel'],
      [0.032, 0.058, 0.9, 'steel'], [0.15, 0.060, 0.95, 'steel'],
      [0.268, 0.058, 0.9, 'steel'], [0.272, 0.068, 1, 'gunmetal'],
      [0.30, 0.068, 0.9, 'gunmetal'], [0.30, 0],
    ],
  });
  // Roller fairlead & bright yellow winch tow hook.
  box(s, [-0.13, 0.47, -2.37], [0.13, 0.59, -2.33], 'gunmetal');
  box(s, [-0.09, 0.495, -2.378], [0.09, 0.565, -2.335], 'exhaust');
  s.tube({ points: [[-0.03, 0.53, -2.36], [0, 0.485, -2.41], [0.04, 0.53, -2.38]], r: 0.015, seg: 4, caps: false, material: 'hazard' });

  // Heavy tubular tactical bullbar / brush guard protecting grille & headlamps (drab matches camo at range).
  s.tube({
    points: [[-0.44, 0.58, -2.24], [-0.44, 0.98, -2.24], [-0.36, 1.07, -2.18], [0.36, 1.07, -2.18], [0.44, 0.98, -2.24], [0.44, 0.58, -2.24]],
    r: 0.030, seg: 5, caps: false, material: 'drab',
  });
  s.tube({ points: [[-0.44, 0.80, -2.24], [0.44, 0.80, -2.24]], r: 0.020, seg: 5, caps: false, material: 'drab' });
  for (const side of [-1, 1]) {
    // Headlamp guard loops sweeping cleanly around each front headlamp.
    s.tube({
      points: [[side * 0.44, 0.98, -2.24], [side * 0.87, 0.98, -2.16], [side * 0.93, 0.72, -2.14], [side * 0.93, 0.58, -2.14]],
      r: 0.022, seg: 5, caps: false, material: 'drab',
    });
    s.tube({ points: [[side * 0.44, 0.76, -2.24], [side * 0.92, 0.76, -2.15]], r: 0.015, seg: 4, caps: false, material: 'gunmetal' });
    // Heavy bolted recovery clevis brackets + Tank-style yellow hazard tow shackles.
    const x = side * 0.62;
    box(s, [x - 0.055, 0.43, -2.27], [x + 0.055, 0.56, -2.19], 'dark');
    s.tube({
      points: [[x - 0.04, 0.52, -2.26], [x - 0.04, 0.44, -2.37], [x + 0.04, 0.44, -2.37], [x + 0.04, 0.52, -2.26]],
      r: 0.019, seg: 4, caps: false, material: 'hazard',
    });
  }

  // Angled armored front steel skid plate sloping from bumper under the front axle.
  s.prism({
    axis: 'x',
    polygon: [[0.42, -2.20], [0.42, -2.11], [0.31, -1.48], [0.26, -1.48], [0.35, -2.20]],
    range: [-0.46, 0.46],
    material: 'steel',
  });
  for (const x of [-0.28, 0.28]) {
    box(s, [x - 0.025, 0.28, -2.12], [x + 0.025, 0.34, -1.56], 'gunmetal');
  }

  // --- Solid beam axles, cast-iron differentials, transfer case & driveshafts ---
  const frontZ = JEEP_WHEELS[0].z;
  const rearZ = JEEP_WHEELS[2].z;
  const axleY = JEEP_WHEEL_RADIUS + 0.02;
  s.tube({ points: [[-0.76, axleY, frontZ], [0.76, axleY, frontZ]], r: 0.046, seg: 6, caps: false, material: 'gunmetal' });
  s.tube({ points: [[-0.76, axleY, rearZ], [0.76, axleY, rearZ]], r: 0.048, seg: 6, caps: false, material: 'gunmetal' });
  // Offset cast-iron differential pumpkins with bolted steel inspection covers.
  box(s, [0.05, axleY - 0.11, frontZ - 0.11], [0.27, axleY + 0.11, frontZ + 0.11], 'dark');
  s.disc({ at: [0.16, axleY, frontZ - 0.114], normal: [0, 0, -1], r: 0.08, seg: 6, material: 'steel' });
  box(s, [-0.22, axleY - 0.12, rearZ - 0.12], [0.02, axleY + 0.12, rearZ + 0.12], 'dark');
  s.disc({ at: [-0.10, axleY, rearZ + 0.124], normal: [0, 0, 1], r: 0.085, seg: 6, material: 'steel' });
  // Central transfer case + front & rear driveshafts + front steering linkages.
  box(s, [-0.18, 0.36, -0.26], [0.18, 0.56, 0.24], 'dark');
  s.tube({ points: [[0.08, 0.46, -0.24], [0.16, axleY, frontZ + 0.09]], r: 0.028, seg: 5, caps: false, material: 'gunmetal' });
  s.tube({ points: [[-0.04, 0.46, 0.20], [-0.10, axleY, rearZ - 0.10]], r: 0.030, seg: 5, caps: false, material: 'gunmetal' });
  s.tube({ points: [[-0.72, axleY - 0.05, frontZ + 0.14], [0.72, axleY - 0.05, frontZ + 0.14]], r: 0.018, seg: 4, caps: false, material: 'steel' });
  s.tube({ points: [[-0.48, 0.56, frontZ - 0.16], [0.58, axleY - 0.04, frontZ + 0.14]], r: 0.015, seg: 4, caps: false, material: 'steel' });

  // --- Leaf springs, yellow coilover shocks, inboard brake discs & calipers ---
  for (const side of [-1, 1]) {
    const [sx0, sx1] = pair(side, 0.54, 0.62);
    for (const az of [frontZ, rearZ]) {
      // Multi-leaf arched steel spring pack (two convex halves) + axle U-bolt saddle.
      s.prism({
        axis: 'x',
        polygon: [[0.56, az - 0.42], [0.59, az - 0.42], [0.46, az], [0.42, az]],
        range: [sx0, sx1],
        material: 'dark',
      });
      s.prism({
        axis: 'x',
        polygon: [[0.42, az], [0.46, az], [0.59, az + 0.42], [0.56, az + 0.42]],
        range: [sx0, sx1],
        material: 'dark',
      });
      box(s, [sx0 - 0.01, axleY - 0.055, az - 0.055], [sx1 + 0.01, axleY + 0.055, az + 0.055], 'gunmetal');
      // Hydraulic coilover shock absorber (gunmetal damper body + steel chrome rod + hazard collar).
      const topZ = az + (az < 0 ? 0.15 : -0.15);
      const botX = side * 0.68;
      const topX = side * 0.56;
      s.tube({ points: [[botX, axleY + 0.02, az], [topX, 0.84, topZ]], r: 0.015, seg: 4, caps: false, material: 'steel' });
      s.tube({ points: [[botX, axleY + 0.03, az], [(botX + topX) * 0.45, 0.72, (az + topZ) * 0.48]], r: 0.035, seg: 5, caps: false, material: 'gunmetal' });
      // Stationary inboard brake rotor & cast-iron brake caliper on axle knuckle (|x| = 0.73).
      const bx = side * 0.725;
      s.disc({ at: [bx + side * 0.016, axleY, az], normal: [side, 0, 0], r: 0.165, inner: 0.06, seg: 8, material: 'steel' });
      box(s, [bx - 0.028, axleY + 0.06, az + 0.05], [bx + 0.028, axleY + 0.175, az + 0.165], 'gunmetal');
    }

    // --- Wheel-well shadow boxes (zero daylight leaks behind tyres, Tank rule #1) ---
    const [wx0, wx1] = pair(side, 0.58, 0.78);
    box(s, [wx0, 0.62, -1.76], [wx1, 0.98, -0.62], 'dark');
    box(s, [wx0, 0.62, 0.62], [wx1, 1.00, 1.80], 'dark');

    // --- Front & rear angled rubber mudflaps with steel mounting strips ---
    const [mx0, mx1] = pair(side, 0.76, 1.15);
    s.prism({
      axis: 'x',
      polygon: [[0.58, -0.64], [0.58, -0.60], [0.24, -0.56], [0.24, -0.59]],
      range: [mx0, mx1],
      material: 'rubber',
    });
    box(s, [mx0, 0.54, -0.65], [mx1, 0.59, -0.59], 'steel');
    s.prism({
      axis: 'x',
      polygon: [[0.64, 1.72], [0.64, 1.76], [0.24, 1.82], [0.24, 1.78]],
      range: [mx0, mx1],
      material: 'rubber',
    });
    box(s, [mx0, 0.60, 1.71], [mx1, 0.65, 1.77], 'steel');

    // --- Upgraded side steps / tubular rock sliders (y <= 0.80, zero overlap with side recog plate!) ---
    const [rx0, rx1] = pair(side, 1.01, 1.18);
    s.tube({ points: [[side * 1.19, 0.63, -0.57], [side * 1.19, 0.63, 0.57]], r: 0.026, seg: 5, caps: false, material: 'gunmetal' });
    for (const z of [-0.42, 0.42]) {
      s.tube({ points: [[side * 0.60, 0.50, z], [side * 1.18, 0.63, z]], r: 0.020, seg: 4, caps: false, material: 'dark' });
    }
    if (detailed) {
      for (let i = 0; i < 4; i++) {
        const z = -0.46 + i * 0.28;
        box(s, [rx0, 0.785, z], [rx1, 0.800, z + 0.09], 'steel');
      }
    }

    // --- Molded rear wheel-arch rubber fender flare lip (strictly y <= 0.998 so side roundel stays 100% clear!) ---
    const rearTag = side < 0 ? 'fender-rear-left' : 'fender-rear-right';
    const [fx0, fx1] = pair(side, 1.17, 1.225);
    box(s, [fx0, 0.945, 0.64], [fx1, 0.998, 1.68], 'rubber', rearTag);
    s.prism({
      axis: 'x',
      polygon: [[0.945, 0.64], [0.998, 0.64], [0.76, 0.58], [0.72, 0.64]],
      range: [fx0, fx1],
      material: 'rubber',
      tag: rearTag,
    });
    s.prism({
      axis: 'x',
      polygon: [[0.945, 1.68], [0.998, 1.68], [0.76, 1.76], [0.72, 1.70]],
      range: [fx0, fx1],
      material: 'rubber',
      tag: rearTag,
    });

    // --- Rear steel step bumperettes & rear yellow recovery shackles (z <= 2.19) ---
    const [bx0, bx1] = pair(side, 0.72, 1.16);
    box(s, [bx0, 0.56, 1.94], [bx1, 0.76, 2.10], 'dark');
    box(s, [bx0, 0.74, 1.95], [bx1, 0.78, 2.11], 'drab');
    const rx = side * 0.88;
    s.tube({
      points: [[rx - 0.035, 0.66, 2.09], [rx - 0.035, 0.61, 2.19], [rx + 0.035, 0.61, 2.19], [rx + 0.035, 0.66, 2.09]],
      r: 0.017, seg: 4, caps: false, material: 'hazard',
    });
  }

  // Center rear pintle tow hitch on the rear crossmember.
  box(s, [-0.14, 0.44, 1.97], [0.14, 0.62, 2.04], 'gunmetal');
  s.tube({ points: [[0, 0.58, 2.03], [0, 0.57, 2.12], [0, 0.49, 2.12], [0, 0.48, 2.03]], r: 0.018, seg: 4, caps: false, material: 'steel' });

  // --- Full exhaust system: cylindrical muffler, hanger straps & bevelled tailpipe ---
  s.lathe({
    at: [0.56, 0.43, 0.44], axis: 'z', seg: 8, material: 'gunmetal',
    profile: [[0, 0], [0, 0.086, 0.9], [0.76, 0.086, 0.9], [0.76, 0]],
  });
  for (const z of [0.58, 1.04]) box(s, [0.465, 0.34, z - 0.02], [0.655, 0.52, z + 0.02], 'dark');
  s.tube({ points: [[0.56, 0.43, 0.44], [0.46, 0.46, -0.35]], r: 0.030, seg: 5, caps: false, material: 'gunmetal' });
  s.tube({ points: [[0.56, 0.43, 1.20], [0.72, 0.50, 1.56], [0.72, 0.50, 2.08]], r: 0.040, seg: 6, caps: false, material: 'gunmetal' });
  s.lathe({
    at: [0.72, 0.50, 2.08], axis: 'z', seg: 6, material: 'steel',
    profile: [[-0.05, 0, 0.8, 'steel'], [-0.05, 0.048, 1], [0.02, 0.048, 1], [0.02, 0.035, 0.8, 'exhaust'], [-0.03, 0.035, 0.5, 'exhaust'], [-0.03, 0, 0.5, 'exhaust']],
  });
}

/**
 * Bonnet & front fenders: 7-slot radiator grille, recessed headlamps with
 * armored brow visors, amber marker lamps, flush louvered side hood vents,
 * hood latches, and swept front fenders with rubber outer arch flares.
 * Never overlaps the bonnet top recog plate (x -0.8..0.8, z -1.8..-0.6, y 1.4).
 */
export function dressBonnet(bonnet, detailed) {
  const s = bonnet.rounds;
  const tag = 'hood';

  // --- Framed 7-slot Jeep radiator grille ---
  box(s, [-0.45, 0.99, -1.99], [0.45, 1.04, -1.85], 'gunmetal', tag);
  box(s, [-0.45, 0.57, -1.99], [0.45, 0.62, -1.85], 'gunmetal', tag);
  for (const side of [-1, 1]) {
    box(s, [side * 0.43 - 0.025, 0.58, -1.99], [side * 0.43 + 0.025, 1.03, -1.85], 'gunmetal', tag);
  }
  for (let i = 0; i < 7; i++) {
    const x = -0.36 + i * 0.12;
    box(s, [x - 0.018, 0.61, -1.97], [x + 0.018, 1.00, -1.86], 'gunmetal', tag);
  }
  // Horizontal radiator core ribs behind the vertical grille slats.
  for (const y of [0.72, 0.88]) {
    box(s, [-0.42, y - 0.012, -1.87], [0.42, y + 0.012, -1.82], 'exhaust', tag);
  }

  for (const side of [-1, 1]) {
    const fTag = side < 0 ? 'fender-front-left' : 'fender-front-right';

    // --- Recessed headlamp bucket with bright lens & armored top brow visor ---
    const hx = side * 0.69, hy = 0.90, hz = -1.90;
    s.lathe({
      at: [hx, hy, hz], axis: 'z', dir: -1, seg: 10, material: 'dark', tag,
      profile: [
        [0, 0, 0.6, 'dark'], [0, 0.105, 0.7, 'dark'], [0.15, 0.108, 1, 'steel'],
        [0.185, 0.098, 1, 'steel'], [0.185, 0.084, 1, 'head'], [0.212, 0, 1, 'head'],
      ],
    });
    // Armored upper brow visor hugging the headlamp bezel cleanly.
    box(s, [hx - 0.092, hy + 0.094, hz - 0.204], [hx + 0.092, hy + 0.116, hz - 0.12], 'drab', tag);
    // Amber blackout / turn-signal marker lamp below-outboard of the headlamp.
    box(s, [side * 0.84 - 0.055, 0.72, -2.01], [side * 0.84 + 0.055, 0.80, -1.94], 'dark', tag);
    box(s, [side * 0.84 - 0.042, 0.735, -2.022], [side * 0.84 + 0.042, 0.785, -1.98], 'hazard', tag);

    // --- Flush louvered side cooling vents & hood hold-down latches ---
    const [vx0, vx1] = pair(side, 0.76, 0.812);
    box(s, [vx0, 1.00, -1.56], [vx1, 1.21, -0.90], 'exhaust', tag);
    for (let i = 0; i < 5; i++) {
      const z = -1.52 + i * 0.125;
      s.prism({
        axis: 'x',
        polygon: [[1.02, z], [1.19, z + 0.032], [1.19, z + 0.068], [1.02, z + 0.036]],
        range: pair(side, 0.78, 0.822),
        material: 'drab',
        tag,
      });
    }
    // Hood hold-down toggle latch tucked neatly on the front hood cheek.
    const [lx0, lx1] = pair(side, 0.76, 0.832);
    box(s, [lx0, 1.06, -1.78], [lx1, 1.18, -1.70], 'dark', tag);
    box(s, [lx0, 1.13, -1.77], [lx1, 1.17, -1.71], 'steel', tag);

    // --- Swept front fender arch + slim rubber outer edge trim + amber side marker ---
    const x = side * 1.0;
    s.sweep({
      points: [[x, 0.8, -1.99], [x, 1.13, -1.72], [x, 1.13, -0.8], [x, 0.8, -0.6]],
      w: 0.4, h: 0.12, r: 0.03, bend: 0.14, across: [1, 0, 0], segs: 1, material: 'paint', tag: fTag,
    });
    // Slim dark rubber fender flare bead along the lower outer rim (preserves green/sand fender read at range!).
    const [fx0, fx1] = pair(side, 1.185, 1.225);
    s.prism({
      axis: 'x',
      polygon: [[0.78, -2.01], [1.12, -1.74], [1.12, -1.69], [0.81, -1.95]],
      range: [fx0, fx1],
      material: 'rubber',
      tag: fTag,
    });
    box(s, [fx0, 1.075, -1.74], [fx1, 1.125, -0.78], 'rubber', fTag);
    s.prism({
      axis: 'x',
      polygon: [[1.12, -0.78], [0.80, -0.58], [0.76, -0.63], [1.08, -0.82]],
      range: [fx0, fx1],
      material: 'rubber',
      tag: fTag,
    });
    // Small amber side-marker lamp on front fender edge.
    const [mx0, mx1] = pair(side, 1.18, 1.228);
    box(s, [mx0, 0.90, -1.87], [mx1, 0.96, -1.77], 'hazard', fTag);
    if (detailed) {
      for (const z of [-1.62, -1.26, -0.90]) {
        s.disc({ at: [side * 1.12, 1.193, z], normal: [0, 1, 0], r: 0.018, seg: 6, material: 'steel', tag: fTag });
      }
    }
  }
}

/**
 * Exterior body hardware, tailgate, armored tail lamps, strapped jerrycan,
 * tactical radio pack, rear cargo ammo crates (or AT TOW rack) and pintle
 * pedestal base with tripod gussets.
 */
export function dressBody(hull, detailed, type) {
  const s = hull.rounds;

  // --- Strapped military Jerrycan in steel rear cradle (tagged 'jerrycan') ---
  {
    const tag = 'jerrycan';
    box(s, [-0.61, 0.80, 2.00], [-0.21, 1.33, 2.20], 'canvas', tag);
    // Stamped X-reinforcement cross on the rear face.
    s.prism({ axis: 'z', polygon: [[-0.56, 0.92], [-0.53, 0.89], [-0.26, 1.20], [-0.29, 1.23]], range: [2.195, 2.212], material: 'dark', tag });
    s.prism({ axis: 'z', polygon: [[-0.29, 0.89], [-0.26, 0.92], [-0.53, 1.23], [-0.56, 1.20]], range: [2.195, 2.212], material: 'dark', tag });
    // Triple-bar military handle + angled steel filler spout & cap.
    s.tube({ points: [[-0.54, 1.33, 2.10], [-0.54, 1.40, 2.10], [-0.30, 1.40, 2.10], [-0.30, 1.33, 2.10]], r: 0.013, seg: 4, caps: false, material: 'dark', tag });
    box(s, [-0.43, 1.33, 2.09], [-0.41, 1.40, 2.11], 'dark', tag);
    s.tube({ points: [[-0.28, 1.32, 2.10], [-0.24, 1.39, 2.13]], r: 0.022, seg: 5, material: 'gunmetal', tag });
    s.disc({ at: [-0.24, 1.395, 2.135], normal: [0.3, 0.9, 0.3], r: 0.024, seg: 6, material: 'steel', tag });
    // Steel cradle tray & dark retention strap with steel buckle.
    box(s, [-0.63, 0.78, 1.99], [-0.19, 0.86, 2.215], 'gunmetal', tag);
    box(s, [-0.435, 0.79, 2.00], [-0.385, 1.35, 2.222], 'dark', tag);
    box(s, [-0.45, 1.03, 2.215], [-0.37, 1.09, 2.235], 'steel', tag);
  }

  // --- Tailgate hinges, latch, reinforcement rail & stencil plate (tagged 'tailgate') ---
  {
    const tag = 'tailgate';
    box(s, [-0.79, 0.62, 1.99], [0.79, 0.67, 2.025], 'gunmetal', tag);
    box(s, [-0.79, 1.36, 1.99], [0.79, 1.405, 2.025], 'dark', tag);
    for (const x of [-0.74, 0.74]) {
      for (const y of [0.76, 1.24]) {
        box(s, [x - 0.045, y - 0.03, 1.99], [x + 0.045, y + 0.03, 2.035], 'gunmetal', tag);
        if (detailed) s.disc({ at: [x, y, 2.038], normal: [0, 0, 1], r: 0.014, seg: 6, material: 'steel', tag });
      }
    }
    box(s, [-0.15, 1.22, 1.995], [-0.03, 1.31, 2.025], 'dark', tag);
    box(s, [-0.14, 1.255, 2.02], [-0.04, 1.28, 2.04], 'steel', tag);
    box(s, [-0.15, 0.84, 1.995], [0.02, 0.96, 2.015], 'dark', tag);
    box(s, [-0.13, 0.87, 2.012], [-0.01, 0.93, 2.020], 'stripe', tag);
  }

  // --- Armored rear tail-lamp guards, half-door hinges & handles ---
  for (const side of [-1, 1]) {
    const rearTag = side < 0 ? 'fender-rear-left' : 'fender-rear-right';
    const [tx0, tx1] = pair(side, 0.99, 1.205);
    box(s, [tx0, 1.185, 1.99], [tx1, 1.215, 2.035], 'dark', rearTag);
    box(s, [tx0, 0.985, 1.99], [tx1, 1.015, 2.035], 'dark', rearTag);
    box(s, [tx0, 1.088, 2.01], [tx1, 1.112, 2.035], 'gunmetal', rearTag);
    const [ax0, ax1] = pair(side, 0.91, 0.99);
    box(s, [ax0, 1.04, 1.99], [ax1, 1.16, 2.025], 'dark', rearTag);
    box(s, [ax0 + 0.012, 1.06, 2.018], [ax1 - 0.012, 1.14, 2.032], 'hazard', rearTag);

    // Subtle front door hinge pins on cowl seam & latch on upper rubber rail (zero overlap with side recog!).
    for (const y of [0.84, 1.08]) {
      const [px0, px1] = pair(side, 0.992, 1.018);
      box(s, [px0, y - 0.032, -0.618], [px1, y + 0.032, -0.594], 'gunmetal');
    }
    const [hx0, hx1] = pair(side, 0.99, 1.022);
    box(s, [hx0, 1.202, 0.40], [hx1, 1.242, 0.54], 'gunmetal');
  }

  // --- Tactical PRC radio pack in right rear bed (x 0.40..0.78, z 1.38..1.78) ---
  box(s, [0.40, 0.80, 1.38], [0.78, 1.22, 1.78], 'dark');
  box(s, [0.42, 1.18, 1.37], [0.76, 1.24, 1.76], 'gunmetal');
  box(s, [0.45, 1.06, 1.365], [0.60, 1.15, 1.385], 'dark');
  box(s, [0.47, 1.08, 1.360], [0.58, 1.13, 1.370], 'screen');
  for (const x of [0.65, 0.72]) box(s, [x - 0.02, 1.09, 1.355], [x + 0.02, 1.13, 1.385], 'dark');
  s.tube({ points: [[0.44, 1.23, 1.44], [0.44, 1.28, 1.44], [0.44, 1.28, 1.72], [0.44, 1.23, 1.72]], r: 0.011, seg: 4, caps: false, material: 'dark' });
  s.tube({ points: [[0.76, 1.18, 1.72], [0.88, 1.34, 1.86]], r: 0.011, seg: 4, caps: false, material: 'rubber' });

  // --- Bed stowage: .50-cal ammo crates + canvas pack (jeep) OR spare TOW rack (jeep_at) ---
  if (type === 'jeep_at') {
    dressAtRack(s);
  } else {
    box(s, [0.42, 0.80, 0.54], [0.78, 1.02, 0.94], 'drab');
    box(s, [0.41, 0.99, 0.53], [0.79, 1.04, 0.95], 'gunmetal');
    box(s, [0.42, 0.88, 0.532], [0.78, 0.93, 0.542], 'hazard');
    box(s, [0.46, 1.04, 0.58], [0.74, 1.20, 0.90], 'drab');
    box(s, [0.45, 1.18, 0.57], [0.75, 1.22, 0.91], 'gunmetal');
    // Strapped tactical canvas gear bag behind ammo cans.
    box(s, [0.42, 0.80, 0.98], [0.78, 1.12, 1.34], 'canvas');
    for (const z of [1.08, 1.24]) {
      box(s, [0.41, 0.81, z - 0.022], [0.79, 1.135, z + 0.022], 'dark');
      if (detailed) box(s, [0.40, 0.96, z - 0.028], [0.42, 1.02, z + 0.028], 'steel');
    }
  }

  // --- Gunner non-slip deck plate & tripod-braced pintle pedestal ---
  box(s, [-0.24, 0.80, 0.78], [0.24, 0.85, 1.42], 'dark');
  if (detailed) {
    for (const z of [0.90, 1.10, 1.30]) box(s, [-0.20, 0.85, z], [0.20, 0.862, z + 0.032], 'gunmetal');
  }
  const px = 0, pz = 0.75;
  s.lathe({
    at: [px, 0.80, pz], axis: 'y', seg: 10, material: 'gunmetal',
    profile: [
      [0, 0], [0, 0.21, 0.85], [0.06, 0.21, 1], [0.10, 0.11, 0.9, 'dark'],
      [0.24, 0.068, 1, 'gunmetal'], [1.06, 0.068, 1], [1.10, 0.085, 1, 'dark'], [1.10, 0],
    ],
  });
  // Three diagonal steel tripod brace struts anchoring the pintle column to the bed.
  for (const [tx, tz] of [[-0.24, pz - 0.20], [0.24, pz - 0.20], [0, pz + 0.22]]) {
    s.tube({ points: [[tx, 0.84, tz], [px, 1.38, pz]], r: 0.020, seg: 4, caps: false, material: 'gunmetal' });
  }
  if (detailed) {
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6;
      s.disc({ at: [px + 0.175 * Math.cos(a), 0.864, pz + 0.175 * Math.sin(a)], normal: [0, 1, 0], r: 0.015, seg: 6, material: 'steel' });
    }
  }
}

/** Spare TOW missile canister tube rack in the AT jeep cargo bed. */
function dressAtRack(s) {
  box(s, [0.40, 0.80, 0.42], [0.79, 0.86, 1.36], 'dark');
  for (const z of [0.56, 1.22]) {
    box(s, [0.40, 0.85, z - 0.03], [0.79, 1.00, z + 0.03], 'gunmetal');
    box(s, [0.40, 0.99, z - 0.026], [0.79, 1.19, z + 0.026], 'dark');
  }
  for (const x of [0.50, 0.69]) {
    s.lathe({
      at: [x, 1.09, 1.36], axis: 'z', dir: -1, seg: 8, material: 'drab',
      profile: [
        [0, 0, 0.8, 'gunmetal'], [0, 0.090, 1, 'gunmetal'], [0.06, 0.082, 1, 'drab'],
        [0.68, 0.082, 1, 'hazard'], [0.76, 0.082, 1, 'drab'],
        [0.86, 0.090, 1, 'gunmetal'], [0.92, 0.088, 1, 'gunmetal'], [0.93, 0, 1, 'gunmetal'],
      ],
    });
  }
}

/**
 * Detailed 3D interior/cockpit mesh:
 * - On `hull` (stays visible in 1P, strictly clear of jeep-cockpit.js dash & eyes):
 *   contoured bucket seats with side bolsters & tubular frames, center console,
 *   gear shifter, 4WD transfer lever, handbrake, floor pedals & fire extinguisher.
 * - On `frame` (untagged so it stays on wrecks, auto-hidden in 1P via
 *   firstPersonHidden so jeep-cockpit.js renders its own live gauges with zero
 *   z-fighting!): sculpted dashboard, instrument binnacle + dial bezels,
 *   steering column, toggle switches, glovebox & passenger grab handle.
 */
export function dressInterior(hull, frame, seats, detailed) {
  const h = hull.rounds;

  // --- Contoured front bucket seats (strictly within jeep-cockpit.js seat envelope!) ---
  const bucketSeat = (cx, hipY, cz) => {
    const cushionTop = hipY - 0.16; // 0.99 m (jeep-cockpit.js cover sits at 0.995..1.012)
    box(h, [cx - 0.17, 0.80, cz - 0.16], [cx + 0.17, 0.87, cz + 0.24], 'gunmetal');
    box(h, [cx - 0.19, 0.86, cz - 0.19], [cx + 0.19, cushionTop, cz + 0.18], 'seat');
    box(h, [cx - 0.19, cushionTop, cz + 0.19], [cx + 0.19, hipY + 0.42, cz + 0.36], 'seat');
    // Side torso bolsters framing the contoured bucket backrest (two-tone tactical seat).
    for (const side of [-1, 1]) {
      box(h, [cx + side * 0.155 - 0.042, cushionTop + 0.02, cz + 0.14], [cx + side * 0.155 + 0.042, hipY + 0.38, cz + 0.34], 'dark');
    }
    // Contoured headrest bolster at top of seatback (y 1.48..1.58, >0.28m from driver eye).
    h.tube({ points: [[cx - 0.15, hipY + 0.41, cz + 0.28], [cx + 0.15, hipY + 0.41, cz + 0.28]], r: 0.042, seg: 6, material: 'dark' });
  };
  bucketSeat(-0.4, seats.driver[1], 0.0);
  bucketSeat(0.4, seats['front-passenger'][1], 0.0);

  // Sculpted rear-left bench seat (x -0.79..-0.21, stays within jeep-cockpit.js cover).
  const ry = seats['rear-left'][1];
  box(h, [-0.76, 0.80, 1.22], [-0.24, 0.87, 1.62], 'gunmetal');
  box(h, [-0.79, 0.87, 1.20], [-0.21, ry - 0.21, 1.59], 'seat');
  box(h, [-0.79, ry - 0.21, 1.59], [-0.21, ry + 0.36, 1.78], 'seat');
  h.tube({ points: [[-0.75, ry + 0.36, 1.69], [-0.25, ry + 0.36, 1.69]], r: 0.042, seg: 6, material: 'dark' });

  // --- Center transmission tunnel, gear shifter, 4WD lever & parking brake ---
  h.prism({
    axis: 'z',
    polygon: [[-0.14, 0.80], [0.14, 0.80], [0.10, 0.94], [-0.10, 0.94]],
    range: [-0.46, 0.38],
    material: 'dark',
  });
  box(h, [-0.075, 0.93, -0.225], [0.015, 0.985, -0.135], 'rubber');
  h.tube({ points: [[-0.03, 0.96, -0.18], [-0.05, 1.22, -0.10]], r: 0.011, seg: 4, caps: false, material: 'steel' });
  h.sphere({ at: [-0.05, 1.23, -0.10], r: 0.026, seg: 6, rings: 3, material: 'rubber' });
  h.tube({ points: [[0.05, 0.94, -0.12], [0.06, 1.13, -0.07]], r: 0.010, seg: 4, caps: false, material: 'gunmetal' });
  h.tube({ points: [[0.0, 0.93, 0.14], [0.0, 1.07, 0.00]], r: 0.015, seg: 4, material: 'rubber' });

  // --- Driver floor pedals & red fire extinguisher ---
  for (const [px, w] of [[-0.53, 0.042], [-0.41, 0.048], [-0.29, 0.036]]) {
    box(h, [px - w / 2, 0.86, -0.465], [px + w / 2, 0.93, -0.435], 'rubber');
  }
  box(h, [-0.042, 0.84, 0.32], [0.042, 1.04, 0.40], 'marking');
  box(h, [-0.022, 1.04, 0.34], [0.022, 1.09, 0.38], 'gunmetal');

  // --- 3D Dashboard binnacle, gauges & steering column (UNTAGGED on `frame` -> hidden in 1P!) ---
  const f = frame.rounds;
  f.prism({
    axis: 'x',
    polygon: [[1.14, -0.44], [1.38, -0.35], [1.46, -0.46], [1.46, -0.56], [1.14, -0.56]],
    range: [-0.80, 0.80],
    material: 'dark',
  });
  f.tube({ points: [[-0.79, 1.465, -0.46], [0.79, 1.465, -0.46]], r: 0.022, seg: 5, caps: false, material: 'rubber' });
  // Driver instrument binnacle hood & dual crisp flat-ring gauge dials.
  box(f, [-0.57, 1.42, -0.48], [-0.23, 1.54, -0.39], 'gunmetal');
  box(f, [-0.58, 1.525, -0.48], [-0.22, 1.555, -0.36], 'dark');
  for (const [gx, gr] of [[-0.40, 0.048], [-0.50, 0.030]]) {
    f.disc({ at: [gx, 1.475, -0.386], normal: [0, 0, 1], r: gr, inner: gr * 0.78, seg: 8, material: 'steel' });
    f.disc({ at: [gx, 1.475, -0.387], normal: [0, 0, 1], r: gr * 0.78, seg: 8, material: 'dark' });
  }
  f.disc({ at: [-0.31, 1.475, -0.386], normal: [0, 0, 1], r: 0.014, seg: 6, material: 'screen' });
  // Steering column shaft running from JEEP_WHEEL.pivot down into the dash firewall.
  const [wx, wy, wz] = JEEP_WHEEL.pivot;
  f.tube({ points: [[wx, wy, wz], [wx, 1.24, -0.52]], r: 0.028, seg: 6, caps: false, material: 'gunmetal' });
  // Center switch panel + glovebox + passenger grab bar.
  box(f, [-0.14, 1.32, -0.40], [0.16, 1.42, -0.35], 'dark');
  box(f, [0.22, 1.24, -0.40], [0.74, 1.36, -0.35], 'gunmetal');
  if (detailed) {
    f.tube({
      points: [[0.46, 1.39, -0.38], [0.46, 1.39, -0.31], [0.74, 1.39, -0.31], [0.74, 1.39, -0.38]],
      r: 0.015, seg: 4, caps: false, material: 'rubber',
    });
  }
}

/**
 * Windscreen frame with hinges, wipers, wing mirrors, interior rear-view
 * mirror, padded tactical roll-cage with diagonal gusset struts & grab handles,
 * and coiled-spring twin whip antennas.
 */
export function dressFrame(frame, detailed) {
  const fr = frame.rounds;

  // --- Windscreen frame, glass panes, wipers, hinges & mirrors (tagged 'windscreen') ---
  {
    const tag = 'windscreen';
    for (const x of [-0.9, 0.9]) {
      fr.box({ min: [x - 0.1, 1.4, -0.58], max: [x + 0.1, 2.1, -0.42], bevel: 0.025, material: 'paint', tag });
    }
    fr.box({ min: [-1.0, 2.0, -0.58], max: [1.0, 2.2, -0.42], bevel: 0.025, axis: 'x', material: 'paint', tag });
    box(fr, [-0.055, 1.4, -0.55], [0.055, 2.0, -0.45], 'dark', tag);
    box(fr, [-0.82, 1.40, -0.545], [0.82, 1.44, -0.455], 'rubber', tag);
    box(fr, [-0.82, 1.97, -0.545], [0.82, 2.00, -0.455], 'rubber', tag);
    for (const [x0, x1] of [[-0.8, -0.055], [0.055, 0.8]]) {
      box(fr, [x0, 1.43, -0.51], [x1, 1.98, -0.49], 'glass', tag);
      const mid = (x0 + x1) / 2;
      fr.tube({ points: [[mid - 0.24, 1.44, -0.535], [mid + 0.02, 1.56, -0.535]], r: 0.011, seg: 4, caps: false, material: 'gunmetal', tag });
      fr.tube({ points: [[mid - 0.14, 1.51, -0.542], [mid + 0.22, 1.63, -0.542]], r: 0.012, seg: 4, caps: false, material: 'rubber', tag });
    }
    // Interior rear-view mirror hanging from top center header.
    fr.tube({ points: [[0, 2.00, -0.46], [0, 1.90, -0.42]], r: 0.011, seg: 4, caps: false, material: 'dark', tag });
    box(fr, [-0.11, 1.86, -0.44], [0.11, 1.93, -0.40], 'dark', tag);
    box(fr, [-0.095, 1.872, -0.402], [0.095, 1.918, -0.395], 'radome', tag);
    // Lower fold-down hinge brackets & dual-stay side wing mirrors (|x| <= 1.21).
    for (const side of [-1, 1]) {
      const [hx0, hx1] = pair(side, 0.84, 0.99);
      box(fr, [hx0, 1.38, -0.60], [hx1, 1.48, -0.55], 'drab', tag);
      if (detailed) fr.disc({ at: [side * 0.92, 1.43, -0.604], normal: [0, 0, -1], r: 0.018, seg: 6, material: 'steel', tag });
      fr.tube({ points: [[side * 0.99, 1.72, -0.50], [side * 1.11, 1.76, -0.53]], r: 0.013, seg: 4, caps: false, material: 'gunmetal', tag });
      fr.tube({ points: [[side * 0.99, 1.88, -0.50], [side * 1.11, 1.87, -0.53]], r: 0.013, seg: 4, caps: false, material: 'gunmetal', tag });
      box(fr, [side * 1.155 - 0.045, 1.71, -0.56], [side * 1.155 + 0.045, 1.93, -0.51], 'dark', tag);
      box(fr, [side * 1.155 - 0.036, 1.73, -0.515], [side * 1.155 + 0.036, 1.91, -0.505], 'radome', tag);
    }
  }

  // --- Padded roll cage with diagonal gussets, clamps & twin whip antennas ---
  {
    const tag = 'rollbar';
    fr.sweep({
      points: [[-0.9, 1.2, 0.5], [-0.9, 1.95, 0.5], [0.9, 1.95, 0.5], [0.9, 1.2, 0.5]],
      round: true, w: 0.125, h: 0.125, sides: 6, bend: 0.16, material: 'gunmetal', tag,
    });
    // Foam pad sleeve & steel clamp rings along center B-pillar crossbar.
    fr.tube({ points: [[-0.56, 1.95, 0.5], [0.56, 1.95, 0.5]], r: 0.074, seg: 6, material: 'rubber', tag });
    for (const x of [-0.55, 0.55]) box(fr, [x - 0.02, 1.87, 0.42], [x + 0.02, 2.03, 0.58], 'steel', tag);
    for (const side of [-1, 1]) {
      // Longitudinal side rails: keep 0.2 m oval width so top recognition plate projection stays identical!
      fr.sweep({
        points: [[side * 0.9, 2.05, -0.45], [side * 0.9, 1.95, 1.7], [side * 0.9, 1.3, 1.7]],
        w: 0.2, h: 0.13, r: 0.055, bend: 0.16, across: [1, 0, 0], segs: 1, material: 'gunmetal', tag,
      });
      // Sleek padded foam sleeves over front cab side rails.
      box(fr, [side * 0.9 - 0.095, 1.93, -0.18], [side * 0.9 + 0.095, 2.045, 0.26], 'rubber', tag);
      // Diagonal structural roll-cage gusset struts behind the B-pillar hoop.
      fr.tube({
        points: [[side * 0.9, 1.88, 0.52], [side * 0.9, 1.42, 1.22]],
        r: 0.036, seg: 5, caps: false, material: 'gunmetal', tag,
      });
      // Bolted roll-cage mounting footplates.
      box(fr, [side * 0.9 - 0.09, 1.20, 0.42], [side * 0.9 + 0.09, 1.26, 0.58], 'dark', tag);
      box(fr, [side * 0.9 - 0.09, 1.36, 1.62], [side * 0.9 + 0.09, 1.43, 1.78], 'dark', tag);
      // Overhead fabric grab handle loops for front occupants.
      if (detailed) {
        fr.tube({
          points: [[side * 0.85, 1.92, -0.10], [side * 0.81, 1.82, -0.02], [side * 0.85, 1.92, 0.08]],
          r: 0.014, seg: 4, caps: false, material: 'canvas', tag,
        });
      }
      // Twin tactical whip antennas with matching base & spring mount at rear corners.
      whip(fr, [side * 0.9, 1.4, 1.9], 1.5, { tag: 'antenna', lean: [0, 0.12], r: [0.024, 0.010] });
      fr.tube({ points: [[side * 0.9, 1.46, 1.9], [side * 0.9, 1.92, 1.93]], r: [0.044, 0.024], seg: 6, caps: false, material: 'dark', tag: 'antenna' });
    }
  }
}

/**
 * Steering wheel strictly centred on `JEEP_WHEEL.pivot` (verified to < 1e-6 m
 * in conquest-jeep-model-test.mjs): contoured rim, three gunmetal spokes,
 * central horn boss and symmetric faces all inside the rim's bounding box.
 */
export function dressSteeringWheel(steering, detailed) {
  const [sx, sy, sz] = JEEP_WHEEL.pivot;
  const g = steering.rounds;
  g.torus({ at: [sx, sy, sz], axis: 'z', R: 0.18, r: 0.022, seg: 12, tube: 5, material: 'rubber' });
  for (const a of [0, Math.PI, Math.PI * 1.5]) {
    g.tube({
      points: [[sx, sy, sz], [sx + Math.cos(a) * 0.172, sy + Math.sin(a) * 0.172, sz]],
      r: 0.015, seg: 4, caps: false, material: 'gunmetal',
    });
  }
  g.lathe({
    at: [sx, sy, sz], axis: 'z', dir: -1, seg: 8, material: 'gunmetal',
    profile: [[-0.022, 0], [-0.022, 0.048], [0.022, 0.048], [0.022, 0]],
  });
  if (detailed) {
    g.disc({ at: [sx, sy, sz + 0.022], normal: [0, 0, 1], r: 0.028, seg: 6, material: 'dark' });
    g.disc({ at: [sx, sy, sz - 0.022], normal: [0, 0, -1], r: 0.028, seg: 6, material: 'dark' });
  }
}

/**
 * Pintle swivel ring & yoke (yaw part): bolted azimuth turntable ring,
 * trunnion yoke cheeks, trunnion pin and traverse lock lever.
 */
export function dressSwivel(swivel, detailed, pintle) {
  const [px, , pz] = pintle.pivot;
  const s = swivel.rounds;
  const tag = 'pintle';
  s.lathe({
    at: [px, 1.9, pz], axis: 'y', seg: 12, tag, material: 'gunmetal',
    profile: [
      [0, 0, 0.8], [0, 0.29], [0.025, 0.31, 1, 'dark'], [0.068, 0.31, 1, 'dark'],
      [0.08, 0.28, 1, 'gunmetal'], [0.08, 0.075], [0.22, 0.075], [0.22, 0],
    ],
  });
  for (const side of [-1, 1]) {
    box(s, [px + side * 0.095 - 0.02, 2.04, pz - 0.055], [px + side * 0.095 + 0.02, 2.18, pz + 0.055], 'gunmetal', tag);
  }
  s.tube({ points: [[px - 0.135, 2.15, pz], [px + 0.135, 2.15, pz]], r: 0.018, seg: 5, material: 'steel', tag });
  s.tube({ points: [[px + 0.16, 1.95, pz + 0.12], [px + 0.26, 2.00, pz + 0.20]], r: 0.012, seg: 4, caps: false, material: 'steel', tag });
  s.sphere({ at: [px + 0.26, 2.00, pz + 0.20], r: 0.025, seg: 6, rings: 3, material: 'rubber', tag });
  if (detailed) {
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6;
      s.disc({ at: [px + 0.22 * Math.cos(a), 1.982, pz + 0.22 * Math.sin(a)], normal: [0, 1, 0], r: 0.015, seg: 6, material: 'steel', tag });
    }
  }
}

/**
 * Hyper-detailed .50-cal M2 Pintle HMG (pitch part on `jeep`):
 * perforated barrel cooling jacket, quick-change carry handle, slotted flash
 * hider ending at exact muzzle anchor, detailed receiver + top feed cover +
 * charging handle + sights, spade grips + butterfly trigger, ammo box +
 * gleaming brass cartridge belt feed, and riveted angled armored gun shield
 * with framed vision slit, pressed front ribs and rear diagonal struts.
 */
export function dressHmg(hmg, detailed, pintle) {
  const [px, py, pz] = pintle.pivot;
  const g = hmg.rounds;
  const tag = 'pintle';

  // --- M2 Receiver, hinged top feed cover, charging handle & iron sights ---
  box(g, [px - 0.075, py - 0.085, pz - 0.40], [px + 0.075, py + 0.075, pz + 0.21], 'dark', tag);
  box(g, [px - 0.068, py + 0.075, pz - 0.24], [px + 0.068, py + 0.135, pz + 0.16], 'gunmetal', tag);
  box(g, [px - 0.036, py + 0.135, pz + 0.04], [px + 0.036, py + 0.155, pz + 0.09], 'dark', tag);
  for (const side of [-1, 1]) {
    box(g, [px + side * 0.028 - 0.008, py + 0.15, pz + 0.05], [px + side * 0.028 + 0.008, py + 0.20, pz + 0.08], 'dark', tag);
  }
  box(g, [px - 0.010, py + 0.03, pz - pintle.muzzle + 0.10], [px + 0.010, py + 0.105, pz - pintle.muzzle + 0.14], 'dark', tag);
  // Right-side steel charging handle rod & grip knob.
  g.tube({ points: [[px + 0.07, py, pz + 0.02], [px + 0.14, py, pz + 0.02]], r: 0.012, seg: 4, caps: false, material: 'steel', tag });
  g.tube({ points: [[px + 0.14, py - 0.03, pz + 0.02], [px + 0.14, py + 0.03, pz + 0.02]], r: 0.016, seg: 5, material: 'rubber', tag });

  // --- Perforated cooling jacket, heavy barrel & slotted flash hider ---
  const L = pintle.muzzle - 0.38;
  barrel(g, [px, py, pz - 0.38], [
    [0.00, 0.058, 'gunmetal'], [0.06, 0.058, 'gunmetal'],
    [0.065, 0.045, 'exhaust'], [0.105, 0.045, 'exhaust'], [0.11, 0.058, 'steel'],
    [0.155, 0.058, 'gunmetal'], [0.16, 0.045, 'exhaust'], [0.20, 0.045, 'exhaust'],
    [0.205, 0.058, 'gunmetal'], [0.26, 0.056, 'steel'],
    [0.27, 0.035, 'gunmetal'], [L - 0.10, 0.033, 'gunmetal'],
    [L - 0.09, 0.048, 'dark'], [L - 0.04, 0.040, 'exhaust'], [L, 0.050, 'dark'],
  ], { tag, seg: 8, bore: 0.56 });
  g.tube({ points: [[px + 0.04, py + 0.03, pz - 0.44], [px + 0.10, py + 0.07, pz - 0.54], [px + 0.06, py + 0.04, pz - 0.64]], r: 0.010, seg: 4, caps: false, material: 'steel', tag });

  // --- Spade grips, backplate buffer & steel butterfly trigger ---
  box(g, [px - 0.13, py - 0.065, pz + 0.205], [px + 0.13, py + 0.035, pz + 0.255], 'gunmetal', tag);
  box(g, [px - 0.045, py - 0.025, pz + 0.25], [px + 0.045, py + 0.015, pz + 0.275], 'steel', tag);
  for (const side of [-1, 1]) {
    g.tube({ points: [[px + side * 0.09, py - 0.02, pz + 0.24], [px + side * 0.14, py - 0.02, pz + 0.29]], r: 0.014, seg: 4, caps: false, material: 'gunmetal', tag });
    g.tube({ points: [[px + side * 0.14, py - 0.125, pz + 0.295], [px + side * 0.14, py + 0.035, pz + 0.295]], r: 0.022, seg: 5, material: 'rubber', tag });
  }

  // --- Ammunition box on steel cradle tray + gleaming brass .50-cal belt feed ---
  box(g, [px - 0.45, py - 0.30, pz - 0.20], [px - 0.09, py - 0.27, pz + 0.19], 'gunmetal', tag);
  box(g, [px - 0.43, py - 0.27, pz - 0.18], [px - 0.13, py + 0.03, pz + 0.17], 'drab', tag);
  box(g, [px - 0.44, py + 0.01, pz - 0.19], [px - 0.12, py + 0.045, pz + 0.18], 'dark', tag);
  box(g, [px - 0.39, py - 0.14, pz + 0.165], [px - 0.17, py - 0.09, pz + 0.182], 'hazard', tag);
  g.tube({ points: [[px - 0.34, py + 0.045, pz + 0.04], [px - 0.34, py + 0.095, pz + 0.04], [px - 0.22, py + 0.095, pz + 0.04], [px - 0.22, py + 0.045, pz + 0.04]], r: 0.010, seg: 4, caps: false, material: 'dark', tag });
  box(g, [px - 0.14, py - 0.01, pz - 0.15], [px - 0.07, py + 0.07, pz + 0.05], 'gunmetal', tag);
  const shells = detailed ? 5 : 3;
  for (let i = 0; i < shells; i++) {
    const t = i / (shells - 1);
    const cx = px - 0.25 + t * 0.15;
    const cy = py + 0.045 + Math.sin(t * Math.PI * 0.78) * 0.052;
    g.tube({ points: [[cx, cy, pz - 0.12], [cx, cy, pz - 0.01]], r: 0.013, seg: 4, caps: false, material: 'brass', tag });
    g.tube({ points: [[cx, cy, pz - 0.165], [cx, cy, pz - 0.12]], r: 0.008, seg: 4, caps: false, material: 'steel', tag });
  }

  // --- Riveted armored gun shield with angled wing, top deflective brow, vision slot & braces ---
  g.prism({
    axis: 'z',
    polygon: [[px - 0.30, py - 0.30], [px + 0.48, py - 0.30], [px + 0.48, py + 0.42], [px + 0.40, py + 0.50], [px - 0.22, py + 0.50], [px - 0.30, py + 0.42]],
    range: [pz - 0.57, pz - 0.52],
    bevel: 0.010,
    material: 'paint',
    tag,
  });
  // Angled upper armor deflective cap catching sky light on the gun shield.
  g.prism({
    axis: 'x',
    polygon: [[py + 0.42, pz - 0.56], [py + 0.50, pz - 0.50], [py + 0.50, pz - 0.43], [py + 0.42, pz - 0.51]],
    range: [px - 0.22, px + 0.40],
    material: 'panel',
    tag,
  });
  g.prism({
    axis: 'x',
    polygon: [[py - 0.30, pz - 0.52], [py + 0.42, pz - 0.52], [py + 0.34, pz - 0.22], [py - 0.30, pz - 0.22]],
    range: [px + 0.43, px + 0.48],
    bevel: 0.010,
    material: 'paint',
    tag,
  });
  // Framed armored vision slot + horizontal pressed camo stiffener ribs on shield front.
  box(g, [px + 0.11, py + 0.13, pz - 0.585], [px + 0.30, py + 0.23, pz - 0.508], 'drab', tag);
  box(g, [px + 0.125, py + 0.148, pz - 0.595], [px + 0.285, py + 0.212, pz - 0.502], 'exhaust', tag);
  box(g, [px - 0.26, py + 0.34, pz - 0.582], [px + 0.44, py + 0.372, pz - 0.56], 'panel', tag);
  box(g, [px - 0.26, py - 0.22, pz - 0.582], [px + 0.44, py - 0.188, pz - 0.56], 'panel', tag);
  // Twin diagonal steel support struts bracing shield to gun cradle.
  g.tube({ points: [[px - 0.06, py - 0.08, pz - 0.22], [px - 0.22, py - 0.22, pz - 0.52]], r: 0.015, seg: 4, caps: false, material: 'gunmetal', tag });
  g.tube({ points: [[px + 0.06, py - 0.08, pz - 0.22], [px + 0.28, py - 0.22, pz - 0.52]], r: 0.015, seg: 4, caps: false, material: 'gunmetal', tag });
  if (detailed) {
    for (const [rx, ry] of [[px - 0.24, py - 0.24], [px + 0.42, py - 0.24], [px - 0.20, py + 0.42], [px + 0.38, py + 0.42]]) {
      g.disc({ at: [rx, ry, pz - 0.574], normal: [0, 0, -1], r: 0.017, seg: 6, material: 'steel', tag });
      g.disc({ at: [rx, ry, pz - 0.516], normal: [0, 0, 1], r: 0.017, seg: 6, material: 'steel', tag });
    }
  }
}

/**
 * Hyper-detailed AT Jeep TOW launcher (pitch part + warhead round):
 * stepped launch tube with flared rear exhaust blast cone & deep cavity,
 * heavy structural clamp bands + hazard ordnance stripe, top carry handle,
 * dual-lens armored optical/thermal sight box with power cable & eyepiece,
 * geared T&E gearbox with spoked traverse/elevation handwheels, and stepped
 * missile warhead with nose probe tip.
 */
export function dressTow(launcher, round, detailed, pintle) {
  const [px, py, pz] = pintle.pivot;
  const front = pz - pintle.muzzle;
  const rear = pz + 0.80;
  const L = rear - front;
  const g = launcher.rounds;
  const tag = 'pintle';

  // --- Launch tube with flared rear blast cone, integral clamp ribs & dark muzzle bore ---
  g.lathe({
    at: [px, py, rear], axis: 'z', dir: -1, seg: 12, tag, material: 'drab',
    profile: [
      [0.24, 0, 0.4, 'exhaust'], [0.24, 0.115, 0.5, 'exhaust'], [0.00, 0.148, 0.85, 'exhaust'],
      [0.00, 0.192, 1, 'gunmetal'], [0.06, 0.195, 1, 'gunmetal'], [0.20, 0.172, 1, 'gunmetal'],
      [0.22, 0.152, 1, 'drab'],
      [0.35, 0.152, 1, 'dark'], [0.36, 0.174, 1, 'dark'], [0.42, 0.174, 1, 'dark'], [0.43, 0.152, 1, 'drab'],
      [0.92, 0.152, 1, 'dark'], [0.93, 0.174, 1, 'dark'], [0.99, 0.174, 1, 'dark'], [1.00, 0.152, 1, 'drab'],
      [L - 0.38, 0.152, 1, 'hazard'], [L - 0.31, 0.152, 1, 'drab'],
      [L - 0.25, 0.152, 1, 'dark'], [L - 0.20, 0.178, 1, 'dark'], [L, 0.188, 1, 'dark'],
      [L, 0.140, 1, 'exhaust'], [L - 0.28, 0.135, 0.5, 'exhaust'], [L - 0.28, 0, 0.5, 'exhaust'],
    ],
  });
  g.tube({
    points: [[px, py + 0.15, pz - 0.28], [px, py + 0.23, pz - 0.28], [px, py + 0.23, pz + 0.08], [px, py + 0.15, pz + 0.08]],
    r: 0.015, seg: 4, caps: false, material: 'dark', tag,
  });

  // --- Armored Optical / Thermal Sight Box (left of launch tube) ---
  box(g, [px - 0.44, py - 0.13, pz - 0.36], [px - 0.19, py + 0.13, pz + 0.28], 'gunmetal', tag);
  box(g, [px - 0.455, py + 0.125, pz - 0.44], [px - 0.18, py + 0.155, pz + 0.12], 'drab', tag);
  // Upper thermal objective lens + glowing emerald sensor.
  g.lathe({
    at: [px - 0.315, py + 0.035, pz - 0.36], axis: 'z', dir: -1, seg: 10, tag, material: 'dark',
    profile: [[0, 0, 0.7, 'dark'], [0, 0.078, 1, 'dark'], [0.075, 0.078, 1, 'dark'], [0.075, 0.060, 0.8, 'screen'], [0.035, 0, 0.8, 'screen']],
  });
  // Lower daylight/laser tracker lens.
  g.lathe({
    at: [px - 0.315, py - 0.072, pz - 0.36], axis: 'z', dir: -1, seg: 8, tag, material: 'dark',
    profile: [[0, 0, 0.7, 'dark'], [0, 0.042, 1, 'dark'], [0.055, 0.042, 1, 'dark'], [0.055, 0.030, 0.9, 'radome'], [0.025, 0, 0.9, 'radome']],
  });
  // Rear rubber eyepiece cup.
  g.lathe({
    at: [px - 0.315, py + 0.02, pz + 0.28], axis: 'z', dir: 1, seg: 8, tag, material: 'rubber',
    profile: [[0, 0, 0.7], [0, 0.042], [0.09, 0.036], [0.11, 0.048], [0.11, 0.032, 0.6, 'exhaust'], [0.04, 0, 0.5, 'exhaust']],
  });
  box(g, [px - 0.21, py - 0.06, pz - 0.12], [px - 0.13, py + 0.06, pz + 0.12], 'gunmetal', tag);
  g.tube({
    points: [[px - 0.28, py - 0.13, pz + 0.14], [px - 0.26, py - 0.28, pz + 0.26], [px - 0.11, py - 0.28, pz + 0.36]],
    r: 0.014, seg: 4, caps: false, material: 'rubber', tag,
  });

  // --- Traverse & Elevation (T&E) Gearbox, Spoked Handwheels & Gunner Grips ---
  g.lathe({
    at: [px, py - 0.42, pz + 0.38], axis: 'y', seg: 10, tag, material: 'dark',
    profile: [[0, 0], [0, 0.125], [0.23, 0.125], [0.27, 0.078, 1, 'gunmetal'], [0.27, 0]],
  });
  for (const side of [-1, 1]) {
    const hx = px + side * 0.19;
    const hy = py - 0.29;
    const hz = pz + 0.38;
    g.tube({ points: [[px + side * 0.11, hy, hz], [hx, hy, hz]], r: 0.014, seg: 4, caps: false, material: 'steel', tag });
    if (detailed) {
      g.torus({ at: [hx, hy, hz], axis: 'x', R: 0.070, r: 0.011, seg: 8, tube: 4, material: 'steel', tag });
      g.tube({ points: [[hx, hy - 0.068, hz], [hx, hy + 0.068, hz]], r: 0.008, seg: 4, caps: false, material: 'gunmetal', tag });
    }
    g.tube({
      points: [[px + side * 0.10, py - 0.26, pz + 0.46], [px + side * 0.18, py - 0.26, pz + 0.56], [px + side * 0.18, py - 0.12, pz + 0.56]],
      r: 0.020, seg: 5, caps: false, material: 'rubber', tag,
    });
  }

  // --- Loaded missile warhead nose & standoff probe inside the tube mouth ---
  round.rounds.lathe({
    at: [px, py, front + 0.22], axis: 'z', dir: -1, seg: 10, tag, material: 'warhead',
    profile: [
      [0, 0], [0, 0.122], [0.07, 0.122, 1, 'hazard'], [0.10, 0.118, 1, 'warhead'],
      [0.175, 0.048, 1, 'warhead'], [0.19, 0.016, 1, 'steel'], [0.22, 0.014, 1, 'steel'], [0.22, 0],
    ],
  });
}
